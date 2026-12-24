// Checks that no parapet or deck edge stands in the way of a bus, on every Kinshasa line and on many random trips: node tools/qa/bridges.mjs
import fs from 'node:fs';
import zlib from 'node:zlib';
import { boot } from './node.mjs';
const { load, close } = await boot();
const { RoadNetwork } = await load('/src/world/RoadNetwork.ts'), { RoadField } = await load('/src/world/RoadField.ts'), { BusRoute } = await load('/src/missions/BusRoute.ts'), { MISSIONS } = await load('/src/missions/catalog.ts');
const meta = JSON.parse(fs.readFileSync('public/data/kinshasa/meta.json', 'utf8')), raw = zlib.gunzipSync(fs.readFileSync('public/data/kinshasa/roads.dat'));
const net = RoadNetwork.fromBinary(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength), meta.names);
const F = Object.create(RoadField.prototype); Object.assign(F, { net, height: () => 0, kerbs: true, skip: null });
const buf = () => ({ p: [], n: [], a: [], b: [], uv: [], i: [] }), cache = new Map();
const walls = (r, k) => {
  const key = r.id * 4096 + k; let w = cache.get(key);
  if (w) return w;
  cache.set(key, (w = []));
  if (!r.e || (r.e[k] < 0.05 && r.e[k + 1] < 0.05 && net.elev(r, k, 0.5) < 0.05)) return w;
  const D = buf(); F.segment(r, k, F.junctions(r), buf(), buf(), D, []);
  for (let i = 0; i < D.i.length; i += 3) {
    const [a, b, c] = [0, 1, 2].map((q) => D.i[i + q] * 3), P = (q) => [D.p[q], D.p[q + 1], D.p[q + 2]], v = [P(a), P(b), P(c)];
    if (Math.abs(D.n[a + 1]) > 0.3) continue;
    let bi = 0, bj = 1, bd = -1; for (const [m, n] of [[0, 1], [1, 2], [0, 2]]) { const d = Math.hypot(v[m][0] - v[n][0], v[m][2] - v[n][2]); if (d > bd) { bd = d; bi = m; bj = n; } }
    w.push([v[bi][0], v[bi][2], v[bj][0], v[bj][2], Math.min(v[0][1], v[1][1], v[2][1]), Math.max(v[0][1], v[1][1], v[2][1]), r.id]);
  }
  return w;
};
// The bus is a rigid box 12.2 m long standing along the line
const cut = (p, W, ax, az, bx, bz) => { const s = Math.sin(p.heading), c = Math.cos(p.heading), L = (x, z) => [(x - p.x) * c - (z - p.z) * s, (x - p.x) * s + (z - p.z) * c], [u0, v0] = L(ax, az), [u1, v1] = L(bx, bz); let t0 = 0, t1 = 1; for (const [a, d, m] of [[u0, u1 - u0, W], [v0, v1 - v0, 6.1]]) { if (Math.abs(d) < 1e-9) { if (Math.abs(a) > m) return false; continue; } let q = (-m - a) / d, r = (m - a) / d; if (q > r) [q, r] = [r, q]; t0 = Math.max(t0, q); t1 = Math.min(t1, r); } return t0 <= t1; };
const check = (R, name) => {
  const hits = []; let elevated = 0, low = 9;
  for (const p of R.pts) {
    if (p.e > 0.3) elevated++;
    net.forSegments(p.x, p.z, 12, (r, k) => { for (const [ax, az, bx, bz, y0, y1, id] of walls(r, k)) { if (y1 < p.e + 0.35 || y0 > p.e + 3) continue; let d = 9; for (const W of [2.6, 2.2, 1.9, 1.6, 1.3]) if (cut(p, W, ax, az, bx, bz)) d = W; low = Math.min(low, d); if (d <= 2.2) hits.push([Math.round(p.x), Math.round(p.z), Math.round(p.s), d.toFixed(2), p.road.id, id, p.e, y0, y1]); } });
  }
  const groups = []; for (const h of hits) { const g = groups[groups.length - 1]; if (g && h[2] - g.end < 25) { g.end = h[2]; g.min = Math.min(g.min, +h[3]); g.ids.add(h[5]); } else groups.push({ x: h[0], z: h[1], s: h[2], end: h[2], min: +h[3], on: h[4], lv: `bus ${h[6].toFixed(1)} wall ${h[7].toFixed(1)}..${h[8].toFixed(1)}`, ids: new Set([h[5]]) }); }
  if (name) console.log(`${name}: ${R.length.toFixed(0)} m, ${elevated * 3} m elevated, closest wall ${low.toFixed(2)} m, blocked ${groups.length} ${groups.slice(0, 12).map((g) => `[${g.x},${g.z} s${g.s}-${g.end} ${g.min.toFixed(2)} on ${g.on} wall ${[...g.ids].join('/')}]`).join(' ')}`);
  return { groups, elevated, len: R.length };
};
const w = { landmarks: meta.landmarks, stops: meta.stops, busSpawn: { x: -1420, z: 4560 } };
for (const m of MISSIONS.filter((m) => m.category === 'bus' && m.world === 'kinshasa')) check(BusRoute.build(net, m.bus.way(w), meta.stops, m.bus), m.id);
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, bad = new Map(); let trips = 0, km = 0, el = 0;
const t0 = Date.now(), big = net.roads.filter((r) => r.cls <= 2 && !r.tunnel && r.length > 60);
while (trips < 60 && Date.now() - t0 < 40000) { const a = big[(rnd() * big.length) | 0], b = big[(rnd() * big.length) | 0]; const R = BusRoute.build(net, [{ x: a.p[0], z: a.p[1] }, { x: b.p[0], z: b.p[1] }], meta.stops, { maxClass: 2, maxStops: 3 }); if (!R || R.length > 30000) continue; trips++; km += R.length / 1000; const c = check(R); el += c.elevated * 3; for (const g of c.groups) bad.set(`${Math.round(g.x / 40)},${Math.round(g.z / 40)}`, g); }
console.log(`random trips ${trips}, ${km.toFixed(0)} km, ${(el / 1000).toFixed(1)} km elevated, blocked places ${bad.size}`, [...bad.values()].slice(0, 14).map((g) => `[${g.x},${g.z} ${g.min.toFixed(2)} on ${g.on} wall ${[...g.ids].join('/')} ${g.lv}]`).join(' '));
// Heights along the worst places
for (const g of [...bad.values()].slice(0, +(process.argv[2] ?? 0))) { const seen = new Set(); console.log(`\nat ${g.x},${g.z}`); net.forSegments(g.x, g.z, 60, (r, k) => { if (!seen.has(r.id) && r.cls <= 5) { seen.add(r.id); const L = []; for (let i = 0; i < r.n.length; i++) if (Math.hypot(r.p[i * 2] - g.x, r.p[i * 2 + 1] - g.z) < 130) L.push(`(${(r.p[i * 2] - g.x).toFixed(0)},${(r.p[i * 2 + 1] - g.z).toFixed(0)} e${net.elev(r, Math.min(i, r.n.length - 2), i === r.n.length - 1 ? 1 : 0).toFixed(1)})`); console.log(`  ${r.id} w${r.width} l${r.lanes} cls${r.cls}${r.link ? 'L' : ''} ${r.bridge ? 'BRIDGE' + r.layer : ''} ${r.oneway ? '1way' : ''} ${L.join(' ')}`); } }); }
await close(); process.exit(0);
