import React from 'react';
import { Pause, Play, RotateCcw, Volume2, VolumeX } from 'lucide-react';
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
  return `${String(mins).padStart(2, '0')}:${rem.toFixed(2).padStart(5, '0')}`;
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
  return (
    <div
      onPointerMove={handleGlassPointerMove}
      className="liquid-glass w-full rounded-[24px] px-3.5 py-3 sm:px-4"
    >
      <div className="relative z-10 flex items-center gap-2 sm:gap-2.5">
        <button
          type="button"
          disabled={disabled}
          onClick={onTogglePlay}
          className="liquid-cta flex h-8 w-8 sm:h-9 sm:w-9 shrink-0 items-center justify-center rounded-full disabled:opacity-40 active:scale-95 transition"
          title={isPlaying ? '暂停' : '播放'}
        >
          {isPlaying ? (
            <Pause className="h-3.5 w-3.5 sm:h-4 sm:w-4 fill-current" />
          ) : (
            <Play className="h-3.5 w-3.5 sm:h-4 sm:w-4 fill-current ml-0.5" />
          )}
        </button>

        <button
          type="button"
          disabled={disabled}
          onClick={onRestart}
          className="liquid-btn flex h-8 w-8 sm:h-9 sm:w-9 shrink-0 items-center justify-center rounded-full text-slate-700 hover:text-slate-950 disabled:opacity-40 active:scale-95 transition"
          title="从头播放"
        >
          <RotateCcw className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
        </button>

        <button
          type="button"
          disabled={disabled}
          onClick={onToggleMute}
          className={`flex h-8 w-8 sm:h-9 sm:w-9 shrink-0 items-center justify-center rounded-full border transition active:scale-95 disabled:opacity-40 ${
            isMuted
              ? 'border-white/75 bg-white/45 text-slate-400 hover:bg-white/75 hover:text-slate-700'
              : audioUnlocked
                ? 'liquid-btn text-indigo-600'
                : 'border-indigo-300/80 bg-indigo-50/80 text-indigo-600 shadow-sm shadow-indigo-500/20 animate-pulse'
          }`}
          title={isMuted ? '开启切刀音效' : audioUnlocked ? '静音' : '点击解锁声音播放'}
        >
          {isMuted ? (
            <VolumeX className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
          ) : (
            <Volume2 className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
          )}
        </button>

        <div className="flex-1 min-w-0 flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-1.5 sm:gap-2">
            <span className="whitespace-nowrap font-mono text-[11px] sm:text-xs tabular-nums text-slate-700">
              {formatTime(currentTime)}
              <span className="text-slate-400">/{formatTime(schedule.duration)}</span>
            </span>
            <span className="whitespace-nowrap rounded-full border border-white/90 bg-white/75 px-2 sm:px-2.5 py-0.5 font-mono text-[10px] sm:text-[11px] font-medium text-indigo-600 shadow-xs">
              {stageLabel}
            </span>
          </div>

          <input
            type="range"
            min={0}
            max={schedule.duration}
            step={0.01}
            value={Math.min(currentTime, schedule.duration)}
            disabled={disabled}
            onChange={(e) => onSeek(parseFloat(e.target.value))}
            className="studio-slider w-full"
          />
        </div>
      </div>

      {/* Quick stage jump pills */}
      <div className="relative z-10 mt-2.5 flex flex-wrap items-center gap-1 sm:gap-1.5 border-t border-slate-900/8 pt-2.5">
        <span className="text-[11px] font-medium text-slate-500 mr-0.5">跳转:</span>
        {schedule.milestones.map((m) => {
          const active = Math.abs(currentTime - m.time) < 0.35;
          return (
            <button
              key={m.label}
              type="button"
              disabled={disabled}
              onClick={() => onSeek(m.time)}
              className={`rounded-full px-2 sm:px-2.5 py-0.5 font-mono text-[11px] transition disabled:opacity-40 ${
                active
                  ? 'liquid-pill-active font-semibold'
                  : 'border border-white/75 bg-white/50 text-slate-600 hover:bg-white/85 hover:text-slate-900'
              }`}
            >
              {m.label}
            </button>
          );
        })}
      </div>
    </div>
  );
};
