import * as THREE from 'three';
import {
  HAND_RIG_CENTER_Z,
  HAND_RIG_LENGTH,
  HAND_RIG_WIDTH,
  HAND_RIG_Z_MIN,
} from './handAssets';

const HAND_RIG_VERTEX = /* glsl */ `
varying vec2 vImgUv;
varying vec3 vWorldNormal;
varying vec3 vWorldPos;

void main() {
  // PlaneGeometry rotated -PI/2 around X: uv.y = 1 at -Z (blade tip), uv.y = 0 at +Z (forearm sleeve)
  vImgUv = vec2(uv.x, 1.0 - uv.y);
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  vWorldNormal = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const HAND_RIG_FRAGMENT = /* glsl */ `
precision highp float;

uniform sampler2D uHandMap;
uniform float uHasHandMap;
uniform vec3 uLightDir;
uniform float uLiftHeight;
uniform float uPitch;
uniform float uRoll;

varying vec2 vImgUv;
varying vec3 vWorldNormal;
varying vec3 vWorldPos;

vec3 srgbToLinear(vec3 c) {
  return pow(max(c, vec3(0.0)), vec3(2.2));
}

void main() {
  if (uHasHandMap < 0.5) discard;

  vec4 raw = texture2D(uHandMap, vImgUv);
  if (raw.a < 0.015) discard;

  vec3 col = srgbToLinear(raw.rgb);

  // Subtle dynamic 3D studio shading response as hand lifts, rocks, or tilts
  vec3 N = normalize(vWorldNormal);
  vec3 L = normalize(uLightDir);
  vec3 V = normalize(cameraPosition - vWorldPos);
  vec3 H = normalize(L + V);

  float NdotL = clamp(dot(N, L), 0.25, 1.0);
  float lightMod = 0.88 + 0.16 * NdotL + 0.045 * clamp(uLiftHeight, 0.0, 1.2);
  // Subtle directional top-left sheen modulation from wrist roll & pitch rock
  float angleMod = 1.0 + clamp(uPitch * 0.10 - uRoll * 0.12, -0.07, 0.08);
  col *= lightMod * angleMod;

  // Dynamic brushed-steel glint travelling along the narrow steel blade spine when rocking/drawing
  float bladeBand = (1.0 - smoothstep(0.010, 0.026, abs(vImgUv.x - 0.5)))
                  * smoothstep(0.06, 0.10, vImgUv.y)
                  * (1.0 - smoothstep(0.38, 0.45, vImgUv.y));
  float bladeGlint = pow(max(dot(N, H), 0.0), 38.0) * 0.34 * bladeBand;
  col += vec3(1.0, 0.98, 0.94) * bladeGlint;

  gl_FragColor = vec4(max(col, vec3(0.0)), raw.a);
}
`;

export interface PhotorealHandRig {
  pivotGroup: THREE.Group;
  offsetGroup: THREE.Group;
  mesh: THREE.Mesh;
  uniforms: {
    [uniform: string]: THREE.IUniform<unknown>;
    uHandMap: THREE.IUniform<THREE.Texture>;
    uHasHandMap: THREE.IUniform<number>;
    uLightDir: THREE.IUniform<THREE.Vector3>;
    uLiftHeight: THREE.IUniform<number>;
    uPitch: THREE.IUniform<number>;
    uRoll: THREE.IUniform<number>;
  };
  placeholderTex: THREE.DataTexture;
  dispose: () => void;
}

/**
 * Builds a 2.5D slightly sculpted subdivided plane rig for the photorealistic Nano Banana
 * hand + Japanese chef knife cutout, nested inside a dual pivot group so rock-chop can
 * physically pivot around the blade tip while draw-slice glides smoothly along the cut line.
 */
export function createPhotorealHandRig(
  sharedLightDir: THREE.IUniform<THREE.Vector3>,
): PhotorealHandRig {
  const placeholderTex = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1, THREE.RGBAFormat);
  placeholderTex.needsUpdate = true;

  const geom = new THREE.PlaneGeometry(HAND_RIG_WIDTH, HAND_RIG_LENGTH, 20, 44);
  geom.rotateX(-Math.PI / 2);

  // Add subtle ergonomic 2.5D sculptural elevation:
  // - Cutting edge & blade spine sit low (y ~ 0.04..0.14)
  // - Hand back / knuckles arch gently up (y ~ 0.24..0.34)
  // - Forearm sleeve tapers cleanly back toward y ~ 0.20
  const pos = geom.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const lx = pos.getX(i);
    const rawZ = pos.getZ(i); // [-L/2, +L/2]
    const localZ = rawZ + HAND_RIG_CENTER_Z;
    const v = (localZ - HAND_RIG_Z_MIN) / HAND_RIG_LENGTH; // 0 = top, 1 = bottom sleeve

    // Cross-sectional subtle dome over the hand/blade center
    const xNorm = lx / (HAND_RIG_WIDTH * 0.5);
    const archX = Math.max(0, 1.0 - xNorm * xNorm * 2.8);

    let elevY = 0.04;
    if (v < 0.40) {
      // Blade region: rises gently from sharp tip to bolster spine
      const bt = Math.max(0, (v - 0.06) / 0.34);
      elevY = 0.03 + 0.13 * bt * archX;
    } else if (v < 0.72) {
      // Knuckles & hand dorsum volume arch
      const ht = (v - 0.40) / 0.32;
      elevY = 0.16 + 0.16 * Math.sin(ht * Math.PI) * archX;
    } else {
      // Wrist into dark charcoal sleeve cuff
      elevY = 0.18 * archX + 0.04;
    }

    pos.setXYZ(i, lx, elevY, localZ);
  }
  geom.computeVertexNormals();

  const uniforms = {
    uHandMap: { value: placeholderTex as THREE.Texture },
    uHasHandMap: { value: 0 },
    uLightDir: sharedLightDir,
    uLiftHeight: { value: 0 },
    uPitch: { value: 0 },
    uRoll: { value: 0 },
  };

  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: HAND_RIG_VERTEX,
    fragmentShader: HAND_RIG_FRAGMENT,
    transparent: true,
    depthTest: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const mesh = new THREE.Mesh(geom, mat);
  mesh.renderOrder = 10;

  // Nested groups: pivotGroup rotates at (x, y, z) + pivotZ; offsetGroup shifts mesh by -pivotZ
  const offsetGroup = new THREE.Group();
  offsetGroup.add(mesh);

  const pivotGroup = new THREE.Group();
  pivotGroup.add(offsetGroup);

  return {
    pivotGroup,
    offsetGroup,
    mesh,
    uniforms,
    placeholderTex,
    dispose: () => {
      geom.dispose();
      mat.dispose();
      placeholderTex.dispose();
    },
  };
}
