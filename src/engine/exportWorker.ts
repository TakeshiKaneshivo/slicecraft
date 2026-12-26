import { ArrayBufferTarget, Muxer } from 'mp4-muxer';
import { buildImagePyramidFromRgba } from './imagePyramid';
import { SliceSceneRenderer, type PreloadedSceneAssets } from './renderer';
import type {
  ExportConfig,
  ExportProgress,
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
  waitForEncoderDrain,
  type ProbedVideoConfig,
} from './webCodecsCore';

export interface WorkerStartPayload {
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
  assets.handColorBitmap?.close();
  assets.handShadowBitmap?.close();
  assets.leftHandColorBitmap?.close();
  assets.leftHandShadowBitmap?.close();
  assets.matDetailBitmap?.close();
}

async function runWorkerExport(payload: WorkerStartPayload): Promise<void> {
  const { schedule, exportConfig, probedVideo, audioConfig, scene, sourceRgba, preloadedAssets } =
    payload;
  const { width, height } = getExportDimensions(exportConfig.aspectRatio, exportConfig.resolution);
  const fps = exportConfig.fps;
  const totalFrames = Math.max(1, Math.round(schedule.duration * fps));
  const startWallMs = performance.now();

  let sceneRenderer: SliceSceneRenderer | null = null;
  let pyramid: ReturnType<typeof buildImagePyramidFromRgba> | null = null;
  let encoder: VideoEncoder | null = null;
  let audioEncoder: AudioEncoder | null = null;
  const fastYield = createFastYield();
  let enteredFrameLoop = false;
  let postCancelledAfterCleanup = false;
  const cancelSignal = cancelController?.signal;

  try {
    if (typeof OffscreenCanvas === 'undefined' || typeof VideoEncoder === 'undefined') {
      throw new Error('OffscreenCanvas or WebCodecs unavailable in Worker');
    }
    if (audioConfig && (typeof AudioEncoder === 'undefined' || typeof AudioData === 'undefined')) {
      throw new Error('AudioEncoder unavailable in Worker');
    }
    if (cancelled) {
      postCancelledAfterCleanup = true;
      return;
    }

    const { config: encoderConfig, isHardware } = probedVideo;
    const willMuxAudio = Boolean(audioConfig);
    const encoderLabel = formatEncoderLabel(encoderConfig.codec, isHardware, willMuxAudio, true);

    const offscreen = new OffscreenCanvas(width, height);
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
      },
    );
    sceneRenderer.resize(width, height, exportConfig.aspectRatio);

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

    let encodeError: Error | null = null;
    encoder = new VideoEncoder({
      output: (chunk, meta) => {
        muxer.addVideoChunk(chunk, meta);
      },
      error: (err) => {
        encodeError = err instanceof Error ? err : new Error(String(err));
      },
    });
    encoder.configure(encoderConfig);

    if (willMuxAudio && audioConfig) {
      const maxDurationUs = Math.round(schedule.duration * 1_000_000);
      audioEncoder = new AudioEncoder({
        output: createBoundedAudioMuxCallback(muxer, maxDurationUs, audioConfig.sampleRate),
        error: (err) => {
          encodeError = err instanceof Error ? err : new Error(String(err));
        },
      });
      audioEncoder.configure(audioConfig);
    }

    const keyFrameInterval = fps * 2;
    // Keep a tight 6-frame in-flight window to minimize GPU/IOSurface memory pressure & flush latency
    const highWater = width * height > 1_200_000 ? 6 : 8;

    let lastReportWall = performance.now();
    let lastReportFrame = 0;
    let smoothedFps = 0;

    enteredFrameLoop = true;

    for (let i = 0; i < totalFrames; i++) {
      if (cancelled) {
        postCancelledAfterCleanup = true;
        return;
      }
      if (encodeError) throw encodeError;

      if (encoder.encodeQueueSize > highWater) {
        await waitForEncoderDrain(
          encoder,
          highWater,
          cancelSignal,
          () => cancelled,
          () => encodeError,
        );
        if (encodeError) throw encodeError;
      }

      const t = i / fps;
      sceneRenderer.renderExportFrame(schedule, t, exportConfig.motionBlur, fps);

      const timestamp = Math.round((i * 1_000_000) / fps);
      const nextTimestamp = Math.round(((i + 1) * 1_000_000) / fps);
      const frame = new VideoFrame(offscreen, {
        timestamp,
        duration: Math.max(1, nextTimestamp - timestamp),
      });

      encoder.encode(frame, { keyFrame: i % keyFrameInterval === 0 });
      frame.close();

      const now = performance.now();
      if (now - lastReportWall >= 100 || i === totalFrames - 1) {
        const dtSec = Math.max(0.001, (now - lastReportWall) / 1000);
        const instantFps = (i + 1 - lastReportFrame) / dtSec;
        smoothedFps = smoothedFps > 0 ? smoothedFps * 0.6 + instantFps * 0.4 : instantFps;
        lastReportWall = now;
        lastReportFrame = i + 1;

        const elapsedMs = now - startWallMs;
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

    // Overlap final VideoEncoder flush with batched AAC audio encoding
    const encodeAudioTask = async (): Promise<boolean> => {
      if (!audioEncoder || !audioConfig || !audioPayloadPromise) return false;
      const audio = await audioPayloadPromise;
      if (cancelled) {
        throw new DOMException('Export cancelled', 'AbortError');
      }
      if (!audio.ch0 || !audio.ch1 || audio.sampleRate <= 0) {
        // Keep declared mp4a track structurally valid if offline audio synthesis failed
        await encodeMinimalSilentAudio(audioEncoder, audioConfig.sampleRate);
        return false;
      }
      await encodeAudioPcmToMuxer({
        audioEncoder,
        ch0: audio.ch0,
        ch1: audio.ch1,
        sampleRate: audio.sampleRate,
        getEncodeError: () => encodeError,
        signal: cancelSignal,
        isAborted: () => cancelled,
      });
      return true;
    };

    const [, hasAudioEncoded] = await Promise.all([encoder.flush(), encodeAudioTask()]);
    if (cancelled) {
      postCancelledAfterCleanup = true;
      return;
    }
    if (encodeError) throw encodeError;

    muxer.finalize();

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
      },
      [buffer],
    );
  } catch (err) {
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
    if (msg.payload.audioConfig) {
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
