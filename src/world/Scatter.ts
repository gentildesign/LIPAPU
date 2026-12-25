import type { Scene } from '@babylonjs/core/scene';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { Kit } from '@/engine/Geo';
import type { Materials } from '@/engine/Materials';
import { atmo } from '@/weather/atmosphere';
import { hash2, noise2 } from '@/core/math';
import { InstancePool, MatrixList } from './InstancePool';
import { buildFlora, buildGrass, TREE_MIX, type Climate, type TreeName } from './Flora';
import type { BuildingRec } from './Buildings';
import type { RoadNetwork } from './RoadNetwork';
import type { RoadChunk } from './RoadField';

const CELL = 256, G = 4, N = CELL / G;

export type PropKind = TreeName | 'lamp' | 'stall' | 'umbrella' | 'pole';
const TREES: TreeName[] = ['mango', 'shade', 'palm', 'bush', 'flame', 'banana', 'oilpalm'];

/** Trees, street furniture and market stalls, kept off roads and buildings by a small occupancy raster per cell. */
export class Scatter {
  readonly pools: Record<PropKind, InstancePool>;
  /** Grass tufts in 64 m sub-cells, so that only those around the camera are drawn. */
  readonly grass: InstancePool;
  private done = new Map<number, true>();
  /** Occupancy of the cell being filled. */
  private occ: Uint8Array = new Uint8Array(N * N);
  /** Cells waiting for their plants: filling one takes several milliseconds, so it is spread over the frames. */
  private jobs = new Map<number, Generator<void>>();
  /** Open ground of each filled cell, kept to grow the grass when the camera comes close to it. */
  private fields = new Map<number, { x0: number; z0: number; occ: Uint8Array; left: number }>();
  /** Trees per hectare at a point, 0..1 multiplier. */
  density: (x: number, z: number) => number = () => 1;
  avoid: ((x: number, z: number) => boolean) | null = null;
  markets: { x: number; z: number; r: number }[] = [];

  constructor(scene: Scene, mats: Materials, private radius: number, private roads: RoadNetwork | null, private height: (x: number, z: number) => number, private climate: Climate = 'tropical') {
    const F = buildFlora(scene, mats, climate), treeDistance = radius, near = Math.min(260, treeDistance * 0.4);
    const pool = (k: TreeName, r = treeDistance) => new InstancePool(F[k]?.near ?? [], F[k]?.far ?? [], near, r);
    const kit = (name: string, fn: (k: Kit) => void): Mesh[] => { const k = new Kit(); fn(k); return k.build(name, scene, (m) => this.mat(mats, m)); };
    const lampG = (seg: number) => (k: Kit) => {
      const m = k.to('steel');
      m.cyl(0, -0.3, 0, 0.11, 8.3, seg, 0.07);
      m.beam([0, 7.9, 0], [0, 8.5, 1.9], 0.08);
      m.box(0, 8.38, 2.1, 0.26, 0.12, 0.75);
      k.to('lamp').box(0, 8.33, 2.1, 0.2, 0.06, 0.6);
    };
    this.grass = new InstancePool([buildGrass(scene, mats)], [], 140, 140);
    this.pools = {
      mango: pool('mango'), shade: pool('shade'), palm: pool('palm'), bush: pool('bush', near * 1.4), flame: pool('flame'), banana: pool('banana', near * 2), oilpalm: pool('oilpalm'),
      lamp: new InstancePool(kit('lampN', lampG(8)), kit('lampF', lampG(4)), 160, Math.min(1400, treeDistance * 1.3)),
      stall: new InstancePool(kit('stall', (k) => {
        const w = k.to('wood'), c = k.to('tarp');
        for (const [x, z] of [[-1.1, -0.8], [1.1, -0.8], [-1.1, 0.8], [1.1, 0.8]]) w.box(x, -0.1, z, 0.07, z < 0 ? 2.45 : 2.15, 0.07);
        c.quad([-1.45, 2.42, -1.1], [1.45, 2.42, -1.1], [1.45, 2.05, 1.25], [-1.45, 2.05, 1.25], [0, 1, 0]);
        c.quad([-1.45, 2.4, -1.1], [1.45, 2.4, -1.1], [1.45, 2.03, 1.25], [-1.45, 2.03, 1.25], [0, -1, 0]);
        w.box(0, 0.75, 0.35, 2.3, 0.06, 0.95);
        const goods = ['fruitR', 'fruitG', 'fruitY', 'fruitG', 'fruitR'];
        for (let i = 0; i < 5; i++) for (let j = 0; j < 2; j++) k.to(goods[(i + j * 2) % 5]).sphere([-0.9 + i * 0.45, 0.88, 0.15 + j * 0.42], 0.17, 7, 0.7);
      }), [], 190, 190),
      umbrella: new InstancePool(kit('umb', (k) => { k.to('wood').cyl(0, 0, 0, 0.03, 2.3, 5); k.to('tarpB').lathe([[1.35, 2.0], [0, 2.5]], 0, 0, 10); k.to('tarpB').lathe([[0, 2.48], [1.35, 1.98]], 0, 0, 10); k.to('wood').box(0.2, 0.55, 0.2, 1, 0.05, 0.7); for (const x of [-0.2, 0.6]) k.to('wood').box(x, 0, 0.2, 0.05, 0.55, 0.5); k.to('fruitY').box(0.2, 0.6, 0.2, 0.7, 0.16, 0.4); }), [], 190, 190),
      pole: new InstancePool(kit('pole', (k) => { k.to('wood').cyl(0, -0.3, 0, 0.12, 8.3, 6, 0.09); k.to('wood').box(0, 7.4, 0, 1.5, 0.1, 0.1); for (const x of [-0.6, 0, 0.6]) k.to('steel').cyl(x, 7.5, 0, 0.05, 0.18, 5); }), [], 420, 420),
    };
  }

  private mat(M: Materials, n: string) {
    switch (n) {
      case 'steel': return M.pbr('pSteel', '#7f8588', 0.5, 0.7);
      case 'lamp': return M.lamp('pLamp', '#ffb668', () => 0.05 + atmo.night * 9);
      case 'wood': return M.pbr('pWood', '#6b5038', 0.95);
      case 'tarp': return M.pbr('pTarp', '#2f6fb3', 0.85);
      case 'tarpB': return M.pbr('pTarpB', '#d8502c', 0.85);
      case 'fruitR': return M.pbr('pFruitR', '#c8321e', 0.6);
      case 'fruitG': return M.pbr('pFruitG', '#4c8a2b', 0.7);
      default: return M.pbr('pFruitY', '#e3b32a', 0.6);
    }
  }

  roadChunk(key: number, c: RoadChunk | null) {
    if (!c) return this.pools.lamp.remove(key);
    const L = new MatrixList();
    let x = 0, z = 0;
    for (const l of c.lamps) { L.add(l.x, l.y, l.z, l.heading); x += l.x; z += l.z; }
    if (c.lamps.length) this.pools.lamp.set(key, x / c.lamps.length, z / c.lamps.length, L.done());
  }

  private stamp(x0: number, z0: number, x: number, z: number, r: number, v: number) {
    const i0 = Math.max(0, Math.floor((x - r - x0) / G)), i1 = Math.min(N - 1, Math.floor((x + r - x0) / G)), j0 = Math.max(0, Math.floor((z - r - z0) / G)), j1 = Math.min(N - 1, Math.floor((z + r - z0) / G));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (Math.hypot(x0 + (i + 0.5) * G - x, z0 + (j + 0.5) * G - z) < r + 1.4) this.occ[j * N + i] = Math.max(this.occ[j * N + i], v);
  }

  /** Fills one 256 m cell once its buildings are known. */
  cell(ci: number, cj: number, buildings: BuildingRec[] | null) {
    const key = (ci + 2048) * 8192 + cj + 2048;
    if (!buildings) {
      this.jobs.delete(key);
      this.fields.delete(key);
      if (this.done.delete(key)) { for (const k of [...TREES, 'stall', 'umbrella', 'pole'] as const) this.pools[k].remove(key); for (let q = 0; q < 16; q++) this.grass.remove(key * 16 + q); }
      return;
    }
    if (this.done.has(key)) return;
    this.done.set(key, true);
    this.jobs.set(key, this.fill(key, ci, cj, buildings));
  }
  /** Plants what is waiting, for at most `ms` milliseconds. */
  work(x: number, z: number, agl: number, ms: number) {
    const end = performance.now() + ms;
    for (const [key, g] of this.jobs) {
      for (;;) { if (g.next().done) { this.jobs.delete(key); break; } if (performance.now() > end) return; }
      if (performance.now() > end) return;
    }
    // Grass is drawn within 140 m only: it is sown just ahead of the camera
    if (agl > 220 || this.climate === 'temperate') return;
    for (const [key, f] of this.fields) {
      if (!f.left || Math.abs(f.x0 + CELL / 2 - x) > CELL / 2 + 230 || Math.abs(f.z0 + CELL / 2 - z) > CELL / 2 + 230) continue;
      for (let q = 0; q < 16; q++) {
        if (!(f.left & (1 << q)) || Math.hypot(f.x0 + ((q % 4) + 0.5) * 64 - x, f.z0 + (Math.floor(q / 4) + 0.5) * 64 - z) > 230) continue;
        f.left &= ~(1 << q);
        this.grassPatch(key, f.x0, f.z0, q, f.occ);
        if (performance.now() > end) return;
      }
    }
  }
  get idle() {
    return this.jobs.size === 0;
  }
  private *fill(key: number, ci: number, cj: number, buildings: BuildingRec[]): Generator<void> {
    const occ = new Uint8Array(N * N);
    const x0 = ci * CELL, z0 = cj * CELL, cx = x0 + CELL / 2, cz = z0 + CELL / 2;
    this.occ = occ;
    this.roads?.forSegments(cx, cz, CELL / 2 + 10, (r, k) => {
      if (r.tunnel) return;
      const ax = r.p[k * 2], az = r.p[k * 2 + 1], bx = r.p[k * 2 + 2], bz = r.p[k * 2 + 3], L = Math.hypot(bx - ax, bz - az), n = Math.ceil(L / 3) || 1;
      for (let i = 0; i <= n; i++) this.stamp(x0, z0, ax + ((bx - ax) * i) / n, az + ((bz - az) * i) / n, r.width / 2 + 0.8, 2);
    });
    for (const b of buildings) {
      const ca = Math.cos(b.ang), sa = Math.sin(b.ang), nu = Math.ceil(b.w / 4), nv = Math.ceil(b.d / 4);
      for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) { const u = (i / nu - 0.5) * b.w, v = (j / nv - 0.5) * b.d; this.stamp(x0, z0, b.x + u * ca - v * sa, b.z + u * sa + v * ca, 1.6, 1); }
    }
    yield;
    const L: Record<string, MatrixList> = { stall: new MatrixList(), umbrella: new MatrixList(), pole: new MatrixList() };
    for (const k of TREES) L[k] = new MatrixList();
    const mix = TREE_MIX[this.climate], has = (k: TreeName) => mix.some(([n]) => n === k);
    const S = 9, M = Math.floor(CELL / S);
    for (let j = 0; j < M; j++) { if (j % 7 === 6) yield; for (let i = 0; i < M; i++) {
      const gi = ci * M + i, gj = cj * M + j, h = hash2(gi, gj, 1), x = x0 + (i + 0.15 + hash2(gi, gj, 2) * 0.7) * S, z = z0 + (j + 0.15 + hash2(gi, gj, 3) * 0.7) * S;
      const oi = Math.min(N - 1, Math.floor((x - x0) / G)), oj = Math.min(N - 1, Math.floor((z - z0) / G));
      if (occ[oj * N + oi]) continue;
      const den = this.density(x, z) * (0.25 + noise2(x * 0.011, z * 0.011, 5) * 1.4);
      if (h > den * 0.30) { if (h > 0.93 && den > 0.05 && !this.avoid?.(x, z)) L.bush.add(x, this.height(x, z), z, h * 90, 0.7 + hash2(gi, gj, 6)); continue; }
      if (this.avoid?.(x, z)) continue;
      const y = this.height(x, z);
      if (y < 0.8) continue;
      const t = hash2(gi, gj, 4), s = 0.62 + hash2(gi, gj, 5) * 0.62, u = hash2(gi, gj, 7);
      let k: TreeName = 'bush', acc = 0;
      for (const [n, p] of mix) { acc += p; if (t < acc) { k = n; break; } }
      // Bananas grow in the yards beside houses, flame trees line the streets
      let nearB = false, nearR = false;
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { const v = occ[Math.min(N - 1, Math.max(0, oj + dj)) * N + Math.min(N - 1, Math.max(0, oi + di))]; nearB ||= v === 1; nearR ||= v === 2; }
      if (nearB && u < 0.4 && has('banana')) k = 'banana';
      else if (nearR && u > 0.86 && has('flame')) k = 'flame';
      L[k].add(x, y, z, t * 97, k === 'shade' ? s * 0.85 : k === 'banana' ? 0.75 + s * 0.35 : s, k === 'banana' ? 0.75 + s * 0.35 : s);
    } }
    yield;
    // Vendors along busy streets and dense stalls around markets; wooden power poles on side streets
    if (this.climate !== 'temperate') this.roads?.forSegments(cx, cz, CELL / 2, (r, k) => {
      if (r.tunnel || r.e || r.cls === 0 || r.cls > 5) return;
      const ax = r.p[k * 2], az = r.p[k * 2 + 1], bx = r.p[k * 2 + 2], bz = r.p[k * 2 + 3], len = Math.hypot(bx - ax, bz - az), hx = (bx - ax) / len, hz = (bz - az) / len;
      for (let v = Math.ceil(r.s[k] / 7) * 7; v < r.s[k] + len; v += 7) {
        const t = (v - r.s[k]) / len, side = hash2(r.id, v, 1) < 0.5 ? -1 : 1, off = r.width / 2 + 2.3, x = ax + (bx - ax) * t + hz * off * side, z = az + (bz - az) * t - hx * off * side;
        if (x < x0 || x >= x0 + CELL || z < z0 || z >= z0 + CELL) continue;
        if (r.cls >= 3 && Math.round(v / 7) % 6 === 0) L.pole.add(x - hz * side * 1.2, this.height(x, z), z + hx * side * 1.2, Math.atan2(hx, hz));
        let p = r.cls <= 3 ? 0.055 : 0.012;
        for (const m of this.markets) if (Math.hypot(m.x - x, m.z - z) < m.r + 140) p = 0.62;
        if (hash2(r.id, v, 2) > p || this.avoid?.(x, z)) continue;
        const oi = Math.floor((x - x0) / G), oj = Math.floor((z - z0) / G);
        if (occ[oj * N + oi] === 1) continue;
        L[hash2(r.id, v, 3) < 0.6 ? 'stall' : 'umbrella'].add(x, this.height(x, z) + (r.cls <= 3 && r.paved ? 0.12 : 0), z, Math.atan2(-hz * side, hx * side));
      }
    });
    yield;
    for (const k in L) this.pools[k as PropKind].set(key, cx, cz, L[k].done());
    if (this.climate !== 'temperate') this.fields.set(key, { x0, z0, occ, left: 0xffff });
  }

  /** Grass in patches on open ground: yards, verges, wasteland, airfield margins. Never on roads or under buildings. */
  private grassPatch(key: number, x0: number, z0: number, q: number, occ: Uint8Array) {
    const Q = 64, S = 2.2, M = Math.floor(Q / S);
    const qx = x0 + (q % 4) * Q, qz = z0 + Math.floor(q / 4) * Q, L = new MatrixList(), den = this.density(qx + Q / 2, qz + Q / 2) * 0.25;
    // The avoidance test is costly: run it per tuft only where a coarse look finds something to avoid
    let check = false;
    for (let v = 0; v <= 4 && !check; v++) for (let u = 0; u <= 4 && !check; u++) check = !!this.avoid?.(qx + u * 16, qz + v * 16);
    for (let j = 0; j < M; j++) for (let i = 0; i < M; i++) {
      const gi = Math.round(qx / S) + i, gj = Math.round(qz / S) + j, x = qx + (i + hash2(gi, gj, 21)) * S, z = qz + (j + hash2(gi, gj, 22)) * S;
      const oi = Math.min(N - 1, Math.floor((x - x0) / G)), oj = Math.min(N - 1, Math.floor((z - z0) / G));
      if (occ[oj * N + oi]) continue;
      const p = noise2(x * 0.045, z * 0.045, 23) * 1.5 - 0.45 + den;
      if (hash2(gi, gj, 24) > p || (check && this.avoid?.(x, z))) continue;
      const y = this.height(x, z);
      if (y < 0.8) continue;
      const s = 0.55 + hash2(gi, gj, 25) * 0.5;
      L.add(x, y - 0.05, z, hash2(gi, gj, 26) * 6.28, s, s * (0.7 + hash2(gi, gj, 27) * 0.7));
    }
    this.grass.set(key * 16 + q, qx + Q / 2, qz + Q / 2, L.done());
  }

  private empties = new Map<number, [number, number]>();
  /** Vegetation for cells that have no building tile: one per call, nearest first. */
  fillEmpty(x: number, z: number, isEmpty: (ci: number, cj: number) => boolean) {
    const R = this.radius, k = Math.ceil(R / CELL), c0 = Math.floor(x / CELL), c1 = Math.floor(z / CELL);
    let best = R, bi = 0, bj = 0;
    for (let i = c0 - k; i <= c0 + k; i++) for (let j = c1 - k; j <= c1 + k; j++) {
      const d = Math.hypot((i + 0.5) * CELL - x, (j + 0.5) * CELL - z);
      if (d < best && !this.empties.has((i + 2048) * 8192 + j + 2048) && isEmpty(i, j)) { best = d; bi = i; bj = j; }
    }
    if (best < R) { this.empties.set((bi + 2048) * 8192 + bj + 2048, [bi, bj]); this.cell(bi, bj, []); }
    for (const [key, [i, j]] of this.empties) if (Math.hypot((i + 0.5) * CELL - x, (j + 0.5) * CELL - z) > R + CELL * 2) { this.empties.delete(key); this.cell(i, j, null); }
  }

  /** agl: camera height above the ground; grass is not drawn from higher than 160 m. */
  update(x: number, z: number, agl = 0) {
    for (const k in this.pools) this.pools[k as PropKind].update(x, z);
    this.grass.show(agl < 160);
    this.grass.update(x, z);
  }
  dispose() {
    for (const k in this.pools) this.pools[k as PropKind].dispose();
    this.grass.dispose();
  }
}
