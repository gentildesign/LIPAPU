import type { Geo, Kit, V3 } from '@/engine/Geo';
import type { CityId } from '@/core/types';
import { KINSHASA_SITES } from './kinshasa';
import { PLACE_SITES, type Gathering, type Parked } from './places';
import { INSTITUTION_SITES } from './institutions';
import { CROSSING_SITES } from './crossings';

/**
 * Landmarks modelled by hand, at their real coordinates and with their published heights. Shapes are simplified
 * interpretations, good enough to be recognised from the air and from a taxiway. Local axes: x along the façade,
 * z towards the front, y up; `ang` is the heading of the front.
 */
export type Ground = (x: number, z: number) => number;

export interface Site {
  id: string;
  name: string;
  lat: number;
  lon: number;
  ang?: number;
  /** Radius levelled under the model. */
  flat?: number;
  /** Mapped buildings closer than this are replaced by the model. */
  clear: number;
  /** Stands over water. */
  over?: boolean;
  /**
   * `ground` gives the height of the terrain at a local point, relative to the centre (for sites on a slope);
   * `free` tells whether a local point is clear of every street.
   */
  build: (k: Kit, ground: Ground, free: (x: number, z: number) => boolean) => void;
  /** Collision boxes: width, depth, height, x, z and an optional turn of the box itself. */
  solids?: [number, number, number, number?, number?, number?][];
  /** Trees planted with the model: kind, x, z, scale. */
  trees?: ['shade' | 'mango' | 'palm' | 'bush', number, number, number][];
  /** Red obstruction lights. */
  beacons?: V3[];
  lamps?: () => [number, number, number, number, number, number, number][];
  /** Open ground around the model that no invented house may take: x, z, radius. */
  keep?: [number, number, number][];
  /** Not drawn beyond this distance: squares made of small things. */
  cull?: number;
  /** Turning Ferris wheel: hub position, radius, heading of its axle, number of cabins. */
  wheel?: { x: number; y: number; z: number; r: number; head: number; cabins: number };
  /** Vehicles parked for good, and people standing about. */
  cars?: Parked[];
  crowd?: Gathering[];
}

const D = Math.PI / 180, P = (x: number, y: number, z: number): V3 => [x, y, z], TAU = Math.PI * 2;

// ------------------------------------------------------------ shared shapes
const dome = (g: Geo, x: number, y: number, z: number, r: number, h: number, seg = 24) => g.lathe(Array.from({ length: 11 }, (_, i) => [Math.max(0, Math.cos((i / 10) * Math.PI / 2)) * r, Math.sin((i / 10) * Math.PI / 2) * h] as [number, number]), x, z, seg, y, -1);
const ring = (g: Geo, x: number, y: number, z: number, r: number, h: number, n: number, t: number) => { for (let i = 0; i < n; i++) { const a = (i / n) * TAU; g.cyl(x + Math.cos(a) * r, y, z + Math.sin(a) * r, t, h, 8); } };
/** Gable roof with the ridge along z. */
const gable = (g: Geo, wall: Geo, x: number, y: number, z: number, w: number, l: number, h: number, ov = 0.8) => {
  for (const s of [-1, 1]) g.quad(P(x + s * (w / 2 + ov), y - (ov * 2 * h) / w, z - l / 2 - ov), P(x + s * (w / 2 + ov), y - (ov * 2 * h) / w, z + l / 2 + ov), P(x, y + h, z + l / 2 + ov), P(x, y + h, z - l / 2 - ov), P(s, 1, 0));
  for (const s of [-1, 1]) wall.triFlat(P(x - w / 2, y, z + (s * l) / 2), P(x + w / 2, y, z + (s * l) / 2), P(x, y + h, z + (s * l) / 2), P(0, 0, s));
};
const spire = (g: Geo, x: number, y: number, z: number, r: number, h: number) => { const c = [[-r, -r], [r, -r], [r, r], [-r, r]]; for (let i = 0; i < 4; i++) { const a = c[i], b = c[(i + 1) % 4]; g.triFlat(P(x + a[0], y, z + a[1]), P(x + b[0], y, z + b[1]), P(x, y + h, z), P(a[0] + b[0], r, a[1] + b[1])); } };
/** Rectangular tower with floor bands and mullions. */
const shaft = (k: Kit, x: number, z: number, w: number, d: number, y: number, h: number, glass: string, frame: string, floor = 3.8, bay = 3, band = 0.7) => {
  k.to(glass).box(x, y, z, w, h, d);
  for (let f = 0; f <= Math.floor(h / floor); f++) k.to(frame).box(x, y + f * floor, z, w + 0.3, band, d + 0.3);
  if (bay > 0) for (const s of [-1, 1]) { for (let i = 0; i <= Math.round(w / bay); i++) k.to(frame).box(x - w / 2 + (i * w) / Math.round(w / bay), y, z + s * (d / 2 + 0.1), 0.25, h, 0.35); for (let i = 0; i <= Math.round(d / bay); i++) k.to(frame).box(x + s * (w / 2 + 0.1), y, z - d / 2 + (i * d) / Math.round(d / bay), 0.35, h, 0.25); }
};
/** Elliptical stadium: terraces, outer ribs, optional ring roof. */
const stadium = (A: number, B: number, H: number, roof: string | null) => (k: Kit) => {
  const co = k.to('betonClair'), se = k.to('gradins'), N = 60, E = (t: number, r: number, y: number): V3 => P(Math.cos(t) * (A - r), y, Math.sin(t) * (B - r));
  for (let i = 0; i < N; i++) {
    const a = (i / N) * TAU, b = ((i + 1) / N) * TAU, m = (a + b) / 2, o = P(Math.cos(m), 0, Math.sin(m)), depth = Math.min(A, B) * 0.42, R = 10;
    for (let s = 0; s < R; s++) { const r0 = 1 + (s * depth) / R, r1 = r0 + depth / R, y0 = H - (s * H) / R; se.quad(E(a, r0, y0), E(b, r0, y0), E(b, r1, y0), E(a, r1, y0), P(0, 1, 0)); se.quad(E(a, r1, y0), E(b, r1, y0), E(b, r1, y0 - H / R), E(a, r1, y0 - H / R), P(-o[0], 0, -o[2])); }
    co.quad(E(a, 0, 0), E(b, 0, 0), E(b, 0, H + 1), E(a, 0, H + 1), o);
    if (i % 2 === 0) co.beam(E(a, -3, 0), E(a, -0.4, H + (roof ? 6 : 0)), 1, 1.4);
    if (roof) { const g = k.to(roof), y = H + 6; g.quad(E(a, -6, y + 1), E(b, -6, y + 1), E(b, depth * 0.8, y - 1), E(a, depth * 0.8, y - 1), P(0, 1, 0)); g.quad(E(a, -6, y), E(b, -6, y), E(b, depth * 0.8, y - 2), E(a, depth * 0.8, y - 2), P(0, -1, 0)); g.quad(E(a, -6, y), E(b, -6, y), E(b, -6, y + 1), E(a, -6, y + 1), o); }
  }
  k.to('piste').poly(Array.from({ length: 40 }, (_, i) => E((i / 40) * TAU, Math.min(A, B) * 0.43, 0.2)), P(0, 1, 0));
  k.to('pelouse').box(0, 0, 0, 105, 0.35, 68);
};
/** Church with nave along z, one or two towers at the front. */
const church = (o: { l: number; w: number; h: number; rise: number; wall: string; roof: string; trim?: string; towers: 0 | 1 | 2; th: number; tw: number; cap: number; side?: number; transept?: number }) => (k: Kit) => {
  const W = k.to(o.wall), R = k.to(o.roof), G = k.to('verre'), T = k.to(o.trim ?? o.wall);
  W.box(0, -1, 0, o.w, o.h + 1, o.l);
  gable(R, W, 0, o.h, 0, o.w, o.l, o.rise);
  if (o.side) for (const s of [-1, 1]) { W.box(s * (o.w / 2 + o.side / 2), -1, -o.l * 0.03, o.side, o.h * 0.5 + 1, o.l * 0.9); R.quad(P(s * (o.w / 2 + o.side + 0.5), o.h * 0.5, -o.l * 0.49), P(s * (o.w / 2 + o.side + 0.5), o.h * 0.5, o.l * 0.43), P((s * o.w) / 2, o.h * 0.72, o.l * 0.43), P((s * o.w) / 2, o.h * 0.72, -o.l * 0.49), P(s, 2, 0)); }
  if (o.transept) { W.box(0, -1, -o.l * 0.18, o.transept, o.h + 1, o.w * 0.9); for (const s of [-1, 1]) R.quad(P(-o.transept / 2 - 0.5, o.h, -o.l * 0.18 + s * (o.w * 0.45 + 0.6)), P(o.transept / 2 + 0.5, o.h, -o.l * 0.18 + s * (o.w * 0.45 + 0.6)), P(o.transept / 2 + 0.5, o.h + o.rise, -o.l * 0.18), P(-o.transept / 2 - 0.5, o.h + o.rise, -o.l * 0.18), P(0, 1, s)); }
  const n = Math.round(o.l / 6);
  for (let i = 0; i < n; i++) for (const s of [-1, 1]) { const z = -o.l / 2 + (i + 0.5) * (o.l / n); G.box(s * (o.w / 2 + 0.05), o.h * 0.45, z, 0.2, o.h * 0.4, 1.7); T.box(s * (o.w / 2 + (o.side ?? 0) + 0.4), 0, z + o.l / n / 2, 0.8, o.h * (o.side ? 0.5 : 0.8), 0.8); }
  for (const s of o.towers === 2 ? [-1, 1] : o.towers ? [0] : []) {
    const x = (s * (o.w - o.tw * 0.7)) / 1.6 + (o.towers === 1 ? o.w / 2 + o.tw / 2 : 0), z = o.l / 2 - o.tw * 0.35;
    W.box(x, -1, z, o.tw, o.th + 1, o.tw);
    for (const y of [o.th * 0.55, o.th * 0.78]) { G.box(x, y, z, o.tw * 0.36, o.th * 0.13, o.tw + 0.1); G.box(x, y, z, o.tw + 0.1, o.th * 0.13, o.tw * 0.36); }
    T.box(x, o.th, z, o.tw + 0.8, 1, o.tw + 0.8);
    if (o.cap) spire(R, x, o.th + 1, z, o.tw / 2, o.cap);
  }
  G.box(0, o.h * 0.62, o.l / 2 + 0.05, o.w * 0.3, o.h * 0.3, 0.2);
  k.to('sombre').box(0, 0, o.l / 2 + 0.1, o.w * 0.2, o.h * 0.35, 0.3);
};
/** Classical building with a colonnaded drum and a dome. */
const domed = (o: { w: number; d: number; h: number; r: number; drum: number; dh: number; mat: string; cap: string; lantern: number; gold?: boolean }) => (k: Kit) => {
  const W = k.to(o.mat);
  W.box(0, -1, 0, o.w, o.h + 1, o.d);
  W.box(0, o.h, 0, o.w * 0.94, 1.4, o.d * 0.94);
  for (let i = 0; i < 8; i++) W.cyl(-o.w * 0.2 + (i * o.w * 0.4) / 7, 0, o.d / 2 + 4, 1, o.h * 0.78, 12);
  W.box(0, o.h * 0.78, o.d / 2 + 3, o.w * 0.46, 2.4, 6.5);
  gable(k.to('ardoise'), W, 0, o.h * 0.78 + 2.4, o.d / 2 + 3, o.w * 0.46, 6.5, 5);
  W.cyl(0, o.h, 0, o.r * 1.02, o.drum, 32);
  ring(W, 0, o.h, 0, o.r * 1.16, o.drum, 24, 0.6);
  W.cyl(0, o.h + o.drum, 0, o.r * 1.24, 1.4, 32);
  dome(k.to(o.cap), 0, o.h + o.drum + 1.4, 0, o.r, o.dh, 32);
  if (o.gold) for (let i = 0; i < 12; i++) { const a = (i / 12) * TAU; for (let j = 0; j < 6; j++) { const t = (j / 6) * 1.35, u = ((j + 1) / 6) * 1.35, y = o.h + o.drum + 1.4; k.to('or').beam(P(Math.cos(a) * Math.cos(t) * o.r * 1.01, y + Math.sin(t) * o.dh, Math.sin(a) * Math.cos(t) * o.r * 1.01), P(Math.cos(a) * Math.cos(u) * o.r * 1.01, y + Math.sin(u) * o.dh, Math.sin(a) * Math.cos(u) * o.r * 1.01), 1.3, 0.4); } }
  const y = o.h + o.drum + 1.2 + o.dh;
  k.to(o.gold ? 'or' : o.mat).cyl(0, y - 0.6, 0, o.r * 0.18, o.lantern * 0.45, 12);
  spire(k.to(o.gold ? 'or' : o.cap), 0, y + o.lantern * 0.42, 0, o.r * 0.12, o.lantern * 0.55);
};

// ------------------------------------------------------------ Paris
const eiffel = (k: Kit) => {
  const g = k.to('ferEiffel');
  // Half width of the tower and width of one leg, by height
  const T: [number, number, number][] = [[0, 62.4, 25], [20, 51, 20.5], [40, 41.5, 17], [57.6, 34.6, 14.6], [75, 28.6, 12.4], [95, 23.2, 10.6], [115.7, 18.9, 9.4], [135, 15.6, 8.6], [155, 13, 8], [178, 10.7, 8], [200, 9, 9], [225, 7.4, 7.4], [250, 6.2, 6.2], [276, 5.2, 5.2]];
  const at = (y: number): [number, number] => { let i = 0; while (i + 2 < T.length && T[i + 1][0] < y) i++; const a = T[i], b = T[i + 1], t = (y - a[0]) / (b[0] - a[0]); return [a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; };
  const ys = [0]; while (ys[ys.length - 1] < 270) { const y = ys[ys.length - 1]; ys.push(Math.min(276, y + (y < 57 ? 9.6 : y < 115 ? 9.7 : y < 190 ? 8.5 : 7.6))); }
  for (let n = 0; n + 1 < ys.length; n++) {
    const y0 = ys[n], y1 = ys[n + 1], [w0, l0] = at(y0), [w1, l1] = at(y1), th = y0 < 115 ? 1.25 : y0 < 200 ? 0.8 : 0.55;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const c = (w: number, l: number, y: number, i: number, j: number) => P(sx * (w - i * l), y, sz * (w - j * l)), Q = [[0, 0], [1, 0], [1, 1], [0, 1]];
      for (let q = 0; q < 4; q++) {
        const [i, j] = Q[q], [a, b] = Q[(q + 1) % 4];
        g.beam(c(w0, l0, y0, i, j), c(w1, l1, y1, i, j), th);
        g.beam(c(w0, l0, y0, i, j), c(w1, l1, y1, a, b), th * 0.42);
        g.beam(c(w0, l0, y0, a, b), c(w1, l1, y1, i, j), th * 0.42);
        g.beam(c(w1, l1, y1, i, j), c(w1, l1, y1, a, b), th * 0.42);
      }
    }
  }
  for (const [y, w, h] of [[56, 36.5, 5.4], [114, 20.6, 4.6], [274, 8.4, 4]] as const) { for (const s of [-1, 1]) { g.box(0, y, s * (w - 3), w * 2, h, 6); g.box(s * (w - 3), y, 0, 6, h, w * 2); } g.box(0, y + h - 0.6, 0, w * 1.9, 0.6, w * 1.9); }
  // Great arches between the feet
  for (const s of [-1, 1]) for (const ax of [0, 1]) for (let i = 0; i < 18; i++) { const a = (i / 18) * Math.PI, b = ((i + 1) / 18) * Math.PI, q = (t: number, r: number) => { const u = Math.cos(t) * r, y = 9 + Math.sin(t) * (r + 5), o = s * (at(Math.min(50, Math.max(0, y)))[0] - 1.5); return ax ? P(o, y, u) : P(u, y, o); }; g.beam(q(a, 37), q(b, 37), 1.6, 2.2); g.beam(q(a, 41), q(b, 41), 0.7); g.beam(q(a, 37), q(b, 41), 0.4); }
  g.cyl(0, 278, 0, 4.4, 9, 12, 3.2);
  g.cyl(0, 287, 0, 2.4, 14, 10, 1.4);
  g.cyl(0, 300, 0, 0.8, 30, 8, 0.3);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.to('pierre').box(sx * 50, -1, sz * 50, 27, 4, 27);
  for (let i = 0; i < 2; i++) k.to('pelouse').box(0, 0, -150 - i * 200, 60, 0.3, 170);
};
const arch = (k: Kit, w: number, d: number, h: number, ow: number, oh: number, mat: string, side = 0, sh = 0) => {
  // Solid block pierced by a round-headed passage along z, and a smaller one along x
  const g = k.to(mat), n = 14, r = ow / 2;
  for (const s of [-1, 1]) {
    if (!side) g.box(s * (w / 2 + r) / 2, -1, 0, w / 2 - r, h + 1, d);
    else { const pw = w / 2 - r; for (const e of [-1, 1]) g.box(s * (r + pw / 2), -1, e * (d / 2 + side / 2) / 2, pw, h + 1, d / 2 - side / 2); g.box(s * (r + pw / 2), sh, 0, pw, h - sh, side); for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI, x = -Math.cos(a) * side / 2, x1 = -Math.cos(((i + 1) / n) * Math.PI) * side / 2, y = sh - side / 2 + Math.sin((i + 0.5) / n * Math.PI) * side / 2; g.box(s * (r + pw / 2), y, (x + x1) / 2, pw, sh - y + 0.1, Math.abs(x1 - x) + 0.02); } }
  }
  g.box(0, oh, 0, ow, h - oh, d);
  for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI, b = ((i + 1) / n) * Math.PI, x0 = -Math.cos(a) * r, x1 = -Math.cos(b) * r, y = oh - r + Math.sin((a + b) / 2) * r; g.box((x0 + x1) / 2, y, 0, x1 - x0 + 0.02, oh - y + 0.1, d); }
};
const triomphe = (k: Kit) => {
  arch(k, 44.8, 22.2, 49.5, 14.6, 29.2, 'pierre', 8.4, 18.7);
  const s = k.to('pierreS'), p = k.to('pierre');
  for (const y of [21, 37.4, 45.8]) p.box(0, y, 0, 47.2, 1.3, 24.6);
  s.box(0, 38.8, 0, 45.3, 2.6, 22.7);
  for (let i = 0; i < 15; i++) for (const z of [-1, 1]) s.box(-20 + i * 2.86, 42.4, z * 11.3, 1.5, 2.6, 0.4);
  for (const x of [-1, 1]) for (const z of [-1, 1]) { s.box(x * 14.8, 3, z * 11.8, 7.4, 11.5, 1.8); s.box(x * 14.8, 24, z * 11.3, 8, 5, 0.5); }
  k.to('dallage').cyl(0, -0.4, 0, 62, 0.5, 48);
};
/** Long stone wing with tall windows and a slate mansard roof, between two points. */
const wing = (k: Kit, x0: number, z0: number, x1: number, z1: number, w: number, h: number) => {
  const L = Math.hypot(x1 - x0, z1 - z0), ux = (x1 - x0) / L, uz = (z1 - z0) / L, W = k.to('pierre'), S = k.to('ardoise'), G = k.to('verre'), q = (a: number, s: number, y: number): V3 => P(x0 + ux * a - uz * s, y, z0 + uz * a + ux * s), hw = w / 2;
  for (const s of [-1, 1]) {
    const o = P(-uz * s, 0, ux * s);
    W.quad(q(0, s * hw, -4), q(L, s * hw, -4), q(L, s * hw, h), q(0, s * hw, h), o, [0, 0, L, h + 4]);
    S.quad(q(0, s * hw, h), q(L, s * hw, h), q(L - 3.4, s * (hw - 3.4), h + 7), q(3.4, s * (hw - 3.4), h + 7), P(o[0], 0.6, o[2]), [0, 0, L, 8]);
    for (let a = 4; a < L - 3; a += 6.4) for (const [y, e] of [[3, 6], [12, 5.5]]) G.quad(q(a, s * (hw + 0.14), y), q(a + 2.4, s * (hw + 0.14), y), q(a + 2.4, s * (hw + 0.14), y + e), q(a, s * (hw + 0.14), y + e), o);
    W.beam(q(0, s * (hw + 0.3), h - 0.4), q(L, s * (hw + 0.3), h - 0.4), 0.9, 1);
  }
  for (const [a, b, d] of [[0, 3.4, -1], [L, L - 3.4, 1]]) { const o = P(ux * d, 0, uz * d); W.quad(q(a, -hw, -4), q(a, hw, -4), q(a, hw, h), q(a, -hw, h), o, [0, 0, w, h + 4]); S.quad(q(a, -hw, h), q(a, hw, h), q(b, hw - 3.4, h + 7), q(b, 3.4 - hw, h + 7), P(o[0], 0.6, o[2])); }
  S.quad(q(3.4, -hw + 3.4, h + 7), q(L - 3.4, -hw + 3.4, h + 7), q(L - 3.4, hw - 3.4, h + 7), q(3.4, hw - 3.4, h + 7), P(0, 1, 0));
};
/** Wings of the Louvre palace: Cour Carrée, Richelieu and Rivoli to the north, Denon and the river gallery to the south. */
const PALACE: [number, number, number, number, number, number][] = [
  [136, -74, 136, 92, 24, 22], [300, -74, 300, 92, 24, 22], [148, 80, 288, 80, 24, 22], [148, -62, 288, -62, 24, 22],
  [-92, 74, 124, 74, 26, 22], [-92, 122, 124, 122, 20, 22], [-82, 87, -82, 112, 20, 22], [114, 87, 114, 112, 20, 22], [-385, 116, -102, 122, 15, 19],
  [-92, -74, 124, -74, 26, 22], [-92, -116, 124, -112, 20, 22], [-82, -106, -82, -87, 20, 22], [-331, -152, -102, -122, 15, 19],
];
const louvre = (k: Kit) => {
  for (const w of PALACE) wing(k, ...w);
  for (const [x, z] of [[136, 9], [-82, 74], [-82, -74], [20, 74], [20, -74], [-385, 116], [-331, -152], [300, 9]]) { k.to('pierre').box(x, -4, z, 30, 32, 30); spire(k.to('ardoise'), x, 28, z, 15, 17); }
  k.to('dallage').box(14, -2, 0, 216, 2.2, 120); k.to('dallage').box(218, -2, 9, 140, 2.2, 120);
  const g = k.to('verreClair'), m = k.to('blanc');
  spire(g, 0, 0, 0, 17.7, 21.6);
  for (const [r, h, x, z] of [[4, 5, 26, 0], [4, 5, -26, 0], [4, 5, 0, -27]] as const) spire(g, x, 0, z, r, h);
  for (let i = 0; i <= 12; i++) { const t = i / 12, r = 17.8 * (1 - t), y = 21.6 * t; for (const s of [-1, 1]) { if (r > 0.2) { m.beam(P(-r, y, s * r), P(r, y, s * r), 0.13); m.beam(P(s * r, y, -r), P(s * r, y, r), 0.13); } const u = -17.8 + i * 2.97; m.beam(P(u, 0, s * 17.8), P(0, 21.7, 0), 0.1); m.beam(P(s * 17.8, 0, u), P(0, 21.7, 0), 0.1); } }
  for (const s of [-1, 1]) k.to('eau').triFlat(P(s * 20, 0.2, 20), P(s * 44, 0.2, 20), P(s * 20, 0.2, -6), P(0, 1, 0));
};
const notreDame = (k: Kit) => {
  church({ l: 118, w: 14, h: 33, rise: 11, wall: 'pierre', roof: 'ardoise', towers: 0, th: 0, tw: 0, cap: 0, side: 13, transept: 48 })(k);
  const W = k.to('pierre'), G = k.to('verre');
  for (const s of [-1, 1]) { W.box(s * 14.5, -1, 58, 13, 70, 13); for (const [ox, oz] of [[0, 6.6], [0, -6.6], [6.6, 0], [-6.6, 0]]) for (const e of [-1, 1]) G.box(s * 14.5 + ox + (oz ? e * 2.2 : 0), 47, 58 + oz + (ox ? e * 2.2 : 0), oz ? 1.8 : 0.3, 15, ox ? 1.8 : 0.3); }
  W.box(0, -1, 58, 40, 45, 12);
  k.to('verreBleu').drum(P(0, 32, 64), P(0, 32, 64.4), [[0, 5], [1, 5], [1, 0]], 28);
  for (const x of [-13, 0, 13]) k.to('sombre').box(x, 0, 64.1, 5, 10, 0.4);
  for (let i = 0; i < 11; i++) for (const s of [-1, 1]) W.beam(P(s * 20, 14, -52 + i * 9.6), P(s * 7, 29, -52 + i * 9.6), 0.8, 1.6);
  spire(k.to('ardoise'), 0, 44, -118 * 0.18, 2.4, 52);
  W.cyl(0, -1, -59, 7, 34, 20);
  dome(k.to('ardoise'), 0, 33, -59, 7.4, 9);
};
const sacreCoeur = (k: Kit) => {
  const W = k.to('blanc');
  W.box(0, -1, 0, 35, 22, 78);
  W.box(0, -1, 6, 56, 20, 34);
  for (const [x, z, r, y, h] of [[0, 4, 9.5, 36, 26], [-16, 18, 4.6, 26, 13], [16, 18, 4.6, 26, 13], [-16, -10, 4.6, 26, 13], [16, -10, 4.6, 26, 13]] as const) { W.cyl(x, 20, z, r, y - 20, 24); ring(W, x, 21, z, r * 1.1, y - 21, 12, 0.5); dome(W, x, y, z, r * 1.06, h, 24); W.cyl(x, y + h - 1, z, r * 0.16, r * 0.8, 10); }
  W.box(0, -1, -44, 11, 72, 11); dome(W, 0, 71, -44, 6, 13);
  for (const x of [-7, 0, 7]) k.to('sombre').box(x, 0, 39.1, 4.4, 8, 0.4);
  W.box(0, 12, 42, 26, 2, 6); for (const s of [-13, -4, 4, 13]) W.cyl(s, 0, 44, 1, 12, 10);
  for (let i = 0; i < 9; i++) k.to('dallage').box(0, -2 - i * 1.6, 50 + i * 7, 40, 2, 7);
};
const grandeArche = (k: Kit) => {
  const W = k.to('blanc'), g = k.to('verreClair');
  for (const s of [-1, 1]) { g.box(s * 45.6, 4, 0, 18.4, 100, 104); W.box(s * 54.6, 0, 0, 1.2, 110, 112); W.box(s * 36, 4, 0, 0.8, 92, 112); for (const z of [-1, 1]) for (let i = 0; i <= 6; i++) W.box(s * 45.5, 4 + i * 17, z * 53, 19, 0.8, 5); }
  W.box(0, 106, 0, 110, 4.5, 112); g.box(0, 98, 0, 108, 9, 104); W.box(0, 95.6, 0, 108, 2.6, 112); W.box(0, 0, 0, 112, 4.4, 116);
  k.to('tissu').box(0, 22, 0, 46, 0.5, 40);
};
const montparnasse = (k: Kit) => {
  const g = k.to('sombre'), v = k.to('verreBleu'), R = 14, H = 209, F = (t: number, s: number): V3 => P(-30.5 + 61 * t, 0, s * (R + 2 - (2 * t - 1) ** 2 * 5));
  for (const s of [-1, 1]) for (let i = 0; i < 12; i++) { const a = F(i / 12, s), b = F((i + 1) / 12, s); v.quad(a, b, P(b[0], H, b[2]), P(a[0], H, a[2]), P(0, 0, s)); g.box((a[0] + b[0]) / 2, 0, a[2] + s * 0.3, 0.8, H, 0.9); }
  for (const s of [-1, 1]) g.box(s * 30.8, 0, 0, 1.6, H, 22);
  for (let y = 0; y < H; y += 21) for (const s of [-1, 1]) for (let i = 0; i < 12; i++) g.beam(P(F(i / 12, s)[0], y, F(i / 12, s)[2] + s * 0.2), P(F((i + 1) / 12, s)[0], y, F((i + 1) / 12, s)[2] + s * 0.2), 0.8, 1.6);
  g.box(0, H - 0.5, 0, 61, 1, 26); g.box(0, H, 0, 30, 4, 14);
};
const pompidou = (k: Kit) => {
  const g = k.to('verreClair'), w = k.to('blanc');
  g.box(0, 7, 0, 160, 35, 46);
  for (let f = 0; f <= 5; f++) w.box(0, 7 + f * 7, 0, 166, 0.9, 58);
  for (let i = 0; i <= 13; i++) for (const s of [-1, 1]) { w.cyl(-80 + i * 12.3, 0, s * 28, 0.45, 42, 8); if (i < 13) for (let f = 0; f < 5; f++) { w.beam(P(-80 + i * 12.3, 7 + f * 7, s * 28), P(-80 + (i + 1) * 12.3, 14 + f * 7, s * 28), 0.25); w.beam(P(-80 + i * 12.3, 14 + f * 7, s * 28), P(-80 + (i + 1) * 12.3, 7 + f * 7, s * 28), 0.25); } }
  for (let i = 0; i < 16; i++) k.to(['parasolB', 'vert', 'jaune', 'rouge'][i % 4]).cyl(-76 + i * 10, 2, -31.5, 1.3, 40 + (i % 3) * 3, 12);
  for (let i = 0; i < 6; i++) k.to('verre').tube([P(-70 + i * 24, 7 + i * 6.2, 32), P(-50 + i * 24, 13 + i * 6.2, 32)], 2, 10);
};
const garnier = (k: Kit) => {
  const W = k.to('pierre');
  W.box(0, -1, 0, 70, 27, 130); W.box(0, -1, -12, 101, 24, 46); W.box(0, 26, -30, 40, 26, 46);
  gable(k.to('vertCuivre'), W, 0, 52, -30, 40, 46, 9);
  W.cyl(0, 26, 10, 16, 8, 32); dome(k.to('vertCuivre'), 0, 34, 10, 17, 11, 32); k.to('or').cyl(0, 45, 10, 1.6, 4, 10);
  for (let i = 0; i < 16; i++) W.cyl(-30 + i * 4, 9, 66.5, 0.8, 11, 10);
  W.box(0, 20, 66, 68, 3.4, 4); for (const s of [-1, 1]) k.to('or').box(s * 29, 27, 62, 3, 6, 3);
  for (let i = 0; i < 7; i++) k.to('sombre').box(-24 + i * 8, 0, 65.2, 4, 7, 0.4);
};
const cnit = (k: Kit) => {
  // Concrete shell resting on three points
  const g = k.to('blanc'), R = 118, n = 14, pt = [0, 1, 2].map((i) => [Math.sin((i / 3) * TAU) * R, Math.cos((i / 3) * TAU) * R]);
  for (let e = 0; e < 3; e++) { const a = pt[e], b = pt[(e + 1) % 3]; const q = (t: number, r: number): V3 => { const x = a[0] + (b[0] - a[0]) * t, z = a[1] + (b[1] - a[1]) * t, m = Math.sin(t * Math.PI); return P(x * (1 - r), 46 * (1 - (1 - r) ** 2) * 1 + m * 22 * (1 - r), z * (1 - r)); }; for (let i = 0; i < n; i++) for (let j = 0; j < 6; j++) g.quad(q(i / n, j / 6), q((i + 1) / n, j / 6), q((i + 1) / n, (j + 1) / 6), q(i / n, (j + 1) / 6), P(0, 1, 0)); for (let i = 1; i < n; i++) { const p = q(i / n, 0.03); k.to('verreBleu').box(p[0], 0, p[2], 13, Math.max(1, p[1] - 1.5), 1, Math.atan2(b[0] - a[0], b[1] - a[1]) + Math.PI / 2); } }
};

// ------------------------------------------------------------ Africa
const sainteAnne = (k: Kit) => {
  // Pointed vault covered in green glazed tiles
  const W = k.to('terre'), R = k.to('tuileVerte'), L = 78, n = 10;
  const prof = (t: number): [number, number] => [Math.cos(t * Math.PI / 2) * 13 + 0.01, 7 + Math.sin(t * Math.PI / 2) ** 0.85 * 20];
  for (const s of [-1, 1]) for (let i = 0; i < n; i++) { const [x0, y0] = prof(i / n), [x1, y1] = prof((i + 1) / n); R.quad(P(s * x0, y0, -L / 2), P(s * x0, y0, L / 2), P(s * x1, y1, L / 2), P(s * x1, y1, -L / 2), P(s, 0.6, 0)); }
  for (const s of [-1, 1]) { W.poly([...Array.from({ length: n + 1 }, (_, i) => { const [x, y] = prof(i / n); return P(x, y, s * (L / 2 - 1)); }), ...Array.from({ length: n + 1 }, (_, i) => { const [x, y] = prof(1 - i / n); return P(-x, y, s * (L / 2 - 1)); })], P(0, 0, s)); W.box(s * 13, -1, 0, 1.6, 8.4, L); }
  W.box(0, -1, 0, 26, 8, L - 2);
  for (const s of [-1, 1]) for (let i = 0; i < 9; i++) { const z = -L / 2 + 5 + i * 8.5; W.box(s * 15.5, -1, z, 5, 5.6, 1); R.quad(P(s * 18.5, 4.2, z - 4), P(s * 18.5, 4.2, z + 4), P(s * 13, 8, z + 4), P(s * 13, 8, z - 4), P(s, 1, 0)); }
  const tx = 17, tz = L / 2 - 2;
  W.box(tx, -1, tz, 6.4, 46, 6.4); for (let y = 12; y < 42; y += 6) { k.to('verre').box(tx, y, tz, 1.6, 3.6, 6.6); k.to('verre').box(tx, y, tz, 6.6, 3.6, 1.6); }
  spire(R, tx, 45, tz, 3.6, 22);
  k.to('sombre').box(0, 0, L / 2 - 0.8, 6, 9, 0.5);
};
const nabemba = (k: Kit) => {
  // Concave round tower, wider at the foot and at the crown
  const R = (y: number) => 14.6 - 4.2 * Math.sin(Math.min(1, y / 104) * Math.PI) + (y > 80 ? (y - 80) * 0.09 : 0), prof: [number, number][] = [];
  for (let y = 0; y <= 100; y += 5) prof.push([R(y), y]);
  k.to('verreBleu').lathe(prof, 0, 0, 28, 0, -1);
  for (let f = 0; f <= 30; f++) { const y = f * 3.33; k.to('betonClair').lathe([[R(y) - 0.2, y], [R(y) + 0.45, y], [R(y) + 0.45, y + 1.1], [R(y) - 0.2, y + 1.1]], 0, 0, 28); }
  for (let i = 0; i < 14; i++) { const a = (i / 14) * TAU; for (let y = 0; y < 100; y += 10) k.to('betonClair').beam(P(Math.cos(a) * (R(y) + 0.3), y, Math.sin(a) * (R(y) + 0.3)), P(Math.cos(a) * (R(y + 10) + 0.3), y + 10, Math.sin(a) * (R(y + 10) + 0.3)), 0.7); }
  k.to('betonClair').lathe([[R(100), 100], [R(100) + 1.4, 101], [R(100) + 1.4, 104], [0, 105]], 0, 0, 28);
  k.to('metal').cyl(0, 105, 0, 0.3, 14, 8);
  k.to('betonClair').cyl(0, -1, 0, 26, 6, 32);
};
const palaisCongres = (k: Kit) => {
  const W = k.to('betonClair'), G = k.to('verreBleu');
  W.box(0, -1, 0, 118, 4, 96); G.box(0, 3, 0, 104, 15, 80);
  for (let i = 0; i <= 20; i++) for (const s of [-1, 1]) W.box(-54 + i * 5.4, 3, s * 42.5, 1.1, 16, 2.6);
  for (let i = 0; i <= 15; i++) for (const s of [-1, 1]) W.box(s * 54.5, 3, -40 + i * 5.33, 2.6, 16, 1.1);
  W.box(0, 18.6, 0, 122, 3.4, 98); W.box(0, 22, -6, 62, 9, 46);
};
const twins = (k: Kit) => {
  // Two towers with waisted white frames, a dark glass front, a banded back and a slanted elliptical crown
  const H = 108, N = 26, w = k.to('blanc'), gl = k.to('verreBleu'), bd = k.to('facTour');
  for (const s of [-1, 1]) {
    const X = s * 26, half = (t: number) => 11.2 - 2.1 * Math.sin(Math.PI * Math.min(1, t * 1.02)) + 0.9 * t * t, dep = (t: number) => 14.5 - 1.6 * Math.sin(Math.PI * t);
    const sec = (t: number): V3[] => { const a = half(t), d = dep(t), y = t * H; return [P(X + a, y, -d), P(X + a, y, d * 0.35), ...Array.from({ length: 9 }, (_, i): V3 => { const q = (i / 8) * Math.PI; return P(X + Math.cos(q) * a, y, d * 0.35 + Math.sin(q) * d * 0.72); }), P(X - a, y, d * 0.35), P(X - a, y, -d)]; };
    const rings = Array.from({ length: N + 1 }, (_, i) => sec(i / N));
    for (let r = 0; r < N; r++) for (let j = 0; j < rings[0].length; j++) {
      const j2 = (j + 1) % rings[0].length, a = rings[r][j], b = rings[r][j2], c = rings[r + 1][j2], d = rings[r + 1][j], back = j2 === 0, m = P(a[0] + b[0] - 2 * X, 0, a[2] + b[2]), L = Math.hypot(b[0] - a[0], b[2] - a[2]);
      if (L > 0.01) (back ? bd : gl).quad(a, b, c, d, m, [0, a[1], L, d[1]]);
    }
    // White floor bands on the town side, white edges following the waist
    for (let f = 1; f < 30; f++) { const t = (f * 3.6) / H, a = half(t), d = dep(t); w.box(X, f * 3.6, -d - 0.12, a * 1.5, 1.9, 0.35); if (f % 2) for (const e of [-1, 1]) w.box(X + e * (a + 0.12), f * 3.6, -d * 0.2, 0.35, 0.5, d * 1.05); }
    for (const e of [-1, 1]) for (let r = 0; r < N; r++) { const t0 = r / N, t1 = (r + 1) / N; for (const z of [-1, 0.38]) w.beam(P(X + e * (half(t0) + 0.2), t0 * H, dep(t0) * z), P(X + e * (half(t1) + 0.2), t1 * H, dep(t1) * z), 0.9, 1.7); }
    // Crown: plant room inside a ring cut on the slant
    w.box(X, H, 0, 22, 1.2, 28); k.to('sombre').box(X, H + 1.2, 0, 15, 4, 18);
    const n = 40, at = (i: number, r: number, top: boolean): V3 => { const a = (i / n) * TAU; return P(X + Math.cos(a) * 9.4 * r, top ? H + 7 - Math.sin(a) * 4.6 : H + 1.2, Math.sin(a) * 12.6 * r); };
    for (let i = 0; i < n; i++) { const am = ((i + 0.5) / n) * TAU, o = P(Math.cos(am), 0, Math.sin(am)); w.quad(at(i, 1, false), at(i + 1, 1, false), at(i + 1, 1, true), at(i, 1, true), o); w.quad(at(i, 0.9, false), at(i + 1, 0.9, false), at(i + 1, 0.9, true), at(i, 0.9, true), P(-o[0], 0, -o[2])); w.quad(at(i, 0.9, true), at(i + 1, 0.9, true), at(i + 1, 1, true), at(i, 1, true), P(0, 1, 0)); }
    k.to('metal').cyl(X, H + 5, -9, 0.12, 12, 6);
  }
  k.to('betonClair').box(0, -1, 0, 96, 9, 52); k.to('verreClair').box(0, 2.4, 0, 97, 4.4, 53);
};
const memorialBrazza = (k: Kit) => { const W = k.to('blanc'); W.box(0, -1, 0, 26, 3, 26); W.cyl(0, 2, 0, 9, 8, 32); ring(W, 0, 2, 0, 10.6, 8, 20, 0.45); W.cyl(0, 10, 0, 11.6, 1, 32); dome(W, 0, 11, 0, 9.4, 7, 32); W.cyl(0, 17.6, 0, 1, 3, 10); };

const cbe = (k: Kit) => {
  // Five glass petals of different heights around one core
  const g = k.to('verreBleu'), m = k.to('blanc'), H = [198, 186, 192, 180, 188];
  for (let i = 0; i < 5; i++) { const a = (i / 5) * TAU, x = Math.sin(a) * 9.5, z = Math.cos(a) * 9.5, r = 11.6; g.lathe([[r, 0], [r, H[i] - 14], [r * 0.55, H[i]], [0, H[i]]], x, z, 18, 0, 0.9); for (let y = 0; y < H[i] - 14; y += 3.9) m.lathe([[r + 0.08, y], [r + 0.22, y], [r + 0.22, y + 0.6], [r + 0.08, y + 0.6]], x, z, 18); }
  m.cyl(0, 0, 0, 6, 206, 18, 3); m.cyl(0, 206, 0, 0.4, 8, 6);
  k.to('verreClair').lathe([[34, 0], [34, 17], [28, 21], [0, 22]], 14, 18, 30); k.to('blanc').lathe([[34.4, 16.4], [34.4, 17.6], [27, 21.6]], 14, 18, 30);
};
const auHq = (k: Kit) => {
  const g = k.to('verreClair'), w = k.to('betonClair');
  shaft(k, 0, -34, 27, 34, 0, 98, 'verreClair', 'betonClair', 4, 4.5); w.box(0, 98, -34, 29, 3, 36);
  w.cyl(0, -1, 26, 38, 17, 40); g.cyl(0, 2, 26, 38.3, 9, 40); dome(k.to('ardoise'), 0, 16, 26, 37, 15, 40); w.lathe([[37.5, 15.4], [40, 15.6], [40, 17], [36, 18]], 0, 26, 40);
  for (const s of [-1, 1]) { w.box(s * 54, -1, -8, 34, 19, 26); g.box(s * 54, 4, -8, 34.4, 5, 26.4); }
};
const trinity = (k: Kit) => {
  church({ l: 52, w: 17, h: 15, rise: 4, wall: 'pierre', roof: 'vertCuivre', towers: 2, th: 24, tw: 6.4, cap: 0, side: 6, transept: 32 })(k);
  const W = k.to('pierre'); W.cyl(0, 17, -8, 6.6, 8, 24); dome(k.to('vertCuivre'), 0, 25, -8, 7.2, 8, 24); k.to('or').cyl(0, 33, -8, 0.3, 3.4, 6);
  for (const s of [-1, 1]) dome(k.to('vertCuivre'), (s * (17 - 4.48)) / 1.6, 25, 26 - 2.2, 3.4, 4.6, 16);
};
const adwa = (k: Kit) => { const W = k.to('betonClair'); W.box(0, -1, 0, 110, 15, 70); k.to('verreBleu').box(0, 4, 0, 111, 6, 71); W.box(0, 14, 0, 116, 1.6, 76); k.to('or').cyl(0, 15.6, 0, 9, 1.2, 32); W.cyl(0, 15.6, 0, 1.6, 22, 12, 0.9); };

const kcc = (k: Kit) => {
  // Translucent beehive with a spiral lattice
  const g = k.to('domeV'), m = k.to('blanc'), H = 40, R = 30, r = (t: number) => R * Math.sqrt(Math.max(0, 1 - t ** 2.4)) + 0.4;
  g.lathe(Array.from({ length: 17 }, (_, i) => [Math.max(0, r(i / 16) - (i === 16 ? 0.4 : 0)), (i / 16) * H] as [number, number]), 0, 0, 48, 6, -1);
  for (let i = 0; i < 22; i++) for (const s of [-1, 1]) { let p: V3 | null = null; for (let j = 0; j <= 14; j++) { const t = j / 14.4, a = (i / 22) * TAU + s * t * 1.5, q = P(Math.cos(a) * (r(t) + 0.25), 6 + t * H, Math.sin(a) * (r(t) + 0.25)); if (p) m.beam(p, q, 0.4, 0.3); p = q; } }
  for (const y of [0.18, 0.36, 0.55, 0.74]) k.to(['jaune', 'vert', 'parasolB', 'jaune'][Math.round(y * 5) % 4]).lathe([[r(y) + 0.3, y * H], [r(y) + 0.9, y * H], [r(y) + 0.9, y * H + 0.8], [r(y) + 0.3, y * H + 0.8]], 0, 0, 48, 6);
  k.to('betonClair').box(0, -1, 0, 110, 7, 78); k.to('verreBleu').box(0, 1.5, 0, 111, 3.4, 79);
  shaft(k, -62, -6, 22, 84, 0, 27, 'verreClair', 'terre', 3.6, 4.2, 1.1);
};
const cityTower = (k: Kit) => {
  // Glass blade with a slanted crown
  const g = k.to('verreBleu'), w = k.to('blanc'), H = 78, S = 14;
  g.box(0, 0, 0, 26, H - 14, 22);
  g.quad(P(-13, H - 14, 11), P(13, H - 14, 11), P(13, H, 11), P(-13, H - 14, 11), P(0, 0, 1)); g.quad(P(-13, H - 14, -11), P(13, H - 14, -11), P(13, H, -11), P(-13, H - 14, -11), P(0, 0, -1)); g.quad(P(13, H - 14, -11), P(13, H - 14, 11), P(13, H, 11), P(13, H, -11), P(1, 0, 0)); w.quad(P(-13, H - 14, -11), P(-13, H - 14, 11), P(13, H, 11), P(13, H, -11), P(-1, 2, 0));
  for (let f = 0; f < 18; f++) w.box(0, f * 3.6, 0, 26.4, 0.7, 22.4); w.box(13.4, 0, 0, 1.4, H + 6, 6); w.cyl(13.4, H + 6, 0, 0.3, S, 6);
  k.to('betonClair').box(-4, -1, 4, 62, 17, 52); k.to('verreClair').box(-4, 3, 4, 62.4, 4, 52.4); k.to('verreClair').box(-4, 10, 4, 62.4, 4, 52.4);
};
const bkArena = (k: Kit) => { const N = 48; for (let i = 0; i < N; i++) { const a = (i / N) * TAU, b = ((i + 1) / N) * TAU, q = (t: number, r: number, y: number) => P(Math.cos(t) * 58 * r, y, Math.sin(t) * 50 * r), c = ['jaune', 'vert', 'parasolB', 'blanc'][(i * 3) % 4]; k.to(i % 3 ? 'blanc' : c).quad(q(a, 0.94, 0), q(b, 0.94, 0), q(b, 1.02, 18), q(a, 1.02, 18), P(Math.cos(a), 0, Math.sin(a))); k.to('toit').quad(q(a, 1.02, 18), q(b, 1.02, 18), q(b, 0.4, 25), q(a, 0.4, 25), P(0, 1, 0)); k.to('blanc').quad(q(a, 0.4, 25), q(b, 0.4, 25), q(b, 0, 26), q(a, 0, 26), P(0, 1, 0)); } };

const kicc = (k: Kit) => {
  // Twelve-sided tower with recessed windows, saucer restaurant on top, lotus-shaped amphitheatre beside it
  const B = k.to('terre'), W = k.to('betonClair'), G = k.to('verre'), n = 16;
  for (let f = 0; f < 28; f++) { const y = 6 + f * 3.35; G.cyl(0, y, 0, 13.2, 3.35, n); for (let i = 0; i < n * 2; i++) { const a = ((i + 0.5) / (n * 2)) * TAU; B.box(Math.cos(a) * 13.9, y, Math.sin(a) * 13.9, 1.5, 3.35, 1.1, -a); } B.lathe([[13, y + 2.4], [15, y + 2.4], [15, y + 3.35], [13, y + 3.35]], 0, 0, n); }
  W.lathe([[9, 100], [16.8, 104], [16.8, 107.5], [11, 110], [0, 111]], 0, 0, 32); G.lathe([[16.9, 104.6], [16.9, 107]], 0, 0, 32); W.cyl(0, 111, 0, 0.35, 9, 8);
  const cx = -46; W.box(-14, -1, 0, 120, 7, 74); G.box(-14, 1.6, 0, 120.4, 3, 74.4);
  for (let i = 0; i < 14; i++) { const a = (i / 14) * TAU, b = ((i + 1) / 14) * TAU, m = (a + b) / 2, q = (t: number, r: number, y: number) => P(cx + Math.cos(t) * r, y, Math.sin(t) * r); B.quad(q(a, 17.6, 6), q(b, 17.6, 6), q(b, 14, 16), q(a, 14, 16), P(Math.cos(m), 0.3, Math.sin(m))); B.triFlat(q(a, 14, 16), q(b, 14, 16), q(m, 2.2, 31), P(Math.cos(m), 0.8, Math.sin(m))); }
};
const slabTower = (w: number, d: number, h: number, glass: string, frame: string, crown: number, podium = 1.7) => (k: Kit) => { shaft(k, 0, 0, w, d, 0, h, glass, frame, 3.7, 3.3); k.to(frame).box(0, h, 0, w * 0.7, crown * 0.4, d * 0.7); k.to('metal').cyl(0, h + crown * 0.4, 0, 0.35, crown * 0.6, 8, 0.12); k.to('betonClair').box(0, -1, 0, w * podium, 13, d * podium); k.to('verre').box(0, 2.6, 0, w * podium + 0.3, 3, d * podium + 0.3); };
const britam = (k: Kit) => {
  // Square foot turning into a slanted prism, louvres on the crown
  const g = k.to('verreBleu'), w = k.to('blanc'), H = 176, F = 40;
  for (let f = 0; f < F; f++) { const y = (f * H) / F, y1 = ((f + 1) * H) / F, s = (v: number) => 17.5 - 5.5 * (v / H), a = s(y), b = s(y1); for (const [ux, uz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const q = (r: number, e: number, v: number) => P(ux ? ux * r : e * r, v, uz ? uz * r : e * r); g.quad(q(a, -1, y), q(a, 1, y), q(b, 1, y1), q(b, -1, y1), P(ux, 0, uz)); } w.box(0, y, 0, a * 2 + 0.4, 0.6, a * 2 + 0.4); }
  for (let i = 0; i < 12; i++) w.box(0, H + i * 2, 0, 24 - i * 1.2, 0.5, 24 - i * 1.2); w.cyl(0, H, 0, 0.5, 24, 8);
  k.to('betonClair').box(0, -1, 0, 62, 16, 56);
};
const mosque = (k: Kit) => { const W = k.to('blanc'); W.box(0, -1, 0, 44, 13, 40); for (const [x, z, r] of [[0, 0, 8], [-14, 8, 4.6], [14, 8, 4.6]] as const) { W.cyl(x, 12, z, r, 3, 20); dome(k.to('metal'), x, 15, z, r * 1.05, r * 1.1, 20); } for (const s of [-1, 1]) { W.cyl(s * 21, 0, 20, 1.8, 32, 12, 1.4); W.cyl(s * 21, 25, 20, 2.8, 1.2, 12); dome(k.to('metal'), s * 21, 32, 20, 1.9, 4, 12); } for (let i = 0; i < 7; i++) k.to('verre').box(-18 + i * 6, 1, 20.1, 3, 7, 0.3); };

const chimney = (k: Kit) => { const g = k.to('beton'); g.lathe([[7, -1], [5.4, 40], [4, 100], [3.3, 150], [2.6, 150]], 0, 0, 24); for (const y of [110, 126, 142]) k.to('rouge').lathe([[3.9 - (y - 100) * 0.012, y], [4.0 - (y - 100) * 0.012, y + 6]], 0, 0, 24); k.to('beton').box(0, -1, 26, 40, 16, 24); };
const terril = (k: Kit) => { const g = k.to('lave'); g.loft(Array.from({ length: 7 }, (_, i) => Array.from({ length: 28 }, (_, j) => { const a = (j / 28) * TAU, r = (1 - i / 7) ** 1.15, w = 1 + 0.09 * Math.sin(a * 5 + i) + 0.06 * Math.sin(a * 9); return P(Math.cos(a) * 210 * r * w + 8, i === 0 ? -4 : i * 11.5, Math.sin(a) * 130 * r * w); })), { capEnd: true }); };
const nyiragongo = (k: Kit) => { k.to('magma').cyl(0, 0, 0, 90, 2, 32); k.to('lave').lathe([[90, 1], [170, 12], [230, 40]], 0, 0, 36); };
const chukudu = (k: Kit) => { const g = k.to('or'), s = k.to('dallage'); s.cyl(0, -0.5, 0, 9, 1.4, 32); s.box(0, 0.8, 0, 4, 3, 7); g.beam(P(0, 4.4, -3.6), P(0, 5, 3.2), 0.5, 0.25); g.beam(P(0, 5, 3.2), P(0, 8.4, 2.4), 0.25); g.beam(P(-1.2, 8.2, 2.4), P(1.2, 8.2, 2.4), 0.2); for (const z of [-3.6, 3.4]) g.drum(P(-0.15, 4.4, z), P(0.15, 4.4, z), [[0, 0], [0, 0.8], [1, 0.8], [1, 0]], 18); g.beam(P(0, 5.2, -1), P(0, 7.4, -0.2), 0.55); g.sphere(P(0, 7.9, 0), 0.42, 10); g.beam(P(0, 7, -0.2), P(0, 8, 2.2), 0.18); };
const pontMatadi = (k: Kit) => {
  // Suspension bridge: 520 m main span, deck about 53 m above the river
  const r = k.to('rouge'), g = k.to('betonClair'), d = k.to('sombre'), Y = 53, A = 260, top = Y + 58;
  r.box(0, Y - 7, 0, 0.1, 0.1, 0.1); d.box(0, Y, 0, 13, 0.5, 722);
  for (const s of [-1, 1]) { r.box(s * 6.6, Y + 0.1, 0, 0.7, 0.9, 722); r.box(s * 6.6, Y - 6.4, 0, 0.7, 0.8, 722); for (let z = -361; z < 361; z += 9.5) { r.beam(P(s * 6.6, Y - 6, z), P(s * 6.6, Y, z + 4.75), 0.32); r.beam(P(s * 6.6, Y, z + 4.75), P(s * 6.6, Y - 6, z + 9.5), 0.32); } }
  for (const z of [-A, A]) { for (const s of [-1, 1]) { r.beam(P(s * 8.4, -4, z), P(s * 7, top, z), 3, 3.4); g.box(s * 8.4, -30, z, 10, 34, 12); } for (const y of [Y - 9, Y + 22, top - 4]) r.box(0, y, z, 15, 3, 2.6); }
  const cable = (z: number) => (Math.abs(z) <= A ? Y + 5 + (top - Y - 5) * (z / A) ** 2 : top - (top - Y) * ((Math.abs(z) - A) / 101));
  for (const s of [-1, 1]) { const p: V3[] = []; for (let z = -361; z <= 361; z += 19) p.push(P(s * 7, cable(z), z)); k.to('metal').tube(p, 0.45, 6); for (let z = -250; z <= 250; z += 10) k.to('metal').beam(P(s * 7, Y, z), P(s * 7, cable(z), z), 0.14); }
  for (const z of [-361, 361]) g.box(0, Y - 26, z, 18, 26, 14);
};
const cranes = (k: Kit) => { for (let i = 0; i < 5; i++) { const x = -120 + i * 60, g = k.to(i % 2 ? 'jaune' : 'parasolB'); for (const a of [-4, 4]) for (const b of [-4, 4]) g.beam(P(x + a, 0, b), P(x + a * 0.4, 15, b * 0.4), 0.6); g.box(x, 15, 0, 5, 5, 6); g.beam(P(x, 18, 0), P(x + (i % 2 ? 6 : -4), 37, 20), 0.9); g.beam(P(x, 20, -3), P(x + (i % 2 ? 6 : -4), 37, 20), 0.3); } for (let i = 0; i < 46; i++) k.to(['rouge', 'parasolB', 'vert', 'jaune', 'metal'][(i * 7) % 5]).box(-140 + (i % 12) * 13, ((i / 24) | 0) * 2.6, -34 - ((i / 12 | 0) % 2) * 8, 12, 2.6, 2.5); };

const st = (h: number) => [[96, 72, h] as [number, number, number]];
export const SITES: Partial<Record<CityId, Site[]>> = {
  kinshasa: [
    ...KINSHASA_SITES,
    ...PLACE_SITES,
    ...INSTITUTION_SITES,
    ...CROSSING_SITES,
    { id: 'sainteanne', name: 'Basilique Sainte-Anne', lat: -4.26846, lon: 15.28443, ang: 50 * D, flat: 46, clear: 44, build: sainteAnne, solids: [[34, 80, 26]] },
    { id: 'nabemba', name: 'Tour Nabemba', lat: -4.27216, lon: 15.28949, flat: 30, clear: 30, build: nabemba, solids: [[27, 27, 105]], beacons: [[0, 119, 0]] },
    { id: 'congres', name: 'Palais des Congrès de Brazzaville', lat: -4.2686, lon: 15.2581, ang: 142 * D, flat: 80, clear: 76, build: palaisCongres, solids: [[120, 96, 22]] },
    { id: 'jumelles', name: 'Tours Jumelles de Mpila', lat: -4.24743, lon: 15.30421, ang: 14 * D, flat: 56, clear: 52, build: twins, solids: [[23, 30, 116, -26], [23, 30, 116, 26], [96, 52, 8]], beacons: [[-26, 126, -9], [26, 126, -9]] },
    { id: 'sacrecoeur', name: 'Cathédrale du Sacré-Cœur de Brazzaville', lat: -4.27014, lon: 15.2739, ang: 120 * D, flat: 36, clear: 34, build: church({ l: 62, w: 15, h: 13, rise: 7, wall: 'brique', roof: 'tuile', trim: 'creme', towers: 2, th: 25, tw: 6, cap: 9, side: 5 }), solids: [[26, 62, 20]] },
    { id: 'brazza', name: 'Mémorial Savorgnan de Brazza', lat: -4.2785, lon: 15.27938, flat: 24, clear: 22, build: memorialBrazza, solids: [[24, 24, 17]] },
    { id: 'eboue', name: 'Stade Félix Éboué', lat: -4.26907, lon: 15.28549, ang: 40 * D, clear: 60, build: stadium(78, 58, 8, null) },
    { id: 'massamba', name: 'Stade Alphonse Massamba-Débat', lat: -4.27342, lon: 15.2487, ang: 90 * D, clear: 118, flat: 120, build: stadium(118, 92, 18, null) },
  ],
  paris: [
    { id: 'eiffel', name: 'Tour Eiffel', lat: 48.85837, lon: 2.29448, ang: -45 * D, flat: 84, clear: 88, build: eiffel, solids: [[74, 74, 60], [40, 40, 118], [18, 18, 280], [4, 4, 330]], beacons: [[0, 331, 0], [36, 62, 36], [-36, 62, -36], [20, 120, -20], [-20, 120, 20]], lamps: () => Array.from({ length: 44 }, (_, i) => { const y = 8 + i * 6.2, r = y < 57 ? 60 - y * 0.45 : y < 115 ? 34 - (y - 57) * 0.26 : Math.max(3, 19 - (y - 115) * 0.09), a = i * 2.4; return [Math.cos(a) * r, y, Math.sin(a) * r, 1.2, 0.82, 0.4, 0.8]; }) },
    { id: 'triomphe', name: 'Arc de Triomphe', lat: 48.87379, lon: 2.29503, ang: 117 * D, flat: 62, clear: 80, build: triomphe, solids: [[14, 22, 50, -15], [14, 22, 50, 15], [16, 22, 20, 0]] },
    { id: 'louvre', name: 'Pyramide du Louvre', lat: 48.86106, lon: 2.33585, ang: 27 * D, flat: 105, clear: 42, build: louvre, solids: [[30, 30, 12], ...PALACE.map(([a, b, c, d, w, h]): [number, number, number, number, number] => [Math.abs(c - a) + w * 0.8, Math.abs(d - b) + w * 0.8, h + 6, (a + c) / 2, (b + d) / 2])] },
    { id: 'notredame', name: 'Notre-Dame de Paris', lat: 48.853, lon: 2.3498, ang: -64 * D, flat: 60, clear: 58, build: notreDame, solids: [[42, 128, 40], [44, 14, 69, 0, 58]], beacons: [] },
    { id: 'sacrecoeur', name: 'Basilique du Sacré-Cœur', lat: 48.88671, lon: 2.34311, ang: 176 * D, flat: 46, clear: 46, build: sacreCoeur, solids: [[52, 84, 40], [18, 18, 78, 0, 4], [12, 12, 84, 0, -44]] },
    { id: 'arche', name: 'Grande Arche de la Défense', lat: 48.89269, lon: 2.23574, ang: 117 * D, flat: 70, clear: 72, build: grandeArche, solids: [[20, 112, 110, -46], [20, 112, 110, 46]], beacons: [[50, 112, 50], [-50, 112, -50]] },
    { id: 'montparnasse', name: 'Tour Montparnasse', lat: 48.84211, lon: 2.32197, ang: 63 * D, flat: 36, clear: 38, build: montparnasse, solids: [[62, 30, 210]], beacons: [[0, 216, 0]] },
    { id: 'pantheon', name: 'Panthéon', lat: 48.84622, lon: 2.34641, ang: -72 * D, flat: 56, clear: 52, build: domed({ w: 82, d: 100, h: 24, r: 12, drum: 24, dh: 17, mat: 'pierre', cap: 'ardoise', lantern: 12 }), solids: [[82, 100, 25], [26, 26, 70]] },
    { id: 'invalides', name: 'Dôme des Invalides', lat: 48.85505, lon: 2.31253, ang: 180 * D, flat: 40, clear: 34, build: domed({ w: 56, d: 56, h: 30, r: 13.6, drum: 26, dh: 20, mat: 'pierre', cap: 'ardoise', lantern: 30, gold: true }), solids: [[56, 56, 30], [28, 28, 78]] },
    { id: 'pompidou', name: 'Centre Pompidou', lat: 48.86064, lon: 2.35224, ang: -100 * D, flat: 86, clear: 80, build: pompidou, solids: [[166, 58, 42]] },
    { id: 'garnier', name: 'Opéra Garnier', lat: 48.87197, lon: 2.33161, ang: 168 * D, flat: 72, clear: 68, build: garnier, solids: [[72, 130, 40]] },
    { id: 'cnit', name: 'CNIT', lat: 48.89245, lon: 2.2397, ang: 27 * D, flat: 100, clear: 92, build: cnit, solids: [[130, 130, 40]] },
    { id: 'first', name: 'Tour First', lat: 48.88828, lon: 2.25185, ang: 30 * D, flat: 40, clear: 36, build: slabTower(38, 42, 214, 'verreBleu', 'blanc', 17, 1.3), solids: [[40, 44, 216]], beacons: [[0, 232, 0]] },
    { id: 'sdf', name: 'Stade de France', lat: 48.92446, lon: 2.36012, ang: 90 * D, flat: 150, clear: 150, build: stadium(136, 115, 32, 'blanc') },
  ],
  addis: [
    { id: 'cbe', name: 'Commercial Bank of Ethiopia', lat: 9.01653, lon: 38.75425, ang: 40 * D, flat: 50, clear: 44, build: cbe, solids: [[42, 42, 200]], beacons: [[0, 215, 0]] },
    { id: 'au', name: "Siège de l'Union africaine", lat: 9.00091, lon: 38.74196, ang: 27 * D, flat: 80, clear: 76, build: auHq, solids: [[30, 36, 100, 0, -34], [76, 76, 26, 0, 26]], beacons: [[0, 102, -34]] },
    { id: 'trinity', name: 'Cathédrale de la Sainte-Trinité', lat: 9.03081, lon: 38.76649, ang: -90 * D, flat: 34, clear: 32, build: trinity, solids: [[30, 52, 22]] },
    { id: 'stade', name: "Stade d'Addis-Abeba", lat: 9.01328, lon: 38.75634, ang: 139 * D, flat: 100, clear: 100, build: stadium(100, 74, 13, null) },
    { id: 'adwa', name: 'Mémorial de la victoire d’Adoua', lat: 9.0354, lon: 38.7524, flat: 64, clear: 62, build: adwa, solids: [[112, 72, 16]] },
    { id: 'nib', name: 'Nib International Bank', lat: 9.01487, lon: 38.75037, ang: 50 * D, flat: 34, clear: 30, build: slabTower(30, 30, 138, 'verreClair', 'blanc', 12), solids: [[32, 32, 140]], beacons: [[0, 151, 0]] },
    { id: 'zemen', name: 'Zemen Bank', lat: 9.01443, lon: 38.74955, ang: 141 * D, flat: 30, clear: 26, build: slabTower(27, 27, 126, 'verreBleu', 'metal', 10, 1.4), solids: [[28, 28, 128]], beacons: [[0, 137, 0]] },
  ],
  kigali: [
    { id: 'kcc', name: 'Kigali Convention Centre', lat: -1.9549, lon: 30.09345, ang: 20 * D, flat: 86, clear: 84, build: kcc, solids: [[60, 60, 44], [22, 84, 28, -62, -6], [110, 78, 6]], lamps: () => Array.from({ length: 48 }, (_, i) => { const t = (i % 6) / 6.4, a = (i / 48) * TAU * 5, r = 30 * Math.sqrt(1 - t ** 2.4) + 1; const c = [[0.3, 0.7, 1.3], [1.2, 0.95, 0.2], [0.3, 1.1, 0.35]][i % 3]; return [Math.cos(a) * r, 6 + t * 40, Math.sin(a) * r, c[0], c[1], c[2], 1]; }) },
    { id: 'kct', name: 'Kigali City Tower', lat: -1.9439, lon: 30.0594, ang: 43 * D, flat: 44, clear: 40, build: cityTower, solids: [[28, 24, 78], [62, 52, 16, -4, 4]], beacons: [[13.4, 98, 0]] },
    { id: 'pension', name: 'Grand Pension Plaza', lat: -1.94651, lon: 30.06024, ang: 82 * D, flat: 44, clear: 38, build: slabTower(24, 46, 52, 'verreClair', 'betonClair', 6, 1.4), solids: [[26, 48, 53]] },
    { id: 'arena', name: 'BK Arena', lat: -1.95318, lon: 30.11564, flat: 64, clear: 62, build: bkArena, solids: [[100, 84, 24]] },
    { id: 'amahoro', name: 'Stade Amahoro', lat: -1.95503, lon: 30.11438, ang: 86 * D, flat: 116, clear: 104, build: stadium(108, 86, 24, 'blanc') },
  ],
  nairobi: [
    { id: 'kicc', name: 'Kenyatta International Convention Centre', lat: -1.28868, lon: 36.82315, ang: 65 * D, flat: 76, clear: 72, build: kicc, solids: [[30, 30, 110], [36, 36, 28, -46]], beacons: [[0, 121, 0]] },
    { id: 'teleposta', name: 'Teleposta Towers', lat: -1.28638, lon: 36.81923, ang: 64 * D, flat: 36, clear: 34, build: slabTower(22, 40, 112, 'verre', 'betonClair', 10, 1.4), solids: [[24, 42, 114]], beacons: [[0, 123, 0]] },
    { id: 'times', name: 'Times Tower', lat: -1.29033, lon: 36.82606, ang: 64 * D, flat: 34, clear: 30, build: slabTower(26, 26, 130, 'verreClair', 'betonClair', 11, 1.5), solids: [[27, 27, 132]], beacons: [[0, 142, 0]] },
    { id: 'britam', name: 'Britam Tower', lat: -1.29985, lon: 36.8132, ang: 20 * D, flat: 40, clear: 38, build: britam, solids: [[32, 32, 178]], beacons: [[0, 201, 0]] },
    { id: 'uap', name: 'UAP Old Mutual Tower', lat: -1.29893, lon: 36.81196, ang: 70 * D, flat: 34, clear: 32, build: slabTower(27, 34, 152, 'verreBleu', 'blanc', 11, 1.5), solids: [[28, 35, 154]], beacons: [[0, 164, 0]] },
    { id: 'gtc', name: 'Global Trade Centre', lat: -1.26975, lon: 36.8076, ang: 30 * D, flat: 40, clear: 36, build: slabTower(36, 36, 172, 'verreClair', 'metal', 12, 1.5), solids: [[37, 37, 174]], beacons: [[0, 185, 0]] },
    { id: 'jamia', name: 'Mosquée Jamia', lat: -1.28328, lon: 36.82083, ang: 63 * D, flat: 34, clear: 30, build: mosque, solids: [[44, 40, 18]] },
    { id: 'nyayo', name: 'Stade Nyayo', lat: -1.30395, lon: 36.82467, ang: 90 * D, flat: 112, clear: 104, build: stadium(108, 86, 14, null) },
    { id: 'kasarani', name: 'Stade Kasarani', lat: -1.22991, lon: 36.89242, ang: 4 * D, flat: 124, clear: 116, build: stadium(122, 96, 25, 'betonClair') },
  ],
  lubumbashi: [
    { id: 'terril', name: 'Terril de Lubumbashi', lat: -11.68104, lon: 27.46773, ang: 60 * D, clear: 190, build: terril, solids: [[260, 160, 50]] },
    { id: 'cheminee', name: 'Cheminée de la Gécamines', lat: -11.6786, lon: 27.4703, ang: 60 * D, flat: 30, clear: 34, build: chimney, solids: [[12, 12, 150]], beacons: [[0, 151, 0], [4, 100, 0]] },
    { id: 'cathedrale', name: 'Cathédrale Saints-Pierre-et-Paul', lat: -11.66574, lon: 27.47974, ang: 154 * D, flat: 34, clear: 30, build: church({ l: 50, w: 14, h: 12, rise: 7, wall: 'brique', roof: 'tuile', trim: 'creme', towers: 1, th: 26, tw: 6, cap: 8, side: 4.5 }), solids: [[24, 50, 18]] },
    { id: 'mazembe', name: 'Stade TP Mazembe', lat: -11.67833, lon: 27.48921, ang: 63 * D, flat: 84, clear: 80, build: stadium(80, 60, 11, 'toit'), solids: st(0).slice(1) },
  ],
  goma: [
    { id: 'nyiragongo', name: 'Volcan Nyiragongo', lat: -1.5208, lon: 29.2506, clear: 0, build: nyiragongo },
    { id: 'cathedrale', name: 'Cathédrale Saint-Joseph', lat: -1.67006, lon: 29.2343, ang: 93 * D, flat: 40, clear: 36, build: church({ l: 66, w: 18, h: 11, rise: 7, wall: 'creme', roof: 'tole', towers: 1, th: 24, tw: 6, cap: 6, side: 0 }), solids: [[20, 66, 16]] },
    { id: 'chukudu', name: 'Monument du Chukudu', lat: -1.68409, lon: 29.23542, flat: 14, clear: 14, build: chukudu },
    { id: 'unite', name: "Stade de l'Unité", lat: -1.67759, lon: 29.22696, ang: 90 * D, flat: 80, clear: 72, build: stadium(82, 60, 10, null) },
  ],
  mbujimayi: [
    { id: 'cathedrale', name: 'Cathédrale Saint-Jean-Baptiste de Bonzola', lat: -6.13577, lon: 23.60166, ang: 18 * D, flat: 32, clear: 28, build: church({ l: 46, w: 16, h: 11, rise: 6.5, wall: 'brique', roof: 'tole', trim: 'creme', towers: 1, th: 22, tw: 5, cap: 5, side: 4 }), solids: [[24, 46, 16]] },
    { id: 'bonzola', name: 'Stade Kashala Bonzola', lat: -6.1452, lon: 23.60508, ang: 80 * D, flat: 104, clear: 98, build: stadium(100, 76, 10, null) },
  ],
  matadi: [
    { id: 'pont', name: 'Pont Matadi', lat: -5.82518, lon: 13.43412, ang: 167 * D, clear: 30, over: true, build: pontMatadi, solids: [[14, 722, 2, 0, 0]], beacons: [[0, 113, -260], [0, 113, 260]], lamps: () => Array.from({ length: 30 }, (_, i) => [i % 2 ? 6 : -6, 61, -350 + i * 24, 1, 0.75, 0.42, 0.7]) },
    { id: 'cathedrale', name: 'Cathédrale Notre-Dame-Médiatrice', lat: -5.82062, lon: 13.46002, ang: -20 * D, flat: 28, clear: 24, build: church({ l: 48, w: 14, h: 12, rise: 7, wall: 'creme', roof: 'tuile', towers: 1, th: 25, tw: 5.5, cap: 7, side: 4 }), solids: [[22, 48, 17]] },
    { id: 'port', name: 'Port de Matadi', lat: -5.8178, lon: 13.4576, ang: 0, clear: 0, build: cranes },
    { id: 'lumumba', name: 'Stade Lumumba', lat: -5.82682, lon: 13.47091, ang: 80 * D, flat: 84, clear: 80, build: stadium(84, 62, 9, null) },
  ],
};
