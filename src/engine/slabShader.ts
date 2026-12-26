import * as THREE from 'three';
import type { MaterialStyle } from './types';

/**
 * Shared GLSL snippet for analytic soft directional shadows cast by BOTH the GPU-deformed
 * right hand + Japanese knife AND the optional left stabilizing hand onto any horizontal surface.
 */
export const KNIFE_SHADOW_GLSL = /* glsl */ `
uniform vec3 uLightDir;
uniform vec3 uKnifePos;
uniform vec2 uKnifeRotCS; // (cos(uKnifeRotY), sin(uKnifeRotY)) precomputed on CPU
uniform float uKnifeVisible;
uniform float uWristBend;
uniform float uForearmLag;
uniform sampler2D uHandShadowMap;
uniform float uUseHandShadow;
uniform vec4 uHandBounds; // (xMin, xMax, zMin, zMax) in right-hand local space

uniform vec3 uLeftHandPos;
uniform vec2 uLeftHandRotCS; // (cos(uLeftHandRotY), sin(uLeftHandRotY)) precomputed on CPU
uniform float uLeftHandVisible;
uniform sampler2D uLeftHandShadowMap;
uniform float uUseLeftHandShadow;
uniform vec4 uLeftHandBounds; // (xMin, xMax, zMin, zMax) in left-hand local space

float computeKnifeShadow(vec3 worldPos) {
  float totalVis = 1.0;

  // --- 1. Right Hand + Japanese Chef Knife Shadow (synced with GPU wrist/sleeve bend!) ---
  if (uKnifeVisible >= 0.01) {
    float bladeMidY = uKnifePos.y + 0.14;
    float dy = bladeMidY - worldPos.y;
    if (dy > -0.02) {
      float tRay = max(0.0, dy) / max(0.2, uLightDir.y);
      vec2 hitXZ = worldPos.xz + uLightDir.xz * tRay;

      vec2 d = hitXZ - uKnifePos.xz;
      float c = uKnifeRotCS.x;
      float s = uKnifeRotCS.y;
      float lx = d.x * c - d.y * s;
      float lz = d.x * s + d.y * c;

      if (uUseHandShadow > 0.5) {
        // Apply exact inverse wrist & sleeve bend before sampling shadow silhouette!
        float invSpanX = 1.0 / max(0.001, uHandBounds.y - uHandBounds.x);
        float invSpanZ = 1.0 / max(0.001, uHandBounds.w - uHandBounds.z);
        float rawV = (lz - uHandBounds.z) * invSpanZ;
        float rawU = (lx - uHandBounds.x) * invSpanX;
        // Wide pre-bend guard accommodates peak wristBend + forearmLag (~34 deg) without clipping sleeve shadow
        if (rawU > -0.45 && rawU < 1.45 && rawV > -0.20 && rawV < 1.20) {
          float pastHandle = smoothstep(0.65, 0.72, rawV);
          float rightOfHandle = smoothstep(0.52, 0.57, rawU);
          float wMask = smoothstep(0.54, 0.68, rawV) * max(pastHandle, rightOfHandle);
          float sMask = smoothstep(0.66, 0.94, rawV);
          float bendAng = uWristBend * wMask + uForearmLag * sMask;
          if (abs(bendAng) > 0.0004) {
            vec2 pivot = vec2(0.54, 3.71);
            vec2 rel = vec2(lx, lz) - pivot;
            float ca = cos(bendAng);
            float sa = sin(bendAng);
            lx = pivot.x + rel.x * ca - rel.y * sa;
            lz = pivot.y + rel.x * sa + rel.y * ca;
          }

          vec2 uv = vec2((lx - uHandBounds.x) * invSpanX, (lz - uHandBounds.z) * invSpanZ);
          // 0.025 UV deadzone outside edgeFade [-0.015, 1.015] prevents 2x2 quad mip derivative seams on all GPUs
          if (uv.x > -0.04 && uv.x < 1.04 && uv.y > -0.04 && uv.y < 1.04) {
            // 1-tap hardware trilinear mipmap penumbra widens physically as hand lifts above board
            float lodBias = clamp(0.45 + tRay * 1.45, 0.0, 3.2);
            float mask = texture2D(uHandShadowMap, clamp(uv, 0.0, 1.0), lodBias).r;
            float edgeFade = smoothstep(-0.015, 0.015, uv.x) * (1.0 - smoothstep(0.985, 1.015, uv.x))
                           * smoothstep(-0.015, 0.015, uv.y) * (1.0 - smoothstep(0.985, 1.015, uv.y));
            float darkness = mix(0.56, 0.28, clamp(tRay * 0.58, 0.0, 1.0));
            totalVis *= 1.0 - mask * edgeFade * darkness * uKnifeVisible;
          }
        }
      } else {
        float halfWidth = lz > 1.15 ? 0.085 : mix(0.022, 0.045, smoothstep(-2.6, 1.15, lz));
        float clampedZ = clamp(lz, -2.6, 4.0);
        float distToCenter = length(vec2(max(0.0, abs(lx) - halfWidth), lz - clampedZ));
        float penumbra = 0.024 + 0.145 * tRay;
        float shadowMask = 1.0 - smoothstep(0.0, penumbra, distToCenter);
        float darkness = mix(0.58, 0.34, clamp(tRay * 0.72, 0.0, 1.0));
        totalVis *= 1.0 - shadowMask * darkness * uKnifeVisible;
      }
    }
  }

  // --- 2. Left Stabilizing Hand Shadow ---
  if (uLeftHandVisible >= 0.01 && uUseLeftHandShadow > 0.5) {
    float lMidY = uLeftHandPos.y + 0.14;
    float ldy = lMidY - worldPos.y;
    if (ldy > -0.02) {
      float ltRay = max(0.0, ldy) / max(0.2, uLightDir.y);
      vec2 lHit = worldPos.xz + uLightDir.xz * ltRay;
      vec2 ld = lHit - uLeftHandPos.xz;
      float lc = uLeftHandRotCS.x;
      float ls = uLeftHandRotCS.y;
      float llx = ld.x * lc - ld.y * ls;
      float llz = ld.x * ls + ld.y * lc;

      vec2 luv = vec2(
        (llx - uLeftHandBounds.x) / max(0.001, uLeftHandBounds.y - uLeftHandBounds.x),
        (llz - uLeftHandBounds.z) / max(0.001, uLeftHandBounds.w - uLeftHandBounds.z)
      );
      if (luv.x > -0.04 && luv.x < 1.04 && luv.y > -0.04 && luv.y < 1.04) {
        float lBias = clamp(0.55 + ltRay * 1.35, 0.0, 3.0);
        float lMask = texture2D(uLeftHandShadowMap, clamp(luv, 0.0, 1.0), lBias).r;
        float lEdge = smoothstep(-0.015, 0.015, luv.x) * (1.0 - smoothstep(0.985, 1.015, luv.x))
                    * smoothstep(-0.015, 0.015, luv.y) * (1.0 - smoothstep(0.985, 1.015, luv.y));
        float lDark = mix(0.48, 0.24, clamp(ltRay * 0.58, 0.0, 1.0));
        totalVis *= 1.0 - lMask * lEdge * lDark * uLeftHandVisible;
      }
    }
  }

  return totalVis;
}
`;

export interface MaterialPresetMeta {
  id: MaterialStyle;
  index: number;
  label: string;
  shortLabel: string;
  desc: string;
  swatchGradient: string;
  wide?: boolean;
}

export const MATERIAL_PRESETS: readonly MaterialPresetMeta[] = [
  {
    id: 'chocolate',
    index: 0,
    label: '经典黑巧',
    shortLabel: '黑巧',
    desc: 'AI 实拍调温可可脂肌理，丝滑微哑光泽与气孔质感',
    swatchGradient: 'radial-gradient(circle at 32% 28%, #8b5a3c 0%, #4e2b18 48%, #28130a 100%)',
  },
  {
    id: 'jelly',
    index: 1,
    label: '水晶果冻',
    shortLabel: '果冻',
    desc: 'AI 实拍透明凝胶与内部 3D 视差气泡，水润 Q 弹透光',
    swatchGradient: 'radial-gradient(circle at 30% 25%, #ffffff 0%, #fda4af 26%, #fb7185 62%, #be123c 100%)',
  },
  {
    id: 'sugar-frost',
    index: 2,
    label: '磨砂冰糖',
    shortLabel: '冰糖',
    desc: 'AI 实拍白糖晶粒切面与钻石闪点，霜白清透颗粒感',
    swatchGradient: 'radial-gradient(circle at 35% 30%, #ffffff 0%, #e0f2fe 45%, #bae6fd 78%, #7dd3fc 100%)',
  },
  {
    id: 'ceramic',
    index: 3,
    label: '窑变釉瓷',
    shortLabel: '釉瓷',
    desc: 'AI 实拍窑变冰裂纹开片与清漆柔光箱倒影，温润清脆',
    swatchGradient: 'radial-gradient(circle at 28% 24%, #ffffff 0%, #a5f3fc 28%, #0e7490 70%, #164e63 100%)',
  },
  {
    id: 'clay',
    index: 4,
    label: '软陶黏土',
    shortLabel: '软陶',
    desc: 'AI 实拍天然陶土细孔与指腹起伏，天鹅绒零塑料哑光',
    swatchGradient: 'radial-gradient(circle at 38% 34%, #fed7aa 0%, #f59e0b 52%, #b45309 100%)',
  },
  {
    id: 'kinetic-sand',
    index: 5,
    label: '太空动力沙',
    shortLabel: '动力沙',
    desc: 'AI 实拍压实石英细沙微粒断层，解压松软切感',
    swatchGradient:
      'radial-gradient(circle at 30% 30%, rgba(255,255,255,0.35) 0%, transparent 45%), repeating-radial-gradient(circle at 50% 50%, #d6b384 0px, #c49b66 1.5px, #b08550 3px)',
  },
  {
    id: 'metallic-candy',
    index: 6,
    label: '糖果金属',
    shortLabel: '糖果金属',
    desc: 'AI 实拍 CNC 发丝拉丝铝板与彩色阳极倒影，金属冲击感强',
    swatchGradient: 'conic-gradient(from 45deg at 35% 35%, #f472b6, #818cf8, #38bdf8, #34d399, #fbbf24, #f472b6)',
  },
  {
    id: 'jade-stone',
    index: 7,
    label: '温润玉石',
    shortLabel: '温润玉石',
    desc: 'AI 实拍天然玉髓脉络与蜡质半透柔光，温润细腻',
    swatchGradient: 'radial-gradient(circle at 30% 26%, #ecfdf5 0%, #6ee7b7 34%, #10b981 68%, #065f46 100%)',
  },
];

export function getMaterialStyleIndex(style: MaterialStyle): number {
  const found = MATERIAL_PRESETS.find((m) => m.id === style);
  return found ? found.index : 0;
}

/**
 * Precomputes grid- and material-dependent tight-seam micro-bevel constants on the CPU once per
 * state update so SLAB_TOP_FRAGMENT renders kiss-tight blocks with crisp sunlit chamfers and zero
 * thick black borders. Packed into Vector4: (bevelW, gapW, cornerR, slopeGain).
 */
export function fillBevelParams(
  target: THREE.Vector4,
  cols: number,
  rows: number,
  materialIndex: number,
): THREE.Vector4 {
  const cellX = 1 / Math.max(1, cols);
  const cellY = 1 / Math.max(1, rows);
  const minDim = Math.min(cellX, cellY);

  const bevelScale =
    materialIndex === 1
      ? 1.28
      : materialIndex === 2
        ? 0.80
        : materialIndex === 3
          ? 0.90
          : materialIndex === 4
            ? 1.12
            : materialIndex === 5
              ? 0.68
              : materialIndex === 6
                ? 0.76
                : materialIndex === 7
                  ? 1.04
                  : 0.98;

  const gapMul =
    materialIndex === 5 ? 0.70 : materialIndex === 1 ? 0.82 : materialIndex === 7 ? 0.85 : 1.0;
  const pow034 = Math.pow(minDim, 0.34);
  const bevelW = Math.min(minDim * 0.11, 0.0078 * pow034) * bevelScale;
  const gapW = Math.min(minDim * 0.012, 0.00095 * Math.pow(minDim, 0.25)) * gapMul;

  const halfX = Math.max(cellX * 0.5 - gapW * 0.5, 1e-5);
  const halfY = Math.max(cellY * 0.5 - gapW * 0.5, 1e-5);
  const cornerMul =
    materialIndex === 1
      ? 0.92
      : materialIndex === 5
        ? 0.28
        : materialIndex === 6
          ? 0.36
          : materialIndex === 2
            ? 0.42
            : materialIndex === 7
              ? 0.72
              : 0.76;
  const cornerR = Math.min(bevelW * cornerMul, Math.min(halfX, halfY) * 0.32);

  const matSlopeMul = materialIndex === 5 ? 1.14 : materialIndex === 1 ? 1.08 : materialIndex === 7 ? 0.95 : 1.0;
  const slopeGain = bevelW * 0.78 * matSlopeMul;

  return target.set(bevelW, gapW, cornerR, slopeGain);
}

const SLAB_TOP_VERTEX = /* glsl */ `
varying vec2 vImgUv;
varying vec3 vWorldPos;

void main() {
  // PlaneGeometry rotated -PI/2 around X: uv.y = 1 at -Z (top), uv.y = 0 at +Z (bottom)
  // Convert to image-top-left UV: imgUv.y = 0 at top (-Z), 1 at bottom (+Z)
  vImgUv = vec2(uv.x, 1.0 - uv.y);
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const SLAB_TOP_FRAGMENT = /* glsl */ `
precision highp float;

#ifndef MATERIAL_STYLE
  #define MATERIAL_STYLE 0
#endif

#if MATERIAL_STYLE == 1
  #define DOME_AMT 0.095
#elif MATERIAL_STYLE == 4
  #define DOME_AMT 0.068
#elif MATERIAL_STYLE == 5 || MATERIAL_STYLE == 6
  #define DOME_AMT 0.012
#elif MATERIAL_STYLE == 2
  #define DOME_AMT 0.016
#elif MATERIAL_STYLE == 7
  #define DOME_AMT 0.048
#else
  #define DOME_AMT 0.046
#endif

#if MATERIAL_STYLE == 4
  #define EDGE_WOBBLE_AMP 0.022
#elif MATERIAL_STYLE == 5
  #define EDGE_WOBBLE_AMP 0.018
#elif MATERIAL_STYLE == 6 || MATERIAL_STYLE == 7
  #define EDGE_WOBBLE_AMP 0.0
#else
  #define EDGE_WOBBLE_AMP 0.010
#endif

#if MATERIAL_STYLE == 6
  #define TILE_TILT_AMP 0.022
#elif MATERIAL_STYLE == 7
  #define TILE_TILT_AMP 0.034
#elif MATERIAL_STYLE == 3 || MATERIAL_STYLE == 4
  #define TILE_TILT_AMP 0.056
#else
  #define TILE_TILT_AMP 0.042
#endif

uniform sampler2D uTexBefore;
uniform sampler2D uTexAfter;
uniform vec2 uGridBefore;
uniform vec2 uGridAfter;
uniform vec4 uBevelBefore; // (bevelW, gapW, cornerR, slopeGain)
uniform vec4 uBevelAfter;  // (bevelW, gapW, cornerR, slopeGain)
uniform float uAxis; // 0 = vertical (cols split), 1 = horizontal (rows split)
uniform float uSweepDir; // +1 = low->high coord, -1 = high->low coord
uniform float uZipDir; // +1 = 0->1 along cut, -1 = 1->0 along cut
uniform vec2 uBoardRotCS; // (cos(uBoardRotY), sin(uBoardRotY)) precomputed on CPU
uniform float uTime;
uniform float uFirstCutTime;
uniform float uCutInterval;
uniform float uSplitDuration;
uniform float uSliceZipDelay;
uniform float uPassActive;

uniform sampler2D uMatDetailMap;
uniform float uHasMatDetailMap;
uniform vec4 uMatDetailParams; // (tilingScale, normalStrength, albedoStrength, lockOrientation)

varying vec2 vImgUv;
varying vec3 vWorldPos;

${KNIFE_SHADOW_GLSL}

vec3 srgbToLinear(vec3 c) {
  return pow(max(c, vec3(0.0)), vec3(2.2));
}

float hash21(vec2 p) {
  p = fract(p * vec2(234.34, 435.345));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}

#if MATERIAL_STYLE == 2 || MATERIAL_STYLE == 4 || MATERIAL_STYLE == 5 || MATERIAL_STYLE == 6
float valueNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x),
    f.y
  );
}

float fallbackMicroRelief(vec2 uv, float fade) {
  #if MATERIAL_STYLE == 2
    return (valueNoise(uv * 190.0) - 0.5) * 0.038 * fade;
  #elif MATERIAL_STYLE == 4
    return (valueNoise(uv * 155.0) - 0.5) * 0.024 * fade;
  #elif MATERIAL_STYLE == 5
    return ((valueNoise(uv * 235.0) * 0.65 + valueNoise(uv * 460.0) * 0.35) - 0.5) * 0.088 * fade;
  #elif MATERIAL_STYLE == 6
    return (valueNoise(vec2(uv.x * 280.0, uv.y * 26.0)) - 0.5) * 0.016 * fade;
  #endif
}
#endif

// Fast 1-tap zero-mean sample from offline-normalized 512x512 seamless AI macro texture
float sampleMacroDetail(vec2 mUv) {
  return texture2D(uMatDetailMap, mUv).r - 0.5;
}

// Compute exact tight-seam bevel height, analytic UV gradient, and outer-perimeter flag:
// vec4(h, dHdx, dHdy, isOuterBorder). Outer slab edges get ZERO gap inset so no black border forms!
vec4 gridBevelHeightAndGrad(vec2 uv, vec2 grid, vec4 bParams, float pxSize, float macroH) {
  vec2 cell = 1.0 / grid;
  float bevelW = bParams.x;
  float gapW = bParams.y;
  float cornerR = bParams.z;

  vec2 uvGrid = uv * grid;
  vec2 cellIdx = floor(uvGrid);
  vec2 localFrac = fract(uvGrid);

  float halfGap = gapW * 0.5;
  float insetL = cellIdx.x < 0.5 ? 0.0 : halfGap;
  float insetR = cellIdx.x > grid.x - 1.5 ? 0.0 : halfGap;
  float insetT = cellIdx.y < 0.5 ? 0.0 : halfGap;
  float insetB = cellIdx.y > grid.y - 1.5 ? 0.0 : halfGap;

  vec2 cellPos = localFrac * cell;
  #if MATERIAL_STYLE != 6 && MATERIAL_STYLE != 7
    float minDim = min(cell.x, cell.y);
    float wobbleFade = smoothstep(0.008, 0.06, minDim);
    if (wobbleFade > 0.001) {
      float innerSafe = smoothstep(0.0, bevelW * 2.0 + 1e-4, min(min(uv.x, 1.0 - uv.x), min(uv.y, 1.0 - uv.y)));
      cellPos += vec2(macroH, -macroH * 0.8) * minDim * EDGE_WOBBLE_AMP * wobbleFade * innerSafe;
    }
  #endif

  vec2 boxMin = vec2(insetL, insetT);
  vec2 boxMax = cell - vec2(insetR, insetB);
  vec2 boxCenter = (boxMin + boxMax) * 0.5;
  vec2 halfSize = max((boxMax - boxMin) * 0.5, vec2(1e-5));
  vec2 localUv = cellPos - boxCenter;

  // Distinguish outer slab perimeter (adjacent to tabletop air) vs interior tile-to-tile cut seams
  float dOuter = min(min(uv.x, 1.0 - uv.x), min(uv.y, 1.0 - uv.y));
  float dInnerL = cellIdx.x < 0.5 ? 10.0 : cellPos.x;
  float dInnerR = cellIdx.x > grid.x - 1.5 ? 10.0 : (cell.x - cellPos.x);
  float dInnerT = cellIdx.y < 0.5 ? 10.0 : cellPos.y;
  float dInnerB = cellIdx.y > grid.y - 1.5 ? 10.0 : (cell.y - cellPos.y);
  float dInner = min(min(dInnerL, dInnerR), min(dInnerT, dInnerB));
  float isOuterBorder = smoothstep(0.0, bevelW * 0.45 + 1e-4, dInner - dOuter);

  float effCornerR = min(cornerR * mix(1.0, 0.42, isOuterBorder), min(halfSize.x, halfSize.y) * 0.45);
  vec2 sgnL = vec2(localUv.x >= 0.0 ? 1.0 : -1.0, localUv.y >= 0.0 ? 1.0 : -1.0);
  vec2 q = abs(localUv) - (halfSize - vec2(effCornerR));
  vec2 qPos = max(q, 0.0);
  float qLen = length(qPos);
  float sd = qLen + min(max(q.x, q.y), 0.0) - effCornerR;

  vec2 gradSd;
  if (qLen > 1e-6) {
    gradSd = sgnL * (qPos / qLen);
  } else if (q.x > q.y) {
    gradSd = vec2(sgnL.x, 0.0);
  } else {
    gradSd = vec2(0.0, sgnL.y);
  }

  float aa = pxSize * 0.65;
  float uMask = clamp((aa - sd) / (2.0 * aa), 0.0, 1.0);
  float insideMask = mix(uMask * uMask * (3.0 - 2.0 * uMask), 1.0, isOuterBorder * 0.92);
  float dMaskDsd = (uMask > 0.0 && uMask < 1.0) ? (-3.0 * uMask * (1.0 - uMask) / aa) * (1.0 - isOuterBorder * 0.92) : 0.0;

  float effBevelW = bevelW * mix(1.0, 0.62, isOuterBorder);
  float invBevelW = 1.0 / max(effBevelW, pxSize * 1.15);
  float rawT = -sd * invBevelW;
  float t = clamp(rawT, 0.0, 1.0);
  bool inBevel = (rawT > 0.0 && rawT < 1.0);
  float dtDsd = inBevel ? -invBevelW : 0.0;

  float omt = 1.0 - t;
  float shoulder;
  float dShoulderDt;
  #if MATERIAL_STYLE == 1
    shoulder = sqrt(max(0.0, 1.0 - omt * omt));
    dShoulderDt = inBevel ? (omt / max(shoulder, 0.16)) : 0.0;
  #elif MATERIAL_STYLE == 2 || MATERIAL_STYLE == 5 || MATERIAL_STYLE == 6
    float omt045 = pow(max(omt, 1e-5), 0.45);
    shoulder = mix(t, 1.0 - omt045 * omt, 0.35);
    dShoulderDt = inBevel ? mix(1.0, 1.45 * omt045, 0.35) : 0.0;
  #elif MATERIAL_STYLE == 3 || MATERIAL_STYLE == 7
    float omt215 = pow(max(omt, 1e-5), 2.15);
    shoulder = 1.0 - omt215 * omt;
    dShoulderDt = inBevel ? (3.15 * omt215) : 0.0;
  #else
    float omt145 = pow(max(omt, 1e-5), 1.45);
    shoulder = 1.0 - omt145 * omt;
    dShoulderDt = inBevel ? (2.45 * omt145) : 0.0;
  #endif

  vec2 centered = (localFrac - 0.5) * 2.0;
  float dome = 1.0 - DOME_AMT * dot(centered, centered);
  vec2 gradDome = (-4.0 * DOME_AMT) * centered * grid;

  float tileHash = fract(sin(dot(cellIdx, vec2(127.1, 311.7))) * 43758.5453);
  float micro = 1.0 + (tileHash - 0.5) * 0.008;

  float ms = insideMask * shoulder;
  float dMsDsd = dMaskDsd * shoulder + insideMask * dShoulderDt * dtDsd;
  vec2 gradMs = gradSd * dMsDsd;

  float h = ms * dome * micro;
  vec2 gradH = (gradMs * dome + ms * gradDome) * micro;
  return vec4(h, gradH, isOuterBorder);
}

float computeSplitT(vec2 uv) {
  if (uPassActive < 0.5) return 1.0;
  float axisCoord = uAxis < 0.5 ? uv.x : uv.y;
  float rawAlong = uAxis < 0.5 ? uv.y : uv.x;
  float alongCut = uZipDir >= 0.0 ? rawAlong : (1.0 - rawAlong);
  float countBefore = uAxis < 0.5 ? uGridBefore.x : uGridBefore.y;
  float rawIdx = clamp(floor(axisCoord * countBefore), 0.0, countBefore - 1.0);
  float idx = uSweepDir >= 0.0 ? rawIdx : (countBefore - 1.0 - rawIdx);
  float tCut = uFirstCutTime + idx * uCutInterval + alongCut * uSliceZipDelay;
  float raw = clamp((uTime - tCut) / max(0.001, uSplitDuration), 0.0, 1.0);
  float omr = 1.0 - raw;
  return 1.0 - omr * omr * omr;
}

void main() {
  vec2 uv = clamp(vImgUv, 0.0001, 0.9999);

  vec2 fw = fwidth(vImgUv);
  float pxSize = max(max(fw.x, fw.y), 1e-5);

  float splitT = computeSplitT(uv);
  bool isBefore = splitT <= 0.0001;
  bool isAfter = splitT >= 0.9999;

  vec2 activeGrid = splitT < 0.5 ? uGridBefore : uGridAfter;
  float slopeGain = splitT < 0.5 ? uBevelBefore.w : uBevelAfter.w;
  float minDim = 1.0 / max(activeGrid.x, activeGrid.y);

  // Fade surface micro-relief cleanly at extreme grid densities (64x64+) to preserve crisp pixel art
  float densityFactor = smoothstep(0.06, 0.006, minDim);
  float reliefFade = mix(1.0, 0.24, densityFactor);

  // Per-tile deterministic randomization (breaks any visual repetition across mosaic blocks!)
  vec2 cellIdx = floor(uv * activeGrid);
  float h1 = hash21(cellIdx);
  float h2 = hash21(cellIdx + 31.7);
  float hRot = hash21(cellIdx + 91.3);

  vec3 L = normalize(uLightDir);
  vec3 V = normalize(cameraPosition - vWorldPos);
  float cb = uBoardRotCS.x;
  float sb = uBoardRotCS.y;

  // --- REAL AI MACRO PBR DETAIL SAMPLING (3-tap forward diff instead of 5-tap Sobel) ---
  float macroH = 0.0;
  vec2 macroGrad = vec2(0.0);
  #if MATERIAL_STYLE == 1
    float parallaxBubble = 0.0;
  #elif MATERIAL_STYLE == 7
    float jadeCloud = 0.0;
  #endif

  if (uHasMatDetailMap > 0.5) {
    float tScale = uMatDetailParams.x * mix(1.0, 1.45, densityFactor);
    vec2 mUv = uv * tScale + vec2(h1, h2) * 0.63;
    bool swapped = (uMatDetailParams.w < 0.5 && hRot > 0.5);
    if (swapped) {
      mUv = mUv.yx;
    }

    float ts = 0.0038;
    macroH = sampleMacroDetail(mUv);
    float mR = sampleMacroDetail(mUv + vec2(ts, 0.0));
    float mD = sampleMacroDetail(mUv + vec2(0.0, ts));
    // Match 2*ts central-difference amplitude with 3 taps (40% fewer texture fetches)
    vec2 rawGrad = vec2(mR - macroH, mD - macroH) * 2.0;
    if (swapped) {
      rawGrad = rawGrad.yx;
    }
    macroGrad = rawGrad * uMatDetailParams.y * reliefFade;

    #if MATERIAL_STYLE == 1
      // Double-layer 3D parallax suspended micro-bubbles inside crystal-clear jelly!
      vec2 localVxz = vec2(V.x * cb - V.z * sb, V.x * sb + V.z * cb);
      vec2 bUv1 = mUv * 1.35 - localVxz * 0.085;
      vec2 bUv2 = mUv * 2.15 - localVxz * 0.150 + vec2(0.37, 0.21);
      float s1 = sampleMacroDetail(bUv1);
      float s2 = sampleMacroDetail(bUv2);
      float b1 = smoothstep(0.032, 0.11, s1);
      float b2 = smoothstep(0.038, 0.12, s2);
      parallaxBubble = clamp(b1 + b2 * 0.78, 0.0, 1.35) * reliefFade;
    #elif MATERIAL_STYLE == 7
      // Subsurface parallax jade mineral clouds beneath translucent waxy surface
      vec2 localVxzJ = vec2(V.x * cb - V.z * sb, V.x * sb + V.z * cb);
      vec2 jUvDeep = mUv * 0.88 - localVxzJ * 0.055 + vec2(0.19, 0.43);
      jadeCloud = sampleMacroDetail(jUvDeep) * reliefFade;
    #endif
  }

  vec4 hg;
  if (isBefore) {
    hg = gridBevelHeightAndGrad(uv, uGridBefore, uBevelBefore, pxSize, macroH);
  } else if (isAfter) {
    hg = gridBevelHeightAndGrad(uv, uGridAfter, uBevelAfter, pxSize, macroH);
  } else {
    vec4 hg0 = gridBevelHeightAndGrad(uv, uGridBefore, uBevelBefore, pxSize, macroH);
    vec4 hg1 = gridBevelHeightAndGrad(uv, uGridAfter, uBevelAfter, pxSize, macroH);
    hg = mix(hg0, hg1, splitT);
  }

  float hBase = hg.x;
  vec2 gradH = hg.yz;
  float isOuterBorder = hg.w;

  #if MATERIAL_STYLE == 2 || MATERIAL_STYLE == 4 || MATERIAL_STYLE == 5 || MATERIAL_STYLE == 6
    if (uHasMatDetailMap < 0.5 && reliefFade > 0.001) {
      float fbMask = smoothstep(0.05, 0.35, hBase);
      if (fbMask > 0.001) {
        float eps = clamp(max(pxSize * 0.45, minDim * 0.014), 0.00025, 0.0025);
        float r0 = fallbackMicroRelief(uv, reliefFade);
        float rR = fallbackMicroRelief(uv + vec2(eps, 0.0), reliefFade);
        float rD = fallbackMicroRelief(uv + vec2(0.0, eps), reliefFade);
        gradH += vec2(rR - r0, rD - r0) * (fbMask / eps);
      }
    }
  #endif

  float nyFade = 1.0 / (1.0 + (pxSize / max(minDim * 0.28, 1e-5)) * 1.15);
  float gradScale = slopeGain * nyFade;
  float dHx = gradH.x * gradScale;
  float dHz = gradH.y * gradScale;

  // Subtle physical handmade micro-tilt per mosaic block (stronger on artisanal ceramic/clay/chocolate)
  vec2 tileTilt = vec2(h1 - 0.5, h2 - 0.5) * TILE_TILT_AMP * mix(1.0, 0.35, densityFactor);

  float topMask = smoothstep(0.08, 0.56, hBase);
  vec3 nLocal = normalize(vec3(
    -dHx - macroGrad.x * topMask - tileTilt.x,
    1.0,
    -dHz - macroGrad.y * topMask - tileTilt.y
  ));
  // Transform slab-local normal into world space so studio lighting stays fixed during 90-deg board turns!
  vec3 N = normalize(vec3(
    nLocal.x * cb + nLocal.z * sb,
    nLocal.y,
    -nLocal.x * sb + nLocal.z * cb
  ));

  // Crisp linear-light cell color morph before -> after cut (skip unused texture fetch for >95% pixels)
  vec3 baseColor;
  if (isBefore) {
    baseColor = srgbToLinear(texture2D(uTexBefore, uv).rgb);
  } else if (isAfter) {
    baseColor = srgbToLinear(texture2D(uTexAfter, uv).rgb);
  } else {
    vec3 colBefore = srgbToLinear(texture2D(uTexBefore, uv).rgb);
    vec3 colAfter = srgbToLinear(texture2D(uTexAfter, uv).rgb);
    baseColor = mix(colBefore, colAfter, smoothstep(0.0, 1.0, splitT));
  }

  vec3 H = normalize(L + V);
  float NdotL = max(dot(N, L), 0.0);
  float NdotH = max(dot(N, H), 0.0);
  float NdotV = max(dot(N, V), 0.0);
  float omNV = 1.0 - NdotV;
  float fresnel = omNV * omNV * omNV;

  // Dual overhead studio softbox reflections (compiled only where used)
  #if MATERIAL_STYLE == 0 || MATERIAL_STYLE == 1 || MATERIAL_STYLE == 3 || MATERIAL_STYLE == 6 || MATERIAL_STYLE == 7
    vec3 R = reflect(-V, N);
    float softboxA = smoothstep(0.64, 0.90, dot(R, normalize(vec3(-0.42, 0.85, -0.32))));
    float softboxB = smoothstep(0.76, 0.96, dot(R, normalize(vec3(0.46, 0.82, 0.28)))) * 0.42;
  #endif

  float studioGrad = 1.06 - 0.10 * ((uv.x + uv.y) * 0.5);
  float knifeShadow = computeKnifeShadow(vWorldPos);
  float cutFlash = sin(clamp(splitT, 0.0, 1.0) * 3.14159) * (1.0 - smoothstep(0.08, 0.58, hBase)) * uPassActive;
  float albedoGain = uMatDetailParams.z * reliefFade;

  // Keep sunlit micro-chamfer catchlights alive along tight seams (never matte dead-gray frames!)
  float bevelSpecMask = smoothstep(0.03, 0.22, hBase);
  // Self-tinted inter-reflection seam shading replaces pitch-black gaps; outer perimeter stays clean!
  float seamBand = (1.0 - smoothstep(0.0, 0.46, hBase)) * (1.0 - isOuterBorder * 0.86);
  float outerSoftEdge = (1.0 - smoothstep(0.0, 0.34, hBase)) * isOuterBorder * 0.08;
  vec3 seamSelfBounce = mix(
    vec3(0.56),
    clamp(pow(max(baseColor, vec3(0.008)), vec3(0.62)) * 0.84, vec3(0.36), vec3(0.88)),
    0.76
  );
  float seamDepthGain = mix(0.74, 0.34, densityFactor);
  vec3 seamVis = mix(vec3(1.0), seamSelfBounce, seamBand * seamDepthGain) * (1.0 - outerSoftEdge);
  float outerAoRelax = 1.0 - isOuterBorder * 0.78;

  vec3 finalLinear;

  #if MATERIAL_STYLE == 0
    // 0. Classic Belgian Chocolate (AI tempered cocoa-butter swirls + pore roughness + dual softbox sheen)
    vec3 chocBase = baseColor * (1.0 + clamp(macroH * albedoGain * 2.2, -0.10, 0.10));
    float roughMod = clamp(macroH * 4.5, -0.45, 0.45) * reliefFade;
    float wrapDiff = clamp((dot(N, L) + 0.24) / 1.24, 0.0, 1.0);
    float ao = mix(1.0 - mix(0.28, 0.14, densityFactor) * outerAoRelax, 1.0, smoothstep(0.0, 0.58, hBase));
    float spec = pow(NdotH, 52.0 + roughMod * 22.0) * (0.40 + roughMod * 0.18) + pow(NdotH, 11.0) * 0.10;
    float envSheen = (softboxA * 0.22 + softboxB * 0.15) * (0.35 + 0.65 * fresnel);
    float cutDust = (1.0 - smoothstep(0.06, 0.36, hBase)) * smoothstep(0.02, 0.14, hBase) * 0.10 * reliefFade * (1.0 - isOuterBorder);
    vec3 ambient = chocBase * vec3(0.38, 0.36, 0.34) * ao;
    vec3 direct = chocBase * vec3(0.95, 0.93, 0.90) * (0.28 + 0.78 * wrapDiff) * ao;
    vec3 specular = vec3(1.0, 0.96, 0.90) * (spec + envSheen) * bevelSpecMask;
    finalLinear = (ambient + (direct + specular + chocBase * cutDust) * knifeShadow) * studioGrad;
  #elif MATERIAL_STYLE == 1
    // 1. Translucent Crystal Jelly / Gummy (glassy mirror-smooth gel + deep 3D parallax bubbles + luminous subsurface)
    float lumaB = dot(baseColor, vec3(0.299, 0.587, 0.114));
    vec3 satCol = mix(vec3(lumaB), baseColor, 1.38);
    vec3 juicy = mix(baseColor, pow(max(satCol, vec3(0.001)), vec3(0.84)) * 1.16, 0.62);
    float thicknessDepth = mix(1.12, 0.84, smoothstep(0.12, 0.82, hBase));
    juicy *= thicknessDepth * (1.0 + clamp(macroH * albedoGain * 1.2, -0.05, 0.05));
    juicy += mix(juicy * 0.45, vec3(1.0, 0.99, 0.97), 0.75) * parallaxBubble * 0.48 * topMask;
    float ao = mix(1.0 - mix(0.18, 0.10, densityFactor) * outerAoRelax, 1.0, smoothstep(0.0, 0.50, hBase));
    float sss = (pow(omNV, 1.8) * 0.48 + smoothstep(0.14, 0.86, 1.0 - hBase) * 0.32) * (0.55 + 0.45 * NdotL);
    float wetSpec = pow(NdotH, 240.0) * 1.25 + pow(NdotH, 34.0) * 0.18;
    float boxRefl = (softboxA * 0.46 + softboxB * 0.30) * (0.35 + 0.65 * fresnel);
    vec3 ambient = juicy * vec3(0.40, 0.38, 0.37) * ao + juicy * vec3(1.22, 1.08, 0.96) * sss * 0.72;
    vec3 direct = juicy * (0.24 + 0.76 * NdotL) * ao + juicy * sss * 0.42;
    vec3 specular = vec3(1.0, 0.99, 0.98) * (wetSpec + boxRefl + fresnel * 0.36) * bevelSpecMask;
    finalLinear = (ambient + (direct + specular) * knifeShadow) * studioGrad;
  #elif MATERIAL_STYLE == 2
    // 2. Frosted Sugar Crystal (AI sugar crystal facets + diamond view-dependent glints + frosty rim)
    float ao = mix(1.0 - mix(0.22, 0.12, densityFactor) * outerAoRelax, 1.0, smoothstep(0.0, 0.56, hBase));
    float frostAmt = (0.14 + 0.24 * fresnel + 0.14 * (1.0 - smoothstep(0.24, 0.84, hBase))) * mix(1.0, 0.45, densityFactor);
    vec3 frostCol = mix(baseColor, vec3(0.96, 0.97, 0.99), frostAmt) * (1.0 + clamp(macroH * albedoGain * 2.4, -0.12, 0.14));
    float wrapDiff = clamp((dot(N, L) + 0.34) / 1.34, 0.0, 1.0);
    float crystalPeak = smoothstep(0.05, 0.16, macroH) * pow(NdotH, 16.0) * 1.85 * bevelSpecMask * reliefFade;
    vec2 spCell = floor(uv * 270.0);
    float rnd = hash21(spCell);
    float glintPhase = fract(rnd * 17.3 + dot(V.xz + L.xz, vec2(2.4, -2.9)));
    float spVal = max(0.0, 1.0 - abs(glintPhase - 0.5) * 9.5);
    float sparkle = (spVal * spVal * spVal) * smoothstep(0.64, 0.98, rnd) * bevelSpecMask * reliefFade;
    vec3 ambient = frostCol * 0.42 * ao;
    vec3 direct = frostCol * (0.28 + 0.72 * wrapDiff) * ao;
    vec3 specular = vec3(1.0, 0.99, 0.97) * (pow(NdotH, 36.0) * 0.20 * NdotL + sparkle * 1.35 + crystalPeak);
    finalLinear = (ambient + (direct + specular) * knifeShadow) * studioGrad;
  #elif MATERIAL_STYLE == 3
    // 3. Glazed Ceramic Tile (AI kiln ice-crackle crazing + dual-lobe clearcoat studio softbox reflection)
    float ao = mix(1.0 - mix(0.26, 0.14, densityFactor) * outerAoRelax, 1.0, smoothstep(0.0, 0.54, hBase));
    float crackDark = clamp(-macroH * 1.65, 0.0, 0.24) * reliefFade;
    vec3 cerCol = baseColor * (1.0 - crackDark + clamp(macroH * albedoGain, -0.05, 0.06));
    float ccMask = clamp(1.0 - crackDark * 2.2, 0.25, 1.0);
    float clearcoat = (pow(NdotH, 195.0) * 0.95 + (softboxA * 0.52 + softboxB * 0.44) * (0.28 + 0.72 * fresnel)) * ccMask;
    vec3 ambient = cerCol * 0.34 * ao;
    vec3 direct = cerCol * (0.26 + 0.82 * NdotL) * ao;
    vec3 specular = vec3(1.0, 0.98, 0.95) * clearcoat * bevelSpecMask;
    finalLinear = (ambient + (direct + specular) * knifeShadow) * studioGrad;
  #elif MATERIAL_STYLE == 4
    // 4. Velvet Matte Clay (AI mineral pores + organic handmade bevel + zero plastic glare)
    float ao = mix(1.0 - mix(0.24, 0.13, densityFactor) * outerAoRelax, 1.0, smoothstep(0.0, 0.62, hBase));
    float wrapDiff = clamp((dot(N, L) + 0.45) / 1.45, 0.0, 1.0);
    float velvet = pow(omNV, 2.2) * 0.16;
    float softSpec = pow(NdotH, 12.0) * 0.08 * NdotL;
    vec3 matteCol = mix(baseColor, baseColor * 0.93 + vec3(0.03), 0.20) * (1.0 + clamp(macroH * albedoGain * 2.1, -0.11, 0.11));
    vec3 ambient = matteCol * 0.42 * ao;
    vec3 direct = matteCol * (0.24 + 0.74 * wrapDiff) * ao;
    vec3 sheen = (matteCol * 0.6 + vec3(0.28)) * (velvet + softSpec) * bevelSpecMask;
    finalLinear = (ambient + (direct + sheen) * knifeShadow) * studioGrad;
  #elif MATERIAL_STYLE == 5
    // 5. Kinetic Sand (AI compacted silica granules + sharp 45-deg cut + subtle quartz sparkles)
    float ao = mix(1.0 - mix(0.25, 0.13, densityFactor) * outerAoRelax, 1.0, smoothstep(0.0, 0.48, hBase));
    vec3 sandCol = uHasMatDetailMap > 0.5
      ? baseColor * (1.0 + clamp(macroH * albedoGain * 2.4, -0.16, 0.16))
      : baseColor * (1.0 + (hash21(floor(uv * 320.0)) - 0.5) * 0.26 * reliefFade);
    float wrapDiff = clamp((dot(N, L) + 0.30) / 1.30, 0.0, 1.0);
    float quartzPeak = smoothstep(0.06, 0.18, macroH) * (0.4 + 0.6 * NdotL) * 0.85 * reliefFade;
    float silica = smoothstep(0.915, 0.995, hash21(floor(uv * 340.0) + floor(V.xz * 4.0) * 0.02)) * (0.35 + 0.65 * NdotL) * reliefFade;
    vec3 ambient = sandCol * 0.38 * ao;
    vec3 direct = sandCol * (0.26 + 0.78 * wrapDiff) * ao;
    vec3 specular = vec3(1.0, 0.95, 0.86) * (silica * 0.56 + quartzPeak + pow(NdotH, 24.0) * 0.14 * NdotL) * bevelSpecMask;
    finalLinear = (ambient + (direct + specular) * knifeShadow) * studioGrad;
  #elif MATERIAL_STYLE == 6
    // 6. Anodized Candy Metal (AI CNC horizontal hairline streaks + colored F0 specular + chamfer glint)
    float ao = mix(1.0 - mix(0.26, 0.14, densityFactor) * outerAoRelax, 1.0, smoothstep(0.0, 0.54, hBase));
    float brushMod = clamp(macroH * albedoGain * 2.6, -0.15, 0.16);
    vec3 F0 = mix(vec3(0.18), pow(max(baseColor, vec3(0.001)), vec3(0.76)) * 1.24, 0.88) * (1.0 + brushMod);
    float envStrip = smoothstep(0.45, 0.88, dot(R, normalize(vec3(-0.45, 0.80, -0.38))));
    float envFill = 0.28 + 0.42 * max(R.y, 0.0) + softboxB * 0.38;
    vec3 metalSpec = F0 * (pow(NdotH, 84.0) * 1.32 + pow(NdotH, 16.0) * 0.40 + (envStrip * 0.84 + envFill) * (0.45 + 0.55 * fresnel));
    vec3 ambient = baseColor * 0.26 * ao;
    vec3 direct = baseColor * 0.22 * (0.3 + 0.7 * NdotL) * ao;
    finalLinear = (ambient + (direct + metalSpec * bevelSpecMask) * knifeShadow) * studioGrad;
  #else
    // 7. Translucent Nephrite Jade & Veined Onyx (AI mineral clouds + silky waxy subsurface + dual softbox)
    float veinHighlight = smoothstep(0.04, 0.17, macroH) * reliefFade;
    float deepCloud = clamp(jadeCloud * 1.45, -0.14, 0.18);
    vec3 jadeBase = baseColor * (1.0 + clamp(macroH * albedoGain * 1.7, -0.09, 0.10) + deepCloud * 0.42);
    jadeBase = mix(jadeBase, mix(jadeBase, vec3(0.96, 0.99, 0.97), 0.52), veinHighlight * 0.36);
    float wrapDiff = clamp((dot(N, L) + 0.36) / 1.36, 0.0, 1.0);
    float ao = mix(1.0 - mix(0.20, 0.11, densityFactor) * outerAoRelax, 1.0, smoothstep(0.0, 0.54, hBase));
    float sssJade = (pow(omNV, 2.0) * 0.32 + (1.0 - smoothstep(0.15, 0.88, hBase)) * 0.22) * (0.55 + 0.45 * wrapDiff);
    float waxySpec = pow(NdotH, 112.0) * 0.62 + pow(NdotH, 22.0) * 0.15;
    float softSheen = (softboxA * 0.34 + softboxB * 0.22) * (0.32 + 0.68 * fresnel);
    vec3 ambient = jadeBase * vec3(0.41, 0.42, 0.41) * ao + jadeBase * vec3(1.06, 1.12, 1.08) * sssJade * 0.48;
    vec3 direct = jadeBase * (0.26 + 0.78 * wrapDiff) * ao + jadeBase * sssJade * 0.28;
    vec3 specular = vec3(0.97, 1.0, 0.98) * (waxySpec + softSheen + fresnel * 0.18) * bevelSpecMask;
    finalLinear = (ambient + (direct + specular) * knifeShadow) * studioGrad;
  #endif

  // Apply unified kiss-tight self-tinted seam visibility (zero black bar on seams or outer perimeter!)
  finalLinear *= seamVis;

  // Fresh cut-seam highlight pulse as the blade divides each tile
  finalLinear += mix(baseColor, vec3(1.0, 0.97, 0.92), 0.55) * cutFlash * 0.24 * knifeShadow;

  gl_FragColor = vec4(max(finalLinear, vec3(0.0)), 1.0);
}
`;

const SLAB_SIDE_VERTEX = /* glsl */ `
varying vec2 vUv;
varying vec3 vWorldPos;
varying vec3 vWorldNormal;

void main() {
  vUv = uv;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  vWorldNormal = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const SLAB_SIDE_FRAGMENT = /* glsl */ `
precision highp float;

#ifndef MATERIAL_STYLE
  #define MATERIAL_STYLE 0
#endif

uniform sampler2D uTexBefore;
uniform sampler2D uTexAfter;
uniform vec2 uGridBefore;
uniform vec2 uGridAfter;
uniform float uAxis;
uniform float uSweepDir;
uniform float uZipDir;
uniform float uTime;
uniform float uFirstCutTime;
uniform float uCutInterval;
uniform float uSplitDuration;
uniform float uSliceZipDelay;
uniform float uPassActive;
uniform float uSideType; // 0 = front (+Z), 1 = right (+X), 2 = back (-Z), 3 = left (-X)

uniform sampler2D uMatDetailMap;
uniform float uHasMatDetailMap;
uniform vec4 uMatDetailParams;

varying vec2 vUv;
varying vec3 vWorldPos;
varying vec3 vWorldNormal;

${KNIFE_SHADOW_GLSL}

vec3 srgbToLinear(vec3 c) {
  return pow(max(c, vec3(0.0)), vec3(2.2));
}

#if MATERIAL_STYLE == 5
float hash21(vec2 p) {
  p = fract(p * vec2(234.34, 435.345));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}
#endif

float groove1D(float coord, float count, float px) {
  float cell = 1.0 / count;
  // Tight hairline sidewall cut groove (zero dark stripe at outer corners!)
  float outerSafe = smoothstep(0.0, cell * 0.12 + px, min(coord, 1.0 - coord));
  float gapW = min(cell * 0.028, 0.0018 * pow(cell, 0.25));
  float local = abs(fract(coord * count) - 0.5) * cell;
  float distToEdge = cell * 0.5 - local;
  float g = smoothstep(gapW * 0.40 - px, gapW * 0.90 + px, distToEdge);
  return mix(1.0, g, outerSafe);
}

void main() {
  // Compute rotation-invariant local slab coordinates from wall vUv.x so 90-deg board turns stay 100% locked!
  vec2 imgUv;
  float alongCoord;
  float countBefore;
  float countAfter;
  bool cutHitsThisSide;

  if (uSideType < 0.5) {
    alongCoord = clamp(vUv.x, 0.001, 0.999);
    imgUv = vec2(alongCoord, 0.998);
    countBefore = uGridBefore.x;
    countAfter = uGridAfter.x;
    cutHitsThisSide = (uAxis < 0.5);
  } else if (uSideType < 1.5) {
    alongCoord = clamp(1.0 - vUv.x, 0.001, 0.999);
    imgUv = vec2(0.998, alongCoord);
    countBefore = uGridBefore.y;
    countAfter = uGridAfter.y;
    cutHitsThisSide = (uAxis >= 0.5);
  } else if (uSideType < 2.5) {
    alongCoord = clamp(1.0 - vUv.x, 0.001, 0.999);
    imgUv = vec2(alongCoord, 0.002);
    countBefore = uGridBefore.x;
    countAfter = uGridAfter.x;
    cutHitsThisSide = (uAxis < 0.5);
  } else {
    alongCoord = clamp(vUv.x, 0.001, 0.999);
    imgUv = vec2(0.002, alongCoord);
    countBefore = uGridBefore.y;
    countAfter = uGridAfter.y;
    cutHitsThisSide = (uAxis >= 0.5);
  }

  float splitT = 1.0;
  if (uPassActive > 0.5) {
    if (cutHitsThisSide) {
      float rawIdx = clamp(floor(alongCoord * countBefore), 0.0, countBefore - 1.0);
      float idx = uSweepDir >= 0.0 ? rawIdx : (countBefore - 1.0 - rawIdx);
      bool isNearSide = (uSideType < 1.5);
      float sideZip = (uZipDir >= 0.0 ? isNearSide : !isNearSide) ? uSliceZipDelay : 0.0;
      float tCut = uFirstCutTime + idx * uCutInterval + sideZip;
      float raw = clamp((uTime - tCut) / max(0.001, uSplitDuration), 0.0, 1.0);
      float omr = 1.0 - raw;
      splitT = 1.0 - omr * omr * omr;
    } else {
      float nCuts = uAxis < 0.5 ? uGridBefore.x : uGridBefore.y;
      bool isHighEdge = (uSideType < 0.5 || (uSideType > 0.5 && uSideType < 1.5));
      float rawEdgeIdx = isHighEdge ? (nCuts - 1.0) : 0.0;
      float edgeIdx = uSweepDir >= 0.0 ? rawEdgeIdx : (nCuts - 1.0 - rawEdgeIdx);
      float alongZip = uZipDir >= 0.0 ? alongCoord : (1.0 - alongCoord);
      float tCut = uFirstCutTime + edgeIdx * uCutInterval + alongZip * uSliceZipDelay;
      float raw = clamp((uTime - tCut) / max(0.001, uSplitDuration), 0.0, 1.0);
      float omr = 1.0 - raw;
      splitT = 1.0 - omr * omr * omr;
    }
  }

  vec3 baseColor;
  if (splitT <= 0.0001) {
    baseColor = srgbToLinear(texture2D(uTexBefore, imgUv).rgb);
  } else if (splitT >= 0.9999) {
    baseColor = srgbToLinear(texture2D(uTexAfter, imgUv).rgb);
  } else {
    vec3 colBefore = srgbToLinear(texture2D(uTexBefore, imgUv).rgb);
    vec3 colAfter = srgbToLinear(texture2D(uTexAfter, imgUv).rgb);
    baseColor = mix(colBefore, colAfter, smoothstep(0.0, 1.0, splitT));
  }

  // Sync photographic AI macro texture onto the 4 sliced slab sidewalls
  if (uHasMatDetailMap > 0.5) {
    float wallDetail = texture2D(uMatDetailMap, vec2(alongCoord * uMatDetailParams.x * 1.15, vUv.y * 0.45)).r - 0.5;
    baseColor *= (1.0 + clamp(wallDetail * uMatDetailParams.z * 2.5, -0.18, 0.18));
  }

  #if MATERIAL_STYLE == 1
    baseColor = mix(baseColor, pow(max(baseColor, vec3(0.001)), vec3(0.78)) * 1.25, 0.45);
  #elif MATERIAL_STYLE == 2
    baseColor = mix(baseColor, vec3(0.95, 0.96, 0.98), 0.18);
  #elif MATERIAL_STYLE == 5
    if (uHasMatDetailMap < 0.5) {
      float g = hash21(floor(vec2(alongCoord * 280.0, vUv.y * 28.0)));
      baseColor *= (0.85 + 0.30 * g);
    }
  #endif

  float px = max(fwidth(alongCoord), 1e-4);
  float groove;
  if (!cutHitsThisSide || splitT <= 0.0001) {
    groove = groove1D(alongCoord, countBefore, px);
  } else if (splitT >= 0.9999) {
    groove = groove1D(alongCoord, countAfter, px);
  } else {
    groove = mix(groove1D(alongCoord, countBefore, px), groove1D(alongCoord, countAfter, px), splitT);
  }

  float heightGrad = mix(0.48, 0.85, smoothstep(0.0, 1.0, vUv.y));
  float topRimBevel = smoothstep(1.0, 0.82, vUv.y);
  vec3 N = normalize(vWorldNormal);
  vec3 L = normalize(uLightDir);
  vec3 V = normalize(cameraPosition - vWorldPos);
  float NdotL = max(dot(N, L), 0.0);
  float sideLight = (0.36 + 0.52 * NdotL) * heightGrad * (0.85 + 0.15 * topRimBevel);

  #if MATERIAL_STYLE == 6
    float sideSpec = pow(max(dot(N, normalize(L + V)), 0.0), 36.0) * 0.32;
    vec3 specTint = mix(vec3(1.0), baseColor, 0.8);
  #elif MATERIAL_STYLE == 3 || MATERIAL_STYLE == 1 || MATERIAL_STYLE == 7
    float sideSpec = pow(max(dot(N, normalize(L + V)), 0.0), 36.0) * 0.18;
    vec3 specTint = vec3(1.0);
  #else
    float sideSpec = 0.0;
    vec3 specTint = vec3(1.0);
  #endif

  float knifeShadow = computeKnifeShadow(vWorldPos);
  #if MATERIAL_STYLE == 1 || MATERIAL_STYLE == 7
    float grooveFloor = 0.72;
  #else
    float grooveFloor = 0.62;
  #endif
  vec3 grooveTint = mix(mix(vec3(grooveFloor), clamp(baseColor * 0.85 + vec3(0.20), grooveFloor, 0.92), 0.55), vec3(1.0), groove);
  vec3 color = (baseColor * sideLight + specTint * sideSpec)
             * grooveTint
             * (0.45 + 0.55 * knifeShadow);

  gl_FragColor = vec4(max(color, vec3(0.0)), 1.0);
}
`;

export interface SlabUniforms {
  [uniform: string]: THREE.IUniform<unknown>;
  uTexBefore: THREE.IUniform<THREE.Texture>;
  uTexAfter: THREE.IUniform<THREE.Texture>;
  uGridBefore: THREE.IUniform<THREE.Vector2>;
  uGridAfter: THREE.IUniform<THREE.Vector2>;
  uBevelBefore: THREE.IUniform<THREE.Vector4>;
  uBevelAfter: THREE.IUniform<THREE.Vector4>;
  uAxis: THREE.IUniform<number>;
  uSweepDir: THREE.IUniform<number>;
  uZipDir: THREE.IUniform<number>;
  uBoardRotCS: THREE.IUniform<THREE.Vector2>;
  uTime: THREE.IUniform<number>;
  uFirstCutTime: THREE.IUniform<number>;
  uCutInterval: THREE.IUniform<number>;
  uSplitDuration: THREE.IUniform<number>;
  uSliceZipDelay: THREE.IUniform<number>;
  uPassActive: THREE.IUniform<number>;
  uLightDir: THREE.IUniform<THREE.Vector3>;
  uKnifePos: THREE.IUniform<THREE.Vector3>;
  uKnifeRotCS: THREE.IUniform<THREE.Vector2>;
  uKnifeVisible: THREE.IUniform<number>;
  uWristBend: THREE.IUniform<number>;
  uForearmLag: THREE.IUniform<number>;
  uHandShadowMap: THREE.IUniform<THREE.Texture>;
  uUseHandShadow: THREE.IUniform<number>;
  uHandBounds: THREE.IUniform<THREE.Vector4>;
  uLeftHandPos: THREE.IUniform<THREE.Vector3>;
  uLeftHandRotCS: THREE.IUniform<THREE.Vector2>;
  uLeftHandVisible: THREE.IUniform<number>;
  uLeftHandShadowMap: THREE.IUniform<THREE.Texture>;
  uUseLeftHandShadow: THREE.IUniform<number>;
  uLeftHandBounds: THREE.IUniform<THREE.Vector4>;
  uMatDetailMap: THREE.IUniform<THREE.Texture>;
  uHasMatDetailMap: THREE.IUniform<number>;
  uMatDetailParams: THREE.IUniform<THREE.Vector4>;
}

export function createSharedSlabUniforms(
  initialTex: THREE.Texture,
  lightDir: THREE.Vector3,
  style: MaterialStyle,
  handShadowPlaceholder: THREE.Texture,
  handBounds: THREE.Vector4,
  leftHandBounds: THREE.Vector4,
  matDetailPlaceholder: THREE.Texture,
): SlabUniforms {
  const mIdx = getMaterialStyleIndex(style);
  return {
    uTexBefore: { value: initialTex },
    uTexAfter: { value: initialTex },
    uGridBefore: { value: new THREE.Vector2(1, 1) },
    uGridAfter: { value: new THREE.Vector2(2, 1) },
    uBevelBefore: { value: fillBevelParams(new THREE.Vector4(), 1, 1, mIdx) },
    uBevelAfter: { value: fillBevelParams(new THREE.Vector4(), 2, 1, mIdx) },
    uAxis: { value: 0 },
    uSweepDir: { value: 1 },
    uZipDir: { value: 1 },
    uBoardRotCS: { value: new THREE.Vector2(1, 0) },
    uTime: { value: 0 },
    uFirstCutTime: { value: 0.45 },
    uCutInterval: { value: 1.0 },
    uSplitDuration: { value: 0.14 },
    uSliceZipDelay: { value: 0.16 },
    uPassActive: { value: 1 },
    uLightDir: { value: lightDir.clone().normalize() },
    uKnifePos: { value: new THREE.Vector3(0, 1, 0) },
    uKnifeRotCS: { value: new THREE.Vector2(1, 0) },
    uKnifeVisible: { value: 1 },
    uWristBend: { value: 0 },
    uForearmLag: { value: 0 },
    uHandShadowMap: { value: handShadowPlaceholder },
    uUseHandShadow: { value: 0 },
    uHandBounds: { value: handBounds },
    uLeftHandPos: { value: new THREE.Vector3(-4, 0.3, 1) },
    uLeftHandRotCS: { value: new THREE.Vector2(Math.cos(-0.5), Math.sin(-0.5)) },
    uLeftHandVisible: { value: 0 },
    uLeftHandShadowMap: { value: handShadowPlaceholder },
    uUseLeftHandShadow: { value: 0 },
    uLeftHandBounds: { value: leftHandBounds },
    uMatDetailMap: { value: matDetailPlaceholder },
    uHasMatDetailMap: { value: 0 },
    uMatDetailParams: { value: new THREE.Vector4(1.85, 1.95, 0.24, 0) },
  };
}

export function createSlabTopMaterial(
  shared: SlabUniforms,
  materialIndex: number,
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: shared,
    defines: { MATERIAL_STYLE: materialIndex },
    vertexShader: SLAB_TOP_VERTEX,
    fragmentShader: SLAB_TOP_FRAGMENT,
  });
}

export function createSlabSideMaterial(
  shared: SlabUniforms,
  sideType: 0 | 1 | 2 | 3,
  materialIndex: number,
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      ...shared,
      uSideType: { value: sideType },
    },
    defines: { MATERIAL_STYLE: materialIndex },
    vertexShader: SLAB_SIDE_VERTEX,
    fragmentShader: SLAB_SIDE_FRAGMENT,
  });
}
