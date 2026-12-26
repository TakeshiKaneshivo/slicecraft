import * as THREE from 'three';
import { resolveAssetUrl } from './assetUrl';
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
    textureUrl: resolveAssetUrl('textures/materials/chocolate-macro.webp'),
    tilingScale: 2.10,
    normalStrength: 0.42, // Silky tempered cocoa-butter satin (G channel drives temper roughness sheen!)
    albedoStrength: 0.16,
    lockOrientation: 0,
  },
  jelly: {
    id: 'jelly',
    textureUrl: resolveAssetUrl('textures/materials/jelly-macro.webp'),
    tilingScale: 1.85,
    normalStrength: 0.08, // Mirror-smooth liquid gel surface; G/B channels drive crisp 2-layer 3D spherical bubbles!
    albedoStrength: 0.06,
    lockOrientation: 0,
  },
  'sugar-frost': {
    id: 'sugar-frost',
    textureUrl: resolveAssetUrl('textures/materials/sugar-frost-macro.webp'),
    tilingScale: 1.85,
    normalStrength: 1.15, // Angular rock-candy cleavage facets; G = frosty fractures, B = planar crystal flashes
    albedoStrength: 0.22,
    lockOrientation: 0,
  },
  ceramic: {
    id: 'ceramic',
    textureUrl: resolveAssetUrl('textures/materials/ceramic-macro.webp'),
    tilingScale: 1.55,
    normalStrength: 0.12, // Thick mirror-smooth clearcoat glaze ON TOP; G channel drives submerged ice-crackle below!
    albedoStrength: 0.14,
    lockOrientation: 0,
  },
  clay: {
    id: 'clay',
    textureUrl: resolveAssetUrl('textures/materials/clay-macro.webp'),
    tilingScale: 1.95,
    normalStrength: 1.18, // Organic thumb-pressed undulations + velvety fine mineral pores
    albedoStrength: 0.18,
    lockOrientation: 0,
  },
  'kinetic-sand': {
    id: 'kinetic-sand',
    textureUrl: resolveAssetUrl('textures/materials/kinetic-sand-macro.webp'),
    tilingScale: 2.65,
    normalStrength: 1.55, // Compacted matte silica sand granules with self-tinted micro-shadowing
    albedoStrength: 0.28,
    lockOrientation: 0,
  },
  'metallic-candy': {
    id: 'metallic-candy',
    textureUrl: resolveAssetUrl('textures/materials/metallic-candy-macro.webp'),
    tilingScale: 2.35,
    normalStrength: 0.36, // Smooth precision anodized metal; G hairline grain drives vertical anisotropic sheen
    albedoStrength: 0.24,
    lockOrientation: 1,
  },
  'jade-stone': {
    id: 'jade-stone',
    textureUrl: resolveAssetUrl('textures/materials/jade-macro.webp'),
    tilingScale: 1.45,
    normalStrength: 0.06, // Glass-smooth oil-polished exterior; G/B drive dreamy 2-depth Hetian cotton flocs!
    albedoStrength: 0.12,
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
