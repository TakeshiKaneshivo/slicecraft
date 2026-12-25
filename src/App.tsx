import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Scissors, Sparkles, Upload } from 'lucide-react';
import { ExportPanel } from './components/ExportPanel';
import { ImageCropModal } from './components/ImageCropModal';
import { PlaybackBar } from './components/PlaybackBar';
import {
  exportSliceVideo,
  isWebCodecsSupported,
  triggerDownload,
} from './engine/exporter';
import {
  buildImagePyramid,
  createDemoImage,
  getDefaultCenterCrop,
  renderCroppedSquare,
} from './engine/imagePyramid';
import { SliceSceneRenderer } from './engine/renderer';
import { LiveAudioController } from './engine/soundEngine';
import { buildTimelineSchedule, evaluateTimeline } from './engine/timeline';
import type {
  AnimationConfig,
  CropRect,
  ExportConfig,
  ExportProgress,
  ImagePyramid,
} from './engine/types';

function getPreviewDimensions(aspectRatio: AnimationConfig['aspectRatio']): {
  width: number;
  height: number;
} {
  return aspectRatio === '9:16'
    ? { width: 540, height: 960 }
    : { width: 720, height: 720 };
}

export default function App() {
  const [animConfig, setAnimConfig] = useState<AnimationConfig>({
    maxGrid: 128,
    material: 'chocolate',
    aspectRatio: '1:1',
    soundStyle: 'musical',
  });

  const [exportConfig, setExportConfig] = useState<ExportConfig>({
    aspectRatio: '1:1',
    resolution: '1080',
    fps: 60,
    motionBlur: 4,
    bitrateMbps: 14,
  });

  // Image source state
  const [customImage, setCustomImage] = useState<HTMLImageElement | null>(null);
  const [cropRect, setCropRect] = useState<CropRect | null>(null);
  const [pendingCropImage, setPendingCropImage] = useState<HTMLImageElement | null>(null);
  const [previewThumbUrl, setPreviewThumbUrl] = useState<string>('');
  const [isDragOver, setIsDragOver] = useState(false);

  // Playback state
  const [isPlaying, setIsPlaying] = useState(true);
  const [currentTime, setCurrentTime] = useState(0);
  const [stageLabel, setStageLabel] = useState('1×1 → 2×1');
  const [audioUnlocked, setAudioUnlocked] = useState(false);

  // Export state
  const [isExporting, setIsExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState<ExportProgress | null>(null);
  const exportAbortRef = useRef<AbortController | null>(null);

  // Mutable engine refs
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rendererRef = useRef<SliceSceneRenderer | null>(null);
  const pyramidRef = useRef<ImagePyramid | null>(null);
  const croppedCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const audioRef = useRef<LiveAudioController | null>(null);

  const timeRef = useRef(0);
  const isPlayingRef = useRef(true);
  const isExportingRef = useRef(false);

  const schedule = useMemo(
    () => buildTimelineSchedule(animConfig.maxGrid),
    [animConfig.maxGrid],
  );
  const scheduleRef = useRef(schedule);
  scheduleRef.current = schedule;

  const webCodecsReady = useMemo(() => isWebCodecsSupported(), []);

  // Sync refs
  useEffect(() => {
    isPlayingRef.current = isPlaying;
  }, [isPlaying]);

  useEffect(() => {
    isExportingRef.current = isExporting;
  }, [isExporting]);

  // Helper to rebuild cropped square canvas & WebGL image pyramid
  const rebuildPyramidFromSource = useCallback(
    (
      source: HTMLImageElement | HTMLCanvasElement,
      crop: CropRect | null,
      maxGrid: AnimationConfig['maxGrid'],
    ) => {
      const squareCanvas = crop
        ? renderCroppedSquare(source, crop, 512)
        : (source as HTMLCanvasElement);

      croppedCanvasRef.current = squareCanvas;
      setPreviewThumbUrl(squareCanvas.toDataURL('image/jpeg', 0.85));

      const nextPyramid = buildImagePyramid(squareCanvas, maxGrid);
      const oldPyramid = pyramidRef.current;
      pyramidRef.current = nextPyramid;

      if (rendererRef.current) {
        rendererRef.current.setPyramid(nextPyramid);
        const st = rendererRef.current.renderFrame(scheduleRef.current, timeRef.current, 1, 60);
        setStageLabel(st.stageLabel);
      }

      oldPyramid?.dispose();
    },
    [],
  );

  // Initialize Three.js renderer + demo image once on mount
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const demoCanvas = createDemoImage(512);
    croppedCanvasRef.current = demoCanvas;
    setPreviewThumbUrl(demoCanvas.toDataURL('image/jpeg', 0.85));

    const initialPyramid = buildImagePyramid(demoCanvas, animConfig.maxGrid);
    pyramidRef.current = initialPyramid;

    const sceneRenderer = new SliceSceneRenderer(
      canvas,
      initialPyramid,
      animConfig.material,
      animConfig.aspectRatio,
    );
    const dims = getPreviewDimensions(animConfig.aspectRatio);
    sceneRenderer.resize(dims.width, dims.height, animConfig.aspectRatio);
    rendererRef.current = sceneRenderer;

    // Initial render + live audio controller
    const audio = new LiveAudioController();
    audio.setSchedule(scheduleRef.current);
    audio.setStyle(animConfig.soundStyle);
    audioRef.current = audio;

    const handleFirstGesture = () => {
      if (audio.isUnlocked()) return;
      audio.unlock();
      audio.reset(timeRef.current);
      setAudioUnlocked(true);
      window.removeEventListener('pointerdown', handleFirstGesture);
      window.removeEventListener('keydown', handleFirstGesture);
    };
    window.addEventListener('pointerdown', handleFirstGesture, { passive: true });
    window.addEventListener('keydown', handleFirstGesture, { passive: true });

    const st = sceneRenderer.renderFrame(scheduleRef.current, 0, 1, 60);
    setStageLabel(st.stageLabel);

    let rafId = 0;
    let lastPerf = performance.now();
    let uiSyncAccum = 0;

    const tick = (now: number) => {
      rafId = requestAnimationFrame(tick);
      const dt = Math.min(0.05, (now - lastPerf) / 1000);
      lastPerf = now;

      if (isExportingRef.current) return;

      const curSchedule = scheduleRef.current;
      if (isPlayingRef.current) {
        timeRef.current += dt;
        if (timeRef.current >= curSchedule.duration) {
          timeRef.current = 0; // Seamless loop during interactive preview
          audio.reset(0);
        }
        const state = sceneRenderer.renderFrame(curSchedule, timeRef.current, 1, 60);
        audio.update(timeRef.current);

        uiSyncAccum += dt;
        if (uiSyncAccum >= 0.04) {
          uiSyncAccum = 0;
          setCurrentTime(timeRef.current);
          setStageLabel(state.stageLabel);
        }
      }
    };

    rafId = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('pointerdown', handleFirstGesture);
      window.removeEventListener('keydown', handleFirstGesture);
      audio.dispose();
      audioRef.current = null;
      sceneRenderer.dispose();
      pyramidRef.current?.dispose();
      rendererRef.current = null;
      pyramidRef.current = null;
    };
    // Mount once; config changes handled in dedicated effects below
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Update renderer when aspectRatio changes
  useEffect(() => {
    const r = rendererRef.current;
    if (!r || isExportingRef.current) return;
    const dims = getPreviewDimensions(animConfig.aspectRatio);
    r.resize(dims.width, dims.height, animConfig.aspectRatio);
    const st = r.renderFrame(schedule, timeRef.current, 1, 60);
    setStageLabel(st.stageLabel);
  }, [animConfig.aspectRatio, schedule]);

  // Update shader material style
  useEffect(() => {
    const r = rendererRef.current;
    if (!r) return;
    r.setMaterialStyle(animConfig.material);
    if (!isExportingRef.current) {
      r.renderFrame(schedule, timeRef.current, 1, 60);
    }
  }, [animConfig.material, schedule]);

  // Rebuild pyramid when maxGrid changes
  useEffect(() => {
    if (!croppedCanvasRef.current) return;
    const source = customImage ?? croppedCanvasRef.current;
    rebuildPyramidFromSource(source, customImage ? cropRect : null, animConfig.maxGrid);
    // Clamp playback time if schedule shortened
    if (timeRef.current > schedule.duration) {
      timeRef.current = 0;
      setCurrentTime(0);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [animConfig.maxGrid]);

  // Sync live audio style
  useEffect(() => {
    audioRef.current?.setStyle(animConfig.soundStyle);
  }, [animConfig.soundStyle]);

  // Re-render current frame cleanly & sync audio event list when schedule changes
  useEffect(() => {
    if (timeRef.current > schedule.duration) {
      timeRef.current = 0;
      setCurrentTime(0);
    }
    audioRef.current?.setSchedule(schedule);
    audioRef.current?.reset(timeRef.current);
    const r = rendererRef.current;
    if (r && !isExportingRef.current) {
      const st = r.renderFrame(schedule, timeRef.current, 1, 60);
      setStageLabel(st.stageLabel);
    }
  }, [schedule]);

  // File load handler -> opens 1:1 crop modal (or applies directly if square? Modal lets user confirm/zoom!)
  const handleSelectFile = useCallback((file: File) => {
    if (!file.type.startsWith('image/')) return;
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      // Immediately apply center crop so preview updates right away; if non-square, also offer crop modal
      const isSquare = Math.abs(img.naturalWidth - img.naturalHeight) <= 2;
      const defaultCrop = getDefaultCenterCrop(img.naturalWidth, img.naturalHeight);
      if (isSquare) {
        setCustomImage(img);
        setCropRect(defaultCrop);
        rebuildPyramidFromSource(img, defaultCrop, animConfig.maxGrid);
        timeRef.current = 0;
        setCurrentTime(0);
        audioRef.current?.reset(0);
        setIsPlaying(true);
      } else {
        setPendingCropImage(img);
      }
    };
    img.src = url;
  }, [animConfig.maxGrid, rebuildPyramidFromSource]);

  const handleConfirmCrop = useCallback(
    (newCrop: CropRect) => {
      const targetImg = pendingCropImage ?? customImage;
      if (!targetImg) return;
      setCustomImage(targetImg);
      setCropRect(newCrop);
      setPendingCropImage(null);
      rebuildPyramidFromSource(targetImg, newCrop, animConfig.maxGrid);
      timeRef.current = 0;
      setCurrentTime(0);
      audioRef.current?.reset(0);
      setIsPlaying(true);
    },
    [pendingCropImage, customImage, animConfig.maxGrid, rebuildPyramidFromSource],
  );

  const handleResetDemo = useCallback(() => {
    setCustomImage(null);
    setCropRect(null);
    const demo = createDemoImage(512);
    rebuildPyramidFromSource(demo, null, animConfig.maxGrid);
    timeRef.current = 0;
    setCurrentTime(0);
    audioRef.current?.reset(0);
    setIsPlaying(true);
  }, [animConfig.maxGrid, rebuildPyramidFromSource]);

  const handleSeek = useCallback(
    (t: number) => {
      timeRef.current = t;
      setCurrentTime(t);
      audioRef.current?.reset(t);
      const r = rendererRef.current;
      if (r && !isExportingRef.current) {
        const st = r.renderFrame(schedule, t, 1, 60);
        setStageLabel(st.stageLabel);
      } else {
        setStageLabel(evaluateTimeline(schedule, t).stageLabel);
      }
    },
    [schedule],
  );

  const handleRestart = useCallback(() => {
    audioRef.current?.unlock();
    setAudioUnlocked(true);
    handleSeek(0);
    setIsPlaying(true);
  }, [handleSeek]);

  const handleToggleMute = useCallback(() => {
    audioRef.current?.unlock();
    setAudioUnlocked(true);
    setAnimConfig((prev) => ({
      ...prev,
      soundStyle: prev.soundStyle === 'mute' ? 'musical' : 'mute',
    }));
  }, []);

  const handleStartExport = useCallback(async () => {
    const sceneRenderer = rendererRef.current;
    if (!sceneRenderer || isExportingRef.current) return;

    const wasPlaying = isPlayingRef.current;
    setIsPlaying(false);
    setIsExporting(true);
    isExportingRef.current = true;

    const abortController = new AbortController();
    exportAbortRef.current = abortController;

    const previewDims = getPreviewDimensions(animConfig.aspectRatio);

    try {
      const result = await exportSliceVideo({
        sceneRenderer,
        schedule,
        exportConfig: {
          ...exportConfig,
          aspectRatio: animConfig.aspectRatio,
        },
        soundStyle: animConfig.soundStyle,
        previewWidth: previewDims.width,
        previewHeight: previewDims.height,
        signal: abortController.signal,
        onProgress: (p) => setExportProgress(p),
      });

      triggerDownload(result.blob, result.filename);
    } catch (err) {
      if ((err as DOMException)?.name !== 'AbortError') {
        setExportProgress({
          phase: 'error',
          currentFrame: 0,
          totalFrames: 1,
          elapsedMs: 0,
          etaMs: 0,
          errorMessage: err instanceof Error ? err.message : String(err),
        });
      }
    } finally {
      setIsExporting(false);
      isExportingRef.current = false;
      exportAbortRef.current = null;
      // Restore paused frame cleanly
      const st = sceneRenderer.renderFrame(schedule, timeRef.current, 1, 60);
      setStageLabel(st.stageLabel);
      if (wasPlaying) setIsPlaying(true);
    }
  }, [animConfig.aspectRatio, animConfig.soundStyle, exportConfig, schedule]);

  const handleCancelExport = useCallback(() => {
    exportAbortRef.current?.abort();
  }, []);

  // Drag & drop anywhere on stage
  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
    if (isExporting) return;
    const file = e.dataTransfer.files?.[0];
    if (file) handleSelectFile(file);
  };

  return (
    <div
      className="min-h-screen bg-neutral-950 text-neutral-100 flex flex-col"
      onDragOver={(e) => {
        e.preventDefault();
        if (!isExporting) setIsDragOver(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setIsDragOver(false);
      }}
      onDrop={handleDrop}
    >
      {/* Top Studio Header */}
      <header className="border-b border-neutral-800/80 bg-neutral-950/90 backdrop-blur px-5 py-3">
        <div className="mx-auto flex max-w-6xl items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-amber-400 to-orange-600 text-neutral-950 shadow">
              <Scissors className="h-4 w-4" />
            </div>
            <div>
              <h1 className="text-sm font-bold tracking-tight text-white">
                Slice Pixel Studio
              </h1>
              <p className="text-[11px] text-neutral-400">
                纯前端 3D 二分切割像素画动画生成器 · 支持 1:1 &amp; 9:16 导出 MP4
              </p>
            </div>
          </div>

          <div className="hidden sm:flex items-center gap-2 text-[11px]">
            <span className="inline-flex items-center gap-1 rounded-full border border-neutral-800 bg-neutral-900 px-2.5 py-1 text-neutral-300">
              <Sparkles className="h-3 w-3 text-amber-400" />
              WebGL2 SDF 实时渲染
            </span>
            <span
              className={`rounded-full border px-2.5 py-1 ${
                webCodecsReady
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                  : 'border-amber-500/30 bg-amber-500/10 text-amber-300'
              }`}
            >
              {webCodecsReady ? 'WebCodecs H.264 硬件导出就绪' : 'MediaRecorder 兼容模式'}
            </span>
          </div>
        </div>
      </header>

      {/* Main Workspace */}
      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col lg:flex-row items-start justify-center gap-6 px-4 py-5 sm:px-6">
        {/* Left/Center Canvas Preview & Timeline */}
        <div className="flex w-full flex-1 flex-col items-center gap-4">
          <div
            className={`relative flex items-center justify-center overflow-hidden rounded-2xl border bg-neutral-900 shadow-2xl transition-all duration-300 ${
              isDragOver
                ? 'border-amber-400 ring-2 ring-amber-400/40'
                : 'border-neutral-800/90'
            } ${
              animConfig.aspectRatio === '9:16'
                ? 'h-[620px] sm:h-[680px] aspect-[9/16]'
                : 'w-full max-w-[560px] aspect-square'
            }`}
          >
            <canvas
              ref={canvasRef}
              className="h-full w-full block object-contain"
            />

            {/* Subtle top-left aspect badge */}
            <div className="pointer-events-none absolute left-3 top-3 rounded-md bg-black/55 px-2 py-0.5 font-mono text-[11px] text-neutral-200 backdrop-blur-sm">
              {animConfig.aspectRatio} · {animConfig.maxGrid}×{animConfig.maxGrid}
            </div>

            {/* Drag overlay */}
            {isDragOver && (
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2 bg-neutral-950/80 backdrop-blur-sm">
                <Upload className="h-8 w-8 text-amber-400" />
                <p className="text-sm font-semibold text-amber-200">松开替换底图</p>
              </div>
            )}
          </div>

          <div className="w-full max-w-[560px]">
            <PlaybackBar
              schedule={schedule}
              currentTime={currentTime}
              stageLabel={stageLabel}
              isPlaying={isPlaying}
              isMuted={animConfig.soundStyle === 'mute'}
              audioUnlocked={audioUnlocked}
              disabled={isExporting}
              onTogglePlay={() => {
                audioRef.current?.unlock();
                setAudioUnlocked(true);
                audioRef.current?.reset(timeRef.current);
                setIsPlaying((p) => !p);
              }}
              onRestart={handleRestart}
              onToggleMute={handleToggleMute}
              onSeek={handleSeek}
            />
          </div>
        </div>

        {/* Right Controls & Export Sidebar */}
        <ExportPanel
          previewThumbUrl={previewThumbUrl}
          hasCustomImage={Boolean(customImage)}
          animConfig={animConfig}
          exportConfig={exportConfig}
          exportProgress={exportProgress}
          isExporting={isExporting}
          durationSec={schedule.duration}
          onSelectFile={handleSelectFile}
          onOpenCrop={() => {
            if (customImage) setPendingCropImage(customImage);
          }}
          onResetDemo={handleResetDemo}
          onChangeAnimConfig={(patch) =>
            setAnimConfig((prev) => ({ ...prev, ...patch }))
          }
          onChangeExportConfig={(patch) =>
            setExportConfig((prev) => ({ ...prev, ...patch }))
          }
          onStartExport={handleStartExport}
          onCancelExport={handleCancelExport}
        />
      </main>

      {/* Interactive 1:1 Crop Modal */}
      {pendingCropImage && (
        <ImageCropModal
          image={pendingCropImage}
          initialCrop={pendingCropImage === customImage && cropRect ? cropRect : undefined}
          onCancel={() => setPendingCropImage(null)}
          onConfirm={handleConfirmCrop}
        />
      )}
    </div>
  );
}
