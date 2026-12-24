// Converts the OSM extract + elevation mosaic into the compact files streamed by the game (public/data/kinshasa).
// Usage: node --max-old-space-size=12000 tools/build-kinshasa.mjs [all|data|ground]
import fs from 'node:fs';
import path from 'node:path';
import v8 from 'node:v8';
import zlib from 'node:zlib';
import sharp from 'sharp';
import { Worker, isMainThread, workerData, parentPort } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
import { CACHE } from './overpass.mjs';
import { toX, toZ, fillEvenOdd, distanceTo, hash, hash2, noise2, fbm } from './geo.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(HERE, '..', 'public', 'data', 'kinshasa');
const LEVEL = 266.5; // Congo river surface at Kinshasa, metres above sea level -> world y = 0
const HG = { x0: -32768, z0: -32768, cell: 64, w: 1025, h: 1025 };
const CITY = { x0: -16384, z0: -16384, x1: 16384, z1: 12288 };
const BT = 1024; // building tile size
const GT = 4096; // ground image tile size
export const CLASS = { motorway: 0, trunk: 0, primary: 1, secondary: 2, tertiary: 3, unclassified: 4, residential: 5, living_street: 5, service: 6, road: 5, track: 7, pedestrian: 6 };
const WIDTH = [15, 13, 10, 8, 6.5, 5.5, 4, 3.5];

const gz = (b) => zlib.gzipSync(b, { level: 9 });

if (isMainThread) await main();
else await bakeWorker();

async function main() {
  const mode = process.argv[2] || 'all';
  const t0 = Date.now();
  const lap = (m) => console.log(`${((Date.now() - t0) / 1000).toFixed(1)}s ${m}`);
  fs.mkdirSync(path.join(OUT, 'b'), { recursive: true });
  fs.mkdirSync(path.join(OUT, 'g'), { recursive: true });
  const D = v8.deserialize(fs.readFileSync(path.join(CACHE, 'kin-raw.v8')));
  { // Both banks of the Pool: append the Congo-Brazzaville extract, preferring complete copies of shared ways.
    const B = v8.deserialize(fs.readFileSync(path.join(CACHE, 'brz-raw.v8'))); const off = D.lat.length;
    const cat = (a, b) => { const o = new Float64Array(a.length + b.length); o.set(a); o.set(b, a.length); return o; };
    D.lat = cat(D.lat, B.lat); D.lon = cat(D.lon, B.lon); const have = new Map(D.ways.map((w, i) => [w.id, i]));
    for (const w of B.ways) { w.n = Array.from(w.n, (n) => n + off); w.brz = true; const i = have.get(w.id); if (i === undefined) D.ways.push(w); else if (w.n.length > D.ways[i].n.length) D.ways[i] = w; }
    const rids = new Set(D.rels.map((r) => r.id)); for (const r of B.rels) if (!rids.has(r.id)) D.rels.push(r); D.nodes.push(...B.nodes.filter((n) => n.tags.place && n.lat > -4.3));
  }
  const E = v8.deserialize(fs.readFileSync(path.join(CACHE, 'dem.v8')));
  const X = Float64Array.from(D.lon, toX), Z = Float64Array.from(D.lat, toZ);
  for (const w of D.ways) w.n = Array.from(w.n);
  const byId = new Map(D.ways.map((w) => [w.id, w]));
  lap('loaded');

  // ---------------------------------------------------------------- districts (communes)
  const ring = (rel) => {
    const segs = rel.m.filter((m) => m[1] !== 'inner').map((m) => byId.get(m[0])).filter(Boolean).map((w) => [...w.n]);
    if (!segs.length) return null;
    const out = segs.shift();
    while (segs.length) {
      const end = out[out.length - 1];
      let k = segs.findIndex((s) => s[0] === end || s[s.length - 1] === end);
      if (k < 0) {
        let best = 1e18; // tolerate small gaps at the data border
        segs.forEach((s, i) => { for (const q of [s[0], s[s.length - 1]]) { const d = (X[q] - X[end]) ** 2 + (Z[q] - Z[end]) ** 2; if (d < best) { best = d; k = i; } } });
      }
      const s = segs.splice(k, 1)[0];
      const d0 = (X[s[0]] - X[end]) ** 2 + (Z[s[0]] - Z[end]) ** 2, d1 = (X[s[s.length - 1]] - X[end]) ** 2 + (Z[s[s.length - 1]] - Z[end]) ** 2;
      if (d1 < d0) s.reverse();
      out.push(...s.slice(1));
    }
    return out.map((i) => [X[i], Z[i]]);
  };
  const simplify = (pts, tol, keep) => {
    const mark = new Uint8Array(pts.length); mark[0] = mark[pts.length - 1] = 1;
    if (keep) keep.forEach((k, i) => k && (mark[i] = 1));
    const st = []; let last = 0; for (let i = 1; i < pts.length; i++) if (mark[i]) { st.push([last, i]); last = i; }
    while (st.length) {
      const [a, b] = st.pop(); let m = 0, k = -1; const [ax, az] = pts[a], [bx, bz] = pts[b]; const l = Math.hypot(bx - ax, bz - az) || 1e-9;
      for (let i = a + 1; i < b; i++) { const d = l < 1e-6 ? Math.hypot(pts[i][0] - ax, pts[i][1] - az) : Math.abs((bx - ax) * (az - pts[i][1]) - (ax - pts[i][0]) * (bz - az)) / l; if (d > m) { m = d; k = i; } }
      if (m > tol) { mark[k] = 1; st.push([a, k], [k, b]); }
    }
    return mark;
  };
  const districts = [];
  for (const r of D.rels) if (r.tags.boundary === 'administrative' && r.tags.admin_level === '7' && r.tags.name && r.tags.name !== 'Maluku' && r.m.some((m) => byId.get(m[0]) && !byId.get(m[0]).brz)) {
    const p = ring(r); if (!p) continue;
    const mk = simplify(p, 25); districts.push({ name: r.tags.name, p: p.filter((_, i) => mk[i]).map((q) => [Math.round(q[0]), Math.round(q[1])]) });
  }
  const inPoly = (p, x, z) => { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) if (p[i][1] > z !== p[j][1] > z && x < ((p[j][0] - p[i][0]) * (z - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0]) c = !c; return c; };
  // Raster of district ids, 64 m cells over the city box
  const DG = { x0: CITY.x0, z0: CITY.z0, cell: 64, w: 512, h: 448 };
  const dist = new Uint8Array(DG.w * DG.h).fill(255);
  districts.forEach((d, k) => { const e = d.p.map((a, i) => { const b = d.p[(i + 1) % d.p.length]; return [a[0], a[1], b[0], b[1]]; }); fillEvenOdd(e, DG, (i, j) => { if (dist[j * DG.w + i] === 255) dist[j * DG.w + i] = k; }); });
  const districtAt = (x, z) => { const i = Math.floor((x - DG.x0) / 64), j = Math.floor((z - DG.z0) / 64); return i < 0 || j < 0 || i >= DG.w || j >= DG.h ? 255 : dist[j * DG.w + i]; };
  const dName = (x, z) => districts[districtAt(x, z)]?.name ?? '';
  lap(`${districts.length} districts: ${districts.map((d) => d.name).join(', ')}`);

  // ---------------------------------------------------------------- water mask at 16 m
  const WG = { x0: -32768, z0: -32768, cell: 16, w: 4096, h: 4096 };
  const water = new Uint8Array(WG.w * WG.h);
  const wayEdges = (w, out) => { for (let i = 0; i + 1 < w.n.length; i++) out.push([X[w.n[i]], Z[w.n[i]], X[w.n[i + 1]], Z[w.n[i + 1]]]); };
  for (const r of D.rels) if (r.tags.natural === 'water' && r.id !== 3368 && r.id !== 8563 && r.m.every((m) => byId.has(m[0]))) { const e = []; for (const m of r.m) wayEdges(byId.get(m[0]), e); fillEvenOdd(e, WG, (i, j) => { water[j * WG.w + i] = 1; }); }
  for (const id of [3368, 8563]) { const rr = D.rels.find((q) => q.id === id); console.log('  river', id, rr.m.filter((m) => byId.has(m[0])).length + '/' + rr.m.length); const r = D.rels.find((q) => q.id === id); const e = []; for (const m of r.m) if (byId.has(m[0])) wayEdges(byId.get(m[0]), e); fillEvenOdd(e, WG, (i, j) => { water[j * WG.w + i] = 1; }); }
  for (const w of D.ways) if (w.tags.natural === 'water' && w.n[0] === w.n[w.n.length - 1] && w.n.length > 8) { const e = []; wayEdges(w, e); fillEvenOdd(e, WG, (i, j) => { water[j * WG.w + i] = 1; }); }
  const N = 2 ** E.Z;
  const demAt = (x, z) => {
    const lon = x / (111319.5 * Math.cos((-4.345 * Math.PI) / 180)) + 15.33, lat = z / 110574 - 4.345;
    const px = (((lon + 180) / 360) * N - E.x0) * 256 - 0.5, py = (((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * N - E.y0) * 256 - 0.5;
    const i = Math.max(0, Math.min(E.w - 2, Math.floor(px))), j = Math.max(0, Math.min(E.h - 2, Math.floor(py))), u = px - i, v = py - j;
    const k = j * E.w + i, d = E.dem; return (d[k] * (1 - u) + d[k + 1] * u) * (1 - v) + (d[k + E.w] * (1 - u) + d[k + E.w + 1] * u) * v;
  };
  // West of the Pool the river relation is cut at the border: complete the rapids from elevation.
  for (let j = 0; j < WG.h; j++) for (let i = 0; i < 1400; i++) { const x = WG.x0 + (i + 0.5) * 16, z = WG.z0 + (j + 0.5) * 16; if (x < -10600 && z < 4500 && demAt(x, z) < 266 + (x + 10600) * 0.0011) water[j * WG.w + i] = 1; }
  for (let j = 3700; j < WG.h; j++) for (let i = 3000; i < 3800; i++) { const x = WG.x0 + (i + 0.5) * 16, z = WG.z0 + (j + 0.5) * 16; if (demAt(x, z) < 269) water[j * WG.w + i] = 1; }
  // Only the river stands at y = 0. Ponds, basins and hill lakes keep their own ground level: they are painted, not dug.
  const river = new Uint8Array(water.length);
  {
    const seen = new Uint8Array(water.length), st = new Int32Array(water.length); let kept = 0, ponds = 0;
    for (let s = 0; s < water.length; s++) {
      if (!water[s] || seen[s]) continue;
      let n = 0, h = 0; st[h++] = s; seen[s] = 1;
      while (n < h) { const k = st[n++], i = k % WG.w; for (const q of [i ? k - 1 : -1, i < WG.w - 1 ? k + 1 : -1, k - WG.w, k + WG.w]) if (q >= 0 && q < water.length && water[q] && !seen[q]) { seen[q] = 1; st[h++] = q; } }
      if (h > 4000) { kept++; for (let k = 0; k < h; k++) river[st[k]] = 1; } else ponds++;
    }
    console.log(`  water: ${kept} river bodies, ${ponds} ponds kept at ground level`);
  }
  const dW = distanceTo(river, WG.w, WG.h, 0), dL = distanceTo(river, WG.w, WG.h, 1), dP = distanceTo(water, WG.w, WG.h, 1);
  const shore = (x, z) => { // >0 on land (metres to water), <0 in water
    const i = Math.max(0, Math.min(WG.w - 1, Math.floor((x - WG.x0) / 16))), j = Math.max(0, Math.min(WG.h - 1, Math.floor((z - WG.z0) / 16)));
    const k = j * WG.w + i; return (dL[k] - dW[k]) * 16;
  };
  const pond = (x, z) => dP[Math.max(0, Math.min(WG.h - 1, Math.floor((z - WG.z0) / 16))) * WG.w + Math.max(0, Math.min(WG.w - 1, Math.floor((x - WG.x0) / 16)))] * 16;
  lap('water');

  // ---------------------------------------------------------------- terrain
  const H = new Float32Array(HG.w * HG.h);
  for (let j = 0; j < HG.h; j++) for (let i = 0; i < HG.w; i++) {
    const x = HG.x0 + i * 64, z = HG.z0 + j * 64; let s = 0, n = 0;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { s += demAt(x + a * 28, z + b * 28); n++; }
    H[j * HG.w + i] = s / n;
  }
  const blur = (src) => { const o = new Float32Array(src.length); for (let j = 0; j < HG.h; j++) for (let i = 0; i < HG.w; i++) { let s = 0, n = 0; for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const x = i + a, y = j + b; if (x < 0 || y < 0 || x >= HG.w || y >= HG.h) continue; const w = (2 - Math.abs(a)) * (2 - Math.abs(b)); s += src[y * HG.w + x] * w; n += w; } o[j * HG.w + i] = s / n; } return o; };
  let S = blur(blur(H));
  for (let j = 0; j < HG.h; j++) for (let i = 0; i < HG.w; i++) { const k = j * HG.w + i; const x = HG.x0 + i * 64, z = HG.z0 + j * 64; const urban = x > CITY.x0 && x < CITY.x1 && z > CITY.z0 && z < CITY.z1; H[k] = (urban ? S[k] : H[k] * 0.6 + S[k] * 0.4) - LEVEL; }
  // Airports: level strips.
  const airports = [];
  const flat = (name, a, b, y, half, over, blend) => {
    const ax = toX(a[1]), az = toZ(a[0]), bx = toX(b[1]), bz = toZ(b[0]); const L = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / L, uz = (bz - az) / L;
    for (let j = 0; j < HG.h; j++) for (let i = 0; i < HG.w; i++) {
      const x = HG.x0 + i * 64 - ax, z = HG.z0 + j * 64 - az; const s = x * ux + z * uz, t = x * uz - z * ux;
      const ds = Math.max(-over - s, s - L - over, 0), dt = Math.max(-half[0] - t, t - half[1], 0); const d = Math.hypot(ds, dt);
      if (d < blend) { const f = d / blend, w = 1 - f * f * (3 - 2 * f); const k = j * HG.w + i; H[k] = H[k] * (1 - w) + y * w; }
    }
    airports.push({ name, ax, az, bx, bz, y });
  };
  const rw = (la, lo) => { const x = toX(lo), z = toZ(la); return demAt(x, z) - LEVEL; };
  const yN = (rw(-4.3969, 15.4271) + rw(-4.3743, 15.4622) + rw(-4.386, 15.4445)) / 3, yD = (rw(-4.3289, 15.321) + rw(-4.3244, 15.3338)) / 2;
  flat("N'Djili International", [-4.3969378, 15.4271141], [-4.3743462, 15.4622096], yN, [900, 260], 450, 420);
  flat('Ndolo', [-4.3289033, 15.3209502], [-4.324383, 15.3338381], yD, [260, 260], 120, 220);
  // Shoreline: the ground crosses y = 0 exactly where the mapped bank is.
  for (let j = 0; j < HG.h; j++) for (let i = 0; i < HG.w; i++) {
    const k = j * HG.w + i, s = shore(HG.x0 + i * 64, HG.z0 + j * 64);
    if (s <= 0) H[k] = Math.max(-9, s * 0.05) - 0.05;
    else H[k] = Math.max(Math.min(Math.max(H[k], 1.6), 0.1 + s * 0.07), 0.12 + Math.min(s, 40) * 0.035);
  }
  const heightAt = (x, z) => { const u = (x - HG.x0) / 64, v = (z - HG.z0) / 64, i = Math.max(0, Math.min(HG.w - 2, Math.floor(u))), j = Math.max(0, Math.min(HG.h - 2, Math.floor(v))), a = u - i, b = v - j, k = j * HG.w + i; return (H[k] * (1 - a) + H[k + 1] * a) * (1 - b) + (H[k + HG.w] * (1 - a) + H[k + HG.w + 1] * a) * b; };
  {
    // Row-delta coded int16 decimetres, split into byte planes: compresses far better than raw floats.
    const q = new Int16Array(HG.w * HG.h); for (let i = 0; i < q.length; i++) q[i] = Math.round(H[i] * 20);
    const lo = Buffer.alloc(q.length), hi = Buffer.alloc(q.length);
    for (let j = 0; j < HG.h; j++) { let p = 0; for (let i = 0; i < HG.w; i++) { const k = j * HG.w + i; const d = (q[k] - p) & 0xffff; p = q[k]; lo[k] = d & 255; hi[k] = d >> 8; } }
    const f = gz(Buffer.concat([lo, hi])); fs.writeFileSync(path.join(OUT, 'height.dat'), f); fs.writeFileSync(path.join(CACHE, 'height-raw.dat'), f); lap(`height ${(f.length / 1e6).toFixed(2)}MB  N'Djili y=${yN.toFixed(1)} Ndolo y=${yD.toFixed(1)}`);
  }

  // ---------------------------------------------------------------- roads
  const useCount = new Map();
  const roadsRaw = D.ways.filter((w) => w.tags.highway && CLASS[w.tags.highway.replace('_link', '')] !== undefined && w.n.length > 1 && w.tags.area !== 'yes');
  for (const w of roadsRaw) w.n.forEach((n, i) => useCount.set(n, (useCount.get(n) || 0) + (i === 0 || i === w.n.length - 1 ? 1 : 2)));
  const names = ['']; const nameIdx = new Map([['', 0]]);
  const recs = [];
  const inCity = (x, z, m = 0) => x > CITY.x0 - m && x < CITY.x1 + m && z > CITY.z0 - m && z < CITY.z1 + m;
  for (const w of roadsRaw) {
    const link = w.tags.highway.endsWith('_link'); const cls = CLASS[w.tags.highway.replace('_link', '')];
    const mid = w.n[w.n.length >> 1];
    if (!inCity(X[mid], Z[mid], cls <= 3 ? 14000 : 0)) continue;
    if (Math.abs(X[mid]) > 32000 || Math.abs(Z[mid]) > 32000) continue;
    const pts = w.n.map((n) => [X[n], Z[n]]);
    const mk = simplify(pts, cls <= 3 ? 0.25 : 0.6, w.n.map((n) => (useCount.get(n) || 0) > 1));
    const p = pts.filter((_, i) => mk[i]);
    const name = w.tags.name || ''; if (!nameIdx.has(name)) { nameIdx.set(name, names.length); names.push(name); }
    const lanes = Math.min(8, parseInt(w.tags.lanes) || 0);
    let width = parseFloat(w.tags.width) || (lanes ? lanes * 3.3 + 1 : WIDTH[cls] * (w.tags.oneway === 'yes' && cls <= 2 ? 0.72 : 1) * (link ? 0.62 : 1));
    width = Math.max(3, Math.min(30, width));
    const surf = w.tags.surface || ''; const paved = /asphalt|paved|concrete|paving/.test(surf) && !/unpaved/.test(surf) ? 1 : surf ? 0 : cls <= 3 ? 1 : 0;
    const one = w.tags.oneway === 'yes' || w.tags.junction === 'roundabout' || cls === 0 && w.tags.highway === 'motorway' ? 1 : 0;
    recs.push({ cls, link, name: nameIdx.get(name), width, lanes, paved, one, rb: w.tags.junction === 'roundabout' ? 1 : 0, bridge: w.tags.bridge && w.tags.bridge !== 'no' ? 1 : 0, tunnel: w.tags.tunnel === 'yes' ? 1 : 0, layer: Math.max(-2, Math.min(3, parseInt(w.tags.layer) || 0)), p });
  }
  recs.sort((a, b) => a.cls - b.cls);
  {
    const head = [], first = [], delta = [];
    for (const r of recs) {
      head.push(r.cls, (r.link ? 1 : 0) | (r.paved << 1) | (r.one << 2) | (r.rb << 3) | (r.bridge << 4) | (r.tunnel << 5), Math.round(r.width * 8), r.lanes, r.layer + 8, r.name & 255, r.name >> 8, r.p.length & 255, r.p.length >> 8);
      let px = 0, pz = 0;
      r.p.forEach((q, i) => { const x = Math.round(q[0] * 10), z = Math.round(q[1] * 10); if (!i) first.push(x, z); else { let dx = x - px, dz = z - pz; if (Math.abs(dx) > 32000 || Math.abs(dz) > 32000) throw new Error('segment too long'); delta.push(dx, dz); } px = x; pz = z; });
    }
    const hb = Buffer.alloc(12); hb.writeUInt32LE(recs.length, 0); hb.writeUInt32LE(delta.length, 4);
    const nd = delta.length / 2; const pl = Buffer.alloc(nd * 4);
    for (let i = 0; i < nd; i++) { const a = delta[i * 2] & 0xffff, b = delta[i * 2 + 1] & 0xffff; pl[i] = a & 255; pl[nd + i] = a >> 8; pl[nd * 2 + i] = b & 255; pl[nd * 3 + i] = b >> 8; }
    const hs = Buffer.alloc(recs.length * 9); for (let i = 0; i < recs.length; i++) for (let k = 0; k < 9; k++) hs[k * recs.length + i] = head[i * 9 + k];
    const f = gz(Buffer.concat([hb, hs, Buffer.from(Int32Array.from(first).buffer), pl])); fs.writeFileSync(path.join(OUT, 'roads.dat'), f);
    lap(`${recs.length} roads, ${nd} segments, ${(f.length / 1e6).toFixed(2)}MB, bridges ${recs.filter((r) => r.bridge).length}`);
  }
  // Distance to major roads (8 m grid) for shopfronts and building height hints
  const RG = { x0: CITY.x0, z0: CITY.z0, cell: 8, w: 4096, h: 3584 };
  const major = new Uint8Array(RG.w * RG.h);
  const mark = (r, v) => { for (let i = 0; i + 1 < r.p.length; i++) { const [ax, az] = r.p[i], [bx, bz] = r.p[i + 1]; const L = Math.hypot(bx - ax, bz - az), n = Math.ceil(L / 6) + 1; for (let k = 0; k <= n; k++) { const a = Math.floor((ax + ((bx - ax) * k) / n - RG.x0) / 8), b = Math.floor((az + ((bz - az) * k) / n - RG.z0) / 8); if (a >= 0 && b >= 0 && a < RG.w && b < RG.h) major[b * RG.w + a] = v; } } };
  for (const r of recs) if (r.cls <= 3) mark(r, 1);
  const dMaj = distanceTo(major, RG.w, RG.h, 1); const majorDist = (x, z) => { const i = Math.floor((x - RG.x0) / 8), j = Math.floor((z - RG.z0) / 8); return i < 0 || j < 0 || i >= RG.w || j >= RG.h ? 999 : dMaj[j * RG.w + i] * 8; };
  const juin = recs.filter((r) => /30 Juin/i.test(names[r.name])); const juinDist = (x, z) => { let m = 1e9; for (const r of juin) for (const q of r.p) { const d = (q[0] - x) ** 2 + (q[1] - z) ** 2; if (d < m) m = d; } return Math.sqrt(m); };

  // ---------------------------------------------------------------- buildings
  const LANDMARK = new Map(Object.entries({ 57890331: 'echangeur', 57358777: 'gare', 4714517: 'rtnc', 4714383: 'cathedrale', 37365312: 'centenaire', 37631740: 'royal', 60964206: 'x', r7335461: 'palais', r2744501: 'pullman', r10927687: 'banque', r11355529: 'poste', r2501887: 'martyrs' }).map(([k, v]) => [k, v]));
  const landmarks = [];
  const tiles = new Map(); const polys = new Map(); let count = 0, skipped = 0;
  const obb = (P) => { // minimum-area rectangle over edge directions
    let best = null;
    for (let i = 0; i + 1 < P.length; i++) {
      const dx = P[i + 1][0] - P[i][0], dz = P[i + 1][1] - P[i][1], l = Math.hypot(dx, dz); if (l < 0.6) continue; const ux = dx / l, uz = dz / l;
      let a0 = 1e9, a1 = -1e9, b0 = 1e9, b1 = -1e9; for (const [x, z] of P) { const a = x * ux + z * uz, b = -x * uz + z * ux; if (a < a0) a0 = a; if (a > a1) a1 = a; if (b < b0) b0 = b; if (b > b1) b1 = b; }
      const A = (a1 - a0) * (b1 - b0); if (!best || A < best.A) { const ca = (a0 + a1) / 2, cb = (b0 + b1) / 2; best = { A, x: ca * ux - cb * uz, z: ca * uz + cb * ux, w: a1 - a0, d: b1 - b0, ang: Math.atan2(uz, ux) }; }
    }
    return best;
  };
  const area = (P) => { let a = 0; for (let i = 0; i + 1 < P.length; i++) a += P[i][0] * P[i + 1][1] - P[i + 1][0] * P[i][1]; return a / 2; };
  const all = [];
  for (const r of D.rels) if (r.tags.building && r.tags.building !== 'no') { const g = ring(r); if (!g || g.length < 4) continue; if (Math.hypot(g[0][0] - g[g.length - 1][0], g[0][1] - g[g.length - 1][1]) > 5) continue; const outer = r.m.find((m) => m[1] === 'outer' && byId.has(m[0])); if (outer && r.m.filter((m) => m[1] === 'outer').length === 1) { const w = byId.get(outer[0]); w.tags = { ...w.tags, ...r.tags }; w.rel = r.id; } }
  for (const w of D.ways) {
    if (!w.tags.building || w.tags.building === 'no' || w.n.length < 4) continue;
    const x0 = X[w.n[0]], z0 = Z[w.n[0]]; if (!inCity(x0, z0, -30)) continue;
    const P = w.n.map((n) => [X[n], Z[n]]); const o = obb(P); if (!o) { skipped++; continue; }
    const A = Math.abs(area(P)); if (A < 9 || o.w > 400 || o.d > 400) { skipped++; continue; }
    const lk = LANDMARK.get(String(w.id)) ?? LANDMARK.get('r' + w.rel); if (lk) { landmarks.push({ id: lk, name: w.tags.name, x: +o.x.toFixed(1), z: +o.z.toFixed(1), w: +o.w.toFixed(1), d: +o.d.toFixed(1), ang: +o.ang.toFixed(4) }); if (lk !== 'x' && lk !== 'banque' && lk !== 'poste') continue; }
    const dn = dName(o.x, o.z), T = w.tags, u = hash(w.id), md = majorDist(o.x, o.z); let lv = parseFloat(T['building:levels']) || 0; if (lv > 40) lv = 0;
    const jd = dn === 'Gombe' || dn === 'Lingwala' || dn === 'Kintambo' ? juinDist(o.x, o.z) : 1e9;
    if (!lv) {
      if (dn === 'Gombe') { if (jd < 95 && A > 260) lv = 4 + Math.floor(u * u * 11); else if (A > 900) lv = 2 + Math.floor(u * 6); else if (A > 260) lv = 1 + Math.floor(u * 4); else lv = u > 0.8 ? 2 : 1; }
      else if (A > 1400) lv = u > 0.75 ? 2 : 1; else if (A > 230) lv = md < 45 ? 1 + Math.floor(u * 3.6) : u > 0.7 ? 2 : 1; else if (md < 30 && A > 90) lv = u > 0.62 ? 2 : 1; else lv = u > 0.965 ? 2 : 1;
    }
    let type = 0;
    const industrial = dn === 'Limete' && z0 > toZ(-4.372);
    if (/church|cathedral|chapel|mosque|temple/.test(T.building) || (T.amenity === 'place_of_worship' && A > 180)) type = 6;
    else if (lv >= 6) type = u > 0.5 ? 3 : 4;
    else if (T.building === 'school' || T.amenity === 'school') type = 7;
    else if (A > 700 && lv <= 2 && (industrial || /warehouse|industrial|hangar/.test(T.building))) type = 5;
    else if (md < 34 && (A > 60 || lv > 1)) type = 2;
    else if (lv >= 2 || A > 420) type = 1;
    count++;
    const rect = A / o.A; const poly = A > 330 && rect < 0.86 && P.length > 5;
    const tx = Math.floor((o.x - CITY.x0) / BT), tz = Math.floor((o.z - CITY.z0) / BT); if (tx < 0 || tz < 0 || tx >= 32 || tz >= 28) continue;
    const key = tx + '_' + tz; if (!tiles.has(key)) { tiles.set(key, []); polys.set(key, []); }
    let ang = o.ang; while (ang < 0) ang += Math.PI; while (ang >= Math.PI) ang -= Math.PI;
    const b = { x: o.x - CITY.x0 - tx * BT, z: o.z - CITY.z0 - tz * BT, w: o.w, d: o.d, ang, lv: Math.max(1, Math.min(40, Math.round(lv))), type, poly: 0, A };
    if (poly) { let Q = P.slice(0, -1); if (area(P) < 0) Q.reverse(); const mk = simplify([...Q, Q[0]], 0.5); Q = Q.filter((_, i) => mk[i]); if (Q.length >= 4 && Q.length < 120) { b.poly = 1; polys.get(key).push([b, Q.map((q) => [q[0] - o.x, q[1] - o.z])]); } }
    tiles.get(key).push(b); all.push(o.x, o.z, o.w, o.d, o.ang, b.lv, u, type);
  }
  // ---- Fictional infill: streets mapped in OSM whose plots have no mapped houses yet. Flag 0x40 marks them.
  const OG = { x0: CITY.x0, z0: CITY.z0, cell: 4, w: 8192, h: 7168 }; const occ = new Uint8Array(OG.w * OG.h);
  const stampBox = (x, z, hw, hd, a, v) => { const ca = Math.cos(a), sa = Math.sin(a), R = Math.hypot(hw, hd); for (let j = Math.max(0, Math.floor((z - R - OG.z0) / 4)); j <= Math.min(OG.h - 1, Math.floor((z + R - OG.z0) / 4)); j++) for (let i = Math.max(0, Math.floor((x - R - OG.x0) / 4)); i <= Math.min(OG.w - 1, Math.floor((x + R - OG.x0) / 4)); i++) { const px = OG.x0 + (i + 0.5) * 4 - x, pz = OG.z0 + (j + 0.5) * 4 - z; if (Math.abs(px * ca + pz * sa) <= hw && Math.abs(-px * sa + pz * ca) <= hd) { if (v === 2) { if (occ[j * OG.w + i]) return false; } else occ[j * OG.w + i] = 1; } } return true; };
  const cov = new Float32Array(1024 * 896); for (let k = 0; k < all.length; k += 8) { stampBox(all[k], all[k + 1], all[k + 2] / 2 + 1, all[k + 3] / 2 + 1, all[k + 4], 1); const i = Math.floor((all[k] - CITY.x0) / 32), j = Math.floor((all[k + 1] - CITY.z0) / 32); if (i >= 0 && j >= 0 && i < 1024 && j < 896) cov[j * 1024 + i] += 1; }
  for (const r of recs) for (let i = 0; i + 1 < r.p.length; i++) { const [ax, az] = r.p[i], [bx, bz] = r.p[i + 1]; if (!inCity(ax, az)) continue; stampBox((ax + bx) / 2, (az + bz) / 2, Math.hypot(bx - ax, bz - az) / 2 + 1, r.width / 2 + 0.8, Math.atan2(bz - az, bx - ax), 1); }
  const banE = (w) => { const e = []; wayEdges(w, e); fillEvenOdd(e, OG, (i, j) => { occ[j * OG.w + i] = 1; }); };
  for (const w of D.ways) { const g = w.tags; if (/cemetery|military|forest|farmland|recreation_ground|reservoir|basin|railway|grass|meadow|orchard|quarry/.test(g.landuse || '') || /park|stadium|pitch|golf_course|garden|sports_centre|playground/.test(g.leisure || '') || /wood|wetland|water|scrub/.test(g.natural || '') || g.aeroway === 'aerodrome' || g.aeroway === 'apron' || (g.amenity && /school|university|hospital|marketplace|parking|place_of_worship|college/.test(g.amenity) && !g.building)) if (w.n.length > 3 && w.n[0] === w.n[w.n.length - 1] && inCity(X[w.n[0]], Z[w.n[0]])) banE(w); }
  for (const w of D.ways) if (/river|stream|canal/.test(w.tags.waterway || '')) for (let i = 0; i + 1 < w.n.length; i++) { const ax = X[w.n[i]], az = Z[w.n[i]], bx = X[w.n[i + 1]], bz = Z[w.n[i + 1]]; stampBox((ax + bx) / 2, (az + bz) / 2, Math.hypot(bx - ax, bz - az) / 2 + 3, w.tags.waterway === 'river' ? 22 : 9, Math.atan2(bz - az, bx - ax), 1); }
  for (const [x, z, R] of [[-2980, 1424, 330], [-2180, 1620, 260]]) stampBox(x, z, R * 0.8, R * 0.6, 0.27, 1);
  const near = (x, z) => { const i = Math.floor((x - CITY.x0) / 32), j = Math.floor((z - CITY.z0) / 32); let s = 0; for (let b = -2; b <= 2; b++) for (let a = -2; a <= 2; a++) s += cov[(j + b) * 1024 + i + a] || 0; return s; };
  const DENSE = new Set(['Lingwala', 'Barumbu', 'Kinshasa', 'Kasa-Vubu', 'Kalamu', 'Limete', 'Lemba', 'Bandalungwa', 'Kintambo', 'Ngiri-Ngiri', 'Makala', 'Bumbu', 'Gombe', 'Ngaba', 'Matete', 'Ngaliema', 'Selembao', 'Masina', "N'djili", 'Kimbanseke', 'Kisenso']);
  let infill = 0; const real = count;
  for (const r of recs) {
    if (r.cls > 5 || r.link || r.bridge || r.rb) continue;
    for (let i = 0; i + 1 < r.p.length; i++) {
      const [ax, az] = r.p[i], [bx, bz] = r.p[i + 1], L = Math.hypot(bx - ax, bz - az); if (L < 10 || !inCity(ax, az, -80)) continue; const dn = dName((ax + bx) / 2, (az + bz) / 2); if (!DENSE.has(dn)) continue;
      const ux = (bx - ax) / L, uz = (bz - az) / L, ang = Math.atan2(uz, ux);
      for (const side of [-1, 1]) for (let row = 0; row < 3; row++) {
        let s = 3 + hash(i * 31 + row + (ax | 0)) * 6;
        while (s < L - 6) {
          const u = hash2((ax + ux * s) * 7, (az + uz * s) * 7, side + row * 5), u2 = hash(u * 1e9), u3 = hash(u2 * 1e9); const comm = r.cls <= 3 && row === 0;
          const w = comm ? 9 + u * 11 : 7.5 + u * 6, d = comm ? 9 + u2 * 7 : 7 + u2 * 6; const off = side * (r.width / 2 + (comm ? 4 : 2.4) + d / 2 + row * 15 + u3 * 2.2);
          const x = ax + ux * (s + w / 2) - uz * off, z = az + uz * (s + w / 2) + ux * off; s += w + 1.6 + u3 * 4.5;
          if (!inCity(x, z, -20) || near(x, z) > 5 || (u3 > 0.94) || shore(x, z) < 45 || pond(x, z) < 45 || !stampBox(x, z, w / 2 + 0.8, d / 2 + 0.8, ang, 2)) continue;
          stampBox(x, z, w / 2 + 0.6, d / 2 + 0.6, ang, 1);
          const lv = comm ? 1 + Math.floor(u2 * u2 * 3.8) : dn === 'Gombe' ? 1 + Math.floor(u * 2.6) : u > 0.94 ? 2 : 1; const type = comm ? 2 : lv > 1 ? 1 : 0;
          const tx = Math.floor((x - CITY.x0) / BT), tz = Math.floor((z - CITY.z0) / BT), key = tx + '_' + tz; if (tx < 0 || tz < 0 || tx >= 32 || tz >= 28) continue; if (!tiles.has(key)) { tiles.set(key, []); polys.set(key, []); }
          let a = ang + (u - 0.5) * 0.05; while (a < 0) a += Math.PI; while (a >= Math.PI) a -= Math.PI;
          tiles.get(key).push({ x: x - CITY.x0 - tx * BT, z: z - CITY.z0 - tz * BT, w, d, ang: a, lv, type: type | 0x40, poly: 0, A: w * d }); all.push(x, z, w, d, a, lv, u, type); infill++; count++;
        }
      }
    }
  }
  lap(`${real} mapped buildings + ${infill} fictional infill`);
  let bytes = 0;
  const index = {};
  for (const f of fs.readdirSync(path.join(OUT, 'b'))) fs.unlinkSync(path.join(OUT, 'b', f));
  for (const [key, list] of tiles) {
    // Largest first: distant tiles draw only the leading part of the list.
    list.sort((a, b) => b.A * Math.sqrt(b.lv) - a.A * Math.sqrt(a.lv)); const n = list.length; const pl = polys.get(key).map(([b, q]) => [list.indexOf(b), q]).sort((a, b) => a[0] - b[0]);
    const u16 = new Uint16Array(n * 5), u8 = Buffer.alloc(n * 2); list.forEach((b, i) => { u16[i] = Math.max(0, Math.min(65535, Math.round(b.x * 63.9))); u16[n + i] = Math.max(0, Math.min(65535, Math.round(b.z * 63.9))); u16[2 * n + i] = Math.round(b.w * 100); u16[3 * n + i] = Math.round(b.d * 100); u16[4 * n + i] = Math.round((b.ang / Math.PI) * 65535); u8[i] = b.lv; u8[n + i] = b.type | (b.poly << 7); });
    const pw = []; for (const [i, q] of pl) { pw.push(i, q.length); for (const c of q) pw.push(Math.round(c[0] * 20) & 0xffff, Math.round(c[1] * 20) & 0xffff); }
    const src = Buffer.from(u16.buffer); const sp = Buffer.alloc(src.length); for (let i = 0; i < u16.length; i++) { sp[i] = src[i * 2]; sp[u16.length + i] = src[i * 2 + 1]; }
    const h = Buffer.alloc(8); h.writeUInt32LE(n, 0); h.writeUInt32LE(pw.length, 4);
    const f = gz(Buffer.concat([h, sp, u8, Buffer.from(Uint16Array.from(pw).buffer)])); fs.writeFileSync(path.join(OUT, 'b', key + '.dat'), f); bytes += f.length; index[key] = n;
  }
  lap(`${count} buildings (${skipped} skipped), ${tiles.size} tiles, ${(bytes / 1e6).toFixed(2)}MB, max ${Math.max(...Object.values(index))}`);

  // ---------------------------------------------------------------- meta
  const pois = D.nodes.filter((n) => n.tags.name || n.tags.highway === 'traffic_signals').map((n) => ({ ...n, x: Math.round(toX(n.lon) * 10) / 10, z: Math.round(toZ(n.lat) * 10) / 10 })).filter((n) => inCity(n.x, n.z));
  const stops = pois.filter((n) => n.tags.highway === 'bus_stop' || n.tags.amenity === 'bus_station').map((n) => ({ n: n.tags.name.trim(), x: n.x, z: n.z }));
  const signals = pois.filter((n) => n.tags.highway === 'traffic_signals').map((n) => [n.x, n.z]);
  const cen = (w) => { const o = obb(w.n.map((n) => [X[n], Z[n]])); return o ? { x: +o.x.toFixed(1), z: +o.z.toFixed(1), w: +o.w.toFixed(1), d: +o.d.toFixed(1), ang: +o.ang.toFixed(4) } : null; };
  for (const w of D.ways) { if (w.tags.leisure === 'stadium' && w.tags.name) landmarks.push({ id: 'stadium', name: w.tags.name, ...cen(w) }); if (w.tags.amenity === 'marketplace' && w.tags.name) landmarks.push({ id: 'market', name: w.tags.name, ...cen(w) }); }
  for (const l of landmarks) { l.y = +heightAt(l.x, l.z).toFixed(2); }
  const aero = D.ways.filter((w) => w.tags.aeroway && inCity(X[w.n[0]], Z[w.n[0]])).map((w) => ({ k: w.tags.aeroway, n: w.tags.name || w.tags.ref || '', p: w.n.map((n) => [+X[n].toFixed(1), +Z[n].toFixed(1)]) })).filter((a) => a.k !== 'aerodrome' && a.k !== 'helipad');
  const rails = D.ways.filter((w) => w.tags.railway === 'rail' && inCity(X[w.n[0]], Z[w.n[0]])).map((w) => w.n.map((n) => [+X[n].toFixed(1), +Z[n].toFixed(1)]));
  const places = pois.filter((n) => n.tags.place && n.tags.name && /suburb|quarter|neighbourhood|town/.test(n.tags.place)).map((n) => ({ n: n.tags.name, x: n.x, z: n.z }));
  fs.writeFileSync(path.join(OUT, 'meta.json'), JSON.stringify({ version: 1, attribution: '© OpenStreetMap contributors (ODbL). Elevation: AWS Terrain Tiles.', height: HG, city: CITY, names, districts, landmarks, stops, signals, places, airports, aero, rails, tiles: index }));
  lap(`meta ${(fs.statSync(path.join(OUT, 'meta.json')).size / 1e6).toFixed(2)}MB, stops ${stops.length}, signals ${signals.length}, landmarks ${landmarks.length}`);
  // Candidates for the Palais du Peuple footprint
  for (const w of D.ways) if (w.tags.building) { const P = w.n.map((n) => [X[n], Z[n]]); if (Math.hypot(P[0][0] - toX(15.3037), P[0][1] - toZ(-4.3326)) < 260) { const A = Math.abs(area(P)); if (A > 900) console.log('  PdP?', w.id, w.tags.name || '', A | 0, JSON.stringify(cen(w))); } }

  const lu = []; for (const w of D.ways) { const k = w.tags.landuse || (w.tags.leisure && 'l_' + w.tags.leisure) || (w.tags.natural && 'n_' + w.tags.natural); if (k && k !== 'n_water' && k !== 'n_coastline' && w.n.length > 3 && w.n[0] === w.n[w.n.length - 1]) lu.push([k, Float32Array.from(w.n.flatMap((n) => [X[n], Z[n]]))]); }
  const streams = D.ways.filter((w) => /river|stream|canal|drain/.test(w.tags.waterway || '')).map((w) => [w.tags.waterway, Float32Array.from(w.n.flatMap((n) => [X[n], Z[n]]))]);
  fs.writeFileSync(path.join(CACHE, 'bake.v8'), v8.serialize({ H, water, all: Float32Array.from(all), recs: recs.map((r) => ({ cls: r.cls, width: r.width, paved: r.paved, p: Float32Array.from(r.p.flat()) })), lu, streams, aero, dist, dnames: districts.map((d) => d.name), rails: rails.map((r) => Float32Array.from(r.flat())) }));
  lap('bake inputs written');
  if (mode === 'data') return;

  // ---------------------------------------------------------------- aerial imagery
  const jobs = [{ ov: true }]; for (let j = 0; j < 7; j++) for (let i = 0; i < 8; i++) jobs.push({ i, j });
  let total = 0;
  await Promise.all([...Array(10)].map(() => new Promise((res, rej) => { const w = new Worker(fileURLToPath(import.meta.url), { workerData: {}, resourceLimits: { maxOldGenerationSizeMb: 6000 } }); const next = () => { const j = jobs.shift(); if (j) w.postMessage(j); else { w.terminate(); res(); } }; w.on('message', (m) => { if (m.size) total += m.size; next(); }); w.on('error', rej); })));
  lap(`imagery ${(total / 1e6).toFixed(1)}MB`);
}

// ================================================================== aerial image baking
async function bakeWorker() {
  const B = v8.deserialize(fs.readFileSync(path.join(CACHE, 'bake.v8')));
  const { H, water } = B;
  const heightAt = (x, z) => { const u = (x - HG.x0) / 64, v = (z - HG.z0) / 64, i = Math.max(0, Math.min(HG.w - 2, Math.floor(u))), j = Math.max(0, Math.min(HG.h - 2, Math.floor(v))), a = u - i, b = v - j, k = j * HG.w + i; return (H[k] * (1 - a) + H[k + 1] * a) * (1 - b) + (H[k + HG.w] * (1 - a) + H[k + HG.w + 1] * a) * b; };
  // Building density on a 32 m grid drives how "urban" the ground looks.
  const UG = { x0: CITY.x0, z0: CITY.z0, cell: 32, w: 1024, h: 896 }; let den = new Float32Array(UG.w * UG.h);
  for (let k = 0; k < B.all.length; k += 8) { const i = Math.floor((B.all[k] - UG.x0) / 32), j = Math.floor((B.all[k + 1] - UG.z0) / 32); if (i >= 0 && j >= 0 && i < UG.w && j < UG.h) den[j * UG.w + i] += (B.all[k + 2] * B.all[k + 3]) / 1024; }
  for (let p = 0; p < 4; p++) { const o = new Float32Array(den.length); for (let j = 1; j < UG.h - 1; j++) for (let i = 1; i < UG.w - 1; i++) { let s = 0; for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) s += den[(j + b) * UG.w + i + a]; o[j * UG.w + i] = s / 9; } den = o; }
  const density = (x, z) => { const u = (x - UG.x0) / 32 - 0.5, v = (z - UG.z0) / 32 - 0.5, i = Math.floor(u), j = Math.floor(v); if (i < 0 || j < 0 || i >= UG.w - 1 || j >= UG.h - 1) return 0; const a = u - i, b = v - j, k = j * UG.w + i; return (den[k] * (1 - a) + den[k + 1] * a) * (1 - b) + (den[k + UG.w] * (1 - a) + den[k + UG.w + 1] * a) * b; };
  const dAt = (x, z) => { const i = Math.floor((x - CITY.x0) / 64), j = Math.floor((z - CITY.z0) / 64); return i < 0 || j < 0 || i >= 512 || j >= 448 ? '' : B.dnames[B.dist[j * 512 + i]] || ''; };
  const isWater = (x, z) => { const u = (x + 32768) / 16 - 0.5, v = (z + 32768) / 16 - 0.5, i = Math.max(0, Math.min(4094, Math.floor(u))), j = Math.max(0, Math.min(4094, Math.floor(v))), a = u - i, b = v - j, k = j * 4096 + i; return (water[k] * (1 - a) + water[k + 1] * a) * (1 - b) + (water[k + 4096] * (1 - a) + water[k + 4097] * a) * b; };
  const LEAFY = { Gombe: 0.62, Ngaliema: 0.6, 'Mont Ngafula': 0.62, Kintambo: 0.4, Lingwala: 0.3, Barumbu: 0.24, 'Kasa-Vubu': 0.26, Matete: 0.34, Limete: 0.36, Kalamu: 0.28, Masina: 0.2, Kimbanseke: 0.32, "N'djili": 0.28, Lemba: 0.45, Ngaba: 0.3, Makala: 0.36, Kisenso: 0.48, Selembao: 0.38, Bandalungwa: 0.36, Bumbu: 0.28, 'Ngiri-Ngiri': 0.27 };

  const bake = (x0, z0, size, px, detail) => {
    const cell = size / px, g = { x0, z0, cell, w: px, h: px }; const C = new Float32Array(px * px * 3);
    const set = (i, j, r, gg, b, a = 1) => { if (i < 0 || j < 0 || i >= px || j >= px) return; const k = (j * px + i) * 3; C[k] += (r - C[k]) * a; C[k + 1] += (gg - C[k + 1]) * a; C[k + 2] += (b - C[k + 2]) * a; };
    for (let j = 0; j < px; j++) for (let i = 0; i < px; i++) {
      const x = x0 + (i + 0.5) * cell, z = z0 + (j + 0.5) * cell, k = (j * px + i) * 3;
      const h = heightAt(x, z), sl = Math.hypot(heightAt(x + 40, z) - heightAt(x - 40, z), heightAt(x, z + 40) - heightAt(x, z - 40)) / 80;
      const n1 = fbm(x / 900, z / 900, 4, 3), n2 = fbm(x / 90, z / 90, 3, 9), n3 = hash2(i, j, 5);
      // Savanna and forest galleries
      let r = 118 + n1 * 46, gg = 128 + n1 * 26, b = 72 + n1 * 18;
      const forest = Math.max(0, Math.min(1, (fbm(x / 1500, z / 1500, 4, 21) + sl * 0.9 - (h > 120 ? 0.04 : 0) - 0.5) * 3.2)) * 0.8 * (1 - Math.min(1, density(x, z) * 9)); r += (70 - r) * forest; gg += (92 - gg) * forest; b += (48 - b) * forest;
      if (h < 6) { const m = Math.max(0, Math.min(1, (6 - h) / 4)); const wet = fbm(x / 260, z / 260, 3, 33); r += (72 + wet * 34 - r) * m; gg += (104 + wet * 30 - gg) * m; b += (48 + wet * 14 - b) * m; }
      const ero = Math.max(0, Math.min(1, (sl - 0.13) * 6)) * Math.max(0, Math.min(1, (n2 - 0.5) * 6)) * (detail ? 1 : 0.35); r += (172 - r) * ero; gg += (118 - gg) * ero; b += (78 - b) * ero;
      const u = Math.min(1, density(x, z) * 5.5);
      if (u > 0.02) {
        const leaf = LEAFY[dAt(x, z)] ?? 0.34; const s = 0.86 + n2 * 0.24; const dr = (170 + n1 * 22) * s, dg = (146 + n1 * 18) * s, db = (112 + n1 * 14) * s;
        r += (dr - r) * u; gg += (dg - gg) * u; b += (db - b) * u;
        const t = noise2(x / 9, z / 9, 41) * 0.6 + noise2(x / 23, z / 23, 43) * 0.4; if (detail && t > 1 - leaf * 0.62) { const a = Math.min(1, (t - 1 + leaf * 0.62) * 9) * 0.86; r += (56 + n3 * 14 - r) * a; gg += (80 + n3 * 18 - gg) * a; b += (42 + n3 * 8 - b) * a; } else if (!detail) { r += (92 - r) * leaf * 0.42; gg += (102 - gg) * leaf * 0.42; b += (66 - b) * leaf * 0.42; }
      } else if (detail) { const t = noise2(x / 11, z / 11, 47); if (t > 0.72) { const a = (t - 0.72) * 2.4 * (0.4 + forest); r += (52 - r) * a; gg += (74 - gg) * a; b += (38 - b) * a; } }
      const g0 = 1 + (n3 - 0.5) * 0.07 + (n2 - 0.5) * 0.12; C[k] = r * g0; C[k + 1] = gg * g0; C[k + 2] = b * g0;
    }
    const inView = (P) => { let a = 1e9, b = -1e9, c = 1e9, d = -1e9; for (let i = 0; i < P.length; i += 2) { a = Math.min(a, P[i]); b = Math.max(b, P[i]); c = Math.min(c, P[i + 1]); d = Math.max(d, P[i + 1]); } return b > x0 - 60 && a < x0 + size + 60 && d > z0 - 60 && c < z0 + size + 60; };
    const poly = (P, r, gg, b, a, tex = 0.1) => { const e = []; for (let i = 0; i + 3 < P.length; i += 2) e.push([P[i], P[i + 1], P[i + 2], P[i + 3]]); e.push([P[P.length - 2], P[P.length - 1], P[0], P[1]]); fillEvenOdd(e, g, (i, j) => { const n = 1 + (fbm((x0 + i * cell) / 60, (z0 + j * cell) / 60, 2, 71) - 0.5) * tex * 3; set(i, j, r * n, gg * n, b * n, a); }); };
    const LU = { forest: [60, 84, 44, 0.85], n_wood: [58, 82, 42, 0.85], farmland: [126, 134, 74, 0.7], grass: [116, 134, 70, 0.75], meadow: [118, 134, 70, 0.7], l_park: [92, 118, 58, 0.7], l_golf_course: [92, 130, 60, 0.85], n_wetland: [80, 108, 52, 0.75], n_sand: [198, 178, 138, 0.8], n_scrub: [96, 108, 58, 0.6], n_grassland: [122, 134, 72, 0.7], cemetery: [138, 142, 98, 0.6], l_pitch: [128, 134, 78, 0.75], l_garden: [92, 118, 58, 0.6], industrial: [150, 142, 128, 0.35], orchard: [84, 104, 52, 0.7], farm: [120, 130, 70, 0.6], quarry: [184, 160, 122, 0.8] };
    for (const [k, P] of B.lu) if (LU[k] && inView(P)) poly(P, ...LU[k]);
    // Thick polyline with soft edge
    const line = (P, half, r, gg, b, a, soft = 0.8) => {
      for (let q = 0; q + 3 < P.length; q += 2) {
        const ax = P[q], az = P[q + 1], bx = P[q + 2], bz = P[q + 3], R = half + soft * cell + cell; if (Math.max(ax, bx) < x0 - R || Math.min(ax, bx) > x0 + size + R || Math.max(az, bz) < z0 - R || Math.min(az, bz) > z0 + size + R) continue;
        const i0 = Math.max(0, Math.floor((Math.min(ax, bx) - R - x0) / cell)), i1 = Math.min(px - 1, Math.ceil((Math.max(ax, bx) + R - x0) / cell)), j0 = Math.max(0, Math.floor((Math.min(az, bz) - R - z0) / cell)), j1 = Math.min(px - 1, Math.ceil((Math.max(az, bz) + R - z0) / cell));
        const dx = bx - ax, dz = bz - az, L = dx * dx + dz * dz || 1e-9;
        for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const x = x0 + (i + 0.5) * cell - ax, z = z0 + (j + 0.5) * cell - az; const t = Math.max(0, Math.min(1, (x * dx + z * dz) / L)); const d = Math.hypot(x - dx * t, z - dz * t); const c = Math.max(0, Math.min(1, (half - d) / (cell * soft) + 0.5)); if (c > 0) set(i, j, r, gg, b, c * a); }
      }
    };
    for (const [k, P] of B.streams) if (inView(P)) { line(P, k === 'river' ? 16 : 5, 74, 98, 50, 0.6, 3); line(P, k === 'river' ? 6 : 1.4, 96, 92, 66, 0.85); }
    // Water: silty Congo tones; the shoreline is refined by the water surface in game.
    for (let j = 0; j < px; j++) for (let i = 0; i < px; i++) { const x = x0 + (i + 0.5) * cell, z = z0 + (j + 0.5) * cell, w = isWater(x, z); if (w > 0.35) { const n = fbm(x / 700, z / 700, 3, 55); set(i, j, 104 + n * 18, 100 + n * 16, 78 + n * 10, Math.min(1, (w - 0.35) * 4)); } }
    const order = [...B.recs].reverse();
    for (const r of order) if (inView(r.p)) { if (!detail && r.cls > 3) continue; if (r.cls <= 3) line(r.p, r.width / 2 + 3.5, 176, 154, 120, 0.7, 1.5); if (r.paved) line(r.p, r.width / 2, 92, 90, 88, 0.95); else line(r.p, r.width / 2, 186, 162, 124, r.cls === 7 ? 0.5 : 0.78, 1.2); }
    for (const r of B.rails) if (inView(r)) line(r, 2.6, 118, 104, 90, 0.8);
    for (const a of B.aero) { const P = Float32Array.from(a.p.flat()); if (!inView(P)) continue; if (a.k === 'apron') poly(P, 158, 155, 147, 0.95, 0.03); if (a.k === 'taxiway') line(P, 12, 112, 110, 106, 0.95); }
    for (const a of B.aero) if (a.k === 'runway') { const P = Float32Array.from(a.p.flat()); if (inView(P)) line(P, a.n.startsWith('06') ? 30 : 15, 82, 81, 80, 1); }
    // Roofs: rusted iron, galvanised sheet, painted sheet, concrete slabs.
    const roofs = [[134, 92, 66], [150, 108, 80], [122, 84, 64], [168, 164, 158], [186, 184, 180], [146, 142, 138], [152, 74, 58], [104, 118, 106], [98, 112, 132], [176, 148, 118]];
    const A = B.all;
    for (let k = 0; k < A.length; k += 8) {
      const cx = A[k], cz = A[k + 1], w = A[k + 2] / 2, d = A[k + 3] / 2, R = Math.hypot(w, d) + cell; if (cx + R < x0 || cx - R > x0 + size || cz + R < z0 || cz - R > z0 + size) continue;
      const ca = Math.cos(A[k + 4]), sa = Math.sin(A[k + 4]), u = A[k + 6], lv = A[k + 5], ty = A[k + 7]; let c = roofs[Math.floor(u * 997) % 10]; if (lv > 2 || ty === 1) c = [172 + (u * 24), 168 + u * 22, 160 + u * 20]; if (ty === 5) c = [168, 170, 172];
      const s0 = 0.88 + ((u * 37) % 1) * 0.24; const sh = Math.min(26, lv * 2.2);
      const i0 = Math.floor((cx - R - sh - x0) / cell), i1 = Math.ceil((cx + R - x0) / cell), j0 = Math.floor((cz - R - x0 * 0 - z0) / cell), j1 = Math.ceil((cz + R + sh - z0) / cell);
      for (let j = Math.max(0, j0); j <= Math.min(px - 1, j1); j++) for (let i = Math.max(0, i0); i <= Math.min(px - 1, i1); i++) {
        const x = x0 + (i + 0.5) * cell - cx, z = z0 + (j + 0.5) * cell - cz; const a = x * ca + z * sa, b = -x * sa + z * ca;
        const cov = Math.max(0, Math.min(1, (w - Math.abs(a)) / cell + 0.5)) * Math.max(0, Math.min(1, (d - Math.abs(b)) / cell + 0.5));
        if (cov > 0) { const ridge = ty === 0 && lv < 3 ? (w > d ? b : a) : 0; const sd = s0 * (ridge > 0 ? 1.07 : ridge < 0 ? 0.9 : 1); set(i, j, c[0] * sd, c[1] * sd, c[2] * sd, cov); }
      }
    }
    // Relief shading, light from the north-west for legibility of the hills
    const o = Buffer.alloc(px * px * 3);
    for (let j = 0; j < px; j++) for (let i = 0; i < px; i++) { const k = (j * px + i) * 3, q = ((px - 1 - j) * px + i) * 3; for (let c = 0; c < 3; c++) o[q + c] = Math.max(0, Math.min(255, C[k + c])); }
    return o;
  };
  parentPort.on('message', async (m) => {
    let size = 0;
    if (m.ov) { const px = 2048; const b = bake(-32768, -32768, 65536, px, false); size = (await sharp(b, { raw: { width: px, height: px, channels: 3 } }).webp({ quality: 74 }).toFile(path.join(OUT, 'overview.webp'))).size; await sharp(b, { raw: { width: px, height: px, channels: 3 } }).resize(1000).png().toFile(path.join(CACHE, 'overview.png')); }
    else { const px = 2048; const b = bake(CITY.x0 + m.i * GT, CITY.z0 + m.j * GT, GT, px, true); size = (await sharp(b, { raw: { width: px, height: px, channels: 3 } }).resize(1024, 1024, { kernel: 'lanczos3' }).webp({ quality: 72 }).toFile(path.join(OUT, 'g', `${m.i}_${m.j}.webp`))).size; if ((m.i === 3 && m.j === 4)) await sharp(b, { raw: { width: px, height: px, channels: 3 } }).resize(1200).png().toFile(path.join(CACHE, 'tile.png')); }
    parentPort.postMessage({ size });
  });
  parentPort.postMessage({});
}
