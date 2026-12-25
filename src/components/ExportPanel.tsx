import React, { useRef, useState } from 'react';
import {
  ChevronDown,
  Crop,
  Download,
  ImagePlus,
  Loader2,
  RectangleVertical,
  RotateCcw,
  Scissors,
  Sliders,
  Square,
  Trash2,
  Upload,
  Volume2,
  XCircle,
} from 'lucide-react';
import { getExportDimensions } from '../engine/exporter';
import { HAND_PRESETS } from '../engine/handAssets';
import { MATERIAL_PRESETS } from '../engine/slabShader';
import { SOUND_PRESETS } from '../engine/soundEngine';
import { TABLE_PRESETS } from '../engine/tableAssets';
import { MOTION_PRESETS } from '../engine/timeline';
import {
  DEFAULT_VIDEO_DURATION,
  VIDEO_DURATION_OPTIONS,
  type AnimationConfig,
  type AspectRatio,
  type ExportConfig,
  type ExportFps,
  type ExportProgress,
  type ExportResolution,
  type GridResolution,
  type HandStyle,
  type KnifeMotionStyle,
  type MaterialStyle,
  type MotionBlurSamples,
  type SoundStyle,
  type TableStyle,
  type VideoDuration,
} from '../engine/types';

interface ExportPanelProps {
  previewThumbUrl: string;
  hasCustomImage: boolean;
  customTableThumbUrl: string | null;
  webCodecsReady: boolean;
  animConfig: AnimationConfig;
  exportConfig: ExportConfig;
  exportProgress: ExportProgress | null;
  isExporting: boolean;
  durationSec: number;
  onSelectFile: (file: File) => void;
  onOpenCrop: () => void;
  onResetDemo: () => void;
  onSelectCustomTable: (file: File) => void;
  onClearCustomTable: () => void;
  onAuditionSound: (style: SoundStyle) => void;
  onChangeAnimConfig: (patch: Partial<AnimationConfig>) => void;
  onChangeExportConfig: (patch: Partial<ExportConfig>) => void;
  onStartExport: () => void;
  onCancelExport: () => void;
}

type DockTab = 'params' | 'export';

function formatEta(ms: number): string {
  const sec = Math.max(0, Math.ceil(ms / 1000));
  if (sec < 60) return `${sec}s`;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}m ${s}s`;
}

function getDurationPaceLabel(sec: VideoDuration): string {
  if (sec <= 30) return '紧凑快切';
  if (sec === 35) return '明快';
  if (sec === 40) return '流畅';
  if (sec === DEFAULT_VIDEO_DURATION) return '舒缓默认';
  if (sec === 50) return '从容';
  if (sec === 55) return '深度解压';
  return '超长沉浸';
}

function handleGlassPointerMove(e: React.PointerEvent<HTMLDivElement>) {
  const rect = e.currentTarget.getBoundingClientRect();
  const x = ((e.clientX - rect.left) / rect.width) * 100;
  const y = ((e.clientY - rect.top) / rect.height) * 100;
  e.currentTarget.style.setProperty('--gx', `${x.toFixed(1)}%`);
  e.currentTarget.style.setProperty('--gy', `${y.toFixed(1)}%`);
}

export const ExportPanel: React.FC<ExportPanelProps> = ({
  previewThumbUrl,
  hasCustomImage,
  customTableThumbUrl,
  webCodecsReady,
  animConfig,
  exportConfig,
  exportProgress,
  isExporting,
  durationSec,
  onSelectFile,
  onOpenCrop,
  onResetDemo,
  onSelectCustomTable,
  onClearCustomTable,
  onAuditionSound,
  onChangeAnimConfig,
  onChangeExportConfig,
  onStartExport,
  onCancelExport,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const tableFileInputRef = useRef<HTMLInputElement>(null);
  const [activeTab, setActiveTab] = useState<DockTab>('params');
  const dims = getExportDimensions(animConfig.aspectRatio, exportConfig.resolution);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      onSelectFile(file);
      e.target.value = '';
    }
  };

  const handleTableFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      onSelectCustomTable(file);
      e.target.value = '';
    }
  };

  const progressPct =
    exportProgress && exportProgress.totalFrames > 0
      ? Math.round((exportProgress.currentFrame / exportProgress.totalFrames) * 100)
      : 0;

  const activeSoundMeta =
    SOUND_PRESETS.find((s) => s.id === animConfig.soundStyle) ?? SOUND_PRESETS[0];
  const activeMotionMeta =
    MOTION_PRESETS.find((m) => m.id === animConfig.motionStyle) ?? MOTION_PRESETS[0];

  return (
    <aside className="order-2 lg:order-1 flex w-full lg:w-[296px] shrink-0 flex-col lg:max-h-[calc(100dvh-24px)]">
      <div
        onPointerMove={handleGlassPointerMove}
        className="liquid-glass rounded-[24px] p-3.5 flex flex-col gap-2.5 lg:overflow-y-auto"
      >
        {/* Desktop integrated brand bar */}
        <div className="relative z-10 hidden lg:flex items-center justify-between gap-2 pb-0.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-sky-400 via-indigo-500 to-violet-500 text-white shadow-md shadow-indigo-500/25">
              <Scissors className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h1 className="text-sm font-bold tracking-tight text-slate-900 truncate">
                Slice Pixel Studio
              </h1>
            </div>
          </div>

          <span
            title={webCodecsReady ? 'WebCodecs H.264 硬件导出就绪' : 'MediaRecorder 兼容模式'}
            className={`shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-medium ${
              webCodecsReady
                ? 'border-emerald-500/25 bg-emerald-500/12 text-emerald-700'
                : 'border-amber-500/25 bg-amber-500/12 text-amber-700'
            }`}
          >
            {webCodecsReady ? 'H.264' : '兼容'}
          </span>
        </div>

        {/* Segmented Glass Tab Switcher */}
        <div className="relative z-10 liquid-well grid grid-cols-2 gap-1 rounded-2xl p-1">
          <button
            type="button"
            onClick={() => setActiveTab('params')}
            className={`rounded-xl py-1.5 text-xs transition ${
              activeTab === 'params'
                ? 'liquid-pill-active font-semibold'
                : 'border border-transparent text-slate-600 hover:bg-white/55 hover:text-slate-900'
            }`}
          >
            画面与素材
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('export')}
            className={`rounded-xl py-1.5 text-xs transition ${
              activeTab === 'export'
                ? 'liquid-pill-active font-semibold'
                : 'border border-transparent text-slate-600 hover:bg-white/55 hover:text-slate-900'
            }`}
          >
            导出规格
          </button>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif"
          className="hidden"
          onChange={handleFileChange}
        />

        <input
          ref={tableFileInputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          className="hidden"
          onChange={handleTableFileChange}
        />

        {activeTab === 'params' ? (
          <div className="relative z-10 flex flex-col gap-2.5">
            {/* 1. Source Image Compact Row */}
            <div className="flex items-center gap-2.5">
              <div className="relative h-11 w-11 shrink-0 overflow-hidden rounded-xl border border-white/95 bg-white/70 shadow-sm">
                {previewThumbUrl && (
                  <img
                    src={previewThumbUrl}
                    alt="Current source"
                    className="h-full w-full object-cover"
                  />
                )}
              </div>

              <div className="flex-1 min-w-0 flex flex-col gap-1">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={isExporting}
                    onClick={() => fileInputRef.current?.click()}
                    title="上传本地图片（也支持直接拖拽到页面）"
                    className="liquid-btn flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-medium text-slate-800 disabled:opacity-40 transition"
                  >
                    <ImagePlus className="h-3.5 w-3.5 text-indigo-500 shrink-0" />
                    <span className="truncate">{hasCustomImage ? '更换底图' : '上传图片（可拖拽）'}</span>
                  </button>

                  {hasCustomImage && (
                    <button
                      type="button"
                      disabled={isExporting}
                      onClick={onOpenCrop}
                      title="调整 1:1 裁切区域"
                      className="liquid-btn inline-flex items-center justify-center gap-1 rounded-xl px-2.5 py-1.5 text-xs font-medium text-slate-700 disabled:opacity-40 transition"
                    >
                      <Crop className="h-3.5 w-3.5 text-indigo-500" />
                      <span>裁切</span>
                    </button>
                  )}
                </div>

                {hasCustomImage && (
                  <button
                    type="button"
                    disabled={isExporting}
                    onClick={onResetDemo}
                    className="inline-flex w-fit items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-indigo-600 disabled:opacity-40 transition"
                  >
                    <RotateCcw className="h-3 w-3" />
                    恢复默认示例图
                  </button>
                )}
              </div>
            </div>

            <div className="liquid-divider" />

            {/* 2. Photorealistic Tabletop Dropdown + Custom Upload */}
            <div className="flex flex-col gap-1">
              <label htmlFor="tableStyleSelect" className="text-xs font-medium text-slate-600">
                高清实景桌面
              </label>
              <div className="flex items-center gap-1.5">
                <div className="relative flex-1 min-w-0">
                  <select
                    id="tableStyleSelect"
                    disabled={isExporting}
                    value={animConfig.tableStyle}
                    onChange={(e) => {
                      const next = e.target.value as TableStyle;
                      if (next === 'custom' && !customTableThumbUrl) {
                        tableFileInputRef.current?.click();
                        return;
                      }
                      onChangeAnimConfig({ tableStyle: next });
                    }}
                    className="liquid-btn w-full appearance-none rounded-xl py-1.5 pl-2.5 pr-7 text-xs font-medium text-slate-800 outline-none focus:ring-2 focus:ring-indigo-400/40 disabled:opacity-40 transition cursor-pointer"
                  >
                    {TABLE_PRESETS.map((preset) => (
                      <option key={preset.id} value={preset.id}>
                        {preset.label}
                      </option>
                    ))}
                    <option value="custom">
                      {customTableThumbUrl ? '自定义桌面（已上传）' : '自定义桌面（上传图片）'}
                    </option>
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
                </div>

                <button
                  type="button"
                  disabled={isExporting}
                  onClick={() => tableFileInputRef.current?.click()}
                  className="liquid-btn inline-flex shrink-0 items-center gap-1 rounded-xl px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:text-indigo-600 disabled:opacity-35 transition"
                  title={customTableThumbUrl ? '更换自定义桌面图片' : '上传自定义桌面图片'}
                >
                  <Upload className="h-3.5 w-3.5 text-indigo-500" />
                  <span>{customTableThumbUrl ? '更换' : '上传'}</span>
                </button>

                {customTableThumbUrl && (
                  <button
                    type="button"
                    disabled={isExporting}
                    onClick={onClearCustomTable}
                    className="liquid-btn inline-flex shrink-0 items-center justify-center rounded-xl p-1.5 text-slate-400 hover:text-rose-500 disabled:opacity-35 transition"
                    title="移除自定义桌面"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>

            {/* 3. 7 PBR Block Material Dropdown */}
            <div className="flex flex-col gap-1">
              <label htmlFor="materialStyleSelect" className="text-xs font-medium text-slate-600">
                小方块物理材质
              </label>
              <div className="relative">
                <select
                  id="materialStyleSelect"
                  disabled={isExporting}
                  value={animConfig.material}
                  onChange={(e) => {
                    onChangeAnimConfig({ material: e.target.value as MaterialStyle });
                  }}
                  className="liquid-btn w-full appearance-none rounded-xl py-1.5 pl-2.5 pr-7 text-xs font-medium text-slate-800 outline-none focus:ring-2 focus:ring-indigo-400/40 disabled:opacity-40 transition cursor-pointer"
                >
                  {MATERIAL_PRESETS.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <ChevronDown className="pointer-events-none absolute right-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
              </div>
            </div>

            {/* 4. Photorealistic Hand & Real Knife Dropdown */}
            <div className="flex flex-col gap-1">
              <label htmlFor="handStyleSelect" className="text-xs font-medium text-slate-600">
                实拍真手与刀具
              </label>
              <div className="relative">
                <select
                  id="handStyleSelect"
                  disabled={isExporting}
                  value={animConfig.handStyle}
                  onChange={(e) => {
                    onChangeAnimConfig({ handStyle: e.target.value as HandStyle });
                  }}
                  className="liquid-btn w-full appearance-none rounded-xl py-1.5 pl-2.5 pr-7 text-xs font-medium text-slate-800 outline-none focus:ring-2 focus:ring-indigo-400/40 disabled:opacity-40 transition cursor-pointer"
                >
                  {HAND_PRESETS.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <ChevronDown className="pointer-events-none absolute right-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
              </div>
            </div>

            <div className="flex flex-col gap-1">
              <label htmlFor="motionStyleSelect" className="text-xs font-medium text-slate-600">
                真人切割刀法 <span className="font-normal text-slate-400">· 拉链渐进切缝</span>
              </label>
              <div className="relative">
                <select
                  id="motionStyleSelect"
                  disabled={isExporting}
                  value={animConfig.motionStyle}
                  onChange={(e) => {
                    onChangeAnimConfig({ motionStyle: e.target.value as KnifeMotionStyle });
                  }}
                  className="liquid-btn w-full appearance-none rounded-xl py-1.5 pl-2.5 pr-7 text-xs font-medium text-slate-800 outline-none focus:ring-2 focus:ring-indigo-400/40 disabled:opacity-40 transition cursor-pointer"
                >
                  {MOTION_PRESETS.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <ChevronDown className="pointer-events-none absolute right-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
              </div>
              <p className="text-[10px] text-slate-500 truncate">{activeMotionMeta.desc}</p>
            </div>

            {/* 5. Sound Style Dropdown + Instant Audition */}
            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between text-xs">
                <label htmlFor="soundStyleSelect" className="font-medium text-slate-600">
                  落刀音效 <span className="font-normal text-slate-400">· 同步导出</span>
                </label>
              </div>
              <div className="flex items-center gap-1.5">
                <div className="relative flex-1 min-w-0">
                  <select
                    id="soundStyleSelect"
                    disabled={isExporting}
                    value={animConfig.soundStyle}
                    onChange={(e) => {
                      onChangeAnimConfig({ soundStyle: e.target.value as SoundStyle });
                    }}
                    className="liquid-btn w-full appearance-none rounded-xl py-1.5 pl-2.5 pr-7 text-xs font-medium text-slate-800 outline-none focus:ring-2 focus:ring-indigo-400/40 disabled:opacity-40 transition cursor-pointer"
                  >
                    {SOUND_PRESETS.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
                </div>

                <button
                  type="button"
                  disabled={isExporting || animConfig.soundStyle === 'mute'}
                  onClick={() => onAuditionSound(animConfig.soundStyle)}
                  className="liquid-btn inline-flex shrink-0 items-center gap-1 rounded-xl px-2.5 py-1.5 text-xs font-medium text-indigo-600 disabled:opacity-35 transition"
                  title="试听当前选中音效"
                >
                  <Volume2 className="h-3.5 w-3.5" />
                  <span>试听</span>
                </button>
              </div>
              <p className="text-[10px] text-slate-500 truncate">{activeSoundMeta.desc}</p>
            </div>

            {/* 6. Aspect Ratio & Grid Resolution */}
            <div className="grid grid-cols-2 gap-2">
              <div className="flex flex-col gap-1">
                <label className="text-[11px] font-medium text-slate-600">画幅比例</label>
                <div className="liquid-well grid grid-cols-2 gap-1 rounded-xl p-1">
                  {(
                    [
                      { id: '1:1', title: '1:1', Icon: Square },
                      { id: '9:16', title: '9:16', Icon: RectangleVertical },
                    ] as Array<{ id: AspectRatio; title: string; Icon: typeof Square }>
                  ).map(({ id, title, Icon }) => {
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
                        className={`inline-flex items-center justify-center gap-1 rounded-lg py-1 font-mono text-[11px] transition disabled:opacity-40 ${
                          active
                            ? 'liquid-pill-active font-semibold'
                            : 'border border-transparent text-slate-600 hover:bg-white/55 hover:text-slate-900'
                        }`}
                      >
                        <Icon className={`h-3 w-3 shrink-0 ${active ? 'text-indigo-500' : 'text-slate-400'}`} />
                        <span>{title}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex flex-col gap-1">
                <label className="text-[11px] font-medium text-slate-600">切割精度</label>
                <div className="liquid-well grid grid-cols-3 gap-0.5 rounded-xl p-1">
                  {([64, 128, 256] as GridResolution[]).map((g) => {
                    const active = animConfig.maxGrid === g;
                    return (
                      <button
                        key={g}
                        type="button"
                        disabled={isExporting}
                        onClick={() => onChangeAnimConfig({ maxGrid: g })}
                        className={`rounded-lg py-1 font-mono text-[11px] transition disabled:opacity-40 ${
                          active
                            ? 'liquid-pill-active font-semibold'
                            : 'border border-transparent text-slate-600 hover:bg-white/55 hover:text-slate-900'
                        }`}
                        title={`${g}×${g} 网格`}
                      >
                        {g}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* 7. Video Duration (30s–60s, 5s step, default 45s) */}
            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <label htmlFor="videoDurationSlider" className="font-medium text-slate-600">
                  视频时长
                </label>
                <span className="font-mono font-medium text-indigo-600 whitespace-nowrap">
                  {animConfig.durationSec}s · {getDurationPaceLabel(animConfig.durationSec)}
                  <span className="font-normal text-slate-400">
                    {' '}· {Math.round(animConfig.durationSec * exportConfig.fps)} 帧
                  </span>
                </span>
              </div>

              <div className="liquid-well rounded-xl px-2.5 pt-2 pb-1.5 flex flex-col gap-1.5">
                <input
                  id="videoDurationSlider"
                  type="range"
                  min={VIDEO_DURATION_OPTIONS[0]}
                  max={VIDEO_DURATION_OPTIONS[VIDEO_DURATION_OPTIONS.length - 1]}
                  step={5}
                  value={animConfig.durationSec}
                  disabled={isExporting}
                  onChange={(e) =>
                    onChangeAnimConfig({
                      durationSec: Number(e.target.value) as VideoDuration,
                    })
                  }
                  className="studio-slider w-full disabled:opacity-40"
                />
                <div className="grid grid-cols-7 gap-0.5">
                  {VIDEO_DURATION_OPTIONS.map((sec) => {
                    const active = animConfig.durationSec === sec;
                    return (
                      <button
                        key={sec}
                        type="button"
                        disabled={isExporting}
                        onClick={() => onChangeAnimConfig({ durationSec: sec })}
                        className={`rounded-md py-0.5 font-mono text-[10px] leading-tight whitespace-nowrap transition disabled:opacity-40 ${
                          active
                            ? 'liquid-pill-active font-semibold'
                            : 'border border-transparent text-slate-500 hover:bg-white/60 hover:text-slate-900'
                        }`}
                        title={
                          sec === DEFAULT_VIDEO_DURATION
                            ? `${sec} 秒（默认）`
                            : `${sec} 秒`
                        }
                      >
                        {sec}s{sec === DEFAULT_VIDEO_DURATION ? '*' : ''}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        ) : (
          /* Export Spec Tab */
          <div className="relative z-10 flex flex-col gap-3.5 py-0.5">
            <div className="rounded-2xl border border-white/90 bg-white/55 p-3 text-xs text-slate-600 leading-relaxed shadow-xs">
              <div className="flex items-center justify-between gap-2 mb-1">
                <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800">
                  <Sliders className="h-3.5 w-3.5 text-indigo-500" />
                  输出规格预览
                </span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                    webCodecsReady
                      ? 'bg-emerald-500/12 text-emerald-700'
                      : 'bg-amber-500/12 text-amber-700'
                  }`}
                >
                  {webCodecsReady ? 'WebCodecs 硬件加速' : 'MediaRecorder 模式'}
                </span>
              </div>
              <p className="text-[11px] text-slate-600">
                当前将输出{' '}
                <span className="font-mono font-semibold text-slate-900">
                  {dims.width}×{dims.height}
                </span>{' '}
                ·{' '}
                <span className="font-mono font-semibold text-slate-900">{exportConfig.fps}fps</span>
                ，视频时长{' '}
                <span className="font-mono font-semibold text-slate-900">
                  {Math.round(durationSec)}s
                </span>{' '}
                （共 {Math.round(durationSec * exportConfig.fps)} 帧），同步封装当前落刀音效。
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              {/* Resolution */}
              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-slate-600">分辨率</label>
                <div className="liquid-well grid grid-cols-2 gap-1 rounded-xl p-1">
                  {(['1080', '720'] as ExportResolution[]).map((r) => {
                    const active = exportConfig.resolution === r;
                    return (
                      <button
                        key={r}
                        type="button"
                        disabled={isExporting}
                        onClick={() => onChangeExportConfig({ resolution: r })}
                        className={`rounded-lg py-1.5 font-mono text-xs transition disabled:opacity-40 ${
                          active
                            ? 'liquid-pill-active font-semibold'
                            : 'border border-transparent text-slate-600 hover:bg-white/55 hover:text-slate-900'
                        }`}
                      >
                        {r}p
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* FPS */}
              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-slate-600">帧率</label>
                <div className="liquid-well grid grid-cols-2 gap-1 rounded-xl p-1">
                  {([60, 30] as ExportFps[]).map((f) => {
                    const active = exportConfig.fps === f;
                    return (
                      <button
                        key={f}
                        type="button"
                        disabled={isExporting}
                        onClick={() => onChangeExportConfig({ fps: f })}
                        className={`rounded-lg py-1.5 font-mono text-xs transition disabled:opacity-40 ${
                          active
                            ? 'liquid-pill-active font-semibold'
                            : 'border border-transparent text-slate-600 hover:bg-white/55 hover:text-slate-900'
                        }`}
                      >
                        {f}fps
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Motion Blur / SSAA */}
            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-medium text-slate-600">
                甩刀动态模糊 + 超采样抗锯齿
              </label>
              <div className="liquid-well grid grid-cols-3 gap-1 rounded-xl p-1">
                {(
                  [
                    { v: 1, label: '关闭(极速)' },
                    { v: 4, label: '4× 推荐' },
                    { v: 8, label: '8× 影院' },
                  ] as Array<{ v: MotionBlurSamples; label: string }>
                ).map(({ v, label }) => {
                  const active = exportConfig.motionBlur === v;
                  return (
                    <button
                      key={v}
                      type="button"
                      disabled={isExporting}
                      onClick={() => onChangeExportConfig({ motionBlur: v })}
                      className={`rounded-lg py-1.5 text-[11px] transition disabled:opacity-40 ${
                        active
                          ? 'liquid-pill-active font-semibold'
                          : 'border border-transparent text-slate-600 hover:bg-white/55 hover:text-slate-900'
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        <div className="liquid-divider" />

        {/* Persistent Export CTA / Live Progress */}
        <div className="relative z-10 flex flex-col gap-2">
          {!isExporting ? (
            <>
              <button
                type="button"
                onClick={onStartExport}
                className="liquid-cta inline-flex w-full items-center justify-center gap-2 rounded-2xl px-4 py-2.5 text-sm font-semibold active:scale-[0.98] transition"
              >
                <Download className="h-4 w-4" />
                生成并导出 MP4
              </button>
              <div className="text-center font-mono text-[11px] text-slate-500">
                {dims.width}×{dims.height} · {Math.round(durationSec)}s · {exportConfig.fps}fps · {exportConfig.motionBlur}× SSAA
              </div>
            </>
          ) : (
            <div className="flex flex-col gap-2 rounded-2xl border border-white/90 bg-white/75 p-3 shadow-inner">
              <div className="flex items-center justify-between text-xs">
                <span className="inline-flex items-center gap-1.5 font-semibold text-indigo-600">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  {exportProgress?.phase === 'muxing'
                    ? '正在封装 MP4...'
                    : `渲染中 ${progressPct}%`}
                </span>
                <span className="font-mono text-[11px] text-slate-500">
                  {exportProgress
                    ? `${exportProgress.currentFrame}/${exportProgress.totalFrames} · 剩余 ${formatEta(exportProgress.etaMs)}`
                    : '初始化...'}
                </span>
              </div>

              <div className="h-2 w-full overflow-hidden rounded-full bg-slate-900/8">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-sky-400 to-indigo-500 transition-[width] duration-150"
                  style={{ width: `${Math.max(3, progressPct)}%` }}
                />
              </div>

              <button
                type="button"
                onClick={onCancelExport}
                className="mt-0.5 inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-900/10 bg-white/70 py-1.5 text-xs font-medium text-rose-600 hover:bg-white transition"
              >
                <XCircle className="h-3.5 w-3.5" />
                取消导出
              </button>
            </div>
          )}

          {exportProgress?.phase === 'done' && !isExporting && (
            <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-3 py-2 text-[11px] text-emerald-800">
              导出完成（耗时 {(exportProgress.elapsedMs / 1000).toFixed(1)}s · {exportProgress.encoderName}），已自动触发下载。
            </div>
          )}

          {exportProgress?.phase === 'error' && !isExporting && (
            <div className="rounded-xl border border-rose-500/25 bg-rose-500/10 px-3 py-2 text-[11px] text-rose-700">
              导出失败：{exportProgress.errorMessage}
            </div>
          )}
        </div>
      </div>
    </aside>
  );
};
