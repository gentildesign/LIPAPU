import type { Scene } from '@babylonjs/core/scene';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { hash1 } from '@/core/math';
import type { BuildingRec } from './Buildings';
import { paintOf, pick, type Quarter, type Rgb } from './cityStyles';
import type { RoadNetwork } from './RoadNetwork';
import { SIGN_COLS, SIGN_ROWS } from './signs';

type P3 = number[];
type Ground = (x: number, z: number) => number;

/** Heights: 3.1 m a floor, plus a parapet or the zinc roof of Parisian blocks. */
export const buildingHeight = (b: BuildingRec) => (b.type === 5 ? 6.2 : b.type === 6 ? 7.5 + Math.min(4, b.w * 0.08) : b.lv * 3.1 + (b.type === 8 ? 0.4 : b.type >= 3 && b.type <= 4 ? 1.2 : 0.25));

/** Growable vertex writer for merged building cells. */
export class Writer {
  p: number[] = [];
  n: number[] = [];
  f: number[] = [];
  t: number[] = [];
  i: number[] = [];
  v(x: number, y: number, z: number, nx: number, ny: number, nz: number, u: number, w: number, st: number, seed: number, c: Rgb, a: number) {
    this.p.push(x, y, z);
    this.n.push(nx, ny, nz);
    this.f.push(u, w, st, seed);
    this.t.push(c.r, c.g, c.b, a);
    return this.p.length / 3 - 1;
  }
  /** Vertical wall from a to b (footprint counter-clockwise), outward to the right of a->b. */
  wall(ax: number, az: number, bx: number, bz: number, y0: number, y1: number, base: number, st: number, seed: number, c: Rgb, lit: number, u0 = 0) {
    const L = Math.hypot(bx - ax, bz - az) || 1e-6, nx = (bz - az) / L, nz = -(bx - ax) / L;
    const a = this.v(ax, y0, az, nx, 0, nz, u0, y0 - base, st, seed, c, lit), b = this.v(bx, y0, bz, nx, 0, nz, u0 + L, y0 - base, st, seed, c, lit);
    const d = this.v(bx, y1, bz, nx, 0, nz, u0 + L, y1 - base, st, seed, c, lit), e = this.v(ax, y1, az, nx, 0, nz, u0, y1 - base, st, seed, c, lit);
    this.i.push(a, b, d, a, d, e);
  }
  /** Quad with explicit corners, normal from winding (a, b, c, d counter-clockwise seen from outside). */
  quad(P: P3[], st: number, seed: number, c: Rgb, uv: number[][], lit = 0) {
    const [a, b, d] = P;
    const ux = a[0] - b[0], uy = a[1] - b[1], uz = a[2] - b[2], vx = d[0] - b[0], vy = d[1] - b[1], vz = d[2] - b[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    const id = P.map((q, k) => this.v(q[0], q[1], q[2], nx, ny, nz, uv[k][0], uv[k][1], st, seed, c, lit));
    this.i.push(id[0], id[1], id[2]);
    if (id.length > 3) this.i.push(id[0], id[2], id[3]);
  }
  mesh(name: string, scene: Scene): Mesh {
    const m = new Mesh(name, scene), d = new VertexData();
    d.positions = new Float32Array(this.p);
    d.normals = new Float32Array(this.n);
    d.indices = this.p.length > 196605 ? new Uint32Array(this.i) : new Uint16Array(this.i);
    d.applyToMesh(m);
    m.setVerticesBuffer(new VertexBuffer(scene.getEngine(), new Float32Array(this.f), 'aFac', false, false, 4));
    m.setVerticesBuffer(new VertexBuffer(scene.getEngine(), new Float32Array(this.t), 'aTint', false, false, 4));
    m.isPickable = false;
    m.freezeWorldMatrix();
    m.doNotSyncBoundingInfo = true;
    return m;
  }
}

/** Ear clipping for small simple polygons (x,z pairs, counter-clockwise). */
export function earclip(p: number[]): number[] {
  const idx = Array.from({ length: p.length / 2 }, (_, i) => i), out: number[] = [];
  const cr = (a: number, b: number, c: number) => (p[b * 2] - p[a * 2]) * (p[c * 2 + 1] - p[a * 2 + 1]) - (p[b * 2 + 1] - p[a * 2 + 1]) * (p[c * 2] - p[a * 2]);
  let guard = 0;
  while (idx.length > 3 && guard++ < 4000) {
    let cut = false;
    for (let i = 0; i < idx.length; i++) {
      const a = idx[(i + idx.length - 1) % idx.length], b = idx[i], c = idx[(i + 1) % idx.length];
      if (cr(a, b, c) <= 1e-6) continue;
      let ok = true;
      for (const q of idx) if (q !== a && q !== b && q !== c && cr(a, b, q) >= 0 && cr(b, c, q) >= 0 && cr(c, a, q) >= 0) { ok = false; break; }
      if (!ok) continue;
      out.push(a, b, c);
      idx.splice(i, 1);
      cut = true;
      break;
    }
    if (!cut) break;
  }
  if (idx.length === 3) out.push(idx[0], idx[1], idx[2]);
  return out;
}

export interface SignSink { p: number[]; n: number[]; uv: number[]; i: number[] }

const DARK: Rgb = { r: 0.02, g: 0.02, b: 0.024 }, METAL: Rgb = { r: 0.42, g: 0.44, b: 0.45 }, POTS: Rgb = { r: 0.36, g: 0.17, b: 0.1 };
const RUST: Rgb = { r: 0.2, g: 0.11, b: 0.07 }, DISH: Rgb = { r: 0.78, g: 0.79, b: 0.78 };

/**
 * Columns of an upper floor not built yet, with their reinforcing bars waiting above: a common sight on the flat
 * roofs of Kinshasa, where a house grows a floor at a time. Columns about 5 m apart around the edge, one bundle
 * of bars on each.
 */
function waiting(W: Writer, F: Frame, hw: number, hd: number, y: number, seed: number, c: Rgb) {
  const nu = Math.max(1, Math.round(hw / 2.5)), nv = Math.max(1, Math.round(hd / 2.5));
  let k = 0;
  for (let i = 0; i <= nu; i++)
    for (let j = 0; j <= nv; j++) {
      if ((i > 0 && i < nu && j > 0 && j < nv) || k > 11) continue;
      const u = -hw + 0.2 + (i * (2 * hw - 0.4)) / nu, v = -hd + 0.2 + (j * (2 * hd - 0.4)) / nv, h = 0.25 + hash1(seed * 1e5 + k++ * 13) * 1.1;
      box(W, F, u, v, 0.14, 0.14, y, h, seed, c);
      block(W, F, u, v, 0.04, 0.04, y + h, y + h + 0.75, y + h, 9, seed, RUST);
    }
}

/** Waiting columns on low flat roofs and satellite dishes, each in the share its quarter gives. */
function roofFurniture(W: Writer, F: Frame, b: BuildingRec, hw: number, hd: number, top: number, seed: number, st: number, r1: number, quarter: Quarter) {
  const r5 = hash1(seed * 11e6 + 17), r6 = hash1(seed * 13e6 + 19);
  if (b.lv <= 3 && st <= 2 && hw > 2.4 && hd > 2.4 && hw < 12 && hd < 12 && r5 < quarter.rebar) waiting(W, F, hw, hd, top, seed, pick(quarter.slabs, r1));
  if (b.lv <= 6 && hw > 2 && hd > 2 && r6 < quarter.dishes) dish(W, F, -hw * 0.55, -hd * 0.5, top, seed);
}

/**
 * Satellite dish on a short mast. Seen from Kinshasa the geostationary arc is high in the northern sky, so the dish
 * faces north and looks up steeply. Both sides are drawn.
 */
function dish(W: Writer, F: Frame, u: number, v: number, y: number, seed: number) {
  box(W, F, u, v, 0.035, 0.035, y, 0.95, seed, METAL);
  const r = 0.4 + hash1(seed * 5e5 + 3) * 0.25, t = 0.75, c = F.P(u, y + 1.05, v), e2 = [0, Math.sin(t), -Math.cos(t)];
  const P = Array.from({ length: 6 }, (_, i) => { const a = (i / 6) * Math.PI * 2, x = Math.cos(a) * r, w = Math.sin(a) * r; return [c[0] + x, c[1] + w * e2[1], c[2] + w * e2[2]] as P3; });
  const uv = [[0, 0], [1, 0], [1, 1], [0, 1]];
  for (const q of [[P[0], P[1], P[2], P[3]], [P[0], P[3], P[4], P[5]]]) { W.quad(q, 9, seed, DISH, uv); W.quad([...q].reverse(), 9, seed, DISH, uv); }
}
const GATES: Rgb[] = [{ r: 0.02, g: 0.045, b: 0.1 }, { r: 0.09, g: 0.02, b: 0.015 }, { r: 0.02, g: 0.07, b: 0.03 }, { r: 0.05, g: 0.05, b: 0.05 }];

/** Local frame of a footprint: u along its width, v along its depth. */
class Frame {
  readonly ca: number;
  readonly sa: number;
  constructor(readonly x: number, readonly z: number, ang: number) { this.ca = Math.cos(ang); this.sa = Math.sin(ang); }
  X(u: number, v: number) { return this.x + u * this.ca - v * this.sa; }
  Z(u: number, v: number) { return this.z + u * this.sa + v * this.ca; }
  P(u: number, y: number, v: number): P3 { return [this.X(u, v), y, this.Z(u, v)]; }
}

/** Four walls around a rectangle of the frame. */
function block(W: Writer, F: Frame, u: number, v: number, hw: number, hd: number, y0: number, y1: number, base: number, st: number, seed: number, c: Rgb, lit = 0) {
  const C = [[u - hw, v - hd], [u + hw, v - hd], [u + hw, v + hd], [u - hw, v + hd]];
  for (let i = 0; i < 4; i++) { const a = C[i], b = C[(i + 1) % 4]; W.wall(F.X(a[0], a[1]), F.Z(a[0], a[1]), F.X(b[0], b[1]), F.Z(b[0], b[1]), y0, y1, base, st, seed + i * 0.137, c, lit); }
}
/** Walls that end in a plain parapet with a coping, `par` metres high: no windows above the roof line. */
function capped(W: Writer, F: Frame, u: number, v: number, hw: number, hd: number, y0: number, y1: number, par: number, base: number, st: number, seed: number, c: Rgb, lit = 0) {
  block(W, F, u, v, hw, hd, y0, y1 - par, base, st, seed, c, lit);
  block(W, F, u, v, hw, hd, y1 - par, y1, y1 - 2.13, 9, seed, c);
}
const lid = (W: Writer, F: Frame, u: number, v: number, hw: number, hd: number, y: number, st: number, seed: number, c: Rgb) =>
  W.quad([F.P(u - hw, y, v - hd), F.P(u + hw, y, v - hd), F.P(u + hw, y, v + hd), F.P(u - hw, y, v + hd)], st, seed, c, [[0, 0], [2 * hw, 0], [2 * hw, 2 * hd], [0, 2 * hd]]);
/** Closed box standing on a roof or a slab. */
function box(W: Writer, F: Frame, u: number, v: number, hw: number, hd: number, y: number, h: number, seed: number, c: Rgb) {
  block(W, F, u, v, hw, hd, y, y + h, y, 9, seed, c);
  lid(W, F, u, v, hw, hd, y + h, 21, seed, c);
}

type RoofKind = 'shed' | 'gable' | 'hip';
/** Sheet or tile roof over a rectangle, with the ridge along its longer side. */
function roof(W: Writer, F: Frame, u: number, v: number, hw: number, hd: number, top: number, kind: RoofKind, slope: number, most: number, ov: number, rs: number, seed: number, rc: Rgb, wc: Rgb) {
  const along = hw >= hd, L = along ? hw : hd, S = along ? hd : hw, flip = !along;
  const R = (l: number, s: number, y: number) => (along ? F.P(u + l, y, v + s) : F.P(u + s, y, v + l));
  const q = (P: P3[], uv: number[][]) => { if (flip) { P.reverse(); uv.reverse(); } W.quad(P, rs, seed, rc, uv); };
  if (kind === 'shed') {
    const rise = S * slope, a = top + rise + 0.12, c = top - 0.05, k = (a - c) / (2 * S);
    q([R(-L - ov, -S - ov, c - k * ov), R(L + ov, -S - ov, c - k * ov), R(L + ov, S + ov, a + k * ov), R(-L - ov, S + ov, a + k * ov)], [[0, 0], [2 * L, 0], [2 * L, 2 * S], [0, 2 * S]]);
    for (const s of [-1, 1]) { const P = [R(s * L, -S, top - 0.05), R(s * L, S, top - 0.05), R(s * L, S, a)]; if ((s < 0) !== flip) P.reverse(); W.quad(P, 9, seed, wc, [[0, 3], [2 * S, 3], [2 * S, 4]]); }
    const P = [R(L, S, top), R(-L, S, top), R(-L, S, a), R(L, S, a)];
    if (flip) P.reverse();
    W.quad(P, 9, seed, wc, [[0, 3], [2 * L, 3], [2 * L, 4], [0, 4]]);
    return;
  }
  const rise = Math.min(S * slope, most), e = top - (ov * rise) / S, sl = Math.hypot(S + ov, rise + (ov * rise) / S), hip = kind === 'hip' ? Math.min(S * 0.95, L * 0.98) : 0;
  q([R(-L - ov, -S - ov, e), R(L + ov, -S - ov, e), R(L + (hip ? -hip : ov), 0, top + rise), R(-L - (hip ? -hip : ov), 0, top + rise)], [[0, 0], [2 * L + 2 * ov, 0], [2 * L + ov - hip, sl], [hip, sl]]);
  q([R(L + ov, S + ov, e), R(-L - ov, S + ov, e), R(-L - (hip ? -hip : ov), 0, top + rise), R(L + (hip ? -hip : ov), 0, top + rise)], [[0, 0], [2 * L + 2 * ov, 0], [2 * L + ov - hip, sl], [hip, sl]]);
  for (const s of [-1, 1]) {
    if (hip) q([R(s * (L + ov), s * (-S - ov), e), R(s * (L + ov), s * (S + ov), e), R(s * (L - hip), 0, top + rise)], [[0, 0], [2 * S, 0], [S, sl]]);
    else { const P = [R(s * L, s * -S, top - 0.05), R(s * L, s * S, top - 0.05), R(s * L, 0, top + rise)]; if (flip) P.reverse(); W.quad(P, 9, seed, wc, [[0, 3], [2 * S, 3], [S, 3.5]]); }
  }
}

/** Emits one detailed building into a cell mesh. */
export function emitBuilding(W: Writer, S: SignSink, b: BuildingRec, h: Ground, roads: RoadNetwork | null, quarter: Quarter) {
  const F = new Frame(b.x, b.z, b.ang), hw = b.w / 2, hd = b.d / 2, seed = b.seed, st = b.type, g = h(b.x, b.z);
  let lo = g;
  for (const [u, v] of [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]]) lo = Math.min(lo, h(F.X(u, v), F.Z(u, v)));
  const base = g + 0.12, y0 = Math.min(lo, g) - 0.4, top = base + buildingHeight(b);
  const r1 = hash1(seed * 1e6), r2 = hash1(seed * 3e6 + 7), r3 = hash1(seed * 7e6 + 3), r4 = hash1(seed * 9e6 + 11), lit = 0.25 + r2 * 0.75;
  const { wall: wc, roof: rc } = paintOf(b, quarter);

  if (st === 8) return parisian(W, b, F, y0, base, top, lit, wc, rc, r1, r2);
  if (b.poly) {
    const p = b.poly, n = p.length / 2, id: number[] = [];
    let u = 0;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, ax = b.x + p[i * 2], az = b.z + p[i * 2 + 1], bx = b.x + p[j * 2], bz = b.z + p[j * 2 + 1];
      W.wall(ax, az, bx, bz, y0, top, base, st, seed, wc, lit, u);
      W.wall(ax, az, bx, bz, top, top + 0.7, top - 1.43, 9, seed, wc, 0, u);
      u += Math.hypot(bx - ax, bz - az);
    }
    const sheet = st === 0 || st === 5 || st === 7, c = sheet ? rc : pick(quarter.slabs, r3);
    for (let i = 0; i < n; i++) id.push(W.v(b.x + p[i * 2], top, b.z + p[i * 2 + 1], 0, 1, 0, p[i * 2], p[i * 2 + 1], sheet ? 20 : 21, seed, c, 0));
    const t = earclip(p);
    for (let i = 0; i < t.length; i += 3) W.i.push(id[t[i]], id[t[i + 1]], id[t[i + 2]]);
    if (b.lv >= 4) { box(W, F, 0, 0, Math.min(4, hw * 0.4), Math.min(3, hd * 0.4), top, 2.6, seed, wc); if (r2 > 0.4) box(W, F, hw * 0.35, 0, 1.1, 0.8, top, 1.3, seed, METAL); }
    // Waiting columns and dishes only where the footprint nearly fills its rectangle, so nothing stands in the air
    let A = 0;
    for (let i = 0; i < n; i++) { const j = (i + 1) % n; A += p[i * 2] * p[j * 2 + 1] - p[j * 2] * p[i * 2 + 1]; }
    if (!sheet && Math.abs(A) / 2 > b.w * b.d * 0.88) roofFurniture(W, F, b, hw, hd, top, seed, st, r1, quarter);
    return;
  }

  const pitched = (st === 0 && b.lv <= 2 && !(quarter.tanks > 0.4 && r4 < 0.3)) || st === 5 || st === 6 || st === 7;
  if (pitched) {
    block(W, F, 0, 0, hw, hd, y0, top, base, st, seed, wc, lit);
    const L = Math.max(hw, hd), s = Math.min(hw, hd);
    if (st === 0) {
      const kind: RoofKind = r2 < quarter.shed ? 'shed' : r1 > 1 - quarter.hip && L > s * 1.12 ? 'hip' : 'gable';
      roof(W, F, 0, 0, hw, hd, top, kind, (kind === 'shed' ? 0.34 : 0.42 + r3 * 0.16) * quarter.pitch, 3.6, 0.55, 20, seed, rc, wc);
      // A wing at a right angle on the larger houses, or the small sheet-iron extensions of crowded yards
      if (s > 4.6 && r4 > 0.45) {
        const wd = s * 0.62, out = Math.min(3.4, s * 0.55), side = r3 > 0.5 ? 1 : -1, al = hw >= hd, u = al ? (r1 - 0.5) * hw : side * (hw + out / 2 - 0.3), v = al ? side * (hd + out / 2 - 0.3) : (r1 - 0.5) * hd;
        const a = al ? wd : out / 2 + 0.3, c = al ? out / 2 + 0.3 : wd;
        block(W, F, u, v, a, c, y0, top - 0.25, base, 0, seed + 0.31, wc, lit);
        roof(W, F, u, v, a, c, top - 0.25, quarter.hip > 0.5 ? 'hip' : 'gable', 0.5 * quarter.pitch, 3, 0.5, 20, seed, rc, wc);
      } else if (r4 < quarter.lean && b.lv === 1) {
        const side = r3 > 0.5 ? 1 : -1, al = hw >= hd, a = al ? hw * (0.32 + r1 * 0.3) : 1.15 + r2 * 0.6, c = al ? 1.15 + r2 * 0.6 : hd * (0.32 + r1 * 0.3), u = al ? (r2 - 0.5) * (hw - a) * 1.8 : side * (hw + a - 0.05), v = al ? side * (hd + c - 0.05) : (r2 - 0.5) * (hd - c) * 1.8, tint = pick(quarter.roofs, hash1(seed * 5e6 + 1));
        block(W, F, u, v, a, c, y0, base + 2.15, base, 9, seed, r1 > 0.5 ? wc : pick(quarter.slabs, r2));
        lid(W, F, u, v, a + 0.25, c + 0.25, base + 2.25 + r1 * 0.2, 20, seed + 0.4, tint);
      }
      if (quarter.tanks > 0.4 && r2 > 0.55) porch(W, F, hd, hw, base, seed, wc);
    } else {
      const kind: RoofKind = st === 7 && quarter.hip > 0.5 ? 'hip' : 'gable';
      roof(W, F, 0, 0, hw, hd, top, kind, (st === 6 ? 0.75 : 0.24) * Math.min(1.2, quarter.pitch), 4.6, 0.8, 20 + st, seed, rc, wc);
      // Ridge vents of the big sheds
      if (st === 5 && L > 14) { const al = hw >= hd, rise = Math.min(s * 0.24 * Math.min(1.2, quarter.pitch), 4.6), n = Math.min(9, Math.floor(L / 6)); for (let k = 0; k < n; k++) { const t = ((k + 0.5) / n - 0.5) * 2 * L * 0.88; box(W, F, al ? t : 0, al ? 0 : t, al ? 1.3 : 0.7, al ? 0.7 : 1.3, top + rise - 0.25, 0.9, seed, rc); } }
      if (st === 6) steeple(W, F, -hw + 2.2, 0, y0, top + 7, seed, wc, rc);
    }
  } else if ((st === 3 || st === 4) && b.lv >= 7 && s2(b) > 9) tower(W, F, b, y0, base, top, lit, wc, rc, r1, r2, quarter);
  else {
    const par = b.lv > 1 || st === 2 ? 0.75 : 0.35;
    capped(W, F, 0, 0, hw, hd, y0, top + par, par, base, st, seed, wc, lit);
    if (st === 0) { // flat-roofed villa: thin overhanging slab
      box(W, F, 0, 0, hw + 0.7, hd + 0.7, top - 0.1, 0.32, seed, pick(quarter.slabs, r3));
      if (r2 > 0.4) porch(W, F, hd, hw, base, seed, wc);
    } else lid(W, F, 0, 0, hw - 0.02, hd - 0.02, top, 21, seed, rc);
    if (b.lv >= 5) { box(W, F, hw * 0.2, 0, Math.min(5, hw * 0.35), Math.min(3.5, hd * 0.45), top, 2.6, seed, wc); for (let k = 0; k < 3; k++) if (hash1(seed * 1e6 + k * 5) > 0.35) box(W, F, -hw * (0.25 + k * 0.2), hd * (k % 2 ? 0.4 : -0.4), 0.9, 0.7, top, 1.2, seed, METAL); }
    else if (r2 < quarter.tanks + 0.2) { const y = top + (quarter.tanks > 0.3 ? 1.6 : 0); if (y > top) block(W, F, hw * 0.5, hd * 0.3, 0.5, 0.5, top, y, top, 9, seed, wc); box(W, F, hw * 0.5, hd * 0.3, 0.75, 0.75, y, 1.5, seed, DARK); }
    roofFurniture(W, F, b, hw, hd, top, seed, st, r1, quarter);
    if (st === 1 && b.lv >= 2 && b.w > 6) for (let f = 1; f < b.lv; f++) for (const s of [-1, 1]) balcony(W, F, s, b.w * 0.82, hd, base + f * 3.1, seed, wc, r3 > 0.55 ? 3 : 1);
  }

  // Street-facing details: shop signs, awnings and plot walls
  const near = roads && (st === 2 || (st <= 1 && b.lv <= 2)) ? roads.nearest(b.x, b.z, 40, (r) => r.cls <= 6) : null;
  if (!near) return;
  const C = [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]];
  let best = 0, bd = 1e9;
  for (let i = 0; i < 4; i++) { const a = C[i], c = C[(i + 1) % 4], mx = F.X((a[0] + c[0]) / 2, (a[1] + c[1]) / 2), mz = F.Z((a[0] + c[0]) / 2, (a[1] + c[1]) / 2), d = Math.hypot(mx - near.x, mz - near.z); if (d < bd) { bd = d; best = i; } }
  const a = C[best], c = C[(best + 1) % 4], ax = F.X(a[0], a[1]), az = F.Z(a[0], a[1]), bx = F.X(c[0], c[1]), bz = F.Z(c[0], c[1]), L = Math.hypot(bx - ax, bz - az), nx = (bz - az) / L, nz = -(bx - ax) / L;
  if (st === 2) {
    const n = Math.max(1, Math.floor(L / 6.5));
    for (let k = 0; k < n; k++) {
      if (hash1(seed * 1e6 + k * 13) < 0.22) continue;
      const f0 = (k + 0.07) / n, f1 = (k + 0.93) / n, si = (hash1(seed * 1e6 + k * 77) * SIGN_COLS * SIGN_ROWS) | 0, u0 = (si % SIGN_COLS) / SIGN_COLS, v0 = 1 - (((si / SIGN_COLS) | 0) + 1) / SIGN_ROWS, y = base + 2.42, o = 0.16, q = S.p.length / 3;
      for (const [f, yy, uu, vv] of [[f0, y, 0, 0], [f1, y, 1, 0], [f1, y + 0.78, 1, 1], [f0, y + 0.78, 0, 1]]) { S.p.push(ax + (bx - ax) * f + nx * o, yy, az + (bz - az) * f + nz * o); S.n.push(nx, 0, nz); S.uv.push(u0 + uu / SIGN_COLS, v0 + vv / SIGN_ROWS); }
      S.i.push(q, q + 1, q + 2, q, q + 2, q + 3);
      if (hash1(seed * 1e6 + k * 31) > 0.42) {
        // Sheet awning over the pavement
        const col = pick(quarter.roofs, hash1(seed * 1e6 + k * 3)), w0 = ax + (bx - ax) * f0, z0 = az + (bz - az) * f0, w1 = ax + (bx - ax) * f1, z1 = az + (bz - az) * f1, out = 1.7;
        const P = [[w0 + nx * out, base + 2.1, z0 + nz * out], [w1 + nx * out, base + 2.1, z1 + nz * out], [w1, base + 2.45, z1], [w0, base + 2.45, z0]], uv = [[0, 0], [5, 0], [5, 1.7], [0, 1.7]];
        W.quad(P, 20, seed, col, uv);
        W.quad([...P].reverse(), 20, seed, col, uv);
      }
    }
  } else if (near.road.cls >= 4 && r3 < quarter.fence && near.dist < 26) {
    const hwR = near.road.width / 2 + 1.1, rx = (b.x - near.x) / near.dist, rz = (b.z - near.z) / near.dist;
    if (bd - hwR < 1.6 || near.dist < hwR + 2) return;
    const tx = -rz, tz = rx, px = near.x + rx * hwR, pz = near.z + rz * hwR, half = Math.min(9, L / 2 + 1.8), wy = h(px, pz), gate = (r1 - 0.5) * (half - 2.5), col = r2 > 0.5 ? pick(quarter.slabs, r1) : wc;
    const seg = (s0: number, s1: number, st2: number, cc: Rgb, y1: number) => {
      W.wall(px + tx * s0, pz + tz * s0, px + tx * s1, pz + tz * s1, wy - 0.4, wy + y1, wy, st2, seed, cc, 0);
      W.wall(px + rx * 0.2 + tx * s1, pz + rz * 0.2 + tz * s1, px + rx * 0.2 + tx * s0, pz + rz * 0.2 + tz * s0, wy - 0.4, wy + y1, wy, st2, seed, cc, 0);
    };
    seg(-half, gate - 1.5, 9, col, 2.15);
    seg(gate - 1.5, gate + 1.5, 10, GATES[(r3 * 5) & 3], 2.3);
    seg(gate + 1.5, half, 9, col, 2.15);
  }
}
const s2 = (b: BuildingRec) => Math.min(b.w, b.d);

/** High-rises of four families, so that a skyline never repeats the same box. */
function tower(W: Writer, F: Frame, b: BuildingRec, y0: number, base: number, top: number, lit: number, wc: Rgb, rc: Rgb, r1: number, r2: number, q: Quarter) {
  const hw = b.w / 2, hd = b.d / 2, st = b.type, sd = b.seed, kind = (r2 * 4) | 0, pale = pick(q.slabs, r1);
  let cu = hw, cd = hd, roofY = top;
  if (kind === 0) { // wide base, slimmer shaft
    const py = base + 2 * 3.1 + 0.4;
    block(W, F, 0, 0, hw, hd, y0, py + 0.8, base, 2, sd, pale, lit);
    lid(W, F, 0, 0, hw, hd, py, 21, sd, rc);
    cu = hw * 0.8; cd = hd * 0.84;
    capped(W, F, 0, 0, cu, cd, py, top + 0.9, 0.9, base, st, sd, wc, lit);
  } else if (kind === 1) { // steps back towards the top
    const y1 = base + Math.round(b.lv * 0.7) * 3.1;
    capped(W, F, 0, 0, hw, hd, y0, y1 + 0.7, 0.7, base, st, sd, wc, lit);
    lid(W, F, 0, 0, hw, hd, y1, 21, sd, rc);
    cu = hw * 0.76; cd = hd * 0.78;
    capped(W, F, 0, 0, cu, cd, y1, top + 0.9, 0.9, base, st, sd, wc, lit);
  } else if (kind === 2) { // slab between two blind stair cores
    const al = hw >= hd;
    capped(W, F, 0, 0, hw, hd, y0, top + 0.7, 0.7, base, st, sd, wc, lit);
    for (const s of [-1, 1]) box(W, F, al ? s * hw : 0, al ? 0 : s * hd, al ? 1.6 : Math.max(2, hw * 0.45), al ? Math.max(2, hd * 0.45) : 1.6, y0, top + 3.4 - y0, sd, pale);
  } else { // façade ribs from the ground to the crown
    capped(W, F, 0, 0, hw, hd, y0, top + 0.9, 0.9, base, st, sd, wc, lit);
    for (const [al, half, off] of [[true, hw, hd], [false, hd, hw]] as const) { const n = Math.max(2, Math.round(half / 3)); for (let k = 0; k <= n; k++) for (const s of [-1, 1]) { const t = (k / n) * 2 * half - half; block(W, F, al ? t : s * (off + 0.22), al ? s * (off + 0.22) : t, al ? 0.22 : 0.24, al ? 0.24 : 0.22, y0, top + 1.7, base, 9, sd, pale); } }
  }
  lid(W, F, 0, 0, cu - 0.02, cd - 0.02, roofY, 21, sd, rc);
  box(W, F, cu * 0.15, 0, cu * 0.42, cd * 0.46, roofY, 3.4, sd, pale);
  for (let k = 0; k < 4; k++) box(W, F, -cu * (0.45 + (k % 2) * 0.28), cd * (k < 2 ? 0.45 : -0.45), 0.95, 0.75, roofY, 1.3, sd, METAL);
  if (r1 > 0.45) box(W, F, cu * 0.15, 0, 0.16, 0.16, roofY + 3.4, 6 + r1 * 9, sd, METAL);
}

/** Stone block with a zinc mansard, chimney stacks along the party walls. */
function parisian(W: Writer, b: BuildingRec, F: Frame, y0: number, base: number, top: number, lit: number, wc: Rgb, rc: Rgb, r1: number, r2: number) {
  const hw = b.w / 2, hd = b.d / 2, seed = b.seed, p = b.poly ?? [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]].flatMap(([u, v]) => [F.X(u, v) - b.x, F.Z(u, v) - b.z]), n = p.length / 2, small = Math.min(b.w, b.d);
  const d = Math.min(1.7, small * 0.17), rise = b.lv >= 3 ? 2.7 : 1.4, inn: number[] = [], id: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i + n - 1) % n, c = (i + 1) % n, l1 = Math.hypot(p[i * 2] - p[a * 2], p[i * 2 + 1] - p[a * 2 + 1]) || 1, l2 = Math.hypot(p[c * 2] - p[i * 2], p[c * 2 + 1] - p[i * 2 + 1]) || 1;
    let nx = -(p[i * 2 + 1] - p[a * 2 + 1]) / l1 - (p[c * 2 + 1] - p[i * 2 + 1]) / l2, nz = (p[i * 2] - p[a * 2]) / l1 + (p[c * 2] - p[i * 2]) / l2;
    const l = Math.hypot(nx, nz) || 1, k = Math.min(1.6, 2 / l);
    nx /= l; nz /= l;
    inn.push(p[i * 2] + nx * d * k, p[i * 2 + 1] + nz * d * k);
  }
  let u = 0;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, ax = b.x + p[i * 2], az = b.z + p[i * 2 + 1], bx = b.x + p[j * 2], bz = b.z + p[j * 2 + 1], L = Math.hypot(bx - ax, bz - az);
    W.wall(ax, az, bx, bz, y0, top, base, 8, seed, wc, lit, u);
    W.quad([[ax, top, az], [bx, top, bz], [b.x + inn[j * 2], top + rise, b.z + inn[j * 2 + 1]], [b.x + inn[i * 2], top + rise, b.z + inn[i * 2 + 1]]], 28, seed, rc, [[u, 0], [u + L, 0], [u + L - d, 3], [u + d, 3]], lit);
    u += L;
  }
  for (let i = 0; i < n; i++) id.push(W.v(b.x + inn[i * 2], top + rise, b.z + inn[i * 2 + 1], 0, 1, 0, inn[i * 2], 40 + inn[i * 2 + 1], 28, seed, rc, 0));
  const t = earclip(inn);
  for (let i = 0; i < t.length; i += 3) W.i.push(id[t[i]], id[t[i + 1]], id[t[i + 2]]);
  if (b.lv >= 3 && small > 7) for (const s of r1 > 0.5 ? [-1, 1] : [r2 > 0.5 ? 1 : -1]) { const al = hw >= hd, k = Math.max(0.5, (al ? hw : hd) * 0.72); box(W, F, al ? s * k : (r2 - 0.5) * hw * 0.3, al ? (r2 - 0.5) * hd * 0.3 : s * k, al ? 0.35 : 1.7, al ? 1.7 : 0.35, top + rise - 0.3, 1.5, seed, wc); box(W, F, al ? s * k : (r2 - 0.5) * hw * 0.3, al ? (r2 - 0.5) * hd * 0.3 : s * k, al ? 0.2 : 1.5, al ? 1.5 : 0.2, top + rise + 1.2, 0.55, seed, POTS); }
}

/** Covered terrace on posts in front of a house. */
function porch(W: Writer, F: Frame, hd: number, hw: number, base: number, seed: number, c: Rgb) {
  const w = Math.min(hw * 0.7, 3.4), v = hd + 1.3;
  box(W, F, 0, v, w, 1.35, base + 2.55, 0.2, seed, c);
  for (const s of [-1, 1]) block(W, F, s * (w - 0.25), hd + 2.4, 0.13, 0.13, base - 0.3, base + 2.55, base, 9, seed, c);
}

/** Balcony slabs with a solid parapet, one long band or several separate ones. */
function balcony(W: Writer, F: Frame, s: number, w: number, hd: number, y: number, seed: number, c: Rgb, parts: number) {
  for (let k = 0; k < parts; k++) {
    const wd = (w / parts) * (parts > 1 ? 0.62 : 1), m = ((k + 0.5) / parts - 0.5) * w, o = 1.25, v0 = s * hd, v1 = s * (hd + o), a = m - wd / 2, b = m + wd / 2;
    const top = [F.P(a, y, v0), F.P(b, y, v0), F.P(b, y, v1), F.P(a, y, v1)], bot = [F.P(a, y - 0.16, v0), F.P(a, y - 0.16, v1), F.P(b, y - 0.16, v1), F.P(b, y - 0.16, v0)], uv = [[0, 0], [wd, 0], [wd, o], [0, o]];
    if (s < 0) { top.reverse(); bot.reverse(); }
    W.quad(top, 21, seed, c, uv);
    W.quad(bot, 21, seed, c, uv);
    const f = (u0: number, q0: number, u1: number, q1: number) => (s < 0 ? W.wall(F.X(u0, q0), F.Z(u0, q0), F.X(u1, q1), F.Z(u1, q1), y - 0.16, y + 0.95, y - 0.2, 9, seed, c, 0) : W.wall(F.X(u1, q1), F.Z(u1, q1), F.X(u0, q0), F.Z(u0, q0), y - 0.16, y + 0.95, y - 0.2, 9, seed, c, 0));
    f(a, v1, b, v1);
    f(a, v0, a, v1);
    f(b, v1, b, v0);
  }
}
function steeple(W: Writer, F: Frame, u: number, v: number, y0: number, y1: number, seed: number, c: Rgb, rc: Rgb) {
  const h = 1.7, C = [[-h, -h], [h, -h], [h, h], [-h, h]];
  block(W, F, u, v, h, h, y0, y1, y0, 9, seed, c);
  for (let i = 0; i < 4; i++) { const a = C[i], b = C[(i + 1) % 4]; W.quad([F.P(u + a[0] * 1.15, y1, v + a[1] * 1.15), F.P(u + b[0] * 1.15, y1, v + b[1] * 1.15), F.P(u, y1 + 4.5, v)], 20, seed, rc, [[0, 0], [3, 0], [1.5, 4]]); }
}
