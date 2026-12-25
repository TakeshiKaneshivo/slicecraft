import * as THREE from 'three';
import { KNIFE_SHADOW_GLSL } from './slabShader';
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

uniform vec2 uSlabHalfSize;
uniform float uSlabHeight;

varying vec3 vWorldPos;

${KNIFE_SHADOW_GLSL}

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

void main() {
  // Delicate, natural warm light-oak wood grain (smooth & subtle like reference tabletop)
  vec2 wp = vWorldPos.xz;

  // Fine longitudinal grain stretched smoothly along Z with gentle natural drift
  float warp = fbm(vec2(wp.x * 0.95, wp.y * 0.12));
  float fineWarp = fbm(vec2(wp.x * 3.8, wp.y * 0.35));
  float grainCoord = wp.x * 5.2 + warp * 1.9 + sin(wp.y * 0.22 + wp.x * 0.45) * 0.55;
  float rings = 0.5 + 0.5 * sin(grainCoord * 3.14159);
  rings = smoothstep(0.08, 0.92, rings);

  // Fine silky wood pore streaks
  float streaks = valueNoise(vec2(wp.x * 46.0 + fineWarp * 2.0, wp.y * 1.6));
  float microFibers = valueNoise(vec2(wp.x * 110.0, wp.y * 4.5));
  float broadPlank = fbm(vec2(wp.x * 0.32 + 2.4, wp.y * 0.10));

  // Linear-space warm blond oak palette (subtle, refined contrast)
  vec3 lightOak = vec3(0.68, 0.47, 0.27);
  vec3 midOak   = vec3(0.59, 0.39, 0.21);
  vec3 darkVein = vec3(0.49, 0.30, 0.145);

  vec3 wood = mix(midOak, lightOak, rings * 0.65 + streaks * 0.35);
  wood = mix(wood, darkVein, (1.0 - rings) * 0.12 + (1.0 - streaks) * 0.10 + (1.0 - microFibers) * 0.05);
  wood *= (0.94 + 0.12 * broadPlank);

  // Subtle top-left studio light gradient across tabletop
  float lightFalloff = 1.08 - 0.032 * (wp.x * 0.7 + wp.y * 0.55) - 0.008 * dot(wp, wp);
  wood *= clamp(lightFalloff, 0.68, 1.15);

  // Analytic soft drop shadow cast by the raised 3D slab onto y = 0
  vec3 L = normalize(uLightDir);
  vec2 shadowOffset = (-L.xz / max(0.25, L.y)) * uSlabHeight;
  float sdShadow = roundedBoxSd(wp - shadowOffset, uSlabHalfSize + vec2(0.02), 0.06);
  float dropShadow = 1.0 - (1.0 - smoothstep(-0.04, 0.26, sdShadow)) * 0.52;

  // Tight ambient-occlusion contact shadow hugging slab perimeter
  float sdBase = roundedBoxSd(wp, uSlabHalfSize, 0.05);
  float contactAO = 1.0 - (1.0 - smoothstep(0.0, 0.11, sdBase)) * 0.42;

  // Analytic soft shadow cast by the knife onto the wooden table
  float knifeShadow = computeKnifeShadow(vWorldPos);

  vec3 finalLinear = wood * dropShadow * contactAO * knifeShadow;
  gl_FragColor = vec4(finalLinear, 1.0);
}
`;

export function createTableMaterial(
  sharedLightDir: THREE.IUniform<THREE.Vector3>,
  sharedKnifePos: THREE.IUniform<THREE.Vector3>,
  sharedKnifeRotY: THREE.IUniform<number>,
  sharedKnifeVisible: THREE.IUniform<number>,
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uLightDir: sharedLightDir,
      uKnifePos: sharedKnifePos,
      uKnifeRotY: sharedKnifeRotY,
      uKnifeVisible: sharedKnifeVisible,
      uSlabHalfSize: { value: new THREE.Vector2(SLAB_HALF, SLAB_HALF) },
      uSlabHeight: { value: SLAB_HEIGHT },
    },
    vertexShader: TABLE_VERTEX,
    fragmentShader: TABLE_FRAGMENT,
  });
}
