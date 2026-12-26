import type { ArrayBufferTarget, Muxer } from 'mp4-muxer';
import type { AspectRatio, ExportConfig, ExportResolution } from './types';

export interface ProbedVideoConfig {
  config: VideoEncoderConfig;
  isHardware: boolean;
}

export interface ExportRuntimeHints {
  isApplePlatform: boolean;
  isMobileDevice: boolean;
  hardwareConcurrency: number;
  deviceMemoryGb: number | null;
}

export function getExportRuntimeHints(): ExportRuntimeHints {
  if (typeof navigator === 'undefined') {
    return {
      isApplePlatform: false,
      isMobileDevice: false,
      hardwareConcurrency: 4,
      deviceMemoryGb: null,
    };
  }
  const ua = navigator.userAgent || '';
  const platform = navigator.platform || '';
  const maxTouch = typeof navigator.maxTouchPoints === 'number' ? navigator.maxTouchPoints : 0;
  const isIPadOS = /MacIntel/i.test(platform) && maxTouch > 1;
  const isApplePlatform = /Macintosh|Mac OS X|iPhone|iPad|iPod/i.test(ua) || isIPadOS;
  const isMobileDevice =
    /Android|iPhone|iPad|iPod|Mobile|Windows Phone|HarmonyOS/i.test(ua) || isIPadOS;
  const hardwareConcurrency =
    typeof navigator.hardwareConcurrency === 'number' && navigator.hardwareConcurrency > 0
      ? navigator.hardwareConcurrency
      : 4;
  const rawMem = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
  const deviceMemoryGb = typeof rawMem === 'number' && rawMem > 0 ? rawMem : null;
  return { isApplePlatform, isMobileDevice, hardwareConcurrency, deviceMemoryGb };
}

export function isPerfDiagnosticsEnabled(): boolean {
  if (typeof globalThis === 'undefined' || !('location' in globalThis)) return false;
  try {
    const search = (globalThis as { location?: { search?: string } }).location?.search;
    if (!search) return false;
    return new URLSearchParams(search).get('perf') === '1';
  } catch {
    return false;
  }
}

export function getWorkerCountOverride(): number | null {
  if (typeof globalThis === 'undefined' || !('location' in globalThis)) return null;
  try {
    const search = (globalThis as { location?: { search?: string } }).location?.search;
    if (!search) return null;
    const raw = new URLSearchParams(search).get('workers');
    if (!raw) return null;
    const parsed = Number.parseInt(raw, 10);
    if (!Number.isFinite(parsed)) return null;
    return Math.max(1, Math.min(4, parsed));
  } catch {
    return null;
  }
}

/**
 * Computes safe concurrent export worker count:
 * - Mobile devices always stay at 1 (tight VRAM + 1-2 hardware encoder session limit).
 * - Short clips (<600 frames) stay at 1 to avoid worker startup overhead.
 * - Multi-core desktops default to 2 workers (benchmarkable via ?workers=1..4).
 */
export function getRecommendedWorkerCount(
  totalFrames: number,
  fps: number,
  hints: ExportRuntimeHints,
  overrideCount?: number | null,
): number {
  const minFramesPerWorker = Math.max(fps * 2, 120);
  const maxByDuration = Math.max(1, Math.floor(totalFrames / minFramesPerWorker));

  if (typeof overrideCount === 'number' && Number.isFinite(overrideCount)) {
    return Math.max(1, Math.min(4, maxByDuration, Math.floor(overrideCount)));
  }

  if (hints.isMobileDevice) return 1;
  if (totalFrames < 600) return 1;
  if (hints.deviceMemoryGb !== null && hints.deviceMemoryGb < 8) return 1;
  if (hints.hardwareConcurrency >= 6) {
    return Math.min(2, maxByDuration);
  }
  return 1;
}

export function getRecommendedEncoderHighWater(
  width: number,
  height: number,
  isMobile: boolean,
): number {
  if (isMobile) return 4;
  return width * height > 1_200_000 ? 6 : 8;
}

export function getExportDimensions(
  aspectRatio: AspectRatio,
  resolution: ExportResolution,
): { width: number; height: number } {
  if (aspectRatio === '9:16') {
    return resolution === '1080'
      ? { width: 1080, height: 1920 }
      : { width: 720, height: 1280 };
  }
  return resolution === '1080'
    ? { width: 1080, height: 1080 }
    : { width: 720, height: 720 };
}

export function computeExportBitrate(
  width: number,
  height: number,
  fps: number,
  baseBitrateMbps: number,
): number {
  const pixelScale = (width * height) / (1080 * 1080);
  const fpsScale = fps / 60;
  const adaptiveMbps = Math.max(
    4.5,
    Math.min(22, baseBitrateMbps * Math.pow(pixelScale, 0.75) * (0.62 + 0.38 * fpsScale)),
  );
  return Math.round(adaptiveMbps * 1_000_000);
}

export function isWebCodecsSupported(): boolean {
  return (
    typeof globalThis !== 'undefined' &&
    typeof VideoEncoder !== 'undefined' &&
    typeof VideoFrame !== 'undefined'
  );
}

function getOrderedH264Candidates(width: number, height: number, fps: number): string[] {
  const mbPerFrame = Math.ceil(width / 16) * Math.ceil(height / 16);
  const mbPerSec = mbPerFrame * fps;

  // Level 4.0 covers up to 720x1280@60 or 1080x1080@30
  if (mbPerFrame <= 8192 && mbPerSec <= 245_760) {
    return [
      'avc1.640028', // High 4.0
      'avc1.64002a', // High 4.2
      'avc1.4d0028', // Main 4.0
      'avc1.4d002a', // Main 4.2
      'avc1.640032', // High 5.0
      'avc1.640033', // High 5.1
      'avc1.42002a', // Baseline 4.2
      'avc1.42e01f', // Constrained Baseline 3.1
    ];
  }

  // Level 4.2 covers 1080x1080@60 and 1080x1920@60 cleanly with widest HW compatibility
  if (mbPerFrame <= 8704 && mbPerSec <= 522_240) {
    return [
      'avc1.64002a', // High 4.2
      'avc1.640032', // High 5.0
      'avc1.640033', // High 5.1
      'avc1.4d002a', // Main 4.2
      'avc1.4d0033', // Main 5.1
      'avc1.42002a', // Baseline 4.2
    ];
  }

  return [
    'avc1.640033', // High 5.1
    'avc1.640032', // High 5.0
    'avc1.4d0033', // Main 5.1
    'avc1.64002a', // High 4.2
    'avc1.4d002a', // Main 4.2
    'avc1.42002a', // Baseline 4.2
  ];
}

const videoConfigCache = new Map<string, ProbedVideoConfig | null>();
let cachedAudioConfig: AudioEncoderConfig | null | undefined;

export async function findSupportedVideoConfig(
  width: number,
  height: number,
  fps: number,
  bitrate: number,
): Promise<ProbedVideoConfig | null> {
  if (!isWebCodecsSupported()) return null;

  const cacheKey = `${width}x${height}@${fps}:${bitrate}`;
  if (videoConfigCache.has(cacheKey)) {
    return videoConfigCache.get(cacheKey) ?? null;
  }

  const codecs = getOrderedH264Candidates(width, height, fps);

  // Prefer native hardware VBR without forcing heavy lookahead 'quality' mode:
  // Benchmarked +16-19% faster than 'quality' on Apple Silicon VideoToolbox at identical VBR bitrate,
  // and avoids B-frame / lookahead stalls on Android MediaCodec & Windows NVENC.
  // Software fallbacks ('no-preference') always request 'realtime' to avoid 3-4x slower OpenH264 quality mode.
  const profiles: Array<{
    hardwareAcceleration: HardwareAcceleration;
    latencyMode?: LatencyMode;
    bitrateMode?: VideoEncoderBitrateMode;
    isHardware: boolean;
  }> = [
    {
      hardwareAcceleration: 'prefer-hardware',
      bitrateMode: 'variable',
      isHardware: true,
    },
    {
      hardwareAcceleration: 'prefer-hardware',
      latencyMode: 'realtime',
      bitrateMode: 'variable',
      isHardware: true,
    },
    {
      hardwareAcceleration: 'prefer-hardware',
      latencyMode: 'quality',
      bitrateMode: 'variable',
      isHardware: true,
    },
    {
      hardwareAcceleration: 'prefer-hardware',
      isHardware: true,
    },
    {
      hardwareAcceleration: 'no-preference',
      latencyMode: 'realtime',
      isHardware: false,
    },
    {
      hardwareAcceleration: 'no-preference',
      isHardware: false,
    },
  ];

  for (const prof of profiles) {
    for (const codec of codecs) {
      const config: VideoEncoderConfig = {
        codec,
        width,
        height,
        bitrate,
        framerate: fps,
        hardwareAcceleration: prof.hardwareAcceleration,
        avc: { format: 'avc' },
      };
      if (prof.latencyMode) config.latencyMode = prof.latencyMode;
      if (prof.bitrateMode) config.bitrateMode = prof.bitrateMode;

      try {
        const support = await VideoEncoder.isConfigSupported(config);
        if (support.supported && support.config) {
          const resolved: ProbedVideoConfig = {
            config: support.config,
            isHardware: prof.isHardware,
          };
          videoConfigCache.set(cacheKey, resolved);
          return resolved;
        }
      } catch {
        // Try next candidate
      }
    }
  }

  videoConfigCache.set(cacheKey, null);
  return null;
}

export async function findSupportedAudioConfig(): Promise<AudioEncoderConfig | null> {
  if (typeof AudioEncoder === 'undefined' || typeof AudioData === 'undefined') {
    return null;
  }
  if (cachedAudioConfig !== undefined) {
    return cachedAudioConfig;
  }

  const candidates: AudioEncoderConfig[] = [
    { codec: 'mp4a.40.2', sampleRate: 48000, numberOfChannels: 2, bitrate: 192_000 },
    { codec: 'mp4a.40.2', sampleRate: 44100, numberOfChannels: 2, bitrate: 160_000 },
    { codec: 'mp4a.40.2', sampleRate: 48000, numberOfChannels: 2, bitrate: 128_000 },
  ];

  for (const config of candidates) {
    try {
      const support = await AudioEncoder.isConfigSupported(config);
      if (support.supported && support.config) {
        cachedAudioConfig = support.config;
        return support.config;
      }
    } catch {
      // Try next candidate
    }
  }

  cachedAudioConfig = null;
  return null;
}

export function formatEncoderLabel(
  codec: string,
  isHardware: boolean,
  hasAudio: boolean,
  usedWorker: boolean,
): string {
  const accel = isHardware ? '硬件 H.264' : '软件 H.264';
  const mode = usedWorker ? '离屏' : '主线程';
  const audio = hasAudio ? '+AAC' : '';
  return `${accel} (${codec}${audio} · ${mode})`;
}

export function buildExportFilename(
  exportConfig: ExportConfig,
  width: number,
  height: number,
  durationSec: number,
  ext: 'mp4' | 'webm' = 'mp4',
): string {
  const ratioTag = exportConfig.aspectRatio === '9:16' ? '9x16' : '1x1';
  const durationTag = `${Math.round(durationSec)}s`;
  return `slice-pixel-${ratioTag}-${width}x${height}-${exportConfig.fps}fps-${durationTag}.${ext}`;
}

/**
 * Unthrottled macrotask yield using MessageChannel (avoids HTML5 4ms clamp & 1000ms background tab throttle).
 */
export function createFastYield(): { yieldTurn: () => Promise<void>; dispose: () => void } {
  if (typeof MessageChannel === 'undefined') {
    return {
      yieldTurn: () => new Promise((r) => setTimeout(r, 0)),
      dispose: () => {},
    };
  }
  const channel = new MessageChannel();
  let resolver: (() => void) | null = null;
  channel.port1.onmessage = () => {
    const fn = resolver;
    resolver = null;
    fn?.();
  };
  return {
    yieldTurn: () =>
      new Promise<void>((resolve) => {
        resolver = resolve;
        channel.port2.postMessage(null);
      }),
    dispose: () => {
      channel.port1.onmessage = null;
      channel.port1.close();
      channel.port2.close();
    },
  };
}

/**
 * Event-driven WebCodecs backpressure using native `dequeue` events (zero polling sleep!).
 * Loops safely until queue <= maxQueueSize, encoder leaves configured state, an encode error occurs, or aborted.
 */
export async function waitForEncoderDrain(
  encoder: VideoEncoder | AudioEncoder,
  maxQueueSize: number,
  signal?: AbortSignal,
  isAborted?: () => boolean,
  getEncodeError?: () => Error | null,
): Promise<void> {
  while (encoder.encodeQueueSize > maxQueueSize) {
    if (isAborted?.() || signal?.aborted) {
      throw new DOMException('Export cancelled', 'AbortError');
    }
    const err = getEncodeError?.();
    if (err) throw err;
    if (encoder.state !== 'configured') return;

    await new Promise<void>((resolve, reject) => {
      let settled = false;

      const cleanup = () => {
        settled = true;
        encoder.removeEventListener('dequeue', onDequeue);
        signal?.removeEventListener('abort', onAbort);
        clearTimeout(safetyTimer);
      };

      const onAbort = () => {
        if (settled) return;
        cleanup();
        reject(new DOMException('Export cancelled', 'AbortError'));
      };

      const onDequeue = () => {
        if (settled) return;
        if (isAborted?.() || signal?.aborted) {
          onAbort();
          return;
        }
        if (
          encoder.encodeQueueSize <= maxQueueSize ||
          encoder.state !== 'configured' ||
          getEncodeError?.()
        ) {
          cleanup();
          resolve();
        }
      };

      // Periodic wake-up so slow software encoders or late errors never deadlock while still enforcing backpressure
      const safetyTimer = setTimeout(() => {
        if (settled) return;
        if (isAborted?.() || signal?.aborted) {
          onAbort();
          return;
        }
        cleanup();
        resolve();
      }, 150);

      encoder.addEventListener('dequeue', onDequeue);
      signal?.addEventListener('abort', onAbort, { once: true });

      // Re-check immediately in case queue drained before listener attached
      if (
        encoder.encodeQueueSize <= maxQueueSize ||
        encoder.state !== 'configured' ||
        getEncodeError?.()
      ) {
        cleanup();
        resolve();
      }
    });
  }
}

/**
 * Encodes stereo planar Float32 PCM channels into AAC chunks using large 16384-sample batches
 * (16x fewer WebCodecs calls than 1024-sample slices) with a single reused staging buffer.
 */
export async function encodeAudioPcmToMuxer(params: {
  audioEncoder: AudioEncoder;
  ch0: Float32Array;
  ch1: Float32Array;
  sampleRate: number;
  getEncodeError: () => Error | null;
  signal?: AbortSignal;
  isAborted?: () => boolean;
}): Promise<void> {
  const { audioEncoder, ch0, ch1, sampleRate, getEncodeError, signal, isAborted } = params;
  const totalSamples = Math.min(ch0.length, ch1.length);
  if (totalSamples <= 0) return;

  const chunkSize = 16384; // 16 * 1024 exact AAC frames
  const reusablePlanar = new Float32Array(chunkSize * 2);

  for (let offset = 0; offset < totalSamples; offset += chunkSize) {
    if (isAborted?.() || signal?.aborted) {
      throw new DOMException('Export cancelled', 'AbortError');
    }
    const err = getEncodeError();
    if (err) throw err;

    await waitForEncoderDrain(audioEncoder, 16, signal, isAborted, getEncodeError);

    const count = Math.min(chunkSize, totalSamples - offset);
    const planar = count === chunkSize ? reusablePlanar : new Float32Array(count * 2);
    planar.set(ch0.subarray(offset, offset + count), 0);
    planar.set(ch1.subarray(offset, offset + count), count);

    const audioData = new AudioData({
      format: 'f32-planar',
      sampleRate,
      numberOfFrames: count,
      numberOfChannels: 2,
      timestamp: Math.round((offset / sampleRate) * 1_000_000),
      data: planar,
    });
    audioEncoder.encode(audioData);
    audioData.close();
  }

  await audioEncoder.flush();
}

/**
 * Emits a single minimal silent stereo AAC frame so an already-declared MP4 audio track
 * always receives valid decoderSpecificConfig (esds) even if offline audio synthesis failed.
 */
export async function encodeMinimalSilentAudio(
  audioEncoder: AudioEncoder,
  sampleRate: number,
): Promise<void> {
  const frames = 1024;
  const silent = new Float32Array(frames * 2);
  const audioData = new AudioData({
    format: 'f32-planar',
    sampleRate,
    numberOfFrames: frames,
    numberOfChannels: 2,
    timestamp: 0,
    data: silent,
  });
  audioEncoder.encode(audioData);
  audioData.close();
  await audioEncoder.flush();
}

/**
 * Wraps `muxer.addAudioChunkRaw` to align AAC track duration cleanly with the exact video duration:
 * normalizes timestamps to start at 0, drops trailing encoder-flush silence frames starting at or
 * after `maxDurationUs`, and clamps the final straddling frame's container duration without altering
 * compressed AAC frame bytes.
 */
export function createBoundedAudioMuxCallback(
  muxer: Mp4ArrayMuxer,
  maxDurationUs: number,
  sampleRate: number,
): (chunk: EncodedAudioChunk, meta?: EncodedAudioChunkMetadata) => void {
  const defaultFrameDurUs = Math.round((1024 / Math.max(1, sampleRate)) * 1_000_000);
  let firstTs: number | null = null;
  let lastRelTs = 0;
  let muxedCount = 0;

  return (chunk, meta) => {
    if (firstTs === null) {
      firstTs = chunk.timestamp;
    }
    const rawRelTs = Math.max(0, chunk.timestamp - firstTs);
    const relTs = muxedCount > 0 ? Math.max(lastRelTs, rawRelTs) : 0;

    if (muxedCount > 0 && relTs >= maxDurationUs) {
      return;
    }

    const rawDur =
      typeof chunk.duration === 'number' && chunk.duration > 0
        ? chunk.duration
        : defaultFrameDurUs;
    const remainingUs = maxDurationUs - relTs;
    const effDur =
      muxedCount > 0 && relTs + rawDur > maxDurationUs && remainingUs > 0
        ? Math.max(1, Math.round(remainingUs))
        : rawDur;

    const data = new Uint8Array(chunk.byteLength);
    chunk.copyTo(data);
    muxer.addAudioChunkRaw(data, chunk.type, relTs, effDur, meta);
    lastRelTs = relTs;
    muxedCount++;
  };
}

export type Mp4ArrayMuxer = Muxer<ArrayBufferTarget>;
