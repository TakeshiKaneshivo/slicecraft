import * as THREE from 'three';
import type { HandStyle } from './types';

export interface HandPresetMeta {
  id: HandStyle;
  label: string;
  shortLabel: string;
  vibe: string;
  textureUrl: string;
  shadowUrl: string;
}

export const HAND_PRESETS: readonly HandPresetMeta[] = [
  {
    id: 'bare-chef',
    label: '真实人手 + 实拍牛刀',
    shortLabel: '真实人手',
    vibe: '自然居家感',
    textureUrl: '/textures/hands/bare-chef.webp',
    shadowUrl: '/textures/hands/hand-shadow.webp',
  },
  {
    id: 'glove-chef',
    label: '黑手套主厨 + 实拍牛刀',
    shortLabel: '黑手套主厨',
    vibe: '料理大片感',
    textureUrl: '/textures/hands/glove-chef.webp',
    shadowUrl: '/textures/hands/hand-shadow.webp',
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

// Exact calibrated physical world-space dimensions for all 832x1488 aligned assets
// (0.0072 world units/px; ferrule at z=+1.15, blade tip at z=-2.44, extended cuff to z=+7.56)
export const HAND_RIG_WIDTH = 5.9904;
export const HAND_RIG_LENGTH = 10.7136;
export const HAND_RIG_Z_MIN = -3.1484;
export const HAND_RIG_Z_MAX = 7.5652;
export const HAND_RIG_CENTER_Z = (HAND_RIG_Z_MIN + HAND_RIG_Z_MAX) * 0.5;

export function createHandShadowBounds(): THREE.Vector4 {
  return new THREE.Vector4(
    -HAND_RIG_WIDTH * 0.5,
    HAND_RIG_WIDTH * 0.5,
    HAND_RIG_Z_MIN,
    HAND_RIG_Z_MAX,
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

export async function createHandAssetTextures(
  style: HandStyle,
  maxAnisotropy: number,
): Promise<{ colorTex: THREE.Texture; shadowTex: THREE.Texture; meta: HandPresetMeta }> {
  const meta = getHandPreset(style);
  const [colorImg, shadowImg] = await Promise.all([
    loadImage(meta.textureUrl),
    loadImage(meta.shadowUrl),
  ]);

  const colorTex = new THREE.Texture(colorImg);
  colorTex.wrapS = THREE.ClampToEdgeWrapping;
  colorTex.wrapT = THREE.ClampToEdgeWrapping;
  colorTex.minFilter = THREE.LinearMipmapLinearFilter;
  colorTex.magFilter = THREE.LinearFilter;
  colorTex.generateMipmaps = true;
  colorTex.anisotropy = Math.min(16, Math.max(1, maxAnisotropy));
  colorTex.flipY = false;
  colorTex.colorSpace = THREE.NoColorSpace; // Shader performs exact sRGB -> Linear
  colorTex.needsUpdate = true;

  const shadowTex = new THREE.Texture(shadowImg);
  shadowTex.wrapS = THREE.ClampToEdgeWrapping;
  shadowTex.wrapT = THREE.ClampToEdgeWrapping;
  shadowTex.minFilter = THREE.LinearFilter;
  shadowTex.magFilter = THREE.LinearFilter;
  shadowTex.generateMipmaps = false;
  shadowTex.flipY = false;
  shadowTex.colorSpace = THREE.NoColorSpace;
  shadowTex.needsUpdate = true;

  return { colorTex, shadowTex, meta };
}
