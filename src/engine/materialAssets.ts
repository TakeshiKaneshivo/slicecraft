import * as THREE from 'three';
import type { MaterialStyle } from './types';

export interface MaterialDetailMeta {
  id: MaterialStyle;
  textureUrl: string;
  /** World-UV repeat tiling density for 512x512 seamless macro detail map */
  tilingScale: number;
  /** Sobel micro-normal gain tuned to each material's physical micro-relief */
  normalStrength: number;
  /** Subtle high-frequency albedo micro-modulation strength (zero-mean) */
  albedoStrength: number;
  /** 1 = preserve horizontal CNC grain orientation across tiles, 0 = per-tile random 90-deg rotate */
  lockOrientation: number;
}

export const MATERIAL_DETAIL_META: Record<MaterialStyle, MaterialDetailMeta> = {
  chocolate: {
    id: 'chocolate',
    textureUrl: '/textures/materials/chocolate-macro.webp',
    tilingScale: 2.15,
    normalStrength: 0.68, // Silky tempered Belgian chocolate satin (fine micro-swirls, never lumpy!)
    albedoStrength: 0.18,
    lockOrientation: 0,
  },
  jelly: {
    id: 'jelly',
    textureUrl: '/textures/materials/jelly-macro.webp',
    tilingScale: 1.95,
    normalStrength: 0.24, // Glassy mirror-smooth outer gel surface; AI bubbles shine internally via 3D parallax!
    albedoStrength: 0.10,
    lockOrientation: 0,
  },
  'sugar-frost': {
    id: 'sugar-frost',
    textureUrl: '/textures/materials/sugar-frost-macro.webp',
    tilingScale: 2.55,
    normalStrength: 1.75,
    albedoStrength: 0.24,
    lockOrientation: 0,
  },
  ceramic: {
    id: 'ceramic',
    textureUrl: '/textures/materials/ceramic-macro.webp',
    tilingScale: 1.65,
    normalStrength: 1.35,
    albedoStrength: 0.20,
    lockOrientation: 0,
  },
  clay: {
    id: 'clay',
    textureUrl: '/textures/materials/clay-macro.webp',
    tilingScale: 2.05,
    normalStrength: 1.45,
    albedoStrength: 0.22,
    lockOrientation: 0,
  },
  'kinetic-sand': {
    id: 'kinetic-sand',
    textureUrl: '/textures/materials/kinetic-sand-macro.webp',
    tilingScale: 2.65,
    normalStrength: 2.05,
    albedoStrength: 0.30,
    lockOrientation: 0,
  },
  'metallic-candy': {
    id: 'metallic-candy',
    textureUrl: '/textures/materials/metallic-candy-macro.webp',
    tilingScale: 2.25,
    normalStrength: 1.15,
    albedoStrength: 0.26,
    lockOrientation: 1,
  },
  'jade-stone': {
    id: 'jade-stone',
    textureUrl: '/textures/materials/jade-macro.webp',
    tilingScale: 1.80,
    normalStrength: 0.72,
    albedoStrength: 0.22,
    lockOrientation: 0,
  },
};

export function getMaterialDetailMeta(style: MaterialStyle): MaterialDetailMeta {
  return MATERIAL_DETAIL_META[style] ?? MATERIAL_DETAIL_META.chocolate;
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
      reject(new Error(`Failed to load material detail asset: ${url}`));
    };
    img.src = url;
  });

  imgCache.set(url, p);
  return p;
}

export function createMaterialDetailTextureFromSource(
  source: HTMLImageElement | ImageBitmap,
  maxAnisotropy: number,
): THREE.Texture {
  const texture = new THREE.Texture(source);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = Math.min(4, Math.max(1, maxAnisotropy));
  texture.flipY = false;
  texture.colorSpace = THREE.NoColorSpace; // Linear height/detail map centered at 0.5
  texture.needsUpdate = true;
  return texture;
}

export async function loadMaterialDetailImage(
  style: MaterialStyle,
): Promise<{ img: HTMLImageElement; meta: MaterialDetailMeta }> {
  const meta = getMaterialDetailMeta(style);
  const img = await loadImage(meta.textureUrl);
  return { img, meta };
}

/**
 * Loads a 512x512 seamless zero-mean neutral-gray macro PBR detail texture for the active block material.
 * Exact 128/255 mid-gray maps to 0.0 deviation in slabShader.ts so original pixel colors stay faithful.
 */
export async function createMaterialDetailTexture(
  style: MaterialStyle,
  maxAnisotropy: number,
): Promise<{ texture: THREE.Texture; meta: MaterialDetailMeta }> {
  const { img, meta } = await loadMaterialDetailImage(style);
  const texture = createMaterialDetailTextureFromSource(img, maxAnisotropy);
  return { texture, meta };
}
