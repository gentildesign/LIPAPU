import type { BuildingRec } from './Buildings';
import type { RoadNetwork } from './RoadNetwork';

type P = number[];

/** Keeps the part of a polygon (x,z pairs) where a*x + b*z <= c. */
function half(p: P, a: number, b: number, c: number): P {
  const out: P = [], n = p.length / 2;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, x0 = p[i * 2], z0 = p[i * 2 + 1], x1 = p[j * 2], z1 = p[j * 2 + 1], d0 = a * x0 + b * z0 - c, d1 = a * x1 + b * z1 - c;
    if (d0 <= 0) out.push(x0, z0);
    if (d0 * d1 < 0) { const t = d0 / (d0 - d1); out.push(x0 + (x1 - x0) * t, z0 + (z1 - z0) * t); }
  }
  return out;
}
export function area(p: P): number {
  let s = 0;
  for (let i = 0, n = p.length / 2; i < n; i++) { const j = (i + 1) % n; s += p[i * 2] * p[j * 2 + 1] - p[j * 2] * p[i * 2 + 1]; }
  return Math.abs(s) / 2;
}
const inside = (p: P, x: number, z: number) => {
  let r = false;
  for (let i = 0, n = p.length / 2, j = n - 1; i < n; j = i++) if (p[i * 2 + 1] > z !== p[j * 2 + 1] > z && x < ((p[j * 2] - p[i * 2]) * (z - p[i * 2 + 1])) / (p[j * 2 + 1] - p[i * 2 + 1]) + p[i * 2]) r = !r;
  return r;
};
/** Smallest distance between a segment and the outline of a polygon; 0 when they meet. */
function gap(p: P, ax: number, az: number, bx: number, bz: number): number {
  if (inside(p, ax, az) || inside(p, bx, bz)) return 0;
  const pt = (x: number, z: number, x0: number, z0: number, x1: number, z1: number) => { const dx = x1 - x0, dz = z1 - z0, t = Math.max(0, Math.min(1, ((x - x0) * dx + (z - z0) * dz) / (dx * dx + dz * dz || 1))); return Math.hypot(x - x0 - dx * t, z - z0 - dz * t); };
  const side = (x0: number, z0: number, x1: number, z1: number, x: number, z: number) => (x1 - x0) * (z - z0) - (z1 - z0) * (x - x0);
  let d = 1e9;
  for (let i = 0, n = p.length / 2; i < n; i++) {
    const j = (i + 1) % n, x0 = p[i * 2], z0 = p[i * 2 + 1], x1 = p[j * 2], z1 = p[j * 2 + 1];
    if (side(ax, az, bx, bz, x0, z0) * side(ax, az, bx, bz, x1, z1) < 0 && side(x0, z0, x1, z1, ax, az) * side(x0, z0, x1, z1, bx, bz) < 0) return 0;
    d = Math.min(d, pt(x0, z0, ax, az, bx, bz), pt(ax, az, x0, z0, x1, z1), pt(bx, bz, x0, z0, x1, z1));
  }
  return d;
}

/** Trims or removes buildings whose footprint reaches into a street, so that every carriageway is clear. */
export function clearStreets(list: BuildingRec[], roads: RoadNetwork): BuildingRec[] {
  const out: BuildingRec[] = [];
  for (const b of list) {
    const ca = Math.cos(b.ang), sa = Math.sin(b.ang), R = Math.hypot(b.w, b.d) / 2;
    let poly: P | null = null, keep = true, cuts = 0;
    const outline = (): P => {
      if (b.poly) return b.poly.map((v, i) => v + (i % 2 ? b.z : b.x));
      const w = b.w / 2, d = b.d / 2;
      return [[-w, -d], [w, -d], [w, d], [-w, d]].flatMap(([u, v]) => [b.x + u * ca - v * sa, b.z + u * sa + v * ca]);
    };
    roads.forSegments(b.x, b.z, R + 14, (r, k) => {
      if (!keep || r.cls > 5 || r.tunnel) return;
      const ax = r.p[k * 2], az = r.p[k * 2 + 1], bx = r.p[k * 2 + 2], bz = r.p[k * 2 + 3], L = Math.hypot(bx - ax, bz - az), m = r.width / 2 + (r.cls <= 3 ? 1.3 : 0.5);
      if (L < 0.1 || Math.min(ax, bx) > b.x + R + m || Math.max(ax, bx) < b.x - R - m || Math.min(az, bz) > b.z + R + m || Math.max(az, bz) < b.z - R - m) return;
      poly ??= outline();
      if (gap(poly, ax, az, bx, bz) >= m - 0.05) return;
      const nx = (bz - az) / L, nz = -(bx - ax) / L, c = nx * ax + nz * az, one = half(poly, nx, nz, c - m), two = half(poly, -nx, -nz, -c - m), A = one.length >= 6 ? area(one) : 0, B = two.length >= 6 ? area(two) : 0;
      if (Math.max(A, B) < 14) { keep = false; return; }
      poly = A >= B ? one : two;
      cuts++;
    });
    if (!keep) continue;
    if (cuts) {
      // New bounding box in the same orientation; a rectangle that stayed one keeps its roof and shop fronts
      const p = poly as unknown as P;
      let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9;
      for (let i = 0; i < p.length; i += 2) { const x = p[i] - b.x, z = p[i + 1] - b.z, u = x * ca + z * sa, v = -x * sa + z * ca; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
      const w = u1 - u0, d = v1 - v0, cu = (u0 + u1) / 2, cv = (v0 + v1) / 2, x = b.x + cu * ca - cv * sa, z = b.z + cu * sa + cv * ca;
      if (w < 2.5 || d < 2.5) continue;
      out.push({ ...b, x, z, w, d, poly: !b.poly && area(p) > w * d * 0.965 ? null : p.map((v, i) => v - (i % 2 ? z : x)) });
    } else out.push(b);
  }
  return out;
}
