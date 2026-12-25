import type { CutPass, SoundStyle, TimelineSchedule } from './types';

export interface SoundEvent {
  type: 'strike' | 'whoosh' | 'finale';
  time: number;
  passIndex: number;
  round: number;
  axis: 'vertical' | 'horizontal';
  cutIndex: number;
  numCuts: number;
  cutInterval: number;
  /** Stereo pan [-1, +1] matching blade position across the board */
  pan: number;
  /** Musical accent weight [0.55 .. 1.0] for 4/4 rhythmic groove */
  accent: number;
  /** Normalized progress across the entire 30s slicing sequence [0..1] */
  globalProgress: number;
}

// Warm C Major Pentatonic frequencies across 3.5 octaves (C4 -> G7)
// Always consonant, woody, and exhilarating when arpeggiated rapidly
const PENTATONIC_MIDI = [
  60, 62, 64, 67, 69, // C4 D4 E4 G4 A4
  72, 74, 76, 79, 81, // C5 D5 E5 G5 A5
  84, 86, 88, 91, 93, // C6 D6 E6 G6 A6
  96, 98, 100, 103, // C7 D7 E7 G7
];

function midiToHz(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

/**
 * Generates a deterministic white-noise buffer once per AudioContext so
 * crisp blade transients and air whooshes sound organic and identical across preview & export.
 */
const noiseBufferCache = new WeakMap<BaseAudioContext, AudioBuffer>();

function getNoiseBuffer(ctx: BaseAudioContext): AudioBuffer {
  const cached = noiseBufferCache.get(ctx);
  if (cached) return cached;

  const length = Math.floor(ctx.sampleRate * 0.5);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);

  // Deterministic PRNG (Mulberry32) so offline export & live preview share identical crisp timbre
  let seed = 0x51a7c3e9;
  for (let i = 0; i < length; i++) {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    const rnd = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    data[i] = rnd * 2 - 1;
  }

  noiseBufferCache.set(ctx, buffer);
  return buffer;
}

/**
 * Extracts every single knife strike, 90° knife rotation swish, and completion cadence
 * directly from the deterministic TimelineSchedule — guaranteeing 100% A/V lock.
 */
export function buildSoundEvents(schedule: TimelineSchedule): SoundEvent[] {
  const events: SoundEvent[] = [];
  const { passes } = schedule;
  const totalPasses = passes.length;

  for (let pIdx = 0; pIdx < totalPasses; pIdx++) {
    const pass: CutPass = passes[pIdx];

    for (let i = 0; i < pass.numCuts; i++) {
      const time = pass.firstCutTime + i * pass.cutInterval;
      const frac = pass.numCuts > 1 ? i / (pass.numCuts - 1) : 0.5;
      const globalProgress = (pIdx + frac) / totalPasses;

      // 4/4 metrical accent pattern so multi-cut passes have an unmistakable rhythmic pulse
      let accent = 1.0;
      if (pass.numCuts === 2) {
        accent = i === 0 ? 1.0 : 0.88;
      } else if (pass.numCuts >= 4) {
        if (i === 0 || i === pass.numCuts - 1) {
          accent = 1.0;
        } else if (i % 4 === 0) {
          accent = 0.94;
        } else if (i % 2 === 0) {
          accent = 0.78;
        } else {
          accent = 0.64;
        }
      }

      // Vertical cuts pan naturally left -> right with the knife; horizontal cuts stay centered with subtle stereo width
      const pan =
        pass.axis === 'vertical'
          ? (frac - 0.5) * 1.1
          : ((i % 2 === 0 ? -1 : 1) * 0.14);

      events.push({
        type: 'strike',
        time,
        passIndex: pIdx,
        round: pass.round,
        axis: pass.axis,
        cutIndex: i,
        numCuts: pass.numCuts,
        cutInterval: pass.cutInterval,
        pan,
        accent,
        globalProgress,
      });
    }

    // Subtle metallic-air whoosh during the 90° knife swing between consecutive passes
    const next = passes[pIdx + 1];
    if (next) {
      const gapMid = (pass.endTime + next.startTime) * 0.5;
      events.push({
        type: 'whoosh',
        time: Math.max(0, gapMid - 0.06),
        passIndex: pIdx,
        round: pass.round,
        axis: pass.axis,
        cutIndex: 0,
        numCuts: 1,
        cutInterval: next.startTime - pass.endTime,
        pan: pass.axis === 'vertical' ? 0.25 : -0.25,
        accent: 0.8,
        globalProgress: (pIdx + 1) / totalPasses,
      });
    }
  }

  // Warm rewarding resolution chime right as the final cut finishes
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

/**
 * Picks a musical pentatonic pitch for a strike:
 * - Rises progressively across rounds (building anticipation)
 * - Sweeps gracefully up a melodic phrase within each pass
 * - Horizontal passes answer vertical passes a harmonic step brighter (call & response!)
 */
function pickStrikeFrequency(ev: SoundEvent): number {
  const frac = ev.numCuts > 1 ? ev.cutIndex / (ev.numCuts - 1) : 0;

  if (ev.numCuts === 1) {
    // Round 1: C4 (vertical) -> G4 (horizontal) — iconic resonant 5th interval!
    return midiToHz(ev.axis === 'vertical' ? 60 : 67);
  }
  if (ev.numCuts === 2) {
    // Round 2: C4 -> E4 (vertical), G4 -> C5 (horizontal)
    const notes = ev.axis === 'vertical' ? [60, 64] : [67, 72];
    return midiToHz(notes[ev.cutIndex % 2]);
  }
  if (ev.numCuts === 4) {
    // Round 3: rising pentatonic 4-note motif + bright answering motif
    const notes = ev.axis === 'vertical' ? [62, 64, 67, 69] : [67, 69, 72, 74];
    return midiToHz(notes[ev.cutIndex % 4]);
  }
  if (ev.numCuts === 8) {
    // Round 4: two 4-note rhythmic climbing phrases
    const baseOffset = ev.axis === 'vertical' ? 2 : 5;
    const degree = baseOffset + Math.floor((ev.cutIndex / 7) * 6);
    const midi = PENTATONIC_MIDI[Math.min(PENTATONIC_MIDI.length - 1, degree)];
    return midiToHz(midi);
  }

  // Dense passes (16, 32, 64, 128 cuts): silky rising pentatonic cascade with subtle rhythmic wave
  const roundBase = Math.min(9, 4 + (ev.round - 5) * 2 + (ev.axis === 'horizontal' ? 1 : 0));
  const span = Math.min(PENTATONIC_MIDI.length - 1 - roundBase, 8);
  // Blend linear climb with gentle 4-step rhythmic undulation for hypnotic musicality
  const wave = Math.sin(ev.cutIndex * (Math.PI / 2)) * 0.35;
  const idx = Math.round(
    Math.max(0, Math.min(PENTATONIC_MIDI.length - 1, roundBase + frac * span + wave)),
  );
  return midiToHz(PENTATONIC_MIDI[idx]);
}

/**
 * Triggers a single sound event at exact WebAudio hardware time `when`.
 */
export function triggerSoundEvent(
  ctx: BaseAudioContext,
  destination: AudioNode,
  ev: SoundEvent,
  when: number,
  style: SoundStyle,
): void {
  if (style === 'mute') return;
  const t0 = Math.max(ctx.currentTime, when);

  // Stereo panner for spatial blade movement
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
    if (style === 'musical') {
      triggerFinaleChord(ctx, target, t0);
    }
    return;
  }

  // --- STRIKE SYNTHESIS ---
  // Automatically tighten decay & trim gain slightly as strike rate increases so 64-cut rolls stay crystal clear!
  const densityGain =
    ev.numCuts >= 128
      ? 0.42
      : ev.numCuts >= 64
        ? 0.52
        : ev.numCuts >= 32
          ? 0.65
          : ev.numCuts >= 16
            ? 0.78
            : 1.0;

  const masterGain = ev.accent * densityGain;

  // 1. Tactile Cutting-Board + Chocolate "Thock" (woody low-mid body impact)
  {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'triangle';

    // Deeper thud on big thick blocks, tighter snappier tap on fine micro-blocks
    const startFreq = 260 + ev.globalProgress * 220 + (ev.accent > 0.9 ? 25 : 0);
    const endFreq = 72 + ev.globalProgress * 95;
    const bodyDur = Math.max(0.018, Math.min(0.068, ev.cutInterval * 0.72));

    osc.frequency.setValueAtTime(startFreq, t0);
    osc.frequency.exponentialRampToValueAtTime(endFreq, t0 + bodyDur);

    const thockAmp = (style === 'asmr' ? 0.64 : 0.44) * masterGain;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(thockAmp, t0 + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + bodyDur + 0.012);

    osc.connect(g);
    g.connect(target);
    osc.start(t0);
    osc.stop(t0 + bodyDur + 0.02);
  }

  // 2. Crisp Chocolate/Blade "Snick / Crack" transient (bandpass-filtered noise)
  {
    const src = ctx.createBufferSource();
    src.buffer = getNoiseBuffer(ctx);

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    // Rise subtly in brightness across the pass and across rounds
    const passFrac = ev.numCuts > 1 ? ev.cutIndex / (ev.numCuts - 1) : 0.5;
    const centerFreq = 2200 + ev.globalProgress * 2400 + passFrac * 700;
    bp.frequency.setValueAtTime(centerFreq, t0);
    bp.Q.setValueAtTime(style === 'asmr' ? 1.5 : 2.1, t0);

    const snapDur = Math.max(0.009, Math.min(0.032, ev.cutInterval * 0.45));
    const g = ctx.createGain();
    const snapAmp = (style === 'asmr' ? 0.72 : 0.46) * masterGain;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(snapAmp, t0 + 0.0012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + snapDur);

    // Random offset into deterministic buffer per strike so consecutive strikes sound organic (no machine-gun phasing)
    const offset = ((ev.passIndex * 31 + ev.cutIndex * 17) % 37) * 0.01;
    src.connect(bp);
    bp.connect(g);
    g.connect(target);
    src.start(t0, offset, snapDur + 0.01);
  }

  // 3. Woody Marimba / Kalimba Musical Cadence Layer
  if (style === 'musical') {
    const freq = pickStrikeFrequency(ev);
    const toneDecay = Math.max(0.045, Math.min(0.24, ev.cutInterval * 1.35 + 0.035));

    // Fundamental warm woody sine
    const osc1 = ctx.createOscillator();
    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(freq, t0);

    const g1 = ctx.createGain();
    const toneAmp = 0.28 * masterGain;
    g1.gain.setValueAtTime(0.0001, t0);
    g1.gain.linearRampToValueAtTime(toneAmp, t0 + 0.003);
    g1.gain.exponentialRampToValueAtTime(0.0001, t0 + toneDecay);

    osc1.connect(g1);
    g1.connect(target);
    osc1.start(t0);
    osc1.stop(t0 + toneDecay + 0.015);

    // Classic marimba 4th-harmonic wooden overtone (3.98x freq, crisp short ping)
    if (freq * 3.98 < ctx.sampleRate * 0.44) {
      const osc2 = ctx.createOscillator();
      osc2.type = 'sine';
      osc2.frequency.setValueAtTime(freq * 3.98, t0);

      const g2 = ctx.createGain();
      const overtoneDur = Math.min(0.055, toneDecay * 0.38);
      g2.gain.setValueAtTime(0.0001, t0);
      g2.gain.linearRampToValueAtTime(toneAmp * 0.24, t0 + 0.0018);
      g2.gain.exponentialRampToValueAtTime(0.0001, t0 + overtoneDur);

      osc2.connect(g2);
      g2.connect(target);
      osc2.start(t0);
      osc2.stop(t0 + overtoneDur + 0.01);
    }
  } else if (style === 'asmr') {
    // Subtle natural woodblock pitch resonance (gives gentle ASMR rising cadence without obvious melody)
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    const passFrac = ev.numCuts > 1 ? ev.cutIndex / (ev.numCuts - 1) : 0;
    const woodFreq = 520 + ev.globalProgress * 680 + passFrac * 180;
    osc.frequency.setValueAtTime(woodFreq, t0);

    const woodDur = Math.max(0.016, Math.min(0.052, ev.cutInterval * 0.55));
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(0.14 * masterGain, t0 + 0.0015);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + woodDur);

    osc.connect(g);
    g.connect(target);
    osc.start(t0);
    osc.stop(t0 + woodDur + 0.01);
  }
}

function triggerWhoosh(
  ctx: BaseAudioContext,
  target: AudioNode,
  t0: number,
  gapDur: number,
  style: SoundStyle,
): void {
  const dur = Math.max(0.10, Math.min(0.22, gapDur * 0.65));
  const src = ctx.createBufferSource();
  src.buffer = getNoiseBuffer(ctx);

  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.Q.setValueAtTime(2.6, t0);
  bp.frequency.setValueAtTime(650, t0);
  bp.frequency.exponentialRampToValueAtTime(2100, t0 + dur * 0.45);
  bp.frequency.exponentialRampToValueAtTime(850, t0 + dur);

  const g = ctx.createGain();
  const amp = style === 'asmr' ? 0.14 : 0.095;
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
): void {
  // Warm, gentle Cmaj9 wooden harp bloom (C5, G5, D6, E6)
  const chordMidi = [72, 79, 86, 88];
  chordMidi.forEach((midi, idx) => {
    const start = t0 + idx * 0.038;
    const dur = 1.25 - idx * 0.1;

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(midiToHz(midi), start);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, start);
    g.gain.linearRampToValueAtTime(0.11, start + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, start + dur);

    osc.connect(g);
    g.connect(target);
    osc.start(start);
    osc.stop(start + dur + 0.02);
  });
}

/**
 * Renders the full 30.00-second stereo AudioBuffer offline with sample-accurate
 * timing for MP4 muxing via WebCodecs AudioEncoder.
 */
export async function renderOfflineAudioTrack(
  schedule: TimelineSchedule,
  style: SoundStyle,
  sampleRate = 48000,
): Promise<AudioBuffer | null> {
  if (style === 'mute') return null;

  const totalSamples = Math.ceil(schedule.duration * sampleRate);
  const offline = new OfflineAudioContext(2, totalSamples, sampleRate);

  const compressor = offline.createDynamicsCompressor();
  compressor.threshold.setValueAtTime(-6, 0);
  compressor.knee.setValueAtTime(10, 0);
  compressor.ratio.setValueAtTime(4.5, 0);
  compressor.attack.setValueAtTime(0.0015, 0);
  compressor.release.setValueAtTime(0.10, 0);

  const master = offline.createGain();
  master.gain.setValueAtTime(1.22, 0);

  compressor.connect(master);
  master.connect(offline.destination);

  const events = buildSoundEvents(schedule);
  for (const ev of events) {
    if (ev.time < schedule.duration) {
      triggerSoundEvent(offline, compressor, ev, ev.time, style);
    }
  }

  return offline.startRendering();
}

/**
 * Sub-millisecond lookahead audio scheduler for real-time browser preview.
 * Prevents dropped or jittery hits even at 64/128 cuts per pass!
 */
export class LiveAudioController {
  private ctx: AudioContext | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private masterGain: GainNode | null = null;

  private events: SoundEvent[] = [];
  private style: SoundStyle = 'musical';
  private volume = 0.85;
  private lastScheduledTimelineTime = -1;
  private nextEventCursor = 0;

  setSchedule(schedule: TimelineSchedule): void {
    this.events = buildSoundEvents(schedule);
    this.reset(0);
  }

  setStyle(style: SoundStyle): void {
    this.style = style;
    if (this.masterGain && this.ctx) {
      const targetGain = style === 'mute' ? 0 : this.volume;
      this.masterGain.gain.setTargetAtTime(targetGain, this.ctx.currentTime, 0.015);
    }
  }

  setVolume(vol: number): void {
    this.volume = Math.max(0, Math.min(1, vol));
    if (this.masterGain && this.ctx) {
      const targetGain = this.style === 'mute' ? 0 : this.volume;
      this.masterGain.gain.setTargetAtTime(targetGain, this.ctx.currentTime, 0.015);
    }
  }

  /**
   * Call on any user interaction (Play, click, drag) to unlock browser WebAudio policy.
   */
  unlock(): boolean {
    if (typeof window === 'undefined') return false;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return false;
      this.ctx = new AudioCtx();

      this.compressor = this.ctx.createDynamicsCompressor();
      this.compressor.threshold.setValueAtTime(-6, this.ctx.currentTime);
      this.compressor.knee.setValueAtTime(10, this.ctx.currentTime);
      this.compressor.ratio.setValueAtTime(4.5, this.ctx.currentTime);
      this.compressor.attack.setValueAtTime(0.0015, this.ctx.currentTime);
      this.compressor.release.setValueAtTime(0.10, this.ctx.currentTime);

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.setValueAtTime(
        this.style === 'mute' ? 0 : this.volume * 1.15,
        this.ctx.currentTime,
      );

      this.compressor.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);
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
   * Resets internal event cursor on seek, pause, or loop restart.
   */
  reset(timelineTime: number): void {
    this.lastScheduledTimelineTime = timelineTime - 0.0005;
    // Binary/linear advance to first event strictly after timelineTime
    let idx = 0;
    while (idx < this.events.length && this.events[idx].time < timelineTime - 0.0005) {
      idx++;
    }
    this.nextEventCursor = idx;
  }

  /**
   * Called every animation frame during playback. Schedules all events within
   * a 45ms lookahead window onto the hardware WebAudio clock for zero jitter.
   */
  update(currentTimelineTime: number): void {
    if (this.style === 'mute' || !this.ctx || !this.compressor) return;
    if (this.ctx.state !== 'running') return;

    // Handle loop wraparound or backward jump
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
        triggerSoundEvent(this.ctx, this.compressor, ev, nowAudio + delta, this.style);
      }
      this.nextEventCursor++;
    }

    this.lastScheduledTimelineTime = Math.max(this.lastScheduledTimelineTime, windowEnd);
  }

  dispose(): void {
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
      this.compressor = null;
      this.masterGain = null;
    }
  }
}
