import type * as THREE from 'three';

export type AspectRatio = '1:1' | '9:16';
export type GridResolution = 64 | 128 | 256;
export const VIDEO_DURATION_OPTIONS = [30, 35, 40, 45, 50, 55, 60] as const;
export type VideoDuration = (typeof VIDEO_DURATION_OPTIONS)[number];
export const DEFAULT_VIDEO_DURATION: VideoDuration = 45;
export type TableStyle =
  | 'oak-craft'
  | 'walnut-studio'
  | 'carrara-marble'
  | 'slate-atelier'
  | 'custom';
export type MaterialStyle =
  | 'chocolate'
  | 'jelly'
  | 'sugar-frost'
  | 'ceramic'
  | 'clay'
  | 'kinetic-sand'
  | 'metallic-candy';
export type HandStyle = 'bare-chef' | 'glove-chef' | 'real-knife';
export type KnifeMotionStyle =
  | 'draw-slice'
  | 'rock-chop'
  | 'press-cut'
  | 'chef-tap'
  | 'score-glide';
export type SoundStyle =
  | 'bamboo'
  | 'crystal'
  | 'mahjong'
  | 'crispy-asmr'
  | 'bubble'
  | 'musical'
  | 'mute';
export type MotionBlurSamples = 1 | 4 | 8;
export type ExportResolution = '1080' | '720';
export type ExportFps = 30 | 60;

export interface CropRect {
  /** Normalized top-left X in source image [0, 1] */
  x: number;
  /** Normalized top-left Y in source image [0, 1] */
  y: number;
  /** Normalized square width relative to source width (aspect-corrected in helper) */
  sizePx: number;
  /** Pixel coords on original image for exact extraction */
  srcX: number;
  srcY: number;
}

export interface AnimationConfig {
  maxGrid: GridResolution;
  durationSec: VideoDuration;
  tableStyle: TableStyle;
  material: MaterialStyle;
  handStyle: HandStyle;
  motionStyle: KnifeMotionStyle;
  aspectRatio: AspectRatio;
  soundStyle: SoundStyle;
}

export interface ExportConfig {
  aspectRatio: AspectRatio;
  resolution: ExportResolution;
  fps: ExportFps;
  motionBlur: MotionBlurSamples;
  bitrateMbps: number;
}

export interface CutPass {
  index: number;
  round: number; // 1..rounds
  axis: 'vertical' | 'horizontal';
  colsBefore: number;
  rowsBefore: number;
  colsAfter: number;
  rowsAfter: number;
  numCuts: number;
  /** Time when knife finishes arriving / starts pass */
  startTime: number;
  /** Time of the first blade strike */
  firstCutTime: number;
  /** Interval between consecutive visual cut seams in this pass */
  cutInterval: number;
  /** Effective number of rhythmic knife chops & audio strikes in this pass (<= numCuts) */
  rhythmCuts: number;
  /** Interval between consecutive rhythmic knife chops & audio strikes (>= cutInterval) */
  rhythmInterval: number;
  /** Subtle intra-pass accelerando tilt [0..0.055] for dense sweeps (0 for discrete rounds) */
  rhythmAccel: number;
  /** Time of the last blade strike */
  lastCutTime: number;
  /** End time of this pass (after blade lifts from last cut) */
  endTime: number;
  /** Duration of bevel + color opening per cell after strike */
  splitDuration: number;
  texBeforeKey: string;
  texAfterKey: string;
  /** True for dense passes (16+ cuts) where knife sweeps rapidly close to slab */
  isSweepMode: boolean;
}

export interface TimelineSchedule {
  passes: CutPass[];
  duration: number;
  maxGrid: GridResolution;
  /** Key stage timestamps for quick UI jump buttons */
  milestones: Array<{ label: string; time: number }>;
}

export interface TimelineState {
  time: number;
  duration: number;
  activePassIndex: number;
  isFinished: boolean;
  axis: 'vertical' | 'horizontal';
  colsBefore: number;
  rowsBefore: number;
  colsAfter: number;
  rowsAfter: number;
  texBeforeKey: string;
  texAfterKey: string;
  firstCutTime: number;
  cutInterval: number;
  splitDuration: number;
  /** Duration (s) for a cut seam to progressively unzip from far edge -> near edge behind the blade */
  sliceZipDelay: number;
  /** Shader flag: 1 when active pass is in progress, 0 when frozen at final grid */
  passActive: boolean;
  /** Current stage label for HUD, e.g. "16×8 → 16×16" */
  stageLabel: string;
  /** Knife / real-hand world transform in slab space (slab is 4x4 on XZ, top at y=0.26) */
  knife: {
    x: number;
    y: number;
    z: number;
    /** Rotation around +Y: 0 = vertical cut (handle +Z, tip -Z); +PI/2 = horizontal cut (handle +X, tip -X) */
    rotY: number;
    /** Pitch tilt around blade lateral axis (- lifts handle/hand up, + presses heel down) */
    pitch: number;
    /** Natural wrist roll / oblique tilt around blade longitudinal axis */
    roll: number;
    /** Subtle airborne hover yaw micro-drift (strictly 0 on cut impact) */
    yawDrift: number;
    /** Longitudinal push/pull draw-slice offset along blade axis */
    drawOffset: number;
    /** Local Z pivot point for pitch rocking (0 = center, -2.05 = blade tip fulcrum for rock-chop) */
    pivotZ: number;
    /** Instantaneous strike impact energy [0..1] for micro-juice */
    impactEnergy: number;
    /** Visibility opacity / exit multiplier */
    visible: boolean;
  };
  /** Subtle organic tabletop camera float offsets */
  camera: {
    roll: number;
    offsetX: number;
    offsetZ: number;
    zoomScale: number;
  };
}

export interface ImagePyramid {
  maxGrid: GridResolution;
  textures: Map<string, THREE.DataTexture>;
  dispose: () => void;
}

export interface ExportProgress {
  phase: 'preparing' | 'rendering' | 'muxing' | 'done' | 'cancelled' | 'error';
  currentFrame: number;
  totalFrames: number;
  elapsedMs: number;
  etaMs: number;
  encoderName?: string;
  errorMessage?: string;
}
