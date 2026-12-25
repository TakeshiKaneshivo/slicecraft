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

/**
 * Deterministic pseudo-random value in [-1, +1] for organic per-cut micro-variation
 * without breaking seekability or multi-sample temporal motion blur export.
 */
function cutHash(passIdx: number, cutIdx: number, salt: number): number {
  const x = Math.sin(passIdx * 127.1 + cutIdx * 311.7 + salt * 74.7) * 43758.5453123;
  return (x - Math.floor(x)) * 2 - 1;
}

/**
 * Smooth multi-frequency human airborne hand micro-breathing (strictly gated off on slab contact).
 */
function handBreath(t: number): number {
  return (
    0.52 * Math.sin(t * 5.2 + 0.4) +
    0.31 * Math.sin(t * 9.3 + 1.7) +
    0.17 * Math.sin(t * 14.1 + 2.9)
  );
}

/**
 * Endpoint-exact damped spring overshoot curve for the 90-degree wrist flourish:
 * 0 at u=0, subtle -3% anticipation wind-up, crisp ~4.2% overshoot whip, exact 1.0 at u=1.
 */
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

function motionIntensity(style: KnifeMotionStyle): number {
  switch (style) {
    case 'classic':
      return 0.0;
    case 'gentle':
      return 0.52;
    case 'dynamic':
    default:
      return 1.0;
  }
}

interface RoundProfile {
  passDuration: number;
  rotateGap: number;
  splitDuration: number;
  isSweepMode: boolean;
}

const CALM_ROUND_PROFILES: RoundProfile[] = [
  { passDuration: 0.90, rotateGap: 0.38, splitDuration: 0.18, isSweepMode: false },
  { passDuration: 1.22, rotateGap: 0.36, splitDuration: 0.16, isSweepMode: false },
  { passDuration: 1.68, rotateGap: 0.34, splitDuration: 0.14, isSweepMode: false },
  { passDuration: 2.08, rotateGap: 0.30, splitDuration: 0.12, isSweepMode: false },
  { passDuration: 2.12, rotateGap: 0.28, splitDuration: 0.095, isSweepMode: true },
  { passDuration: 2.12, rotateGap: 0.26, splitDuration: 0.08, isSweepMode: true },
  { passDuration: 2.12, rotateGap: 0.26, splitDuration: 0.07, isSweepMode: true },
  { passDuration: 2.15, rotateGap: 0.26, splitDuration: 0.06, isSweepMode: true },
];

export function buildTimelineSchedule(
  maxGrid: GridResolution,
  durationSec: VideoDuration = DEFAULT_VIDEO_DURATION,
): TimelineSchedule {
  const rounds = Math.round(Math.log2(maxGrid));
  // Proportional outro hold (6% of total duration, clamped to [1.4s, 2.2s]):
  // keeps default 30s at exact 1.80s while ensuring >=1.40s headroom for finale chord + reverb tail & knife exit.
  const outroHoldSec = clamp(durationSec * 0.06, 1.4, 2.2);
  const cuttingWindowSec = Math.max(1.0, durationSec - outroHoldSec);

  let rawCuttingTotal = 0;
  for (let r = 0; r < rounds; r++) {
    const profile = CALM_ROUND_PROFILES[Math.min(r, CALM_ROUND_PROFILES.length - 1)];
    rawCuttingTotal += profile.passDuration * 2;
    rawCuttingTotal += r < rounds - 1 ? profile.rotateGap * 2 : profile.rotateGap;
  }
  const timeScale = cuttingWindowSec / rawCuttingTotal;

  const passes: CutPass[] = [];
  const milestones: Array<{ label: string; time: number }> = [{ label: '1×1', time: 0 }];

  let cursor = 0.0;
  let cols = 1;
  let rows = 1;

  for (let r = 0; r < rounds; r++) {
    const profile = CALM_ROUND_PROFILES[Math.min(r, CALM_ROUND_PROFILES.length - 1)];
    const passDur = profile.passDuration * timeScale;
    const rotateGap = profile.rotateGap * timeScale;
    const baseSplitDur = profile.splitDuration * clamp(timeScale, 0.42, 1.35);

    for (let dirIdx = 0; dirIdx < 2; dirIdx++) {
      const axis: 'vertical' | 'horizontal' = dirIdx === 0 ? 'vertical' : 'horizontal';
      const colsBefore = cols;
      const rowsBefore = rows;
      const colsAfter = axis === 'vertical' ? cols * 2 : cols;
      const rowsAfter = axis === 'horizontal' ? rows * 2 : rows;
      const numCuts = axis === 'vertical' ? colsBefore : rowsBefore;

      const startTime = cursor;
      const endTime = cursor + passDur;

      let firstCutTime: number;
      let lastCutTime: number;
      let cutInterval: number;

      if (numCuts === 1) {
        firstCutTime = startTime + (r === 0 && dirIdx === 0 ? passDur * 0.68 : passDur * 0.52);
        lastCutTime = firstCutTime;
        cutInterval = 1.0;
      } else if (!profile.isSweepMode) {
        const slot = passDur / numCuts;
        firstCutTime = startTime + slot * 0.54;
        cutInterval = slot;
        lastCutTime = firstCutTime + (numCuts - 1) * cutInterval;
      } else {
        const margin = Math.min(0.06, passDur * 0.035);
        firstCutTime = startTime + margin;
        lastCutTime = endTime - margin;
        cutInterval = (lastCutTime - firstCutTime) / (numCuts - 1);
      }

      const isVeryLastPass = r === rounds - 1 && dirIdx === 1;
      const gapAfterPass = isVeryLastPass ? outroHoldSec : rotateGap;
      // Guarantee every cell bevel/color split completes strictly before shader handoff to the next pass
      const availableAfterLastCut = (endTime - lastCutTime) + gapAfterPass;
      const splitDur = Math.min(baseSplitDur, Math.max(0.015, availableAfterLastCut - 0.014));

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

interface KnifeLocalPose {
  x: number;
  y: number;
  z: number;
  rotY: number;
  pitch: number;
  roll: number;
  yawDrift: number;
  drawOffset: number;
  impactEnergy: number;
}

/**
 * Evaluates 6-DOF human-feel knife kinematics inside an active cut pass.
 * When `intensity === 0`, cleanly degrades to classic minimal mechanical precision.
 */
function evaluateKnifeInPass(
  pass: CutPass,
  t: number,
  intensity: number,
): KnifeLocalPose {
  const isV = pass.axis === 'vertical';
  const rotY = isV ? 0 : Math.PI / 2;

  const restY = SLAB_HEIGHT + 0.72;
  const strikeY = SLAB_HEIGHT - 0.03;

  let coord = 0;
  let y = restY;
  let pitch = 0;
  let roll = 0;
  let yawDrift = 0;
  let drawOffset = 0;
  let impactEnergy = 0;

  if (pass.numCuts === 1) {
    coord = 0;
    const hVar = 1 + cutHash(pass.index, 0, 1) * 0.05 * intensity;
    const activeRestY = strikeY + (restY - strikeY) * hVar;

    if (t <= pass.firstCutTime) {
      const local = clamp(
        (t - pass.startTime) / Math.max(0.001, pass.firstCutTime - pass.startTime),
        0,
        1,
      );
      if (local < 0.56) {
        // Deliberate poise -> anticipation lift + wrist cock-up + slight draw back
        const ant = local / 0.56;
        const antSin = Math.sin(ant * Math.PI);
        y = activeRestY + (0.06 + 0.11 * intensity) * antSin;
        pitch = (-0.015 * (1 - intensity) + 0.088 * intensity) * Math.sin(ant * Math.PI * 0.88);
        drawOffset = 0.16 * intensity * easeInOutCubic(ant);
        roll = -0.042 * intensity * antSin;
        yawDrift = 0.014 * intensity * Math.sin(ant * Math.PI);
      } else {
        // Whip-snap downward chop + forward draw-slice + heel-to-tip pitch rock
        const dropT = (local - 0.56) / 0.44;
        const snap = lerp(easeInCubic(dropT), Math.pow(dropT, 3.35), intensity);
        y = lerp(activeRestY + 0.03 * intensity, strikeY, snap);
        drawOffset = lerp(0.16, -0.16, snap) * intensity;
        pitch = lerp(0.075, -0.062, Math.pow(dropT, 1.55)) * intensity - 0.025 * (1 - intensity) * dropT;
        roll = lerp(-0.02, 0.0, snap) * intensity;
        yawDrift = (1 - smoothstep(dropT * 1.4)) * 0.008 * intensity;
      }
    } else {
      const liftT = clamp(
        (t - pass.firstCutTime) / Math.max(0.001, pass.endTime - pass.firstCutTime),
        0,
        1,
      );
      const dtImpact = t - pass.firstCutTime;
      impactEnergy = Math.exp(-dtImpact * 17) * intensity;

      if (liftT < 0.22) {
        // Elastic impact bite & micro-recoil settle inside cut seam
        const u = liftT / 0.22;
        const recoil = Math.exp(-u * 4.5);
        y = strikeY - 0.018 * intensity * recoil * Math.cos(u * 11);
        drawOffset = (-0.16 - 0.04 * (1 - recoil)) * intensity;
        pitch = -0.062 * recoil * intensity;
      } else {
        // Confident wrist-flick lift + graceful roll banking
        const u = clamp((liftT - 0.22) / 0.78, 0, 1);
        const lift = lerp(easeOutCubic(u), 1 - Math.pow(1 - u, 2.55), intensity);
        y = lerp(strikeY, activeRestY, lift);
        drawOffset = lerp(-0.20, 0.0, easeInOutCubic(u)) * intensity;
        pitch = 0.068 * Math.sin(u * Math.PI) * intensity;
        roll = 0.085 * Math.sin(u * Math.PI) * intensity;
      }
    }
  } else if (!pass.isSweepMode) {
    // Discrete multi-cut chopping (2, 4, or 8 cuts) with human wrist rhythm
    const slot = pass.cutInterval;
    const rel = (t - (pass.firstCutTime - slot * 0.55)) / slot;
    const idx = clamp(Math.floor(rel), 0, pass.numCuts - 1);
    const f = clamp(rel - idx, 0, 1);

    const targetCoord = cutIndexToWorldCoord(idx, pass.numCuts);
    const prevCoord = idx === 0 ? targetCoord : cutIndexToWorldCoord(idx - 1, pass.numCuts);
    const moveDir = targetCoord >= prevCoord ? 1 : -1;

    // Deterministic organic per-cut micro-variance (kept subtle & authentic)
    const hVar = 1 + cutHash(pass.index, idx, 1) * 0.075 * intensity;
    const pVar = 1 + cutHash(pass.index, idx, 2) * 0.14 * intensity;
    const yawSeed = cutHash(pass.index, idx, 3) * 0.016 * intensity;
    const drawAmp = (pass.numCuts >= 8 ? 0.095 : pass.numCuts >= 4 ? 0.125 : 0.145) * intensity;

    if (f < 0.34) {
      const u = f / 0.34;
      const moveEase = easeInOutCubic(u);
      coord = lerp(prevCoord, targetCoord, moveEase);
      // Curved parabolic arc lift + banking roll toward travel + anticipation pull back
      y = lerp(restY * 0.92, restY + 0.07 * intensity, Math.sin(u * Math.PI));
      roll = moveDir * (isV ? -1 : 1) * 0.088 * intensity * Math.sin(u * Math.PI);
      pitch = 0.062 * intensity * pVar * smoothstep(u);
      drawOffset = lerp(-drawAmp * 0.35, drawAmp, smoothstep(u));
      yawDrift = yawSeed * Math.sin(u * Math.PI);
    } else if (f < 0.55) {
      // Fast whip downstroke + forward draw-slice; coord & yaw lock strictly dead-center!
      coord = targetCoord;
      const dropT = (f - 0.34) / 0.21;
      const snap = lerp(easeInCubic(dropT), Math.pow(dropT, 3.2), intensity);
      y = lerp(restY * 0.92, strikeY, snap);
      drawOffset = lerp(drawAmp, -drawAmp, snap);
      pitch =
        lerp(0.062, -0.052, Math.pow(dropT, 1.5)) * intensity * pVar -
        0.02 * (1 - intensity) * dropT;
      roll = lerp(moveDir * 0.02, 0.0, snap) * intensity;
      yawDrift = yawSeed * (1 - smoothstep(dropT * 1.5)) * 0.35;
    } else if (f < 0.68) {
      // Tactile micro-bite & elastic settle at cut bottom
      coord = targetCoord;
      const u = (f - 0.55) / 0.13;
      const recoil = Math.exp(-u * 4.8);
      impactEnergy = recoil * intensity;
      y = strikeY - 0.014 * intensity * recoil * Math.cos(u * 10);
      drawOffset = -drawAmp * (1 + 0.18 * (1 - recoil));
      pitch = -0.052 * recoil * intensity * pVar;
    } else {
      // Snappy wrist-flick lift preparing for next cut
      coord = targetCoord;
      const liftT = (f - 0.68) / 0.32;
      const lift = lerp(easeOutCubic(liftT), 1 - Math.pow(1 - liftT, 2.5), intensity);
      y = lerp(strikeY, restY * 0.92, lift);
      drawOffset = lerp(-drawAmp * 1.15, -drawAmp * 0.35, easeInOutCubic(liftT));
      pitch = 0.05 * Math.sin(liftT * Math.PI) * intensity;
      roll = (isV ? -1 : 1) * 0.055 * Math.sin(liftT * Math.PI) * intensity;
    }

    const heightScale = (pass.numCuts >= 8 ? 0.72 : pass.numCuts >= 4 ? 0.85 : 1.0) * hVar;
    y = strikeY + (y - strikeY) * heightScale;
  } else {
    // High-speed sweep mode (16, 32, 64, 128 cuts): chef tap-chop with 4/4 rhythmic wrist groove
    const sweepT = clamp(
      (t - pass.firstCutTime) / Math.max(0.001, pass.lastCutTime - pass.firstCutTime),
      0,
      1,
    );
    const startCoord = cutIndexToWorldCoord(0, pass.numCuts);
    const endCoord = cutIndexToWorldCoord(pass.numCuts - 1, pass.numCuts);
    coord = lerp(startCoord, endCoord, sweepT);

    const phase = sweepT * (pass.numCuts - 1);
    const cutIdx = Math.floor(phase);
    const frac = phase - cutIdx;

    // Asymmetric fast-snap-down / rounded-rebound chop envelope
    const classicBounce = Math.sin(frac * Math.PI);
    const skewed = Math.pow(frac, 0.72);
    const dynamicBounce = 1 - Math.pow(Math.abs(2 * skewed - 1), 1.65);
    const bounce = lerp(classicBounce, dynamicBounce, intensity);

    // 4/4 rhythmic strong-beat wrist accent (synced directly to soundEngine 4/4 pulse!)
    const isStrongBeat = cutIdx % 4 === 0;
    const beatBoost = isStrongBeat ? 1 + 0.28 * intensity : 1.0;

    const baseAmp = pass.numCuts >= 64 ? 0.085 : pass.numCuts >= 32 ? 0.135 : 0.225;
    y = strikeY + 0.018 + bounce * baseAmp * beatBoost;

    // Velocity-coupled banking roll + subtle micro-sawing draw motion + strong-beat pitch nod
    const travelSign = isV ? -1 : 1;
    roll = travelSign * (0.072 + 0.032 * Math.cos(frac * Math.PI)) * intensity;
    pitch = (isStrongBeat ? -0.036 : -0.014) * (1 - bounce) * intensity;
    drawOffset = (pass.numCuts >= 64 ? 0.035 : 0.055) * Math.cos(phase * Math.PI) * intensity;

    if (frac < 0.24) {
      impactEnergy = Math.exp(-(frac / 0.24) * 3.8) * (isStrongBeat ? 0.65 : 0.32) * intensity;
    }

    if (t < pass.firstCutTime) {
      const preT = clamp(
        (t - pass.startTime) / Math.max(0.001, pass.firstCutTime - pass.startTime),
        0,
        1,
      );
      y = lerp(SLAB_HEIGHT + 0.42, strikeY + 0.03, easeInCubic(preT));
      pitch = lerp(0.05, 0.0, preT) * intensity;
    } else if (t > pass.lastCutTime) {
      const postT = clamp(
        (t - pass.lastCutTime) / Math.max(0.001, pass.endTime - pass.lastCutTime),
        0,
        1,
      );
      y = lerp(strikeY + 0.03, SLAB_HEIGHT + 0.42, easeOutCubic(postT));
      pitch = 0.06 * Math.sin(postT * Math.PI) * intensity;
    }
  }

  // Add subtle airborne human hand breathing strictly while blade is lifted above the slab
  const airMask = smoothstep(clamp((y - (strikeY + 0.06)) / 0.28, 0, 1));
  if (intensity > 0 && airMask > 0.001) {
    const breath = handBreath(t);
    roll += breath * 0.018 * intensity * airMask;
    pitch += handBreath(t + 1.3) * 0.012 * intensity * airMask;
    yawDrift += handBreath(t + 2.7) * 0.008 * intensity * airMask;
  }

  return isV
    ? { x: coord, y, z: 0, rotY, pitch, roll, yawDrift, drawOffset, impactEnergy }
    : { x: 0, y, z: coord, rotY, pitch, roll, yawDrift, drawOffset, impactEnergy };
}

/**
 * Computes decayed camera micro-impact pulse from the most recent blade strike.
 */
function computeRecentImpactPulse(
  passes: CutPass[],
  t: number,
  intensity: number,
): number {
  if (intensity <= 0.001) return 0;

  let bestPulse = 0;
  for (let i = 0; i < passes.length; i++) {
    const p = passes[i];
    if (t < p.firstCutTime) break;
    if (t > p.lastCutTime + 0.25) continue;

    let idx = 0;
    if (p.numCuts > 1) {
      idx = clamp(Math.floor((t - p.firstCutTime) / p.cutInterval), 0, p.numCuts - 1);
    }
    const tStrike = p.firstCutTime + idx * p.cutInterval;
    const dt = t - tStrike;
    if (dt >= 0 && dt < 0.24) {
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
                  ? 0.34
                  : 0.16;
      const pulse = Math.exp(-dt * 23) * weight * intensity;
      if (pulse > bestPulse) bestPulse = pulse;
    }
  }
  return bestPulse;
}

/**
 * Pure deterministic evaluator: given a schedule, exact time `t`, and motionStyle,
 * returns complete scene state (100% compatible with seeking & 4x/8x motion blur).
 */
export function evaluateTimeline(
  schedule: TimelineSchedule,
  rawTime: number,
  motionStyle: KnifeMotionStyle = 'dynamic',
): TimelineState {
  const t = clamp(rawTime, 0, schedule.duration);
  const { passes } = schedule;
  const lastPass = passes[passes.length - 1];
  const intensity = motionIntensity(motionStyle);

  // Determine which pass drives the slab shader (handoff happens cleanly mid-rotation-gap!)
  let activePassIndex = passes.length - 1;
  let isFinished = false;

  for (let i = 0; i < passes.length; i++) {
    const p = passes[i];
    const next = passes[i + 1];
    const handoffTime = next
      ? Math.min(
          next.startTime - 0.004,
          Math.max(p.lastCutTime + p.splitDuration + 0.008, (p.endTime + next.startTime) * 0.5),
        )
      : Math.min(schedule.duration, p.lastCutTime + p.splitDuration + 0.05);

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

  // Evaluate 6-DOF knife pose across active pass, 90° wrist flourish, or outro exit
  let knifePose: TimelineState['knife'] = {
    x: 0,
    y: SLAB_HEIGHT + 1.0,
    z: 0,
    rotY: 0,
    pitch: 0,
    roll: 0,
    yawDrift: 0,
    drawOffset: 0,
    impactEnergy: 0,
    visible: true,
  };

  let foundSegment = false;
  for (let i = 0; i < passes.length; i++) {
    const p = passes[i];
    const next = passes[i + 1];

    if (t >= p.startTime && t <= p.endTime) {
      const k = evaluateKnifeInPass(p, t, intensity);
      knifePose = { ...k, visible: true };
      foundSegment = true;
      break;
    }

    if (next && t > p.endTime && t < next.startTime) {
      // Dynamic 90-degree wrist flourish: curved radial arc + banked roll + 4-deg whip overshoot
      const u = clamp((t - p.endTime) / Math.max(0.001, next.startTime - p.endTime), 0, 1);
      const easeU = easeInOutCubic(u);
      const rotU = lerp(easeU, flourishOvershoot(u), intensity);
      const from = evaluateKnifeInPass(p, p.endTime, intensity);
      const to = evaluateKnifeInPass(next, next.startTime, intensity);

      const arc = Math.sin(u * Math.PI);
      const liftApex = SLAB_HEIGHT + 1.25 + 0.22 * intensity;
      const baseY = lerp(from.y, to.y, easeU);
      const arcY = Math.max(baseY, lerp(baseY, liftApex, Math.pow(arc, 0.85)));

      const turnDir = next.axis === 'horizontal' ? 1 : -1;
      // Subtle curved outward wrist path in XZ during the 90° turn
      const radialBulge = 0.24 * intensity * arc;

      knifePose = {
        x: lerp(from.x, to.x, easeU) + radialBulge,
        y: arcY,
        z: lerp(from.z, to.z, easeU) + radialBulge * 0.72,
        rotY: lerp(from.rotY, to.rotY, rotU),
        pitch: lerp(from.pitch, to.pitch, easeU) + (0.04 + 0.095 * intensity) * arc,
        roll: lerp(from.roll, to.roll, easeU) + turnDir * 0.24 * intensity * arc,
        yawDrift: 0,
        drawOffset: lerp(from.drawOffset, to.drawOffset, easeU) + 0.09 * intensity * arc,
        impactEnergy: 0,
        visible: true,
      };
      foundSegment = true;
      break;
    }
  }

  if (!foundSegment) {
    // Outro after last pass: knife glides smoothly off frame with natural wrist lift
    const exitStart = lastPass.endTime;
    const outroWindow = Math.max(0.4, schedule.duration - exitStart);
    const exitDur = clamp(outroWindow * 0.305, 0.40, 0.68);
    const u = clamp((t - exitStart) / exitDur, 0, 1);
    const from = evaluateKnifeInPass(lastPass, lastPass.endTime, intensity);
    const easeU = smoothstep(u);

    knifePose = {
      x: from.x + 1.15 * easeU,
      y: from.y + 0.95 * easeU,
      z: from.z + 2.65 * easeU,
      rotY: from.rotY + 0.08 * intensity * easeU,
      pitch: from.pitch + 0.10 * intensity * easeU,
      roll: from.roll + 0.14 * intensity * easeU,
      yawDrift: 0,
      drawOffset: from.drawOffset,
      impactEnergy: 0,
      visible: u < 0.99,
    };
  }

  // Organic tabletop camera breathing + tasteful micro-impact punch + subtle knife tracking
  const normT = t / Math.max(0.001, schedule.duration);
  const impactPulse = computeRecentImpactPulse(passes, t, intensity);
  const trackWeight = knifePose.visible ? 0.018 * intensity : 0;

  const camera = {
    roll:
      0.032 * Math.cos(normT * Math.PI * 1.65 + 0.35) +
      0.0032 * impactPulse * Math.sin(t * 48),
    offsetX:
      0.06 * Math.sin(normT * Math.PI * 1.3) +
      knifePose.x * trackWeight +
      0.005 * impactPulse * Math.sin(t * 70),
    offsetZ:
      0.045 * Math.cos(normT * Math.PI * 1.15) +
      knifePose.z * trackWeight +
      0.0085 * impactPulse * Math.cos(t * 82),
    zoomScale: 1.0 + 0.01 * Math.sin(normT * Math.PI) + 0.0044 * impactPulse,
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
    passActive: !isFinished,
    stageLabel,
    knife: knifePose,
    camera,
  };
}
