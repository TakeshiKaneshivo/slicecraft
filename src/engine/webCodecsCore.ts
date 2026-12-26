import type { ArrayBufferTarget, Muxer } from 'mp4-muxer';
import type {
  AspectRatio,
  ExportAudioBackend,
  ExportConfig,
  ExportResolution,
  SoundStyle,
} from './types';

export interface ProbedVideoConfig {
  config: VideoEncoderConfig;
  isHardware: boolean;
}

export interface ExportAudioPlan {
  backend: 'webcodecs' | 'wasm-aac';
  sampleRate: number;
  numberOfChannels: number;
  bitrate: number;
  webCodecsConfig?: AudioEncoderConfig;
}

export interface EncodedAacFrame {
  data: Uint8Array;
  timestampUs: number;
  durationUs: number;
}

export interface EncodedAudioMuxResult {
  hasAudio: boolean;
  actualBackend: ExportAudioBackend;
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
 * Optional diagnostic override (`?audio=wasm`) to force the lazy FFmpeg WASM AAC-LC encoder
 * on devices where native WebCodecs AudioEncoder is present (useful for QA & mobile fallback testing).
 */
export function getAudioBackendOverride(): 'wasm-aac' | null {
  if (typeof globalThis === 'undefined' || !('location' in globalThis)) return null;
  try {
    const search = (globalThis as { location?: { search?: string } }).location?.search;
    if (!search) return null;
    const raw = new URLSearchParams(search).get('audio');
    return raw === 'wasm' ? 'wasm-aac' : null;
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

type ExtendedAudioEncoderConfig = AudioEncoderConfig & {
  aac?: { format?: 'aac' | 'adts' };
};

export async function findSupportedAudioConfig(): Promise<AudioEncoderConfig | null> {
  if (typeof AudioEncoder === 'undefined' || typeof AudioData === 'undefined') {
    return null;
  }
  if (cachedAudioConfig !== undefined) {
    return cachedAudioConfig;
  }

  const candidates: ExtendedAudioEncoderConfig[] = [
    {
      codec: 'mp4a.40.2',
      sampleRate: 48000,
      numberOfChannels: 2,
      bitrate: 192_000,
      aac: { format: 'aac' },
    },
    { codec: 'mp4a.40.2', sampleRate: 48000, numberOfChannels: 2, bitrate: 192_000 },
    {
      codec: 'mp4a.40.2',
      sampleRate: 44100,
      numberOfChannels: 2,
      bitrate: 160_000,
      aac: { format: 'aac' },
    },
    { codec: 'mp4a.40.2', sampleRate: 44100, numberOfChannels: 2, bitrate: 160_000 },
    {
      codec: 'mp4a.40.2',
      sampleRate: 48000,
      numberOfChannels: 2,
      bitrate: 128_000,
      aac: { format: 'aac' },
    },
    { codec: 'mp4a.40.2', sampleRate: 48000, numberOfChannels: 2, bitrate: 128_000 },
    {
      codec: 'mp4a.40.2',
      sampleRate: 44100,
      numberOfChannels: 2,
      bitrate: 128_000,
      aac: { format: 'aac' },
    },
    { codec: 'mp4a.40.2', sampleRate: 44100, numberOfChannels: 2, bitrate: 128_000 },
    { codec: 'mp4a.40.2', sampleRate: 44100, numberOfChannels: 2, bitrate: 96_000 },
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

/**
 * Resolves the AAC-LC audio encoding plan for WebCodecs MP4 exports:
 * - Returns `null` when the user explicitly selected `mute`.
 * - Prefers native hardware/OS WebCodecs `AudioEncoder` (`mp4a.40.2`) when supported (zero WASM load).
 * - Automatically falls back to lazy-loaded FFmpeg WASM AAC-LC on iOS 16.4-18.7, Android WebViews,
 *   Firefox, Linux, and any other browser where native `AudioEncoder` AAC is unavailable.
 */
export async function resolveExportAudioPlan(
  soundStyle: SoundStyle,
): Promise<ExportAudioPlan | null> {
  if (soundStyle === 'mute') return null;

  if (getAudioBackendOverride() === 'wasm-aac') {
    return {
      backend: 'wasm-aac',
      sampleRate: 48000,
      numberOfChannels: 2,
      bitrate: 160_000,
    };
  }

  const nativeConfig = await findSupportedAudioConfig();
  if (nativeConfig) {
    return {
      backend: 'webcodecs',
      sampleRate: nativeConfig.sampleRate,
      numberOfChannels: nativeConfig.numberOfChannels,
      bitrate: nativeConfig.bitrate ?? 160_000,
      webCodecsConfig: nativeConfig,
    };
  }

  return {
    backend: 'wasm-aac',
    sampleRate: 48000,
    numberOfChannels: 2,
    bitrate: 160_000,
  };
}

export function formatEncoderLabel(
  codec: string,
  isHardware: boolean,
  hasAudio: boolean,
  usedWorker: boolean,
  audioBackend?: ExportAudioBackend,
): string {
  const accel = isHardware ? '硬件 H.264' : '软件 H.264';
  const mode = usedWorker ? '离屏' : '主线程';
  const audio = !hasAudio ? '' : audioBackend === 'wasm-aac' ? '+AAC (WASM)' : '+AAC';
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

const AAC_FREQ_TABLE = [
  96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350,
];

/**
 * Generates a standard ISO 14496-3 2-byte AudioSpecificConfig for AAC-LC (audioObjectType = 2).
 */
export function buildAacLcAudioSpecificConfig(
  sampleRate: number,
  numberOfChannels: number,
): Uint8Array {
  const freqIdx = AAC_FREQ_TABLE.indexOf(sampleRate);
  const resolvedIdx = freqIdx >= 0 ? freqIdx : 3; // fallback 48000 Hz
  const chConf = Math.max(1, Math.min(7, Math.round(numberOfChannels)));
  const audioObjectType = 2; // AAC-LC
  const byte0 = ((audioObjectType & 0x1f) << 3) | ((resolvedIdx >> 1) & 0x07);
  const byte1 = ((resolvedIdx & 0x01) << 7) | ((chConf & 0x0f) << 3);
  return new Uint8Array([byte0, byte1]);
}

function toUint8View(source: AllowSharedBufferSource): Uint8Array {
  if (source instanceof Uint8Array) {
    return source;
  }
  if (ArrayBuffer.isView(source)) {
    return new Uint8Array(source.buffer, source.byteOffset, source.byteLength);
  }
  return new Uint8Array(source);
}

/**
 * Extracts a clean bare AudioSpecificConfig from WebCodecs `decoderConfig.description`.
 *
 * Fixes WebKit Bug 302253 (iOS 26 / Safari 26):
 * Chromium emits the bare 2-byte AudioSpecificConfig, whereas WebKit emits a full MPEG-4
 * `ES_Descriptor` (tag `0x03` -> `0x04` -> `0x05` -> ASC). Passing that full `ES_Descriptor`
 * directly into `mp4-muxer` double-wraps it inside `esds`, breaking audio playback on iOS Photos
 * and QuickTime. This helper unwraps `TAG(0x05)` cleanly and rejects empty/corrupt descriptions
 * so `mp4-muxer`'s fallback ASC is never overwritten with invalid data.
 */
export function extractAacAudioSpecificConfig(
  description: AllowSharedBufferSource | undefined,
): Uint8Array<ArrayBuffer> | null {
  if (!description) return null;
  const bytes = toUint8View(description);
  if (bytes.byteLength < 2) return null;

  let asc: Uint8Array = bytes;
  if (bytes.byteLength > 2 && bytes[0] === 0x03) {
    let off = 0;
    let foundDecSpecific: Uint8Array | null = null;
    while (off < bytes.byteLength - 1) {
      const tag = bytes[off++];
      let len = 0;
      let b = 0;
      let lenBytes = 0;
      do {
        if (off >= bytes.byteLength || lenBytes >= 4) break;
        b = bytes[off++];
        len = (len << 7) | (b & 0x7f);
        lenBytes++;
      } while ((b & 0x80) !== 0);

      if (tag === 0x03) {
        // ES_Descriptor: ES_ID (2 bytes) + flags (1 byte) + optional fields, followed by child descriptors
        if (off + 3 > bytes.byteLength) break;
        const flags = bytes[off + 2];
        off += 3;
        if ((flags & 0x80) !== 0) off += 2; // streamDependenceFlag -> dependsOn_ES_ID
        if ((flags & 0x40) !== 0) {
          // URL_Flag -> URLlength (1) + URLstring (URLlength)
          if (off >= bytes.byteLength) break;
          off += 1 + bytes[off];
        }
        if ((flags & 0x20) !== 0) off += 2; // OCRstreamFlag -> OCR_ES_Id
      } else if (tag === 0x04) {
        // DecoderConfigDescriptor: 13 fixed header bytes, followed by child DecoderSpecificInfo
        off += 13;
      } else if (tag === 0x05) {
        // DecoderSpecificInfo: exact AudioSpecificConfig bytes
        if (len >= 2 && off + len <= bytes.byteLength) {
          foundDecSpecific = bytes.slice(off, off + len);
        }
        break;
      } else {
        off += len;
      }
    }
    if (!foundDecSpecific) return null;
    asc = foundDecSpecific;
  }

  if (asc.byteLength < 2 || asc.byteLength > 16) return null;
  const aoType = (asc[0] >> 3) & 0x1f;
  const sfIdx = ((asc[0] & 0x07) << 1) | ((asc[1] >> 7) & 0x01);
  const chConf = (asc[1] >> 3) & 0x0f;
  if (aoType < 1 || aoType > 5 || sfIdx > 12 || chConf < 1 || chConf > 7) {
    return null;
  }
  const out = new Uint8Array(new ArrayBuffer(asc.byteLength));
  out.set(asc);
  return out;
}

/**
 * Strips a 7- or 9-byte ADTS header from a single AAC chunk if and only if the chunk carries a
 * valid ADTS syncword whose 13-bit frame length matches `data.byteLength` exactly.
 */
export function stripAdtsHeaderIfPresent(data: Uint8Array): Uint8Array {
  if (data.byteLength < 8) return data;
  if (data[0] !== 0xff || (data[1] & 0xf6) !== 0xf0) return data;
  const headerLen = (data[1] & 0x01) === 0 ? 9 : 7;
  const frameLen = ((data[3] & 0x03) << 11) | (data[4] << 3) | ((data[5] & 0xe0) >>> 5);
  if (frameLen === data.byteLength && headerLen < frameLen) {
    return data.subarray(headerLen);
  }
  return data;
}

/**
 * Parses a concatenated ADTS byte stream into raw AAC-LC frame payloads (suitable for MP4 muxing),
 * returning any incomplete trailing bytes as `remainder`.
 */
export function parseAdtsStreamToRawAacFrames(bytes: Uint8Array): {
  frames: Uint8Array[];
  remainder: Uint8Array;
} {
  const frames: Uint8Array[] = [];
  let off = 0;
  const len = bytes.byteLength;

  while (off + 7 <= len) {
    if (bytes[off] !== 0xff || (bytes[off + 1] & 0xf6) !== 0xf0) {
      off++;
      continue;
    }
    const headerLen = (bytes[off + 1] & 0x01) === 0 ? 9 : 7;
    const frameLen =
      ((bytes[off + 3] & 0x03) << 11) | (bytes[off + 4] << 3) | ((bytes[off + 5] & 0xe0) >>> 5);
    if (frameLen <= headerLen) {
      off++;
      continue;
    }
    if (off + frameLen > len) {
      break;
    }
    frames.push(bytes.slice(off + headerLen, off + frameLen));
    off += frameLen;
  }

  return {
    frames,
    remainder: off < len ? bytes.slice(off) : new Uint8Array(0),
  };
}

function resampleMonoLinear(
  input: Float32Array,
  fromRate: number,
  toRate: number,
): Float32Array {
  if (fromRate === toRate || input.length === 0) return input;
  const outLen = Math.max(1, Math.round((input.length * toRate) / fromRate));
  const out = new Float32Array(outLen);
  const ratio = fromRate / toRate;
  const lastIdx = input.length - 1;
  for (let i = 0; i < outLen; i++) {
    const srcPos = i * ratio;
    const idx = Math.floor(srcPos);
    const frac = srcPos - idx;
    const s0 = input[Math.min(idx, lastIdx)];
    const s1 = input[Math.min(idx + 1, lastIdx)];
    out[i] = s0 + (s1 - s0) * frac;
  }
  return out;
}

// Pre-encoded minimal silent stereo AAC-LC raw frame (1024 samples of digital silence, 6 bytes)
const SILENT_STEREO_AAC_LC_FRAME = new Uint8Array([0x21, 0x10, 0x04, 0x60, 0x8c, 0x1c]);

/**
 * Emits a single minimal silent stereo AAC-LC frame directly into an already-declared MP4 audio
 * track without requiring WebCodecs `AudioEncoder` (safe on iOS 16.4-18.7 if offline audio fails).
 */
export function writeMinimalSilentAacFrame(
  muxer: Mp4ArrayMuxer,
  sampleRate: number,
  numberOfChannels = 2,
): void {
  const durUs = Math.round((1024 / Math.max(1, sampleRate)) * 1_000_000);
  const description = buildAacLcAudioSpecificConfig(sampleRate, numberOfChannels);
  muxer.addAudioChunkRaw(SILENT_STEREO_AAC_LC_FRAME, 'key', 0, durUs, {
    decoderConfig: {
      codec: 'mp4a.40.2',
      sampleRate,
      numberOfChannels,
      description,
    },
  });
}

/**
 * Writes normalized, duration-clamped raw AAC-LC frames into `mp4-muxer` with a verified 2-byte
 * AudioSpecificConfig description (never double-wrapping WebKit's `ES_Descriptor`).
 */
export function writeBoundedAacFramesToMuxer(params: {
  muxer: Mp4ArrayMuxer;
  frames: EncodedAacFrame[];
  maxDurationUs: number;
  sampleRate: number;
  numberOfChannels: number;
  description?: Uint8Array | null;
}): number {
  const { muxer, frames, maxDurationUs, sampleRate, numberOfChannels, description } = params;
  if (frames.length === 0) return 0;

  const defaultFrameDurUs = Math.round((1024 / Math.max(1, sampleRate)) * 1_000_000);
  const validAsc =
    extractAacAudioSpecificConfig(description ?? undefined) ??
    buildAacLcAudioSpecificConfig(sampleRate, numberOfChannels);

  let firstTs: number | null = null;
  let lastRelTs = 0;
  let muxedCount = 0;

  for (let i = 0; i < frames.length; i++) {
    const f = frames[i];
    if (f.data.byteLength === 0) continue;

    if (firstTs === null) {
      firstTs = f.timestampUs;
    }
    const rawRelTs = Math.max(0, f.timestampUs - firstTs);
    const relTs = muxedCount > 0 ? Math.max(lastRelTs, rawRelTs) : 0;

    if (muxedCount > 0 && relTs >= maxDurationUs) {
      break;
    }

    const rawDur = f.durationUs > 0 ? f.durationUs : defaultFrameDurUs;
    const remainingUs = maxDurationUs - relTs;
    const effDur =
      muxedCount > 0 && relTs + rawDur > maxDurationUs && remainingUs > 0
        ? Math.max(1, Math.round(remainingUs))
        : rawDur;

    const meta: EncodedAudioChunkMetadata | undefined =
      muxedCount === 0
        ? {
            decoderConfig: {
              codec: 'mp4a.40.2',
              sampleRate,
              numberOfChannels,
              description: validAsc,
            },
          }
        : undefined;

    muxer.addAudioChunkRaw(f.data, 'key', relTs, effDur, meta);
    lastRelTs = relTs;
    muxedCount++;
  }

  return muxedCount;
}

/**
 * Encodes stereo Float32 PCM using native WebCodecs `AudioEncoder` into an in-memory array of
 * ADTS-stripped raw AAC frames + sanitized AudioSpecificConfig. Buffering compressed frames
 * (~0.3-1.4 MB for 15-60s) lets callers seamlessly fall back to WASM AAC if a mobile encoder
 * throws mid-stream or silently produces 0 frames, without corrupting the MP4 muxer.
 */
async function encodePcmViaWebCodecsBuffered(params: {
  audioConfig: AudioEncoderConfig;
  ch0: Float32Array;
  ch1: Float32Array;
  sampleRate: number;
  signal?: AbortSignal;
  isAborted?: () => boolean;
}): Promise<{ frames: EncodedAacFrame[]; description: Uint8Array | null }> {
  const { audioConfig, ch0, ch1, sampleRate, signal, isAborted } = params;
  const totalSamples = Math.min(ch0.length, ch1.length);
  if (totalSamples <= 0) {
    return { frames: [], description: null };
  }

  const defaultFrameDurUs = Math.round((1024 / Math.max(1, sampleRate)) * 1_000_000);
  const frames: EncodedAacFrame[] = [];
  let extractedAsc: Uint8Array | null = null;
  let encodeError: Error | null = null;

  const audioEncoder = new AudioEncoder({
    output: (chunk, meta) => {
      if (!extractedAsc && meta?.decoderConfig?.description) {
        extractedAsc = extractAacAudioSpecificConfig(meta.decoderConfig.description);
      }
      const raw = new Uint8Array(chunk.byteLength);
      chunk.copyTo(raw);
      const payload = stripAdtsHeaderIfPresent(raw);
      if (payload.byteLength === 0) return;
      const durUs =
        typeof chunk.duration === 'number' && chunk.duration > 0
          ? chunk.duration
          : defaultFrameDurUs;
      frames.push({
        data: payload,
        timestampUs: chunk.timestamp,
        durationUs: durUs,
      });
    },
    error: (err) => {
      encodeError = err instanceof Error ? err : new Error(String(err));
    },
  });

  try {
    audioEncoder.configure(audioConfig);
    await encodeAudioPcmToMuxer({
      audioEncoder,
      ch0,
      ch1,
      sampleRate,
      getEncodeError: () => encodeError,
      signal,
      isAborted,
    });
    if (encodeError) throw encodeError;
  } finally {
    if (audioEncoder.state !== 'closed') {
      try {
        audioEncoder.close();
      } catch {
        // ignore close errors
      }
    }
  }

  return { frames, description: extractedAsc };
}

/**
 * Unified AAC-LC encoding & muxing pipeline used across Worker, main-thread, and multi-worker
 * WebCodecs exports:
 * 1. Aligns PCM sample rate to `audioPlan.sampleRate` if needed.
 * 2. Uses native WebCodecs `AudioEncoder` when planned & available (with WebKit `esds` unwrap).
 * 3. Transparently falls back to lazy-loaded FFmpeg WASM AAC-LC whenever native `AudioEncoder` is
 *    absent (iOS 16.4-18.7, Android WebViews, Firefox, Linux), throws at runtime, or emits 0 frames.
 * 4. Guarantees a valid MP4 audio track even if offline audio synthesis failed.
 */
export async function encodeAndMuxAudioPcm(params: {
  muxer: Mp4ArrayMuxer;
  audioPlan: ExportAudioPlan;
  ch0: Float32Array | null;
  ch1: Float32Array | null;
  sourceSampleRate: number;
  maxDurationUs: number;
  signal?: AbortSignal;
  isAborted?: () => boolean;
}): Promise<EncodedAudioMuxResult> {
  const { muxer, audioPlan, sourceSampleRate, maxDurationUs, signal, isAborted } = params;

  if (isAborted?.() || signal?.aborted) {
    throw new DOMException('Export cancelled', 'AbortError');
  }

  if (!params.ch0 || !params.ch1 || sourceSampleRate <= 0 || params.ch0.length === 0) {
    writeMinimalSilentAacFrame(muxer, audioPlan.sampleRate, audioPlan.numberOfChannels);
    return { hasAudio: false, actualBackend: 'none' };
  }

  const ch0 =
    sourceSampleRate === audioPlan.sampleRate
      ? params.ch0
      : resampleMonoLinear(params.ch0, sourceSampleRate, audioPlan.sampleRate);
  const ch1 =
    sourceSampleRate === audioPlan.sampleRate
      ? params.ch1
      : resampleMonoLinear(params.ch1, sourceSampleRate, audioPlan.sampleRate);

  const canTryNative =
    audioPlan.backend === 'webcodecs' &&
    Boolean(audioPlan.webCodecsConfig) &&
    typeof AudioEncoder !== 'undefined' &&
    typeof AudioData !== 'undefined';

  if (canTryNative && audioPlan.webCodecsConfig) {
    try {
      const nativeRes = await encodePcmViaWebCodecsBuffered({
        audioConfig: audioPlan.webCodecsConfig,
        ch0,
        ch1,
        sampleRate: audioPlan.sampleRate,
        signal,
        isAborted,
      });
      if (nativeRes.frames.length > 0) {
        const muxed = writeBoundedAacFramesToMuxer({
          muxer,
          frames: nativeRes.frames,
          maxDurationUs,
          sampleRate: audioPlan.sampleRate,
          numberOfChannels: audioPlan.numberOfChannels,
          description: nativeRes.description,
        });
        if (muxed > 0) {
          return { hasAudio: true, actualBackend: 'webcodecs' };
        }
      }
      console.warn(
        '[SliceAudio] Native WebCodecs AudioEncoder produced 0 frames; falling back to WASM AAC-LC.',
      );
    } catch (err) {
      if ((err as DOMException)?.name === 'AbortError' || isAborted?.() || signal?.aborted) {
        throw new DOMException('Export cancelled', 'AbortError');
      }
      console.warn(
        '[SliceAudio] Native WebCodecs AudioEncoder failed; falling back to WASM AAC-LC:',
        err,
      );
    }
  }

  // Lazy-load FFmpeg WASM AAC-LC encoder (zero bundle cost when native WebCodecs succeeded)
  try {
    const { encodePcmViaWasmAac } = await import('./wasmAacEncoder');
    const wasmRes = await encodePcmViaWasmAac({
      ch0,
      ch1,
      sampleRate: audioPlan.sampleRate,
      bitrateBps: audioPlan.bitrate,
      signal,
      isAborted,
    });
    if (wasmRes.frames.length > 0) {
      const muxed = writeBoundedAacFramesToMuxer({
        muxer,
        frames: wasmRes.frames,
        maxDurationUs,
        sampleRate: audioPlan.sampleRate,
        numberOfChannels: audioPlan.numberOfChannels,
        description: wasmRes.description,
      });
      if (muxed > 0) {
        return { hasAudio: true, actualBackend: 'wasm-aac' };
      }
    }
    console.warn('[SliceAudio] WASM AAC-LC encoder produced 0 frames.');
  } catch (err) {
    if ((err as DOMException)?.name === 'AbortError' || isAborted?.() || signal?.aborted) {
      throw new DOMException('Export cancelled', 'AbortError');
    }
    console.warn('[SliceAudio] WASM AAC-LC fallback failed:', err);
  }

  writeMinimalSilentAacFrame(muxer, audioPlan.sampleRate, audioPlan.numberOfChannels);
  return { hasAudio: false, actualBackend: 'none' };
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
 * normalizes timestamps to start at 0, unwraps WebKit ES_Descriptor descriptions, strips accidental
 * ADTS framing, drops trailing encoder-flush silence frames starting at or after `maxDurationUs`,
 * and clamps the final straddling frame's container duration without altering compressed AAC bytes.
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

    const raw = new Uint8Array(chunk.byteLength);
    chunk.copyTo(raw);
    const data = stripAdtsHeaderIfPresent(raw);

    let sanitizedMeta: EncodedAudioChunkMetadata | undefined;
    if (meta?.decoderConfig) {
      const cleanAsc = extractAacAudioSpecificConfig(meta.decoderConfig.description);
      const cleanCfg: AudioDecoderConfig = {
        codec: meta.decoderConfig.codec,
        sampleRate: meta.decoderConfig.sampleRate,
        numberOfChannels: meta.decoderConfig.numberOfChannels,
      };
      if (cleanAsc) {
        cleanCfg.description = cleanAsc;
      }
      sanitizedMeta = { ...meta, decoderConfig: cleanCfg };
    }

    muxer.addAudioChunkRaw(data, chunk.type, relTs, effDur, sanitizedMeta);
    lastRelTs = relTs;
    muxedCount++;
  };
}

export type Mp4ArrayMuxer = Muxer<ArrayBufferTarget>;
