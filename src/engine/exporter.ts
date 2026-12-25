import { ArrayBufferTarget, Muxer } from 'mp4-muxer';
import type { SliceSceneRenderer } from './renderer';
import { renderOfflineAudioTrack } from './soundEngine';
import type {
  AspectRatio,
  ExportConfig,
  ExportProgress,
  ExportResolution,
  SoundStyle,
  TimelineSchedule,
} from './types';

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

export function isWebCodecsSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof VideoEncoder !== 'undefined' &&
    typeof VideoFrame !== 'undefined'
  );
}

const H264_CODEC_CANDIDATES = [
  'avc1.640033', // High Profile Level 5.1 (supports 1080x1920@60fps easily)
  'avc1.640032', // High Profile Level 5.0
  'avc1.64002a', // High Profile Level 4.2 (supports 1080x1080@60fps & 1080x1920@60fps)
  'avc1.4d0033', // Main Profile Level 5.1
  'avc1.4d002a', // Main Profile Level 4.2
  'avc1.42002a', // Baseline Profile Level 4.2
  'avc1.640028', // High Profile Level 4.0 (720p / 30fps)
  'avc1.4d0028', // Main Profile Level 4.0
  'avc1.42e01f', // Constrained Baseline 3.1
];

async function findSupportedVideoConfig(
  width: number,
  height: number,
  fps: number,
  bitrate: number,
): Promise<VideoEncoderConfig | null> {
  if (!isWebCodecsSupported()) return null;

  const accelModes: HardwareAcceleration[] = ['prefer-hardware', 'no-preference'];

  for (const hardwareAcceleration of accelModes) {
    for (const codec of H264_CODEC_CANDIDATES) {
      const config: VideoEncoderConfig = {
        codec,
        width,
        height,
        bitrate,
        framerate: fps,
        hardwareAcceleration,
        avc: { format: 'avc' },
      };
      try {
        const support = await VideoEncoder.isConfigSupported(config);
        if (support.supported && support.config) {
          return support.config;
        }
      } catch {
        // Try next candidate
      }
    }
  }
  return null;
}

async function findSupportedAudioConfig(): Promise<AudioEncoderConfig | null> {
  if (typeof AudioEncoder === 'undefined' || typeof AudioData === 'undefined') {
    return null;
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
        return support.config;
      }
    } catch {
      // Try next candidate
    }
  }
  return null;
}

export interface ExportResult {
  blob: Blob;
  filename: string;
  width: number;
  height: number;
  fps: number;
  totalFrames: number;
  durationMs: number;
  usedWebCodecs: boolean;
  hasAudio: boolean;
}

/**
 * Deterministic frame-by-frame MP4 exporter using WebCodecs (H.264 + AAC) + mp4-muxer,
 * with automatic fallback to MediaRecorder if WebCodecs H.264 is unavailable.
 */
export async function exportSliceVideo(params: {
  sceneRenderer: SliceSceneRenderer;
  schedule: TimelineSchedule;
  exportConfig: ExportConfig;
  soundStyle: SoundStyle;
  previewWidth: number;
  previewHeight: number;
  signal: AbortSignal;
  onProgress: (p: ExportProgress) => void;
}): Promise<ExportResult> {
  const {
    sceneRenderer,
    schedule,
    exportConfig,
    soundStyle,
    previewWidth,
    previewHeight,
    signal,
    onProgress,
  } = params;

  const { width, height } = getExportDimensions(
    exportConfig.aspectRatio,
    exportConfig.resolution,
  );
  const fps = exportConfig.fps;
  const totalFrames = Math.max(1, Math.round(schedule.duration * fps));
  // Scale bitrate proportionally to pixel area & frame rate for crisp yet compact MP4 files
  const pixelScale = (width * height) / (1080 * 1080);
  const fpsScale = fps / 60;
  const adaptiveMbps = Math.max(
    4.5,
    Math.min(22, exportConfig.bitrateMbps * Math.pow(pixelScale, 0.75) * (0.62 + 0.38 * fpsScale)),
  );
  const bitrate = Math.round(adaptiveMbps * 1_000_000);
  const startWallMs = performance.now();

  onProgress({
    phase: 'preparing',
    currentFrame: 0,
    totalFrames,
    elapsedMs: 0,
    etaMs: 0,
  });

  const encoderConfig = await findSupportedVideoConfig(width, height, fps, bitrate);
  const audioConfig = soundStyle !== 'mute' ? await findSupportedAudioConfig() : null;

  // Pre-render sample-accurate stereo audio track offline before starting frame loop (~0.2s)
  let audioBuffer: AudioBuffer | null = null;
  if (encoderConfig && audioConfig && soundStyle !== 'mute') {
    try {
      audioBuffer = await renderOfflineAudioTrack(
        schedule,
        soundStyle,
        audioConfig.sampleRate,
      );
    } catch {
      audioBuffer = null;
    }
  }

  // Ensure active Nano Banana / custom tabletop texture is fully uploaded before Frame 0
  await sceneRenderer.waitForAssetsReady();

  // Resize renderer backing buffer to exact target video dimensions
  sceneRenderer.resize(width, height, exportConfig.aspectRatio);

  try {
    if (encoderConfig) {
      return await exportViaWebCodecs({
        sceneRenderer,
        schedule,
        exportConfig,
        encoderConfig,
        audioConfig: audioBuffer ? audioConfig : null,
        audioBuffer,
        width,
        height,
        fps,
        totalFrames,
        startWallMs,
        signal,
        onProgress,
      });
    }

    // Fallback: real-time MediaRecorder (still respects motion blur & target resolution)
    return await exportViaMediaRecorder({
      sceneRenderer,
      schedule,
      exportConfig,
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
  encoderConfig: VideoEncoderConfig;
  audioConfig: AudioEncoderConfig | null;
  audioBuffer: AudioBuffer | null;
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
    encoderConfig,
    audioConfig,
    audioBuffer,
    width,
    height,
    fps,
    totalFrames,
    startWallMs,
    signal,
    onProgress,
  } = args;

  const hasAudio = Boolean(audioConfig && audioBuffer);
  const encoderLabel = hasAudio
    ? `WebCodecs (${encoderConfig.codec} + AAC)`
    : `WebCodecs (${encoderConfig.codec})`;

  const target = new ArrayBufferTarget();
  const muxer = new Muxer({
    target,
    video: {
      codec: 'avc',
      width,
      height,
    },
    audio:
      hasAudio && audioConfig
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
  if (hasAudio && audioConfig) {
    audioEncoder = new AudioEncoder({
      output: (chunk, meta) => {
        muxer.addAudioChunk(chunk, meta);
      },
      error: (err) => {
        encodeError = err instanceof Error ? err : new Error(String(err));
      },
    });
    audioEncoder.configure(audioConfig);
  }

  const canvas = sceneRenderer.renderer.domElement;
  const frameDurationUs = Math.round(1_000_000 / fps);
  const keyFrameInterval = fps * 2;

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
      if (encodeError) {
        throw encodeError;
      }

      // Apply backpressure so GPU/encoder queue never overflows RAM
      while (encoder.encodeQueueSize > 8) {
        if (signal.aborted) {
          throw new DOMException('Export cancelled', 'AbortError');
        }
        await new Promise((r) => setTimeout(r, 8));
      }

      const t = i / fps;
      sceneRenderer.renderFrame(schedule, t, exportConfig.motionBlur, fps);

      const timestamp = Math.round((i * 1_000_000) / fps);
      const frame = new VideoFrame(canvas, {
        timestamp,
        duration: frameDurationUs,
      });

      encoder.encode(frame, { keyFrame: i % keyFrameInterval === 0 });
      frame.close();

      // Update UI progress & yield briefly to keep UI responsive
      if (i % 3 === 0 || i === totalFrames - 1) {
        const elapsedMs = performance.now() - startWallMs;
        const avgPerFrame = elapsedMs / Math.max(1, i + 1);
        const etaMs = avgPerFrame * (totalFrames - 1 - i);
        onProgress({
          phase: 'rendering',
          currentFrame: i + 1,
          totalFrames,
          elapsedMs,
          etaMs,
          encoderName: encoderLabel,
        });
        await new Promise((r) => setTimeout(r, 0));
      }
    }

    onProgress({
      phase: 'muxing',
      currentFrame: totalFrames,
      totalFrames,
      elapsedMs: performance.now() - startWallMs,
      etaMs: 0,
      encoderName: encoderLabel,
    });

    // Encode pre-rendered stereo audio track into AAC chunks
    if (audioEncoder && audioBuffer && audioConfig) {
      const sampleRate = audioBuffer.sampleRate;
      const totalSamples = audioBuffer.length;
      const ch0 = audioBuffer.getChannelData(0);
      const ch1 = audioBuffer.numberOfChannels > 1 ? audioBuffer.getChannelData(1) : ch0;
      const chunkSize = 1024;

      for (let offset = 0, chunkIdx = 0; offset < totalSamples; offset += chunkSize, chunkIdx++) {
        if (signal.aborted) {
          throw new DOMException('Export cancelled', 'AbortError');
        }
        if (encodeError) throw encodeError;

        while (audioEncoder.encodeQueueSize > 32) {
          if (signal.aborted) {
            throw new DOMException('Export cancelled', 'AbortError');
          }
          await new Promise((r) => setTimeout(r, 4));
        }

        const count = Math.min(chunkSize, totalSamples - offset);
        const planar = new Float32Array(count * 2);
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

        if (chunkIdx % 64 === 63) {
          await new Promise((r) => setTimeout(r, 0));
        }
      }

      await audioEncoder.flush();
    }

    await encoder.flush();
    if (encodeError) throw encodeError;
    muxer.finalize();
  } finally {
    if (encoder.state !== 'closed') {
      encoder.close();
    }
    if (audioEncoder && audioEncoder.state !== 'closed') {
      audioEncoder.close();
    }
  }

  const blob = new Blob([target.buffer], { type: 'video/mp4' });
  const ratioTag = exportConfig.aspectRatio === '9:16' ? '9x16' : '1x1';
  const durationTag = `${Math.round(schedule.duration)}s`;
  const filename = `slice-pixel-${ratioTag}-${width}x${height}-${fps}fps-${durationTag}.mp4`;
  const durationMs = performance.now() - startWallMs;

  onProgress({
    phase: 'done',
    currentFrame: totalFrames,
    totalFrames,
    elapsedMs: durationMs,
    etaMs: 0,
    encoderName: encoderLabel,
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
    hasAudio,
  };
}

async function exportViaMediaRecorder(args: {
  sceneRenderer: SliceSceneRenderer;
  schedule: TimelineSchedule;
  exportConfig: ExportConfig;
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
    width,
    height,
    fps,
    totalFrames,
    startWallMs,
    signal,
    onProgress,
  } = args;

  const canvas = sceneRenderer.renderer.domElement;
  const mimeCandidates = [
    'video/mp4;codecs=avc1.42E01E',
    'video/mp4',
    'video/webm;codecs=vp9',
    'video/webm;codecs=vp8',
    'video/webm',
  ];
  const mimeType =
    mimeCandidates.find((m) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(m)) ??
    'video/webm';

  const stream = canvas.captureStream(0);
  const track = stream.getVideoTracks()[0] as MediaStreamTrack & {
    requestFrame?: () => void;
  };
  const chunks: BlobPart[] = [];
  const recorder = new MediaRecorder(stream, {
    mimeType,
    videoBitsPerSecond: Math.round(exportConfig.bitrateMbps * 1_000_000),
  });

  recorder.ondataavailable = (e) => {
    if (e.data && e.data.size > 0) chunks.push(e.data);
  };

  const stopped = new Promise<void>((resolve) => {
    recorder.onstop = () => resolve();
  });

  recorder.start();
  const frameIntervalMs = 1000 / fps;

  for (let i = 0; i < totalFrames; i++) {
    if (signal.aborted) {
      recorder.stop();
      await stopped;
      throw new DOMException('Export cancelled', 'AbortError');
    }

    const t = i / fps;
    sceneRenderer.renderFrame(schedule, t, exportConfig.motionBlur, fps);
    track.requestFrame?.();

    const elapsedMs = performance.now() - startWallMs;
    const avg = elapsedMs / Math.max(1, i + 1);
    onProgress({
      phase: 'rendering',
      currentFrame: i + 1,
      totalFrames,
      elapsedMs,
      etaMs: avg * (totalFrames - 1 - i),
      encoderName: `MediaRecorder (${mimeType.split(';')[0]})`,
    });

    await new Promise((r) => setTimeout(r, Math.max(4, Math.floor(frameIntervalMs * 0.5))));
  }

  recorder.stop();
  await stopped;

  const isMp4 = mimeType.includes('mp4');
  const blob = new Blob(chunks, { type: mimeType });
  const ratioTag = exportConfig.aspectRatio === '9:16' ? '9x16' : '1x1';
  const durationTag = `${Math.round(schedule.duration)}s`;
  const filename = `slice-pixel-${ratioTag}-${width}x${height}-${fps}fps-${durationTag}.${isMp4 ? 'mp4' : 'webm'}`;
  const durationMs = performance.now() - startWallMs;

  onProgress({
    phase: 'done',
    currentFrame: totalFrames,
    totalFrames,
    elapsedMs: durationMs,
    etaMs: 0,
    encoderName: `MediaRecorder`,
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
    hasAudio: false,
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
