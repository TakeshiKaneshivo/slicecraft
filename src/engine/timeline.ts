import {
  DEFAULT_VIDEO_DURATION,
  type CutPass,
  type GridResolution,
  type HumanizeLevel,
  type InterludeType,
  type KnifeMotionStyle,
  type MaterialStyle,
  type TimelineSchedule,
  type TimelineState,
  type TurnMode,
  type VideoDuration,
} from './types';

export const SLAB_SIZE = 4.0;
export const SLAB_HALF = SLAB_SIZE / 2;
export const SLAB_HEIGHT = 0.26;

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
  {
    id: 'push-slice',
    label: '前推直切',
    shortLabel: '前推直切',
    desc: '贴近端蓄势前推滑切，切缝由近及远顺刃破开',
  },
];

export interface EvaluateTimelineOptions {
  motionStyle?: KnifeMotionStyle;
  materialStyle?: MaterialStyle;
  humanizeLevel?: HumanizeLevel;
  turnMode?: TurnMode;
  enableLeftHand?: boolean;
  skipStageLabel?: boolean;
}

export interface ShutterMotionProbe {
  boardRotY: number;
  knifeVisible: boolean;
  knifeX: number;
  knifeY: number;
  knifeZ: number;
  knifeRotY: number;
  knifeYawDrift: number;
  knifePitch: number;
  knifeDrawOffset: number;
  leftVisible: boolean;
  leftX: number;
  leftY: number;
  leftZ: number;
  leftRotY: number;
  leftOpacity: number;
}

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

function wrapAngle(a: number): number {
  let r = a;
  while (r > Math.PI) r -= Math.PI * 2;
  while (r < -Math.PI) r += Math.PI * 2;
  return r;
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

function getMaterialStickiness(material: MaterialStyle): number {
  switch (material) {
    case 'jelly':
      return 1.0;
    case 'clay':
      return 0.78;
    case 'chocolate':
      return 0.46;
    case 'kinetic-sand':
      return 0.16;
    case 'sugar-frost':
      return 0.08;
    case 'ceramic':
      return 0.05;
    case 'metallic-candy':
      return 0.04;
    case 'jade-stone':
      return 0.10;
    default:
      return 0.35;
  }
}

function getHumanizeGain(level: HumanizeLevel): number {
  if (level === 'off') return 0;
  if (level === 'subtle') return 0.55;
  return 1.0;
}

interface RoundProfile {
  passDuration: number;
  rotateGap: number;
  splitDuration: number;
  isSweepMode: boolean;
}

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
const VH_PASS_TILT = 0.035;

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

export function mapRhythmStrikeProgress(index: number, count: number, accel: number): number {
  if (count <= 1) return 0;
  const s = clamp(index / (count - 1), 0, 1);
  if (accel <= 1e-6) return s;
  return clamp(s + accel * s * (1 - s), 0, 1);
}

export function unmapRhythmStrikeProgress(tau: number, accel: number): number {
  const c = clamp(tau, 0, 1);
  if (accel <= 1e-6) return c;
  const b = 1 + accel;
  const disc = Math.max(0, b * b - 4 * accel * c);
  return clamp((b - Math.sqrt(disc)) / (2 * accel), 0, 1);
}

const INTERLUDE_CYCLE: readonly InterludeType[] = [
  'inspect',
  'flick',
  'regrip',
  'flick',
  'inspect',
  'sweep',
];

export function buildTimelineSchedule(
  maxGrid: GridResolution,
  durationSec: VideoDuration = DEFAULT_VIDEO_DURATION,
): TimelineSchedule {
  const rounds = Math.round(Math.log2(maxGrid));
  const outroHoldSec = clamp(durationSec * 0.065, 2.0, 3.8);
  const cuttingWindowSec = Math.max(1.0, durationSec - outroHoldSec);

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

      // Natural alternating bidirectional sweep on multi-cut rounds (breaks robotic typewriter reset!)
      const sweepDir: 1 | -1 =
        numCuts <= 1
          ? 1
          : dirIdx === 0
            ? r % 2 === 1
              ? 1
              : -1
            : r % 2 === 1
              ? -1
              : 1;

      const passIdx = passes.length;
      const interludeType: InterludeType = profile.isSweepMode
        ? passIdx % 3 === 0
          ? 'flick'
          : 'sweep'
        : INTERLUDE_CYCLE[passIdx % INTERLUDE_CYCLE.length];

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
        index: passIdx,
        round: r + 1,
        axis,
        colsBefore,
        rowsBefore,
        colsAfter,
        rowsAfter,
        numCuts,
        sweepDir,
        interludeType,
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

function cutIndexToWorldCoord(cutIdx: number, numCuts: number, sweepDir: 1 | -1): number {
  const rawIdx = sweepDir >= 0 ? cutIdx : numCuts - 1 - cutIdx;
  const u = (rawIdx + 0.5) / numCuts;
  return (u - 0.5) * SLAB_SIZE;
}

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
    else if (style === 'push-slice') desired = Math.min(0.28, dur * 0.48);
    else if (style === 'rock-chop') desired = Math.min(0.20, dur * 0.34);
    else desired = Math.min(0.06, dur * 0.12);
  } else if (!pass.isSweepMode) {
    const slot = pass.cutInterval;
    if (style === 'draw-slice' || style === 'score-glide') desired = Math.min(0.24, slot * 0.38);
    else if (style === 'push-slice') desired = Math.min(0.22, slot * 0.36);
    else if (style === 'rock-chop') desired = Math.min(0.15, slot * 0.25);
    else desired = Math.min(0.05, slot * 0.10);
  } else {
    if (style === 'draw-slice' || style === 'score-glide') {
      desired = Math.min(0.075, pass.cutInterval * 1.15);
    } else if (style === 'push-slice') {
      desired = Math.min(0.065, pass.cutInterval * 1.05);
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
  indexPress: number;
  gripTension: number;
  flickFlash: number;
}

/**
 * Evaluates authentic real-human biomechanics for all 6 cutting schools, enhanced with
 * opening aiming micro-settle, material-linked sticky release, bidirectional sweep,
 * index-finger pressure curves, and board-turn ergonomic coordinates.
 */
function evaluateKnifeInPass(
  pass: CutPass,
  t: number,
  style: KnifeMotionStyle,
  turnMode: TurnMode,
  stickyAmt: number,
  humanizeGain: number,
): KnifeLocalPose {
  const isV = pass.axis === 'vertical';
  const useBoardTurnH = turnMode === 'board-turn' && !isV;
  const rotY = isV || useBoardTurnH ? 0 : Math.PI / 2;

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
  let indexPress = 0;
  let gripTension = 0.25;
  const flickFlash = 0;

  if (pass.numCuts === 1) {
    // --- SINGLE BIG OPENING CUT (Round 1 V & H) ---
    coord = 0;
    const preDur = Math.max(0.001, pass.firstCutTime - pass.startTime);
    const postDur = Math.max(0.001, pass.endTime - pass.firstCutTime);

    if (style === 'draw-slice' || style === 'score-glide') {
      const isScore = style === 'score-glide';
      const baseRoll = isScore ? 0.24 : 0.02;
      const reachForward = isScore ? -0.78 : -0.88;
      const pullBack = isScore ? 0.72 : 0.80;

      if (t <= pass.firstCutTime) {
        const u = clamp((t - pass.startTime) / preDur, 0, 1);
        if (u < 0.44) {
          const a = easeInOutCubic(u / 0.44);
          y = lerp(restY, restY + 0.08, Math.sin(a * Math.PI));
          drawOffset = lerp(0.15, reachForward, a);
          pitch = lerp(-0.08, isScore ? -0.18 : -0.14, a);
          roll = lerp(0.04, baseRoll, a);
          indexPress = 0.15 * a;
        } else if (u < 0.68 && humanizeGain > 0.01) {
          // Authentic 120ms opening aiming hover micro-settle before committing the cut!
          const am = (u - 0.44) / 0.24;
          const microSettle = Math.sin(am * Math.PI * 2) * (1 - am) * 0.042 * humanizeGain;
          coord = microSettle;
          y = lerp(restY, SLAB_HEIGHT + 0.16, easeInOutCubic(am));
          drawOffset = reachForward;
          pitch = lerp(isScore ? -0.18 : -0.14, isScore ? -0.14 : -0.09, am);
          roll = baseRoll + Math.sin(am * Math.PI) * 0.025 * humanizeGain;
          indexPress = lerp(0.15, 0.45, am);
          gripTension = lerp(0.3, 0.62, am);
        } else {
          const dStart = humanizeGain > 0.01 ? 0.68 : 0.58;
          const d = clamp((u - dStart) / (1 - dStart), 0, 1);
          const snap = Math.pow(d, 2.5);
          const startY = humanizeGain > 0.01 ? SLAB_HEIGHT + 0.16 : restY;
          y = lerp(startY, strikeY, snap);
          drawOffset = reachForward;
          pitch = lerp(isScore ? -0.14 : -0.09, isScore ? -0.12 : -0.06, snap);
          roll = baseRoll;
          indexPress = lerp(0.45, 0.92, snap);
          gripTension = lerp(0.62, 0.88, snap);
        }
      } else {
        const u = clamp((t - pass.firstCutTime) / postDur, 0, 1);
        const stickWindow = 0.09 * stickyAmt * humanizeGain;
        const drawEnd = 0.62;
        const stickEnd = drawEnd + stickWindow;

        if (u < drawEnd) {
          const p = u / drawEnd;
          const drawE = easeInOutCubic(p);
          y = strikeY;
          drawOffset = lerp(reachForward, pullBack, drawE);
          pitch = lerp(isScore ? -0.12 : -0.06, isScore ? -0.06 : 0.04, drawE);
          roll = baseRoll;
          impactEnergy = p < 0.2 ? Math.exp(-p * 18) * 0.65 : 0.14 * Math.sin(p * Math.PI);
          indexPress = 0.88 + 0.12 * Math.sin(p * Math.PI);
          gripTension = 0.92;
        } else if (u < stickEnd) {
          // Material-linked sticky release micro-hesitation (jelly/clay/chocolate)!
          const st = (u - drawEnd) / Math.max(0.001, stickWindow);
          y = strikeY + 0.065 * st * st;
          drawOffset = pullBack + 0.035 * Math.sin(st * Math.PI) * stickyAmt;
          pitch = lerp(0.04, 0.0, st);
          roll = baseRoll + 0.075 * stickyAmt * Math.sin(st * Math.PI * 2);
          indexPress = lerp(0.82, 0.22, st);
          gripTension = lerp(0.85, 0.35, st);
        } else {
          const l = clamp((u - stickEnd) / Math.max(0.001, 1 - stickEnd), 0, 1);
          const lift = 1 - Math.pow(1 - l, 2.4);
          y = lerp(strikeY + (stickWindow > 0 ? 0.065 : 0), restY, lift);
          drawOffset = lerp(pullBack, 0.20, easeInOutCubic(l));
          pitch = lerp(0.02, -0.14, Math.sin(l * Math.PI));
          roll = lerp(baseRoll, 0.09, Math.sin(l * Math.PI));
          indexPress = Math.max(0, 0.22 * (1 - l * 1.6));
          gripTension = lerp(0.35, 0.18, l);
        }
      }
    } else if (style === 'push-slice') {
      // Japanese Oshikiri push-cut: tuck near-side (+Z), lean spine forward, glide decisively (+Z -> -Z)
      const nearStart = 0.64;
      const farEnd = -0.82;
      if (t <= pass.firstCutTime) {
        const u = clamp((t - pass.startTime) / preDur, 0, 1);
        if (u < 0.46) {
          const a = easeInOutCubic(u / 0.46);
          y = lerp(restY, restY + 0.05, Math.sin(a * Math.PI));
          drawOffset = lerp(0.05, nearStart, a);
          pitch = lerp(-0.04, 0.09, a);
          roll = -0.02 * a;
          indexPress = 0.20 * a;
        } else if (u < 0.68 && humanizeGain > 0.01) {
          const am = (u - 0.46) / 0.22;
          coord = Math.sin(am * Math.PI * 2) * (1 - am) * 0.036 * humanizeGain;
          y = lerp(restY, SLAB_HEIGHT + 0.14, easeInOutCubic(am));
          drawOffset = nearStart;
          pitch = lerp(0.09, 0.07, am);
          roll = -0.02 + Math.sin(am * Math.PI) * 0.02 * humanizeGain;
          indexPress = lerp(0.20, 0.52, am);
          gripTension = lerp(0.32, 0.68, am);
        } else {
          const dStart = humanizeGain > 0.01 ? 0.68 : 0.56;
          const d = clamp((u - dStart) / (1 - dStart), 0, 1);
          const snap = Math.pow(d, 2.5);
          const startY = humanizeGain > 0.01 ? SLAB_HEIGHT + 0.14 : restY;
          y = lerp(startY, strikeY, snap);
          drawOffset = nearStart;
          pitch = lerp(0.07, 0.05, snap);
          roll = -0.015;
          indexPress = lerp(0.52, 0.94, snap);
          gripTension = lerp(0.68, 0.92, snap);
        }
      } else {
        const u = clamp((t - pass.firstCutTime) / postDur, 0, 1);
        const stickWindow = 0.085 * stickyAmt * humanizeGain;
        const pushEnd = 0.60;
        const stickEnd = pushEnd + stickWindow;

        if (u < pushEnd) {
          const p = u / pushEnd;
          const pushE = easeInOutCubic(p);
          y = strikeY;
          drawOffset = lerp(nearStart, farEnd, pushE);
          pitch = lerp(0.05, -0.05, pushE);
          roll = -0.015 * (1 - pushE);
          impactEnergy = p < 0.22 ? Math.exp(-p * 16) * 0.72 : 0.16 * Math.sin(p * Math.PI);
          indexPress = 0.90 + 0.10 * Math.sin(p * Math.PI);
          gripTension = 0.94;
        } else if (u < stickEnd) {
          const st = (u - pushEnd) / Math.max(0.001, stickWindow);
          y = strikeY + 0.06 * st * st;
          drawOffset = farEnd - 0.03 * Math.sin(st * Math.PI) * stickyAmt;
          pitch = lerp(-0.05, -0.09, st);
          roll = -0.065 * stickyAmt * Math.sin(st * Math.PI * 2);
          indexPress = lerp(0.85, 0.22, st);
          gripTension = lerp(0.86, 0.34, st);
        } else {
          const l = clamp((u - stickEnd) / Math.max(0.001, 1 - stickEnd), 0, 1);
          const lift = 1 - Math.pow(1 - l, 2.3);
          y = lerp(strikeY + (stickWindow > 0 ? 0.06 : 0), restY, lift);
          drawOffset = lerp(farEnd, 0.14, easeInOutCubic(l));
          pitch = lerp(-0.05, -0.14, Math.sin(l * Math.PI));
          roll = -0.08 * Math.sin(l * Math.PI);
          indexPress = Math.max(0, 0.22 * (1 - l * 1.6));
          gripTension = lerp(0.34, 0.18, l);
        }
      }
    } else if (style === 'rock-chop') {
      pivotZ = -2.05;
      if (t <= pass.firstCutTime) {
        const u = clamp((t - pass.startTime) / preDur, 0, 1);
        if (u < 0.54) {
          const a = easeInOutCubic(u / 0.54);
          y = lerp(SLAB_HEIGHT + 0.16, SLAB_HEIGHT + 0.04, a);
          pitch = lerp(-0.18, -0.45, a);
          drawOffset = lerp(0.12, -0.24, a);
          roll = -0.03 * Math.sin(a * Math.PI);
          indexPress = lerp(0.2, 0.5, a);
        } else {
          const d = (u - 0.54) / 0.46;
          const rock = Math.pow(d, 2.4);
          y = lerp(SLAB_HEIGHT + 0.04, strikeY, rock);
          pitch = lerp(-0.45, 0.02, rock);
          drawOffset = lerp(-0.24, 0.26, rock);
          indexPress = lerp(0.5, 0.96, rock);
          gripTension = lerp(0.45, 0.92, rock);
        }
      } else {
        const u = clamp((t - pass.firstCutTime) / postDur, 0, 1);
        impactEnergy = Math.exp(-u * 12) * 0.9;
        if (u < 0.26) {
          const r = u / 0.26;
          y = strikeY;
          pitch = 0.03 * Math.exp(-r * 4);
          drawOffset = 0.26 + 0.05 * r;
          indexPress = lerp(0.95, 0.65, r);
          gripTension = 0.85;
        } else {
          const l = (u - 0.26) / 0.74;
          const lift = 1 - Math.pow(1 - l, 2.2 + stickyAmt * 0.7 * humanizeGain);
          y = lerp(strikeY, SLAB_HEIGHT + 0.18, lift);
          pitch = lerp(0.0, -0.24, lift);
          drawOffset = lerp(0.31, 0.10, easeInOutCubic(l));
          roll = (0.08 + 0.045 * stickyAmt * humanizeGain) * Math.sin(l * Math.PI);
          indexPress = Math.max(0, 0.55 * (1 - l * 1.8));
          gripTension = lerp(0.75, 0.22, l);
        }
      }
    } else if (style === 'press-cut') {
      if (t <= pass.firstCutTime) {
        const u = clamp((t - pass.startTime) / preDur, 0, 1);
        if (u < 0.48) {
          const a = easeInOutCubic(u / 0.48);
          y = lerp(restY, SLAB_HEIGHT + 0.12, a);
          pitch = lerp(-0.08, -0.02, a);
          drawOffset = 0.04;
          indexPress = lerp(0.18, 0.42, a);
        } else if (u < 0.76) {
          const h = (u - 0.48) / 0.28;
          y = SLAB_HEIGHT + 0.12 - 0.03 * h;
          pitch = -0.02 + 0.02 * h;
          roll = 0.025 * Math.sin(h * Math.PI);
          drawOffset = 0.04;
          indexPress = lerp(0.42, 0.78, h);
          gripTension = lerp(0.5, 0.85, h);
        } else {
          const p = (u - 0.76) / 0.24;
          const snap = Math.pow(p, 2.8);
          y = lerp(SLAB_HEIGHT + 0.09, strikeY - 0.02, snap);
          pitch = lerp(0.0, 0.07, snap);
          drawOffset = lerp(0.04, -0.10, snap);
          roll = 0.04 * Math.sin(p * Math.PI);
          indexPress = lerp(0.78, 1.0, snap);
          gripTension = 1.0;
        }
      } else {
        const u = clamp((t - pass.firstCutTime) / postDur, 0, 1);
        impactEnergy = Math.exp(-u * 11) * 1.15;
        if (u < 0.30) {
          const r = u / 0.30;
          y = strikeY - 0.02 * Math.exp(-r * 5) * Math.cos(r * 12);
          pitch = 0.07 * Math.exp(-r * 4);
          drawOffset = -0.10;
          indexPress = lerp(1.0, 0.65, r);
          gripTension = 0.9;
        } else {
          const l = (u - 0.30) / 0.70;
          y = lerp(strikeY, restY, 1 - Math.pow(1 - l, 2.5 + stickyAmt * 0.8 * humanizeGain));
          pitch = -0.09 * Math.sin(l * Math.PI);
          roll = (0.08 + 0.05 * stickyAmt * humanizeGain) * Math.sin(l * Math.PI);
          drawOffset = lerp(-0.10, 0.04, easeInOutCubic(l));
          indexPress = Math.max(0, 0.55 * (1 - l * 1.8));
          gripTension = lerp(0.8, 0.2, l);
        }
      }
    } else {
      // 'chef-tap'
      if (t <= pass.firstCutTime) {
        const u = clamp((t - pass.startTime) / preDur, 0, 1);
        if (u < 0.56) {
          const a = u / 0.56;
          y = restY + 0.14 * Math.sin(a * Math.PI);
          pitch = -0.13 * Math.sin(a * Math.PI);
          drawOffset = -0.12 * easeInOutCubic(a);
          indexPress = 0.25 + 0.25 * a;
        } else {
          const d = (u - 0.56) / 0.44;
          const snap = Math.pow(d, 3.2);
          y = lerp(restY, strikeY, snap);
          pitch = lerp(-0.08, 0.05, snap);
          drawOffset = lerp(-0.12, 0.14, snap);
          indexPress = lerp(0.5, 0.96, snap);
          gripTension = 0.9;
        }
      } else {
        const u = clamp((t - pass.firstCutTime) / postDur, 0, 1);
        impactEnergy = Math.exp(-u * 14);
        const l = clamp((u - 0.18) / 0.82, 0, 1);
        y = lerp(strikeY, restY, 1 - Math.pow(1 - l, 2.5 + stickyAmt * 0.6 * humanizeGain));
        pitch = -0.09 * Math.sin(l * Math.PI);
        roll = 0.09 * Math.sin(l * Math.PI);
        drawOffset = lerp(0.14, 0.0, l);
        indexPress = Math.max(0, 0.7 * (1 - l * 1.6));
      }
    }
  } else if (!pass.isSweepMode) {
    // --- DISCRETE MULTI-CUT CHOPPING (2, 4, or 8 cuts) ---
    const slot = pass.cutInterval;
    const rel = (t - (pass.firstCutTime - slot * 0.48)) / slot;
    const idx = clamp(Math.floor(rel), 0, pass.numCuts - 1);
    const f = clamp(rel - idx, 0, 1);

    const targetCoord = cutIndexToWorldCoord(idx, pass.numCuts, pass.sweepDir);
    const prevCoord =
      idx === 0 ? targetCoord : cutIndexToWorldCoord(idx - 1, pass.numCuts, pass.sweepDir);
    const moveDir = targetCoord >= prevCoord ? 1 : -1;

    const hVar = 1 + cutHash(pass.index, idx, 1) * 0.07;
    const yawSeed = cutHash(pass.index, idx, 3) * 0.018 * humanizeGain;
    const densityScale = pass.numCuts >= 8 ? 0.68 : pass.numCuts >= 4 ? 0.84 : 1.0;

    if (style === 'draw-slice' || style === 'score-glide') {
      const isScore = style === 'score-glide';
      const baseRoll = isScore ? 0.23 : 0.02;
      const reach = (isScore ? -0.64 : -0.74) * densityScale;
      const pull = (isScore ? 0.58 : 0.66) * densityScale;
      const stickTail = 0.065 * stickyAmt * humanizeGain * densityScale;

      if (f < 0.28) {
        const u = f / 0.28;
        coord = lerp(prevCoord, targetCoord, easeInOutCubic(u));
        y = lerp(restY * 0.86, restY * 0.98, Math.sin(u * Math.PI));
        drawOffset = lerp(pull * 0.4, reach, easeInOutCubic(u));
        pitch = -0.14 * densityScale;
        roll = baseRoll + moveDir * (isV || useBoardTurnH ? -1 : 1) * 0.08 * Math.sin(u * Math.PI);
        yawDrift = yawSeed * Math.sin(u * Math.PI);
        indexPress = 0.16;
        gripTension = 0.28;
      } else if (f < 0.48) {
        const d = (f - 0.28) / 0.20;
        // Brief micro-aiming settle on first cut of each discrete pass!
        if (idx === 0 && d < 0.45 && humanizeGain > 0.01) {
          const am = d / 0.45;
          coord = targetCoord + Math.sin(am * Math.PI * 2) * (1 - am) * 0.032 * humanizeGain;
          y = lerp(restY * 0.86, SLAB_HEIGHT + 0.15, easeInOutCubic(am));
          indexPress = lerp(0.18, 0.48, am);
        } else {
          coord = targetCoord;
          const pStart = idx === 0 && humanizeGain > 0.01 ? 0.45 : 0;
          const sn = Math.pow(clamp((d - pStart) / (1 - pStart), 0, 1), 2.4);
          const yFrom = idx === 0 && humanizeGain > 0.01 ? SLAB_HEIGHT + 0.15 : restY * 0.86;
          y = lerp(yFrom, strikeY, sn);
          indexPress = lerp(0.48, 0.92, sn);
        }
        drawOffset = reach;
        pitch = lerp(-0.14, isScore ? -0.10 : -0.05, d) * densityScale;
        roll = baseRoll;
        gripTension = lerp(0.4, 0.88, d);
      } else if (f < 0.78) {
        coord = targetCoord;
        const p = (f - 0.48) / 0.30;
        const e = easeInOutCubic(p);
        y = strikeY;
        drawOffset = lerp(reach, pull, e);
        pitch = lerp(isScore ? -0.10 : -0.05, isScore ? -0.04 : 0.03, e) * densityScale;
        roll = baseRoll;
        impactEnergy = p < 0.25 ? Math.exp(-p * 14) * 0.55 : 0;
        indexPress = 0.88 + 0.12 * Math.sin(p * Math.PI);
        gripTension = 0.92;
      } else if (f < 0.78 + stickTail) {
        coord = targetCoord;
        const st = (f - 0.78) / Math.max(0.001, stickTail);
        y = strikeY + 0.05 * st * st;
        drawOffset = pull + 0.025 * Math.sin(st * Math.PI) * stickyAmt;
        roll = baseRoll + 0.065 * stickyAmt * Math.sin(st * Math.PI * 2);
        indexPress = lerp(0.8, 0.22, st);
        gripTension = lerp(0.82, 0.35, st);
      } else {
        coord = targetCoord;
        const l = clamp((f - (0.78 + stickTail)) / Math.max(0.001, 0.22 - stickTail), 0, 1);
        y = lerp(strikeY + (stickTail > 0 ? 0.05 : 0), restY * 0.86, 1 - Math.pow(1 - l, 2.3));
        drawOffset = lerp(pull, pull * 0.4, l);
        pitch = -0.10 * Math.sin(l * Math.PI);
        roll = baseRoll + 0.07 * Math.sin(l * Math.PI);
        indexPress = Math.max(0, 0.22 * (1 - l * 1.5));
        gripTension = lerp(0.35, 0.22, l);
      }
      y = strikeY + (y - strikeY) * densityScale * hVar;
    } else if (style === 'push-slice') {
      const nearStart = 0.56 * densityScale;
      const farEnd = -0.68 * densityScale;
      const stickTail = 0.06 * stickyAmt * humanizeGain * densityScale;

      if (f < 0.28) {
        const u = f / 0.28;
        coord = lerp(prevCoord, targetCoord, easeInOutCubic(u));
        y = lerp(restY * 0.85, restY * 0.96, Math.sin(u * Math.PI));
        drawOffset = lerp(farEnd * 0.35, nearStart, easeInOutCubic(u));
        pitch = 0.08 * densityScale;
        roll = moveDir * (isV || useBoardTurnH ? -1 : 1) * 0.075 * Math.sin(u * Math.PI);
        yawDrift = yawSeed * Math.sin(u * Math.PI);
        indexPress = 0.20;
        gripTension = 0.32;
      } else if (f < 0.48) {
        const d = (f - 0.28) / 0.20;
        if (idx === 0 && d < 0.45 && humanizeGain > 0.01) {
          const am = d / 0.45;
          coord = targetCoord + Math.sin(am * Math.PI * 2) * (1 - am) * 0.030 * humanizeGain;
          y = lerp(restY * 0.85, SLAB_HEIGHT + 0.14, easeInOutCubic(am));
          indexPress = lerp(0.20, 0.52, am);
        } else {
          coord = targetCoord;
          const pStart = idx === 0 && humanizeGain > 0.01 ? 0.45 : 0;
          const sn = Math.pow(clamp((d - pStart) / (1 - pStart), 0, 1), 2.4);
          const yFrom = idx === 0 && humanizeGain > 0.01 ? SLAB_HEIGHT + 0.14 : restY * 0.85;
          y = lerp(yFrom, strikeY, sn);
          indexPress = lerp(0.52, 0.94, sn);
        }
        drawOffset = nearStart;
        pitch = lerp(0.08, 0.05, d) * densityScale;
        roll = -0.015;
        gripTension = lerp(0.42, 0.90, d);
      } else if (f < 0.78) {
        coord = targetCoord;
        const p = (f - 0.48) / 0.30;
        const e = easeInOutCubic(p);
        y = strikeY;
        drawOffset = lerp(nearStart, farEnd, e);
        pitch = lerp(0.05, -0.05, e) * densityScale;
        roll = -0.015 * (1 - e);
        impactEnergy = p < 0.25 ? Math.exp(-p * 14) * 0.62 : 0;
        indexPress = 0.90 + 0.10 * Math.sin(p * Math.PI);
        gripTension = 0.94;
      } else if (f < 0.78 + stickTail) {
        coord = targetCoord;
        const st = (f - 0.78) / Math.max(0.001, stickTail);
        y = strikeY + 0.048 * st * st;
        drawOffset = farEnd - 0.022 * Math.sin(st * Math.PI) * stickyAmt;
        roll = -0.06 * stickyAmt * Math.sin(st * Math.PI * 2);
        indexPress = lerp(0.82, 0.22, st);
        gripTension = lerp(0.84, 0.34, st);
      } else {
        coord = targetCoord;
        const l = clamp((f - (0.78 + stickTail)) / Math.max(0.001, 0.22 - stickTail), 0, 1);
        y = lerp(strikeY + (stickTail > 0 ? 0.048 : 0), restY * 0.85, 1 - Math.pow(1 - l, 2.3));
        drawOffset = lerp(farEnd, farEnd * 0.35, l);
        pitch = -0.11 * Math.sin(l * Math.PI);
        roll = -0.065 * Math.sin(l * Math.PI);
        indexPress = Math.max(0, 0.22 * (1 - l * 1.5));
        gripTension = lerp(0.34, 0.22, l);
      }
      y = strikeY + (y - strikeY) * densityScale * hVar;
    } else if (style === 'rock-chop') {
      pivotZ = -2.05;
      const rockAng = -0.40 * densityScale * hVar;
      if (f < 0.32) {
        const u = f / 0.32;
        coord = lerp(prevCoord, targetCoord, easeInOutCubic(u));
        y = SLAB_HEIGHT + 0.08 * Math.sin(u * Math.PI) + 0.03;
        pitch = lerp(-0.18 * densityScale, rockAng, easeInOutCubic(u));
        drawOffset = lerp(0.18, -0.20, easeInOutCubic(u)) * densityScale;
        roll = moveDir * (isV || useBoardTurnH ? -1 : 1) * 0.07 * Math.sin(u * Math.PI);
        indexPress = 0.35;
      } else if (f < 0.56) {
        coord = targetCoord;
        const d = (f - 0.32) / 0.24;
        const rock = Math.pow(d, 2.4);
        y = lerp(SLAB_HEIGHT + 0.03, strikeY, rock);
        pitch = lerp(rockAng, 0.02, rock);
        drawOffset = lerp(-0.20, 0.22, rock) * densityScale;
        indexPress = lerp(0.35, 0.96, rock);
        gripTension = lerp(0.45, 0.92, rock);
      } else if (f < 0.72) {
        coord = targetCoord;
        const r = (f - 0.56) / 0.16;
        y = strikeY;
        pitch = 0.02 * Math.exp(-r * 5);
        drawOffset = 0.22 * densityScale;
        impactEnergy = Math.exp(-r * 8) * 0.8;
        indexPress = lerp(0.95, 0.6, r);
        gripTension = 0.85;
      } else {
        coord = targetCoord;
        const l = (f - 0.72) / 0.28;
        y = lerp(strikeY, SLAB_HEIGHT + 0.03, l);
        pitch = lerp(0.0, -0.18 * densityScale, 1 - Math.pow(1 - l, 2.1 + stickyAmt * 0.6 * humanizeGain));
        drawOffset = lerp(0.22, 0.18, l) * densityScale;
        roll = 0.04 * stickyAmt * humanizeGain * Math.sin(l * Math.PI);
        indexPress = lerp(0.6, 0.25, l);
      }
    } else if (style === 'press-cut') {
      if (f < 0.28) {
        const u = f / 0.28;
        coord = lerp(prevCoord, targetCoord, easeInOutCubic(u));
        y = lerp(restY * 0.82, SLAB_HEIGHT + 0.12, easeInOutCubic(u));
        roll = moveDir * (isV || useBoardTurnH ? -1 : 1) * 0.06 * Math.sin(u * Math.PI);
        indexPress = 0.22;
      } else if (f < 0.42) {
        coord = targetCoord;
        const h = (f - 0.28) / 0.14;
        y = SLAB_HEIGHT + 0.11 - 0.02 * h;
        roll = 0.02 * Math.sin(h * Math.PI);
        indexPress = lerp(0.25, 0.72, h);
        gripTension = 0.75;
      } else if (f < 0.56) {
        coord = targetCoord;
        const p = (f - 0.42) / 0.14;
        const snap = Math.pow(p, 2.7);
        y = lerp(SLAB_HEIGHT + 0.09, strikeY - 0.015, snap);
        pitch = 0.06 * snap;
        drawOffset = -0.08 * snap;
        indexPress = lerp(0.72, 1.0, snap);
        gripTension = 1.0;
      } else if (f < 0.72) {
        coord = targetCoord;
        const r = (f - 0.56) / 0.16;
        impactEnergy = Math.exp(-r * 7) * 1.05;
        y = strikeY - 0.015 * Math.exp(-r * 5);
        pitch = 0.06 * Math.exp(-r * 4);
        drawOffset = -0.08;
        indexPress = lerp(1.0, 0.65, r);
        gripTension = 0.9;
      } else {
        coord = targetCoord;
        const l = (f - 0.72) / 0.28;
        y = lerp(strikeY, restY * 0.82, 1 - Math.pow(1 - l, 2.5 + stickyAmt * 0.65 * humanizeGain));
        pitch = -0.07 * Math.sin(l * Math.PI);
        drawOffset = lerp(-0.08, 0.0, l);
        indexPress = lerp(0.6, 0.2, l);
      }
      y = strikeY + (y - strikeY) * densityScale * hVar;
    } else {
      const normC = targetCoord / SLAB_HALF;
      const elbowArc = -0.18 * normC * normC;
      const isStrong = idx % 4 === 0;
      if (f < 0.32) {
        const u = f / 0.32;
        coord = lerp(prevCoord, targetCoord, easeInOutCubic(u));
        y = lerp(restY * 0.85, restY * (isStrong ? 1.04 : 0.92), Math.sin(u * Math.PI));
        roll = moveDir * (isV || useBoardTurnH ? -1 : 1) * 0.095 * Math.sin(u * Math.PI);
        pitch = -0.11 * densityScale * Math.sin(u * Math.PI);
        drawOffset = elbowArc - 0.08;
        yawDrift = yawSeed * Math.sin(u * Math.PI);
        indexPress = 0.28;
      } else if (f < 0.52) {
        coord = targetCoord;
        const d = (f - 0.32) / 0.20;
        const snap = Math.pow(d, 3.1);
        y = lerp(restY * 0.85, strikeY, snap);
        pitch = lerp(-0.08, 0.05, snap) * densityScale;
        drawOffset = elbowArc + lerp(-0.08, 0.10, snap);
        indexPress = lerp(0.3, 0.94, snap);
        gripTension = 0.88;
      } else if (f < 0.66) {
        coord = targetCoord;
        const r = (f - 0.52) / 0.14;
        impactEnergy = Math.exp(-r * 8) * (isStrong ? 1.0 : 0.75);
        y = strikeY - 0.012 * Math.exp(-r * 5);
        drawOffset = elbowArc + 0.10;
        indexPress = lerp(0.94, 0.58, r);
      } else {
        coord = targetCoord;
        const l = (f - 0.66) / 0.34;
        y = lerp(strikeY, restY * 0.85, 1 - Math.pow(1 - l, 2.4));
        pitch = -0.07 * Math.sin(l * Math.PI);
        drawOffset = elbowArc + lerp(0.10, -0.08, l);
        indexPress = lerp(0.55, 0.24, l);
      }
      y = strikeY + (y - strikeY) * densityScale * hVar;
    }
  } else {
    // --- HIGH-DENSITY SPEED CHOPPING (16, 32, 64, 128 cuts) ---
    const sweepT = clamp(
      (t - pass.firstCutTime) / Math.max(0.001, pass.lastCutTime - pass.firstCutTime),
      0,
      1,
    );
    const startCoord = cutIndexToWorldCoord(0, pass.numCuts, pass.sweepDir);
    const endCoord = cutIndexToWorldCoord(pass.numCuts - 1, pass.numCuts, pass.sweepDir);
    coord = lerp(startCoord, endCoord, sweepT);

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

    const normC = coord / SLAB_HALF;
    const elbowCurve = -0.14 * normC * normC;
    const sweepSign = (isV || useBoardTurnH ? -1 : 1) * pass.sweepDir;

    if (style === 'rock-chop') {
      pivotZ = -2.05;
      y = strikeY + 0.01 + bounce * baseAmp * 0.45;
      pitch = -(0.14 + 0.08 * (isStrongBeat ? 1 : 0)) * bounce;
      drawOffset = elbowCurve + 0.08 * Math.cos(phase * Math.PI);
      roll = sweepSign * 0.055;
    } else if (style === 'draw-slice' || style === 'score-glide') {
      y = strikeY + 0.015 + bounce * baseAmp * 0.75 * beatBoost;
      const sawAmp = pass.numCuts >= 64 ? 0.09 : pass.numCuts >= 32 ? 0.14 : 0.22;
      drawOffset = elbowCurve + sawAmp * Math.cos(phase * Math.PI);
      roll = style === 'score-glide' ? 0.20 : sweepSign * 0.06;
      pitch = -0.06 * bounce;
    } else if (style === 'push-slice') {
      y = strikeY + 0.014 + bounce * baseAmp * 0.72 * beatBoost;
      const pushAmp = pass.numCuts >= 64 ? 0.09 : pass.numCuts >= 32 ? 0.14 : 0.22;
      drawOffset = elbowCurve - pushAmp * Math.cos(phase * Math.PI);
      roll = sweepSign * 0.055;
      pitch = 0.055 * (1 - bounce) - 0.04 * bounce;
    } else {
      y = strikeY + 0.018 + bounce * baseAmp * beatBoost;
      drawOffset = elbowCurve + 0.05 * Math.cos(phase * Math.PI);
      roll = sweepSign * (0.07 + 0.03 * Math.cos(frac * Math.PI));
      pitch = (isStrongBeat ? -0.05 : -0.02) * bounce;
    }

    indexPress = clamp(0.62 + (1 - bounce) * 0.34, 0.35, 0.96);
    gripTension = 0.78 + (1 - bounce) * 0.18;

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
      indexPress = lerp(0.25, 0.72, preT);
    } else if (t > pass.lastCutTime) {
      const postT = clamp(
        (t - pass.lastCutTime) / Math.max(0.001, pass.endTime - pass.lastCutTime),
        0,
        1,
      );
      y = lerp(strikeY + 0.03, SLAB_HEIGHT + 0.42, easeOutCubic(postT));
      pitch = -0.09 * Math.sin(postT * Math.PI);
      indexPress = lerp(0.72, 0.2, postT);
    }
  }

  // Subtle airborne human hand micro-breathing (strictly 0 when blade touches slab!)
  const airMask = smoothstep(clamp((y - (strikeY + 0.06)) / 0.28, 0, 1)) * humanizeGain;
  if (airMask > 0.001) {
    const breath = handBreath(t);
    roll += breath * 0.018 * airMask;
    pitch += handBreath(t + 1.3) * 0.012 * airMask;
    yawDrift += handBreath(t + 2.7) * 0.009 * airMask;
  }

  // Map slab-local cut line into world XZ:
  // - Vertical pass: x = coord, z = 0, rotY = 0
  // - Board-turn horizontal pass (slab rotated -PI/2 CW): localZ = coord -> worldX = -coord, z = 0, rotY = 0!
  // - Wrist-turn horizontal pass (slab upright): x = 0, z = coord, rotY = +PI/2
  if (isV) {
    return {
      x: coord,
      y,
      z: 0,
      rotY,
      pitch,
      roll,
      yawDrift,
      drawOffset,
      pivotZ,
      impactEnergy,
      indexPress,
      gripTension,
      flickFlash,
    };
  }
  if (useBoardTurnH) {
    return {
      x: -coord,
      y,
      z: 0,
      rotY: 0,
      pitch,
      roll,
      yawDrift,
      drawOffset,
      pivotZ,
      impactEnergy,
      indexPress,
      gripTension,
      flickFlash,
    };
  }
  return {
    x: 0,
    y,
    z: coord,
    rotY,
    pitch,
    roll,
    yawDrift,
    drawOffset,
    pivotZ,
    impactEnergy,
    indexPress,
    gripTension,
    flickFlash,
  };
}

interface RawMotionSample {
  knife: KnifeLocalPose & { visible: boolean };
  boardRotY: number;
  segment: 'pass' | 'gap' | 'outro';
  pass: CutPass;
  nextPass?: CutPass;
  gapU: number;
  outroU: number;
}

function evaluateRawMotionAt(
  passes: CutPass[],
  t: number,
  motionStyle: KnifeMotionStyle,
  turnMode: TurnMode,
  stickyAmt: number,
  humanizeGain: number,
): RawMotionSample {
  const lastPass = passes[passes.length - 1];

  for (let i = 0; i < passes.length; i++) {
    const p = passes[i];
    const next = passes[i + 1];

    if (t >= p.startTime && t <= p.endTime) {
      const k = evaluateKnifeInPass(p, t, motionStyle, turnMode, stickyAmt, humanizeGain);
      const boardRotY = turnMode === 'board-turn' && p.axis === 'horizontal' ? -Math.PI / 2 : 0;
      return {
        knife: { ...k, visible: true },
        boardRotY,
        segment: 'pass',
        pass: p,
        nextPass: next,
        gapU: 0,
        outroU: 0,
      };
    }

    if (next && t > p.endTime && t < next.startTime) {
      const u = clamp((t - p.endTime) / Math.max(0.001, next.startTime - p.endTime), 0, 1);
      const easeU = easeInOutCubic(u);
      const rotU = flourishOvershoot(u);
      const from = evaluateKnifeInPass(p, p.endTime, motionStyle, turnMode, stickyAmt, humanizeGain);
      const to = evaluateKnifeInPass(next, next.startTime, motionStyle, turnMode, stickyAmt, humanizeGain);

      const arc = Math.sin(u * Math.PI);
      const liftApex = SLAB_HEIGHT + (turnMode === 'board-turn' ? 1.28 : 1.42);
      const baseY = lerp(from.y, to.y, easeU);
      const arcY = Math.max(baseY, lerp(baseY, liftApex, Math.pow(arc, 0.85)));

      const turnDir = next.axis === 'horizontal' ? 1 : -1;
      const fromBoardRot = turnMode === 'board-turn' && p.axis === 'horizontal' ? -Math.PI / 2 : 0;
      const toBoardRot = turnMode === 'board-turn' && next.axis === 'horizontal' ? -Math.PI / 2 : 0;
      const boardRotY = lerp(fromBoardRot, toBoardRot, easeU);

      // Authentic human interlude micro-gestures during gaps (flick / inspect / regrip / sweep)!
      let extraYaw = 0;
      let extraRoll = 0;
      let extraPitch = 0;
      let extraDraw = 0;
      let extraY = 0;
      let flickFlash = 0;
      let gapIndexPress = lerp(from.indexPress, to.indexPress, easeU) * 0.45;
      let gapTension = 0.25;

      if (humanizeGain > 0.01) {
        if (p.interludeType === 'flick') {
          // Brisk damped double-frequency wrist crumb-flick + brushed-steel specular flash!
          const env = Math.pow(arc, 1.25);
          extraYaw = Math.sin(u * Math.PI * 4.5) * 0.14 * env * humanizeGain;
          extraRoll = 0.34 * env * humanizeGain;
          extraPitch = -0.09 * env * humanizeGain;
          flickFlash = env * humanizeGain;
        } else if (p.interludeType === 'inspect') {
          // Graceful outward wrist roll ~28° catching overhead studio softbox sheen along steel bevel
          extraRoll = 0.42 * arc * humanizeGain;
          extraPitch = -0.11 * arc * humanizeGain;
          extraYaw = -0.07 * arc * humanizeGain;
          flickFlash = Math.pow(arc, 1.1) * 0.92 * humanizeGain;
        } else if (p.interludeType === 'regrip') {
          // Subtle mid-air finger relaxation & micro-bounce regrip before next pass
          const regripDip = Math.sin(u * Math.PI * 2) * arc;
          extraY = -0.10 * Math.max(0, regripDip) * humanizeGain;
          extraDraw = -0.14 * arc * humanizeGain;
          gapIndexPress = clamp(0.10 + 0.55 * Math.pow(Math.max(0, Math.sin((u - 0.35) * Math.PI)), 2), 0.05, 0.7);
          gapTension = lerp(0.12, 0.58, smoothstep((u - 0.4) / 0.5));
          flickFlash = 0.35 * arc * humanizeGain;
        } else {
          // Fast high-density pro flow
          extraRoll = turnDir * 0.14 * arc * humanizeGain;
          flickFlash = 0.25 * arc * humanizeGain;
        }
      }

      const elbowArcX = (turnMode === 'board-turn' ? 0.36 : 0.34) * arc;
      const elbowArcZ = (turnMode === 'board-turn' ? 0.22 : 0.28) * arc;

      return {
        knife: {
          x: lerp(from.x, to.x, easeU) + elbowArcX,
          y: arcY + extraY,
          z: lerp(from.z, to.z, easeU) + elbowArcZ,
          rotY: lerp(from.rotY, to.rotY, rotU),
          pitch: lerp(from.pitch, to.pitch, easeU) - 0.14 * arc + extraPitch,
          roll: lerp(from.roll, to.roll, easeU) + (turnMode === 'board-turn' ? 0.10 : turnDir * 0.24) * arc + extraRoll,
          yawDrift: extraYaw,
          drawOffset: lerp(from.drawOffset, to.drawOffset, easeU) + 0.16 * arc + extraDraw,
          pivotZ: lerp(from.pivotZ, to.pivotZ, easeU),
          impactEnergy: 0,
          indexPress: gapIndexPress,
          gripTension: gapTension,
          flickFlash,
          visible: true,
        },
        boardRotY,
        segment: 'gap',
        pass: p,
        nextPass: next,
        gapU: u,
        outroU: 0,
      };
    }
  }

  // Outro: right hand pulls off right/bottom edge; in board-turn mode, slab smoothly rotates upright 0°!
  const exitStart = lastPass.endTime;
  const exitDur = 0.68;
  const u = clamp((t - exitStart) / exitDur, 0, 1);
  const from = evaluateKnifeInPass(lastPass, lastPass.endTime, motionStyle, turnMode, stickyAmt, humanizeGain);
  const easeU = smoothstep(u);
  const boardRotY =
    turnMode === 'board-turn' && lastPass.axis === 'horizontal'
      ? lerp(-Math.PI / 2, 0, easeInOutCubic(u))
      : 0;

  return {
    knife: {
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
      indexPress: from.indexPress * (1 - easeU),
      gripTension: 0.15 * (1 - easeU),
      flickFlash: 0,
      visible: u < 0.99,
    },
    boardRotY,
    segment: 'outro',
    pass: lastPass,
    gapU: 0,
    outroU: u,
  };
}

/**
 * Evaluates anatomically coordinated left stabilizing hand pose (100% pure function of t):
 * - R1–R4 (<=8 cuts): cat-claw steadies left edge, proactively stepping back as right blade approaches.
 * - Board-turn gaps & outro straighten: gracefully pivots slab 90° clockwise / back upright.
 * - Dense high-speed sweeps (32+ cuts) & final hold: smoothly glides off-frame so full pixel portrait shines.
 */
function evaluateLeftHand(
  raw: RawMotionSample,
  t: number,
  turnMode: TurnMode,
  enableLeftHand: boolean,
  humanizeGain: number,
): TimelineState['leftHand'] {
  if (!enableLeftHand) {
    return {
      x: -4.6,
      y: SLAB_HEIGHT + 0.25,
      z: 2.6,
      rotY: -0.7,
      pinch: 0,
      wristBend: 0,
      opacity: 0,
      visible: false,
    };
  }

  const knife = raw.knife;
  const totalRotY = knife.rotY + knife.yawDrift;
  const knifeWorldX = knife.x + Math.sin(totalRotY) * knife.drawOffset;
  const knifeWorldZ = knife.z + Math.cos(totalRotY) * knife.drawOffset;

  const offX = -4.95;
  const offZ = 3.45;
  const offRotY = -0.82;
  const breath = handBreath(t + 1.1) * humanizeGain;

  const computeSteadyPose = (p: CutPass): { x: number; y: number; z: number; rotY: number; pinch: number; active: boolean } => {
    // Active on R1..R5 (1..16 cuts, pulled slightly back on 16-cut passes), physically withdrawn off-frame on 32+ passes
    if (p.numCuts >= 32) {
      return { x: offX, y: SLAB_HEIGHT + 0.22, z: offZ, rotY: offRotY, pinch: 0, active: false };
    }

    const isHorizontalWrist = turnMode === 'wrist-turn' && p.axis === 'horizontal';
    if (isHorizontalWrist) {
      // During horizontal wrist-turn passes, steady the far-left / lower-left edge safely away from blade tip
      const safeZ = clamp(knifeWorldZ + 1.38, -0.95, 1.92);
      const pullBack = p.numCuts >= 16 ? 0.45 : 0;
      return {
        x: -2.26 - pullBack,
        y: SLAB_HEIGHT + 0.03,
        z: safeZ,
        rotY: -0.80,
        pinch: clamp(0.32 + knife.indexPress * 0.45, 0.2, 0.85),
        active: true,
      };
    }

    // Vertical cuts (and ALL board-turn cuts!): cat-claw rests firmly on the left slab edge,
    // entering gracefully from bottom-left and stepping back with full clearance on far-left columns!
    const safeRetreatX = clamp(knifeWorldX - 1.85, -3.25, -1.22);
    const pullBack = p.numCuts >= 16 ? 0.35 : 0;
    const x = safeRetreatX - pullBack;
    const approach = clamp((-knifeWorldX + 0.3) / 1.8, 0, 1);
    const z = 0.58 + approach * 0.24 + breath * 0.035;
    const rotY = -0.44 - approach * 0.12 + breath * 0.025;
    const pinch = clamp(0.38 + knife.indexPress * 0.55 - approach * 0.15, 0.20, 0.96);

    return {
      x,
      y: SLAB_HEIGHT + 0.015 + approach * 0.045,
      z,
      rotY,
      pinch,
      active: true,
    };
  };

  if (raw.segment === 'pass') {
    const p = raw.pass;
    const sp = computeSteadyPose(p);

    // Smooth physical slide-in from off-frame on very first pass (always 100% opaque — never ghostly!)
    let entryBlend = 1.0;
    if (p.index === 0) {
      entryBlend = smoothstep((t - p.startTime) / 0.36);
    }

    if (!sp.active || entryBlend <= 0.005) {
      return {
        x: offX,
        y: SLAB_HEIGHT + 0.24,
        z: offZ,
        rotY: offRotY,
        pinch: 0,
        wristBend: 0,
        opacity: 0,
        visible: false,
      };
    }

    const x = lerp(offX, sp.x, entryBlend);
    const z = lerp(offZ, sp.z, entryBlend);
    const y = lerp(SLAB_HEIGHT + 0.28, sp.y, entryBlend);
    const rotY = lerp(offRotY, sp.rotY, entryBlend);

    return {
      x,
      y,
      z,
      rotY,
      pinch: sp.pinch * entryBlend,
      wristBend: breath * 0.08,
      opacity: 1,
      visible: true,
    };
  }

  if (raw.segment === 'gap' && raw.nextPass) {
    const u = raw.gapU;
    const eu = easeInOutCubic(u);
    const arc = Math.sin(u * Math.PI);
    const prevPose = computeSteadyPose(raw.pass);
    const nextPose = computeSteadyPose(raw.nextPass);

    if (turnMode === 'board-turn') {
      // Left hand physically glides in from off-frame onto slab edge, pivots block 90°, and glides back out opaque!
      const isTurningCW = raw.nextPass.axis === 'horizontal';
      const engage = smoothstep(u / 0.24) * smoothstep((1 - u) / 0.24);
      const isVisible = prevPose.active || nextPose.active || engage > 0.005;
      if (!isVisible) {
        return {
          x: offX,
          y: SLAB_HEIGHT + 0.24,
          z: offZ,
          rotY: offRotY,
          pinch: 0,
          wristBend: 0,
          opacity: 0,
          visible: false,
        };
      }

      const turnX = -1.42 + 0.22 * arc;
      const turnZ = isTurningCW ? lerp(0.76, 0.08, eu) : lerp(0.08, 0.76, eu);
      const turnRotY = isTurningCW ? lerp(-0.52, -0.22, eu) : lerp(-0.22, -0.52, eu);

      const baseFromX = prevPose.active ? prevPose.x : offX;
      const baseFromZ = prevPose.active ? prevPose.z : offZ;
      const baseFromRot = prevPose.active ? prevPose.rotY : offRotY;
      const baseToX = nextPose.active ? nextPose.x : offX;
      const baseToZ = nextPose.active ? nextPose.z : offZ;
      const baseToRot = nextPose.active ? nextPose.rotY : offRotY;

      const x = lerp(lerp(baseFromX, baseToX, eu), turnX, engage);
      const z = lerp(lerp(baseFromZ, baseToZ, eu), turnZ, engage);
      const rotY = lerp(lerp(baseFromRot, baseToRot, eu), turnRotY, engage);
      const y = SLAB_HEIGHT + 0.03 + 0.12 * (1 - engage);

      return {
        x,
        y,
        z,
        rotY,
        pinch: 0.82 * engage,
        wristBend: (isTurningCW ? -0.14 : 0.14) * arc * humanizeGain,
        opacity: 1,
        visible: true,
      };
    }

    // Wrist-turn gap: physically slide off-screen before 32+ dense sweeps (100% opaque, never ghost-fade!)
    if (!prevPose.active && !nextPose.active) {
      return {
        x: offX,
        y: SLAB_HEIGHT + 0.24,
        z: offZ,
        rotY: offRotY,
        pinch: 0,
        wristBend: 0,
        opacity: 0,
        visible: false,
      };
    }
    const stillVisible =
      (prevPose.active && nextPose.active) ||
      (prevPose.active && eu < 0.995) ||
      (nextPose.active && eu > 0.005);
    return {
      x: lerp(prevPose.x, nextPose.x, eu) - 0.18 * arc,
      y: lerp(prevPose.y, nextPose.y, eu) + 0.14 * arc,
      z: lerp(prevPose.z, nextPose.z, eu) + 0.12 * arc,
      rotY: lerp(prevPose.rotY, nextPose.rotY, eu),
      pinch: lerp(prevPose.pinch, nextPose.pinch, eu) * (1 - 0.6 * arc),
      wristBend: breath * 0.08,
      opacity: stillVisible ? 1 : 0,
      visible: stillVisible,
    };
  }

  // Outro: in board-turn mode, left hand physically glides in to straighten completed slab then slides off-frame opaque!
  const exitElapsed = t - raw.pass.endTime;
  if (turnMode === 'board-turn' && raw.pass.axis === 'horizontal') {
    const turnDur = 0.68;
    const withdrawDur = 0.44;
    if (exitElapsed < turnDur + withdrawDur) {
      if (exitElapsed < turnDur) {
        const u = clamp(exitElapsed / turnDur, 0, 1);
        const eu = easeInOutCubic(u);
        const engage = smoothstep(u / 0.22);
        const show = engage > 0.005;
        return {
          x: lerp(offX, -1.78 + 0.18 * Math.sin(u * Math.PI), engage),
          y: lerp(SLAB_HEIGHT + 0.22, SLAB_HEIGHT + 0.03, engage),
          z: lerp(offZ, lerp(-0.22, 0.56, eu), engage),
          rotY: lerp(offRotY, lerp(-0.34, -0.74, eu), engage),
          pinch: 0.78 * engage * (1 - 0.3 * u),
          wristBend: 0.12 * Math.sin(u * Math.PI) * humanizeGain,
          opacity: show ? 1 : 0,
          visible: show,
        };
      }
      const w = clamp((exitElapsed - turnDur) / withdrawDur, 0, 1);
      const ew = smoothstep(w);
      const show = ew < 0.995;
      return {
        x: lerp(-1.78, offX, ew),
        y: lerp(SLAB_HEIGHT + 0.03, SLAB_HEIGHT + 0.32, ew),
        z: lerp(0.56, offZ, ew),
        rotY: lerp(-0.74, offRotY, ew),
        pinch: 0.4 * (1 - ew),
        wristBend: 0,
        opacity: show ? 1 : 0,
        visible: show,
      };
    }
  }

  return {
    x: offX,
    y: SLAB_HEIGHT + 0.3,
    z: offZ,
    rotY: offRotY,
    pinch: 0,
    wristBend: 0,
    opacity: 0,
    visible: false,
  };
}

function computeRecentImpactPulse(
  passes: CutPass[],
  t: number,
  style: KnifeMotionStyle,
): number {
  const styleWeight =
    style === 'press-cut'
      ? 1.25
      : style === 'draw-slice'
        ? 0.72
        : style === 'push-slice'
          ? 0.82
          : 0.95;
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

/**
 * Lightweight shutter-endpoint probe for export motion-blur sampling and temporal shadow endpoints:
 * evaluates only board rotation and hand/knife kinematics (skips central-difference forearmLag,
 * impact camera punch, and stageLabel string allocation).
 */
export function evaluateShutterProbe(
  schedule: TimelineSchedule,
  rawTime: number,
  opts: EvaluateTimelineOptions = {},
): ShutterMotionProbe {
  const motionStyle: KnifeMotionStyle = opts.motionStyle ?? 'draw-slice';
  const materialStyle: MaterialStyle = opts.materialStyle ?? 'chocolate';
  const humanizeLevel: HumanizeLevel = opts.humanizeLevel ?? 'vivid';
  const turnMode: TurnMode = opts.turnMode ?? 'board-turn';
  const enableLeftHand: boolean = opts.enableLeftHand ?? true;

  const humanizeGain = getHumanizeGain(humanizeLevel);
  const stickyAmt = getMaterialStickiness(materialStyle);
  const t = clamp(rawTime, 0, schedule.duration);

  const raw = evaluateRawMotionAt(schedule.passes, t, motionStyle, turnMode, stickyAmt, humanizeGain);
  const k = raw.knife;
  const lh = enableLeftHand
    ? evaluateLeftHand(raw, t, turnMode, true, humanizeGain)
    : { x: -4, y: SLAB_HEIGHT + 0.3, z: 1, rotY: -0.5, opacity: 0, visible: false };

  return {
    boardRotY: raw.boardRotY,
    knifeVisible: k.visible,
    knifeX: k.x,
    knifeY: k.y,
    knifeZ: k.z,
    knifeRotY: k.rotY,
    knifeYawDrift: k.yawDrift,
    knifePitch: k.pitch,
    knifeDrawOffset: k.drawOffset,
    leftVisible: lh.visible && lh.opacity > 0.01,
    leftX: lh.x,
    leftY: lh.y,
    leftZ: lh.z,
    leftRotY: lh.rotY,
    leftOpacity: lh.opacity,
  };
}

export function evaluateTimeline(
  schedule: TimelineSchedule,
  rawTime: number,
  motionOrOptions: KnifeMotionStyle | EvaluateTimelineOptions = 'draw-slice',
): TimelineState {
  const opts: EvaluateTimelineOptions =
    typeof motionOrOptions === 'string'
      ? { motionStyle: motionOrOptions }
      : motionOrOptions;

  const motionStyle: KnifeMotionStyle = opts.motionStyle ?? 'draw-slice';
  const materialStyle: MaterialStyle = opts.materialStyle ?? 'chocolate';
  const humanizeLevel: HumanizeLevel = opts.humanizeLevel ?? 'vivid';
  const turnMode: TurnMode = opts.turnMode ?? 'board-turn';
  const enableLeftHand: boolean = opts.enableLeftHand ?? true;

  const humanizeGain = getHumanizeGain(humanizeLevel);
  const stickyAmt = getMaterialStickiness(materialStyle);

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

  // Evaluate raw 6-DOF pose + deterministic central-difference lateral velocity for forearm lag
  const raw = evaluateRawMotionAt(passes, t, motionStyle, turnMode, stickyAmt, humanizeGain);
  const k = raw.knife;

  let wristBend = 0;
  let forearmLag = 0;
  let indexPress = 0;
  let gripTension = 0;
  let flickFlash = 0;

  if (humanizeGain > 0.001 && k.visible) {
    const totalRotY = k.rotY + k.yawDrift;
    const sinY = Math.sin(totalRotY);
    const cosY = Math.cos(totalRotY);
    const centerX = k.x + sinY * k.drawOffset;
    const centerZ = k.z + cosY * k.drawOffset;

    // 1. Virtual right-elbow anchored anatomical IK wrist bend (keeps blade 100% locked straight!)
    const hBlend = clamp(totalRotY / (Math.PI * 0.5), 0, 1);
    const elbowX = lerp(2.95, 6.45, hBlend);
    const elbowZ = lerp(6.35, 2.75, hBlend);
    const wristWorldX = centerX + sinY * 3.71 + cosY * 0.54;
    const wristWorldZ = centerZ + cosY * 3.71 - sinY * 0.54;
    const toElbowAngle = Math.atan2(elbowX - wristWorldX, elbowZ - wristWorldZ);
    const diff = wrapAngle(toElbowAngle - totalRotY);
    wristBend = clamp(diff * 0.72, -0.42, 0.42) * humanizeGain;

    // Subtle airborne wrist micro-breathing
    const airMask = smoothstep(clamp((k.y - (SLAB_HEIGHT + 0.06)) / 0.28, 0, 1));
    wristBend += handBreath(t + 0.6) * 0.022 * airMask * humanizeGain;

    // 2. Deterministic central-difference lateral velocity -> forearm/sleeve follow-through lag
    const hDt = 0.028;
    const rawPrev = evaluateRawMotionAt(
      passes,
      clamp(t - hDt, 0, schedule.duration),
      motionStyle,
      turnMode,
      stickyAmt,
      humanizeGain,
    );
    const rawNext = evaluateRawMotionAt(
      passes,
      clamp(t + hDt, 0, schedule.duration),
      motionStyle,
      turnMode,
      stickyAmt,
      humanizeGain,
    );
    const vx = (rawNext.knife.x - rawPrev.knife.x) / (2 * hDt);
    const vz = (rawNext.knife.z - rawPrev.knife.z) / (2 * hDt);
    // Project velocity onto knife's local lateral right axis (+X local = (cosY, -sinY))
    const vLat = vx * cosY - vz * sinY;
    forearmLag = clamp(-vLat * 0.032, -0.17, 0.17) * humanizeGain;

    indexPress = clamp(k.indexPress, 0, 1) * humanizeGain;
    gripTension = clamp(k.gripTension, 0, 1) * humanizeGain;
    flickFlash = clamp(k.flickFlash, 0, 1) * humanizeGain;
  }

  const leftHand = evaluateLeftHand(raw, t, turnMode, enableLeftHand, humanizeGain);

  // Organic tabletop camera breathing + tasteful impact micro-punch + gentle board-turn resonance
  const normT = t / Math.max(0.001, schedule.duration);
  const impactPulse = computeRecentImpactPulse(passes, t, motionStyle);
  const trackWeight = k.visible ? 0.018 : 0;
  const turnRollBreath = Math.sin(raw.boardRotY * 2) * 0.022 * humanizeGain;

  const camera = {
    roll:
      0.030 * Math.cos(normT * Math.PI * 1.65 + 0.35) +
      turnRollBreath +
      0.003 * impactPulse * Math.sin(t * 48),
    offsetX:
      0.055 * Math.sin(normT * Math.PI * 1.3) +
      k.x * trackWeight +
      0.005 * impactPulse * Math.sin(t * 70),
    offsetZ:
      0.042 * Math.cos(normT * Math.PI * 1.15) +
      k.z * trackWeight +
      0.008 * impactPulse * Math.cos(t * 82),
    zoomScale: 1.0 + 0.01 * Math.sin(normT * Math.PI) + 0.004 * impactPulse,
  };

  const stageLabel = opts.skipStageLabel
    ? ''
    : isFinished
      ? `${lastPass.colsAfter}×${lastPass.rowsAfter} 完成`
      : `${activePass.colsBefore}×${activePass.rowsBefore} → ${activePass.colsAfter}×${activePass.rowsAfter}`;

  return {
    time: t,
    duration: schedule.duration,
    activePassIndex,
    isFinished,
    axis: activePass.axis,
    sweepDir: activePass.sweepDir,
    zipDir: motionStyle === 'push-slice' ? -1 : 1,
    boardRotY: raw.boardRotY,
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
    knife: {
      x: k.x,
      y: k.y,
      z: k.z,
      rotY: k.rotY,
      pitch: k.pitch,
      roll: k.roll,
      yawDrift: k.yawDrift,
      drawOffset: k.drawOffset,
      pivotZ: k.pivotZ,
      impactEnergy: k.impactEnergy,
      deform: {
        wristBend,
        indexPress,
        forearmLag,
        gripTension,
        flickFlash,
      },
      visible: k.visible,
    },
    leftHand,
    camera,
  };
}
