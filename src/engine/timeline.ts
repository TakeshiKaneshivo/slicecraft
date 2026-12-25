import type {
  CutPass,
  GridResolution,
  TimelineSchedule,
  TimelineState,
} from './types';

export const SLAB_SIZE = 4.0;
export const SLAB_HALF = SLAB_SIZE / 2;
export const SLAB_HEIGHT = 0.26;
export const FIXED_VIDEO_DURATION = 30.0;
const OUTRO_HOLD_SEC = 1.8;
const CUTTING_WINDOW_SEC = FIXED_VIDEO_DURATION - OUTRO_HOLD_SEC; // 28.20s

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
 * Calm, unhurried per-round timing weights normalized precisely to a fixed 30.00s video
 * (28.20s slicing + 1.80s final reveal hold) across all grid resolutions (64, 128, 256).
 */
interface RoundProfile {
  passDuration: number; // Relative duration of one directional pass (V or H)
  rotateGap: number; // Relative 90-degree knife swing gap between passes
  splitDuration: number; // Bevel + color morph duration after strike
  isSweepMode: boolean;
}

const CALM_ROUND_PROFILES: RoundProfile[] = [
  // Round 1: 1->2 (1 cut) — deliberate, unhurried opening chop
  { passDuration: 0.90, rotateGap: 0.38, splitDuration: 0.18, isSweepMode: false },
  // Round 2: 2->4 (2 cuts)
  { passDuration: 1.22, rotateGap: 0.36, splitDuration: 0.16, isSweepMode: false },
  // Round 3: 4->8 (4 cuts)
  { passDuration: 1.68, rotateGap: 0.34, splitDuration: 0.14, isSweepMode: false },
  // Round 4: 8->16 (8 cuts)
  { passDuration: 2.08, rotateGap: 0.30, splitDuration: 0.12, isSweepMode: false },
  // Round 5: 16->32 (16 cuts)
  { passDuration: 2.12, rotateGap: 0.28, splitDuration: 0.095, isSweepMode: true },
  // Round 6: 32->64 (32 cuts)
  { passDuration: 2.12, rotateGap: 0.26, splitDuration: 0.08, isSweepMode: true },
  // Round 7: 64->128 (64 cuts)
  { passDuration: 2.12, rotateGap: 0.26, splitDuration: 0.07, isSweepMode: true },
  // Round 8: 128->256 (128 cuts, optional ultra-detail mode)
  { passDuration: 2.15, rotateGap: 0.26, splitDuration: 0.06, isSweepMode: true },
];

export function buildTimelineSchedule(maxGrid: GridResolution): TimelineSchedule {
  const rounds = Math.round(Math.log2(maxGrid)); // 6, 7, or 8

  // Compute raw total cutting duration so we normalize cleanly to exact CUTTING_WINDOW_SEC (28.20s)
  let rawCuttingTotal = 0;
  for (let r = 0; r < rounds; r++) {
    const profile = CALM_ROUND_PROFILES[Math.min(r, CALM_ROUND_PROFILES.length - 1)];
    rawCuttingTotal += profile.passDuration * 2;
    // Vertical->Horizontal gap inside every round, plus Horizontal->NextVertical gap except after last round
    rawCuttingTotal += r < rounds - 1 ? profile.rotateGap * 2 : profile.rotateGap;
  }
  const timeScale = CUTTING_WINDOW_SEC / rawCuttingTotal;

  const passes: CutPass[] = [];
  const milestones: Array<{ label: string; time: number }> = [
    { label: '1×1', time: 0 },
  ];

  let cursor = 0.0;
  let cols = 1;
  let rows = 1;

  for (let r = 0; r < rounds; r++) {
    const profile = CALM_ROUND_PROFILES[Math.min(r, CALM_ROUND_PROFILES.length - 1)];
    const passDur = profile.passDuration * timeScale;
    const rotateGap = profile.rotateGap * timeScale;
    const splitDur = profile.splitDuration * Math.min(1.25, Math.max(0.85, timeScale));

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
        // Unhurried hover -> deliberate chop down
        firstCutTime = startTime + (r === 0 && dirIdx === 0 ? passDur * 0.68 : passDur * 0.52);
        lastCutTime = firstCutTime;
        cutInterval = 1.0;
      } else if (!profile.isSweepMode) {
        // Discrete chopping: evenly distributed slots inside passDur
        const slot = passDur / numCuts;
        firstCutTime = startTime + slot * 0.54;
        cutInterval = slot;
        lastCutTime = firstCutTime + (numCuts - 1) * cutInterval;
      } else {
        // Continuous smooth sweep across the slab
        const margin = Math.min(0.06, passDur * 0.035);
        firstCutTime = startTime + margin;
        lastCutTime = endTime - margin;
        cutInterval = (lastCutTime - firstCutTime) / (numCuts - 1);
      }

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
      cursor = endTime + (r === rounds - 1 && dirIdx === 1 ? 0 : rotateGap);
    }

    // Milestone after each full square round completes
    const doneTime = r === rounds - 1 ? cursor + 0.15 : cursor - rotateGap * 0.45;
    if (cols === 2 || cols === 8 || cols === 32 || cols === 64 || cols === 128 || cols === 256) {
      milestones.push({ label: `${cols}×${rows}`, time: Math.min(FIXED_VIDEO_DURATION, doneTime) });
    }
  }

  return {
    passes,
    duration: FIXED_VIDEO_DURATION,
    maxGrid,
    milestones,
  };
}

/**
 * World coordinate on the cut axis for cut index `i` out of `numCuts`.
 * Cuts always split the midpoint of each existing cell: (i + 0.5) / numCuts in [0, 1] -> [-SLAB_HALF, +SLAB_HALF].
 */
function cutIndexToWorldCoord(cutIdx: number, numCuts: number): number {
  const u = (cutIdx + 0.5) / numCuts;
  return (u - 0.5) * SLAB_SIZE;
}

/**
 * Computes knife world position (x, y, z) and rotation for a given pass at time t.
 */
function evaluateKnifeInPass(
  pass: CutPass,
  t: number,
): { x: number; y: number; z: number; rotY: number; pitch: number } {
  const isV = pass.axis === 'vertical';
  const rotY = isV ? 0 : Math.PI / 2;

  const restY = SLAB_HEIGHT + 0.72; // Lifted above slab (casts offset shadow)
  const strikeY = SLAB_HEIGHT - 0.03; // Blade edge sinks slightly into cut seam

  let coord = 0;
  let y = restY;
  let pitch = 0;

  if (pass.numCuts === 1) {
    coord = 0;
    if (t <= pass.firstCutTime) {
      const local = clamp((t - pass.startTime) / Math.max(0.001, pass.firstCutTime - pass.startTime), 0, 1);
      // Hover gently, lift slightly in anticipation, then chop fast
      if (local < 0.58) {
        y = restY + 0.06 * Math.sin((local / 0.58) * Math.PI);
      } else {
        const dropT = (local - 0.58) / 0.42;
        y = lerp(restY, strikeY, easeInCubic(dropT));
      }
      pitch = -0.025 * Math.sin(local * Math.PI);
    } else {
      const liftT = clamp((t - pass.firstCutTime) / Math.max(0.001, pass.endTime - pass.firstCutTime), 0, 1);
      // Brief 18% dwell in cut then snappy lift
      const u = clamp((liftT - 0.18) / 0.82, 0, 1);
      y = lerp(strikeY, restY, easeOutCubic(u));
    }
  } else if (!pass.isSweepMode) {
    // Discrete multi-cut chopping (2, 4, or 8 cuts)
    const slot = pass.cutInterval;
    // Map time into slot index around strike times
    const rel = (t - (pass.firstCutTime - slot * 0.55)) / slot;
    const idx = clamp(Math.floor(rel), 0, pass.numCuts - 1);
    const f = clamp(rel - idx, 0, 1);

    // Move to current slot coordinate during the first 35% of the slot (while blade is raised!)
    const targetCoord = cutIndexToWorldCoord(idx, pass.numCuts);
    const prevCoord = idx === 0 ? targetCoord : cutIndexToWorldCoord(idx - 1, pass.numCuts);

    if (f < 0.34) {
      coord = lerp(prevCoord, targetCoord, easeInOutCubic(f / 0.34));
      y = lerp(restY * 0.92, restY, Math.sin((f / 0.34) * Math.PI));
    } else if (f < 0.55) {
      // Fast chop down onto target cut line
      coord = targetCoord;
      const dropT = (f - 0.34) / 0.21;
      y = lerp(restY * 0.92, strikeY, easeInCubic(dropT));
      pitch = -0.02 * dropT;
    } else if (f < 0.68) {
      // Crisp micro-dwell at impact
      coord = targetCoord;
      y = strikeY;
    } else {
      // Lift up before moving to next slot
      coord = targetCoord;
      const liftT = (f - 0.68) / 0.32;
      y = lerp(strikeY, restY * 0.92, easeOutCubic(liftT));
    }

    // Scale chop height slightly lower as cuts get denser (e.g., 8 cuts)
    const heightScale = pass.numCuts >= 8 ? 0.72 : pass.numCuts >= 4 ? 0.85 : 1.0;
    y = strikeY + (y - strikeY) * heightScale;
  } else {
    // Rapid sweep mode (16, 32, 64, 128 cuts): smooth continuous glide + tight high-freq micro-chops
    const sweepT = clamp(
      (t - pass.firstCutTime) / Math.max(0.001, pass.lastCutTime - pass.firstCutTime),
      0,
      1,
    );
    const startCoord = cutIndexToWorldCoord(0, pass.numCuts);
    const endCoord = cutIndexToWorldCoord(pass.numCuts - 1, pass.numCuts);
    coord = lerp(startCoord, endCoord, sweepT);

    // Rapid micro-chop synced to cut frequency (stays close to surface so shadow hugs blade!)
    const phase = sweepT * (pass.numCuts - 1);
    const frac = phase - Math.floor(phase);
    const bounce = Math.sin(frac * Math.PI);
    const amp = pass.numCuts >= 64 ? 0.08 : pass.numCuts >= 32 ? 0.13 : 0.22;
    y = strikeY + 0.02 + bounce * amp;

    // Gentle entry & exit ramps at the very beginning/end of sweep
    if (t < pass.firstCutTime) {
      const preT = clamp((t - pass.startTime) / Math.max(0.001, pass.firstCutTime - pass.startTime), 0, 1);
      y = lerp(SLAB_HEIGHT + 0.42, strikeY + 0.03, easeInCubic(preT));
    } else if (t > pass.lastCutTime) {
      const postT = clamp((t - pass.lastCutTime) / Math.max(0.001, pass.endTime - pass.lastCutTime), 0, 1);
      y = lerp(strikeY + 0.03, SLAB_HEIGHT + 0.42, easeOutCubic(postT));
    }
  }

  return isV
    ? { x: coord, y, z: 0, rotY, pitch }
    : { x: 0, y, z: coord, rotY, pitch };
}

/**
 * Pure deterministic evaluator: given a schedule and exact time `t`, returns complete scene state.
 */
export function evaluateTimeline(schedule: TimelineSchedule, rawTime: number): TimelineState {
  const t = clamp(rawTime, 0, schedule.duration);
  const { passes } = schedule;
  const lastPass = passes[passes.length - 1];

  // Calm organic tabletop camera breathing/tilt across the fixed 30s timeline
  const normT = t / Math.max(0.001, schedule.duration);
  const camera = {
    roll: 0.032 * Math.cos(normT * Math.PI * 1.65 + 0.35),
    offsetX: 0.06 * Math.sin(normT * Math.PI * 1.3),
    offsetZ: 0.045 * Math.cos(normT * Math.PI * 1.15),
    zoomScale: 1.0 + 0.01 * Math.sin(normT * Math.PI),
  };

  // Determine which pass drives the slab shader (handoff happens cleanly mid-rotation-gap!)
  let activePassIndex = passes.length - 1;
  let isFinished = false;

  for (let i = 0; i < passes.length; i++) {
    const p = passes[i];
    const next = passes[i + 1];
    // Switch shader to next pass halfway through rotation gap (after prev pass's splits finish)
    const handoffTime = next
      ? Math.max(p.lastCutTime + p.splitDuration + 0.01, (p.endTime + next.startTime) * 0.5)
      : p.lastCutTime + p.splitDuration + 0.05;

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

  // Evaluate knife pose across pass, rotation transition, or outro exit
  let knifePose = {
    x: 0,
    y: SLAB_HEIGHT + 1.0,
    z: 0,
    rotY: 0,
    pitch: 0,
    visible: true,
  };

  let foundSegment = false;
  for (let i = 0; i < passes.length; i++) {
    const p = passes[i];
    const next = passes[i + 1];

    if (t >= p.startTime && t <= p.endTime) {
      const k = evaluateKnifeInPass(p, t);
      knifePose = { ...k, visible: true };
      foundSegment = true;
      break;
    }

    if (next && t > p.endTime && t < next.startTime) {
      // Smooth lifted 90° rotation + travel from end of pass `p` to start of pass `next`
      const u = clamp((t - p.endTime) / Math.max(0.001, next.startTime - p.endTime), 0, 1);
      const easeU = easeInOutCubic(u);
      const from = evaluateKnifeInPass(p, p.endTime);
      const to = evaluateKnifeInPass(next, next.startTime);

      const liftApex = SLAB_HEIGHT + 1.25;
      const baseY = lerp(from.y, to.y, easeU);
      const arcY = Math.max(baseY, lerp(baseY, liftApex, Math.sin(u * Math.PI)));

      knifePose = {
        x: lerp(from.x, to.x, easeU),
        y: arcY,
        z: lerp(from.z, to.z, easeU),
        rotY: lerp(from.rotY, to.rotY, easeU),
        pitch: 0.04 * Math.sin(u * Math.PI),
        visible: true,
      };
      foundSegment = true;
      break;
    }
  }

  if (!foundSegment) {
    // Outro after last pass: knife glides calmly off the bottom edge, leaving clean final reveal
    const exitStart = lastPass.endTime;
    const exitDur = 0.55;
    const u = clamp((t - exitStart) / exitDur, 0, 1);
    const from = evaluateKnifeInPass(lastPass, lastPass.endTime);
    const easeU = smoothstep(u);

    knifePose = {
      x: from.x + 1.1 * easeU,
      y: from.y + 0.9 * easeU,
      z: from.z + 2.6 * easeU,
      rotY: from.rotY,
      pitch: 0,
      visible: u < 0.99,
    };
  }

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
