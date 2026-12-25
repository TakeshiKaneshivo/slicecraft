import * as THREE from 'three';
import type { MaterialStyle } from './types';

/**
 * Shared GLSL snippet for analytic soft directional shadow cast by the knife
 * onto any horizontal surface (both slab top and photorealistic tabletop).
 */
export const KNIFE_SHADOW_GLSL = /* glsl */ `
uniform vec3 uLightDir;
uniform vec3 uKnifePos;
uniform float uKnifeRotY;
uniform float uKnifeVisible;
uniform sampler2D uHandShadowMap;
uniform float uUseHandShadow;
uniform vec4 uHandBounds; // (xMin, xMax, zMin, zMax) in knife local space

float computeKnifeShadow(vec3 worldPos) {
  if (uKnifeVisible < 0.01) return 1.0;

  // Ray from surface point toward studio key light; intersect hand/blade height plane
  float bladeMidY = uKnifePos.y + 0.14;
  float dy = bladeMidY - worldPos.y;
  if (dy <= -0.02) return 1.0;

  float tRay = max(0.0, dy) / max(0.2, uLightDir.y);
  vec2 hitXZ = worldPos.xz + uLightDir.xz * tRay;

  vec2 d = hitXZ - uKnifePos.xz;
  float c = cos(uKnifeRotY);
  float s = sin(uKnifeRotY);
  float lx = d.x * c - d.y * s;
  float lz = d.x * s + d.y * c;

  if (uUseHandShadow > 0.5) {
    vec2 uv = vec2(
      (lx - uHandBounds.x) / max(0.001, uHandBounds.y - uHandBounds.x),
      (lz - uHandBounds.z) / max(0.001, uHandBounds.w - uHandBounds.z)
    );
    if (uv.x < -0.04 || uv.x > 1.04 || uv.y < -0.04 || uv.y > 1.04) return 1.0;

    // 5-tap penumbra blur widens physically as hand lifts higher above board
    float sp = 0.004 + 0.014 * clamp(tRay, 0.0, 2.2);
    float s0 = texture2D(uHandShadowMap, clamp(uv, 0.0, 1.0)).r;
    float s1 = texture2D(uHandShadowMap, clamp(uv + vec2(sp, sp * 0.55), 0.0, 1.0)).r;
    float s2 = texture2D(uHandShadowMap, clamp(uv + vec2(-sp, sp * 0.55), 0.0, 1.0)).r;
    float s3 = texture2D(uHandShadowMap, clamp(uv + vec2(sp, -sp * 0.55), 0.0, 1.0)).r;
    float s4 = texture2D(uHandShadowMap, clamp(uv + vec2(-sp, -sp * 0.55), 0.0, 1.0)).r;
    float mask = (s0 * 2.0 + s1 + s2 + s3 + s4) / 6.0;

    float edgeFade = smoothstep(-0.02, 0.02, uv.x) * (1.0 - smoothstep(0.98, 1.02, uv.x))
                   * smoothstep(-0.02, 0.02, uv.y) * (1.0 - smoothstep(0.98, 1.02, uv.y));
    float darkness = mix(0.56, 0.28, clamp(tRay * 0.58, 0.0, 1.0));
    return 1.0 - mask * edgeFade * darkness * uKnifeVisible;
  }

  // Analytic bar fallback while shadow texture loads
  float halfWidth = lz > 1.15 ? 0.085 : mix(0.022, 0.045, smoothstep(-2.6, 1.15, lz));
  float clampedZ = clamp(lz, -2.6, 4.0);
  float distToCenter = length(vec2(max(0.0, abs(lx) - halfWidth), lz - clampedZ));

  float penumbra = 0.024 + 0.145 * tRay;
  float shadowMask = 1.0 - smoothstep(0.0, penumbra, distToCenter);
  float darkness = mix(0.58, 0.34, clamp(tRay * 0.72, 0.0, 1.0));
  return 1.0 - shadowMask * darkness * uKnifeVisible;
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
    desc: '丝滑可可微哑光泽，切面立体温润',
    swatchGradient: 'radial-gradient(circle at 32% 28%, #8b5a3c 0%, #4e2b18 48%, #28130a 100%)',
  },
  {
    id: 'jelly',
    index: 1,
    label: '水晶果冻',
    shortLabel: '果冻',
    desc: '高透 Q 弹果冻折射，光影水润晶莹',
    swatchGradient: 'radial-gradient(circle at 30% 25%, #ffffff 0%, #fda4af 26%, #fb7185 62%, #be123c 100%)',
  },
  {
    id: 'sugar-frost',
    index: 2,
    label: '磨砂冰糖',
    shortLabel: '冰糖',
    desc: '细密晶霜颗粒表层，柔和清透微光',
    swatchGradient: 'radial-gradient(circle at 35% 30%, #ffffff 0%, #e0f2fe 45%, #bae6fd 78%, #7dd3fc 100%)',
  },
  {
    id: 'ceramic',
    index: 3,
    label: '窑变釉瓷',
    shortLabel: '釉瓷',
    desc: '高光瓷釉温润反光，切口清脆利落',
    swatchGradient: 'radial-gradient(circle at 28% 24%, #ffffff 0%, #a5f3fc 28%, #0e7490 70%, #164e63 100%)',
  },
  {
    id: 'clay',
    index: 4,
    label: '软陶黏土',
    shortLabel: '软陶',
    desc: '柔和漫反射哑光质感，治愈手作感',
    swatchGradient: 'radial-gradient(circle at 38% 34%, #fed7aa 0%, #f59e0b 52%, #b45309 100%)',
  },
  {
    id: 'kinetic-sand',
    index: 5,
    label: '太空动力沙',
    shortLabel: '动力沙',
    desc: '细密微粒沙感肌理，解压松软切感',
    swatchGradient:
      'radial-gradient(circle at 30% 30%, rgba(255,255,255,0.35) 0%, transparent 45%), repeating-radial-gradient(circle at 50% 50%, #d6b384 0px, #c49b66 1.5px, #b08550 3px)',
  },
  {
    id: 'metallic-candy',
    index: 6,
    label: '糖果金属',
    shortLabel: '糖果金属',
    desc: '高反光炫彩糖纸光泽，视觉冲击强',
    swatchGradient: 'conic-gradient(from 45deg at 35% 35%, #f472b6, #818cf8, #38bdf8, #34d399, #fbbf24, #f472b6)',
    wide: true,
  },
];

export function getMaterialStyleIndex(style: MaterialStyle): number {
  const found = MATERIAL_PRESETS.find((m) => m.id === style);
  return found ? found.index : 0;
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

uniform sampler2D uTexBefore;
uniform sampler2D uTexAfter;
uniform vec2 uGridBefore;
uniform vec2 uGridAfter;
uniform float uAxis; // 0 = vertical (cols split), 1 = horizontal (rows split)
uniform float uTime;
uniform float uFirstCutTime;
uniform float uCutInterval;
uniform float uSplitDuration;
uniform float uSliceZipDelay;
uniform float uPassActive;
uniform float uMaterialIndex; // 0=chocolate, 1=jelly, 2=sugar-frost, 3=ceramic, 4=clay, 5=kinetic-sand, 6=metallic-candy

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

// Compute material-specific bevel height [0..1] for any grid resolution (1x1 -> 256x256)
float gridBevelHeight(vec2 uv, vec2 grid, float pxSize, float m) {
  vec2 cell = 1.0 / grid;
  float minDim = min(cell.x, cell.y);

  // Per-material bevel & gap geometry parameters
  float bevelScale = (m > 0.5 && m < 1.5) ? 1.44 : // jelly plump cushion
                     (m > 1.5 && m < 2.5) ? 0.78 : // sugar crisp cube
                     (m > 2.5 && m < 3.5) ? 0.90 : // ceramic glazed shoulder
                     (m > 3.5 && m < 4.5) ? 1.20 : // clay plush handmade
                     (m > 4.5 && m < 5.5) ? 0.64 : // kinetic sand sharp 45-deg cut
                     (m > 5.5)            ? 0.74 : // metallic CNC chamfer
                     1.02;                         // classic chocolate

  float gapMul = (m > 4.5 && m < 5.5) ? 0.65 : (m > 0.5 && m < 1.5) ? 0.85 : 1.0;
  float bevelW = min(minDim * 0.30, 0.032 * pow(minDim, 0.44)) * bevelScale;
  float gapW = min(minDim * 0.068, 0.0072 * pow(minDim, 0.36)) * gapMul;

  vec2 cellIdx = floor(uv * grid);
  vec2 localFrac = fract(uv * grid);
  vec2 localUv = (localFrac - 0.5) * cell;

  // Subtle organic hand-molded rim wobble for polymer clay (attenuated at ultra-dense grids)
  if (m > 3.5 && m < 4.5) {
    float wobbleFade = smoothstep(0.008, 0.05, minDim);
    localUv += vec2(sin(uv.y * 46.0 + cellIdx.x), cos(uv.x * 46.0 + cellIdx.y)) * minDim * 0.015 * wobbleFade;
  }

  vec2 halfSize = max(cell * 0.5 - vec2(gapW * 0.5), vec2(1e-5));
  float cornerMul = (m > 0.5 && m < 1.5) ? 1.32 :
                    (m > 4.5 && m < 5.5) ? 0.32 :
                    (m > 5.5)            ? 0.44 :
                    (m > 1.5 && m < 2.5) ? 0.50 : 1.12;
  float cornerR = min(bevelW * cornerMul, min(halfSize.x, halfSize.y) * 0.74);

  vec2 q = abs(localUv) - (halfSize - vec2(cornerR));
  float sd = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - cornerR;

  float aa = pxSize * 0.65;
  float insideMask = smoothstep(aa, -aa, sd);
  float t = clamp(-sd / max(bevelW, pxSize * 1.15), 0.0, 1.0);

  // Per-material cross-section bevel silhouette
  float shoulder;
  if (m > 0.5 && m < 1.5) {
    // Plump spherical cushion for translucent jelly/gummy
    shoulder = sqrt(max(0.0, 1.0 - (1.0 - t) * (1.0 - t)));
  } else if ((m > 1.5 && m < 2.5) || (m > 4.5 && m < 5.5) || m > 5.5) {
    // Crisp 45-degree chamfer for sugar crystal, kinetic sand & CNC candy metal
    shoulder = mix(t, 1.0 - pow(1.0 - t, 1.45), 0.35);
  } else if (m > 2.5 && m < 3.5) {
    // Tight glazed ceramic tile shoulder
    shoulder = 1.0 - pow(1.0 - t, 3.35);
  } else {
    // Classic rounded chocolate / plush clay
    shoulder = 1.0 - pow(1.0 - t, 2.55);
  }

  vec2 centered = (localFrac - 0.5) * 2.0;
  float domeAmt = (m > 0.5 && m < 1.5) ? 0.13 :
                  (m > 3.5 && m < 4.5) ? 0.095 :
                  (m > 4.5)            ? 0.014 :
                  (m > 1.5 && m < 2.5) ? 0.018 : 0.065;
  float dome = 1.0 - domeAmt * dot(centered, centered);

  // Tiny deterministic per-tile micro-variation
  float tileHash = fract(sin(dot(cellIdx, vec2(127.1, 311.7))) * 43758.5453);
  float micro = 1.0 + (tileHash - 0.5) * 0.008;

  return insideMask * shoulder * dome * micro;
}

float materialMicroRelief(vec2 uv, float m, float fade) {
  if (fade <= 0.001) return 0.0;
  if (m > 1.5 && m < 2.5) {
    // Sugar frost micro-crystals
    return (valueNoise(uv * 190.0) - 0.5) * 0.038 * fade;
  }
  if (m > 3.5 && m < 4.5) {
    // Matte polymer clay micro-pores
    return (valueNoise(uv * 155.0) - 0.5) * 0.024 * fade;
  }
  if (m > 4.5 && m < 5.5) {
    // Dense dual-scale kinetic sand grains
    float g1 = valueNoise(uv * 235.0);
    float g2 = valueNoise(uv * 460.0);
    return ((g1 * 0.65 + g2 * 0.35) - 0.5) * 0.088 * fade;
  }
  if (m > 5.5) {
    // Anisotropic brushed metal micro-lines
    return (valueNoise(vec2(uv.x * 280.0, uv.y * 26.0)) - 0.5) * 0.016 * fade;
  }
  return 0.0;
}

float computeSplitT(vec2 uv) {
  if (uPassActive < 0.5) return 1.0;
  float axisCoord = uAxis < 0.5 ? uv.x : uv.y;
  float alongCut = uAxis < 0.5 ? uv.y : uv.x; // 0 = far edge (-Z/-X), 1 = near edge (+Z/+X)
  float countBefore = uAxis < 0.5 ? uGridBefore.x : uGridBefore.y;
  float idx = clamp(floor(axisCoord * countBefore), 0.0, countBefore - 1.0);
  // Progressive unzip: cut seam opens pixel-by-pixel right behind the drawing blade!
  float tCut = uFirstCutTime + idx * uCutInterval + alongCut * uSliceZipDelay;
  float raw = clamp((uTime - tCut) / max(0.001, uSplitDuration), 0.0, 1.0);
  return 1.0 - pow(1.0 - raw, 3.0);
}

float blendedHeight(vec2 uv, float splitT, float pxSize, float m) {
  if (splitT <= 0.0001) {
    return gridBevelHeight(uv, uGridBefore, pxSize, m);
  }
  if (splitT >= 0.9999) {
    return gridBevelHeight(uv, uGridAfter, pxSize, m);
  }
  float h0 = gridBevelHeight(uv, uGridBefore, pxSize, m);
  float h1 = gridBevelHeight(uv, uGridAfter, pxSize, m);
  return mix(h0, h1, splitT);
}

void main() {
  vec2 uv = clamp(vImgUv, 0.0001, 0.9999);
  float m = uMaterialIndex;

  vec2 fw = fwidth(vImgUv);
  float pxSize = max(max(fw.x, fw.y), 1e-5);

  float splitT = computeSplitT(uv);
  vec2 activeGrid = mix(uGridBefore, uGridAfter, step(0.5, splitT));
  float minDim = 1.0 / max(activeGrid.x, activeGrid.y);

  // Fade surface micro-relief cleanly at extreme grid densities (64x64+) to preserve crisp pixel art
  float densityFactor = smoothstep(0.06, 0.006, minDim);
  float reliefFade = mix(1.0, 0.22, densityFactor);

  float hBase = blendedHeight(uv, splitT, pxSize, m);
  float eps = clamp(max(pxSize * 0.45, minDim * 0.014), 0.00025, 0.0025);

  float hR = blendedHeight(clamp(uv + vec2(eps, 0.0), 0.0001, 0.9999), splitT, pxSize, m)
           + materialMicroRelief(uv + vec2(eps, 0.0), m, reliefFade) * smoothstep(0.05, 0.35, hBase);
  float hL = blendedHeight(clamp(uv - vec2(eps, 0.0), 0.0001, 0.9999), splitT, pxSize, m)
           + materialMicroRelief(uv - vec2(eps, 0.0), m, reliefFade) * smoothstep(0.05, 0.35, hBase);
  float hD = blendedHeight(clamp(uv + vec2(0.0, eps), 0.0001, 0.9999), splitT, pxSize, m)
           + materialMicroRelief(uv + vec2(0.0, eps), m, reliefFade) * smoothstep(0.05, 0.35, hBase);
  float hU = blendedHeight(clamp(uv - vec2(0.0, eps), 0.0001, 0.9999), splitT, pxSize, m)
           + materialMicroRelief(uv - vec2(0.0, eps), m, reliefFade) * smoothstep(0.05, 0.35, hBase);

  float matSlopeMul = (m > 4.5 && m < 5.5) ? 1.18 : (m > 0.5 && m < 1.5) ? 1.10 : 1.0;
  float slopeGain = 0.036 * matSlopeMul * clamp(pow(minDim, 0.44) * 2.35, 0.16, 1.0);
  float nyFade = 1.0 / (1.0 + (pxSize / max(minDim * 0.28, 1e-5)) * 1.15);
  float dHx = ((hR - hL) / (2.0 * eps)) * slopeGain * nyFade;
  float dHz = ((hD - hU) / (2.0 * eps)) * slopeGain * nyFade;

  vec3 N = normalize(vec3(-dHx, 1.0, -dHz));

  // Crisp linear-light cell color morph before -> after cut
  vec3 colBefore = srgbToLinear(texture2D(uTexBefore, uv).rgb);
  vec3 colAfter = srgbToLinear(texture2D(uTexAfter, uv).rgb);
  vec3 baseColor = mix(colBefore, colAfter, smoothstep(0.0, 1.0, splitT));

  vec3 L = normalize(uLightDir);
  vec3 V = normalize(cameraPosition - vWorldPos);
  vec3 H = normalize(L + V);
  float NdotL = max(dot(N, L), 0.0);
  float NdotH = max(dot(N, H), 0.0);
  float NdotV = max(dot(N, V), 0.0);
  float fresnel = pow(1.0 - NdotV, 3.0);

  float studioGrad = 1.06 - 0.10 * ((uv.x + uv.y) * 0.5);
  float knifeShadow = computeKnifeShadow(vWorldPos);
  float topMask = smoothstep(0.08, 0.56, hBase);

  // Subtle fresh cut-seam glint right as the blade slices open a cell
  float cutFlash = sin(clamp(splitT, 0.0, 1.0) * 3.14159) * (1.0 - smoothstep(0.10, 0.62, hBase)) * uPassActive;

  vec3 finalLinear;

  if (m < 0.5) {
    // 0. Classic Belgian Chocolate (satin cocoa sheen + plump pillow bevel)
    float wrapDiff = clamp((dot(N, L) + 0.24) / 1.24, 0.0, 1.0);
    float crevice = mix(0.82, 0.38, densityFactor);
    float ao = mix(1.0 - crevice, 1.0, smoothstep(0.0, 0.68, hBase));
    float spec = pow(NdotH, 46.0) * 0.35 + pow(NdotH, 10.0) * 0.10;
    vec3 ambient = baseColor * vec3(0.38, 0.36, 0.34) * ao;
    vec3 direct = baseColor * vec3(0.95, 0.93, 0.90) * (0.28 + 0.78 * wrapDiff) * ao;
    vec3 specular = vec3(1.0, 0.96, 0.90) * spec * topMask * NdotL;
    finalLinear = (ambient + (direct + specular) * knifeShadow) * studioGrad;
    finalLinear *= mix(mix(0.22, 0.58, densityFactor), 1.0, smoothstep(0.0, 0.26, hBase));
  } else if (m < 1.5) {
    // 1. Translucent Crystal Jelly / Gummy (SSS edge glow + wet glassy Fresnel)
    vec3 juicy = mix(baseColor, pow(max(baseColor, vec3(0.001)), vec3(0.78)) * 1.22, 0.42);
    float ao = mix(mix(0.56, 0.78, densityFactor), 1.0, smoothstep(0.0, 0.56, hBase));
    float sss = (pow(1.0 - NdotV, 1.75) * 0.40 + smoothstep(0.16, 0.85, 1.0 - hBase) * 0.26) * (0.55 + 0.45 * NdotL);
    vec3 R = reflect(-V, N);
    float softbox = smoothstep(0.58, 0.86, dot(R, normalize(vec3(-0.38, 0.86, -0.34))));
    float wetSpec = pow(NdotH, 165.0) * 0.96 + pow(NdotH, 26.0) * 0.22;
    vec3 ambient = juicy * vec3(0.42, 0.40, 0.38) * ao + juicy * vec3(1.16, 1.06, 0.95) * sss * 0.65;
    vec3 direct = juicy * (0.26 + 0.74 * NdotL) * ao + juicy * sss * 0.45;
    vec3 specular = vec3(1.0, 0.99, 0.97) * (wetSpec + softbox * 0.25 + fresnel * 0.30) * topMask;
    finalLinear = (ambient + (direct + specular) * knifeShadow) * studioGrad;
    finalLinear *= mix(mix(0.46, 0.72, densityFactor), 1.0, smoothstep(0.0, 0.22, hBase));
  } else if (m < 2.5) {
    // 2. Frosted Sugar Crystal (angular cube + twinkling diamond sugar glints + frosty rim)
    float ao = mix(mix(0.48, 0.72, densityFactor), 1.0, smoothstep(0.0, 0.62, hBase));
    float frostAmt = (0.14 + 0.24 * fresnel + 0.16 * (1.0 - smoothstep(0.24, 0.84, hBase))) * mix(1.0, 0.45, densityFactor);
    vec3 frostCol = mix(baseColor, vec3(0.96, 0.97, 0.99), frostAmt);
    float wrapDiff = clamp((dot(N, L) + 0.34) / 1.34, 0.0, 1.0);
    // View-dependent sugar crystal micro-sparkles reacting smoothly to camera breathing
    vec2 spCell = floor(uv * 260.0);
    float rnd = hash21(spCell);
    float glintPhase = fract(rnd * 17.3 + dot(V.xz + L.xz, vec2(2.4, -2.9)));
    float sparkle = pow(max(0.0, 1.0 - abs(glintPhase - 0.5) * 9.5), 3.0) * smoothstep(0.66, 0.98, rnd) * topMask * reliefFade;
    vec3 ambient = frostCol * 0.42 * ao;
    vec3 direct = frostCol * (0.28 + 0.72 * wrapDiff) * ao;
    vec3 specular = vec3(1.0, 0.99, 0.97) * (pow(NdotH, 34.0) * 0.16 * NdotL + sparkle * 1.35);
    finalLinear = (ambient + (direct + specular) * knifeShadow) * studioGrad;
    finalLinear *= mix(mix(0.38, 0.66, densityFactor), 1.0, smoothstep(0.0, 0.24, hBase));
  } else if (m < 3.5) {
    // 3. Glazed Ceramic Tile (crisp shoulder + dual-lobe clearcoat studio softbox reflection)
    float ao = mix(mix(0.18, 0.55, densityFactor), 1.0, smoothstep(0.0, 0.58, hBase));
    vec3 R = reflect(-V, N);
    float strip1 = smoothstep(0.70, 0.90, dot(R, normalize(vec3(-0.42, 0.85, -0.32))));
    float strip2 = smoothstep(0.82, 0.96, dot(R, normalize(vec3(0.45, 0.82, 0.28)))) * 0.42;
    float clearcoat = pow(NdotH, 190.0) * 0.88 + (strip1 * 0.42 + strip2) * (0.28 + 0.72 * fresnel);
    vec3 ambient = baseColor * 0.34 * ao;
    vec3 direct = baseColor * (0.26 + 0.82 * NdotL) * ao;
    vec3 specular = vec3(1.0, 0.98, 0.95) * clearcoat * topMask;
    finalLinear = (ambient + (direct + specular) * knifeShadow) * studioGrad;
    finalLinear *= mix(mix(0.18, 0.54, densityFactor), 1.0, smoothstep(0.0, 0.24, hBase));
  } else if (m < 4.5) {
    // 4. Velvet Matte Clay (plush handmade bevel + polymer micro-pores + zero plastic glare)
    float ao = mix(mix(0.32, 0.62, densityFactor), 1.0, smoothstep(0.0, 0.70, hBase));
    float wrapDiff = clamp((dot(N, L) + 0.45) / 1.45, 0.0, 1.0);
    float velvet = pow(1.0 - NdotV, 2.2) * 0.14;
    float softSpec = pow(NdotH, 12.0) * 0.08 * NdotL;
    vec3 matteCol = mix(baseColor, baseColor * 0.93 + vec3(0.03), 0.20);
    vec3 ambient = matteCol * 0.42 * ao;
    vec3 direct = matteCol * (0.24 + 0.74 * wrapDiff) * ao;
    vec3 sheen = (matteCol * 0.6 + vec3(0.28)) * (velvet + softSpec) * topMask;
    finalLinear = (ambient + (direct + sheen) * knifeShadow) * studioGrad;
    finalLinear *= mix(mix(0.28, 0.62, densityFactor), 1.0, smoothstep(0.0, 0.26, hBase));
  } else if (m < 5.5) {
    // 5. Kinetic Sand (sharp 45-deg cut + dense sparkling silica sand granules)
    float ao = mix(mix(0.28, 0.60, densityFactor), 1.0, smoothstep(0.0, 0.50, hBase));
    float grain = hash21(floor(uv * 320.0));
    vec3 sandCol = baseColor * (1.0 + (grain - 0.5) * 0.26 * reliefFade);
    float wrapDiff = clamp((dot(N, L) + 0.30) / 1.30, 0.0, 1.0);
    float silica = smoothstep(0.915, 0.995, hash21(floor(uv * 340.0) + floor(V.xz * 4.0) * 0.02)) * (0.35 + 0.65 * NdotL) * reliefFade;
    vec3 ambient = sandCol * 0.38 * ao;
    vec3 direct = sandCol * (0.26 + 0.78 * wrapDiff) * ao;
    vec3 specular = vec3(1.0, 0.95, 0.86) * (silica * 0.58 + pow(NdotH, 24.0) * 0.12 * NdotL) * topMask;
    finalLinear = (ambient + (direct + specular) * knifeShadow) * studioGrad;
    finalLinear *= mix(mix(0.26, 0.60, densityFactor), 1.0, smoothstep(0.0, 0.22, hBase));
  } else {
    // 6. Anodized Candy Metal (CNC chamfer + colored F0 metallic specular + brushed streaks)
    float ao = mix(mix(0.20, 0.56, densityFactor), 1.0, smoothstep(0.0, 0.58, hBase));
    vec3 F0 = mix(vec3(0.18), pow(max(baseColor, vec3(0.001)), vec3(0.76)) * 1.24, 0.88);
    vec3 R = reflect(-V, N);
    float envStrip = smoothstep(0.45, 0.88, dot(R, normalize(vec3(-0.45, 0.80, -0.38))));
    float envFill = 0.28 + 0.42 * max(R.y, 0.0);
    vec3 metalSpec = F0 * (pow(NdotH, 76.0) * 1.28 + pow(NdotH, 16.0) * 0.40 + (envStrip * 0.82 + envFill) * (0.45 + 0.55 * fresnel));
    vec3 ambient = baseColor * 0.26 * ao;
    vec3 direct = baseColor * 0.22 * (0.3 + 0.7 * NdotL) * ao;
    finalLinear = (ambient + (direct + metalSpec * topMask) * knifeShadow) * studioGrad;
    finalLinear *= mix(mix(0.20, 0.55, densityFactor), 1.0, smoothstep(0.0, 0.22, hBase));
  }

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

uniform sampler2D uTexBefore;
uniform sampler2D uTexAfter;
uniform vec2 uGridBefore;
uniform vec2 uGridAfter;
uniform float uAxis;
uniform float uTime;
uniform float uFirstCutTime;
uniform float uCutInterval;
uniform float uSplitDuration;
uniform float uSliceZipDelay;
uniform float uPassActive;
uniform float uMaterialIndex;
uniform float uSideType; // 0 = front (+Z), 1 = right (+X), 2 = back (-Z), 3 = left (-X)

varying vec2 vUv;
varying vec3 vWorldPos;
varying vec3 vWorldNormal;

${KNIFE_SHADOW_GLSL}

vec3 srgbToLinear(vec3 c) {
  return pow(max(c, vec3(0.0)), vec3(2.2));
}

float hash21(vec2 p) {
  p = fract(p * vec2(234.34, 435.345));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}

float groove1D(float coord, float count, float px) {
  float cell = 1.0 / count;
  float gapW = min(cell * 0.095, 0.0055 * pow(cell, 0.28));
  float local = abs(fract(coord * count) - 0.5) * cell;
  float distToEdge = cell * 0.5 - local;
  return smoothstep(gapW * 0.45 - px, gapW * 0.9 + px, distToEdge);
}

void main() {
  vec2 imgUv;
  float alongCoord;
  float countBefore;
  float countAfter;
  bool cutHitsThisSide;

  if (uSideType < 0.5) {
    alongCoord = clamp((vWorldPos.x + 2.0) / 4.0, 0.001, 0.999);
    imgUv = vec2(alongCoord, 0.998);
    countBefore = uGridBefore.x;
    countAfter = uGridAfter.x;
    cutHitsThisSide = (uAxis < 0.5);
  } else if (uSideType < 1.5) {
    alongCoord = clamp((vWorldPos.z + 2.0) / 4.0, 0.001, 0.999);
    imgUv = vec2(0.998, alongCoord);
    countBefore = uGridBefore.y;
    countAfter = uGridAfter.y;
    cutHitsThisSide = (uAxis >= 0.5);
  } else if (uSideType < 2.5) {
    alongCoord = clamp((vWorldPos.x + 2.0) / 4.0, 0.001, 0.999);
    imgUv = vec2(alongCoord, 0.002);
    countBefore = uGridBefore.x;
    countAfter = uGridAfter.x;
    cutHitsThisSide = (uAxis < 0.5);
  } else {
    alongCoord = clamp((vWorldPos.z + 2.0) / 4.0, 0.001, 0.999);
    imgUv = vec2(0.002, alongCoord);
    countBefore = uGridBefore.y;
    countAfter = uGridAfter.y;
    cutHitsThisSide = (uAxis >= 0.5);
  }

  float splitT = 1.0;
  if (uPassActive > 0.5) {
    if (cutHitsThisSide) {
      float idx = clamp(floor(alongCoord * countBefore), 0.0, countBefore - 1.0);
      float sideZip = (uSideType < 1.5) ? uSliceZipDelay : 0.0;
      float tCut = uFirstCutTime + idx * uCutInterval + sideZip;
      float raw = clamp((uTime - tCut) / max(0.001, uSplitDuration), 0.0, 1.0);
      splitT = 1.0 - pow(1.0 - raw, 3.0);
    } else {
      float edgeIdx = (uSideType < 0.5 || (uSideType > 0.5 && uSideType < 1.5))
        ? ((uAxis < 0.5 ? uGridBefore.x : uGridBefore.y) - 1.0)
        : 0.0;
      float tCut = uFirstCutTime + edgeIdx * uCutInterval + alongCoord * uSliceZipDelay;
      float raw = clamp((uTime - tCut) / max(0.001, uSplitDuration), 0.0, 1.0);
      splitT = 1.0 - pow(1.0 - raw, 3.0);
    }
  }

  vec3 colBefore = srgbToLinear(texture2D(uTexBefore, imgUv).rgb);
  vec3 colAfter = srgbToLinear(texture2D(uTexAfter, imgUv).rgb);
  vec3 baseColor = mix(colBefore, colAfter, smoothstep(0.0, 1.0, splitT));

  float m = uMaterialIndex;
  // Material-consistent sidewall tint & texture
  if (m > 0.5 && m < 1.5) {
    // Jelly: luminous translucent sidewall
    baseColor = mix(baseColor, pow(max(baseColor, vec3(0.001)), vec3(0.78)) * 1.25, 0.45);
  } else if (m > 1.5 && m < 2.5) {
    // Sugar frost: crystalline bright wall
    baseColor = mix(baseColor, vec3(0.95, 0.96, 0.98), 0.18);
  } else if (m > 4.5 && m < 5.5) {
    // Kinetic sand: granular sliced side face
    float g = hash21(floor(vec2(alongCoord * 280.0, vUv.y * 28.0)));
    baseColor *= (0.85 + 0.30 * g);
  }

  float px = max(fwidth(alongCoord), 1e-4);
  float g0 = groove1D(alongCoord, countBefore, px);
  float g1 = groove1D(alongCoord, countAfter, px);
  float groove = cutHitsThisSide ? mix(g0, g1, splitT) : g0;

  float heightGrad = mix(0.48, 0.85, smoothstep(0.0, 1.0, vUv.y));
  float topRimBevel = smoothstep(1.0, 0.82, vUv.y);
  vec3 N = normalize(vWorldNormal);
  vec3 L = normalize(uLightDir);
  vec3 V = normalize(cameraPosition - vWorldPos);
  float NdotL = max(dot(N, L), 0.0);
  float sideLight = (0.36 + 0.52 * NdotL) * heightGrad * (0.85 + 0.15 * topRimBevel);

  // Subtle metallic/ceramic rim highlight on sidewalls
  float specBoost = (m > 5.5) ? 0.32 : (m > 2.5 && m < 3.5) || (m > 0.5 && m < 1.5) ? 0.18 : 0.0;
  float sideSpec = pow(max(dot(N, normalize(L + V)), 0.0), 36.0) * specBoost;

  float knifeShadow = computeKnifeShadow(vWorldPos);
  float grooveFloor = (m > 0.5 && m < 1.5) ? 0.52 : 0.24;
  vec3 color = (baseColor * sideLight + mix(vec3(1.0), baseColor, m > 5.5 ? 0.8 : 0.0) * sideSpec)
             * mix(grooveFloor, 1.0, groove)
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
  uAxis: THREE.IUniform<number>;
  uTime: THREE.IUniform<number>;
  uFirstCutTime: THREE.IUniform<number>;
  uCutInterval: THREE.IUniform<number>;
  uSplitDuration: THREE.IUniform<number>;
  uSliceZipDelay: THREE.IUniform<number>;
  uPassActive: THREE.IUniform<number>;
  uLightDir: THREE.IUniform<THREE.Vector3>;
  uKnifePos: THREE.IUniform<THREE.Vector3>;
  uKnifeRotY: THREE.IUniform<number>;
  uKnifeVisible: THREE.IUniform<number>;
  uHandShadowMap: THREE.IUniform<THREE.Texture>;
  uUseHandShadow: THREE.IUniform<number>;
  uHandBounds: THREE.IUniform<THREE.Vector4>;
  uMaterialIndex: THREE.IUniform<number>;
}

export function createSharedSlabUniforms(
  initialTex: THREE.Texture,
  lightDir: THREE.Vector3,
  style: MaterialStyle,
  handShadowPlaceholder: THREE.Texture,
  handBounds: THREE.Vector4,
): SlabUniforms {
  return {
    uTexBefore: { value: initialTex },
    uTexAfter: { value: initialTex },
    uGridBefore: { value: new THREE.Vector2(1, 1) },
    uGridAfter: { value: new THREE.Vector2(2, 1) },
    uAxis: { value: 0 },
    uTime: { value: 0 },
    uFirstCutTime: { value: 0.45 },
    uCutInterval: { value: 1.0 },
    uSplitDuration: { value: 0.14 },
    uSliceZipDelay: { value: 0.16 },
    uPassActive: { value: 1 },
    uLightDir: { value: lightDir.clone().normalize() },
    uKnifePos: { value: new THREE.Vector3(0, 1, 0) },
    uKnifeRotY: { value: 0 },
    uKnifeVisible: { value: 1 },
    uHandShadowMap: { value: handShadowPlaceholder },
    uUseHandShadow: { value: 0 },
    uHandBounds: { value: handBounds },
    uMaterialIndex: { value: getMaterialStyleIndex(style) },
  };
}

export function createSlabTopMaterial(shared: SlabUniforms): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: shared,
    vertexShader: SLAB_TOP_VERTEX,
    fragmentShader: SLAB_TOP_FRAGMENT,
  });
}

export function createSlabSideMaterial(
  shared: SlabUniforms,
  sideType: 0 | 1 | 2 | 3,
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      ...shared,
      uSideType: { value: sideType },
    },
    vertexShader: SLAB_SIDE_VERTEX,
    fragmentShader: SLAB_SIDE_FRAGMENT,
  });
}
