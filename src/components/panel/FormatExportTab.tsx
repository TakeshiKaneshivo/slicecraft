import React from 'react';
import { RectangleVertical, Square } from 'lucide-react';
import {
  DEFAULT_VIDEO_DURATION,
  VIDEO_DURATION_OPTIONS,
  type AnimationConfig,
  type AspectRatio,
  type ExportConfig,
  type ExportFps,
  type ExportResolution,
  type GridResolution,
  type MotionBlurSamples,
  type VideoDuration,
} from '../../engine/types';

interface FormatExportTabProps {
  animConfig: AnimationConfig;
  exportConfig: ExportConfig;
  webCodecsReady: boolean;
  isExporting: boolean;
  onChangeAnimConfig: (patch: Partial<AnimationConfig>) => void;
  onChangeExportConfig: (patch: Partial<ExportConfig>) => void;
}

const ASPECT_OPTIONS: ReadonlyArray<{
  id: AspectRatio;
  title: string;
  use: string;
  Icon: typeof Square;
}> = [
  { id: '1:1', title: '1:1 方形', use: '小红书 / INS / 头像', Icon: Square },
  { id: '9:16', title: '9:16 竖屏', use: '抖音 / Reels / 视频号', Icon: RectangleVertical },
];

const GRID_OPTIONS: ReadonlyArray<{
  value: GridResolution;
  title: string;
  tag: string;
  desc: string;
}> = [
  {
    value: 64,
    title: '64×64',
    tag: '复古粗颗粒',
    desc: '方格明显，切割轮次少、节奏更干脆',
  },
  {
    value: 128,
    title: '128×128',
    tag: '均衡推荐',
    desc: '像素感与清晰度黄金平衡，默认首选',
  },
  {
    value: 256,
    title: '256×256',
    tag: '超清细密',
    desc: '极致还原原图细节，后段切分更绵密',
  },
];

const QUICK_DURATIONS: ReadonlyArray<{ value: VideoDuration; label: string }> = [
  { value: 30, label: '30s 紧凑快切' },
  { value: 45, label: '45s 舒缓默认' },
  { value: 60, label: '60s 超长沉浸' },
];

function getDurationPaceLabel(sec: VideoDuration): string {
  if (sec <= 30) return '紧凑快切';
  if (sec === 35) return '明快';
  if (sec === 40) return '流畅';
  if (sec === DEFAULT_VIDEO_DURATION) return '舒缓默认';
  if (sec === 50) return '从容';
  if (sec === 55) return '深度解压';
  return '超长沉浸';
}

export const FormatExportTab: React.FC<FormatExportTabProps> = ({
  animConfig,
  exportConfig,
  webCodecsReady,
  isExporting,
  onChangeAnimConfig,
  onChangeExportConfig,
}) => {
  const activeGridMeta =
    GRID_OPTIONS.find((g) => g.value === animConfig.maxGrid) ?? GRID_OPTIONS[1];

  return (
    <>
      {/* 01 Aspect Ratio, Grid Precision & Duration */}
      <section className="liquid-subcard rounded-2xl p-3 space-y-3">
        <div className="flex items-center gap-1.5">
          <span className="px-1.5 py-0.5 rounded-md font-mono text-xs font-bold bg-blue-100/85 text-blue-700 border border-blue-200/80">
            01
          </span>
          <h2 className="text-xs font-bold text-slate-900">画幅与切割细腻度</h2>
        </div>

        {/* Aspect Ratio */}
        <div className="space-y-1.5">
          <span className="text-xs font-medium text-slate-600 block">视频画幅比例</span>
          <div className="grid grid-cols-2 gap-1.5">
            {ASPECT_OPTIONS.map(({ id, title, use, Icon }) => {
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
                  className={`${
                    active ? 'liquid-key-active' : 'liquid-key'
                  } rounded-xl p-2 text-left disabled:opacity-40 cursor-pointer`}
                >
                  <div className="flex items-center gap-1.5">
                    <Icon
                      className={`h-3.5 w-3.5 shrink-0 ${
                        active ? 'text-blue-600' : 'text-slate-400'
                      }`}
                    />
                    <span
                      className={`text-xs font-bold ${
                        active ? 'text-blue-800' : 'text-slate-900'
                      }`}
                    >
                      {title}
                    </span>
                  </div>
                  <div className="text-xs text-slate-500 mt-0.5 truncate">{use}</div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Grid Precision */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="font-medium text-slate-600">最终像素网格精度</span>
            <span className="font-semibold text-blue-700">{activeGridMeta.tag}</span>
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            {GRID_OPTIONS.map((g) => {
              const active = animConfig.maxGrid === g.value;
              return (
                <button
                  key={g.value}
                  type="button"
                  disabled={isExporting}
                  onClick={() => onChangeAnimConfig({ maxGrid: g.value })}
                  className={`${
                    active ? 'liquid-key-active' : 'liquid-key'
                  } rounded-xl p-2 text-center disabled:opacity-40 cursor-pointer`}
                >
                  <div
                    className={`font-mono text-xs font-bold ${
                      active ? 'text-blue-800' : 'text-slate-900'
                    }`}
                  >
                    {g.title}
                  </div>
                  <div className="text-xs text-slate-500 mt-0.5">{g.tag}</div>
                </button>
              );
            })}
          </div>
          <p className="liquid-info-box rounded-xl px-2.5 py-1.5 text-xs leading-relaxed text-slate-700">
            {activeGridMeta.desc}
          </p>
        </div>

        {/* Video Duration (30s–60s, 5s step, default 45s) */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2 text-xs">
            <label htmlFor="videoDurationSlider" className="font-medium text-slate-600">
              成片总时长
            </label>
            <span className="font-mono font-bold text-blue-700 whitespace-nowrap">
              {animConfig.durationSec}秒 · {getDurationPaceLabel(animConfig.durationSec)}
            </span>
          </div>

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

          <div className="grid grid-cols-3 gap-1.5">
            {QUICK_DURATIONS.map((preset) => {
              const active = animConfig.durationSec === preset.value;
              return (
                <button
                  key={preset.value}
                  type="button"
                  disabled={isExporting}
                  onClick={() => onChangeAnimConfig({ durationSec: preset.value })}
                  className={`${
                    active
                      ? 'liquid-key-active font-bold text-blue-800'
                      : 'liquid-key font-semibold text-slate-700'
                  } rounded-xl py-1.5 text-xs disabled:opacity-40 cursor-pointer`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* 02 Encoding Quality & SSAA */}
      <section className="liquid-subcard rounded-2xl p-3 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <span className="px-1.5 py-0.5 rounded-md font-mono text-xs font-bold bg-blue-100/85 text-blue-700 border border-blue-200/80">
              02
            </span>
            <h2 className="text-xs font-bold text-slate-900">导出清晰度与抗锯齿</h2>
          </div>
          <span
            className={`rounded-full px-2 py-0.5 text-xs font-medium ${
              webCodecsReady
                ? 'bg-emerald-500/12 text-emerald-700'
                : 'bg-amber-500/12 text-amber-700'
            }`}
          >
            {webCodecsReady ? '硬件加速' : '兼容模式'}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-2">
          {/* Resolution */}
          <div className="space-y-1">
            <span className="text-xs font-medium text-slate-600 block">分辨率</span>
            <div className="liquid-well grid grid-cols-2 gap-1 rounded-xl p-1">
              {(['1080', '720'] as ExportResolution[]).map((r) => {
                const active = exportConfig.resolution === r;
                return (
                  <button
                    key={r}
                    type="button"
                    disabled={isExporting}
                    onClick={() => onChangeExportConfig({ resolution: r })}
                    className={`rounded-lg py-1 font-mono text-xs transition disabled:opacity-40 cursor-pointer ${
                      active
                        ? 'liquid-pill-active font-bold text-blue-800'
                        : 'border border-transparent text-slate-600 hover:bg-white/60 hover:text-slate-900'
                    }`}
                  >
                    {r}p
                  </button>
                );
              })}
            </div>
          </div>

          {/* FPS */}
          <div className="space-y-1">
            <span className="text-xs font-medium text-slate-600 block">帧率</span>
            <div className="liquid-well grid grid-cols-2 gap-1 rounded-xl p-1">
              {([60, 30] as ExportFps[]).map((f) => {
                const active = exportConfig.fps === f;
                return (
                  <button
                    key={f}
                    type="button"
                    disabled={isExporting}
                    onClick={() => onChangeExportConfig({ fps: f })}
                    className={`rounded-lg py-1 font-mono text-xs transition disabled:opacity-40 cursor-pointer ${
                      active
                        ? 'liquid-pill-active font-bold text-blue-800'
                        : 'border border-transparent text-slate-600 hover:bg-white/60 hover:text-slate-900'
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
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="font-medium text-slate-600">甩刀动态模糊 + 超采样</span>
            <span className="text-slate-500">越高越丝滑</span>
          </div>
          <div className="liquid-well grid grid-cols-3 gap-1 rounded-xl p-1">
            {(
              [
                { v: 1, label: '关闭 · 极速' },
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
                  className={`rounded-lg py-1.5 text-xs transition disabled:opacity-40 cursor-pointer ${
                    active
                      ? 'liquid-pill-active font-bold text-blue-800'
                      : 'border border-transparent text-slate-600 hover:bg-white/60 hover:text-slate-900'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>
      </section>
    </>
  );
};
