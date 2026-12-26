import type { StreamEncoder } from '@audio/encode-aac';
import {
  buildAacLcAudioSpecificConfig,
  createFastYield,
  parseAdtsStreamToRawAacFrames,
  type EncodedAacFrame,
} from './webCodecsCore';

function concatUint8(a: Uint8Array, b: Uint8Array): Uint8Array {
  if (a.byteLength === 0) return b;
  if (b.byteLength === 0) return a;
  const out = new Uint8Array(a.byteLength + b.byteLength);
  out.set(a, 0);
  out.set(b, a.byteLength);
  return out;
}

/**
 * Instantiates `@audio/encode-aac` using its bundled single-threaded FFmpeg AAC-LC WASM module.
 * Masking `globalThis.AudioEncoder` only across the synchronous factory entry ensures that even on
 * devices where `AudioEncoder.isConfigSupported()` returned a false positive and failed at runtime,
 * we deterministically enter the WASM encoder without re-entering broken native WebCodecs.
 */
async function createWasmAacLcEncoder(
  sampleRate: number,
  channels: number,
  bitrateBps: number,
): Promise<StreamEncoder> {
  const { default: createAac } = await import('@audio/encode-aac');
  const g = globalThis as Record<string, unknown>;
  const hasOwn = Object.prototype.hasOwnProperty.call(g, 'AudioEncoder');
  const savedDesc = hasOwn ? Object.getOwnPropertyDescriptor(g, 'AudioEncoder') : undefined;
  const savedVal = g.AudioEncoder;
  let masked = false;
  let encoderPromise: Promise<StreamEncoder>;

  try {
    if (typeof savedVal !== 'undefined') {
      try {
        Object.defineProperty(g, 'AudioEncoder', {
          value: undefined,
          configurable: true,
          writable: true,
        });
        masked = true;
      } catch {
        try {
          g.AudioEncoder = undefined;
          masked = true;
        } catch {
          // Non-configurable global; proceed normally
        }
      }
    }
    encoderPromise = createAac({
      sampleRate,
      channels,
      bitrate: Math.max(64, Math.min(320, Math.round(bitrateBps / 1000))),
      profile: 'lc',
    });
  } finally {
    if (masked) {
      if (hasOwn && savedDesc) {
        Object.defineProperty(g, 'AudioEncoder', savedDesc);
      } else {
        g.AudioEncoder = savedVal;
      }
    }
  }

  return await encoderPromise;
}

/**
 * Encodes stereo Float32 PCM into raw AAC-LC frames (ADTS-stripped) using lazy-loaded FFmpeg WASM.
 * Yields periodically so cancellation messages and mobile UI stay responsive.
 */
export async function encodePcmViaWasmAac(params: {
  ch0: Float32Array;
  ch1: Float32Array;
  sampleRate: number;
  bitrateBps: number;
  signal?: AbortSignal;
  isAborted?: () => boolean;
}): Promise<{ frames: EncodedAacFrame[]; description: Uint8Array }> {
  const { ch0, ch1, sampleRate, bitrateBps, signal, isAborted } = params;
  const totalSamples = Math.min(ch0.length, ch1.length);
  const description = buildAacLcAudioSpecificConfig(sampleRate, 2);
  if (totalSamples <= 0) {
    return { frames: [], description };
  }

  const encoder = await createWasmAacLcEncoder(sampleRate, 2, bitrateBps);
  const frameLength =
    typeof encoder.frameLength === 'number' && encoder.frameLength > 0 ? encoder.frameLength : 1024;
  const rawPayloads: Uint8Array[] = [];
  let pendingAdts: Uint8Array = new Uint8Array(0);
  const fastYield = createFastYield();

  const drainAdts = (bytes: Uint8Array) => {
    if (bytes.byteLength === 0) return;
    const merged = concatUint8(pendingAdts, bytes);
    const parsed = parseAdtsStreamToRawAacFrames(merged);
    for (let i = 0; i < parsed.frames.length; i++) {
      rawPayloads.push(parsed.frames[i]);
    }
    pendingAdts = parsed.remainder;
  };

  try {
    const chunkSize = 16384; // 16 * 1024 AAC frames per batch
    let batchCount = 0;
    for (let offset = 0; offset < totalSamples; offset += chunkSize) {
      if (isAborted?.() || signal?.aborted) {
        throw new DOMException('Export cancelled', 'AbortError');
      }
      const end = Math.min(totalSamples, offset + chunkSize);
      const encoded = await encoder.encode([ch0.subarray(offset, end), ch1.subarray(offset, end)]);
      drainAdts(encoded);

      batchCount++;
      if (batchCount % 4 === 0) {
        await fastYield.yieldTurn();
      }
    }

    if (isAborted?.() || signal?.aborted) {
      throw new DOMException('Export cancelled', 'AbortError');
    }

    const tail = await encoder.flush();
    drainAdts(tail);
  } finally {
    fastYield.dispose();
    try {
      encoder.free();
    } catch {
      // ignore double-free
    }
  }

  const frames: EncodedAacFrame[] = new Array(rawPayloads.length);
  for (let i = 0; i < rawPayloads.length; i++) {
    const tsUs = Math.round(((i * frameLength) / sampleRate) * 1_000_000);
    const nextTsUs = Math.round((((i + 1) * frameLength) / sampleRate) * 1_000_000);
    frames[i] = {
      data: rawPayloads[i],
      timestampUs: tsUs,
      durationUs: Math.max(1, nextTsUs - tsUs),
    };
  }

  return { frames, description };
}
