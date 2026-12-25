import React from 'react';
import { Crop, ImagePlus, RotateCcw } from 'lucide-react';

interface SourceImageCardProps {
  previewThumbUrl: string;
  hasCustomImage: boolean;
  isExporting: boolean;
  onTriggerUpload: () => void;
  onOpenCrop: () => void;
  onResetDemo: () => void;
}

export const SourceImageCard: React.FC<SourceImageCardProps> = ({
  previewThumbUrl,
  hasCustomImage,
  isExporting,
  onTriggerUpload,
  onOpenCrop,
  onResetDemo,
}) => {
  return (
    <section className="liquid-subcard rounded-2xl px-2.5 py-2 space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <span className="px-1.5 py-0.5 rounded-md font-mono text-xs font-bold bg-blue-100/85 text-blue-700 border border-blue-200/80">
            01
          </span>
          <h2 className="text-xs font-bold text-slate-900">切割底图</h2>
        </div>
        <span className="text-xs text-slate-500">支持拖拽到画布</span>
      </div>

      <div className="flex items-center gap-2.5">
        <div className="relative h-10 w-10 shrink-0 overflow-hidden rounded-xl border border-slate-300/75 bg-white/80 shadow-xs">
          {previewThumbUrl && (
            <img
              src={previewThumbUrl}
              alt="当前切割底图"
              className="h-full w-full object-cover"
            />
          )}
        </div>

        <div className="flex-1 min-w-0 space-y-1.5">
          <div className="flex items-center justify-between gap-1.5">
            <span className="text-xs font-medium text-slate-700 truncate">
              {hasCustomImage ? '自定义底图 · 1:1 裁切' : '默认示例人像 · 1:1 裁切'}
            </span>
            {hasCustomImage && (
              <button
                type="button"
                disabled={isExporting}
                onClick={onResetDemo}
                className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-slate-500 hover:text-blue-700 disabled:opacity-40 transition cursor-pointer"
                title="恢复默认示例人像"
              >
                <RotateCcw className="h-3 w-3" />
                <span>恢复默认</span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={isExporting}
              onClick={onTriggerUpload}
              title="上传本地图片（也支持直接拖拽到右侧预览舞台）"
              className="liquid-key flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-semibold text-slate-800 disabled:opacity-40 cursor-pointer"
            >
              <ImagePlus className="h-3.5 w-3.5 text-blue-600 shrink-0" />
              <span className="truncate">{hasCustomImage ? '更换底图' : '上传图片'}</span>
            </button>

            {hasCustomImage && (
              <button
                type="button"
                disabled={isExporting}
                onClick={onOpenCrop}
                title="调整 1:1 裁切区域"
                className="liquid-key inline-flex shrink-0 items-center justify-center gap-1 rounded-xl px-2.5 py-1.5 text-xs font-semibold text-slate-700 disabled:opacity-40 cursor-pointer"
              >
                <Crop className="h-3.5 w-3.5 text-blue-600" />
                <span>裁切</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </section>
  );
};
