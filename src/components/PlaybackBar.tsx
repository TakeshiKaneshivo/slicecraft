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
    <div className="w-full rounded-xl border border-neutral-800/90 bg-neutral-900/90 px-4 py-3 shadow-lg backdrop-blur">
      <div className="flex items-center gap-2.5">
        <button
          type="button"
          disabled={disabled}
          onClick={onTogglePlay}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-amber-500 text-neutral-950 hover:bg-amber-400 disabled:opacity-40 transition"
          title={isPlaying ? '暂停' : '播放'}
        >
          {isPlaying ? <Pause className="h-4 w-4 fill-current" /> : <Play className="h-4 w-4 fill-current ml-0.5" />}
        </button>

        <button
          type="button"
          disabled={disabled}
          onClick={onRestart}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-neutral-800 bg-neutral-950 text-neutral-300 hover:bg-neutral-800 hover:text-white disabled:opacity-40 transition"
          title="从头播放"
        >
          <RotateCcw className="h-4 w-4" />
        </button>

        <button
          type="button"
          disabled={disabled}
          onClick={onToggleMute}
          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border transition disabled:opacity-40 ${
            isMuted
              ? 'border-neutral-800 bg-neutral-950 text-neutral-500 hover:text-neutral-200'
              : audioUnlocked
                ? 'border-amber-500/40 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20'
                : 'border-amber-500/60 bg-amber-500/20 text-amber-200 animate-pulse'
          }`}
          title={isMuted ? '开启切刀音效' : audioUnlocked ? '静音' : '点击解锁声音播放'}
        >
          {isMuted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
        </button>

        <div className="flex-1 flex flex-col gap-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-mono text-neutral-300">
              {formatTime(currentTime)} <span className="text-neutral-500">/ {formatTime(schedule.duration)}</span>
            </span>
            <span className="rounded-md bg-neutral-800/90 px-2 py-0.5 font-mono text-[11px] text-amber-300">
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
      <div className="mt-2.5 flex flex-wrap items-center gap-1.5 border-t border-neutral-800/70 pt-2.5">
        <span className="text-[11px] text-neutral-500 mr-1">快捷跳转:</span>
        {schedule.milestones.map((m) => {
          const active = Math.abs(currentTime - m.time) < 0.35;
          return (
            <button
              key={m.label}
              type="button"
              disabled={disabled}
              onClick={() => onSeek(m.time)}
              className={`rounded-md px-2 py-0.5 font-mono text-[11px] transition disabled:opacity-40 ${
                active
                  ? 'bg-amber-500/20 text-amber-300 ring-1 ring-amber-500/50'
                  : 'bg-neutral-800/70 text-neutral-400 hover:bg-neutral-800 hover:text-neutral-200'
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
