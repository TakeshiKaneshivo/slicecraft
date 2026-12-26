import React, { useEffect, useRef, useState } from 'react';
import { ChevronUp, Pause, Play, RotateCcw, Volume2, VolumeX } from 'lucide-react';
import type { TimelineSchedule } from '../engine/types';
import { useI18n } from '../i18n/I18nContext';

interface PlaybackBarProps {
  schedule: TimelineSchedule;
  currentTime: number;
  stageLabel: string;
  isPlaying: boolean;
  isMuted: boolean;
  disabled: boolean;
  onTogglePlay: () => void;
  onRestart: () => void;
  onToggleMute: () => void;
  onSeek: (time: number) => void;
}

function formatTime(sec: number): string {
  const clamped = Math.max(0, sec);
  const mins = Math.floor(clamped / 60);
  const rem = clamped - mins * 60;
  return `${String(mins).padStart(2, '0')}:${rem.toFixed(1).padStart(4, '0')}`;
}

function handleGlassPointerMove(e: React.PointerEvent<HTMLDivElement>) {
  const rect = e.currentTarget.getBoundingClientRect();
  const x = ((e.clientX - rect.left) / rect.width) * 100;
  const y = ((e.clientY - rect.top) / rect.height) * 100;
  e.currentTarget.style.setProperty('--gx', `${x.toFixed(1)}%`);
  e.currentTarget.style.setProperty('--gy', `${y.toFixed(1)}%`);
}

export const PlaybackBar: React.FC<PlaybackBarProps> = ({
  schedule,
  currentTime,
  stageLabel,
  isPlaying,
  isMuted,
  disabled,
  onTogglePlay,
  onRestart,
  onToggleMute,
  onSeek,
}) => {
  const { t } = useI18n();
  const [jumpOpen, setJumpOpen] = useState(false);
  const jumpMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!jumpOpen) return;
    const handlePointerDown = (e: PointerEvent) => {
      if (jumpMenuRef.current && !jumpMenuRef.current.contains(e.target as Node)) {
        setJumpOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setJumpOpen(false);
    };
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [jumpOpen]);

  useEffect(() => {
    if (disabled) setJumpOpen(false);
  }, [disabled]);

  return (
    <div
      onPointerMove={handleGlassPointerMove}
      className="liquid-glass w-full rounded-full px-2.5 py-1.5 sm:px-3"
    >
      <div className="relative z-10 flex items-center gap-1.5 sm:gap-2">
        <button
          type="button"
          disabled={disabled}
          onClick={onTogglePlay}
          className="liquid-cta flex h-7 w-7 shrink-0 items-center justify-center rounded-full disabled:opacity-40 active:scale-95 transition cursor-pointer"
          title={isPlaying ? t.playback.pause : t.playback.play}
        >
          {isPlaying ? (
            <Pause className="h-3.5 w-3.5 fill-current" />
          ) : (
            <Play className="h-3.5 w-3.5 fill-current ml-0.5" />
          )}
        </button>

        <button
          type="button"
          disabled={disabled}
          onClick={onRestart}
          className="liquid-key flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-slate-700 hover:text-slate-950 disabled:opacity-40 cursor-pointer"
          title={t.playback.restart}
        >
          <RotateCcw className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          disabled={disabled}
          onClick={onToggleMute}
          className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full transition disabled:opacity-40 cursor-pointer ${
            isMuted
              ? 'liquid-key text-slate-400 hover:text-slate-700'
              : 'liquid-key-active text-blue-700'
          }`}
          title={isMuted ? t.playback.unmute : t.playback.mute}
          aria-label={isMuted ? t.playback.unmute : t.playback.mute}
          aria-pressed={!isMuted}
        >
          {isMuted ? (
            <VolumeX className="h-3.5 w-3.5" />
          ) : (
            <Volume2 className="h-3.5 w-3.5" />
          )}
        </button>

        <span className="hidden sm:inline-block whitespace-nowrap font-mono text-xs tabular-nums text-slate-700 pl-0.5">
          {formatTime(currentTime)}
          <span className="text-slate-400">/{formatTime(schedule.duration)}</span>
        </span>

        {/* Compact scrubber with subtle stage tick indicators */}
        <div className="relative flex-1 min-w-[64px] flex items-center py-1">
          <div className="pointer-events-none absolute inset-x-1.5 bottom-0 h-1">
            {schedule.milestones.map((m) => {
              const pct =
                schedule.duration > 0
                  ? Math.max(0, Math.min(100, (m.time / schedule.duration) * 100))
                  : 0;
              const active = Math.abs(currentTime - m.time) < 0.35;
              return (
                <span
                  key={m.label}
                  style={{ left: `${pct.toFixed(2)}%` }}
                  className={`absolute top-0 h-1 w-1 -translate-x-1/2 rounded-full transition-colors ${
                    active ? 'bg-blue-600' : 'bg-slate-400/50'
                  }`}
                />
              );
            })}
          </div>
          <input
            type="range"
            min={0}
            max={schedule.duration}
            step={0.01}
            value={Math.min(currentTime, schedule.duration)}
            disabled={disabled}
            onChange={(e) => onSeek(parseFloat(e.target.value))}
            aria-label={t.playback.progressAriaLabel}
            className="studio-slider studio-slider-compact relative z-10 w-full"
          />
        </div>

        {/* Clickable stage pill -> compact upward popover for instant milestone jumps */}
        <div ref={jumpMenuRef} className="relative shrink-0">
          <button
            type="button"
            disabled={disabled}
            onClick={() => setJumpOpen((v) => !v)}
            aria-expanded={jumpOpen}
            aria-haspopup="menu"
            title={t.playback.stageJumpTitle}
            className="liquid-key inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-1 font-mono text-xs font-bold text-blue-700 hover:text-blue-800 disabled:opacity-40 cursor-pointer"
          >
            <span>{stageLabel}</span>
            <ChevronUp
              className={`h-3 w-3 text-slate-400 transition-transform duration-150 ${
                jumpOpen ? 'rotate-180 text-blue-600' : ''
              }`}
            />
          </button>

          {jumpOpen && (
            <div className="absolute bottom-full right-0 mb-2 z-30">
              <div
                role="menu"
                className="liquid-glass flex flex-wrap justify-end sm:flex-nowrap items-center gap-1 rounded-2xl sm:rounded-full px-2.5 py-1.5 max-w-[calc(100vw-24px)] sm:max-w-none sm:whitespace-nowrap shadow-lg"
              >
                <span className="relative z-10 text-xs font-medium text-slate-500 pr-0.5 whitespace-nowrap">
                  {t.playback.jumpPrefix}
                </span>
                {schedule.milestones.map((m) => {
                  const active = Math.abs(currentTime - m.time) < 0.35;
                  return (
                    <button
                      key={m.label}
                      type="button"
                      role="menuitem"
                      disabled={disabled}
                      onClick={() => {
                        onSeek(m.time);
                        setJumpOpen(false);
                      }}
                      className={`relative z-10 rounded-full px-2 py-0.5 font-mono text-xs transition cursor-pointer ${
                        active
                          ? 'liquid-pill-active font-bold text-blue-800'
                          : 'liquid-key text-slate-700 hover:text-slate-950'
                      }`}
                    >
                      {m.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
