// Shared helpers for the Kinshasa data build: projection, rasterising and distance fields.
export const LAT0 = -4.345, LON0 = 15.33;
export const MX = 111319.5 * Math.cos((LAT0 * Math.PI) / 180), MZ = 110574;
/** Local metres: x = east, z = north. */
export const toX = (lon) => (lon - LON0) * MX;
export const toZ = (lat) => (lat - LAT0) * MZ;

/** Even-odd fill of a set of closed edge loops into a grid. add(i, j) is called for every covered cell centre. */
export function fillEvenOdd(edges, g, add) {
  // g: {x0, z0, cell, w, h}
  const rows = Array.from({ length: g.h }, () => []);
  for (const [ax, az, bx, bz] of edges) {
    if (az === bz) continue;
    const lo = Math.min(az, bz), hi = Math.max(az, bz);
    const j0 = Math.max(0, Math.ceil((lo - g.z0) / g.cell - 0.5)), j1 = Math.min(g.h - 1, Math.ceil((hi - g.z0) / g.cell - 0.5) - 1);
    for (let j = j0; j <= j1; j++) {
      const z = g.z0 + (j + 0.5) * g.cell;
      rows[j].push(ax + ((bx - ax) * (z - az)) / (bz - az));
    }
  }
  for (let j = 0; j < g.h; j++) {
    const r = rows[j].sort((a, b) => a - b);
    for (let k = 0; k + 1 < r.length; k += 2) {
      const i0 = Math.max(0, Math.ceil((r[k] - g.x0) / g.cell - 0.5)), i1 = Math.min(g.w - 1, Math.ceil((r[k + 1] - g.x0) / g.cell - 0.5) - 1);
      for (let i = i0; i <= i1; i++) add(i, j);
    }
  }
}

/** Two-pass 8SSED distance (in cells) to the nearest cell where mask != inside. */
export function distanceTo(mask, w, h, value) {
  const INF = 1e6;
  const dx = new Float32Array(w * h).fill(INF), dy = new Float32Array(w * h).fill(INF);
  for (let i = 0; i < w * h; i++) if (mask[i] === value) dx[i] = dy[i] = 0;
  const cmp = (i, j, ox, oy) => {
    const x = i + ox, y = j + oy;
    if (x < 0 || y < 0 || x >= w || y >= h) return;
    const k = j * w + i, n = y * w + x;
    const nx = dx[n] + Math.abs(ox), ny = dy[n] + Math.abs(oy);
    if (nx * nx + ny * ny < dx[k] * dx[k] + dy[k] * dy[k]) { dx[k] = nx; dy[k] = ny; }
  };
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) { cmp(i, j, -1, 0); cmp(i, j, 0, -1); cmp(i, j, -1, -1); cmp(i, j, 1, -1); }
    for (let i = w - 1; i >= 0; i--) cmp(i, j, 1, 0);
  }
  for (let j = h - 1; j >= 0; j--) {
    for (let i = w - 1; i >= 0; i--) { cmp(i, j, 1, 0); cmp(i, j, 0, 1); cmp(i, j, -1, 1); cmp(i, j, 1, 1); }
    for (let i = 0; i < w; i++) cmp(i, j, -1, 0);
  }
  const d = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) d[i] = Math.hypot(dx[i], dy[i]);
  return d;
}

export function hash(n) {
  let h = Math.imul(n | 0, 0x27d4eb2d) ^ 0x9e3779b9;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
export const hash2 = (x, y, s = 0) => hash(Math.imul(x | 0, 73856093) ^ Math.imul(y | 0, 19349663) ^ Math.imul(s | 0, 83492791));
const fade = (t) => t * t * (3 - 2 * t);
export function noise2(x, y, s = 0) {
  const xi = Math.floor(x), yi = Math.floor(y), u = fade(x - xi), v = fade(y - yi);
  const a = hash2(xi, yi, s), b = hash2(xi + 1, yi, s), c = hash2(xi, yi + 1, s), d = hash2(xi + 1, yi + 1, s);
  return a + (b - a) * u + (c - a + (a - b - c + d) * u) * v;
}
export const fbm = (x, y, o, s = 0) => { let a = 1, r = 0, n = 0; for (let i = 0; i < o; i++) { r += a * noise2(x, y, s + i * 13); n += a; a *= 0.5; x = x * 2.03 + 5.1; y = y * 2.03 - 3.7; } return r / n; };
