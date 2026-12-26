import { ArrayBufferTarget, Muxer } from 'mp4-muxer';
import type {
  MainToWorkerMessage,
  WorkerStartPayload,
  WorkerToMainMessage,
} from './exportWorker';
import { loadHandAssetImages, loadLeftHandAssetImages } from './handAssets';
import { extractSquareRgbaPixels } from './imagePyramid';
import { loadMaterialDetailImage } from './materialAssets';
import type { PreloadedSceneAssets, SliceSceneRenderer } from './renderer';
import { renderOfflineAudioTrack } from './soundEngine';
import { CUSTOM_TABLE_PBR, loadPresetTableImage } from './tableAssets';
import type {
  ExportConfig,
  ExportProgress,
  SoundStyle,
  TimelineSchedule,
  TurnMode,
} from './types';
import {
  buildExportFilename,
  computeExportBitrate,
  createBoundedAudioMuxCallback,
  createFastYield,
  encodeAudioPcmToMuxer,
  encodeMinimalSilentAudio,
  findSupportedAudioConfig,
  findSupportedVideoConfig,
  formatEncoderLabel,
  getExportDimensions,
  isWebCodecsSupported,
  waitForEncoderDrain,
  type ProbedVideoConfig,
} from './webCodecsCore';

export { getExportDimensions, isWebCodecsSupported };

export interface ExportResult {
  blob: Blob;
  filename: string;
  width: number;
  height: number;
  fps: number;
  totalFrames: number;
  durationMs: number;
  usedWebCodecs: boolean;
  usedWorker: boolean;
  isHardware: boolean;
  hasAudio: boolean;
}

function canUseExportWorker(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof Worker !== 'undefined' &&
    typeof OffscreenCanvas !== 'undefined' &&
    typeof createImageBitmap !== 'undefined' &&
    isWebCodecsSupported()
  );
}

const BITMAP_OPTS: ImageBitmapOptions = {
  premultiplyAlpha: 'none',
  colorSpaceConversion: 'none',
};

async function createSafeBitmap(
  source: HTMLImageElement | HTMLCanvasElement | null | undefined,
): Promise<ImageBitmap | null> {
  if (!source) return null;
  try {
    return await createImageBitmap(source, BITMAP_OPTS);
  } catch {
    try {
      return await createImageBitmap(source);
    } catch {
      return null;
    }
  }
}

async function prepareWorkerAssets(
  sceneRenderer: SliceSceneRenderer,
  croppedCanvas: HTMLCanvasElement,
  schedule: TimelineSchedule,
): Promise<{
  sourceRgba: Uint8ClampedArray;
  preloadedAssets: PreloadedSceneAssets;
  transferables: Transferable[];
}> {
  const cfg = sceneRenderer.getSceneConfigSnapshot();
  const sourceRgba = extractSquareRgbaPixels(croppedCanvas, schedule.maxGrid);

  const customTable = cfg.tableStyle === 'custom' ? sceneRenderer.getCustomTableAsset() : null;
  const needLeftHand = cfg.enableLeftHand && cfg.handStyle !== 'real-knife';

  const [presetTable, rightHand, leftHand, matDetail] = await Promise.all([
    cfg.tableStyle !== 'custom'
      ? loadPresetTableImage(cfg.tableStyle).catch(() => null)
      : Promise.resolve(null),
    loadHandAssetImages(cfg.handStyle).catch(() => null),
    needLeftHand ? loadLeftHandAssetImages(cfg.handStyle).catch(() => null) : Promise.resolve(null),
    loadMaterialDetailImage(cfg.materialStyle).catch(() => null),
  ]);

  const [
    tableBitmap,
    handColorBitmap,
    handShadowBitmap,
    leftHandColorBitmap,
    leftHandShadowBitmap,
    matDetailBitmap,
  ] = await Promise.all([
    createSafeBitmap(customTable ? customTable.canvas : presetTable?.img),
    createSafeBitmap(rightHand?.colorImg),
    createSafeBitmap(rightHand?.shadowImg),
    createSafeBitmap(leftHand?.colorImg),
    createSafeBitmap(leftHand?.shadowImg),
    createSafeBitmap(matDetail?.img),
  ]);

  const preloadedAssets: PreloadedSceneAssets = {
    tableBitmap,
    tablePbrParams: customTable ? CUSTOM_TABLE_PBR : presetTable?.meta.pbrParams,
    tableBgHex: customTable ? customTable.bgHex : presetTable?.meta.bgHex,
    handColorBitmap,
    handShadowBitmap,
    leftHandColorBitmap,
    leftHandShadowBitmap,
    matDetailBitmap,
  };

  const transferables: Transferable[] = [sourceRgba.buffer];
  if (tableBitmap) transferables.push(tableBitmap);
  if (handColorBitmap) transferables.push(handColorBitmap);
  if (handShadowBitmap) transferables.push(handShadowBitmap);
  if (leftHandColorBitmap) transferables.push(leftHandColorBitmap);
  if (leftHandShadowBitmap) transferables.push(leftHandShadowBitmap);
  if (matDetailBitmap) transferables.push(matDetailBitmap);

  return { sourceRgba, preloadedAssets, transferables };
}

function closePreloadedBitmaps(assets: PreloadedSceneAssets): void {
  assets.tableBitmap?.close();
  assets.handColorBitmap?.close();
  assets.handShadowBitmap?.close();
  assets.leftHandColorBitmap?.close();
  assets.leftHandShadowBitmap?.close();
  assets.matDetailBitmap?.close();
}

async function exportViaWorker(args: {
  sceneRenderer: SliceSceneRenderer;
  croppedCanvas: HTMLCanvasElement;
  schedule: TimelineSchedule;
  exportConfig: ExportConfig;
  probedVideo: ProbedVideoConfig;
  audioConfig: AudioEncoderConfig | null;
  audioPromise: Promise<AudioBuffer | null>;
  signal: AbortSignal;
  onProgress: (p: ExportProgress) => void;
}): Promise<ExportResult> {
  const {
    sceneRenderer,
    croppedCanvas,
    schedule,
    exportConfig,
    probedVideo,
    audioConfig,
    audioPromise,
    signal,
    onProgress,
  } = args;

  const { sourceRgba, preloadedAssets, transferables } = await prepareWorkerAssets(
    sceneRenderer,
    croppedCanvas,
    schedule,
  );

  if (signal.aborted) {
    closePreloadedBitmaps(preloadedAssets);
    throw new DOMException('Export cancelled', 'AbortError');
  }

  let worker: Worker;
  try {
    worker = new Worker(new URL('./exportWorker.ts', import.meta.url), {
      type: 'module',
    });
  } catch (cause) {
    closePreloadedBitmaps(preloadedAssets);
    const err = (cause instanceof Error ? cause : new Error(String(cause))) as Error & {
      fatalInit?: boolean;
    };
    err.fatalInit = true;
    throw err;
  }

  return new Promise<ExportResult>((resolve, reject) => {
    let settled = false;
    let terminated = false;
    let terminateTimer: ReturnType<typeof setTimeout> | null = null;

    const terminateWorker = () => {
      if (terminated) return;
      terminated = true;
      if (terminateTimer !== null) {
        clearTimeout(terminateTimer);
        terminateTimer = null;
      }
      worker.onmessage = null;
      worker.onerror = null;
      worker.terminate();
    };

    const cleanup = () => {
      settled = true;
      signal.removeEventListener('abort', handleAbort);
      terminateWorker();
    };

    const handleAbort = () => {
      if (settled) return;
      settled = true;
      signal.removeEventListener('abort', handleAbort);
      // Give the worker a brief grace window to close VideoEncoder/AudioEncoder & dispose WebGL cleanly
      // before terminating, while rejecting the caller immediately for instant UI response.
      worker.onmessage = (ev: MessageEvent<WorkerToMainMessage>) => {
        if (ev.data?.type === 'cancelled' || ev.data?.type === 'error' || ev.data?.type === 'done') {
          terminateWorker();
        }
      };
      worker.onerror = () => terminateWorker();
      try {
        const msg: MainToWorkerMessage = { type: 'cancel' };
        worker.postMessage(msg);
      } catch {
        terminateWorker();
      }
      terminateTimer = setTimeout(terminateWorker, 400);
      reject(new DOMException('Export cancelled', 'AbortError'));
    };

    signal.addEventListener('abort', handleAbort, { once: true });

    worker.onmessage = (ev: MessageEvent<WorkerToMainMessage>) => {
      if (settled) return;
      const msg = ev.data;

      if (msg.type === 'progress') {
        onProgress(msg.progress);
        return;
      }

      if (msg.type === 'cancelled') {
        cleanup();
        reject(new DOMException('Export cancelled', 'AbortError'));
        return;
      }

      if (msg.type === 'error') {
        cleanup();
        const err = new Error(msg.message) as Error & { fatalInit?: boolean };
        err.fatalInit = msg.fatalInit;
        reject(err);
        return;
      }

      if (msg.type === 'done') {
        const finalFps = Math.round(msg.totalFrames / Math.max(0.001, msg.durationMs / 1000));
        onProgress({
          phase: 'done',
          currentFrame: msg.totalFrames,
          totalFrames: msg.totalFrames,
          elapsedMs: msg.durationMs,
          etaMs: 0,
          fpsRate: finalFps,
          isHardware: msg.isHardware,
          usedWorker: true,
          encoderName: msg.encoderName,
          encoderCodec: msg.encoderCodec,
          encoderHasAudio: msg.hasAudio,
        });
        cleanup();
        resolve({
          blob: new Blob([msg.buffer], { type: 'video/mp4' }),
          filename: msg.filename,
          width: msg.width,
          height: msg.height,
          fps: msg.fps,
          totalFrames: msg.totalFrames,
          durationMs: msg.durationMs,
          usedWebCodecs: true,
          usedWorker: true,
          isHardware: msg.isHardware,
          hasAudio: msg.hasAudio,
        });
      }
    };

    worker.onerror = (ev) => {
      if (settled) return;
      cleanup();
      const err = new Error(ev.message || 'Export worker failed') as Error & {
        fatalInit?: boolean;
      };
      err.fatalInit = true;
      reject(err);
    };

    const startPayload: WorkerStartPayload = {
      schedule,
      exportConfig,
      probedVideo,
      audioConfig,
      scene: sceneRenderer.getSceneConfigSnapshot(),
      sourceRgba,
      preloadedAssets,
    };

    try {
      const startMsg: MainToWorkerMessage = { type: 'start', payload: startPayload };
      worker.postMessage(startMsg, transferables);
    } catch (cause) {
      closePreloadedBitmaps(preloadedAssets);
      cleanup();
      const err = (cause instanceof Error ? cause : new Error(String(cause))) as Error & {
        fatalInit?: boolean;
      };
      err.fatalInit = true;
      reject(err);
      return;
    }

    if (audioConfig) {
      void audioPromise.then((buf) => {
        if (settled) return;
        try {
          if (!buf) {
            const emptyMsg: MainToWorkerMessage = {
              type: 'audio',
              payload: { sampleRate: 0, ch0: null, ch1: null },
            };
            worker.postMessage(emptyMsg);
            return;
          }
          // Clone channel views into fresh detachable ArrayBuffers before transferring
          const ch0 = buf.getChannelData(0).slice();
          const ch1 = (buf.numberOfChannels > 1 ? buf.getChannelData(1) : ch0).slice();
          const audioMsg: MainToWorkerMessage = {
            type: 'audio',
            payload: { sampleRate: buf.sampleRate, ch0, ch1 },
          };
          worker.postMessage(audioMsg, [ch0.buffer, ch1.buffer]);
        } catch {
          // Worker already terminated
        }
      });
    }
  });
}

/**
 * High-speed deterministic MP4 exporter using OffscreenCanvas Web Worker + WebCodecs (H.264 + AAC) + mp4-muxer,
 * with automatic fallback to optimized main-thread WebCodecs and MediaRecorder.
 */
export async function exportSliceVideo(params: {
  sceneRenderer: SliceSceneRenderer;
  croppedCanvas?: HTMLCanvasElement | null;
  schedule: TimelineSchedule;
  exportConfig: ExportConfig;
  soundStyle: SoundStyle;
  turnMode?: TurnMode;
  previewWidth: number;
  previewHeight: number;
  signal: AbortSignal;
  onProgress: (p: ExportProgress) => void;
}): Promise<ExportResult> {
  const {
    sceneRenderer,
    croppedCanvas,
    schedule,
    exportConfig,
    soundStyle,
    turnMode,
    previewWidth,
    previewHeight,
    signal,
    onProgress,
  } = params;
  const resolvedTurnMode: TurnMode =
    turnMode ?? sceneRenderer.getSceneConfigSnapshot().turnMode;

  const { width, height } = getExportDimensions(
    exportConfig.aspectRatio,
    exportConfig.resolution,
  );
  const fps = exportConfig.fps;
  const totalFrames = Math.max(1, Math.round(schedule.duration * fps));
  const bitrate = computeExportBitrate(width, height, fps, exportConfig.bitrateMbps);
  const startWallMs = performance.now();

  onProgress({
    phase: 'preparing',
    currentFrame: 0,
    totalFrames,
    elapsedMs: 0,
    etaMs: 0,
  });

  // Probe video & audio configs and await scene textures in parallel
  const [probedVideo, audioConfig] = await Promise.all([
    findSupportedVideoConfig(width, height, fps, bitrate),
    soundStyle !== 'mute' ? findSupportedAudioConfig() : Promise.resolve(null),
    sceneRenderer.waitForAssetsReady(),
  ]);

  if (signal.aborted) {
    throw new DOMException('Export cancelled', 'AbortError');
  }

  // Launch offline stereo audio synthesis immediately in parallel with GPU video rendering!
  // Also synthesize audio for the MediaRecorder fallback when soundStyle !== 'mute'.
  const activeAudioConfig = probedVideo && soundStyle !== 'mute' ? audioConfig : null;
  const shouldSynthesizeAudio =
    soundStyle !== 'mute' && (Boolean(activeAudioConfig) || !probedVideo);
  const audioSampleRate = activeAudioConfig?.sampleRate ?? 48000;
  const audioPromise: Promise<AudioBuffer | null> = shouldSynthesizeAudio
    ? renderOfflineAudioTrack(schedule, soundStyle, audioSampleRate, resolvedTurnMode).catch(
        () => null,
      )
    : Promise.resolve(null);

  let lastReportedFrame = 0;
  const trackProgress = (p: ExportProgress) => {
    lastReportedFrame = p.currentFrame;
    onProgress(p);
  };

  // Fast path: Isolated OffscreenCanvas Web Worker (zero UI jank, zero background-tab throttling!)
  if (probedVideo && croppedCanvas && canUseExportWorker()) {
    try {
      return await exportViaWorker({
        sceneRenderer,
        croppedCanvas,
        schedule,
        exportConfig,
        probedVideo,
        audioConfig: activeAudioConfig,
        audioPromise,
        signal,
        onProgress: trackProgress,
      });
    } catch (err) {
      if ((err as DOMException)?.name === 'AbortError' || signal.aborted) {
        onProgress({
          phase: 'cancelled',
          currentFrame: lastReportedFrame,
          totalFrames,
          elapsedMs: performance.now() - startWallMs,
          etaMs: 0,
        });
        throw new DOMException('Export cancelled', 'AbortError');
      }
      // Only fall back to main thread if Worker failed during initialization
      if (!(err as { fatalInit?: boolean })?.fatalInit) {
        throw err;
      }
    }
  }

  // Fallback path: Optimized main-thread WebCodecs or MediaRecorder
  sceneRenderer.resize(width, height, exportConfig.aspectRatio);

  try {
    if (probedVideo) {
      return await exportViaWebCodecs({
        sceneRenderer,
        schedule,
        exportConfig,
        probedVideo,
        audioConfig: activeAudioConfig,
        audioPromise,
        width,
        height,
        fps,
        totalFrames,
        startWallMs,
        signal,
        onProgress: trackProgress,
      });
    }

    return await exportViaMediaRecorder({
      sceneRenderer,
      schedule,
      exportConfig,
      audioPromise,
      bitrate,
      width,
      height,
      fps,
      totalFrames,
      startWallMs,
      signal,
      onProgress,
    });
  } finally {
    // Always restore preview canvas backing resolution
    sceneRenderer.resize(previewWidth, previewHeight, exportConfig.aspectRatio);
  }
}

async function exportViaWebCodecs(args: {
  sceneRenderer: SliceSceneRenderer;
  schedule: TimelineSchedule;
  exportConfig: ExportConfig;
  probedVideo: ProbedVideoConfig;
  audioConfig: AudioEncoderConfig | null;
  audioPromise: Promise<AudioBuffer | null>;
  width: number;
  height: number;
  fps: number;
  totalFrames: number;
  startWallMs: number;
  signal: AbortSignal;
  onProgress: (p: ExportProgress) => void;
}): Promise<ExportResult> {
  const {
    sceneRenderer,
    schedule,
    exportConfig,
    probedVideo,
    audioConfig,
    audioPromise,
    width,
    height,
    fps,
    totalFrames,
    startWallMs,
    signal,
    onProgress,
  } = args;

  const { config: encoderConfig, isHardware } = probedVideo;
  const willMuxAudio = Boolean(audioConfig);
  const encoderLabel = formatEncoderLabel(encoderConfig.codec, isHardware, willMuxAudio, false);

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
  const encoder = new VideoEncoder({
    output: (chunk, meta) => {
      muxer.addVideoChunk(chunk, meta);
    },
    error: (err) => {
      encodeError = err instanceof Error ? err : new Error(String(err));
    },
  });

  encoder.configure(encoderConfig);

  let audioEncoder: AudioEncoder | null = null;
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

  const canvas = sceneRenderer.renderer.domElement;
  const keyFrameInterval = fps * 2;
  const highWater = width * height > 1_200_000 ? 6 : 8;
  const fastYield = createFastYield();

  let lastReportWall = performance.now();
  let lastReportFrame = 0;
  let smoothedFps = 0;
  let hasAudioEncoded = false;

  try {
    for (let i = 0; i < totalFrames; i++) {
      if (signal.aborted) {
        onProgress({
          phase: 'cancelled',
          currentFrame: i,
          totalFrames,
          elapsedMs: performance.now() - startWallMs,
          etaMs: 0,
        });
        throw new DOMException('Export cancelled', 'AbortError');
      }
      if (encodeError) throw encodeError;

      if (encoder.encodeQueueSize > highWater) {
        await waitForEncoderDrain(encoder, highWater, signal, undefined, () => encodeError);
        if (encodeError) throw encodeError;
      }

      const t = i / fps;
      sceneRenderer.renderExportFrame(schedule, t, exportConfig.motionBlur, fps);

      const timestamp = Math.round((i * 1_000_000) / fps);
      const nextTimestamp = Math.round(((i + 1) * 1_000_000) / fps);
      const frame = new VideoFrame(canvas, {
        timestamp,
        duration: Math.max(1, nextTimestamp - timestamp),
      });

      encoder.encode(frame, { keyFrame: i % keyFrameInterval === 0 });
      frame.close();

      // Throttle UI progress updates to ~10 Hz (avoids React/backdrop-filter repaint storm!)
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
        onProgress({
          phase: 'rendering',
          currentFrame: i + 1,
          totalFrames,
          elapsedMs,
          etaMs,
          fpsRate: Math.round(smoothedFps),
          isHardware,
          usedWorker: false,
          encoderName: encoderLabel,
          encoderCodec: encoderConfig.codec,
          encoderHasAudio: willMuxAudio,
        });

        // Allow UI paint in foreground, use unthrottled MessageChannel when tab is hidden
        if (typeof document !== 'undefined' && document.hidden) {
          await fastYield.yieldTurn();
        } else {
          await new Promise((r) => setTimeout(r, 0));
        }
      }
    }

    const preMuxElapsed = performance.now() - startWallMs;
    onProgress({
      phase: 'muxing',
      currentFrame: totalFrames,
      totalFrames,
      elapsedMs: preMuxElapsed,
      etaMs: 0,
      fpsRate: Math.round(totalFrames / Math.max(0.001, preMuxElapsed / 1000)),
      isHardware,
      usedWorker: false,
      encoderName: encoderLabel,
      encoderCodec: encoderConfig.codec,
      encoderHasAudio: willMuxAudio,
    });

    // Overlap VideoEncoder flush with batched AAC encoding of pre-rendered stereo track
    const encodeAudioTask = async (): Promise<boolean> => {
      if (!audioEncoder || !audioConfig) return false;
      const audioBuffer = await audioPromise;
      if (!audioBuffer) {
        await encodeMinimalSilentAudio(audioEncoder, audioConfig.sampleRate);
        return false;
      }
      const ch0 = audioBuffer.getChannelData(0);
      const ch1 = audioBuffer.numberOfChannels > 1 ? audioBuffer.getChannelData(1) : ch0;
      await encodeAudioPcmToMuxer({
        audioEncoder,
        ch0,
        ch1,
        sampleRate: audioBuffer.sampleRate,
        getEncodeError: () => encodeError,
        signal,
      });
      return true;
    };

    const [, encodedAudio] = await Promise.all([encoder.flush(), encodeAudioTask()]);
    hasAudioEncoded = encodedAudio;
    if (encodeError) throw encodeError;
    muxer.finalize();
  } finally {
    fastYield.dispose();
    if (encoder.state !== 'closed') {
      encoder.close();
    }
    if (audioEncoder && audioEncoder.state !== 'closed') {
      audioEncoder.close();
    }
  }

  const blob = new Blob([target.buffer], { type: 'video/mp4' });
  const filename = buildExportFilename(exportConfig, width, height, schedule.duration, 'mp4');
  const durationMs = performance.now() - startWallMs;
  const finalFps = Math.round(totalFrames / Math.max(0.001, durationMs / 1000));
  const finalLabel = formatEncoderLabel(encoderConfig.codec, isHardware, hasAudioEncoded, false);

  onProgress({
    phase: 'done',
    currentFrame: totalFrames,
    totalFrames,
    elapsedMs: durationMs,
    etaMs: 0,
    fpsRate: finalFps,
    isHardware,
    usedWorker: false,
    encoderName: finalLabel,
    encoderCodec: encoderConfig.codec,
    encoderHasAudio: hasAudioEncoded,
  });

  return {
    blob,
    filename,
    width,
    height,
    fps,
    totalFrames,
    durationMs,
    usedWebCodecs: true,
    usedWorker: false,
    isHardware,
    hasAudio: hasAudioEncoded,
  };
}

async function exportViaMediaRecorder(args: {
  sceneRenderer: SliceSceneRenderer;
  schedule: TimelineSchedule;
  exportConfig: ExportConfig;
  audioPromise: Promise<AudioBuffer | null>;
  bitrate: number;
  width: number;
  height: number;
  fps: number;
  totalFrames: number;
  startWallMs: number;
  signal: AbortSignal;
  onProgress: (p: ExportProgress) => void;
}): Promise<ExportResult> {
  const {
    sceneRenderer,
    schedule,
    exportConfig,
    audioPromise,
    bitrate,
    width,
    height,
    fps,
    totalFrames,
    startWallMs,
    signal,
    onProgress,
  } = args;

  const canvas = sceneRenderer.renderer.domElement;
  const videoStream = canvas.captureStream(0);
  const track = videoStream.getVideoTracks()[0] as MediaStreamTrack & {
    requestFrame?: () => void;
  };

  // Attach offline-rendered stereo audio track if available and supported by the browser
  let audioCtx: AudioContext | null = null;
  let audioSource: AudioBufferSourceNode | null = null;
  let audioDest: MediaStreamAudioDestinationNode | null = null;
  let hasAudio = false;

  const audioBuffer = await audioPromise;
  if (signal.aborted) {
    for (const t of videoStream.getTracks()) t.stop();
    throw new DOMException('Export cancelled', 'AbortError');
  }

  let combinedStream: MediaStream = videoStream;
  if (audioBuffer && typeof window !== 'undefined') {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (AudioCtx) {
      try {
        audioCtx = new AudioCtx({ sampleRate: audioBuffer.sampleRate });
        if (audioCtx.state === 'suspended') {
          await audioCtx.resume();
        }
        audioDest = audioCtx.createMediaStreamDestination();
        audioSource = audioCtx.createBufferSource();
        audioSource.buffer = audioBuffer;
        audioSource.connect(audioDest);
        const audioTrack = audioDest.stream.getAudioTracks()[0];
        if (audioTrack) {
          combinedStream = new MediaStream([track, audioTrack]);
          hasAudio = true;
        }
      } catch {
        // Gracefully fall back to video-only recording if AudioContext capture is blocked
        if (audioCtx) {
          void audioCtx.close();
          audioCtx = null;
        }
        audioSource = null;
        audioDest = null;
        combinedStream = videoStream;
        hasAudio = false;
      }
    }
  }

  const audioMimeCandidates = [
    'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
    'video/mp4',
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm',
  ];
  const videoOnlyMimeCandidates = [
    'video/mp4;codecs=avc1.42E01E',
    'video/mp4',
    'video/webm;codecs=vp9',
    'video/webm;codecs=vp8',
    'video/webm',
  ];

  const pickMime = (list: string[]) =>
    list.find((m) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(m)) ??
    'video/webm';

  let mimeType = pickMime(hasAudio ? audioMimeCandidates : videoOnlyMimeCandidates);
  let recorder: MediaRecorder;
  try {
    recorder = new MediaRecorder(combinedStream, {
      mimeType,
      videoBitsPerSecond: bitrate,
      ...(hasAudio ? { audioBitsPerSecond: 192_000 } : {}),
    });
  } catch {
    // Fallback to video-only MediaRecorder if container rejects audio+video combination
    hasAudio = false;
    audioSource = null;
    if (audioCtx) {
      void audioCtx.close();
      audioCtx = null;
    }
    combinedStream = videoStream;
    mimeType = pickMime(videoOnlyMimeCandidates);
    recorder = new MediaRecorder(combinedStream, {
      mimeType,
      videoBitsPerSecond: bitrate,
    });
  }

  const chunks: BlobPart[] = [];
  recorder.ondataavailable = (e) => {
    if (e.data && e.data.size > 0) chunks.push(e.data);
  };

  const stopped = new Promise<void>((resolve) => {
    recorder.onstop = () => resolve();
  });

  try {
    recorder.start();
    if (hasAudio && audioSource && audioCtx) {
      audioSource.start(audioCtx.currentTime);
    }

    const recordStartWall = performance.now();
    const frameIntervalMs = 1000 / fps;
    let lastReportWall = performance.now();

    for (let i = 0; i < totalFrames; i++) {
      if (signal.aborted) {
        if (recorder.state !== 'inactive') {
          recorder.stop();
          await stopped;
        }
        onProgress({
          phase: 'cancelled',
          currentFrame: i,
          totalFrames,
          elapsedMs: performance.now() - startWallMs,
          etaMs: 0,
        });
        throw new DOMException('Export cancelled', 'AbortError');
      }

      const t = i / fps;
      sceneRenderer.renderExportFrame(schedule, t, exportConfig.motionBlur, fps);
      track.requestFrame?.();

      const now = performance.now();
      if (now - lastReportWall >= 100 || i === totalFrames - 1) {
        lastReportWall = now;
        const elapsedMs = now - startWallMs;
        const avg = elapsedMs / Math.max(1, i + 1);
        onProgress({
          phase: 'rendering',
          currentFrame: i + 1,
          totalFrames,
          elapsedMs,
          etaMs: avg * (totalFrames - 1 - i),
          fpsRate: Math.round((i + 1) / Math.max(0.001, elapsedMs / 1000)),
          isHardware: false,
          usedWorker: false,
          encoderName: `MediaRecorder (${mimeType.split(';')[0]}${hasAudio ? '+Audio' : ''})`,
          encoderHasAudio: hasAudio,
          mediaRecorderMime: mimeType.split(';')[0],
        });
      }

      // Pace capture against wall-clock schedule so MediaRecorder timestamps match intended playback speed
      const targetWall = recordStartWall + (i + 1) * frameIntervalMs;
      const waitMs = targetWall - performance.now();
      if (waitMs > 1) {
        await new Promise((r) => setTimeout(r, Math.min(50, waitMs)));
      } else if (i % 4 === 0) {
        await new Promise((r) => setTimeout(r, 0));
      }
    }

    if (recorder.state !== 'inactive') {
      recorder.stop();
      await stopped;
    }
  } finally {
    try {
      audioSource?.stop();
      audioSource?.disconnect();
    } catch {
      // ignore if already stopped
    }
    if (audioCtx) {
      void audioCtx.close();
    }
    for (const t of combinedStream.getTracks()) {
      t.stop();
    }
  }

  const isMp4 = mimeType.includes('mp4');
  const blob = new Blob(chunks, { type: mimeType });
  const filename = buildExportFilename(
    exportConfig,
    width,
    height,
    schedule.duration,
    isMp4 ? 'mp4' : 'webm',
  );
  const durationMs = performance.now() - startWallMs;

  onProgress({
    phase: 'done',
    currentFrame: totalFrames,
    totalFrames,
    elapsedMs: durationMs,
    etaMs: 0,
    fpsRate: Math.round(totalFrames / Math.max(0.001, durationMs / 1000)),
    isHardware: false,
    usedWorker: false,
    encoderName: `MediaRecorder (${mimeType.split(';')[0]}${hasAudio ? '+Audio' : ''})`,
    encoderHasAudio: hasAudio,
    mediaRecorderMime: mimeType.split(';')[0],
  });

  return {
    blob,
    filename,
    width,
    height,
    fps,
    totalFrames,
    durationMs,
    usedWebCodecs: false,
    usedWorker: false,
    isHardware: false,
    hasAudio,
  };
}

export function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
