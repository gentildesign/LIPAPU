import type { Kit, V3 } from '@/engine/Geo';

/**
 * Simplified architectural models of real Kinshasa landmarks, built on their mapped footprint. Local axes: x along the
 * façade, z towards the front, y up. Proportions come from public footprints; details are interpretations.
 */
export type MonumentBuilder = (k: Kit, w: number, d: number) => void;

const P = (x: number, y: number, z: number): V3 => [x, y, z];

/** Palais du Peuple: long white parliament building with a tall colonnade and monumental stairs. */
export const palais: MonumentBuilder = (k, w, d) => {
  const wh = k.to('betonClair'), gl = k.to('verre'), rf = k.to('toit'), st = k.to('dallage'), gold = k.to('jaune');
  const H = 27, W = w * 0.94, F = d * 0.22;
  st.box(0, -1, 0, w, 2.6, d);
  // Central body and lower wings
  wh.box(0, 1.6, -d * 0.12, W * 0.52, H - 4, d * 0.62);
  gl.box(0, 3, F - 3.6, W * 0.5, H - 7, 0.4);
  for (const s of [-1, 1]) {
    wh.box(s * W * 0.38, 1.6, -d * 0.12, W * 0.25, 17, d * 0.55);
    for (let i = 0; i < 9; i++) { const x = s * (W * 0.262 + i * ((W * 0.235) / 8)); wh.box(x, 1.6, d * 0.17, 0.9, 17, 1.6); }
    gl.box(s * W * 0.38, 3.2, d * 0.158, W * 0.24, 13.4, 0.3);
    rf.box(s * W * 0.38, 18.6, -d * 0.1, W * 0.265, 1.4, d * 0.6);
  }
  for (let i = 0; i < 22; i++) { const x = -W * 0.5 + (i + 0.5) * (W / 22), y = Math.abs(x) < W * 0.26 ? H - 6 : 14; gl.box(x, 4, -d * 0.12 - (Math.abs(x) < W * 0.26 ? d * 0.31 : d * 0.275), W / 34, y - 3, 0.4); }
  for (const s of [-1, 1]) for (let i = 0; i < 9; i++) gl.box(s * W * 0.505, 4, -d * 0.37 + i * d * 0.062, 0.4, 12, d * 0.036);
  // Colonnade under a deep overhanging roof
  const n = 14;
  for (let i = 0; i < n; i++) { const x = -W * 0.265 + (i / (n - 1)) * W * 0.53; wh.box(x, 1.6, F + 3.4, 1.5, H - 3.6, 1.5); }
  wh.box(0, H - 2, -d * 0.06, W * 0.58, 4, d * 0.78);
  gold.box(0, H + 0.2, F + 7.2, W * 0.582, 0.5, 0.3);
  rf.box(0, H + 2, -d * 0.1, W * 0.4, 3.4, d * 0.42);
  for (let i = 0; i < 9; i++) st.box(0, -1, F + 9 + i * 1.3, W * 0.46, 2.6 - i * 0.28, 1.4);
  for (const s of [-1, 1]) for (let i = 0; i < 5; i++) k.to('blanc').cyl(s * (W * 0.12 + i * 7), 0, d * 0.62, 0.09, 14, 6);
};

/** RTNC broadcasting tower: tall slab with a deep concrete grid over a wide studio podium. */
export const rtnc: MonumentBuilder = (k, w, d) => {
  const wh = k.to('betonClair'), gl = k.to('verre'), so = k.to('sombre');
  const F = 21, fh = 3.5, H = F * fh;
  wh.box(0, -1, 0, w * 2.1, 9, d * 1.9);
  gl.box(0, 2, 0, w * 2.12, 3, d * 1.92, 0, 15);
  gl.box(0, 8, 0, w * 0.9, H - 8, d * 0.72);
  for (let f = 2; f <= F; f++) wh.box(0, f * fh, 0, w * 0.96, 0.7, d * 0.82);
  for (let i = 0; i <= 10; i++) { const x = -w * 0.48 + (i / 10) * w * 0.96; for (const s of [-1, 1]) wh.box(x, 8, s * d * 0.4, 0.55, H - 8, 1.1); }
  for (const s of [-1, 1]) wh.box(s * w * 0.5, 0, 0, 2.6, H + 3, d * 0.86);
  so.box(0, H, 0, w * 0.5, 5, d * 0.5);
  const met = k.to('metal'), red = k.to('parasolR');
  for (let i = 0; i < 9; i++) { const a = 1.7 - i * 0.17, b = 1.53 - i * 0.17, y = H + 5 + i * 4.5, g = i % 2 ? red : met; for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) { g.beam(P(sx * a, y, sz * a), P(sx * b, y + 4.5, sz * b), 0.2); g.beam(P(sx * a, y, sz * a), P(-sx * b, y + 4.5, sz * b), 0.09); } }
  k.to('balise').sphere(P(0, H + 46, 0), 0.5, 8);
};

/** Stade des Martyrs: elliptical concrete bowl with raking columns, lit pitch and main-stand roof. */
export const martyrs: MonumentBuilder = (k, w, d) => {
  const co = k.to('beton'), se = k.to('gradins'), wh = k.to('betonClair'), N = 72, A = w * 0.47, B = d * 0.47, H = 24;
  const E = (t: number, r: number, y: number): V3 => P(Math.cos(t) * (A - r), y, Math.sin(t) * (B - r));
  for (let i = 0; i < N; i++) {
    const a = (i / N) * 2 * Math.PI, b = ((i + 1) / N) * 2 * Math.PI, m = (a + b) / 2, o: V3 = P(Math.cos(m), 0, Math.sin(m)), inn: V3 = P(-Math.cos(m), 1, -Math.sin(m));
    for (let s = 0; s < 14; s++) {
      const r0 = 1 + s * 2.6, r1 = r0 + 2.6, y0 = H - s * 1.62;
      if (s === 7) { wh.quad(E(a, r0, y0), E(b, r0, y0), E(b, r1, y0 - 1.6), E(a, r1, y0 - 1.6), inn); continue; }
      se.quad(E(a, r0, y0), E(b, r0, y0), E(b, r1, y0), E(a, r1, y0), P(0, 1, 0));
      se.quad(E(a, r1, y0), E(b, r1, y0), E(b, r1, y0 - 1.62), E(a, r1, y0 - 1.62), P(-o[0], 0, -o[2]));
    }
    co.quad(E(a, 0.2, H - 5), E(b, 0.2, H - 5), E(b, 0, H + 1.4), E(a, 0, H + 1.4), o);
    co.quad(E(a, 1, H), E(b, 1, H), E(b, 1, H + 1.4), E(a, 1, H + 1.4), P(-o[0], 0, -o[2]));
    co.quad(E(a, 0, H + 1.4), E(b, 0, H + 1.4), E(b, 1, H + 1.4), E(a, 1, H + 1.4), P(0, 1, 0));
    co.quad(E(a, 9, -1), E(b, 9, -1), E(b, 7, H - 9), E(a, 7, H - 9), o);
    co.beam(E(a, 1, -1), E(a, 0, H - 4), 0.9, 1.4);
    co.beam(E(a, 8, 8), E(a, 0.6, H - 5), 0.7);
    for (const y of [5.5, 11]) co.quad(E(a, 1, y), E(b, 1, y), E(b, 9, y), E(a, 9, y), P(0, 1, 0));
    // Roof over the main (long) side
    if (Math.abs(Math.sin(m)) > 0.72 && Math.sin(m) > 0) { wh.quad(E(a, -2, H + 11), E(b, -2, H + 11), E(b, 26, H + 8), E(a, 26, H + 8), P(0, 1, 0)); wh.quad(E(a, -2, H + 10.6), E(b, -2, H + 10.6), E(b, 26, H + 7.6), E(a, 26, H + 7.6), P(0, -1, 0)); co.beam(E(a, 0, H), E(a, -1, H + 10.8), 0.6); }
  }
  const pitch = k.to('pelouse'), tr = k.to('piste'), ln = k.to('blanc');
  tr.poly(Array.from({ length: 48 }, (_, i) => P(Math.cos((i / 48) * 6.2832) * (A - 38), 0.25, Math.sin((i / 48) * 6.2832) * (B - 38))), P(0, 1, 0));
  pitch.box(0, 0, 0, 106, 0.32, 69);
  for (const s of [-1, 1]) { ln.box(s * 52, 0.3, 0, 0.18, 0.05, 66); ln.box(0, 0.3, s * 33, 104, 0.05, 0.18); ln.box(s * 44, 0.3, 0, 0.18, 0.05, 32); for (const z of [-3.66, 3.66]) ln.box(s * 52.6, 0.3, z, 0.12, 2.44, 0.12); }
  ln.box(0, 0.3, 0, 0.18, 0.05, 66);
  for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) { const x = sx * A * 0.78, z = sz * B * 0.82; k.to('metal').cyl(x, 0, z, 0.7, 46, 10, 0.4); k.to('lampe').box(x, 44, z, 7, 5, 0.6, Math.atan2(-x, -z)); }
};

/** Other stadiums: low open terraces around a pitch. */
export const ground: MonumentBuilder = (k, w, d) => {
  const se = k.to('gradins'), L = Math.max(w, d), l = Math.min(w, d), sw = d > w;
  const B = (x: number, y: number, z: number, a: number, h: number, b: number, g = se) => (sw ? g.box(z, y, x, b, h, a) : g.box(x, y, z, a, h, b));
  B(0, 0, 0, L * 0.72, 0.25, l * 0.62, k.to('pelouse'));
  for (let s = 0; s < 6; s++) for (const e of [-1, 1]) B(0, 0, e * (l * 0.36 + s * 1.3), L * 0.6, 1 + s * 0.7, 1.3);
  B(0, 7.4, l * 0.42, L * 0.4, 0.25, 9, k.to('toit'));
};

/** Gare Centrale / de l'Est: cream modernist station with vertical fins, clock and train shed. */
export const gare: MonumentBuilder = (k, w, d) => {
  const wh = k.to('creme'), gl = k.to('verre'), rf = k.to('toit'), so = k.to('sombre');
  wh.box(0, -0.5, d * 0.22, w, 13, d * 0.42);
  gl.box(0, 1, d * 0.435, w * 0.94, 9.6, 0.3);
  for (let i = 0; i <= 24; i++) wh.box(-w * 0.47 + (i / 24) * w * 0.94, 0, d * 0.45, 0.55, 12.5, 1.5);
  wh.box(0, 12.5, d * 0.24, w * 1.03, 1.1, d * 0.5);
  wh.box(0, 0, d * 0.32, 17, 20, d * 0.24);
  so.box(0, 14.2, d * 0.443, 4.6, 4.6, 0.25);
  k.to('blanc').drum(P(0, 16.5, d * 0.446), P(0, 16.5, d * 0.446 + 0.25), [[0, 2], [1, 2], [1, 0]], 28);
  so.box(0, 16.5, d * 0.446 + 0.3, 0.16, 1.5, 0.08);
  so.box(0.5, 16.4, d * 0.446 + 0.3, 1, 0.16, 0.08);
  wh.box(0, 4.6, d * 0.53, 24, 0.5, 8);
  for (const s of [-1, 1]) for (const x of [5, 11]) wh.cyl(s * x, 0, d * 0.58, 0.3, 4.6, 10);
  for (const z of [-0.1, -0.32]) { rf.box(0, 7, d * z, w * 1.3, 0.35, d * 0.16); for (let i = 0; i < 9; i++) k.to('metal').cyl(-w * 0.6 + i * w * 0.15, 0, d * z, 0.16, 7, 8); k.to('dallage').box(0, 0, d * z, w * 1.3, 0.9, d * 0.11); }
};

/** Cathédrale Notre-Dame du Congo: long nave, side aisles, tall square bell tower. */
export const cathedrale: MonumentBuilder = (k, w, d) => {
  const wall = k.to('brique'), wh = k.to('creme'), rf = k.to('tuile'), gl = k.to('verre');
  const L = Math.max(w, d) * 0.5, s = Math.min(w, d) * 0.22, sw = d > w;
  const T = (x: number, y: number, z: number): V3 => (sw ? P(-z, y, x) : P(x, y, z));
  const B = (g: typeof wall, x: number, y: number, z: number, a: number, h: number, b: number) => (sw ? g.box(-z, y, x, b, h, a) : g.box(x, y, z, a, h, b));
  B(wall, 0, -0.5, 0, L * 2, 15, s * 2);
  for (const e of [-1, 1]) B(wall, -L * 0.06, -0.5, e * s * 1.4, L * 1.7, 7.5, s * 0.8);
  const roof = (z0: number, z1: number, y0: number, y1: number, l: number) => { for (const e of [-1, 1]) rf.quad(T(-l, y0, e * z0), T(l, y0, e * z0), T(l, y1, e * z1), T(-l, y1, e * z1), T(0, 1, e * 0.4)); };
  roof(s + 0.8, 0, 14.2, 21, L + 0.6);
  for (const x of [-L, L]) wall.triFlat(T(x, 14.5, -s), T(x, 14.5, s), T(x, 20.6, 0), T(Math.sign(x), 0, 0));
  roof(s * 1.95, s, 6.6, 9.6, L * 0.87);
  for (let i = 0; i < 9; i++) for (const e of [-1, 1]) { const x = -L * 0.8 + i * L * 0.18; B(gl, x, 10, e * s, 1.4, 3.4, 0.2); B(gl, x, 2, e * s * 1.8, 1.4, 3, 0.2); B(wh, x + L * 0.09, 0, e * s * 1.82, 0.6, 7, 0.7); }
  const tx = L * 0.92, tz = s * 1.75;
  B(wall, tx, -0.5, tz, 7, 34, 7);
  for (const y of [22, 27]) for (const a of [0, 1]) { B(gl, tx, y, tz, a ? 7.1 : 2.4, 3.6, a ? 2.4 : 7.1); }
  B(wh, tx, 33, tz, 7.8, 1, 7.8);
  for (const [ax, az] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) rf.triFlat(T(tx + (ax ? ax * 3.6 : -3.6), 34, tz + (az ? az * 3.6 : -3.6)), T(tx + (ax ? ax * 3.6 : 3.6), 34, tz + (az ? az * 3.6 : 3.6)), T(tx, 43, tz), T(ax, 0.4, az));
  k.to('metal').box(T(tx, 0, tz)[0], 43, T(tx, 0, tz)[2], 0.2, 3, 0.2);
  k.to('metal').box(T(tx, 0, tz)[0], 44.6, T(tx, 0, tz)[2], 1.4, 0.2, 0.2);
  B(wh, L + 0.3, 0, 0, 0.5, 9, 6);
  B(gl, L + 0.5, 9.5, 0, 0.3, 4, 4);
};

/** Covered market: rows of iron-roofed halls. The stalls between them are instanced props. */
export const market: MonumentBuilder = (k, w, d) => {
  const rf = k.to('tole'), po = k.to('metal'), sw = d > w, L = Math.max(w, d) * 0.84, l = Math.min(w, d), n = Math.max(1, Math.floor(l / 24));
  const T = (x: number, y: number, z: number): V3 => (sw ? P(-z, y, x) : P(x, y, z));
  for (let r = 0; r < n; r++) {
    const z = -l / 2 + (r + 0.5) * (l / n), hw = 6.2;
    for (const e of [-1, 1]) { rf.quad(T(-L / 2, 4, z + e * hw), T(L / 2, 4, z + e * hw), T(L / 2, 6.2, z), T(-L / 2, 6.2, z), T(0, 1, 0)); rf.quad(T(-L / 2, 3.95, z + e * hw), T(L / 2, 3.95, z + e * hw), T(L / 2, 6.15, z), T(-L / 2, 6.15, z), T(0, -1, 0)); }
    for (let x = -L / 2; x <= L / 2; x += 8) for (const e of [-1, 1]) { const q = T(x, 0, z + e * (hw - 0.5)); po.box(q[0], 0, q[2], 0.14, 4, 0.14, 0, 15); }
  }
};

export const MONUMENTS: Record<string, MonumentBuilder> = { palais, rtnc, martyrs, stadium: ground, gare, cathedrale, centenaire: cathedrale, market };
