import {
  DEFAULT_VIDEO_DURATION,
  type CutPass,
  type GridResolution,
  type KnifeMotionStyle,
  type TimelineSchedule,
  type TimelineState,
  type VideoDuration,
} from './types';

export const SLAB_SIZE = 4.0;
export const SLAB_HALF = SLAB_SIZE / 2;
export const SLAB_HEIGHT = 0.26;
export const FIXED_VIDEO_DURATION = DEFAULT_VIDEO_DURATION;

export interface MotionPresetMeta {
  id: KnifeMotionStyle;
  label: string;
  shortLabel: string;
  desc: string;
}

export const MOTION_PRESETS: readonly MotionPresetMeta[] = [
  {
    id: 'draw-slice',
    label: '推拉片切（默认）',
    shortLabel: '推拉片切',
    desc: '手腕前探落刃后丝滑后拉，切缝逐段拉链式切开',
  },
  {
    id: 'rock-chop',
    label: '主厨摇切',
    shortLabel: '主厨摇切',
    desc: '刀尖贴远端为支点，手掌高抬 25° 半月弧滚切',
  },
  {
    id: 'press-cut',
    label: '甜品稳压',
    shortLabel: '甜品稳压',
    desc: '轻触表层顿挫 70ms 感受阻力，再两段脆压切透',
  },
  {
    id: 'chef-tap',
    label: '厨师连剁',
    shortLabel: '厨师连剁',
    desc: '右肘圆心自然微弧移位 + 4/4 强拍手腕弹性快剁',
  },
  {
    id: 'score-glide',
    label: '斜刃轻划',
    shortLabel: '斜刃轻划',
    desc: '刀身侧倾 14° 斜刃入刀，刃尖渐进划切挑腕收尾',
  },
];

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smoothstep(t: number): number {
  const c = clamp(t, 0, 1);
  return c * c * (3 - 2 * c);
}

function easeInOutCubic(t: number): number {
  const c = clamp(t, 0, 1);
  return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
}

function easeInCubic(t: number): number {
  const c = clamp(t, 0, 1);
  return c * c * c;
}

function easeOutCubic(t: number): number {
  const c = clamp(t, 0, 1);
  return 1 - Math.pow(1 - c, 3);
}

function cutHash(passIdx: number, cutIdx: number, salt: number): number {
  const x = Math.sin(passIdx * 127.1 + cutIdx * 311.7 + salt * 74.7) * 43758.5453123;
  return (x - Math.floor(x)) * 2 - 1;
}

function handBreath(t: number): number {
  return (
    0.52 * Math.sin(t * 5.2 + 0.4) +
    0.31 * Math.sin(t * 9.3 + 1.7) +
    0.17 * Math.sin(t * 14.1 + 2.9)
  );
}

function flourishOvershoot(u: number): number {
  const c = clamp(u, 0, 1);
  if (c < 0.13) {
    return -0.032 * Math.sin((c / 0.13) * Math.PI);
  }
  const p = (c - 0.13) / 0.87;
  const raw = (x: number) => 1 - Math.exp(-6.4 * x) * Math.cos(x * Math.PI * 1.45);
  const endErr = raw(1) - 1;
  return raw(p) - p * endErr;
}

interface RoundProfile {
  passDuration: number;
  rotateGap: number;
  splitDuration: number;
  isSweepMode: boolean;
}

// Option A: Front-fast, back-slow pure concave weights calibrated for 30s–60s (default 45s).
// Increasing passDuration ratios guarantee strictly decreasing acceleration multipliers from R1 to R8,
// giving brisk opening momentum and luxurious visual & tactile breathing room at 64/128/256 precision.
const CONCAVE_ROUND_PROFILES: RoundProfile[] = [
  { passDuration: 0.88, rotateGap: 0.60, splitDuration: 0.17, isSweepMode: false }, // R1 (1 cut)
  { passDuration: 0.92, rotateGap: 0.54, splitDuration: 0.15, isSweepMode: false }, // R2 (2 cuts)
  { passDuration: 1.06, rotateGap: 0.48, splitDuration: 0.13, isSweepMode: false }, // R3 (4 cuts)
  { passDuration: 1.32, rotateGap: 0.42, splitDuration: 0.11, isSweepMode: false }, // R4 (8 cuts)
  { passDuration: 1.66, rotateGap: 0.37, splitDuration: 0.09, isSweepMode: true },  // R5 (16 cuts)
  { passDuration: 2.34, rotateGap: 0.33, splitDuration: 0.08, isSweepMode: true },  // R6 (32 cuts)
  { passDuration: 3.48, rotateGap: 0.30, splitDuration: 0.07, isSweepMode: true },  // R7 (64 cuts)
  { passDuration: 5.42, rotateGap: 0.28, splitDuration: 0.06, isSweepMode: true },  // R8 (128 cuts)
];

const SOFT_CAP_KNEE_HZ = 24.0;
const MAX_PEAK_RHYTHM_HZ = 37.7;
const SOFT_CAP_SHAPE_P = 2.8;
const VH_PASS_TILT = 0.035; // H pass ~7% brisker than V pass -> all 12/14/16 passes strictly accelerate

/**
 * C1-smooth concave soft-saturation ceiling:
 * Identity up to knee (24 Hz), then smoothly bends with strictly positive slope and
 * strictly decreasing acceleration toward the 37.7 Hz asymptote.
 */
export function softCapRhythmHz(
  rawHz: number,
  knee = SOFT_CAP_KNEE_HZ,
  ceiling = MAX_PEAK_RHYTHM_HZ,
  shapeP = SOFT_CAP_SHAPE_P,
): number {
  if (rawHz <= knee) return rawHz;
  const span = ceiling - knee;
  const x = rawHz - knee;
  return knee + span * (1 - Math.pow(1 + x / (shapeP * span), -shapeP));
}

/**
 * Maps a strike index within a pass to normalized progress tau in [0, 1].
 * When accel > 0, early strikes are slightly wider and late strikes slightly tighter
 * (~11.6% seamless intra-pass accelerando) while keeping exact blade/pan spatial lock.
 */
export function mapRhythmStrikeProgress(index: number, count: number, accel: number): number {
  if (count <= 1) return 0;
  const s = clamp(index / (count - 1), 0, 1);
  if (accel <= 1e-6) return s;
  return clamp(s + accel * s * (1 - s), 0, 1);
}

/** Analytical inverse of mapRhythmStrikeProgress for phase-locked knife & camera sync. */
export function unmapRhythmStrikeProgress(tau: number, accel: number): number {
  const c = clamp(tau, 0, 1);
  if (accel <= 1e-6) return c;
  const b = 1 + accel;
  const disc = Math.max(0, b * b - 4 * accel * c);
  return clamp((b - Math.sqrt(disc)) / (2 * accel), 0, 1);
}

export function buildTimelineSchedule(
  maxGrid: GridResolution,
  durationSec: VideoDuration = DEFAULT_VIDEO_DURATION,
): TimelineSchedule {
  const rounds = Math.round(Math.log2(maxGrid));
  const outroHoldSec = clamp(durationSec * 0.065, 2.0, 3.8);
  const cuttingWindowSec = Math.max(1.0, durationSec - outroHoldSec);

  // Nonlinear duration elasticity anchored at 45s default (-1 at 30s, 0 at 45s, +1 at 60s):
  // Absorbs extra time gracefully into early/mid breathing room & gaps on 60s while keeping 30s crisp.
  const durNorm = (durationSec - DEFAULT_VIDEO_DURATION) / 15;
  const roundWeights: Array<{ pass: number; gap: number; profile: RoundProfile }> = [];
  let rawCuttingTotal = 0;
  for (let r = 0; r < rounds; r++) {
    const profile = CONCAVE_ROUND_PROFILES[Math.min(r, CONCAVE_ROUND_PROFILES.length - 1)];
    const pNorm = r / Math.max(1, rounds - 1);
    const pw = profile.passDuration * (1 + 0.10 * durNorm * (1 - 1.5 * pNorm));
    const gw = profile.rotateGap * (1 + 0.08 * durNorm);
    roundWeights.push({ pass: pw, gap: gw, profile });
    rawCuttingTotal += pw * 2;
    rawCuttingTotal += r < rounds - 1 ? gw * 2 : gw;
  }
  const timeScale = cuttingWindowSec / rawCuttingTotal;

  const passes: CutPass[] = [];
  const milestones: Array<{ label: string; time: number }> = [{ label: '1×1', time: 0 }];

  let cursor = 0.0;
  let cols = 1;
  let rows = 1;
  let prevPassHz = 0;

  for (let r = 0; r < rounds; r++) {
    const { pass: passWeight, gap: gapWeight, profile } = roundWeights[r];
    const basePassDur = passWeight * timeScale;
    const rotateGap = gapWeight * timeScale;
    const baseSplitDur = profile.splitDuration * clamp(timeScale, 0.45, 1.35);

    for (let dirIdx = 0; dirIdx < 2; dirIdx++) {
      const axis: 'vertical' | 'horizontal' = dirIdx === 0 ? 'vertical' : 'horizontal';
      const colsBefore = cols;
      const rowsBefore = rows;
      const colsAfter = axis === 'vertical' ? cols * 2 : cols;
      const rowsAfter = axis === 'horizontal' ? rows * 2 : rows;
      const numCuts = axis === 'vertical' ? colsBefore : rowsBefore;

      // V pass takes +3.5%, H pass takes -3.5% (~7% brisker) -> zero same-tempo staircase plateau
      const passDur = basePassDur * (dirIdx === 0 ? 1 + VH_PASS_TILT : 1 - VH_PASS_TILT);
      const startTime = cursor;
      const endTime = cursor + passDur;

      let firstCutTime: number;
      let lastCutTime: number;
      let cutInterval: number;

      if (numCuts === 1) {
        firstCutTime = startTime + (r === 0 && dirIdx === 0 ? passDur * 0.56 : passDur * 0.44);
        lastCutTime = firstCutTime;
        cutInterval = 1.0;
      } else if (!profile.isSweepMode) {
        const slot = passDur / numCuts;
        firstCutTime = startTime + slot * 0.48;
        cutInterval = slot;
        lastCutTime = firstCutTime + (numCuts - 1) * cutInterval;
      } else {
        const margin = Math.min(0.06, passDur * 0.03);
        firstCutTime = startTime + margin;
        lastCutTime = endTime - margin;
        cutInterval = (lastCutTime - firstCutTime) / (numCuts - 1);
      }

      const sweepSpan = Math.max(0.001, lastCutTime - firstCutTime);
      const rawHz =
        numCuts === 1
          ? 1 / Math.max(0.001, passDur)
          : !profile.isSweepMode
            ? numCuts / Math.max(0.001, passDur)
            : (numCuts - 1) / sweepSpan;

      let rhythmCuts = numCuts;
      let rhythmInterval = cutInterval;
      if (numCuts > 8 && rawHz > SOFT_CAP_KNEE_HZ) {
        const targetHz = softCapRhythmHz(rawHz);
        rhythmCuts = Math.min(numCuts, Math.max(2, Math.floor(sweepSpan * targetHz + 1e-6) + 1));
        // Monotonicity quantization guard: ensure every pass strictly accelerates over the previous
        while (
          rhythmCuts < numCuts &&
          (rhythmCuts - 1) / sweepSpan <= prevPassHz * 1.006 &&
          rhythmCuts / sweepSpan <= MAX_PEAK_RHYTHM_HZ
        ) {
          rhythmCuts++;
        }
        rhythmInterval = rhythmCuts > 1 ? sweepSpan / (rhythmCuts - 1) : 1.0;
      }

      const effectiveHz = numCuts === 1 ? rawHz : (rhythmCuts - 1) / sweepSpan;
      prevPassHz = effectiveHz;

      // Subtle intra-pass accelerando on high-density sweeps, strictly bounded so peak instant Hz <= 37.7 Hz
      let rhythmAccel = 0;
      if (profile.isSweepMode && rhythmCuts >= 16) {
        const maxSafeAccel = Math.max(0, 1 - effectiveHz / MAX_PEAK_RHYTHM_HZ);
        rhythmAccel = Math.min(0.055, maxSafeAccel);
      }

      const isVeryLastPass = r === rounds - 1 && dirIdx === 1;
      const gapAfterPass = isVeryLastPass ? outroHoldSec : rotateGap;
      const availableAfterLastCut = (endTime - lastCutTime) + gapAfterPass;
      const splitDur = Math.min(baseSplitDur, Math.max(0.015, availableAfterLastCut - 0.02));

      passes.push({
        index: passes.length,
        round: r + 1,
        axis,
        colsBefore,
        rowsBefore,
        colsAfter,
        rowsAfter,
        numCuts,
        startTime,
        firstCutTime,
        cutInterval,
        rhythmCuts,
        rhythmInterval,
        rhythmAccel,
        lastCutTime,
        endTime,
        splitDuration: splitDur,
        texBeforeKey: `${colsBefore}x${rowsBefore}`,
        texAfterKey: `${colsAfter}x${rowsAfter}`,
        isSweepMode: profile.isSweepMode,
      });

      cols = colsAfter;
      rows = rowsAfter;
      cursor = endTime + (isVeryLastPass ? 0 : rotateGap);
    }

    const doneTime = r === rounds - 1 ? cursor + 0.15 : cursor - rotateGap * 0.45;
    if (cols === 2 || cols === 8 || cols === 32 || cols === 64 || cols === 128 || cols === 256) {
      milestones.push({ label: `${cols}×${rows}`, time: Math.min(durationSec, doneTime) });
    }
  }

  return {
    passes,
    duration: durationSec,
    maxGrid,
    milestones,
  };
}

function cutIndexToWorldCoord(cutIdx: number, numCuts: number): number {
  const u = (cutIdx + 0.5) / numCuts;
  return (u - 0.5) * SLAB_SIZE;
}

/**
 * Computes progressive unzip delay (seconds from far edge -> near edge) per pass & cutting school,
 * strictly bounded so every cell finishes splitting before the next pass handoff.
 */
function computeSliceZipDelay(
  pass: CutPass,
  nextPass: CutPass | undefined,
  style: KnifeMotionStyle,
): number {
  const afterWindow = nextPass
    ? (nextPass.startTime - pass.lastCutTime) * 0.72 - pass.splitDuration
    : 0.45;
  const maxSafe = Math.max(0.0, afterWindow);

  let desired: number;
  if (pass.numCuts === 1) {
    const dur = Math.max(0.15, pass.endTime - pass.firstCutTime);
    if (style === 'draw-slice' || style === 'score-glide') desired = Math.min(0.32, dur * 0.52);
    else if (style === 'rock-chop') desired = Math.min(0.20, dur * 0.34);
    else desired = Math.min(0.06, dur * 0.12);
  } else if (!pass.isSweepMode) {
    const slot = pass.cutInterval;
    if (style === 'draw-slice' || style === 'score-glide') desired = Math.min(0.24, slot * 0.38);
    else if (style === 'rock-chop') desired = Math.min(0.15, slot * 0.25);
    else desired = Math.min(0.05, slot * 0.10);
  } else {
    // High-density rapid sweeps stay crisp & directional without lagging behind
    if (style === 'draw-slice' || style === 'score-glide') {
      desired = Math.min(0.075, pass.cutInterval * 1.15);
    } else if (style === 'rock-chop') {
      desired = Math.min(0.045, pass.cutInterval * 0.75);
    } else {
      desired = Math.min(0.022, pass.cutInterval * 0.4);
    }
  }

  return clamp(desired, 0.0, maxSafe);
}

interface KnifeLocalPose {
  x: number;
  y: number;
  z: number;
  rotY: number;
  pitch: number;
  roll: number;
  yawDrift: number;
  drawOffset: number;
  pivotZ: number;
  impactEnergy: number;
}

/**
 * Evaluates authentic real-human biomechanics for all 5 cutting schools.
 * Convention: negative `pitch` lifts the handle/hand (+Z) UP toward the overhead camera;
 * positive `pitch` dips the handle/heel downward!
 */
function evaluateKnifeInPass(
  pass: CutPass,
  t: number,
  style: KnifeMotionStyle,
): KnifeLocalPose {
  const isV = pass.axis === 'vertical';
  const rotY = isV ? 0 : Math.PI / 2;

  const restY = SLAB_HEIGHT + 0.72;
  const strikeY = SLAB_HEIGHT - 0.02;

  let coord = 0;
  let y = restY;
  let pitch = 0;
  let roll = 0;
  let yawDrift = 0;
  let drawOffset = 0;
  let pivotZ = 0;
  let impactEnergy = 0;

  if (pass.numCuts === 1) {
    // --- SINGLE BIG OPENING CUT (Round 1 V & H) ---
    coord = 0;
    const preDur = Math.max(0.001, pass.firstCutTime - pass.startTime);
    const postDur = Math.max(0.001, pass.endTime - pass.firstCutTime);

    if (style === 'draw-slice' || style === 'score-glide') {
      // Reach forward-up (-Z), sink blade into far edge at tCut, then draw smoothly back (+Z) as seam unzips!
      const isScore = style === 'score-glide';
      const baseRoll = isScore ? 0.24 : 0.02;
      const reachForward = isScore ? -0.78 : -0.88;
      const pullBack = isScore ? 0.72 : 0.80;

      if (t <= pass.firstCutTime) {
        const u = clamp((t - pass.startTime) / preDur, 0, 1);
        if (u < 0.58) {
          const a = easeInOutCubic(u / 0.58);
          y = lerp(restY, restY + 0.08, Math.sin(a * Math.PI));
          drawOffset = lerp(0.15, reachForward, a);
          pitch = lerp(-0.08, isScore ? -0.18 : -0.14, a);
          roll = lerp(0.04, baseRoll, a);
        } else {
          const d = (u - 0.58) / 0.42;
          const snap = Math.pow(d, 2.5);
          y = lerp(restY, strikeY, snap);
          drawOffset = reachForward;
          pitch = lerp(isScore ? -0.18 : -0.14, isScore ? -0.12 : -0.06, snap);
          roll = baseRoll;
        }
      } else {
        const u = clamp((t - pass.firstCutTime) / postDur, 0, 1);
        if (u < 0.62) {
          // Silky sustained draw-pull matching progressive unzip cut seam!
          const p = u / 0.62;
          const drawE = easeInOutCubic(p);
          y = strikeY;
          drawOffset = lerp(reachForward, pullBack, drawE);
          pitch = lerp(isScore ? -0.12 : -0.06, isScore ? -0.06 : 0.04, drawE);
          roll = baseRoll;
          impactEnergy = p < 0.2 ? Math.exp(-p * 18) * 0.65 : 0.14 * Math.sin(p * Math.PI);
        } else {
          const l = (u - 0.62) / 0.38;
          const lift = 1 - Math.pow(1 - l, 2.4);
          y = lerp(strikeY, restY, lift);
          drawOffset = lerp(pullBack, 0.20, easeInOutCubic(l));
          pitch = lerp(0.04, -0.14, Math.sin(l * Math.PI));
          roll = lerp(baseRoll, 0.09, Math.sin(l * Math.PI));
        }
      }
    } else if (style === 'rock-chop') {
      // Tip stays low near far edge as physical fulcrum (pivotZ = -2.05); handle & hand lift ~26 deg (-0.45 rad) and rock down!
      pivotZ = -2.05;
      if (t <= pass.firstCutTime) {
        const u = clamp((t - pass.startTime) / preDur, 0, 1);
        if (u < 0.54) {
          const a = easeInOutCubic(u / 0.54);
          y = lerp(SLAB_HEIGHT + 0.16, SLAB_HEIGHT + 0.04, a);
          pitch = lerp(-0.18, -0.45, a); // Handle/hand rises dramatically!
          drawOffset = lerp(0.12, -0.24, a);
          roll = -0.03 * Math.sin(a * Math.PI);
        } else {
          const d = (u - 0.54) / 0.46;
          const rock = Math.pow(d, 2.4);
          y = lerp(SLAB_HEIGHT + 0.04, strikeY, rock);
          pitch = lerp(-0.45, 0.02, rock); // Smooth crescent heel-drop!
          drawOffset = lerp(-0.24, 0.26, rock);
        }
      } else {
        const u = clamp((t - pass.firstCutTime) / postDur, 0, 1);
        impactEnergy = Math.exp(-u * 12) * 0.9;
        if (u < 0.26) {
          const r = u / 0.26;
          y = strikeY;
          pitch = 0.03 * Math.exp(-r * 4);
          drawOffset = 0.26 + 0.05 * r;
        } else {
          const l = (u - 0.26) / 0.74;
          const lift = 1 - Math.pow(1 - l, 2.2);
          y = lerp(strikeY, SLAB_HEIGHT + 0.18, lift);
          pitch = lerp(0.0, -0.24, lift);
          drawOffset = lerp(0.31, 0.10, easeInOutCubic(l));
          roll = 0.08 * Math.sin(l * Math.PI);
        }
      }
    } else if (style === 'press-cut') {
      // Deliberate patissier touch-down pause (70ms feeling crisp shell resistance), then heavy decisive press-through!
      if (t <= pass.firstCutTime) {
        const u = clamp((t - pass.startTime) / preDur, 0, 1);
        if (u < 0.48) {
          // Lower blade deliberately onto top surface of chocolate slab
          const a = easeInOutCubic(u / 0.48);
          y = lerp(restY, SLAB_HEIGHT + 0.12, a);
          pitch = lerp(-0.08, -0.02, a);
          drawOffset = 0.04;
        } else if (u < 0.76) {
          // Tactile 70ms+ hesitation feeling crisp shell before breaking through
          const h = (u - 0.48) / 0.28;
          y = SLAB_HEIGHT + 0.12 - 0.03 * h;
          pitch = -0.02 + 0.02 * h;
          roll = 0.025 * Math.sin(h * Math.PI);
          drawOffset = 0.04;
        } else {
          // Heavy shoulder-weighted snap through the shell!
          const p = (u - 0.76) / 0.24;
          const snap = Math.pow(p, 2.8);
          y = lerp(SLAB_HEIGHT + 0.09, strikeY - 0.02, snap);
          pitch = lerp(0.0, 0.07, snap);
          drawOffset = lerp(0.04, -0.10, snap);
          roll = 0.04 * Math.sin(p * Math.PI);
        }
      } else {
        const u = clamp((t - pass.firstCutTime) / postDur, 0, 1);
        impactEnergy = Math.exp(-u * 11) * 1.15;
        if (u < 0.30) {
          const r = u / 0.30;
          y = strikeY - 0.02 * Math.exp(-r * 5) * Math.cos(r * 12);
          pitch = 0.07 * Math.exp(-r * 4);
          drawOffset = -0.10;
        } else {
          const l = (u - 0.30) / 0.70;
          y = lerp(strikeY, restY, 1 - Math.pow(1 - l, 2.5));
          pitch = -0.09 * Math.sin(l * Math.PI);
          roll = 0.08 * Math.sin(l * Math.PI);
          drawOffset = lerp(-0.10, 0.04, easeInOutCubic(l));
        }
      }
    } else {
      // 'chef-tap': brisk kitchen chop with snappy anticipation & rebound
      if (t <= pass.firstCutTime) {
        const u = clamp((t - pass.startTime) / preDur, 0, 1);
        if (u < 0.56) {
          const a = u / 0.56;
          y = restY + 0.14 * Math.sin(a * Math.PI);
          pitch = -0.13 * Math.sin(a * Math.PI);
          drawOffset = -0.12 * easeInOutCubic(a);
        } else {
          const d = (u - 0.56) / 0.44;
          const snap = Math.pow(d, 3.2);
          y = lerp(restY, strikeY, snap);
          pitch = lerp(-0.08, 0.05, snap);
          drawOffset = lerp(-0.12, 0.14, snap);
        }
      } else {
        const u = clamp((t - pass.firstCutTime) / postDur, 0, 1);
        impactEnergy = Math.exp(-u * 14);
        const l = clamp((u - 0.18) / 0.82, 0, 1);
        y = lerp(strikeY, restY, 1 - Math.pow(1 - l, 2.5));
        pitch = -0.09 * Math.sin(l * Math.PI);
        roll = 0.09 * Math.sin(l * Math.PI);
        drawOffset = lerp(0.14, 0.0, l);
      }
    }
  } else if (!pass.isSweepMode) {
    // --- DISCRETE MULTI-CUT CHOPPING (2, 4, or 8 cuts) ---
    const slot = pass.cutInterval;
    const rel = (t - (pass.firstCutTime - slot * 0.48)) / slot;
    const idx = clamp(Math.floor(rel), 0, pass.numCuts - 1);
    const f = clamp(rel - idx, 0, 1);

    const targetCoord = cutIndexToWorldCoord(idx, pass.numCuts);
    const prevCoord = idx === 0 ? targetCoord : cutIndexToWorldCoord(idx - 1, pass.numCuts);
    const moveDir = targetCoord >= prevCoord ? 1 : -1;

    const hVar = 1 + cutHash(pass.index, idx, 1) * 0.07;
    const yawSeed = cutHash(pass.index, idx, 3) * 0.015;
    const densityScale = pass.numCuts >= 8 ? 0.68 : pass.numCuts >= 4 ? 0.84 : 1.0;

    if (style === 'draw-slice' || style === 'score-glide') {
      const isScore = style === 'score-glide';
      const baseRoll = isScore ? 0.23 : 0.02;
      const reach = (isScore ? -0.64 : -0.74) * densityScale;
      const pull = (isScore ? 0.58 : 0.66) * densityScale;

      if (f < 0.30) {
        // Curved lift-shift to next cut line while reaching forward
        const u = f / 0.30;
        coord = lerp(prevCoord, targetCoord, easeInOutCubic(u));
        y = lerp(restY * 0.86, restY * 0.98, Math.sin(u * Math.PI));
        drawOffset = lerp(pull * 0.4, reach, easeInOutCubic(u));
        pitch = -0.14 * densityScale;
        roll = baseRoll + moveDir * (isV ? -1 : 1) * 0.08 * Math.sin(u * Math.PI);
        yawDrift = yawSeed * Math.sin(u * Math.PI);
      } else if (f < 0.48) {
        // Plunge onto far end of cut line (lock dead-straight on coord!)
        coord = targetCoord;
        const d = (f - 0.30) / 0.18;
        const snap = Math.pow(d, 2.5);
        y = lerp(restY * 0.86, strikeY, snap);
        drawOffset = reach;
        pitch = lerp(-0.14, isScore ? -0.10 : -0.05, snap) * densityScale;
        roll = baseRoll;
      } else if (f < 0.80) {
        // Silky draw-pull along cut line (unzips seam right behind blade!)
        coord = targetCoord;
        const p = (f - 0.48) / 0.32;
        const e = easeInOutCubic(p);
        y = strikeY;
        drawOffset = lerp(reach, pull, e);
        pitch = lerp(isScore ? -0.10 : -0.05, isScore ? -0.04 : 0.03, e) * densityScale;
        roll = baseRoll;
        impactEnergy = p < 0.25 ? Math.exp(-p * 14) * 0.55 : 0;
      } else {
        // Wrist-flick lift out of cut
        coord = targetCoord;
        const l = (f - 0.80) / 0.20;
        y = lerp(strikeY, restY * 0.86, 1 - Math.pow(1 - l, 2.3));
        drawOffset = lerp(pull, pull * 0.4, l);
        pitch = -0.10 * Math.sin(l * Math.PI);
        roll = baseRoll + 0.07 * Math.sin(l * Math.PI);
      }
      y = strikeY + (y - strikeY) * densityScale * hVar;
    } else if (style === 'rock-chop') {
      // Tip-pivoted multi-cut chef rock-chop!
      pivotZ = -2.05;
      const rockAng = -0.40 * densityScale * hVar;
      if (f < 0.32) {
        const u = f / 0.32;
        coord = lerp(prevCoord, targetCoord, easeInOutCubic(u));
        y = SLAB_HEIGHT + 0.08 * Math.sin(u * Math.PI) + 0.03;
        pitch = lerp(-0.18 * densityScale, rockAng, easeInOutCubic(u));
        drawOffset = lerp(0.18, -0.20, easeInOutCubic(u)) * densityScale;
        roll = moveDir * (isV ? -1 : 1) * 0.07 * Math.sin(u * Math.PI);
      } else if (f < 0.56) {
        coord = targetCoord;
        const d = (f - 0.32) / 0.24;
        const rock = Math.pow(d, 2.4);
        y = lerp(SLAB_HEIGHT + 0.03, strikeY, rock);
        pitch = lerp(rockAng, 0.02, rock);
        drawOffset = lerp(-0.20, 0.22, rock) * densityScale;
      } else if (f < 0.72) {
        coord = targetCoord;
        const r = (f - 0.56) / 0.16;
        y = strikeY;
        pitch = 0.02 * Math.exp(-r * 5);
        drawOffset = 0.22 * densityScale;
        impactEnergy = Math.exp(-r * 8) * 0.8;
      } else {
        coord = targetCoord;
        const l = (f - 0.72) / 0.28;
        y = lerp(strikeY, SLAB_HEIGHT + 0.03, l);
        pitch = lerp(0.0, -0.18 * densityScale, 1 - Math.pow(1 - l, 2.1));
        drawOffset = lerp(0.22, 0.18, l) * densityScale;
      }
    } else if (style === 'press-cut') {
      // Two-stage contact-pause + firm press-through on each cut!
      if (f < 0.28) {
        const u = f / 0.28;
        coord = lerp(prevCoord, targetCoord, easeInOutCubic(u));
        y = lerp(restY * 0.82, SLAB_HEIGHT + 0.12, easeInOutCubic(u));
        roll = moveDir * (isV ? -1 : 1) * 0.06 * Math.sin(u * Math.PI);
      } else if (f < 0.42) {
        // Brief tactile contact check on surface
        coord = targetCoord;
        const h = (f - 0.28) / 0.14;
        y = SLAB_HEIGHT + 0.11 - 0.02 * h;
        roll = 0.02 * Math.sin(h * Math.PI);
      } else if (f < 0.56) {
        coord = targetCoord;
        const p = (f - 0.42) / 0.14;
        const snap = Math.pow(p, 2.7);
        y = lerp(SLAB_HEIGHT + 0.09, strikeY - 0.015, snap);
        pitch = 0.06 * snap;
        drawOffset = -0.08 * snap;
      } else if (f < 0.72) {
        coord = targetCoord;
        const r = (f - 0.56) / 0.16;
        impactEnergy = Math.exp(-r * 7) * 1.05;
        y = strikeY - 0.015 * Math.exp(-r * 5);
        pitch = 0.06 * Math.exp(-r * 4);
        drawOffset = -0.08;
      } else {
        coord = targetCoord;
        const l = (f - 0.72) / 0.28;
        y = lerp(strikeY, restY * 0.82, 1 - Math.pow(1 - l, 2.5));
        pitch = -0.07 * Math.sin(l * Math.PI);
        drawOffset = lerp(-0.08, 0.0, l);
      }
      y = strikeY + (y - strikeY) * densityScale * hVar;
    } else {
      // 'chef-tap': elbow-pivoted natural curved arc + brisk rhythmic chopping
      const normC = targetCoord / SLAB_HALF;
      const elbowArc = -0.18 * normC * normC;
      const isStrong = idx % 4 === 0;
      if (f < 0.32) {
        const u = f / 0.32;
        coord = lerp(prevCoord, targetCoord, easeInOutCubic(u));
        y = lerp(restY * 0.85, restY * (isStrong ? 1.04 : 0.92), Math.sin(u * Math.PI));
        roll = moveDir * (isV ? -1 : 1) * 0.095 * Math.sin(u * Math.PI);
        pitch = -0.11 * densityScale * Math.sin(u * Math.PI);
        drawOffset = elbowArc - 0.08;
        yawDrift = yawSeed * Math.sin(u * Math.PI);
      } else if (f < 0.52) {
        coord = targetCoord;
        const d = (f - 0.32) / 0.20;
        const snap = Math.pow(d, 3.1);
        y = lerp(restY * 0.85, strikeY, snap);
        pitch = lerp(-0.08, 0.05, snap) * densityScale;
        drawOffset = elbowArc + lerp(-0.08, 0.10, snap);
      } else if (f < 0.66) {
        coord = targetCoord;
        const r = (f - 0.52) / 0.14;
        impactEnergy = Math.exp(-r * 8) * (isStrong ? 1.0 : 0.75);
        y = strikeY - 0.012 * Math.exp(-r * 5);
        drawOffset = elbowArc + 0.10;
      } else {
        coord = targetCoord;
        const l = (f - 0.66) / 0.34;
        y = lerp(strikeY, restY * 0.85, 1 - Math.pow(1 - l, 2.4));
        pitch = -0.07 * Math.sin(l * Math.PI);
        drawOffset = elbowArc + lerp(0.10, -0.08, l);
      }
      y = strikeY + (y - strikeY) * densityScale * hVar;
    }
  } else {
    // --- HIGH-DENSITY SPEED CHOPPING (16, 32, 64, 128 cuts) ---
    // Smoothly transitions each school into an authentic high-speed master chef flow (zero jittery twitch!)
    const sweepT = clamp(
      (t - pass.firstCutTime) / Math.max(0.001, pass.lastCutTime - pass.firstCutTime),
      0,
      1,
    );
    const startCoord = cutIndexToWorldCoord(0, pass.numCuts);
    const endCoord = cutIndexToWorldCoord(pass.numCuts - 1, pass.numCuts);
    coord = lerp(startCoord, endCoord, sweepT);

    // Keep vertical knife bounce phase-locked to the accelerated audio cadence (sub-harmonic <= 15 Hz)
    // so 20–37.7 Hz crescendos stay silky with zero 60fps aliasing.
    const rhythmHz = pass.rhythmCuts > 1 ? 1 / Math.max(0.005, pass.rhythmInterval) : 1;
    const visualSubDiv = Math.max(1, Math.ceil(rhythmHz / 15));
    const visualCuts = Math.max(2, Math.round((pass.rhythmCuts - 1) / visualSubDiv) + 1);
    const rhythmProgress = unmapRhythmStrikeProgress(sweepT, pass.rhythmAccel);
    const phase = rhythmProgress * (visualCuts - 1);
    const cutIdx = Math.floor(phase);
    const frac = phase - cutIdx;
    const skewed = Math.pow(frac, 0.72);
    const bounce = 1 - Math.pow(Math.abs(2 * skewed - 1), 1.65);

    const isStrongBeat = cutIdx % 4 === 0;
    const beatBoost = isStrongBeat ? 1.24 : 1.0;
    const baseAmp = pass.numCuts >= 64 ? 0.085 : pass.numCuts >= 32 ? 0.13 : 0.21;

    // Gentle elbow-arc curve across board so the hand feels attached to a real arm
    const normC = coord / SLAB_HALF;
    const elbowCurve = -0.14 * normC * normC;

    if (style === 'rock-chop') {
      pivotZ = -2.05;
      y = strikeY + 0.01 + bounce * baseAmp * 0.45;
      pitch = -(0.14 + 0.08 * (isStrongBeat ? 1 : 0)) * bounce;
      drawOffset = elbowCurve + 0.08 * Math.cos(phase * Math.PI);
      roll = (isV ? -1 : 1) * 0.055;
    } else if (style === 'draw-slice' || style === 'score-glide') {
      y = strikeY + 0.015 + bounce * baseAmp * 0.75 * beatBoost;
      const sawAmp = pass.numCuts >= 64 ? 0.09 : pass.numCuts >= 32 ? 0.14 : 0.22;
      drawOffset = elbowCurve + sawAmp * Math.cos(phase * Math.PI);
      roll = style === 'score-glide' ? 0.20 : (isV ? -1 : 1) * 0.06;
      pitch = -0.06 * bounce;
    } else {
      y = strikeY + 0.018 + bounce * baseAmp * beatBoost;
      drawOffset = elbowCurve + 0.05 * Math.cos(phase * Math.PI);
      roll = (isV ? -1 : 1) * (0.07 + 0.03 * Math.cos(frac * Math.PI));
      pitch = (isStrongBeat ? -0.05 : -0.02) * bounce;
    }

    if (frac < 0.24) {
      impactEnergy = Math.exp(-(frac / 0.24) * 3.8) * (isStrongBeat ? 0.58 : 0.28);
    }

    if (t < pass.firstCutTime) {
      const preT = clamp(
        (t - pass.startTime) / Math.max(0.001, pass.firstCutTime - pass.startTime),
        0,
        1,
      );
      y = lerp(SLAB_HEIGHT + 0.42, strikeY + 0.03, easeInCubic(preT));
      pitch = lerp(-0.10, 0.0, preT);
    } else if (t > pass.lastCutTime) {
      const postT = clamp(
        (t - pass.lastCutTime) / Math.max(0.001, pass.endTime - pass.lastCutTime),
        0,
        1,
      );
      y = lerp(strikeY + 0.03, SLAB_HEIGHT + 0.42, easeOutCubic(postT));
      pitch = -0.09 * Math.sin(postT * Math.PI);
    }
  }

  // Subtle airborne human hand micro-breathing (strictly 0 when blade touches slab!)
  const airMask = smoothstep(clamp((y - (strikeY + 0.06)) / 0.28, 0, 1));
  if (airMask > 0.001) {
    const breath = handBreath(t);
    roll += breath * 0.015 * airMask;
    pitch += handBreath(t + 1.3) * 0.010 * airMask;
    yawDrift += handBreath(t + 2.7) * 0.007 * airMask;
  }

  return isV
    ? { x: coord, y, z: 0, rotY, pitch, roll, yawDrift, drawOffset, pivotZ, impactEnergy }
    : { x: 0, y, z: coord, rotY, pitch, roll, yawDrift, drawOffset, pivotZ, impactEnergy };
}

function computeRecentImpactPulse(
  passes: CutPass[],
  t: number,
  style: KnifeMotionStyle,
): number {
  const styleWeight = style === 'press-cut' ? 1.25 : style === 'draw-slice' ? 0.72 : 0.95;
  let bestPulse = 0;
  for (let i = 0; i < passes.length; i++) {
    const p = passes[i];
    if (t < p.firstCutTime) break;
    if (t > p.lastCutTime + 0.26) continue;

    let idx = 0;
    let tStrike = p.firstCutTime;
    if (p.rhythmCuts > 1) {
      const span = Math.max(0.001, p.lastCutTime - p.firstCutTime);
      const tau = clamp((t - p.firstCutTime) / span, 0, 1);
      const prog = unmapRhythmStrikeProgress(tau, p.rhythmAccel);
      idx = clamp(Math.floor(prog * (p.rhythmCuts - 1)), 0, p.rhythmCuts - 1);
      tStrike = p.firstCutTime + mapRhythmStrikeProgress(idx, p.rhythmCuts, p.rhythmAccel) * span;
    }
    const dt = t - tStrike;
    if (dt >= 0 && dt < 0.24) {
      const passHz = p.rhythmCuts > 1 ? 1 / Math.max(0.005, p.rhythmInterval) : 1;
      const highRateCalm = passHz > 18 ? clamp(1 - (passHz - 18) / 36, 0.42, 1) : 1;
      const weight =
        p.numCuts === 1
          ? 1.0
          : p.numCuts === 2
            ? 0.85
            : p.numCuts === 4
              ? 0.7
              : p.numCuts === 8
                ? 0.55
                : idx % 4 === 0
                  ? 0.36 * highRateCalm
                  : 0.11 * highRateCalm;
      const pulse = Math.exp(-dt * 22) * weight * styleWeight;
      if (pulse > bestPulse) bestPulse = pulse;
    }
  }
  return bestPulse;
}

export function evaluateTimeline(
  schedule: TimelineSchedule,
  rawTime: number,
  motionStyle: KnifeMotionStyle = 'draw-slice',
): TimelineState {
  const t = clamp(rawTime, 0, schedule.duration);
  const { passes } = schedule;
  const lastPass = passes[passes.length - 1];

  // Determine active pass driving slab shader (respecting progressive unzip completion!)
  let activePassIndex = passes.length - 1;
  let isFinished = false;

  for (let i = 0; i < passes.length; i++) {
    const p = passes[i];
    const next = passes[i + 1];
    const zip = computeSliceZipDelay(p, next, motionStyle);
    const finishCutAt = p.lastCutTime + zip + p.splitDuration + 0.01;
    const handoffTime = next
      ? Math.min(next.startTime - 0.005, Math.max(finishCutAt, (p.endTime + next.startTime) * 0.55))
      : finishCutAt + 0.04;

    if (t < handoffTime) {
      activePassIndex = i;
      break;
    }
    if (!next) {
      isFinished = true;
      activePassIndex = i;
    }
  }

  const activePass = passes[activePassIndex];
  const activeSliceZipDelay = computeSliceZipDelay(
    activePass,
    passes[activePassIndex + 1],
    motionStyle,
  );

  let knifePose: TimelineState['knife'] = {
    x: 0,
    y: SLAB_HEIGHT + 1.0,
    z: 0,
    rotY: 0,
    pitch: 0,
    roll: 0,
    yawDrift: 0,
    drawOffset: 0,
    pivotZ: 0,
    impactEnergy: 0,
    visible: true,
  };

  let foundSegment = false;
  for (let i = 0; i < passes.length; i++) {
    const p = passes[i];
    const next = passes[i + 1];

    if (t >= p.startTime && t <= p.endTime) {
      const k = evaluateKnifeInPass(p, t, motionStyle);
      knifePose = { ...k, visible: true };
      foundSegment = true;
      break;
    }

    if (next && t > p.endTime && t < next.startTime) {
      // Anatomically natural right-hand 90-degree wrist + elbow arc transition
      const u = clamp((t - p.endTime) / Math.max(0.001, next.startTime - p.endTime), 0, 1);
      const easeU = easeInOutCubic(u);
      const rotU = flourishOvershoot(u);
      const from = evaluateKnifeInPass(p, p.endTime, motionStyle);
      const to = evaluateKnifeInPass(next, next.startTime, motionStyle);

      const arc = Math.sin(u * Math.PI);
      const liftApex = SLAB_HEIGHT + 1.42;
      const baseY = lerp(from.y, to.y, easeU);
      const arcY = Math.max(baseY, lerp(baseY, liftApex, Math.pow(arc, 0.85)));

      const turnDir = next.axis === 'horizontal' ? 1 : -1;
      // Right-hand naturally sweeps slightly toward bottom-right (+X, +Z) elbow pivot during 90-deg turn
      const elbowArcX = 0.34 * arc;
      const elbowArcZ = 0.28 * arc;

      knifePose = {
        x: lerp(from.x, to.x, easeU) + elbowArcX,
        y: arcY,
        z: lerp(from.z, to.z, easeU) + elbowArcZ,
        rotY: lerp(from.rotY, to.rotY, rotU),
        pitch: lerp(from.pitch, to.pitch, easeU) - 0.14 * arc,
        roll: lerp(from.roll, to.roll, easeU) + turnDir * 0.24 * arc,
        yawDrift: 0,
        drawOffset: lerp(from.drawOffset, to.drawOffset, easeU) + 0.16 * arc,
        pivotZ: lerp(from.pivotZ, to.pivotZ, easeU),
        impactEnergy: 0,
        visible: true,
      };
      foundSegment = true;
      break;
    }
  }

  if (!foundSegment) {
    // Outro: right hand smoothly pulls back off the right/bottom edge, leaving pristine final portrait
    const exitStart = lastPass.endTime;
    const exitDur = 0.62;
    const u = clamp((t - exitStart) / exitDur, 0, 1);
    const from = evaluateKnifeInPass(lastPass, lastPass.endTime, motionStyle);
    const easeU = smoothstep(u);

    knifePose = {
      x: from.x + 3.2 * easeU,
      y: from.y + 1.15 * easeU,
      z: from.z + 2.4 * easeU,
      rotY: from.rotY + 0.10 * easeU,
      pitch: from.pitch - 0.14 * easeU,
      roll: from.roll + 0.16 * easeU,
      yawDrift: 0,
      drawOffset: from.drawOffset + 1.2 * easeU,
      pivotZ: from.pivotZ,
      impactEnergy: 0,
      visible: u < 0.99,
    };
  }

  // Organic tabletop camera breathing + tasteful impact micro-punch + gentle knife follow
  const normT = t / Math.max(0.001, schedule.duration);
  const impactPulse = computeRecentImpactPulse(passes, t, motionStyle);
  const trackWeight = knifePose.visible ? 0.018 : 0;

  const camera = {
    roll:
      0.030 * Math.cos(normT * Math.PI * 1.65 + 0.35) +
      0.003 * impactPulse * Math.sin(t * 48),
    offsetX:
      0.055 * Math.sin(normT * Math.PI * 1.3) +
      knifePose.x * trackWeight +
      0.005 * impactPulse * Math.sin(t * 70),
    offsetZ:
      0.042 * Math.cos(normT * Math.PI * 1.15) +
      knifePose.z * trackWeight +
      0.008 * impactPulse * Math.cos(t * 82),
    zoomScale: 1.0 + 0.01 * Math.sin(normT * Math.PI) + 0.004 * impactPulse,
  };

  const stageLabel = isFinished
    ? `${lastPass.colsAfter}×${lastPass.rowsAfter} 完成`
    : `${activePass.colsBefore}×${activePass.rowsBefore} → ${activePass.colsAfter}×${activePass.rowsAfter}`;

  return {
    time: t,
    duration: schedule.duration,
    activePassIndex,
    isFinished,
    axis: activePass.axis,
    colsBefore: activePass.colsBefore,
    rowsBefore: activePass.rowsBefore,
    colsAfter: activePass.colsAfter,
    rowsAfter: activePass.rowsAfter,
    texBeforeKey: activePass.texBeforeKey,
    texAfterKey: activePass.texAfterKey,
    firstCutTime: activePass.firstCutTime,
    cutInterval: activePass.cutInterval,
    splitDuration: activePass.splitDuration,
    sliceZipDelay: activeSliceZipDelay,
    passActive: !isFinished,
    stageLabel,
    knife: knifePose,
    camera,
  };
}
