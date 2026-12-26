import * as THREE from 'three';
import type { HandStyle } from './types';

export interface HandPresetMeta {
  id: HandStyle;
  label: string;
  shortLabel: string;
  vibe: string;
  textureUrl: string;
  shadowUrl: string;
  leftTextureUrl?: string;
  leftShadowUrl?: string;
}

export const HAND_PRESETS: readonly HandPresetMeta[] = [
  {
    id: 'glove-chef',
    label: '黑手套主厨 + 实拍牛刀',
    shortLabel: '黑手套主厨',
    vibe: '料理大片感',
    textureUrl: '/textures/hands/glove-chef.webp',
    shadowUrl: '/textures/hands/hand-shadow.webp',
    leftTextureUrl: '/textures/hands/glove-left.webp',
    leftShadowUrl: '/textures/hands/glove-left-shadow.webp',
  },
  {
    id: 'bare-chef',
    label: '真实人手 + 实拍牛刀',
    shortLabel: '真实人手',
    vibe: '自然居家感',
    textureUrl: '/textures/hands/bare-chef.webp',
    shadowUrl: '/textures/hands/hand-shadow.webp',
    leftTextureUrl: '/textures/hands/bare-left.webp',
    leftShadowUrl: '/textures/hands/bare-left-shadow.webp',
  },
  {
    id: 'real-knife',
    label: '实拍日式牛刀（无手）',
    shortLabel: '仅实拍真刀',
    vibe: '极简无遮挡',
    textureUrl: '/textures/hands/real-knife.webp',
    shadowUrl: '/textures/hands/real-knife-shadow.webp',
  },
];

// Exact calibrated physical world-space dimensions for all 832x1488 aligned right-hand assets
// (0.0072 world units/px; ferrule at z=+1.15, blade tip at z=-2.44, extended cuff to z=+7.56)
export const HAND_RIG_WIDTH = 5.9904;
export const HAND_RIG_LENGTH = 10.7136;
export const HAND_RIG_Z_MIN = -3.1484;
export const HAND_RIG_Z_MAX = 7.5652;
export const HAND_RIG_CENTER_Z = (HAND_RIG_Z_MIN + HAND_RIG_Z_MAX) * 0.5;

// Exact calibrated physical world-space dimensions for matching 640x1144 left stabilizing hand assets
// Scaled 1:1 anatomically with bare-chef right hand (finger & palm thickness match foreground right hand);
// local origin (0, 0, 0) sits right on the curled cat-claw fingertip contact centroid (u=0.47, v=0.42).
export const LEFT_HAND_RIG_WIDTH = 5.95;
export const LEFT_HAND_RIG_LENGTH = 10.64;
export const LEFT_HAND_X_MIN = -0.47 * LEFT_HAND_RIG_WIDTH;
export const LEFT_HAND_X_MAX = 0.53 * LEFT_HAND_RIG_WIDTH;
export const LEFT_HAND_Z_MIN = -0.42 * LEFT_HAND_RIG_LENGTH;
export const LEFT_HAND_Z_MAX = 0.58 * LEFT_HAND_RIG_LENGTH;
export const LEFT_HAND_CENTER_X = (LEFT_HAND_X_MIN + LEFT_HAND_X_MAX) * 0.5;
export const LEFT_HAND_CENTER_Z = (LEFT_HAND_Z_MIN + LEFT_HAND_Z_MAX) * 0.5;

export function createHandShadowBounds(): THREE.Vector4 {
  return new THREE.Vector4(
    -HAND_RIG_WIDTH * 0.5,
    HAND_RIG_WIDTH * 0.5,
    HAND_RIG_Z_MIN,
    HAND_RIG_Z_MAX,
  );
}

export function createLeftHandShadowBounds(): THREE.Vector4 {
  return new THREE.Vector4(
    LEFT_HAND_X_MIN,
    LEFT_HAND_X_MAX,
    LEFT_HAND_Z_MIN,
    LEFT_HAND_Z_MAX,
  );
}

export function getHandPreset(id: HandStyle): HandPresetMeta {
  return HAND_PRESETS.find((p) => p.id === id) ?? HAND_PRESETS[0];
}

const imgCache = new Map<string, Promise<HTMLImageElement>>();

function loadImage(url: string): Promise<HTMLImageElement> {
  const existing = imgCache.get(url);
  if (existing) return existing;

  const p = new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => {
      imgCache.delete(url);
      reject(new Error(`Failed to load hand asset: ${url}`));
    };
    img.src = url;
  });

  imgCache.set(url, p);
  return p;
}

export function createHandTexturesFromSources(
  colorSource: HTMLImageElement | ImageBitmap,
  shadowSource: HTMLImageElement | ImageBitmap,
  maxAnisotropy: number,
): { colorTex: THREE.Texture; shadowTex: THREE.Texture } {
  const colorTex = new THREE.Texture(colorSource);
  colorTex.wrapS = THREE.ClampToEdgeWrapping;
  colorTex.wrapT = THREE.ClampToEdgeWrapping;
  colorTex.minFilter = THREE.LinearMipmapLinearFilter;
  colorTex.magFilter = THREE.LinearFilter;
  colorTex.generateMipmaps = true;
  colorTex.anisotropy = Math.min(4, Math.max(1, maxAnisotropy));
  colorTex.flipY = false;
  colorTex.colorSpace = THREE.NoColorSpace; // Shader performs exact sRGB -> Linear
  colorTex.needsUpdate = true;

  const shadowTex = new THREE.Texture(shadowSource);
  shadowTex.wrapS = THREE.ClampToEdgeWrapping;
  shadowTex.wrapT = THREE.ClampToEdgeWrapping;
  // Mipmapped trilinear filtering enables smooth 1-tap distance-dependent penumbra instead of 5-tap manual blur
  shadowTex.minFilter = THREE.LinearMipmapLinearFilter;
  shadowTex.magFilter = THREE.LinearFilter;
  shadowTex.generateMipmaps = true;
  shadowTex.flipY = false;
  shadowTex.colorSpace = THREE.NoColorSpace;
  shadowTex.needsUpdate = true;

  return { colorTex, shadowTex };
}

export async function loadHandAssetImages(
  style: HandStyle,
): Promise<{ colorImg: HTMLImageElement; shadowImg: HTMLImageElement; meta: HandPresetMeta }> {
  const meta = getHandPreset(style);
  const [colorImg, shadowImg] = await Promise.all([
    loadImage(meta.textureUrl),
    loadImage(meta.shadowUrl),
  ]);
  return { colorImg, shadowImg, meta };
}

export async function loadLeftHandAssetImages(
  style: HandStyle,
): Promise<{ colorImg: HTMLImageElement; shadowImg: HTMLImageElement } | null> {
  const meta = getHandPreset(style);
  if (!meta.leftTextureUrl || !meta.leftShadowUrl) {
    return null;
  }
  const [colorImg, shadowImg] = await Promise.all([
    loadImage(meta.leftTextureUrl),
    loadImage(meta.leftShadowUrl),
  ]);
  return { colorImg, shadowImg };
}

export async function createHandAssetTextures(
  style: HandStyle,
  maxAnisotropy: number,
): Promise<{ colorTex: THREE.Texture; shadowTex: THREE.Texture; meta: HandPresetMeta }> {
  const { colorImg, shadowImg, meta } = await loadHandAssetImages(style);
  const { colorTex, shadowTex } = createHandTexturesFromSources(colorImg, shadowImg, maxAnisotropy);
  return { colorTex, shadowTex, meta };
}

export async function createLeftHandAssetTextures(
  style: HandStyle,
  maxAnisotropy: number,
): Promise<{ colorTex: THREE.Texture; shadowTex: THREE.Texture } | null> {
  const loaded = await loadLeftHandAssetImages(style);
  if (!loaded) return null;
  return createHandTexturesFromSources(loaded.colorImg, loaded.shadowImg, maxAnisotropy);
}
