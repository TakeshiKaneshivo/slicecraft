import { ArrayBufferTarget, Muxer } from 'mp4-muxer';
import { buildImagePyramidFromRgba } from './imagePyramid';
import { SliceSceneRenderer, type PreloadedSceneAssets } from './renderer';
import type {
  ExportConfig,
  ExportProgress,
  ExportRenderPathCounts,
  HandStyle,
  HumanizeLevel,
  KnifeMotionStyle,
  MaterialStyle,
  TableStyle,
  TimelineSchedule,
  TurnMode,
} from './types';
import {
  buildExportFilename,
  createBoundedAudioMuxCallback,
  createFastYield,
  encodeAudioPcmToMuxer,
  encodeMinimalSilentAudio,
  formatEncoderLabel,
  getExportDimensions,
  getExportRuntimeHints,
  getRecommendedEncoderHighWater,
  waitForEncoderDrain,
  type ProbedVideoConfig,
} from './webCodecsCore';

export interface WorkerTimingStats {
  prepareMs: number;
  renderMs: number;
  videoFrameMs: number;
  encodeCallMs: number;
  queueWaitMs: number;
  flushMs: number;
  elapsedMs: number;
  renderPaths: ExportRenderPathCounts;
}

export interface SerializedDecoderConfig {
  codec: string;
  codedWidth?: number;
  codedHeight?: number;
  displayAspectWidth?: number;
  displayAspectHeight?: number;
  description?: Uint8Array;
  colorSpace?: VideoColorSpaceInit;
}

export interface WorkerStartPayload {
  mode?: 'full' | 'segment';
  segmentIndex?: number;
  startFrame?: number;
  endFrame?: number;
  keyFrameInterval?: number;
  schedule: TimelineSchedule;
  exportConfig: ExportConfig;
  probedVideo: ProbedVideoConfig;
  audioConfig: AudioEncoderConfig | null;
  scene: {
    materialStyle: MaterialStyle;
    tableStyle: TableStyle;
    handStyle: HandStyle;
    motionStyle: KnifeMotionStyle;
    humanizeLevel: HumanizeLevel;
    turnMode: TurnMode;
    enableLeftHand: boolean;
  };
  sourceRgba: Uint8ClampedArray;
  preloadedAssets: PreloadedSceneAssets;
}

export interface WorkerAudioPayload {
  sampleRate: number;
  ch0: Float32Array | null;
  ch1: Float32Array | null;
}

export type MainToWorkerMessage =
  | { type: 'start'; payload: WorkerStartPayload }
  | { type: 'audio'; payload: WorkerAudioPayload }
  | { type: 'cancel' };

export type WorkerToMainMessage =
  | { type: 'progress'; progress: ExportProgress }
  | {
      type: 'segment-progress';
      segmentIndex: number;
      completedFrames: number;
      totalSegmentFrames: number;
    }
  | {
      type: 'segment-done';
      segmentIndex: number;
      startFrame: number;
      endFrame: number;
      concatBuffer: ArrayBuffer;
      types: Uint8Array;
      timestamps: Float64Array;
      durations: Float64Array;
      sizes: Uint32Array;
      decoderConfig: SerializedDecoderConfig | null;
      perf: WorkerTimingStats;
    }
  | {
      type: 'done';
      buffer: ArrayBuffer;
      filename: string;
      width: number;
      height: number;
      fps: number;
      totalFrames: number;
      durationMs: number;
      hasAudio: boolean;
      isHardware: boolean;
      encoderName: string;
      encoderCodec: string;
      perf: WorkerTimingStats;
    }
  | { type: 'cancelled' }
  | { type: 'error'; message: string; fatalInit: boolean };

interface WorkerGlobalLike {
  onmessage: ((ev: MessageEvent<MainToWorkerMessage>) => void) | null;
  postMessage: (message: WorkerToMainMessage, transfer?: Transferable[]) => void;
}

const workerScope = self as unknown as WorkerGlobalLike;

let cancelled = false;
let cancelController: AbortController | null = null;
let resolveAudio: ((payload: WorkerAudioPayload) => void) | null = null;
let audioPayloadPromise: Promise<WorkerAudioPayload> | null = null;

function closePreloadedBitmaps(assets: PreloadedSceneAssets): void {
  assets.tableBitmap?.close();
  assets.handShadowBitmap?.close();
  assets.leftHandShadowBitmap?.close();
  assets.matDetailBitmap?.close();
  assets.tableBitmap = null;
  assets.handColorData = null;
  assets.handShadowBitmap = null;
  assets.leftHandColorData = null;
  assets.leftHandShadowBitmap = null;
  assets.matDetailBitmap = null;
}

function serializeDecoderConfig(cfg: VideoDecoderConfig): SerializedDecoderConfig {
  let descCopy: Uint8Array | undefined;
  if (cfg.description) {
    if (cfg.description instanceof ArrayBuffer) {
      descCopy = new Uint8Array(cfg.description).slice();
    } else if (ArrayBuffer.isView(cfg.description)) {
      descCopy = new Uint8Array(
        cfg.description.buffer,
        cfg.description.byteOffset,
        cfg.description.byteLength,
      ).slice();
    }
  }
  return {
    codec: cfg.codec,
    codedWidth: cfg.codedWidth,
    codedHeight: cfg.codedHeight,
    displayAspectWidth: cfg.displayAspectWidth,
    displayAspectHeight: cfg.displayAspectHeight,
    description: descCopy,
    colorSpace: cfg.colorSpace
      ? {
          primaries: cfg.colorSpace.primaries,
          transfer: cfg.colorSpace.transfer,
          matrix: cfg.colorSpace.matrix,
          fullRange: cfg.colorSpace.fullRange,
        }
      : undefined,
  };
}

async function runWorkerExport(payload: WorkerStartPayload): Promise<void> {
  const {
    mode = 'full',
    segmentIndex = 0,
    schedule,
    exportConfig,
    probedVideo,
    audioConfig,
    scene,
    sourceRgba,
    preloadedAssets,
  } = payload;
  const { width, height } = getExportDimensions(exportConfig.aspectRatio, exportConfig.resolution);
  const fps = exportConfig.fps;
  const totalFrames = Math.max(1, Math.round(schedule.duration * fps));
  const startFrame = mode === 'segment' ? Math.max(0, payload.startFrame ?? 0) : 0;
  const endFrame =
    mode === 'segment' ? Math.min(totalFrames, payload.endFrame ?? totalFrames) : totalFrames;
  const segmentFrames = Math.max(0, endFrame - startFrame);
  const keyFrameInterval = payload.keyFrameInterval ?? fps * 2;

  const startWallMs = performance.now();
  const { isMobileDevice } = getExportRuntimeHints();

  let sceneRenderer: SliceSceneRenderer | null = null;
  let pyramid: ReturnType<typeof buildImagePyramidFromRgba> | null = null;
  let encoder: VideoEncoder | null = null;
  let audioEncoder: AudioEncoder | null = null;
  let offscreen: OffscreenCanvas | null = null;
  let onContextLost: ((ev: Event) => void) | null = null;
  const fastYield = createFastYield();
  let enteredFrameLoop = false;
  let postCancelledAfterCleanup = false;
  const localAbort = new AbortController();
  const cancelSignal = cancelController?.signal;
  const onParentAbort = () => localAbort.abort();
  cancelSignal?.addEventListener('abort', onParentAbort, { once: true });

  let renderMs = 0;
  let videoFrameMs = 0;
  let encodeCallMs = 0;
  let queueWaitMs = 0;
  let flushMs = 0;

  try {
    if (typeof OffscreenCanvas === 'undefined' || typeof VideoEncoder === 'undefined') {
      throw new Error('OffscreenCanvas or WebCodecs unavailable in Worker');
    }
    if (
      mode === 'full' &&
      audioConfig &&
      (typeof AudioEncoder === 'undefined' || typeof AudioData === 'undefined')
    ) {
      throw new Error('AudioEncoder unavailable in Worker');
    }
    if (cancelled) {
      postCancelledAfterCleanup = true;
      return;
    }

    const { config: encoderConfig, isHardware } = probedVideo;
    const willMuxAudio = mode === 'full' && Boolean(audioConfig);
    const encoderLabel = formatEncoderLabel(encoderConfig.codec, isHardware, willMuxAudio, true);

    offscreen = new OffscreenCanvas(width, height);
    let encodeError: Error | null = null;
    onContextLost = (ev: Event) => {
      ev.preventDefault();
      encodeError = new Error('WebGL context lost during export (keep app in foreground)');
      localAbort.abort();
    };
    if (typeof offscreen.addEventListener === 'function') {
      offscreen.addEventListener('webglcontextlost', onContextLost);
    }

    pyramid = buildImagePyramidFromRgba(sourceRgba, schedule.maxGrid);
    sceneRenderer = new SliceSceneRenderer(
      offscreen,
      pyramid,
      scene.materialStyle,
      exportConfig.aspectRatio,
      scene.tableStyle,
      scene.handStyle,
      scene.motionStyle,
      undefined,
      scene.humanizeLevel,
      scene.turnMode,
      scene.enableLeftHand,
      {
        preserveDrawingBuffer: false,
        preloadedAssets,
        maxAnisotropyCap: isMobileDevice ? 2 : 4,
        enableMsaa: false,
      },
    );
    // Textures were synchronously uploaded via initTexture() in applyPreloadedAssets -> release ~25MB RAM now!
    closePreloadedBitmaps(preloadedAssets);
    sceneRenderer.resize(width, height, exportConfig.aspectRatio);
    sceneRenderer.resetExportStats();

    const highWater = getRecommendedEncoderHighWater(width, height, isMobileDevice);

    if (mode === 'segment') {
      const chunkPayloads: Uint8Array[] = [];
      const chunkTypes: number[] = [];
      const chunkTimestamps: number[] = [];
      const chunkDurations: number[] = [];
      const chunkSizes: number[] = [];
      let totalEncodedBytes = 0;
      let firstDecoderConfig: SerializedDecoderConfig | null = null;
      let lastChunkTimestamp = -1;
      const defaultFrameUs = Math.max(1, Math.round(1_000_000 / fps));

      encoder = new VideoEncoder({
        output: (chunk, meta) => {
          if (chunkPayloads.length === 0 && chunk.type !== 'key') {
            encodeError = new Error(
              `Segment #${segmentIndex} first encoded chunk is not a keyframe (${chunk.type})`,
            );
            localAbort.abort();
            return;
          }
          if (chunk.timestamp <= lastChunkTimestamp) {
            encodeError = new Error(
              `Non-monotonic segment chunk timestamp (${chunk.timestamp} <= ${lastChunkTimestamp})`,
            );
            localAbort.abort();
            return;
          }
          lastChunkTimestamp = chunk.timestamp;
          if (
            meta?.decoderConfig &&
            (!firstDecoderConfig ||
              (!firstDecoderConfig.description && Boolean(meta.decoderConfig.description)))
          ) {
            firstDecoderConfig = serializeDecoderConfig(meta.decoderConfig);
          }
          const bytes = new Uint8Array(chunk.byteLength);
          chunk.copyTo(bytes);
          chunkPayloads.push(bytes);
          chunkTypes.push(chunk.type === 'key' ? 1 : 0);
          chunkTimestamps.push(chunk.timestamp);
          chunkDurations.push(chunk.duration ?? defaultFrameUs);
          chunkSizes.push(bytes.byteLength);
          totalEncodedBytes += bytes.byteLength;
        },
        error: (err) => {
          encodeError = err instanceof Error ? err : new Error(String(err));
          localAbort.abort();
        },
      });
      encoder.configure(encoderConfig);

      const prepareMs = performance.now() - startWallMs;
      let lastReportWall = performance.now();

      for (let i = startFrame; i < endFrame; i++) {
        if (cancelled) {
          postCancelledAfterCleanup = true;
          return;
        }
        if (encodeError) throw encodeError;

        if (encoder.encodeQueueSize > highWater) {
          const tWait0 = performance.now();
          await waitForEncoderDrain(
            encoder,
            highWater,
            localAbort.signal,
            () => cancelled,
            () => encodeError,
          );
          queueWaitMs += performance.now() - tWait0;
          if (encodeError) throw encodeError;
        }

        const t = i / fps;
        const tRender0 = performance.now();
        sceneRenderer.renderExportFrame(schedule, t, exportConfig.motionBlur, fps);
        const tRender1 = performance.now();
        renderMs += tRender1 - tRender0;

        const timestamp = Math.round((i * 1_000_000) / fps);
        const nextTimestamp = Math.round(((i + 1) * 1_000_000) / fps);
        const frame = new VideoFrame(offscreen, {
          timestamp,
          duration: Math.max(1, nextTimestamp - timestamp),
        });
        const tVf1 = performance.now();
        videoFrameMs += tVf1 - tRender1;

        const isKey = (i - startFrame) % keyFrameInterval === 0;
        encoder.encode(frame, { keyFrame: isKey });
        frame.close();
        encodeCallMs += performance.now() - tVf1;

        if (i === startFrame) {
          enteredFrameLoop = true;
        }

        const now = performance.now();
        if (now - lastReportWall >= 350 || i === endFrame - 1) {
          lastReportWall = now;
          workerScope.postMessage({
            type: 'segment-progress',
            segmentIndex,
            completedFrames: i - startFrame + 1,
            totalSegmentFrames: segmentFrames,
          });
          await fastYield.yieldTurn();
        }
      }

      const tFlush0 = performance.now();
      await encoder.flush();
      flushMs = performance.now() - tFlush0;

      if (cancelled) {
        postCancelledAfterCleanup = true;
        return;
      }
      if (encodeError) throw encodeError;

      const packed = new Uint8Array(totalEncodedBytes);
      let offset = 0;
      for (let k = 0; k < chunkPayloads.length; k++) {
        const piece = chunkPayloads[k];
        packed.set(piece, offset);
        offset += piece.byteLength;
      }
      // Release individual chunk slices immediately before transferring packed buffer
      chunkPayloads.length = 0;
      const types = Uint8Array.from(chunkTypes);
      const timestamps = Float64Array.from(chunkTimestamps);
      const durations = Float64Array.from(chunkDurations);
      const sizes = Uint32Array.from(chunkSizes);
      const elapsedMs = performance.now() - startWallMs;

      workerScope.postMessage(
        {
          type: 'segment-done',
          segmentIndex,
          startFrame,
          endFrame,
          concatBuffer: packed.buffer,
          types,
          timestamps,
          durations,
          sizes,
          decoderConfig: firstDecoderConfig,
          perf: {
            prepareMs,
            renderMs,
            videoFrameMs,
            encodeCallMs,
            queueWaitMs,
            flushMs,
            elapsedMs,
            renderPaths: sceneRenderer.getExportStats(),
          },
        },
        [packed.buffer, types.buffer, timestamps.buffer, durations.buffer, sizes.buffer],
      );
      return;
    }

    // --- Full single-worker export path (mobile, short clips, and automatic multi-worker fallback) ---
    const target = new ArrayBufferTarget();
    const muxer = new Muxer({
      target,
      video: {
        codec: 'avc',
        width,
        height,
      },
      audio:
        willMuxAudio && audioConfig
          ? {
              codec: 'aac',
              numberOfChannels: audioConfig.numberOfChannels,
              sampleRate: audioConfig.sampleRate,
            }
          : undefined,
      fastStart: 'in-memory',
      firstTimestampBehavior: 'offset',
    });

    encoder = new VideoEncoder({
      output: (chunk, meta) => {
        muxer.addVideoChunk(chunk, meta);
      },
      error: (err) => {
        encodeError = err instanceof Error ? err : new Error(String(err));
        localAbort.abort();
      },
    });
    encoder.configure(encoderConfig);

    if (willMuxAudio && audioConfig) {
      const maxDurationUs = Math.round(schedule.duration * 1_000_000);
      audioEncoder = new AudioEncoder({
        output: createBoundedAudioMuxCallback(muxer, maxDurationUs, audioConfig.sampleRate),
        error: (err) => {
          encodeError = err instanceof Error ? err : new Error(String(err));
          localAbort.abort();
        },
      });
      audioEncoder.configure(audioConfig);
    }

    // Overlap AAC audio encoding with GPU video rendering the moment offline PCM arrives
    const encodeAudioTask: Promise<boolean> =
      audioEncoder && audioConfig && audioPayloadPromise
        ? audioPayloadPromise.then(async (audio) => {
            if (cancelled || localAbort.signal.aborted) {
              throw new DOMException('Export cancelled', 'AbortError');
            }
            if (encodeError) throw encodeError;
            if (!audio.ch0 || !audio.ch1 || audio.sampleRate <= 0) {
              await encodeMinimalSilentAudio(audioEncoder!, audioConfig.sampleRate);
              return false;
            }
            await encodeAudioPcmToMuxer({
              audioEncoder: audioEncoder!,
              ch0: audio.ch0,
              ch1: audio.ch1,
              sampleRate: audio.sampleRate,
              getEncodeError: () => encodeError,
              signal: localAbort.signal,
              isAborted: () => cancelled,
            });
            return true;
          })
        : Promise.resolve(false);
    // Prevent unhandledrejection if video loop throws or cancels before awaiting encodeAudioTask
    encodeAudioTask.catch(() => {});

    const prepareMs = performance.now() - startWallMs;
    let lastReportWall = performance.now();
    let lastReportFrame = 0;
    let smoothedFps = 0;

    for (let i = 0; i < totalFrames; i++) {
      if (cancelled) {
        postCancelledAfterCleanup = true;
        return;
      }
      if (encodeError) throw encodeError;

      if (encoder.encodeQueueSize > highWater) {
        const tWait0 = performance.now();
        await waitForEncoderDrain(
          encoder,
          highWater,
          localAbort.signal,
          () => cancelled,
          () => encodeError,
        );
        queueWaitMs += performance.now() - tWait0;
        if (encodeError) throw encodeError;
      }

      const t = i / fps;
      const tRender0 = performance.now();
      sceneRenderer.renderExportFrame(schedule, t, exportConfig.motionBlur, fps);
      const tRender1 = performance.now();
      renderMs += tRender1 - tRender0;

      const timestamp = Math.round((i * 1_000_000) / fps);
      const nextTimestamp = Math.round(((i + 1) * 1_000_000) / fps);
      const frame = new VideoFrame(offscreen, {
        timestamp,
        duration: Math.max(1, nextTimestamp - timestamp),
      });
      const tVf1 = performance.now();
      videoFrameMs += tVf1 - tRender1;

      encoder.encode(frame, { keyFrame: i % keyFrameInterval === 0 });
      frame.close();
      encodeCallMs += performance.now() - tVf1;

      // Mark frame loop entered only AFTER frame 0 VideoFrame + encode succeeds so mobile
      // OffscreenCanvas->VideoFrame driver quirks fall back cleanly to main-thread WebCodecs.
      if (i === 0) {
        enteredFrameLoop = true;
      }

      // Report UI progress at ~3 Hz (350ms) to avoid main-thread glass backdrop-filter GPU contention
      const now = performance.now();
      if (now - lastReportWall >= 350 || i === totalFrames - 1) {
        const dtSec = (now - lastReportWall) / 1000;
        const elapsedMs = now - startWallMs;
        if (dtSec >= 0.05) {
          const instantFps = (i + 1 - lastReportFrame) / dtSec;
          smoothedFps = smoothedFps > 0 ? smoothedFps * 0.6 + instantFps * 0.4 : instantFps;
        } else if (smoothedFps <= 0) {
          smoothedFps = (i + 1) / Math.max(0.001, elapsedMs / 1000);
        }
        lastReportWall = now;
        lastReportFrame = i + 1;

        const avgPerFrame = elapsedMs / Math.max(1, i + 1);
        const etaMs = avgPerFrame * (totalFrames - 1 - i);

        workerScope.postMessage({
          type: 'progress',
          progress: {
            phase: 'rendering',
            currentFrame: i + 1,
            totalFrames,
            elapsedMs,
            etaMs,
            fpsRate: Math.round(smoothedFps),
            isHardware,
            usedWorker: true,
            encoderName: encoderLabel,
            encoderCodec: encoderConfig.codec,
            encoderHasAudio: willMuxAudio,
          },
        });

        // Brief unthrottled yield so incoming 'cancel' and 'audio' messages are delivered immediately
        await fastYield.yieldTurn();
      }
    }

    workerScope.postMessage({
      type: 'progress',
      progress: {
        phase: 'muxing',
        currentFrame: totalFrames,
        totalFrames,
        elapsedMs: performance.now() - startWallMs,
        etaMs: 0,
        fpsRate: Math.round(totalFrames / Math.max(0.001, (performance.now() - startWallMs) / 1000)),
        isHardware,
        usedWorker: true,
        encoderName: encoderLabel,
        encoderCodec: encoderConfig.codec,
        encoderHasAudio: willMuxAudio,
      },
    });

    const tFlush0 = performance.now();
    const [, hasAudioEncoded] = await Promise.all([encoder.flush(), encodeAudioTask]);
    if (cancelled) {
      postCancelledAfterCleanup = true;
      return;
    }
    if (encodeError) throw encodeError;

    muxer.finalize();
    flushMs = performance.now() - tFlush0;

    const buffer = target.buffer;
    const durationMs = performance.now() - startWallMs;
    const finalLabel = formatEncoderLabel(encoderConfig.codec, isHardware, hasAudioEncoded, true);

    workerScope.postMessage(
      {
        type: 'done',
        buffer,
        filename: buildExportFilename(exportConfig, width, height, schedule.duration, 'mp4'),
        width,
        height,
        fps,
        totalFrames,
        durationMs,
        hasAudio: hasAudioEncoded,
        isHardware,
        encoderName: finalLabel,
        encoderCodec: encoderConfig.codec,
        perf: {
          prepareMs,
          renderMs,
          videoFrameMs,
          encodeCallMs,
          queueWaitMs,
          flushMs,
          elapsedMs: durationMs,
          renderPaths: sceneRenderer.getExportStats(),
        },
      },
      [buffer],
    );
  } catch (err) {
    localAbort.abort();
    if (cancelled || (err as DOMException)?.name === 'AbortError') {
      postCancelledAfterCleanup = true;
    } else {
      workerScope.postMessage({
        type: 'error',
        message: err instanceof Error ? err.message : String(err),
        fatalInit: !enteredFrameLoop,
      });
    }
  } finally {
    localAbort.abort();
    cancelSignal?.removeEventListener('abort', onParentAbort);
    if (offscreen && onContextLost && typeof offscreen.removeEventListener === 'function') {
      offscreen.removeEventListener('webglcontextlost', onContextLost);
    }
    fastYield.dispose();
    if (encoder && encoder.state !== 'closed') {
      try {
        encoder.close();
      } catch {
        // ignore close errors
      }
    }
    if (audioEncoder && audioEncoder.state !== 'closed') {
      try {
        audioEncoder.close();
      } catch {
        // ignore close errors
      }
    }
    sceneRenderer?.dispose();
    pyramid?.dispose();
    closePreloadedBitmaps(preloadedAssets);
    if (postCancelledAfterCleanup) {
      workerScope.postMessage({ type: 'cancelled' });
    }
  }
}

workerScope.onmessage = (ev: MessageEvent<MainToWorkerMessage>) => {
  const msg = ev.data;
  if (msg.type === 'cancel') {
    cancelled = true;
    cancelController?.abort();
    resolveAudio?.({ sampleRate: 0, ch0: null, ch1: null });
    return;
  }

  if (msg.type === 'audio') {
    resolveAudio?.(msg.payload);
    return;
  }

  if (msg.type === 'start') {
    cancelled = false;
    cancelController = new AbortController();
    if (msg.payload.mode !== 'segment' && msg.payload.audioConfig) {
      audioPayloadPromise = new Promise<WorkerAudioPayload>((resolve) => {
        resolveAudio = resolve;
      });
    } else {
      audioPayloadPromise = null;
      resolveAudio = null;
    }
    void runWorkerExport(msg.payload);
  }
};
