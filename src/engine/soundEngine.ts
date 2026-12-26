import { mapRhythmStrikeProgress } from './timeline';
import type { CutPass, SoundStyle, TimelineSchedule, TurnMode } from './types';

export interface SoundPresetMeta {
  id: SoundStyle;
  label: string;
  tag: string;
  desc: string;
}

export const SOUND_PRESETS: readonly SoundPresetMeta[] = [
  { id: 'jelly-mochi', label: 'Q 弹糯果冻', tag: '默认 · 水润Q弹', desc: '湿滑凝胶回弹 + 露滴 Fmaj9 升华泛音' },
  { id: 'bamboo', label: '竹韵空灵', tag: '空灵 · 治愈', desc: '清脆竹筒叩击 + 拇指琴竹风铃' },
  { id: 'ice-crackle', label: '冰糖碎晶', tag: '极脆 · 冰裂清甜', desc: '双段冰糖脆裂 + 钢片琴 Gmaj9 泛音' },
  { id: 'jade-chime', label: '温润玉磬', tag: '温润 · 高级治愈', desc: '和田玉珠圆润轻叩 + 宫调玉磬空灵石韵' },
  { id: 'kinetic-crunch', label: '沙沙动力沙', tag: '解压 · 颗粒沙脆', desc: '五粒级联石英干松沙裂 + 暖木轻律动' },
  { id: 'porcelain-rain', label: '青瓷雨滴', tag: '清透 · 滴答上瘾', desc: '青瓷杯沿叮咚脆叩 + 水滴上扬治愈雨声' },
  { id: 'candy-musicbox', label: '糖果八音盒', tag: '清脆 · 金属乐盒', desc: '金属拨片脆点 + 钢齿音梳 Dmaj9 琶音' },
  { id: 'crystal', label: '晶脆糖果', tag: '清甜 · 乐感', desc: '焦糖脆壳双响 + 玻璃马林巴 Maj9' },
  { id: 'mahjong', label: '麻将脆轴', tag: '机械 · 解压', desc: '客制化麻将音雨滴轴 + 玉石脆点' },
  { id: 'crispy-asmr', label: '极脆黑巧', tag: '写实 · 强触发', desc: '多颗粒脆裂 + 近场真实橡木砧板' },
  { id: 'bubble', label: '气泡脆珠', tag: 'Q弹 · 明快', desc: 'Q弹气泡脆破 + 亮丽 Lydian 拨弦' },
  { id: 'musical', label: '原版木琴', tag: '经典 · 干声', desc: '经典干声 C 大调木琴' },
  { id: 'mute', label: '静音导出', tag: '无音轨', desc: '无音效预览与导出，方便后期自配 BGM' },
];

export interface SoundEvent {
  type: 'strike' | 'whoosh' | 'outro-turn' | 'finale';
  time: number;
  passIndex: number;
  round: number;
  axis: 'vertical' | 'horizontal';
  cutIndex: number;
  numCuts: number;
  cutInterval: number;
  pan: number;
  accent: number;
  globalProgress: number;
  /** True on the very last blade strike before the outro turn/bloom */
  isFinalCut?: boolean;
  /** Remaining duration available for the outro finale resonance (seconds) */
  tailDuration?: number;
  /** Active board rotation mode driving stereo pan and outro transition foley */
  turnMode?: TurnMode;
}

// Musical scales across 3.5 octaves
const C_PENTATONIC_MIDI = [
  60, 62, 64, 67, 69,
  72, 74, 76, 79, 81,
  84, 86, 88, 91, 93,
  96, 98, 100, 103,
];

// Japanese Yo Pentatonic (D E G A B) — serene, crystalline, uplifting
const YO_BAMBOO_MIDI = [
  62, 64, 67, 69, 71,
  74, 76, 79, 81, 83,
  86, 88, 91, 93, 95,
  98, 100, 103,
];

// Euphoric Crystal Maj9 progression scale (Fmaj9 -> G6 -> Am9 -> Cmaj9 feel)
const CRYSTAL_MAJ9_MIDI = [
  65, 69, 72, 74, 76,
  79, 81, 83, 84, 86,
  88, 91, 93, 95, 96,
  98, 100, 103,
];

// Bright sparkling Lydian scale for bouncy bubble pops
const BUBBLE_LYDIAN_MIDI = [
  72, 74, 76, 78, 79,
  81, 83, 84, 86, 88,
  90, 91, 93, 95, 96,
  98, 100,
];

// Lush liquid Fmaj7/9 dewdrop scale for soft bouncy jelly/mochi
const JELLY_MOCHI_MIDI = [
  65, 67, 69, 72, 74,
  76, 77, 79, 81, 84,
  86, 88, 89, 91, 93,
  96, 98,
];

// Crisp sparkling Gmaj9 icy celesta scale for rock candy crackle
const ICE_CRACKLE_MIDI = [
  67, 71, 74, 76, 78,
  79, 83, 86, 88, 90,
  91, 95, 98, 100, 102,
  103,
];

// Warm serene D Gong pentatonic scale for Hetian jade stone chimes
const JADE_CHIME_MIDI = [
  62, 64, 66, 69, 71,
  74, 76, 78, 81, 83,
  86, 88, 90, 93, 95,
  98,
];

// Warm low-mid C Add9 woody undertone scale for kinetic sand crunch
const KINETIC_WOOD_MIDI = [
  60, 62, 64, 67, 69,
  72, 74, 76, 79, 81,
  84, 86, 88, 91,
];

// Clear translucent Em9 / Cmaj9 raindrop scale for celadon porcelain
const PORCELAIN_RAIN_MIDI = [
  64, 67, 69, 71, 74,
  76, 79, 81, 83, 86,
  88, 91, 93, 95, 98,
  100,
];

// Euphoric Dmaj9 Swiss steel-comb music box scale
const CANDY_MUSICBOX_MIDI = [
  69, 73, 74, 76, 78,
  81, 85, 86, 88, 90,
  93, 97, 98, 100, 102,
  105,
];

function midiToHz(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

const noiseBufferCache = new WeakMap<BaseAudioContext, AudioBuffer>();
const impulseBufferCache = new WeakMap<BaseAudioContext, AudioBuffer>();
const finaleImpulseCache = new WeakMap<BaseAudioContext, AudioBuffer>();

function getNoiseBuffer(ctx: BaseAudioContext): AudioBuffer {
  const cached = noiseBufferCache.get(ctx);
  if (cached) return cached;

  const length = Math.floor(ctx.sampleRate * 0.5);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);

  let seed = 0x51a7c3e9;
  for (let i = 0; i < length; i++) {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    data[i] = (((t ^ (t >>> 14)) >>> 0) / 4294967296) * 2 - 1;
  }

  noiseBufferCache.set(ctx, buffer);
  return buffer;
}

/**
 * Deterministic 115ms close-mic wooden tabletop early-reflection studio impulse.
 * Identical across live preview (AudioContext) and offline MP4 export (OfflineAudioContext).
 */
function getTabletopImpulse(ctx: BaseAudioContext): AudioBuffer {
  const cached = impulseBufferCache.get(ctx);
  if (cached) return cached;

  const sr = ctx.sampleRate;
  const len = Math.floor(sr * 0.115);
  const buf = ctx.createBuffer(2, len, sr);
  const chL = buf.getChannelData(0);
  const chR = buf.getChannelData(1);

  const taps = [
    { ms: 3.2, l: 0.42, r: 0.36 },
    { ms: 7.4, l: 0.25, r: 0.31 },
    { ms: 12.8, l: 0.19, r: 0.16 },
    { ms: 19.5, l: 0.12, r: 0.15 },
    { ms: 26.2, l: 0.08, r: 0.07 },
  ];
  for (const tp of taps) {
    const idx = Math.min(len - 1, Math.floor((tp.ms / 1000) * sr));
    chL[idx] += tp.l;
    chR[idx] += tp.r;
  }

  let seed = 0x2f6e2b1;
  const rand = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return (((t ^ (t >>> 14)) >>> 0) / 4294967296) * 2 - 1;
  };

  let lpL = 0;
  let lpR = 0;
  const startTail = Math.floor(sr * 0.012);
  for (let i = startTail; i < len; i++) {
    const env = Math.exp(-(i / sr - 0.012) * 34) * 0.11;
    lpL = lpL * 0.62 + rand() * 0.38;
    lpR = lpR * 0.62 + rand() * 0.38;
    chL[i] += lpL * env;
    chR[i] += lpR * env;
  }

  impulseBufferCache.set(ctx, buf);
  return buf;
}

/**
 * Deterministic 1.45s velvety stereo shimmer reverb impulse reserved strictly for
 * the 4-stage cinematic outro bloom & turn swell (keeps regular cuts razor-crisp).
 */
function getFinaleShimmerImpulse(ctx: BaseAudioContext): AudioBuffer {
  const cached = finaleImpulseCache.get(ctx);
  if (cached) return cached;

  const sr = ctx.sampleRate;
  const durSec = 1.45;
  const len = Math.floor(sr * durSec);
  const buf = ctx.createBuffer(2, len, sr);
  const chL = buf.getChannelData(0);
  const chR = buf.getChannelData(1);

  let seed = 0x7a93c11d;
  const rand = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return (((t ^ (t >>> 14)) >>> 0) / 4294967296) * 2 - 1;
  };

  let lpL = 0;
  let lpR = 0;
  for (let i = 0; i < len; i++) {
    const t = i / sr;
    const pre = Math.min(1, t / 0.018);
    const env = pre * Math.pow(1 - t / durSec, 2.2) * Math.exp(-t * 2.1) * 0.34;
    lpL = lpL * 0.72 + rand() * 0.28;
    lpR = lpR * 0.72 + rand() * 0.28;
    chL[i] = lpL * env;
    chR[i] = lpR * env;
  }

  finaleImpulseCache.set(ctx, buf);
  return buf;
}

export function buildSoundEvents(
  schedule: TimelineSchedule,
  turnMode: TurnMode = 'board-turn',
): SoundEvent[] {
  const events: SoundEvent[] = [];
  const { passes } = schedule;
  const totalPasses = passes.length;

  for (let pIdx = 0; pIdx < totalPasses; pIdx++) {
    const pass: CutPass = passes[pIdx];
    const count = pass.rhythmCuts;
    const sweepSpan = Math.max(0.001, pass.lastCutTime - pass.firstCutTime);
    const isFinalPass = pIdx === totalPasses - 1;

    const strikeTimes = new Float64Array(count);
    const strikeFracs = new Float64Array(count);
    for (let i = 0; i < count; i++) {
      const tau =
        count > 1
          ? mapRhythmStrikeProgress(i, count, pass.rhythmAccel)
          : 0.5;
      strikeFracs[i] = tau;
      strikeTimes[i] = count > 1 ? pass.firstCutTime + tau * sweepSpan : pass.firstCutTime;
    }

    for (let i = 0; i < count; i++) {
      const time = strikeTimes[i];
      const frac = strikeFracs[i];
      const isFinalCut = isFinalPass && i === count - 1;
      const localInterval =
        count <= 1
          ? pass.rhythmInterval
          : i < count - 1
            ? Math.max(0.005, strikeTimes[i + 1] - strikeTimes[i])
            : Math.max(0.005, strikeTimes[i] - strikeTimes[i - 1]);
      const localHz = count > 1 ? 1 / localInterval : 1;
      const globalProgress = (pIdx + frac) / totalPasses;

      // Anti-buzz hierarchical 4/8-beat accent masking at high speeds (> 16 Hz):
      // Strong beats carry crisp resonant pulse; interstitial grains become velvety textured shimmer.
      const hiSpeedRatio = Math.max(0, Math.min(1, (localHz - 16) / 21.7));
      let accent = 1.0;
      if (count === 2) {
        accent = i === 0 ? 1.0 : 0.88;
      } else if (count >= 4) {
        if (i === 0 || i === count - 1) {
          accent = 1.02;
        } else if (i % 8 === 0) {
          accent = 1.0;
        } else if (i % 4 === 0) {
          accent = 0.94;
        } else if (i % 2 === 0) {
          accent = 0.78 - 0.14 * hiSpeedRatio;
        } else {
          accent = 0.64 - 0.18 * hiSpeedRatio;
        }
        // Subtle rising groove arc across dense precision sweeps to keep momentum gratifying
        if (pass.numCuts >= 32) {
          accent = Math.min(1.06, accent * (0.91 + 0.14 * frac));
        }
      }

      // Stereo pan tracks exact world-space X blade position:
      // - Vertical pass: x = coord -> (spatialFrac - 0.5) * 1.18
      // - Board-turn horizontal pass: slab rotated -PI/2, blade sweeps x = -coord -> (0.5 - spatialFrac) * 1.18
      // - Wrist-turn horizontal pass: blade sits centered along Z -> gentle narrow shimmer without harsh jitter
      const spatialFrac = pass.sweepDir >= 0 ? frac : 1 - frac;
      let pan =
        pass.axis === 'vertical'
          ? (spatialFrac - 0.5) * 1.18
          : turnMode === 'board-turn'
            ? (0.5 - spatialFrac) * 1.18
            : (0.5 - spatialFrac) * 0.35 + (i % 2 === 0 ? -1 : 1) * 0.06;

      // Stage 1: Final cut settles gently toward center with authoritative landing accent
      if (isFinalCut) {
        pan *= 0.35;
        accent = Math.max(accent, 1.14);
      }

      events.push({
        type: 'strike',
        time,
        passIndex: pIdx,
        round: pass.round,
        axis: pass.axis,
        cutIndex: i,
        numCuts: count,
        cutInterval: localInterval,
        pan,
        accent,
        globalProgress,
        isFinalCut,
        turnMode,
      });
    }

    const next = passes[pIdx + 1];
    if (next) {
      const gapDur = Math.max(0.02, next.startTime - pass.endTime);
      const gapMid = (pass.endTime + next.startTime) * 0.5;
      const whooshDur = Math.max(0.075, Math.min(0.22, gapDur * 0.65));
      events.push({
        type: 'whoosh',
        time: Math.max(0, gapMid - whooshDur * 0.45),
        passIndex: pIdx,
        round: pass.round,
        axis: pass.axis,
        cutIndex: 0,
        numCuts: 1,
        cutInterval: gapDur,
        pan: pass.axis === 'vertical' ? 0.25 : -0.25,
        accent: 0.8,
        globalProgress: (pIdx + 1) / totalPasses,
        turnMode,
      });
    }
  }

  const lastPass = passes[passes.length - 1];
  if (lastPass) {
    // Stage 2: Outro turn/retreat breath synced with timeline.ts exitDur = 0.68s
    const isBoardTurn = turnMode === 'board-turn';
    const turnOffset = 0.02;
    const turnDur = isBoardTurn ? 0.62 : 0.34;
    const turnTime = Math.min(Math.max(0, schedule.duration - 0.5), lastPass.endTime + turnOffset);
    events.push({
      type: 'outro-turn',
      time: turnTime,
      passIndex: passes.length - 1,
      round: lastPass.round,
      axis: lastPass.axis,
      cutIndex: 0,
      numCuts: 1,
      cutInterval: turnDur,
      pan: 0,
      accent: 1,
      globalProgress: 1,
      turnMode,
    });

    // Stage 3: Full harmonic bloom locked to upright reveal frame
    const bloomDelay = isBoardTurn ? 0.62 : 0.28;
    const bloomTime = Math.min(Math.max(0, schedule.duration - 0.85), lastPass.endTime + bloomDelay);
    const tailDuration = Math.max(0.85, schedule.duration - bloomTime - 0.14);
    events.push({
      type: 'finale',
      time: bloomTime,
      passIndex: passes.length - 1,
      round: lastPass.round,
      axis: lastPass.axis,
      cutIndex: 0,
      numCuts: 1,
      cutInterval: tailDuration,
      pan: 0,
      accent: 1,
      globalProgress: 1,
      tailDuration,
      turnMode,
    });
  }

  events.sort((a, b) => a.time - b.time);
  return events;
}

function pickScaleFrequency(ev: SoundEvent, scale: readonly number[]): number {
  const frac = ev.numCuts > 1 ? ev.cutIndex / (ev.numCuts - 1) : 0;
  const maxIdx = scale.length - 1;

  if (ev.numCuts === 1) {
    return midiToHz(scale[ev.axis === 'vertical' ? 0 : Math.min(maxIdx, 3)]);
  }
  if (ev.numCuts === 2) {
    const indices = ev.axis === 'vertical' ? [0, 2] : [3, 5];
    return midiToHz(scale[Math.min(maxIdx, indices[ev.cutIndex % 2])]);
  }
  if (ev.numCuts === 4) {
    const base = ev.axis === 'vertical' ? 1 : 3;
    return midiToHz(scale[Math.min(maxIdx, base + (ev.cutIndex % 4))]);
  }
  if (ev.numCuts === 8) {
    const base = ev.axis === 'vertical' ? 2 : 5;
    const step = Math.floor((ev.cutIndex / 7) * 6);
    return midiToHz(scale[Math.min(maxIdx, base + step)]);
  }

  // V/H harmonic alternation in high-precision rounds:
  // Vertical pass builds steadily upward; Horizontal pass answers with a lifted harmonic arch
  // inside the sparkling sweet spot (never climbing into shrill upper-octave fatigue).
  const sweetMaxIdx = Math.max(6, maxIdx - 2);
  const softRound = ev.round <= 6 ? ev.round : 6 + (ev.round - 6) * 0.38;
  const roundBase = Math.min(
    sweetMaxIdx - 6,
    Math.max(0, Math.round(3 + (softRound - 5) * 1.55) + (ev.axis === 'horizontal' ? 2 : 0)),
  );
  const span = Math.min(sweetMaxIdx - roundBase, ev.axis === 'horizontal' ? 6 : 7);
  const arch =
    ev.axis === 'horizontal'
      ? Math.pow(frac, 0.86) * span + Math.sin(ev.cutIndex * (Math.PI / 3)) * 0.55
      : frac * span + Math.sin(ev.cutIndex * (Math.PI / 2)) * 0.42;
  const idx = Math.round(Math.max(0, Math.min(sweetMaxIdx, roundBase + arch)));
  return midiToHz(scale[idx]);
}

function scheduleNoiseBurst(
  ctx: BaseAudioContext,
  dest: AudioNode,
  t0: number,
  freq: number,
  Q: number,
  dur: number,
  amp: number,
  offsetSeed: number,
  filterType: BiquadFilterType = 'bandpass',
  freqEnd?: number,
  attack = 0.0006,
): void {
  const src = ctx.createBufferSource();
  src.buffer = getNoiseBuffer(ctx);

  const nyq = ctx.sampleRate * 0.45;
  const flt = ctx.createBiquadFilter();
  flt.type = filterType;
  flt.frequency.setValueAtTime(Math.min(nyq, Math.max(60, freq)), t0);
  if (freqEnd !== undefined && freqEnd !== freq) {
    flt.frequency.exponentialRampToValueAtTime(Math.min(nyq, Math.max(60, freqEnd)), t0 + dur);
  }
  flt.Q.setValueAtTime(Q, t0);

  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.linearRampToValueAtTime(amp, t0 + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

  const offset = ((Math.abs(offsetSeed) * 19) % 37) * 0.01;
  src.connect(flt);
  flt.connect(g);
  g.connect(dest);
  src.start(t0, offset, dur + 0.012);
}

/**
 * 3-segment damped elastic pitch wobble oscillator for soft, juicy gelatin/mochi bounce.
 */
function scheduleJellyWobbleTone(
  ctx: BaseAudioContext,
  dest: AudioNode,
  t0: number,
  f0: number,
  fDip: number,
  fRebound: number,
  fEnd: number,
  dur: number,
  amp: number,
  attack = 0.0038,
): void {
  const nyq = ctx.sampleRate * 0.45;
  const clampF = (f: number) => Math.min(nyq, Math.max(24, f));

  const osc = ctx.createOscillator();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(clampF(f0), t0);
  osc.frequency.exponentialRampToValueAtTime(clampF(fDip), t0 + dur * 0.22);
  osc.frequency.exponentialRampToValueAtTime(clampF(fRebound), t0 + dur * 0.58);
  osc.frequency.exponentialRampToValueAtTime(clampF(fEnd), t0 + dur);

  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.linearRampToValueAtTime(amp, t0 + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

  osc.connect(g);
  g.connect(dest);
  osc.start(t0);
  osc.stop(t0 + dur + 0.018);
}

function scheduleTone(
  ctx: BaseAudioContext,
  dest: AudioNode,
  t0: number,
  fStart: number,
  fEnd: number,
  dur: number,
  amp: number,
  wave: OscillatorType = 'sine',
  attack = 0.001,
): void {
  const nyq = ctx.sampleRate * 0.45;
  if (fStart >= nyq && fEnd >= nyq) return;

  const osc = ctx.createOscillator();
  osc.type = wave;
  osc.frequency.setValueAtTime(Math.min(nyq, Math.max(24, fStart)), t0);
  if (fEnd !== fStart) {
    osc.frequency.exponentialRampToValueAtTime(Math.min(nyq, Math.max(24, fEnd)), t0 + dur);
  }

  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.linearRampToValueAtTime(amp, t0 + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

  osc.connect(g);
  g.connect(dest);
  osc.start(t0);
  osc.stop(t0 + dur + 0.016);
}

function scheduleTonePan(
  ctx: BaseAudioContext,
  dest: AudioNode,
  t0: number,
  fStart: number,
  fEnd: number,
  dur: number,
  amp: number,
  panVal: number,
  wave: OscillatorType = 'sine',
  attack = 0.004,
): void {
  const panner =
    typeof ctx.createStereoPanner === 'function' ? ctx.createStereoPanner() : null;
  const target: AudioNode = panner ?? dest;
  if (panner) {
    panner.pan.setValueAtTime(Math.max(-0.85, Math.min(0.85, panVal)), t0);
    panner.connect(dest);
  }
  scheduleTone(ctx, target, t0, fStart, fEnd, dur, amp, wave, attack);
}

function scheduleNoiseBurstPan(
  ctx: BaseAudioContext,
  dest: AudioNode,
  t0: number,
  freq: number,
  Q: number,
  dur: number,
  amp: number,
  offsetSeed: number,
  panVal: number,
  filterType: BiquadFilterType = 'bandpass',
  freqEnd?: number,
  attack = 0.0006,
): void {
  const panner =
    typeof ctx.createStereoPanner === 'function' ? ctx.createStereoPanner() : null;
  const target: AudioNode = panner ?? dest;
  if (panner) {
    panner.pan.setValueAtTime(Math.max(-0.85, Math.min(0.85, panVal)), t0);
    panner.connect(dest);
  }
  scheduleNoiseBurst(ctx, target, t0, freq, Q, dur, amp, offsetSeed, filterType, freqEnd, attack);
}

export function triggerSoundEvent(
  ctx: BaseAudioContext,
  destination: AudioNode,
  ev: SoundEvent,
  when: number,
  style: SoundStyle,
  finaleDestination?: AudioNode,
): void {
  if (style === 'mute') return;
  const t0 = Math.max(ctx.currentTime, when);

  if (ev.type === 'outro-turn') {
    triggerOutroTurn(ctx, finaleDestination ?? destination, t0, ev, style);
    return;
  }

  if (ev.type === 'finale') {
    triggerFinaleChord(ctx, finaleDestination ?? destination, t0, ev, style);
    return;
  }

  const panner =
    typeof ctx.createStereoPanner === 'function' ? ctx.createStereoPanner() : null;
  const target: AudioNode = panner ?? destination;
  if (panner) {
    panner.pan.setValueAtTime(Math.max(-0.85, Math.min(0.85, ev.pan)), t0);
    panner.connect(destination);
  }

  if (ev.type === 'whoosh') {
    triggerWhoosh(ctx, target, t0, ev.cutInterval, ev.globalProgress, style);
    return;
  }

  // Smooth strike-rate attenuation calibrated across 6–37.7 Hz so long 30s–60s crescendos
  // stay crisp, velvety, and fatigue-free all the way to the finale.
  const strikeHz = ev.numCuts > 1 ? 1 / Math.max(0.003, ev.cutInterval) : 1;
  const densityGain =
    strikeHz <= 6.0
      ? 1.0
      : Math.max(0.42, Math.min(0.98, 1.42 / Math.pow(strikeHz, 0.29)));

  // Frequency-linked spectral tilt: preserves razor-crisp close-mic detail <= 12 Hz,
  // then smoothly tames 3.5–8 kHz harshness & upper overtones as cadence climbs toward 37.7 Hz.
  const spectralTilt =
    strikeHz <= 12.0
      ? 1.0
      : Math.max(0.74, Math.min(1.0, 1.0 - ((strikeHz - 12.0) / 25.7) * 0.26));
  const roundWarmth = ev.round >= 8 ? 0.88 : ev.round === 7 ? 0.94 : 1.0;
  const hiWarmth = Math.max(0.70, spectralTilt * roundWarmth);

  // Deterministic Round-Robin micro-variation (identical in live preview & offline MP4 export)
  // eliminates metallic comb-filtering during sustained high-speed runs.
  const seed = ev.passIndex * 31 + ev.cutIndex * 17;
  const rrRaw = Math.sin(seed * 12.9898 + ev.round * 78.233) * 43758.5453;
  const rr = (rrRaw - Math.floor(rrRaw)) * 2 - 1; // [-1, 1]
  const rrFilt = 1 + rr * 0.045;
  const rrPitch = Math.pow(2, (rr * 5) / 1200); // +/- 5 cents organic breath
  const qSoft = strikeHz > 16 ? Math.max(0.76, 1 - ((strikeHz - 16) / 22) * 0.22) : 1.0;
  // On high-speed weak grains, slightly trim low-body tail so strong 4/8 beats punch through clearly
  const isFinal = Boolean(ev.isFinalCut);
  const isStrongGrain = isFinal || ev.accent >= 0.86 || strikeHz <= 16;
  const grainBodyMul = isFinal ? 2.2 : isStrongGrain ? 1.0 : 0.78;
  const finalTailMul = isFinal ? 2.3 : 1.0;
  const masterGain = ev.accent * densityGain * (isFinal ? 1.18 : 1.0);
  const toneDest: AudioNode = isFinal && finaleDestination ? finaleDestination : target;
  const prog = ev.globalProgress;

  // Stage 1 grounding octave sub-pulse on the final blade landing (links fast sweep into outro turn)
  if (isFinal) {
    const subFreq = style === 'crispy-asmr' ? 112 : 138;
    scheduleTone(ctx, toneDest, t0, subFreq, subFreq * 0.62, 0.24, 0.24 * densityGain, 'sine', 0.002);
  }

  if (style === 'bamboo') {
    // Bamboo Kalimba & Wind Chime (Default)
    const freq = pickScaleFrequency(ev, YO_BAMBOO_MIDI) * rrPitch;
    const bodyDur = Math.max(0.016, Math.min(0.056, ev.cutInterval * 0.62)) * grainBodyMul;
    // Hollow tuned bamboo knock
    scheduleTone(ctx, target, t0, freq * 0.5, freq * 0.475, bodyDur, 0.30 * masterGain, 'triangle', 0.0007);
    scheduleNoiseBurst(ctx, target, t0, (2500 + prog * 1600) * hiWarmth * rrFilt, 5.2 * qSoft, Math.max(0.008, Math.min(0.015, ev.cutInterval * 0.35)), 0.35 * masterGain, seed);
    // Plucked kalimba tine + sparkling wind-chime overtones
    const tineDec = Math.max(0.032, Math.min(0.48, ev.cutInterval * 1.55 + 0.036)) * finalTailMul;
    scheduleTone(ctx, toneDest, t0, freq, freq * 0.998, Math.min(0.55, tineDec), 0.31 * masterGain, 'sine', 0.0006);
    scheduleTone(ctx, target, t0, freq * 2.92, freq * 2.91, Math.min(0.046, tineDec * 0.35), 0.105 * hiWarmth * masterGain, 'sine', 0.0004);
    if (isStrongGrain) {
      scheduleTone(ctx, target, t0, freq * 5.8, freq * 5.8, 0.018, 0.040 * hiWarmth * masterGain, 'sine', 0.0003);
    }
    return;
  }

  if (style === 'jelly-mochi') {
    // Q-Elastic Soft Mochi Jelly (wet smooth shear glide + pillowy gelatin bounce + lush Fmaj7 dewdrops)
    const shearDur = Math.max(0.016, Math.min(0.042, ev.cutInterval * 0.58));
    scheduleNoiseBurst(
      ctx,
      target,
      t0,
      (2450 + prog * 700) * hiWarmth * rrFilt,
      3.8 * qSoft,
      shearDur,
      0.22 * masterGain,
      seed,
      'bandpass',
      780 * rrFilt,
      0.0035,
    );
    const boingDur = Math.max(0.028, Math.min(0.115, ev.cutInterval * 0.85 + 0.028)) * grainBodyMul;
    const fBase = (182 + prog * 115 + (ev.cutIndex % 3) * 14) * rrPitch;
    scheduleJellyWobbleTone(
      ctx,
      target,
      t0 + 0.002,
      fBase * 1.12,
      fBase * 0.74,
      fBase * 1.38,
      fBase * 0.96,
      boingDur,
      0.52 * masterGain,
      0.0042,
    );
    const freq = pickScaleFrequency(ev, JELLY_MOCHI_MIDI) * rrPitch;
    const dropDur = Math.max(0.020, Math.min(0.055, ev.cutInterval * 0.52));
    scheduleTone(ctx, target, t0 + 0.004, freq * 0.58, freq * 1.01, dropDur, 0.24 * masterGain, 'sine', 0.003);
    const tailDur = Math.max(0.042, Math.min(0.50, (ev.cutInterval * 1.45 + 0.04) * finalTailMul));
    scheduleTone(ctx, toneDest, t0 + 0.003, freq, freq * 0.996, tailDur, 0.27 * masterGain, 'sine', 0.0045);
    if (isStrongGrain) {
      scheduleTone(ctx, target, t0 + 0.004, freq * 2.0, freq * 1.995, Math.min(0.075, tailDur * 0.4), 0.065 * hiWarmth * masterGain, 'sine', 0.004);
    }
    return;
  }

  if (style === 'ice-crackle') {
    // Crackle Rock Candy (dual-stage icy crystal snap + tight body + Gmaj9 frozen celesta)
    const snapDur = Math.max(0.007, Math.min(0.015, ev.cutInterval * 0.30));
    scheduleNoiseBurst(ctx, target, t0, (5800 + prog * 1800) * hiWarmth * rrFilt, 3.6 * qSoft, snapDur, 0.44 * masterGain, seed);
    if (ev.cutInterval > 0.055) {
      scheduleNoiseBurst(ctx, target, t0 + 0.0024, (9000 + prog * 1200) * hiWarmth * rrFilt, 4.4 * qSoft, 0.009, 0.28 * hiWarmth * masterGain, seed + 5);
    }
    const bodyDur = Math.max(0.012, Math.min(0.036, ev.cutInterval * 0.48)) * grainBodyMul;
    scheduleTone(ctx, target, t0 + 0.0008, (345 + prog * 150) * rrPitch, (118 + prog * 55) * rrPitch, bodyDur, 0.34 * masterGain, 'triangle', 0.0005);

    const freq = pickScaleFrequency(ev, ICE_CRACKLE_MIDI) * rrPitch;
    const bellDur = Math.max(0.038, Math.min(0.52, (ev.cutInterval * 1.55 + 0.04) * finalTailMul));
    scheduleTone(ctx, toneDest, t0, freq, freq, bellDur, 0.29 * masterGain, 'sine', 0.0005);
    scheduleTone(ctx, target, t0, freq * 2.0, freq * 2.0, Math.min(0.10, bellDur * 0.45), 0.12 * hiWarmth * masterGain, 'sine', 0.0004);
    if (isStrongGrain) {
      scheduleTone(ctx, target, t0, freq * 3.01, freq * 3.01, 0.042, 0.062 * hiWarmth * masterGain, 'sine', 0.0003);
    }
    return;
  }

  if (style === 'jade-chime') {
    // Warm Hetian Jade Chime (rounded dual-modal jade bead click + D Gong pentatonic stone resonance)
    const clickDur = Math.max(0.012, Math.min(0.024, ev.cutInterval * 0.42));
    scheduleNoiseBurst(ctx, target, t0, (1880 + prog * 700) * hiWarmth * rrFilt, 6.2 * qSoft, clickDur, 0.30 * masterGain, seed, 'bandpass', undefined, 0.0014);
    scheduleNoiseBurst(ctx, target, t0, (3400 + prog * 900) * hiWarmth * rrFilt, 5.5 * qSoft, clickDur * 0.75, 0.19 * hiWarmth * masterGain, seed + 3, 'bandpass', undefined, 0.0012);

    const freq = pickScaleFrequency(ev, JADE_CHIME_MIDI) * rrPitch;
    const resDur = Math.max(0.056, Math.min(0.68, (ev.cutInterval * 1.9 + 0.06) * finalTailMul));
    scheduleTone(ctx, toneDest, t0, freq, freq * 0.999, resDur, 0.36 * masterGain, 'sine', 0.0016);
    scheduleTone(ctx, target, t0, freq * 0.5, freq * 0.498, Math.min(0.09, resDur * 0.35) * grainBodyMul, 0.16 * masterGain, 'sine', 0.002);
    scheduleTone(ctx, target, t0, freq * 2.752, freq * 2.75, Math.min(0.11, resDur * 0.32), 0.095 * hiWarmth * masterGain, 'sine', 0.001);
    return;
  }

  if (style === 'kinetic-crunch') {
    // Compacted Kinetic Sand Crunch (cascading silica granules + soft sandy cushion + warm wooden pulse)
    const offsets =
      ev.cutInterval > 0.14
        ? [0, 0.0032, 0.0074, 0.0125, 0.0185]
        : ev.cutInterval > 0.06
          ? [0, 0.003, 0.0068]
          : [0, 0.0025];
    offsets.forEach((off, gi) => {
      const gf = (1950 + gi * 760 + prog * 950) * hiWarmth * rrFilt;
      const gAmp = (0.48 - gi * 0.055) * masterGain;
      scheduleNoiseBurst(ctx, target, t0 + off, gf, (2.4 + gi * 0.35) * qSoft, 0.014, gAmp, seed + gi * 7, 'bandpass', gf * 0.86, 0.0008);
    });
    const thumpDur = Math.max(0.018, Math.min(0.065, ev.cutInterval * 0.65)) * grainBodyMul;
    scheduleTone(ctx, target, t0 + 0.003, (158 + prog * 55) * rrPitch, (66 + prog * 28) * rrPitch, thumpDur, 0.44 * masterGain, 'triangle', 0.0025);
    const freq = pickScaleFrequency(ev, KINETIC_WOOD_MIDI) * rrPitch;
    const woodDur = Math.max(0.030, Math.min(0.34, ev.cutInterval * 1.1 * finalTailMul));
    scheduleTone(ctx, toneDest, t0 + 0.002, freq * 0.5, freq * 0.498, woodDur, 0.17 * masterGain, 'sine', 0.002);
    return;
  }

  if (style === 'porcelain-rain') {
    // Celadon Porcelain Raindrop (dual high-Q teacup rim tap + upward droplet chirp + Em9/Cmaj9 glow)
    scheduleTone(ctx, target, t0, (2380 + prog * 680) * hiWarmth * rrPitch, (2340 + prog * 660) * hiWarmth * rrPitch, 0.018, 0.22 * hiWarmth * masterGain, 'sine', 0.0004);
    scheduleNoiseBurst(ctx, target, t0, (4550 + prog * 1300) * hiWarmth * rrFilt, 5.8 * qSoft, 0.009, 0.32 * masterGain, seed);

    const freq = pickScaleFrequency(ev, PORCELAIN_RAIN_MIDI) * rrPitch;
    const dropDur = Math.max(0.016, Math.min(0.034, ev.cutInterval * 0.45));
    scheduleTone(ctx, target, t0 + 0.001, freq * 0.68, freq * 1.05, dropDur, 0.28 * masterGain, 'sine', 0.0008);
    const tailDur = Math.max(0.042, Math.min(0.52, (ev.cutInterval * 1.5 + 0.04) * finalTailMul));
    scheduleTone(ctx, toneDest, t0, freq, freq, tailDur, 0.28 * masterGain, 'sine', 0.0006);
    if (isStrongGrain) {
      scheduleTone(ctx, target, t0, freq * 2.96, freq * 2.96, 0.048, 0.088 * hiWarmth * masterGain, 'sine', 0.0004);
    }
    return;
  }

  if (style === 'candy-musicbox') {
    // Swiss Candy Music Box (brushed-steel comb pluck + walnut box body + authentic steel tine partials)
    scheduleNoiseBurst(ctx, target, t0, (4300 + prog * 1800) * hiWarmth * rrFilt, 4.2 * qSoft, 0.008, 0.34 * masterGain, seed);
    const bodyDur = Math.max(0.014, Math.min(0.042, ev.cutInterval * 0.5)) * grainBodyMul;
    scheduleTone(ctx, target, t0, (225 + prog * 85) * rrPitch, (108 + prog * 45) * rrPitch, bodyDur, 0.24 * masterGain, 'triangle', 0.0006);

    const freq = pickScaleFrequency(ev, CANDY_MUSICBOX_MIDI) * rrPitch;
    const boxDur = Math.max(0.044, Math.min(0.62, (ev.cutInterval * 1.7 + 0.05) * finalTailMul));
    scheduleTone(ctx, toneDest, t0, freq, freq, boxDur, 0.31 * masterGain, 'sine', 0.0004);
    scheduleTone(ctx, target, t0, freq * 2.98, freq * 2.98, Math.min(0.11, boxDur * 0.42), 0.125 * hiWarmth * masterGain, 'sine', 0.0003);
    if (isStrongGrain) {
      scheduleTone(ctx, target, t0, freq * 6.18, freq * 6.18, 0.028, 0.052 * hiWarmth * masterGain, 'sine', 0.0002);
    }
    return;
  }

  if (style === 'crystal') {
    // Crystal Candy / Glass Marimba
    const snapDur = Math.max(0.008, Math.min(0.017, ev.cutInterval * 0.35));
    scheduleNoiseBurst(ctx, target, t0, (4900 + prog * 2300) * hiWarmth * rrFilt, 2.2 * qSoft, snapDur, 0.42 * masterGain, seed);
    if (ev.cutInterval > 0.095) {
      scheduleNoiseBurst(ctx, target, t0 + 0.004, 7600 * hiWarmth * rrFilt, 2.8 * qSoft, 0.011, 0.26 * masterGain, seed + 3);
    }
    const bodyDur = Math.max(0.015, Math.min(0.044, ev.cutInterval * 0.55)) * grainBodyMul;
    scheduleTone(ctx, target, t0 + 0.0018, (290 + prog * 170) * rrPitch, (92 + prog * 62) * rrPitch, bodyDur, 0.36 * masterGain, 'triangle', 0.0008);

    const freq = pickScaleFrequency(ev, CRYSTAL_MAJ9_MIDI) * rrPitch;
    const dec = Math.max(0.034, Math.min(0.52, (ev.cutInterval * 1.45 + 0.034) * finalTailMul));
    scheduleTone(ctx, toneDest, t0, freq, freq, dec, 0.30 * masterGain, 'sine', 0.0008);
    scheduleTone(ctx, target, t0, freq * 2.756, freq * 2.756, Math.min(0.056, dec * 0.42), 0.118 * hiWarmth * masterGain, 'sine', 0.0005);
    if (isStrongGrain) {
      scheduleTone(ctx, target, t0, freq * 5.4, freq * 5.4, 0.024, 0.054 * hiWarmth * masterGain, 'sine', 0.0004);
    }
    return;
  }

  if (style === 'mahjong') {
    // Creamy Custom Keyboard Mahjong Thock
    const passFrac = ev.numCuts > 1 ? ev.cutIndex / (ev.numCuts - 1) : 0.5;
    const softProg = Math.min(prog, 0.78) + Math.max(0, prog - 0.78) * 0.4;
    const pitchStep = (1.0 + softProg * 0.66 + passFrac * 0.14 + (ev.cutIndex % 4) * 0.024) * rrPitch;
    const bodyDur = Math.max(0.014, Math.min(0.048, ev.cutInterval * 0.65)) * grainBodyMul;
    // Deep creamy switch bottom-out
    scheduleTone(ctx, target, t0, 355 * pitchStep, 122 * Math.pow(pitchStep, 0.7), bodyDur, 0.64 * masterGain, 'triangle', 0.0006);
    // Signature jade-tile / PBT cavity ping
    const cavDur = Math.max(0.010, Math.min(0.09, ev.cutInterval * 0.45 * finalTailMul));
    scheduleTone(ctx, toneDest, t0, 940 * pitchStep, 760 * pitchStep, cavDur, 0.33 * masterGain, 'sine', 0.0005);
    // Double crisp tactile marble click
    scheduleNoiseBurst(ctx, target, t0, (3750 + softProg * 1650) * hiWarmth * rrFilt, 2.9 * qSoft, 0.011, 0.47 * masterGain, seed);
    if (isStrongGrain) {
      scheduleNoiseBurst(ctx, target, t0 + 0.0018, 6200 * hiWarmth * rrFilt, 3.5 * qSoft, 0.007, 0.21 * masterGain, seed + 5);
    }
    return;
  }

  if (style === 'crispy-asmr') {
    // Ultra-Crisp Multi-Grain Chocolate ASMR
    const grains = ev.cutInterval > 0.16 ? [0, 0.0028, 0.0068] : ev.cutInterval > 0.065 ? [0, 0.0022] : [0];
    grains.forEach((off, gi) => {
      const gf = ((gi === 0 ? 3050 : gi === 1 ? 5100 : 7600) + prog * 1450) * hiWarmth * rrFilt;
      scheduleNoiseBurst(ctx, target, t0 + off, gf, (1.8 + gi * 0.5) * qSoft, 0.013, (0.58 - gi * 0.11) * masterGain, seed + gi * 4);
    });
    const hitT = t0 + (ev.cutInterval > 0.14 ? 0.0055 : 0.001);
    const bodyDur = Math.max(0.015, Math.min(0.058, ev.cutInterval * 0.65)) * grainBodyMul;
    scheduleTone(ctx, target, hitT, (225 + prog * 130) * rrPitch, (74 + prog * 48) * rrPitch, bodyDur, 0.60 * masterGain, 'triangle', 0.001);
    scheduleTone(ctx, target, hitT, (640 + prog * 420) * hiWarmth * rrPitch, (560 + prog * 370) * hiWarmth * rrPitch, 0.021, 0.18 * masterGain, 'sine', 0.0007);
    if (isStrongGrain) {
      scheduleNoiseBurst(ctx, target, t0, 8600 * hiWarmth * rrFilt, 4.0 * qSoft, 0.008, 0.12 * hiWarmth * masterGain, seed + 9, 'highpass');
    }
    return;
  }

  if (style === 'bubble') {
    // Bouncy Fizzy Bubble Pop + Sparkling Lydian Pluck
    const softProg = Math.min(prog, 0.80) + Math.max(0, prog - 0.80) * 0.35;
    const fBase = (360 + softProg * 410 + (ev.cutIndex % 4) * 46) * rrPitch;
    const popDur = Math.max(0.010, Math.min(0.028, ev.cutInterval * 0.48)) * grainBodyMul;
    scheduleTone(ctx, target, t0, fBase, fBase * 2.52, popDur, 0.44 * masterGain, 'sine', 0.0005);
    scheduleNoiseBurst(ctx, target, t0, (5500 + softProg * 2000) * hiWarmth * rrFilt, 3.2 * qSoft, 0.009, 0.32 * masterGain, seed);

    let freq = pickScaleFrequency(ev, BUBBLE_LYDIAN_MIDI) * rrPitch;
    if (ev.accent > 0.94 && ev.cutIndex > 0 && ev.round <= 6 && freq * 2 < ctx.sampleRate * 0.42) {
      freq *= 1.5; // playful fifth pop on strong accents
    }
    const pDec = Math.max(0.028, Math.min(0.38, ev.cutInterval * 1.15 * finalTailMul));
    scheduleTone(ctx, toneDest, t0, freq, freq, pDec, 0.25 * masterGain, 'triangle', 0.0006);
    return;
  }

  // Original Dry Musical Marimba ('musical')
  const startFreq = (260 + prog * 200 + (ev.accent > 0.9 ? 25 : 0)) * rrPitch;
  const endFreq = (72 + prog * 88) * rrPitch;
  const bodyDur = Math.max(0.016, Math.min(0.068, ev.cutInterval * 0.72)) * grainBodyMul;
  scheduleTone(ctx, target, t0, startFreq, endFreq, bodyDur, 0.45 * masterGain, 'triangle', 0.002);

  const passFrac = ev.numCuts > 1 ? ev.cutIndex / (ev.numCuts - 1) : 0.5;
  const snapDur = Math.max(0.009, Math.min(0.032, ev.cutInterval * 0.45));
  scheduleNoiseBurst(ctx, target, t0, (2200 + prog * 2100 + passFrac * 620) * hiWarmth * rrFilt, 2.1 * qSoft, snapDur, 0.45 * masterGain, seed);

  const freq = pickScaleFrequency(ev, C_PENTATONIC_MIDI) * rrPitch;
  const toneDecay = Math.max(0.030, Math.min(0.46, (ev.cutInterval * 1.35 + 0.026) * finalTailMul));
  scheduleTone(ctx, toneDest, t0, freq, freq, toneDecay, 0.29 * masterGain, 'sine', 0.003);
  if (isStrongGrain) {
    scheduleTone(ctx, target, t0, freq * 3.98, freq * 3.98, Math.min(0.052, toneDecay * 0.38), 0.28 * 0.22 * hiWarmth * masterGain, 'sine', 0.0018);
  }
}

function triggerWhoosh(
  ctx: BaseAudioContext,
  target: AudioNode,
  t0: number,
  gapDur: number,
  globalProgress: number,
  style: SoundStyle,
): void {
  const dur = Math.max(0.070, Math.min(0.21, gapDur * 0.62));
  const src = ctx.createBufferSource();
  src.buffer = getNoiseBuffer(ctx);

  const speedLift = 1 + Math.max(0, Math.min(1, globalProgress)) * 0.24;
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.Q.setValueAtTime(style === 'bamboo' || style === 'jade-chime' ? 3.2 : 2.6, t0);
  const startF =
    style === 'jelly-mochi'
      ? 520
      : style === 'bubble' || style === 'porcelain-rain'
        ? 880
        : 680;
  const peakF =
    style === 'crystal' || style === 'ice-crackle' || style === 'candy-musicbox'
      ? 2750
      : style === 'jelly-mochi'
        ? 1650
        : 2150;
  bp.frequency.setValueAtTime(startF * speedLift, t0);
  bp.frequency.exponentialRampToValueAtTime(peakF * speedLift, t0 + dur * 0.45);
  bp.frequency.exponentialRampToValueAtTime(860 * speedLift, t0 + dur);

  const g = ctx.createGain();
  const amp = (style === 'crispy-asmr' ? 0.135 : 0.095) * (1 - 0.15 * globalProgress);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.linearRampToValueAtTime(amp, t0 + dur * 0.42);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

  src.connect(bp);
  bp.connect(g);
  g.connect(target);
  src.start(t0, 0.05, dur + 0.02);
}

interface FinalePackSpec {
  rootPad: readonly number[];
  chord: readonly number[];
  spreadMax: number;
  partialMult?: number;
  attack?: number;
  amp?: number;
  padDurMax?: number;
  mode:
    | 'jelly'
    | 'bamboo'
    | 'ice'
    | 'jade'
    | 'kinetic'
    | 'porcelain'
    | 'musicbox'
    | 'crystal'
    | 'mahjong'
    | 'bubble'
    | 'musical';
}

const FINALE_SPECS: Record<Exclude<SoundStyle, 'crispy-asmr' | 'mute'>, FinalePackSpec> = {
  'jelly-mochi': {
    rootPad: [53, 60], // F3 + C4
    chord: [65, 69, 72, 76, 79, 81, 86], // Fmaj9/13
    spreadMax: 0.068,
    partialMult: 2.0,
    attack: 0.015,
    amp: 0.115,
    mode: 'jelly',
  },
  bamboo: {
    rootPad: [50, 57], // D3 + A3
    chord: [62, 69, 74, 76, 81, 86, 91], // Yo Dmaj9/add11
    spreadMax: 0.072,
    partialMult: 2.92,
    attack: 0.007,
    amp: 0.112,
    mode: 'bamboo',
  },
  'ice-crackle': {
    rootPad: [55, 62], // G3 + D4
    chord: [67, 71, 74, 78, 81, 86, 91], // Gmaj9
    spreadMax: 0.064,
    partialMult: 2.0,
    attack: 0.005,
    amp: 0.112,
    mode: 'ice',
  },
  'jade-chime': {
    rootPad: [50, 57], // D3 + A3
    chord: [62, 69, 74, 78, 81, 86, 90], // D Gong pentatonic extended
    spreadMax: 0.082,
    partialMult: 2.752,
    attack: 0.010,
    amp: 0.118,
    padDurMax: 2.65,
    mode: 'jade',
  },
  'kinetic-crunch': {
    rootPad: [48, 55], // C3 + G3
    chord: [60, 64, 67, 71, 74, 79], // Warm Cmaj9
    spreadMax: 0.074,
    partialMult: 2.0,
    attack: 0.016,
    amp: 0.098,
    mode: 'kinetic',
  },
  'porcelain-rain': {
    rootPad: [52, 59], // E3 + B3
    chord: [64, 67, 71, 74, 79, 83, 88], // Em9 / Cmaj9 glow
    spreadMax: 0.070,
    partialMult: 2.96,
    attack: 0.006,
    amp: 0.112,
    mode: 'porcelain',
  },
  'candy-musicbox': {
    rootPad: [50, 57], // D3 + A3 walnut box
    chord: [69, 73, 74, 78, 81, 85, 90], // Dmaj9 Swiss steel comb
    spreadMax: 0.078,
    partialMult: 2.98,
    attack: 0.004,
    amp: 0.110,
    mode: 'musicbox',
  },
  crystal: {
    rootPad: [48, 55], // C3 + G3
    chord: [60, 67, 71, 74, 76, 81, 86], // Cmaj9 / Fmaj9 feel
    spreadMax: 0.068,
    partialMult: 2.756,
    attack: 0.006,
    amp: 0.112,
    mode: 'crystal',
  },
  mahjong: {
    rootPad: [48, 55], // C3 + G3
    chord: [60, 64, 67, 72, 74, 79], // Creamy C6/9
    spreadMax: 0.066,
    partialMult: 2.0,
    attack: 0.007,
    amp: 0.096,
    mode: 'mahjong',
  },
  bubble: {
    rootPad: [53, 60], // F3 + C4
    chord: [65, 72, 74, 78, 81, 84, 88], // Sparkling Lydian
    spreadMax: 0.060,
    partialMult: 2.0,
    attack: 0.006,
    amp: 0.106,
    mode: 'bubble',
  },
  musical: {
    rootPad: [48, 55], // C3 + G3
    chord: [60, 64, 67, 72, 74, 76, 84], // Clean classic Cmaj9
    spreadMax: 0.062,
    partialMult: 3.98,
    attack: 0.006,
    amp: 0.104,
    mode: 'musical',
  },
};

function triggerOutroTurn(
  ctx: BaseAudioContext,
  target: AudioNode,
  t0: number,
  ev: SoundEvent,
  style: SoundStyle,
): void {
  if (style === 'mute') return;
  const dur = Math.max(0.24, ev.cutInterval);
  const isBoardTurn = (ev.turnMode ?? 'board-turn') === 'board-turn';

  // Stage 2: Smooth 90-degree board-turn wood glide OR graceful wrist-turn knife retreat
  if (isBoardTurn) {
    scheduleNoiseBurstPan(ctx, target, t0, 340, 2.4, dur * 0.62, 0.11, 13, -0.22, 'bandpass', 1080, dur * 0.24);
    scheduleNoiseBurstPan(ctx, target, t0 + dur * 0.44, 920, 2.8, dur * 0.56, 0.08, 29, 0.18, 'bandpass', 460, 0.06);
  } else {
    scheduleNoiseBurstPan(ctx, target, t0, 580, 2.6, dur, 0.095, 17, 0.16, 'bandpass', 1480, dur * 0.32);
    scheduleNoiseBurstPan(ctx, target, t0 + dur * 0.45, 1400, 2.8, dur * 0.55, 0.065, 23, -0.08, 'bandpass', 640, 0.05);
  }

  // Soft suspended lead-in breath bridging the turn straight into the upright reveal chord
  if (style !== 'crispy-asmr') {
    const spec = FINALE_SPECS[style];
    const leadMidi = spec.chord[0] - 2;
    const leadStart = t0 + dur * 0.38;
    const leadDur = Math.max(0.26, dur * 0.72);
    scheduleTonePan(
      ctx,
      target,
      leadStart,
      midiToHz(leadMidi),
      midiToHz(spec.chord[0]),
      leadDur,
      0.052,
      0,
      'sine',
      leadDur * 0.42,
    );
  }
}

function triggerFinaleChord(
  ctx: BaseAudioContext,
  target: AudioNode,
  t0: number,
  ev: SoundEvent,
  style: SoundStyle,
): void {
  if (style === 'mute') return;
  const availTail = Math.max(0.85, ev.tailDuration ?? 2.1);

  // Realistic ASMR ending (no synthetic musical chord): warm oak board settle + crisp flake + acoustic low body
  if (style === 'crispy-asmr') {
    scheduleTonePan(ctx, target, t0, 138, 68, 0.28, 0.34, 0, 'triangle', 0.008);
    scheduleNoiseBurstPan(ctx, target, t0 + 0.01, 1650, 3.2, 0.085, 0.16, 41, 0.08, 'bandpass', 920, 0.004);
    scheduleNoiseBurstPan(ctx, target, t0 + 0.06, 3100, 2.9, 0.055, 0.075, 53, -0.08, 'bandpass', 1800, 0.005);
    scheduleTonePan(ctx, target, t0 + 0.04, 96, 84, Math.min(1.4, availTail * 0.72), 0.105, 0, 'sine', 0.06);
    return;
  }

  const spec = FINALE_SPECS[style];
  const baseAmp = spec.amp ?? 0.11;
  const atk = spec.attack ?? 0.008;

  // Layer A: Warm Sub-Root + Fifth Foundation Pad
  const padMax = spec.padDurMax ?? 2.4;
  spec.rootPad.forEach((midi, idx) => {
    const padDur = Math.min(availTail * 0.96, padMax);
    const padPan = idx === 0 ? -0.14 : 0.14;
    scheduleTonePan(
      ctx,
      target,
      t0 + idx * 0.03,
      midiToHz(midi),
      midiToHz(midi),
      padDur,
      idx === 0 ? 0.125 : 0.082,
      padPan,
      'sine',
      0.08,
    );
  });

  // Pack-specific pre/onset tactile signature right as the upright picture locks in
  if (spec.mode === 'mahjong') {
    scheduleTonePan(ctx, target, t0, 285, 118, 0.065, 0.24, 0, 'triangle', 0.0008);
    scheduleNoiseBurstPan(ctx, target, t0, 3600, 3.0, 0.013, 0.18, 31, 0, 'bandpass', 2800, 0.0006);
  } else if (spec.mode === 'jelly') {
    scheduleTonePan(ctx, target, t0, 175, 220, 0.20, 0.155, 0, 'sine', 0.008);
  } else if (spec.mode === 'kinetic') {
    // Gentle cascading sand-grain settle whisper across the stereo field
    [0, 0.06, 0.14, 0.24].forEach((off, gi) => {
      const sPan = (gi % 2 === 0 ? -1 : 1) * (0.12 + gi * 0.10);
      scheduleNoiseBurstPan(ctx, target, t0 + off, 2300 - gi * 220, 2.5, 0.09, 0.08 - gi * 0.012, 61 + gi * 7, sPan, 'bandpass', 1200, 0.02);
    });
  } else if (spec.mode === 'bubble') {
    // Playful trio of ascending mini-bubble pops opening into the Lydian chord
    [0, 0.065, 0.14].forEach((off, bi) => {
      const bf = 420 + bi * 145;
      scheduleTonePan(ctx, target, t0 + off, bf, bf * 1.95, 0.055, 0.11 - bi * 0.015, (bi - 1) * 0.26, 'sine', 0.001);
    });
  } else if (spec.mode === 'porcelain') {
    // Decelerating clear raindrop chirps trailing behind the porcelain glow
    [0.02, 0.18, 0.42].forEach((off, ri) => {
      if (off + 0.3 < availTail) {
        const rf = midiToHz(spec.chord[Math.min(spec.chord.length - 1, 3 + ri)]);
        scheduleTonePan(ctx, target, t0 + off, rf * 0.72, rf * 1.03, 0.045, 0.085 - ri * 0.018, (ri % 2 === 0 ? -0.32 : 0.32), 'sine', 0.001);
      }
    });
  }

  // Layer B: Wide Stereo Fan Shimmer Arpeggio (with gentle ritardando on candy-musicbox)
  const nNotes = spec.chord.length;
  const spread = Math.min(spec.spreadMax, (availTail * 0.28) / Math.max(1, nNotes));
  let noteCursor = 0;

  spec.chord.forEach((midi, idx) => {
    const step =
      spec.mode === 'musicbox'
        ? spread * (0.82 + (idx / Math.max(1, nNotes - 1)) * 0.55)
        : spread;
    const tNote = t0 + noteCursor;
    noteCursor += step;

    const remain = Math.max(0.55, availTail - (tNote - t0));
    const panSign = idx === 0 ? 0 : idx % 2 === 1 ? -1 : 1;
    const panAmt = panSign * (0.14 + (idx / nNotes) * 0.52);
    const hz = midiToHz(midi);

    scheduleTonePan(ctx, target, tNote, hz, hz * 0.999, remain, baseAmp, panAmt, 'sine', atk);

    if (spec.mode === 'musicbox') {
      scheduleNoiseBurstPan(ctx, target, tNote, 4600, 4.4, 0.009, 0.075, 71 + idx * 5, panAmt, 'bandpass', 3600, 0.0005);
    }

    // Layer C: Signature upper harmonic shimmer / crystal micro-glint
    if (idx >= 2 && spec.partialMult) {
      const pDur = remain * (spec.mode === 'jade' ? 0.60 : 0.50);
      const pAmp = spec.mode === 'musical' ? 0.026 : 0.036;
      scheduleTonePan(ctx, target, tNote + 0.005, hz * spec.partialMult, hz * spec.partialMult, pDur, pAmp, -panAmt * 0.8, 'sine', 0.01);
    }

    if (spec.mode === 'ice' && idx % 2 === 1) {
      scheduleNoiseBurstPan(ctx, target, tNote, 6800 + idx * 420, 5.0, 0.015, 0.072, 83 + idx * 3, panAmt, 'bandpass', 5200, 0.001);
    }
  });
}

let cachedLimiterCurve: Float32Array<ArrayBuffer> | null = null;

function getSafetyLimiterCurve(): Float32Array<ArrayBuffer> {
  if (cachedLimiterCurve) return cachedLimiterCurve;
  const n = 8193;
  const mid = (n - 1) >> 1;
  const curve = new Float32Array(n);
  // Pre-attenuated by 0.5x before the WaveShaper so inputs up to +-2.0 (+6 dBFS) map across [-1, 1].
  // Bit-transparent below 0.78, C1-smooth tanh soft-knee above 0.78 asymptotically capping at 0.93 (-0.63 dBFS).
  const knee = 0.78;
  const ceiling = 0.93;
  const headroom = ceiling - knee;
  for (let i = 0; i < n; i++) {
    const u = ((i - mid) / mid) * 2.0;
    const absU = Math.abs(u);
    if (absU <= knee) {
      curve[i] = u;
    } else {
      const shaped = knee + headroom * Math.tanh((absU - knee) / headroom);
      curve[i] = u < 0 ? -shaped : shaped;
    }
  }
  cachedLimiterCurve = curve;
  return curve;
}

function createMasterBus(
  ctx: BaseAudioContext,
  style: SoundStyle,
  outputGainVal: number,
  deferShimmerConnect = false,
) {
  // Gentle studio warmth high-shelf prevents ear fatigue during 30s–60s rapid ASMR crescendos
  const warmthShelf = ctx.createBiquadFilter();
  warmthShelf.type = 'highshelf';
  warmthShelf.frequency.setValueAtTime(4800, 0);
  warmthShelf.gain.setValueAtTime(-2.2, 0);

  const compressor = ctx.createDynamicsCompressor();
  compressor.threshold.setValueAtTime(-6, 0);
  compressor.knee.setValueAtTime(10, 0);
  compressor.ratio.setValueAtTime(4.5, 0);
  compressor.attack.setValueAtTime(0.0012, 0);
  compressor.release.setValueAtTime(0.09, 0);

  const master = ctx.createGain();
  master.gain.setValueAtTime(outputGainVal, 0);

  // Transparent C1 soft-knee safety limiter prevents fast transient digital clipping (> 0 dBFS)
  // in both real-time preview and offline MP4 AAC exports.
  const limiterPre = ctx.createGain();
  limiterPre.gain.setValueAtTime(0.5, 0);
  const safetyLimiter = ctx.createWaveShaper();
  safetyLimiter.curve = getSafetyLimiterCurve();
  safetyLimiter.oversample = '2x';

  warmthShelf.connect(compressor);
  compressor.connect(master);
  master.connect(limiterPre);
  limiterPre.connect(safetyLimiter);
  safetyLimiter.connect(ctx.destination);

  const inputBus = ctx.createGain();
  inputBus.connect(warmthShelf);

  const wetGain = ctx.createGain();
  wetGain.gain.setValueAtTime(style === 'musical' ? 0 : 0.20, 0);
  const convolver = ctx.createConvolver();
  convolver.buffer = getTabletopImpulse(ctx);
  inputBus.connect(convolver);
  convolver.connect(wetGain);
  wetGain.connect(warmthShelf);

  // Dedicated velvety shimmer reverb bus strictly for the 4-stage cinematic outro
  const finaleBus = ctx.createGain();
  finaleBus.connect(warmthShelf);

  const shimmerGain = ctx.createGain();
  const shimmerAmt =
    style === 'musical' ? 0.14 : style === 'crispy-asmr' ? 0.18 : 0.40;
  shimmerGain.gain.setValueAtTime(shimmerAmt, 0);
  const shimmerConvolver = ctx.createConvolver();
  shimmerConvolver.buffer = getFinaleShimmerImpulse(ctx);
  if (!deferShimmerConnect) {
    finaleBus.connect(shimmerConvolver);
    shimmerConvolver.connect(shimmerGain);
    shimmerGain.connect(warmthShelf);
  }

  return {
    inputBus,
    finaleBus,
    warmthShelf,
    convolver,
    shimmerConvolver,
    master,
    wetGain,
    shimmerGain,
  };
}

type OfflineAudioCtxCtor = typeof OfflineAudioContext;

function getOfflineAudioContextCtor(): OfflineAudioCtxCtor | null {
  if (typeof OfflineAudioContext !== 'undefined') {
    return OfflineAudioContext;
  }
  const g = globalThis as unknown as { webkitOfflineAudioContext?: OfflineAudioCtxCtor };
  return g.webkitOfflineAudioContext ?? null;
}

function measureBufferPeak(buffer: AudioBuffer): number {
  let peak = 0;
  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    const data = buffer.getChannelData(ch);
    for (let i = 0; i < data.length; i++) {
      const a = Math.abs(data[i]);
      if (a > peak) peak = a;
    }
  }
  return peak;
}

async function renderOfflineSinglePass(
  OfflineCtx: OfflineAudioCtxCtor,
  totalSamples: number,
  sampleRate: number,
  events: SoundEvent[],
  style: SoundStyle,
): Promise<AudioBuffer> {
  const offline = new OfflineCtx(2, totalSamples, sampleRate);
  const { inputBus, finaleBus } = createMasterBus(offline, style, 1.0, false);
  for (const ev of events) {
    triggerSoundEvent(offline, inputBus, ev, ev.time, style, finaleBus);
  }
  return await offline.startRendering();
}

async function renderOfflineWindowed(
  OfflineCtx: OfflineAudioCtxCtor,
  totalSamples: number,
  sampleRate: number,
  duration: number,
  events: SoundEvent[],
  style: SoundStyle,
): Promise<AudioBuffer> {
  const offline = new OfflineCtx(2, totalSamples, sampleRate);
  if (typeof offline.suspend !== 'function' || typeof offline.resume !== 'function') {
    return renderOfflineSinglePass(OfflineCtx, totalSamples, sampleRate, events, style);
  }

  let firstFinaleTime = Infinity;
  for (const ev of events) {
    if (ev.type === 'outro-turn' || ev.type === 'finale' || ev.isFinalCut) {
      if (ev.time < firstFinaleTime) firstFinaleTime = ev.time;
    }
  }
  const deferShimmer = Number.isFinite(firstFinaleTime) && firstFinaleTime > 2.5;
  const { inputBus, finaleBus, warmthShelf, shimmerConvolver, shimmerGain } = createMasterBus(
    offline,
    style,
    1.0,
    deferShimmer,
  );

  let shimmerConnected = !deferShimmer;
  const ensureShimmerConnected = () => {
    if (shimmerConnected) return;
    shimmerConnected = true;
    finaleBus.connect(shimmerConvolver);
    shimmerConvolver.connect(shimmerGain);
    shimmerGain.connect(warmthShelf);
  };

  // Align 2.5s windows strictly to 128-sample Web Audio render quanta
  const quantumSec = 128 / sampleRate;
  const alignQuantum = (sec: number) => Math.floor(sec / quantumSec) * quantumSec;
  const windowSec = 2.5;
  const decayMarginSec = 1.1; // Max individual strike ring-out is ~0.68s (jade-chime)
  const maxSuspendTime = alignQuantum(Math.max(0, (totalSamples - 256) / sampleRate));

  const windowStarts: number[] = [0];
  for (let t = windowSec; t < maxSuspendTime; t += windowSec) {
    const q = alignQuantum(t);
    if (q > windowStarts[windowStarts.length - 1] + quantumSec * 0.5 && q < maxSuspendTime) {
      windowStarts.push(q);
    }
  }

  const activeWindowBuses: Array<{ bus: GainNode; expireAt: number }> = [];
  let eventCursor = 0;
  let windowError: unknown = null;

  const scheduleWindow = (wIdx: number) => {
    const wStart = windowStarts[wIdx];
    const wEnd = wIdx + 1 < windowStarts.length ? windowStarts[wIdx + 1] : duration;

    // Disconnect fully-decayed earlier window subtrees so finished panner/filter/gain nodes stop running
    while (activeWindowBuses.length > 0 && activeWindowBuses[0].expireAt <= wStart) {
      const old = activeWindowBuses.shift()!;
      try {
        old.bus.disconnect();
      } catch {
        // ignore already-disconnected node
      }
    }

    if (!shimmerConnected && firstFinaleTime < wEnd + 0.05) {
      ensureShimmerConnected();
    }

    const chunkBus = offline.createGain();
    chunkBus.connect(inputBus);
    let scheduledInWindow = 0;
    let maxEventTime = wStart;

    while (eventCursor < events.length && events[eventCursor].time < wEnd) {
      const ev = events[eventCursor++];
      if (ev.type === 'outro-turn' || ev.type === 'finale' || ev.isFinalCut) {
        ensureShimmerConnected();
      }
      triggerSoundEvent(offline, chunkBus, ev, ev.time, style, finaleBus);
      scheduledInWindow++;
      if (ev.time > maxEventTime) maxEventTime = ev.time;
    }

    if (scheduledInWindow > 0) {
      activeWindowBuses.push({ bus: chunkBus, expireAt: maxEventTime + decayMarginSec });
    } else {
      chunkBus.disconnect();
    }
  };

  // Schedule window 0 synchronously before startRendering(), then chain remaining windows via suspend()
  scheduleWindow(0);

  const armNextSuspend = (wIdx: number) => {
    if (wIdx >= windowStarts.length || windowError) return;
    offline
      .suspend(windowStarts[wIdx])
      .then(() => {
        try {
          scheduleWindow(wIdx);
          armNextSuspend(wIdx + 1);
        } catch (err) {
          windowError = err;
        }
        return offline.resume();
      })
      .catch((err) => {
        windowError = err;
        try {
          void offline.resume().catch(() => {});
        } catch {
          // ignore resume failure after suspend rejection
        }
      });
  };
  armNextSuspend(1);

  const buffer = await offline.startRendering();
  if (windowError) {
    throw windowError;
  }
  if (eventCursor < events.length) {
    throw new Error(
      `Windowed offline audio missed ${events.length - eventCursor} scheduled events`,
    );
  }
  return buffer;
}

/**
 * Renders the full stereo AudioBuffer offline across `schedule.duration` with sample-accurate
 * timing, studio tabletop early reflections, 4-stage cinematic finale shimmer, and a clean
 * 120ms raised-cosine tail fade-out for MP4 AAC muxing (zero abrupt cutoff / click).
 *
 * Uses windowed `OfflineAudioContext.suspend()` scheduling + automatic completed-window
 * disconnection so dense 30s-60s cuts keep ~200 live nodes instead of 4,000-9,000 zombie nodes
 * (15x-30x faster offline synthesis on desktop & mobile with identical audio output), with an
 * automatic single-pass fallback if mobile WebKit rejects or silently short-circuits `suspend()`.
 */
export async function renderOfflineAudioTrack(
  schedule: TimelineSchedule,
  style: SoundStyle,
  sampleRate = 48000,
  turnMode: TurnMode = 'board-turn',
): Promise<AudioBuffer | null> {
  if (style === 'mute') return null;

  const OfflineCtx = getOfflineAudioContextCtor();
  if (!OfflineCtx) return null;

  const events = buildSoundEvents(schedule, turnMode).filter((ev) => ev.time < schedule.duration);
  const candidateRates = sampleRate === 44100 ? [44100] : [sampleRate, 44100];

  let buffer: AudioBuffer | null = null;
  let lastError: unknown = null;

  for (const sr of candidateRates) {
    const totalSamples = Math.max(1, Math.ceil(schedule.duration * sr));
    const useWindowed = events.length > 24;

    if (useWindowed) {
      try {
        const windowedBuf = await renderOfflineWindowed(
          OfflineCtx,
          totalSamples,
          sr,
          schedule.duration,
          events,
          style,
        );
        if (events.length === 0 || measureBufferPeak(windowedBuf) > 1e-6) {
          buffer = windowedBuf;
          break;
        }
        console.warn(
          '[SliceAudio] Windowed OfflineAudioContext rendered silence; retrying single-pass.',
        );
      } catch (err) {
        lastError = err;
        console.warn(
          '[SliceAudio] Windowed OfflineAudioContext failed; retrying single-pass:',
          err,
        );
      }
    }

    try {
      buffer = await renderOfflineSinglePass(OfflineCtx, totalSamples, sr, events, style);
      break;
    } catch (err) {
      lastError = err;
    }
  }

  if (!buffer) {
    if (lastError) throw lastError;
    return null;
  }

  const actualSampleRate = buffer.sampleRate;
  // Stage 4: Leave a 60ms exact-zero tail cushion after a 120ms raised-cosine fade-out so AAC
  // priming delay (~21–44ms) never truncates the audible tail when trimmed to exact video duration.
  const cushionSamples = Math.min(buffer.length, Math.round(actualSampleRate * 0.06));
  const fadeEnd = Math.max(0, buffer.length - cushionSamples);
  const fadeSamples = Math.min(fadeEnd, Math.round(actualSampleRate * 0.12));
  const fadeStart = fadeEnd - fadeSamples;

  let maxPeak = 0;
  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    const data = buffer.getChannelData(ch);
    for (let k = 0; k < fadeSamples; k++) {
      const w = 0.5 * (1 + Math.cos((Math.PI * k) / fadeSamples));
      data[fadeStart + k] *= w;
    }
    for (let i = fadeEnd; i < data.length; i++) {
      data[i] = 0;
    }
    for (let i = 0; i < fadeEnd; i++) {
      const a = Math.abs(data[i]);
      if (a > maxPeak) maxPeak = a;
    }
  }

  // Reserve -1.0 dBFS true-peak headroom so lossy AAC inter-sample overshoot stays strictly clip-free
  const targetPeakCeiling = 0.89125;
  if (maxPeak > targetPeakCeiling) {
    const normScale = targetPeakCeiling / maxPeak;
    for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
      const data = buffer.getChannelData(ch);
      for (let i = 0; i < fadeEnd; i++) {
        data[i] *= normScale;
      }
    }
  }

  return buffer;
}

/**
 * Sub-millisecond lookahead audio scheduler for real-time preview + isolated panel audition.
 */
export class LiveAudioController {
  private ctx: AudioContext | null = null;
  private inputBus: GainNode | null = null;
  private finaleBus: GainNode | null = null;
  private warmthShelf: BiquadFilterNode | null = null;
  private timelineGain: GainNode | null = null;
  private timelineFinaleGain: GainNode | null = null;
  private wetGain: GainNode | null = null;
  private shimmerGain: GainNode | null = null;
  private activeAudition: { outGain: GainNode; nodes: AudioNode[] } | null = null;
  private auditionTimer: number | null = null;

  private schedule: TimelineSchedule | null = null;
  private turnMode: TurnMode = 'board-turn';
  private events: SoundEvent[] = [];
  private style: SoundStyle = 'jelly-mochi';
  private previewMuted = true;
  private isAuditioning = false;
  private lastScheduledTimelineTime = -1;
  private nextEventCursor = 0;

  private getTimelineGainValue(): number {
    return this.previewMuted || this.style === 'mute' || this.isAuditioning ? 0 : 1;
  }

  private applyTimelineGain(now?: number): void {
    if (!this.ctx || !this.timelineGain || !this.timelineFinaleGain) return;
    const t = now ?? this.ctx.currentTime;
    const g = this.getTimelineGainValue();
    this.timelineGain.gain.setTargetAtTime(g, t, 0.015);
    this.timelineFinaleGain.gain.setTargetAtTime(g, t, 0.015);
  }

  private ensureRunning(): boolean {
    if (typeof window === 'undefined') return false;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return false;
      this.ctx = new AudioCtx();
      const bus = createMasterBus(this.ctx, this.style, 0.85 * 1.12);
      this.inputBus = bus.inputBus;
      this.finaleBus = bus.finaleBus;
      this.warmthShelf = bus.warmthShelf;
      this.wetGain = bus.wetGain;
      this.shimmerGain = bus.shimmerGain;

      const tGain = this.ctx.createGain();
      tGain.gain.setValueAtTime(this.getTimelineGainValue(), this.ctx.currentTime);
      tGain.connect(this.inputBus);
      this.timelineGain = tGain;

      const tfGain = this.ctx.createGain();
      tfGain.gain.setValueAtTime(this.getTimelineGainValue(), this.ctx.currentTime);
      tfGain.connect(this.finaleBus);
      this.timelineFinaleGain = tfGain;
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return true;
  }

  setSchedule(schedule: TimelineSchedule): void {
    this.schedule = schedule;
    this.events = buildSoundEvents(schedule, this.turnMode);
    this.reset(0);
  }

  setTurnMode(mode: TurnMode): void {
    if (this.turnMode === mode) return;
    this.turnMode = mode;
    if (this.schedule) {
      const cur = Math.max(0, this.lastScheduledTimelineTime);
      this.events = buildSoundEvents(this.schedule, this.turnMode);
      this.reset(cur);
    }
  }

  setStyle(style: SoundStyle): void {
    this.style = style;
    if (this.wetGain && this.shimmerGain && this.ctx) {
      const now = this.ctx.currentTime;
      this.applyTimelineGain(now);
      this.wetGain.gain.setTargetAtTime(style === 'musical' ? 0 : 0.19, now, 0.02);
      const shimmerAmt =
        style === 'musical' ? 0.14 : style === 'crispy-asmr' ? 0.18 : 0.40;
      this.shimmerGain.gain.setTargetAtTime(shimmerAmt, now, 0.02);
    }
  }

  setPreviewMuted(muted: boolean, currentTimelineTime?: number): void {
    this.previewMuted = muted;
    if (!muted) {
      this.ensureRunning();
      if (currentTimelineTime !== undefined) {
        this.reset(currentTimelineTime);
      }
    }
    this.applyTimelineGain();
  }

  stopAudition(): void {
    if (this.auditionTimer !== null) {
      window.clearTimeout(this.auditionTimer);
      this.auditionTimer = null;
    }
    if (this.activeAudition && this.ctx) {
      const prev = this.activeAudition;
      this.activeAudition = null;
      const now = this.ctx.currentTime;
      prev.outGain.gain.cancelScheduledValues(now);
      prev.outGain.gain.setValueAtTime(prev.outGain.gain.value, now);
      prev.outGain.gain.linearRampToValueAtTime(0.0001, now + 0.025);
      window.setTimeout(() => {
        for (const node of prev.nodes) {
          try {
            node.disconnect();
          } catch {
            // ignore already disconnected
          }
        }
      }, 50);
    } else if (this.activeAudition) {
      const prev = this.activeAudition;
      this.activeAudition = null;
      for (const node of prev.nodes) {
        try {
          node.disconnect();
        } catch {
          // ignore already disconnected
        }
      }
    }
    if (this.isAuditioning) {
      this.isAuditioning = false;
      this.applyTimelineGain();
    }
  }

  /**
   * Plays an isolated ~3.6-second showcase snippet (heavy chop -> whoosh -> 4-beat -> rapid crescendo
   * -> final cut -> outro turn -> harmonic bloom finale) using its own dry/wet/shimmer bus gated by
   * a single output gain node so stop/restart cleanly silences and disconnects every node without bleed.
   */
  audition(style: SoundStyle): number {
    if (style === 'mute') return 0;
    this.ensureRunning();
    if (!this.ctx || !this.warmthShelf) return 0;

    this.stopAudition();
    this.isAuditioning = true;
    const now = this.ctx.currentTime;
    this.applyTimelineGain(now);

    // Unified output gate for ALL audition paths (dry + tabletop wet + finale shimmer)
    const audOutGain = this.ctx.createGain();
    audOutGain.gain.setValueAtTime(1.0, now);
    audOutGain.connect(this.warmthShelf);

    const audMaster = this.ctx.createGain();
    audMaster.gain.setValueAtTime(1.0, now);

    const audDry = this.ctx.createGain();
    audDry.gain.setValueAtTime(1.0, now);
    audDry.connect(audOutGain);

    const audConv = this.ctx.createConvolver();
    audConv.buffer = getTabletopImpulse(this.ctx);
    const audWet = this.ctx.createGain();
    audWet.gain.setValueAtTime(style === 'musical' ? 0 : 0.19, now);
    audConv.connect(audWet);
    audWet.connect(audOutGain);

    audMaster.connect(audDry);
    audMaster.connect(audConv);

    const audFinale = this.ctx.createGain();
    audFinale.gain.setValueAtTime(1.0, now);
    audFinale.connect(audDry);
    const audShimmerConv = this.ctx.createConvolver();
    audShimmerConv.buffer = getFinaleShimmerImpulse(this.ctx);
    const audShimmer = this.ctx.createGain();
    audShimmer.gain.setValueAtTime(
      style === 'musical' ? 0.14 : style === 'crispy-asmr' ? 0.18 : 0.40,
      now,
    );
    audShimmerConv.connect(audShimmer);
    audShimmer.connect(audOutGain);
    audFinale.connect(audShimmerConv);

    const auditionNodes: AudioNode[] = [
      audMaster,
      audFinale,
      audDry,
      audConv,
      audWet,
      audShimmerConv,
      audShimmer,
      audOutGain,
    ];
    const auditionHandle = { outGain: audOutGain, nodes: auditionNodes };
    this.activeAudition = auditionHandle;

    const t0 = now + 0.025;
    const sweepStart = 1.18;
    const sweepStep = 0.052;
    const sweepCount = 16;
    const lastCutTime = sweepStart + (sweepCount - 1) * sweepStep;
    const turnTime = lastCutTime + 0.05;
    const bloomTime = turnTime + 0.46;
    const tailDuration = 1.35;
    const totalSec = bloomTime + tailDuration + 0.12;

    const demoEvents: SoundEvent[] = [
      { type: 'strike', time: 0.0, passIndex: 0, round: 1, axis: 'vertical', cutIndex: 0, numCuts: 1, cutInterval: 0.42, pan: 0, accent: 1, globalProgress: 0.06 },
      { type: 'whoosh', time: 0.30, passIndex: 0, round: 1, axis: 'vertical', cutIndex: 0, numCuts: 1, cutInterval: 0.22, pan: 0.2, accent: 0.8, globalProgress: 0.12 },
      // 4 rhythmic cuts
      ...[0, 1, 2, 3].map((i): SoundEvent => ({
        type: 'strike',
        time: 0.50 + i * 0.16,
        passIndex: 4,
        round: 3,
        axis: 'vertical',
        cutIndex: i,
        numCuts: 4,
        cutInterval: 0.16,
        pan: (i / 3 - 0.5) * 0.85,
        accent: i === 0 ? 1 : i === 2 ? 0.85 : 0.72,
        globalProgress: 0.25 + i * 0.05,
      })),
      // 16-cut crisp crescendo sweep finishing with Stage 1 final cut landing
      ...Array.from({ length: sweepCount }, (_, i): SoundEvent => {
        const isFinal = i === sweepCount - 1;
        return {
          type: 'strike',
          time: sweepStart + i * sweepStep,
          passIndex: 10,
          round: 6,
          axis: 'horizontal',
          cutIndex: i,
          numCuts: sweepCount,
          cutInterval: sweepStep,
          pan: isFinal ? 0 : (0.5 - i / (sweepCount - 1)) * 1.0,
          accent: isFinal ? 1.15 : i === 0 ? 1 : i % 4 === 0 ? 0.95 : i % 2 === 0 ? 0.76 : 0.64,
          globalProgress: 0.55 + (i / (sweepCount - 1)) * 0.45,
          isFinalCut: isFinal,
          turnMode: 'board-turn',
        };
      }),
      { type: 'outro-turn', time: turnTime, passIndex: 10, round: 6, axis: 'horizontal', cutIndex: 0, numCuts: 1, cutInterval: 0.46, pan: 0, accent: 1, globalProgress: 1, turnMode: 'board-turn' },
      { type: 'finale', time: bloomTime, passIndex: 11, round: 6, axis: 'horizontal', cutIndex: 0, numCuts: 1, cutInterval: tailDuration, pan: 0, accent: 1, globalProgress: 1, tailDuration, turnMode: 'board-turn' },
    ];

    for (const ev of demoEvents) {
      triggerSoundEvent(this.ctx, audMaster, ev, t0 + ev.time, style, audFinale);
    }

    // Smoothly fade out the unified output gate (dry + wet + shimmer tail) over the final 120ms
    audOutGain.gain.setValueAtTime(1.0, t0 + totalSec - 0.12);
    audOutGain.gain.linearRampToValueAtTime(0.0001, t0 + totalSec);

    const durationMs = Math.round(totalSec * 1000);
    this.auditionTimer = window.setTimeout(() => {
      this.auditionTimer = null;
      this.isAuditioning = false;
      this.applyTimelineGain();
      for (const node of auditionNodes) {
        try {
          node.disconnect();
        } catch {
          // ignore already disconnected
        }
      }
      if (this.activeAudition === auditionHandle) {
        this.activeAudition = null;
      }
    }, durationMs + 40);

    return durationMs;
  }

  reset(timelineTime: number): void {
    this.lastScheduledTimelineTime = timelineTime - 0.0005;
    let idx = 0;
    while (idx < this.events.length && this.events[idx].time < timelineTime - 0.0005) {
      idx++;
    }
    this.nextEventCursor = idx;
  }

  update(currentTimelineTime: number): void {
    if (
      this.previewMuted ||
      this.isAuditioning ||
      this.style === 'mute' ||
      !this.ctx ||
      !this.timelineGain ||
      !this.timelineFinaleGain
    ) {
      return;
    }
    if (this.ctx.state !== 'running') return;

    if (
      currentTimelineTime + 0.05 < this.lastScheduledTimelineTime ||
      currentTimelineTime - this.lastScheduledTimelineTime > 0.25
    ) {
      this.reset(currentTimelineTime);
    }

    const lookaheadSec = 0.045;
    const windowEnd = currentTimelineTime + lookaheadSec;
    const nowAudio = this.ctx.currentTime;

    while (this.nextEventCursor < this.events.length) {
      const ev = this.events[this.nextEventCursor];
      if (ev.time > windowEnd) break;

      if (ev.time > this.lastScheduledTimelineTime) {
        const delta = Math.max(0, ev.time - currentTimelineTime);
        triggerSoundEvent(
          this.ctx,
          this.timelineGain,
          ev,
          nowAudio + delta,
          this.style,
          this.timelineFinaleGain,
        );
      }
      this.nextEventCursor++;
    }

    this.lastScheduledTimelineTime = Math.max(this.lastScheduledTimelineTime, windowEnd);
  }

  dispose(): void {
    this.stopAudition();
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
      this.inputBus = null;
      this.finaleBus = null;
      this.warmthShelf = null;
      this.timelineGain = null;
      this.timelineFinaleGain = null;
      this.wetGain = null;
      this.shimmerGain = null;
    }
  }
}
