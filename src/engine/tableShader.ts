import * as THREE from 'three';
import { KNIFE_SHADOW_GLSL, type SlabUniforms } from './slabShader';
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
uniform float uBoardRotY;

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
    float hR = luma(texture2D(uTableMap, uv + vec2(ts, 0.0)).rgb);
    float hL = luma(texture2D(uTableMap, uv - vec2(ts, 0.0)).rgb);
    float hD = luma(texture2D(uTableMap, uv + vec2(0.0, ts)).rgb);
    float hU = luma(texture2D(uTableMap, uv - vec2(0.0, ts)).rgb);

    float micro = (valueNoise(wp * 54.0) - 0.5) * 0.022;
    albedo *= (1.0 + micro);

    float relief = uTablePbrParams.z;
    float dHx = (hR - hL) * 2.2 * relief;
    float dHz = (hD - hU) * 2.2 * relief;
    N = normalize(vec3(-dHx, 1.0, -dHz));

    specMask = clamp(0.35 + 0.65 * luma(rawCenter), 0.2, 1.0);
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

  // 3-layer physically grounded slab shadows rotated cleanly in sync with uBoardRotY!
  float cb = cos(uBoardRotY);
  float sb = sin(uBoardRotY);

  vec2 shadowOffset = (-L.xz / max(0.25, L.y)) * uSlabHeight;
  vec2 localShadowP = toSlabLocalXZ(wp - shadowOffset, cb, sb);
  float sdShadow = roundedBoxSd(localShadowP, uSlabHalfSize + vec2(0.02), 0.06);
  float dropShadow = 1.0 - (1.0 - smoothstep(-0.04, 0.29, sdShadow)) * 0.54;

  vec2 localBaseP = toSlabLocalXZ(wp, cb, sb);
  float sdBase = roundedBoxSd(localBaseP, uSlabHalfSize, 0.05);
  float tightAO = 1.0 - (1.0 - smoothstep(-0.01, 0.085, sdBase)) * 0.46;
  float wideAO = 1.0 - (1.0 - smoothstep(0.0, 0.42, sdBase)) * 0.14;

  // Dynamic dual-hand (right bent arm + left stabilizing hand) shadow cast onto tabletop
  float knifeShadow = computeKnifeShadow(vWorldPos);

  float totalDirectVis = dropShadow * knifeShadow;
  float totalAmbientVis = tightAO * wideAO * (0.52 + 0.48 * knifeShadow);

  vec3 ambientCol = albedo * 0.34 * lightFalloff * totalAmbientVis;
  vec3 directCol  = albedo * (diffuseTerm - 0.34 * lightFalloff) * totalDirectVis * tightAO;
  vec3 specCol    = vec3(1.0, 0.97, 0.93) * spec * totalDirectVis * tightAO;

  vec3 finalLinear = ambientCol + directCol + specCol;
  gl_FragColor = vec4(max(finalLinear, vec3(0.0)), 1.0);
}
`;

export interface TableUniforms {
  [uniform: string]: THREE.IUniform<unknown>;
  uLightDir: THREE.IUniform<THREE.Vector3>;
  uKnifePos: THREE.IUniform<THREE.Vector3>;
  uKnifeRotY: THREE.IUniform<number>;
  uKnifeVisible: THREE.IUniform<number>;
  uWristBend: THREE.IUniform<number>;
  uForearmLag: THREE.IUniform<number>;
  uHandShadowMap: THREE.IUniform<THREE.Texture>;
  uUseHandShadow: THREE.IUniform<number>;
  uHandBounds: THREE.IUniform<THREE.Vector4>;
  uLeftHandPos: THREE.IUniform<THREE.Vector3>;
  uLeftHandRotY: THREE.IUniform<number>;
  uLeftHandVisible: THREE.IUniform<number>;
  uLeftHandShadowMap: THREE.IUniform<THREE.Texture>;
  uUseLeftHandShadow: THREE.IUniform<number>;
  uLeftHandBounds: THREE.IUniform<THREE.Vector4>;
  uBoardRotY: THREE.IUniform<number>;
  uTableMap: THREE.IUniform<THREE.Texture>;
  uHasTableMap: THREE.IUniform<number>;
  uTableUvSpan: THREE.IUniform<number>;
  uTableTexelSize: THREE.IUniform<number>;
  uTablePbrParams: THREE.IUniform<THREE.Vector4>;
  uSlabHalfSize: THREE.IUniform<THREE.Vector2>;
  uSlabHeight: THREE.IUniform<number>;
}

function createPlaceholderTexture(): THREE.DataTexture {
  const tex = new THREE.DataTexture(new Uint8Array([180, 140, 100, 255]), 1, 1, THREE.RGBAFormat);
  tex.needsUpdate = true;
  return tex;
}

export function createTableMaterial(
  sharedSlab: SlabUniforms,
): { material: THREE.ShaderMaterial; uniforms: TableUniforms; placeholderTex: THREE.DataTexture } {
  const placeholderTex = createPlaceholderTexture();
  const uniforms: TableUniforms = {
    uLightDir: sharedSlab.uLightDir,
    uKnifePos: sharedSlab.uKnifePos,
    uKnifeRotY: sharedSlab.uKnifeRotY,
    uKnifeVisible: sharedSlab.uKnifeVisible,
    uWristBend: sharedSlab.uWristBend,
    uForearmLag: sharedSlab.uForearmLag,
    uHandShadowMap: sharedSlab.uHandShadowMap,
    uUseHandShadow: sharedSlab.uUseHandShadow,
    uHandBounds: sharedSlab.uHandBounds,
    uLeftHandPos: sharedSlab.uLeftHandPos,
    uLeftHandRotY: sharedSlab.uLeftHandRotY,
    uLeftHandVisible: sharedSlab.uLeftHandVisible,
    uLeftHandShadowMap: sharedSlab.uLeftHandShadowMap,
    uUseLeftHandShadow: sharedSlab.uUseLeftHandShadow,
    uLeftHandBounds: sharedSlab.uLeftHandBounds,
    uBoardRotY: sharedSlab.uBoardRotY,
    uTableMap: { value: placeholderTex },
    uHasTableMap: { value: 0 },
    uTableUvSpan: { value: 8.6 },
    uTableTexelSize: { value: 1 / 1024 },
    uTablePbrParams: { value: new THREE.Vector4(34.0, 0.16, 0.58, 1.0) },
    uSlabHalfSize: { value: new THREE.Vector2(SLAB_HALF, SLAB_HALF) },
    uSlabHeight: { value: SLAB_HEIGHT },
  };

  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: TABLE_VERTEX,
    fragmentShader: TABLE_FRAGMENT,
  });

  return { material, uniforms, placeholderTex };
}
