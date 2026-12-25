// Adds the houses that the open map misses to the building tiles of Kinshasa: node tools/fill-kinshasa.mjs
// Earlier buildings are kept byte for byte; added ones follow them, flagged 64 (not on the map). The number of original
// buildings is written after the end of the data, so that the tool can be run again when src/world/infill.ts changes.
// PART=0/3 works on one third of the tiles; start three at once to finish sooner.
import fs from 'node:fs';
import zlib from 'node:zlib';
import { boot } from './qa/node.mjs';

const DIR = 'public/data/kinshasa', { load, close } = await boot();
const { RoadNetwork } = await load('/src/world/RoadNetwork.ts'), { decodeBuildings } = await load('/src/world/Buildings.ts'), { infill } = await load('/src/world/infill.ts'), { quarterOf } = await load('/src/world/cityStyles.ts'), T = await load('/src/world/Terrain.ts');
const raw = (f) => { const b = fs.readFileSync(f), o = b[0] === 0x1f && b[1] === 0x8b ? zlib.gunzipSync(b) : b; return o.buffer.slice(o.byteOffset, o.byteOffset + o.byteLength); };
const meta = JSON.parse(fs.readFileSync(`${DIR}/meta.json`, 'utf8')), net = RoadNetwork.fromBinary(raw(`${DIR}/roads.dat`), meta.names);
const grid = { ...meta.height, data: T.decodeHeights(raw(`${DIR}/height.dat`), meta.height.w, meta.height.h, meta.hscale ?? 20) }, H = (x, z) => T.gridHeight(grid, x, z);
const src = { x0: -16384, z0: -16384, size: 1024, nx: 32, nz: 28 };
const inPoly = (p, x, z) => { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) if (p[i][1] > z !== p[j][1] > z && x < ((p[j][0] - p[i][0]) * (z - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0]) c = !c; return c; };
let lx = 1e9, lz = 1e9, name = '';
const quarter = (x, z) => { if (Math.abs(x - lx) > 24 || Math.abs(z - lz) > 24) { lx = x; lz = z; name = meta.districts.find((d) => inPoly(d.p, x, z))?.name ?? ''; } return quarterOf('kinshasa', name); };

let mapped = 0, added = 0, bytes = 0;
const [part, parts] = (process.env.PART ?? '0/1').split('/').map(Number);
for (const f of fs.readdirSync(`${DIR}/b`).filter((_, q) => q % parts === part)) {
  const [i, j] = f.split('.')[0].split('_').map(Number), buf = Buffer.from(raw(`${DIR}/b/${f}`)), n0 = buf.readUInt32LE(0), pw = buf.readUInt32LE(4), end = 8 + n0 * 12 + pw * 2;
  const n = buf.length >= end + 8 && buf.toString('latin1', end, end + 4) === 'FILL' ? buf.readUInt32LE(end + 4) : n0;
  const list = decodeBuildings(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length), src.x0 + i * 1024, src.z0 + j * 1024, j * src.nx + i).slice(0, n);
  const extra = n < 40 ? [] : infill(src, i, j, list, net, { dense: (x, z) => quarter(x, z).pack, tall: (x, z) => quarter(x, z).rise, taken: (x, z) => H(x, z) < 1 });
  const N = n + extra.length, out = Buffer.alloc(8 + N * 12 + pw * 2 + 8), x0 = src.x0 + i * 1024, z0 = src.z0 + j * 1024;
  out.writeUInt32LE(N, 0);
  out.writeUInt32LE(pw, 4);
  const clip = (v) => Math.max(0, Math.min(65535, Math.round(v)));
  for (let c = 0; c < 5; c++) {
    for (let q = 0; q < n; q++) { out[8 + c * N + q] = buf[8 + c * n0 + q]; out[8 + 5 * N + c * N + q] = buf[8 + 5 * n0 + c * n0 + q]; }
    extra.forEach((b, q) => { const v = clip([(b.x - x0) * 63.9, (b.z - z0) * 63.9, b.w * 100, b.d * 100, ((((b.ang % Math.PI) + Math.PI) % Math.PI) / Math.PI) * 65535][c]); out[8 + c * N + n + q] = v & 255; out[8 + 5 * N + c * N + n + q] = v >> 8; });
  }
  for (let c = 0; c < 2; c++) for (let q = 0; q < n; q++) out[8 + (10 + c) * N + q] = buf[8 + (10 + c) * n0 + q];
  extra.forEach((b, q) => { out[8 + 10 * N + n + q] = b.lv; out[8 + 11 * N + n + q] = b.type | 64; });
  buf.copy(out, 8 + 12 * N, 8 + 12 * n0, end);
  out.write('FILL', 8 + 12 * N + pw * 2, 'latin1');
  out.writeUInt32LE(n, 8 + 12 * N + pw * 2 + 4);
  const z = zlib.gzipSync(out, { level: 9 });
  if (!process.argv.includes('--dry')) fs.writeFileSync(`${DIR}/b/${f}`, z);
  mapped += n; added += extra.length; bytes += z.length;
}
console.log(`${mapped} mapped buildings, ${added} added, ${(bytes / 1048576).toFixed(1)} MB`);
await close();
process.exit(0);
