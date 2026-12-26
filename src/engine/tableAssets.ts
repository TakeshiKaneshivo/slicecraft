import * as THREE from 'three';
import type { TableStyle } from './types';

export type PresetTableStyle = Exclude<TableStyle, 'custom'>;

export interface TablePresetMeta {
  id: PresetTableStyle;
  label: string;
  shortLabel: string;
  vibe: string;
  textureUrl: string;
  /** (shininess, specStrength, reliefStrength, exposure) */
  pbrParams: readonly [number, number, number, number];
  /** Warm/cool studio bounce hex reflected on metallic knife underside */
  bounceHex: number;
  /** Background fallback hex while texture loads */
  bgHex: number;
}

export const TABLE_PRESETS: readonly TablePresetMeta[] = [
  {
    id: 'oak-craft',
    label: '暖橡木手工砧板',
    shortLabel: '暖橡木',
    vibe: '温润木纹 · 百搭自然',
    textureUrl: '/textures/tables/oak-craft.webp',
    pbrParams: [34.0, 0.16, 0.58, 1.0],
    bounceHex: 0xc99c68,
    bgHex: 0x5d3d22,
  },
  {
    id: 'walnut-studio',
    label: '胡桃木烘焙台',
    shortLabel: '胡桃木',
    vibe: '深褐醇厚 · 质感暗调',
    textureUrl: '/textures/tables/walnut-studio.webp',
    pbrParams: [42.0, 0.19, 0.65, 1.06],
    bounceHex: 0x62412c,
    bgHex: 0x2c1b12,
  },
  {
    id: 'carrara-marble',
    label: '意式卡拉拉大理石',
    shortLabel: '大理石',
    vibe: '亮白石纹 · 极简清爽',
    textureUrl: '/textures/tables/carrara-marble.webp',
    pbrParams: [76.0, 0.28, 0.28, 0.96],
    bounceHex: 0xdad6cf,
    bgHex: 0xbcb8b0,
  },
  {
    id: 'slate-atelier',
    label: '深灰手工岩板',
    shortLabel: '深岩板',
    vibe: '哑光岩面 · 电影大片',
    textureUrl: '/textures/tables/slate-atelier.webp',
    pbrParams: [26.0, 0.21, 0.88, 1.08],
    bounceHex: 0x43484f,
    bgHex: 0x222529,
  },
];

export const CUSTOM_TABLE_PBR: readonly [number, number, number, number] = [
  38.0, 0.17, 0.52, 1.0,
];

export function getTablePreset(id: PresetTableStyle): TablePresetMeta {
  return TABLE_PRESETS.find((p) => p.id === id) ?? TABLE_PRESETS[0];
}

// Cache decoded HTMLImageElement per URL so React StrictMode remounts stay instant
// while each SliceSceneRenderer owns & disposes its own GPU THREE.Texture cleanly.
const imageCache = new Map<string, Promise<HTMLImageElement>>();

function loadImage(url: string): Promise<HTMLImageElement> {
  const existing = imageCache.get(url);
  if (existing) return existing;

  const promise = new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => {
      imageCache.delete(url);
      reject(new Error(`Failed to load tabletop texture: ${url}`));
    };
    img.src = url;
  });

  imageCache.set(url, promise);
  return promise;
}

function configureTableTexture(tex: THREE.Texture, maxAnisotropy: number): THREE.Texture {
  tex.wrapS = THREE.MirroredRepeatWrapping;
  tex.wrapT = THREE.MirroredRepeatWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  // Camera views tabletop at ~80 deg elevation; 4x anisotropy matches 16x visually with lower sampler cost
  tex.anisotropy = Math.min(4, Math.max(1, maxAnisotropy));
  tex.flipY = false;
  // Shader performs exact sRGB -> Linear decoding to match slab & post-process pipeline
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createTableTextureFromSource(
  source: HTMLImageElement | HTMLCanvasElement | ImageBitmap,
  maxAnisotropy: number,
): THREE.Texture {
  return configureTableTexture(new THREE.Texture(source), maxAnisotropy);
}

export async function loadPresetTableImage(
  id: PresetTableStyle,
): Promise<{ img: HTMLImageElement; meta: TablePresetMeta }> {
  const meta = getTablePreset(id);
  const img = await loadImage(meta.textureUrl);
  return { img, meta };
}

export async function createPresetTableTexture(
  id: PresetTableStyle,
  maxAnisotropy: number,
): Promise<{ texture: THREE.Texture; meta: TablePresetMeta }> {
  const { img, meta } = await loadPresetTableImage(id);
  const texture = createTableTextureFromSource(img, maxAnisotropy);
  return { texture, meta };
}

export interface CustomTableAsset {
  texture: THREE.CanvasTexture;
  canvas: HTMLCanvasElement;
  bounceHex: number;
  bgHex: number;
  thumbUrl: string;
}

/**
 * Center-crops (cover) any user-uploaded tabletop photo into a 1024x1024 square canvas
 * (preventing aspect distortion) and extracts its average tabletop bounce color for the knife envMap.
 */
export function createCustomTableAsset(
  source: HTMLImageElement | HTMLCanvasElement,
  maxAnisotropy: number,
): CustomTableAsset {
  const srcW = source instanceof HTMLImageElement ? source.naturalWidth : source.width;
  const srcH = source instanceof HTMLImageElement ? source.naturalHeight : source.height;
  const side = Math.max(1, Math.min(srcW, srcH));
  const sx = (srcW - side) / 2;
  const sy = (srcH - side) / 2;

  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, sx, sy, side, side, 0, 0, size, size);

  // Extract average color via tiny 16x16 sample for physically matching metallic knife bounce
  const sampleCanvas = document.createElement('canvas');
  sampleCanvas.width = 16;
  sampleCanvas.height = 16;
  const sCtx = sampleCanvas.getContext('2d', { willReadFrequently: true })!;
  sCtx.drawImage(canvas, 0, 0, 16, 16);
  const px = sCtx.getImageData(0, 0, 16, 16).data;
  let rSum = 0;
  let gSum = 0;
  let bSum = 0;
  const count = 16 * 16;
  for (let i = 0; i < px.length; i += 4) {
    rSum += px[i];
    gSum += px[i + 1];
    bSum += px[i + 2];
  }
  const rAvg = Math.round(rSum / count);
  const gAvg = Math.round(gSum / count);
  const bAvg = Math.round(bSum / count);
  const bounceHex = (rAvg << 16) | (gAvg << 8) | bAvg;
  const bgHex =
    (Math.round(rAvg * 0.65) << 16) |
    (Math.round(gAvg * 0.65) << 8) |
    Math.round(bAvg * 0.65);

  // Compact UI thumbnail for the sidebar custom card
  const thumbCanvas = document.createElement('canvas');
  thumbCanvas.width = 128;
  thumbCanvas.height = 128;
  const tCtx = thumbCanvas.getContext('2d')!;
  tCtx.drawImage(canvas, 0, 0, 128, 128);
  const thumbUrl = thumbCanvas.toDataURL('image/jpeg', 0.82);

  const texture = new THREE.CanvasTexture(canvas);
  configureTableTexture(texture, maxAnisotropy);

  return { texture, canvas, bounceHex, bgHex, thumbUrl };
}
