import * as THREE from 'three';
import { DIRECT_PRESENT_GLSL, KNIFE_SHADOW_GLSL, type SlabUniforms } from './slabShader';
import { SLAB_HALF, SLAB_HEIGHT } from './timeline';

const TABLE_VERTEX = /* glsl */ `
varying vec3 vWorldPos;

void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const TABLE_FRAGMENT = /* glsl */ `
precision highp float;

uniform sampler2D uTableMap;
uniform float uHasTableMap;
uniform float uTableUvSpan;
uniform float uTableTexelSize;
uniform vec4 uTablePbrParams; // (shininess, specStrength, reliefStrength, exposure)
uniform vec2 uSlabHalfSize;
uniform float uSlabHeight;
uniform vec2 uBoardRotCS;
uniform sampler2D uTexBefore;
uniform sampler2D uTexAfter;
uniform vec2 uGridBefore;
uniform float uAxis;
uniform float uSweepDir;
uniform float uZipDir;
uniform float uTime;
uniform float uFirstCutTime;
uniform float uCutInterval;
uniform float uSplitDuration;
uniform float uSliceZipDelay;
uniform float uPassActive;
uniform float uMaterialStyle;

varying vec3 vWorldPos;

${DIRECT_PRESENT_GLSL}
${KNIFE_SHADOW_GLSL}

float computeTableSplitT(vec2 uv) {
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

float valueNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    v += a * valueNoise(p);
    p *= 2.03;
    a *= 0.5;
  }
  return v;
}

float roundedBoxSd(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + vec2(r);
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

float luma(vec3 c) {
  return dot(c, vec3(0.299, 0.587, 0.114));
}

vec3 proceduralOak(vec2 wp) {
  float warp = fbm(vec2(wp.x * 0.95, wp.y * 0.12));
  float fineWarp = fbm(vec2(wp.x * 3.8, wp.y * 0.35));
  float grainCoord = wp.x * 5.2 + warp * 1.9 + sin(wp.y * 0.22 + wp.x * 0.45) * 0.55;
  float rings = smoothstep(0.08, 0.92, 0.5 + 0.5 * sin(grainCoord * 3.14159));
  float streaks = valueNoise(vec2(wp.x * 46.0 + fineWarp * 2.0, wp.y * 1.6));
  float microFibers = valueNoise(vec2(wp.x * 110.0, wp.y * 4.5));
  float broadPlank = fbm(vec2(wp.x * 0.32 + 2.4, wp.y * 0.10));

  vec3 lightOak = vec3(0.68, 0.47, 0.27);
  vec3 midOak   = vec3(0.59, 0.39, 0.21);
  vec3 darkVein = vec3(0.49, 0.30, 0.145);

  vec3 wood = mix(midOak, lightOak, rings * 0.65 + streaks * 0.35);
  wood = mix(wood, darkVein, (1.0 - rings) * 0.12 + (1.0 - streaks) * 0.10 + (1.0 - microFibers) * 0.05);
  wood *= (0.94 + 0.12 * broadPlank);
  return wood;
}

vec2 toSlabLocalXZ(vec2 p, float cb, float sb) {
  // Inverse of Three.js rotateY(uBoardRotY): world -> slab local XZ
  return vec2(p.x * cb - p.y * sb, p.x * sb + p.y * cb);
}

void main() {
  vec2 wp = vWorldPos.xz;
  vec3 L = normalize(uLightDir);
  vec3 V = normalize(cameraPosition - vWorldPos);

  vec3 albedo;
  vec3 N = vec3(0.0, 1.0, 0.0);
  float specMask = 0.25;

  if (uHasTableMap > 0.5) {
    vec2 uv = wp / uTableUvSpan + 0.5;
    vec3 rawCenter = texture2D(uTableMap, uv).rgb;
    albedo = srgbToLinear(rawCenter) * uTablePbrParams.w;

    float ts = uTableTexelSize * 1.35;
    float hC = luma(rawCenter);
    float hR = luma(texture2D(uTableMap, uv + vec2(ts, 0.0)).rgb);
    float hD = luma(texture2D(uTableMap, uv + vec2(0.0, ts)).rgb);

    float micro = (valueNoise(wp * 54.0) - 0.5) * 0.022;
    albedo *= (1.0 + micro);

    float relief = uTablePbrParams.z;
    float dHx = (hR - hC) * 4.4 * relief;
    float dHz = (hD - hC) * 4.4 * relief;
    N = normalize(vec3(-dHx, 1.0, -dHz));

    specMask = clamp(0.35 + 0.65 * hC, 0.2, 1.0);
  } else {
    albedo = proceduralOak(wp);
  }

  float NdotL = max(dot(N, L), 0.0);
  vec3 H = normalize(L + V);
  float NdotH = max(dot(N, H), 0.0);
  float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.0);

  float lightFalloff = 1.07 - 0.030 * (wp.x * 0.7 + wp.y * 0.55) - 0.0085 * dot(wp, wp);
  lightFalloff = clamp(lightFalloff, 0.68, 1.14);

  float diffuseTerm = (0.34 + 0.68 * (0.25 + 0.75 * NdotL)) * lightFalloff;
  float shininess = uTablePbrParams.x;
  float specStrength = uTablePbrParams.y;
  float spec = (pow(NdotH, shininess) * specStrength + pow(NdotH, 10.0) * specStrength * 0.24)
             * specMask * (0.55 + 0.45 * fresnel) * lightFalloff;

  // 3-layer physically grounded slab shadows rotated cleanly in sync with uBoardRotCS!
  float cb = uBoardRotCS.x;
  float sb = uBoardRotCS.y;

  vec2 shadowOffset = (-L.xz / max(0.25, L.y)) * uSlabHeight;
  vec2 localShadowP = toSlabLocalXZ(wp - shadowOffset, cb, sb);
  float sdShadow = roundedBoxSd(localShadowP, uSlabHalfSize + vec2(0.02), 0.06);
  float shadowCov = 1.0 - smoothstep(-0.04, 0.29, sdShadow);
  float dropShadow = 1.0 - shadowCov * 0.54;

  vec2 localBaseP = toSlabLocalXZ(wp, cb, sb);
  float sdBase = roundedBoxSd(localBaseP, uSlabHalfSize, 0.05);
  float tightAO = 1.0 - (1.0 - smoothstep(-0.01, 0.085, sdBase)) * 0.46;
  float wideAO = 1.0 - (1.0 - smoothstep(0.0, 0.42, sdBase)) * 0.14;

  // Dynamic dual-hand (right bent arm + left stabilizing hand) shadow cast onto tabletop
  float knifeShadow = computeKnifeShadow(vWorldPos);

  // Physically-grounded translucent colored caustic shadow for Jelly (1), Rock Candy (2), and Warm Jade (7)!
  vec3 directShadowTint = vec3(dropShadow);
  vec3 causticAdd = vec3(0.0);
  float effTightAO = tightAO;
  if (shadowCov > 0.002) {
    bool isJelly = (uMaterialStyle > 0.5 && uMaterialStyle < 1.5);
    bool isCandy = (uMaterialStyle > 1.5 && uMaterialStyle < 2.5);
    bool isJade  = (uMaterialStyle > 6.5 && uMaterialStyle < 7.5);
    if (isJelly || isCandy || isJade) {
      vec2 edgeUv = clamp(localShadowP / (2.0 * uSlabHalfSize) + 0.5, 0.003, 0.997);
      float splitT = computeTableSplitT(edgeUv);
      vec3 edgeCol;
      if (splitT <= 0.0001) {
        edgeCol = srgbToLinear(texture2D(uTexBefore, edgeUv).rgb);
      } else if (splitT >= 0.9999) {
        edgeCol = srgbToLinear(texture2D(uTexAfter, edgeUv).rgb);
      } else {
        vec3 colB = srgbToLinear(texture2D(uTexBefore, edgeUv).rgb);
        vec3 colA = srgbToLinear(texture2D(uTexAfter, edgeUv).rgb);
        edgeCol = mix(colB, colA, smoothstep(0.0, 1.0, splitT));
      }
      float causticRim = shadowCov * smoothstep(-0.02, 0.12, sdBase) * (1.0 - smoothstep(0.08, 0.30, sdBase));
      if (isJelly) {
        vec3 jellyTint = mix(vec3(0.46), pow(max(edgeCol, vec3(0.01)), vec3(0.64)) * 1.44, 0.86);
        directShadowTint = mix(vec3(1.0), clamp(jellyTint * 0.72, vec3(0.32), vec3(1.05)), shadowCov * 0.70);
        causticAdd = albedo * jellyTint * causticRim * 0.52 * knifeShadow * lightFalloff;
        effTightAO = mix(1.0, tightAO, 0.58);
      } else if (isCandy) {
        vec3 iceTint = mix(edgeCol, vec3(0.95, 0.98, 1.0), 0.55);
        directShadowTint = vec3(1.0 - shadowCov * 0.42);
        causticAdd = albedo * iceTint * causticRim * 0.24 * knifeShadow * lightFalloff;
        effTightAO = mix(1.0, tightAO, 0.76);
      } else {
        vec3 jadeTint = mix(vec3(0.46), pow(max(edgeCol, vec3(0.01)), vec3(0.76)), 0.55);
        directShadowTint = mix(vec3(1.0), clamp(jadeTint * 0.68, vec3(0.38), vec3(0.92)), shadowCov * 0.52);
        causticAdd = albedo * jadeTint * causticRim * 0.14 * knifeShadow * lightFalloff;
        effTightAO = mix(1.0, tightAO, 0.80);
      }
    }
  }

  vec3 totalDirectVis = directShadowTint * knifeShadow;
  float totalAmbientVis = effTightAO * wideAO * (0.52 + 0.48 * knifeShadow);

  vec3 ambientCol = albedo * 0.34 * lightFalloff * totalAmbientVis;
  vec3 directCol  = albedo * (diffuseTerm - 0.34 * lightFalloff) * totalDirectVis * effTightAO;
  vec3 specCol    = vec3(1.0, 0.97, 0.93) * spec * totalDirectVis * effTightAO;

  vec3 finalLinear = ambientCol + directCol + specCol + causticAdd;
  gl_FragColor = vec4(applyDirectPresent(finalLinear), 1.0);
}
`;

export interface TableUniforms {
  [uniform: string]: THREE.IUniform<unknown>;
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
  uBoardRotCS: THREE.IUniform<THREE.Vector2>;
  uTableMap: THREE.IUniform<THREE.Texture>;
  uHasTableMap: THREE.IUniform<number>;
  uTableUvSpan: THREE.IUniform<number>;
  uTableTexelSize: THREE.IUniform<number>;
  uTablePbrParams: THREE.IUniform<THREE.Vector4>;
  uSlabHalfSize: THREE.IUniform<THREE.Vector2>;
  uSlabHeight: THREE.IUniform<number>;
  uTexBefore: THREE.IUniform<THREE.Texture>;
  uTexAfter: THREE.IUniform<THREE.Texture>;
  uGridBefore: THREE.IUniform<THREE.Vector2>;
  uAxis: THREE.IUniform<number>;
  uSweepDir: THREE.IUniform<number>;
  uZipDir: THREE.IUniform<number>;
  uTime: THREE.IUniform<number>;
  uFirstCutTime: THREE.IUniform<number>;
  uCutInterval: THREE.IUniform<number>;
  uSplitDuration: THREE.IUniform<number>;
  uSliceZipDelay: THREE.IUniform<number>;
  uPassActive: THREE.IUniform<number>;
  uMaterialStyle: THREE.IUniform<number>;
  uDirectPresent: THREE.IUniform<number>;
}

function createPlaceholderTexture(): THREE.DataTexture {
  const tex = new THREE.DataTexture(new Uint8Array([180, 140, 100, 255]), 1, 1, THREE.RGBAFormat);
  tex.needsUpdate = true;
  return tex;
}

export function createTableMaterial(
  sharedSlab: SlabUniforms,
  initialMaterialIndex = 0,
): { material: THREE.ShaderMaterial; uniforms: TableUniforms; placeholderTex: THREE.DataTexture } {
  const placeholderTex = createPlaceholderTexture();
  const uniforms: TableUniforms = {
    uLightDir: sharedSlab.uLightDir,
    uKnifePos: sharedSlab.uKnifePos,
    uKnifeRotCS: sharedSlab.uKnifeRotCS,
    uKnifeVisible: sharedSlab.uKnifeVisible,
    uWristBend: sharedSlab.uWristBend,
    uForearmLag: sharedSlab.uForearmLag,
    uHandShadowMap: sharedSlab.uHandShadowMap,
    uUseHandShadow: sharedSlab.uUseHandShadow,
    uHandBounds: sharedSlab.uHandBounds,
    uLeftHandPos: sharedSlab.uLeftHandPos,
    uLeftHandRotCS: sharedSlab.uLeftHandRotCS,
    uLeftHandVisible: sharedSlab.uLeftHandVisible,
    uLeftHandShadowMap: sharedSlab.uLeftHandShadowMap,
    uUseLeftHandShadow: sharedSlab.uUseLeftHandShadow,
    uLeftHandBounds: sharedSlab.uLeftHandBounds,
    uTemporalShadow: sharedSlab.uTemporalShadow,
    uKnifePosA: sharedSlab.uKnifePosA,
    uKnifeRotCSA: sharedSlab.uKnifeRotCSA,
    uKnifePosB: sharedSlab.uKnifePosB,
    uKnifeRotCSB: sharedSlab.uKnifeRotCSB,
    uLeftHandPosA: sharedSlab.uLeftHandPosA,
    uLeftHandRotCSA: sharedSlab.uLeftHandRotCSA,
    uLeftHandPosB: sharedSlab.uLeftHandPosB,
    uLeftHandRotCSB: sharedSlab.uLeftHandRotCSB,
    uBoardRotCS: sharedSlab.uBoardRotCS,
    uTableMap: { value: placeholderTex },
    uHasTableMap: { value: 0 },
    uTableUvSpan: { value: 8.6 },
    uTableTexelSize: { value: 1 / 1024 },
    uTablePbrParams: { value: new THREE.Vector4(34.0, 0.16, 0.58, 1.0) },
    uSlabHalfSize: { value: new THREE.Vector2(SLAB_HALF, SLAB_HALF) },
    uSlabHeight: { value: SLAB_HEIGHT },
    uTexBefore: sharedSlab.uTexBefore,
    uTexAfter: sharedSlab.uTexAfter,
    uGridBefore: sharedSlab.uGridBefore,
    uAxis: sharedSlab.uAxis,
    uSweepDir: sharedSlab.uSweepDir,
    uZipDir: sharedSlab.uZipDir,
    uTime: sharedSlab.uTime,
    uFirstCutTime: sharedSlab.uFirstCutTime,
    uCutInterval: sharedSlab.uCutInterval,
    uSplitDuration: sharedSlab.uSplitDuration,
    uSliceZipDelay: sharedSlab.uSliceZipDelay,
    uPassActive: sharedSlab.uPassActive,
    uMaterialStyle: { value: initialMaterialIndex },
    uDirectPresent: sharedSlab.uDirectPresent,
  };

  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: TABLE_VERTEX,
    fragmentShader: TABLE_FRAGMENT,
  });

  return { material, uniforms, placeholderTex };
}
