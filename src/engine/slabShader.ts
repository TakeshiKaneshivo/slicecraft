import * as THREE from 'three';
import type { MaterialStyle } from './types';

/**
 * Shared GLSL snippet for analytic soft directional shadows cast by BOTH the GPU-deformed
 * right hand + Japanese knife AND the optional left stabilizing hand onto any horizontal surface.
 */
export const DIRECT_PRESENT_GLSL = /* glsl */ `
uniform float uDirectPresent;

vec3 applyDirectPresent(vec3 linearCol) {
  vec3 col = max(linearCol, vec3(0.0));
  if (uDirectPresent > 0.5) {
    col = col / (vec3(1.0) + col * 0.12);
    vec3 low = col * 12.92;
    vec3 high = 1.055 * pow(col, vec3(1.0 / 2.4)) - 0.055;
    return clamp(mix(high, low, step(col, vec3(0.0031308))), 0.0, 1.0);
  }
  return col;
}
`;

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

uniform float uTemporalShadow;
uniform vec3 uKnifePosA;
uniform vec2 uKnifeRotCSA;
uniform vec3 uKnifePosB;
uniform vec2 uKnifeRotCSB;
uniform vec3 uLeftHandPosA;
uniform vec2 uLeftHandRotCSA;
uniform vec3 uLeftHandPosB;
uniform vec2 uLeftHandRotCSB;

float evalRightHandShadow(vec3 worldPos, vec3 kPos, vec2 kRotCS) {
  float bladeMidY = kPos.y + 0.14;
  float dy = bladeMidY - worldPos.y;
  if (dy <= -0.02) return 1.0;

  float tRay = max(0.0, dy) / max(0.2, uLightDir.y);
  vec2 hitXZ = worldPos.xz + uLightDir.xz * tRay;

  vec2 d = hitXZ - kPos.xz;
  float c = kRotCS.x;
  float s = kRotCS.y;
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
        return 1.0 - mask * edgeFade * darkness * uKnifeVisible;
      }
    }
    return 1.0;
  }

  float halfWidth = lz > 1.15 ? 0.085 : mix(0.022, 0.045, smoothstep(-2.6, 1.15, lz));
  float clampedZ = clamp(lz, -2.6, 4.0);
  float distToCenter = length(vec2(max(0.0, abs(lx) - halfWidth), lz - clampedZ));
  float penumbra = 0.024 + 0.145 * tRay;
  float shadowMask = 1.0 - smoothstep(0.0, penumbra, distToCenter);
  float darkness = mix(0.58, 0.34, clamp(tRay * 0.72, 0.0, 1.0));
  return 1.0 - shadowMask * darkness * uKnifeVisible;
}

float evalLeftHandShadow(vec3 worldPos, vec3 lPos, vec2 lRotCS) {
  float lMidY = lPos.y + 0.14;
  float ldy = lMidY - worldPos.y;
  if (ldy <= -0.02) return 1.0;

  float ltRay = max(0.0, ldy) / max(0.2, uLightDir.y);
  vec2 lHit = worldPos.xz + uLightDir.xz * ltRay;
  vec2 ld = lHit - lPos.xz;
  float lc = lRotCS.x;
  float ls = lRotCS.y;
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
    return 1.0 - lMask * lEdge * lDark * uLeftHandVisible;
  }
  return 1.0;
}

float computeKnifeShadow(vec3 worldPos) {
  float totalVis = 1.0;

  // --- 1. Right Hand + Japanese Chef Knife Shadow (synced with GPU wrist/sleeve bend!) ---
  if (uKnifeVisible >= 0.01) {
    if (uTemporalShadow > 0.5) {
      float vA = evalRightHandShadow(worldPos, uKnifePosA, uKnifeRotCSA);
      float vM = evalRightHandShadow(worldPos, uKnifePos, uKnifeRotCS);
      float vB = evalRightHandShadow(worldPos, uKnifePosB, uKnifeRotCSB);
      totalVis *= (0.25 * vA + 0.50 * vM + 0.25 * vB);
    } else {
      totalVis *= evalRightHandShadow(worldPos, uKnifePos, uKnifeRotCS);
    }
  }

  // --- 2. Left Stabilizing Hand Shadow ---
  if (uLeftHandVisible >= 0.01 && uUseLeftHandShadow > 0.5) {
    if (uTemporalShadow > 0.5) {
      float lA = evalLeftHandShadow(worldPos, uLeftHandPosA, uLeftHandRotCSA);
      float lM = evalLeftHandShadow(worldPos, uLeftHandPos, uLeftHandRotCS);
      float lB = evalLeftHandShadow(worldPos, uLeftHandPosB, uLeftHandRotCSB);
      totalVis *= (0.25 * lA + 0.50 * lM + 0.25 * lB);
    } else {
      totalVis *= evalLeftHandShadow(worldPos, uLeftHandPos, uLeftHandRotCS);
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
}

// Note: array order places 'jelly' first as the default UI slot, while keeping every
// material's numeric `.index` strictly unchanged to match GLSL #if MATERIAL_STYLE == N.
export const MATERIAL_PRESETS: readonly MaterialPresetMeta[] = [
  {
    id: 'jelly',
    index: 1,
    label: '水晶果冻',
    shortLabel: '果冻',
    desc: '饱满水润弯月高光、右下内部彩色折射焦散、3D 悬浮球形气泡与 Q 弹切感',
    swatchGradient:
      'radial-gradient(circle at 24% 22%, rgba(255,255,255,0.96) 0%, rgba(255,255,255,0.35) 16%, transparent 32%), radial-gradient(circle at 64% 46%, rgba(255,255,255,0.85) 0%, transparent 7%), radial-gradient(circle at 76% 78%, rgba(255,220,190,0.82) 0%, rgba(251,113,133,0.45) 36%, transparent 62%), linear-gradient(135deg, #be123c 0%, #f43f5e 44%, #fda4af 100%)',
  },
  {
    id: 'chocolate',
    index: 0,
    label: '经典黑巧',
    shortLabel: '黑巧',
    desc: '调温可可脂丝绸缎光、深邃浓黑对比与细腻脆切倒角微屑',
    swatchGradient:
      'linear-gradient(135deg, rgba(255,238,215,0.28) 0%, transparent 32%), radial-gradient(circle at 26% 24%, #6e4228 0%, #3d1f11 48%, #1d0d06 100%)',
  },
  {
    id: 'sugar-frost',
    index: 2,
    label: '磨砂冰糖',
    shortLabel: '冰糖',
    desc: '多面几何晶体解理面、定向冰晶切面反光与霜白脆裂边缘',
    swatchGradient:
      'linear-gradient(128deg, rgba(255,255,255,0.95) 0%, rgba(255,255,255,0.92) 34%, rgba(203,229,246,0.82) 35%, rgba(241,248,255,0.92) 66%, rgba(168,205,232,0.88) 67%, #e2f1fc 100%)',
  },
  {
    id: 'ceramic',
    index: 3,
    label: '窑变釉瓷',
    shortLabel: '釉瓷',
    desc: '双层厚釉玻璃清漆浮于哥窑冰裂开片之上，温润清脆',
    swatchGradient:
      'linear-gradient(132deg, rgba(255,255,255,0.92) 0%, rgba(255,255,255,0.18) 28%, transparent 44%), radial-gradient(circle at 74% 76%, rgba(15,118,110,0.55) 0%, transparent 56%), linear-gradient(145deg, #d7efe9 0%, #86b8b1 52%, #4a7c7a 100%)',
  },
  {
    id: 'clay',
    index: 4,
    label: '软陶黏土',
    shortLabel: '软陶',
    desc: '手工指腹微起伏、宽润刀压圆肩与天鹅绒微蜡哑光',
    swatchGradient:
      'radial-gradient(circle at 30% 26%, #f6c49f 0%, #d9885b 54%, #9c5331 100%)',
  },
  {
    id: 'kinetic-sand',
    index: 5,
    label: '太空动力沙',
    shortLabel: '动力沙',
    desc: '压实石英细沙同色系微影、松散微粒切边与干松解压触感',
    swatchGradient:
      'radial-gradient(circle at 28% 28%, rgba(255,244,225,0.22) 0%, transparent 45%), repeating-radial-gradient(circle at 46% 54%, #d3b289 0px, #bc9668 1.2px, #a57e50 2.4px)',
  },
  {
    id: 'metallic-candy',
    index: 6,
    label: '糖果金属',
    shortLabel: '糖果金属',
    desc: 'CNC 发丝拉丝铝板、垂直各向异性金属光带与锋利阳极倒角',
    swatchGradient:
      'linear-gradient(90deg, #9a6d5f 0%, #f4c6b4 26%, #ffe9df 44%, #876359 62%, #d8a594 84%, #5c423b 100%)',
  },
  {
    id: 'jade-stone',
    index: 7,
    label: '温润玉石',
    shortLabel: '温润玉石',
    desc: '极润油光抛光表层、深层和田羊脂棉絮与边缘奶油透光',
    swatchGradient:
      'radial-gradient(circle at 28% 24%, rgba(255,255,252,0.88) 0%, rgba(226,245,232,0.58) 28%, transparent 56%), radial-gradient(circle at 68% 66%, rgba(255,255,250,0.34) 0%, transparent 48%), linear-gradient(140deg, #d7eadc 0%, #7eb392 52%, #3a6b54 100%)',
  },
];

export function getMaterialStyleIndex(style: MaterialStyle): number {
  const found = MATERIAL_PRESETS.find((m) => m.id === style);
  return found ? found.index : 0;
}

/**
 * Precomputes per-axis grid- and material-dependent tight-seam micro-bevel constants on the CPU
 * once per state update so SLAB_TOP_FRAGMENT renders kiss-tight blocks with crisp sunlit chamfers,
 * consistent horizontal seams across asymmetric cuts (e.g. 64x64 -> 128x64), and zero thick black
 * borders. Packed into Vector4: (bevelX, bevelY, gapX, gapY).
 */
export function fillBevelParams(
  target: THREE.Vector4,
  cols: number,
  rows: number,
  materialIndex: number,
): THREE.Vector4 {
  const cellX = 1 / Math.max(1, cols);
  const cellY = 1 / Math.max(1, rows);

  const baseBevelScale =
    materialIndex === 1
      ? 1.46
      : materialIndex === 2
        ? 0.86
        : materialIndex === 3
          ? 1.08
          : materialIndex === 4
            ? 1.26
            : materialIndex === 5
              ? 0.72
              : materialIndex === 6
                ? 0.80
                : materialIndex === 7
                  ? 1.18
                  : 0.96;

  // Taper plump bevel scales per-axis on dense 64/128/256 grids so tiny tiles keep crisp interiors
  // without oversized seam coverage, while preserving exact continuity across asymmetric cuts.
  const denseAxisT = (count: number) =>
    Math.max(0, Math.min(1, (Math.log2(Math.max(1, count)) - 4) / 4));
  const scaleForAxis = (count: number) => {
    const t = denseAxisT(count);
    if (materialIndex === 1) return 1.46 - 0.42 * t; // jelly: 1.46 -> 1.04
    if (materialIndex === 4) return 1.26 - 0.22 * t; // clay:  1.26 -> 1.04
    if (materialIndex === 7) return 1.18 - 0.16 * t; // jade:  1.18 -> 1.02
    return baseBevelScale;
  };

  const gapMul =
    materialIndex === 5 ? 0.72 : materialIndex === 1 ? 0.76 : materialIndex === 7 ? 0.82 : 1.0;

  const bevelX = Math.min(cellX * 0.135, 0.0084 * Math.pow(cellX, 0.34)) * scaleForAxis(cols);
  const bevelY = Math.min(cellY * 0.135, 0.0084 * Math.pow(cellY, 0.34)) * scaleForAxis(rows);
  const gapX = Math.min(cellX * 0.012, 0.00095 * Math.pow(cellX, 0.25)) * gapMul;
  const gapY = Math.min(cellY * 0.012, 0.00095 * Math.pow(cellY, 0.25)) * gapMul;

  return target.set(bevelX, bevelY, gapX, gapY);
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
  #define DOME_TILT 0.27
#elif MATERIAL_STYLE == 4
  #define DOME_AMT 0.072
  #define DOME_TILT 0.22
#elif MATERIAL_STYLE == 3
  #define DOME_AMT 0.056
  #define DOME_TILT 0.19
#elif MATERIAL_STYLE == 7
  #define DOME_AMT 0.058
  #define DOME_TILT 0.16
#elif MATERIAL_STYLE == 0
  #define DOME_AMT 0.036
  #define DOME_TILT 0.08
#elif MATERIAL_STYLE == 2
  #define DOME_AMT 0.022
  #define DOME_TILT 0.05
#else
  #define DOME_AMT 0.012
  #define DOME_TILT 0.035
#endif

#if MATERIAL_STYLE == 4
  #define EDGE_WOBBLE_AMP 0.024
#elif MATERIAL_STYLE == 5
  #define EDGE_WOBBLE_AMP 0.028
#elif MATERIAL_STYLE == 2
  #define EDGE_WOBBLE_AMP 0.018
#elif MATERIAL_STYLE == 6 || MATERIAL_STYLE == 7 || MATERIAL_STYLE == 1
  #define EDGE_WOBBLE_AMP 0.0
#else
  #define EDGE_WOBBLE_AMP 0.008
#endif

#if MATERIAL_STYLE == 6
  #define TILE_TILT_AMP 0.022
#elif MATERIAL_STYLE == 7
  #define TILE_TILT_AMP 0.036
#elif MATERIAL_STYLE == 1
  #define TILE_TILT_AMP 0.044
#elif MATERIAL_STYLE == 3 || MATERIAL_STYLE == 4
  #define TILE_TILT_AMP 0.054
#else
  #define TILE_TILT_AMP 0.040
#endif

#if MATERIAL_STYLE == 1
  #define CORNER_MUL 0.96
  #define MAT_SLOPE_MUL 1.32
#elif MATERIAL_STYLE == 2
  #define CORNER_MUL 0.38
  #define MAT_SLOPE_MUL 1.04
#elif MATERIAL_STYLE == 3
  #define CORNER_MUL 0.82
  #define MAT_SLOPE_MUL 1.18
#elif MATERIAL_STYLE == 4
  #define CORNER_MUL 0.90
  #define MAT_SLOPE_MUL 1.06
#elif MATERIAL_STYLE == 5
  #define CORNER_MUL 0.26
  #define MAT_SLOPE_MUL 1.12
#elif MATERIAL_STYLE == 6
  #define CORNER_MUL 0.32
  #define MAT_SLOPE_MUL 1.06
#elif MATERIAL_STYLE == 7
  #define CORNER_MUL 0.82
  #define MAT_SLOPE_MUL 1.10
#else
  #define CORNER_MUL 0.72
  #define MAT_SLOPE_MUL 1.04
#endif

uniform sampler2D uTexBefore;
uniform sampler2D uTexAfter;
uniform vec2 uGridBefore;
uniform vec2 uGridAfter;
uniform vec4 uBevelBefore; // (bevelX, bevelY, gapX, gapY)
uniform vec4 uBevelAfter;  // (bevelX, bevelY, gapX, gapY)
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
#if MATERIAL_STYLE == 2
uniform sampler2D uVoronoiMap;
#endif

varying vec2 vImgUv;
varying vec3 vWorldPos;

${DIRECT_PRESENT_GLSL}
${KNIFE_SHADOW_GLSL}

vec3 srgbToLinear(vec3 c) {
  vec3 clamped = max(c, vec3(0.0));
  vec3 low = clamped / 12.92;
  vec3 high = pow((clamped + vec3(0.055)) / 1.055, vec3(2.4));
  return mix(high, low, step(clamped, vec3(0.04045)));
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

// Exact analytical pixel-art box-filtered UV for LinearFilter pyramid textures:
// 100% razor-sharp inside each tile, exact area-weighted anti-aliasing across tile boundaries!
vec2 pixelArtBoxUv(vec2 uv, vec2 grid, vec2 pxUv) {
  vec2 texel = uv * grid;
  vec2 fwTex = max(pxUv * grid, vec2(1e-4));
  vec2 nearestEdge = floor(texel + 0.5);
  vec2 aaFrac = clamp((texel - nearestEdge) / fwTex + 0.5, 0.0, 1.0) - 0.5;
  return clamp((nearestEdge + aaFrac) / grid, vec2(0.0), vec2(1.0));
}

// Second antiderivative of 1-periodic pulse S(t) = 1 on [0, w) mod 1, 0 on [w, 1) mod 1.
// Caller reduces x into [0, 1) so |n| <= 2 -> full float32 precision at any grid density.
float periodicPulseInt2(float x, float w) {
  float n = floor(x);
  float r = x - n;
  float m = min(r, w);
  return 0.5 * w * n * (n + 1.0 - w) + n * w * r + 0.5 * m * m + w * max(r - w, 0.0);
}

// Second antiderivative of a single non-periodic pulse S0(t) = 1 on [0, w), 0 elsewhere.
float singlePulseInt2(float x, float w) {
  float m = clamp(x, 0.0, w);
  return 0.5 * m * m + w * max(x - w, 0.0);
}

// Exact analytical Tent filter (radius p = pxGrid, support 2p, exact partition of unity, sinc^2 rolloff)
// of a 1-periodic pulse of width w centered at integers.
float tentPeriodicPulse(float uGrid, float w, float p) {
  float ww = clamp(w, 0.0, 0.999);
  float x0 = fract(uGrid + 0.5 * ww);
  float invP2 = 1.0 / max(p * p, 1e-8);
  return clamp(
    (periodicPulseInt2(x0 + p, ww) - 2.0 * periodicPulseInt2(x0, ww) + periodicPulseInt2(x0 - p, ww)) * invP2,
    0.0,
    1.0
  );
}

float tentSinglePulse(float u, float w, float p) {
  float ww = clamp(w, 0.0, 0.999);
  float x = u + 0.5 * ww;
  float invP2 = 1.0 / max(p * p, 1e-8);
  return clamp(
    (singlePulseInt2(x + p, ww) - 2.0 * singlePulseInt2(x, ww) + singlePulseInt2(x - p, ww)) * invP2,
    0.0,
    1.0
  );
}

// Analytical Tent-filtered coverage of INTERIOR cut seams at uGrid = 1 .. count - 1
// (outer slab borders 0 and count, plus shifted-tap ghost borders -1 and count+1, are subtracted).
float tentInteriorSeam1D(float uGrid, float count, float wGrid, float p) {
  if (count < 1.5) return 0.0;
  float cov = tentPeriodicPulse(uGrid, wGrid, p);
  float margin = p + 0.5 * wGrid;
  if (uGrid < margin) {
    cov -= tentSinglePulse(uGrid, wGrid, p);
    if (uGrid + 1.0 < margin) {
      cov -= tentSinglePulse(uGrid + 1.0, wGrid, p);
    }
  }
  if (uGrid > count - margin) {
    cov -= tentSinglePulse(uGrid - count, wGrid, p);
    if (uGrid - count - 1.0 > -margin) {
      cov -= tentSinglePulse(uGrid - count - 1.0, wGrid, p);
    }
  }
  return clamp(cov, 0.0, 1.0);
}

// 3-point non-negative Binomial-Tent filter: H(f) = cos^2(pi*f/2) * sinc^2(1.35*f).
// Places exact nulls at f = 0.741 and f = 1.0 cycles/px, crushing the entire moire band [0.65, 1.48]
// by 100x-1000x (below 8-bit visibility) with zero ringing while preserving crisp 128/256 grids.
float binTentInteriorSeam1D(float uGrid, float count, float wGrid, float pxGrid) {
  if (count < 1.5) return 0.0;
  float cellPx = 1.0 / max(pxGrid, 1e-5);
  // Smoothly converge AC ripple toward exact interior DC mean wGrid below ~3.6 px/cell
  // so 720p/9:16 exports and non-1:1 scaled video playback remain 100% moire-free.
  float interiorEnv = smoothstep(0.0, pxGrid * 1.6, uGrid) * smoothstep(0.0, pxGrid * 1.6, count - uGrid);
  float acKeep = smoothstep(1.9, 3.6, cellPx);
  if (acKeep <= 0.001) return wGrid * interiorEnv;
  float p = pxGrid * 1.35;
  float h = pxGrid * 0.50;
  float cov = 0.25 * tentInteriorSeam1D(uGrid - h, count, wGrid, p)
            + 0.50 * tentInteriorSeam1D(uGrid,     count, wGrid, p)
            + 0.25 * tentInteriorSeam1D(uGrid + h, count, wGrid, p);
  return mix(wGrid * interiorEnv, cov, acKeep);
}

// Exact analytical Tent-filtered periodic sawtooth s(t) = 2*fract(t) - 1, C1-smooth across wrap seams
// with zero float32 cancellation at any grid density (1x1..256x256).
float tentPeriodicSaw1D(float uGrid, float pxGrid) {
  float p = clamp(pxGrid * 1.35, 1e-5, 0.5);
  float x0 = fract(uGrid);
  float raw = 2.0 * x0 - 1.0;
  float lo = max(0.0, 1.0 - x0 / p);
  float hi = max(0.0, 1.0 - (1.0 - x0) / p);
  return raw + lo * lo - hi * hi;
}

// Analytical Tent-filtered bevel slope (already scaled by slopeGainAxis) along 1 grid axis:
// integrates opposing rising (+1/ramp) & falling (-1/ramp) micro-chamfers over the pixel footprint
// so sub-pixel bevel dipoles cancel smoothly without moire while outer slab rims stay sunlit.
float tentBevelSlope1D(float uGrid, float count, float bevelUv, float gapUv, float pxGrid) {
  float rampG = max(bevelUv * 0.48 * count, 1e-4);
  float offset = 0.5 * gapUv * count + 0.5 * rampG;
  float margin = pxGrid + offset + 0.5 * rampG;

  float posCov = tentPeriodicPulse(uGrid - offset, rampG, pxGrid);
  float negCov = tentPeriodicPulse(uGrid + offset, rampG, pxGrid);

  if (uGrid < margin) {
    // Remove ghost falling bevel from nonexistent tile -1 outside the left/top slab perimeter
    negCov -= tentSinglePulse(uGrid + offset, rampG, pxGrid);
    // Keep outer perimeter bevel gentler (matches 0.62 outer bevel factor in 2D SDF)
    float outerRising = tentSinglePulse(uGrid - offset, rampG, pxGrid);
    posCov -= outerRising * 0.35;
  }
  if (uGrid > count - margin) {
    // Remove ghost rising bevel from nonexistent tile +count outside the right/bottom perimeter
    posCov -= tentSinglePulse(uGrid - count - offset, rampG, pxGrid);
    float outerFalling = tentSinglePulse(uGrid - count + offset, rampG, pxGrid);
    negCov -= outerFalling * 0.35;
  }

  // (posCov - negCov) / rampUv * (bevelUv * 0.78 * MAT_SLOPE_MUL) = (posCov - negCov) * (0.78/0.48) * MAT_SLOPE_MUL
  return (posCov - negCov) * (1.625 * MAT_SLOPE_MUL);
}

float binTentBevelSlope1D(float uGrid, float count, float bevelUv, float gapUv, float pxGrid) {
  float p = pxGrid * 1.35;
  float h = pxGrid * 0.50;
  return 0.25 * tentBevelSlope1D(uGrid - h, count, bevelUv, gapUv, p)
       + 0.50 * tentBevelSlope1D(uGrid,     count, bevelUv, gapUv, p)
       + 0.25 * tentBevelSlope1D(uGrid + h, count, bevelUv, gapUv, p);
}

// Harmonic Toksvig NDF broadening: s_eff = 1 / (1/s_base + roughVar).
// Keeps coarse/medium curved bevels 100% razor-glossy (specRough = 0), while dense grids use
// exact Blinn-Phong integral normalization scaled to the sub-pixel bevel area fraction so flat
// overhead tiles never fog into milky gray while remaining 100% moire-free.
float aaSpec(float ndh, float baseExp, float specRough) {
  float roughVar = specRough * specRough * 0.014;
  float effExp = 1.0 / (1.0 / max(baseExp, 1.0) + roughVar);
  float normGain = (effExp + 2.0) / (baseExp + 2.0);
  return pow(ndh, effExp) * mix(1.0, normGain * 0.045, specRough);
}

#if MATERIAL_STYLE == 1
// Chroma-safe linear vibrance: boosts crystal-jelly juiciness gently on coarse cubes without
// clipping minor RGB channels or shifting warm cream/neutral tones toward yellow.
vec3 safeVibrance(vec3 base, float satBoost, float lumaProtect) {
  float luma = dot(base, vec3(0.299, 0.587, 0.114));
  float maxC = max(base.r, max(base.g, base.b));
  float minC = min(base.r, min(base.g, base.b));
  float chroma = maxC - minC;
  float maxSafe = luma > minC + 1e-4 ? 1.0 + (0.28 * minC) / (luma - minC) : 1.0;
  float effBoost = min(satBoost, maxSafe);
  float weight = smoothstep(0.015, 0.16, chroma)
               * mix(1.0, 0.45, smoothstep(0.45, 0.85, luma) * lumaProtect);
  float s = mix(1.0, effBoost, weight);
  return max(vec3(0.0), mix(vec3(luma), base, s));
}
#endif

struct GridSurface {
  float hBase;
  vec2 gradH;    // diffuse-band-limited bevel slope (linear shading)
  vec2 gradSpec; // specular-band-limited bevel slope (prevents nonlinear BRDF moire)
  float seamCov;
  float aoCov;
  float specMask;
  float specRough;
  float isOuterBorder;
};

// Compute exact tight-seam bevel height, analytic UV gradient, and outer-perimeter flag:
// vec4(h, dHdx, dHdy, isOuterBorder). Used at coarse/medium grids (1x1..32x32) for sculpted corners.
vec4 gridBevelHeightAndGrad(vec2 uv, vec2 grid, vec4 bParams, float pxSize, float macroH) {
  vec2 cell = 1.0 / grid;
  float bevelW = min(bParams.x, bParams.y);
  float gapW = min(bParams.z, bParams.w);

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
  float cornerR = min(bevelW * CORNER_MUL, min(halfSize.x, halfSize.y) * 0.32);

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

// Unified multi-scale tile surface evaluator:
// - Coarse/medium grids (cellPx >= 18): 100% sculpted 2D rounded-corner SDF (zero overhead)
// - Dense grids (cellPx < 18, e.g. 64/128/256): exact analytical per-axis Tent-filtered seam, AO,
//   and bevel slope with zero phase-beating moire across both preview and 720p/1080p MP4 export!
GridSurface evalGridSurface(vec2 uv, vec2 grid, vec4 bParams, vec2 pxUv, float macroH) {
  float pxSize = max(pxUv.x, pxUv.y);
  vec2 cellPx = 1.0 / max(grid * pxUv, vec2(1e-5));
  // Engage per-axis analytical Tent filtering cleanly before 64x64 at all display/export resolutions
  // (including 1440p Retina where 64x64 is ~17.2px/cell) so uncut rows stay 100% identical across cuts!
  vec2 denseAxis = smoothstep(vec2(28.0), vec2(18.0), cellPx);
  float denseMax = max(denseAxis.x, denseAxis.y);
  float denseMin = min(denseAxis.x, denseAxis.y);

  // Per-axis specular roughness broadening (Toksvig-style) on dense sub-pixel grids
  float specRough = clamp(max(smoothstep(18.0, 5.5, cellPx.x), smoothstep(18.0, 5.5, cellPx.y)), 0.0, 1.0);

  // Coarse/medium 2D SDF path (skipped completely when both axes are 100% dense!)
  float hSdf = 1.0;
  vec2 gradSdfScaled = vec2(0.0);
  float seamSdf = 0.0;
  float aoSdf = 0.0;
  float specMaskSdf = 1.0;
  float outerSdf = 0.0;

  if (denseMin < 0.999) {
    vec4 hg = gridBevelHeightAndGrad(uv, grid, bParams, pxSize, macroH);
    hSdf = hg.x;
    outerSdf = hg.w;
    float bevelMin = min(bParams.x, bParams.y);
    float slopeGainMin = bevelMin * 0.78 * MAT_SLOPE_MUL;
    float minDim = 1.0 / max(grid.x, grid.y);
    float nyFade = 1.0 / (1.0 + (pxSize / max(minDim * 0.28, 1e-5)) * 1.15);
    gradSdfScaled = hg.yz * (slopeGainMin * nyFade);
    seamSdf = (1.0 - smoothstep(0.0, 0.46, hSdf)) * (1.0 - outerSdf * 0.86);
    aoSdf = (1.0 - smoothstep(0.0, 0.56, hSdf)) * (1.0 - outerSdf * 0.78);
    specMaskSdf = smoothstep(0.03, 0.22, hSdf);
  }

  if (denseMax <= 0.001) {
    return GridSurface(hSdf, gradSdfScaled, gradSdfScaled, seamSdf, aoSdf, specMaskSdf, specRough, outerSdf);
  }

  // Exact analytical per-axis 3-point Binomial-Tent path (zero ringing, >100x-1000x moire rejection)
  vec2 uvGrid = uv * grid;
  vec2 pxGrid = pxUv * grid;

  float wSeamX = (bParams.z + 0.72 * bParams.x) * grid.x;
  float wSeamY = (bParams.w + 0.72 * bParams.y) * grid.y;
  float seamX = binTentInteriorSeam1D(uvGrid.x, grid.x, wSeamX, pxGrid.x);
  float seamY = binTentInteriorSeam1D(uvGrid.y, grid.y, wSeamY, pxGrid.y);
  float seamTent = 1.0 - (1.0 - seamX) * (1.0 - seamY);

  float wAoX = (bParams.z + 1.05 * bParams.x) * grid.x;
  float wAoY = (bParams.w + 1.05 * bParams.y) * grid.y;
  float aoX = binTentInteriorSeam1D(uvGrid.x, grid.x, wAoX, pxGrid.x);
  float aoY = binTentInteriorSeam1D(uvGrid.y, grid.y, wAoY, pxGrid.y);
  float aoTent = 1.0 - (1.0 - aoX) * (1.0 - aoY);

  // Split diffuse vs specular bevel slope attenuation per axis:
  // diffuse dot(N,L) is linear (keeps crisp 3D micro-bevel relief at 64/128), while specular
  // NDF/softbox reflections are highly nonlinear and damp sub-pixel bevel impulses earlier.
  vec2 diffSlopeFade = smoothstep(vec2(4.5), vec2(13.0), cellPx);
  vec2 specSlopeFade = smoothstep(vec2(9.0), vec2(21.0), cellPx);
  float rawSlopeX = diffSlopeFade.x > 0.001 ? binTentBevelSlope1D(uvGrid.x, grid.x, bParams.x, bParams.z, pxGrid.x) * 0.90 : 0.0;
  float rawSlopeY = diffSlopeFade.y > 0.001 ? binTentBevelSlope1D(uvGrid.y, grid.y, bParams.y, bParams.w, pxGrid.y) * 0.90 : 0.0;

  // Analytical Tent-filtered sawtooth dome modulation (zero wrap-seam cliff aliasing!)
  vec2 sawTent = vec2(tentPeriodicSaw1D(uvGrid.x, pxGrid.x), tentPeriodicSaw1D(uvGrid.y, pxGrid.y));
  vec2 domeDiffFade = smoothstep(vec2(7.0), vec2(16.0), cellPx);
  vec2 domeSpecFade = smoothstep(vec2(10.0), vec2(21.0), cellPx);
  float domeTent = 1.0 - DOME_AMT * dot(sawTent * sawTent, domeDiffFade);
  vec2 baseDomeGrad = (-4.0 * DOME_AMT) * sawTent * grid * vec2(bParams.x, bParams.y) * (0.78 * MAT_SLOPE_MUL);

  vec2 gradTentDiff = vec2(rawSlopeX, rawSlopeY) * diffSlopeFade + baseDomeGrad * domeDiffFade;
  vec2 gradTentSpec = vec2(rawSlopeX, rawSlopeY) * specSlopeFade + baseDomeGrad * domeSpecFade;
  float hTent = clamp((1.0 - 0.68 * aoTent) * domeTent, 0.0, 1.0);
  float specMaskTent = clamp(1.0 - seamTent * 0.85, 0.0, 1.0);

  // Outer slab rim flag (subtle edge softening along outer perimeter without dark frame)
  float dOuter = min(min(uv.x, 1.0 - uv.x), min(uv.y, 1.0 - uv.y));
  float outerTent = 1.0 - smoothstep(0.0, pxSize * 1.4, dOuter);

  return GridSurface(
    mix(hSdf, hTent, denseMax),
    vec2(
      mix(gradSdfScaled.x, gradTentDiff.x, denseAxis.x),
      mix(gradSdfScaled.y, gradTentDiff.y, denseAxis.y)
    ),
    vec2(
      mix(gradSdfScaled.x, gradTentSpec.x, denseAxis.x),
      mix(gradSdfScaled.y, gradTentSpec.y, denseAxis.y)
    ),
    mix(seamSdf, seamTent, denseMax),
    mix(aoSdf, aoTent, denseMax),
    mix(specMaskSdf, specMaskTent, denseMax),
    specRough,
    mix(outerSdf, outerTent, denseMax)
  );
}

GridSurface mixGridSurface(GridSurface a, GridSurface b, float t) {
  return GridSurface(
    mix(a.hBase, b.hBase, t),
    mix(a.gradH, b.gradH, t),
    mix(a.gradSpec, b.gradSpec, t),
    mix(a.seamCov, b.seamCov, t),
    mix(a.aoCov, b.aoCov, t),
    mix(a.specMask, b.specMask, t),
    mix(a.specRough, b.specRough, t),
    mix(a.isOuterBorder, b.isOuterBorder, t)
  );
}

// Returns vec2(splitT, dtAfterCut) so Jelly can evaluate deterministic Q-elastic cut wobble!
vec2 computeSplitInfo(vec2 uv) {
  if (uPassActive < 0.5) return vec2(1.0, 99.0);
  float axisCoord = uAxis < 0.5 ? uv.x : uv.y;
  float rawAlong = uAxis < 0.5 ? uv.y : uv.x;
  float alongCut = uZipDir >= 0.0 ? rawAlong : (1.0 - rawAlong);
  float countBefore = uAxis < 0.5 ? uGridBefore.x : uGridBefore.y;
  float rawIdx = clamp(floor(axisCoord * countBefore), 0.0, countBefore - 1.0);
  float idx = uSweepDir >= 0.0 ? rawIdx : (countBefore - 1.0 - rawIdx);
  float tCut = uFirstCutTime + idx * uCutInterval + alongCut * uSliceZipDelay;
  float dt = uTime - tCut;
  float raw = clamp(dt / max(0.001, uSplitDuration), 0.0, 1.0);
  float omr = 1.0 - raw;
  return vec2(1.0 - omr * omr * omr, dt);
}

struct CellGridSample {
  vec2 centeredCell;
  float h1;
  float h2;
  float hRot;
};

CellGridSample sampleCellGrid(vec2 uv, vec2 grid, vec2 pxUv) {
  vec2 uvGrid = uv * grid;
  vec2 cellIdx = floor(uvGrid);
  vec2 pxGrid = pxUv * grid;
  vec2 cellPx = 1.0 / max(pxGrid, vec2(1e-5));
  vec2 sawAxisFade = smoothstep(vec2(7.0), vec2(16.0), cellPx);
  vec2 centered = vec2(
    tentPeriodicSaw1D(uvGrid.x, pxGrid.x),
    tentPeriodicSaw1D(uvGrid.y, pxGrid.y)
  ) * sawAxisFade;
  return CellGridSample(
    centered,
    hash21(cellIdx),
    hash21(cellIdx + 31.7),
    hash21(cellIdx + 91.3)
  );
}

void main() {
  vec2 uv = clamp(vImgUv, 0.0001, 0.9999);

  // Rotation-aware screen pixel footprint in UV space (uniform control flow):
  // exact L2 when axis-aligned, widening smoothly toward exact L1 span during 45-deg board turns.
  vec2 dU = vec2(dFdx(vImgUv.x), dFdy(vImgUv.x));
  vec2 dV = vec2(dFdx(vImgUv.y), dFdy(vImgUv.y));
  vec2 pxL2 = vec2(length(dU), length(dV));
  vec2 pxL1 = vec2(abs(dU.x) + abs(dU.y), abs(dV.x) + abs(dV.y));
  vec2 pxUv = max(mix(pxL2, pxL1, 0.55), vec2(1e-5));
  float pxSize = max(pxUv.x, pxUv.y);

  vec2 splitInfo = computeSplitInfo(uv);
  float splitT = splitInfo.x;
  float dtAfterCut = splitInfo.y;
  bool isBefore = splitT <= 0.0001;
  bool isAfter = splitT >= 0.9999;

  // Smoothly interpolated density scalars avoid any abrupt jump at splitT = 0.5
  float blendT = smoothstep(0.0, 1.0, splitT);
  vec2 effGrid = mix(uGridBefore, uGridAfter, blendT);
  vec2 effCellPx = 1.0 / max(effGrid * pxUv, vec2(1e-5));
  float minDim = 1.0 / max(effGrid.x, effGrid.y);
  float minCellPx = min(effCellPx.x, effCellPx.y);

  // Fade surface micro-relief cleanly at extreme grid densities (64x64+) to preserve crisp pixel art
  float densityFactor = smoothstep(0.06, 0.006, minDim);
  float reliefFade = mix(1.0, 0.24, densityFactor);
  // Decoupled dome & micro-facet fade respects pixel footprint (zero 128/256 sawtooth moire!)
  float domeFade = mix(1.0, 0.28, smoothstep(0.08, 0.008, minDim)) * smoothstep(7.5, 16.5, minCellPx);
  float domeSpecFade = mix(1.0, 0.28, smoothstep(0.08, 0.008, minDim)) * smoothstep(10.5, 21.0, minCellPx);

  // Smoothly blend per-tile cell coords & random hashes across splitT so early cuts never pop at 0.5
  CellGridSample cg;
  if (isBefore) {
    cg = sampleCellGrid(uv, uGridBefore, pxUv);
  } else if (isAfter) {
    cg = sampleCellGrid(uv, uGridAfter, pxUv);
  } else {
    CellGridSample cg0 = sampleCellGrid(uv, uGridBefore, pxUv);
    CellGridSample cg1 = sampleCellGrid(uv, uGridAfter, pxUv);
    cg = CellGridSample(
      mix(cg0.centeredCell, cg1.centeredCell, blendT),
      mix(cg0.h1, cg1.h1, blendT),
      mix(cg0.h2, cg1.h2, blendT),
      mix(cg0.hRot, cg1.hRot, blendT)
    );
  }
  vec2 activeGrid = effGrid;
  vec2 centeredCell = cg.centeredCell;
  float h1 = cg.h1;
  float h2 = cg.h2;
  float hRot = cg.hRot;

  vec3 L = normalize(uLightDir);
  vec3 V = normalize(cameraPosition - vWorldPos);
  float cb = uBoardRotCS.x;
  float sb = uBoardRotCS.y;
  vec2 localVxz = vec2(V.x * cb - V.z * sb, V.x * sb + V.z * cb);
  vec2 localLxz = normalize(vec2(L.x * cb - L.z * sb, L.x * sb + L.z * cb));

  // --- REAL MULTI-CHANNEL 4:4:4 RGB AI MACRO PBR DETAIL SAMPLING ---
  // Continuous mip-safe UV on dense grids (64/128/256) prevents 2x2 GPU quad derivative corruption;
  // per-tile random offset/rotate smoothly engages only on large coarse/medium blocks (1x1..32x32).
  float macroH = 0.0;
  float macroG = 0.0;
  float macroB = 0.0;
  vec2 macroGrad = vec2(0.0);
  #if MATERIAL_STYLE == 1
    float bubSpec = 0.0;
    float bubRim = 0.0;
  #elif MATERIAL_STYLE == 3
    float submergedCrackle = 0.0;
  #elif MATERIAL_STYLE == 7
    float jadeFlocShallow = 0.0;
    float jadeFlocDeep = 0.0;
  #endif

  if (uHasMatDetailMap > 0.5) {
    float tScale = uMatDetailParams.x * mix(1.0, 1.40, densityFactor);
    float ts = max(0.0038, pxSize * tScale * 1.15);
    vec2 contUv = uv * tScale;
    float tileRandFade = smoothstep(13.0, 22.0, minCellPx);

    vec3 rawCenter = vec3(0.5);
    vec2 rawGrad = vec2(0.0);
    #if MATERIAL_STYLE == 1
      float cBubSpec = 0.0;
      float cBubRim = 0.0;
    #elif MATERIAL_STYLE == 3
      float cSubCrackle = 0.0;
    #elif MATERIAL_STYLE == 7
      float cJadeShallow = 0.0;
      float cJadeDeep = 0.0;
    #endif

    // Skip continuous UV taps completely on coarse/medium grids (tileRandFade >= 0.998)
    // where tile-randomized sampling overrides 100% of contUv (saves 3-5 anisotropic taps/px!)
    if (tileRandFade < 0.998) {
      rawCenter = texture2D(uMatDetailMap, contUv).rgb;
      float contH = rawCenter.r - 0.5;
      rawGrad = vec2(
        sampleMacroDetail(contUv + vec2(ts, 0.0)) - contH,
        sampleMacroDetail(contUv + vec2(0.0, ts)) - contH
      ) * 2.0;

      #if MATERIAL_STYLE == 1
        vec3 cS1 = texture2D(uMatDetailMap, contUv * 1.45 - localVxz * 0.095).rgb;
        vec3 cS2 = texture2D(uMatDetailMap, contUv.yx * 2.25 - localVxz * 0.175 + vec2(0.37, 0.21)).rgb;
        cBubSpec = clamp(cS1.g * 1.15 + cS2.g * 0.72, 0.0, 1.4);
        cBubRim  = clamp(cS1.b * 0.95 + cS2.b * 0.58, 0.0, 1.1);
      #elif MATERIAL_STYLE == 3
        cSubCrackle = texture2D(uMatDetailMap, contUv - localVxz * 0.026).g;
      #elif MATERIAL_STYLE == 7
        cJadeShallow = texture2D(uMatDetailMap, contUv * 1.05 - localVxz * 0.048).g - 0.5;
        cJadeDeep    = texture2D(uMatDetailMap, contUv * 1.35 - localVxz * 0.115 + vec2(0.23, 0.41)).b - 0.5;
      #endif
    }

    if (tileRandFade > 0.002) {
      vec2 tileUv = contUv + vec2(h1, h2) * 0.63;
      bool swapped = (uMatDetailParams.w < 0.5 && hRot > 0.5);
      if (swapped) {
        tileUv = tileUv.yx;
      }
      vec3 tileCenter = texture2D(uMatDetailMap, tileUv).rgb;
      float tileH = tileCenter.r - 0.5;
      vec2 tileGrad = vec2(
        sampleMacroDetail(tileUv + vec2(ts, 0.0)) - tileH,
        sampleMacroDetail(tileUv + vec2(0.0, ts)) - tileH
      ) * 2.0;
      if (swapped) {
        tileGrad = tileGrad.yx;
      }

      if (tileRandFade >= 0.998) {
        rawCenter = tileCenter;
        rawGrad = tileGrad;
        #if MATERIAL_STYLE == 1
          vec3 tS1 = texture2D(uMatDetailMap, tileUv * 1.45 - localVxz * 0.095).rgb;
          vec3 tS2 = texture2D(uMatDetailMap, tileUv.yx * 2.25 - localVxz * 0.175 + vec2(0.37, 0.21)).rgb;
          cBubSpec = clamp(tS1.g * 1.15 + tS2.g * 0.72, 0.0, 1.4);
          cBubRim  = clamp(tS1.b * 0.95 + tS2.b * 0.58, 0.0, 1.1);
        #elif MATERIAL_STYLE == 3
          cSubCrackle = texture2D(uMatDetailMap, tileUv - localVxz * 0.026).g;
        #elif MATERIAL_STYLE == 7
          cJadeShallow = texture2D(uMatDetailMap, tileUv * 1.05 - localVxz * 0.048).g - 0.5;
          cJadeDeep    = texture2D(uMatDetailMap, tileUv * 1.35 - localVxz * 0.115 + vec2(0.23, 0.41)).b - 0.5;
        #endif
      } else {
        rawCenter = mix(rawCenter, tileCenter, tileRandFade);
        rawGrad = mix(rawGrad, tileGrad, tileRandFade);
        #if MATERIAL_STYLE == 1
          vec3 tS1 = texture2D(uMatDetailMap, tileUv * 1.45 - localVxz * 0.095).rgb;
          vec3 tS2 = texture2D(uMatDetailMap, tileUv.yx * 2.25 - localVxz * 0.175 + vec2(0.37, 0.21)).rgb;
          cBubSpec = mix(cBubSpec, clamp(tS1.g * 1.15 + tS2.g * 0.72, 0.0, 1.4), tileRandFade);
          cBubRim  = mix(cBubRim,  clamp(tS1.b * 0.95 + tS2.b * 0.58, 0.0, 1.1), tileRandFade);
        #elif MATERIAL_STYLE == 3
          cSubCrackle = mix(cSubCrackle, texture2D(uMatDetailMap, tileUv - localVxz * 0.026).g, tileRandFade);
        #elif MATERIAL_STYLE == 7
          cJadeShallow = mix(cJadeShallow, texture2D(uMatDetailMap, tileUv * 1.05 - localVxz * 0.048).g - 0.5, tileRandFade);
          cJadeDeep    = mix(cJadeDeep,    texture2D(uMatDetailMap, tileUv * 1.35 - localVxz * 0.115 + vec2(0.23, 0.41)).b - 0.5, tileRandFade);
        #endif
      }
    }

    macroH = rawCenter.r - 0.5;
    macroG = rawCenter.g;
    macroB = rawCenter.b;
    macroGrad = rawGrad * uMatDetailParams.y * reliefFade;

    #if MATERIAL_STYLE == 1
      float bubbleFade = mix(1.0, 0.14, densityFactor);
      bubSpec = cBubSpec * bubbleFade;
      bubRim  = cBubRim  * bubbleFade;
    #elif MATERIAL_STYLE == 3
      submergedCrackle = cSubCrackle * reliefFade;
    #elif MATERIAL_STYLE == 7
      jadeFlocShallow = cJadeShallow * reliefFade;
      jadeFlocDeep    = cJadeDeep    * reliefFade;
    #endif
  }

  GridSurface surf;
  if (isBefore) {
    surf = evalGridSurface(uv, uGridBefore, uBevelBefore, pxUv, macroH);
  } else if (isAfter) {
    surf = evalGridSurface(uv, uGridAfter, uBevelAfter, pxUv, macroH);
  } else {
    GridSurface s0 = evalGridSurface(uv, uGridBefore, uBevelBefore, pxUv, macroH);
    GridSurface s1 = evalGridSurface(uv, uGridAfter, uBevelAfter, pxUv, macroH);
    surf = mixGridSurface(s0, s1, splitT);
  }

  float hBase = surf.hBase;
  vec2 dH = surf.gradH;
  vec2 dHSpec = surf.gradSpec;
  float seamCov = surf.seamCov;
  float aoCov = surf.aoCov;
  float bevelSpecMask = surf.specMask;
  float specRough = surf.specRough;
  float isOuterBorder = surf.isOuterBorder;

  #if MATERIAL_STYLE == 2 || MATERIAL_STYLE == 4 || MATERIAL_STYLE == 5 || MATERIAL_STYLE == 6
    if (uHasMatDetailMap < 0.5 && reliefFade > 0.001) {
      float fbMask = smoothstep(0.05, 0.35, hBase);
      if (fbMask > 0.001) {
        float eps = clamp(max(pxSize * 0.45, minDim * 0.014), 0.00025, 0.0025);
        float r0 = fallbackMicroRelief(uv, reliefFade);
        float rR = fallbackMicroRelief(uv + vec2(eps, 0.0), reliefFade);
        float rD = fallbackMicroRelief(uv + vec2(0.0, eps), reliefFade);
        vec4 activeBevel = splitT < 0.5 ? uBevelBefore : uBevelAfter;
        float fbSlope = min(activeBevel.x, activeBevel.y) * 0.78 * MAT_SLOPE_MUL;
        float fbNy = 1.0 / (1.0 + (pxSize / max(minDim * 0.28, 1e-5)) * 1.15);
        vec2 fbGrad = vec2(rR - r0, rD - r0) * (fbMask * fbSlope * fbNy / eps);
        dH += fbGrad;
        dHSpec += fbGrad * smoothstep(8.0, 18.0, minCellPx);
      }
    }
  #endif

  float dHx = dH.x;
  float dHz = dH.y;
  float dHxSpec = dHSpec.x;
  float dHzSpec = dHSpec.y;

  // Decoupled cell-normalized meniscus/pillow dome curvature normal (gated by domeFade for zero dense-grid moire):
  // Jelly & Jade stay glass-flat & crystal-clear across the center while curving gracefully at outer shoulders!
  vec2 domeTiltBase = vec2(0.0);
  #if MATERIAL_STYLE == 2
    float crystalEdgeLine = 0.0;
  #endif
  if (domeFade > 0.002) {
    float cellR2 = clamp(dot(centeredCell, centeredCell), 0.0, 2.0);
    #if MATERIAL_STYLE == 1
      float meniscusProfile = 0.14 + 0.86 * pow(clamp(cellR2 * 0.55, 0.0, 1.0), 1.35);
      domeTiltBase = centeredCell * meniscusProfile * DOME_TILT * smoothstep(0.04, 0.30, hBase);
      // Deterministic Q-elastic gelatin cut wobble right after the blade slices each jelly cube (~0.45s damped ripple!)
      if (uPassActive > 0.5 && dtAfterCut > 0.0 && dtAfterCut < 0.48) {
        float wEnv = smoothstep(0.0, 0.022, dtAfterCut) * exp(-dtAfterCut * 6.8) * smoothstep(0.48, 0.34, dtAfterCut);
        float wOsc = sin(dtAfterCut * 29.0 + h1 * 4.5) * wEnv;
        domeTiltBase += vec2(cos(centeredCell.x * 2.5 + h2 * 3.1), sin(centeredCell.y * 2.5 + h1 * 3.1)) * wOsc * 0.12;
      }
    #elif MATERIAL_STYLE == 2
      domeTiltBase = centeredCell * (0.42 + 0.58 * cellR2) * DOME_TILT * smoothstep(0.04, 0.30, hBase);
      // Pre-baked periodic 16-cell Voronoi LUT (replaces 9-tap crystalVoronoi loop + 2 sqrt calls with 1 lookup)
      vec3 vorSample = texture2D(uVoronoiMap, (uv * activeGrid * 1.15 + vec2(h1, h2) * 5.0) * 0.0625).rgb;
      float vorEdgeDist = vorSample.r * 0.16;
      vec2 crystalFacetTilt = (vorSample.gb - 0.5) * 0.26 * smoothstep(0.10, 0.42, hBase);
      crystalEdgeLine = (1.0 - smoothstep(0.0, 0.038, vorEdgeDist)) * smoothstep(0.12, 0.45, hBase) * domeFade;
      domeTiltBase += crystalFacetTilt;
    #elif MATERIAL_STYLE == 7 || MATERIAL_STYLE == 3
      float meniscusProfile = 0.24 + 0.76 * pow(clamp(cellR2 * 0.55, 0.0, 1.0), 1.15);
      domeTiltBase = centeredCell * meniscusProfile * DOME_TILT * smoothstep(0.04, 0.30, hBase);
    #else
      domeTiltBase = centeredCell * (0.42 + 0.58 * cellR2) * DOME_TILT * smoothstep(0.04, 0.30, hBase);
    #endif
  }
  vec2 domeTiltDiff = domeTiltBase * domeFade;
  vec2 domeTiltSpec = domeTiltBase * domeSpecFade;

  // Subtle physical handmade micro-tilt per mosaic block (smoothly damped before dense-grid aliasing)
  vec2 tileTilt = vec2(h1 - 0.5, h2 - 0.5) * TILE_TILT_AMP * mix(1.0, 0.35, densityFactor) * smoothstep(6.5, 14.0, minCellPx);
  float specTileFade = smoothstep(9.0, 18.0, minCellPx);

  float topMask = smoothstep(0.08, 0.56, hBase);
  vec3 nLocal = normalize(vec3(
    -dHx + domeTiltDiff.x - macroGrad.x * topMask - tileTilt.x,
    1.0,
    -dHz + domeTiltDiff.y - macroGrad.y * topMask - tileTilt.y
  ));
  // Transform slab-local normal into world space so studio lighting stays fixed during 90-deg board turns!
  vec3 N = normalize(vec3(
    nLocal.x * cb + nLocal.z * sb,
    nLocal.y,
    -nLocal.x * sb + nLocal.z * cb
  ));

  // Separate specular-band-limited normal prevents nonlinear BRDF/softbox reflections from beating on sub-pixel bevels
  vec3 nSpecLocal = normalize(vec3(
    -dHxSpec + domeTiltSpec.x - macroGrad.x * topMask - tileTilt.x * specTileFade,
    1.0,
    -dHzSpec + domeTiltSpec.y - macroGrad.y * topMask - tileTilt.y * specTileFade
  ));
  vec3 Nspec = normalize(vec3(
    nSpecLocal.x * cb + nSpecLocal.z * sb,
    nSpecLocal.y,
    -nSpecLocal.x * sb + nSpecLocal.z * cb
  ));

  // Crisp analytic box-filtered cell color morph before -> after cut (100% sharp inside tiles, anti-aliased borders!)
  vec3 baseColor;
  if (isBefore) {
    baseColor = srgbToLinear(texture2D(uTexBefore, pixelArtBoxUv(uv, uGridBefore, pxUv)).rgb);
  } else if (isAfter) {
    baseColor = srgbToLinear(texture2D(uTexAfter, pixelArtBoxUv(uv, uGridAfter, pxUv)).rgb);
  } else {
    vec3 colBefore = srgbToLinear(texture2D(uTexBefore, pixelArtBoxUv(uv, uGridBefore, pxUv)).rgb);
    vec3 colAfter = srgbToLinear(texture2D(uTexAfter, pixelArtBoxUv(uv, uGridAfter, pxUv)).rgb);
    baseColor = mix(colBefore, colAfter, smoothstep(0.0, 1.0, splitT));
  }

  vec3 H = normalize(L + V);
  float NdotL = max(dot(N, L), 0.0);
  float NdotH = max(dot(Nspec, H), 0.0);
  float NdotV = max(dot(Nspec, V), 0.0);
  float omNV = 1.0 - NdotV;
  float fresnel = omNV * omNV * omNV;
  // Physical dielectric grazing Fresnel: keeps overhead flat faces unwashed while preserving curved rim highlights
  float dielecF = 0.08 + 0.92 * fresnel;

  // Physically accurate overhead flat-lay studio softbox reflections with tight dense-grid damping:
  // Uses Nspec (free of sub-pixel bevel spikes) without leaking white glare onto flat overhead faces!
  #if MATERIAL_STYLE == 0 || MATERIAL_STYLE == 1 || MATERIAL_STYLE == 2 || MATERIAL_STYLE == 3 || MATERIAL_STYLE == 6 || MATERIAL_STYLE == 7
    vec3 R = reflect(-V, Nspec);
    float sbWiden = specRough * 0.06;
    float sbEnergy = mix(1.0, 0.06, specRough);
    vec3 keyBoxDir = normalize(vec3(-0.54, 0.64, -0.54));
    vec3 rimBoxDir = normalize(vec3(0.55, 0.56, 0.58));
    float winKey = smoothstep(0.87 - sbWiden, 0.96 + sbWiden * 0.35, dot(R, keyBoxDir)) * sbEnergy;
    float winKeySoft = smoothstep(0.83 - sbWiden, 0.955 + sbWiden * 0.35, dot(R, keyBoxDir)) * sbEnergy;
    float winRim = smoothstep(0.89 - sbWiden, 0.985 + sbWiden * 0.30, dot(R, rimBoxDir)) * (0.42 * sbEnergy);
  #endif

  // Keep studio lighting vignette anchored in world space during 90-deg board turns, tapering cleanly on dense pixel art
  vec2 worldGradUv = clamp(vWorldPos.xz / 4.0 + 0.5, 0.0, 1.0);
  float gradAmp = mix(0.070, 0.028, densityFactor);
  float studioGrad = 1.0 + gradAmp * (0.5 - (worldGradUv.x + worldGradUv.y) * 0.5);
  float knifeShadow = computeKnifeShadow(vWorldPos);
  float cutFlash = sin(clamp(splitT, 0.0, 1.0) * 3.14159) * clamp(aoCov * 1.15, 0.0, 1.0) * uPassActive;
  float albedoGain = uMatDetailParams.z * reliefFade;

  // Self-tinted inter-reflection seam shading driven by exact analytical pre-filtered seamCov
  float outerSoftEdge = (1.0 - smoothstep(0.0, 0.34, hBase)) * isOuterBorder * 0.08;
  #if MATERIAL_STYLE == 1
    // Jelly cut seams stay translucent & self-luminous, never dark opaque charcoal borders!
    vec3 seamSelfBounce = mix(
      vec3(0.70),
      clamp(pow(max(baseColor, vec3(0.008)), vec3(0.58)) * 0.98, vec3(0.50), vec3(0.96)),
      0.84
    );
    float seamDepthGain = mix(0.44, 0.16, densityFactor);
  #elif MATERIAL_STYLE == 2
    // Rock candy cut seams read frosted white-crystalline rather than dark trenches
    vec3 seamSelfBounce = mix(vec3(0.76, 0.79, 0.84), clamp(baseColor * 0.72 + vec3(0.26), vec3(0.54), vec3(0.95)), 0.55);
    float seamDepthGain = mix(0.50, 0.20, densityFactor);
  #elif MATERIAL_STYLE == 7
    // Warm jade seams glow softly translucent
    vec3 seamSelfBounce = mix(
      vec3(0.64),
      clamp(pow(max(baseColor, vec3(0.008)), vec3(0.62)) * 0.92, vec3(0.44), vec3(0.93)),
      0.80
    );
    float seamDepthGain = mix(0.54, 0.22, densityFactor);
  #else
    vec3 seamSelfBounce = mix(
      vec3(0.50),
      clamp(pow(max(baseColor, vec3(0.008)), vec3(0.64)) * 0.82, vec3(0.30), vec3(0.88)),
      0.74
    );
    float seamDepthGain = mix(0.70, 0.26, densityFactor);
  #endif
  vec3 seamVis = mix(vec3(1.0), seamSelfBounce, seamCov * seamDepthGain) * (1.0 - outerSoftEdge);

  vec3 finalLinear;

  #if MATERIAL_STYLE == 0
    // 0. Classic Tempered Belgian Chocolate (deep unwashed cacao body + G-channel temper satin + crisp bevel cocoa dust)
    float temperSwirl = (uHasMatDetailMap > 0.5 ? (macroG - 0.5) : macroH) * reliefFade;
    float poreMicro = (uHasMatDetailMap > 0.5 ? (macroB - 0.5) : 0.0) * reliefFade;
    vec3 chocBase = baseColor * (1.0 + clamp(macroH * albedoGain * 1.9 + poreMicro * 0.08, -0.09, 0.09));
    float roughMod = clamp(temperSwirl * 2.2, -0.45, 0.45);
    float wrapDiff = clamp((dot(N, L) + 0.22) / 1.22, 0.0, 1.0);
    float ao = 1.0 - mix(0.28, 0.10, densityFactor) * aoCov;
    float spec = aaSpec(NdotH, 115.0 + roughMod * 36.0, specRough) * (0.44 + roughMod * 0.16)
               + aaSpec(NdotH, 32.0, specRough) * 0.08 * dielecF;
    float envSheen = (winKeySoft * 0.26 + winRim * 0.18) * (0.14 + 0.86 * fresnel) * (1.0 + roughMod * 0.35);
    // Linearize quadratic seam*(1-seam) on dense grids to prevent frequency-doubling harmonics
    float cutDust = mix(seamCov * 0.28, seamCov * (1.0 - seamCov), smoothstep(4.5, 9.5, minCellPx)) * 0.32 * reliefFade;
    vec3 ambient = chocBase * vec3(0.275, 0.270, 0.265) * ao;
    vec3 direct = chocBase * vec3(1.0, 0.99, 0.975) * (0.21 + 0.72 * wrapDiff) * ao;
    vec3 specular = vec3(1.0, 0.96, 0.91) * (spec + envSheen) * bevelSpecMask;
    finalLinear = (ambient + (direct + specular + (chocBase * 0.85 + vec3(0.025, 0.018, 0.012)) * cutDust) * knifeShadow) * studioGrad;
  #elif MATERIAL_STYLE == 1
    // 1. Translucent Crystal Fruit Jelly (true-to-source color + crisp curved wet meniscus rim
    //    + Beer-Lambert jewel depth on coarse cubes + internal refracted caustic + 3D spherical bubbles!)
    float lumaB = dot(baseColor, vec3(0.299, 0.587, 0.114));
    float maxC = max(baseColor.r, max(baseColor.g, baseColor.b));
    float minC = min(baseColor.r, min(baseColor.g, baseColor.b));
    float chroma = maxC - minC;
    vec3 jewelCol = safeVibrance(baseColor, mix(1.14, 1.03, densityFactor), 1.0);

    // Directional internal optical refraction smoothly converges to 0 on dense grids (zero sawtooth moire or tint shift!)
    float entrySide = smoothstep(0.15, 0.95, dot(centeredCell, localLxz)) * smoothstep(0.14, 0.90, hBase) * domeFade;
    float internalCaustic = 0.0;
    if (domeFade > 0.002) {
      float oppositeSide = smoothstep(0.18, 0.94, dot(centeredCell, -localLxz));
      float cellRad = length(centeredCell);
      float tightRimBand = smoothstep(0.42, 0.88, cellRad) * smoothstep(1.16, 0.86, cellRad);
      // Keep white/pale neutral tiles crystal-clear without blowing out to chalky white!
      float causticLumaGuard = mix(1.0, 0.38, smoothstep(0.32, 0.72, lumaB)) * mix(0.68, 1.15, smoothstep(0.02, 0.22, chroma));
      internalCaustic = oppositeSide * (0.28 + 0.95 * tightRimBand) * smoothstep(0.04, 0.26, hBase) * domeFade * causticLumaGuard;
    }
    float edgeTrans = aoCov * 0.46 * mix(1.0, 0.36, densityFactor) * mix(1.0, 0.45, smoothstep(0.35, 0.75, lumaB));

    // Beer-Lambert optical absorption on thick cubes; converges cleanly to faithful color on dense pixel art
    vec3 absorbedCore = mix(pow(max(jewelCol, vec3(0.002)), vec3(1.12)) * 0.88, jewelCol, 1.0 - entrySide * 0.30);
    absorbedCore *= (1.0 - bubRim * 0.52 * topMask);
    vec3 causticTint = mix(pow(max(jewelCol, vec3(0.008)), vec3(0.68)) * 1.42, vec3(1.0, 0.98, 0.95), 0.14);
    vec3 subGlow = jewelCol * 0.14;

    float ao = 1.0 - mix(0.14, 0.06, densityFactor) * aoCov;
    float wrapGel = clamp((dot(N, L) + 0.20) / 1.20, 0.0, 1.0);
    // Razor-crisp narrow wet window reflection on curved coarse shoulders, clean deep blacks on dense flat faces!
    float sharpWinKey = smoothstep(0.895 - sbWiden, 0.968 + sbWiden * 0.30, dot(R, keyBoxDir)) * sbEnergy;
    float wetSpec = aaSpec(NdotH, 220.0, specRough) * 1.45 + aaSpec(NdotH, 68.0, specRough) * 0.12 * dielecF;
    float windowRefl = (sharpWinKey * 0.95 + winRim * 0.48) * (0.20 + 0.80 * fresnel);

    vec3 ambient = absorbedCore * 0.29 * ao + jewelCol * edgeTrans * 0.18;
    vec3 direct = absorbedCore * (0.20 + 0.71 * wrapGel) * ao
                + causticTint * internalCaustic * 0.50
                + subGlow * (internalCaustic * 0.42 + edgeTrans * 0.18);
    vec3 specular = vec3(1.0, 0.995, 0.99) * (wetSpec + windowRefl + fresnel * 0.22) * bevelSpecMask
                  + mix(causticTint * 0.35, vec3(1.0, 0.99, 0.97), 0.85) * bubSpec * 0.74 * topMask;
    finalLinear = (ambient + (direct + specular) * knifeShadow) * studioGrad;
  #elif MATERIAL_STYLE == 2
    // 2. Crystalline Rock Candy (photographic interlocking crystal facets + frosty chipped sugar bevels + crisp planar flashes!)
    float ao = 1.0 - mix(0.18, 0.08, densityFactor) * aoCov;
    float fractureFrost = (uHasMatDetailMap > 0.5 ? smoothstep(0.28, 0.85, macroG) * 0.36 : 0.0) * reliefFade;
    float facetSheen = (uHasMatDetailMap > 0.5 ? macroB : 0.35) * reliefFade;
    // Signature chipped frosty white sugar edge along cut bevels (tapered on dense grids for color accuracy)
    float chippedEdge = aoCov * (0.52 + 0.48 * macroG) * mix(1.0, 0.28, densityFactor);
    float subtleCleavage = crystalEdgeLine * (0.14 + 0.18 * macroG);
    float totalFrost = clamp(chippedEdge * 0.48 + fractureFrost * 0.28 + subtleCleavage + fresnel * 0.14, 0.0, 0.56);

    vec3 icyCore = baseColor * (0.95 + clamp(macroH * albedoGain * 2.2, -0.14, 0.16));
    vec3 frostCol = mix(icyCore, mix(baseColor, vec3(0.96, 0.98, 1.0), 0.52), totalFrost);
    float wrapDiff = clamp((dot(N, L) + 0.30) / 1.30, 0.0, 1.0);

    // Broad photographic crystal facet flashes catching studio light cleanly
    float planarFlash = (winKey * 0.68 + aaSpec(NdotH, 110.0, specRough) * 0.88) * (0.35 + 0.85 * facetSheen) * bevelSpecMask;
    float fineGlint = smoothstep(0.70, 0.96, macroB) * aaSpec(NdotH, 42.0, specRough) * 0.42 * bevelSpecMask * reliefFade;

    vec3 ambient = frostCol * 0.29 * ao;
    vec3 direct = frostCol * (0.21 + 0.70 * wrapDiff) * ao;
    vec3 specular = vec3(0.98, 0.99, 1.0) * (planarFlash + fineGlint + winRim * 0.20 * bevelSpecMask);
    finalLinear = (ambient + (direct + specular) * knifeShadow) * studioGrad;
  #elif MATERIAL_STYLE == 3
    // 3. Kiln-Fired Song Celadon Glazed Porcelain (two-layer liquid clearcoat OVER parallax submerged ice-crackle!)
    float ao = 1.0 - mix(0.22, 0.10, densityFactor) * aoCov;
    float kilnTone = (uHasMatDetailMap > 0.5 ? (macroB - 0.5) * 0.20 : 0.0) * reliefFade;
    // Kiln glaze thinning/pooling warm ceramic rim right at rounded tile shoulder (tapered on dense grids)
    float glazeRim = aoCov * smoothstep(0.02, 0.24, hBase) * (1.0 - isOuterBorder * 0.4) * mix(1.0, 0.35, densityFactor);
    vec3 glazeBody = mix(baseColor, baseColor * vec3(0.90, 0.83, 0.76), glazeRim * 0.30);
    // Submerged crisp Ge-ware crackle sits cleanly beneath glossy clearcoat (does NOT break top specular!)
    glazeBody *= (1.0 - submergedCrackle * 0.28 + clamp(kilnTone, -0.07, 0.07));
    // Thick glassy mirror clearcoat reflects unbroken studio window highlight across domed glaze meniscus!
    float clearcoat = aaSpec(NdotH, 200.0, specRough) * 1.25 + (winKey * 0.92 + winRim * 0.44) * (0.20 + 0.80 * fresnel) + fresnel * 0.24;
    vec3 ambient = glazeBody * 0.28 * ao;
    vec3 direct = glazeBody * (0.22 + 0.72 * NdotL) * ao;
    vec3 specular = vec3(1.0, 0.99, 0.97) * clearcoat * bevelSpecMask;
    finalLinear = (ambient + (direct + specular) * knifeShadow) * studioGrad;
  #elif MATERIAL_STYLE == 4
    // 4. Velvet Polymer Clay (organic hand-pressed undulations + pillowed knife-cut shoulder + warm waxy velvet matte)
    float ao = 1.0 - mix(0.20, 0.10, densityFactor) * aoCov;
    float thumbTone = (uHasMatDetailMap > 0.5 ? (macroG - 0.5) * 0.14 : 0.0) * reliefFade;
    float wrapDiff = clamp((dot(N, L) + 0.46) / 1.46, 0.0, 1.0);
    float velvet = pow(omNV, 2.3) * 0.12;
    float waxRim = aoCov * 0.11 * mix(1.0, 0.35, densityFactor);
    float softSpec = aaSpec(NdotH, 42.0, specRough) * 0.04 * NdotL;
    vec3 matteCol = baseColor * (1.0 + clamp(macroH * albedoGain * 1.8 + thumbTone, -0.10, 0.10));
    vec3 ambient = matteCol * 0.31 * ao;
    vec3 direct = matteCol * (0.21 + 0.66 * wrapDiff) * ao;
    vec3 sheen = (matteCol * 0.82 + vec3(0.035)) * (velvet + waxRim + softSpec) * bevelSpecMask;
    finalLinear = (ambient + (direct + sheen) * knifeShadow) * studioGrad;
  #elif MATERIAL_STYLE == 5
    // 5. Compacted Kinetic Sand (self-tinted matte silica granules + micro-shadowing, NO harsh white glitter dots!)
    float ao = 1.0 - mix(0.24, 0.10, densityFactor) * aoCov;
    float sandGrain = uHasMatDetailMap > 0.5 ? (macroG - 0.5) : (hash21(floor(uv * 320.0)) - 0.5);
    vec3 sandCol = baseColor * (1.0 + clamp(sandGrain * albedoGain * 2.4, -0.18, 0.18));
    float wrapDiff = clamp((dot(N, L) + 0.34) / 1.34, 0.0, 1.0);
    // Subtle, sand-tinted ultra-fine quartz glint -> deep black sand stays matte velvety!
    float quartzMask = uHasMatDetailMap > 0.5 ? macroB : smoothstep(0.96, 0.998, hash21(floor(uv * 340.0)));
    float subtleSpark = quartzMask * (0.35 + 0.65 * NdotL) * 0.22 * reliefFade;
    vec3 sparkTint = mix(sandCol * 1.40 + vec3(0.02), vec3(1.0, 0.96, 0.90), 0.28);
    vec3 ambient = sandCol * 0.30 * ao;
    vec3 direct = sandCol * (0.21 + 0.68 * wrapDiff) * ao;
    vec3 specular = sparkTint * (subtleSpark + aaSpec(NdotH, 48.0, specRough) * 0.04 * NdotL) * bevelSpecMask;
    finalLinear = (ambient + (direct + specular) * knifeShadow) * studioGrad;
  #elif MATERIAL_STYLE == 6
    // 6. CNC Anodized Candy Metal (luminous brushed aluminum + crisp horizontal hairlines + vertical anisotropic reflection + sharp chamfers!)
    float ao = 1.0 - mix(0.22, 0.10, densityFactor) * aoCov;
    float hairline = (uHasMatDetailMap > 0.5 ? (macroG - 0.5) : macroH) * reliefFade;
    float sheenBandVar = (uHasMatDetailMap > 0.5 ? (macroB - 0.5) : 0.0) * reliefFade;
    vec3 F0 = mix(vec3(0.05), pow(max(baseColor, vec3(0.002)), vec3(0.92)) * 1.18, 0.94) * (1.0 + clamp(hairline * 0.62, -0.20, 0.22));

    // Ward/GGX-style anisotropic reflection stretched perpendicular (local Z) to horizontal (local X) CNC brush streaks!
    vec2 localHxz = vec2(H.x * cb - H.z * sb, H.x * sb + H.z * cb);
    vec2 anisoH = vec2(localHxz.x * 1.05, localHxz.y * 2.85);
    float anisoSpec = exp(-dot(anisoH, anisoH) * 6.8) * (0.82 + hairline * 0.52) * (0.55 + 0.45 * NdotL);
    // Luminous studio brushed-metal reflection gradient with clean contrast across each machined block
    float metalBand = smoothstep(-0.48 - sbWiden, 0.62 + sbWiden, dot(R.xz, -L.xz) * 1.15 + centeredCell.x * 0.28 * domeFade - centeredCell.y * 0.18 * domeFade + sheenBandVar * 0.32);
    float chamferGlint = (winKeySoft * 0.95 + winRim * 0.46) * (0.25 + 0.75 * aoCov);

    vec3 metalSpec = F0 * (
      anisoSpec * 0.72
      + aaSpec(NdotH, 92.0, specRough) * 0.88
      + (0.36 + 0.68 * metalBand) * (0.45 + 0.55 * fresnel)
      + chamferGlint
    );
    vec3 ambient = baseColor * 0.30 * ao;
    vec3 direct = baseColor * 0.30 * (0.32 + 0.68 * NdotL) * ao;
    finalLinear = (ambient + (direct + metalSpec * bevelSpecMask) * knifeShadow) * studioGrad;
  #else
    // 7. Translucent Warm Hetian Nephrite Jade (100% glass-smooth oil-polished exterior + self-tinted dreamy cotton flocs + waxy luster!)
    float cottonCloud = clamp(jadeFlocShallow * 0.66 + jadeFlocDeep * 0.50, -0.26, 0.32);
    float cottonLift = smoothstep(0.05, 0.30, cottonCloud);
    vec3 jadeBase = baseColor * (1.0 + cottonCloud * 0.22);
    // Self-tinted luminous cotton flocs preserve deep ink-jade elegance while making pale mutton-fat jade glow creamier!
    vec3 flocTint = mix(baseColor * 1.42 + vec3(0.024, 0.028, 0.024) * reliefFade, vec3(0.96, 0.98, 0.95), 0.22);
    jadeBase = mix(jadeBase, flocTint, cottonLift * 0.30);
    float wrapDiff = clamp((dot(N, L) + 0.40) / 1.40, 0.0, 1.0);
    float ao = 1.0 - mix(0.16, 0.08, densityFactor) * aoCov;
    // Luminous buttery subsurface scattering along rounded hand-polished shoulders!
    float sssJade = (pow(omNV, 2.2) * 0.20 + aoCov * 0.24 * mix(1.0, 0.40, densityFactor)) * (0.58 + 0.42 * wrapDiff);
    vec3 sssTint = pow(max(jadeBase, vec3(0.004)), vec3(0.88)) * vec3(1.01, 1.025, 1.00);
    // Dual-lobe mutton-fat oily/waxy luster (Fresnel-gated broad sheen + crisp curved window softbox polish!)
    float waxyBroad = aaSpec(NdotH, 64.0, specRough) * 0.24 * dielecF;
    float oilPolish = aaSpec(NdotH, 155.0, specRough) * 0.68;
    float softWindow = (winKey * 0.44 + winRim * 0.24) * (0.20 + 0.80 * fresnel);
    vec3 ambient = jadeBase * 0.29 * ao + sssTint * sssJade * 0.18;
    vec3 direct = jadeBase * (0.20 + 0.68 * wrapDiff) * ao + sssTint * sssJade * 0.12;
    vec3 specular = vec3(0.99, 1.0, 0.98) * (waxyBroad + oilPolish + softWindow + fresnel * 0.16) * bevelSpecMask;
    finalLinear = (ambient + (direct + specular) * knifeShadow) * studioGrad;
  #endif

  // Apply unified kiss-tight self-tinted seam visibility (zero black bar on seams or outer perimeter!)
  finalLinear *= seamVis;

  // Fresh cut-seam highlight pulse as the blade divides each tile
  finalLinear += mix(baseColor, vec3(1.0, 0.97, 0.92), 0.55) * cutFlash * 0.24 * knifeShadow;

  gl_FragColor = vec4(applyDirectPresent(finalLinear), 1.0);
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

${DIRECT_PRESENT_GLSL}
${KNIFE_SHADOW_GLSL}

vec3 srgbToLinear(vec3 c) {
  vec3 clamped = max(c, vec3(0.0));
  vec3 low = clamped / 12.92;
  vec3 high = pow((clamped + vec3(0.055)) / 1.055, vec3(2.4));
  return mix(high, low, step(clamped, vec3(0.04045)));
}

#if MATERIAL_STYLE == 5
float hash21(vec2 p) {
  p = fract(p * vec2(234.34, 435.345));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}
#endif

float sidePulseInt2(float x, float w) {
  float n = floor(x);
  float r = x - n;
  float m = min(r, w);
  return 0.5 * w * n * (n + 1.0 - w) + n * w * r + 0.5 * m * m + w * max(r - w, 0.0);
}

float sideSinglePulseInt2(float x, float w) {
  float m = clamp(x, 0.0, w);
  return 0.5 * m * m + w * max(x - w, 0.0);
}

float pixelArtBox1D(float coord, float count, float px) {
  float texel = coord * count;
  float fwTex = max(px * count, 1e-4);
  float nearestEdge = floor(texel + 0.5);
  float aaFrac = clamp((texel - nearestEdge) / fwTex + 0.5, 0.0, 1.0) - 0.5;
  return clamp((nearestEdge + aaFrac) / count, 0.0, 1.0);
}

float sideTentInterior1D(float uGrid, float count, float wGrid, float p) {
  float x0 = fract(uGrid + 0.5 * wGrid);
  float invP2 = 1.0 / max(p * p, 1e-8);
  float cov = clamp(
    (sidePulseInt2(x0 + p, wGrid) - 2.0 * sidePulseInt2(x0, wGrid) + sidePulseInt2(x0 - p, wGrid)) * invP2,
    0.0,
    1.0
  );
  float margin = p + 0.5 * wGrid;
  if (uGrid < margin) {
    float sx = uGrid + 0.5 * wGrid;
    cov -= clamp((sideSinglePulseInt2(sx + p, wGrid) - 2.0 * sideSinglePulseInt2(sx, wGrid) + sideSinglePulseInt2(sx - p, wGrid)) * invP2, 0.0, 1.0);
    if (uGrid + 1.0 < margin) {
      float sx1 = (uGrid + 1.0) + 0.5 * wGrid;
      cov -= clamp((sideSinglePulseInt2(sx1 + p, wGrid) - 2.0 * sideSinglePulseInt2(sx1, wGrid) + sideSinglePulseInt2(sx1 - p, wGrid)) * invP2, 0.0, 1.0);
    }
  }
  if (uGrid > count - margin) {
    float sx = (uGrid - count) + 0.5 * wGrid;
    cov -= clamp((sideSinglePulseInt2(sx + p, wGrid) - 2.0 * sideSinglePulseInt2(sx, wGrid) + sideSinglePulseInt2(sx - p, wGrid)) * invP2, 0.0, 1.0);
    if (uGrid - count - 1.0 > -margin) {
      float sx1 = (uGrid - count - 1.0) + 0.5 * wGrid;
      cov -= clamp((sideSinglePulseInt2(sx1 + p, wGrid) - 2.0 * sideSinglePulseInt2(sx1, wGrid) + sideSinglePulseInt2(sx1 - p, wGrid)) * invP2, 0.0, 1.0);
    }
  }
  return clamp(cov, 0.0, 1.0);
}

float groove1D(float coord, float count, float px) {
  if (count < 1.5) return 1.0;
  float cell = 1.0 / count;
  float gapW = min(cell * 0.045, 0.0024 * pow(cell, 0.25));
  float wGrid = clamp(gapW * count, 0.0, 0.95);
  float pxGrid = max(px * count, 1e-4);
  float cellPx = 1.0 / pxGrid;
  float p = pxGrid * 1.35;
  float h = pxGrid * 0.50;
  float uGrid = coord * count;
  float cov = 0.25 * sideTentInterior1D(uGrid - h, count, wGrid, p)
            + 0.50 * sideTentInterior1D(uGrid,     count, wGrid, p)
            + 0.25 * sideTentInterior1D(uGrid + h, count, wGrid, p);
  float interiorEnv = smoothstep(0.0, pxGrid * 1.6, uGrid) * smoothstep(0.0, pxGrid * 1.6, count - uGrid);
  float acKeep = smoothstep(1.9, 3.6, cellPx);
  return 1.0 - mix(wGrid * interiorEnv, cov, acKeep);
}

void main() {
  // Compute rotation-invariant local slab coordinates from wall vUv.x so 90-deg board turns stay 100% locked!
  float alongCoord;
  float countBefore;
  float countAfter;
  bool cutHitsThisSide;
  bool isHorizontalWall;
  float fixedUvCoord;

  if (uSideType < 0.5) {
    alongCoord = clamp(vUv.x, 0.0001, 0.9999);
    isHorizontalWall = true;
    fixedUvCoord = 1.0;
    countBefore = uGridBefore.x;
    countAfter = uGridAfter.x;
    cutHitsThisSide = (uAxis < 0.5);
  } else if (uSideType < 1.5) {
    alongCoord = clamp(1.0 - vUv.x, 0.0001, 0.9999);
    isHorizontalWall = false;
    fixedUvCoord = 1.0;
    countBefore = uGridBefore.y;
    countAfter = uGridAfter.y;
    cutHitsThisSide = (uAxis >= 0.5);
  } else if (uSideType < 2.5) {
    alongCoord = clamp(1.0 - vUv.x, 0.0001, 0.9999);
    isHorizontalWall = true;
    fixedUvCoord = 0.0;
    countBefore = uGridBefore.x;
    countAfter = uGridAfter.x;
    cutHitsThisSide = (uAxis < 0.5);
  } else {
    alongCoord = clamp(vUv.x, 0.0001, 0.9999);
    isHorizontalWall = false;
    fixedUvCoord = 0.0;
    countBefore = uGridBefore.y;
    countAfter = uGridAfter.y;
    cutHitsThisSide = (uAxis >= 0.5);
  }

  // Uniform-control-flow L2 screen derivative along wall length
  float px = max(length(vec2(dFdx(alongCoord), dFdy(alongCoord))), 1e-5);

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

  float alongBefore = pixelArtBox1D(alongCoord, countBefore, px);
  float alongAfter = pixelArtBox1D(alongCoord, countAfter, px);
  vec2 imgUvBefore = isHorizontalWall ? vec2(alongBefore, fixedUvCoord) : vec2(fixedUvCoord, alongBefore);
  vec2 imgUvAfter = isHorizontalWall ? vec2(alongAfter, fixedUvCoord) : vec2(fixedUvCoord, alongAfter);

  vec3 baseColor;
  if (splitT <= 0.0001) {
    baseColor = srgbToLinear(texture2D(uTexBefore, imgUvBefore).rgb);
  } else if (splitT >= 0.9999) {
    baseColor = srgbToLinear(texture2D(uTexAfter, imgUvAfter).rgb);
  } else {
    vec3 colBefore = srgbToLinear(texture2D(uTexBefore, imgUvBefore).rgb);
    vec3 colAfter = srgbToLinear(texture2D(uTexAfter, imgUvAfter).rgb);
    baseColor = mix(colBefore, colAfter, smoothstep(0.0, 1.0, splitT));
  }

  // Sync photographic multi-channel AI macro texture onto the 4 sliced slab sidewalls
  vec3 wallTex = vec3(0.5);
  if (uHasMatDetailMap > 0.5) {
    wallTex = texture2D(uMatDetailMap, vec2(alongCoord * uMatDetailParams.x * 1.15, vUv.y * 0.45)).rgb;
    float wallDetail = wallTex.r - 0.5;
    baseColor *= (1.0 + clamp(wallDetail * uMatDetailParams.z * 2.2, -0.16, 0.16));
  }

  #if MATERIAL_STYLE == 1
    float lumaS = dot(baseColor, vec3(0.299, 0.587, 0.114));
    float maxS = max(baseColor.r, max(baseColor.g, baseColor.b));
    float minS = min(baseColor.r, min(baseColor.g, baseColor.b));
    float safeSatS = lumaS > minS + 1e-4 ? min(1.08, 1.0 + (0.25 * minS) / (lumaS - minS)) : 1.0;
    float satWeightS = smoothstep(0.02, 0.18, maxS - minS);
    baseColor = max(vec3(0.0), mix(vec3(lumaS), baseColor, mix(1.0, safeSatS, satWeightS)));
  #elif MATERIAL_STYLE == 2
    baseColor = mix(baseColor, vec3(0.95, 0.98, 1.0), 0.22 + wallTex.g * 0.20 + smoothstep(0.76, 1.0, vUv.y) * 0.24);
  #elif MATERIAL_STYLE == 3
    baseColor *= (1.0 - wallTex.g * 0.20);
  #elif MATERIAL_STYLE == 5
    float sandWall = uHasMatDetailMap > 0.5 ? (wallTex.g - 0.5) * 0.34 : (hash21(floor(vec2(alongCoord * 280.0, vUv.y * 28.0))) - 0.5) * 0.28;
    baseColor *= (1.0 + sandWall);
  #elif MATERIAL_STYLE == 7
    baseColor = mix(baseColor, mix(baseColor, vec3(0.95, 0.98, 0.94), 0.36), smoothstep(0.52, 0.85, wallTex.g) * 0.35);
  #endif

  float groove;
  if (!cutHitsThisSide || splitT <= 0.0001) {
    groove = groove1D(alongCoord, countBefore, px);
  } else if (splitT >= 0.9999) {
    groove = groove1D(alongCoord, countAfter, px);
  } else {
    groove = mix(groove1D(alongCoord, countBefore, px), groove1D(alongCoord, countAfter, px), splitT);
  }

  float heightGrad = mix(0.48, 0.86, smoothstep(0.0, 1.0, vUv.y));
  float topRimBevel = smoothstep(1.0, 0.82, vUv.y);
  vec3 N = normalize(vWorldNormal);
  vec3 L = normalize(uLightDir);
  vec3 V = normalize(cameraPosition - vWorldPos);
  float NdotL = max(dot(N, L), 0.0);
  float sideLight = (0.36 + 0.52 * NdotL) * heightGrad * (0.86 + 0.14 * topRimBevel);

  #if MATERIAL_STYLE == 1
    // Translucent jelly sidewall: subtle refracted bottom caustic glow + glossy wet top lip + internal bubbles!
    float bottomCaustic = smoothstep(0.68, 0.06, vUv.y) * 0.38;
    float topWetLip = smoothstep(0.78, 1.0, vUv.y) * 0.22;
    float sideSpec = pow(max(dot(N, normalize(L + V)), 0.0), 110.0) * 0.64 + topWetLip * 0.18 + wallTex.g * 0.32;
    vec3 specTint = vec3(1.0, 0.99, 0.98);
    sideLight = (0.50 + 0.44 * NdotL + bottomCaustic) * mix(0.82, 1.0, smoothstep(0.0, 0.9, vUv.y));
  #elif MATERIAL_STYLE == 6
    float sideSpec = pow(max(dot(N, normalize(L + V)), 0.0), 48.0) * 0.54;
    vec3 specTint = mix(vec3(1.0), baseColor, 0.82);
  #elif MATERIAL_STYLE == 3
    float sideSpec = pow(max(dot(N, normalize(L + V)), 0.0), 76.0) * 0.42 + smoothstep(0.82, 1.0, vUv.y) * 0.16;
    vec3 specTint = vec3(1.0, 0.99, 0.96);
  #elif MATERIAL_STYLE == 7
    float sideSpec = pow(max(dot(N, normalize(L + V)), 0.0), 42.0) * 0.22;
    vec3 specTint = vec3(0.98, 1.0, 0.97);
    sideLight = (0.48 + 0.48 * NdotL + smoothstep(0.0, 0.85, vUv.y) * 0.18) * mix(0.66, 0.94, vUv.y);
  #elif MATERIAL_STYLE == 2
    float sideSpec = pow(max(dot(N, normalize(L + V)), 0.0), 42.0) * 0.30 * (0.4 + 0.6 * wallTex.b);
    vec3 specTint = vec3(0.98, 0.99, 1.0);
    sideLight = (0.48 + 0.50 * NdotL) * mix(0.66, 0.96, vUv.y);
  #else
    float sideSpec = 0.0;
    vec3 specTint = vec3(1.0);
  #endif

  float knifeShadow = computeKnifeShadow(vWorldPos);
  #if MATERIAL_STYLE == 1
    float grooveFloor = 0.82;
  #elif MATERIAL_STYLE == 2 || MATERIAL_STYLE == 7
    float grooveFloor = 0.74;
  #else
    float grooveFloor = 0.60;
  #endif
  vec3 grooveTint = mix(mix(vec3(grooveFloor), clamp(baseColor * 0.85 + vec3(0.20), grooveFloor, 0.92), 0.55), vec3(1.0), groove);
  vec3 color = (baseColor * sideLight + specTint * sideSpec)
             * grooveTint
             * (0.45 + 0.55 * knifeShadow);

  gl_FragColor = vec4(applyDirectPresent(color), 1.0);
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
  uTemporalShadow: THREE.IUniform<number>;
  uKnifePosA: THREE.IUniform<THREE.Vector3>;
  uKnifeRotCSA: THREE.IUniform<THREE.Vector2>;
  uKnifePosB: THREE.IUniform<THREE.Vector3>;
  uKnifeRotCSB: THREE.IUniform<THREE.Vector2>;
  uLeftHandPosA: THREE.IUniform<THREE.Vector3>;
  uLeftHandRotCSA: THREE.IUniform<THREE.Vector2>;
  uLeftHandPosB: THREE.IUniform<THREE.Vector3>;
  uLeftHandRotCSB: THREE.IUniform<THREE.Vector2>;
  uMatDetailMap: THREE.IUniform<THREE.Texture>;
  uHasMatDetailMap: THREE.IUniform<number>;
  uMatDetailParams: THREE.IUniform<THREE.Vector4>;
  uVoronoiMap: THREE.IUniform<THREE.Texture>;
  uDirectPresent: THREE.IUniform<number>;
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
    uTemporalShadow: { value: 0 },
    uKnifePosA: { value: new THREE.Vector3(0, 1, 0) },
    uKnifeRotCSA: { value: new THREE.Vector2(1, 0) },
    uKnifePosB: { value: new THREE.Vector3(0, 1, 0) },
    uKnifeRotCSB: { value: new THREE.Vector2(1, 0) },
    uLeftHandPosA: { value: new THREE.Vector3(-4, 0.3, 1) },
    uLeftHandRotCSA: { value: new THREE.Vector2(Math.cos(-0.5), Math.sin(-0.5)) },
    uLeftHandPosB: { value: new THREE.Vector3(-4, 0.3, 1) },
    uLeftHandRotCSB: { value: new THREE.Vector2(Math.cos(-0.5), Math.sin(-0.5)) },
    uMatDetailMap: { value: matDetailPlaceholder },
    uHasMatDetailMap: { value: 0 },
    uMatDetailParams: { value: new THREE.Vector4(1.85, 1.95, 0.24, 0) },
    uVoronoiMap: { value: matDetailPlaceholder },
    uDirectPresent: { value: 0 },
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
