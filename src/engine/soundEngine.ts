import type { CutPass, SoundStyle, TimelineSchedule } from './types';

export interface SoundPresetMeta {
  id: SoundStyle;
  label: string;
  desc: string;
}

export const SOUND_PRESETS: readonly SoundPresetMeta[] = [
  { id: 'bamboo', label: '竹韵空灵（默认）', desc: '清脆竹筒叩击 + 拇指琴竹风铃' },
  { id: 'crystal', label: '晶脆糖果', desc: '焦糖脆壳双响 + 玻璃马林巴 Maj9' },
  { id: 'mahjong', label: '麻将脆轴', desc: '客制化麻将音雨滴轴 + 玉石脆点' },
  { id: 'crispy-asmr', label: '极脆黑巧 ASMR', desc: '多颗粒脆裂 + 近场真实橡木砧板' },
  { id: 'bubble', label: '气泡脆珠', desc: 'Q弹气泡脆破 + 亮丽 Lydian 拨弦' },
  { id: 'musical', label: '原版木琴', desc: '经典干声 C 大调木琴' },
  { id: 'mute', label: '静音', desc: '无音效预览与导出' },
];

export interface SoundEvent {
  type: 'strike' | 'whoosh' | 'finale';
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

function midiToHz(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

const noiseBufferCache = new WeakMap<BaseAudioContext, AudioBuffer>();
const impulseBufferCache = new WeakMap<BaseAudioContext, AudioBuffer>();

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

export function buildSoundEvents(schedule: TimelineSchedule): SoundEvent[] {
  const events: SoundEvent[] = [];
  const { passes } = schedule;
  const totalPasses = passes.length;

  for (let pIdx = 0; pIdx < totalPasses; pIdx++) {
    const pass: CutPass = passes[pIdx];
    const count = pass.rhythmCuts;
    const interval = pass.rhythmInterval;

    for (let i = 0; i < count; i++) {
      const time = pass.firstCutTime + i * interval;
      const frac = count > 1 ? i / (count - 1) : 0.5;
      const globalProgress = (pIdx + frac) / totalPasses;

      let accent = 1.0;
      if (count === 2) {
        accent = i === 0 ? 1.0 : 0.88;
      } else if (count >= 4) {
        if (i === 0 || i === count - 1) {
          accent = 1.0;
        } else if (i % 4 === 0) {
          accent = 0.98;
        } else if (i % 2 === 0) {
          accent = 0.80;
        } else {
          accent = 0.66;
        }
        // Subtle rising groove arc across dense precision sweeps to keep momentum gratifying
        if (pass.numCuts >= 32) {
          accent = Math.min(1.06, accent * (0.91 + 0.14 * frac));
        }
      }

      const pan =
        pass.axis === 'vertical'
          ? (frac - 0.5) * 1.18
          : (frac - 0.5) * 0.36 + (i % 2 === 0 ? -1 : 1) * 0.14;

      events.push({
        type: 'strike',
        time,
        passIndex: pIdx,
        round: pass.round,
        axis: pass.axis,
        cutIndex: i,
        numCuts: count,
        cutInterval: interval,
        pan,
        accent,
        globalProgress,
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
      });
    }
  }

  const lastPass = passes[passes.length - 1];
  if (lastPass) {
    events.push({
      type: 'finale',
      time: lastPass.lastCutTime + 0.06,
      passIndex: passes.length - 1,
      round: lastPass.round,
      axis: 'horizontal',
      cutIndex: 0,
      numCuts: 1,
      cutInterval: 1,
      pan: 0,
      accent: 1,
      globalProgress: 1,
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

  // Keep high-precision rounds (128 / 256) in the sparkling, musical sweet spot
  // rather than climbing into shrill upper-octave registers.
  const sweetMaxIdx = Math.max(6, maxIdx - 2);
  const softRound = ev.round <= 6 ? ev.round : 6 + (ev.round - 6) * 0.35;
  const roundBase = Math.min(
    sweetMaxIdx - 6,
    Math.max(0, Math.round(3 + (softRound - 5) * 1.65) + (ev.axis === 'horizontal' ? 1 : 0)),
  );
  const span = Math.min(sweetMaxIdx - roundBase, 7);
  const wave = Math.sin(ev.cutIndex * (Math.PI / 2)) * 0.42;
  const idx = Math.round(Math.max(0, Math.min(sweetMaxIdx, roundBase + frac * span + wave)));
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
): void {
  const src = ctx.createBufferSource();
  src.buffer = getNoiseBuffer(ctx);

  const flt = ctx.createBiquadFilter();
  flt.type = filterType;
  flt.frequency.setValueAtTime(Math.min(ctx.sampleRate * 0.45, freq), t0);
  flt.Q.setValueAtTime(Q, t0);

  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.linearRampToValueAtTime(amp, t0 + 0.0006);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

  const offset = ((Math.abs(offsetSeed) * 19) % 37) * 0.01;
  src.connect(flt);
  flt.connect(g);
  g.connect(dest);
  src.start(t0, offset, dur + 0.012);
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

export function triggerSoundEvent(
  ctx: BaseAudioContext,
  destination: AudioNode,
  ev: SoundEvent,
  when: number,
  style: SoundStyle,
): void {
  if (style === 'mute') return;
  const t0 = Math.max(ctx.currentTime, when);

  const panner =
    typeof ctx.createStereoPanner === 'function' ? ctx.createStereoPanner() : null;
  const target: AudioNode = panner ?? destination;
  if (panner) {
    panner.pan.setValueAtTime(Math.max(-0.85, Math.min(0.85, ev.pan)), t0);
    panner.connect(destination);
  }

  if (ev.type === 'whoosh') {
    triggerWhoosh(ctx, target, t0, ev.cutInterval, style);
    return;
  }

  if (ev.type === 'finale') {
    triggerFinaleChord(ctx, target, t0, style);
    return;
  }

  // Smooth strike-rate attenuation calibrated across 6–37.7 Hz so monotonic high-speed
  // crescendos stay crisp, velvety, and unclipped without harsh ear fatigue.
  const strikeHz = ev.numCuts > 1 ? 1 / Math.max(0.003, ev.cutInterval) : 1;
  const densityGain =
    strikeHz <= 6.0
      ? 1.0
      : Math.max(0.42, Math.min(0.98, 1.42 / Math.pow(strikeHz, 0.29)));

  // Softly warm upper-band filter brilliance on 128/256 passes while preserving crisp transient punch
  const hiWarmth = ev.round >= 8 ? 0.80 : ev.round === 7 ? 0.88 : 1.0;
  const masterGain = ev.accent * densityGain;
  const seed = ev.passIndex * 31 + ev.cutIndex * 17;
  const prog = ev.globalProgress;

  if (style === 'bamboo') {
    // Bamboo Kalimba & Wind Chime (Default)
    const freq = pickScaleFrequency(ev, YO_BAMBOO_MIDI);
    const bodyDur = Math.max(0.018, Math.min(0.056, ev.cutInterval * 0.62));
    // Hollow tuned bamboo knock
    scheduleTone(ctx, target, t0, freq * 0.5, freq * 0.475, bodyDur, 0.30 * masterGain, 'triangle', 0.0007);
    scheduleNoiseBurst(ctx, target, t0, (2500 + prog * 1650) * hiWarmth, 5.2, Math.max(0.008, Math.min(0.015, ev.cutInterval * 0.35)), 0.35 * masterGain, seed);
    // Plucked kalimba tine + sparkling wind-chime overtones
    const tineDec = Math.max(0.036, Math.min(0.32, ev.cutInterval * 1.55 + 0.038));
    scheduleTone(ctx, target, t0, freq, freq * 0.998, tineDec, 0.31 * masterGain, 'sine', 0.0006);
    scheduleTone(ctx, target, t0, freq * 2.92, freq * 2.91, Math.min(0.048, tineDec * 0.35), 0.11 * hiWarmth * masterGain, 'sine', 0.0004);
    scheduleTone(ctx, target, t0, freq * 5.8, freq * 5.8, 0.018, 0.044 * hiWarmth * masterGain, 'sine', 0.0003);
    return;
  }

  if (style === 'crystal') {
    // Crystal Candy / Glass Marimba
    const snapDur = Math.max(0.008, Math.min(0.017, ev.cutInterval * 0.35));
    scheduleNoiseBurst(ctx, target, t0, (5000 + prog * 2400) * hiWarmth, 2.2, snapDur, 0.43 * masterGain, seed);
    if (ev.cutInterval > 0.095) {
      scheduleNoiseBurst(ctx, target, t0 + 0.004, 7800 * hiWarmth, 2.8, 0.011, 0.27 * masterGain, seed + 3);
    }
    const bodyDur = Math.max(0.016, Math.min(0.044, ev.cutInterval * 0.55));
    scheduleTone(ctx, target, t0 + 0.0018, 290 + prog * 175, 92 + prog * 64, bodyDur, 0.36 * masterGain, 'triangle', 0.0008);

    const freq = pickScaleFrequency(ev, CRYSTAL_MAJ9_MIDI);
    const dec = Math.max(0.036, Math.min(0.28, ev.cutInterval * 1.45 + 0.035));
    scheduleTone(ctx, target, t0, freq, freq, dec, 0.30 * masterGain, 'sine', 0.0008);
    scheduleTone(ctx, target, t0, freq * 2.756, freq * 2.756, Math.min(0.06, dec * 0.42), 0.125 * hiWarmth * masterGain, 'sine', 0.0005);
    scheduleTone(ctx, target, t0, freq * 5.4, freq * 5.4, 0.025, 0.058 * hiWarmth * masterGain, 'sine', 0.0004);
    return;
  }

  if (style === 'mahjong') {
    // Creamy Custom Keyboard Mahjong Thock
    const passFrac = ev.numCuts > 1 ? ev.cutIndex / (ev.numCuts - 1) : 0.5;
    const softProg = Math.min(prog, 0.78) + Math.max(0, prog - 0.78) * 0.4;
    const pitchStep = 1.0 + softProg * 0.68 + passFrac * 0.14 + (ev.cutIndex % 4) * 0.025;
    const bodyDur = Math.max(0.015, Math.min(0.048, ev.cutInterval * 0.65));
    // Deep creamy switch bottom-out
    scheduleTone(ctx, target, t0, 355 * pitchStep, 122 * Math.pow(pitchStep, 0.7), bodyDur, 0.64 * masterGain, 'triangle', 0.0006);
    // Signature jade-tile / PBT cavity ping
    const cavDur = Math.max(0.011, Math.min(0.029, ev.cutInterval * 0.45));
    scheduleTone(ctx, target, t0, 940 * pitchStep, 760 * pitchStep, cavDur, 0.34 * masterGain, 'sine', 0.0005);
    // Double crisp tactile marble click
    scheduleNoiseBurst(ctx, target, t0, (3800 + softProg * 1750) * hiWarmth, 2.9, 0.011, 0.48 * masterGain, seed);
    scheduleNoiseBurst(ctx, target, t0 + 0.0018, 6400 * hiWarmth, 3.5, 0.007, 0.22 * masterGain, seed + 5);
    return;
  }

  if (style === 'crispy-asmr') {
    // Ultra-Crisp Multi-Grain Chocolate ASMR
    const grains = ev.cutInterval > 0.16 ? [0, 0.0028, 0.0068] : ev.cutInterval > 0.065 ? [0, 0.0022] : [0];
    grains.forEach((off, gi) => {
      const gf = ((gi === 0 ? 3100 : gi === 1 ? 5200 : 7800) + prog * 1500) * hiWarmth;
      scheduleNoiseBurst(ctx, target, t0 + off, gf, 1.8 + gi * 0.5, 0.013, (0.58 - gi * 0.11) * masterGain, seed + gi * 4);
    });
    const hitT = t0 + (ev.cutInterval > 0.14 ? 0.0055 : 0.001);
    const bodyDur = Math.max(0.016, Math.min(0.058, ev.cutInterval * 0.65));
    scheduleTone(ctx, target, hitT, 225 + prog * 135, 74 + prog * 50, bodyDur, 0.60 * masterGain, 'triangle', 0.001);
    scheduleTone(ctx, target, hitT, (640 + prog * 440) * hiWarmth, (560 + prog * 390) * hiWarmth, 0.022, 0.18 * masterGain, 'sine', 0.0007);
    scheduleNoiseBurst(ctx, target, t0, 8800 * hiWarmth, 4.0, 0.008, 0.13 * hiWarmth * masterGain, seed + 9, 'highpass');
    return;
  }

  if (style === 'bubble') {
    // Bouncy Fizzy Bubble Pop + Sparkling Lydian Pluck
    const softProg = Math.min(prog, 0.80) + Math.max(0, prog - 0.80) * 0.35;
    const fBase = 360 + softProg * 420 + (ev.cutIndex % 4) * 48;
    const popDur = Math.max(0.011, Math.min(0.028, ev.cutInterval * 0.48));
    scheduleTone(ctx, target, t0, fBase, fBase * 2.55, popDur, 0.44 * masterGain, 'sine', 0.0005);
    scheduleNoiseBurst(ctx, target, t0, (5600 + softProg * 2100) * hiWarmth, 3.2, 0.009, 0.33 * masterGain, seed);

    let freq = pickScaleFrequency(ev, BUBBLE_LYDIAN_MIDI);
    if (ev.accent > 0.94 && ev.cutIndex > 0 && ev.round <= 6 && freq * 2 < ctx.sampleRate * 0.42) {
      freq *= 1.5; // playful fifth pop on strong accents
    }
    const pDec = Math.max(0.030, Math.min(0.17, ev.cutInterval * 1.15));
    scheduleTone(ctx, target, t0, freq, freq, pDec, 0.25 * masterGain, 'triangle', 0.0006);
    return;
  }

  // Original Dry Musical Marimba ('musical')
  const startFreq = 260 + prog * 205 + (ev.accent > 0.9 ? 25 : 0);
  const endFreq = 72 + prog * 90;
  const bodyDur = Math.max(0.018, Math.min(0.068, ev.cutInterval * 0.72));
  scheduleTone(ctx, target, t0, startFreq, endFreq, bodyDur, 0.45 * masterGain, 'triangle', 0.002);

  const passFrac = ev.numCuts > 1 ? ev.cutIndex / (ev.numCuts - 1) : 0.5;
  const snapDur = Math.max(0.009, Math.min(0.032, ev.cutInterval * 0.45));
  scheduleNoiseBurst(ctx, target, t0, (2200 + prog * 2200 + passFrac * 650) * hiWarmth, 2.1, snapDur, 0.46 * masterGain, seed);

  const freq = pickScaleFrequency(ev, C_PENTATONIC_MIDI);
  const toneDecay = Math.max(0.032, Math.min(0.24, ev.cutInterval * 1.35 + 0.026));
  scheduleTone(ctx, target, t0, freq, freq, toneDecay, 0.29 * masterGain, 'sine', 0.003);
  scheduleTone(ctx, target, t0, freq * 3.98, freq * 3.98, Math.min(0.055, toneDecay * 0.38), 0.28 * 0.24 * hiWarmth * masterGain, 'sine', 0.0018);
}

function triggerWhoosh(
  ctx: BaseAudioContext,
  target: AudioNode,
  t0: number,
  gapDur: number,
  style: SoundStyle,
): void {
  const dur = Math.max(0.075, Math.min(0.22, gapDur * 0.65));
  const src = ctx.createBufferSource();
  src.buffer = getNoiseBuffer(ctx);

  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.Q.setValueAtTime(style === 'bamboo' ? 3.2 : 2.6, t0);
  bp.frequency.setValueAtTime(style === 'bubble' ? 900 : 680, t0);
  bp.frequency.exponentialRampToValueAtTime(style === 'crystal' ? 2800 : 2200, t0 + dur * 0.45);
  bp.frequency.exponentialRampToValueAtTime(880, t0 + dur);

  const g = ctx.createGain();
  const amp = style === 'crispy-asmr' ? 0.14 : 0.10;
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.linearRampToValueAtTime(amp, t0 + dur * 0.42);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

  src.connect(bp);
  bp.connect(g);
  g.connect(target);
  src.start(t0, 0.05, dur + 0.02);
}

function triggerFinaleChord(
  ctx: BaseAudioContext,
  target: AudioNode,
  t0: number,
  style: SoundStyle,
): void {
  if (style === 'crispy-asmr' || style === 'mute') return;

  const chords: Record<Exclude<SoundStyle, 'crispy-asmr' | 'mute'>, number[]> = {
    bamboo: [74, 81, 86, 91, 93],
    crystal: [72, 79, 83, 86, 91],
    mahjong: [72, 79, 84],
    bubble: [72, 76, 78, 83, 88],
    musical: [72, 79, 86, 88],
  };

  const notes = chords[style];
  notes.forEach((midi, idx) => {
    const start = t0 + idx * 0.036;
    const dur = 1.18 - idx * 0.09;
    const amp = style === 'mahjong' ? 0.075 : 0.11;
    scheduleTone(ctx, target, start, midiToHz(midi), midiToHz(midi), dur, amp, 'sine', 0.008);
  });
}

function createMasterBus(ctx: BaseAudioContext, style: SoundStyle, outputGainVal: number) {
  const compressor = ctx.createDynamicsCompressor();
  compressor.threshold.setValueAtTime(-6, 0);
  compressor.knee.setValueAtTime(10, 0);
  compressor.ratio.setValueAtTime(4.5, 0);
  compressor.attack.setValueAtTime(0.0012, 0);
  compressor.release.setValueAtTime(0.09, 0);

  const master = ctx.createGain();
  master.gain.setValueAtTime(outputGainVal, 0);
  compressor.connect(master);
  master.connect(ctx.destination);

  const inputBus = ctx.createGain();
  inputBus.connect(compressor);

  const wetGain = ctx.createGain();
  wetGain.gain.setValueAtTime(style === 'musical' ? 0 : 0.19, 0);
  const convolver = ctx.createConvolver();
  convolver.buffer = getTabletopImpulse(ctx);
  inputBus.connect(convolver);
  convolver.connect(wetGain);
  wetGain.connect(compressor);

  return { inputBus, master, wetGain };
}

/**
 * Renders the full stereo AudioBuffer offline across `schedule.duration` with sample-accurate
 * timing and studio tabletop early reflections for MP4 AAC muxing.
 */
export async function renderOfflineAudioTrack(
  schedule: TimelineSchedule,
  style: SoundStyle,
  sampleRate = 48000,
): Promise<AudioBuffer | null> {
  if (style === 'mute') return null;

  const totalSamples = Math.ceil(schedule.duration * sampleRate);
  const offline = new OfflineAudioContext(2, totalSamples, sampleRate);
  const { inputBus } = createMasterBus(offline, style, 1.2);

  const events = buildSoundEvents(schedule);
  for (const ev of events) {
    if (ev.time < schedule.duration) {
      triggerSoundEvent(offline, inputBus, ev, ev.time, style);
    }
  }

  return offline.startRendering();
}

/**
 * Sub-millisecond lookahead audio scheduler for real-time preview + instant panel audition.
 */
export class LiveAudioController {
  private ctx: AudioContext | null = null;
  private inputBus: GainNode | null = null;
  private masterGain: GainNode | null = null;
  private wetGain: GainNode | null = null;
  private auditionGain: GainNode | null = null;

  private events: SoundEvent[] = [];
  private style: SoundStyle = 'bamboo';
  private volume = 0.85;
  private lastScheduledTimelineTime = -1;
  private nextEventCursor = 0;

  setSchedule(schedule: TimelineSchedule): void {
    this.events = buildSoundEvents(schedule);
    this.reset(0);
  }

  setStyle(style: SoundStyle): void {
    this.style = style;
    if (this.masterGain && this.wetGain && this.ctx) {
      const targetGain = style === 'mute' ? 0 : this.volume * 1.12;
      this.masterGain.gain.setTargetAtTime(targetGain, this.ctx.currentTime, 0.015);
      this.wetGain.gain.setTargetAtTime(style === 'musical' ? 0 : 0.19, this.ctx.currentTime, 0.02);
    }
  }

  setVolume(vol: number): void {
    this.volume = Math.max(0, Math.min(1, vol));
    if (this.masterGain && this.ctx) {
      const targetGain = this.style === 'mute' ? 0 : this.volume * 1.12;
      this.masterGain.gain.setTargetAtTime(targetGain, this.ctx.currentTime, 0.015);
    }
  }

  unlock(): boolean {
    if (typeof window === 'undefined') return false;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return false;
      this.ctx = new AudioCtx();
      const bus = createMasterBus(
        this.ctx,
        this.style,
        this.style === 'mute' ? 0 : this.volume * 1.12,
      );
      this.inputBus = bus.inputBus;
      this.masterGain = bus.master;
      this.wetGain = bus.wetGain;
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx.state === 'running';
  }

  isUnlocked(): boolean {
    return this.ctx?.state === 'running';
  }

  /**
   * Plays a crisp 2.4-second showcase snippet (heavy chop -> whoosh -> 4-beat -> rapid crescendo -> finale)
   * so users can audition any sound pack right from the sidebar dropdown even while paused.
   */
  audition(style: SoundStyle): void {
    if (style === 'mute') return;
    this.unlock();
    if (!this.ctx || !this.inputBus || !this.wetGain) return;

    const now = this.ctx.currentTime;
    // Smoothly silence any previous audition without clicking
    if (this.auditionGain) {
      const prev = this.auditionGain;
      prev.gain.cancelScheduledValues(now);
      prev.gain.setValueAtTime(prev.gain.value, now);
      prev.gain.linearRampToValueAtTime(0.0001, now + 0.02);
      setTimeout(() => {
        try {
          prev.disconnect();
        } catch {
          // ignore already disconnected
        }
      }, 40);
    }

    this.wetGain.gain.setTargetAtTime(style === 'musical' ? 0 : 0.19, now, 0.01);

    const bus = this.ctx.createGain();
    bus.gain.setValueAtTime(1.0, now);
    bus.connect(this.inputBus);
    this.auditionGain = bus;

    const t0 = now + 0.02;
    const demoEvents: SoundEvent[] = [
      { type: 'strike', time: 0.0, passIndex: 0, round: 1, axis: 'vertical', cutIndex: 0, numCuts: 1, cutInterval: 0.45, pan: 0, accent: 1, globalProgress: 0.06 },
      { type: 'whoosh', time: 0.34, passIndex: 0, round: 1, axis: 'vertical', cutIndex: 0, numCuts: 1, cutInterval: 0.25, pan: 0.2, accent: 0.8, globalProgress: 0.12 },
      // 4 rhythmic cuts
      ...[0, 1, 2, 3].map((i): SoundEvent => ({
        type: 'strike',
        time: 0.54 + i * 0.17,
        passIndex: 4,
        round: 3,
        axis: 'vertical',
        cutIndex: i,
        numCuts: 4,
        cutInterval: 0.17,
        pan: (i / 3 - 0.5) * 0.85,
        accent: i === 0 ? 1 : i === 2 ? 0.85 : 0.72,
        globalProgress: 0.25 + i * 0.05,
      })),
      // 16-cut crisp crescendo sweep
      ...Array.from({ length: 16 }, (_, i): SoundEvent => ({
        type: 'strike',
        time: 1.32 + i * 0.056,
        passIndex: 10,
        round: 6,
        axis: 'horizontal',
        cutIndex: i,
        numCuts: 16,
        cutInterval: 0.056,
        pan: (i / 15 - 0.5) * 1.0,
        accent: i === 0 || i === 15 ? 1 : i % 4 === 0 ? 0.95 : i % 2 === 0 ? 0.76 : 0.64,
        globalProgress: 0.55 + (i / 15) * 0.45,
      })),
      { type: 'finale', time: 1.32 + 16 * 0.056 + 0.04, passIndex: 11, round: 6, axis: 'horizontal', cutIndex: 0, numCuts: 1, cutInterval: 1, pan: 0, accent: 1, globalProgress: 1 },
    ];

    for (const ev of demoEvents) {
      triggerSoundEvent(this.ctx, bus, ev, t0 + ev.time, style);
    }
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
    if (this.style === 'mute' || !this.ctx || !this.inputBus) return;
    if (this.ctx.state !== 'running') return;

    if (currentTimelineTime + 0.05 < this.lastScheduledTimelineTime) {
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
        triggerSoundEvent(this.ctx, this.inputBus, ev, nowAudio + delta, this.style);
      }
      this.nextEventCursor++;
    }

    this.lastScheduledTimelineTime = Math.max(this.lastScheduledTimelineTime, windowEnd);
  }

  dispose(): void {
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
      this.inputBus = null;
      this.masterGain = null;
      this.wetGain = null;
      this.auditionGain = null;
    }
  }
}
