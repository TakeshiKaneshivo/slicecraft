import React from 'react';
import { RectangleVertical, Square } from 'lucide-react';
import {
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
import { useI18n } from '../../i18n/I18nContext';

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
  Icon: typeof Square;
}> = [
  { id: '1:1', Icon: Square },
  { id: '9:16', Icon: RectangleVertical },
];

const GRID_VALUES: readonly GridResolution[] = [64, 128, 256];
const QUICK_DURATION_VALUES: ReadonlyArray<30 | 45 | 60> = [30, 45, 60];
const MOTION_BLUR_VALUES: readonly MotionBlurSamples[] = [1, 4, 8];

export const FormatExportTab: React.FC<FormatExportTabProps> = ({
  animConfig,
  exportConfig,
  webCodecsReady,
  isExporting,
  onChangeAnimConfig,
  onChangeExportConfig,
}) => {
  const { t } = useI18n();
  const activeGridMeta = t.formatExport.grids[animConfig.maxGrid];

  return (
    <>
      {/* 01 Aspect Ratio, Grid Precision & Duration */}
      <section className="liquid-subcard rounded-2xl p-3 space-y-3">
        <div className="flex items-center gap-1.5">
          <span className="px-1.5 py-0.5 rounded-md font-mono text-xs font-bold bg-blue-100/85 text-blue-700 border border-blue-200/80 shrink-0">
            01
          </span>
          <h2 className="text-xs font-bold text-slate-900 whitespace-nowrap truncate">
            {t.formatExport.section01Title}
          </h2>
        </div>

        {/* Aspect Ratio */}
        <div className="space-y-1.5">
          <span className="text-xs font-medium text-slate-600 block whitespace-nowrap">
            {t.formatExport.aspectRatioLabel}
          </span>
          <div className="grid grid-cols-2 gap-1.5">
            {ASPECT_OPTIONS.map(({ id, Icon }) => {
              const active = animConfig.aspectRatio === id;
              const meta = t.formatExport.aspects[id];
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
                  } rounded-xl p-2 text-left min-w-0 disabled:opacity-40 cursor-pointer`}
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    <Icon
                      className={`h-3.5 w-3.5 shrink-0 ${
                        active ? 'text-blue-600' : 'text-slate-400'
                      }`}
                    />
                    <span
                      className={`text-xs font-bold whitespace-nowrap truncate ${
                        active ? 'text-blue-800' : 'text-slate-900'
                      }`}
                    >
                      {meta.title}
                    </span>
                  </div>
                  <div className="text-xs text-slate-500 mt-0.5 whitespace-nowrap truncate">
                    {meta.use}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Grid Precision */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="font-medium text-slate-600 whitespace-nowrap truncate">
              {t.formatExport.gridPrecisionLabel}
            </span>
            <span className="font-semibold text-blue-700 shrink-0 whitespace-nowrap">
              {activeGridMeta.tag}
            </span>
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            {GRID_VALUES.map((value) => {
              const active = animConfig.maxGrid === value;
              const meta = t.formatExport.grids[value];
              return (
                <button
                  key={value}
                  type="button"
                  disabled={isExporting}
                  onClick={() => onChangeAnimConfig({ maxGrid: value })}
                  title={meta.desc}
                  className={`${
                    active ? 'liquid-key-active' : 'liquid-key'
                  } rounded-xl p-2 text-center min-w-0 disabled:opacity-40 cursor-pointer`}
                >
                  <div
                    className={`font-mono text-xs font-bold whitespace-nowrap ${
                      active ? 'text-blue-800' : 'text-slate-900'
                    }`}
                  >
                    {value}×{value}
                  </div>
                  <div className="text-xs text-slate-500 mt-0.5 whitespace-nowrap truncate">
                    {meta.tag}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Video Duration (30s–60s, 5s step, default 45s) */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2 text-xs">
            <label
              htmlFor="videoDurationSlider"
              className="font-medium text-slate-600 whitespace-nowrap truncate"
            >
              {t.formatExport.durationLabel}
            </label>
            <span className="font-mono font-bold text-blue-700 shrink-0 whitespace-nowrap">
              {t.formatExport.durationReadout(
                animConfig.durationSec,
                t.formatExport.durationPace(animConfig.durationSec),
              )}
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
            {QUICK_DURATION_VALUES.map((sec) => {
              const active = animConfig.durationSec === sec;
              return (
                <button
                  key={sec}
                  type="button"
                  disabled={isExporting}
                  onClick={() => onChangeAnimConfig({ durationSec: sec })}
                  className={`${
                    active
                      ? 'liquid-key-active font-bold text-blue-800'
                      : 'liquid-key font-semibold text-slate-700'
                  } rounded-xl py-1.5 px-1 text-xs whitespace-nowrap truncate min-w-0 disabled:opacity-40 cursor-pointer`}
                >
                  {t.formatExport.quickDurations[sec]}
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* 02 Encoding Quality & SSAA */}
      <section className="liquid-subcard rounded-2xl p-3 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="px-1.5 py-0.5 rounded-md font-mono text-xs font-bold bg-blue-100/85 text-blue-700 border border-blue-200/80 shrink-0">
              02
            </span>
            <h2 className="text-xs font-bold text-slate-900 whitespace-nowrap truncate">
              {t.formatExport.section02Title}
            </h2>
          </div>
          <span
            className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap ${
              webCodecsReady
                ? 'bg-emerald-500/12 text-emerald-700'
                : 'bg-amber-500/12 text-amber-700'
            }`}
          >
            {webCodecsReady ? t.formatExport.hwAccelBadge : t.formatExport.compatBadge}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-2">
          {/* Resolution */}
          <div className="space-y-1 min-w-0">
            <span className="text-xs font-medium text-slate-600 block whitespace-nowrap truncate">
              {t.formatExport.resolutionLabel}
            </span>
            <div className="liquid-well grid grid-cols-2 gap-1 rounded-xl p-1">
              {(['1080', '720'] as ExportResolution[]).map((r) => {
                const active = exportConfig.resolution === r;
                return (
                  <button
                    key={r}
                    type="button"
                    disabled={isExporting}
                    onClick={() => onChangeExportConfig({ resolution: r })}
                    className={`rounded-lg py-1 font-mono text-xs whitespace-nowrap transition disabled:opacity-40 cursor-pointer ${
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
          <div className="space-y-1 min-w-0">
            <span className="text-xs font-medium text-slate-600 block whitespace-nowrap truncate">
              {t.formatExport.fpsLabel}
            </span>
            <div className="liquid-well grid grid-cols-2 gap-1 rounded-xl p-1">
              {([60, 30] as ExportFps[]).map((f) => {
                const active = exportConfig.fps === f;
                return (
                  <button
                    key={f}
                    type="button"
                    disabled={isExporting}
                    onClick={() => onChangeExportConfig({ fps: f })}
                    className={`rounded-lg py-1 font-mono text-xs whitespace-nowrap transition disabled:opacity-40 cursor-pointer ${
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
            <span className="font-medium text-slate-600 shrink-0 whitespace-nowrap">
              {t.formatExport.motionBlurLabel}
            </span>
            <span className="text-slate-500 truncate whitespace-nowrap">
              {t.formatExport.motionBlurHint}
            </span>
          </div>
          <div className="liquid-well grid grid-cols-3 gap-1 rounded-xl p-1">
            {MOTION_BLUR_VALUES.map((v) => {
              const active = exportConfig.motionBlur === v;
              return (
                <button
                  key={v}
                  type="button"
                  disabled={isExporting}
                  onClick={() => onChangeExportConfig({ motionBlur: v })}
                  className={`rounded-lg py-1.5 px-1 text-xs whitespace-nowrap truncate min-w-0 transition disabled:opacity-40 cursor-pointer ${
                    active
                      ? 'liquid-pill-active font-bold text-blue-800'
                      : 'border border-transparent text-slate-600 hover:bg-white/60 hover:text-slate-900'
                  }`}
                >
                  {t.formatExport.motionBlurOptions[v]}
                </button>
              );
            })}
          </div>
        </div>
      </section>
    </>
  );
};
