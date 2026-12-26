import * as THREE from 'three';

/**
 * Tileable periodic 3x3 Voronoi LUT (512x512 RGBA8, 16x16 periodic cells) for Rock Candy (MATERIAL_STYLE == 2).
 * Replaces 9-iteration per-pixel crystalVoronoi() loops + 2 sqrt() calls with a single texture2D() lookup.
 *
 * Channel layout:
 * - R: normalized distance to nearest Voronoi border: clamp((d2 - d1) / VORONOI_EDGE_MAX, 0, 1)
 *      (stretches [0..0.038] frost border across ~60 quantization steps for crisp, artifact-free edges)
 * - G: stable per-cell random X facet tilt seed [0..1]
 * - B: stable per-cell random Y facet tilt seed [0..1]
 * - A: 255
 */
export const VORONOI_LUT_SIZE = 512;
export const VORONOI_LUT_PERIOD = 16;
export const VORONOI_EDGE_MAX = 0.16;

let cachedLutBytes: Uint8Array | null = null;

function hash21(px: number, py: number): number {
  let x = (px * 234.34) % 1;
  if (x < 0) x += 1;
  let y = (py * 435.345) % 1;
  if (y < 0) y += 1;
  const d = x * (x + 34.23) + y * (y + 34.23);
  x += d;
  y += d;
  let r = (x * y) % 1;
  if (r < 0) r += 1;
  return r;
}

/**
 * Deterministic CPU generator (identical on main thread and inside Export Workers -> zero transfer needed).
 * Lazily computed once (~4-6ms) only when sugar-frost material is active.
 */
export function getVoronoiLutBytes(): Uint8Array {
  if (cachedLutBytes) return cachedLutBytes;

  const size = VORONOI_LUT_SIZE;
  const period = VORONOI_LUT_PERIOD;
  const cellCount = period * period;

  const ox = new Float32Array(cellCount);
  const oy = new Float32Array(cellCount);
  const h1 = new Float32Array(cellCount);
  const h2 = new Float32Array(cellCount);

  for (let cy = 0; cy < period; cy++) {
    for (let cx = 0; cx < period; cx++) {
      const idx = cy * period + cx;
      ox[idx] = hash21(cx + 1.3, cy + 1.3);
      oy[idx] = hash21(cx + 47.9, cy + 47.9);
      h1[idx] = hash21(cx + 11.7, cy + 11.7);
      h2[idx] = hash21(cx + 83.1, cy + 83.1);
    }
  }

  const out = new Uint8Array(size * size * 4);
  const invTexelsPerCell = period / size;
  const invEdgeMax = 1 / VORONOI_EDGE_MAX;
  const mask = period - 1; // period = 16 is power of two

  let ptr = 0;
  for (let py = 0; py < size; py++) {
    const wy = (py + 0.5) * invTexelsPerCell;
    const ny = Math.floor(wy);
    const fy = wy - ny;

    for (let px = 0; px < size; px++) {
      const wx = (px + 0.5) * invTexelsPerCell;
      const nx = Math.floor(wx);
      const fx = wx - nx;

      let md = 8.0;
      let md2 = 8.0;
      let bestIdx = 0;

      for (let dj = -1; dj <= 1; dj++) {
        const cy = (ny + dj) & mask;
        const rowOffset = cy * period;
        for (let di = -1; di <= 1; di++) {
          const cx = (nx + di) & mask;
          const cIdx = rowOffset + cx;
          const rx = di + ox[cIdx] - fx;
          const ry = dj + oy[cIdx] - fy;
          const d = rx * rx + ry * ry;
          if (d < md) {
            md2 = md;
            md = d;
            bestIdx = cIdx;
          } else if (d < md2) {
            md2 = d;
          }
        }
      }

      const edgeDist = Math.sqrt(md2) - Math.sqrt(md);
      const rNorm = edgeDist <= 0 ? 0 : edgeDist >= VORONOI_EDGE_MAX ? 1 : edgeDist * invEdgeMax;

      out[ptr++] = Math.round(rNorm * 255);
      out[ptr++] = Math.round(h1[bestIdx] * 255);
      out[ptr++] = Math.round(h2[bestIdx] * 255);
      out[ptr++] = 255;
    }
  }

  cachedLutBytes = out;
  return out;
}

export function createVoronoiLutTexture(): THREE.DataTexture {
  const bytes = getVoronoiLutBytes();
  const tex = new THREE.DataTexture(
    bytes,
    VORONOI_LUT_SIZE,
    VORONOI_LUT_SIZE,
    THREE.RGBAFormat,
  );
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  // Disable mipmaps so random per-cell G/B facet tilts never average down to neutral 0.5
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.flipY = false;
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}
