import type { Scene } from '@babylonjs/core/scene';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import '@babylonjs/core/Meshes/thinInstanceMesh';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { BoundingInfo } from '@babylonjs/core/Culling/boundingInfo';
import { hash1, clamp } from '@/core/math';
import type { Materials } from '@/engine/Materials';
import { clearStreets } from './streets';
import type { RoadNetwork } from './RoadNetwork';
import { loadPacked } from './data';
import { buildingHeight, emitBuilding, Writer, type SignSink } from './emit';
import { DEFAULT_QUARTER, paintOf, type Quarter } from './cityStyles';
export { buildingHeight, earclip } from './emit';

/** One building footprint in world space. type: 0 house, 1 block, 2 shop, 3 glass tower, 4 office, 5 warehouse, 6 church, 7 school, 8 Parisian block */
export interface BuildingRec {
  x: number;
  z: number;
  w: number;
  d: number;
  ang: number;
  lv: number;
  type: number;
  seed: number;
  /** Not present in OpenStreetMap: generated to fill mapped but empty plots. */
  fictional: boolean;
  poly: number[] | null;
}

export interface BuildingTileData {
  list: BuildingRec[];
}

export function decodeBuildings(buf: ArrayBuffer, x0: number, z0: number, key: number): BuildingRec[] {
  const dv = new DataView(buf);
  const n = dv.getUint32(0, true), pw = dv.getUint32(4, true);
  const b = new Uint8Array(buf, 8);
  const T = n * 5;
  const u = (i: number) => b[i] | (b[T + i] << 8);
  const o = T * 2;
  const out: BuildingRec[] = new Array(n);
  for (let i = 0; i < n; i++) {
    const ty = b[o + n + i];
    out[i] = { x: x0 + u(i) / 63.9, z: z0 + u(n + i) / 63.9, w: u(2 * n + i) / 100, d: u(3 * n + i) / 100, ang: (u(4 * n + i) / 65535) * Math.PI, lv: b[o + i], type: ty & 63, fictional: !!(ty & 64), seed: hash1(key * 8192 + i), poly: null };
  }
  const p = new DataView(buf, 8 + o + n * 2);
  for (let q = 0; q < pw; ) {
    const i = p.getUint16(q * 2, true), c = p.getUint16(q * 2 + 2, true);
    q += 2;
    const pts: number[] = [];
    for (let k = 0; k < c * 2; k++) pts.push(p.getInt16((q + k) * 2, true) / 20);
    q += c * 2;
    out[i].poly = pts;
  }
  return out;
}

type Ground = (x: number, z: number) => number;

const CELL = 256;
interface Tile {
  key: number;
  i: number;
  j: number;
  list: BuildingRec[] | null;
  cellOf: Uint8Array | null;
  far: Mesh | null;
  farCount: number;
  /** Volume, look and colour of every house in the distance, worked out once: 16 + 4 + 4 numbers each. */
  rec: Float32Array | null;
  dirty: boolean;
  /** Frames spent waiting for the other blocks of the tile before the distant view is redone. */
  wait: number;
  /** Street edges not cut out yet: that only shows, and is only done, close by. */
  rough: boolean;
  state: 0 | 1 | 2 | 3;
  near: (Mesh[] | null)[];
  retryAt: number;
}

/** A block of houses being written. */
interface Block {
  t: Tile;
  c: number;
  list: BuildingRec[];
  at: number;
  W: Writer;
  S: SignSink;
  done: BuildingRec[];
}

export interface BuildingSource {
  x0: number;
  z0: number;
  size: number;
  nx: number;
  nz: number;
  has(i: number, j: number): boolean;
  load(i: number, j: number): Promise<BuildingRec[]>;
}

export const packedSource = (dir: string, x0: number, z0: number, nx: number, nz: number, index: Record<string, number>): BuildingSource => ({
  x0, z0, size: 1024, nx, nz,
  has: (i, j) => `${i}_${j}` in index,
  load: async (i, j) => decodeBuildings(await loadPacked(`${dir}/b/${i}_${j}.dat`), x0 + i * 1024, z0 + j * 1024, j * nx + i),
});

/**
 * Streams hundreds of thousands of real footprints: detailed merged meshes around the camera, one instanced draw per
 * square kilometre further out, thinning to the largest buildings with distance.
 */
export class BuildingField {
  private tiles = new Map<number, Tile>();
  private loading = 0;
  private arrived: [Tile, BuildingRec[]][] = [];
  private cells = 4;
  onCell: ((cellKey: number, meshes: Mesh[] | null, x: number, z: number, list: BuildingRec[]) => void) | null = null;
  loadedOnce = false;
  /** The detailed look is compiled: until then the simple volumes stay in place. */
  private sharp = false;
  buildingsLoaded = 0;

  constructor(private scene: Scene, private mats: Materials, private src: BuildingSource, private height: Ground, private roads: RoadNetwork | null, private signMat: () => Mesh['material'], private nearR: number, private farR: number, private quarter: (x: number, z: number) => Quarter = () => DEFAULT_QUARTER, private fill = 1) {
    this.cells = src.size / CELL;
  }

  private tile(i: number, j: number): Tile {
    const key = j * this.src.nx + i;
    let t = this.tiles.get(key);
    if (!t) {
      t = { key, i, j, list: null, cellOf: null, far: null, farCount: -1, rec: null, wait: 0, dirty: false, rough: false, state: this.src.has(i, j) ? 0 : 3, near: new Array(this.cells * this.cells).fill(null), retryAt: 0 };
      this.tiles.set(key, t);
    }
    return t;
  }

  /** Call once per frame. `budgetMs` bounds the work done on the main thread. */
  update(x: number, z: number, budgetMs: number) {
    const { src } = this, t0 = performance.now();
    const R = this.farR, ci = Math.floor((x - src.x0) / src.size), cj = Math.floor((z - src.z0) / src.size), k = Math.ceil(R / src.size);
    const want: [number, Tile][] = [];
    for (let j = Math.max(0, cj - k); j <= Math.min(src.nz - 1, cj + k); j++) for (let i = Math.max(0, ci - k); i <= Math.min(src.nx - 1, ci + k); i++) {
      const d = this.distTile(i, j, x, z);
      if (d > R) continue;
      const t = this.tile(i, j);
      if (t.state !== 3) want.push([d, t]);
    }
    want.sort((a, b) => a[0] - b[0]);
    for (const [, t] of want) {
      if (t.state === 0 && this.loading < 6 && performance.now() > t.retryAt) {
        t.state = 1;
        this.loading++;
        src.load(t.i, t.j).then((raw) => { this.arrived.push([t, raw]); }).catch(() => { t.state = 0; t.retryAt = performance.now() + 5000; }).finally(() => { this.loading--; });
      }
    }
    let budgetLeft = true;
    // Downloaded tiles are prepared here, within the budget: several may arrive during the same frame
    while (this.arrived.length && budgetLeft) {
      const [t, raw] = this.arrived.shift()!;
      this.prepare(t, raw, !!this.roads && this.distTile(t.i, t.j, x, z) > this.nearR);
      budgetLeft = performance.now() - t0 < budgetMs;
    }
    // Detailed cells first, nearest first
    let waiting = false;
    const todo: [number, Tile, number][] = [];
    for (const [d, t] of want) {
      if (t.state !== 2 || d > this.nearR) continue;
      if (t.rough) {
        if (!budgetLeft) { waiting = true; continue; }
        this.buildingsLoaded -= t.list!.length;
        this.prepare(t, t.list!, false);
        budgetLeft = performance.now() - t0 < budgetMs;
      }
      for (let c = 0; c < t.near.length; c++) { const dc = this.distCell(t, c, x, z); if (dc < this.nearR && !t.near[c]) todo.push([dc, t, c]); }
    }
    todo.sort((a, b) => a[0] - b[0]);
    const pending = todo.length + (this.job ? 1 : 0);
    // One block of houses takes longer than a frame may: it is written in slices, and shown when complete
    const J = this.job;
    if (J && (J.t.list !== J.list || J.t.near[J.c] || this.tiles.get(J.t.key) !== J.t)) this.job = null;
    while (budgetLeft && (this.job || todo.length)) {
      const j = (this.job ??= this.open(...(todo.shift()!.slice(1) as [Tile, number])));
      if (j.t.near[j.c]) { this.job = null; continue; }
      budgetLeft = this.write(j, t0 + budgetMs);
      if (j.at >= j.list.length) { this.job = null; this.finish(j, true); budgetLeft &&= performance.now() - t0 < budgetMs; }
    }
    for (const [d, t] of want) {
      if (t.state !== 2) continue;
      const n = t.list!.length, cnt = Math.ceil(n * (d < 1300 ? 1 : (d < 2600 ? 0.82 : d < 4600 ? 0.5 : 0.24) * this.fill));
      if ((t.dirty || cnt !== t.farCount) && budgetLeft) {
        if (t.far && t.wait++ < 24 && (this.job?.t === t || todo.some((q) => q[1] === t))) continue;
        this.buildFar(t, cnt);
        if (performance.now() - t0 > budgetMs) budgetLeft = false;
      }
    }
    for (const t of this.tiles.values()) {
      if (t.state !== 2) continue;
      const d = this.distTile(t.i, t.j, x, z);
      if (d > this.nearR * 1.2 + 60) { for (let c = 0; c < t.near.length; c++) if (t.near[c]) this.dropCell(t, c); }
      else for (let c = 0; c < t.near.length; c++) if (t.near[c] && this.distCell(t, c, x, z) > this.nearR * 1.2 + 60) this.dropCell(t, c);
      if (d > R * 1.25 + 500) {
        t.far?.dispose();
        t.far = null;
        this.buildingsLoaded -= t.list!.length;
        t.list = null;
        t.rec = null;
        this.tiles.delete(t.key);
      }
    }
    let first = this.sharp;
    if (!this.sharp) {
      const m = want.map(([, t]) => t.near.find((n) => n?.length)?.[0]).find(Boolean);
      first = !!m;
      if (m?.isReady(true)) { this.sharp = true; for (const t of this.tiles.values()) t.dirty = true; }
    }
    // Far from any house, at the end of a runway for instance, there is no material to wait for
    this.loadedOnce = (this.sharp || !first) && !pending && !waiting && want.every(([d, t]) => d > this.nearR || t.state === 2);
  }

  private prepare(t: Tile, raw: BuildingRec[], rough: boolean) {
    const { src } = this, ox = src.x0 + t.i * src.size, oz = src.z0 + t.j * src.size;
    let list = this.roads && !rough ? clearStreets(raw, this.roads) : raw;
    if (this.ruins.size) list = list.filter((b) => !this.ruins.has(ruinKey(b)));
    t.list = list;
    t.rec = null;
    t.rough = rough;
    t.cellOf = new Uint8Array(list.length);
    list.forEach((b, q) => { t.cellOf![q] = clamp(Math.floor((b.z - oz) / CELL), 0, this.cells - 1) * this.cells + clamp(Math.floor((b.x - ox) / CELL), 0, this.cells - 1); });
    t.state = 2;
    t.dirty = true;
    this.buildingsLoaded += list.length;
  }

  private distTile(i: number, j: number, x: number, z: number) {
    const s = this.src.size, x0 = this.src.x0 + i * s, z0 = this.src.z0 + j * s;
    return Math.hypot(Math.max(x0 - x, 0, x - x0 - s), Math.max(z0 - z, 0, z - z0 - s));
  }
  private distCell(t: Tile, c: number, x: number, z: number) {
    const x0 = this.src.x0 + t.i * this.src.size + (c % this.cells) * CELL, z0 = this.src.z0 + t.j * this.src.size + Math.floor(c / this.cells) * CELL;
    return Math.hypot(Math.max(x0 - x, 0, x - x0 - CELL), Math.max(z0 - z, 0, z - z0 - CELL));
  }

  private job: Block | null = null;
  private open(t: Tile, c: number): Block {
    return { t, c, list: t.list!, at: 0, W: new Writer(), S: { p: [], n: [], uv: [], i: [] }, done: [] };
  }
  /** Writes the houses of a block until `end`; false when the time ran out. */
  private write(j: Block, end: number): boolean {
    const { t, c, list, W, S } = j, of = t.cellOf!;
    for (let n = 0; j.at < list.length; j.at++) {
      if (of[j.at] !== c) continue;
      const b = list[j.at];
      emitBuilding(W, S, b, this.height, this.roads, this.quarter(b.x, b.z));
      j.done.push(b);
      if (++n % 4 === 0 && performance.now() > end) { j.at++; return false; }
    }
    return true;
  }
  private buildCell(t: Tile, c: number, notify = true) {
    const j = this.open(t, c);
    this.write(j, Infinity);
    this.finish(j, notify);
  }
  private finish({ t, c, W, S, done: list }: Block, notify: boolean) {
    const out: Mesh[] = [];
    if (W.i.length) {
      const m = W.mesh(`cell_${t.key}_${c}`, this.scene);
      m.material = this.mats.building(false);
      m.receiveShadows = true;
      out.push(m);
    }
    if (S.i.length) {
      const m = new Mesh(`signs_${t.key}_${c}`, this.scene), d = new VertexData();
      d.positions = S.p; d.normals = S.n; d.uvs = S.uv; d.indices = S.i;
      d.applyToMesh(m);
      m.material = this.signMat();
      m.isPickable = false;
      m.freezeWorldMatrix();
      m.receiveShadows = true;
      out.push(m);
    }
    t.near[c] = out;
    t.dirty = true;
    const x0 = this.src.x0 + t.i * this.src.size + ((c % this.cells) + 0.5) * CELL, z0 = this.src.z0 + t.j * this.src.size + (Math.floor(c / this.cells) + 0.5) * CELL;
    if (notify) this.onCell?.(t.key * 64 + c, out, x0, z0, list);
  }
  private dropCell(t: Tile, c: number) {
    this.onCell?.(t.key * 64 + c, null, 0, 0, []);
    for (const m of t.near[c]!) m.dispose();
    t.near[c] = null;
    t.dirty = true;
  }

  private record(t: Tile): Float32Array {
    const L = t.list!, R = new Float32Array(L.length * 24);
    for (let i = 0, o = 0; i < L.length; i++, o += 24) {
      const b = L[i], ca = Math.cos(b.ang), sa = Math.sin(b.ang), h = buildingHeight(b) + 0.7 + (b.type === 0 ? 0.6 : b.type === 8 ? 2 : 0);
      R[o] = ca * b.w; R[o + 2] = sa * b.w; R[o + 5] = h; R[o + 8] = -sa * b.d; R[o + 10] = ca * b.d; R[o + 12] = b.x; R[o + 13] = this.height(b.x, b.z) - 0.6; R[o + 14] = b.z; R[o + 15] = 1;
      const P = paintOf(b, this.quarter(b.x, b.z)), c = b.type === 0 || b.type >= 5 ? P.roof : P.wall;
      R[o + 18] = b.type; R[o + 19] = b.seed;
      R[o + 20] = c.r; R[o + 21] = c.g; R[o + 22] = c.b; R[o + 23] = 0.25 + hash1(b.seed * 3e6 + 7) * 0.75;
    }
    return R;
  }
  private buildFar(t: Tile, count: number) {
    const R = (t.rec ??= this.record(t)), mat = new Float32Array(count * 16), fac = new Float32Array(count * 4), tint = new Float32Array(count * 4);
    let n = 0, lo = 1e9, hi = -1e9;
    for (let i = 0, o = 0; i < count; i++, o += 24) {
      if (this.sharp && t.near[t.cellOf![i]]) continue;
      for (let q = 0, m = n * 16; q < 16; q++) mat[m + q] = R[o + q];
      for (let q = 0, m = n * 4; q < 4; q++) { fac[m + q] = R[o + 16 + q]; tint[m + q] = R[o + 20 + q]; }
      const g = R[o + 13], h = g + R[o + 5];
      if (g < lo) lo = g;
      if (h > hi) hi = h;
      n++;
    }
    t.farCount = count;
    t.dirty = false;
    t.wait = 0;
    if (!n) { t.far?.dispose(); t.far = null; return; }
    const m = t.far ?? farBase(this.scene, `far_${t.key}`);
    m.thinInstanceSetBuffer('matrix', mat.subarray(0, n * 16), 16, true);
    m.thinInstanceSetBuffer('aFac', fac.subarray(0, n * 4), 4, true);
    m.thinInstanceSetBuffer('aTint', tint.subarray(0, n * 4), 4, true);
    m.material = this.mats.building(true);
    const s = this.src.size, x0 = this.src.x0 + t.i * s, z0 = this.src.z0 + t.j * s;
    m.setBoundingInfo(new BoundingInfo(new Vector3(x0 - 60, lo, z0 - 60), new Vector3(x0 + s + 60, hi, z0 + s + 60)));
    m.doNotSyncBoundingInfo = true;
    m.freezeWorldMatrix();
    m.isPickable = false;
    t.far = m;
  }

  /** Visits footprints around a point (used for collision shapes and pedestrian avoidance). */
  forNear(x: number, z: number, r: number, fn: (b: BuildingRec) => void) {
    const { src } = this;
    for (let j = Math.floor((z - r - src.z0) / src.size); j <= Math.floor((z + r - src.z0) / src.size); j++) for (let i = Math.floor((x - r - src.x0) / src.size); i <= Math.floor((x + r - src.x0) / src.size); i++) {
      const t = this.tiles.get(j * src.nx + i);
      if (t?.list) for (const b of t.list) if (Math.abs(b.x - x) < r + b.w && Math.abs(b.z - z) < r + b.d) fn(b);
    }
  }

  /** Buildings brought down during this visit: they stay down when their tile streams out and back in. */
  private ruins = new Set<string>();

  /**
   * Takes a building out of the city: its cell is rebuilt without it and the distant view forgets it. Returns a mesh of
   * the building as it stood, in world coordinates, for the collapse to animate (the caller disposes it).
   */
  destroy(b: BuildingRec): Mesh | null {
    this.ruins.add(ruinKey(b));
    this.job = null;
    for (const t of this.tiles.values()) {
      const i = t.list?.indexOf(b) ?? -1;
      if (i < 0) continue;
      const c = t.cellOf![i];
      t.list!.splice(i, 1);
      t.rec = null;
      t.cellOf = Uint8Array.from([...t.cellOf!.subarray(0, i), ...t.cellOf!.subarray(i + 1)]);
      this.buildingsLoaded--;
      // Trees and stalls around it stay as they are: nothing grows on the ruins
      if (t.near[c]) { for (const m of t.near[c]!) m.dispose(); t.near[c] = null; this.buildCell(t, c, false); }
      t.dirty = true;
      break;
    }
    const W = new Writer(), S: SignSink = { p: [], n: [], uv: [], i: [] };
    emitBuilding(W, S, b, this.height, this.roads, this.quarter(b.x, b.z));
    if (!W.i.length) return null;
    const m = W.mesh('collapse', this.scene);
    m.material = this.mats.building(false);
    m.isPickable = false;
    m.receiveShadows = true;
    return m;
  }

  dispose() {
    for (const t of this.tiles.values()) {
      t.far?.dispose();
      for (const n of t.near) n?.forEach((m) => m.dispose());
    }
    this.tiles.clear();
  }
}

const ruinKey = (b: BuildingRec) => `${Math.round(b.x * 4)}:${Math.round(b.z * 4)}`;

/** Unit box without a floor: x,z in [-0.5, 0.5], y in [0, 1]. */
export function farBase(scene: Scene, name: string): Mesh {
  const p: number[] = [], n: number[] = [], i: number[] = [];
  const C = [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]];
  for (let k = 0; k < 4; k++) {
    const a = C[k], b = C[(k + 1) % 4], nx = b[1] - a[1], nz = -(b[0] - a[0]), q = p.length / 3;
    p.push(a[0], 0, a[1], b[0], 0, b[1], b[0], 1, b[1], a[0], 1, a[1]);
    for (let r = 0; r < 4; r++) n.push(nx, 0, nz);
    i.push(q, q + 1, q + 2, q, q + 2, q + 3);
  }
  const q = p.length / 3;
  for (const c of C) { p.push(c[0], 1, c[1]); n.push(0, 1, 0); }
  i.push(q, q + 1, q + 2, q, q + 2, q + 3);
  const m = new Mesh(name, scene), d = new VertexData();
  d.positions = p; d.normals = n; d.indices = i;
  d.applyToMesh(m);
  return m;
}
