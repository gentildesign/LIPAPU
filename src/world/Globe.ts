import { clamp } from '@/core/math';
import { dataUrl, loadPacked } from './data';

export const GLOBE = { lon0: -9, lat0: -18, lon1: 45, lat1: 54, w: 1081, h: 1441, step: 0.05, tile: 4.5, rows: 16, cols: 12 };

/** Elevation and satellite colour of the Earth between the cities, loaded once per visit. */
export class Globe {
  private static one: Promise<Globe> | null = null;
  private imgs = new Map<string, HTMLImageElement | null>();
  private constructor(private h: Int16Array, readonly world: HTMLImageElement) {}

  static load(): Promise<Globe> {
    return (Globe.one ??= (async () => {
      const [buf, img] = await Promise.all([loadPacked('globe/height.dat'), image('globe/world.webp')]);
      const { w, h } = GLOBE, b = new Uint8Array(buf), n = w * h, o = new Int16Array(n);
      for (let j = 0; j < h; j++) { let p = 0; for (let i = 0; i < w; i++) { const k = j * w + i; p = ((p + (b[k] | (b[n + k] << 8))) << 16) >> 16; o[k] = p; } }
      return new Globe(o, img);
    })().catch((e) => { Globe.one = null; throw e; }));
  }

  /** Ground elevation in metres above the sea, smooth between samples. */
  height(lat: number, lon: number): number {
    const { w, h, lon0, lat0, step } = GLOBE, u = clamp((lon - lon0) / step, 1, w - 2.001), v = clamp((lat - lat0) / step, 1, h - 2.001), i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, H = this.h;
    // Catmull-Rom in both directions keeps the hills round at 5 km spacing
    const row = (r: number) => { const k = r * w + i, p0 = H[k - 1], p1 = H[k], p2 = H[k + 1], p3 = H[k + 2]; return p1 + 0.5 * a * (p2 - p0 + a * (2 * p0 - 5 * p1 + 4 * p2 - p3 + a * (3 * (p1 - p2) + p3 - p0))); };
    const q0 = row(j - 1), q1 = row(j), q2 = row(j + 1), q3 = row(j + 2);
    return Math.max(0, q1 + 0.5 * b * (q2 - q0 + b * (2 * q0 - 5 * q1 + 4 * q2 - q3 + b * (3 * (q1 - q2) + q3 - q0))));
  }

  /** One satellite tile; null while it loads. */
  tile(r: number, c: number, done: () => void): HTMLImageElement | null {
    if (r < 0 || c < 0 || r >= GLOBE.rows || c >= GLOBE.cols) return null;
    const k = `${r}_${c}`, t = this.imgs.get(k);
    if (t !== undefined) return t;
    this.imgs.set(k, null);
    image(`globe/t/${k}.webp`).then((im) => { this.imgs.set(k, im); done(); }).catch(() => { this.imgs.delete(k); });
    return null;
  }
}

async function image(p: string): Promise<HTMLImageElement> {
  for (let k = 0; ; k++) {
    const im = new Image();
    im.decoding = 'async';
    im.src = dataUrl(p);
    try { await im.decode(); return im; } catch (e) { if (k >= 3) throw e; await new Promise((r) => setTimeout(r, 400 * (k + 1))); }
  }
}
