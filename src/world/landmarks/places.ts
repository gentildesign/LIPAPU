import type { Geo, Kit, V3 } from '@/engine/Geo';
import type { ActorKind } from '@/traffic/actors';
import type { Site } from './sites';
import { annulus, disc, hipRoof, kerb, lamp, P, prism, TAU } from './kinshasa';
import { ARENA, CROWN, CULTUREL, GARE, MATONGE, NDJILI, SHEKINAH } from './placesData';
import { POSTERS } from './posters';

/**
 * Squares, roundabouts and buildings that every Kinois knows, modelled after aerial photos and placed on their
 * OpenStreetMap footprints. Local axes: x east, z north, y up. The advertising is invented: no real brand is shown.
 */

export type P2 = [number, number];
type Free = (x: number, z: number) => boolean;
/** A vehicle standing there for good: kind, x, z, heading. */
export type Parked = [ActorKind, number, number, number];
/** People standing about: x, z, radius, how many. */
export type Gathering = [number, number, number, number];

export const seeded = (seed: number) => () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
export const pairs = (p: number[]): P2[] => Array.from({ length: p.length / 2 }, (_, i) => [p[2 * i], p[2 * i + 1]]);
/** Box whose length runs from +x towards +z by `a`. */
export const obox = (g: Geo, x: number, y: number, z: number, L: number, h: number, W: number, a: number, faces = 63) => g.box(x, y, z, L, h, W, -a, faces);
const area = (p: P2[]) => p.reduce((s, a, i) => { const b = p[(i + 1) % p.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0) / 2;
/** Polygon pushed outwards by `d`. */
export function grow(p: P2[], d: number): P2[] {
  const s = Math.sign(area(p)), n = p.length;
  return p.map((q, i) => {
    const a = p[(i + n - 1) % n], b = p[(i + 1) % n], l0 = Math.hypot(q[0] - a[0], q[1] - a[1]) || 1, l1 = Math.hypot(b[0] - q[0], b[1] - q[1]) || 1;
    const n0: P2 = [((q[1] - a[1]) / l0) * s, (-(q[0] - a[0]) / l0) * s], n1: P2 = [((b[1] - q[1]) / l1) * s, (-(b[0] - q[0]) / l1) * s], k = d / Math.max(0.35, 1 + n0[0] * n1[0] + n0[1] * n1[1]);
    return [q[0] + (n0[0] + n1[0]) * k, q[1] + (n0[1] + n1[1]) * k];
  });
}
/** Points every `step` metres along a line, with the direction of travel. */
export function along(p: P2[], step: number, closed = false, f: (x: number, z: number, ux: number, uz: number, i: number) => void) {
  let i = 0;
  for (let k = 0; k < p.length - (closed ? 0 : 1); k++) {
    const a = p[k], b = p[(k + 1) % p.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.round(L / step));
    for (let q = 0; q < n; q++) f(a[0] + ((b[0] - a[0]) * (q + 0.5)) / n, a[1] + ((b[1] - a[1]) * (q + 0.5)) / n, (b[0] - a[0]) / L, (b[1] - a[1]) / L, i++);
  }
}
/** Flat paved or planted area, texture coordinates in metres. */
export const ground = (g: Geo, p: P2[], y: number, uv = 1) => { const f = new Array<number>(); for (const [x, z] of p) f.push(x, z); const o: { i: number } = { i: g.uv.length }; prism(g, g, f, y - 0.4, y); for (let k = o.i; k < g.uv.length; k++) g.uv[k] *= uv; };

// ------------------------------------------------------------------ street furniture
/** Poster seen from the direction `h`; `cell` picks one of the invented advertisements. */
export function poster(k: Kit, x: number, y: number, z: number, w: number, h: number, head: number, cell: number) {
  const c = Math.cos(head), s = Math.sin(head), [u0, v0, u1, v1] = POSTERS.cell(cell);
  k.to('affiches').quad(P(x + (c * w) / 2, y, z - (s * w) / 2), P(x - (c * w) / 2, y, z + (s * w) / 2), P(x - (c * w) / 2, y + h, z + (s * w) / 2), P(x + (c * w) / 2, y + h, z - (s * w) / 2), P(s, 0, c), [u0, v0, u1, v1]);
}
/** Large billboard on one or two posts, printed on both sides. */
export function billboard(k: Kit, x: number, z: number, head: number, cell: number, y = 0, wide = POSTERS.wide(cell)) {
  const w = wide ? 12 : 6, h = wide ? 5 : 8, b = wide ? 6.5 : 5, me = k.to('fer'), s = Math.sin(head), c = Math.cos(head);
  for (const o of wide ? [-3.4, 3.4] : [0]) me.cyl(x + c * o, y - 0.5, z - s * o, wide ? 0.22 : 0.32, b + h * 0.8, 8);
  me.box(x, y + b - 0.15, z, w + 0.3, h + 0.3, 0.5, head);
  poster(k, x + s * 0.27, y + b, z + c * 0.27, w, h, head, cell);
  poster(k, x - s * 0.27, y + b, z - c * 0.27, w, h, head + Math.PI, POSTERS.next(cell));
}
const SHADES = ['parasolR', 'parasolB', 'parasolJ', 'parasolV', 'parasolRose', 'parasolB', 'parasolR', 'parasolO'];
/** Market umbrella, some with a second colour, over a small table. */
export function parasol(k: Kit, x: number, z: number, y: number, i: number) {
  const r = 1.25 + ((i * 7) % 5) * 0.09, h = 2.15 + ((i * 3) % 4) * 0.08, two = i % 3 === 0, a = SHADES[i % SHADES.length], b = two ? SHADES[(i * 5 + 3) % SHADES.length] : a;
  for (let q = 0; q < 8; q++) { const t0 = (q / 8) * TAU, t1 = ((q + 1) / 8) * TAU, g = k.to(q % 2 ? a : b); g.triFlat(P(x + Math.cos(t0) * r, y + h - 0.42, z + Math.sin(t0) * r), P(x + Math.cos(t1) * r, y + h - 0.42, z + Math.sin(t1) * r), P(x, y + h, z), P(0, 1, 0)); }
  k.to('metal').cyl(x, y, z, 0.03, h, 5);
  if (i % 4) k.to(i % 2 ? 'bois' : 'plastB').box(x + 0.5, y, z + 0.2, 1.3, 0.72, 0.7, i, 31);
}
/** Kiosk with a counter and a coloured sheet roof. */
function kiosk(k: Kit, x: number, z: number, a: number, i: number, y = 0) {
  const W = ['plastB', 'plastR', 'plastJ', 'plastV', 'blanc', 'plastO'][i % 6], R = ['toleBleue', 'toleRouge', 'toleVerte', 'tole', 'toleBleue', 'toleRouge'][(i * 5 + 1) % 6], c = Math.cos(a), s = Math.sin(a);
  obox(k.to(W), x, y, z, 3.6, 2.5, 2.6, a, 31);
  obox(k.to('sombre'), x - s * 1.32, y + 1.05, z + c * 1.32, 2.7, 1.1, 0.06, a);
  obox(k.to(R), x - s * 0.5, y + 2.5, z + c * 0.5, 4.3, 0.12, 4, a);
}
/** Sheet-metal fence around a building site. */
function fence(k: Kit, p: P2[], mat: string | string[], h = 2.4, closed = false, ground?: (x: number, z: number) => number) {
  along(p, 3, closed, (x, z, ux, uz, i) => { const y = ground?.(x, z) ?? 0; obox(k.to(typeof mat === 'string' ? mat : mat[i % mat.length]), x, y - 0.4, z, 3.05, h + 0.4, 0.07, Math.atan2(uz, ux)); });
}
/** Tower crane: lattice mast, cab, long arm and counterweight. */
function crane(k: Kit, x: number, y: number, z: number, H: number, jib: number, a: number, mat = 'grueJaune') {
  const g = k.to(mat), w = 0.9, n = Math.round(H / 3.4);
  for (const [i, j] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) g.beam(P(x + i * w, y, z + j * w), P(x + i * w, y + H, z + j * w), 0.17);
  for (let q = 0; q < n; q++) { const y0 = y + (q * H) / n, y1 = y + ((q + 1) * H) / n, f = q % 2 ? 1 : -1; for (const s of [-1, 1]) { g.beam(P(x - f * w, y0, z + s * w), P(x + f * w, y1, z + s * w), 0.09); g.beam(P(x + s * w, y0, z - f * w), P(x + s * w, y1, z + f * w), 0.09); } }
  const c = Math.cos(a), s = Math.sin(a), at = (u: number, v: number, h: number) => P(x + u * c - v * s, y + H + h, z + u * s + v * c), m = Math.round(jib / 3);
  obox(k.to('blanc'), x + 1.6 * s, y + H - 0.4, z - 1.6 * c, 1.6, 2, 1.4, a);
  for (const v of [-0.6, 0.6]) g.beam(at(-13, v, 1), at(jib, v, 1), 0.14);
  g.beam(at(0, 0, 2.3), at(jib, 0, 2.1), 0.14);
  for (let q = 0; q < m; q++) { const u = (q * jib) / m, u1 = ((q + 1) * jib) / m; for (const v of [-0.6, 0.6]) g.beam(at(u, v, 1), at((u + u1) / 2, 0, 2.2), 0.07), g.beam(at((u + u1) / 2, 0, 2.2), at(u1, v, 1), 0.07); }
  g.beam(at(0, 0, 1), at(0, 0, 7.5), 0.5);
  for (const u of [jib * 0.72, jib * 0.35, -12]) k.to('fer').beam(at(0, 0, 7.4), at(u, 0, 2.2), 0.06);
  obox(k.to('beton'), at(-11.5, 0, 0)[0], y + H - 0.8, at(-11.5, 0, 0)[2], 3, 2.6, 1.4, a);
  k.to('fer').beam(at(jib * 0.6, 0, 1), at(jib * 0.6, 0, -9), 0.05);
  obox(k.to('beton'), x, y - 0.6, z, 5, 1.2, 5, a);
}
/** Stack of shipping containers. */
export function containers(k: Kit, x: number, z: number, a: number, nx: number, nz: number, seed: number, y = 0) {
  const r = seeded(seed), M = ['contO', 'contB', 'contV', 'contR', 'contO', 'contG'], c = Math.cos(a), s = Math.sin(a);
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) { const u = (i - (nx - 1) / 2) * 12.6, v = (j - (nz - 1) / 2) * 2.7, n = 1 + Math.floor(r() * 3.4); for (let q = 0; q < n; q++) if (r() < 0.94) obox(k.to(M[Math.floor(r() * M.length)]), x + u * c - v * s, y + q * 2.6, z + u * s + v * c, 12.1, 2.55, 2.42, a, q ? 31 : 31); }
}
/** Half-barrel sheet roof over an open shed. */
function barrel(k: Kit, x: number, z: number, L: number, W: number, a: number, h: number, rise: number, mat: string, wall: string | null) {
  const c = Math.cos(a), s = Math.sin(a), at = (u: number, v: number, y: number) => P(x + u * c - v * s, y, z + u * s + v * c), N = 10, g = k.to(mat);
  for (let i = 0; i < N; i++) { const t0 = (i / N) * Math.PI, t1 = ((i + 1) / N) * Math.PI, A = (t: number) => [Math.cos(t) * (W / 2 + 0.4), h + Math.sin(t) * rise] as const, [v0, y0] = A(t0), [v1, y1] = A(t1), tm = (t0 + t1) / 2, n = P(-Math.cos(tm) * s, Math.sin(tm), Math.cos(tm) * c); g.quad(at(-L / 2, v0, y0), at(L / 2, v0, y0), at(L / 2, v1, y1), at(-L / 2, v1, y1), n, [0, (i / N) * W, L, ((i + 1) / N) * W]); }
  for (const e of [-1, 1]) k.to(mat).poly(Array.from({ length: N + 1 }, (_, i) => { const t = (i / N) * Math.PI; return at((e * L) / 2, Math.cos(t) * (W / 2 + 0.4), h + Math.sin(t) * rise); }), P(e * c, 0, e * s));
  if (wall) obox(k.to(wall), x, -0.4, z, L - 0.6, h + 0.5, W - 0.4, a, 15);
  else for (let u = -L / 2 + 1; u <= L / 2 - 1; u += 6) for (const v of [-W / 2 + 0.3, W / 2 - 0.3]) k.to('metal').cyl(at(u, v, 0)[0], -0.4, at(u, v, 0)[2], 0.12, h + 0.6, 6);
}
/** Party tent: white pyramid roof on four poles. */
function tent(k: Kit, x: number, z: number, w: number, a: number, mat = 'tissu') {
  hipRoof(k.to(mat), x, z, w, w, a, 2.6, 1.5, 0.1);
  for (const [i, j] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const u = (i * w) / 2, v = (j * w) / 2; k.to('metal').cyl(x + u * Math.cos(a) - v * Math.sin(a), 0, z + u * Math.sin(a) + v * Math.cos(a), 0.04, 2.7, 5); }
}
/** Filling station canopy with its pumps. */
export function canopy(k: Kit, x: number, z: number, L: number, W: number, a: number, band: string) {
  const c = Math.cos(a), s = Math.sin(a);
  obox(k.to('blanc'), x, 5, z, L, 0.9, W, a);
  obox(k.to(band), x, 5.18, z, L + 0.12, 0.5, W + 0.12, a, 15);
  for (const u of [-0.32, 0.32]) for (const v of [-0.22, 0.22]) obox(k.to('blanc'), x + u * L * c - v * W * s, -0.3, z + u * L * s + v * W * c, 0.5, 5.4, 0.5, a, 15);
  for (const u of [-0.32, 0, 0.32]) { obox(k.to(band), x + u * L * c, -0.1, z + u * L * s, 0.8, 1.7, 0.55, a); obox(k.to('dallage'), x + u * L * c, -0.3, z + u * L * s, 3, 0.45, 1.1, a); }
}
/** Obelisk in stepped courses, as on the Place de la Victoire. */
export function steppedObelisk(k: Kit, x: number, z: number, y: number, h: number) {
  const st = k.to('pierreG'), da = k.to('pierreS');
  for (let i = 0; i < 3; i++) st.box(x, y + i * 0.45, z, 9 - i * 1.7, 0.45, 9 - i * 1.7);
  let w = 4.6, yy = y + 1.35;
  for (const [ww, hh] of [[4.6, h * 0.16], [3.5, h * 0.2], [2.6, h * 0.26], [1.8, h * 0.26]]) { w = ww; const t = w * 0.86; st.loft([[P(x - w / 2, yy, z - w / 2), P(x + w / 2, yy, z - w / 2), P(x + w / 2, yy, z + w / 2), P(x - w / 2, yy, z + w / 2)], [P(x - t / 2, yy + hh, z - t / 2), P(x + t / 2, yy + hh, z - t / 2), P(x + t / 2, yy + hh, z + t / 2), P(x - t / 2, yy + hh, z + t / 2)]], { flat: true, capEnd: true }); da.box(x, yy + hh - 0.02, z, t + 0.25, 0.22, t + 0.25); yy += hh + 0.2; }
  st.lathe([[0.9, 0], [0.62, h * 0.08], [0, h * 0.16]], x, z, 4, yy);
}

// ------------------------------------------------------------------ Place de la Gare and the unfinished block
const G0: P2 = [-110, 20], shift = (k: Kit, dx: number, dz: number) => ({ to: (m: string) => k.to(m).at(dx, 0, dz) }) as Kit;
const GARE_LAMPS: V3[] = [];
/** Outline of the triangular square between its three streets. */
const SQUARE: P2[] = [[-186, -26], [-196, 0], [-150, 17], [-118, 39], [-62, 76], [-52, 78], [-37, 58], [-29, -14], [-36, -23], [-70, -21], [-110, -18], [-150, -23]];
export const WHEEL = { x: -76, z: 27, r: 22, hub: 26, head: 1.25, cabins: 24 };
function gare(k0: Kit, _g: unknown, free: Free) {
  const shade = (x: number, z: number, y: number, i: number) => { if (free(x - G0[0], z - G0[1])) parasol(k, x, z, y, i); };
  const k = shift(k0, -G0[0], -G0[1]);
  ground(k.to('paveRose'), SQUARE, 0.12, 0.33);
  ground(k.to('dallage'), grow(SQUARE, 0.5), 0.02, 0.33);
  // Lawn and grey sculpture at the west end
  k.to('pelouse').at(110 - 172, 0, -20 - 10).poly(disc(13.5, 0.3, 40), P(0, 1, 0), 0.18);
  annulus(k.to('betonClair').at(110 - 172, 0, -20 - 10), 13.5, 14, 0.4, 40, 0.3);
  const sc = k.to('beton');
  for (const [i, h] of [[0, 9.5], [1, 7.6], [2, 6.2]]) { const a = i * 2.1 + 0.5; sc.loft([0, 0.35, 0.7, 1].map((t) => { const b = a + t * 1.1, w = 1.25 * (1 - t * 0.72), o = 1.05 - t * 0.5, cx = -172 + Math.cos(b) * o, cz = -10 + Math.sin(b) * o; return [P(cx - Math.sin(b) * w, 0.3 + t * h, cz + Math.cos(b) * w), P(cx + Math.cos(b) * 0.4, 0.3 + t * h, cz + Math.sin(b) * 0.4), P(cx + Math.sin(b) * w, 0.3 + t * h, cz - Math.cos(b) * w), P(cx - Math.cos(b) * 0.22, 0.3 + t * h, cz - Math.sin(b) * 0.22)]; }), { flat: true, capEnd: true }); }
  sc.cyl(-172, 0.2, -10, 2.6, 0.5, 20);
  // Square lawns set cornerwise around the wheel, on a paler platform
  const { x: wx, z: wz, hub } = WHEEL, q = WHEEL.head;
  obox(k.to('dallage'), wx, 0, wz, 30, 0.24, 30, q + 0.4);
  for (let i = 0; i < 4; i++) { const a = q + 0.4 + (i * Math.PI) / 2 + Math.PI / 4, X = wx + Math.cos(a) * 17, Z = wz + Math.sin(a) * 17; for (const s of [-1, 1]) { const b = a - Math.PI / 4 + (s > 0 ? Math.PI / 2 : 0); obox(k.to('pelouse'), X - Math.cos(b) * s * 4.4, 0.1, Z - Math.sin(b) * s * 4.4, 10.5, 0.36, 3.2, b); } }
  // Legs of the wheel: two leaning tripods meeting at the hub, turned like the wheel
  const wh = k.to('blanc'), ax = Math.sin(q), az = Math.cos(q), px = Math.cos(q), pz = -Math.sin(q);
  for (const s of [-1, 1]) {
    const top = P(wx + ax * s * 2.2, hub, wz + az * s * 2.2);
    for (const t of [-9, -3, 3, 9]) wh.tube([P(wx + ax * s * (Math.abs(t) > 5 ? 6.5 : 8.5) + px * t, 0.2, wz + az * s * (Math.abs(t) > 5 ? 6.5 : 8.5) + pz * t), top], [0.42, 0.3], 8);
    for (const y of [0.32, 0.62]) { const f = 1 - y, w = 6.6 * f + 2.2 * y; wh.tube([P(wx + ax * s * w - px * 9 * f, hub * y, wz + az * s * w - pz * 9 * f), P(wx + ax * s * w + px * 9 * f, hub * y, wz + az * s * w + pz * 9 * f)], 0.16, 6); }
  }
  wh.tube([P(wx - ax * 2.6, hub, wz - az * 2.6), P(wx + ax * 2.6, hub, wz + az * 2.6)], 0.8, 14);
  obox(k.to('plastR'), wx, 0.3, wz, 9, 1.1, 4.4, -q); obox(k.to('blanc'), wx, 1.4, wz, 8, 0.2, 3.6, -q);
  // Kiosks, umbrellas and two striped carousels
  const r = seeded(77);
  let i = 0;
  along([[-152, -17], [-110, -12], [-72, -14.5], [-42, -17]], 7.2, false, (x, z, ux, uz) => { kiosk(k, x, z, Math.atan2(uz, ux), i++, 0.1); if (r() < 0.8) shade(x + (r() - 0.5) * 3, z + 4 + r() * 2.5, 0.12, i * 3 + 1); });
  along([[-60, 69], [-114, 33], [-146, 11]], 7.2, false, (x, z, ux, uz) => { kiosk(k, x, z, Math.atan2(uz, ux), i++, 0.1); if (r() < 0.8) shade(x + uz * -4.6 + (r() - 0.5) * 3, z - 4.6 + (r() - 0.5) * 2, 0.12, i * 3 + 2); });
  for (const [x, z] of [[-41, 4], [-45, 50]]) for (let t = 0; t < 16; t++) { const a = (t / 16) * TAU, b = ((t + 1) / 16) * TAU; k.to(t % 2 ? 'parasolB' : 'tissu').triFlat(P(x + Math.cos(a) * 6, 3.4, z + Math.sin(a) * 6), P(x + Math.cos(b) * 6, 3.4, z + Math.sin(b) * 6), P(x, 6.1, z), P(0, 1, 0)); if (t % 2) k.to('or').cyl(x + Math.cos(a) * 5.6, 0.1, z + Math.sin(a) * 5.6, 0.05, 3.4, 5); if (t === 0) { k.to('plastR').cyl(x, 0.1, z, 5.2, 0.35, 24); k.to('plastJ').cyl(x, 0.45, z, 1.3, 3.6, 16); } }
  for (let t = 0; t < 46; t++) { const f = r(), x = -150 + f * 108, lo = -9, hi = -9 + Math.max(0, Math.min(1, (x + 150) / 90)) * 66; const z = lo + r() * (hi - lo); if (Math.hypot(x - wx, z - wz) > 19 && Math.hypot(x + 41, z - 4) > 8 && Math.hypot(x + 45, z - 50) > 8) shade(x, z, 0.12, t * 5 + 3); }
  GARE_LAMPS.length = 0;
  along(grow(SQUARE, -2.5), 26, true, (x, z, ux, uz) => { const L = lamp(k, x, z, Math.atan2(-uz, ux), 0.12, 10); GARE_LAMPS.push(P(L[0] - G0[0], L[1], L[2] - G0[1])); });
  for (const x of [-154, -101, -56]) billboard(k, x, x < -140 ? 13.5 : x < -90 ? 49 : 77, 2.5, Math.abs(x) % 8, 0.1);
}

/** Unfinished concrete block south of the square, its cranes, its hoardings and the blue fence. */
const CH = { a: Math.atan2(58.1, 215.9), L: 166, W: 36, c: [-148, -75] as P2 };
function chantier(k: Kit) {
  const { a, L, W } = CH, c = Math.cos(a), s = Math.sin(a), at = (u: number, v: number): P2 => [u * c - v * s, u * s + v * c], fl = 4, co = k.to('betonBrut'), top = (u: number) => (u < -62 ? 3 : u < -44 ? 5 : u > 66 ? 4 : 6);
  const nu = 20, nv = 4, R = seeded(9);
  for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) { const u = -L / 2 + 1 + (i * (L - 2)) / nu, v = -W / 2 + 0.8 + (j * (W - 1.6)) / nv, [x, z] = at(u, v), h = top(u) * fl + 1.9; obox(co, x, -1, z, 0.95, h + 1, 0.95, a, 31); for (const q of [-0.25, 0.25]) obox(k.to('rouille'), x + q, h, z + q, 0.05, 0.9 + R() * 0.6, 0.05, a, 15); }
  const parts: [number, number, number][] = [[-L / 2, -62, 3], [-62, -44, 5], [-44, 66, 6], [66, L / 2, 4]];
  for (const [u0, u1, n] of parts) for (let f = 1; f <= n; f++) { const [x, z] = at((u0 + u1) / 2, 0); obox(k.to(f === n ? 'dalleSale' : 'betonBrut'), x, f * fl - 0.4, z, u1 - u0, 0.4, W, a); }
  // Block walls started here and there, stair cores
  for (let i = 0; i < nu; i++) for (let f = 0; f < 5; f++) { const u = -L / 2 + 1 + ((i + 0.5) * (L - 2)) / nu; if (f >= top(u) || R() < 0.62) continue; const [x, z] = at(u, -W / 2 + 0.8); obox(k.to('parpaing'), x, f * fl, z, (L - 2) / nu - 0.95, fl * (R() < 0.5 ? 0.9 : 0.35), 0.2, a); }
  for (const u of [-36, 20, 56]) { const [x, z] = at(u, -4); obox(k.to('betonClair'), x, 0, z, 7, 6 * fl + 2.8, 6, a); }
  // Hoardings on the street side
  let p = 0;
  for (let u = -L / 2 + 4; u < L / 2 - 8; ) { const wide = p % 3 !== 1, w = wide ? 21 : 7.5, h = wide ? 10 : 15, [x, z] = at(u + w / 2, W / 2 + 0.7); obox(k.to('fer'), x, 1.4, z, w + 0.3, h + 0.3, 0.3, a); const [x1, z1] = at(u + w / 2, W / 2 + 0.95); poster(k, x1, 1.6, z1, w, h, -a, wide ? 4 + ((p * 3) % 4) : (p * 2 + 1) % 4); u += w + 1.6; p++; }
  // Cranes, concrete pumps and mast sections left on the roof
  const [x1, z1] = at(18, 6), [x2, z2] = at(-26, -9);
  crane(k, x1, 0, z1, 47, 44, a + 2.75); crane(k, x2, 0, z2, 52, 42, a + 2.5);
  for (const u of [-20, 44]) { const [x, z] = at(u, 2), g = k.to('grueRouge'); obox(g, x, 24, z, 3, 1.6, 2, a); g.beam(P(x, 25, z), P(x + 4 * c, 29, z + 4 * s), 0.7); g.beam(P(x + 4 * c, 29, z + 4 * s), P(x - 9 * c, 27.4, z - 9 * s), 0.5); }
  for (let i = 0; i < 9; i++) { const [x, z] = at(-52 + i * 13 + R() * 5, 11 + R() * 4), b = a + R() * 0.8, g = k.to('grueJaune'), y = i > 1 ? 24.1 : 20.1; for (const v of [-0.8, 0.8]) for (const w of [0, 1.6]) g.beam(P(x - 2.6 * Math.cos(b) - v * Math.sin(b), y + w, z - 2.6 * Math.sin(b) + v * Math.cos(b)), P(x + 2.6 * Math.cos(b) - v * Math.sin(b), y + w, z + 2.6 * Math.sin(b) + v * Math.cos(b)), 0.15); for (const u of [-2.6, 0, 2.6]) for (const v of [-0.8, 0.8]) g.beam(P(x + u * Math.cos(b) - v * Math.sin(b), y, z + u * Math.sin(b) + v * Math.cos(b)), P(x + u * Math.cos(b) - v * Math.sin(b), y + 1.6, z + u * Math.sin(b) + v * Math.cos(b)), 0.12); }
  // Yard in front, behind the blue fence
  fence(k, pairs(GARE.chantier).slice(2, 10).map(([x, z]) => [x - CH.c[0], z - CH.c[1]] as P2), 'bacheBleue', 2.6);
  for (let i = 0; i < 4; i++) { const [x, z] = at(-14 + i * 6.4, 25.5 - i * 0.4); obox(k.to('contG'), x, 0, z, 12, 2.6, 5, a + Math.PI / 2 + 0.1); }
}
/** The long Onatra building: vertical ribs, two higher blocks. */
const ONATRA_C: P2 = [-348, -134];
function onatra(k: Kit) {
  const p = pairs(GARE.onatra).map(([x, z]) => [x - ONATRA_C[0], z - ONATRA_C[1]] as P2), flat = (q: P2[]) => q.flat(), W = k.to('facOnatra'), T = k.to('dalles'), rib = k.to('creme');
  prism(W, T, flat(p), -1, 27);
  prism(W, T, flat([p[8], p[9], p[18], p[19]]), 27, 38);
  for (const e of [[p[2], p[3], p[4], p[5]], [p[12], p[13], p[14], p[15]]]) prism(W, T, flat(e), 27, 33);
  along(p, 2.4, true, (x, z, ux, uz) => obox(rib, x + uz * 0.2, 0, z - ux * 0.2, 0.42, 27.5, 0.7, Math.atan2(uz, ux), 31));
  prism(rib, null, flat(grow(p, 0.35)), 26.7, 28);
  k.to('sombre').box(0, 38, 0, 6, 2.4, 5, -0.28);
}
/** Sainte-Anne: brick church with a square belfry. */
const ANNE: P2 = [-303, 72];
function sainteAnne(k: Kit) {
  const a = -0.205, br = k.to('brique'), tu = k.to('tuile');
  obox(br, 0, -1, 0, 58, 10, 13.5, a); hipRoof(tu, 0, 0, 58, 13.5, a, 9, 6.5, 0.6);
  obox(br, 9, -1, -2, 11, 10, 29, a); hipRoof(tu, 9, -2, 29, 11, a + Math.PI / 2, 9, 5.5, 0.6);
  obox(br, -27, -1, 5.6, 7.5, 22, 7.5, a); hipRoof(tu, -27, 5.6, 7.5, 7.5, a, 21, 6, 0.4);
  for (let i = 0; i < 9; i++) for (const s of [-1, 1]) { const u = -24 + i * 5.6; obox(k.to('verre'), u * Math.cos(a) - s * 6.8 * Math.sin(a), 2.5, u * Math.sin(a) + s * 6.8 * Math.cos(a), 1.3, 4.4, 0.12, a); }
}

// ------------------------------------------------------------------ Place de la Victoire (Matonge)
const VIC: P2 = [-30, -4];
const PLAZA: P2[] = [[-49, 21], [-57, -13], [-52, -17], [-17, -28], [-12, -24], [2, 6], [-2, 11], [-42, 23]];
const VICT_LAMPS: V3[] = [];
function victoire(k0: Kit, _g: unknown, free: Free) {
  const shade = (x: number, z: number, y: number, i: number) => { if (free(x - VIC[0], z - VIC[1])) parasol(k, x, z, y, i); };
  const k = shift(k0, -VIC[0], -VIC[1]), r = seeded(41);
  ground(k.to('paveClair'), PLAZA, 0.16);
  k.to('grille').at(30, 0, 4).poly(disc(14, 0.3, 48).map((p) => P(p[0] - 28, p[1], p[2] - 3)), P(0, 1, 0), 1);
  annulus(k.to('pierreG').at(2, 0, 1), 14, 14.8, 0.42, 48, 0.3);
  steppedObelisk(k, -28, -3, 0.3, 15);
  for (let i = 0; i < 40; i++) { const a = (i / 40) * TAU; if (i % 10 < 8) { k.to('fer').cyl(-28 + Math.cos(a) * 14.4, 0.3, -3 + Math.sin(a) * 14.4, 0.04, 1.1, 5); k.to('fer').beam(P(-28 + Math.cos(a) * 14.4, 1.35, -3 + Math.sin(a) * 14.4), P(-28 + Math.cos(a + TAU / 40) * 14.4, 1.35, -3 + Math.sin(a + TAU / 40) * 14.4), 0.05); } }
  for (const [x, z, w] of [[-49, 8, 5], [-51, -3, 5], [-18, -20, 5], [-25, -23, 4.4], [-7, 0, 5]]) tent(k, x, z, w, 0.3);
  // Umbrellas along the kerbs and at the foot of the stations
  let i = 0;
  along(grow(PLAZA, -1.6), 3.1, true, (x, z) => { if (r() < 0.72) shade(x + (r() - 0.5), z + (r() - 0.5), 0.16, i * 3 + 1); i++; });
  for (const [x0, z0, x1, z1] of [[-66, 45, -82, 52], [-66, 20, -72, 0], [-33, 43, -24, 38], [12, 8, 30, 2], [16, 24, 30, 20], [-22, -44, -4, -52]] as const) for (let t = 0; t < 6; t++) shade(x0 + ((x1 - x0) * t) / 5 + r(), z0 + ((z1 - z0) * t) / 5 + r() * 2, 0.06, i++ * 5 + 2);
  // Small roundabout with an advertising cube on a frame
  const Q = shift(k0, -52 - VIC[0], 33 - VIC[1]);
  kerb(Q, 5.6, 0.5, 0.4, 24);
  Q.to('dallage').poly(disc(5.1, 0.4, 32), P(0, 1, 0), 0.3);
  for (const [x, z] of [[-1.5, -1.5], [1.5, -1.5], [1.5, 1.5], [-1.5, 1.5]]) Q.to('metal').beam(P(x, 0.4, z), P(x, 4.2, z), 0.16);
  Q.to('fer').box(0, 4.1, 0, 3.9, 3.9, 3.9);
  for (let s = 0; s < 4; s++) poster(Q, Math.sin((s * Math.PI) / 2) * 1.98, 4.2, Math.cos((s * Math.PI) / 2) * 1.98, 3.7, 3.7, (s * Math.PI) / 2, s % 4);
  canopy(shift(k0, 0, 0), -20 - VIC[0], 58 - VIC[1], 17, 9, 0.55, 'plastV');
  canopy(shift(k0, 0, 0), -47 - VIC[0], -66 - VIC[1], 16, 9, -0.32, 'violet');
  billboard(k, -36, 47, 2.6, 5, 0); billboard(k, -66, -28, 1.3, 2, 0); billboard(k, 8, -26, 0.6, 1, 0);
  VICT_LAMPS.length = 0;
  for (const [x, z] of [[-44, 16], [-52, -10], [-20, -24], [-4, 4]]) { const L = lamp(k, x, z, x * 0.3, 0.16, 9); VICT_LAMPS.push(P(L[0] - VIC[0], L[1], L[2] - VIC[1])); }
}
const VIC_BUS: Parked[] = (() => { const r = seeded(5), o: Parked[] = []; along(grow(PLAZA, 3), 6.4, true, (x, z, ux, uz) => { if (r() < 0.82) o.push([r() < 0.8 ? 'minibus' : 'taxi', x - VIC[0], z - VIC[1], Math.atan2(-ux, -uz) + (r() - 0.5) * 0.12]); }); return o; })();

// ------------------------------------------------------------------ Huilerie: Place de la Justice
const TEAR: P2[] = [[-1, 62], [4, 64], [31, -19], [15, -30], [-2, -27], [-15, -15], [-21, 0]];
function huilerie(k: Kit, _g: unknown, free: Free) {
  const shade = (x: number, z: number, y: number, i: number) => { if (free(x, z)) parasol(k, x, z, y, i); };
  ground(k.to('terreBattue'), grow(TEAR, 1), 0.05, 0.25);
  ground(k.to('paveClair'), grow(TEAR, -4), 0.14);
  fence(k, [...TEAR, TEAR[0]], ['bacheBleue', 'bacheBleue', 'bacheBleue', 'bacheGrise', 'bacheGrise'], 2.3);
  // Blue fountain, blue container, red-roofed hut
  k.to('plastB').lathe([[5, 0], [5, 0.9], [4.6, 0.9], [4.6, 0.4], [0, 0.4]], 5, -4, 28, 0.1);
  k.to('eau').cyl(5, 0.45, -4, 4.6, 0.25, 28);
  k.to('plastB').lathe([[0.7, 0], [0.5, 2.2], [2.1, 2.6], [2.1, 2.9], [0.4, 3], [0.3, 4.2], [1.1, 4.5], [0, 4.7]], 5, -4, 20, 0.4);
  k.to('contB').box(17, 0.1, -17, 12, 2.6, 2.5, 0.45);
  k.to('creme').box(-9, 0, -8, 5, 2.7, 4, 0.5); hipRoof(k.to('toleRouge'), -9, -8, 5, 4, -0.5, 2.7, 1.3, 0.5);
  for (const [x, z, h, c] of [[-3, 40, 1.2, 1], [12, 14, 1.3, 6], [2, -23, 3, 3]]) billboard(k, x, z, h, c, 0.1);
  // Small fenced triangles where the avenues meet
  for (const [tri, m] of [[[[-33, -33], [-24, -29], [-29, -41]], 'bacheBleue'], [[[31, -33], [39, -26], [41, -41]], 'bacheGrise']] as [P2[], string][]) { fence(k, [...tri, tri[0]], m, 2); billboard(k, (tri[0][0] + tri[1][0] + tri[2][0]) / 3, (tri[0][1] + tri[1][1] + tri[2][1]) / 3, 0.9, m === 'bacheBleue' ? 4 : 7, 0); }
  // Orange scaffold
  const o = k.to('contO');
  for (let i = 0; i < 4; i++) for (let j = 0; j < 2; j++) o.cyl(-29 + i * 2.2, 0, -24 + j * 2, 0.05, 7.2, 5);
  for (let i = 0; i < 3; i++) for (let y = 1.8; y < 7.5; y += 1.8) for (let j = 0; j < 2; j++) o.beam(P(-29 + i * 2.2, y, -24 + j * 2), P(-26.8 + i * 2.2, y, -24 + j * 2), 0.06);
  // Market sheds of the avenue Kalembelembe with bright barrel roofs
  for (let i = 0; i < 5; i++) barrel(k, -122 + i * 17.5, 26 - i * 0.6, 46, 14.5, Math.PI / 2 + 0.3, 4.6, 3.4, i % 2 ? 'toleBleue' : 'toleOrange', null);
  let n = 0;
  const r = seeded(19);
  along([[-26, 8], [-8, 66]], 3.4, false, (x, z) => { if (r() < 0.75) shade(x - 1 - r() * 2, z, 0.05, n * 5 + 1); n++; });
  along([[36, -14], [10, 66]], 3.4, false, (x, z) => { if (r() < 0.55) shade(x + 0.5, z, 0.05, n * 7 + 1); n++; });
  along([[-60, -3], [-48, 46]], 2.8, false, (x, z) => { shade(x + r() * 4, z, 0.05, n++ * 3 + 1); });
}

// ------------------------------------------------------------------ Centre culturel et artistique
const HALL: P2 = [139.6, 14.6];
function culturel(k: Kit) {
  const h = pairs(CULTUREL.hall), a = Math.atan2(87.7 - 44.1, 190.4 - 45.4), W = k.to('facCulturel'), slab = k.to('betonClair'), T = k.to('toitSale'), br = k.to('ocreBrun');
  const [hx, hz] = HALL;
  // Round hall: colonnade, stepped drums
  k.to('dallage').cyl(hx, -0.8, hz, 53, 1.2, 64);
  k.to('facCulturel').lathe([[44, 0], [44, 15]], hx, hz, 72, 0.3);
  { const u = k.to('facCulturel').uv, n = u.length; for (let i = n - 73 * 4; i < n; i += 2) u[i] *= 276; }
  for (let i = 0; i < 56; i++) { const t = (i / 56) * TAU; br.box(hx + Math.cos(t) * 47.4, 0.2, hz + Math.sin(t) * 47.4, 0.9, 15, 1.5, -t); }
  slab.cyl(hx, 15.2, hz, 49.5, 1.5, 72); br.cyl(hx, 16.7, hz, 37, 5.4, 64); slab.cyl(hx, 22.1, hz, 38, 0.7, 64); br.cyl(hx, 22.8, hz, 22, 4.4, 48); slab.cyl(hx, 27.2, hz, 23, 0.7, 48);
  for (let i = 0; i < 40; i++) { const t = (i / 40) * TAU; k.to('verre').box(hx + Math.cos(t) * 37.05, 18, hz + Math.sin(t) * 37.05, 0.15, 2.6, 3.6, -t); }
  for (const [y, r0, r1] of [[16.72, 37, 48.6], [22.82, 22, 37.2], [27.92, 0, 22.2]]) annulus(k.to('toitSale').at(hx, 0, hz), r0, r1, y, 64, 1);
  k.to('toitSale').at(0, 0, 0);
  // Rectangular front
  const f: P2 = [(h[0][0] + h[2][0]) / 2, (h[0][1] + h[2][1]) / 2], c = Math.cos(a), s = Math.sin(a);
  obox(W, f[0], 0, f[1], 148, 14, 28, a, 15); obox(slab, f[0], 14, f[1], 156, 1.6, 36, a, 15 | 32); obox(k.to('toitSale'), f[0], 15.6, f[1], 154.6, 0.06, 34.6, a);
  for (let i = 0; i <= 30; i++) for (const v of [-16.6, 16.6]) { const u = -75 + i * 5; obox(br, f[0] + u * c - v * s, -0.4, f[1] + u * s + v * c, 0.9, 14.5, 0.9, a, 15); }
  for (let i = 0; i < 6; i++) obox(k.to('dallage'), f[0] - (17.5 + i * 0.7) * s, -0.9, f[1] + (17.5 + i * 0.7) * c, 62, 1.5 - i * 0.22, 0.8, a);
  // Annexes linked by galleries
  const p = pairs(CULTUREL.annex);
  prism(W, null, p.flat(), -0.6, 8.6);
  prism(slab, T, grow(p, 1.7).flat(), 8.6, 10); prism(slab, slab, grow(p, 1.7).flat(), 8.5, 8.62);
  along(grow(p, 1.3), 4.2, true, (x, z, ux, uz) => obox(br, x, -0.6, z, 0.6, 9.3, 0.6, Math.atan2(uz, ux), 15));
  CULT_LAMPS.length = 0;
  for (const [x, z] of [[20, 62], [48, 72], [78, 80], [110, 90], [40, -20], [66, -36], [34, -60]]) CULT_LAMPS.push(lamp(k, x, z, 0.4, 0, 9));
}
const CULT_LAMPS: V3[] = [];

// ------------------------------------------------------------------ Kinshasa Arena, still being built
const BOWL: P2 = [40, -28];
function arena(k: Kit) {
  const N = 14, [bx, bz] = BOWL, E = (i: number, r: number, y: number): V3 => { const t = ((i + 0.5) / N) * TAU; return P(bx + Math.cos(t) * (66 - r), y, bz + Math.sin(t) * (53 - r)); }, wall = k.to('panneauBeton'), H = 21;
  ground(k.to('terreBattue'), grow(pairs(ARENA.site), -3), 0.06, 0.2);
  for (let i = 0; i < N; i++) {
    const m = ((i + 1) / N) * TAU, o = P(Math.cos(m), 0, Math.sin(m)), inn = P(-o[0], 0.2, -o[2]), a = E(i, 0, 0), b = E(i + 1, 0, 0), L = Math.hypot(a[0] - b[0], a[2] - b[2]), q = (r0: number, y0: number, r1: number, y1: number, g: Geo, n: V3, uv: [number, number, number, number] = [0, 0, L, Math.hypot(r1 - r0, y1 - y0)]) => g.quad(E(i, r0, y0), E(i + 1, r0, y0), E(i + 1, r1, y1), E(i, r1, y1), n, uv);
    q(0, 3.4, 0, H, wall, o); q(1, 3.4, 1, H, wall, inn); q(0, H, 1, H, k.to('betonClair'), P(0, 1, 0));
    // Ochre cladding begun on one side, dark membrane on another
    if (i === 3 || i === 4 || i === 5) q(-0.15, 3.5, -0.15, 9, k.to('jauneOcre'), o);
    if (i === 6) q(-0.16, 3.5, -0.16, 13, k.to('sombre'), o);
    // Terrace on columns around the bowl
    q(-9, 3, 0, 3, k.to('dalleSale'), P(0, 1, 0)); q(-9, 2.4, -9, 3, k.to('beton'), o);
    for (const f of [0, 0.33, 0.66]) { const A = E(i, -8.4, 0), B = E(i + 1, -8.4, 0); k.to('beton').box(A[0] + (B[0] - A[0]) * f, -0.6, A[2] + (B[2] - A[2]) * f, 0.8, 3.2, 0.8); }
    // Stands: lower and upper tiers with a gangway
    const st = k.to('gradins'), g = k.to('betonClair');
    for (let t = 0; t < 13; t++) { const r0 = 2 + t * 1.75 + (t > 5 ? 2.4 : 0), y0 = H - 1.6 - t * 1.12 - (t > 5 ? 1.6 : 0), sg = (t + i) % 11 === 0 ? k.to('plastB') : st; q(r0, y0, r0 + 1.75, y0, sg, P(0, 1, 0)); q(r0 + 1.75, y0, r0 + 1.75, y0 - 1.12, g, inn); if (t === 5) { q(r0 + 1.75, y0 - 1.12, r0 + 4.15, y0 - 1.12, g, P(0, 1, 0)); q(r0 + 4.15, y0 - 1.12, r0 + 4.15, y0 - 2.7, g, inn); } }
    q(27.2, H - 1.6 - 12 * 1.12 - 2.7, 27.2, 0.2, g, inn);
    k.to('dalleSale').triFlat(E(i, 27.2, 0.3), E(i + 1, 27.2, 0.3), P(bx, 0.3, bz), P(0, 1, 0));
    for (const f of [0.25, 0.75]) { const A = E(i, 0.5, 0), B = E(i + 1, 0.5, 0); k.to('betonClair').box(A[0] + (B[0] - A[0]) * f, H, A[2] + (B[2] - A[2]) * f, 1, 2, 1, -Math.atan2(B[2] - A[2], B[0] - A[0])); }
  }
  crane(k, bx + 4, 0.2, bz + 2, 50, 36, 2.6); crane(k, bx + 26, 0.2, bz + 74, 40, 38, 3.4); crane(k, bx - 34, 0.2, bz + 68, 44, 34, -0.7); crane(k, bx + 78, 0.2, bz + 40, 38, 34, 2.2);
  containers(k, -66, -92, 0.62, 3, 5, 3); containers(k, -34, -112, 0.3, 2, 3, 8);
  for (let i = 0; i < 5; i++) barrel(k, 104 - i * 3.4, 60 + i * 11.4, 34, 10, 0.32, 3.8, 1.6, i % 3 ? 'tole' : 'toleBleue', 'blanc');
  // Formwork, beams and heaps in the yard
  const r = seeded(23);
  for (let i = 0; i < 46; i++) { const x = -8 + r() * 78, z = 56 + r() * 56; if (z > 44 + (x + 60) * 0.98) continue; obox(k.to(['bois', 'beton', 'rouille', 'contO'][i % 4]), x, 0, z, 3 + r() * 7, 0.4 + r() * 1.1, 0.8 + r() * 1.6, 0.3 + (r() < 0.3 ? 1.57 : 0), 31); }
  fence(k, [...grow(pairs(ARENA.site), -1), grow(pairs(ARENA.site), -1)[0]], ['bacheBleue', 'bacheBleue', 'bacheBleue', 'blanc'], 2.5);
  billboard(k, 128, 28, 1.3, 6); billboard(k, -100, -70, -1.6, 4);
}

// ------------------------------------------------------------------ Shekinah Tabernacle, before the N'Djili bridge
function shekinah(k: Kit) {
  const a = -0.183, c = Math.cos(a), s = Math.sin(a), at = (u: number, v: number): P2 => [u * c - v * s, u * s + v * c], R = k.to('toleRouge'), w = k.to('brique'), cr = k.to('creme');
  const park: P2[] = [[-150, -62], [-72, -76], [70, -82], [78, 40], [66, 52], [-62, 74], [-152, 40]];
  ground(k.to('paveMauve'), park, 0.06, 0.3);
  ground(k.to('pelouse'), [[-196, 0], [-154, -58], [-150, 36], [-170, 74], [-200, 60]], 0.08, 0.18);
  const tier = (u: number, v: number, L: number, W: number, y: number, rise: number, wall: Geo, y0: number) => { const [x, z] = at(u, v); obox(wall, x, y0, z, L - 1, y - y0 + 0.2, W - 1, a, 15); hipRoof(R, x, z, L, W, a, y, rise, 1.6); };
  // Wide lower roofs, then three stepped naves rising to the ridge
  tier(0, 0, 112, 92, 6.2, 5, w, -0.6);
  tier(0, 0, 92, 66, 9.4, 4.6, cr, 6);
  tier(0, 0, 78, 34, 13, 4.4, cr, 9);
  for (const u of [-50, 50]) tier(u, 0, 20, 60, 6.6, 3.6, w, -0.6);
  for (const v of [-46, 46]) for (let i = 0; i < 17; i++) { const [x, z] = at(-48 + i * 6, v); obox(cr, x, -0.6, z, 0.7, 7, 0.7, a, 15); obox(k.to('verre'), at(-45 + i * 6, v * 0.99)[0], 1, at(-45 + i * 6, v * 0.99)[1], 3.4, 3.2, 0.2, a); }
  // Solar panels on the south slope of the ridge
  for (let i = 0; i < 14; i++) for (let j = 0; j < 2; j++) { const [x, z] = at(-30 + i * 2.6, -5 - j * 4.4), y = 13 + 4.4 * (1 - (5 + j * 4.4) / 18.6) + 0.35; k.to('solaire').quad(P(x - 1.2 * c - 2 * s * -1, y - 0.5, z - 1.2 * s - 2 * c), P(x + 1.2 * c + 2 * s, y - 0.5, z + 1.2 * s - 2 * c), P(x + 1.2 * c - 2 * s, y + 0.46, z + 1.2 * s + 2 * c), P(x - 1.2 * c - 2 * s, y + 0.46, z - 1.2 * s + 2 * c), P(0, 1, -0.2)); }
  // Mushroom-shaped water tower, small pavilion, fountain
  k.to('terre').cyl(-138, 0, 30, 1.7, 7, 14); k.to('beton').lathe([[2, 0], [6.4, 2], [6.6, 2.7], [0, 3.6]], -138, 30, 28, 6.6);
  obox(cr, -104, -0.3, 26, 16, 3.4, 10, a); hipRoof(k.to('toleBrune'), -104, 26, 16, 10, a, 3.1, 1.8, 0.8);
  k.to('blanc').cyl(20, 0, -70, 5, 0.6, 28); k.to('eau').cyl(20, 0.55, -70, 4.5, 0.12, 28); k.to('blanc').lathe([[0.6, 0], [0.4, 2.4], [1.7, 3], [0, 3.2]], 20, -70, 18, 0.5);
  // Halls along the boulevard
  for (const [p, m, h] of [[SHEKINAH.arche, 'toleRouge', 8], [SHEKINAH.b1, 'toleBrune', 8], [SHEKINAH.b2, 'toleBleue', 7], [SHEKINAH.b3, 'toleBrune', 8]] as const) { prism(k.to('creme'), k.to(m), [...p], -0.6, h); prism(k.to(m), k.to(m), grow(pairs([...p]), 0.8).flat(), h, h + 0.3); }
  fence(k, [[-200, 62], [-172, 78], [-64, 84], [-58, 90]], 'parpaing', 2.4); fence(k, [[-200, 62], [-198, -2], [-156, -62], [-74, -80], [72, -86], [82, 40]], 'parpaing', 2.4);
}
const SHEK_CARS: Parked[] = (() => { const r = seeded(31), o: Parked[] = [], a = -0.183; for (let row = 0; row < 6; row++) for (let i = 0; i < 17; i++) { if (r() < 0.14) continue; const u = -88 - row * 9.6 + (row % 2 ? 0.8 : -0.8), v = -44 + i * 3.1 + (row > 3 ? 14 : 0); if (v > 14 && row < 3) continue; o.push([r() < 0.62 ? 'suv' : 'sedan', u * Math.cos(a) - v * Math.sin(a), u * Math.sin(a) + v * Math.cos(a), (row % 2 ? 1 : -1) * 1.5708 - a]); } for (let i = 0; i < 26; i++) if (r() < 0.85) o.push([r() < 0.6 ? 'suv' : 'sedan', -46 + i * 3.6, -69 - i * 0.2, 0.05]); return o; })();

// ------------------------------------------------------------------ Crown Tower, Batetela crossing
function crown(k: Kit) {
  const p = pairs(CROWN.p), a = Math.atan2(-40.7, 25.9), c = Math.cos(a), s = Math.sin(a), ox = 0, oz = 4, at = (u: number, v: number): P2 => [ox + u * c - v * s, oz + u * s + v * c], H = 47;
  prism(k.to('facCrownBas'), k.to('dalles'), p.flat(), -0.8, 9); prism(k.to('creme'), k.to('creme'), grow(p, 0.5).flat(), 8.6, 9.5);
  // Flat tiled core running through, half-drums on each side
  const [x0, z0] = at(0, 0);
  obox(k.to('carreaux'), x0, 0, z0, 44, H + 6, 9, a);
  for (const u of [-1, 1]) for (let i = 0; i < 4; i++) { const [x, z] = at(u * (22.2 + (1 - i / 3) * 1.5), -3.6 + i * 2.4); obox(k.to('ailettes'), x, 0, z, 0.8, H + 5, 0.35, a); }
  for (const sd of [-1, 1]) {
    const pts: P2[] = [[-18, 4.4 * sd]];
    for (let i = 0; i <= 18; i++) { const t = (i / 18) * Math.PI; pts.push([-Math.cos(t) * 18, 4.4 * sd + Math.sin(t) * 13.5 * sd]); }
    const q = pts.map(([u, v]) => at(u, v)), flat = q.flat();
    prism(k.to(sd > 0 ? 'facCrown' : 'facVerre'), k.to('dalles'), flat, 9, H);
    if (sd > 0) for (let f = 3; f < 13; f++) prism(k.to('dalles'), null, grow(q, 0.45).flat(), f * 3.65, f * 3.65 + 0.9);
    prism(k.to('couronne'), k.to('couronne'), grow(q, 0.7).flat(), H, H + 1.2);
  }
  obox(k.to('sombreVerre'), x0, H + 6, z0, 20, 1.2, 6, a);
}

// ------------------------------------------------------------------ N'Djili international airport, town side
const ND_LAMPS: V3[] = [];
function ndjili(k: Kit) {
  const p = pairs(NDJILI.inter), out = grow(p, 3.9), or = k.to('orange'), cx = -10, cz = -40;
  // Long ribbed orange fascia over the hall
  prism(or, or, out.flat(), 10.2, 15.2); prism(k.to('blanc'), k.to('blanc'), grow(p, 4.1).flat(), 9.7, 10.25);
  prism(k.to('toit'), k.to('toit'), grow(p, 3.2).flat(), 14.6, 15.25);
  along(out, 1.25, true, (x, z, ux, uz) => obox(k.to('orangeF'), x, 10.3, z, 0.34, 4.8, 0.5, Math.atan2(uz, ux), 15));
  // Name of the airport on the two town faces
  const face = (a: P2, b: P2) => { const L = Math.hypot(b[0] - a[0], b[1] - a[1]), h = Math.atan2(b[1] - a[1], -(b[0] - a[0])), mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2, hd = Math.sin(h) * (mx - cx) + Math.cos(h) * (mz - cz) > 0 ? h : h + Math.PI, w = Math.min(L * 0.86, 46); const [u0, v0, u1, v1] = POSTERS.sign, C = Math.cos(hd), S = Math.sin(hd), x = mx + S * 0.45, z = mz + C * 0.45; k.to('enseigne').quad(P(x + (C * w) / 2, 11, z - (S * w) / 2), P(x - (C * w) / 2, 11, z + (S * w) / 2), P(x - (C * w) / 2, 11 + w / 13, z + (S * w) / 2), P(x + (C * w) / 2, 11 + w / 13, z - (S * w) / 2), P(S, 0, C), [u0, v0, u1, v1]); };
  const o = out;
  for (let i = 0; i < o.length; i++) { const a = o[i], b = o[(i + 1) % o.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L > 36) face(a, b); }
  // Round brown pavilion between the two halls
  const [rx, rz] = [51.5, 48.5];
  k.to('ocreBrun').cyl(rx, -0.4, rz, 24.5, 8, 56); k.to('verre').lathe([[24.7, 1.4], [24.7, 5.4]], rx, rz, 56);
  for (let i = 0; i < 36; i++) { const t = (i / 36) * TAU; k.to('creme').box(rx + Math.cos(t) * 26.6, -0.4, rz + Math.sin(t) * 26.6, 0.7, 7.6, 0.7, -t); }
  k.to('toleBrune').lathe([[28.8, 7.2], [28.8, 7.9], [9, 11.4], [9, 12.6], [0, 14.4]], rx, rz, 56);
  // Forecourt and car park on asphalt, with white bays
  const lot: P2[] = [[-34, -146], [27, -124], [100, -80], [108, -92], [120, -142], [26, -205], [16, -190], [-22, -168]];
  ground(k.to('bitume'), lot, 0.05); ground(k.to('dallage'), [[-52, -112], [-30, -141], [92, -70], [78, -48]], 0.1, 0.33);
  ground(k.to('bitume'), [[172, 100], [186, 72], [250, 114], [216, 168], [162, 136]], 0.05);
  ND_LAMPS.length = 0;
  for (const [x, z] of [[0, -152], [38, -128], [76, -104], [104, -86], [30, -196], [66, -172], [100, -150]]) ND_LAMPS.push(lamp(k, x, z, 0.6, 0, 10));
  for (let i = 0; i < 9; i++) { const x = -40 + i * 30, z = -214 + i * 19; k.to('bois').cyl(x, -0.4, z, 0.16, 10.5, 7); k.to('bois').box(x, 9, z, 2.2, 0.16, 0.16, 0.56); if (i < 8) for (const q of [-0.9, 0.9]) k.to('fer').tube([P(x + q * 0.8, 9.2, z + q * 0.5), P(x + 15 + q * 0.8, 8.3, z + 9.5 + q * 0.5), P(x + 30 + q * 0.8, 9.2, z + 19 + q * 0.5)], 0.02, 4, false); }
}
const ND_CARS: Parked[] = (() => {
  // Rows on both sides of the lanes drawn on the map
  const r = seeded(53), o: Parked[] = [], lanes: [P2, P2][] = [[[5, -151], [89, -100]], [[6, -171], [97, -113]], [[15, -185], [106, -127]], [[245, 123], [178, 78]], [[238, 134], [169, 92]], [[232, 142], [167, 102]], [[224, 155], [165, 117]]];
  for (const [a, b] of lanes) { const L = Math.hypot(b[0] - a[0], b[1] - a[1]), ux = (b[0] - a[0]) / L, uz = (b[1] - a[1]) / L; for (const s of [-1, 1]) for (let t = 3; t < L - 3; t += 2.9) if (r() < 0.72) o.push([r() < 0.5 ? 'suv' : r() < 0.6 ? 'sedan' : r() < 0.5 ? 'taxi' : 'minibus', a[0] + ux * t - uz * s * 4.4, a[1] + uz * t + ux * s * 4.4, Math.atan2(-uz * s, ux * s) + (r() < 0.3 ? Math.PI : 0)]); }
  return o;
})();

// ------------------------------------------------------------------ twin residential blocks and container yard near the Échangeur
function residences(k: Kit) {
  for (const [x, z] of [[-25, -8], [25, 9]]) {
    const W = k.to('facCreme');
    k.to('ocreBrun').box(x, -1, z, 46, 8, 20, -0.35); W.box(x, 7, z, 44, 35, 18, -0.35, 15);
    k.to('ocreBrun').box(x, 42, z, 46, 1, 20, -0.35); hipRoof(k.to('toleBrune'), x, z, 44, 18, 0.35, 43, 4, 1);
    for (const u of [-15, 0, 15]) { k.to('facCreme').box(x + u * 0.94, 7, z + u * 0.34, 8, 37, 21.6, -0.35, 15); hipRoof(k.to('toleBrune'), x + u * 0.94, z + u * 0.34, 21.6, 8, 0.35 + Math.PI / 2, 44, 3, 0.7); }
  }
}

const warm = (p: V3): [number, number, number, number, number, number, number] => [p[0], p[1], p[2], 1.3, 0.9, 0.55, 1.1], KX = 111319.5 * Math.cos((4.345 * Math.PI) / 180), KZ = 110574;
export const from = (d: { lat: number; lon: number }, [x, z]: P2 = [0, 0]) => ({ lat: d.lat + z / KZ, lon: d.lon + x / KX });
const crowdAt = (c: P2, list: Gathering[]): Gathering[] => list.map(([x, z, r, n]) => [x - c[0], z - c[1], r, n]);

export const PLACE_SITES: Site[] = [
  { id: 'placegare', name: 'Place de la Gare', ...from(GARE, G0), clear: 58, keep: [[60, 20, 60], [-70, -30, 40]], build: gare, cull: 5200, lamps: () => GARE_LAMPS.map(warm), wheel: { x: WHEEL.x - G0[0], y: WHEEL.hub, z: WHEEL.z - G0[1], r: WHEEL.r, head: WHEEL.head, cabins: WHEEL.cabins }, solids: [[12, 12, 30, WHEEL.x - G0[0], WHEEL.z - G0[1]]], crowd: crowdAt(G0, [[-110, 0, 20, 60], [-76, 27, 24, 70], [-50, 40, 14, 30], [-140, 0, 14, 24]]), cars: ([[-178, -31, 1.6], [-168, -30, 1.6], [-140, -27, 1.5], [-132, -26, 1.5], [-98, -24, 1.6], [-60, -27, 1.6], [-21, 20, 0.12], [-23, 34, 0.12], [-124, 45, -0.98], [-104, 58, -0.98], [-84, 71, -0.98]] as [number, number, number][]).map(([x, z, h], i) => [i % 4 === 3 ? 'taxi' : 'minibus', x - G0[0], z - G0[1], h] as Parked) },
  { id: 'chantiergare', name: '', ...from(GARE, CH.c), clear: 20, build: chantier, solids: [[CH.L, CH.W, 26, 0, 0, -CH.a]], beacons: [[14, 58, 12], [-20, 62, -14]] },
  { id: 'onatra', name: 'Immeuble Onatra', ...from(GARE, ONATRA_C), clear: 12, build: onatra, solids: [[136, 22, 28, 0, 0, -0.28]] },
  { id: 'steanne', name: 'Église Sainte-Anne', ...from(GARE, ANNE), clear: 14, build: sainteAnne, solids: [[58, 16, 14, 0, 0, 0.205]] },
  { id: 'victoire', name: 'Place de la Victoire', ...from(MATONGE, VIC), clear: 31, build: victoire, cull: 4200, solids: [[7, 7, 17, 2, 1]], lamps: () => VICT_LAMPS.map(warm), cars: VIC_BUS, crowd: crowdAt(VIC, [[-28, -3, 26, 110], [-52, 33, 20, 40], [-74, 10, 10, 26], [14, 8, 12, 30], [-14, -40, 14, 30]]), trees: [['mango', 34, 30, 0.8], ['shade', -52, -30, 0.8]] },
  { id: 'huilerie', name: 'Huilerie · Place de la Justice', lat: -4.32414, lon: 15.30606, clear: 30, keep: [[0, 0, 62], [-86, 24, 46]], build: huilerie, cull: 4200, solids: [[90, 48, 7, -88, 24, -0.3]], cars: ([[-28, 24, 0.22], [-25, 36, 0.22], [-21, 50, 0.22], [27, 24, -0.3], [23, 40, -0.3], [-36, -14, 0.6], [-44, -22, 1.1]] as [number, number, number][]).map(([x, z, h], i) => [i % 3 === 2 ? 'taxi' : 'minibus', x, z, h] as Parked), crowd: [[4, 0, 20, 30], [-30, 30, 14, 50], [30, 10, 12, 30], [-56, 20, 16, 50]] },
  { id: 'culturel', name: 'Centre culturel et artistique', ...from(CULTUREL), clear: 4, keep: [[139, 14, 90], [40, 20, 80], [-60, -30, 70], [-150, -40, 50]], build: culturel, lamps: () => CULT_LAMPS.map(warm), solids: [[150, 31, 16, 122.5, 50.8, -0.292], [84, 84, 26, ...HALL], [32, 78, 10, -17, -13, -0.3], [32, 78, 10, -72, -30, -0.3], [30, 78, 10, -106, -40, -0.3], [40, 32, 10, -160, -42, -0.3]] },
  { id: 'arena', name: 'Kinshasa Arena', lat: ARENA.lat, lon: ARENA.lon, clear: 96, keep: [[-50, -80, 80], [90, 70, 80]], build: arena, solids: [[122, 96, 21, ...BOWL], [40, 60, 5, 96, 84, -0.32]], beacons: [[44, 60, -26], [66, 50, 46], [6, 54, 40]] },
  { id: 'shekinah', name: 'Shekinah Tabernacle', ...from(SHEKINAH), clear: 74, keep: [[-110, 0, 90], [-170, 20, 60], [30, 0, 105]], build: shekinah, cars: SHEK_CARS, solids: [[112, 92, 12, 0, 0, 0.183], [76, 26, 9, 22, 92, 0.36], [54, 24, 9, 152, 56, 0.36], [50, 26, 8, 99, 76, 0.36], [24, 50, 9, -40, 114]], trees: [['shade', -160, 62, 1], ['shade', -140, 60, 0.9], ['mango', -120, 62, 1], ['shade', -100, 64, 0.9], ['palm', 84, -20, 1], ['palm', 84, 0, 0.9], ['shade', 60, -96, 1], ['mango', 30, -98, 1], ['shade', 0, -94, 0.9], ['mango', -40, -90, 1], ['bush', -30, -62, 1], ['bush', 0, -66, 1], ['bush', 44, -66, 1]] },
  { id: 'crown', name: 'Crown Tower', ...from(CROWN), clear: 24, build: crown, solids: [[44, 34, 50, 0, 4, 1.004]], beacons: [[0, 55, 4]] },
  { id: 'ndjiliville', name: '', ...from(NDJILI), clear: 0, build: ndjili, keep: [[60, -120, 190], [0, 0, 160]], cars: ND_CARS, lamps: () => ND_LAMPS.map(warm), solids: [[50, 50, 12, 51.5, 48.5]], crowd: [[34, -112, 10, 26], [66, -84, 8, 20]] },
];
export { containers as containerYard, residences };
