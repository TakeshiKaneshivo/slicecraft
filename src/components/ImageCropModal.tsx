import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Check, RotateCcw, X, ZoomIn, ZoomOut } from 'lucide-react';
import type { CropRect } from '../engine/types';
import { useI18n } from '../i18n/I18nContext';

interface ImageCropModalProps {
  image: HTMLImageElement;
  initialCrop?: CropRect;
  onCancel: () => void;
  onConfirm: (crop: CropRect) => void;
}

const DEFAULT_VIEW_SIZE = 340;

function handleGlassPointerMove(e: React.PointerEvent<HTMLDivElement>) {
  const rect = e.currentTarget.getBoundingClientRect();
  const x = ((e.clientX - rect.left) / rect.width) * 100;
  const y = ((e.clientY - rect.top) / rect.height) * 100;
  e.currentTarget.style.setProperty('--gx', `${x.toFixed(1)}%`);
  e.currentTarget.style.setProperty('--gy', `${y.toFixed(1)}%`);
}

export const ImageCropModal: React.FC<ImageCropModalProps> = ({
  image,
  initialCrop,
  onCancel,
  onConfirm,
}) => {
  const { t } = useI18n();
  const imgW = image.naturalWidth;
  const imgH = image.naturalHeight;
  const minSide = Math.min(imgW, imgH);

  const cropBoxRef = useRef<HTMLDivElement | null>(null);
  const [viewSize, setViewSize] = useState<number>(DEFAULT_VIEW_SIZE);
  const viewSizeRef = useRef<number>(DEFAULT_VIEW_SIZE);

  // Scale at zoom=1 fills the square crop window exactly on the shorter dimension
  const baseScale = viewSize / minSide;

  const [zoom, setZoom] = useState<number>(() => {
    if (!initialCrop) return 1;
    return Math.max(1, Math.min(4, minSide / initialCrop.sizePx));
  });

  const [offset, setOffset] = useState<{ x: number; y: number }>(() => {
    if (!initialCrop) return { x: 0, y: 0 };
    const z = Math.max(1, Math.min(4, minSide / initialCrop.sizePx));
    const scale = (DEFAULT_VIEW_SIZE / minSide) * z;
    const cropCenterX = initialCrop.srcX + initialCrop.sizePx / 2;
    const cropCenterY = initialCrop.srcY + initialCrop.sizePx / 2;
    return {
      x: (imgW / 2 - cropCenterX) * scale,
      y: (imgH / 2 - cropCenterY) * scale,
    };
  });

  // Track responsive square crop box size on narrow (<364px) screens so coords stay 1:1 exact
  useEffect(() => {
    const el = cropBoxRef.current;
    if (!el) return;
    const syncSize = () => {
      const next = Math.max(120, Math.round(el.getBoundingClientRect().width));
      const prev = viewSizeRef.current;
      if (next > 0 && next !== prev) {
        const ratio = next / prev;
        viewSizeRef.current = next;
        setViewSize(next);
        setOffset((o) => ({ x: o.x * ratio, y: o.y * ratio }));
      }
    };
    syncSize();
    const ro = new ResizeObserver(syncSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Native non-passive wheel listener avoids React 19 passive warning & blocks page scroll
  useEffect(() => {
    const el = cropBoxRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const delta = -e.deltaY * 0.0018;
      setZoom((z) => Math.max(1, Math.min(4, +(z + delta).toFixed(3))));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  // Escape key dismisses modal
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onCancel]);

  const dragRef = useRef<{
    dragging: boolean;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  }>({ dragging: false, startX: 0, startY: 0, origX: 0, origY: 0 });

  const clampOffset = useCallback(
    (ox: number, oy: number, z: number) => {
      const scale = baseScale * z;
      const dispW = imgW * scale;
      const dispH = imgH * scale;
      const maxX = Math.max(0, (dispW - viewSize) / 2);
      const maxY = Math.max(0, (dispH - viewSize) / 2);
      return {
        x: Math.max(-maxX, Math.min(maxX, ox)),
        y: Math.max(-maxY, Math.min(maxY, oy)),
      };
    },
    [baseScale, imgW, imgH, viewSize],
  );

  useEffect(() => {
    setOffset((prev) => clampOffset(prev.x, prev.y, zoom));
  }, [zoom, clampOffset]);

  const handlePointerDown = (e: React.PointerEvent) => {
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    dragRef.current = {
      dragging: true,
      startX: e.clientX,
      startY: e.clientY,
      origX: offset.x,
      origY: offset.y,
    };
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!dragRef.current.dragging) return;
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    setOffset(clampOffset(dragRef.current.origX + dx, dragRef.current.origY + dy, zoom));
  };

  const handlePointerUp = () => {
    dragRef.current.dragging = false;
  };

  const handleConfirm = () => {
    const scale = baseScale * zoom;
    const sizePx = viewSize / scale;
    const centerSrcX = imgW / 2 - offset.x / scale;
    const centerSrcY = imgH / 2 - offset.y / scale;
    const srcX = Math.max(0, Math.min(imgW - sizePx, centerSrcX - sizePx / 2));
    const srcY = Math.max(0, Math.min(imgH - sizePx, centerSrcY - sizePx / 2));

    onConfirm({
      x: srcX / imgW,
      y: srcY / imgH,
      sizePx,
      srcX,
      srcY,
    });
  };

  const scale = baseScale * zoom;
  const dispW = imgW * scale;
  const dispH = imgH * scale;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4"
      style={{
        background: 'rgba(239, 244, 252, 0.62)',
        backdropFilter: 'blur(16px) saturate(175%)',
        WebkitBackdropFilter: 'blur(16px) saturate(175%)',
      }}
    >
      <div
        onPointerMove={handleGlassPointerMove}
        className="liquid-glass w-full max-w-[404px] rounded-[28px] overflow-hidden text-slate-900"
      >
        <div className="relative z-10 flex items-center justify-between gap-2 border-b border-slate-300/50 px-5 py-3.5">
          <div className="min-w-0">
            <h2 className="text-sm font-bold text-slate-900 whitespace-nowrap truncate">
              {t.cropModal.title}
            </h2>
            <p className="text-xs text-slate-500 truncate">{t.cropModal.subtitle}</p>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="liquid-key shrink-0 rounded-full p-1.5 text-slate-600 hover:text-slate-900 cursor-pointer"
            aria-label={t.cropModal.closeAriaLabel}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="relative z-10 flex flex-col items-center gap-4 p-3 sm:p-5">
          <div
            ref={cropBoxRef}
            className="relative w-full max-w-[340px] aspect-square overflow-hidden rounded-2xl border-2 border-white/95 bg-slate-900/5 select-none touch-none cursor-grab active:cursor-grabbing shadow-lg shadow-blue-950/10"
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
          >
            <img
              src={image.src}
              alt={t.cropModal.previewAlt}
              draggable={false}
              className="pointer-events-none max-w-none absolute left-1/2 top-1/2"
              style={{
                width: dispW,
                height: dispH,
                transform: `translate(-50%, -50%) translate(${offset.x}px, ${offset.y}px)`,
              }}
            />

            {/* Rule-of-thirds overlay */}
            <div className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3">
              {Array.from({ length: 9 }).map((_, idx) => (
                <div key={idx} className="border border-white/40" />
              ))}
            </div>
          </div>

          <div className="flex w-full items-center gap-3 px-1">
            <ZoomOut className="h-4 w-4 shrink-0 text-slate-500" />
            <input
              type="range"
              min={1}
              max={4}
              step={0.01}
              value={zoom}
              onChange={(e) => setZoom(parseFloat(e.target.value))}
              className="studio-slider flex-1"
            />
            <ZoomIn className="h-4 w-4 shrink-0 text-slate-500" />
            <span className="w-11 text-right font-mono text-xs text-slate-700 tabular-nums">
              {zoom.toFixed(2)}×
            </span>
          </div>
        </div>

        <div className="relative z-10 liquid-footer flex items-center justify-between gap-2 px-5 py-3.5">
          <button
            type="button"
            onClick={() => {
              setZoom(1);
              setOffset({ x: 0, y: 0 });
            }}
            className="liquid-key inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold text-slate-700 whitespace-nowrap cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5 shrink-0" />
            {t.cropModal.resetCenter}
          </button>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onCancel}
              className="liquid-key rounded-xl px-3.5 py-1.5 text-xs font-semibold text-slate-700 whitespace-nowrap cursor-pointer"
            >
              {t.cropModal.cancel}
            </button>
            <button
              type="button"
              onClick={handleConfirm}
              className="liquid-cta inline-flex items-center gap-1.5 rounded-xl px-4 py-1.5 text-xs font-bold whitespace-nowrap active:scale-95 transition cursor-pointer"
            >
              <Check className="h-3.5 w-3.5 shrink-0" />
              {t.cropModal.confirm}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
