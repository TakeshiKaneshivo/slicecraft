import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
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
import { useI18n } from '../../i18n/I18nContext';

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
  onAuditionSound: (style: SoundStyle) => number;
  onStopAudition: () => void;
}

const HUMANIZE_IDS: readonly HumanizeLevel[] = ['vivid', 'subtle', 'off'];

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
  onStopAudition,
}) => {
  const { t } = useI18n();
  const [auditioning, setAuditioning] = useState(false);
  const [auditioningId, setAuditioningId] = useState<SoundStyle | null>(null);
  const [soundMenuOpen, setSoundMenuOpen] = useState(false);
  const [focusedIndex, setFocusedIndex] = useState<number>(0);
  const [menuPos, setMenuPos] = useState<{
    left: number;
    width: number;
    top?: number;
    bottom?: number;
    maxHeight: number;
  } | null>(null);
  const timerRef = useRef<number | null>(null);
  const soundMenuRef = useRef<HTMLDivElement | null>(null);
  const triggerBtnRef = useRef<HTMLButtonElement | null>(null);
  const portalMenuRef = useRef<HTMLDivElement | null>(null);
  const optionRefs = useRef<Array<HTMLDivElement | null>>([]);

  const updateMenuPosition = useCallback(() => {
    const btn = triggerBtnRef.current;
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const gap = 6;
    const pad = 12;
    const spaceAbove = rect.top - pad;
    const spaceBelow = window.innerHeight - rect.bottom - pad;
    const openUp = spaceAbove >= Math.min(340, spaceBelow) || spaceAbove >= spaceBelow;
    const avail = Math.max(160, Math.min(360, (openUp ? spaceAbove : spaceBelow) - gap));
    const width = Math.min(Math.max(rect.width, 280), window.innerWidth - pad * 2);
    const left = Math.max(pad, Math.min(window.innerWidth - pad - width, rect.left));
    setMenuPos(
      openUp
        ? { left, width, bottom: window.innerHeight - rect.top + gap, maxHeight: avail }
        : { left, width, top: rect.bottom + gap, maxHeight: avail },
    );
  }, []);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      onStopAudition();
    };
  }, [onStopAudition]);

  useEffect(() => {
    if (isExporting) setSoundMenuOpen(false);
  }, [isExporting]);

  useEffect(() => {
    if (!soundMenuOpen) return;
    const activeIdx = Math.max(
      0,
      SOUND_PRESETS.findIndex((s) => s.id === soundStyle),
    );
    setFocusedIndex(activeIdx);
    updateMenuPosition();

    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (
        soundMenuRef.current &&
        !soundMenuRef.current.contains(target) &&
        (!portalMenuRef.current || !portalMenuRef.current.contains(target))
      ) {
        setSoundMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setSoundMenuOpen(false);
        triggerBtnRef.current?.focus();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setFocusedIndex((i) => Math.min(SOUND_PRESETS.length - 1, i + 1));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setFocusedIndex((i) => Math.max(0, i - 1));
      } else if (e.key === 'Home') {
        e.preventDefault();
        setFocusedIndex(0);
      } else if (e.key === 'End') {
        e.preventDefault();
        setFocusedIndex(SOUND_PRESETS.length - 1);
      }
    };
    const handleReflow = () => updateMenuPosition();
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', handleReflow);
    window.addEventListener('scroll', handleReflow, true);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleReflow);
      window.removeEventListener('scroll', handleReflow, true);
    };
  }, [soundMenuOpen, soundStyle, updateMenuPosition]);

  useEffect(() => {
    if (!soundMenuOpen) return;
    optionRefs.current[focusedIndex]?.scrollIntoView({ block: 'nearest' });
    optionRefs.current[focusedIndex]?.focus({ preventScroll: true });
  }, [soundMenuOpen, focusedIndex]);

  const activeSoundMeta = t.knifeAudio.sounds[soundStyle];

  const stopAuditionUi = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    onStopAudition();
    setAuditioning(false);
    setAuditioningId(null);
  };

  const triggerAudition = (targetStyle: SoundStyle) => {
    if (targetStyle === 'mute') return;
    if (auditioningId === targetStyle) {
      stopAuditionUi();
      return;
    }
    const durationMs = onAuditionSound(targetStyle);
    const holdMs = durationMs > 0 ? durationMs : 2800;
    setAuditioning(true);
    setAuditioningId(targetStyle);
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      setAuditioning(false);
      setAuditioningId(null);
      timerRef.current = null;
    }, holdMs);
  };

  const handleAudition = () => {
    triggerAudition(soundStyle);
  };

  return (
    <section className="liquid-subcard rounded-2xl px-2.5 py-2 space-y-1.5">
      <div className="flex items-center gap-1.5">
        <span className="px-1.5 py-0.5 rounded-md font-mono text-xs font-bold bg-blue-100/85 text-blue-700 border border-blue-200/80 shrink-0">
          03
        </span>
        <h2 className="text-xs font-bold text-slate-900 whitespace-nowrap truncate">
          {t.knifeAudio.title}
        </h2>
      </div>

      {/* 3-Way Hand & Real Knife Selector */}
      <div className="space-y-1">
        <span className="text-xs font-medium text-slate-600 block whitespace-nowrap">
          {t.knifeAudio.handKnifeLabel}
        </span>
        <div className="grid grid-cols-3 gap-1.5">
          {HAND_PRESETS.map((opt) => {
            const active = handStyle === opt.id;
            const meta = t.knifeAudio.hands[opt.id];
            return (
              <button
                key={opt.id}
                type="button"
                disabled={isExporting}
                onClick={() => onChangeHand(opt.id)}
                title={`${meta.label} · ${meta.vibe}`}
                className={`${
                  active ? 'liquid-key-active' : 'liquid-key'
                } rounded-xl px-1.5 py-1.5 text-center min-w-0 disabled:opacity-40 cursor-pointer`}
              >
                <div
                  className={`text-xs font-bold whitespace-nowrap truncate ${
                    active ? 'text-blue-800' : 'text-slate-900'
                  }`}
                >
                  {meta.shortLabel}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* 6 Knife Motion Style Chips (Balanced 2x3 grid) */}
      <div className="space-y-1">
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="font-medium text-slate-600 shrink-0 whitespace-nowrap">
            {t.knifeAudio.motionLabel}
          </span>
          <span className="text-slate-500 truncate whitespace-nowrap">
            {t.knifeAudio.motionSublabel}
          </span>
        </div>

        <div className="grid grid-cols-3 gap-1.5">
          {MOTION_PRESETS.map((opt) => {
            const active = motionStyle === opt.id;
            const meta = t.knifeAudio.motions[opt.id];
            return (
              <button
                key={opt.id}
                type="button"
                disabled={isExporting}
                onClick={() => onChangeMotion(opt.id)}
                title={meta.desc}
                className={`${
                  active
                    ? 'liquid-chip-active font-bold'
                    : 'liquid-key font-semibold text-slate-700'
                } rounded-xl px-1.5 py-1 text-center text-xs whitespace-nowrap truncate min-w-0 disabled:opacity-40 cursor-pointer`}
              >
                {meta.shortLabel}
              </button>
            );
          })}
        </div>
      </div>

      {/* Human Micro-Behavior, Board-Turn & Left Stabilizing Hand Controls */}
      <div className="space-y-1.5 pt-0.5 border-t border-slate-200/70">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-slate-600 shrink-0 whitespace-nowrap">
            {t.knifeAudio.humanizeLabel}
          </span>
          <div className="grid grid-cols-3 gap-1 w-[156px] shrink-0">
            {HUMANIZE_IDS.map((id) => {
              const active = humanizeLevel === id;
              return (
                <button
                  key={id}
                  type="button"
                  disabled={isExporting}
                  onClick={() => onChangeHumanize(id)}
                  className={`${
                    active ? 'liquid-chip-active font-bold' : 'liquid-key font-medium text-slate-700'
                  } rounded-lg py-0.5 px-1 text-xs text-center whitespace-nowrap truncate disabled:opacity-40 cursor-pointer`}
                >
                  {t.knifeAudio.humanize[id]}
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
            title={t.knifeAudio.turnModeTitle}
            className={`${
              turnMode === 'board-turn' ? 'liquid-key-active' : 'liquid-key'
            } rounded-xl px-2 py-1 text-left min-w-0 disabled:opacity-40 cursor-pointer`}
          >
            <div className="text-xs text-slate-500 leading-tight whitespace-nowrap truncate">
              {t.knifeAudio.turnModeLabel}
            </div>
            <div
              className={`text-xs font-bold whitespace-nowrap truncate ${
                turnMode === 'board-turn' ? 'text-blue-800' : 'text-slate-800'
              }`}
            >
              {turnMode === 'board-turn' ? t.knifeAudio.turnBoard90 : t.knifeAudio.turnWrist}
            </div>
          </button>

          <button
            type="button"
            disabled={isExporting || handStyle === 'real-knife'}
            onClick={() => onChangeLeftHand(!enableLeftHand)}
            title={t.knifeAudio.leftHandTitle}
            className={`${
              enableLeftHand && handStyle !== 'real-knife' ? 'liquid-key-active' : 'liquid-key'
            } rounded-xl px-2 py-1 text-left min-w-0 disabled:opacity-40 cursor-pointer`}
          >
            <div className="text-xs text-slate-500 leading-tight whitespace-nowrap truncate">
              {t.knifeAudio.leftHandLabel}
            </div>
            <div
              className={`text-xs font-bold whitespace-nowrap truncate ${
                enableLeftHand && handStyle !== 'real-knife' ? 'text-blue-800' : 'text-slate-700'
              }`}
            >
              {handStyle === 'real-knife'
                ? t.knifeAudio.leftHandDisabledKnifeOnly
                : enableLeftHand
                  ? t.knifeAudio.leftHandEnabled
                  : t.knifeAudio.leftHandSingle}
            </div>
          </button>
        </div>
      </div>

      {/* Custom L2/E3 Crystal Glass Sound Picker + Dedicated Audition Button */}
      <div className="space-y-1">
        <span className="text-xs font-medium text-slate-600 block whitespace-nowrap">
          {t.knifeAudio.soundLabel}
        </span>

        <div ref={soundMenuRef} className="relative flex items-center gap-1.5">
          <div className="flex-1 min-w-0">
            <button
              ref={triggerBtnRef}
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
              <span className="truncate whitespace-nowrap font-semibold text-slate-900">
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

          {soundMenuOpen &&
            menuPos &&
            createPortal(
              <div
                ref={portalMenuRef}
                role="listbox"
                aria-label={t.knifeAudio.soundListAriaLabel}
                style={{
                  position: 'fixed',
                  left: `${menuPos.left}px`,
                  width: `${menuPos.width}px`,
                  top: menuPos.top !== undefined ? `${menuPos.top}px` : undefined,
                  bottom: menuPos.bottom !== undefined ? `${menuPos.bottom}px` : undefined,
                  maxHeight: `${menuPos.maxHeight}px`,
                  zIndex: 60,
                  background: 'rgba(250, 252, 255, 0.94)',
                  backdropFilter: 'blur(28px) saturate(185%)',
                  WebkitBackdropFilter: 'blur(28px) saturate(185%)',
                }}
                className="rounded-2xl border border-white/95 p-1.5 shadow-2xl shadow-blue-950/20 overflow-y-auto liquid-scroll"
              >
                <div className="flex flex-col gap-1">
                  {SOUND_PRESETS.map((opt, idx) => {
                    const active = opt.id === soundStyle;
                    const isRowAuditioning = auditioningId === opt.id;
                    const meta = t.knifeAudio.sounds[opt.id];
                    return (
                      <div
                        key={opt.id}
                        ref={(el) => {
                          optionRefs.current[idx] = el;
                        }}
                        role="option"
                        tabIndex={focusedIndex === idx ? 0 : -1}
                        aria-selected={active}
                        onClick={() => {
                          onChangeSound(opt.id);
                          setSoundMenuOpen(false);
                          triggerBtnRef.current?.focus();
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            onChangeSound(opt.id);
                            setSoundMenuOpen(false);
                            triggerBtnRef.current?.focus();
                          }
                        }}
                        className={`w-full rounded-xl px-2.5 py-1.5 text-left transition cursor-pointer outline-none focus:ring-2 focus:ring-blue-400/70 ${
                          active
                            ? 'liquid-key-active'
                            : 'hover:bg-white/95 border border-transparent'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1.5">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span
                              className={`text-xs font-bold whitespace-nowrap truncate ${
                                active ? 'text-blue-800' : 'text-slate-900'
                              }`}
                            >
                              {meta.label}
                            </span>
                            <span className="shrink-0 rounded-md bg-blue-50 px-1.5 py-0.5 text-xs font-medium text-blue-700 border border-blue-200/70 whitespace-nowrap">
                              {meta.tag}
                            </span>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            {opt.id !== 'mute' && (
                              <button
                                type="button"
                                tabIndex={-1}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  triggerAudition(opt.id);
                                }}
                                title={
                                  isRowAuditioning
                                    ? t.knifeAudio.auditionStopItemTitle(meta.label)
                                    : t.knifeAudio.auditionItemTitle(meta.label)
                                }
                                className={`inline-flex items-center justify-center h-5 w-5 rounded-md border transition cursor-pointer ${
                                  isRowAuditioning
                                    ? 'bg-blue-600 text-white border-blue-600'
                                    : 'bg-white/85 text-blue-700 border-blue-200/80 hover:bg-blue-50'
                                }`}
                              >
                                <Volume2 className={`h-3 w-3 ${isRowAuditioning ? 'animate-pulse' : ''}`} />
                              </button>
                            )}
                            {active && <Check className="h-3.5 w-3.5 shrink-0 text-blue-600" />}
                          </div>
                        </div>
                        <p
                          title={meta.desc}
                          className="text-xs text-slate-500 leading-snug mt-0.5 truncate whitespace-nowrap"
                        >
                          {meta.desc}
                        </p>
                      </div>
                    );
                  })}
                </div>
              </div>,
              document.body,
            )}

          <button
            type="button"
            disabled={isExporting || soundStyle === 'mute'}
            onClick={handleAudition}
            className={`${
              auditioning ? 'liquid-key-active text-blue-800' : 'liquid-key text-blue-700'
            } inline-flex shrink-0 items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-bold whitespace-nowrap disabled:opacity-40 cursor-pointer`}
            style={!auditioning ? { borderColor: 'rgba(59, 130, 246, 0.52)' } : undefined}
            title={
              auditioning
                ? t.knifeAudio.auditionStopCurrentTitle
                : t.knifeAudio.auditionCurrentTitle
            }
          >
            <Volume2 className={`h-3.5 w-3.5 shrink-0 ${auditioning ? 'animate-pulse' : ''}`} />
            <span>{auditioning ? t.knifeAudio.auditionPlaying : t.knifeAudio.auditionIdle}</span>
          </button>
        </div>
      </div>
    </section>
  );
};
