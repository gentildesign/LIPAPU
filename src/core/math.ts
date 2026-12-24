export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
export const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const invLerp = (a: number, b: number, v: number) => clamp01((v - a) / (b - a));
export const smoothstep = (a: number, b: number, v: number) => {
  const t = invLerp(a, b, v);
  return t * t * (3 - 2 * t);
};
/** Frame-rate independent exponential approach. */
export const damp = (a: number, b: number, lambda: number, dt: number) => lerp(a, b, 1 - Math.exp(-lambda * dt));
export const approach = (a: number, b: number, step: number) => (a < b ? Math.min(b, a + step) : Math.max(b, a - step));
export const wrapPi = (a: number) => {
  a = (a + Math.PI) % (2 * Math.PI);
  return a < 0 ? a + Math.PI : a - Math.PI;
};
export const dampAngle = (a: number, b: number, lambda: number, dt: number) => a + wrapPi(b - a) * (1 - Math.exp(-lambda * dt));
export const DEG = Math.PI / 180;
export const MS_TO_KT = 1.943844;
export const MS_TO_KMH = 3.6;
export const M_TO_FT = 3.28084;

/** Deterministic 32-bit hash -> [0,1). */
export function hash1(n: number): number {
  let h = Math.imul(n | 0, 0x27d4eb2d) ^ 0x9e3779b9;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
export const hash2 = (x: number, y: number, s = 0) => hash1(Math.imul(x | 0, 73856093) ^ Math.imul(y | 0, 19349663) ^ Math.imul(s | 0, 83492791));

export class Rng {
  private s: number;
  constructor(seed: number) {
    this.s = seed >>> 0 || 1;
  }
  next(): number {
    let t = (this.s += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  range(a: number, b: number) {
    return a + (b - a) * this.next();
  }
  int(n: number) {
    return Math.floor(this.next() * n);
  }
  pick<T>(a: readonly T[]): T {
    return a[this.int(a.length)];
  }
}

const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
/** 2D value noise, range 0..1, continuous. */
export function noise2(x: number, y: number, seed = 0): number {
  const xi = Math.floor(x), yi = Math.floor(y);
  const u = fade(x - xi), v = fade(y - yi);
  return lerp(lerp(hash2(xi, yi, seed), hash2(xi + 1, yi, seed), u), lerp(hash2(xi, yi + 1, seed), hash2(xi + 1, yi + 1, seed), u), v);
}
export function fbm2(x: number, y: number, oct: number, seed = 0, gain = 0.5, lac = 2.03): number {
  let a = 1, s = 0, n = 0;
  for (let i = 0; i < oct; i++) {
    s += a * noise2(x, y, seed + i * 17);
    n += a;
    a *= gain;
    x = x * lac + 11.3;
    y = y * lac - 7.7;
  }
  return s / n;
}
export function ridged2(x: number, y: number, oct: number, seed = 0): number {
  let a = 1, s = 0, n = 0, w = 1;
  for (let i = 0; i < oct; i++) {
    const r = 1 - Math.abs(noise2(x, y, seed + i * 31) * 2 - 1);
    const v = r * r * w;
    s += v * a;
    n += a;
    w = clamp01(v * 1.8);
    a *= 0.5;
    x = x * 2.05 + 3.1;
    y = y * 2.05 + 9.2;
  }
  return s / n;
}

export const forwardOf = (heading: number) => ({ x: Math.sin(heading), z: Math.cos(heading) });
export const headingOf = (dx: number, dz: number) => Math.atan2(dx, dz);
