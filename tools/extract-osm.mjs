// Parallel OSM PBF reader: keeps only what a city world needs and writes tools/cache/<city>-raw.v8
// Usage: node tools/extract-osm.mjs [brazzaville | <city> <extract id>]   (no argument: Kinshasa)
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import v8 from 'node:v8';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
import { CACHE } from './overpass.mjs';
import { CITIES, bounds } from './cities.mjs';

const CITY = isMainThread ? process.argv[2] : workerData.which, SRC = isMainThread ? process.argv[3] : workerData.src;
const WHICH = CITIES[CITY] ? SRC : CITY === 'brazzaville' ? 'brz' : 'drc';
const FILE = path.join(CACHE, WHICH + '.osm.pbf');
const W = CITIES[CITY] ? bounds(CITIES[CITY], CITIES[CITY].win ?? 33600) : { s: -4.62, w: 15.05, n: -4.08, e: 15.66 };

class Rd {
  constructor(b, p = 0, e = b.length) { this.b = b; this.p = p; this.e = e; }
  u() { // unsigned varint as double
    let r = 0, m = 1, c;
    do { c = this.b[this.p++]; r += (c & 127) * m; m *= 128; } while (c > 127);
    return r;
  }
  s() { const v = this.u(); return v % 2 ? -(v + 1) / 2 : v / 2; }
  bytes() { const n = this.u(); const s = this.b.subarray(this.p, this.p + n); this.p += n; return s; }
  sub() { const n = this.u(); const r = new Rd(this.b, this.p, this.p + n); this.p += n; return r; }
  skip(t) { if (t === 0) this.u(); else if (t === 1) this.p += 8; else if (t === 2) { const n = this.u(); this.p += n; } else if (t === 5) this.p += 4; }
  each(fn) { while (this.p < this.e) { const k = this.u(); const f = Math.floor(k / 8), t = k & 7; if (!fn(f, t, this)) this.skip(t); } }
}
function blobData(fd, off, len) {
  const b = Buffer.allocUnsafe(len);
  fs.readSync(fd, b, 0, len, off);
  let out = null;
  new Rd(b).each((f, t, r) => { if (f === 1) { out = r.bytes(); return true; } if (f === 3) { out = zlib.inflateSync(r.bytes()); return true; } return false; });
  return out;
}
const td = new TextDecoder();
function block(buf) {
  const st = []; const groups = []; let gran = 100, la = 0, lo = 0;
  new Rd(buf).each((f, t, r) => {
    if (f === 1) { r.sub().each((f2, _t, q) => { if (f2 === 1) { st.push(q.bytes()); return true; } return false; }); return true; }
    if (f === 2) { groups.push(r.sub()); return true; }
    if (f === 17) { gran = r.u(); return true; }
    if (f === 19) { la = r.u(); return true; }
    if (f === 20) { lo = r.u(); return true; }
    return false;
  });
  if (la > 2 ** 62) la -= 2 ** 64;
  if (lo > 2 ** 62) lo -= 2 ** 64;
  const cache = [];
  const str = (i) => (cache[i] ??= td.decode(st[i]));
  return { str, groups, gran, la, lo };
}
const packed = (r, signed) => { const q = r.sub(); const a = []; while (q.p < q.e) a.push(signed ? q.s() : q.u()); return a; };
const delta = (a) => { let v = 0; for (let i = 0; i < a.length; i++) a[i] = v += a[i]; return a; };

const wayWanted = (g) => g.building || g['building:part'] || g.highway || g.waterway || g.natural || g.landuse || g.leisure || g.aeroway || g.railway || g.place || g.man_made || g.historic || g.amenity || g.tourism || g.bridge || g.barrier === 'city_wall';
const relWanted = (g) => g.natural === 'water' || g.waterway || g.water || g.place || g.landuse || g.leisure || g.building || (g.boundary === 'administrative' && +g.admin_level >= 6);

if (!isMainThread) {
  const fd = fs.openSync(FILE, 'r');
  const { pass, blobs, ids, lat, lon, relWays } = workerData;
  const out = [];
  const nodeIds = ids && new Float64Array(ids);
  const members = relWays && new Set(relWays);
  const find = (id) => { let a = 0, b = nodeIds.length - 1; while (a <= b) { const m = (a + b) >> 1, v = nodeIds[m]; if (v === id) return m; if (v < id) a = m + 1; else b = m - 1; } return -1; };
  for (const [idx, off, len] of blobs) {
    const pb = block(blobData(fd, off, len));
    const res = { idx, id: [], la: [], lo: [], tagged: [], ways: [], rels: [] };
    for (const g of pb.groups) {
      g.each((f, t, r) => {
        if (pass === 1 && f === 2) {
          let id, la, lo, kv;
          r.sub().each((f2, _t, q) => {
            if (f2 === 1) { id = delta(packed(q, true)); return true; }
            if (f2 === 8) { la = delta(packed(q, true)); return true; }
            if (f2 === 9) { lo = delta(packed(q, true)); return true; }
            if (f2 === 10) { kv = packed(q, false); return true; }
            return false;
          });
          let k = 0;
          for (let i = 0; i < id.length; i++) {
            const y = (pb.la + pb.gran * la[i]) * 1e-9, x = (pb.lo + pb.gran * lo[i]) * 1e-9;
            const inside = y > W.s && y < W.n && x > W.w && x < W.e;
            if (inside) { res.id.push(id[i]); res.la.push(y); res.lo.push(x); }
            if (kv && kv.length) {
              if (inside && kv[k] !== 0) { const tags = {}; for (let j = k; kv[j] !== 0; j += 2) tags[pb.str(kv[j])] = pb.str(kv[j + 1]); res.tagged.push({ id: id[i], lat: y, lon: x, tags }); }
              while (kv[k] !== 0) k += 2;
              k++;
            }
          }
          return true;
        }
        if ((pass === 2 && f === 3) || (pass === 1 && f === 4)) {
          let id = 0, ks = [], vs = [], refs = [], roles = [], types = [];
          r.sub().each((f2, _t, q) => {
            if (f2 === 1) { id = q.u(); return true; }
            if (f2 === 2) { ks = packed(q, false); return true; }
            if (f2 === 3) { vs = packed(q, false); return true; }
            if (pass === 2 && f2 === 8) { refs = delta(packed(q, true)); return true; }
            if (pass === 1 && f2 === 8) { roles = packed(q, false); return true; }
            if (pass === 1 && f2 === 9) { refs = delta(packed(q, true)); return true; }
            if (pass === 1 && f2 === 10) { types = packed(q, false); return true; }
            return false;
          });
          const tags = {}; for (let i = 0; i < ks.length; i++) tags[pb.str(ks[i])] = pb.str(vs[i]);
          if (pass === 2) {
            const isMember = members.has(id);
            if (!isMember && !wayWanted(tags)) return true;
            let hit = -1; for (const i of [0, refs.length >> 1, refs.length - 1]) if ((hit = find(refs[i])) >= 0) break;
            if (hit < 0 && refs.length > 12) for (const q of refs) if ((hit = find(q)) >= 0) break;
            if (hit < 0) return true;
            const n = []; for (const q of refs) { const i = find(q); if (i >= 0) n.push(i); }
            res.ways.push({ id, tags, n: Uint32Array.from(n), full: n.length === refs.length });
          } else if (relWanted(tags)) {
            const m = []; for (let i = 0; i < refs.length; i++) if (types[i] === 1) m.push([refs[i], pb.str(roles[i])]);
            res.rels.push({ id, tags, m });
          }
          return true;
        }
        return false;
      });
    }
    out.push(res);
  }
  parentPort.postMessage(v8.serialize(out));
} else {
  const t0 = Date.now(); const lap = (m) => console.log(`${((Date.now() - t0) / 1000).toFixed(1)}s ${m}`);
  const fd = fs.openSync(FILE, 'r'); const size = fs.fstatSync(fd).size;
  const blobs = []; let p = 0; const h4 = Buffer.alloc(4);
  while (p < size) {
    fs.readSync(fd, h4, 0, 4, p); const hl = h4.readUInt32BE(0); const hb = Buffer.alloc(hl); fs.readSync(fd, hb, 0, hl, p + 4);
    let type = '', ds = 0; new Rd(hb).each((f, t, r) => { if (f === 1) { type = td.decode(r.bytes()); return true; } if (f === 3) { ds = r.u(); return true; } return false; });
    if (type === 'OSMData') blobs.push([blobs.length, p + 4 + hl, ds]);
    p += 4 + hl + ds;
  }
  lap(`${blobs.length} blobs`);
  const run = async (data) => {
    const N = 12; const parts = Array.from({ length: N }, () => []); blobs.forEach((b, i) => parts[i % N].push(b));
    const r = await Promise.all(parts.map((bl) => new Promise((res, rej) => { const w = new Worker(fileURLToPath(import.meta.url), { workerData: { ...data, blobs: bl, which: process.argv[2], src: process.argv[3] }, resourceLimits: { maxOldGenerationSizeMb: 4096 } }); w.on('message', (m) => res(v8.deserialize(m))); w.on('error', rej); })));
    return r.flat().sort((a, b) => a.idx - b.idx);
  };
  const p1 = await run({ pass: 1 });
  const total = p1.reduce((a, r) => a + r.id.length, 0);
  const ids = new SharedArrayBuffer(total * 8), idA = new Float64Array(ids), lat = new Float64Array(total), lon = new Float64Array(total);
  let o = 0; const tagged = [], rels = [];
  for (const r of p1) { idA.set(r.id, o); lat.set(r.la, o); lon.set(r.lo, o); o += r.id.length; tagged.push(...r.tagged); for (const x of r.rels) rels.push(x); }
  lap(`${total} nodes, ${tagged.length} tagged, ${rels.length} relations`);
  const relWays = []; for (const r of rels) for (const m of r.m) relWays.push(m[0]);
  const p2 = await run({ pass: 2, ids, relWays });
  const ways = []; for (const r of p2) for (const w of r.ways) ways.push(w);
  lap(`${ways.length} ways`);
  const have = new Set(ways.map((w) => w.id));
  const keptRels = rels.filter((r) => r.m.some((m) => have.has(m[0])));
  fs.writeFileSync(path.join(CACHE, CITIES[CITY] ? CITY + '-' + SRC + '-raw.v8' : WHICH === 'brz' ? 'brz-raw.v8' : 'kin-raw.v8'), v8.serialize({ ids: idA, lat, lon, ways, rels: keptRels, nodes: tagged }));
  const stat = {}; for (const w of ways) for (const k of ['building', 'highway', 'waterway', 'natural', 'landuse', 'leisure', 'aeroway', 'railway', 'place']) if (w.tags[k]) stat[k] = (stat[k] || 0) + 1;
  lap(JSON.stringify(stat) + ` rels ${keptRels.length}`);
}
