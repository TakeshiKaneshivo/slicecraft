import * as THREE from 'three';
import type { MaterialStyle } from './types';

/**
 * Shared GLSL snippet for analytic soft directional shadow cast by the knife
 * onto any horizontal surface (both slab top and wooden tabletop).
 */
export const KNIFE_SHADOW_GLSL = /* glsl */ `
uniform vec3 uLightDir;
uniform vec3 uKnifePos;
uniform float uKnifeRotY;
uniform float uKnifeVisible;

float computeKnifeShadow(vec3 worldPos) {
  if (uKnifeVisible < 0.01) return 1.0;

  // Ray from surface point toward light; find intersection with blade plane
  float bladeMidY = uKnifePos.y + 0.08;
  float dy = bladeMidY - worldPos.y;
  if (dy <= -0.02) return 1.0;

  float tRay = max(0.0, dy) / max(0.2, uLightDir.y);
  vec2 hitXZ = worldPos.xz + uLightDir.xz * tRay;

  // Transform hitXZ into knife local space (inverse rotY around +Y)
  // Forward rotation: x' = x*c + z*s, z' = -x*s + z*c
  // Inverse rotation: lx = dx*c - dz*s, lz = dx*s + dz*c
  vec2 d = hitXZ - uKnifePos.xz;
  float c = cos(uKnifeRotY);
  float s = sin(uKnifeRotY);
  float lx = d.x * c - d.y * s;
  float lz = d.x * s + d.y * c;

  // Blade segment runs along local Z from z = -3.6 (tip) to z = +2.10 (collar)
  // Handle segment runs from z = +2.10 to z = +4.2
  float halfWidth = lz > 2.08 ? 0.085 : mix(0.022, 0.045, smoothstep(-3.6, 2.08, lz));
  float clampedZ = clamp(lz, -3.6, 4.2);
  float distToCenter = length(vec2(max(0.0, abs(lx) - halfWidth), lz - clampedZ));

  // Penumbra widens physically with blade height above surface
  float penumbra = 0.024 + 0.145 * tRay;
  float shadowMask = 1.0 - smoothstep(0.0, penumbra, distToCenter);

  // Stronger, crisper shadow when blade is close; softer when lifted high
  float darkness = mix(0.58, 0.36, clamp(tRay * 0.72, 0.0, 1.0));
  return 1.0 - shadowMask * darkness * uKnifeVisible;
}
`;

export function getMaterialStyleParams(style: MaterialStyle): THREE.Vector4 {
  // (roughness/shininess-factor, specStrength, bevelScale, creviceDarkness)
  switch (style) {
    case 'clay':
      return new THREE.Vector4(22.0, 0.18, 1.08, 0.72);
    case 'glossy':
      return new THREE.Vector4(92.0, 0.56, 0.96, 0.84);
    case 'chocolate':
    default:
      return new THREE.Vector4(44.0, 0.34, 1.0, 0.82);
  }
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
uniform float uPassActive;
uniform vec4 uMaterialParams; // (shininess, specStrength, bevelScale, creviceDarkness)

varying vec2 vImgUv;
varying vec3 vWorldPos;

${KNIFE_SHADOW_GLSL}

vec3 srgbToLinear(vec3 c) {
  return pow(max(c, vec3(0.0)), vec3(2.2));
}

// Compute isotropic pillow-bevel height [0..1] for a given grid resolution
float gridBevelHeight(vec2 uv, vec2 grid, float pxSize, float bevelScale) {
  vec2 cell = 1.0 / grid;
  float minDim = min(cell.x, cell.y);

  // Lush rounded-chocolate bevel & gap proportions calibrated across 1x1 -> 256x256
  float bevelW = min(minDim * 0.30, 0.032 * pow(minDim, 0.44)) * bevelScale;
  float gapW = min(minDim * 0.068, 0.0072 * pow(minDim, 0.36));

  vec2 cellIdx = floor(uv * grid);
  vec2 localFrac = fract(uv * grid);
  vec2 localUv = (localFrac - 0.5) * cell;

  vec2 halfSize = max(cell * 0.5 - vec2(gapW * 0.5), vec2(1e-5));
  float cornerR = min(bevelW * 1.12, min(halfSize.x, halfSize.y) * 0.72);

  vec2 q = abs(localUv) - (halfSize - vec2(cornerR));
  float sd = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - cornerR;

  // Analytic AA margin scaled to pixel footprint to prevent moire at 128x128 / 256x256
  float aa = pxSize * 0.65;
  float insideMask = smoothstep(aa, -aa, sd);
  float t = clamp(-sd / max(bevelW, pxSize * 1.15), 0.0, 1.0);

  // Plump rounded chocolate shoulder transitioning smoothly into pillowed top face
  float shoulder = 1.0 - pow(1.0 - t, 2.55);

  // Gentle pillow crown across the center of each block
  vec2 centered = (localFrac - 0.5) * 2.0;
  float dome = 1.0 - 0.065 * dot(centered, centered);

  // Tiny deterministic per-tile micro-variation
  float tileHash = fract(sin(dot(cellIdx, vec2(127.1, 311.7))) * 43758.5453);
  float micro = 1.0 + (tileHash - 0.5) * 0.008;

  return insideMask * shoulder * dome * micro;
}

float computeSplitT(vec2 uv) {
  if (uPassActive < 0.5) return 1.0;
  float axisCoord = uAxis < 0.5 ? uv.x : uv.y;
  float countBefore = uAxis < 0.5 ? uGridBefore.x : uGridBefore.y;
  float idx = clamp(floor(axisCoord * countBefore), 0.0, countBefore - 1.0);
  float tCut = uFirstCutTime + idx * uCutInterval;
  float raw = clamp((uTime - tCut) / max(0.001, uSplitDuration), 0.0, 1.0);
  // Ease-out cubic: crisp immediate cut opening, smooth settle
  return 1.0 - pow(1.0 - raw, 3.0);
}

float blendedHeight(vec2 uv, float splitT, float pxSize, float bevelScale) {
  if (splitT <= 0.0001) {
    return gridBevelHeight(uv, uGridBefore, pxSize, bevelScale);
  }
  if (splitT >= 0.9999) {
    return gridBevelHeight(uv, uGridAfter, pxSize, bevelScale);
  }
  float h0 = gridBevelHeight(uv, uGridBefore, pxSize, bevelScale);
  float h1 = gridBevelHeight(uv, uGridAfter, pxSize, bevelScale);
  return mix(h0, h1, splitT);
}

void main() {
  vec2 uv = clamp(vImgUv, 0.0001, 0.9999);

  // Compute screen-space UV footprint once for analytic anti-aliasing
  vec2 fw = fwidth(vImgUv);
  float pxSize = max(max(fw.x, fw.y), 1e-5);

  float splitT = computeSplitT(uv);
  float bevelScale = uMaterialParams.z;

  // Height & band-limited finite-difference surface normal
  float hCenter = blendedHeight(uv, splitT, pxSize, bevelScale);

  // Use a step wide enough to avoid subpixel aliasing yet sharp enough for crisp bevels
  vec2 activeGrid = mix(uGridBefore, uGridAfter, step(0.5, splitT));
  float minDim = 1.0 / max(activeGrid.x, activeGrid.y);
  float eps = clamp(max(pxSize * 0.45, minDim * 0.014), 0.00025, 0.0025);

  float hR = blendedHeight(clamp(uv + vec2(eps, 0.0), 0.0001, 0.9999), splitT, pxSize, bevelScale);
  float hL = blendedHeight(clamp(uv - vec2(eps, 0.0), 0.0001, 0.9999), splitT, pxSize, bevelScale);
  float hD = blendedHeight(clamp(uv + vec2(0.0, eps), 0.0001, 0.9999), splitT, pxSize, bevelScale);
  float hU = blendedHeight(clamp(uv - vec2(0.0, eps), 0.0001, 0.9999), splitT, pxSize, bevelScale);

  // Normal strength: crisp tactile bevel highlights at low/mid grids, silky at 128x128/256x256
  float slopeGain = 0.036 * clamp(pow(minDim, 0.44) * 2.35, 0.16, 1.0);
  // Attenuate gradient when pixel size approaches cell size (anti-moire)
  float nyFade = 1.0 / (1.0 + (pxSize / max(minDim * 0.28, 1e-5)) * 1.15);
  float dHx = ((hR - hL) / (2.0 * eps)) * slopeGain * nyFade;
  float dHz = ((hD - hU) / (2.0 * eps)) * slopeGain * nyFade;

  // World-space normal (+X right, +Y up, +Z down/toward imgUv.y=1)
  vec3 N = normalize(vec3(-dHx, 1.0, -dHz));

  // Sample crisp nearest-cell color before & after cut in linear light space
  vec3 colBefore = srgbToLinear(texture2D(uTexBefore, uv).rgb);
  vec3 colAfter = srgbToLinear(texture2D(uTexAfter, uv).rgb);
  vec3 baseColor = mix(colBefore, colAfter, smoothstep(0.0, 1.0, splitT));

  // Lighting vectors (world space)
  vec3 L = normalize(uLightDir);
  vec3 V = normalize(cameraPosition - vWorldPos);
  vec3 H = normalize(L + V);

  // Diffuse + warm top-left fill + subtle shadow lift
  float NdotL = max(dot(N, L), 0.0);
  float wrapDiff = clamp((dot(N, L) + 0.24) / 1.24, 0.0, 1.0);

  // Specular highlight (chocolate/clay/glossy)
  float shininess = uMaterialParams.x;
  float specStrength = uMaterialParams.y;
  float spec = pow(max(dot(N, H), 0.0), shininess) * specStrength;

  // Soft rim sheen on top-left bevel catches studio light
  float broadSpec = pow(max(dot(N, H), 0.0), 10.0) * specStrength * 0.28;

  // Scale crevice depth gently at ultra-dense grids (64x64+) so the final portrait stays bright & vibrant
  float densityFactor = smoothstep(0.06, 0.006, minDim);
  float creviceDarkness = mix(uMaterialParams.w, uMaterialParams.w * 0.48, densityFactor);
  float ao = mix(1.0 - creviceDarkness, 1.0, smoothstep(0.0, 0.68, hCenter));

  // Subtle global studio illumination gradient across the slab (brighter top-left)
  float studioGrad = 1.06 - 0.10 * ((uv.x + uv.y) * 0.5);

  // Knife dynamic soft shadow projected onto slab top
  float knifeShadow = computeKnifeShadow(vWorldPos);

  vec3 ambient = baseColor * vec3(0.38, 0.36, 0.34) * ao;
  vec3 direct = baseColor * vec3(0.95, 0.93, 0.90) * (0.28 + 0.78 * wrapDiff) * ao;
  vec3 specular = vec3(1.0, 0.96, 0.90) * (spec + broadSpec) * smoothstep(0.10, 0.62, hCenter) * NdotL;

  vec3 finalLinear = (ambient + (direct + specular) * knifeShadow) * studioGrad;

  // Inner gap darkening (deep chocolate grooves early, delicate mosaic separation at 128x128)
  float gapFloor = mix(0.22, 0.58, densityFactor);
  finalLinear *= mix(gapFloor, 1.0, smoothstep(0.0, 0.26, hCenter));

  gl_FragColor = vec4(finalLinear, 1.0);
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
uniform float uAxis; // 0 = vertical (splits cols), 1 = horizontal (splits rows)
uniform float uTime;
uniform float uFirstCutTime;
uniform float uCutInterval;
uniform float uSplitDuration;
uniform float uPassActive;
uniform float uSideType; // 0 = front (+Z, along X cols), 1 = right (+X, along Z rows), 2 = back (-Z), 3 = left (-X)

varying vec2 vUv;
varying vec3 vWorldPos;
varying vec3 vWorldNormal;

${KNIFE_SHADOW_GLSL}

vec3 srgbToLinear(vec3 c) {
  return pow(max(c, vec3(0.0)), vec3(2.2));
}

float groove1D(float coord, float count, float px) {
  float cell = 1.0 / count;
  float gapW = min(cell * 0.095, 0.0055 * pow(cell, 0.28));
  float local = abs(fract(coord * count) - 0.5) * cell;
  float distToEdge = cell * 0.5 - local;
  return smoothstep(gapW * 0.45 - px, gapW * 0.9 + px, distToEdge);
}

void main() {
  // Determine which image edge this side wall corresponds to:
  // Side 0 (+Z bottom edge): u runs left->right (imgUv.x = vUv.x), imgUv.y = 0.998
  // Side 1 (+X right edge): u runs top->bottom along Z -> map worldPos.z to imgUv.y
  vec2 imgUv;
  float alongCoord;
  float countBefore;
  float countAfter;
  bool cutHitsThisSide;

  if (uSideType < 0.5) {
    // Front (+Z) wall
    alongCoord = clamp((vWorldPos.x + 2.0) / 4.0, 0.001, 0.999);
    imgUv = vec2(alongCoord, 0.998);
    countBefore = uGridBefore.x;
    countAfter = uGridAfter.x;
    cutHitsThisSide = (uAxis < 0.5);
  } else if (uSideType < 1.5) {
    // Right (+X) wall
    alongCoord = clamp((vWorldPos.z + 2.0) / 4.0, 0.001, 0.999);
    imgUv = vec2(0.998, alongCoord);
    countBefore = uGridBefore.y;
    countAfter = uGridAfter.y;
    cutHitsThisSide = (uAxis >= 0.5);
  } else if (uSideType < 2.5) {
    // Back (-Z) wall
    alongCoord = clamp((vWorldPos.x + 2.0) / 4.0, 0.001, 0.999);
    imgUv = vec2(alongCoord, 0.002);
    countBefore = uGridBefore.x;
    countAfter = uGridAfter.x;
    cutHitsThisSide = (uAxis < 0.5);
  } else {
    // Left (-X) wall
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
      float tCut = uFirstCutTime + idx * uCutInterval;
      float raw = clamp((uTime - tCut) / max(0.001, uSplitDuration), 0.0, 1.0);
      splitT = 1.0 - pow(1.0 - raw, 3.0);
    } else {
      // Opposite axis cut still changes color of outer edge strip once last/first slice arrives
      float edgeIdx = (uSideType < 0.5 || (uSideType > 0.5 && uSideType < 1.5))
        ? ((uAxis < 0.5 ? uGridBefore.x : uGridBefore.y) - 1.0)
        : 0.0;
      float tCut = uFirstCutTime + edgeIdx * uCutInterval;
      float raw = clamp((uTime - tCut) / max(0.001, uSplitDuration), 0.0, 1.0);
      splitT = 1.0 - pow(1.0 - raw, 3.0);
    }
  }

  vec3 colBefore = srgbToLinear(texture2D(uTexBefore, imgUv).rgb);
  vec3 colAfter = srgbToLinear(texture2D(uTexAfter, imgUv).rgb);
  vec3 baseColor = mix(colBefore, colAfter, smoothstep(0.0, 1.0, splitT));

  float px = max(fwidth(alongCoord), 1e-4);
  float g0 = groove1D(alongCoord, countBefore, px);
  float g1 = groove1D(alongCoord, countAfter, px);
  float groove = cutHitsThisSide ? mix(g0, g1, splitT) : g0;

  // Vertical gradient along slab wall (darker near tabletop contact, lighter near top rim)
  float heightGrad = mix(0.46, 0.82, smoothstep(0.0, 1.0, vUv.y));
  float topRimBevel = smoothstep(1.0, 0.82, vUv.y);
  float NdotL = max(dot(normalize(vWorldNormal), normalize(uLightDir)), 0.0);
  float sideLight = (0.34 + 0.52 * NdotL) * heightGrad * (0.85 + 0.15 * topRimBevel);

  float knifeShadow = computeKnifeShadow(vWorldPos);
  vec3 color = baseColor * sideLight * mix(0.24, 1.0, groove) * (0.45 + 0.55 * knifeShadow);

  gl_FragColor = vec4(color, 1.0);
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
  uPassActive: THREE.IUniform<number>;
  uLightDir: THREE.IUniform<THREE.Vector3>;
  uKnifePos: THREE.IUniform<THREE.Vector3>;
  uKnifeRotY: THREE.IUniform<number>;
  uKnifeVisible: THREE.IUniform<number>;
  uMaterialParams: THREE.IUniform<THREE.Vector4>;
}

export function createSharedSlabUniforms(
  initialTex: THREE.Texture,
  lightDir: THREE.Vector3,
  style: MaterialStyle,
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
    uPassActive: { value: 1 },
    uLightDir: { value: lightDir.clone().normalize() },
    uKnifePos: { value: new THREE.Vector3(0, 1, 0) },
    uKnifeRotY: { value: 0 },
    uKnifeVisible: { value: 1 },
    uMaterialParams: { value: getMaterialStyleParams(style) },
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
