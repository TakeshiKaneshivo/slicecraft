import React from 'react';
import { Trash2, Upload } from 'lucide-react';
import { MATERIAL_PRESETS } from '../../engine/slabShader';
import { TABLE_PRESETS } from '../../engine/tableAssets';
import type { MaterialStyle, TableStyle } from '../../engine/types';

interface TableMaterialCardProps {
  tableStyle: TableStyle;
  material: MaterialStyle;
  customTableThumbUrl: string | null;
  isExporting: boolean;
  onChangeTable: (style: TableStyle) => void;
  onChangeMaterial: (style: MaterialStyle) => void;
  onTriggerCustomTableUpload: () => void;
  onClearCustomTable: () => void;
}

export const TableMaterialCard: React.FC<TableMaterialCardProps> = ({
  tableStyle,
  material,
  customTableThumbUrl,
  isExporting,
  onChangeTable,
  onChangeMaterial,
  onTriggerCustomTableUpload,
  onClearCustomTable,
}) => {
  const activeTableMeta =
    tableStyle === 'custom'
      ? { shortLabel: '自定义', vibe: '已应用自定义实景桌面' }
      : (TABLE_PRESETS.find((t) => t.id === tableStyle) ?? TABLE_PRESETS[0]);

  const activeMaterialMeta =
    MATERIAL_PRESETS.find((m) => m.id === material) ?? MATERIAL_PRESETS[0];

  return (
    <section className="liquid-subcard rounded-2xl px-2.5 py-2 space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <span className="px-1.5 py-0.5 rounded-md font-mono text-xs font-bold bg-blue-100/85 text-blue-700 border border-blue-200/80">
            02
          </span>
          <h2 className="text-xs font-bold text-slate-900">桌面与方块材质</h2>
        </div>
        <span className="text-xs font-semibold text-blue-700 truncate">
          {activeTableMeta.shortLabel} · {activeMaterialMeta.shortLabel}
        </span>
      </div>

      {/* Photorealistic Tabletop Swatches */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="font-medium text-slate-600">实景桌面</span>
          {customTableThumbUrl ? (
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={isExporting}
                onClick={onTriggerCustomTableUpload}
                className="text-xs font-medium text-blue-700 hover:underline disabled:opacity-40 cursor-pointer"
              >
                换自传图
              </button>
              <button
                type="button"
                disabled={isExporting}
                onClick={onClearCustomTable}
                className="inline-flex items-center gap-0.5 text-xs font-medium text-slate-500 hover:text-rose-600 disabled:opacity-40 cursor-pointer"
                title="移除自定义桌面图片"
              >
                <Trash2 className="h-3 w-3" />
                <span>移除</span>
              </button>
            </div>
          ) : (
            <span className="text-slate-500 truncate">{activeTableMeta.vibe}</span>
          )}
        </div>

        <div className="grid grid-cols-5 gap-1.5">
          {TABLE_PRESETS.map((preset) => {
            const active = tableStyle === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                disabled={isExporting}
                onClick={() => onChangeTable(preset.id)}
                title={`${preset.label} · ${preset.vibe}`}
                className={`${
                  active ? 'liquid-key-active' : 'liquid-key'
                } flex flex-col items-center gap-1 rounded-xl p-1 disabled:opacity-40 cursor-pointer`}
              >
                <img
                  src={preset.textureUrl}
                  alt={preset.label}
                  loading="lazy"
                  className="h-6 w-full rounded-lg object-cover ring-1 ring-black/10"
                />
                <span
                  className={`text-xs leading-tight truncate w-full text-center ${
                    active ? 'font-bold text-blue-800' : 'font-medium text-slate-700'
                  }`}
                >
                  {preset.shortLabel}
                </span>
              </button>
            );
          })}

          {/* 5th Slot: Custom Tabletop Upload / Preview */}
          {customTableThumbUrl ? (
            <button
              type="button"
              disabled={isExporting}
              onClick={() => onChangeTable('custom')}
              title="切换至已上传的自定义桌面"
              className={`${
                tableStyle === 'custom' ? 'liquid-key-active' : 'liquid-key'
              } flex flex-col items-center gap-1 rounded-xl p-1 disabled:opacity-40 cursor-pointer`}
            >
              <img
                src={customTableThumbUrl}
                alt="自定义桌面"
                className="h-6 w-full rounded-lg object-cover ring-1 ring-black/10"
              />
              <span
                className={`text-xs leading-tight truncate w-full text-center ${
                  tableStyle === 'custom' ? 'font-bold text-blue-800' : 'font-medium text-slate-700'
                }`}
              >
                自定义
              </span>
            </button>
          ) : (
            <button
              type="button"
              disabled={isExporting}
              onClick={onTriggerCustomTableUpload}
              title="上传自己的实景桌面图片"
              className="flex flex-col items-center justify-center gap-1 rounded-xl p-1 border-[1.5px] border-dashed border-slate-400/60 bg-white/70 text-slate-600 hover:border-blue-500 hover:bg-white hover:text-blue-700 disabled:opacity-40 transition cursor-pointer"
            >
              <span className="h-6 flex items-center justify-center">
                <Upload className="h-3.5 w-3.5" />
              </span>
              <span className="text-xs leading-tight font-medium">上传</span>
            </button>
          )}
        </div>
      </div>

      {/* 8 PBR Physical Block Materials (Balanced 2x4 grid) */}
      <div className="space-y-1.5">
        <span className="text-xs font-medium text-slate-600 block">小方块物理质感</span>
        <div className="grid grid-cols-4 gap-1.5">
          {MATERIAL_PRESETS.map((opt) => {
            const active = material === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                disabled={isExporting}
                onClick={() => onChangeMaterial(opt.id)}
                title={`${opt.label}：${opt.desc}`}
                className={`${
                  active ? 'liquid-key-active' : 'liquid-key'
                } flex items-center justify-center gap-1 rounded-xl px-1.5 py-1.5 disabled:opacity-40 cursor-pointer`}
              >
                <span
                  className="h-4 w-4 rounded-[5px] shrink-0 relative overflow-hidden"
                  style={{
                    background: opt.swatchGradient,
                    boxShadow:
                      opt.id === 'jelly'
                        ? 'inset 0 1px 1.5px rgba(255,255,255,0.85), inset 0 -1.5px 2px rgba(254,205,211,0.72), 0 1px 2.5px rgba(190,18,60,0.28)'
                        : opt.id === 'ceramic' || opt.id === 'jade-stone' || opt.id === 'sugar-frost'
                          ? 'inset 0 1px 1.5px rgba(255,255,255,0.82), inset 0 -1px 1.5px rgba(15,23,42,0.18), 0 1px 2px rgba(15,23,42,0.14)'
                          : opt.id === 'metallic-candy'
                            ? 'inset 0 1px 1px rgba(255,255,255,0.7), inset 0 -1px 1px rgba(15,23,42,0.38), 0 1px 2px rgba(15,23,42,0.18)'
                            : 'inset 0 1px 1px rgba(255,255,255,0.28), inset 0 -1px 1.5px rgba(15,23,42,0.26), 0 1px 1.5px rgba(15,23,42,0.12)',
                  }}
                />
                <span
                  className={`text-xs whitespace-nowrap ${
                    active ? 'font-bold text-blue-800' : 'font-medium text-slate-700'
                  }`}
                >
                  {opt.shortLabel}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
};
