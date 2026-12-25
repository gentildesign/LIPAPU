import type { Geo, Kit, V3 } from '@/engine/Geo';
import { FOOTPRINTS, type Footprint } from './institutionsData';
import { annulus, disc, facets, figure, hipRoof, lamp, P, prism, TAU } from './kinshasa';
import { along, from, ground, grow, obox, pairs, seeded, type P2, type Parked } from './places';
import type { Ground, Site } from './sites';

/**
 * Official Kinshasa: palaces, ministries, courts, the central bank, hospitals, campuses and the outside of the barracks.
 * Positions and outlines come from OpenStreetMap. The Palais de la Nation, the mausoleum and the university follow
 * photographs; the other façades are plausible ones, listed as such in docs/kinshasa/README.md. Local axes: x east,
 * z north, y up.
 */

type Free = (x: number, z: number) => boolean;
const F = new Map(FOOTPRINTS.map((f) => [f.id, f]));
const inside = (p: P2[], x: number, z: number) => { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) { const [a, e] = p[i], [f, g] = p[j]; if (e > z !== g > z && x < ((f - a) * (z - e)) / (g - e) + a) c = !c; } return c; };
/** Same kit, drawn around another point. */
const moved = (k: Kit, x: number, y: number, z: number) => ({ to: (m: string) => k.to(m).at(x, y, z) }) as Kit;
/** Turned rectangle: length runs from +x towards +z by `a`. */
const rect = (x: number, z: number, L: number, W: number, a: number): P2[] => { const c = Math.cos(a), s = Math.sin(a); return ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as P2[]).map(([u, v]) => [x + (u * L * c - v * W * s) / 2, z + (u * L * s + v * W * c) / 2]); };
const edges = (p: P2[], f: (mx: number, mz: number, L: number, a: number, nx: number, nz: number) => void) => p.forEach((q, i) => { const b = p[(i + 1) % p.length], L = Math.hypot(b[0] - q[0], b[1] - q[1]); if (L > 0.3) f((q[0] + b[0]) / 2, (q[1] + b[1]) / 2, L, Math.atan2(b[1] - q[1], b[0] - q[0]), (b[1] - q[1]) / L, -(b[0] - q[0]) / L); });

// ------------------------------------------------------------------ shared pieces
/** National flag on a mast; `h` metres high. */
export function mast(k: Kit, x: number, z: number, h: number, y = 0, head = 0.7, cloth = 'flag') {
  const c = Math.cos(head), s = Math.sin(head), w = h * 0.24, g = k.to(cloth), n = 8, id: number[] = [];
  k.to('metal').cyl(x, y - 0.6, z, 0.09, h + 0.6, 8, 0.05);
  k.to('or').sphere(P(x, y + h + 0.1, z), 0.14, 6);
  const G = k.to(cloth);
  for (let i = 0; i <= n; i++) for (const v of [0, 1]) { const u = i / n, o = 0.16 * w * Math.sin(u * 5.6) * u; id.push(g.vert(P(x + c * u * w - s * o, y + h - 0.1 - (1 - v) * w * 0.66 - u * w * 0.09, z + s * u * w + c * o), P(-s, 0, c), u, v)); }
  for (let i = 0; i < n; i++) { G.tri(id[i * 2], id[i * 2 + 2], id[i * 2 + 3]); G.tri(id[i * 2], id[i * 2 + 3], id[i * 2 + 1]); }
}
/** Wall or railing around a closed ground, with a pillar every few metres; it opens where a street goes through. */
function enclosure(k: Kit, p: P2[], g: Ground, free: Free, o: { rail?: boolean; h?: number; closed?: boolean; wall?: string; cap?: string } = {}) {
  const h = o.h ?? 2.4, W = k.to(o.wall ?? 'creme'), C = k.to(o.cap ?? 'blanc');
  along(p, 4.2, o.closed ?? true, (x, z, ux, uz) => {
    if (!free(x, z)) return;
    const y = g(x, z), a = Math.atan2(uz, ux), px = x - ux * 2.1, pz = z - uz * 2.1;
    obox(C, px, y - 0.8, pz, 0.45, h + 1.05, 0.45, a, 31);
    if (o.rail) { obox(W, x, y - 0.8, z, 4.2, 1.4, 0.28, a, 31); const m = k.to('fer'); obox(m, x, y + h - 0.2, z, 4, 0.06, 0.06, a); for (let i = -4; i <= 4; i++) obox(m, x + ux * i * 0.46, y + 0.6, z + uz * i * 0.46, 0.05, h - 0.5, 0.05, a, 15); }
    else { obox(W, x, y - 0.8, z, 4.2, h + 0.8, 0.22, a, 31); obox(C, x, y + h, z, 4.2, 0.1, 0.34, a); }
  });
}
/** Gate with two pillars, a lintel and guard boxes; the road runs along `head` (0 = north). */
function gate(k: Kit, x: number, z: number, head: number, y: number, w = 9, stripe: [string, string, string] | null = ['parasolB', 'parasolJ', 'parasolR']) {
  const a = -head, c = Math.cos(a), s = Math.sin(a), at = (u: number, v: number): P2 => [x + u * c - v * s, z + u * s + v * c];
  for (const e of [-1, 1]) {
    const [px, pz] = at(e * (w / 2 + 0.9), 0), [bx, bz] = at(e * (w / 2 + 4), 1.2);
    obox(k.to('creme'), px, y - 0.8, pz, 1.6, 6.2, 1.6, a, 31);
    obox(k.to('creme'), bx, y - 0.8, bz, 3, 3.5, 3, a, 31); obox(k.to('blanc'), bx, y + 2.7, bz, 4, 0.25, 4, a);
    obox(k.to('sombre'), bx, y + 1, bz, 3.06, 1, 1.6, a, 15);
  }
  obox(k.to('blanc'), x, y + 5.4, z, w + 4.6, 1.3, 1.9, a);
  stripe?.forEach((m, i) => { for (const v of [-0.98, 0.98]) { const [qx, qz] = at(0, v); obox(k.to(m), qx, y + 5.55 + i * 0.33, qz, w + 4.6, 0.33, 0.06, a); } });
  // Lifting barrier
  const [q, r] = at(-w / 2 + 0.2, 2.6); k.to('fer').cyl(q, y - 0.2, r, 0.12, 1.2, 8);
  for (let i = 0; i < 8; i++) { const [u, v] = at(-w / 2 + 0.6 + i * (w / 8), 2.6); obox(k.to(i % 2 ? 'blanc' : 'rouge'), u, y + 0.95, v, w / 8, 0.11, 0.11, a); }
}
/** Water tower of the camps and campuses. */
function waterTower(k: Kit, x: number, z: number, y: number, h = 18) {
  for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU; k.to('beton').beam(P(x + Math.cos(a) * 3.6, y - 1, z + Math.sin(a) * 3.6), P(x + Math.cos(a) * 2.6, y + h, z + Math.sin(a) * 2.6), 0.5); }
  for (const q of [0.35, 0.68]) k.to('beton').lathe([[3.4 - q, y + h * q], [3.6 - q, y + h * q], [3.6 - q, y + h * q + 0.4], [3.4 - q, y + h * q + 0.4]], x, z, 12);
  k.to('betonClair').lathe([[0, y + h - 0.4], [3, y + h], [4.8, y + h + 1.4], [4.8, y + h + 4.6], [0, y + h + 5.6]], x, z, 24);
}
/** Clipped hedge along a line. */
const hedge = (k: Kit, p: P2[], w = 0.9, h = 0.8, y = 0, closed = false, mat = 'buis') => p.forEach((a, i) => { if (!closed && i === p.length - 1) return; const b = p[(i + 1) % p.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]); obox(k.to(mat), (a[0] + b[0]) / 2, y - 0.2, (a[1] + b[1]) / 2, L + w * 0.6, h + 0.2, w, Math.atan2(b[1] - a[1], b[0] - a[0]), 31); });
/** Five-pointed star lying (`up`) or standing in a plane that faces `head`. */
function star(g: Geo, x: number, y: number, z: number, r: number, head: number | null, t = 0.3) {
  const pt = (i: number, d: number): V3 => { const a = (i / 10) * TAU + Math.PI / 2, q = i % 2 ? r * 0.4 : r, u = Math.cos(a) * q, v = Math.sin(a) * q; return head === null ? P(x + u, y + d, z + v) : P(x + u * Math.cos(head) + d * Math.sin(head), y + v, z - u * Math.sin(head) + d * Math.cos(head)); };
  for (const e of head === null ? [1] : [-1, 1]) for (let i = 0; i < 10; i++) { const c: V3 = head === null ? P(x, y + t, z) : P(x + Math.sin(head) * t * e, y, z + Math.cos(head) * t * e); g.triFlat(pt(i, 0), pt((i + 1) % 10, 0), c, head === null ? P(0, 1, 0) : P(Math.sin(head) * e, 0.01, Math.cos(head) * e)); }
}

// ------------------------------------------------------------------ office buildings from their outline
interface Look {
  wall: string;
  trim?: string;
  /** Storey height. */
  fh?: number;
  /** Sun-breaking fins: material, spacing, depth. */
  fins?: [string, number, number];
  /** Thin slab over each storey. */
  ledges?: string;
  /** Tiled or sheet-metal hipped roof instead of a flat one. */
  tile?: string;
  /** Height of the porch in storeys, 0 for none, and the material of its columns. */
  porch?: number;
  cols?: string;
  masts?: number;
  base?: string;
  /** Set-back storey on the roof. */
  crown?: boolean;
}
/** Walls, sun breakers, cornice, roof equipment and entrance on a mapped outline. Returns the height of the roof. */
function office(k: Kit, f: Footprint, o: Look, low: number): number {
  const p = pairs(f.p), fh = o.fh ?? 3.4, H = 0.6 + f.n * fh, tm = o.trim ?? 'betonClair', seed = seeded(Math.abs(Math.round(f.x * 7 + f.z)) + 3);
  prism(k.to(o.base ?? 'pierreS'), k.to(o.base ?? 'pierreS'), grow(p, 0.22).flat(), low - 1, 0.6);
  prism(k.to(o.wall), null, f.p, 0.6, H);
  prism(k.to(tm), k.to(tm), grow(p, o.tile ? 0.9 : 0.6).flat(), H - 0.38, H);
  if (o.ledges) for (let i = 1; i < f.n; i++) edges(p, (x, z, L, a, nx, nz) => obox(k.to(o.ledges!), x + nx * 0.28, 0.6 + i * fh - 0.14, z + nz * 0.28, L + 0.5, 0.22, 0.62, a));
  if (o.fins) { const [m, step, dp] = o.fins; along(grow(p, dp / 2 - 0.04), step, true, (x, z, ux, uz) => obox(k.to(m), x, 0.6 + fh, z, 0.17, H - 0.6 - fh, dp, Math.atan2(uz, ux), 15)); }
  const [bw, bd, ba] = f.box;
  if (o.tile) hipRoof(k.to(o.tile), 0, 0, Math.max(bw, bd), Math.min(bw, bd), bw >= bd ? ba : ba + Math.PI / 2, H, Math.min(bw, bd) * 0.2, 1);
  else {
    prism(k.to('toit'), k.to('toit'), f.p, H - 0.1, H + 0.06);
    edges(p, (x, z, L, a, nx, nz) => obox(k.to(tm), x - nx * 0.12, H, z - nz * 0.12, L + 0.1, 0.95, 0.24, a));
    if (o.crown) { const c = grow(p, -3.4); prism(k.to(o.wall), k.to('toit'), c.flat(), H, H + 3.2); prism(k.to(tm), k.to('toit'), grow(c, 0.7).flat(), H + 3.2, H + 3.55); }
    // Air conditioners, water tanks and the lift house
    const xs = p.map((q) => q[0]), zs = p.map((q) => q[1]), top = o.crown ? H + 3.55 : H + 0.06, room = grow(p, o.crown ? -5.5 : -2.5);
    let put = 0;
    for (let t = 0; t < 60 && put < Math.min(12, 3 + (bw * bd) / 160); t++) {
      const x = Math.min(...xs) + seed() * (Math.max(...xs) - Math.min(...xs)), z = Math.min(...zs) + seed() * (Math.max(...zs) - Math.min(...zs));
      if (!inside(room, x, z)) continue;
      if (!put) { obox(k.to(tm), x, top, z, 5, 2.7, 3.6, ba); obox(k.to('sombre'), x, top + 2.7, z, 5.3, 0.16, 3.9, ba); }
      else if (put % 4 === 1) k.to('fer').cyl(x, top, z, 0.85, 1.8, 14, 0.85);
      else { obox(k.to('blancMat'), x, top + 0.15, z, 1.5, 1, 0.9, ba); obox(k.to('sombre'), x, top + 1.15, z, 0.9, 0.05, 0.7, ba); }
      put++;
    }
  }
  if (o.porch !== 0) porch(k, f, p, 0.6 + (o.porch ?? 1) * fh, tm, o.cols ?? tm, o.masts ?? 1);
  return H;
}
/** Steps, columns, canopy, glass doors and flag masts on the side that looks at the street. */
function porch(k: Kit, f: Footprint, p: P2[], h: number, trim: string, cols: string, masts: number) {
  const a = p[f.gate[0]], b = p[(f.gate[0] + 1) % p.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]), ux = (b[0] - a[0]) / L, uz = (b[1] - a[1]) / L, dir = Math.atan2(uz, ux);
  const W = Math.max(6, Math.min(L * 0.5, 15)), D = 4.4, at = (u: number, v: number): P2 => [(a[0] + b[0]) / 2 + ux * u + uz * v, (a[1] + b[1]) / 2 + uz * u - ux * v];
  const slab = (m: string, u: number, v: number, y: number, l: number, hh: number, w: number) => { const [x, z] = at(u, v); obox(k.to(m), x, y, z, l, hh, w, dir); };
  slab('paveClair', 0, 9, -0.35, Math.min(L, 40), 0.4, 18);
  for (let i = 0; i < 4; i++) slab('pierreS', 0, (D + 1.4 - i * 0.36) / 2, i * 0.15, W + 2.4 - i * 0.6, 0.15, D + 1.4 - i * 0.36);
  slab(trim, 0, D / 2, h, W + 1.6, 0.55, D + 1);
  const n = Math.max(2, Math.round(W / 3.4));
  for (let j = 0; j <= n; j++) { const [x, z] = at(-W / 2 + (j * W) / n, D - 0.2); k.to(cols).cyl(x, 0.55, z, h > 5 ? 0.36 : 0.26, h - 0.55, 12); }
  slab('verre', 0, 0.06, 0.6, W * 0.72, Math.min(h - 0.9, 3.2), 0.14);
  for (let i = 0; i < masts; i++) { const [x, z] = at((i % 2 ? 1 : -1) * (W / 2 + 3.2 + (i >> 1) * 2.4), D + 2.4); mast(k, x, z, 10.5, 0, 0.7 + i * 0.1); }
}

/** What each mapped outline becomes. */
const LOOK: Record<string, Look> = {
  primature: { wall: 'facAdmin', trim: 'blanc', tile: 'tuile', cols: 'blanc', masts: 2 },
  gouvernement: { wall: 'facMinistere', trim: 'betonClair', fins: ['blancMat', 3.2, 0.7], crown: true, porch: 2, masts: 3 },
  budget: { wall: 'facAdmin', trim: 'blanc', ledges: 'blanc' },
  finances: { wall: 'facBleu', trim: 'blanc', ledges: 'betonClair', masts: 2 },
  sante: { wall: 'facMinistere', trim: 'blanc', fins: ['betonClair', 3.2, 0.5], masts: 2 },
  sante2: { wall: 'facAdmin', trim: 'blanc' },
  agriculture: { wall: 'facGris', trim: 'betonClair', ledges: 'betonClair', masts: 2 },
  esu: { wall: 'facMinistere', trim: 'blanc', ledges: 'blanc', masts: 2 },
  etrangeres: { wall: 'facMinistere', trim: 'blanc', fins: ['betonClair', 3.2, 0.6], porch: 2, masts: 4, crown: false },
  pjustice: { wall: 'facMinistere', trim: 'betonClair', fins: ['betonClair', 3.2, 0.85], porch: 2, cols: 'pierre', masts: 4 },
  interieur: { wall: 'facAdmin', trim: 'blanc', ledges: 'blanc', masts: 2 },
  plan: { wall: 'facAdmin', trim: 'blanc', tile: 'tuile' },
  defense: { wall: 'facGris', trim: 'betonClair', ledges: 'betonClair', masts: 2 },
  constit: { wall: 'facMinistere', trim: 'betonClair', fins: ['blancMat', 3.2, 0.6], porch: 2, masts: 3 },
  csup: { wall: 'facAdmin', trim: 'blanc', porch: 2, cols: 'blanc', masts: 2 },
  assprov: { wall: 'facMinistere', trim: 'blanc', ledges: 'betonClair', porch: 2, masts: 3 },
  hotelville: { wall: 'facMinistere', trim: 'betonClair', fins: ['betonClair', 3.2, 0.7], porch: 2, masts: 4 },
  bcca: { wall: 'facVerre', trim: 'betonClair', fins: ['blancMat', 2.3, 0.9], porch: 2, masts: 0 },
  bccb: { wall: 'facMinistere', trim: 'betonClair', fins: ['blancMat', 1.6, 0.9], porch: 2, cols: 'pierre', masts: 4 },
  fleuve: { wall: 'facSocle', trim: 'blanc', fh: 4.15, porch: 1, masts: 3 },
  memling: { wall: 'facAdmin', trim: 'blanc', ledges: 'blanc', crown: true, masts: 2 },
  hilton: { wall: 'facBleu', trim: 'betonClair', crown: true, masts: 2 },
  snel: { wall: 'facGris', trim: 'betonClair', fins: ['betonClair', 2.8, 0.5], masts: 1 },
  regideso: { wall: 'facAdmin', trim: 'blanc', ledges: 'blanc' },
  isau: { wall: 'facMinistere', trim: 'betonClair', ledges: 'betonClair' },
  isc: { wall: 'facGris', trim: 'blanc', ledges: 'blanc' },
  inrb: { wall: 'facBleu', trim: 'blanc', ledges: 'blanc', masts: 1 },
  etatmajor: { wall: 'facCaserne', trim: 'blanc', fh: 3.2, ledges: 'blanc', porch: 2, masts: 3 },
  hgeneral: { wall: 'facAdmin', trim: 'blanc', tile: 'tuile' },
  ngaliema: { wall: 'facMinistere', trim: 'blanc', ledges: 'blanc', masts: 1 },
  cinquantenaire: { wall: 'facBleu', trim: 'blanc', ledges: 'blanc', crown: true, porch: 1, masts: 3 },
  commune: { wall: 'facAdmin', trim: 'blanc', tile: 'toleBleue', masts: 2 },
};

// ------------------------------------------------------------------ Palais de la Nation
/** Straight wing of the palace: base storey, tall bays between pilasters, projecting roof. */
function wing(k: Kit, p: P2[], H: number, step = 3.4) {
  prism(k.to('pierreS'), k.to('pierreS'), grow(p, 0.3).flat(), -2.5, 0.5);
  prism(k.to('facPalaisBas'), null, grow(p, -0.9).flat(), 0.5, 4.7);
  prism(k.to('blancMat'), k.to('blancMat'), p.flat(), 4.4, 4.9);
  if (H > 6) {
    prism(k.to('facPalais'), null, grow(p, -1.1).flat(), 4.9, H);
    along(grow(p, -0.35), step, true, (x, z, ux, uz) => obox(k.to('creme'), x, 4.9, z, 0.42, H - 4.9, 0.85, Math.atan2(uz, ux), 15));
  }
  along(grow(p, -0.4), step, true, (x, z, ux, uz) => obox(k.to('creme'), x, 0.5, z, 0.42, 3.9, 0.6, Math.atan2(uz, ux), 15));
  prism(k.to('creme'), k.to('creme'), grow(p, 0.75).flat(), H, H + 0.75);
  prism(k.to('toit'), k.to('toit'), grow(p, 0.1).flat(), H + 0.7, H + 0.86);
}
const NATION_LAMPS: V3[] = [];
/** White palace of 1956 with its domed rotunda on the river side, reflecting pool and clipped gardens. */
function nation(k: Kit, g: Ground, free: Free) {
  const H = 12, cx = -5, cz = -1.5, A = 0.12, c = Math.cos(A), s = Math.sin(A), G = (u: number, v: number): P2 => [cx + u * c - v * s, cz + u * s + v * c];
  wing(k, [[-71.2, -31], [66.1, -14.4], [63.4, 7.5], [-73.9, -9.2]], H);
  wing(k, [[-107.8, 21.9], [-106, 8.2], [-77.7, 11.9], [-74.3, -9.8], [-62.6, -8.4], [-65.8, 27.3]], 5.2);
  wing(k, [[63.8, 0.7], [105.8, 4.6], [103.8, 20.1], [64, 15.1]], 5.2);
  wing(k, [[-18.4, -23], [-17.2, -33.6], [14.7, -29.5], [13.6, -20]], H + 0.9, 3.9);
  // Rotunda: glass drum behind slender columns, flat ring, ribbed dome
  k.to('pierreS').cyl(cx, -2.5, cz, 18.4, 3, 64); k.to('facPalaisBas').lathe([[15.4, 0.5], [15.4, 4.6]], cx, cz, 48);
  k.to('blancMat').cyl(cx, 4.4, cz, 17.4, 0.5, 64); k.to('verreClair').lathe([[15.2, 4.9], [15.2, 13]], cx, cz, 48);
  for (let i = 0; i < 36; i++) { const a = (i / 36) * TAU; k.to('creme').box(cx + Math.cos(a) * 16.7, 0.5, cz + Math.sin(a) * 16.7, 0.62, 12.6, 0.46, -a, 15); }
  k.to('creme').cyl(cx, 13, cz, 18.2, 0.95, 64); k.to('creme').lathe([[15.4, 13.9], [15.4, 14.7], [14.9, 14.7]], cx, cz, 64);
  const D = (t: number): [number, number] => [15 * Math.cos(t), 14.5 + 5.6 * Math.sin(t)];
  k.to('coupole').lathe(Array.from({ length: 13 }, (_, i) => D((i / 12) * Math.PI / 2)), cx, cz, 64);
  for (let i = 0; i < 32; i++) { const a = (i / 32) * TAU; k.to('coupole').tube(Array.from({ length: 7 }, (_, j) => { const [r, y] = D((j / 6.6) * Math.PI / 2); return P(cx + Math.cos(a) * r, y + 0.04, cz + Math.sin(a) * r); }), 0.11, 5, false); }
  k.to('coupole').cyl(cx, 19.9, cz, 1.4, 0.7, 20); mast(k, cx, cz, 7, 20.4, 0.9);
  // Garden towards the river
  const quad = (m: string, u0: number, v0: number, u1: number, v1: number, y: number, uv = 0.4) => ground(k.to(m), [G(u0, v0), G(u1, v0), G(u1, v1), G(u0, v1)], y, uv);
  const lawn = (p: P2[]) => { const f = p.flat(); prism(k.to('pelouse'), null, f, -1.5, 0.04); ground(k.to('pelouse'), p, 0.045, 0.18); };
  quad('pelouse', -92, 24, 92, 112, 0.05, 0.18);
  quad('paveClair', -4, 17, 4, 40, 0.1); quad('paveClair', -26, 40, 26, 84, 0.1); quad('pelouse', -19, 44, 19, 80, 0.16, 0.18);
  quad('blanc', -13.4, 46.6, 13.4, 77.4, 0.42); quad('eau', -12.4, 47.6, 12.4, 76.4, 0.47);
  for (const v of [54, 62, 70]) { const [x, z] = G(0, v); k.to('tissu').cyl(x, 0.4, z, 0.16, 2.6, 6, 0.04); }
  quad('paveClair', -92, 84, 92, 87.5, 0.1); quad('paveClair', -92, 22, 92, 25, 0.1);
  for (const e of [-1, 1]) {
    // Triangular beds and lettering-like hedges on both sides of the pool
    quad('paveClair', e * 60 - 2, 25, e * 60 + 2, 84, 0.1);
    for (let i = 0; i < 4; i++) for (const w of [0, 1]) { const u = e * (32 + w * 34 + (i % 2) * 2), v = 34 + i * 12; hedge(k, [G(u, v), G(u + 16, v + 2), G(u + 3, v + 8)], 0.7, 0.55, 0, true, i % 2 ? 'parasolR' : 'buis'); }
    hedge(k, Array.from({ length: 9 }, (_, i) => G(e * (20 + i * 8.6), i % 2 ? 91 : 97)), 0.9, 0.8);
  }
  const [rx, rz] = G(0, 97);
  annulus(moved(k, rx, 0, rz).to('paveClair'), 9.5, 11.5, 0.12, 48, 0.4);
  for (const [r, m] of [[8.6, 'buis'], [5.4, 'parasolR'], [3, 'parasolJ']] as const) for (let i = 0; i < 28; i++) { const a = (i / 28) * TAU; k.to(m).sphere(P(rx + Math.cos(a) * r, 0.35, rz + Math.sin(a) * r), r * 0.115, 6, 0.8); }
  // Forecourt on the town side, flags, lamps, railings and gate
  quad('paveClair', -30, -62, 30, -33, 0.08); lawn([[-176, -92], [-91, -97], [-47, -97], [-66, -52], [-76, -34], [-108, 4], [-150, 20], [-184, -20]]); lawn([[-88, -36], [-40, -97], [-10, -96], [-8, -62], [-30, -61], [-30, -36]]); lawn([[2, -96], [27, -93], [108, -88], [126, -70], [118, -30], [72, -16], [30, -34], [30, -58], [4, -60]]);
  lawn([[92, 22], [128, 0], [150, 30], [132, 96], [92, 112]]); lawn([[-92, 26], [-112, 26], [-150, 24], [-156, 70], [-120, 104], [-102, 100]]);
  NATION_LAMPS.length = 0;
  for (let i = 0; i < 5; i++) for (const e of [-1, 1]) { const [x, z] = G(e * 24, -38 - i * 5.4); mast(k, x, z, 12, 0, 0.7); }
  for (const [u, v] of [[-34, -50], [34, -50], [-62, -40], [62, -30], [-30, 34], [30, 34], [-30, 88], [30, 88]]) { const [x, z] = G(u, v); NATION_LAMPS.push(lamp(k, x, z, Math.atan2(cx - x, cz - z), 0, 7)); }
  const south: P2[] = [[-178, -96], [-90, -101], [-14, -100], [28, -97], [112, -92], [134, -72]];
  enclosure(k, south, g, free, { rail: true, h: 3, closed: false });
}

// ------------------------------------------------------------------ mausoleum of Laurent-Désiré Kabila
const MAUS_LAMPS: V3[] = [];
/** Open pavilion under a flared roof with four horns, a gold star and four hands, on its red-brick esplanade. */
function mausoleum(k: Kit, g: Ground, free: Free) {
  const x = 2, z = 17, base = 1.7, by = 'betonBrut', R = (r: number, a: number, y: number): V3 => P(x + Math.cos(a) * r, y, z + Math.sin(a) * r);
  ground(k.to('briqueSol'), [[-84, -58], [74, -40], [70, 34], [-78, 22]], 0.06, 0.5); ground(k.to('esplanade'), [[-34, -38], [38, -30], [35, 44], [-37, 38]], 0.12, 0.5);
  annulus(moved(k, x, 0, z - 30).to('briqueSol'), 8.4, 9.4, 0.16, 48, 0.5); star(k.to('briqueSol'), x, 0.17, z - 30, 7.4, null, 0);
  facets(moved(k, x, 0, z).to('pierreS'), [[19, -0.6], [19, base], [18.4, base], [18.4, base + 0.4], [17.6, base + 0.4], [17.6, base], [0, base]], 8, Math.PI / 8);
  for (const e of [-1, 1]) for (let i = 0; i < 6; i++) obox(k.to('granit'), x, i * 0.28, z + e * (20.6 - i * 0.45), 15, 0.28, 3.4, 0);
  // Tomb
  obox(k.to('granit'), x, base, z, 5.4, 0.5, 3.8, 0); obox(k.to('granit'), x, base + 0.5, z, 3.4, 1.2, 1.5, 0); obox(k.to('or'), x, base + 1.7, z, 1.6, 0.05, 0.5, 0);
  for (let i = 0; i < 12; i++) { const a = (i / 12) * TAU + 0.13, q = R(8.2, a, 0); k.to('sombre').cyl(q[0], base, q[2], 0.27, 4.2, 10); }
  // Roof: a flared cone closing on a neck
  const prof: [number, number][] = [[11.6, 5.5], [11.6, 6.2], [9.6, 7], [7.6, 8.2], [6, 9.8], [5, 11.6], [4.4, 13]];
  k.to('ocreBrun').lathe([[11.75, 5.2], [11.75, 6.1]], x, z, 48); k.to(by).lathe(prof, x, z, 48); k.to('sombre').lathe([[11.5, 5.4], [0, 6.6]], x, z, 32);
  for (let i = 0; i < 48; i++) { const a = (i / 48) * TAU; k.to('ocreBrun').box(R(11.85, a, 0)[0], 5.25, R(11.85, a, 0)[2], 0.12, 0.8, 0.5, -a); }
  for (const [r, y] of [[9.75, 7.05], [7.75, 8.2], [6.15, 9.8]] as const) k.to('betonClair').lathe([[r, y - 0.09], [r + 0.13, y], [r, y + 0.14]], x, z, 48);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU + Math.PI / 4;
    k.to(by).tube([R(11.4, a, 6), R(8.4, a, 8.2), R(5.6, a, 11.6), R(4.5, a, 14.6), R(5.4, a, 17.4), R(7.4, a, 19.6)], [0.75, 0.95, 1, 0.9, 0.62, 0.16], 10);
    // Hand rising from the terrace to carry the eaves
    const w = k.to('bronzeClair'), T = (r: number, d: number, y: number) => R(r, a + d, y);
    w.tube([T(18, 0, base), T(16, 0, 3.1), T(14.4, 0, 3.9)], [0.75, 0.7, 0.85], 10); w.sphere(T(13.9, 0, 4.2), 1.05, 10, 0.75);
    for (let q = -1.5; q <= 1.5; q++) w.tube([T(13.4, q * 0.045, 4.4), T(12.3, q * 0.062, 5.1), T(11.5, q * 0.066, 5.9)], [0.27, 0.24, 0.15], 7);
  }
  k.to('metal').cyl(x, 13, z, 0.14, 6.2, 8); k.to('metal').box(x, 17.4, z, 2, 0.24, 0.24); k.to('or').sphere(P(x, 19.3, z), 0.3, 8);
  for (const e of [-1, 1]) star(k.to('or'), x, 11.4, z + e * 5.7, 2.2, e < 0 ? Math.PI : 0, 0.4);
  // Statue by the boulevard, right arm raised
  const sx = -2, sz = -48; obox(k.to('paveClair'), sx, -0.3, sz, 12, 0.6, 12, 0); obox(k.to('granit'), sx, 0.3, sz, 6.4, 0.7, 6.4, 0); obox(k.to('granit'), sx, 1, sz, 4.2, 3.4, 4.2, 0);
  figure(k.to('bronze'), sx, 4.4, sz, Math.PI, 7, 'stand');
  MAUS_LAMPS.length = 0;
  for (const e of [-1, 1]) for (let i = 0; i < 4; i++) mast(k, x + e * (24 + (i % 2) * 5), z - 6 - i * 7, 15, 0, 0.7 + i * 0.1);
  for (const [u, v] of [[-52, -36], [54, -26], [-50, 12], [52, 22], [-24, -44], [24, -40]]) {
    k.to('metal').cyl(u, -0.3, v, 0.15, 13, 8, 0.09);
    for (let i = 0; i < 5; i++) { const a = (i / 5) * TAU; k.to('metal').tube([P(u, 12.4, v), P(u + Math.cos(a) * 1.4, 13.4, v + Math.sin(a) * 1.4)], 0.05, 5, false); k.to('lampe').box(u + Math.cos(a) * 1.5, 13.35, v + Math.sin(a) * 1.5, 0.5, 0.1, 0.3, -a); }
    MAUS_LAMPS.push(P(u, 13.2, v));
  }
  enclosure(k, [[-89, -20], [-77, -36], [-66, -41], [-60, -66], [76, -49], [76, -23], [85, -14], [83, 57], [78, 64], [23, 64], [14, 50], [-25, 45], [-85, 47], [-93, 35]], g, free, { rail: true, h: 1.5 });
}

// ------------------------------------------------------------------ Zando central market
const HALLS: [number, number, number, number, number, number][] = [[-1977.98, 3791.7, 47.6, 45.5, 2.64, 3], [-2025.1, 3817.3, 45.8, 44.6, 1.06, 3], [-1972.3, 3848.7, 44.9, 44.4, 2.64, 3], [-1865.6, 3849.5, 45.6, 43.6, 1.07, 2], [-1926.8, 3823.3, 45, 44.6, 1.06, 2], [-1884, 3799.3, 43.7, 32, 1.06, 2], [-1913, 3879, 40, 28, 2.63, 2], [-2014.2, 3872, 34, 27, 2.59, 2], [-1848.8, 3893, 28, 25, 1.09, 2]];
const ZANDO: P2 = [-1941, 3838];
/** Rebuilt market: open concrete frames behind pierced terracotta walls, under mushroom-shaped slabs. */
function zando(k: Kit) {
  ground(k.to('esplanade'), [[-152, 46], [-107, -120], [156, -46], [103, 120]], 0.05, 0.33);
  for (const [X, Z, L, W, a, n] of HALLS) {
    const x = X - ZANDO[0], z = Z - ZANDO[1], c = Math.cos(a), s = Math.sin(a), at = (u: number, v: number): P2 => [x + u * c - v * s, z + u * s + v * c], fh = 4.6;
    for (let i = 0; i <= n; i++) obox(k.to('betonBrut'), x, i * fh - (i ? 0.45 : 1.5), z, L, i ? 0.45 : 1.65, W, a);
    for (let i = 0; i < n; i++) {
      // Pierced brick between the slabs, open at the corners and at street level in the middle of each side
      for (const [u, v, l, t] of [[0, W / 2 - 0.5, L, 0], [0, -W / 2 + 0.5, L, 0], [L / 2 - 0.5, 0, W, 1], [-L / 2 + 0.5, 0, W, 1]] as const) {
        const parts = i ? [[0, l * 0.8]] : [[-l * 0.27, l * 0.26], [l * 0.27, l * 0.26]];
        for (const [o, len] of parts) { const [px, pz] = t ? at(u, o) : at(o, v), y = i * fh + (i ? 0 : 0.15), wh = fh - 0.45 - (i ? 0 : 0.15), g = k.to('facAjour'), d = t ? a + Math.PI / 2 : a, dx = Math.cos(d), dz = Math.sin(d); for (const e of [-1, 1]) { const nx = -dz * e, nz = dx * e; g.quad(P(px - (dx * len) / 2 + nx * 0.13, y, pz - (dz * len) / 2 + nz * 0.13), P(px + (dx * len) / 2 + nx * 0.13, y, pz + (dz * len) / 2 + nz * 0.13), P(px + (dx * len) / 2 + nx * 0.13, y + wh, pz + (dz * len) / 2 + nz * 0.13), P(px - (dx * len) / 2 + nx * 0.13, y + wh, pz - (dz * len) / 2 + nz * 0.13), P(nx, 0, nz), [0, 0, len, wh]); } obox(k.to('argile'), px, y + wh - 0.02, pz, len, 0.06, 0.3, d); }
      }
      if (i) for (const [u, v, l, t] of [[0, W / 2 - 0.15, L, 0], [0, -W / 2 + 0.15, L, 0], [L / 2 - 0.15, 0, W, 1], [-L / 2 + 0.15, 0, W, 1]] as const) { const [px, pz] = at(u, v); obox(k.to('argile'), px, i * fh, pz, l, 0.9, 0.24, t ? a + Math.PI / 2 : a); }
    }
    // Mushroom slabs at two heights, so that the hot air gets out between them
    const nu = Math.max(2, Math.round(L / 15)), nv = Math.max(2, Math.round(W / 15)), H = n * fh;
    for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
      const [px, pz] = at(-L / 2 + ((i + 0.5) * L) / nu, -W / 2 + ((j + 0.5) * W) / nv), h = H + ((i + j) % 2 ? 4.2 : 5.5), q = L / nu / 2 + ((i + j) % 2 ? 0.3 : 0.9), r = W / nv / 2 + ((i + j) % 2 ? 0.3 : 0.9);
      const ring = (e: number, f: number, y: number) => ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as P2[]).map(([m, o]) => { const [ax, az] = [m * e, o * f]; return P(px + ax * c - az * s, y, pz + ax * s + az * c); });
      const g = k.to('champignon');
      for (let y = 0; y < n; y++) obox(g, px, y * fh, pz, 0.8, fh, 0.8, a, 15);
      g.loft([ring(0.4, 0.4, H), ring(0.45, 0.45, h - 2), ring(1.6, 1.6, h - 1), ring(q, r, h - 0.28), ring(q, r, h)], { closed: true, capEnd: true, flat: true });
    }
    for (let i = 0; i < 18; i++) { const u = ((i % 6) - 2.5) * (L / 7), v = ((i / 6) | 0) * (W / 3.6) - W / 3.6, [px, pz] = at(u + 2, v + 2); obox(k.to(['parasolR', 'parasolB', 'parasolJ', 'parasolV', 'plastO', 'bois'][(i * 5) % 6]), px, n > 2 ? fh : 0.15, pz, 2.4, 1.1, 1.6, a + i); }
  }
  // Gentle ramps between the halls
  for (const [X, Z, a, l] of [[-1999, 3833, 1.06, 26], [-1947, 3836, 2.64, 24], [-1896, 3826, 1.06, 24]]) { const x = X - ZANDO[0], z = Z - ZANDO[1], c = Math.cos(a), s = Math.sin(a); for (const e of [-1, 1]) k.to('betonBrut').slab(P(x - (c * l) / 2 - s * e * 1.7, e < 0 ? 0 : 9.1, z - (s * l) / 2 + c * e * 1.7), P(x + (c * l) / 2 - s * e * 1.7, 4.6, z + (s * l) / 2 + c * e * 1.7), 3.1, 0.35); }
}

// ------------------------------------------------------------------ city of the African Union, amphitheatre
const OUA: P2 = [-9553, 1512];
/** Gate, ring of flags, pool and avenue of the villas; the villas themselves are the mapped houses. */
function oua(k: Kit, g: Ground, free: Free) {
  const [cx, cz] = [6, 108], y = g(cx, cz), q = moved(k, cx, y, cz);
  q.to('pelouse').poly(disc(20, 0.25), P(0, 1, 0), 0.18); annulus(q.to('paveClair'), 20, 22, 0.27, 64, 0.4);
  q.to('blanc').cyl(0, -0.4, 0, 9, 1.1, 48); q.to('eau').poly(disc(8.5, 0.74), P(0, 1, 0), 0.2);
  q.to('tissu').cyl(0, 0.6, 0, 0.35, 5.2, 8, 0.08); for (let i = 0; i < 10; i++) { const a = (i / 10) * TAU; q.to('tissu').tube([P(Math.cos(a) * 5, 0.7, Math.sin(a) * 5), P(Math.cos(a) * 3.4, 3.4, Math.sin(a) * 3.4), P(Math.cos(a) * 1.4, 0.8, Math.sin(a) * 1.4)], 0.07, 5, false); }
  const C = ['flag', 'parasolV', 'parasolR', 'parasolJ', 'parasolB', 'plastO', 'tissu'];
  for (let i = 0; i < 26; i++) { const a = (i / 26) * TAU; mast(q as Kit, Math.cos(a) * 16.5, Math.sin(a) * 16.5, 9.5, 0.2, 0.7 + 0.1 * Math.sin(i), C[(i * 3) % C.length]); }
  gate(k, 121, 112, 0.95, g(121, 112), 9);
  enclosure(k, pairs([-233, -91, -145, -274, 95, -159, 80, -125, 207, -60, 128, 110, 112, 104, 98, 109, -17, 186, -168, 110, -156, 90]), g, free, { h: 2.8 });
}
/** Open-air theatre of Mont Ngaliema: stone tiers around a stage, facing the river. */
function verdure(k: Kit, g: Ground) {
  const n = 12, a0 = Math.PI * 1.04, a1 = Math.PI * 1.96;
  for (let i = 0; i < n; i++) {
    const r0 = 9 + i * 1.55, r1 = r0 + 1.55, y = 0.45 * (i + 1), m = 40, st = k.to(i % 2 ? 'pierre' : 'pierreS');
    for (let j = 0; j < m; j++) { const t0 = a0 + ((a1 - a0) * j) / m, t1 = a0 + ((a1 - a0) * (j + 1)) / m, at = (r: number, t: number, h: number) => P(r * Math.cos(t), h, r * Math.sin(t)), tm = (t0 + t1) / 2; if (j % 13 === 6) continue; st.quad(at(r0, t0, y), at(r0, t1, y), at(r1, t1, y), at(r1, t0, y), P(0, 1, 0), [0, 0, 1, 1]); st.quad(at(r0, t0, y - 0.45), at(r0, t1, y - 0.45), at(r0, t1, y), at(r0, t0, y), P(-Math.cos(tm), 0, -Math.sin(tm))); if (i === n - 1) st.quad(at(r1, t0, -2), at(r1, t1, -2), at(r1, t1, y + 0.9), at(r1, t0, y + 0.9), P(Math.cos(tm), 0, Math.sin(tm))); }
  }
  k.to('paveClair').poly(disc(9, 0.08, 40), P(0, 1, 0), 0.4); obox(k.to('dallage'), 0, -1, 11, 22, 1.9, 10, 0); obox(k.to('creme'), 0, -1, 16.5, 24, 7.5, 1, 0);
  for (const e of [-1, 1]) obox(k.to('creme'), e * 12.5, -1, 13.5, 1, 6.5, 6, 0.5 * e);
  k.to('blanc').slab(P(0, 7.6, 17), P(0, 6.2, 6.5), 25, 0.3); void g;
}

// ------------------------------------------------------------------ museum, tower hotel, university
/** National museum: stone volumes with pierced screens around planted courts. */
function musee(k: Kit, f: Footprint) {
  const p = pairs(f.p); prism(k.to('pierreS'), k.to('pierreS'), grow(p, 0.4).flat(), -2, 0.5); prism(k.to('facClaustra'), null, f.p, 0.5, 8.6);
  prism(k.to('ocreBrun'), k.to('ocreBrun'), grow(p, 1.1).flat(), 8.6, 9.5); prism(k.to('toit'), k.to('toit'), grow(p, 0.6).flat(), 9.4, 9.56);
  const a = f.box[2]; for (const [u, v, L, W, h] of [[-20, 0, 26, 22, 3.6], [16, 3, 30, 24, 4.8]]) { const x = u * Math.cos(a) - v * Math.sin(a), z = u * Math.sin(a) + v * Math.cos(a); obox(k.to('pierre'), x, 9.5, z, L, h, W, a); obox(k.to('verreClair'), x, 9.5 + h, z, L * 0.7, 0.5, W * 0.5, a); }
  porch(k, f, p, 7.4, 'ocreBrun', 'pierre', 3);
}
/** Twenty-two storeys over the river on a two-storey podium. */
function fleuve(k: Kit, f: Footprint) {
  office(k, f, LOOK.fleuve, -1); const [w, d, a0] = f.box, a = d > w ? a0 + Math.PI / 2 : a0, L = 56, W = 19, H = 9, n = 20, c = Math.cos(a), s = Math.sin(a), g = k.to('facBleu');
  prism(g, k.to('toit'), rect(0, 0, L, W, a).flat(), H, H + n * 3.4);
  for (let i = 0; i <= n; i++) obox(k.to('blanc'), 0, H + i * 3.4 - 0.16, 0, L + 1.4, 0.32, W + 2.2, a);
  for (const e of [-1, 1]) { obox(k.to('blanc'), (e * L * c) / 2, H, (e * L * s) / 2, 2.4, n * 3.4 + 4, W + 2.4, a); }
  obox(k.to('blanc'), 0, H + n * 3.4, 0, 22, 5, 12, a); mast(k, 3 * c, 3 * s, 8, H + n * 3.4 + 5);
}
/** Main building of the university: marble porch between two wings with pilasters and pierced screens. */
function rectorat(k: Kit) {
  const a = 0.06, c = Math.cos(a), s = Math.sin(a), at = (u: number, v: number): P2 => [u * c - v * s, u * s + v * c];
  for (const e of [-1, 1]) {
    const [x, z] = at(e * 24, 0), p = rect(x, z, 30, 17, a); prism(k.to('pierreS'), k.to('pierreS'), grow(p, 0.5).flat(), -2, 1); prism(k.to('facClaustra'), null, grow(p, -0.7).flat(), 1, 9);
    along(p, 2.9, true, (px, pz, ux, uz) => obox(k.to('blancMat'), px, 1, pz, 0.4, 8, 0.8, Math.atan2(uz, ux), 15)); prism(k.to('blancMat'), k.to('toit'), grow(p, 1.2).flat(), 9, 9.7);
    const [mx, mz] = at(e * 38, 0); obox(k.to('marbreRose'), mx, 0, mz, 2.2, 9, 17.6, a);
  }
  obox(k.to('marbreRose'), 0, -2, 0, 18, 14, 19, a); obox(k.to('facPalais'), 0, 12, 0, 21, 3.4, 15, a, 15);
  // Roof turned up at both ends
  const g = k.to('blancMat'); for (const [m, y0, y1] of [[g, 15.4, 0], [k.to('toit'), 15.9, 1]] as const) for (let i = 0; i < 10; i++) { const u0 = -14 + i * 2.8, u1 = u0 + 2.8, h = (u: number) => y0 + (u / 14) ** 2 * 1.3, q = (u: number, v: number, o: number) => { const [x, z] = at(u, v); return P(x, h(u) + o, z); }; m.quad(q(u0, -9.5, 0), q(u1, -9.5, 0), q(u1, 9.5, 0), q(u0, 9.5, 0), P(0, y1 ? 1 : -1, 0), [0, 0, 1, 1]); if (!y1) for (const v of [-9.5, 9.5]) m.quad(q(u0, v, 0), q(u1, v, 0), q(u1, v, 0.5), q(u0, v, 0.5), P(0, 0, v)); }
  const [px, pz] = at(0, -9.7); obox(k.to('sombre'), px, 1, pz, 11, 10.5, 0.4, a); for (let i = 0; i < 4; i++) { const [x, z] = at(-4.5 + i * 3, -10.4); obox(k.to('blancMat'), x, 0.8, z, 0.6, 10.7, 1.2, a); }
  for (let i = 0; i < 6; i++) { const [x, z] = at(0, -12 - i * 0.5); obox(k.to('marbreRose'), x, -0.6, z, 16 + i, 1.5 - i * 0.24, 4, a); }
  const [sx, sz] = at(-8, -28); obox(k.to('granit'), sx, -0.4, sz, 3, 1.2, 3, a); figure(k.to('blanc'), sx, 0.8, sz, Math.PI, 3.4, 'kneel');
  mast(k, ...at(-6, -20), 13); mast(k, ...at(6, -20), 13);
  ground(k.to('paveClair'), rect(...at(0, -24), 46, 20, a), 0.06, 0.4);
}

// ------------------------------------------------------------------ camps, seen from outside and from above
interface Camp {
  c: P2;
  gate: [number, number, number];
  /** Parade ground: centre, size, turn. */
  parade: [number, number, number, number, number];
  tower: P2;
  wall?: P2[];
}
/** Parade ground with its flag and stand, water tower, entrance and enclosure. Generic shapes: no real arrangement. */
function camp(o: Camp) {
  return (k: Kit, g: Ground, free: Free) => {
    const [px, pz, L, W, a] = o.parade.map((v, i) => (i < 2 ? v - o.c[i] : v)), y = g(px, pz), c = Math.cos(a), s = Math.sin(a), q = moved(k, px, y, pz), at = (u: number, v: number): P2 => [u * c - v * s, u * s + v * c];
    const n = 8; for (let i = 0; i < n; i++) for (let j = 0; j < 5; j++) { const cn = ([[0, 0], [1, 0], [1, 1], [0, 1]] as P2[]).map(([e, f]) => at(-L / 2 + ((i + e) * L) / n, -W / 2 + ((j + f) * W) / 5)); k.to('terreBattue').at(0, 0, 0).quad(...(cn.map(([x, z]) => P(px + x, Math.max(g(px + x, pz + z), 0 + g(px + x, pz + z)) + 0.12, pz + z)) as [V3, V3, V3, V3]), P(0, 1, 0), [0, 0, L / n / 4, W / 5 / 4]); }
    q.to('blanc').cyl(0, -0.6, 0, 3, 1, 24); q.to('blanc').cyl(0, 0.4, 0, 2, 0.4, 24); mast(q as Kit, 0, 0, 16, 0.8);
    // Covered stand on the long side
    const [tx, tz] = at(0, -W / 2 - 4); obox(q.to('creme'), tx, -1, tz, 26, 2, 7, a); for (let i = 0; i < 4; i++) { const [ux, uz] = at(0, -W / 2 - 2.6 - i * 1.3); obox(q.to('beton'), ux, 1, uz, 25, 0.35 * (i + 1), 1.3, a); }
    for (const e of [-12, -4, 4, 12]) for (const v of [-0.8, -7.4]) { const [ux, uz] = at(e, -W / 2 + v); q.to('metal').cyl(ux, 0, uz, 0.12, 6, 8); } obox(q.to('toleVerte'), tx, 6, tz, 28, 0.2, 9, a);
    waterTower(k, o.tower[0] - o.c[0], o.tower[1] - o.c[1], g(o.tower[0] - o.c[0], o.tower[1] - o.c[1]));
    const gx = o.gate[0] - o.c[0], gz = o.gate[1] - o.c[1]; gate(k, gx, gz, o.gate[2], g(gx, gz), 9);
    if (o.wall) enclosure(k, o.wall.map(([x, z]) => [x - o.c[0], z - o.c[1]]), g, free, { h: 2.6, closed: false, wall: 'jauneOcre' });
  };
}
const CAMPS: (Camp & { id: string; name: string })[] = [
  { id: 'kokolo', name: 'Camp Kokolo', c: [-4719, 912], gate: [-4560, 962, -1.2], parade: [-4330, 520, 120, 66, 0.36], tower: [-4395, 640] },
  { id: 'tshatshi', name: 'Camp Colonel Tshatshi', c: [-10381, 1097], gate: [-9755, 895, 1.35], parade: [-10640, 720, 130, 70, 0.1], tower: [-10560, 560] },
  { id: 'ckabila', name: 'Camp Kabila (Lemba)', c: [903, -4684], gate: [640, -4880, 1.0], parade: [735, -4985, 84, 46, 1.03], tower: [700, -5085] },
  { id: 'ceta', name: 'Camp Ceta', c: [13638, -5705], gate: [13600, -5600, 0], parade: [13660, -5760, 100, 54, 0.3], tower: [13730, -5690] },
];

// ------------------------------------------------------------------ sites
const NAMES: Record<string, string> = {
  primature: 'Primature', gouvernement: 'Hôtel du Gouvernement', budget: 'Ministère du Budget', finances: 'Ministère des Finances', sante: 'Ministère de la Santé publique', agriculture: 'Ministère de l’Agriculture', esu: 'Ministère de l’Enseignement supérieur',
  etrangeres: 'Ministère des Affaires étrangères', pjustice: 'Palais de Justice', interieur: 'Ministère de l’Intérieur', plan: 'Ministère du Plan', defense: 'Ministère de la Défense', constit: 'Cour constitutionnelle', csup: 'Cour suprême de justice', assprov: 'Assemblée provinciale', hotelville: 'Hôtel de ville de Kinshasa',
  bcca: '', bccb: 'Banque Centrale du Congo', memling: 'Hôtel Memling', hilton: 'Hilton Kinshasa', snel: 'SNEL', regideso: '', isau: 'ISAU · Architecture et urbanisme', isc: 'ISC · Institut supérieur de commerce', inrb: 'INRB', etatmajor: 'État-major général', hgeneral: 'Hôpital général de Kinshasa', ngaliema: 'Clinique Ngaliema', cinquantenaire: 'Hôpital du Cinquantenaire', commune: 'Maison communale', sante2: '',
};
const warm = (p: V3): [number, number, number, number, number, number, number] => [p[0], p[1], p[2], 1.3, 0.9, 0.55, 1.1];
const at = (x: number, z: number) => from({ lat: -4.345, lon: 15.33 }, [x, z]);
const KIND = ['suv', 'sedan', 'suv', 'sedan', 'taxi', 'suv', 'minibus'] as const;
const parked = (f: Footprint): Parked[] => f.cars.map(([x, z, h], i) => [KIND[(i * 5 + Math.abs(Math.round(f.x))) % KIND.length], x, z, h]);
const solid = (f: Footprint, h: number): NonNullable<Site['solids']> => [[f.box[0], f.box[1], h, 0, 0, -f.box[2]]];
const height = (f: Footprint) => 1.6 + f.n * (LOOK[f.id]?.fh ?? 3.4);
/** One mesh per material for a whole neighbourhood, instead of one per building. */
function quarter(id: string, ids: string[]): Site {
  const L = ids.map((i) => F.get(i)!), cx = L.reduce((s, f) => s + f.x, 0) / L.length, cz = L.reduce((s, f) => s + f.z, 0) / L.length;
  return { id, name: '', ...at(cx, cz), clear: 0, cull: 7500, build: (k, g) => { for (const f of L) { const x = f.x - cx, z = f.z - cz, y = g(x, z); office(moved(k, x, y, z), f, LOOK[f.id], Math.min(0, ...pairs(f.p).map(([u, v]) => g(x + u, z + v) - y))); } } };
}
const plain = (id: string): Site => { const f = F.get(id)!; return { id: 'i_' + id, name: NAMES[id] ?? '', ...at(f.x, f.z), clear: 0, build: () => undefined, solids: solid(f, height(f)), cars: parked(f) }; };
const QUARTERS: [string, string[]][] = [
  ['q_royal', ['budget', 'gouvernement', 'constit', 'defense', 'finances', 'sante', 'agriculture', 'snel', 'regideso', 'plan']],
  ['q_nation', ['primature', 'etrangeres', 'pjustice', 'bcca', 'bccb', 'esu', 'csup', 'sante2']],
  ['q_centre', ['assprov', 'hotelville', 'memling', 'hilton', 'inrb', 'hgeneral']],
  ['q_isc', ['isc', 'isau']], ['q_kasa', ['interieur', 'cinquantenaire']], ['q_ngal', ['ngaliema']], ['q_em', ['etatmajor']], ['q_comm', ['commune']],
];
const one = (id: string, name: string, x: number, z: number, o: Partial<Site> & Pick<Site, 'build'>): Site => ({ id, name, ...at(x, z), clear: 0, ...o });
const fp = (id: string) => F.get(id)!;
const N = fp('nation'), palms = (n: number, f: (i: number) => [number, number]): NonNullable<Site['trees']> => Array.from({ length: n }, (_, i) => ['palm', ...f(i), 0.85 + ((i * 7) % 5) * 0.06]);

export const INSTITUTION_SITES: Site[] = [
  one('nation', 'Palais de la Nation', N.x, N.z, { flat: 120, build: nation, cull: 7500, solids: [[138, 23, 14, -4, -12, -0.12], [36, 36, 19, -5, -1.5], [44, 26, 7, -86, 10, -0.12], [42, 16, 7, 85, 10, -0.09]], lamps: () => NATION_LAMPS.map(warm), keep: [[-80, 40, 90], [80, 40, 90], [0, 80, 90], [-90, -60, 80], [90, -60, 70]], trees: [...palms(12, (i) => [(i % 2 ? 1 : -1) * 38 - 2, -38 - (i >> 1) * 9]), ['shade', -128, -40, 1.1], ['mango', -140, 20, 1.1], ['shade', 128, -36, 1.1], ['shade', 132, 40, 1.1], ['mango', -120, 70, 1.1], ['mango', 118, 84, 1.1], ['shade', -60, 124, 1], ['shade', 60, 126, 1], ['mango', 0, 132, 1]] }),
  one('mausolee', 'Mausolée de Laurent-Désiré Kabila', -5515, 4543, { flat: 78, build: mausoleum, cull: 6000, solids: [[23, 23, 17, 2, 17], [4.5, 4.5, 11, -2, -48]], keep: [[0, 0, 80]], lamps: () => MAUS_LAMPS.map(warm), crowd: [[0, -20, 26, 30], [-4, -50, 12, 12]], trees: [['shade', -62, 36, 1], ['mango', -48, 40, 0.9], ['shade', 60, 50, 1], ['palm', 44, 48, 1], ['palm', 72, 10, 1], ['palm', -74, 4, 1], ['palm', -70, -14, 0.9], ['bush', -30, 34, 1], ['bush', 34, 42, 1], ['shade', 74, 34, 0.9]] }),
  one('zando', 'Marché central · Zando', ...ZANDO, { build: zando, cull: 6000, solids: HALLS.map(([x, z, L, W, a, n]) => [L, W, n * 4.6 + 5.5, x - ZANDO[0], z - ZANDO[1], -a]), crowd: [[-60, 20, 40, 90], [60, -40, 40, 80], [0, 60, 40, 80], [90, 40, 30, 50], [-100, -40, 24, 50]], trees: ([[-44, -14], [18, 6], [52, 32], [-14, 34], [36, -22], [-96, 26], [-86, -70], [110, 10], [80, 78], [10, 84]] as P2[]).map(([x, z], i) => [i % 3 ? 'shade' : 'mango', x, z, 0.75]) }),
  one('oua', 'Cité de l’Union africaine (OUA)', ...OUA, { build: oua, cull: 5000, keep: [[6, 108, 30]], trees: Array.from({ length: 40 }, (_, i): NonNullable<Site['trees']>[number] => { const a = i * 2.4, r = 60 + (i % 9) * 15; return [i % 4 === 0 ? 'palm' : i % 4 === 1 ? 'mango' : 'shade', Math.cos(a) * r - 10, Math.sin(a) * r * 0.9 - 40, 0.9 + (i % 3) * 0.1]; }) }),
  one('verdure', 'Théâtre de Verdure', -8913, 1692, { flat: 34, clear: 30, build: verdure, cull: 3500 }),
  one('musee', 'Musée national', fp('musee').x, fp('musee').z, { flat: 62, build: (k) => musee(k, fp('musee')), cull: 6000, solids: solid(fp('musee'), 12), cars: parked(fp('musee')) }),
  one('fleuvehotel', 'Fleuve Congo Hotel', fp('fleuve').x, fp('fleuve').z, { build: (k) => fleuve(k, fp('fleuve')), cull: 11000, solids: [...solid(fp('fleuve'), 10), [56, 19, 78, 0, 0, -(fp('fleuve').box[2] + Math.PI / 2)]], beacons: [[0, 84, 0]], cars: parked(fp('fleuve')) }),
  one('rectorat', 'Université de Kinshasa (UNIKIN)', fp('rectorat').x, fp('rectorat').z, { flat: 52, clear: 30, build: rectorat, cull: 5000, solids: [[80, 20, 14, 0, 0, -0.06]], cars: parked(fp('rectorat')), crowd: [[0, -26, 18, 40]], trees: [['shade', -30, -26, 1], ['shade', 30, -24, 1], ['palm', -18, -34, 1], ['palm', 18, -34, 1]] }),
  one('cliniques', 'Cliniques universitaires', fp('cliniques').x, fp('cliniques').z, { build: (k, g) => { const f = fp('cliniques'); office(k, f, { wall: 'facClaustra', trim: 'betonClair', ledges: 'betonClair', masts: 2 }, Math.min(0, ...pairs(f.p).map(([u, v]) => g(u, v)))); }, cull: 6500, solids: solid(fp('cliniques'), 11), cars: parked(fp('cliniques')) }),
  ...QUARTERS.map(([id, ids]) => quarter(id, ids)),
  ...QUARTERS.flatMap(([, ids]) => ids.map(plain)),
  ...CAMPS.map((c): Site => ({ id: c.id, name: c.name, ...at(...c.c), clear: 0, build: camp(c), cull: 4500, keep: [[c.parade[0] - c.c[0], c.parade[1] - c.c[1], c.parade[2] * 0.62], [c.gate[0] - c.c[0], c.gate[1] - c.c[1], 14], [c.tower[0] - c.c[0], c.tower[1] - c.c[1], 9]] })),
];
