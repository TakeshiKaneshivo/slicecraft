import React, { useEffect, useRef, useState } from 'react';
import { ChevronUp, Pause, Play, RotateCcw, Volume2, VolumeX } from 'lucide-react';
import type { TimelineSchedule } from '../engine/types';

interface PlaybackBarProps {
  schedule: TimelineSchedule;
  currentTime: number;
  stageLabel: string;
  isPlaying: boolean;
  isMuted: boolean;
  audioUnlocked: boolean;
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
  audioUnlocked,
  disabled,
  onTogglePlay,
  onRestart,
  onToggleMute,
  onSeek,
}) => {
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
          className="liquid-cta flex h-7 w-7 shrink-0 items-center justify-center rounded-full disabled:opacity-40 active:scale-95 transition"
          title={isPlaying ? '暂停' : '播放'}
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
          className="liquid-btn flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-slate-700 hover:text-slate-950 disabled:opacity-40 active:scale-95 transition"
          title="从头播放"
        >
          <RotateCcw className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          disabled={disabled}
          onClick={onToggleMute}
          className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full border transition active:scale-95 disabled:opacity-40 ${
            isMuted
              ? 'border-white/75 bg-white/45 text-slate-400 hover:bg-white/75 hover:text-slate-700'
              : audioUnlocked
                ? 'liquid-btn text-indigo-600'
                : 'border-indigo-300/80 bg-indigo-50/80 text-indigo-600 shadow-sm shadow-indigo-500/20 animate-pulse'
          }`}
          title={isMuted ? '开启切刀音效' : audioUnlocked ? '静音' : '点击解锁声音播放'}
        >
          {isMuted ? (
            <VolumeX className="h-3.5 w-3.5" />
          ) : (
            <Volume2 className="h-3.5 w-3.5" />
          )}
        </button>

        <span className="hidden sm:inline-block whitespace-nowrap font-mono text-[11px] tabular-nums text-slate-700 pl-0.5">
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
                    active ? 'bg-indigo-500' : 'bg-slate-400/45'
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
            aria-label="播放进度"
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
            title="点击快速跳转切割阶段"
            className="liquid-btn inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-1 font-mono text-[11px] font-medium text-indigo-600 transition hover:text-indigo-700 disabled:opacity-40 cursor-pointer"
          >
            <span>{stageLabel}</span>
            <ChevronUp
              className={`h-3 w-3 text-slate-400 transition-transform duration-150 ${
                jumpOpen ? 'rotate-180 text-indigo-500' : ''
              }`}
            />
          </button>

          {jumpOpen && (
            <div className="absolute bottom-full right-0 mb-2 z-30">
              <div
                role="menu"
                className="liquid-glass flex items-center gap-1 rounded-full px-2.5 py-1.5 whitespace-nowrap shadow-lg"
              >
                <span className="relative z-10 text-[10px] font-medium text-slate-500 pr-0.5">
                  跳转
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
                      className={`relative z-10 rounded-full px-2 py-0.5 font-mono text-[11px] transition cursor-pointer ${
                        active
                          ? 'liquid-pill-active font-semibold'
                          : 'border border-white/75 bg-white/55 text-slate-600 hover:bg-white hover:text-slate-900'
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
