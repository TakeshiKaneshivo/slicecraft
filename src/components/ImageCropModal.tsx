import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Check, RotateCcw, X, ZoomIn, ZoomOut } from 'lucide-react';
import type { CropRect } from '../engine/types';

interface ImageCropModalProps {
  image: HTMLImageElement;
  initialCrop?: CropRect;
  onCancel: () => void;
  onConfirm: (crop: CropRect) => void;
}

const VIEW_SIZE = 340;

export const ImageCropModal: React.FC<ImageCropModalProps> = ({
  image,
  initialCrop,
  onCancel,
  onConfirm,
}) => {
  const imgW = image.naturalWidth;
  const imgH = image.naturalHeight;
  const minSide = Math.min(imgW, imgH);

  // Scale at zoom=1 fills the 340x340 crop window exactly on the shorter dimension
  const baseScale = VIEW_SIZE / minSide;

  const [zoom, setZoom] = useState<number>(() => {
    if (!initialCrop) return 1;
    return Math.max(1, Math.min(4, minSide / initialCrop.sizePx));
  });

  const [offset, setOffset] = useState<{ x: number; y: number }>(() => {
    if (!initialCrop) return { x: 0, y: 0 };
    const z = Math.max(1, Math.min(4, minSide / initialCrop.sizePx));
    const scale = baseScale * z;
    const cropCenterX = initialCrop.srcX + initialCrop.sizePx / 2;
    const cropCenterY = initialCrop.srcY + initialCrop.sizePx / 2;
    return {
      x: (imgW / 2 - cropCenterX) * scale,
      y: (imgH / 2 - cropCenterY) * scale,
    };
  });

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
      const maxX = Math.max(0, (dispW - VIEW_SIZE) / 2);
      const maxY = Math.max(0, (dispH - VIEW_SIZE) / 2);
      return {
        x: Math.max(-maxX, Math.min(maxX, ox)),
        y: Math.max(-maxY, Math.min(maxY, oy)),
      };
    },
    [baseScale, imgW, imgH],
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

  const handleWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    const delta = -e.deltaY * 0.0018;
    setZoom((z) => Math.max(1, Math.min(4, +(z + delta).toFixed(3))));
  };

  const handleConfirm = () => {
    const scale = baseScale * zoom;
    const sizePx = VIEW_SIZE / scale;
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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div className="w-full max-w-md rounded-2xl border border-neutral-800 bg-neutral-900 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between border-b border-neutral-800 px-5 py-3.5">
          <div>
            <h2 className="text-sm font-semibold text-neutral-100">1:1 底图裁切</h2>
            <p className="text-xs text-neutral-400">拖拽移动画面，滚轮或滑块调整缩放范围</p>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="rounded-lg p-1.5 text-neutral-400 hover:bg-neutral-800 hover:text-neutral-100 transition"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex flex-col items-center gap-4 p-5">
          <div
            className="relative overflow-hidden rounded-xl border-2 border-amber-500/70 bg-neutral-950 select-none touch-none cursor-grab active:cursor-grabbing shadow-inner"
            style={{ width: VIEW_SIZE, height: VIEW_SIZE }}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            onWheel={handleWheel}
          >
            <img
              src={image.src}
              alt="Crop preview"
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
                <div key={idx} className="border border-white/15" />
              ))}
            </div>
          </div>

          <div className="flex w-full items-center gap-3 px-1">
            <ZoomOut className="h-4 w-4 shrink-0 text-neutral-400" />
            <input
              type="range"
              min={1}
              max={4}
              step={0.01}
              value={zoom}
              onChange={(e) => setZoom(parseFloat(e.target.value))}
              className="studio-slider flex-1"
            />
            <ZoomIn className="h-4 w-4 shrink-0 text-neutral-400" />
            <span className="w-11 text-right font-mono text-xs text-neutral-300">
              {zoom.toFixed(2)}×
            </span>
          </div>
        </div>

        <div className="flex items-center justify-between border-t border-neutral-800 bg-neutral-900/80 px-5 py-3.5">
          <button
            type="button"
            onClick={() => {
              setZoom(1);
              setOffset({ x: 0, y: 0 });
            }}
            className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium text-neutral-300 hover:bg-neutral-800 transition"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            居中重置
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onCancel}
              className="rounded-lg border border-neutral-700 px-3.5 py-1.5 text-xs font-medium text-neutral-300 hover:bg-neutral-800 transition"
            >
              取消
            </button>
            <button
              type="button"
              onClick={handleConfirm}
              className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-4 py-1.5 text-xs font-semibold text-neutral-950 hover:bg-amber-400 transition"
            >
              <Check className="h-3.5 w-3.5" />
              确认应用
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
