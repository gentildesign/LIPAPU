import type { Scene } from '@babylonjs/core/scene';
import { RawTexture3D } from '@babylonjs/core/Materials/Textures/rawTexture3D';
import { Constants } from '@babylonjs/core/Engines/constants';

const N = 64;
let cache: Uint8Array | null = null;

const hash = (x: number, y: number, z: number, s: number) => {
  let h = Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791) ^ Math.imul(s, 0x27d4eb2d);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

/** Tileable value noise volume at period P sampled on N^3. */
function value(P: number, seed: number): Float32Array {
  const g = new Float32Array(P * P * P);
  for (let z = 0; z < P; z++) for (let y = 0; y < P; y++) for (let x = 0; x < P; x++) g[(z * P + y) * P + x] = hash(x, y, z, seed);
  const o = new Float32Array(N * N * N);
  const idx = new Int32Array(N), idx1 = new Int32Array(N), w = new Float32Array(N);
  for (let i = 0; i < N; i++) { const f = (i / N) * P, k = Math.floor(f), t = f - k; idx[i] = k; idx1[i] = (k + 1) % P; w[i] = t * t * (3 - 2 * t); }
  let q = 0;
  for (let z = 0; z < N; z++) {
    const z0 = idx[z] * P * P, z1 = idx1[z] * P * P, wz = w[z];
    for (let y = 0; y < N; y++) {
      const y0 = idx[y] * P, y1 = idx1[y] * P, wy = w[y];
      for (let x = 0; x < N; x++) {
        const a = idx[x], b = idx1[x], wx = w[x];
        const c00 = g[z0 + y0 + a] + (g[z0 + y0 + b] - g[z0 + y0 + a]) * wx, c10 = g[z0 + y1 + a] + (g[z0 + y1 + b] - g[z0 + y1 + a]) * wx;
        const c01 = g[z1 + y0 + a] + (g[z1 + y0 + b] - g[z1 + y0 + a]) * wx, c11 = g[z1 + y1 + a] + (g[z1 + y1 + b] - g[z1 + y1 + a]) * wx;
        const c0 = c00 + (c10 - c00) * wy, c1 = c01 + (c11 - c01) * wy;
        o[q++] = c0 + (c1 - c0) * wz;
      }
    }
  }
  return o;
}

/** Tileable inverted Worley noise. */
function worley(P: number, seed: number): Float32Array {
  const pt = new Float32Array(P * P * P * 3);
  for (let z = 0; z < P; z++) for (let y = 0; y < P; y++) for (let x = 0; x < P; x++) { const k = ((z * P + y) * P + x) * 3; pt[k] = hash(x, y, z, seed); pt[k + 1] = hash(x, y, z, seed + 1); pt[k + 2] = hash(x, y, z, seed + 2); }
  const o = new Float32Array(N * N * N);
  let q = 0;
  for (let z = 0; z < N; z++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const fx = (x / N) * P, fy = (y / N) * P, fz = (z / N) * P, ix = Math.floor(fx), iy = Math.floor(fy), iz = Math.floor(fz);
    let m = 9;
    for (let c = -1; c <= 1; c++) for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
      const cx = ix + a, cy = iy + b, cz = iz + c;
      const k = ((((cz + P) % P) * P + ((cy + P) % P)) * P + ((cx + P) % P)) * 3;
      const dx = cx + pt[k] - fx, dy = cy + pt[k + 1] - fy, dz = cz + pt[k + 2] - fz, d = dx * dx + dy * dy + dz * dz;
      if (d < m) m = d;
    }
    o[q++] = 1 - Math.min(1, Math.sqrt(m));
  }
  return o;
}

/** R: low-frequency cover, G: Perlin-Worley base shape, B: fine Worley erosion. */
export function buildCloudVolume(scene: Scene): RawTexture3D {
  if (!cache) {
    const v4 = value(4, 11), v8 = value(8, 23), v16 = value(16, 37), v32 = value(32, 51), w4 = worley(4, 61), w8 = worley(8, 71), w16 = worley(16, 83);
    cache = new Uint8Array(N * N * N * 4);
    for (let i = 0; i < N * N * N; i++) {
      const p = v4[i] * 0.5 + v8[i] * 0.27 + v16[i] * 0.15 + v32[i] * 0.08;
      const w = w4[i] * 0.6 + w8[i] * 0.28 + w16[i] * 0.12;
      const g = Math.max(0, Math.min(1, (p * 0.62 + w * 0.62 - 0.2) * 1.25));
      const b = w8[i] * 0.45 + w16[i] * 0.4 + v32[i] * 0.15;
      cache[i * 4] = Math.max(0, Math.min(255, (p - 0.18) * 1.55 * 255));
      cache[i * 4 + 1] = g * 255;
      cache[i * 4 + 2] = (1 - b) * 255;
      cache[i * 4 + 3] = 255;
    }
  }
  const t = new RawTexture3D(cache, N, N, N, Constants.TEXTUREFORMAT_RGBA, scene, true, false, Constants.TEXTURE_TRILINEAR_SAMPLINGMODE);
  t.wrapU = t.wrapV = t.wrapR = 1;
  return t;
}
