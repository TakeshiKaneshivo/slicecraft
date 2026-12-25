import React, { useRef } from 'react';
import {
  Crop,
  Download,
  Film,
  ImagePlus,
  Loader2,
  RectangleVertical,
  RotateCcw,
  Sliders,
  Square,
  XCircle,
} from 'lucide-react';
import { getExportDimensions } from '../engine/exporter';
import type {
  AnimationConfig,
  AspectRatio,
  ExportConfig,
  ExportFps,
  ExportProgress,
  ExportResolution,
  GridResolution,
  MaterialStyle,
  MotionBlurSamples,
  SoundStyle,
} from '../engine/types';

interface ExportPanelProps {
  previewThumbUrl: string;
  hasCustomImage: boolean;
  animConfig: AnimationConfig;
  exportConfig: ExportConfig;
  exportProgress: ExportProgress | null;
  isExporting: boolean;
  durationSec: number;
  onSelectFile: (file: File) => void;
  onOpenCrop: () => void;
  onResetDemo: () => void;
  onChangeAnimConfig: (patch: Partial<AnimationConfig>) => void;
  onChangeExportConfig: (patch: Partial<ExportConfig>) => void;
  onStartExport: () => void;
  onCancelExport: () => void;
}

function formatEta(ms: number): string {
  const sec = Math.max(0, Math.ceil(ms / 1000));
  if (sec < 60) return `${sec}s`;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}m ${s}s`;
}

export const ExportPanel: React.FC<ExportPanelProps> = ({
  previewThumbUrl,
  hasCustomImage,
  animConfig,
  exportConfig,
  exportProgress,
  isExporting,
  durationSec,
  onSelectFile,
  onOpenCrop,
  onResetDemo,
  onChangeAnimConfig,
  onChangeExportConfig,
  onStartExport,
  onCancelExport,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const dims = getExportDimensions(animConfig.aspectRatio, exportConfig.resolution);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      onSelectFile(file);
      e.target.value = '';
    }
  };

  const progressPct =
    exportProgress && exportProgress.totalFrames > 0
      ? Math.round((exportProgress.currentFrame / exportProgress.totalFrames) * 100)
      : 0;

  return (
    <aside className="flex w-full lg:w-[356px] shrink-0 flex-col gap-4">
      {/* 1. Image Upload Card */}
      <section className="rounded-xl border border-neutral-800/90 bg-neutral-900/90 p-4 shadow-lg">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-neutral-300">
            <ImagePlus className="h-3.5 w-3.5 text-amber-400" />
            底图素材
          </h2>
          {hasCustomImage && (
            <button
              type="button"
              disabled={isExporting}
              onClick={onResetDemo}
              className="inline-flex items-center gap-1 text-[11px] text-neutral-400 hover:text-neutral-200 disabled:opacity-40 transition"
            >
              <RotateCcw className="h-3 w-3" />
              恢复示例图
            </button>
          )}
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif"
          className="hidden"
          onChange={handleFileChange}
        />

        <div className="flex items-center gap-3">
          <div className="relative h-16 w-16 shrink-0 overflow-hidden rounded-lg border border-neutral-700 bg-neutral-950">
            {previewThumbUrl && (
              <img
                src={previewThumbUrl}
                alt="Current source"
                className="h-full w-full object-cover"
              />
            )}
          </div>

          <div className="flex flex-1 flex-col gap-2">
            <button
              type="button"
              disabled={isExporting}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-neutral-800 px-3 py-2 text-xs font-medium text-neutral-100 hover:bg-neutral-700 disabled:opacity-40 transition"
            >
              <ImagePlus className="h-3.5 w-3.5 text-amber-400" />
              上传图片（支持拖拽）
            </button>

            {hasCustomImage && (
              <button
                type="button"
                disabled={isExporting}
                onClick={onOpenCrop}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-neutral-800 bg-neutral-950/60 px-3 py-1.5 text-[11px] font-medium text-neutral-300 hover:bg-neutral-800 disabled:opacity-40 transition"
              >
                <Crop className="h-3 w-3" />
                调整 1:1 裁切区域
              </button>
            )}
          </div>
        </div>
      </section>

      {/* 2. Animation & Canvas Parameters */}
      <section className="rounded-xl border border-neutral-800/90 bg-neutral-900/90 p-4 shadow-lg flex flex-col gap-4">
        <h2 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-neutral-300">
          <Sliders className="h-3.5 w-3.5 text-amber-400" />
          画面与切割参数
        </h2>

        {/* Aspect Ratio */}
        <div className="flex flex-col gap-1.5">
          <label className="text-xs text-neutral-400">画幅比例</label>
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                { id: '1:1', title: '1:1 方形', sub: '原版构图', Icon: Square },
                { id: '9:16', title: '9:16 竖屏', sub: '抖音 / 小红书', Icon: RectangleVertical },
              ] as Array<{ id: AspectRatio; title: string; sub: string; Icon: typeof Square }>
            ).map(({ id, title, sub, Icon }) => {
              const active = animConfig.aspectRatio === id;
              return (
                <button
                  key={id}
                  type="button"
                  disabled={isExporting}
                  onClick={() => {
                    onChangeAnimConfig({ aspectRatio: id });
                    onChangeExportConfig({ aspectRatio: id });
                  }}
                  className={`flex items-center gap-2.5 rounded-lg border p-2.5 text-left transition disabled:opacity-40 ${
                    active
                      ? 'border-amber-500/70 bg-amber-500/12 text-amber-200'
                      : 'border-neutral-800 bg-neutral-950/50 text-neutral-300 hover:border-neutral-700'
                  }`}
                >
                  <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-amber-400' : 'text-neutral-500'}`} />
                  <div>
                    <div className="text-xs font-semibold leading-tight">{title}</div>
                    <div className="text-[10px] text-neutral-400">{sub}</div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Final Grid Resolution */}
        <div className="flex flex-col gap-1.5">
          <label className="text-xs text-neutral-400">最终切割精度</label>
          <div className="grid grid-cols-3 gap-1.5">
            {([64, 128, 256] as GridResolution[]).map((g) => {
              const active = animConfig.maxGrid === g;
              return (
                <button
                  key={g}
                  type="button"
                  disabled={isExporting}
                  onClick={() => onChangeAnimConfig({ maxGrid: g })}
                  className={`rounded-lg border py-1.5 font-mono text-xs transition disabled:opacity-40 ${
                    active
                      ? 'border-amber-500/70 bg-amber-500/15 font-semibold text-amber-300'
                      : 'border-neutral-800 bg-neutral-950/50 text-neutral-400 hover:border-neutral-700 hover:text-neutral-200'
                  }`}
                >
                  {g}×{g}
                  {g === 128 && <span className="ml-0.5 text-[9px] text-amber-400/80">*</span>}
                </button>
              );
            })}
          </div>
        </div>

        {/* Fixed 30s Duration Info */}
        <div className="flex items-center justify-between rounded-lg border border-neutral-800/80 bg-neutral-950/60 px-3 py-2">
          <span className="text-xs text-neutral-400">视频时长（舒缓匀速）</span>
          <span className="font-mono text-xs font-semibold text-amber-300">
            固定 {durationSec.toFixed(1)}s · {Math.round(durationSec * exportConfig.fps)} 帧
          </span>
        </div>

        {/* Sound Style */}
        <div className="flex flex-col gap-1.5">
          <label className="text-xs text-neutral-400">落刀节奏音效（同步导出至 MP4）</label>
          <div className="grid grid-cols-3 gap-1.5">
            {(
              [
                { id: 'musical', label: '韵律木琴*' },
                { id: 'asmr', label: 'ASMR 脆切' },
                { id: 'mute', label: '静音' },
              ] as Array<{ id: SoundStyle; label: string }>
            ).map((opt) => {
              const active = animConfig.soundStyle === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  disabled={isExporting}
                  onClick={() => onChangeAnimConfig({ soundStyle: opt.id })}
                  className={`rounded-lg border py-1.5 text-xs transition disabled:opacity-40 ${
                    active
                      ? 'border-amber-500/70 bg-amber-500/15 font-semibold text-amber-300'
                      : 'border-neutral-800 bg-neutral-950/50 text-neutral-400 hover:border-neutral-700 hover:text-neutral-200'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Material Style */}
        <div className="flex flex-col gap-1.5">
          <label className="text-xs text-neutral-400">切块表面质感</label>
          <div className="grid grid-cols-3 gap-1.5">
            {(
              [
                { id: 'chocolate', label: '经典巧克力' },
                { id: 'clay', label: '哑光黏土' },
                { id: 'glossy', label: '亮釉瓷砖' },
              ] as Array<{ id: MaterialStyle; label: string }>
            ).map((opt) => {
              const active = animConfig.material === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  disabled={isExporting}
                  onClick={() => onChangeAnimConfig({ material: opt.id })}
                  className={`rounded-lg border py-1.5 text-xs transition disabled:opacity-40 ${
                    active
                      ? 'border-amber-500/70 bg-amber-500/15 font-semibold text-amber-300'
                      : 'border-neutral-800 bg-neutral-950/50 text-neutral-400 hover:border-neutral-700 hover:text-neutral-200'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* 3. Export MP4 Settings & Action */}
      <section className="rounded-xl border border-neutral-800/90 bg-neutral-900/90 p-4 shadow-lg flex flex-col gap-3.5">
        <div className="flex items-center justify-between">
          <h2 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-neutral-300">
            <Film className="h-3.5 w-3.5 text-amber-400" />
            导出 MP4 视频
          </h2>
          <span className="font-mono text-[11px] text-neutral-400">
            {dims.width}×{dims.height} · {exportConfig.fps}fps
          </span>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          {/* Resolution */}
          <div className="flex flex-col gap-1">
            <label className="text-[11px] text-neutral-400">分辨率</label>
            <div className="grid grid-cols-2 gap-1">
              {(['1080', '720'] as ExportResolution[]).map((r) => (
                <button
                  key={r}
                  type="button"
                  disabled={isExporting}
                  onClick={() => onChangeExportConfig({ resolution: r })}
                  className={`rounded-md border py-1 font-mono text-xs transition disabled:opacity-40 ${
                    exportConfig.resolution === r
                      ? 'border-amber-500/70 bg-amber-500/15 font-semibold text-amber-300'
                      : 'border-neutral-800 bg-neutral-950/50 text-neutral-400 hover:text-neutral-200'
                  }`}
                >
                  {r}p
                </button>
              ))}
            </div>
          </div>

          {/* FPS */}
          <div className="flex flex-col gap-1">
            <label className="text-[11px] text-neutral-400">帧率</label>
            <div className="grid grid-cols-2 gap-1">
              {([60, 30] as ExportFps[]).map((f) => (
                <button
                  key={f}
                  type="button"
                  disabled={isExporting}
                  onClick={() => onChangeExportConfig({ fps: f })}
                  className={`rounded-md border py-1 font-mono text-xs transition disabled:opacity-40 ${
                    exportConfig.fps === f
                      ? 'border-amber-500/70 bg-amber-500/15 font-semibold text-amber-300'
                      : 'border-neutral-800 bg-neutral-950/50 text-neutral-400 hover:text-neutral-200'
                  }`}
                >
                  {f}fps
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Motion Blur / SSAA */}
        <div className="flex flex-col gap-1">
          <label className="text-[11px] text-neutral-400">甩刀动态模糊 + 超采样抗锯齿</label>
          <div className="grid grid-cols-3 gap-1.5">
            {(
              [
                { v: 1, label: '关闭(极速)' },
                { v: 4, label: '4× 推荐' },
                { v: 8, label: '8× 影院' },
              ] as Array<{ v: MotionBlurSamples; label: string }>
            ).map(({ v, label }) => (
              <button
                key={v}
                type="button"
                disabled={isExporting}
                onClick={() => onChangeExportConfig({ motionBlur: v })}
                className={`rounded-md border py-1 text-[11px] transition disabled:opacity-40 ${
                  exportConfig.motionBlur === v
                    ? 'border-amber-500/70 bg-amber-500/15 font-semibold text-amber-300'
                    : 'border-neutral-800 bg-neutral-950/50 text-neutral-400 hover:text-neutral-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* Export Button or Live Progress */}
        {!isExporting ? (
          <button
            type="button"
            onClick={onStartExport}
            className="mt-1 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 px-4 py-3 text-sm font-semibold text-neutral-950 shadow-lg shadow-amber-500/20 hover:from-amber-400 hover:to-orange-400 active:scale-[0.99] transition"
          >
            <Download className="h-4 w-4" />
            生成并导出 MP4
          </button>
        ) : (
          <div className="mt-1 flex flex-col gap-2 rounded-xl border border-amber-500/40 bg-neutral-950/80 p-3">
            <div className="flex items-center justify-between text-xs">
              <span className="inline-flex items-center gap-1.5 font-medium text-amber-300">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                {exportProgress?.phase === 'muxing'
                  ? '正在封装 MP4...'
                  : `渲染中 ${progressPct}%`}
              </span>
              <span className="font-mono text-[11px] text-neutral-400">
                {exportProgress
                  ? `${exportProgress.currentFrame}/${exportProgress.totalFrames} · 剩余 ${formatEta(exportProgress.etaMs)}`
                  : '初始化...'}
              </span>
            </div>

            <div className="h-2 w-full overflow-hidden rounded-full bg-neutral-800">
              <div
                className="h-full rounded-full bg-gradient-to-r from-amber-500 to-orange-400 transition-[width] duration-150"
                style={{ width: `${Math.max(2, progressPct)}%` }}
              />
            </div>

            <button
              type="button"
              onClick={onCancelExport}
              className="mt-0.5 inline-flex items-center justify-center gap-1.5 rounded-lg border border-neutral-800 py-1.5 text-xs text-neutral-300 hover:bg-neutral-800 transition"
            >
              <XCircle className="h-3.5 w-3.5 text-red-400" />
              取消导出
            </button>
          </div>
        )}

        {exportProgress?.phase === 'done' && !isExporting && (
          <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-[11px] text-emerald-300">
            导出完成（耗时 {(exportProgress.elapsedMs / 1000).toFixed(1)}s · {exportProgress.encoderName}），已自动触发下载。
          </div>
        )}

        {exportProgress?.phase === 'error' && !isExporting && (
          <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-[11px] text-red-300">
            导出失败：{exportProgress.errorMessage}
          </div>
        )}
      </section>
    </aside>
  );
};
