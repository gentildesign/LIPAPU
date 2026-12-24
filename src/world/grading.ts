import { smoothstep } from '@/core/math';
import { inPoly, type AirportDef } from './Airport';
import type { HeightGrid } from './Terrain';

type P2 = [number, number];

const lo = (v: number[]) => v.reduce((a, b) => Math.min(a, b), 1e9), hi = (v: number[]) => v.reduce((a, b) => Math.max(a, b), -1e9);

/** Levels a disc of terrain and blends it into its surroundings. */
export function flatten(g: HeightGrid, x: number, z: number, r0: number, r1: number, y: number) {
  const i0 = Math.floor((x - r1 - g.x0) / g.cell), i1 = Math.ceil((x + r1 - g.x0) / g.cell), j0 = Math.floor((z - r1 - g.z0) / g.cell), j1 = Math.ceil((z + r1 - g.z0) / g.cell);
  for (let j = Math.max(0, j0); j <= Math.min(g.h - 1, j1); j++) for (let i = Math.max(0, i0); i <= Math.min(g.w - 1, i1); i++) {
    const t = smoothstep(r1, r0, Math.hypot(g.x0 + i * g.cell - x, g.z0 + j * g.cell - z)), k = j * g.w + i;
    if (g.data[k] > -0.5) g.data[k] += (y - g.data[k]) * t;
  }
}

const segDist = (x: number, z: number, a: P2, b: P2) => {
  const dx = b[0] - a[0], dz = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t);
};

/** Distance from a point to the nearest airfield surface; 0 on it. */
export function airfieldDistance(d: AirportDef, x: number, z: number, limit = 1e9): number {
  let best = limit;
  for (const r of d.runways) best = Math.min(best, Math.max(0, segDist(x, z, r.a, r.b) - r.width / 2));
  for (const l of d.taxi) for (let k = 0; k + 1 < l.length; k++) best = Math.min(best, Math.max(0, segDist(x, z, l[k], l[k + 1]) - 12));
  for (const l of d.stands) for (let k = 0; k + 1 < l.length; k++) best = Math.min(best, Math.max(0, segDist(x, z, l[k], l[k + 1]) - 6));
  for (const p of [...d.aprons, ...d.terminals, ...d.hangars]) {
    if (inPoly(p, x, z)) return 0;
    for (let k = 0; k < p.length; k++) best = Math.min(best, segDist(x, z, p[k], p[(k + 1) % p.length]));
  }
  return best;
}

/** Grades the whole airfield to one level so that no terrain triangle can rise through the paving. */
export function flattenAirfield(g: HeightGrid, d: AirportDef, r0 = 100, r1 = 330) {
  const xs = [...d.runways.flatMap((r) => [r.a[0], r.b[0]]), ...[...d.taxi, ...d.aprons, ...d.stands, ...d.terminals, ...d.hangars].flat().map((p) => p[0])];
  const zs = [...d.runways.flatMap((r) => [r.a[1], r.b[1]]), ...[...d.taxi, ...d.aprons, ...d.stands, ...d.terminals, ...d.hangars].flat().map((p) => p[1])];
  const i0 = Math.max(0, Math.floor((lo(xs) - r1 - g.x0) / g.cell)), i1 = Math.min(g.w - 1, Math.ceil((hi(xs) + r1 - g.x0) / g.cell));
  const j0 = Math.max(0, Math.floor((lo(zs) - r1 - g.z0) / g.cell)), j1 = Math.min(g.h - 1, Math.ceil((hi(zs) + r1 - g.z0) / g.cell));
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const s = airfieldDistance(d, g.x0 + i * g.cell, g.z0 + j * g.cell, r1);
    if (s >= r1) continue;
    const k = j * g.w + i;
    g.data[k] += (d.y - g.data[k]) * smoothstep(r1, r0, s);
  }
}

/** Fast lookup: true on or next to airfield paving. Rasterised once at 8 m. */
export function airfieldMask(d: AirportDef, margin: number): (x: number, z: number) => boolean {
  const all = [...d.runways.flatMap((r) => [r.a, r.b]), ...[...d.taxi, ...d.stands, ...d.aprons, ...d.terminals, ...d.hangars].flat()], xs = all.map((q) => q[0]), zs = all.map((q) => q[1]), x0 = lo(xs), x1 = hi(xs), z0 = lo(zs), z1 = hi(zs);
  const C = 8, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, R = Math.max(x1 - x0, z1 - z0) / 2 + 80, N = Math.ceil((2 * R) / C), m = new Uint8Array(N * N);
  const put = (x: number, z: number, rad: number) => {
    const i0 = Math.max(0, Math.floor((x - rad - cx + R) / C)), i1 = Math.min(N - 1, Math.floor((x + rad - cx + R) / C)), j0 = Math.max(0, Math.floor((z - rad - cz + R) / C)), j1 = Math.min(N - 1, Math.floor((z + rad - cz + R) / C));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (Math.hypot(cx - R + (i + 0.5) * C - x, cz - R + (j + 0.5) * C - z) < rad + C * 0.6) m[j * N + i] = 1;
  };
  const line = (l: P2[], hw: number) => { for (let k = 0; k + 1 < l.length; k++) { const L = Math.hypot(l[k + 1][0] - l[k][0], l[k + 1][1] - l[k][1]), n = Math.ceil(L / 8) || 1; for (let q = 0; q <= n; q++) put(l[k][0] + ((l[k + 1][0] - l[k][0]) * q) / n, l[k][1] + ((l[k + 1][1] - l[k][1]) * q) / n, hw + margin); } };
  for (const q of d.runways) line([q.a, q.b], q.width / 2 + 30);
  for (const l of d.taxi) line(l, 14);
  for (const l of d.stands) line(l, 14);
  for (const p of [...d.aprons, ...d.terminals, ...d.hangars]) {
    line([...p, p[0]], 2);
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (const q of p) { x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); z0 = Math.min(z0, q[1]); z1 = Math.max(z1, q[1]); }
    for (let x = x0; x <= x1; x += C) for (let z = z0; z <= z1; z += C) if (inPoly(p, x, z)) put(x, z, 1);
  }
  return (x, z) => { const i = Math.floor((x - cx + R) / C), j = Math.floor((z - cz + R) / C); return i >= 0 && j >= 0 && i < N && j < N && m[j * N + i] === 1; };
}

/** Keeps the approach to every runway end free of hills: the land stays below a gentle slope that starts at the threshold. */
export function clearApproaches(g: HeightGrid, d: AirportDef, reach = 12000) {
  for (const r of d.runways) for (const [t, o] of [[r.a, r.b], [r.b, r.a]] as const) {
    const L = Math.hypot(t[0] - o[0], t[1] - o[1]), ux = (t[0] - o[0]) / L, uz = (t[1] - o[1]) / L, w1 = 300 + reach * 0.06 + 500;
    const xs = [t[0], t[0] + ux * reach], zs = [t[1], t[1] + uz * reach];
    const i0 = Math.max(0, Math.floor((Math.min(...xs) - w1 - g.x0) / g.cell)), i1 = Math.min(g.w - 1, Math.ceil((Math.max(...xs) + w1 - g.x0) / g.cell)), j0 = Math.max(0, Math.floor((Math.min(...zs) - w1 - g.z0) / g.cell)), j1 = Math.min(g.h - 1, Math.ceil((Math.max(...zs) + w1 - g.z0) / g.cell));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const dx = g.x0 + i * g.cell - t[0], dz = g.z0 + j * g.cell - t[1], v = dx * ux + dz * uz, lat = Math.abs(dx * uz - dz * ux);
      if (v < 0 || v > reach) continue;
      const w = 300 + v * 0.06, cap = d.y + 4 + Math.max(0, v - 400) * 0.021 + Math.max(0, lat - w) * 0.75, k = j * g.w + i;
      if (g.data[k] > cap) g.data[k] = cap + (g.data[k] - cap) * smoothstep(reach * 0.8, reach, v);
    }
  }
}