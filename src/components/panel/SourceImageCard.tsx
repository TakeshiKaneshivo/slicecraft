import React from 'react';
import { Crop, ImagePlus, RotateCcw } from 'lucide-react';
import { useI18n } from '../../i18n/I18nContext';

interface SourceImageCardProps {
  previewThumbUrl: string;
  hasCustomImage: boolean;
  imageError?: string | null;
  isExporting: boolean;
  onTriggerUpload: () => void;
  onOpenCrop: () => void;
  onResetDemo: () => void;
}

export const SourceImageCard: React.FC<SourceImageCardProps> = ({
  previewThumbUrl,
  hasCustomImage,
  imageError,
  isExporting,
  onTriggerUpload,
  onOpenCrop,
  onResetDemo,
}) => {
  const { t } = useI18n();

  return (
    <section className="liquid-subcard rounded-2xl px-2.5 py-2 space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 shrink-0">
          <span className="px-1.5 py-0.5 rounded-md font-mono text-xs font-bold bg-blue-100/85 text-blue-700 border border-blue-200/80">
            01
          </span>
          <h2 className="text-xs font-bold text-slate-900 whitespace-nowrap">
            {t.sourceImage.title}
          </h2>
        </div>
        <span className="text-xs text-slate-500 truncate whitespace-nowrap">
          {t.sourceImage.dragHint}
        </span>
      </div>

      <div className="flex items-center gap-2.5">
        <div className="relative h-10 w-10 shrink-0 overflow-hidden rounded-xl border border-slate-300/75 bg-white/80 shadow-xs">
          {previewThumbUrl && (
            <img
              src={previewThumbUrl}
              alt={t.sourceImage.alt}
              className="h-full w-full object-cover"
            />
          )}
        </div>

        <div className="flex-1 min-w-0 space-y-1.5">
          <div className="flex items-center justify-between gap-1.5">
            <span className="text-xs font-medium text-slate-700 truncate whitespace-nowrap">
              {hasCustomImage
                ? t.sourceImage.customCropStatus
                : t.sourceImage.defaultCropStatus}
            </span>
            {hasCustomImage && (
              <button
                type="button"
                disabled={isExporting}
                onClick={onResetDemo}
                className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-slate-500 hover:text-blue-700 disabled:opacity-40 whitespace-nowrap transition cursor-pointer"
                title={t.sourceImage.resetTitle}
              >
                <RotateCcw className="h-3 w-3 shrink-0" />
                <span>{t.sourceImage.resetLabel}</span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={isExporting}
              onClick={onTriggerUpload}
              title={t.sourceImage.uploadTitle}
              className="liquid-key flex-1 min-w-0 inline-flex items-center justify-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-semibold text-slate-800 whitespace-nowrap disabled:opacity-40 cursor-pointer"
            >
              <ImagePlus className="h-3.5 w-3.5 text-blue-600 shrink-0" />
              <span className="truncate">
                {hasCustomImage ? t.sourceImage.replaceLabel : t.sourceImage.uploadLabel}
              </span>
            </button>

            {hasCustomImage && (
              <button
                type="button"
                disabled={isExporting}
                onClick={onOpenCrop}
                title={t.sourceImage.cropTitle}
                className="liquid-key inline-flex shrink-0 items-center justify-center gap-1 rounded-xl px-2.5 py-1.5 text-xs font-semibold text-slate-700 whitespace-nowrap disabled:opacity-40 cursor-pointer"
              >
                <Crop className="h-3.5 w-3.5 text-blue-600 shrink-0" />
                <span>{t.sourceImage.cropLabel}</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {imageError && (
        <p className="rounded-xl border border-rose-300/70 bg-rose-50/90 px-2.5 py-1.5 text-xs text-rose-700 leading-snug">
          {imageError}
        </p>
      )}
    </section>
  );
};
