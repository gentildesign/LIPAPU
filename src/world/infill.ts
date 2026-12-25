import { hash1 } from '@/core/math';
import type { BuildingRec, BuildingSource } from './Buildings';
import type { Road, RoadNetwork } from './RoadNetwork';

/**
 * The open map lacks many houses of the working-class districts, which left bare ground where the real city is packed.
 * Plots are laid out along the streets that have none: a row on the street, then smaller houses and extensions behind.
 * Every added footprint is flagged `fictional`; mapped buildings always win.
 */
const C = 2; // metres per occupancy cell

export interface InfillRules {
  /** How tightly a place is built, 0 = leave it as mapped, 1 = full. */
  dense: (x: number, z: number) => number;
  /** Ground that must stay clear: landmarks, airfields, water, parks. */
  taken: (x: number, z: number) => boolean;
  /** Share of new buildings with two to five floors. */
  tall: (x: number, z: number) => number;
}

export function infill(src: BuildingSource, i: number, j: number, list: BuildingRec[], roads: RoadNetwork, rules: InfillRules): BuildingRec[] {
  const S = src.size, M = 40, N = Math.ceil((S + 2 * M) / C), ox = src.x0 + i * S - M, oz = src.z0 + j * S - M, occ = new Uint8Array(N * N), out: BuildingRec[] = [];
  /** Visits the cells under a rectangle; stops as soon as `f` says so. */
  const cover = (x: number, z: number, w: number, d: number, a: number, f: (k: number) => boolean): boolean => {
    const c = Math.cos(a), s = Math.sin(a), hw = w / 2, hd = d / 2, rx = Math.abs(c) * hw + Math.abs(s) * hd, rz = Math.abs(s) * hw + Math.abs(c) * hd;
    for (let q = Math.floor((z - rz - oz) / C); q <= (z + rz - oz) / C; q++) for (let p = Math.floor((x - rx - ox) / C); p <= (x + rx - ox) / C; p++) {
      if (p < 0 || q < 0 || p >= N || q >= N) continue;
      const dx = ox + (p + 0.5) * C - x, dz = oz + (q + 0.5) * C - z;
      if (Math.abs(dx * c + dz * s) <= hw + 0.6 && Math.abs(-dx * s + dz * c) <= hd + 0.6 && f(q * N + p)) return true;
    }
    return false;
  };
  // Only where people already live: at least a dozen buildings within a hundred metres or so
  const Q = 64, W = Math.ceil(S / Q), crowd = new Uint16Array(W * W);
  for (const b of list) { const p = Math.floor((b.x - ox - M) / Q), q = Math.floor((b.z - oz - M) / Q); if (p >= 0 && q >= 0 && p < W && q < W) crowd[q * W + p]++; }
  const lived = (x: number, z: number) => { const p = Math.floor((x - ox - M) / Q), q = Math.floor((z - oz - M) / Q); let n = 0, a = 0; for (let v = -1; v <= 1; v++) for (let u = -1; u <= 1; u++) if (p + u >= 0 && q + v >= 0 && p + u < W && q + v < W) { n += crowd[(q + v) * W + p + u]; a++; } return n >= a * 2.6; };
  const mark = (v: number) => (k: number) => { occ[k] = v; return false; }, busy = (k: number) => occ[k] > 0;
  for (const b of list) cover(b.x, b.z, b.w + 1.4, b.d + 1.4, b.ang, mark(1));
  // Streets, wide enough for their pavements
  const seen = new Map<number, Road>(), cx = ox + M + S / 2, cz = oz + M + S / 2, done = new Set<string>();
  roads.forSegments(cx, cz, S / 2 + M, (r, k) => {
    const id = r.id + '_' + k;
    if (done.has(id)) return;
    done.add(id);
    const ax = r.p[k * 2], az = r.p[k * 2 + 1], bx = r.p[k * 2 + 2], bz = r.p[k * 2 + 3], L = Math.hypot(bx - ax, bz - az);
    if (r.tunnel || L < 0.1) return;
    cover((ax + bx) / 2, (az + bz) / 2, L + r.width, r.width + (r.cls <= 3 ? 9 : r.cls <= 4 ? 4 : 1.6), Math.atan2(bz - az, bx - ax), mark(2));
    if (r.cls <= 5 && !r.e) seen.set(r.id, r);
  });
  const inside = (x: number, z: number) => x >= ox + M && z >= oz + M && x < ox + M + S && z < oz + M + S, at = { x: 0, z: 0, heading: 0, e: 0 };
  // Small streets first: they give the grain of the district; the avenues then take what is left on their edges
  for (const r of [...seen.values()].sort((a, b) => b.cls - a.cls || a.id - b.id)) {
    for (const side of [-1, 1]) for (let row = 0; row < 3; row++) {
      let s = 3 + hash1(r.id * 13 + side * 7 + row) * 5, n = 0;
      while (s < r.length - 3 && n++ < 400) {
        const seed = hash1(r.id * 977 + side * 389 + row * 53 + n * 7.31), r1 = hash1(seed * 9e5 + 1), r2 = hash1(seed * 9e5 + 2), r3 = hash1(seed * 9e5 + 3), shop = r.cls <= 3 && !row, w = shop ? 11 + r1 * 13 : 7.5 + r1 * 6.5, d = shop ? 9 + r2 * 6 : 7 + r2 * 4.5;
        roads.sample(r, s + w / 2, at);
        const off = r.width / 2 + (r.cls <= 3 ? 5.4 : r.cls <= 4 ? 3 : 1.7) + d / 2 + row * 12.5 + (row ? r3 * 1.5 : r3 * 0.8), x = at.x + Math.cos(at.heading) * off * side, z = at.z - Math.sin(at.heading) * off * side, a = Math.PI / 2 - at.heading;
        s += w + 0.9 + r3 * (row ? 3.4 : 1.7);
        if (!inside(x, z) || !lived(x, z) || cover(x, z, w, d, a, busy) || rules.taken(x, z)) continue;
        const k = rules.dense(x, z);
        if (hash1(seed * 9e5 + 4) > k) continue;
        cover(x, z, w + 0.8, d + 0.8, a, mark(3));
        // Storeyed blocks with shops on the avenues, now and then two or three floors in the small streets
        const tall = hash1(seed * 9e5 + 5), type = shop ? (tall < 0.45 ? 2 : 1) : tall < rules.tall(x, z) ? 1 : 0, lv = shop ? 1 + Math.floor(tall * 3.9) : type ? 2 + Math.floor(r3 * r3 * 3.6) : 1;
        out.push({ x, z, w, d, ang: a, lv, type, seed, fictional: true, poly: null });
      }
    }
  }
  // Hearts of the blocks: whatever ground is left between the rows takes smaller houses, turned like the nearest street
  const step = 7, n = Math.floor(S / step);
  for (let q = 0; q < n; q++) for (let p = 0; p < n; p++) {
    const seed = hash1(i * 7919 + j * 104729 + q * 613 + p * 17.77), x = ox + M + (p + 0.2 + hash1(seed * 7e5) * 0.6) * step, z = oz + M + (q + 0.2 + hash1(seed * 7e5 + 1) * 0.6) * step;
    if (occ[Math.floor((z - oz) / C) * N + Math.floor((x - ox) / C)] || !lived(x, z)) continue;
    const near = roads.nearest(x, z, 75, (r) => r.cls <= 5 && !r.tunnel);
    if (!near || rules.taken(x, z) || hash1(seed * 7e5 + 2) > rules.dense(x, z) - 0.08) continue;
    const a = Math.PI / 2 - near.heading + (hash1(seed * 7e5 + 3) < 0.4 ? Math.PI / 2 : 0), big = hash1(seed * 7e5 + 4), up = hash1(seed * 7e5 + 5) < rules.tall(x, z) * 0.7;
    for (const [w, d] of [[8.5 + big * 4, 6.5 + big * 2.5], [6.4 + big, 5 + big * 0.8]]) {
      if (cover(x, z, w + 0.6, d + 0.6, a, busy)) continue;
      cover(x, z, w + 1.2, d + 1.2, a, mark(3));
      out.push({ x, z, w, d, ang: a, lv: up ? 2 + Math.floor(big * 1.8) : 1, type: up ? 1 : 0, seed, fictional: true, poly: null });
      break;
    }
  }
  return out;
}
