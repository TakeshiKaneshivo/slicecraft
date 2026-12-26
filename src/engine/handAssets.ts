import * as THREE from 'three';
import { resolveAssetUrl } from './assetUrl';
import type { HandStyle } from './types';

export type HandUvBounds = readonly [
  uMin: number,
  uMax: number,
  vMin: number,
  vMax: number,
];

export interface PreprocessedHandData {
  data: Uint8Array;
  width: number;
  height: number;
  uvBounds: HandUvBounds;
}

export const FULL_HAND_UV_BOUNDS: HandUvBounds = [0, 1, 0, 1];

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
    textureUrl: resolveAssetUrl('textures/hands/glove-chef.webp'),
    shadowUrl: resolveAssetUrl('textures/hands/hand-shadow.webp'),
    leftTextureUrl: resolveAssetUrl('textures/hands/glove-left.webp'),
    leftShadowUrl: resolveAssetUrl('textures/hands/glove-left-shadow.webp'),
  },
  {
    id: 'bare-chef',
    label: '真实人手 + 实拍牛刀',
    shortLabel: '真实人手',
    vibe: '自然居家感',
    textureUrl: resolveAssetUrl('textures/hands/bare-chef.webp'),
    shadowUrl: resolveAssetUrl('textures/hands/hand-shadow.webp'),
    leftTextureUrl: resolveAssetUrl('textures/hands/bare-left.webp'),
    leftShadowUrl: resolveAssetUrl('textures/hands/bare-left-shadow.webp'),
  },
  {
    id: 'real-knife',
    label: '实拍日式牛刀（无手）',
    shortLabel: '仅实拍真刀',
    vibe: '极简无遮挡',
    textureUrl: resolveAssetUrl('textures/hands/real-knife.webp'),
    shadowUrl: resolveAssetUrl('textures/hands/real-knife-shadow.webp'),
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
const preprocessedHandCache = new Map<string, Promise<PreprocessedHandData>>();

function clamp01(v: number): number {
  return v <= 0 ? 0 : v >= 1 ? 1 : v;
}

function smoothstepRange(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function sampleBilinearRgba(
  src: Uint8ClampedArray,
  w: number,
  h: number,
  fx: number,
  fy: number,
  out: Float32Array,
): void {
  const cx = fx <= 0 ? 0 : fx >= w - 1 ? w - 1 : fx;
  const cy = fy <= 0 ? 0 : fy >= h - 1 ? h - 1 : fy;
  const x0 = cx | 0;
  const y0 = cy | 0;
  const x1 = x0 < w - 1 ? x0 + 1 : x0;
  const y1 = y0 < h - 1 ? y0 + 1 : y0;
  const tx = cx - x0;
  const ty = cy - y0;
  const w00 = (1 - tx) * (1 - ty);
  const w10 = tx * (1 - ty);
  const w01 = (1 - tx) * ty;
  const w11 = tx * ty;

  const i00 = (y0 * w + x0) * 4;
  const i10 = (y0 * w + x1) * 4;
  const i01 = (y1 * w + x0) * 4;
  const i11 = (y1 * w + x1) * 4;

  out[0] = (src[i00] * w00 + src[i10] * w10 + src[i01] * w01 + src[i11] * w11) / 255;
  out[1] =
    (src[i00 + 1] * w00 + src[i10 + 1] * w10 + src[i01 + 1] * w01 + src[i11 + 1] * w11) / 255;
  out[2] =
    (src[i00 + 2] * w00 + src[i10 + 2] * w10 + src[i01 + 2] * w01 + src[i11 + 2] * w11) / 255;
  out[3] =
    (src[i00 + 3] * w00 + src[i10 + 3] * w10 + src[i01 + 3] * w01 + src[i11 + 3] * w11) / 255;
}

function sampleBilinearAlpha(
  src: Uint8ClampedArray,
  w: number,
  h: number,
  fx: number,
  fy: number,
): number {
  const cx = fx <= 0 ? 0 : fx >= w - 1 ? w - 1 : fx;
  const cy = fy <= 0 ? 0 : fy >= h - 1 ? h - 1 : fy;
  const x0 = cx | 0;
  const y0 = cy | 0;
  const x1 = x0 < w - 1 ? x0 + 1 : x0;
  const y1 = y0 < h - 1 ? y0 + 1 : y0;
  const tx = cx - x0;
  const ty = cy - y0;
  const w00 = (1 - tx) * (1 - ty);
  const w10 = tx * (1 - ty);
  const w01 = (1 - tx) * ty;
  const w11 = tx * ty;

  return (
    (src[(y0 * w + x0) * 4 + 3] * w00 +
      src[(y0 * w + x1) * 4 + 3] * w10 +
      src[(y1 * w + x0) * 4 + 3] * w01 +
      src[(y1 * w + x1) * 4 + 3] * w11) /
    255
  );
}

/**
 * Pre-bakes the static 9-tap silhouette alpha smoothing (aSum) and inward RGB de-fringing
 * once at load time into an un-premultiplied RGBA Uint8Array, cutting both hand fragment
 * shaders from 9 anisotropic trilinear taps down to 1 tap while computing tight padded UV bounds.
 */
function preprocessHandImage(img: HTMLImageElement, isLeft: boolean): PreprocessedHandData {
  const w = img.naturalWidth || img.width;
  const h = img.naturalHeight || img.height;

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0, w, h);
  const src = ctx.getImageData(0, 0, w, h).data;

  // Pass 1: find exact tight non-empty bounding box
  let minX = w;
  let maxX = -1;
  let minY = h;
  let maxY = -1;
  for (let y = 0; y < h; y++) {
    const rowOff = y * w * 4;
    for (let x = 0; x < w; x++) {
      if (src[rowOff + x * 4 + 3] > 2) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  const out = new Uint8Array(w * h * 4);
  if (maxX < minX || maxY < minY) {
    return { data: out, width: w, height: h, uvBounds: FULL_HAND_UV_BOUNDS };
  }

  const cOff = isLeft ? 1.8 : 2.2;
  const dOff = isLeft ? 1.2 : 1.5;
  const wCenter = isLeft ? 0.24 : 0.22;
  const wDiag = isLeft ? 0.105 : 0.115;
  const wCard = isLeft ? 0.085 : 0.08;
  const rMargin = Math.ceil(cOff);

  const scanMinX = Math.max(0, minX - rMargin);
  const scanMaxX = Math.min(w - 1, maxX + rMargin);
  const scanMinY = Math.max(0, minY - rMargin);
  const scanMaxY = Math.min(h - 1, maxY + rMargin);

  const sR = new Float32Array(4);
  const sL = new Float32Array(4);
  const sD = new Float32Array(4);
  const sU = new Float32Array(4);

  const isUniformNeighborhood = (x: number, y: number, targetA: number): boolean => {
    const xL = Math.max(0, x - rMargin);
    const xR = Math.min(w - 1, x + rMargin);
    const yU = Math.max(0, y - rMargin);
    const yD = Math.min(h - 1, y + rMargin);
    for (let yy = yU; yy <= yD; yy++) {
      const row = yy * w * 4;
      for (let xx = xL; xx <= xR; xx++) {
        if (src[row + xx * 4 + 3] !== targetA) return false;
      }
    }
    return true;
  };

  for (let y = scanMinY; y <= scanMaxY; y++) {
    const handRegion = isLeft ? 1.0 : smoothstepRange(0.26, 0.30, (y + 0.5) / h);
    const rowOff = y * w * 4;

    if (handRegion <= 0.0001) {
      // Blade tip zone (v <= 0.26): copy razor-sharp original pixels untouched
      const start = rowOff + scanMinX * 4;
      const end = rowOff + (scanMaxX + 1) * 4;
      out.set(src.subarray(start, end), start);
      continue;
    }

    for (let x = scanMinX; x <= scanMaxX; x++) {
      const idx = rowOff + x * 4;
      const a0Byte = src[idx + 3];

      // Fast path for interior opaque & exterior transparent pixels (skips ~97% of 9-tap work)
      if (a0Byte === 255 && isUniformNeighborhood(x, y, 255)) {
        out[idx] = src[idx];
        out[idx + 1] = src[idx + 1];
        out[idx + 2] = src[idx + 2];
        out[idx + 3] = 255;
        continue;
      }
      if (a0Byte === 0 && isUniformNeighborhood(x, y, 0)) {
        continue;
      }

      sampleBilinearRgba(src, w, h, x + cOff, y, sR);
      sampleBilinearRgba(src, w, h, x - cOff, y, sL);
      sampleBilinearRgba(src, w, h, x, y + cOff, sD);
      sampleBilinearRgba(src, w, h, x, y - cOff, sU);

      const aDR = sampleBilinearAlpha(src, w, h, x + dOff, y + dOff);
      const aDL = sampleBilinearAlpha(src, w, h, x - dOff, y + dOff);
      const aUR = sampleBilinearAlpha(src, w, h, x + dOff, y - dOff);
      const aUL = sampleBilinearAlpha(src, w, h, x - dOff, y - dOff);

      const a0 = a0Byte / 255;
      const aSum =
        a0 * wCenter +
        (aDR + aDL + aUR + aUL) * wDiag +
        (sR[3] + sL[3] + sD[3] + sU[3]) * wCard;
      const bakedA = a0 + (aSum - a0) * handRegion;

      let r = src[idx] / 255;
      let g = src[idx + 1] / 255;
      let b = src[idx + 2] / 255;

      if (aSum < 0.98) {
        const wL = (sL[3] >= 0.95 ? 1 : 0) * Math.max(0, sL[3] - sR[3]);
        const wR = (sR[3] >= 0.95 ? 1 : 0) * Math.max(0, sR[3] - sL[3]);
        const wU = (sU[3] >= 0.95 ? 1 : 0) * Math.max(0, sU[3] - sD[3]);
        const wD = (sD[3] >= 0.95 ? 1 : 0) * Math.max(0, sD[3] - sU[3]);
        const wTot = wL + wR + wU + wD;
        if (wTot > 0.05) {
          const inR = (sL[0] * wL + sR[0] * wR + sU[0] * wU + sD[0] * wD) / wTot;
          const inG = (sL[1] * wL + sR[1] * wR + sU[1] * wU + sD[1] * wD) / wTot;
          const inB = (sL[2] * wL + sR[2] * wR + sU[2] * wU + sD[2] * wD) / wTot;
          const defringe = (1 - smoothstepRange(0.65, 0.98, aSum)) * handRegion;
          r += (inR - r) * defringe;
          g += (inG - g) * defringe;
          b += (inB - b) * defringe;
        }
      }

      out[idx] = Math.round(clamp01(r) * 255);
      out[idx + 1] = Math.round(clamp01(g) * 255);
      out[idx + 2] = Math.round(clamp01(b) * 255);
      out[idx + 3] = Math.round(clamp01(bakedA) * 255);
    }
  }

  // Generous 18px UV margin preserves all vertex deformation & bilinear border taps safely
  const padPx = 18;
  const uvBounds: HandUvBounds = [
    Math.max(0, (minX - padPx) / w),
    Math.min(1, (maxX + 1 + padPx) / w),
    Math.max(0, (minY - padPx) / h),
    Math.min(1, (maxY + 1 + padPx) / h),
  ];

  return { data: out, width: w, height: h, uvBounds };
}

function loadPreprocessedHandColor(url: string, isLeft: boolean): Promise<PreprocessedHandData> {
  const key = `${isLeft ? 'L' : 'R'}:${url}`;
  const existing = preprocessedHandCache.get(key);
  if (existing) return existing;

  const p = loadImage(url)
    .then((img) => preprocessHandImage(img, isLeft))
    .catch((err) => {
      preprocessedHandCache.delete(key);
      throw err;
    });
  preprocessedHandCache.set(key, p);
  return p;
}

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
  colorSource: HTMLImageElement | ImageBitmap | PreprocessedHandData,
  shadowSource: HTMLImageElement | ImageBitmap,
  maxAnisotropy: number,
  maxAnisoCap = 4,
): { colorTex: THREE.Texture; shadowTex: THREE.Texture } {
  const colorTex: THREE.Texture =
    'data' in colorSource
      ? new THREE.DataTexture(
          colorSource.data,
          colorSource.width,
          colorSource.height,
          THREE.RGBAFormat,
        )
      : new THREE.Texture(colorSource);
  colorTex.wrapS = THREE.ClampToEdgeWrapping;
  colorTex.wrapT = THREE.ClampToEdgeWrapping;
  colorTex.minFilter = THREE.LinearMipmapLinearFilter;
  colorTex.magFilter = THREE.LinearFilter;
  colorTex.generateMipmaps = true;
  colorTex.anisotropy = Math.min(maxAnisoCap, Math.max(1, maxAnisotropy));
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
): Promise<{
  colorData: PreprocessedHandData;
  shadowImg: HTMLImageElement;
  meta: HandPresetMeta;
}> {
  const meta = getHandPreset(style);
  const [colorData, shadowImg] = await Promise.all([
    loadPreprocessedHandColor(meta.textureUrl, false),
    loadImage(meta.shadowUrl),
  ]);
  return { colorData, shadowImg, meta };
}

export async function loadLeftHandAssetImages(
  style: HandStyle,
): Promise<{ colorData: PreprocessedHandData; shadowImg: HTMLImageElement } | null> {
  const meta = getHandPreset(style);
  if (!meta.leftTextureUrl || !meta.leftShadowUrl) {
    return null;
  }
  const [colorData, shadowImg] = await Promise.all([
    loadPreprocessedHandColor(meta.leftTextureUrl, true),
    loadImage(meta.leftShadowUrl),
  ]);
  return { colorData, shadowImg };
}

export async function createHandAssetTextures(
  style: HandStyle,
  maxAnisotropy: number,
  maxAnisoCap = 4,
): Promise<{
  colorTex: THREE.Texture;
  shadowTex: THREE.Texture;
  uvBounds: HandUvBounds;
  meta: HandPresetMeta;
}> {
  const { colorData, shadowImg, meta } = await loadHandAssetImages(style);
  const { colorTex, shadowTex } = createHandTexturesFromSources(
    colorData,
    shadowImg,
    maxAnisotropy,
    maxAnisoCap,
  );
  return { colorTex, shadowTex, uvBounds: colorData.uvBounds, meta };
}

export async function createLeftHandAssetTextures(
  style: HandStyle,
  maxAnisotropy: number,
  maxAnisoCap = 4,
): Promise<{
  colorTex: THREE.Texture;
  shadowTex: THREE.Texture;
  uvBounds: HandUvBounds;
} | null> {
  const loaded = await loadLeftHandAssetImages(style);
  if (!loaded) return null;
  const { colorTex, shadowTex } = createHandTexturesFromSources(
    loaded.colorData,
    loaded.shadowImg,
    maxAnisotropy,
    maxAnisoCap,
  );
  return { colorTex, shadowTex, uvBounds: loaded.colorData.uvBounds };
}
