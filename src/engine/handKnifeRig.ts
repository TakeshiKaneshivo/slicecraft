import * as THREE from 'three';
import {
  FULL_HAND_UV_BOUNDS,
  HAND_RIG_LENGTH,
  HAND_RIG_WIDTH,
  HAND_RIG_Z_MIN,
  LEFT_HAND_RIG_LENGTH,
  LEFT_HAND_RIG_WIDTH,
  LEFT_HAND_X_MIN,
  LEFT_HAND_Z_MIN,
  type HandUvBounds,
} from './handAssets';

const HAND_RIG_VERTEX = /* glsl */ `
uniform float uWristBend;
uniform float uForearmLag;
uniform float uIndexPress;
uniform float uGripTension;

varying vec2 vImgUv;
varying vec3 vWorldNormal;
varying vec3 vWorldPos;
varying float vPressGlow;

void main() {
  // PlaneGeometry rotated -PI/2 around X: uv.y = 1 at -Z (blade tip), uv.y = 0 at +Z (forearm sleeve)
  vec2 imgUv = vec2(uv.x, 1.0 - uv.y);
  vImgUv = imgUv;

  vec3 p = position;
  float u = imgUv.x;
  float v = imgUv.y;

  // --- ZONE 1: Index finger pressing downward & inward onto steel blade spine ---
  // Strictly zero weight on the blade spine (u <= 0.502) so cutting edge remains 100% locked!
  float idxMask = smoothstep(0.30, 0.36, v) * (1.0 - smoothstep(0.45, 0.51, v))
                * smoothstep(0.502, 0.538, u) * (1.0 - smoothstep(0.63, 0.70, u));
  p.x -= idxMask * uIndexPress * 0.11;
  p.z += idxMask * uIndexPress * 0.045;
  p.y += idxMask * uIndexPress * 0.135;
  vPressGlow = idxMask * uIndexPress;

  // --- ZONE 2: Subtle knuckle & hand-dorsum volume arch under grip force ---
  float palmMask = smoothstep(0.41, 0.49, v) * (1.0 - smoothstep(0.59, 0.66, v))
                 * smoothstep(0.42, 0.49, u) * (1.0 - smoothstep(0.67, 0.73, u));
  p.y += palmMask * uGripTension * 0.055;

  // --- ZONE 3 & 4: Anatomical Wrist Hinge (protects rigid wooden handle at u < 0.52) + Sleeve Inertia Lag ---
  float pastHandle = smoothstep(0.65, 0.72, v);
  float rightOfHandle = smoothstep(0.52, 0.57, u);
  float wristMask = smoothstep(0.54, 0.68, v) * max(pastHandle, rightOfHandle);
  float sleeveMask = smoothstep(0.66, 0.94, v);
  float bendAng = uWristBend * wristMask + uForearmLag * sleeveMask;

  vec3 n = normal;
  if (abs(bendAng) > 0.0001) {
    vec2 pivot = vec2(0.54, 3.71);
    vec2 rel = p.xz - pivot;
    float ca = cos(bendAng);
    float sa = sin(bendAng);
    p.x = pivot.x + rel.x * ca + rel.y * sa;
    p.z = pivot.y - rel.x * sa + rel.y * ca;
    // Subtle dark cotton cuff ripple during inertial follow-through
    p.y += sleeveMask * sin(uForearmLag * 4.2 + u * 7.5) * 0.036;

    // Rotate vertex normal consistently with wrist/forearm bend
    vec2 nr = vec2(n.x * ca + n.z * sa, -n.x * sa + n.z * ca);
    n = normalize(vec3(nr.x, n.y, nr.y));
  }

  // Slight normal tilt on index knuckle when actively pressing the spine
  n = normalize(n + vec3(-idxMask * uIndexPress * 0.28, 0.0, 0.0));

  vec4 wp = modelMatrix * vec4(p, 1.0);
  vWorldPos = wp.xyz;
  vWorldNormal = normalize(mat3(modelMatrix) * n);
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
uniform float uFlickFlash;
uniform float uPremultWeight;

varying vec2 vImgUv;
varying vec3 vWorldNormal;
varying vec3 vWorldPos;
varying float vPressGlow;

vec3 srgbToLinear(vec3 c) {
  vec3 clamped = max(c, vec3(0.0));
  vec3 low = clamped / 12.92;
  vec3 high = pow((clamped + vec3(0.055)) / 1.055, vec3(2.4));
  return mix(high, low, step(clamped, vec3(0.04045)));
}

void main() {
  if (uHasHandMap < 0.5) discard;

  // Evaluate screen-space derivative in uniform control flow before early discard
  float pxTexel = length(vec2(dFdx(vImgUv.x), dFdy(vImgUv.x))) * 832.0;

  // Single texture tap: 9-tap silhouette smoothing & inward RGB de-fringing are pre-baked at load time!
  vec4 raw = texture2D(uHandMap, vImgUv);
  if (raw.a < 0.008) discard;

  float handRegion = smoothstep(0.26, 0.30, vImgUv.y);
  float aaW = clamp(pxTexel * 0.11, 0.04, 0.12);
  float smoothA = smoothstep(0.56 - aaW, 0.56 + aaW, raw.a);
  float alpha = mix(raw.a, smoothA, handRegion);

  if (alpha < 0.015) discard;

  vec3 rawRgb = raw.rgb;
  vec3 col = srgbToLinear(rawRgb);

  // Subtle dynamic 3D studio shading response as hand lifts, rocks, or tilts
  vec3 N = normalize(vWorldNormal);
  vec3 L = normalize(uLightDir);
  vec3 V = normalize(cameraPosition - vWorldPos);
  vec3 H = normalize(L + V);

  float NdotL = clamp(dot(N, L), 0.25, 1.0);
  float lightMod = 0.88 + 0.16 * NdotL + 0.045 * clamp(uLiftHeight, 0.0, 1.2);
  float angleMod = 1.0 + clamp(uPitch * 0.10 - uRoll * 0.14, -0.08, 0.09);
  col *= lightMod * angleMod;

  // Subtle physically-scaled knuckle tension lift (proportional to albedo so black nitrile gloves never wash out to gray!)
  col *= 1.0 + 0.12 * vPressGlow;

  // Dynamic brushed-steel glint strictly confined to the bright narrow steel blade (never bleeding onto dark glove fingers!)
  float rawLuma = dot(rawRgb, vec3(0.299, 0.587, 0.114));
  float steelMask = smoothstep(0.22, 0.44, rawLuma);
  float bladeBand = (1.0 - smoothstep(0.006, 0.011, abs(vImgUv.x - 0.5)))
                  * smoothstep(0.055, 0.095, vImgUv.y)
                  * (1.0 - smoothstep(0.38, 0.44, vImgUv.y))
                  * steelMask;
  float glintPos = 0.22 + uRoll * 0.44 + uPitch * 0.26;
  float sweptGlint = exp(-pow((vImgUv.y - glintPos) * 10.5, 2.0));
  float baseGlint = pow(max(dot(N, H), 0.0), 36.0) * 0.34;
  float flickGlint = sweptGlint * (0.28 + 1.05 * clamp(uFlickFlash, 0.0, 1.0));
  col += vec3(1.0, 0.98, 0.94) * (baseGlint + flickGlint) * bladeBand;

  vec3 outCol = max(col, vec3(0.0));
  if (uPremultWeight > 0.0) {
    float wa = alpha * uPremultWeight;
    gl_FragColor = vec4(outCol * wa, wa);
  } else {
    gl_FragColor = vec4(outCol, alpha);
  }
}
`;

const LEFT_HAND_VERTEX = /* glsl */ `
uniform float uPinch;
uniform float uWristBend;

varying vec2 vImgUv;
varying vec3 vWorldNormal;
varying vec3 vWorldPos;

void main() {
  vec2 imgUv = vec2(uv.x, 1.0 - uv.y);
  vImgUv = imgUv;

  vec3 p = position;
  float v = imgUv.y;

  // Subtle cat-claw fingertip tuck & knuckle arch when pressing/steadying the slab
  float fingerMask = smoothstep(0.32, 0.40, v) * (1.0 - smoothstep(0.49, 0.56, v));
  float knuckleMask = smoothstep(0.44, 0.54, v) * (1.0 - smoothstep(0.62, 0.70, v));
  p.z += fingerMask * uPinch * 0.085;
  p.y -= fingerMask * uPinch * 0.035;
  p.y += knuckleMask * uPinch * 0.065;

  // Gentle organic wrist sway along forearm sleeve (v > 0.64)
  float sleeveMask = smoothstep(0.62, 0.94, v);
  float ang = uWristBend * sleeveMask;
  vec3 n = normal;
  if (abs(ang) > 0.0001) {
    vec2 pivot = vec2(0.0, 1.45);
    vec2 rel = p.xz - pivot;
    float ca = cos(ang);
    float sa = sin(ang);
    p.x = pivot.x + rel.x * ca + rel.y * sa;
    p.z = pivot.y - rel.x * sa + rel.y * ca;
    vec2 nr = vec2(n.x * ca + n.z * sa, -n.x * sa + n.z * ca);
    n = normalize(vec3(nr.x, n.y, nr.y));
  }

  vec4 wp = modelMatrix * vec4(p, 1.0);
  vWorldPos = wp.xyz;
  vWorldNormal = normalize(mat3(modelMatrix) * n);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const LEFT_HAND_FRAGMENT = /* glsl */ `
precision highp float;

uniform sampler2D uHandMap;
uniform float uHasHandMap;
uniform vec3 uLightDir;
uniform float uLiftHeight;
uniform float uOpacity;
uniform float uPremultWeight;

varying vec2 vImgUv;
varying vec3 vWorldNormal;
varying vec3 vWorldPos;

vec3 srgbToLinear(vec3 c) {
  vec3 clamped = max(c, vec3(0.0));
  vec3 low = clamped / 12.92;
  vec3 high = pow((clamped + vec3(0.055)) / 1.055, vec3(2.4));
  return mix(high, low, step(clamped, vec3(0.04045)));
}

void main() {
  if (uHasHandMap < 0.5 || uOpacity < 0.005) discard;

  // Evaluate screen-space derivative in uniform control flow before early discard
  float pxTexel = length(vec2(dFdx(vImgUv.x), dFdy(vImgUv.x))) * 640.0;

  // Single texture tap: 9-tap silhouette smoothing & inward RGB de-fringing are pre-baked at load time!
  vec4 raw = texture2D(uHandMap, vImgUv);
  if (raw.a < 0.008) discard;

  float aaW = clamp(pxTexel * 0.11, 0.04, 0.12);
  float alpha = smoothstep(0.54 - aaW, 0.54 + aaW, raw.a);

  if (alpha < 0.015) discard;

  vec3 rawRgb = raw.rgb;
  vec3 col = srgbToLinear(rawRgb);
  // Apply warm skin-tone balance ONLY to chromatic bare-skin pixels; keep neutral black nitrile & cuff accurate!
  float maxC = max(rawRgb.r, max(rawRgb.g, rawRgb.b));
  float minC = min(rawRgb.r, min(rawRgb.g, rawRgb.b));
  float skinMask = smoothstep(0.06, 0.16, maxC - minC);
  vec3 skinBalanced = pow(max(col, vec3(0.0)), vec3(1.12)) * vec3(1.07, 1.00, 0.92);
  col = mix(col, skinBalanced, skinMask);

  vec3 N = normalize(vWorldNormal);
  vec3 L = normalize(uLightDir);
  vec3 V = normalize(cameraPosition - vWorldPos);
  vec3 H = normalize(L + V);
  float NdotL = clamp(dot(N, L), 0.28, 1.0);
  float lightMod = 0.88 + 0.17 * NdotL + 0.04 * clamp(uLiftHeight, 0.0, 1.0);
  // Subtle albedo-proportional studio sheen (matches right black nitrile glove without washing it out to gray!)
  float sheen = pow(max(dot(N, H), 0.0), 32.0);
  col = col * lightMod * (1.0 + 0.12 * sheen) + vec3(1.0, 0.98, 0.96) * pow(max(dot(N, H), 0.0), 56.0) * 0.004;

  vec3 outCol = max(col, vec3(0.0));
  float outA = alpha * uOpacity;
  if (uPremultWeight > 0.0) {
    float wa = outA * uPremultWeight;
    gl_FragColor = vec4(outCol * wa, wa);
  } else {
    gl_FragColor = vec4(outCol, outA);
  }
}
`;

export type HandLocalBounds = readonly [
  xMin: number,
  xMax: number,
  zMin: number,
  zMax: number,
];

export interface PhotorealHandRig {
  pivotGroup: THREE.Group;
  offsetGroup: THREE.Group;
  mesh: THREE.Mesh;
  material: THREE.ShaderMaterial;
  uniforms: {
    [uniform: string]: THREE.IUniform<unknown>;
    uHandMap: THREE.IUniform<THREE.Texture>;
    uHasHandMap: THREE.IUniform<number>;
    uLightDir: THREE.IUniform<THREE.Vector3>;
    uLiftHeight: THREE.IUniform<number>;
    uPitch: THREE.IUniform<number>;
    uRoll: THREE.IUniform<number>;
    uWristBend: THREE.IUniform<number>;
    uForearmLag: THREE.IUniform<number>;
    uIndexPress: THREE.IUniform<number>;
    uGripTension: THREE.IUniform<number>;
    uFlickFlash: THREE.IUniform<number>;
    uPremultWeight: THREE.IUniform<number>;
  };
  placeholderTex: THREE.DataTexture;
  setUvBounds: (bounds: HandUvBounds) => void;
  getLocalBounds: () => HandLocalBounds;
  dispose: () => void;
}

export interface HelperLeftHandRig {
  group: THREE.Group;
  mesh: THREE.Mesh;
  material: THREE.ShaderMaterial;
  uniforms: {
    [uniform: string]: THREE.IUniform<unknown>;
    uHandMap: THREE.IUniform<THREE.Texture>;
    uHasHandMap: THREE.IUniform<number>;
    uLightDir: THREE.IUniform<THREE.Vector3>;
    uLiftHeight: THREE.IUniform<number>;
    uOpacity: THREE.IUniform<number>;
    uPinch: THREE.IUniform<number>;
    uWristBend: THREE.IUniform<number>;
    uPremultWeight: THREE.IUniform<number>;
  };
  placeholderTex: THREE.DataTexture;
  setUvBounds: (bounds: HandUvBounds) => void;
  getLocalBounds: () => HandLocalBounds;
  dispose: () => void;
}

const RIGHT_SEG_X = 24;
const RIGHT_SEG_Y = 48;
const LEFT_SEG_X = 16;
const LEFT_SEG_Y = 28;

/**
 * Builds a 2.5D GPU-skinned subdivided plane rig for the photorealistic right hand + Japanese chef
 * knife cutout, supporting both dual-pivot rock-chop and 4-zone soft anatomical deformation
 * (rigid blade, pressing index finger, wrist-hinged forearm, and inertial sleeve lag).
 */
export function createPhotorealHandRig(
  sharedLightDir: THREE.IUniform<THREE.Vector3>,
): PhotorealHandRig {
  const placeholderTex = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1, THREE.RGBAFormat);
  placeholderTex.needsUpdate = true;

  const geom = new THREE.PlaneGeometry(HAND_RIG_WIDTH, HAND_RIG_LENGTH, RIGHT_SEG_X, RIGHT_SEG_Y);
  geom.rotateX(-Math.PI / 2);

  let localBounds: HandLocalBounds = [
    -HAND_RIG_WIDTH * 0.5,
    HAND_RIG_WIDTH * 0.5,
    HAND_RIG_Z_MIN,
    HAND_RIG_Z_MIN + HAND_RIG_LENGTH,
  ];

  const applyUvBounds = (bounds: HandUvBounds) => {
    const [uMin, uMax, vMin, vMax] = bounds;
    const pos = geom.attributes.position as THREE.BufferAttribute;
    const uvAttr = geom.attributes.uv as THREE.BufferAttribute;
    let idx = 0;
    for (let iy = 0; iy <= RIGHT_SEG_Y; iy++) {
      const v = vMin + (vMax - vMin) * (iy / RIGHT_SEG_Y);
      const localZ = HAND_RIG_Z_MIN + v * HAND_RIG_LENGTH;
      const uvY = 1 - v;
      for (let ix = 0; ix <= RIGHT_SEG_X; ix++) {
        const u = uMin + (uMax - uMin) * (ix / RIGHT_SEG_X);
        const lx = (u - 0.5) * HAND_RIG_WIDTH;
        const xNorm = lx / (HAND_RIG_WIDTH * 0.5);
        const archX = Math.max(0, 1.0 - xNorm * xNorm * 2.8);

        let elevY = 0.04;
        if (v < 0.40) {
          const bt = Math.max(0, (v - 0.06) / 0.34);
          elevY = 0.03 + 0.13 * bt * archX;
        } else if (v < 0.72) {
          const ht = (v - 0.40) / 0.32;
          elevY = 0.16 + 0.16 * Math.sin(ht * Math.PI) * archX;
        } else {
          elevY = 0.18 * archX + 0.04;
        }

        pos.setXYZ(idx, lx, elevY, localZ);
        uvAttr.setXY(idx, u, uvY);
        idx++;
      }
    }
    pos.needsUpdate = true;
    uvAttr.needsUpdate = true;
    geom.computeVertexNormals();
    geom.computeBoundingSphere();
    localBounds = [
      (uMin - 0.5) * HAND_RIG_WIDTH,
      (uMax - 0.5) * HAND_RIG_WIDTH,
      HAND_RIG_Z_MIN + vMin * HAND_RIG_LENGTH,
      HAND_RIG_Z_MIN + vMax * HAND_RIG_LENGTH,
    ];
  };

  applyUvBounds(FULL_HAND_UV_BOUNDS);

  const uniforms: PhotorealHandRig['uniforms'] = {
    uHandMap: { value: placeholderTex as THREE.Texture },
    uHasHandMap: { value: 0 },
    uLightDir: sharedLightDir,
    uLiftHeight: { value: 0 },
    uPitch: { value: 0 },
    uRoll: { value: 0 },
    uWristBend: { value: 0 },
    uForearmLag: { value: 0 },
    uIndexPress: { value: 0 },
    uGripTension: { value: 0 },
    uFlickFlash: { value: 0 },
    uPremultWeight: { value: 0 },
  };

  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: HAND_RIG_VERTEX,
    fragmentShader: HAND_RIG_FRAGMENT,
    transparent: true,
    // 2.5D overhead hand+knife cutout always composites above slab & table via renderOrder (10 > 9 > opaque);
    // disabling depthTest prevents pitch/roll tip tilt from being clipped by the slab top plane (y = SLAB_HEIGHT).
    depthTest: false,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const mesh = new THREE.Mesh(geom, mat);
  mesh.renderOrder = 10;

  const offsetGroup = new THREE.Group();
  offsetGroup.add(mesh);

  const pivotGroup = new THREE.Group();
  pivotGroup.add(offsetGroup);

  return {
    pivotGroup,
    offsetGroup,
    mesh,
    material: mat,
    uniforms,
    placeholderTex,
    setUvBounds: applyUvBounds,
    getLocalBounds: () => localBounds,
    dispose: () => {
      geom.dispose();
      mat.dispose();
      placeholderTex.dispose();
    },
  };
}

/**
 * Builds the matching 2.5D sculpted left stabilizing hand rig (cat-claw grip + board-turn helper)
 * whose local origin sits directly on the curled fingertip contact centroid.
 */
export function createHelperHandRig(
  sharedLightDir: THREE.IUniform<THREE.Vector3>,
): HelperLeftHandRig {
  const placeholderTex = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1, THREE.RGBAFormat);
  placeholderTex.needsUpdate = true;

  const geom = new THREE.PlaneGeometry(
    LEFT_HAND_RIG_WIDTH,
    LEFT_HAND_RIG_LENGTH,
    LEFT_SEG_X,
    LEFT_SEG_Y,
  );
  geom.rotateX(-Math.PI / 2);

  let localBounds: HandLocalBounds = [
    LEFT_HAND_X_MIN,
    LEFT_HAND_X_MIN + LEFT_HAND_RIG_WIDTH,
    LEFT_HAND_Z_MIN,
    LEFT_HAND_Z_MIN + LEFT_HAND_RIG_LENGTH,
  ];

  const applyUvBounds = (bounds: HandUvBounds) => {
    const [uMin, uMax, vMin, vMax] = bounds;
    const pos = geom.attributes.position as THREE.BufferAttribute;
    const uvAttr = geom.attributes.uv as THREE.BufferAttribute;
    let idx = 0;
    for (let iy = 0; iy <= LEFT_SEG_Y; iy++) {
      const v = vMin + (vMax - vMin) * (iy / LEFT_SEG_Y);
      const localZ = LEFT_HAND_Z_MIN + v * LEFT_HAND_RIG_LENGTH;
      const uvY = 1 - v;
      for (let ix = 0; ix <= LEFT_SEG_X; ix++) {
        const u = uMin + (uMax - uMin) * (ix / LEFT_SEG_X);
        const localX = LEFT_HAND_X_MIN + u * LEFT_HAND_RIG_WIDTH;
        const xNorm = (u - 0.47) * 2.2;
        const archX = Math.max(0, 1.0 - xNorm * xNorm * 1.9);

        let elevY = 0.03;
        if (v >= 0.33 && v < 0.72) {
          // Curled fingertips touch low (y~0.03), knuckles & hand dorsum arch up to ~0.25
          const ht = (v - 0.33) / 0.39;
          elevY = 0.03 + 0.22 * Math.sin(ht * Math.PI) * archX;
        } else if (v >= 0.72) {
          // Wrist & dark charcoal sleeve cuff
          elevY = 0.14 * archX + 0.04;
        }

        pos.setXYZ(idx, localX, elevY, localZ);
        uvAttr.setXY(idx, u, uvY);
        idx++;
      }
    }
    pos.needsUpdate = true;
    uvAttr.needsUpdate = true;
    geom.computeVertexNormals();
    geom.computeBoundingSphere();
    localBounds = [
      LEFT_HAND_X_MIN + uMin * LEFT_HAND_RIG_WIDTH,
      LEFT_HAND_X_MIN + uMax * LEFT_HAND_RIG_WIDTH,
      LEFT_HAND_Z_MIN + vMin * LEFT_HAND_RIG_LENGTH,
      LEFT_HAND_Z_MIN + vMax * LEFT_HAND_RIG_LENGTH,
    ];
  };

  applyUvBounds(FULL_HAND_UV_BOUNDS);

  const uniforms: HelperLeftHandRig['uniforms'] = {
    uHandMap: { value: placeholderTex as THREE.Texture },
    uHasHandMap: { value: 0 },
    uLightDir: sharedLightDir,
    uLiftHeight: { value: 0 },
    uOpacity: { value: 1 },
    uPinch: { value: 0 },
    uWristBend: { value: 0 },
    uPremultWeight: { value: 0 },
  };

  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: LEFT_HAND_VERTEX,
    fragmentShader: LEFT_HAND_FRAGMENT,
    transparent: true,
    // Keep left stabilizing hand strictly above opaque slab & table (renderOrder = 9, beneath right hand = 10)
    // so cat-claw fingertip pinch never depth-clips into the slab top surface.
    depthTest: false,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const mesh = new THREE.Mesh(geom, mat);
  mesh.renderOrder = 9;

  const group = new THREE.Group();
  group.add(mesh);

  return {
    group,
    mesh,
    material: mat,
    uniforms,
    placeholderTex,
    setUvBounds: applyUvBounds,
    getLocalBounds: () => localBounds,
    dispose: () => {
      geom.dispose();
      mat.dispose();
      placeholderTex.dispose();
    },
  };
}
