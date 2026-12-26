import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Scissors, Upload } from 'lucide-react';
import { ExportPanel } from './components/ExportPanel';
import { GitHubLink } from './components/GitHubLink';
import { ImageCropModal } from './components/ImageCropModal';
import { LanguageSwitcher } from './components/LanguageSwitcher';
import { PlaybackBar } from './components/PlaybackBar';
import { useI18n } from './i18n/I18nContext';
import {
  exportSliceVideo,
  isWebCodecsSupported,
  triggerDownload,
} from './engine/exporter';
import {
  buildImagePyramid,
  createDemoImage,
  getDefaultCenterCrop,
  loadDefaultDemoCanvas,
  renderCroppedSquare,
} from './engine/imagePyramid';
import { SliceSceneRenderer } from './engine/renderer';
import { LiveAudioController } from './engine/soundEngine';
import { getTablePreset } from './engine/tableAssets';
import { buildTimelineSchedule, evaluateTimeline } from './engine/timeline';
import {
  DEFAULT_VIDEO_DURATION,
  type AnimationConfig,
  type CropRect,
  type ExportConfig,
  type ExportPerfBreakdown,
  type ExportProgress,
  type ImagePyramid,
  type SoundStyle,
  type TimelineState,
} from './engine/types';
import { isPerfDiagnosticsEnabled } from './engine/webCodecsCore';

function getDefaultPreviewDimensions(aspectRatio: AnimationConfig['aspectRatio']): {
  width: number;
  height: number;
} {
  return aspectRatio === '9:16'
    ? { width: 720, height: 1280 }
    : { width: 960, height: 960 };
}

function copyTextExecCommandSync(text: string): boolean {
  try {
    if (typeof document === 'undefined') return false;
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    ta.style.pointerEvents = 'none';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    ta.setSelectionRange(0, text.length);
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

async function copyTextWithFallback(text: string): Promise<boolean> {
  // Run sync execCommand directly inside click gesture on non-HTTPS LAN URLs where clipboard API is absent
  if (
    typeof window !== 'undefined' &&
    window.isSecureContext &&
    typeof navigator !== 'undefined' &&
    navigator.clipboard?.writeText
  ) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to execCommand fallback
    }
  }
  return copyTextExecCommandSync(text);
}

function measurePreviewDimensions(
  canvas: HTMLCanvasElement | null,
  aspectRatio: AnimationConfig['aspectRatio'],
): { width: number; height: number } {
  const fallback = getDefaultPreviewDimensions(aspectRatio);
  if (!canvas) return fallback;
  const rect = canvas.getBoundingClientRect();
  if (rect.width < 32 || rect.height < 32) return fallback;

  // Match physical screen pixels 1:1 (capped at 2x DPR & 1920px max side) to eliminate CSS resampling moire
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  let targetW = Math.round(rect.width * dpr);
  let targetH = Math.round(rect.height * dpr);

  if (aspectRatio === '9:16') {
    const clampedH = Math.max(640, Math.min(1920, targetH));
    targetH = clampedH;
    targetW = Math.round((targetH * 9) / 16);
  } else {
    const side = Math.max(480, Math.min(1920, Math.max(targetW, targetH)));
    targetW = side;
    targetH = side;
  }

  return { width: Math.max(32, targetW), height: Math.max(32, targetH) };
}

export default function App() {
  const { t } = useI18n();

  const [animConfig, setAnimConfig] = useState<AnimationConfig>({
    maxGrid: 128,
    durationSec: DEFAULT_VIDEO_DURATION,
    tableStyle: 'oak-craft',
    material: 'jelly',
    handStyle: 'glove-chef',
    motionStyle: 'draw-slice',
    humanizeLevel: 'vivid',
    turnMode: 'board-turn',
    enableLeftHand: true,
    aspectRatio: '1:1',
    soundStyle: 'jelly-mochi',
  });

  const [exportConfig, setExportConfig] = useState<ExportConfig>({
    aspectRatio: '1:1',
    resolution: '1080',
    fps: 60,
    motionBlur: 4,
    bitrateMbps: 14,
  });

  const effectiveExportConfig = useMemo<ExportConfig>(
    () => ({ ...exportConfig, aspectRatio: animConfig.aspectRatio }),
    [exportConfig, animConfig.aspectRatio],
  );

  // Image & custom tabletop source state
  const [customImage, setCustomImage] = useState<HTMLImageElement | null>(null);
  const [cropRect, setCropRect] = useState<CropRect | null>(null);
  const [pendingCropImage, setPendingCropImage] = useState<HTMLImageElement | null>(null);
  const [previewThumbUrl, setPreviewThumbUrl] = useState<string>('');
  const [imageError, setImageError] = useState<string | null>(null);
  const [customTableThumbUrl, setCustomTableThumbUrl] = useState<string | null>(null);
  const [customTableBgHex, setCustomTableBgHex] = useState<number | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);

  // Playback state (preview audio defaults to muted; 1-click speaker icon toggles playback)
  const [isPlaying, setIsPlaying] = useState(true);
  const [currentTime, setCurrentTime] = useState(0);
  const [stageState, setStageState] = useState<{
    isFinished: boolean;
    colsBefore: number;
    rowsBefore: number;
    colsAfter: number;
    rowsAfter: number;
  }>({ isFinished: false, colsBefore: 1, rowsBefore: 1, colsAfter: 2, rowsAfter: 1 });
  const [isPreviewMuted, setIsPreviewMuted] = useState(true);

  const syncStageFromState = useCallback((st: TimelineState) => {
    setStageState((prev) =>
      prev.isFinished === st.isFinished &&
      prev.colsBefore === st.colsBefore &&
      prev.rowsBefore === st.rowsBefore &&
      prev.colsAfter === st.colsAfter &&
      prev.rowsAfter === st.rowsAfter
        ? prev
        : {
            isFinished: st.isFinished,
            colsBefore: st.colsBefore,
            rowsBefore: st.rowsBefore,
            colsAfter: st.colsAfter,
            rowsAfter: st.rowsAfter,
          },
    );
  }, []);

  const stageLabel = stageState.isFinished
    ? t.playback.stageDone(stageState.colsAfter, stageState.rowsAfter)
    : `${stageState.colsBefore}×${stageState.rowsBefore} → ${stageState.colsAfter}×${stageState.rowsAfter}`;

  // Export state
  const [isExporting, setIsExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState<ExportProgress | null>(null);
  const [perfOverlay, setPerfOverlay] = useState<ExportPerfBreakdown | null>(null);
  const [perfCopyState, setPerfCopyState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const perfDiagEnabled = useMemo(() => isPerfDiagnosticsEnabled(), []);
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
  const hasCustomImageRef = useRef(false);
  const maxGridRef = useRef(animConfig.maxGrid);
  maxGridRef.current = animConfig.maxGrid;
  const aspectRatioRef = useRef(animConfig.aspectRatio);
  aspectRatioRef.current = animConfig.aspectRatio;
  const previewDimsRef = useRef(getDefaultPreviewDimensions(animConfig.aspectRatio));
  const lastSoundStyleRef = useRef<SoundStyle>('jelly-mochi');
  const activeBlobUrlRef = useRef<string | null>(null);
  const pendingBlobUrlRef = useRef<string | null>(null);
  const defaultDemoPromiseRef = useRef<Promise<void> | null>(null);
  const prevMaxGridRef = useRef<AnimationConfig['maxGrid']>(animConfig.maxGrid);
  const hasMountedSceneEffectsRef = useRef(false);

  const schedule = useMemo(
    () => buildTimelineSchedule(animConfig.maxGrid, animConfig.durationSec),
    [animConfig.maxGrid, animConfig.durationSec],
  );
  const scheduleRef = useRef(schedule);
  scheduleRef.current = schedule;
  const prevScheduleDurationRef = useRef(schedule.duration);

  const webCodecsReady = useMemo(() => isWebCodecsSupported(), []);

  // Sync refs
  useEffect(() => {
    isPlayingRef.current = isPlaying;
  }, [isPlaying]);

  useEffect(() => {
    isExportingRef.current = isExporting;
  }, [isExporting]);

  useEffect(() => {
    hasCustomImageRef.current = Boolean(customImage);
  }, [customImage]);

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
        syncStageFromState(st);
      }

      oldPyramid?.dispose();
    },
    [syncStageFromState],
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
      animConfig.tableStyle,
      animConfig.handStyle,
      animConfig.motionStyle,
      () => {
        if (!isExportingRef.current && rendererRef.current) {
          rendererRef.current.renderFrame(scheduleRef.current, timeRef.current, 1, 60);
        }
      },
      animConfig.humanizeLevel,
      animConfig.turnMode,
      animConfig.enableLeftHand,
    );
    const dims = measurePreviewDimensions(canvas, animConfig.aspectRatio);
    previewDimsRef.current = dims;
    sceneRenderer.resize(dims.width, dims.height, animConfig.aspectRatio);
    rendererRef.current = sceneRenderer;

    // Immediately upgrade from sync fallback to the curated photographic default portrait
    let disposed = false;
    const demoPromise = loadDefaultDemoCanvas(512)
      .then((portraitCanvas) => {
        if (disposed || hasCustomImageRef.current) return;
        rebuildPyramidFromSource(portraitCanvas, null, maxGridRef.current);
      })
      .finally(() => {
        if (defaultDemoPromiseRef.current === demoPromise) {
          defaultDemoPromiseRef.current = null;
        }
      });
    defaultDemoPromiseRef.current = demoPromise;

    // Initial render + live audio controller (starts silently muted until user clicks speaker button)
    const audio = new LiveAudioController();
    audio.setTurnMode(animConfig.turnMode);
    audio.setSchedule(scheduleRef.current);
    audio.setStyle(animConfig.soundStyle);
    audio.setPreviewMuted(true);
    audioRef.current = audio;

    const st = sceneRenderer.renderFrame(scheduleRef.current, 0, 1, 60);
    syncStageFromState(st);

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
          syncStageFromState(state);
        }
      }
    };

    rafId = requestAnimationFrame(tick);

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      audio.dispose();
      audioRef.current = null;
      sceneRenderer.dispose();
      pyramidRef.current?.dispose();
      rendererRef.current = null;
      pyramidRef.current = null;
      if (activeBlobUrlRef.current) {
        URL.revokeObjectURL(activeBlobUrlRef.current);
        activeBlobUrlRef.current = null;
      }
      if (pendingBlobUrlRef.current) {
        URL.revokeObjectURL(pendingBlobUrlRef.current);
        pendingBlobUrlRef.current = null;
      }
    };
    // Mount once; config changes handled in dedicated effects below
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keep preview canvas backing resolution locked 1:1 to physical display pixels (eliminates CSS resampling moire)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const syncPreviewResolution = () => {
      const r = rendererRef.current;
      if (!r || isExportingRef.current) return;
      const ratio = aspectRatioRef.current;
      const dims = measurePreviewDimensions(canvas, ratio);
      const prev = previewDimsRef.current;
      if (dims.width === prev.width && dims.height === prev.height) return;
      previewDimsRef.current = dims;
      r.resize(dims.width, dims.height, ratio);
      const st = r.renderFrame(scheduleRef.current, timeRef.current, 1, 60);
      syncStageFromState(st);
    };

    const ro = new ResizeObserver(syncPreviewResolution);
    ro.observe(canvas);
    window.addEventListener('resize', syncPreviewResolution);

    return () => {
      ro.disconnect();
      window.removeEventListener('resize', syncPreviewResolution);
    };
  }, [syncStageFromState]);

  // Update renderer when aspectRatio changes
  useEffect(() => {
    if (!hasMountedSceneEffectsRef.current) return;
    const r = rendererRef.current;
    if (!r || isExportingRef.current) return;
    const dims = measurePreviewDimensions(canvasRef.current, animConfig.aspectRatio);
    previewDimsRef.current = dims;
    r.resize(dims.width, dims.height, animConfig.aspectRatio);
    const st = r.renderFrame(scheduleRef.current, timeRef.current, 1, 60);
    syncStageFromState(st);
  }, [animConfig.aspectRatio, syncStageFromState]);

  // Update shader material style & AI macro PBR detail map
  useEffect(() => {
    if (!hasMountedSceneEffectsRef.current) return;
    const r = rendererRef.current;
    if (!r) return;
    void r.setMaterialStyle(animConfig.material).then(() => {
      if (!isExportingRef.current) {
        r.renderFrame(scheduleRef.current, timeRef.current, 1, 60);
      }
    });
    if (!isExportingRef.current) {
      r.renderFrame(scheduleRef.current, timeRef.current, 1, 60);
    }
  }, [animConfig.material]);

  // Update photorealistic tabletop preset / custom table
  useEffect(() => {
    if (!hasMountedSceneEffectsRef.current) return;
    const r = rendererRef.current;
    if (!r) return;
    void r.setTableStyle(animConfig.tableStyle).then(() => {
      if (!isExportingRef.current) {
        r.renderFrame(scheduleRef.current, timeRef.current, 1, 60);
      }
    });
  }, [animConfig.tableStyle]);

  // Update photorealistic hand / real knife appearance
  useEffect(() => {
    if (!hasMountedSceneEffectsRef.current) return;
    const r = rendererRef.current;
    if (!r) return;
    void r.setHandStyle(animConfig.handStyle).then(() => {
      if (!isExportingRef.current) {
        r.renderFrame(scheduleRef.current, timeRef.current, 1, 60);
      }
    });
  }, [animConfig.handStyle]);

  // Update 6 real-human cutting schools & humanize micro-behavior controls
  useEffect(() => {
    audioRef.current?.setTurnMode(animConfig.turnMode);
    if (!hasMountedSceneEffectsRef.current) {
      hasMountedSceneEffectsRef.current = true;
      return;
    }
    const r = rendererRef.current;
    if (!r) return;
    r.setMotionStyle(animConfig.motionStyle);
    r.setHumanizeLevel(animConfig.humanizeLevel);
    r.setTurnMode(animConfig.turnMode);
    r.setEnableLeftHand(animConfig.enableLeftHand);
    if (!isExportingRef.current) {
      r.renderFrame(scheduleRef.current, timeRef.current, 1, 60);
    }
  }, [
    animConfig.motionStyle,
    animConfig.humanizeLevel,
    animConfig.turnMode,
    animConfig.enableLeftHand,
  ]);

  // Rebuild pyramid when maxGrid changes (skip redundant initial mount rebuild)
  useEffect(() => {
    if (prevMaxGridRef.current === animConfig.maxGrid) return;
    prevMaxGridRef.current = animConfig.maxGrid;
    if (!croppedCanvasRef.current) return;
    const source = customImage ?? croppedCanvasRef.current;
    rebuildPyramidFromSource(source, customImage ? cropRect : null, animConfig.maxGrid);
    // Clamp playback time if schedule shortened
    if (timeRef.current > scheduleRef.current.duration) {
      timeRef.current = 0;
      setCurrentTime(0);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [animConfig.maxGrid]);

  // Sync live audio style & remember last non-mute sound pack
  useEffect(() => {
    if (animConfig.soundStyle !== 'mute') {
      lastSoundStyleRef.current = animConfig.soundStyle;
    }
    audioRef.current?.setStyle(animConfig.soundStyle);
  }, [animConfig.soundStyle]);

  // Re-render current frame cleanly & sync audio event list when schedule changes
  useEffect(() => {
    const prevDuration = prevScheduleDurationRef.current;
    if (prevDuration !== schedule.duration) {
      const progress =
        prevDuration > 0 ? Math.max(0, Math.min(1, timeRef.current / prevDuration)) : 0;
      const mappedTime = progress * schedule.duration;
      timeRef.current = mappedTime;
      setCurrentTime(mappedTime);
      prevScheduleDurationRef.current = schedule.duration;
    } else if (timeRef.current > schedule.duration) {
      timeRef.current = 0;
      setCurrentTime(0);
    }
    audioRef.current?.setSchedule(schedule);
    audioRef.current?.reset(timeRef.current);
    const r = rendererRef.current;
    if (r && !isExportingRef.current) {
      const st = r.renderFrame(schedule, timeRef.current, 1, 60);
      syncStageFromState(st);
    }
  }, [schedule, syncStageFromState]);

  // File load handler -> opens 1:1 crop modal for non-square images (with Blob URL lifecycle & error feedback)
  const handleSelectFile = useCallback(
    (file: File) => {
      if (!file.type.startsWith('image/')) {
        setImageError(t.sourceImage.unsupportedFormatError);
        return;
      }
      setImageError(null);
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const isSquare = Math.abs(img.naturalWidth - img.naturalHeight) <= 2;
        const defaultCrop = getDefaultCenterCrop(img.naturalWidth, img.naturalHeight);
        if (isSquare) {
          if (pendingBlobUrlRef.current) {
            URL.revokeObjectURL(pendingBlobUrlRef.current);
            pendingBlobUrlRef.current = null;
          }
          if (activeBlobUrlRef.current) {
            URL.revokeObjectURL(activeBlobUrlRef.current);
          }
          activeBlobUrlRef.current = url;
          setCustomImage(img);
          setCropRect(defaultCrop);
          rebuildPyramidFromSource(img, defaultCrop, animConfig.maxGrid);
          timeRef.current = 0;
          setCurrentTime(0);
          audioRef.current?.reset(0);
          setIsPlaying(true);
        } else {
          if (pendingBlobUrlRef.current && pendingBlobUrlRef.current !== activeBlobUrlRef.current) {
            URL.revokeObjectURL(pendingBlobUrlRef.current);
          }
          pendingBlobUrlRef.current = url;
          setPendingCropImage(img);
        }
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        setImageError(t.sourceImage.loadFailedError);
      };
      img.src = url;
    },
    [animConfig.maxGrid, rebuildPyramidFromSource, t.sourceImage.loadFailedError, t.sourceImage.unsupportedFormatError],
  );

  const handleCancelCrop = useCallback(() => {
    if (pendingBlobUrlRef.current && pendingBlobUrlRef.current !== activeBlobUrlRef.current) {
      URL.revokeObjectURL(pendingBlobUrlRef.current);
    }
    pendingBlobUrlRef.current = null;
    setPendingCropImage(null);
  }, []);

  const handleConfirmCrop = useCallback(
    (newCrop: CropRect) => {
      const targetImg = pendingCropImage ?? customImage;
      if (!targetImg) return;
      if (pendingBlobUrlRef.current && pendingBlobUrlRef.current !== activeBlobUrlRef.current) {
        if (activeBlobUrlRef.current) {
          URL.revokeObjectURL(activeBlobUrlRef.current);
        }
        activeBlobUrlRef.current = pendingBlobUrlRef.current;
      }
      pendingBlobUrlRef.current = null;
      setCustomImage(targetImg);
      setCropRect(newCrop);
      setPendingCropImage(null);
      setImageError(null);
      rebuildPyramidFromSource(targetImg, newCrop, animConfig.maxGrid);
      timeRef.current = 0;
      setCurrentTime(0);
      audioRef.current?.reset(0);
      setIsPlaying(true);
    },
    [pendingCropImage, customImage, animConfig.maxGrid, rebuildPyramidFromSource],
  );

  const handleResetDemo = useCallback(() => {
    if (activeBlobUrlRef.current) {
      URL.revokeObjectURL(activeBlobUrlRef.current);
      activeBlobUrlRef.current = null;
    }
    if (pendingBlobUrlRef.current) {
      URL.revokeObjectURL(pendingBlobUrlRef.current);
      pendingBlobUrlRef.current = null;
    }
    setImageError(null);
    setCustomImage(null);
    setCropRect(null);
    hasCustomImageRef.current = false;
    const demoPromise = loadDefaultDemoCanvas(512)
      .then((demo) => {
        if (hasCustomImageRef.current) return;
        rebuildPyramidFromSource(demo, null, maxGridRef.current);
        timeRef.current = 0;
        setCurrentTime(0);
        audioRef.current?.reset(0);
        setIsPlaying(true);
      })
      .finally(() => {
        if (defaultDemoPromiseRef.current === demoPromise) {
          defaultDemoPromiseRef.current = null;
        }
      });
    defaultDemoPromiseRef.current = demoPromise;
  }, [rebuildPyramidFromSource]);

  const handleSelectCustomTable = useCallback((file: File) => {
    if (!file.type.startsWith('image/')) return;
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const r = rendererRef.current;
      if (r) {
        const thumbUrl = r.setCustomTableImage(img);
        if (thumbUrl) {
          setCustomTableThumbUrl(thumbUrl);
          setCustomTableBgHex(r.getCustomTableAsset()?.bgHex ?? null);
          setAnimConfig((prev) => ({ ...prev, tableStyle: 'custom' }));
          void r.setTableStyle('custom').then(() => {
            if (!isExportingRef.current) {
              r.renderFrame(scheduleRef.current, timeRef.current, 1, 60);
            }
          });
        }
      }
      URL.revokeObjectURL(url);
    };
    img.onerror = () => URL.revokeObjectURL(url);
    img.src = url;
  }, []);

  const handleClearCustomTable = useCallback(() => {
    rendererRef.current?.setCustomTableImage(null);
    setCustomTableThumbUrl(null);
    setCustomTableBgHex(null);
    setAnimConfig((prev) =>
      prev.tableStyle === 'custom' ? { ...prev, tableStyle: 'oak-craft' } : prev,
    );
  }, []);

  const handleAuditionSound = useCallback((style: SoundStyle): number => {
    return audioRef.current?.audition(style) ?? 0;
  }, []);

  const handleStopAudition = useCallback(() => {
    audioRef.current?.stopAudition();
  }, []);

  const handleSeek = useCallback(
    (t: number) => {
      timeRef.current = t;
      setCurrentTime(t);
      audioRef.current?.reset(t);
      const r = rendererRef.current;
      if (r && !isExportingRef.current) {
        const st = r.renderFrame(schedule, t, 1, 60);
        syncStageFromState(st);
      } else {
        syncStageFromState(
          evaluateTimeline(schedule, t, {
            motionStyle: animConfig.motionStyle,
            materialStyle: animConfig.material,
            humanizeLevel: animConfig.humanizeLevel,
            turnMode: animConfig.turnMode,
            enableLeftHand: animConfig.enableLeftHand && animConfig.handStyle !== 'real-knife',
          }),
        );
      }
    },
    [
      schedule,
      animConfig.motionStyle,
      animConfig.material,
      animConfig.humanizeLevel,
      animConfig.turnMode,
      animConfig.enableLeftHand,
      animConfig.handStyle,
      syncStageFromState,
    ],
  );

  const handleRestart = useCallback(() => {
    handleSeek(0);
    setIsPlaying(true);
  }, [handleSeek]);

  const handleToggleMute = useCallback(() => {
    const currentlyMuted = isPreviewMuted || animConfig.soundStyle === 'mute';
    if (currentlyMuted) {
      const nextStyle =
        animConfig.soundStyle === 'mute' ? lastSoundStyleRef.current : animConfig.soundStyle;
      if (animConfig.soundStyle === 'mute') {
        setAnimConfig((prev) => ({ ...prev, soundStyle: nextStyle }));
      }
      // Synchronous inside user click gesture -> guarantees instant Web Audio start on Safari/iOS/Chrome
      audioRef.current?.setStyle(nextStyle);
      audioRef.current?.setPreviewMuted(false, timeRef.current);
      setIsPreviewMuted(false);
    } else {
      audioRef.current?.setPreviewMuted(true, timeRef.current);
      setIsPreviewMuted(true);
    }
  }, [isPreviewMuted, animConfig.soundStyle]);

  const handleStartExport = useCallback(async () => {
    const sceneRenderer = rendererRef.current;
    if (!sceneRenderer || isExportingRef.current) return;

    const wasPlaying = isPlayingRef.current;
    setIsPlaying(false);
    setIsExporting(true);
    isExportingRef.current = true;
    if (perfDiagEnabled) {
      setPerfOverlay(null);
      setPerfCopyState('idle');
    }

    const abortController = new AbortController();
    exportAbortRef.current = abortController;

    const previewDims = measurePreviewDimensions(canvasRef.current, animConfig.aspectRatio);
    previewDimsRef.current = previewDims;

    // On older mobile browsers without WebCodecs VideoEncoder, MediaRecorder needs a gesture-unlocked
    // AudioContext created synchronously inside this click handler before any async `await`.
    let primedAudioContext: AudioContext | null = null;
    if (!isWebCodecsSupported() && animConfig.soundStyle !== 'mute' && typeof window !== 'undefined') {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        try {
          primedAudioContext = new AudioCtx();
          if (primedAudioContext.state === 'suspended') {
            void primedAudioContext.resume().catch(() => {});
          }
        } catch {
          primedAudioContext = null;
        }
      }
    }

    let handedOffAudioContext = false;
    try {
      // Ensure the default photographic portrait has replaced the temporary sync placeholder before export
      if (!hasCustomImageRef.current && defaultDemoPromiseRef.current) {
        await defaultDemoPromiseRef.current;
      }
      if (abortController.signal.aborted) {
        throw new DOMException('Export cancelled', 'AbortError');
      }

      handedOffAudioContext = true;
      const result = await exportSliceVideo({
        sceneRenderer,
        croppedCanvas: croppedCanvasRef.current,
        schedule,
        exportConfig: effectiveExportConfig,
        soundStyle: animConfig.soundStyle,
        turnMode: animConfig.turnMode,
        previewWidth: previewDims.width,
        previewHeight: previewDims.height,
        primedAudioContext,
        signal: abortController.signal,
        onProgress: (p) => setExportProgress(p),
      });

      if (perfDiagEnabled && result.perf) {
        setPerfOverlay(result.perf);
        setPerfCopyState('idle');
      }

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
      if (primedAudioContext && !handedOffAudioContext) {
        try {
          void primedAudioContext.close();
        } catch {
          // ignore close errors
        }
      }
      setIsExporting(false);
      isExportingRef.current = false;
      exportAbortRef.current = null;
      const st = sceneRenderer.renderFrame(schedule, timeRef.current, 1, 60);
      syncStageFromState(st);
      if (wasPlaying) setIsPlaying(true);
    }
  }, [animConfig.aspectRatio, animConfig.soundStyle, animConfig.turnMode, effectiveExportConfig, schedule, syncStageFromState]);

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

  const stageBgHex =
    animConfig.tableStyle === 'custom' && customTableBgHex !== null
      ? customTableBgHex
      : getTablePreset(animConfig.tableStyle === 'custom' ? 'oak-craft' : animConfig.tableStyle).bgHex;
  const stageBgColor = `#${stageBgHex.toString(16).padStart(6, '0')}`;

  return (
    <div
      className="relative min-h-screen lg:h-dvh text-slate-900 flex flex-col overflow-x-clip lg:overflow-hidden"
      onDragOver={(e) => {
        e.preventDefault();
        if (!isExporting) setIsDragOver(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setIsDragOver(false);
      }}
      onDrop={handleDrop}
    >
      {/* Purified L2 ice-sky ambient caustics behind glass panels */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden z-0" aria-hidden="true">
        <div
          className="prism-caustic-orb"
          style={{
            width: 380,
            height: 380,
            left: '-60px',
            top: '-30px',
            background: 'rgba(147, 197, 253, 0.34)',
          }}
        />
        <div
          className="prism-caustic-orb"
          style={{
            width: 340,
            height: 340,
            left: '16%',
            bottom: '-80px',
            background: 'rgba(199, 210, 254, 0.30)',
          }}
        />
        <div
          className="prism-caustic-orb"
          style={{
            width: 380,
            height: 380,
            right: '-60px',
            top: '-40px',
            background: 'rgba(186, 230, 253, 0.32)',
          }}
        />
        <div
          className="prism-caustic-ring"
          style={{
            width: 520,
            height: 520,
            left: '-170px',
            bottom: '-150px',
            opacity: 0.42,
          }}
        />
      </div>

      {/* Desktop Floating Top-Right GitHub Capsule */}
      <div className="hidden lg:block fixed top-3.5 right-4 z-30">
        <GitHubLink variant="pill" />
      </div>

      {/* Mobile Compact Floating Liquid Glass Header (hidden on desktop where brand sits in left dock) */}
      <header className="relative z-30 lg:hidden px-4 pt-3.5 pb-0.5">
        <div className="liquid-glass mx-auto max-w-xl rounded-full px-3.5 py-2 flex items-center justify-between gap-2">
          <div className="relative z-10 flex items-center gap-2 min-w-0">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-sky-400 to-blue-600 text-white shadow-md shadow-blue-600/30">
              <Scissors className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h1 className="text-sm font-bold tracking-tight text-slate-900 truncate whitespace-nowrap leading-tight">
                {t.brand.name}
              </h1>
              <p className="text-xs text-slate-500 truncate whitespace-nowrap leading-tight">
                {t.brand.subtitle}
              </p>
            </div>
          </div>

          <div className="relative z-20 flex items-center gap-1.5 shrink-0">
            <LanguageSwitcher />
            <GitHubLink variant="icon" />
            <span
              title={
                webCodecsReady ? t.header.webCodecsReadyTitle : t.header.compatModeTitle
              }
              className={`shrink-0 rounded-full border px-2 py-0.5 font-mono text-xs font-semibold whitespace-nowrap ${
                webCodecsReady
                  ? 'border-emerald-500/30 bg-emerald-500/12 text-emerald-700'
                  : 'border-amber-500/30 bg-amber-500/12 text-amber-700'
              }`}
            >
              {webCodecsReady ? 'H.264' : t.header.compatBadge}
            </span>
          </div>
        </div>
      </header>

      {/* Main Workspace:
          Mobile (< lg): Playback stage on TOP (order-1), Controls panel BELOW (order-2)
          Desktop (>= lg): Compact Controls dock on LEFT (lg:order-1), Maximized Playback stage on RIGHT (lg:order-2) */}
      <main className="relative z-10 mx-auto flex w-full max-w-[1640px] flex-1 min-h-0 flex-col lg:flex-row lg:items-center lg:justify-center gap-4 lg:gap-5 px-3 py-3 sm:px-5 lg:px-5 lg:py-3">
        {/* Compact Left Control Dock on Desktop / Bottom Controls on Mobile */}
        <ExportPanel
          previewThumbUrl={previewThumbUrl}
          hasCustomImage={Boolean(customImage)}
          imageError={imageError}
          customTableThumbUrl={customTableThumbUrl}
          webCodecsReady={webCodecsReady}
          animConfig={animConfig}
          exportConfig={effectiveExportConfig}
          exportProgress={exportProgress}
          isExporting={isExporting}
          durationSec={schedule.duration}
          onSelectFile={handleSelectFile}
          onOpenCrop={() => {
            if (customImage) setPendingCropImage(customImage);
          }}
          onResetDemo={handleResetDemo}
          onSelectCustomTable={handleSelectCustomTable}
          onClearCustomTable={handleClearCustomTable}
          onAuditionSound={handleAuditionSound}
          onStopAudition={handleStopAudition}
          onChangeAnimConfig={(patch) =>
            setAnimConfig((prev) => ({ ...prev, ...patch }))
          }
          onChangeExportConfig={(patch) =>
            setExportConfig((prev) => ({ ...prev, ...patch }))
          }
          onStartExport={handleStartExport}
          onCancelExport={handleCancelExport}
        />

        {/* Right Hero Playback Stage on Desktop / Top Stage on Mobile */}
        <section className="order-1 lg:order-2 flex w-full flex-1 min-w-0 lg:h-full min-h-0 flex-col items-center justify-center gap-2">
          {/* Maximized Crystal Glass Bezel around the 3D WebGL Canvas */}
          <div
            className={`liquid-stage-frame relative inline-flex items-center justify-center rounded-[22px] p-1.5 transition-all duration-300 ${
              isDragOver ? 'ring-2 ring-blue-500/70 shadow-blue-500/20' : ''
            } ${
              animConfig.aspectRatio === '9:16'
                ? 'h-[min(78dvh,720px)] sm:h-[min(80dvh,780px)] lg:h-[calc(100dvh-76px)] max-w-full'
                : 'w-full max-w-[min(94vw,76dvh)] lg:h-[min(calc(100dvh-76px),calc(100vw-412px),1260px)] lg:w-auto lg:max-w-full'
            }`}
          >
            <div
              className={`relative overflow-hidden rounded-[15px] shadow-inner ${
                animConfig.aspectRatio === '9:16'
                  ? 'h-full aspect-[9/16] max-w-full'
                  : 'w-full lg:w-auto lg:h-full aspect-square'
              }`}
              style={{ backgroundColor: stageBgColor }}
            >
              <canvas
                ref={canvasRef}
                className="h-full w-full block object-cover"
              />

              {/* Light Frosted Drag Overlay */}
              {isDragOver && (
                <div
                  className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2"
                  style={{
                    background: 'rgba(248, 251, 255, 0.78)',
                    backdropFilter: 'blur(16px) saturate(180%)',
                    WebkitBackdropFilter: 'blur(16px) saturate(180%)',
                  }}
                >
                  <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-sky-400 to-blue-600 text-white shadow-lg shadow-blue-600/30">
                    <Upload className="h-6 w-6" />
                  </div>
                  <p className="text-sm font-semibold text-slate-900 whitespace-nowrap">
                    {t.dragOverlay.dropToReplace}
                  </p>
                </div>
              )}
            </div>
          </div>

          <div className="w-full max-w-[680px] shrink-0">
            <PlaybackBar
              schedule={schedule}
              currentTime={currentTime}
              stageLabel={stageLabel}
              isPlaying={isPlaying}
              isMuted={isPreviewMuted || animConfig.soundStyle === 'mute'}
              disabled={isExporting}
              onTogglePlay={() => {
                audioRef.current?.reset(timeRef.current);
                setIsPlaying((p) => !p);
              }}
              onRestart={handleRestart}
              onToggleMute={handleToggleMute}
              onSeek={handleSeek}
            />
          </div>
        </section>
      </main>

      {/* Interactive 1:1 Crop Modal */}
      {pendingCropImage && (
        <ImageCropModal
          image={pendingCropImage}
          initialCrop={pendingCropImage === customImage && cropRect ? cropRect : undefined}
          onCancel={handleCancelCrop}
          onConfirm={handleConfirmCrop}
        />
      )}

      {/* Opt-in stage timing diagnostics overlay (ONLY rendered when URL includes ?perf=1) */}
      {perfDiagEnabled && perfOverlay && (
        <div
          id="slice-perf-overlay"
          className="fixed bottom-3 right-3 z-50 w-[min(92vw,360px)] rounded-2xl border border-slate-700/80 bg-slate-900/92 p-3 text-[11px] font-mono text-slate-100 shadow-2xl"
        >
          <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-slate-700/70">
            <span className="font-bold text-sky-300">
              Perf ({perfOverlay.mode} · W={perfOverlay.workerCount})
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  const text = JSON.stringify(perfOverlay);
                  void copyTextWithFallback(text).then((ok) =>
                    setPerfCopyState(ok ? 'copied' : 'failed'),
                  );
                }}
                className="rounded-md bg-sky-500/20 px-2 py-0.5 text-sky-200 hover:bg-sky-500/30 cursor-pointer"
              >
                {perfCopyState === 'copied'
                  ? 'Copied'
                  : perfCopyState === 'failed'
                    ? 'Copy Failed'
                    : 'Copy JSON'}
              </button>
              <button
                type="button"
                onClick={() => setPerfOverlay(null)}
                className="rounded-md bg-slate-700/70 px-1.5 py-0.5 text-slate-300 hover:bg-slate-600 cursor-pointer"
              >
                ×
              </button>
            </div>
          </div>
          <div className="mt-1.5 space-y-0.5 text-slate-200 leading-relaxed">
            <div>
              {perfOverlay.width}×{perfOverlay.height}@{perfOverlay.fps} · {perfOverlay.motionBlur}× ·{' '}
              {perfOverlay.materialStyle} · {(perfOverlay.totalMs / 1000).toFixed(2)}s (
              {Math.round(perfOverlay.totalFrames / Math.max(0.001, perfOverlay.totalMs / 1000))} fps)
            </div>
            <div className="text-slate-300">
              prep {Math.round(perfOverlay.prepareMs)}ms · audio {Math.round(perfOverlay.audioSynthMs)}ms (
              {perfOverlay.audioBackend}) · mux {Math.round(perfOverlay.flushMuxMs)}ms
            </div>
            <div className="text-slate-300">
              render {Math.round(perfOverlay.renderMs)}ms · vf {Math.round(perfOverlay.videoFrameMs)}ms ·
              enc {Math.round(perfOverlay.encodeCallMs)}ms · wait {Math.round(perfOverlay.queueWaitMs)}ms
            </div>
            <div className="text-slate-400">
              paths: sDir={perfOverlay.renderPaths.singleDirect} sRt={perfOverlay.renderPaths.singleRt}{' '}
              spDir={perfOverlay.renderPaths.splitDirect} spOvl={perfOverlay.renderPaths.splitOverlap}{' '}
              full={perfOverlay.renderPaths.fullMulti}
            </div>
            {perfOverlay.segments && (
              <div className="text-slate-400">
                segs:{' '}
                {perfOverlay.segments
                  .map((s) => `#${s.index}[${s.startFrame}-${s.endFrame}]:${(s.elapsedMs / 1000).toFixed(1)}s`)
                  .join(' | ')}
              </div>
            )}
            {perfCopyState === 'failed' && (
              <textarea
                readOnly
                rows={3}
                value={JSON.stringify(perfOverlay)}
                onFocus={(e) => e.currentTarget.select()}
                className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950/90 p-1.5 text-[10px] text-slate-200 select-all"
              />
            )}
          </div>
        </div>
      )}
    </div>
  );
}
