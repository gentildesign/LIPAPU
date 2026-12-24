import { Geo, Kit, type V3 } from '@/engine/Geo';
import { Rng } from '@/core/math';

/**
 * Tour de l'Échangeur de Limete, ported from the author's own Blender model (tour_echangeur_kinshasa.py):
 * four fluted pillars, arched walkways, four yellow stacked pods, antenna frame, concrete spire (≈ 211 m),
 * circular glazed base with yellow pavilions, north esplanade and four curved ramps.
 * Source axes (x east, y north, z up) become (x, y up, z north). Origin: ground level at the tower axis.
 */
const Z_SOCLE = 5, Z_PIED = 7.4, TZ1 = 148, POD_R = 12.6;
const lerpZ = (a: number, b: number, z: number) => a + ((b - a) * (z - Z_PIED)) / (TZ1 - Z_PIED);
const aDe = (z: number) => lerpZ(6.3, 5.4, z);
const rDe = (z: number) => lerpZ(4.3, 3.7, z);
const D = Math.PI / 180;

/** Park ellipse half axes; the city is cleared inside it. */
export const PARK_A = 165, PARK_B = 128;
export const RAMPS: [number, number][] = [[220, -25], [320, 25], [40, -25], [140, 25]];
export const RAMP_POINTS: V3[][] = RAMPS.map(([ps, dl]) => {
  const n = 43, L = 86, out: V3[] = [];
  let x = 40.15 * Math.cos(ps * D), y = 40.15 * Math.sin(ps * D);
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    out.push([x, Z_SOCLE * Math.pow(1 - t, 1.15) + 0.06, y]);
    const h = (ps + dl * t) * D;
    x += (Math.cos(h) * L) / n;
    y += (Math.sin(h) * L) / n;
  }
  return out;
});
export const esplanadeZ = (y: number) => Z_SOCLE - (y - 39.4) * (4.6 / 88.4);

/** Box in the frame of a façade facing angle phi: u along it, w outwards (the source's box_face). */
function faceBox(g: Geo, phi: number, u: number, w: number, z0: number, su: number, sw: number, h: number) {
  g.box(w * Math.cos(phi) - u * Math.sin(phi), z0, w * Math.sin(phi) + u * Math.cos(phi), sw, h, su, -phi);
}

/** Materials used: beton, betonClair, sombre, fleche, jaune, verre, metal, blanc, dallage, toit, mural, balise, pelouse, eau, fer, flag, tissu, parasolB, parasolR, lampe */
export function buildEchangeur(k: Kit) {
  tower(k);
  base(k);
  park(k);
}

function tower(k: Kit) {
  const bet = k.to('beton'), jau = k.to('jaune'), ver = k.to('verre'), met = k.to('metal'), wh = k.to('blanc'), som = k.to('sombre'), bal = k.to('balise'), fle = k.to('fleche');
  // 1. Four pillars with 36 flutes, 11 cm deep
  const K = 144, form = [0, 0.5, 1, 0.5];
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
    const ring = (z: number): V3[] => Array.from({ length: K }, (_, i) => { const t = (2 * Math.PI * i) / K, rr = rDe(z) - 0.11 * form[i % 4]; return [sx * aDe(z) + rr * Math.cos(t), z, sy * aDe(z) + rr * Math.sin(t)]; });
    bet.loft([ring(Z_PIED - 0.3), ring(TZ1)], { capEnd: true });
  }
  // 2. Arched walkways and balconies
  const level = (zb: number, zt: number, balcony: boolean) => {
    const zm = (zb + zt) / 2, a = aDe(zm), r = rDe(zm), rg = a - r, ext = rg + 1.6, prof = a + r - 0.9, n = 12;
    const Q: [number, number][] = [[-ext, zb], [-rg, zb]];
    for (let i = 1; i < n; i++) { const p = Math.PI - (Math.PI * i) / n; Q.push([rg * Math.cos(p), zb + rg * Math.sin(p)]); }
    Q.push([rg, zb], [ext, zb], [ext, zt], [-ext, zt]);
    for (const axis of [0, 1]) {
      const P = (u: number, w: number, z: number): V3 => (axis ? [w, z, u] : [u, z, w]);
      for (const s of [-1, 1]) {
        // Glazed end: two strips either side of the arch, triangulated column by column
        const w = s * prof, nrm: V3 = axis ? [s, 0, 0] : [0, 0, s];
        ver.quad(P(-ext, w, zb), P(-rg, w, zb), P(-rg, w, zt), P(-ext, w, zt), nrm);
        ver.quad(P(rg, w, zb), P(ext, w, zb), P(ext, w, zt), P(rg, w, zt), nrm);
        for (let i = 1; i <= n; i++) { const q0 = Q[i], q1 = Q[i + 1]; ver.quad(P(q0[0], w, q0[1]), P(q1[0], w, q1[1]), P(q1[0], w, zt), P(q0[0], w, zt), nrm); }
      }
      for (let i = 1; i <= n; i++) { const q0 = Q[i], q1 = Q[i + 1], um = (q0[0] + q1[0]) / 2, zz = (q0[1] + q1[1]) / 2 - zb; bet.quad(P(q0[0], -prof, q0[1]), P(q1[0], -prof, q1[1]), P(q1[0], prof, q1[1]), P(q0[0], prof, q0[1]), P(-um, 0, -zz)); }
      bet.quad(P(-ext, -prof, zt), P(ext, -prof, zt), P(ext, prof, zt), P(-ext, prof, zt), [0, 1, 0]);
    }
    for (let f = 0; f < 4; f++) {
      const phi = (f * Math.PI) / 2;
      faceBox(bet, phi, 0, prof + 0.1, zt - 1.2, 2 * rg + 1, 0.7, 1.2);
      if (!balcony) continue;
      const wo = a + r + 1.1, side = rg + 0.8;
      faceBox(bet, phi, 0, (prof + wo) / 2, zt - 0.3, 2 * rg + 1.6, wo - prof, 0.3);
      const c = Math.cos(phi), s = Math.sin(phi), P = (u: number, w: number, z: number): V3 => [w * c - u * s, z, w * s + u * c];
      const pts: [number, number][] = [[-side, prof + 0.4], [-side, wo - 0.05], [side, wo - 0.05], [side, prof + 0.4]];
      for (let i = 0; i < 3; i++) for (const h of [1.1, 0.6, 0.25]) met.beam(P(pts[i][0], pts[i][1], zt + h), P(pts[i + 1][0], pts[i + 1][1], zt + h), h > 1 ? 0.07 : 0.04);
      for (let u = -side; u <= side + 0.01; u += side / 3) met.beam(P(u, wo - 0.05, zt), P(u, wo - 0.05, zt + 1.1), 0.05);
    }
  };
  for (const z of [38, 60, 82, 104]) level(z - 7, z, true);
  level(108, 119.5, false);
  // 3. Core and top slab
  const hc = aDe(130) + rDe(130) - 0.9, st = aDe(TZ1) + rDe(TZ1) * 0.75;
  som.box(0, 112, 0, 2 * hc, 33.6, 2 * hc);
  bet.box(0, 145.6, 0, 2 * st, 2.4, 2 * st, 0, 63);
  // 4. Yellow stacked cups, one per face
  const rnd = new Rng(2024);
  for (let f = 0; f < 4; f++) {
    const phi = (f * Math.PI) / 2, cx = POD_R * Math.cos(phi), cy = POD_R * Math.sin(phi);
    jau.lathe([[0, 116.6], [1, 116.6], [3.3, 119], [3.95, 123.6], [3.95, 123.9], [3.55, 123.9]], cx, cy, 48);
    ver.lathe([[3.55, 123.9], [3.55, 126.4]], cx, cy, 48);
    jau.lathe([[3.55, 126.4], [4.05, 126.4], [5, 131.2], [5, 131.5], [4.45, 131.5]], cx, cy, 48);
    ver.lathe([[4.45, 131.5], [4.45, 135.8]], cx, cy, 48);
    jau.lathe([[4.45, 135.8], [4.85, 135.8], [5.95, 140.9], [5.95, 141.3], [5.7, 141.3], [5.7, 140.7]], cx, cy, 48);
    bet.lathe([[5.7, 140.7], [0, 140.7]], cx, cy, 48);
    faceBox(som, phi, 0, (hc + POD_R) / 2, 119, 4.6, POD_R - hc, 21.5);
    for (const [rb, z0, z1] of [[3.55, 123.9, 126.4], [4.45, 131.5, 135.8]]) {
      for (let j = 0; j < 30; j++) { const t = (2 * Math.PI * j) / 30; met.box(cx + (rb + 0.05) * Math.cos(t), z0, cy + (rb + 0.05) * Math.sin(t), 0.16, z1 - z0, 0.1, -t); }
      const zm = (z0 + z1) / 2;
      met.lathe([[rb + 0.02, zm - 0.05], [rb + 0.28, zm - 0.05], [rb + 0.28, zm + 0.05], [rb + 0.02, zm + 0.05]], cx, cy, 40);
    }
    for (let j = 0; j < 3; j++) { const t = phi + rnd.range(-1, 1); wh.box(cx + 3.5 * Math.cos(t), 140.7, cy + 3.5 * Math.sin(t), 0.12, rnd.range(1.5, 3.5), 0.12); }
  }
  // 5. Antenna frame, panels, radomes
  const post = (i: number) => (i * Math.PI) / 4 + Math.PI / 8;
  for (let i = 0; i < 8; i++) {
    const t = post(i), u = post(i + 1);
    met.box(5.7 * Math.cos(t), TZ1, 5.7 * Math.sin(t), 0.2, 10, 0.2, -t);
    for (const z of [151.5, 157.6]) met.beam([5.7 * Math.cos(t), z, 5.7 * Math.sin(t)], [5.7 * Math.cos(u), z, 5.7 * Math.sin(u)], 0.12);
  }
  for (let i = 0; i < 16; i++) { const t = (i * Math.PI) / 8; wh.box(6 * Math.cos(t), 149.3, 6 * Math.sin(t), 0.25, 2.5, 0.55, -t); }
  for (const [x, y] of [[7.5, 7.5], [-7.5, -7.5], [7.5, -7.5]]) wh.sphere([x, TZ1 + 0.7, y], 0.7, 16);
  // 6. Four cylinders, central shaft, spire
  for (let i = 0; i < 4; i++) {
    const t = (i * Math.PI) / 2, x = 3.55 * Math.cos(t), y = 3.55 * Math.sin(t), pr: [number, number][] = [[1.55, TZ1], [1.55, 170]];
    for (const a of [Math.PI / 8, Math.PI / 4, (3 * Math.PI) / 8]) pr.push([1.55 * Math.cos(a), 170 + 1.55 * Math.sin(a)]);
    pr.push([0, 171.55]);
    bet.lathe(pr, x, y, 24);
    bal.sphere([x, 171.75, y], 0.3, 8);
  }
  bet.lathe([[2.05, TZ1], [2.05, 177.5], [1.32, 178.6]], 0, 0, 28);
  const tip: [number, number][] = [[1.32, 178.6], [1.05, 208.8]];
  for (const a of [Math.PI / 8, Math.PI / 4, (3 * Math.PI) / 8]) tip.push([1.05 * Math.cos(a), 208.8 + 1.05 * Math.sin(a)]);
  tip.push([0, 209.85]);
  fle.lathe(tip, 0, 0, 28);
  met.box(0, 209.8, 0, 0.08, 1.2, 0.08);
  bal.sphere([0, 211, 0], 0.4, 10);
}

/** Ring-sector block whose height varies from h0 at a0 to h1 at a1. */
function sector(wall: Geo, roof: Geo, r0: number, r1: number, a0: number, a1: number, z0: number, h0: number, h1: number, n: number) {
  const P = (r: number, a: number, z: number): V3 => [r * Math.cos(a), z, r * Math.sin(a)];
  for (let i = 0; i < n; i++) {
    const a = a0 + ((a1 - a0) * i) / n, b = a0 + ((a1 - a0) * (i + 1)) / n, ha = z0 + h0 + ((h1 - h0) * i) / n, hb = z0 + h0 + ((h1 - h0) * (i + 1)) / n, m = (a + b) / 2, o: V3 = [Math.cos(m), 0, Math.sin(m)];
    wall.quad(P(r1, a, z0), P(r1, b, z0), P(r1, b, hb), P(r1, a, ha), o);
    wall.quad(P(r0, a, z0), P(r0, b, z0), P(r0, b, hb), P(r0, a, ha), [-o[0], 0, -o[2]]);
    roof.quad(P(r1, a, ha), P(r1, b, hb), P(r0, b, hb), P(r0, a, ha), [0, 1, 0]);
  }
  wall.quad(P(r0, a0, z0), P(r1, a0, z0), P(r1, a0, z0 + h0), P(r0, a0, z0 + h0), [Math.sin(a0), 0, -Math.cos(a0)]);
  wall.quad(P(r0, a1, z0), P(r1, a1, z0), P(r1, a1, z0 + h1), P(r0, a1, z0 + h1), [-Math.sin(a1), 0, Math.cos(a1)]);
}

/** Sweeps an open cross-section (offset, height) along points; one material per strip. */
function sweep(k: Kit, pts: V3[], sec: (p: V3) => [number, number][], mats: string[]) {
  const rows = pts.map((p, i) => {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1, sx = (b[2] - a[2]) / l, sz = -(b[0] - a[0]) / l;
    return sec(p).map(([o, h]): V3 => [p[0] + sx * o, h, p[2] + sz * o]);
  });
  for (let i = 0; i + 1 < rows.length; i++) for (let j = 0; j < mats.length; j++) {
    const s0 = sec(pts[i])[j], s1 = sec(pts[i])[j + 1], a = pts[i], b = pts[i + 1], l = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1, rx = (b[2] - a[2]) / l, rz = -(b[0] - a[0]) / l;
    const dx = s1[0] - s0[0], dy = s1[1] - s0[1];
    k.to(mats[j]).quad(rows[i][j], rows[i][j + 1], rows[i + 1][j + 1], rows[i + 1][j], [-dy * rx, dx, -dy * rz]);
  }
}

function base(k: Kit) {
  const cb = k.to('betonClair'), vs = k.to('verre'), ja = k.to('jaune'), pv = k.to('dallage'), bs = k.to('sombre'), tg = k.to('toit'), vm = k.to('mural'), wh = k.to('blanc'), me = k.to('metal'), dr = k.to('flag'), tb = k.to('tissu'), pb = k.to('parasolB'), pr = k.to('parasolR'), la = k.to('lampe');
  cb.lathe([[40, -1.5], [40, 0.7]], 0, 0, 128);
  vs.lathe([[40, 0.7], [40, 4]], 0, 0, 128);
  for (let i = 0; i < 128; i++) { const a = (i / 128) * 2 * Math.PI; me.box(40.03 * Math.cos(a), 0.7, 40.03 * Math.sin(a), 0.12, 3.3, 0.12, -a, 15); }
  ja.lathe([[40, 4], [40, Z_SOCLE]], 0, 0, 128);
  pv.lathe([[40, Z_SOCLE], [27, Z_SOCLE]], 0, 0, 128);
  bs.lathe([[27, Z_SOCLE], [24, Z_SOCLE]], 0, 0, 128);
  const steps: [number, number][] = [[24, Z_SOCLE]];
  let r = 24, z = Z_SOCLE;
  for (let i = 0; i < 8; i++) { z += 0.3; steps.push([r, z]); r -= 0.6875; steps.push([r, z]); }
  steps.push([0, z]);
  pv.lathe(steps, 0, 0, 96);
  // Yellow parapet, open at the esplanade and the ramps
  const open: [number, number][] = [[90, 11], ...RAMPS.map(([a]): [number, number] => [a, 7.5])];
  for (let a = 0; a < 360; a += 2) { const mid = a + 1; if (open.every(([c, w]) => Math.abs((((mid - c + 180) % 360) + 360) % 360 - 180) > w)) sector(ja, ja, 39.6, 40, a * D, (a + 2) * D, Z_SOCLE, 0.95, 0.95, 1); }
  // Four yellow sail-shaped pavilions
  for (const [phi, sens] of [[45, -1], [135, 1], [225, -1], [315, 1]]) {
    const span = 11.5, a0 = (phi - span) * D, a1 = (phi + span) * D, hb = 2.8, hh = 10.5;
    sector(ja, tg, 28.5, 38.6, a0, a1, Z_SOCLE, sens < 0 ? hh : hb, sens < 0 ? hb : hh, 8);
    const hi = sens < 0 ? a0 : a1, lo = sens < 0 ? a1 : a0, d = sens < 0 ? -1 : 1, ts = lo === a1 ? 1 : -1;
    for (const rr of [31, 33.5, 36]) vs.box(rr * Math.cos(lo) - 0.1 * ts * Math.sin(lo), Z_SOCLE, rr * Math.sin(lo) + 0.1 * ts * Math.cos(lo), 2, 2.3, 0.12, -lo);
    const pp = (a: number, y: number): V3 => [38.75 * Math.cos(a), y, 38.75 * Math.sin(a)];
    const t3 = hi - d * 3 * D, ht = hb + (hh - hb) * (1 - Math.abs(t3 - hi) / Math.abs(a1 - a0));
    vm.triFlat(pp(hi - d * 1.5 * D, Z_SOCLE + 0.6), pp(hi - d * 8 * D, Z_SOCLE + 0.6), pp(t3, Z_SOCLE + ht * 0.8), [Math.cos(phi * D), 0, Math.sin(phi * D)]);
  }
  // North esplanade
  const pts: V3[] = [];
  for (let y = 39.4; y < 127.8; y += 8) pts.push([0, 0, y]);
  pts.push([0, 0, 127.8]);
  sweep(k, pts, (p) => { const zd = esplanadeZ(p[2]); return [[-7.3, -1], [-7.3, zd], [-7.3, zd + 0.75], [-6.9, zd + 0.75], [-6.9, zd], [6.9, zd], [6.9, zd + 0.75], [7.3, zd + 0.75], [7.3, zd], [7.3, -1]]; }, ['betonClair', 'jaune', 'jaune', 'jaune', 'dallage', 'jaune', 'jaune', 'jaune', 'betonClair']);
  for (let y = 46; y < 122; y += 7) for (const s of [-1, 1]) {
    const zd = esplanadeZ(y + 2.4), xi = s * 5.8, xo = s * 6.9;
    ja.quad([xi, zd + 0.45, y], [xo, zd + 1.05, y], [xo, zd + 1.05, y + 4.8], [xi, zd + 0.45, y + 4.8], [0, 1, 0]);
    ja.quad([xi, zd - 0.3, y], [xi, zd + 0.45, y], [xi, zd + 0.45, y + 4.8], [xi, zd - 0.3, y + 4.8], [-s, 0, 0]);
    for (const [yy, n] of [[y, -1], [y + 4.8, 1]]) ja.quad([xi, zd - 0.3, yy], [xo, zd - 0.3, yy], [xo, zd + 1.05, yy], [xi, zd + 0.45, yy], [0, 0, n]);
  }
  const rnd = new Rng(17);
  [52, 68, 84, 100, 116].forEach((y) => {
    for (const s of [-1, 1]) {
      const x = s * 5.4, zd = esplanadeZ(y), top = zd + 12.8, ph = rnd.next(), F = y >= 95 ? dr : tb;
      wh.lathe([[0.1, zd], [0.06, zd + 13], [0.12, zd + 13.1], [0, zd + 13.25]], x, y, 8);
      const nu = 10, id: number[] = [];
      for (let i = 0; i <= nu; i++) for (const v of [0, 1]) { const u = i / nu; id.push(F.vert([x + 0.08 + u * 3, top - (1 - v) * 2 - u * 0.12, y + 0.25 * Math.sin(2 * Math.PI * (u * 1.25 + ph)) * u], [0, 0, 1], u, v)); }
      for (let i = 0; i < nu; i++) { F.tri(id[i * 2], id[i * 2 + 2], id[i * 2 + 3]); F.tri(id[i * 2], id[i * 2 + 3], id[i * 2 + 1]); }
    }
  });
  for (const y of [60, 76, 92, 108, 124]) for (const s of [-1, 1]) { const zd = esplanadeZ(y); wh.cyl(s * 6.3, zd, y, 0.11, 8, 8, 0.08); la.box(s * 6.3, zd + 8, y, 0.5, 0.35, 0.5); }
  for (let i = 0; i < 14; i++) {
    const a = rnd.range(62, 118) * D, rr = rnd.range(19, 36);
    if (rr < 24.5) continue;
    const x = rr * Math.cos(a), y = rr * Math.sin(a);
    me.cyl(x, Z_SOCLE, y, 0.03, 2.3, 6);
    (rnd.next() < 0.8 ? pb : pr).lathe([[1.35, Z_SOCLE + 2.05], [0, Z_SOCLE + 2.55]], x, y, 12);
    (rnd.next() < 0.8 ? pb : pr).lathe([[0, Z_SOCLE + 2.53], [1.35, Z_SOCLE + 2.03]], x, y, 12);
  }
  // Four curved ramps down to the park
  for (const p of RAMP_POINTS) sweep(k, p, ([, h]) => [[-4.3 - 0.45 * h, -1], [-4.3, h + 1], [-4, h + 1], [-4, h], [4, h], [4, h + 1], [4.3, h + 1], [4.3 + 0.45 * h, -1]], ['betonClair', 'betonClair', 'betonClair', 'dallage', 'betonClair', 'betonClair', 'betonClair']);
}

function park(k: Kit) {
  const pv = k.to('dallage'), ea = k.to('eau'), cb = k.to('betonClair'), mn = k.to('fer');
  pv.lathe([[47, 0.09], [39.9, 0.09]], 0, 0, 96);
  pv.box(0, 0, -69, 3.2, 0.1, 46);
  const basin = (cx: number, cy: number, lx: number, ly: number, rot: number) => {
    const c = Math.cos(rot), s = Math.sin(rot), W = (u: number, v: number): V3 => [cx + u * c - v * s, 0.32, cy + u * s + v * c], e = 1.2;
    for (const [u, v, su, sv] of [[0, ly / 2 + e / 2, lx + 2 * e, e], [0, -ly / 2 - e / 2, lx + 2 * e, e], [lx / 2 + e / 2, 0, e, ly], [-lx / 2 - e / 2, 0, e, ly]]) { const p = W(u, v); cb.box(p[0], -0.5, p[2], su, 1, sv, -rot); }
    ea.quad(W(-lx / 2, -ly / 2), W(lx / 2, -ly / 2), W(lx / 2, ly / 2), W(-lx / 2, ly / 2), [0, 1, 0]);
  };
  basin(0, -101, 80, 16, 0);
  basin(-118, -12, 14, 36, -18 * D);
  basin(118, -12, 14, 36, 18 * D);
  // Wrought-iron fence, open to the north
  const N = 370, P = (i: number): V3 => [(PARK_A - 0.6) * Math.cos((i / N) * 2 * Math.PI), 0, (PARK_B - 0.6) * Math.sin((i / N) * 2 * Math.PI)];
  for (let i = 0; i < N; i++) {
    const a = P(i), b = P(i + 1);
    if (Math.abs(a[0]) < 9 && a[2] > 0) continue;
    mn.box(a[0], -0.5, a[2], 0.1, 2.8, 0.1, 0, 31);
    for (const h of [2.05, 0.35]) mn.beam([a[0], h, a[2]], [b[0], h, b[2]], 0.05);
    for (let q = 1; q < 7; q++) { const t = q / 7; mn.box(a[0] + (b[0] - a[0]) * t, 0.3, a[2] + (b[2] - a[2]) * t, 0.03, 1.9, 0.03, 0, 15); }
  }
  for (const s of [-1, 1]) cb.box(s * 9.5, -0.5, PARK_B - 0.6, 1, 3.7, 1);
}

/** Trees and palms of the park, relative to the tower axis: [kind, x, z, scale]. */
export function parkTrees(): ['shade' | 'mango' | 'palm' | 'bush', number, number, number][] {
  const rnd = new Rng(31), out: ['shade' | 'mango' | 'palm' | 'bush', number, number, number][] = [];
  const free = (x: number, y: number, m: number) => {
    if (Math.hypot(x, y) < 49 || (x / (PARK_A - 6)) ** 2 + (y / (PARK_B - 6)) ** 2 >= 1 || (Math.abs(x) < 15 && y > 30) || (Math.abs(x) < 7 && y > -95 && y < -40) || (Math.abs(x) < 50 && y > -116 && y < -86) || (Math.abs(Math.abs(x) - 118) < 16 && Math.abs(y + 12) < 28)) return false;
    return RAMP_POINTS.every((r) => r.every((p) => (p[0] - x) ** 2 + (p[2] - y) ** 2 >= m * m));
  };
  for (let tries = 0, n = 0; n < 110 && tries < 6000; tries++) {
    const t = rnd.range(0, 6.283), rho = rnd.next() < 0.75 ? rnd.range(0.55, 0.97) : rnd.range(0.35, 0.6), x = PARK_A * rho * Math.cos(t), y = PARK_B * rho * Math.sin(t);
    if (!free(x, y, 11)) continue;
    out.push([rnd.next() < 0.5 ? 'mango' : 'shade', x, y, rnd.range(0.75, 1.15)]);
    n++;
  }
  for (let j = 0; j < 40; j++) { const a = (2 * Math.PI * j) / 40 + 0.03, x = 51 * Math.cos(a), y = 51 * Math.sin(a); if (free(x, y, 7)) out.push(['palm', x, y, rnd.range(1, 1.5)]); }
  for (let y = -56; y > -90; y -= 8) for (const s of [-1, 1]) out.push(['palm', s * 5, y, rnd.range(0.9, 1.3)]);
  for (let y = 48; y < 124; y += 12) for (const s of [-1, 1]) out.push(['palm', s * 12.5, y, rnd.range(1, 1.4)]);
  for (let i = 0; i < 60; i++) { const a = rnd.range(0, 6.283), rr = rnd.range(41.5, 46), x = rr * Math.cos(a), y = rr * Math.sin(a); if (free(x * 1.2, y * 1.2, 6)) out.push(['bush', x, y, rnd.range(0.8, 1.5)]); }
  return out;
}
