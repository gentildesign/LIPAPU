import type { Geo, Kit, V3 } from '@/engine/Geo';
import { earclip } from '../emit';
import type { Ground, Site } from './sites';
import { ACADEMIE, EQUITY, FINANCE, MALL, MEMORIAL, SOZACOM, VICTOIRE as KIMPWANZA } from './kinshasaData';

/**
 * Kinshasa landmarks carried over from the KINSHASA 3D Blender add-on: same positions (OpenStreetMap), same
 * proportions and the same interpretations of the photos. Local axes: x along the main façade, z across it, y up
 * from the ground at the site's centre. Confidence of each model is given in docs/kinshasa/README.md.
 */

export const P = (x: number, y: number, z: number): V3 => [x, y, z], TAU = Math.PI * 2;

/** Footprint walls from y0 to y1 with texture coordinates in metres, and an optional flat top. */
export function prism(wall: Geo, top: Geo | null, p: number[], y0: number, y1: number) {
  const n = p.length / 2;
  let A = 0;
  for (let i = 0; i < n; i++) { const j = (i + 1) % n; A += p[2 * i] * p[2 * j + 1] - p[2 * j] * p[2 * i + 1]; }
  const q = A > 0 ? p : Array.from({ length: p.length }, (_, i) => p[(n - 1 - (i >> 1)) * 2 + (i & 1)]);
  let u = 0;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, ax = q[2 * i], az = q[2 * i + 1], bx = q[2 * j], bz = q[2 * j + 1], L = Math.hypot(bx - ax, bz - az);
    if (L < 1e-3) continue;
    wall.quad(P(ax, y0, az), P(bx, y0, bz), P(bx, y1, bz), P(ax, y1, az), P((bz - az) / L, 0, -(bx - ax) / L), [u, 0, u + L, y1 - y0]);
    u += L;
  }
  if (!top) return;
  const id = Array.from({ length: n }, (_, i) => top.vert(P(q[2 * i], y1, q[2 * i + 1]), P(0, 1, 0), q[2 * i], q[2 * i + 1]));
  const t = earclip(q);
  for (let i = 0; i + 2 < t.length; i += 3) top.tri(id[t[i]], id[t[i + 1]], id[t[i + 2]]);
}

/** Revolved profile [radius, height] with flat facets (octagonal plinths). */
export function facets(g: Geo, prof: [number, number][], seg: number, phase = 0) {
  const at = (k: number, a: number) => P(prof[k][0] * Math.cos(a), prof[k][1], prof[k][0] * Math.sin(a));
  for (let j = 0; j < seg; j++) {
    const a0 = phase + (j / seg) * TAU, a1 = phase + ((j + 1) / seg) * TAU, am = (a0 + a1) / 2;
    for (let k = 0; k + 1 < prof.length; k++) {
      const dr = prof[k + 1][0] - prof[k][0], dy = prof[k + 1][1] - prof[k][1];
      g.quad(at(k, a0), at(k, a1), at(k + 1, a1), at(k + 1, a0), P(dy * Math.cos(am), -dr, dy * Math.sin(am)));
    }
  }
}

/** Kerb ring painted in alternating red and white blocks, as on the Gombe roundabouts. */
export function kerb(k: Kit, R: number, w: number, h: number, n: number) {
  for (let i = 0; i < n; i++) {
    const g = k.to(i % 2 ? 'rouge' : 'blanc'), a0 = (i / n) * TAU, a1 = ((i + 1) / n) * TAU, am = (a0 + a1) / 2;
    const at = (r: number, a: number, y: number) => P(r * Math.cos(a), y, r * Math.sin(a));
    g.quad(at(R, a0, -0.3), at(R, a1, -0.3), at(R, a1, h), at(R, a0, h), P(Math.cos(am), 0, Math.sin(am)));
    g.quad(at(R - w, a0, h), at(R - w, a1, h), at(R, a1, h), at(R, a0, h), P(0, 1, 0));
  }
}

/** Flat ring of grass or paving between two radii, texture coordinates in metres. */
export function annulus(g: Geo, r0: number, r1: number, y: number, n: number, uv: number) {
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * TAU, a1 = ((i + 1) / n) * TAU, at = (r: number, a: number) => P(r * Math.cos(a), y, r * Math.sin(a));
    const A = at(r0, a0), B = at(r0, a1), C = at(r1, a1), E = at(r1, a0), id = [A, B, C, E].map((p) => g.vert(p, P(0, 1, 0), p[0] * uv, p[2] * uv));
    g.tri(id[0], id[1], id[2]);
    g.tri(id[0], id[2], id[3]);
  }
}
export const disc = (r: number, y: number, n = 64): V3[] => Array.from({ length: n }, (_, i) => P(Math.cos((i / n) * TAU) * r, y, Math.sin((i / n) * TAU) * r));

/** Hipped (or gabled) roof over an oriented rectangle; `a` turns the length from +x towards +z. */
export function hipRoof(g: Geo, cx: number, cz: number, L: number, W: number, a: number, y: number, h: number, ov: number) {
  const c = Math.cos(a), s = Math.sin(a), Wd = (u: number, v: number, yy: number) => P(cx + u * c - v * s, yy, cz + u * s + v * c);
  const A = L / 2 + ov, B = W / 2 + ov, r = Math.max(0, A - B), slope = Math.hypot(B, h);
  const q = [Wd(-A, -B, y), Wd(A, -B, y), Wd(A, B, y), Wd(-A, B, y)], k1 = Wd(-r, 0, y + h), k2 = Wd(r, 0, y + h);
  g.quad(q[0], q[1], k2, k1, P(s * h, B, -c * h), [0, 0, 2 * A, slope]);
  g.quad(q[2], q[3], k1, k2, P(-s * h, B, c * h), [0, 0, 2 * A, slope]);
  g.triFlat(q[1], q[2], k2, P(c * h, A - r, s * h));
  g.triFlat(q[3], q[0], k1, P(-c * h, A - r, -s * h));
  g.quad(q[0], q[1], q[2], q[3], P(0, -1, 0), [0, 0, 2 * A, 2 * B]);
}

type Pose = 'stand' | 'kneel' | 'flag';

/**
 * Bronze statue of a person: feet at (x, y, z), facing `hd` (0 = +z), `s` metres tall when standing. Rounded limbs
 * and a helmet instead of boxes, so the silhouette reads from the street.
 */
export function figure(g: Geo, x: number, y: number, z: number, hd: number, s: number, pose: Pose) {
  const f = s / 1.75, c = Math.cos(hd), n = Math.sin(hd);
  const W = (lx: number, ly: number, lz: number): V3 => P(x + (lx * c + lz * n) * f, y + ly * f, z + (-lx * n + lz * c) * f);
  const limb = (pts: number[][], r: number[]) => g.tube(pts.map(([a, b, d]) => W(a, b, d)), r.map((v) => v * f), 8);
  const boot = (lx: number, ly: number, lz: number) => g.box(W(lx, ly, lz)[0], y + ly * f, W(lx, ly, lz)[2], 0.12 * f, 0.12 * f, 0.27 * f, hd);
  if (pose === 'kneel') {
    limb([[-0.1, 0.55, 0], [-0.12, 0.56, 0.4], [-0.12, 0.1, 0.42]], [0.09, 0.07, 0.055]);
    limb([[0.1, 0.55, 0], [0.12, 0.07, 0.05], [0.12, 0.09, -0.38]], [0.09, 0.07, 0.055]);
    boot(-0.12, 0, 0.46);
    limb([[0, 0.52, -0.02], [0, 0.78, 0.04], [0, 1.0, 0.1], [0, 1.1, 0.13]], [0.15, 0.165, 0.175, 0.09]);
    g.sphere(W(0, 1.24, 0.17), 0.105 * f, 10);
    g.sphere(W(0, 1.29, 0.16), 0.125 * f, 10, 0.65);
    limb([[-0.19, 1.04, 0.1], [-0.2, 0.92, 0.33], [-0.05, 0.96, 0.52]], [0.06, 0.05, 0.045]);
    limb([[0.19, 1.04, 0.1], [0.17, 0.88, 0.2], [0.04, 0.98, 0.3]], [0.06, 0.05, 0.045]);
    g.beam(W(0.02, 1.0, 0.0), W(-0.06, 0.98, 1.0), 0.07 * f, 0.1 * f);
    return;
  }
  for (const sx of [-1, 1]) { limb([[sx * 0.1, 0.92, 0], [sx * 0.11, 0.5, 0.03], [sx * 0.12, 0.1, 0]], [0.09, 0.07, 0.055]); boot(sx * 0.12, 0, 0.04); }
  limb([[0, 0.88, 0], [0, 1.12, 0.01], [0, 1.36, 0], [0, 1.47, 0]], [0.15, 0.165, 0.18, 0.09]);
  g.sphere(W(0, 1.6, 0.01), 0.105 * f, 10);
  if (pose === 'flag') g.sphere(W(0, 1.65, 0), 0.125 * f, 10, 0.65);
  if (pose === 'flag') {
    // Left hand high on the pole, rifle slung across the chest
    limb([[-0.2, 1.4, 0], [-0.32, 1.22, 0.06], [-0.37, 1.4, 0.12]], [0.06, 0.05, 0.045]);
    limb([[0.2, 1.4, 0], [0.27, 1.15, 0.07], [0.2, 0.99, 0.17]], [0.06, 0.05, 0.045]);
    g.beam(W(0.27, 0.86, 0.2), W(-0.12, 1.72, 0.19), 0.06 * f, 0.09 * f);
  } else {
    limb([[-0.2, 1.4, 0], [-0.25, 1.13, 0.02], [-0.24, 0.88, 0.05]], [0.06, 0.05, 0.045]);
    limb([[0.2, 1.4, 0], [0.32, 1.62, 0.05], [0.36, 1.9, 0.08]], [0.06, 0.05, 0.045]);
  }
}

/** Street lamp of the boulevards: steel post, swan-neck arm, flat head. Returns the light position. */
export function lamp(k: Kit, x: number, z: number, toward: number, y = 0, h = 9): V3 {
  const me = k.to('metal'), c = Math.sin(toward), s = Math.cos(toward);
  me.cyl(x, y, z, 0.11, h, 8, 0.07);
  me.tube([P(x, y + h - 0.3, z), P(x + c * 0.5, y + h + 0.2, z + s * 0.5), P(x + c * 1.3, y + h + 0.25, z + s * 1.3)], 0.05, 6, false);
  me.box(x + c * 1.5, y + h, z + s * 1.5, 0.7, 0.18, 0.32, toward + Math.PI / 2);
  k.to('lampe').box(x + c * 1.5, y + h - 0.03, z + s * 1.5, 0.55, 0.04, 0.24, toward + Math.PI / 2);
  return P(x + c * 1.5, y + h - 0.2, z + s * 1.5);
}

// ------------------------------------------------------------------ Monument du Soldat Congolais
const SOLDIER_LAMPS: V3[] = [];
function memorial(k: Kit) {
  const R = 10.5;
  kerb(k, R + 0.4, 0.4, 0.35, 64);
  k.to('pelouse').poly(disc(R, 0.35), P(0, 1, 0), 0.18);
  facets(k.to('plateforme'), [[6.2, 0.2], [6.2, 0.35], [5.6, 1.0], [4.6, 1.0], [4.2, 1.5], [0, 1.5]], 8, Math.PI / 8);
  const zp = 1.5, gr = k.to('granit'), br = k.to('bronze');
  gr.box(-0.9, zp, 0.3, 2.6, 2.1, 2.4);
  gr.box(1.5, zp, -0.4, 2.4, 1.3, 2.0);
  // The statues face south, towards the boulevard (orientation estimated)
  const hd = Math.PI, f = 3.2 / 1.75;
  figure(br, -0.9, zp + 2.1, 0.3, hd, 3.2, 'flag');
  figure(br, 1.5, zp + 1.3, -0.4, hd + 0.4, 3.0, 'kneel');
  // Flag pole held in the left hand (west side when facing south), flag of the Democratic Republic of the Congo
  const px = -0.9 + 0.37 * f, pz = 0.3 - 0.12 * f, top = zp + 2.1 + 4.6 * f;
  k.to('metal').cyl(px, zp + 2.1 + 0.9 * f, pz, 0.06, top - (zp + 2.1 + 0.9 * f), 8, 0.045);
  const F = k.to('flag'), nu = 10, id: number[] = [];
  for (let i = 0; i <= nu; i++) for (const v of [0, 1]) { const u = i / nu; id.push(F.vert(P(px + 0.06 + u * 2.4, top - 0.15 - (1 - v) * 1.6 - u * 0.15, pz + 0.6 * u + 0.2 * Math.sin(TAU * u * 1.2) * u), P(0, 0, 1), u, v)); }
  for (let i = 0; i < nu; i++) { F.tri(id[i * 2], id[i * 2 + 2], id[i * 2 + 3]); F.tri(id[i * 2], id[i * 2 + 3], id[i * 2 + 1]); }
  SOLDIER_LAMPS.length = 0;
  for (let i = 0; i < 4; i++) { const a = Math.PI / 4 + (i * Math.PI) / 2; SOLDIER_LAMPS.push(P(Math.cos(a) * 7, 0.5, Math.sin(a) * 7)); k.to('lampe').box(Math.cos(a) * 7, 0.35, Math.sin(a) * 7, 0.5, 0.12, 0.5, -a); }
}

// ------------------------------------------------------------------ Rond-point Kimpwanza (monument Kasa-Vubu)
const KIMPWANZA_LAMPS: V3[] = [];
function kimpwanza(k: Kit) {
  const R = 24;
  kerb(k, R + 0.4, 0.4, 0.35, 96);
  annulus(k.to('pelouse'), R - 2.5, R, 0.35, 96, 0.18);
  k.to('grille').poly(disc(R - 2.5, 0.36, 96), P(0, 1, 0), 1);
  const be = k.to('betonClair'), ob = k.to('obelisque'), wh = k.to('blanc');
  be.box(0, 0.35, 0, 9.2, 0.35, 9.2);
  be.box(0, 0.7, 0, 7.8, 0.35, 7.8);
  ob.box(0, 1.05, 0, 6.4, 1.4, 6.4);
  // Tapered shaft and pyramidion, about 17 m with the sculpture
  const zf = 2.45, hf = 13, b0 = 1.25, b1 = 0.8;
  const C = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  for (let i = 0; i < 4; i++) {
    const a = C[i], b = C[(i + 1) % 4], o = P(a[0] + b[0], 0.1, a[1] + b[1]);
    ob.quad(P(a[0] * b0, zf, a[1] * b0), P(b[0] * b0, zf, b[1] * b0), P(b[0] * b1, zf + hf, b[1] * b1), P(a[0] * b1, zf + hf, a[1] * b1), o, [0, 0, 2 * b0, hf]);
    ob.triFlat(P(a[0] * b1, zf + hf, a[1] * b1), P(b[0] * b1, zf + hf, b[1] * b1), P(0, zf + hf + 1.3, 0), P(o[0], 1, o[2]));
  }
  // Two raised forearms with open hands
  const zs = zf + hf + 0.6;
  for (const s of [-1, 1]) {
    const x = s * 0.55;
    wh.cyl(x, zs, 0, 0.32, 1.6, 12, 0.28);
    wh.box(x + s * 0.08, zs + 1.55, 0, 0.75, 0.85, 0.32);
    for (let d = 0; d < 4; d++) wh.box(x + s * 0.08 - 0.28 + d * 0.19, zs + 2.4, 0, 0.13, 0.55 + 0.08 * (d % 3), 0.22);
    wh.box(x - s * 0.42, zs + 1.75, 0, 0.16, 0.45, 0.22);
  }
  KIMPWANZA_LAMPS.length = 0;
  for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU, r = R - 1.2; KIMPWANZA_LAMPS.push(lamp(k, Math.cos(a) * r, Math.sin(a) * r, Math.atan2(-Math.cos(a), -Math.sin(a)), 0.35)); }
}

// ------------------------------------------------------------------ Tour Equity BCDC
function equity(k: Kit) {
  const L = 28, W = 16, E = 3.4, N = 15, F = 1; // F: side of the boulevard (+z)
  const so = k.to('facSocle'), da = k.to('dalles'), gl = k.to('verre'), sm = k.to('sombreVerre'), ai = k.to('ailettes'), co = k.to('couronne'), me = k.to('metal');
  so.box(0, -0.3, F * 2, L + 8, 8.3, W + 6);
  da.box(0, 3.6, F * (W / 2 + 5.2), L + 6, 0.35, 2.6);
  for (let i = 0; i < 9; i++) gl.box(-L / 2 - 3 + (i * (L + 6)) / 8, 0.6, F * (W / 2 + 4.9), 0.22, 2.4, 2.0);
  sm.box(0, 8, 0, L - 2, 3.2, W - 2);
  const zb = 11.2;
  k.to('facVerre').box(0, zb, 0, L - 0.6, N * E, W - 0.6);
  for (let e = 0; e <= N; e++) da.box(0, zb + e * E, 0, L + 0.9, 0.32, W + 0.9, 0, 63);
  // White vertical sun fins, about 1.15 m apart on every face
  for (const [len, side, along] of [[L, W, true], [W, L, false]] as const) {
    const n = Math.floor(len / 1.15);
    for (let i = 0; i < n; i++) {
      const t = -len / 2 + ((i + 0.5) * len) / n;
      for (const s of [-1, 1]) {
        if (along) ai.box(t, zb, s * (side / 2 + 0.05), 0.13, N * E, 0.62, 0, 15);
        else ai.box(s * (side / 2 + 0.05), zb, t, 0.62, N * E, 0.13, 0, 15);
      }
    }
  }
  const zc = zb + N * E;
  da.box(0, zc, 0, L + 0.9, 0.35, W + 0.9);
  co.box(-L * 0.18, zc + 0.35, 0, L * 0.64 + 0.2, 5.6, W + 0.2);
  sm.box(L * 0.32, zc + 0.35, 0, L * 0.36, 5.6, W + 0.1);
  da.box(0, zc + 5.95, 0, L + 0.4, 0.4, W + 0.4);
  sm.box(4, zc + 6.35, 0, 8, 2.6, 6);
  for (let i = 0; i < 3; i++) me.box(6 + i * 1.2, zc + 8.9, 1.5, 0.12, 4 + i, 0.12);
}

// ------------------------------------------------------------------ Immeuble ex-Sozacom
function sozacom(k: Kit) {
  const fa = k.to('facOcre'), ne = k.to('ocre'), co = k.to('grisVert'), gl = k.to('verre'), me = k.to('metal');
  // The front (-z) faces the boulevard; glazed plinth with the hall
  fa.box(0, -0.3, 0, 44, 10.3, 42);
  gl.box(0, 0.2, -21.2, 30, 7, 0.6);
  const vols: [number, number, number, number, number][] = [[0, -2, 24, 26, 86], [-15.5, -4, 9, 22, 60], [14, -1, 9, 24, 72], [2, 11, 20, 12, 80], [-9, 13, 10, 9, 47]];
  for (const [u, v, su, sv, h] of vols) {
    fa.box(u, 10, v, su, h - 10, sv);
    const n = Math.max(2, Math.floor(su / 4.2));
    for (let i = 0; i <= n; i++) ne.box(u - su / 2 + (i * su) / n, 10, v - sv / 2 - 0.35, 0.7, h - 9.4, 0.7);
    for (const y of [h * 0.42, h * 0.7]) co.box(u, y, v - sv / 2 - 0.05, su + 0.3, 0.5, 0.3);
  }
  // Grey-green stepped crown with antenna masts
  const steps: [number, number, number][] = [[24.5, 26.5, 6], [20, 21, 5.5], [14, 15, 4.5], [8, 8, 3]];
  let y = 86;
  steps.forEach(([su, sv, hh], i) => { co.box(0, y, -2 + i * 0.8, su, hh, sv); y += hh; });
  const zt = 105;
  for (const [du, dv, hm] of [[-2, -3, 14], [2.5, 1, 10], [0, 3, 7]]) {
    for (let a = 0; a < 4; a++) me.box(du + 0.5 * Math.cos((a * Math.PI) / 2 + Math.PI / 4), zt - 0.2, dv + 0.5 * Math.sin((a * Math.PI) / 2 + Math.PI / 4), 0.08, hm, 0.08);
    for (let i = 0; i < Math.floor(hm / 1.5); i++) me.box(du, zt + i * 1.5, dv, 0.9, 0.06, 0.9);
  }
  me.cyl(2.5, zt + 6, 1, 0.9, 0.2, 16);
  // Curved sail canopy over the entrance
  const au = k.to('auvent'), nu = 16, nv = 8, S = (i: number, j: number, dy = 0) => { const t = j / nv; return P(-12 + (24 * i) / nu, 5.2 + 3.8 * t * t - 0.8 * Math.sin((Math.PI * i) / nu) + dy, -21.5 - 9 * t); };
  for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) { au.quad(S(i, j), S(i + 1, j), S(i + 1, j + 1), S(i, j + 1), P(0, 1, 0)); au.quad(S(i, j, -0.18), S(i + 1, j, -0.18), S(i + 1, j + 1, -0.18), S(i, j + 1, -0.18), P(0, -1, 0)); }
  for (const u of [-10.5, 10.5]) ne.box(u, 0, -29.5, 0.6, 8.6, 0.6);
}

// ------------------------------------------------------------------ Kinshasa Mall
function stadiumShape(cx: number, cz: number, L: number, W: number): number[] {
  const r = W / 2, out: number[] = [];
  for (let k = 0; k <= 12; k++) { const a = -Math.PI / 2 + (Math.PI * k) / 12; out.push(cx + L / 2 - r + r * Math.cos(a), cz + r * Math.sin(a)); }
  for (let k = 0; k <= 12; k++) { const a = Math.PI / 2 + (Math.PI * k) / 12; out.push(cx - L / 2 + r + r * Math.cos(a), cz + r * Math.sin(a)); }
  return out;
}
function mall(k: Kit) {
  const gl = k.to('verre'), pe = k.to('perfore'), rf = k.to('toit'), wh = k.to('blancMat'), me = k.to('metal');
  for (const [cx, cz, L, W, h] of [[-12, 0, 38, 24, 14], [16, 4, 30, 22, 18]]) {
    prism(gl, null, stadiumShape(cx, cz, L, W), -0.3, 4.7);
    prism(wh, null, stadiumShape(cx, cz, L + 0.6, W + 0.6), 4.4, 5.0);
    prism(pe, null, stadiumShape(cx, cz, L, W), 5.0, 5 + h);
    prism(wh, rf, stadiumShape(cx, cz, L - 0.4, W - 0.4), 5 + h, 5.9 + h);
    // Rooftop air handling units
    for (let i = 0; i < 3; i++) me.box(cx - L / 4 + (i * L) / 4, 5.9 + h, cz, 3, 1.6, 2.2);
  }
  // Entrance canopy on the street side
  wh.box(-12, 3.6, -13.6, 12, 0.35, 3.6);
  for (const x of [-17.5, -6.5]) me.cyl(x, 0, -15, 0.1, 3.6, 8);
}

// ------------------------------------------------------------------ Centre financier de Kinshasa
function finance(k: Kit, ground: Ground) {
  const fa = k.to('facBeige'), rf = k.to('toit'), ai = k.to('cfkAilettes');
  for (const b of FINANCE.blocks) {
    const p = b.p, n = p.length / 2;
    let y0 = Infinity;
    for (let i = 0; i < n; i++) y0 = Math.min(y0, ground(p[2 * i], p[2 * i + 1]));
    prism(fa, rf, p, y0 - 0.4, y0 + b.h);
    // Vertical fins around the blocks
    let A = 0;
    for (let i = 0; i < n; i++) { const j = (i + 1) % n; A += p[2 * i] * p[2 * j + 1] - p[2 * j] * p[2 * i + 1]; }
    const sg = A > 0 ? 1 : -1;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, ax = p[2 * i], az = p[2 * i + 1], dx = p[2 * j] - ax, dz = p[2 * j + 1] - az, L = Math.hypot(dx, dz);
      if (L < 6) continue;
      const ux = dx / L, uz = dz / L, nx = sg * uz, nz = -sg * ux;
      for (let f = 0; f < Math.floor(L / 2.4); f++) { const t = 1.2 + f * 2.4; ai.box(ax + ux * t + nx * 0.35, y0 + 4, az + uz * t + nz * 0.35, 0.25, b.h - 4, 0.7, -Math.atan2(uz, ux), 15); }
    }
  }
  // Glass drum with a ring of fins
  const [dx, dz, r] = FINANCE.drum, y0 = ground(dx, dz);
  k.to('verreBleu').lathe([[r, y0 - 0.4], [r, y0 + 56]], dx, dz, 48);
  ai.lathe([[r, y0 + 56], [r + 0.6, y0 + 56], [r + 0.6, y0 + 58], [r - 0.2, y0 + 58]], dx, dz, 48);
  rf.cyl(dx, y0 + 57.6, dz, r - 0.2, 0.3, 48);
  for (let i = 0; i < 32; i++) { const a = (i / 32) * TAU; ai.box(dx + (r + 0.4) * Math.cos(a), y0, dz + (r + 0.4) * Math.sin(a), 0.9, 56, 0.3, -a, 15); }
}

// ------------------------------------------------------------------ Académie des Beaux-Arts
function academie(k: Kit, ground: Ground) {
  const wa = k.to('facTurq'), tr = k.to('blanc'), ro = k.to('toleBrune'), po = k.to('blancMat');
  for (const b of ACADEMIE.pav) {
    const p = b.p, n = p.length / 2, [L, W, cx, cz, a] = b.box;
    let y0 = Infinity, A = 0;
    for (let i = 0; i < n; i++) { y0 = Math.min(y0, ground(p[2 * i], p[2 * i + 1])); const j = (i + 1) % n; A += p[2 * i] * p[2 * j + 1] - p[2 * j] * p[2 * i + 1]; }
    // Pavilions that fill their rectangle get the hipped iron roof and the gallery; the others a flat roof
    const square = Math.abs(A / 2) / (L * W) > 0.85;
    prism(wa, square ? null : ro, p, y0 - 0.4, y0 + b.h);
    if (!square) continue;
    for (const y of [3.6, b.h - 0.5]) tr.box(cx, y0 + y, cz, L + 0.3, 0.45, W + 0.3, -a);
    hipRoof(ro, cx, cz, L, W, a, y0 + b.h, 2.6, 1.6);
    const c = Math.cos(a), s = Math.sin(a), nb = Math.max(2, Math.floor(L / 3.2));
    for (let i = 0; i <= nb; i++) { const u = -L / 2 + (i * L) / nb, v = -W / 2 - 1.3; po.box(cx + u * c - v * s, y0, cz + u * s + v * c, 0.25, b.h - 0.4, 0.25); }
  }
  // Sculptures in the gardens
  const br = k.to('bronze'), so = k.to('betonClair');
  ACADEMIE.sculptures.forEach(([x, z], i) => {
    const y = ground(x, z);
    so.box(x, y - 0.3, z, 1.6, 1.3, 1.6);
    if (i % 2 === 0) figure(br, x, y + 1, z, i * 1.7, 2.4, 'stand');
    else br.lathe([[0, 1], [0.6, 1.4], [0.35, 2.6], [0.7, 3.4], [0, 3.9]].map(([r, h]) => [r, y + h] as [number, number]), x, z, 12);
  });
}

const D = Math.PI / 180, warm = (p: V3): [number, number, number, number, number, number, number] => [p[0], p[1], p[2], 1.3, 0.9, 0.55, 1.1];

/** Solids of the footprint-based sites: one oriented box per building. */
const blockSolids = (list: { h: number; box: number[] }[]) => list.map((b) => [b.box[0], b.box[1], b.h, b.box[2], b.box[3], -b.box[4]] as [number, number, number, number, number, number]);

export const KINSHASA_SITES: Site[] = [
  { id: 'soldat', name: 'Monument du Soldat Congolais', lat: MEMORIAL.lat, lon: MEMORIAL.lon, flat: 14, clear: 14, build: memorial, solids: [[12, 12, 9]], lamps: () => SOLDIER_LAMPS.map((p) => [p[0], p[1], p[2], 1.2, 1.0, 0.8, 0.7]) },
  { id: 'kimpwanza', name: 'Rond-point Kimpwanza', lat: KIMPWANZA.lat, lon: KIMPWANZA.lon, flat: 26, clear: 26, build: kimpwanza, solids: [[9, 9, 19]], lamps: () => KIMPWANZA_LAMPS.map(warm) },
  { id: 'equity', name: 'Tour Equity BCDC', lat: EQUITY.lat, lon: EQUITY.lon, ang: -EQUITY.ang, flat: 24, clear: 22, build: equity, solids: [[36, 22, 8, 0, 2], [29, 17, 69]], beacons: [[8.4, 77.3, 1.5]] },
  { id: 'sozacom', name: 'Immeuble ex-Sozacom', lat: SOZACOM.lat, lon: SOZACOM.lon, ang: -SOZACOM.ang, flat: 30, clear: 26, build: sozacom, solids: [[44, 42, 10], [24, 26, 105, 0, -2], [20, 12, 80, 2, 11], [9, 24, 72, 14, -1], [9, 22, 60, -15.5, -4]], beacons: [[-2, 119.2, -3]], trees: [['palm', -18, -34, 1], ['palm', -12, -34, 0.9], ['palm', 12, -34, 1.05], ['palm', 18, -34, 0.95]] },
  { id: 'mall', name: 'Kinshasa Mall', lat: MALL.lat, lon: MALL.lon, ang: -30 * D, flat: 34, clear: 34, build: mall, solids: [[38, 24, 20, -12, 0], [30, 22, 24, 16, 4]] },
  { id: 'cfk', name: 'Centre financier de Kinshasa', lat: FINANCE.lat, lon: FINANCE.lon, clear: 8, build: finance, solids: [...blockSolids(FINANCE.blocks), [FINANCE.drum[2] * 2, FINANCE.drum[2] * 2, 58, FINANCE.drum[0], FINANCE.drum[1]]] },
  { id: 'aba', name: 'Académie des Beaux-Arts', lat: ACADEMIE.lat, lon: ACADEMIE.lon, clear: 6, build: academie, solids: blockSolids(ACADEMIE.pav) },
];
