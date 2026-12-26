import { ArrayBufferTarget, Muxer } from 'mp4-muxer';
import type {
  MainToWorkerMessage,
  SerializedDecoderConfig,
  WorkerStartPayload,
  WorkerTimingStats,
  WorkerToMainMessage,
} from './exportWorker';
import {
  loadHandAssetImages,
  loadLeftHandAssetImages,
  type PreprocessedHandData,
} from './handAssets';
import { extractSquareRgbaPixels } from './imagePyramid';
import { loadMaterialDetailImage } from './materialAssets';
import type { PreloadedSceneAssets, SliceSceneRenderer } from './renderer';
import { renderOfflineAudioTrack } from './soundEngine';
import { CUSTOM_TABLE_PBR, loadPresetTableImage } from './tableAssets';
import { evaluateShutterProbe, type EvaluateTimelineOptions } from './timeline';
import type {
  ExportAudioBackend,
  ExportConfig,
  ExportPerfBreakdown,
  ExportProgress,
  ExportRenderPathCounts,
  ExportSegmentPerf,
  SoundStyle,
  TimelineSchedule,
  TurnMode,
} from './types';
import {
  buildExportFilename,
  computeExportBitrate,
  createFastYield,
  encodeAndMuxAudioPcm,
  findSupportedVideoConfig,
  formatEncoderLabel,
  getExportDimensions,
  getExportRuntimeHints,
  getRecommendedEncoderHighWater,
  getRecommendedWorkerCount,
  getWorkerCountOverride,
  isPerfDiagnosticsEnabled,
  isWebCodecsSupported,
  resolveExportAudioPlan,
  waitForEncoderDrain,
  type EncodedAudioMuxResult,
  type ExportAudioPlan,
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
  audioBackend: ExportAudioBackend;
  perf?: ExportPerfBreakdown;
}

function roundMs(ms: number): number {
  return Math.round(ms * 10) / 10;
}

function emptyRenderPathCounts(): ExportRenderPathCounts {
  return {
    singleDirect: 0,
    singleRt: 0,
    splitDirect: 0,
    splitOverlap: 0,
    fullMulti: 0,
    totalSamples: 0,
  };
}

function mergeRenderPathCounts(list: ExportRenderPathCounts[]): ExportRenderPathCounts {
  const out = emptyRenderPathCounts();
  for (const item of list) {
    out.singleDirect += item.singleDirect;
    out.singleRt += item.singleRt;
    out.splitDirect += item.splitDirect;
    out.splitOverlap += item.splitOverlap;
    out.fullMulti += item.fullMulti;
    out.totalSamples += item.totalSamples;
  }
  return out;
}

function publishExportPerf(perf: ExportPerfBreakdown): void {
  try {
    (globalThis as unknown as { __sliceExportPerf?: ExportPerfBreakdown }).__sliceExportPerf = perf;
    if (isPerfDiagnosticsEnabled()) {
      console.info('[SlicePerf]', JSON.stringify(perf));
    }
  } catch {
    // ignore diagnostics publish errors
  }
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

interface WakeLockSentinelLike {
  released?: boolean;
  release: () => Promise<void>;
}

/**
 * Silently holds a Screen Wake Lock during export so mobile devices do not auto-lock
 * mid-render and kill the GPU/VideoEncoder session. No-op when unsupported.
 */
function acquireExportWakeLock(): { release: () => void } {
  if (typeof navigator === 'undefined') return { release: () => {} };
  const wakeLockApi = (
    navigator as unknown as {
      wakeLock?: { request: (type: 'screen') => Promise<WakeLockSentinelLike> };
    }
  ).wakeLock;
  if (!wakeLockApi || typeof wakeLockApi.request !== 'function') {
    return { release: () => {} };
  }

  let released = false;
  let sentinel: WakeLockSentinelLike | null = null;

  const requestLock = () => {
    if (released) return;
    void wakeLockApi
      .request('screen')
      .then((s) => {
        if (released) {
          void s.release().catch(() => {});
          return;
        }
        sentinel = s;
      })
      .catch(() => {
        // Ignore permission/low-battery rejection silently
      });
  };

  const onVisibilityChange = () => {
    if (!released && typeof document !== 'undefined' && document.visibilityState === 'visible') {
      requestLock();
    }
  };

  requestLock();
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', onVisibilityChange);
  }

  return {
    release: () => {
      if (released) return;
      released = true;
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibilityChange);
      }
      const active = sentinel;
      sentinel = null;
      if (active && !active.released) {
        void active.release().catch(() => {});
      }
    },
  };
}

function clonePreprocessedHandData(
  src: PreprocessedHandData | null | undefined,
): PreprocessedHandData | null {
  if (!src) return null;
  return {
    data: src.data.slice(),
    width: src.width,
    height: src.height,
    uvBounds: src.uvBounds,
  };
}

interface WorkerAssetSources {
  baseSourceRgba: Uint8ClampedArray;
  tableImgSource: HTMLCanvasElement | HTMLImageElement | null | undefined;
  tablePbrParams?: readonly [number, number, number, number];
  tableBgHex?: number;
  rightHandColorData?: PreprocessedHandData | null;
  rightHandShadowImg?: HTMLImageElement | null;
  leftHandColorData?: PreprocessedHandData | null;
  leftHandShadowImg?: HTMLImageElement | null;
  matDetailImg?: HTMLImageElement | null;
}

async function loadWorkerAssetSources(
  sceneRenderer: SliceSceneRenderer,
  croppedCanvas: HTMLCanvasElement,
  schedule: TimelineSchedule,
): Promise<WorkerAssetSources> {
  const cfg = sceneRenderer.getSceneConfigSnapshot();
  const baseSourceRgba = extractSquareRgbaPixels(croppedCanvas, schedule.maxGrid);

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

  return {
    baseSourceRgba,
    tableImgSource: customTable ? customTable.canvas : presetTable?.img,
    tablePbrParams: customTable ? CUSTOM_TABLE_PBR : presetTable?.meta.pbrParams,
    tableBgHex: customTable ? customTable.bgHex : presetTable?.meta.bgHex,
    rightHandColorData: rightHand?.colorData ?? null,
    rightHandShadowImg: rightHand?.shadowImg ?? null,
    leftHandColorData: leftHand?.colorData ?? null,
    leftHandShadowImg: leftHand?.shadowImg ?? null,
    matDetailImg: matDetail?.img ?? null,
  };
}

async function instantiateWorkerAssets(
  sources: WorkerAssetSources,
  cloneRgba: boolean,
): Promise<{
  sourceRgba: Uint8ClampedArray;
  preloadedAssets: PreloadedSceneAssets;
  transferables: Transferable[];
}> {
  const [tableBitmap, handShadowBitmap, leftHandShadowBitmap, matDetailBitmap] = await Promise.all([
    createSafeBitmap(sources.tableImgSource),
    createSafeBitmap(sources.rightHandShadowImg),
    createSafeBitmap(sources.leftHandShadowImg),
    createSafeBitmap(sources.matDetailImg),
  ]);

  const sourceRgba = cloneRgba
    ? new Uint8ClampedArray(sources.baseSourceRgba)
    : sources.baseSourceRgba;
  const handColorData = clonePreprocessedHandData(sources.rightHandColorData);
  const leftHandColorData = clonePreprocessedHandData(sources.leftHandColorData);

  const preloadedAssets: PreloadedSceneAssets = {
    tableBitmap,
    tablePbrParams: sources.tablePbrParams,
    tableBgHex: sources.tableBgHex,
    handColorData,
    handShadowBitmap,
    leftHandColorData,
    leftHandShadowBitmap,
    matDetailBitmap,
  };

  const transferables: Transferable[] = [sourceRgba.buffer];
  if (tableBitmap) transferables.push(tableBitmap);
  if (handColorData) transferables.push(handColorData.data.buffer);
  if (handShadowBitmap) transferables.push(handShadowBitmap);
  if (leftHandColorData) transferables.push(leftHandColorData.data.buffer);
  if (leftHandShadowBitmap) transferables.push(leftHandShadowBitmap);
  if (matDetailBitmap) transferables.push(matDetailBitmap);

  return { sourceRgba, preloadedAssets, transferables };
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
  const sources = await loadWorkerAssetSources(sceneRenderer, croppedCanvas, schedule);
  return instantiateWorkerAssets(sources, false);
}

interface FrameSegmentSpec {
  index: number;
  startFrame: number;
  endFrame: number;
}

/**
 * Splits [0, totalFrames) into `workerCount` contiguous segments strictly aligned to GOP
 * `keyFrameInterval` boundaries, using exact DP to minimize the heaviest segment's estimated
 * GPU render weight (full-scene board-turn > split motion-blur > handless single-pass).
 */
function computeWeightedSegments(
  schedule: TimelineSchedule,
  totalFrames: number,
  fps: number,
  workerCount: number,
  keyFrameInterval: number,
  motionBlur: number,
  evalOpts: EvaluateTimelineOptions,
): FrameSegmentSpec[] {
  const gops: Array<{ start: number; end: number; weight: number }> = [];
  const halfShutter = motionBlur > 1 ? 0.325 / fps : 0;

  for (let s = 0; s < totalFrames; s += keyFrameInterval) {
    const e = Math.min(totalFrames, s + keyFrameInterval);
    const len = e - s;
    let weightSum = 0;
    const probeSamples = 3;
    for (let p = 0; p < probeSamples; p++) {
      const frameIdx = s + ((p + 0.5) / probeSamples) * len;
      const t = frameIdx / fps;
      const probeM = evaluateShutterProbe(schedule, t, evalOpts);
      if (motionBlur <= 1) {
        const handsVisible = probeM.knifeVisible || probeM.leftVisible;
        weightSum += handsVisible ? 1.0 : 0.72;
        continue;
      }
      const probeA = evaluateShutterProbe(schedule, Math.max(0, t - halfShutter), evalOpts);
      const probeB = evaluateShutterProbe(
        schedule,
        Math.min(schedule.duration, t + halfShutter),
        evalOpts,
      );
      const boardMoving =
        Math.abs(probeA.boardRotY - probeM.boardRotY) >= 1e-4 ||
        Math.abs(probeB.boardRotY - probeM.boardRotY) >= 1e-4;
      const handsVisible =
        probeA.knifeVisible ||
        probeM.knifeVisible ||
        probeB.knifeVisible ||
        probeA.leftVisible ||
        probeM.leftVisible ||
        probeB.leftVisible;

      // Blend dominant per-frame hardware-encode cost (~80%) with GPU render complexity (~20%)
      // so parallel workers finish nearly simultaneously without a frame-count straggler tail.
      if (boardMoving) {
        weightSum += 1.35;
      } else if (handsVisible) {
        weightSum += 1.12;
      } else {
        weightSum += 0.92;
      }
    }
    gops.push({ start: s, end: e, weight: (weightSum / probeSamples) * len });
  }

  const m = gops.length;
  const k = Math.max(1, Math.min(workerCount, m));
  if (k <= 1) {
    return [{ index: 0, startFrame: 0, endFrame: totalFrames }];
  }

  const prefix = new Float64Array(m + 1);
  for (let i = 0; i < m; i++) {
    prefix[i + 1] = prefix[i] + gops[i].weight;
  }

  // Exact minimax DP: dp[parts][endIdx] = min possible max-segment weight partitioning gops[0..endIdx) into `parts`
  const dp: Float64Array[] = Array.from({ length: k + 1 }, () =>
    new Float64Array(m + 1).fill(Number.POSITIVE_INFINITY),
  );
  const splitAt: Int32Array[] = Array.from({ length: k + 1 }, () => new Int32Array(m + 1));

  for (let i = 1; i <= m; i++) {
    dp[1][i] = prefix[i];
  }
  for (let parts = 2; parts <= k; parts++) {
    for (let i = parts; i <= m; i++) {
      let bestVal = Number.POSITIVE_INFINITY;
      let bestSplit = parts - 1;
      for (let j = parts - 1; j < i; j++) {
        const segW = prefix[i] - prefix[j];
        const cost = dp[parts - 1][j] > segW ? dp[parts - 1][j] : segW;
        if (cost < bestVal) {
          bestVal = cost;
          bestSplit = j;
        }
      }
      dp[parts][i] = bestVal;
      splitAt[parts][i] = bestSplit;
    }
  }

  const cuts = new Int32Array(k + 1);
  cuts[k] = m;
  let cur = m;
  for (let parts = k; parts >= 2; parts--) {
    cur = splitAt[parts][cur];
    cuts[parts - 1] = cur;
  }
  cuts[0] = 0;

  const segments: FrameSegmentSpec[] = [];
  for (let idx = 0; idx < k; idx++) {
    const firstGop = gops[cuts[idx]];
    const lastGop = gops[cuts[idx + 1] - 1];
    segments.push({
      index: idx,
      startFrame: firstGop.start,
      endFrame: lastGop.end,
    });
  }
  return segments;
}

function areDecoderConfigsCompatible(
  base: SerializedDecoderConfig | null,
  other: SerializedDecoderConfig | null,
): boolean {
  if (!base || !base.description || base.description.byteLength === 0) return false;
  if (!other || !other.description || other.description.byteLength === 0) return false;
  if (base.codec !== other.codec) return false;
  if (base.description.byteLength !== other.description.byteLength) return false;
  for (let i = 0; i < base.description.byteLength; i++) {
    if (base.description[i] !== other.description[i]) return false;
  }
  if (base.colorSpace?.primaries !== other.colorSpace?.primaries) return false;
  if (base.colorSpace?.transfer !== other.colorSpace?.transfer) return false;
  if (base.colorSpace?.matrix !== other.colorSpace?.matrix) return false;
  if (base.colorSpace?.fullRange !== other.colorSpace?.fullRange) return false;
  return true;
}

function toVideoDecoderConfig(cfg: SerializedDecoderConfig): VideoDecoderConfig {
  const out: VideoDecoderConfig = {
    codec: cfg.codec,
  };
  if (cfg.codedWidth !== undefined) out.codedWidth = cfg.codedWidth;
  if (cfg.codedHeight !== undefined) out.codedHeight = cfg.codedHeight;
  if (cfg.displayAspectWidth !== undefined) out.displayAspectWidth = cfg.displayAspectWidth;
  if (cfg.displayAspectHeight !== undefined) out.displayAspectHeight = cfg.displayAspectHeight;
  if (cfg.description) {
    out.description = new Uint8Array(cfg.description);
  }
  if (cfg.colorSpace) {
    out.colorSpace = cfg.colorSpace;
  }
  return out;
}

interface CompletedSegmentData {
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

async function exportViaMultiWorker(args: {
  sceneRenderer: SliceSceneRenderer;
  croppedCanvas: HTMLCanvasElement;
  schedule: TimelineSchedule;
  exportConfig: ExportConfig;
  probedVideo: ProbedVideoConfig;
  audioPlan: ExportAudioPlan | null;
  audioPromise: Promise<AudioBuffer | null>;
  getAudioSynthMs: () => number;
  workerCount: number;
  startWallMs: number;
  signal: AbortSignal;
  onProgress: (p: ExportProgress) => void;
}): Promise<ExportResult> {
  const {
    sceneRenderer,
    croppedCanvas,
    schedule,
    exportConfig,
    probedVideo,
    audioPlan,
    audioPromise,
    getAudioSynthMs,
    workerCount,
    startWallMs,
    signal,
    onProgress,
  } = args;

  const { width, height } = getExportDimensions(exportConfig.aspectRatio, exportConfig.resolution);
  const fps = exportConfig.fps;
  const totalFrames = Math.max(1, Math.round(schedule.duration * fps));
  const keyFrameInterval = fps * 2;
  const sceneSnapshot = sceneRenderer.getSceneConfigSnapshot();
  const hints = getExportRuntimeHints();

  const segments = computeWeightedSegments(
    schedule,
    totalFrames,
    fps,
    workerCount,
    keyFrameInterval,
    exportConfig.motionBlur,
    {
      motionStyle: sceneSnapshot.motionStyle,
      materialStyle: sceneSnapshot.materialStyle,
      humanizeLevel: sceneSnapshot.humanizeLevel,
      turnMode: sceneSnapshot.turnMode,
      enableLeftHand: sceneSnapshot.enableLeftHand && sceneSnapshot.handStyle !== 'real-knife',
    },
  );
  const actualWorkers = segments.length;
  if (actualWorkers <= 1) {
    const err = new Error('Clip too short for multi-worker segmentation') as Error & {
      multiWorkerFallback?: boolean;
    };
    err.multiWorkerFallback = true;
    throw err;
  }

  const assetSources = await loadWorkerAssetSources(sceneRenderer, croppedCanvas, schedule);
  if (signal.aborted) {
    throw new DOMException('Export cancelled', 'AbortError');
  }

  const workerBundles = await Promise.all(
    segments.map((_, idx) => instantiateWorkerAssets(assetSources, idx > 0)),
  );
  const transferredBundles = new Array<boolean>(actualWorkers).fill(false);
  const closeUntransferredBundles = () => {
    for (let j = 0; j < workerBundles.length; j++) {
      if (!transferredBundles[j]) {
        transferredBundles[j] = true;
        closePreloadedBitmaps(workerBundles[j].preloadedAssets);
      }
    }
  };

  if (signal.aborted) {
    closeUntransferredBundles();
    throw new DOMException('Export cancelled', 'AbortError');
  }

  const { config: encoderConfig, isHardware } = probedVideo;
  const willMuxAudio = Boolean(audioPlan);
  const encoderLabel = formatEncoderLabel(
    encoderConfig.codec,
    isHardware,
    willMuxAudio,
    true,
    audioPlan?.backend,
  );

  const localAbort = new AbortController();
  const workers: Worker[] = [];
  const terminatedWorkers = new Set<Worker>();

  const terminateSingleWorker = (w: Worker) => {
    if (terminatedWorkers.has(w)) return;
    terminatedWorkers.add(w);
    w.onmessage = null;
    w.onerror = null;
    try {
      w.terminate();
    } catch {
      // ignore
    }
  };

  const terminateAllWorkers = (graceful: boolean) => {
    if (!graceful) {
      for (const w of workers) terminateSingleWorker(w);
      return;
    }

    const alive = workers.filter((w) => !terminatedWorkers.has(w));
    if (alive.length === 0) return;

    let remaining = alive.length;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const finishOne = (w: Worker) => {
      if (terminatedWorkers.has(w)) return;
      terminateSingleWorker(w);
      remaining--;
      if (remaining <= 0 && timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
    };

    for (const w of alive) {
      w.onmessage = (ev: MessageEvent<WorkerToMainMessage>) => {
        if (
          ev.data?.type === 'cancelled' ||
          ev.data?.type === 'error' ||
          ev.data?.type === 'segment-done'
        ) {
          finishOne(w);
        }
      };
      w.onerror = () => finishOne(w);
      try {
        const msg: MainToWorkerMessage = { type: 'cancel' };
        w.postMessage(msg);
      } catch {
        finishOne(w);
      }
    }

    if (remaining > 0) {
      timer = setTimeout(() => {
        timer = null;
        for (const w of alive) terminateSingleWorker(w);
      }, 400);
    }
  };

  try {
    const target = new ArrayBufferTarget();
    const muxer = new Muxer({
      target,
      video: {
        codec: 'avc',
        width,
        height,
      },
      audio:
        willMuxAudio && audioPlan
          ? {
              codec: 'aac',
              numberOfChannels: audioPlan.numberOfChannels,
              sampleRate: audioPlan.sampleRate,
            }
          : undefined,
      fastStart: 'in-memory',
      firstTimestampBehavior: 'offset',
    });

    const maxDurationUs = Math.round(schedule.duration * 1_000_000);
    const encodeAudioTask: Promise<EncodedAudioMuxResult> =
      willMuxAudio && audioPlan
        ? audioPromise.then((audioBuffer) => {
            if (signal.aborted || localAbort.signal.aborted) {
              throw new DOMException('Export cancelled', 'AbortError');
            }
            const ch0 = audioBuffer ? audioBuffer.getChannelData(0) : null;
            const ch1 = audioBuffer
              ? audioBuffer.numberOfChannels > 1
                ? audioBuffer.getChannelData(1)
                : ch0
              : null;
            return encodeAndMuxAudioPcm({
              muxer,
              audioPlan,
              ch0,
              ch1,
              sourceSampleRate: audioBuffer?.sampleRate ?? 0,
              maxDurationUs,
              signal: localAbort.signal,
              isAborted: () => signal.aborted || localAbort.signal.aborted,
            });
          })
        : Promise.resolve({ hasAudio: false, actualBackend: 'none' });
    encodeAudioTask.catch(() => {});

    try {
      for (let i = 0; i < actualWorkers; i++) {
        workers.push(
          new Worker(new URL('./exportWorker.ts', import.meta.url), {
            type: 'module',
          }),
        );
      }
    } catch (cause) {
      terminateAllWorkers(false);
      const err = (cause instanceof Error ? cause : new Error(String(cause))) as Error & {
        multiWorkerFallback?: boolean;
      };
      err.multiWorkerFallback = true;
      throw err;
    }

    const prepareWallDoneMs = performance.now();
    const completedBySeg = new Int32Array(actualWorkers);
    const completedResults: Array<CompletedSegmentData | null> = new Array(actualWorkers).fill(
      null,
    );
    let lastReportWall = performance.now();
    let lastReportedSum = 0;
    let smoothedFps = 0;

    const allSegments = await new Promise<CompletedSegmentData[]>((resolve, reject) => {
      let settled = false;
      let doneCount = 0;

      const failAll = (err: Error, gracefulCancel = false) => {
        if (settled) return;
        settled = true;
        signal.removeEventListener('abort', handleAbort);
        localAbort.abort();
        closeUntransferredBundles();
        terminateAllWorkers(gracefulCancel);
        reject(err);
      };

      const handleAbort = () => {
        failAll(new DOMException('Export cancelled', 'AbortError'), true);
      };

      signal.addEventListener('abort', handleAbort, { once: true });

      const reportAggregatedProgress = (force = false) => {
        const now = performance.now();
        let sum = 0;
        for (let idx = 0; idx < actualWorkers; idx++) {
          sum += completedBySeg[idx];
        }
        if (!force && now - lastReportWall < 350 && sum < totalFrames) return;
        const dtSec = (now - lastReportWall) / 1000;
        const elapsedMs = now - startWallMs;
        if (dtSec >= 0.05) {
          const instantFps = (sum - lastReportedSum) / dtSec;
          smoothedFps = smoothedFps > 0 ? smoothedFps * 0.6 + instantFps * 0.4 : instantFps;
        } else if (smoothedFps <= 0) {
          smoothedFps = sum / Math.max(0.001, elapsedMs / 1000);
        }
        lastReportWall = now;
        lastReportedSum = sum;

        const avgPerFrame = elapsedMs / Math.max(1, sum);
        const etaMs = avgPerFrame * Math.max(0, totalFrames - sum);

        onProgress({
          phase: 'rendering',
          currentFrame: sum,
          totalFrames,
          elapsedMs,
          etaMs,
          fpsRate: Math.round(smoothedFps),
          isHardware,
          usedWorker: true,
          encoderName: encoderLabel,
          encoderCodec: encoderConfig.codec,
          encoderHasAudio: willMuxAudio,
          encoderAudioBackend: audioPlan?.backend ?? 'none',
        });
      };

      for (let idx = 0; idx < actualWorkers; idx++) {
        const worker = workers[idx];
        const seg = segments[idx];
        const bundle = workerBundles[idx];

        worker.onmessage = (ev: MessageEvent<WorkerToMainMessage>) => {
          if (settled) return;
          const msg = ev.data;

          if (msg.type === 'segment-progress') {
            completedBySeg[msg.segmentIndex] = msg.completedFrames;
            reportAggregatedProgress(false);
            return;
          }

          if (msg.type === 'segment-done') {
            completedBySeg[msg.segmentIndex] = seg.endFrame - seg.startFrame;
            completedResults[msg.segmentIndex] = {
              segmentIndex: msg.segmentIndex,
              startFrame: msg.startFrame,
              endFrame: msg.endFrame,
              concatBuffer: msg.concatBuffer,
              types: msg.types,
              timestamps: msg.timestamps,
              durations: msg.durations,
              sizes: msg.sizes,
              decoderConfig: msg.decoderConfig,
              perf: msg.perf,
            };
            doneCount++;
            reportAggregatedProgress(doneCount === actualWorkers);
            if (doneCount === actualWorkers) {
              settled = true;
              signal.removeEventListener('abort', handleAbort);
              terminateAllWorkers(false);
              resolve(completedResults as CompletedSegmentData[]);
            }
            return;
          }

          if (msg.type === 'cancelled') {
            failAll(new DOMException('Export cancelled', 'AbortError'), true);
            return;
          }

          if (msg.type === 'error') {
            const err = new Error(
              `Segment worker #${idx} failed: ${msg.message}`,
            ) as Error & { multiWorkerFallback?: boolean };
            err.multiWorkerFallback = true;
            failAll(err, false);
          }
        };

        worker.onerror = (ev) => {
          if (settled) return;
          const err = new Error(ev.message || `Segment worker #${idx} crashed`) as Error & {
            multiWorkerFallback?: boolean;
          };
          err.multiWorkerFallback = true;
          failAll(err, false);
        };

        const startPayload: WorkerStartPayload = {
          mode: 'segment',
          segmentIndex: seg.index,
          startFrame: seg.startFrame,
          endFrame: seg.endFrame,
          keyFrameInterval,
          schedule,
          exportConfig,
          probedVideo,
          audioPlan: null,
          scene: sceneSnapshot,
          sourceRgba: bundle.sourceRgba,
          preloadedAssets: bundle.preloadedAssets,
        };

        try {
          const startMsg: MainToWorkerMessage = { type: 'start', payload: startPayload };
          worker.postMessage(startMsg, bundle.transferables);
          transferredBundles[idx] = true;
        } catch (cause) {
          const err = (cause instanceof Error ? cause : new Error(String(cause))) as Error & {
            multiWorkerFallback?: boolean;
          };
          err.multiWorkerFallback = true;
          failAll(err, false);
          return;
        }
      }
    });

    if (signal.aborted) {
      throw new DOMException('Export cancelled', 'AbortError');
    }

    // Strict SPS/PPS (avcC), IDR keyframe boundary, and frame-count verification before lossless raw-chunk muxing
    const baseCfg = allSegments[0]?.decoderConfig ?? null;
    for (let s = 0; s < allSegments.length; s++) {
      const seg = allSegments[s];
      const expectedCount = seg.endFrame - seg.startFrame;
      if (seg.timestamps.length !== expectedCount || seg.types.length !== expectedCount) {
        const err = new Error(
          `Segment #${s} chunk count mismatch (${seg.timestamps.length} != ${expectedCount})`,
        ) as Error & { multiWorkerFallback?: boolean };
        err.multiWorkerFallback = true;
        throw err;
      }
      if (seg.types[0] !== 1) {
        const err = new Error(
          `Segment #${s} boundary chunk is not an IDR keyframe`,
        ) as Error & { multiWorkerFallback?: boolean };
        err.multiWorkerFallback = true;
        throw err;
      }
      if (!areDecoderConfigsCompatible(baseCfg, seg.decoderConfig)) {
        const err = new Error(
          `Segment #${s} H.264 avcC (SPS/PPS) mismatch across parallel encoders`,
        ) as Error & { multiWorkerFallback?: boolean };
        err.multiWorkerFallback = true;
        throw err;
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
      usedWorker: true,
      encoderName: encoderLabel,
      encoderCodec: encoderConfig.codec,
      encoderHasAudio: willMuxAudio,
      encoderAudioBackend: audioPlan?.backend ?? 'none',
    });

    const tMux0 = performance.now();
    const firstMeta: EncodedVideoChunkMetadata = {
      decoderConfig: toVideoDecoderConfig(baseCfg!),
    };
    let lastMuxTimestamp = -1;

    for (let s = 0; s < allSegments.length; s++) {
      const seg = allSegments[s];
      const fullBytes = new Uint8Array(seg.concatBuffer);
      let byteOffset = 0;
      for (let k = 0; k < seg.sizes.length; k++) {
        const size = seg.sizes[k];
        const ts = seg.timestamps[k];
        if (ts <= lastMuxTimestamp) {
          const err = new Error(
            `Non-monotonic timestamp across segment #${s} (${ts} <= ${lastMuxTimestamp})`,
          ) as Error & { multiWorkerFallback?: boolean };
          err.multiWorkerFallback = true;
          throw err;
        }
        if (byteOffset + size > fullBytes.byteLength) {
          const err = new Error(
            `Corrupted segment #${s} byte range (${byteOffset + size} > ${fullBytes.byteLength})`,
          ) as Error & { multiWorkerFallback?: boolean };
          err.multiWorkerFallback = true;
          throw err;
        }
        lastMuxTimestamp = ts;
        const chunkBytes = fullBytes.subarray(byteOffset, byteOffset + size);
        byteOffset += size;
        muxer.addVideoChunkRaw(
          chunkBytes,
          seg.types[k] === 1 ? 'key' : 'delta',
          ts,
          seg.durations[k],
          s === 0 && k === 0 ? firstMeta : undefined,
        );
      }
    }

    const audioResult = await encodeAudioTask;
    const hasAudioEncoded = audioResult.hasAudio;
    const actualAudioBackend = audioResult.actualBackend;
    if (signal.aborted) {
      throw new DOMException('Export cancelled', 'AbortError');
    }

    muxer.finalize();
    const muxElapsedMs = performance.now() - tMux0;
    const durationMs = performance.now() - startWallMs;
    const finalFps = Math.round(totalFrames / Math.max(0.001, durationMs / 1000));
    const finalLabel = formatEncoderLabel(
      encoderConfig.codec,
      isHardware,
      hasAudioEncoded,
      true,
      actualAudioBackend,
    );

    const segmentPerfs: ExportSegmentPerf[] = allSegments.map((seg) => ({
      index: seg.segmentIndex,
      startFrame: seg.startFrame,
      endFrame: seg.endFrame,
      elapsedMs: roundMs(seg.perf.elapsedMs),
      renderMs: roundMs(seg.perf.renderMs),
      videoFrameMs: roundMs(seg.perf.videoFrameMs),
      encodeCallMs: roundMs(seg.perf.encodeCallMs),
      queueWaitMs: roundMs(seg.perf.queueWaitMs),
      flushMs: roundMs(seg.perf.flushMs),
    }));

    const perf: ExportPerfBreakdown = {
      mode: 'multi-worker',
      workerCount: actualWorkers,
      width,
      height,
      fps,
      totalFrames,
      motionBlur: exportConfig.motionBlur,
      materialStyle: sceneSnapshot.materialStyle,
      isMobileDevice: hints.isMobileDevice,
      isHardware,
      encoderCodec: encoderConfig.codec,
      hasAudio: hasAudioEncoded,
      audioBackend: actualAudioBackend,
      totalMs: roundMs(durationMs),
      prepareMs: roundMs(
        prepareWallDoneMs -
          startWallMs +
          Math.max(...allSegments.map((s) => s.perf.prepareMs)),
      ),
      audioSynthMs: roundMs(getAudioSynthMs()),
      renderMs: roundMs(allSegments.reduce((acc, s) => acc + s.perf.renderMs, 0)),
      videoFrameMs: roundMs(allSegments.reduce((acc, s) => acc + s.perf.videoFrameMs, 0)),
      encodeCallMs: roundMs(allSegments.reduce((acc, s) => acc + s.perf.encodeCallMs, 0)),
      queueWaitMs: roundMs(allSegments.reduce((acc, s) => acc + s.perf.queueWaitMs, 0)),
      flushMuxMs: roundMs(muxElapsedMs + Math.max(...allSegments.map((s) => s.perf.flushMs))),
      renderPaths: mergeRenderPathCounts(allSegments.map((s) => s.perf.renderPaths)),
      segments: segmentPerfs,
    };
    publishExportPerf(perf);

    onProgress({
      phase: 'done',
      currentFrame: totalFrames,
      totalFrames,
      elapsedMs: durationMs,
      etaMs: 0,
      fpsRate: finalFps,
      isHardware,
      usedWorker: true,
      encoderName: finalLabel,
      encoderCodec: encoderConfig.codec,
      encoderHasAudio: hasAudioEncoded,
      encoderAudioBackend: actualAudioBackend,
      perf,
    });

    return {
      blob: new Blob([target.buffer], { type: 'video/mp4' }),
      filename: buildExportFilename(exportConfig, width, height, schedule.duration, 'mp4'),
      width,
      height,
      fps,
      totalFrames,
      durationMs,
      usedWebCodecs: true,
      usedWorker: true,
      isHardware,
      hasAudio: hasAudioEncoded,
      audioBackend: actualAudioBackend,
      perf,
    };
  } finally {
    localAbort.abort();
    closeUntransferredBundles();
  }
}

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

async function exportViaWorker(args: {
  sceneRenderer: SliceSceneRenderer;
  croppedCanvas: HTMLCanvasElement;
  schedule: TimelineSchedule;
  exportConfig: ExportConfig;
  probedVideo: ProbedVideoConfig;
  audioPlan: ExportAudioPlan | null;
  audioPromise: Promise<AudioBuffer | null>;
  getAudioSynthMs: () => number;
  startWallMs: number;
  signal: AbortSignal;
  onProgress: (p: ExportProgress) => void;
}): Promise<ExportResult> {
  const {
    sceneRenderer,
    croppedCanvas,
    schedule,
    exportConfig,
    probedVideo,
    audioPlan,
    audioPromise,
    getAudioSynthMs,
    startWallMs,
    signal,
    onProgress,
  } = args;

  const sceneSnapshot = sceneRenderer.getSceneConfigSnapshot();
  const hints = getExportRuntimeHints();
  const { sourceRgba, preloadedAssets, transferables } = await prepareWorkerAssets(
    sceneRenderer,
    croppedCanvas,
    schedule,
  );
  const mainPrepareMs = performance.now() - startWallMs;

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
        const totalDurationMs = performance.now() - startWallMs;
        const finalFps = Math.round(msg.totalFrames / Math.max(0.001, totalDurationMs / 1000));
        const perf: ExportPerfBreakdown = {
          mode: 'worker',
          workerCount: 1,
          width: msg.width,
          height: msg.height,
          fps: msg.fps,
          totalFrames: msg.totalFrames,
          motionBlur: exportConfig.motionBlur,
          materialStyle: sceneSnapshot.materialStyle,
          isMobileDevice: hints.isMobileDevice,
          isHardware: msg.isHardware,
          encoderCodec: msg.encoderCodec,
          hasAudio: msg.hasAudio,
          audioBackend: msg.audioBackend,
          totalMs: roundMs(totalDurationMs),
          prepareMs: roundMs(mainPrepareMs + msg.perf.prepareMs),
          audioSynthMs: roundMs(getAudioSynthMs()),
          renderMs: roundMs(msg.perf.renderMs),
          videoFrameMs: roundMs(msg.perf.videoFrameMs),
          encodeCallMs: roundMs(msg.perf.encodeCallMs),
          queueWaitMs: roundMs(msg.perf.queueWaitMs),
          flushMuxMs: roundMs(msg.perf.flushMs),
          renderPaths: msg.perf.renderPaths,
        };
        publishExportPerf(perf);
        onProgress({
          phase: 'done',
          currentFrame: msg.totalFrames,
          totalFrames: msg.totalFrames,
          elapsedMs: totalDurationMs,
          etaMs: 0,
          fpsRate: finalFps,
          isHardware: msg.isHardware,
          usedWorker: true,
          encoderName: msg.encoderName,
          encoderCodec: msg.encoderCodec,
          encoderHasAudio: msg.hasAudio,
          encoderAudioBackend: msg.audioBackend,
          perf,
        });
        cleanup();
        resolve({
          blob: new Blob([msg.buffer], { type: 'video/mp4' }),
          filename: msg.filename,
          width: msg.width,
          height: msg.height,
          fps: msg.fps,
          totalFrames: msg.totalFrames,
          durationMs: totalDurationMs,
          usedWebCodecs: true,
          usedWorker: true,
          isHardware: msg.isHardware,
          hasAudio: msg.hasAudio,
          audioBackend: msg.audioBackend,
          perf,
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
      audioPlan,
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

    if (audioPlan) {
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
  primedAudioContext?: AudioContext | null;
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
    primedAudioContext = null,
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

  const wakeLock = acquireExportWakeLock();
  let primedCtxConsumed = false;

  try {
    // Probe video & audio plans (native WebCodecs AAC -> lazy WASM AAC-LC fallback) and await textures in parallel
    const [probedVideo, audioPlan] = await Promise.all([
      findSupportedVideoConfig(width, height, fps, bitrate),
      resolveExportAudioPlan(soundStyle),
      sceneRenderer.waitForAssetsReady(),
    ]);

    if (signal.aborted) {
      throw new DOMException('Export cancelled', 'AbortError');
    }

    // Launch offline stereo audio synthesis immediately in parallel with GPU video rendering!
    // Always synthesize whenever soundStyle !== 'mute' across native WebCodecs, WASM AAC, and MediaRecorder.
    const activeAudioPlan = probedVideo && soundStyle !== 'mute' ? audioPlan : null;
    const shouldSynthesizeAudio = soundStyle !== 'mute';
    const audioSampleRate = activeAudioPlan?.sampleRate ?? 48000;
    let audioSynthMs = 0;
    const audioPromise: Promise<AudioBuffer | null> = shouldSynthesizeAudio
      ? (() => {
          const tAudio0 = performance.now();
          return renderOfflineAudioTrack(schedule, soundStyle, audioSampleRate, resolvedTurnMode)
            .then((buf) => {
              audioSynthMs = performance.now() - tAudio0;
              return buf;
            })
            .catch((err) => {
              audioSynthMs = performance.now() - tAudio0;
              console.warn('[SliceAudio] Offline audio render failed:', err);
              return null;
            });
        })()
      : Promise.resolve(null);
    const getAudioSynthMs = () => audioSynthMs;

    let lastReportedFrame = 0;
    const trackProgress = (p: ExportProgress) => {
      lastReportedFrame = p.currentFrame;
      onProgress(p);
    };

    // Fast path: Isolated OffscreenCanvas Web Worker(s) (zero UI jank, zero background-tab throttling!)
    if (probedVideo && croppedCanvas && canUseExportWorker()) {
      // Free idle preview RenderTargets (~15-45 MB VRAM) while Worker(s) hold their WebGL2 context(s)
      sceneRenderer.releaseTransientTargets();

      const runtimeHints = getExportRuntimeHints();
      const targetWorkers = getRecommendedWorkerCount(
        totalFrames,
        fps,
        runtimeHints,
        getWorkerCountOverride(),
      );

      if (targetWorkers > 1) {
        try {
          return await exportViaMultiWorker({
            sceneRenderer,
            croppedCanvas,
            schedule,
            exportConfig,
            probedVideo,
            audioPlan: activeAudioPlan,
            audioPromise,
            getAudioSynthMs,
            workerCount: targetWorkers,
            startWallMs,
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
          // Fall through seamlessly to single-worker export on any parallel init/avcC mismatch
          if (!(err as { multiWorkerFallback?: boolean })?.multiWorkerFallback) {
            throw err;
          }
        }
      }

      try {
        return await exportViaWorker({
          sceneRenderer,
          croppedCanvas,
          schedule,
          exportConfig,
          probedVideo,
          audioPlan: activeAudioPlan,
          audioPromise,
          getAudioSynthMs,
          startWallMs,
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
    sceneRenderer.setMsaaEnabled(false);
    sceneRenderer.resize(width, height, exportConfig.aspectRatio);
    sceneRenderer.resetExportStats();

    try {
      if (probedVideo) {
        return await exportViaWebCodecs({
          sceneRenderer,
          schedule,
          exportConfig,
          probedVideo,
          audioPlan: activeAudioPlan,
          audioPromise,
          getAudioSynthMs,
          width,
          height,
          fps,
          totalFrames,
          startWallMs,
          signal,
          onProgress: trackProgress,
        });
      }

      primedCtxConsumed = true;
      return await exportViaMediaRecorder({
        sceneRenderer,
        schedule,
        exportConfig,
        audioPromise,
        primedAudioContext,
        getAudioSynthMs,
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
      // Always restore preview MSAA and backing resolution
      sceneRenderer.setMsaaEnabled(true);
      sceneRenderer.resize(previewWidth, previewHeight, exportConfig.aspectRatio);
    }
  } finally {
    if (primedAudioContext && !primedCtxConsumed) {
      try {
        void primedAudioContext.close();
      } catch {
        // ignore close errors
      }
    }
    wakeLock.release();
  }
}

async function exportViaWebCodecs(args: {
  sceneRenderer: SliceSceneRenderer;
  schedule: TimelineSchedule;
  exportConfig: ExportConfig;
  probedVideo: ProbedVideoConfig;
  audioPlan: ExportAudioPlan | null;
  audioPromise: Promise<AudioBuffer | null>;
  getAudioSynthMs: () => number;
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
    audioPlan,
    audioPromise,
    getAudioSynthMs,
    width,
    height,
    fps,
    totalFrames,
    startWallMs,
    signal,
    onProgress,
  } = args;

  const { config: encoderConfig, isHardware } = probedVideo;
  const willMuxAudio = Boolean(audioPlan);
  const encoderLabel = formatEncoderLabel(
    encoderConfig.codec,
    isHardware,
    willMuxAudio,
    false,
    audioPlan?.backend,
  );

  const target = new ArrayBufferTarget();
  const muxer = new Muxer({
    target,
    video: {
      codec: 'avc',
      width,
      height,
    },
    audio:
      willMuxAudio && audioPlan
        ? {
            codec: 'aac',
            numberOfChannels: audioPlan.numberOfChannels,
            sampleRate: audioPlan.sampleRate,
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

  const { isMobileDevice } = getExportRuntimeHints();
  const canvas = sceneRenderer.renderer.domElement;
  const keyFrameInterval = fps * 2;
  const highWater = getRecommendedEncoderHighWater(width, height, isMobileDevice);
  const fastYield = createFastYield();
  const localAbort = new AbortController();
  const onParentAbort = () => localAbort.abort();
  signal.addEventListener('abort', onParentAbort, { once: true });

  const onContextLost = (ev: Event) => {
    ev.preventDefault();
    encodeError = new Error('WebGL context lost during export (keep app in foreground)');
    localAbort.abort();
  };
  canvas.addEventListener('webglcontextlost', onContextLost);

  const maxDurationUs = Math.round(schedule.duration * 1_000_000);
  // Start AAC audio encoding (native WebCodecs or lazy WASM AAC-LC fallback) as soon as offline synthesis completes
  const encodeAudioTask: Promise<EncodedAudioMuxResult> =
    willMuxAudio && audioPlan
      ? audioPromise.then((audioBuffer) => {
          if (signal.aborted || localAbort.signal.aborted) {
            throw new DOMException('Export cancelled', 'AbortError');
          }
          if (encodeError) throw encodeError;
          const ch0 = audioBuffer ? audioBuffer.getChannelData(0) : null;
          const ch1 = audioBuffer
            ? audioBuffer.numberOfChannels > 1
              ? audioBuffer.getChannelData(1)
              : ch0
            : null;
          return encodeAndMuxAudioPcm({
            muxer,
            audioPlan,
            ch0,
            ch1,
            sourceSampleRate: audioBuffer?.sampleRate ?? 0,
            maxDurationUs,
            signal: localAbort.signal,
            isAborted: () => signal.aborted,
          });
        })
      : Promise.resolve({ hasAudio: false, actualBackend: 'none' });
  encodeAudioTask.catch(() => {});

  let lastReportWall = performance.now();
  let lastReportFrame = 0;
  let smoothedFps = 0;
  let hasAudioEncoded = false;
  let actualAudioBackend: ExportAudioBackend = 'none';
  const prepareMs = performance.now() - startWallMs;
  let renderMs = 0;
  let videoFrameMs = 0;
  let encodeCallMs = 0;
  let queueWaitMs = 0;
  let flushMuxMs = 0;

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
        const tWait0 = performance.now();
        await waitForEncoderDrain(
          encoder,
          highWater,
          localAbort.signal,
          () => signal.aborted,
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
      const frame = new VideoFrame(canvas, {
        timestamp,
        duration: Math.max(1, nextTimestamp - timestamp),
      });
      const tVf1 = performance.now();
      videoFrameMs += tVf1 - tRender1;

      encoder.encode(frame, { keyFrame: i % keyFrameInterval === 0 });
      frame.close();
      encodeCallMs += performance.now() - tVf1;

      // Throttle UI progress updates to ~10 Hz (avoids React/backdrop-filter repaint storm!)
      const now = performance.now();
      if (now - lastReportWall >= 350 || i === totalFrames - 1) {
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
          encoderAudioBackend: audioPlan?.backend ?? 'none',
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
      encoderAudioBackend: audioPlan?.backend ?? 'none',
    });

    const tFlush0 = performance.now();
    const [, audioResult] = await Promise.all([encoder.flush(), encodeAudioTask]);
    hasAudioEncoded = audioResult.hasAudio;
    actualAudioBackend = audioResult.actualBackend;
    if (encodeError) throw encodeError;
    muxer.finalize();
    flushMuxMs = performance.now() - tFlush0;
  } finally {
    localAbort.abort();
    signal.removeEventListener('abort', onParentAbort);
    canvas.removeEventListener('webglcontextlost', onContextLost);
    fastYield.dispose();
    if (encoder.state !== 'closed') {
      encoder.close();
    }
  }

  const blob = new Blob([target.buffer], { type: 'video/mp4' });
  const filename = buildExportFilename(exportConfig, width, height, schedule.duration, 'mp4');
  const durationMs = performance.now() - startWallMs;
  const finalFps = Math.round(totalFrames / Math.max(0.001, durationMs / 1000));
  const finalLabel = formatEncoderLabel(
    encoderConfig.codec,
    isHardware,
    hasAudioEncoded,
    false,
    actualAudioBackend,
  );
  const perf: ExportPerfBreakdown = {
    mode: 'main-webcodecs',
    workerCount: 1,
    width,
    height,
    fps,
    totalFrames,
    motionBlur: exportConfig.motionBlur,
    materialStyle: sceneRenderer.getSceneConfigSnapshot().materialStyle,
    isMobileDevice,
    isHardware,
    encoderCodec: encoderConfig.codec,
    hasAudio: hasAudioEncoded,
    audioBackend: actualAudioBackend,
    totalMs: roundMs(durationMs),
    prepareMs: roundMs(prepareMs),
    audioSynthMs: roundMs(getAudioSynthMs()),
    renderMs: roundMs(renderMs),
    videoFrameMs: roundMs(videoFrameMs),
    encodeCallMs: roundMs(encodeCallMs),
    queueWaitMs: roundMs(queueWaitMs),
    flushMuxMs: roundMs(flushMuxMs),
    renderPaths: sceneRenderer.getExportStats(),
  };
  publishExportPerf(perf);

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
    encoderAudioBackend: actualAudioBackend,
    perf,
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
    audioBackend: actualAudioBackend,
    perf,
  };
}

async function exportViaMediaRecorder(args: {
  sceneRenderer: SliceSceneRenderer;
  schedule: TimelineSchedule;
  exportConfig: ExportConfig;
  audioPromise: Promise<AudioBuffer | null>;
  primedAudioContext?: AudioContext | null;
  getAudioSynthMs: () => number;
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
    primedAudioContext = null,
    getAudioSynthMs,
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
  let audioCtx: AudioContext | null = primedAudioContext;
  let audioSource: AudioBufferSourceNode | null = null;
  let audioDest: MediaStreamAudioDestinationNode | null = null;
  let hasAudio = false;

  const audioBuffer = await audioPromise;
  if (signal.aborted) {
    if (audioCtx) {
      try {
        void audioCtx.close();
      } catch {
        // ignore
      }
      audioCtx = null;
    }
    for (const t of videoStream.getTracks()) t.stop();
    throw new DOMException('Export cancelled', 'AbortError');
  }

  let combinedStream: MediaStream = videoStream;
  if (audioBuffer && typeof window !== 'undefined') {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (audioCtx || AudioCtx) {
      try {
        if (!audioCtx && AudioCtx) {
          audioCtx = new AudioCtx({ sampleRate: audioBuffer.sampleRate });
        }
        if (audioCtx && audioCtx.state === 'suspended') {
          await Promise.race([
            audioCtx.resume(),
            new Promise<void>((resolve) => setTimeout(resolve, 800)),
          ]);
        }
        if (audioCtx && audioCtx.state === 'running') {
          audioDest = audioCtx.createMediaStreamDestination();
          audioSource = audioCtx.createBufferSource();
          audioSource.buffer = audioBuffer;
          audioSource.connect(audioDest);
          const audioTrack = audioDest.stream.getAudioTracks()[0];
          if (audioTrack) {
            combinedStream = new MediaStream([track, audioTrack]);
            hasAudio = true;
          }
        } else if (audioCtx) {
          console.warn(
            `[SliceAudio] MediaRecorder AudioContext stayed '${audioCtx.state}' (mobile autoplay policy).`,
          );
          void audioCtx.close();
          audioCtx = null;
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
  } else if (audioCtx) {
    void audioCtx.close();
    audioCtx = null;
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

  let prepareMs = 0;
  let renderMs = 0;

  try {
    recorder.start();
    if (hasAudio && audioSource && audioCtx) {
      audioSource.start(audioCtx.currentTime);
    }

    const recordStartWall = performance.now();
    prepareMs = recordStartWall - startWallMs;
    const frameIntervalMs = 1000 / fps;
    let lastReportWall = performance.now();
    let renderedCount = 0;

    for (let i = 0; i < totalFrames; ) {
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

      // Real-time MediaRecorder must stay locked 1:1 to wall-clock & audioSource:
      // force single-pass (1x) and advance to actual wall-clock frame if device lags behind fps.
      const elapsedSec = (performance.now() - recordStartWall) / 1000;
      const wallIdx = Math.min(totalFrames - 1, Math.floor(elapsedSec * fps));
      if (wallIdx > i) {
        i = wallIdx;
      }

      const t = Math.min(schedule.duration, i / fps);
      const tRender0 = performance.now();
      sceneRenderer.renderExportFrame(schedule, t, 1, fps);
      track.requestFrame?.();
      renderMs += performance.now() - tRender0;
      renderedCount++;

      const now = performance.now();
      if (now - lastReportWall >= 350 || i === totalFrames - 1) {
        lastReportWall = now;
        const elapsedMs = now - startWallMs;
        const remainingSec = Math.max(0, schedule.duration - (now - recordStartWall) / 1000);
        onProgress({
          phase: 'rendering',
          currentFrame: i + 1,
          totalFrames,
          elapsedMs,
          etaMs: remainingSec * 1000,
          fpsRate: Math.round(renderedCount / Math.max(0.001, (now - recordStartWall) / 1000)),
          isHardware: false,
          usedWorker: false,
          encoderName: `MediaRecorder (${mimeType.split(';')[0]}${hasAudio ? '+Audio' : ''})`,
          encoderHasAudio: hasAudio,
          encoderAudioBackend: hasAudio ? 'mediarecorder' : 'none',
          mediaRecorderMime: mimeType.split(';')[0],
        });
      }

      if (i >= totalFrames - 1) {
        const tailWait = recordStartWall + schedule.duration * 1000 - performance.now();
        if (tailWait > 1) {
          await new Promise((r) => setTimeout(r, Math.min(100, tailWait)));
        }
        break;
      }

      // Pace capture against wall-clock schedule so MediaRecorder timestamps match intended playback speed
      const nextIdx = i + 1;
      const targetWall = recordStartWall + nextIdx * frameIntervalMs;
      const waitMs = targetWall - performance.now();
      if (waitMs > 1) {
        await new Promise((r) => setTimeout(r, Math.min(50, waitMs)));
      } else if (renderedCount % 4 === 0) {
        await new Promise((r) => setTimeout(r, 0));
      }
      i = nextIdx;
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
  const { isMobileDevice } = getExportRuntimeHints();
  const audioBackend: ExportAudioBackend = hasAudio ? 'mediarecorder' : 'none';
  const perf: ExportPerfBreakdown = {
    mode: 'mediarecorder',
    workerCount: 1,
    width,
    height,
    fps,
    totalFrames,
    motionBlur: 1,
    materialStyle: sceneRenderer.getSceneConfigSnapshot().materialStyle,
    isMobileDevice,
    isHardware: false,
    encoderCodec: mimeType.split(';')[0],
    hasAudio,
    audioBackend,
    totalMs: roundMs(durationMs),
    prepareMs: roundMs(prepareMs),
    audioSynthMs: roundMs(getAudioSynthMs()),
    renderMs: roundMs(renderMs),
    videoFrameMs: 0,
    encodeCallMs: 0,
    queueWaitMs: 0,
    flushMuxMs: 0,
    renderPaths: sceneRenderer.getExportStats(),
  };
  publishExportPerf(perf);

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
    encoderAudioBackend: audioBackend,
    mediaRecorderMime: mimeType.split(';')[0],
    perf,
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
    audioBackend,
    perf,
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
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
