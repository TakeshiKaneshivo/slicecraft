import React, { useRef, useState } from 'react';
import { ChevronRight, Download, Loader2, Scissors, XCircle } from 'lucide-react';
import { getExportDimensions } from '../engine/exporter';
import type {
  AnimationConfig,
  ExportConfig,
  ExportProgress,
  SoundStyle,
} from '../engine/types';
import { useI18n } from '../i18n/I18nContext';
import { LanguageSwitcher } from './LanguageSwitcher';
import { FormatExportTab } from './panel/FormatExportTab';
import { KnifeAudioCard } from './panel/KnifeAudioCard';
import { SourceImageCard } from './panel/SourceImageCard';
import { TableMaterialCard } from './panel/TableMaterialCard';

interface ExportPanelProps {
  previewThumbUrl: string;
  hasCustomImage: boolean;
  imageError?: string | null;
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
  onAuditionSound: (style: SoundStyle) => number;
  onStopAudition: () => void;
  onChangeAnimConfig: (patch: Partial<AnimationConfig>) => void;
  onChangeExportConfig: (patch: Partial<ExportConfig>) => void;
  onStartExport: () => void;
  onCancelExport: () => void;
}

type DockTab = 'creative' | 'export';

function formatEta(ms: number): string {
  const sec = Math.max(0, Math.ceil(ms / 1000));
  if (sec < 60) return `${sec}s`;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}m ${s}s`;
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
  imageError,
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
  onStopAudition,
  onChangeAnimConfig,
  onChangeExportConfig,
  onStartExport,
  onCancelExport,
}) => {
  const { t } = useI18n();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const tableFileInputRef = useRef<HTMLInputElement>(null);
  const [activeTab, setActiveTab] = useState<DockTab>('creative');

  const dims = getExportDimensions(animConfig.aspectRatio, exportConfig.resolution);
  const totalFrames = Math.round(durationSec * exportConfig.fps);

  const formattedEncoderName = (() => {
    if (!exportProgress) return '';
    if (exportProgress.encoderCodec) {
      const accel = exportProgress.isHardware
        ? t.exportFooter.encoderHardwareH264
        : t.exportFooter.encoderSoftwareH264;
      const mode = exportProgress.usedWorker
        ? t.exportFooter.encoderWorkerMode
        : t.exportFooter.encoderMainThreadMode;
      const audio = !exportProgress.encoderHasAudio
        ? ''
        : exportProgress.encoderAudioBackend === 'wasm-aac'
          ? '+AAC (WASM)'
          : '+AAC';
      return `${accel} (${exportProgress.encoderCodec}${audio} · ${mode})`;
    }
    if (exportProgress.mediaRecorderMime) {
      const audio = exportProgress.encoderHasAudio ? '+Audio' : '';
      return `MediaRecorder (${exportProgress.mediaRecorderMime}${audio})`;
    }
    return exportProgress.encoderName ?? '';
  })();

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
    exportProgress &&
    (exportProgress.phase === 'rendering' || exportProgress.phase === 'muxing') &&
    exportProgress.totalFrames > 0
      ? Math.round((exportProgress.currentFrame / exportProgress.totalFrames) * 100)
      : 0;

  return (
    <aside className="order-2 lg:order-1 flex w-full lg:w-[352px] shrink-0 flex-col lg:max-h-[calc(100dvh-24px)]">
      <div
        onPointerMove={handleGlassPointerMove}
        className="liquid-glass rounded-[24px] flex flex-col overflow-hidden lg:max-h-full"
      >
        {/* Hidden File Inputs */}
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

        {/* Desktop Integrated Brand Header */}
        <div className="relative z-30 hidden lg:flex items-center justify-between gap-1.5 px-3 pt-3 pb-2">
          <div className="flex items-center gap-2 min-w-0">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-sky-400 to-blue-600 text-white shadow-md shadow-blue-600/30">
              <Scissors className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h1 className="text-sm font-bold tracking-tight text-slate-900 truncate whitespace-nowrap leading-tight">
                {t.brand.name}
              </h1>
              <p className="text-xs text-slate-500 truncate whitespace-nowrap leading-tight mt-0.5">
                {t.brand.subtitle}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <LanguageSwitcher />
            <span
              title={
                webCodecsReady ? t.header.webCodecsReadyTitle : t.header.compatModeTitle
              }
              className={`shrink-0 rounded-full border px-1.5 py-0.5 font-mono text-xs font-semibold whitespace-nowrap ${
                webCodecsReady
                  ? 'border-emerald-500/30 bg-emerald-500/12 text-emerald-700'
                  : 'border-amber-500/30 bg-amber-500/12 text-amber-700'
              }`}
            >
              {webCodecsReady ? 'H.264' : t.header.compatBadge}
            </span>
          </div>
        </div>

        {/* Scheme A 2-Tab Segmented Switcher */}
        <div className="relative z-10 px-3.5 pt-3 lg:pt-0 pb-2">
          <div className="liquid-well grid grid-cols-2 gap-1 rounded-2xl p-1">
            <button
              type="button"
              onClick={() => setActiveTab('creative')}
              className={`rounded-xl py-1.5 px-2 text-xs whitespace-nowrap truncate transition cursor-pointer ${
                activeTab === 'creative'
                  ? 'liquid-pill-active font-bold text-blue-700'
                  : 'border border-transparent font-medium text-slate-600 hover:bg-white/55 hover:text-slate-900'
              }`}
            >
              {t.tabs.creative}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('export')}
              className={`rounded-xl py-1.5 px-2 text-xs whitespace-nowrap truncate transition cursor-pointer ${
                activeTab === 'export'
                  ? 'liquid-pill-active font-bold text-blue-700'
                  : 'border border-transparent font-medium text-slate-600 hover:bg-white/55 hover:text-slate-900'
              }`}
            >
              {t.tabs.export}
            </button>
          </div>
        </div>

        {/* Scrollable Partitioned Subcards */}
        <div className="relative z-10 flex-1 min-h-0 px-3.5 pb-2.5 space-y-2 lg:overflow-y-auto liquid-scroll">
          {activeTab === 'creative' ? (
            <>
              <SourceImageCard
                previewThumbUrl={previewThumbUrl}
                hasCustomImage={hasCustomImage}
                imageError={imageError}
                isExporting={isExporting}
                onTriggerUpload={() => fileInputRef.current?.click()}
                onOpenCrop={onOpenCrop}
                onResetDemo={onResetDemo}
              />

              <TableMaterialCard
                tableStyle={animConfig.tableStyle}
                material={animConfig.material}
                customTableThumbUrl={customTableThumbUrl}
                isExporting={isExporting}
                onChangeTable={(tableStyle) => onChangeAnimConfig({ tableStyle })}
                onChangeMaterial={(material) => onChangeAnimConfig({ material })}
                onTriggerCustomTableUpload={() => tableFileInputRef.current?.click()}
                onClearCustomTable={onClearCustomTable}
              />

              <KnifeAudioCard
                handStyle={animConfig.handStyle}
                motionStyle={animConfig.motionStyle}
                humanizeLevel={animConfig.humanizeLevel}
                turnMode={animConfig.turnMode}
                enableLeftHand={animConfig.enableLeftHand}
                soundStyle={animConfig.soundStyle}
                isExporting={isExporting}
                onChangeHand={(handStyle) => onChangeAnimConfig({ handStyle })}
                onChangeMotion={(motionStyle) => onChangeAnimConfig({ motionStyle })}
                onChangeHumanize={(humanizeLevel) => onChangeAnimConfig({ humanizeLevel })}
                onChangeTurnMode={(turnMode) => onChangeAnimConfig({ turnMode })}
                onChangeLeftHand={(enableLeftHand) => onChangeAnimConfig({ enableLeftHand })}
                onChangeSound={(soundStyle) => onChangeAnimConfig({ soundStyle })}
                onAuditionSound={onAuditionSound}
                onStopAudition={onStopAudition}
              />
            </>
          ) : (
            <FormatExportTab
              animConfig={animConfig}
              exportConfig={exportConfig}
              webCodecsReady={webCodecsReady}
              isExporting={isExporting}
              onChangeAnimConfig={onChangeAnimConfig}
              onChangeExportConfig={onChangeExportConfig}
            />
          )}
        </div>

        {/* Sticky Frosted Glass Export Footer */}
        <div className="relative z-10 liquid-footer px-3.5 py-2.5 space-y-1.5 shrink-0">
          {!isExporting ? (
            <>
              <button
                type="button"
                onClick={() => setActiveTab(activeTab === 'creative' ? 'export' : 'creative')}
                className="liquid-key w-full flex items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-xs cursor-pointer"
              >
                <span className="font-mono font-medium text-slate-700 truncate whitespace-nowrap">
                  {dims.width}×{dims.height} · {Math.round(durationSec)}s · {exportConfig.fps}fps ·{' '}
                  {exportConfig.motionBlur}×
                </span>
                <span className="inline-flex shrink-0 items-center gap-0.5 font-bold text-blue-700 whitespace-nowrap">
                  <span>{activeTab === 'creative' ? t.exportFooter.toSpecs : t.exportFooter.toScene}</span>
                  <ChevronRight className="h-3.5 w-3.5" />
                </span>
              </button>

              <button
                type="button"
                onClick={onStartExport}
                className="liquid-cta inline-flex w-full items-center justify-center gap-2 rounded-2xl px-4 py-2.5 text-sm font-bold whitespace-nowrap active:scale-[0.985] transition cursor-pointer"
              >
                <Download className="h-4 w-4 shrink-0" />
                <span className="truncate">
                  {webCodecsReady
                    ? t.exportFooter.exportButton(totalFrames)
                    : t.exportFooter.compatExportButton(totalFrames)}
                </span>
              </button>
            </>
          ) : (
            <div className="liquid-subcard flex flex-col gap-2 rounded-2xl p-3">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="inline-flex items-center gap-1.5 font-bold text-blue-700 whitespace-nowrap truncate">
                  <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
                  {exportProgress?.phase === 'rendering'
                    ? t.exportFooter.renderingPct(progressPct)
                    : exportProgress?.phase === 'muxing'
                      ? t.exportFooter.muxing
                      : t.exportFooter.preparing}
                </span>
                {exportProgress?.isHardware !== undefined && (
                  <span
                    className={`shrink-0 rounded-full border px-1.5 py-0.5 font-mono text-[11px] font-semibold whitespace-nowrap ${
                      exportProgress.isHardware
                        ? 'border-emerald-500/30 bg-emerald-500/12 text-emerald-700'
                        : 'border-amber-500/30 bg-amber-500/12 text-amber-700'
                    }`}
                  >
                    {exportProgress.isHardware
                      ? t.exportFooter.hwAccel
                      : t.exportFooter.swEncode}
                    {exportProgress.usedWorker ? t.exportFooter.offscreenTag : ''}
                  </span>
                )}
              </div>

              <div className="h-2 w-full overflow-hidden rounded-full bg-blue-950/10">
                <div
                  className="h-full w-full origin-left rounded-full bg-gradient-to-r from-sky-400 to-blue-600 will-change-transform"
                  style={{ transform: `scaleX(${Math.max(0.03, progressPct / 100)})` }}
                />
              </div>

              <div className="flex items-center justify-between gap-2 font-mono text-[11px] text-slate-600">
                <span className="whitespace-nowrap">
                  {exportProgress
                    ? t.exportFooter.framesCounter(
                        exportProgress.currentFrame,
                        exportProgress.totalFrames,
                      )
                    : t.exportFooter.initializing}
                </span>
                <span className="whitespace-nowrap">
                  {exportProgress?.fpsRate ? `${exportProgress.fpsRate} fps` : '-- fps'}
                  {exportProgress && exportProgress.phase === 'rendering'
                    ? t.exportFooter.etaRemaining(formatEta(exportProgress.etaMs))
                    : ''}
                </span>
              </div>

              <button
                type="button"
                onClick={onCancelExport}
                className="liquid-key mt-0.5 inline-flex items-center justify-center gap-1.5 rounded-xl py-1.5 text-xs font-semibold text-rose-600 whitespace-nowrap cursor-pointer"
              >
                <XCircle className="h-3.5 w-3.5" />
                {t.exportFooter.cancelExport}
              </button>
            </div>
          )}

          {exportProgress?.phase === 'done' && !isExporting && (
            <div className="rounded-xl border border-emerald-500/30 bg-emerald-50/90 px-3 py-2 text-xs text-emerald-800 space-y-0.5">
              <div className="flex items-center justify-between gap-2 font-semibold">
                <span className="truncate whitespace-nowrap">
                  {t.exportFooter.doneSummary(
                    (exportProgress.elapsedMs / 1000).toFixed(1),
                    exportProgress.fpsRate,
                  )}
                </span>
                {exportProgress.isHardware !== undefined && (
                  <span
                    className={`shrink-0 rounded-full border px-1.5 py-0.5 font-mono text-[11px] whitespace-nowrap ${
                      exportProgress.isHardware
                        ? 'border-emerald-500/30 bg-emerald-500/15 text-emerald-800'
                        : 'border-amber-500/30 bg-amber-500/15 text-amber-800'
                    }`}
                  >
                    {exportProgress.isHardware ? t.exportFooter.hwShort : t.exportFooter.swShort}
                  </span>
                )}
              </div>
              <div className="text-[11px] text-emerald-700/90 truncate whitespace-nowrap">
                {t.exportFooter.doneAutoDownload(formattedEncoderName)}
              </div>
            </div>
          )}

          {exportProgress?.phase === 'error' && !isExporting && (
            <div className="rounded-xl border border-rose-500/30 bg-rose-50/90 px-3 py-2 text-xs text-rose-700">
              {t.exportFooter.exportFailed(exportProgress.errorMessage)}
            </div>
          )}
        </div>
      </div>
    </aside>
  );
};
