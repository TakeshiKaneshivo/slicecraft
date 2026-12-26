import * as THREE from 'three';
import { resolveAssetUrl } from './assetUrl';
import type { CropRect, GridResolution, ImagePyramid } from './types';

function srgbToLinear(c: number): number {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
}

function linearToSrgbByte(v: number): number {
  const clamped = Math.max(0, Math.min(1, v));
  const srgb =
    clamped <= 0.0031308
      ? clamped * 12.92
      : 1.055 * Math.pow(clamped, 1 / 2.4) - 0.055;
  return Math.max(0, Math.min(255, Math.round(srgb * 255)));
}

/**
 * Generates a warm, high-contrast illustrative demo image (rich chocolate/amber/crimson tones)
 * so the 1x1 starting block looks like a real dark chocolate bar and reveals crisp detail.
 */
export function createDemoImage(size = 512): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  // Deep warm espresso / mahogany backdrop
  const bg = ctx.createRadialGradient(
    size * 0.52,
    size * 0.44,
    size * 0.08,
    size * 0.5,
    size * 0.5,
    size * 0.72,
  );
  bg.addColorStop(0, '#5a2d18');
  bg.addColorStop(0.55, '#33170b');
  bg.addColorStop(1, '#180904');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, size, size);

  // Subtle draped warm curtain folds
  for (let i = 0; i < 9; i++) {
    const x = (i / 8) * size;
    const g = ctx.createLinearGradient(x - 30, 0, x + 30, 0);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(0.5, 'rgba(130, 62, 24, 0.14)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - 30, 0, 60, size);
  }

  // Warm golden bokeh lights on left & top-right
  const bokehs = [
    { x: 0.13, y: 0.22, r: 0.055, a: 0.65 },
    { x: 0.19, y: 0.34, r: 0.04, a: 0.85 },
    { x: 0.1, y: 0.48, r: 0.06, a: 0.55 },
    { x: 0.18, y: 0.61, r: 0.045, a: 0.75 },
    { x: 0.86, y: 0.24, r: 0.05, a: 0.5 },
    { x: 0.9, y: 0.42, r: 0.035, a: 0.65 },
    { x: 0.84, y: 0.68, r: 0.05, a: 0.45 },
  ];
  for (const b of bokehs) {
    const gr = ctx.createRadialGradient(
      b.x * size,
      b.y * size,
      0,
      b.x * size,
      b.y * size,
      b.r * size,
    );
    gr.addColorStop(0, `rgba(255, 224, 145, ${b.a})`);
    gr.addColorStop(0.55, `rgba(245, 160, 58, ${b.a * 0.5})`);
    gr.addColorStop(1, 'rgba(245, 160, 58, 0)');
    ctx.fillStyle = gr;
    ctx.beginPath();
    ctx.arc(b.x * size, b.y * size, b.r * size, 0, Math.PI * 2);
    ctx.fill();
  }

  // Cozy illustrated Shiba Inu portrait in a festive crimson scarf & knit hat
  const cx = size * 0.52;
  const cy = size * 0.56;

  // Shoulders / crimson winter sweater
  const sweater = ctx.createLinearGradient(cx - 180, cy + 80, cx + 180, size);
  sweater.addColorStop(0, '#c8232c');
  sweater.addColorStop(0.5, '#9d141c');
  sweater.addColorStop(1, '#58090e');
  ctx.fillStyle = sweater;
  ctx.beginPath();
  ctx.ellipse(cx, size * 0.98, size * 0.37, size * 0.28, 0, Math.PI, Math.PI * 2);
  ctx.fill();

  // Golden knit scarf wrapped around neck
  const scarf = ctx.createLinearGradient(cx - 150, cy + 75, cx + 150, cy + 165);
  scarf.addColorStop(0, '#f5b942');
  scarf.addColorStop(0.5, '#d97b1e');
  scarf.addColorStop(1, '#94430b');
  ctx.fillStyle = scarf;
  ctx.beginPath();
  ctx.roundRect(cx - size * 0.24, cy + size * 0.14, size * 0.48, size * 0.14, size * 0.06);
  ctx.fill();

  // Ears (left & right triangles with warm orange-brown outer & cream inner)
  const drawEar = (dir: -1 | 1) => {
    ctx.save();
    ctx.translate(cx + dir * size * 0.17, cy - size * 0.18);
    ctx.rotate(dir * 0.32);
    const earG = ctx.createLinearGradient(-40, -70, 40, 50);
    earG.addColorStop(0, '#e08a3c');
    earG.addColorStop(1, '#8c4214');
    ctx.fillStyle = earG;
    ctx.beginPath();
    ctx.moveTo(0, -size * 0.15);
    ctx.quadraticCurveTo(dir * size * 0.1, -size * 0.02, dir * size * 0.08, size * 0.09);
    ctx.quadraticCurveTo(0, size * 0.1, -dir * size * 0.09, size * 0.06);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#f2caa0';
    ctx.beginPath();
    ctx.moveTo(0, -size * 0.09);
    ctx.lineTo(dir * size * 0.045, size * 0.05);
    ctx.lineTo(-dir * size * 0.045, size * 0.04);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  };
  drawEar(-1);
  drawEar(1);

  // Head base (warm caramel-gold fur)
  const headG = ctx.createRadialGradient(
    cx - size * 0.06,
    cy - size * 0.08,
    size * 0.04,
    cx,
    cy,
    size * 0.28,
  );
  headG.addColorStop(0, '#f7b462');
  headG.addColorStop(0.55, '#d97d32');
  headG.addColorStop(1, '#853c12');
  ctx.fillStyle = headG;
  ctx.beginPath();
  ctx.ellipse(cx, cy - size * 0.01, size * 0.255, size * 0.225, 0, 0, Math.PI * 2);
  ctx.fill();

  // Cream cheeks & lower muzzle
  const cheekG = ctx.createRadialGradient(
    cx,
    cy + size * 0.05,
    size * 0.02,
    cx,
    cy + size * 0.06,
    size * 0.23,
  );
  cheekG.addColorStop(0, '#fff5e4');
  cheekG.addColorStop(0.75, '#f2d3ad');
  cheekG.addColorStop(1, '#d9a473');
  ctx.fillStyle = cheekG;
  ctx.beginPath();
  ctx.ellipse(cx - size * 0.1, cy + size * 0.07, size * 0.145, size * 0.125, -0.15, 0, Math.PI * 2);
  ctx.ellipse(cx + size * 0.1, cy + size * 0.07, size * 0.145, size * 0.125, 0.15, 0, Math.PI * 2);
  ctx.ellipse(cx, cy + size * 0.09, size * 0.14, size * 0.11, 0, 0, Math.PI * 2);
  ctx.fill();

  // Cream eyebrow dots
  ctx.fillStyle = '#fae1be';
  ctx.beginPath();
  ctx.ellipse(cx - size * 0.085, cy - size * 0.085, size * 0.032, size * 0.02, -0.25, 0, Math.PI * 2);
  ctx.ellipse(cx + size * 0.085, cy - size * 0.085, size * 0.032, size * 0.02, 0.25, 0, Math.PI * 2);
  ctx.fill();

  // Expressive glossy eyes
  for (const dir of [-1, 1] as const) {
    const ex = cx + dir * size * 0.095;
    const ey = cy - size * 0.02;
    ctx.fillStyle = '#1b0d07';
    ctx.beginPath();
    ctx.ellipse(ex, ey, size * 0.028, size * 0.032, 0, 0, Math.PI * 2);
    ctx.fill();

    // Specular eye catchlight
    ctx.fillStyle = '#fff9f0';
    ctx.beginPath();
    ctx.arc(ex - size * 0.009, ey - size * 0.01, size * 0.01, 0, Math.PI * 2);
    ctx.fill();
  }

  // Rosy blush
  ctx.fillStyle = 'rgba(230, 92, 74, 0.32)';
  ctx.beginPath();
  ctx.ellipse(cx - size * 0.145, cy + size * 0.04, size * 0.042, size * 0.025, 0, 0, Math.PI * 2);
  ctx.ellipse(cx + size * 0.145, cy + size * 0.04, size * 0.042, size * 0.025, 0, 0, Math.PI * 2);
  ctx.fill();

  // Nose & smiling mouth
  ctx.fillStyle = '#1e0e08';
  ctx.beginPath();
  ctx.ellipse(cx, cy + size * 0.045, size * 0.038, size * 0.027, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.28)';
  ctx.beginPath();
  ctx.ellipse(cx - size * 0.01, cy + size * 0.036, size * 0.013, size * 0.007, -0.2, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = '#33170c';
  ctx.lineWidth = size * 0.012;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx, cy + size * 0.068);
  ctx.lineTo(cx, cy + size * 0.095);
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(cx - size * 0.035, cy + size * 0.095, size * 0.035, 0.15, Math.PI * 0.85);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx + size * 0.035, cy + size * 0.095, size * 0.035, Math.PI * 0.15, Math.PI * 0.85);
  ctx.stroke();

  // Festive red knit Santa/winter hat tilted on top of head
  const hatG = ctx.createLinearGradient(cx - 120, cy - 230, cx + 160, cy - 90);
  hatG.addColorStop(0, '#e32b34');
  hatG.addColorStop(0.6, '#b8151d');
  hatG.addColorStop(1, '#6e090f');
  ctx.fillStyle = hatG;
  ctx.beginPath();
  ctx.moveTo(cx - size * 0.21, cy - size * 0.17);
  ctx.bezierCurveTo(
    cx - size * 0.14,
    cy - size * 0.44,
    cx + size * 0.18,
    cy - size * 0.44,
    cx + size * 0.28,
    cy - size * 0.16,
  );
  ctx.quadraticCurveTo(cx + size * 0.05, cy - size * 0.22, cx - size * 0.21, cy - size * 0.17);
  ctx.closePath();
  ctx.fill();

  // Fluffy white hat brim
  const brimG = ctx.createLinearGradient(cx - 120, cy - 125, cx + 120, cy - 60);
  brimG.addColorStop(0, '#fffaf2');
  brimG.addColorStop(1, '#decab3');
  ctx.fillStyle = brimG;
  ctx.save();
  ctx.translate(cx - size * 0.01, cy - size * 0.17);
  ctx.rotate(0.06);
  ctx.beginPath();
  ctx.roundRect(-size * 0.23, -size * 0.048, size * 0.46, size * 0.092, size * 0.046);
  ctx.fill();
  ctx.restore();

  // Pom-pom
  const pomG = ctx.createRadialGradient(
    cx + size * 0.29,
    cy - size * 0.15,
    size * 0.01,
    cx + size * 0.305,
    cy - size * 0.13,
    size * 0.065,
  );
  pomG.addColorStop(0, '#fffdf9');
  pomG.addColorStop(0.7, '#e8d6c1');
  pomG.addColorStop(1, '#b89e82');
  ctx.fillStyle = pomG;
  ctx.beginPath();
  ctx.arc(cx + size * 0.305, cy - size * 0.13, size * 0.058, 0, Math.PI * 2);
  ctx.fill();

  return canvas;
}

export const DEFAULT_DEMO_IMAGE_URL = resolveAssetUrl('demo/default-portrait.webp');

let defaultDemoImgPromise: Promise<HTMLImageElement> | null = null;

function loadDefaultDemoImage(): Promise<HTMLImageElement> {
  if (defaultDemoImgPromise) return defaultDemoImgPromise;
  defaultDemoImgPromise = new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => {
      defaultDemoImgPromise = null;
      reject(new Error(`Failed to load default portrait: ${DEFAULT_DEMO_IMAGE_URL}`));
    };
    img.src = DEFAULT_DEMO_IMAGE_URL;
  });
  return defaultDemoImgPromise;
}

/**
 * Loads the curated photographic default portrait (/demo/default-portrait.webp) onto a square canvas,
 * falling back gracefully to the procedural illustration if offline/unavailable.
 */
export async function loadDefaultDemoCanvas(size = 512): Promise<HTMLCanvasElement> {
  try {
    const img = await loadDefaultDemoImage();
    const crop = getDefaultCenterCrop(img.naturalWidth, img.naturalHeight);
    return renderCroppedSquare(img, crop, size);
  } catch {
    return createDemoImage(size);
  }
}

/**
 * Computes default center square crop for any image dimensions.
 */
export function getDefaultCenterCrop(width: number, height: number): CropRect {
  const sizePx = Math.min(width, height);
  const srcX = (width - sizePx) / 2;
  const srcY = (height - sizePx) / 2;
  return {
    x: srcX / width,
    y: srcY / height,
    sizePx,
    srcX,
    srcY,
  };
}

/**
 * Draws the cropped square region of a source image onto a target square canvas.
 */
export function renderCroppedSquare(
  source: HTMLImageElement | HTMLCanvasElement,
  crop: CropRect,
  outSize: number,
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = outSize;
  canvas.height = outSize;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(
    source,
    crop.srcX,
    crop.srcY,
    crop.sizePx,
    crop.sizePx,
    0,
    0,
    outSize,
    outSize,
  );
  return canvas;
}

function makeDataTexture(data: Uint8Array, width: number, height: number): THREE.DataTexture {
  const tex = new THREE.DataTexture(data, width, height, THREE.RGBAFormat);
  // LinearFilter pairs with pixelArtBoxUv in slabShader.ts: razor-sharp tile interiors + anti-aliased boundaries
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.generateMipmaps = false;
  tex.flipY = false; // Row 0 = image top (-Z in our world mapping)
  tex.colorSpace = THREE.NoColorSpace; // Shader explicitly decodes sRGB -> Linear
  tex.needsUpdate = true;
  return tex;
}

function linearBufferToTexture(lin: Float32Array, width: number, height: number): THREE.DataTexture {
  const out = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    out[i * 4 + 0] = linearToSrgbByte(lin[i * 3 + 0]);
    out[i * 4 + 1] = linearToSrgbByte(lin[i * 3 + 1]);
    out[i * 4 + 2] = linearToSrgbByte(lin[i * 3 + 2]);
    out[i * 4 + 3] = 255;
  }
  return makeDataTexture(out, width, height);
}

/**
 * Downsamples horizontally by 2x (cols -> cols/2, rows unchanged) in linear light space.
 */
function downsampleCols(src: Float32Array, cols: number, rows: number): Float32Array {
  const nextCols = cols >> 1;
  const dst = new Float32Array(nextCols * rows * 3);
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < nextCols; x++) {
      const i0 = (y * cols + x * 2) * 3;
      const i1 = (y * cols + x * 2 + 1) * 3;
      const o = (y * nextCols + x) * 3;
      dst[o + 0] = 0.5 * (src[i0 + 0] + src[i1 + 0]);
      dst[o + 1] = 0.5 * (src[i0 + 1] + src[i1 + 1]);
      dst[o + 2] = 0.5 * (src[i0 + 2] + src[i1 + 2]);
    }
  }
  return dst;
}

/**
 * Downsamples vertically by 2x (rows -> rows/2, cols unchanged) in linear light space.
 */
function downsampleRows(src: Float32Array, cols: number, rows: number): Float32Array {
  const nextRows = rows >> 1;
  const dst = new Float32Array(cols * nextRows * 3);
  for (let y = 0; y < nextRows; y++) {
    for (let x = 0; x < cols; x++) {
      const i0 = ((y * 2) * cols + x) * 3;
      const i1 = ((y * 2 + 1) * cols + x) * 3;
      const o = (y * cols + x) * 3;
      dst[o + 0] = 0.5 * (src[i0 + 0] + src[i1 + 0]);
      dst[o + 1] = 0.5 * (src[i0 + 1] + src[i1 + 1]);
      dst[o + 2] = 0.5 * (src[i0 + 2] + src[i1 + 2]);
    }
  }
  return dst;
}

/**
 * Extracts exact maxGrid x maxGrid RGBA pixel bytes from a cropped square canvas.
 * Can be transferred zero-copy into an export Web Worker to build the GPU pyramid without DOM.
 */
export function extractSquareRgbaPixels(
  croppedSquareCanvas: HTMLCanvasElement,
  maxGrid: GridResolution,
): Uint8ClampedArray {
  const baseCanvas = document.createElement('canvas');
  baseCanvas.width = maxGrid;
  baseCanvas.height = maxGrid;
  const ctx = baseCanvas.getContext('2d', { willReadFrequently: true })!;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(croppedSquareCanvas, 0, 0, maxGrid, maxGrid);
  return ctx.getImageData(0, 0, maxGrid, maxGrid).data;
}

/**
 * Pure DOM-free pyramid builder (safe inside OffscreenCanvas Web Workers and main thread).
 * Builds exact linear-light average DataTextures for 1x1, 2x1, 2x2, ..., maxGrid x maxGrid.
 */
export function buildImagePyramidFromRgba(
  rgba: Uint8ClampedArray,
  maxGrid: GridResolution,
): ImagePyramid {
  let current: Float32Array = new Float32Array(maxGrid * maxGrid * 3);
  for (let i = 0; i < maxGrid * maxGrid; i++) {
    current[i * 3 + 0] = srgbToLinear(rgba[i * 4 + 0]);
    current[i * 3 + 1] = srgbToLinear(rgba[i * 4 + 1]);
    current[i * 3 + 2] = srgbToLinear(rgba[i * 4 + 2]);
  }

  const textures = new Map<string, THREE.DataTexture>();
  let cols: number = maxGrid;
  let rows: number = maxGrid;

  textures.set(`${cols}x${rows}`, linearBufferToTexture(current, cols, rows));

  // Reverse the exact cut order: undo horizontal cut (rows/2), then undo vertical cut (cols/2)
  while (cols > 1 || rows > 1) {
    // Undo horizontal cut -> cols x (rows/2)
    current = downsampleRows(current, cols, rows);
    rows >>= 1;
    textures.set(`${cols}x${rows}`, linearBufferToTexture(current, cols, rows));

    // Undo vertical cut -> (cols/2) x rows
    current = downsampleCols(current, cols, rows);
    cols >>= 1;
    textures.set(`${cols}x${rows}`, linearBufferToTexture(current, cols, rows));
  }

  return {
    maxGrid,
    textures,
    dispose: () => {
      for (const tex of textures.values()) {
        tex.dispose();
      }
      textures.clear();
    },
  };
}

/**
 * Builds the complete exact linear-light average pyramid for every binary-cut grid stage:
 * 1x1, 2x1, 2x2, 4x2, 4x4, ..., maxGrid x maxGrid.
 */
export function buildImagePyramid(
  croppedSquareCanvas: HTMLCanvasElement,
  maxGrid: GridResolution,
): ImagePyramid {
  const rgba = extractSquareRgbaPixels(croppedSquareCanvas, maxGrid);
  return buildImagePyramidFromRgba(rgba, maxGrid);
}
