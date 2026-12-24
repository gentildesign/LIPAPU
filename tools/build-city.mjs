// Bakes one city of tools/cities.mjs into public/data/<city>: OpenStreetMap roads, buildings and airfields, real elevation, painted ground.
// Usage: node --max-old-space-size=12000 tools/build-city.mjs <city> [data|all]
import fs from 'node:fs';
import path from 'node:path';
import v8 from 'node:v8';
import zlib from 'node:zlib';
import sharp from 'sharp';
import { Worker, isMainThread, workerData, parentPort } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
import { CACHE } from './overpass.mjs';
import { CITIES, projection } from './cities.mjs';
import { fillEvenOdd, distanceTo, hash, hash2, noise2, fbm } from './geo.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ID = isMainThread ? process.argv[2] : workerData.id, C = CITIES[ID];
if (!C) throw new Error('Unknown city: ' + ID);
const OUT = path.join(HERE, '..', 'public', 'data', ID);
const { toX, toZ, lonAt, latAt } = projection(C.lat, C.lon);
const HG = { x0: -32768, z0: -32768, cell: 64, w: 1025, h: 1025 }, BT = 1024, GT = 4096;
const BOX = { x0: C.box.x0, z0: C.box.z0, x1: C.box.x0 + C.box.w * GT, z1: C.box.z0 + C.box.h * GT };
const CLASS = { motorway: 0, trunk: 0, primary: 1, secondary: 2, tertiary: 3, unclassified: 4, residential: 5, living_street: 5, service: 6, road: 5, track: 7, pedestrian: 6 };
const WIDTH = [15, 13, 10, 8, 6.5, 5.5, 4, 3.5];
const gz = (b) => zlib.gzipSync(b, { level: 9 });
const inCity = (x, z, m = 0) => (x > BOX.x0 - m && x < BOX.x1 + m && z > BOX.z0 - m && z < BOX.z1 + m) || (C.extra ?? []).some(([a, b, r]) => Math.hypot(x - a, z - b) < r + m);

if (isMainThread) await main();
else await bakeWorker();

async function main() {
  if (process.argv[3] === 'img') return images(JSON.parse(fs.readFileSync(path.join(OUT, 'meta.json'), 'utf8')).images); // repaint the ground only
  const t0 = Date.now(), lap = (m) => console.log(`${ID} ${((Date.now() - t0) / 1000).toFixed(1)}s ${m}`);
  fs.mkdirSync(path.join(OUT, 'b'), { recursive: true });
  fs.mkdirSync(path.join(OUT, 'g'), { recursive: true });
  // Several country extracts can cover one city: keep the most complete copy of each way
  const D = { lat: [], lon: [], ways: [], rels: [], nodes: [] }, seen = new Map(), rid = new Set();
  let off = 0;
  const la = [], lo = [];
  for (const s of C.src) {
    const B = v8.deserialize(fs.readFileSync(path.join(CACHE, `${ID}-${s}-raw.v8`)));
    la.push(B.lat); lo.push(B.lon);
    for (const w of B.ways) { w.n = Array.from(w.n, (n) => n + off); const i = seen.get(w.id); if (i === undefined) { seen.set(w.id, D.ways.length); D.ways.push(w); } else if (w.n.length > D.ways[i].n.length) D.ways[i] = w; }
    for (const r of B.rels) if (!rid.has(r.id)) { rid.add(r.id); D.rels.push(r); }
    for (const n of B.nodes) D.nodes.push(n);
    off += B.lat.length;
  }
  const X = new Float64Array(off), Z = new Float64Array(off);
  { let o = 0; la.forEach((a, k) => { for (let i = 0; i < a.length; i++) { X[o] = toX(lo[k][i]); Z[o++] = toZ(a[i]); } }); }
  const E = v8.deserialize(fs.readFileSync(path.join(CACHE, ID + '-dem.v8')));
  const byId = new Map(D.ways.map((w) => [w.id, w]));
  lap(`${D.ways.length} ways`);

  const ring = (rel) => {
    const segs = rel.m.filter((m) => m[1] !== 'inner').map((m) => byId.get(m[0])).filter((w) => w && w.n.length > 1).map((w) => [...w.n]);
    if (!segs.length) return null;
    const out = segs.shift();
    while (segs.length) {
      const end = out[out.length - 1];
      let k = segs.findIndex((s) => s[0] === end || s[s.length - 1] === end);
      if (k < 0) { let best = 1e18; segs.forEach((s, i) => { for (const q of [s[0], s[s.length - 1]]) { const d = (X[q] - X[end]) ** 2 + (Z[q] - Z[end]) ** 2; if (d < best) { best = d; k = i; } } }); }
      const s = segs.splice(k, 1)[0], d0 = (X[s[0]] - X[end]) ** 2 + (Z[s[0]] - Z[end]) ** 2, d1 = (X[s[s.length - 1]] - X[end]) ** 2 + (Z[s[s.length - 1]] - Z[end]) ** 2;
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
      const [a, b] = st.pop(); let m = 0, k = -1; const [ax, az] = pts[a], [bx, bz] = pts[b], l = Math.hypot(bx - ax, bz - az) || 1e-9;
      for (let i = a + 1; i < b; i++) { const d = l < 1e-6 ? Math.hypot(pts[i][0] - ax, pts[i][1] - az) : Math.abs((bx - ax) * (az - pts[i][1]) - (ax - pts[i][0]) * (bz - az)) / l; if (d > m) { m = d; k = i; } }
      if (m > tol) { mark[k] = 1; st.push([a, k], [k, b]); }
    }
    return mark;
  };
  const inPoly = (p, x, z) => { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) if (p[i][1] > z !== p[j][1] > z && x < ((p[j][0] - p[i][0]) * (z - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0]) c = !c; return c; };

  // ---------------------------------------------------------------- districts: the finest administrative level that is complete
  const districts = [];
  for (const lv of [...C.levels].reverse()) for (const r of D.rels) {
    if (r.tags.boundary !== 'administrative' || r.tags.admin_level !== String(lv) || !r.tags.name || !r.m.length || !r.m.every((m) => m[1] === 'inner' || byId.has(m[0]))) continue;
    const p = ring(r); if (!p || p.length < 4) continue;
    const mk = simplify(p, 25), q = p.filter((_, i) => mk[i]).map((a) => [Math.round(a[0]), Math.round(a[1])]);
    let nm = r.tags['name:fr'] || r.tags.name; if (/[\u1200-\u137f]/.test(nm)) nm = r.tags['name:en'] || ''; if (nm && q.some(([x, z]) => inCity(x, z))) districts.push({ name: nm, lv, p: q });
  }
  const paris = ID === 'paris' ? (() => { const r = D.rels.find((q) => q.id === 7444) ?? D.rels.find((q) => q.tags.name === 'Paris' && q.tags.boundary === 'administrative'); const p = r && ring(r); console.log('  Paris boundary', !!p, p?.length); return p; })() : null;
  lap(`${districts.length} districts ${districts.slice(0, 8).map((d) => d.name).join(', ')}`);

  // ---------------------------------------------------------------- elevation and water at 16 m
  const N = 2 ** E.Z;
  { // Voids of the elevation mosaic
    const d = E.dem, bad = C.level - 45; let n = 0; for (let i = 0; i < d.length; i++) if (d[i] < bad) { let v = 0, c = 0; for (const q of [i - 1, i - E.w, i - 2, i - 2 * E.w]) if (q >= 0 && d[q] >= bad) { v += d[q]; c++; } d[i] = c ? v / c : C.level; n++; } if (n) console.log(`  ${n} low elevation samples repaired`);
  }
  const demAt = (x, z) => {
    const lon = lonAt(x), lat = latAt(z);
    const px = (((lon + 180) / 360) * N - E.x0) * 256 - 0.5, py = (((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * N - E.y0) * 256 - 0.5;
    const i = Math.max(0, Math.min(E.w - 2, Math.floor(px))), j = Math.max(0, Math.min(E.h - 2, Math.floor(py))), u = px - i, v = py - j, k = j * E.w + i, d = E.dem;
    return (d[k] * (1 - u) + d[k + 1] * u) * (1 - v) + (d[k + E.w] * (1 - u) + d[k + E.w + 1] * u) * v;
  };
  const WG = { x0: -32768, z0: -32768, cell: 16, w: 4096, h: 4096 };
  const water = new Uint8Array(WG.w * WG.h), river = new Uint8Array(water.length);
  const wayEdges = (w, out) => { for (let i = 0; i + 1 < w.n.length; i++) out.push([X[w.n[i]], Z[w.n[i]], X[w.n[i + 1]], Z[w.n[i + 1]]]); };
  const closed = (w) => w.n.length > 3 && w.n[0] === w.n[w.n.length - 1];
  let wet = 0;
  for (const r of D.rels) if ((r.tags.natural === 'water' || r.tags.water) && r.m.length && r.m.every((m) => byId.has(m[0]))) { const e = []; for (const m of r.m) wayEdges(byId.get(m[0]), e); fillEvenOdd(e, WG, (i, j) => { water[j * WG.w + i] = 1; }); wet++; }
  for (const w of D.ways) if (w.tags.natural === 'water' && closed(w)) { const e = []; wayEdges(w, e); fillEvenOdd(e, WG, (i, j) => { water[j * WG.w + i] = 1; }); wet++; }
  const flood = (ok, seeds) => { const st = new Int32Array(water.length); let h = 0, n = 0; for (const s of seeds) if (ok(s) && !river[s]) { river[s] = 1; st[h++] = s; } while (n < h) { const k = st[n++], i = k % WG.w; for (const q of [i ? k - 1 : -1, i < WG.w - 1 ? k + 1 : -1, k - WG.w, k + WG.w]) if (q >= 0 && q < water.length && !river[q] && ok(q)) { river[q] = 1; st[h++] = q; } } return h; };
  const at = (k) => [WG.x0 + ((k % WG.w) + 0.5) * 16, WG.z0 + (Math.floor(k / WG.w) + 0.5) * 16];
  if (C.water === 'dem') {
    // Lakes and gorges are cut by the borders of the extracts: the flat water surface of the elevation model is complete
    const lake = C.level + C.lake, memo = new Int8Array(water.length);
    const ok = (k) => { if (!memo[k]) { const [x, z] = at(k); memo[k] = demAt(x, z) < lake ? 1 : -1; } return memo[k] > 0; };
    const s = Math.floor((toZ(C.seed[0]) + 32768) / 16) * WG.w + Math.floor((toX(C.seed[1]) + 32768) / 16), near = [];
    for (let j = -30; j <= 30; j++) for (let i = -30; i <= 30; i++) near.push(s + j * WG.w + i);
    lap(`water body: ${((flood(ok, near) * 256) / 1e6).toFixed(0)} km²`);
  } else if (C.water === 'osm') {
    // Rivers stand at y = 0; ponds and lakes on other levels are only painted
    const seen2 = new Uint8Array(water.length), st = new Int32Array(water.length); let kept = 0;
    for (let s = 0; s < water.length; s++) {
      if (!water[s] || seen2[s]) continue;
      let n = 0, h = 0, e = 0; st[h++] = s; seen2[s] = 1;
      while (n < h) { const k = st[n++], i = k % WG.w; if (n % 9 === 0 || h < 40) { const [x, z] = at(k); e += demAt(x, z) - C.level; } for (const q of [i ? k - 1 : -1, i < WG.w - 1 ? k + 1 : -1, k - WG.w, k + WG.w]) if (q >= 0 && q < water.length && water[q] && !seen2[q]) { seen2[q] = 1; st[h++] = q; } }
      if (h > 900) { kept++; for (let k = 0; k < h; k++) river[st[k]] = 1; }
    }
    lap(`${wet} water shapes, ${kept} kept as rivers`);
  }
  for (let k = 0; k < water.length; k++) if (river[k]) water[k] = 1;
  const hasRiver = !!C.water, dW = hasRiver && distanceTo(river, WG.w, WG.h, 0), dL = hasRiver && distanceTo(river, WG.w, WG.h, 1), dP = distanceTo(water, WG.w, WG.h, 1);
  const wk = (x, z) => Math.max(0, Math.min(WG.h - 1, Math.floor((z - WG.z0) / 16))) * WG.w + Math.max(0, Math.min(WG.w - 1, Math.floor((x - WG.x0) / 16)));
  const shore = (x, z) => (hasRiver ? (dL[wk(x, z)] - dW[wk(x, z)]) * 16 : 1e5), pond = (x, z) => dP[wk(x, z)] * 16;

  // ---------------------------------------------------------------- terrain
  const H = new Float32Array(HG.w * HG.h);
  for (let j = 0; j < HG.h; j++) for (let i = 0; i < HG.w; i++) { const x = HG.x0 + i * 64, z = HG.z0 + j * 64; let s = 0; for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) s += demAt(x + a * 28, z + b * 28); H[j * HG.w + i] = s / 9; }
  const blur = (src) => { const o = new Float32Array(src.length); for (let j = 0; j < HG.h; j++) for (let i = 0; i < HG.w; i++) { let s = 0, n = 0; for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const x = i + a, y = j + b; if (x < 0 || y < 0 || x >= HG.w || y >= HG.h) continue; const w = (2 - Math.abs(a)) * (2 - Math.abs(b)); s += src[y * HG.w + x] * w; n += w; } o[j * HG.w + i] = s / n; } return o; };
  // Radar elevation includes roofs and trees: towns are smoothed, open hills keep their relief
  const S = blur(blur(H));
  for (let j = 0; j < HG.h; j++) for (let i = 0; i < HG.w; i++) { const k = j * HG.w + i, urban = inCity(HG.x0 + i * 64, HG.z0 + j * 64); H[k] = (urban ? (ID === 'paris' ? S[k] : S[k] * 0.75 + H[k] * 0.25) : H[k] * 0.6 + S[k] * 0.4) - C.level; }
  for (let j = 0; j < HG.h; j++) for (let i = 0; i < HG.w; i++) {
    const k = j * HG.w + i;
    if (!hasRiver) { H[k] = Math.max(H[k], 2); continue; }
    const s = shore(HG.x0 + i * 64, HG.z0 + j * 64);
    if (s <= 0) H[k] = Math.max(-9, s * 0.05) - 0.05;
    else H[k] = Math.max(Math.min(Math.max(H[k], 1.6), 0.1 + s * C.bank), 0.12 + Math.min(s, 40) * 0.035);
  }
  const heightAt = (x, z) => { const u = (x - HG.x0) / 64, v = (z - HG.z0) / 64, i = Math.max(0, Math.min(HG.w - 2, Math.floor(u))), j = Math.max(0, Math.min(HG.h - 2, Math.floor(v))), a = u - i, b = v - j, k = j * HG.w + i; return (H[k] * (1 - a) + H[k + 1] * a) * (1 - b) + (H[k + HG.w] * (1 - a) + H[k + HG.w + 1] * a) * b; };
  {
    const q = new Int16Array(HG.w * HG.h); let hi0 = 0; for (let i = 0; i < q.length; i++) { q[i] = Math.max(-32767, Math.min(32767, Math.round(H[i] * C.hscale))); hi0 = Math.max(hi0, H[i]); }
    const l = Buffer.alloc(q.length), hi = Buffer.alloc(q.length);
    for (let j = 0; j < HG.h; j++) { let p = 0; for (let i = 0; i < HG.w; i++) { const k = j * HG.w + i, d = (q[k] - p) & 0xffff; p = q[k]; l[k] = d & 255; hi[k] = d >> 8; } }
    const f = gz(Buffer.concat([l, hi])); fs.writeFileSync(path.join(OUT, 'height.dat'), f); lap(`height ${(f.length / 1e6).toFixed(2)}MB, highest ${hi0.toFixed(0)} m above y = 0`);
  }

  // ---------------------------------------------------------------- airfields
  const RWY = fs.readFileSync(path.join(CACHE, 'runways.csv'), 'utf8').split('\n').map((l) => l.split(',').map((q) => q.replace(/"/g, '')));
  const aeroAll = D.ways.filter((w) => w.tags.aeroway && w.n.length > 1), airports = [];
  const pts = (w) => w.n.map((n) => [+X[n].toFixed(1), +Z[n].toFixed(1)]);
  for (const [icao, [alat, alon]] of Object.entries(C.apt)) {
    const cx = toX(alon), cz = toZ(alat), R = ID === 'paris' ? 4200 : icao === 'HKNW' ? 1500 : 3400;
    const field = D.ways.find((w) => w.tags.aeroway === 'aerodrome' && closed(w) && inPoly(pts(w), cx, cz)), fp = field ? pts(field) : null;
    const mine = (w) => { const [x, z] = [X[w.n[w.n.length >> 1]], Z[w.n[w.n.length >> 1]]]; return fp ? inPoly(fp, x, z) : Math.hypot(x - cx, z - cz) < R; };
    const rw = [];
    const surf = (w) => (w.tags.surface || '').replace(/^$/, 'asphalt');
    // Runways are often drawn in several pieces: join those that share a reference
    const byRef = new Map();
    for (const w of aeroAll) if (w.tags.aeroway === 'runway' && mine(w) && !closed(w) && !/grass/.test(w.tags.surface || '')) { const k = w.tags.ref || 'x' + w.id; if (!byRef.has(k)) byRef.set(k, []); byRef.get(k).push(w); }
    for (const [ref, ws] of byRef) {
      const P = ws.flatMap(pts); let a = P[0], b = P[1], m = 0; for (const p of P) for (const q of P) { const d = Math.hypot(p[0] - q[0], p[1] - q[1]); if (d > m) { m = d; a = p; b = q; } }
      if (m < 700) continue;
      const n = /^\d\d?[LRC]?\/\d\d?[LRC]?$/.test(ref) ? ref : null; let h = ((Math.atan2(b[0] - a[0], b[1] - a[1]) * 180) / Math.PI + 360) % 360;
      const num = n ? parseInt(n) * 10 : 0; if (n ? Math.abs(((h - num + 540) % 360) - 180) > 90 : h > 180) { [a, b] = [b, a]; h = (h + 180) % 360; }
      const nm = n ?? `${String(Math.round(h / 10) || 36).padStart(2, '0')}/${String(Math.round(((h + 180) % 360) / 10) || 36).padStart(2, '0')}`;
      rw.push({ n: nm.split('/').map((q) => q.replace(/^(\d)([LRC]?)$/, '0$1$2')).join('/'), a, b, width: parseFloat(ws[0].tags.width) || 45, len: Math.round(m), surface: surf(ws[0]) });
    }
    // Published runway ends (OurAirports) complete the runways whose drawing stops at the displaced threshold
    for (const r of rw) for (const l of RWY.filter((q) => q[2] === icao && q[8] && q[14] && q[8].replace(/^0/, '') === r.n.split('/')[0].replace(/^0/, ''))) {
      const L = +l[3] * 0.3048; if (Math.abs(L - r.len) < r.len * 0.015 || L < r.len) continue;
      const ux = (r.b[0] - r.a[0]) / r.len, uz = (r.b[1] - r.a[1]) / r.len, m = [(toX(+l[10]) + toX(+l[16])) / 2, (toZ(+l[9]) + toZ(+l[15])) / 2], t = (m[0] - r.a[0]) * ux + (m[1] - r.a[1]) * uz, o = [r.a[0] + ux * t, r.a[1] + uz * t];
      console.log(`  ${icao} ${r.n}: ${r.len} m drawn, ${L.toFixed(0)} m published`); r.a = [+(o[0] - (ux * L) / 2).toFixed(1), +(o[1] - (uz * L) / 2).toFixed(1)]; r.b = [+(o[0] + (ux * L) / 2).toFixed(1), +(o[1] + (uz * L) / 2).toFixed(1)]; r.len = Math.round(L);
    }
    rw.sort((p, q) => q.len - p.len);
    if (!rw.length) { console.log('  NO RUNWAY for', icao); continue; }
    let y = 0, c = 0; for (const r of rw) for (let i = 0; i <= 10; i++) { y += heightAt(r.a[0] + ((r.b[0] - r.a[0]) * i) / 10, r.a[1] + ((r.b[1] - r.a[1]) * i) / 10) * r.len; c += r.len; }
    const pick = (k) => aeroAll.filter((w) => w.tags.aeroway === k && mine(w));
    const poly = (k) => [...pick(k).filter(closed).map(pts), ...D.rels.filter((r) => r.tags.aeroway === k && r.m.every((m) => byId.has(m[0]))).map(ring).filter((p) => p && (fp ? inPoly(fp, p[0][0], p[0][1]) : Math.hypot(p[0][0] - cx, p[0][1] - cz) < R)).map((p) => p.map((q) => [+q[0].toFixed(1), +q[1].toFixed(1)]))];
    const thin = (l, t = 0.7) => { const m = simplify(l, t); return l.filter((_, i) => m[i]); };
    const taxi = [...pick('taxiway'), ...pick('taxilane')].filter((w) => !closed(w)).map((w) => ({ w, p: pts(w) }));
    // Junctions must survive the simplification: they carry the taxi routes
    const use = new Map(); for (const { w } of taxi) for (const n of new Set(w.n)) use.set(n, (use.get(n) || 0) + 1); for (const w of pick('parking_position')) for (const n of w.n) use.set(n, (use.get(n) || 0) + 1);
    const keepTaxi = taxi.map(({ w, p }) => { const m = simplify(p, 0.6, w.n.map((n) => use.get(n) > 1)); return p.filter((_, i) => m[i]); });
    const A = { icao, x: +cx.toFixed(0), z: +cz.toFixed(0), y: +(y / c).toFixed(2), runways: rw, taxi: keepTaxi, aprons: poly('apron').map((p) => thin(p)), terminals: [...poly('terminal')].map((p) => thin(p)), hangars: poly('hangar').map((p) => thin(p)), stands: pick('parking_position').filter((w) => !closed(w)).map(pts) };
    airports.push(A);
    console.log(`  ${icao} y=${A.y} (${(A.y + C.level).toFixed(0)} m) ${rw.map((r) => `${r.n} ${r.len}x${r.width} ${r.surface}`).join(', ')} | taxi ${A.taxi.length} aprons ${A.aprons.length} terminals ${A.terminals.length} hangars ${A.hangars.length} stands ${A.stands.length}`);
  }

  // ---------------------------------------------------------------- roads
  const useCount = new Map(), roadsRaw = D.ways.filter((w) => w.tags.highway && CLASS[w.tags.highway.replace('_link', '')] !== undefined && w.n.length > 1 && w.tags.area !== 'yes');
  for (const w of roadsRaw) w.n.forEach((n, i) => useCount.set(n, (useCount.get(n) || 0) + (i === 0 || i === w.n.length - 1 ? 1 : 2)));
  const names = [''], nameIdx = new Map([['', 0]]), recs = [];
  for (const w of roadsRaw) {
    const hw = w.tags.highway, link = hw.endsWith('_link'), cls = CLASS[hw.replace('_link', '')], mid = w.n[w.n.length >> 1];
    if (cls >= 6 && (ID === 'paris' || w.tags.service)) continue;
    if (!inCity(X[mid], Z[mid], cls <= 3 ? 15000 : 0) || Math.abs(X[mid]) > 32000 || Math.abs(Z[mid]) > 32000) continue;
    const p0 = w.n.map((n) => [X[n], Z[n]]), mk = simplify(p0, cls <= 3 ? 0.3 : 0.7, w.n.map((n) => (useCount.get(n) || 0) > 1)), p = p0.filter((_, i) => mk[i]);
    const name = (w.tags['name:fr'] || w.tags.name || '').replace(/[\u1200-\u137f]+.*/, ''); if (!nameIdx.has(name) && names.length < 60000) { nameIdx.set(name, names.length); names.push(name); }
    const lanes = Math.min(8, parseInt(w.tags.lanes) || 0);
    const width = Math.max(3, Math.min(30, parseFloat(w.tags.width) || (lanes ? lanes * 3.3 + 1 : WIDTH[cls] * (w.tags.oneway === 'yes' && cls <= 2 ? 0.72 : 1) * (link ? 0.62 : 1))));
    const s = w.tags.surface || '', paved = /asphalt|paved|concrete|paving|sett|cobble/.test(s) && !/unpaved/.test(s) ? 1 : s ? 0 : cls <= 3 || C.look === 'temperate' ? 1 : 0;
    recs.push({ cls, link, name: nameIdx.get(name) ?? 0, width, lanes, paved, one: w.tags.oneway === 'yes' || w.tags.junction === 'roundabout' || hw === 'motorway' ? 1 : 0, rb: w.tags.junction === 'roundabout' ? 1 : 0, bridge: w.tags.bridge && w.tags.bridge !== 'no' ? 1 : 0, tunnel: w.tags.tunnel === 'yes' ? 1 : 0, layer: Math.max(-2, Math.min(3, parseInt(w.tags.layer) || 0)), p });
  }
  recs.sort((a, b) => a.cls - b.cls);
  {
    const head = [], first = [], delta = [];
    for (const r of recs) {
      // Long straight pieces are cut so that every step fits 16 bits
      const q = [r.p[0]]; for (let i = 1; i < r.p.length; i++) { const [ax, az] = q[q.length - 1], [bx, bz] = r.p[i], n = Math.ceil(Math.max(Math.abs(bx - ax), Math.abs(bz - az)) / 3000); for (let k = 1; k <= Math.max(1, n); k++) q.push([ax + ((bx - ax) * k) / Math.max(1, n), az + ((bz - az) * k) / Math.max(1, n)]); } r.p = q;
      head.push(r.cls, (r.link ? 1 : 0) | (r.paved << 1) | (r.one << 2) | (r.rb << 3) | (r.bridge << 4) | (r.tunnel << 5), Math.round(r.width * 8), r.lanes, r.layer + 8, r.name & 255, r.name >> 8, r.p.length & 255, r.p.length >> 8);
      let px = 0, pz = 0; r.p.forEach((c, i) => { const x = Math.round(c[0] * 10), z = Math.round(c[1] * 10); if (!i) first.push(x, z); else delta.push(x - px, z - pz); px = x; pz = z; });
    }
    const hb = Buffer.alloc(12); hb.writeUInt32LE(recs.length, 0); hb.writeUInt32LE(delta.length, 4);
    const nd = delta.length / 2, pl = Buffer.alloc(nd * 4); for (let i = 0; i < nd; i++) { const a = delta[i * 2] & 0xffff, b = delta[i * 2 + 1] & 0xffff; pl[i] = a & 255; pl[nd + i] = a >> 8; pl[nd * 2 + i] = b & 255; pl[nd * 3 + i] = b >> 8; }
    const hs = Buffer.alloc(recs.length * 9); for (let i = 0; i < recs.length; i++) for (let k = 0; k < 9; k++) hs[k * recs.length + i] = head[i * 9 + k];
    const f = gz(Buffer.concat([hb, hs, Buffer.from(Int32Array.from(first).buffer), pl])); fs.writeFileSync(path.join(OUT, 'roads.dat'), f); lap(`${recs.length} roads, ${nd} segments, ${(f.length / 1e6).toFixed(2)}MB`);
  }
  const RG = { x0: -32768, z0: -32768, cell: 16, w: 4096, h: 4096 }, major = new Uint8Array(RG.w * RG.h);
  for (const r of recs) if (r.cls <= 3) for (let i = 0; i + 1 < r.p.length; i++) { const [ax, az] = r.p[i], [bx, bz] = r.p[i + 1], n = Math.ceil(Math.hypot(bx - ax, bz - az) / 12) + 1; for (let k = 0; k <= n; k++) { const a = Math.floor((ax + ((bx - ax) * k) / n - RG.x0) / 16), b = Math.floor((az + ((bz - az) * k) / n - RG.z0) / 16); if (a >= 0 && b >= 0 && a < RG.w && b < RG.h) major[b * RG.w + a] = 1; } }
  const dMaj = distanceTo(major, RG.w, RG.h, 1), majorDist = (x, z) => dMaj[wk(x, z)] * 16;

  // ---------------------------------------------------------------- buildings
  const LU = new Uint8Array(512 * 512); // 128 m cells: 1 industry
  for (const w of D.ways) if (/industrial|port|depot/.test(w.tags.landuse || '') && closed(w)) { const e = []; wayEdges(w, e); fillEvenOdd(e, { x0: -32768, z0: -32768, cell: 128, w: 512, h: 512 }, (i, j) => { LU[j * 512 + i] = 1; }); }
  const industry = (x, z) => LU[Math.floor((z + 32768) / 128) * 512 + Math.floor((x + 32768) / 128)] === 1;
  const tiles = new Map(), polys = new Map(), all = []; let count = 0;
  const obb = (P) => { let best = null; for (let i = 0; i + 1 < P.length; i++) { const dx = P[i + 1][0] - P[i][0], dz = P[i + 1][1] - P[i][1], l = Math.hypot(dx, dz); if (l < 0.6) continue; const ux = dx / l, uz = dz / l; let a0 = 1e9, a1 = -1e9, b0 = 1e9, b1 = -1e9; for (const [x, z] of P) { const a = x * ux + z * uz, b = -x * uz + z * ux; if (a < a0) a0 = a; if (a > a1) a1 = a; if (b < b0) b0 = b; if (b > b1) b1 = b; } const A = (a1 - a0) * (b1 - b0); if (!best || A < best.A) { const ca = (a0 + a1) / 2, cb = (b0 + b1) / 2; best = { A, x: ca * ux - cb * uz, z: ca * uz + cb * ux, w: a1 - a0, d: b1 - b0, ang: Math.atan2(uz, ux) }; } } return best; };
  const area = (P) => { let a = 0; for (let i = 0; i + 1 < P.length; i++) a += P[i][0] * P[i + 1][1] - P[i + 1][0] * P[i][1]; return a / 2; };
  for (const r of D.rels) if (r.tags.building && r.tags.building !== 'no') { const o = r.m.filter((m) => m[1] === 'outer' && byId.has(m[0])); if (o.length === 1) { const w = byId.get(o[0][0]); w.tags = { ...w.tags, ...r.tags }; } }
  const put = (b) => { const tx = Math.floor((b.X + 32768) / BT), tz = Math.floor((b.Z + 32768) / BT), key = tx + '_' + tz; if (!tiles.has(key)) { tiles.set(key, []); polys.set(key, []); } b.x = b.X + 32768 - tx * BT; b.z = b.Z + 32768 - tz * BT; while (b.ang < 0) b.ang += Math.PI; while (b.ang >= Math.PI) b.ang -= Math.PI; tiles.get(key).push(b); all.push(b.X, b.Z, b.w, b.d, b.ang, b.lv, hash(count), b.type & 63); count++; return key; };
  const tall = (C.tall ?? []).map(([a, b, r, l, h]) => [toX(b), toZ(a), r, l, h]);
  // Bounding box of the city boundary keeps the point test cheap
  const pb = paris && paris.reduce((b, q) => [Math.min(b[0], q[0]), Math.max(b[1], q[0]), Math.min(b[2], q[1]), Math.max(b[3], q[1])], [1e9, -1e9, 1e9, -1e9]), pr = paris && (() => { const g = { x0: -32768, z0: -32768, cell: 64, w: 1024, h: 1024 }, m = new Uint8Array(1024 * 1024); fillEvenOdd(paris.map((a, i) => { const b = paris[(i + 1) % paris.length]; return [a[0], a[1], b[0], b[1]]; }), g, (i, j) => { m[j * 1024 + i] = 1; }); return m; })();
  void pb;
  const inParis = (x, z) => !!pr && pr[Math.floor((z + 32768) / 64) * 1024 + Math.floor((x + 32768) / 64)] === 1;
  for (const w of D.ways) {
    const T = w.tags; if (!T.building || T.building === 'no' || w.n.length < 4 || !closed(w) || !inCity(X[w.n[0]], Z[w.n[0]], -20)) continue;
    const P = w.n.map((n) => [X[n], Z[n]]), o = obb(P), A = Math.abs(area(P)); if (!o || A < C.minArea || o.w > 420 || o.d > 420) continue;
    const u = hash(w.id), u2 = hash(w.id + 77), md = majorDist(o.x, o.z); let lv = parseFloat(T['building:levels']) || 0; const ht = parseFloat(T.height) || 0; if (ht > 2) lv = ht / 3.2; if (lv > 90) lv = 0;
    const known = lv > 0, t = tall.find(([x, z, r]) => Math.hypot(o.x - x, o.z - z) < r), pin = inParis(o.x, o.z), ind = industry(o.x, o.z) || /warehouse|industrial|hangar/.test(T.building);
    if (!lv) {
      if (pin) lv = A > 70 ? 5 + Math.floor(u * 2.6) : 2 + Math.floor(u * 3);
      else if (t && A > 230) { const f = 1 - Math.hypot(o.x - t[0], o.z - t[1]) / t[2]; lv = t[3] + Math.floor(u * u * (t[4] - t[3]) * (0.35 + f)); }
      else if (ID === 'paris') lv = A < 170 ? 1 + Math.round(u) : A < 1500 ? 3 + Math.floor(u * 4) : u > 0.7 ? 4 : 2;
      else if (ID === 'nairobi') lv = A > 260 ? 2 + Math.floor(u * u * 6) : A > 120 ? 1 + Math.floor(u * 1.7) : 1;
      else if (ID === 'addis') lv = A > 300 ? 2 + Math.floor(u * u * 6) : A > 150 ? 1 + Math.floor(u * 2) : 1;
      else lv = A > 500 ? 1 + Math.floor(u * 2.4) : A > 220 && u > 0.6 ? 2 : u > 0.965 ? 2 : 1;
    }
    let type = 0;
    if (/church|cathedral|chapel|mosque|temple/.test(T.building) || (T.amenity === 'place_of_worship' && A > 180)) type = 6;
    else if (lv >= 9) type = u2 > 0.45 ? 3 : 4;
    else if (T.building === 'school' || T.amenity === 'school') type = ID === 'paris' ? 1 : 7;
    else if (A > 650 && lv <= 3 && (ind || A > 3000)) type = 5;
    else if (pin && lv >= 3 && !/office|commercial/.test(T.building)) type = 8; // stone front, zinc roof
    else if (lv >= 5) type = /office|commercial|hotel/.test(T.building) || u2 > 0.62 ? 4 : 1;
    else if (ID !== 'paris' && md < 34 && (A > 70 || lv > 1)) type = 2;
    else if (lv >= 3 || A > 420) type = 1;
    void known;
    const poly = A > 300 && A / o.A < 0.86 && P.length > 5, b = { X: o.x, Z: o.z, w: o.w, d: o.d, ang: o.ang, lv: Math.max(1, Math.min(80, Math.round(lv))), type, poly: 0, A };
    const key = put(b);
    if (poly) { let Q = P.slice(0, -1); if (area(P) < 0) Q.reverse(); const mk = simplify([...Q, Q[0]], 0.7); Q = Q.filter((_, i) => mk[i]); if (Q.length >= 4 && Q.length < 90) { b.poly = 1; polys.get(key).push([b, Q.map((q) => [q[0] - o.x, q[1] - o.z])]); } }
  }
  const real = count;
  if (C.infill) {
    // Streets mapped in OSM whose plots have no mapped houses yet; flag 0x40 marks these generated houses
    const OG = { x0: BOX.x0, z0: BOX.z0, cell: 4, w: C.box.w * 1024, h: C.box.h * 1024 }, occ = new Uint8Array(OG.w * OG.h);
    const stamp = (x, z, hw, hd, a, v) => { const ca = Math.cos(a), sa = Math.sin(a), R = Math.hypot(hw, hd); for (let j = Math.max(0, Math.floor((z - R - OG.z0) / 4)); j <= Math.min(OG.h - 1, Math.floor((z + R - OG.z0) / 4)); j++) for (let i = Math.max(0, Math.floor((x - R - OG.x0) / 4)); i <= Math.min(OG.w - 1, Math.floor((x + R - OG.x0) / 4)); i++) { const px = OG.x0 + (i + 0.5) * 4 - x, pz = OG.z0 + (j + 0.5) * 4 - z; if (Math.abs(px * ca + pz * sa) <= hw && Math.abs(-px * sa + pz * ca) <= hd) { if (v === 2) { if (occ[j * OG.w + i]) return false; } else occ[j * OG.w + i] = 1; } } return true; };
    const cov = new Float32Array(1024 * 1024), ck = (x, z) => Math.floor((z + 16384) / 32) * 1024 + Math.floor((x + 16384) / 32);
    for (let k = 0; k < all.length; k += 8) { stamp(all[k], all[k + 1], all[k + 2] / 2 + 1, all[k + 3] / 2 + 1, all[k + 4], 1); cov[ck(all[k], all[k + 1])]++; }
    for (const r of recs) for (let i = 0; i + 1 < r.p.length; i++) { const [ax, az] = r.p[i], [bx, bz] = r.p[i + 1]; stamp((ax + bx) / 2, (az + bz) / 2, Math.hypot(bx - ax, bz - az) / 2 + 1, r.width / 2 + 0.8, Math.atan2(bz - az, bx - ax), 1); }
    for (const w of D.ways) { const g = w.tags; if (closed(w) && (/cemetery|military|forest|farmland|recreation|reservoir|basin|railway|grass|meadow|quarry/.test(g.landuse || '') || /park|stadium|pitch|golf|garden|sports/.test(g.leisure || '') || /wood|wetland|water|scrub/.test(g.natural || '') || /aerodrome|apron/.test(g.aeroway || ''))) { const e = []; wayEdges(w, e); fillEvenOdd(e, OG, (i, j) => { occ[j * OG.w + i] = 1; }); } }
    const near = (x, z) => { let s = 0; const k = ck(x, z); for (let b = -2; b <= 2; b++) for (let a = -2; a <= 2; a++) s += cov[k + b * 1024 + a] || 0; return s; };
    for (const r of recs) {
      if (r.cls > 5 || r.link || r.bridge || r.rb) continue;
      for (let i = 0; i + 1 < r.p.length; i++) {
        const [ax, az] = r.p[i], [bx, bz] = r.p[i + 1], L = Math.hypot(bx - ax, bz - az), q = Math.hypot(ax, az) / C.infill; if (L < 10 || q > 1 || !inCity(ax, az, -60)) continue;
        const ux = (bx - ax) / L, uz = (bz - az) / L, ang = Math.atan2(uz, ux);
        for (const side of [-1, 1]) for (let row = 0; row < 2; row++) { let s = 3 + hash(i * 31 + row + (ax | 0)) * 6; while (s < L - 6) {
          const a = hash2((ax + ux * s) * 7, (az + uz * s) * 7, side + row * 5), a2 = hash(a * 1e9), a3 = hash(a2 * 1e9), comm = r.cls <= 3 && row === 0, w = comm ? 9 + a * 11 : 7.5 + a * 6, d = comm ? 9 + a2 * 7 : 7 + a2 * 6, o = side * (r.width / 2 + (comm ? 4 : 2.4) + d / 2 + row * 16 + a3 * 2.2), x = ax + ux * (s + w / 2) - uz * o, z = az + uz * (s + w / 2) + ux * o; s += w + 2 + a3 * 7;
          if (!inCity(x, z, -20) || near(x, z) > 4 || a3 > 0.95 - q * 0.5 || shore(x, z) < 40 || pond(x, z) < 30 || Math.abs(heightAt(x + 12, z) - heightAt(x - 12, z)) + Math.abs(heightAt(x, z + 12) - heightAt(x, z - 12)) > 11 || !stamp(x, z, w / 2 + 0.8, d / 2 + 0.8, ang, 2)) continue;
          stamp(x, z, w / 2 + 0.6, d / 2 + 0.6, ang, 1); put({ X: x, Z: z, w, d, ang: ang + (a - 0.5) * 0.05, lv: comm ? 1 + Math.floor(a2 * a2 * 2.6) : 1, type: (comm ? 2 : 0) | 0x40, poly: 0, A: w * d });
        } }
      }
    }
  }
  lap(`${real} mapped buildings + ${count - real} generated`);
  let bytes = 0; const index = {};
  for (const f of fs.readdirSync(path.join(OUT, 'b'))) fs.unlinkSync(path.join(OUT, 'b', f));
  for (const [key, list] of tiles) {
    list.sort((a, b) => b.A * Math.sqrt(b.lv) - a.A * Math.sqrt(a.lv)); const n = list.length, pos = new Map(list.map((b, i) => [b, i])), pl = polys.get(key).map(([b, q]) => [pos.get(b), q]).sort((a, b) => a[0] - b[0]);
    const u16 = new Uint16Array(n * 5), u8 = Buffer.alloc(n * 2); list.forEach((b, i) => { u16[i] = Math.max(0, Math.min(65535, Math.round(b.x * 63.9))); u16[n + i] = Math.max(0, Math.min(65535, Math.round(b.z * 63.9))); u16[2 * n + i] = Math.round(b.w * 100); u16[3 * n + i] = Math.round(b.d * 100); u16[4 * n + i] = Math.round((b.ang / Math.PI) * 65535); u8[i] = b.lv; u8[n + i] = b.type | (b.poly << 7); });
    const pw = []; for (const [i, q] of pl) { pw.push(i, q.length); for (const c of q) pw.push(Math.round(c[0] * 20) & 0xffff, Math.round(c[1] * 20) & 0xffff); }
    const src = Buffer.from(u16.buffer), sp = Buffer.alloc(src.length); for (let i = 0; i < u16.length; i++) { sp[i] = src[i * 2]; sp[u16.length + i] = src[i * 2 + 1]; }
    const h = Buffer.alloc(8); h.writeUInt32LE(n, 0); h.writeUInt32LE(pw.length, 4); const f = gz(Buffer.concat([h, sp, u8, Buffer.from(Uint16Array.from(pw).buffer)])); fs.writeFileSync(path.join(OUT, 'b', key + '.dat'), f); bytes += f.length; index[key] = n;
  }
  lap(`${tiles.size} tiles, ${(bytes / 1e6).toFixed(2)}MB, densest ${Math.max(...Object.values(index))}`);

  const places = D.nodes.filter((n) => n.tags.place && /suburb|quarter|neighbourhood|town|village/.test(n.tags.place)).map((n) => ({ n: (n.tags['name:fr'] || n.tags['name:en'] || n.tags.name || '').replace(/[\u1200-\u137f]+.*/, '').trim(), x: Math.round(toX(n.lon)), z: Math.round(toZ(n.lat)) })).filter((n) => n.n && Math.abs(n.x) < 30000 && Math.abs(n.z) < 30000);
  const rails = D.ways.filter((w) => w.tags.railway === 'rail' && !w.tags.tunnel && !w.tags.service && inCity(X[w.n[0]], Z[w.n[0]])).map(pts);
  const images_ = []; for (let j = 0; j < 16; j++) for (let i = 0; i < 16; i++) { const cx = -32768 + (i + 0.5) * GT, cz = -32768 + (j + 0.5) * GT; if ((cx > BOX.x0 && cx < BOX.x1 && cz > BOX.z0 && cz < BOX.z1) || airports.some((a) => Math.abs(a.x - cx) < GT * 0.72 && Math.abs(a.z - cz) < GT * 0.72)) images_.push(i + '_' + j); }
  const attribution = '© OpenStreetMap contributors (ODbL). Elevation: AWS Terrain Tiles.';
  fs.writeFileSync(path.join(OUT, 'meta.json'), JSON.stringify({ version: 2, attribution, lat: C.lat, lon: C.lon, level: C.level, hscale: C.hscale, look: C.look, water: hasRiver, height: HG, names, districts: districts.map((d) => ({ name: d.name, p: d.p })), places, airports, rails, tiles: index, images: images_ }));
  lap(`meta ${(fs.statSync(path.join(OUT, 'meta.json')).size / 1e6).toFixed(2)}MB, ${places.length} places, ${images_.length} ground images`);

  const lu = []; for (const w of D.ways) { const k = w.tags.landuse || (w.tags.leisure && 'l_' + w.tags.leisure) || (w.tags.natural && 'n_' + w.tags.natural); if (k && k !== 'n_water' && k !== 'n_coastline' && closed(w)) lu.push([k, Float32Array.from(w.n.flatMap((n) => [X[n], Z[n]]))]); }
  for (const r of D.rels) { const k = r.tags.landuse || (r.tags.leisure && 'l_' + r.tags.leisure) || (r.tags.natural && 'n_' + r.tags.natural); if (k && k !== 'n_water' && r.m.length && r.m.every((m) => byId.has(m[0])) && r.m.filter((m) => m[1] !== 'inner').length < 30) { const p = ring(r); if (p) lu.push([k, Float32Array.from(p.flat())]); } }
  const streams = D.ways.filter((w) => /river|stream|canal/.test(w.tags.waterway || '') && !w.tags.tunnel).map((w) => [w.tags.waterway, Float32Array.from(w.n.flatMap((n) => [X[n], Z[n]]))]);
  const aero = airports.flatMap((a) => [...a.aprons.map((p) => ['apron', p.flat()]), ...a.taxi.map((p) => ['taxiway', p.flat()]), ...a.runways.map((r) => ['runway', [...r.a, ...r.b], r.width, r.surface])]);
  fs.writeFileSync(path.join(CACHE, ID + '-bake.v8'), v8.serialize({ H, water, all: Float32Array.from(all), recs: recs.map((r) => ({ cls: r.cls, width: r.width, paved: r.paved, tunnel: r.tunnel, p: Float32Array.from(r.p.flat()) })), lu, streams, aero, rails: rails.map((r) => Float32Array.from(r.flat())) }));
  if (process.argv[3] === 'data') return;
  await images(images_);
}

async function images(list) {
  const t1 = Date.now();
  const jobs = [{ ov: true }, ...list.map((k) => ({ key: k }))]; let total = 0;
  for (const f of fs.readdirSync(path.join(OUT, 'g'))) fs.unlinkSync(path.join(OUT, 'g', f));
  await Promise.all([...Array(6)].map(() => new Promise((res, rej) => { const w = new Worker(fileURLToPath(import.meta.url), { workerData: { id: ID }, resourceLimits: { maxOldGenerationSizeMb: 5000 } }); const next = () => { const j = jobs.shift(); if (j) w.postMessage(j); else { w.terminate(); res(); } }; w.on('message', (m) => { total += m.size ?? 0; next(); }); w.on('error', rej); })));
  console.log(`${ID} imagery ${(total / 1e6).toFixed(1)}MB, ${((Date.now() - t1) / 1000).toFixed(0)}s`);
}

// ================================================================== painted ground
async function bakeWorker() {
  // land: two open-country tones; wood: trees; town: ground between houses; soil: bare slopes; leaf: share of gardens in town
  const LOOKS = {
    temperate: { land: [[122, 134, 78], [158, 150, 98]], wood: [50, 72, 42], town: [126, 122, 114], soil: [150, 128, 96], leaf: 0.42, forest: -0.04, fields: 1, road: [84, 84, 86], dirt: [160, 148, 124], roofs: [[112, 116, 122], [126, 130, 136], [98, 102, 110], [152, 96, 72], [138, 84, 64], [168, 164, 156], [120, 118, 116], [106, 110, 118]] },
    highland: { land: [[150, 140, 88], [118, 126, 72]], wood: [52, 76, 44], town: [148, 134, 112], soil: [156, 112, 82], leaf: 0.3, forest: 0.02, fields: 0.6, road: [92, 90, 88], dirt: [168, 146, 116], roofs: [[150, 104, 78], [168, 164, 158], [186, 184, 180], [124, 88, 70], [140, 136, 132], [104, 128, 112], [178, 170, 158], [112, 120, 134]] },
    green: { land: [[92, 122, 58], [124, 136, 68]], wood: [44, 72, 34], town: [150, 118, 84], soil: [164, 96, 62], leaf: 0.5, forest: 0.03, fields: 0.8, road: [90, 88, 86], dirt: [176, 122, 84], roofs: [[158, 88, 58], [170, 100, 68], [146, 78, 54], [168, 164, 158], [140, 90, 66], [120, 126, 132], [182, 120, 86], [150, 146, 140]] },
    savanna: { land: [[168, 156, 100], [142, 142, 82]], wood: [62, 82, 44], town: [152, 138, 112], soil: [150, 104, 74], leaf: 0.4, forest: 0, fields: 0.3, road: [88, 87, 86], dirt: [170, 138, 104], roofs: [[156, 92, 66], [172, 168, 162], [140, 82, 62], [186, 182, 176], [120, 122, 126], [148, 108, 84], [104, 116, 106], [164, 156, 146]] },
    laterite: { land: [[134, 132, 70], [164, 128, 80]], wood: [70, 90, 46], town: [162, 128, 98], soil: [166, 108, 74], leaf: 0.44, forest: 0.02, fields: 0.35, road: [94, 90, 86], dirt: [178, 130, 94], roofs: [[156, 100, 74], [170, 166, 160], [188, 186, 182], [138, 88, 66], [146, 142, 138], [160, 82, 60], [128, 122, 114], [178, 148, 118]] },
    lava: { land: [[84, 116, 52], [104, 128, 62]], wood: [40, 68, 32], town: [98, 90, 82], soil: [74, 66, 60], leaf: 0.3, forest: 0.05, fields: 0.6, road: [82, 80, 80], dirt: [104, 94, 86], roofs: [[156, 106, 82], [170, 166, 162], [188, 186, 182], [130, 90, 72], [146, 142, 138], [110, 122, 138], [120, 112, 104], [176, 150, 122]] },
  };
  const K = LOOKS[C.look], B = v8.deserialize(fs.readFileSync(path.join(CACHE, ID + '-bake.v8'))), { H, water } = B;
  const heightAt = (x, z) => { const u = (x - HG.x0) / 64, v = (z - HG.z0) / 64, i = Math.max(0, Math.min(HG.w - 2, Math.floor(u))), j = Math.max(0, Math.min(HG.h - 2, Math.floor(v))), a = u - i, b = v - j, k = j * HG.w + i; return (H[k] * (1 - a) + H[k + 1] * a) * (1 - b) + (H[k + HG.w] * (1 - a) + H[k + HG.w + 1] * a) * b; };
  const UN = 2048; let den = new Float32Array(UN * UN);
  for (let k = 0; k < B.all.length; k += 8) { const i = Math.floor((B.all[k] + 32768) / 32), j = Math.floor((B.all[k + 1] + 32768) / 32); if (i >= 0 && j >= 0 && i < UN && j < UN) den[j * UN + i] += (B.all[k + 2] * B.all[k + 3]) / 1024; }
  for (let p = 0; p < 4; p++) { const o = new Float32Array(den.length); for (let j = 1; j < UN - 1; j++) for (let i = 1; i < UN - 1; i++) { const k = j * UN + i; o[k] = (den[k - 1] + den[k] + den[k + 1] + den[k - UN - 1] + den[k - UN] + den[k - UN + 1] + den[k + UN - 1] + den[k + UN] + den[k + UN + 1]) / 9; } den = o; }
  const density = (x, z) => { const u = (x + 32768) / 32 - 0.5, v = (z + 32768) / 32 - 0.5, i = Math.floor(u), j = Math.floor(v); if (i < 0 || j < 0 || i >= UN - 1 || j >= UN - 1) return 0; const a = u - i, b = v - j, k = j * UN + i; return (den[k] * (1 - a) + den[k + 1] * a) * (1 - b) + (den[k + UN] * (1 - a) + den[k + UN + 1] * a) * b; };
  const isWater = (x, z) => { const u = (x + 32768) / 16 - 0.5, v = (z + 32768) / 16 - 0.5, i = Math.max(0, Math.min(4094, Math.floor(u))), j = Math.max(0, Math.min(4094, Math.floor(v))), a = u - i, b = v - j, k = j * 4096 + i; return (water[k] * (1 - a) + water[k + 1] * a) * (1 - b) + (water[k + 4096] * (1 - a) + water[k + 4097] * a) * b; };
  // Irregular plots: nearest of jittered points, each with its own tone
  const plot = (x, z, s, seed) => { const i = Math.floor(x / s), j = Math.floor(z / s); let b = 1e9, id = 0; for (let q = -1; q <= 1; q++) for (let p = -1; p <= 1; p++) { const px = (i + p + hash2(i + p, j + q, seed)) * s, pz = (j + q + hash2(i + p, j + q, seed + 1)) * s, d = Math.abs(x - px) + Math.abs(z - pz) * 1.3; if (d < b) { b = d; id = hash2(i + p, j + q, seed + 2); } } return id; };
  const vol = ID === 'goma' ? { x: toX(29.2495), z: toZ(-1.5205) } : null;
  const bake = (x0, z0, size, px, detail) => {
    const cell = size / px, g = { x0, z0, cell, w: px, h: px }, P0 = new Float32Array(px * px * 3);
    const set = (i, j, r, gg, b, a = 1) => { if (i < 0 || j < 0 || i >= px || j >= px) return; const k = (j * px + i) * 3; P0[k] += (r - P0[k]) * a; P0[k + 1] += (gg - P0[k + 1]) * a; P0[k + 2] += (b - P0[k + 2]) * a; };
    for (let j = 0; j < px; j++) for (let i = 0; i < px; i++) {
      const x = x0 + (i + 0.5) * cell, z = z0 + (j + 0.5) * cell, k = (j * px + i) * 3, h = heightAt(x, z), sl = Math.hypot(heightAt(x + 40, z) - heightAt(x - 40, z), heightAt(x, z + 40) - heightAt(x, z - 40)) / 80;
      const n1 = fbm(x / 1100, z / 1100, 4, 3), n2 = fbm(x / 90, z / 90, 3, 9), n3 = hash2(i, j, 5), m1 = Math.max(0, Math.min(1, (n1 - 0.3) * 2.4)), u = Math.min(1, density(x, z) * 5.5);
      let [r, gg, b] = [0, 1, 2].map((c) => K.land[0][c] + (K.land[1][c] - K.land[0][c]) * m1);
      if (K.fields) { const s = ID === 'paris' ? 420 : 150, f = plot(x, z, s, 61), a = K.fields * (1 - u) * (0.35 + 0.65 * Math.min(1, Math.max(0, 1 - sl * 2.4))); const tone = f < 0.3 ? K.land[0] : f < 0.6 ? K.land[1] : f < 0.8 ? K.soil : [K.land[0][0] * 0.86, K.land[0][1] * 1.02, K.land[0][2] * 0.86]; r += (tone[0] - r) * a * 0.62; gg += (tone[1] - gg) * a * 0.62; b += (tone[2] - b) * a * 0.62; }
      const forest = Math.max(0, Math.min(1, (fbm(x / 1500, z / 1500, 4, 21) + (fbm(x / 420, z / 420, 3, 23) - 0.5) * 0.5 + sl * 0.8 + K.forest - 0.5) * 2.4)) * 0.62 * (1 - Math.min(1, u * 1.6)); r += (K.wood[0] - r) * forest; gg += (K.wood[1] - gg) * forest; b += (K.wood[2] - b) * forest;
      const ero = Math.max(0, Math.min(1, (sl - 0.2) * 4)) * Math.max(0, Math.min(1, (n2 - 0.52) * 6)) * (detail ? 0.8 : 0.3); r += (K.soil[0] - r) * ero; gg += (K.soil[1] - gg) * ero; b += (K.soil[2] - b) * ero;
      if (vol) { // Old and recent flows of the Nyiragongo run down to the lake
        const dx = x - vol.x, dz = z - vol.z, d = Math.hypot(dx, dz), a = Math.atan2(dx, -dz), flow = Math.max(0, 1 - Math.abs(a + 0.05 + (n1 - 0.5) * 0.7) / 0.34) * Math.max(0, Math.min(1, (17500 - d) / 6000)), cone = Math.max(0, 1 - d / 4200), l = Math.min(1, Math.max(flow * (0.4 + n2), cone * 1.4)) * (1 - u * 0.6); r += (58 + n2 * 16 - r) * l; gg += (54 + n2 * 14 - gg) * l; b += (52 + n2 * 12 - b) * l;
      }
      if (u > 0.02) {
        const s = 0.86 + n2 * 0.26; r += (K.town[0] * s - r) * u; gg += (K.town[1] * s - gg) * u; b += (K.town[2] * s - b) * u;
        const t = noise2(x / 9, z / 9, 41) * 0.6 + noise2(x / 23, z / 23, 43) * 0.4, lf = K.leaf; if (detail && t > 1 - lf * 0.62) { const a = Math.min(1, (t - 1 + lf * 0.62) * 9) * 0.86; r += (K.wood[0] + n3 * 14 - r) * a; gg += (K.wood[1] + 4 + n3 * 18 - gg) * a; b += (K.wood[2] + n3 * 8 - b) * a; } else if (!detail) { r += (K.wood[0] * 1.4 - r) * lf * 0.4; gg += (K.wood[1] * 1.3 - gg) * lf * 0.4; b += (K.wood[2] * 1.4 - b) * lf * 0.4; }
      } else if (detail) { const t = noise2(x / 11, z / 11, 47); if (t > 0.74) { const a = (t - 0.74) * 2.4 * (0.4 + forest); r += (K.wood[0] - r) * a; gg += (K.wood[1] - gg) * a; b += (K.wood[2] - b) * a; } }
      const g0 = 1 + (n3 - 0.5) * 0.06 + (n2 - 0.5) * 0.1; P0[k] = r * g0; P0[k + 1] = gg * g0; P0[k + 2] = b * g0; void h;
    }
    const inView = (P) => { let a = 1e9, b = -1e9, c = 1e9, d = -1e9; for (let i = 0; i < P.length; i += 2) { a = Math.min(a, P[i]); b = Math.max(b, P[i]); c = Math.min(c, P[i + 1]); d = Math.max(d, P[i + 1]); } return b > x0 - 60 && a < x0 + size + 60 && d > z0 - 60 && c < z0 + size + 60; };
    const poly = (P, r, gg, b, a, tex = 0.1) => { const e = []; for (let i = 0; i + 3 < P.length; i += 2) e.push([P[i], P[i + 1], P[i + 2], P[i + 3]]); e.push([P[P.length - 2], P[P.length - 1], P[0], P[1]]); fillEvenOdd(e, g, (i, j) => { const n = 1 + (fbm((x0 + i * cell) / 60, (z0 + j * cell) / 60, 2, 71) - 0.5) * tex * 3; set(i, j, r * n, gg * n, b * n, a); }); };
    const w = K.wood, gr = K.land[0], LU = { forest: [...w, 0.88], n_wood: [...w, 0.88], grass: [gr[0] * 0.95, gr[1] * 1.04, gr[2] * 0.9, 0.7], meadow: [...gr, 0.7], l_park: [w[0] * 1.5, w[1] * 1.45, w[2] * 1.4, 0.78], l_golf_course: [92, 130, 60, 0.8], l_nature_reserve: C.look === 'savanna' ? [164, 152, 96, 0.35] : null, n_wetland: [78, 110, 54, 0.75], n_sand: [198, 178, 138, 0.8], n_scrub: [w[0] * 1.5, w[1] * 1.35, w[2] * 1.3, 0.6], n_grassland: [...gr, 0.6], n_bare_rock: [92, 86, 80, 0.7], cemetery: [132, 138, 102, 0.6], l_pitch: [112, 134, 78, 0.75], l_garden: [w[0] * 1.5, w[1] * 1.4, w[2] * 1.4, 0.6], residential: [K.town[0] * 0.92 + 8, K.town[1] * 0.92 + 8, K.town[2] * 0.92 + 8, 0.6], industrial: [146, 142, 134, 0.4], commercial: [150, 146, 138, 0.3], orchard: [84, 104, 52, 0.7], quarry: [186, 160, 124, 0.85], railway: [122, 112, 100, 0.6] };
    for (const [k, P] of B.lu) if (LU[k] && inView(P)) poly(P, ...LU[k]);
    const line = (P, half, r, gg, b, a, soft = 0.8) => {
      for (let q = 0; q + 3 < P.length; q += 2) {
        const ax = P[q], az = P[q + 1], bx = P[q + 2], bz = P[q + 3], R = half + soft * cell + cell; if (Math.max(ax, bx) < x0 - R || Math.min(ax, bx) > x0 + size + R || Math.max(az, bz) < z0 - R || Math.min(az, bz) > z0 + size + R) continue;
        const i0 = Math.max(0, Math.floor((Math.min(ax, bx) - R - x0) / cell)), i1 = Math.min(px - 1, Math.ceil((Math.max(ax, bx) + R - x0) / cell)), j0 = Math.max(0, Math.floor((Math.min(az, bz) - R - z0) / cell)), j1 = Math.min(px - 1, Math.ceil((Math.max(az, bz) + R - z0) / cell)), dx = bx - ax, dz = bz - az, L = dx * dx + dz * dz || 1e-9;
        for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const x = x0 + (i + 0.5) * cell - ax, z = z0 + (j + 0.5) * cell - az, t = Math.max(0, Math.min(1, (x * dx + z * dz) / L)), d = Math.hypot(x - dx * t, z - dz * t), c = Math.max(0, Math.min(1, (half - d) / (cell * soft) + 0.5)); if (c > 0) set(i, j, r, gg, b, c * a); }
      }
    };
    for (const [k, P] of B.streams) if (inView(P)) { line(P, k === 'river' ? 20 : 8, w[0] * 1.2, w[1] * 1.2, w[2] * 1.2, 0.6, 3); line(P, k === 'river' ? 9 : k === 'canal' ? 7 : 1.6, 86, 90, 74, 0.85); }
    const wc = C.look === 'lava' ? [52, 82, 96] : C.look === 'temperate' ? [72, 84, 74] : [104, 98, 76];
    for (let j = 0; j < px; j++) for (let i = 0; i < px; i++) { const x = x0 + (i + 0.5) * cell, z = z0 + (j + 0.5) * cell, q = isWater(x, z); if (q > 0.35) { const n = fbm(x / 700, z / 700, 3, 55); set(i, j, wc[0] + n * 16, wc[1] + n * 16, wc[2] + n * 12, Math.min(1, (q - 0.35) * 4)); } }
    for (const r of [...B.recs].reverse()) if (!r.tunnel && inView(r.p)) { if (!detail && r.cls > 3) continue; if (r.cls <= 3) line(r.p, r.width / 2 + 2.5, K.dirt[0], K.dirt[1], K.dirt[2], C.look === 'temperate' ? 0.3 : 0.6, 1.5); if (r.paved) line(r.p, r.width / 2, ...K.road, 0.95); else line(r.p, r.width / 2, ...K.dirt, r.cls === 7 ? 0.5 : 0.82, 1.2); }
    for (const r of B.rails) if (inView(r)) line(r, 2.6, 112, 102, 92, 0.8);
    for (const [k, P, , ] of B.aero) if (inView(P)) { if (k === 'apron') poly(P, 158, 155, 147, 0.95, 0.03); if (k === 'taxiway') line(P, 11, 112, 110, 106, 0.95); }
    for (const [k, P, wd, sf] of B.aero) if (k === 'runway' && inView(P)) line(P, wd / 2, ...(/dirt|gravel|ground|unpaved|earth|laterite/.test(sf) ? K.dirt : [82, 81, 80]), 1);
    const A = B.all;
    for (let k = 0; k < A.length; k += 8) {
      const cx = A[k], cz = A[k + 1], hw = A[k + 2] / 2, hd = A[k + 3] / 2, R = Math.hypot(hw, hd) + cell; if (cx + R < x0 || cx - R > x0 + size || cz + R < z0 || cz - R > z0 + size) continue;
      const ca = Math.cos(A[k + 4]), sa = Math.sin(A[k + 4]), u = A[k + 6], lv = A[k + 5], ty = A[k + 7]; let c = K.roofs[Math.floor(u * 997) % K.roofs.length]; if (ty === 8) c = K.roofs[Math.floor(u * 997) % 3]; else if (lv > 2 || ty === 1) c = [172 + u * 24, 168 + u * 22, 160 + u * 20]; if (ty === 5) c = [168, 170, 172];
      const s0 = 0.88 + ((u * 37) % 1) * 0.24;
      for (let j = Math.max(0, Math.floor((cz - R - z0) / cell)); j <= Math.min(px - 1, Math.ceil((cz + R - z0) / cell)); j++) for (let i = Math.max(0, Math.floor((cx - R - x0) / cell)); i <= Math.min(px - 1, Math.ceil((cx + R - x0) / cell)); i++) {
        const x = x0 + (i + 0.5) * cell - cx, z = z0 + (j + 0.5) * cell - cz, a = x * ca + z * sa, b = -x * sa + z * ca, cov = Math.max(0, Math.min(1, (hw - Math.abs(a)) / cell + 0.5)) * Math.max(0, Math.min(1, (hd - Math.abs(b)) / cell + 0.5));
        if (cov > 0) { const ridge = ty === 0 && lv < 3 ? (hw > hd ? b : a) : 0, sd = s0 * (ridge > 0 ? 1.07 : ridge < 0 ? 0.9 : 1); set(i, j, c[0] * sd, c[1] * sd, c[2] * sd, cov); }
      }
    }
    const o = Buffer.alloc(px * px * 3);
    for (let j = 0; j < px; j++) for (let i = 0; i < px; i++) { const k = (j * px + i) * 3, q = ((px - 1 - j) * px + i) * 3; for (let c = 0; c < 3; c++) o[q + c] = Math.max(0, Math.min(255, P0[k + c])); }
    return o;
  };
  parentPort.on('message', async (m) => {
    const px = 2048, raw = { raw: { width: px, height: px, channels: 3 } }; let size = 0;
    if (m.ov) { const b = bake(-32768, -32768, 65536, px, false); size = (await sharp(b, raw).webp({ quality: 74 }).toFile(path.join(OUT, 'overview.webp'))).size; await sharp(b, raw).resize(900).png().toFile(path.join(CACHE, ID + '-overview.png')); }
    else { const [i, j] = m.key.split('_').map(Number); size = (await sharp(bake(-32768 + i * GT, -32768 + j * GT, GT, px, true), raw).resize(1024, 1024, { kernel: 'lanczos3' }).webp({ quality: 66 }).toFile(path.join(OUT, 'g', m.key + '.webp'))).size; }
    parentPort.postMessage({ size });
  });
  parentPort.postMessage({});
}
