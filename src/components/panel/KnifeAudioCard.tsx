import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Volume2 } from 'lucide-react';
import { HAND_PRESETS } from '../../engine/handAssets';
import { SOUND_PRESETS } from '../../engine/soundEngine';
import { MOTION_PRESETS } from '../../engine/timeline';
import type {
  HandStyle,
  HumanizeLevel,
  KnifeMotionStyle,
  SoundStyle,
  TurnMode,
} from '../../engine/types';

interface KnifeAudioCardProps {
  handStyle: HandStyle;
  motionStyle: KnifeMotionStyle;
  humanizeLevel: HumanizeLevel;
  turnMode: TurnMode;
  enableLeftHand: boolean;
  soundStyle: SoundStyle;
  isExporting: boolean;
  onChangeHand: (style: HandStyle) => void;
  onChangeMotion: (style: KnifeMotionStyle) => void;
  onChangeHumanize: (level: HumanizeLevel) => void;
  onChangeTurnMode: (mode: TurnMode) => void;
  onChangeLeftHand: (enabled: boolean) => void;
  onChangeSound: (style: SoundStyle) => void;
  onAuditionSound: (style: SoundStyle) => void;
}

const HUMANIZE_OPTIONS: ReadonlyArray<{ id: HumanizeLevel; label: string }> = [
  { id: 'vivid', label: '生动' },
  { id: 'subtle', label: '细腻' },
  { id: 'off', label: '关闭' },
];

export const KnifeAudioCard: React.FC<KnifeAudioCardProps> = ({
  handStyle,
  motionStyle,
  humanizeLevel,
  turnMode,
  enableLeftHand,
  soundStyle,
  isExporting,
  onChangeHand,
  onChangeMotion,
  onChangeHumanize,
  onChangeTurnMode,
  onChangeLeftHand,
  onChangeSound,
  onAuditionSound,
}) => {
  const [auditioning, setAuditioning] = useState(false);
  const [auditioningId, setAuditioningId] = useState<SoundStyle | null>(null);
  const [soundMenuOpen, setSoundMenuOpen] = useState(false);
  const timerRef = useRef<number | null>(null);
  const soundMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  useEffect(() => {
    if (isExporting) setSoundMenuOpen(false);
  }, [isExporting]);

  useEffect(() => {
    if (!soundMenuOpen) return;
    const handlePointerDown = (e: PointerEvent) => {
      if (soundMenuRef.current && !soundMenuRef.current.contains(e.target as Node)) {
        setSoundMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSoundMenuOpen(false);
    };
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [soundMenuOpen]);

  const activeSoundMeta =
    SOUND_PRESETS.find((s) => s.id === soundStyle) ?? SOUND_PRESETS[0];

  const triggerAudition = (targetStyle: SoundStyle) => {
    if (targetStyle === 'mute') return;
    onAuditionSound(targetStyle);
    setAuditioning(true);
    setAuditioningId(targetStyle);
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      setAuditioning(false);
      setAuditioningId(null);
      timerRef.current = null;
    }, 650);
  };

  const handleAudition = () => {
    triggerAudition(soundStyle);
  };

  return (
    <section className="liquid-subcard rounded-2xl px-2.5 py-2 space-y-1.5">
      <div className="flex items-center gap-1.5">
        <span className="px-1.5 py-0.5 rounded-md font-mono text-xs font-bold bg-blue-100/85 text-blue-700 border border-blue-200/80">
          03
        </span>
        <h2 className="text-xs font-bold text-slate-900">刀具演出与落刀音效</h2>
      </div>

      {/* 3-Way Hand & Real Knife Selector */}
      <div className="space-y-1">
        <span className="text-xs font-medium text-slate-600 block">出镜手型与刀具</span>
        <div className="grid grid-cols-3 gap-1.5">
          {HAND_PRESETS.map((opt) => {
            const active = handStyle === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                disabled={isExporting}
                onClick={() => onChangeHand(opt.id)}
                title={`${opt.label} · ${opt.vibe}`}
                className={`${
                  active ? 'liquid-key-active' : 'liquid-key'
                } rounded-xl px-1.5 py-1.5 text-center disabled:opacity-40 cursor-pointer`}
              >
                <div
                  className={`text-xs font-bold truncate ${
                    active ? 'text-blue-800' : 'text-slate-900'
                  }`}
                >
                  {opt.shortLabel}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* 6 Knife Motion Style Chips (Balanced 2x3 grid) */}
      <div className="space-y-1">
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="font-medium text-slate-600">切刀动作风格</span>
          <span className="text-slate-500">手腕与落刃轨迹</span>
        </div>

        <div className="grid grid-cols-3 gap-1.5">
          {MOTION_PRESETS.map((opt) => {
            const active = motionStyle === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                disabled={isExporting}
                onClick={() => onChangeMotion(opt.id)}
                title={opt.desc}
                className={`${
                  active
                    ? 'liquid-chip-active font-bold'
                    : 'liquid-key font-semibold text-slate-700'
                } rounded-xl px-2 py-1 text-center text-xs truncate disabled:opacity-40 cursor-pointer`}
              >
                {opt.shortLabel}
              </button>
            );
          })}
        </div>
      </div>

      {/* Human Micro-Behavior, Board-Turn & Left Stabilizing Hand Controls */}
      <div className="space-y-1.5 pt-0.5 border-t border-slate-200/70">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-slate-600 shrink-0">真人微动作</span>
          <div className="grid grid-cols-3 gap-1 w-[156px]">
            {HUMANIZE_OPTIONS.map((opt) => {
              const active = humanizeLevel === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  disabled={isExporting}
                  onClick={() => onChangeHumanize(opt.id)}
                  className={`${
                    active ? 'liquid-chip-active font-bold' : 'liquid-key font-medium text-slate-700'
                  } rounded-lg py-0.5 text-xs text-center disabled:opacity-40 cursor-pointer`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            disabled={isExporting}
            onClick={() => onChangeTurnMode(turnMode === 'board-turn' ? 'wrist-turn' : 'board-turn')}
            title="切换竖转横时的换向方式：顺手旋转方块 90° 或传统右手转腕 90°"
            className={`${
              turnMode === 'board-turn' ? 'liquid-key-active' : 'liquid-key'
            } rounded-xl px-2 py-1 text-left disabled:opacity-40 cursor-pointer`}
          >
            <div className="text-xs text-slate-500 leading-tight">换向方式</div>
            <div
              className={`text-xs font-bold truncate ${
                turnMode === 'board-turn' ? 'text-blue-800' : 'text-slate-800'
              }`}
            >
              {turnMode === 'board-turn' ? '顺手转板 90°' : '传统转腕切'}
            </div>
          </button>

          <button
            type="button"
            disabled={isExporting || handStyle === 'real-knife'}
            onClick={() => onChangeLeftHand(!enableLeftHand)}
            title="大块切割与转板时左手猫爪协同扶稳并自动退指避让"
            className={`${
              enableLeftHand && handStyle !== 'real-knife' ? 'liquid-key-active' : 'liquid-key'
            } rounded-xl px-2 py-1 text-left disabled:opacity-40 cursor-pointer`}
          >
            <div className="text-xs text-slate-500 leading-tight">左手猫爪扶稳</div>
            <div
              className={`text-xs font-bold truncate ${
                enableLeftHand && handStyle !== 'real-knife' ? 'text-blue-800' : 'text-slate-700'
              }`}
            >
              {handStyle === 'real-knife'
                ? '纯刀模式关闭'
                : enableLeftHand
                  ? '已开启协同'
                  : '单手模式'}
            </div>
          </button>
        </div>
      </div>

      {/* Custom L2/E3 Crystal Glass Sound Picker + Dedicated Audition Button */}
      <div className="space-y-1">
        <span className="text-xs font-medium text-slate-600 block">
          落刀音效
        </span>

        <div ref={soundMenuRef} className="relative flex items-center gap-1.5">
          <div className="flex-1 min-w-0">
            <button
              type="button"
              disabled={isExporting}
              aria-haspopup="listbox"
              aria-expanded={soundMenuOpen}
              title={activeSoundMeta.desc}
              onClick={() => setSoundMenuOpen((v) => !v)}
              className={`${
                soundMenuOpen ? 'liquid-key-active' : 'liquid-key'
              } w-full flex items-center justify-between gap-2 rounded-xl py-1.5 px-2.5 text-left text-xs disabled:opacity-40 cursor-pointer`}
            >
              <span className="truncate font-semibold text-slate-900">
                {activeSoundMeta.label}
                <span className="font-normal text-slate-500"> · {activeSoundMeta.tag}</span>
              </span>
              <ChevronDown
                className={`h-3.5 w-3.5 shrink-0 text-slate-500 transition-transform duration-150 ${
                  soundMenuOpen ? 'rotate-180 text-blue-600' : ''
                }`}
              />
            </button>
          </div>

          {soundMenuOpen && (
            <div
              role="listbox"
              aria-label="落刀音效列表"
              className="liquid-glass absolute bottom-full left-0 right-0 mb-1.5 z-40 rounded-2xl p-1.5 shadow-xl max-h-[340px] overflow-y-auto liquid-scroll"
            >
              <div className="relative z-10 flex flex-col gap-1">
                {SOUND_PRESETS.map((opt) => {
                  const active = opt.id === soundStyle;
                  const isRowAuditioning = auditioningId === opt.id;
                  return (
                    <div
                      key={opt.id}
                      role="option"
                      aria-selected={active}
                      onClick={() => {
                        onChangeSound(opt.id);
                        setSoundMenuOpen(false);
                      }}
                      className={`w-full rounded-xl px-2.5 py-1.5 text-left transition cursor-pointer ${
                        active
                          ? 'liquid-key-active'
                          : 'hover:bg-white/90 border border-transparent'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span
                            className={`text-xs font-bold truncate ${
                              active ? 'text-blue-800' : 'text-slate-900'
                            }`}
                          >
                            {opt.label}
                          </span>
                          <span className="shrink-0 rounded-md bg-blue-50 px-1.5 py-0.5 text-xs font-medium text-blue-700 border border-blue-200/70">
                            {opt.tag}
                          </span>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          {opt.id !== 'mute' && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                triggerAudition(opt.id);
                              }}
                              title={`试听 ${opt.label}`}
                              className={`inline-flex items-center justify-center h-5 w-5 rounded-md border transition cursor-pointer ${
                                isRowAuditioning
                                  ? 'bg-blue-600 text-white border-blue-600'
                                  : 'bg-white/80 text-blue-700 border-blue-200/80 hover:bg-blue-50'
                              }`}
                            >
                              <Volume2 className={`h-3 w-3 ${isRowAuditioning ? 'animate-pulse' : ''}`} />
                            </button>
                          )}
                          {active && <Check className="h-3.5 w-3.5 shrink-0 text-blue-600" />}
                        </div>
                      </div>
                      <p
                        title={opt.desc}
                        className="text-xs text-slate-500 leading-snug mt-0.5 truncate"
                      >
                        {opt.desc}
                      </p>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <button
            type="button"
            disabled={isExporting || soundStyle === 'mute'}
            onClick={handleAudition}
            className={`${
              auditioning ? 'liquid-key-active text-blue-800' : 'liquid-key text-blue-700'
            } inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold disabled:opacity-40 cursor-pointer`}
            style={!auditioning ? { borderColor: 'rgba(59, 130, 246, 0.52)' } : undefined}
            title="试听当前选中音效"
          >
            <Volume2 className={`h-3.5 w-3.5 ${auditioning ? 'animate-pulse' : ''}`} />
            <span>{auditioning ? '播放中' : '试听'}</span>
          </button>
        </div>
      </div>
    </section>
  );
};
