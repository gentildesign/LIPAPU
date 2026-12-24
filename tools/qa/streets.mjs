// How many buildings reach into a street, before and after trimming: node tools/qa/streets.mjs
import fs from 'node:fs'; import zlib from 'node:zlib'; import { boot } from './node.mjs';
const { load, close } = await boot();
const { RoadNetwork } = await load('/src/world/RoadNetwork.ts'), { clearStreets } = await load('/src/world/streets.ts'), { decodeBuildings } = await load('/src/world/Buildings.ts');
const meta = JSON.parse(fs.readFileSync('public/data/kinshasa/meta.json', 'utf8')), un = (f) => { const r = zlib.gunzipSync(fs.readFileSync(f)); return r.buffer.slice(r.byteOffset, r.byteOffset + r.byteLength); };
const net = RoadNetwork.fromBinary(un('public/data/kinshasa/roads.dat'), meta.names), dir = 'public/data/kinshasa/b';
const files = fs.readdirSync(dir);
console.log('tiles', files.length, files.slice(0, 3)); let n = 0, out = 0, cut = 0, again = 0, ms = 0, worst = 0;
for (const f of files.slice(0, 900)) { const m = f.match(/(\d+)[_-](\d+)/); if (!m) continue; const i = +m[1], j = +m[2], S = 1024, L = decodeBuildings(un(dir + '/' + f), -16384 + i * S, -16384 + j * S, j * 32 + i), t = performance.now(), c = clearStreets(L, net), d = performance.now() - t; ms += d; worst = Math.max(worst, d); n += L.length; out += L.length - c.length; cut += c.filter((b) => !L.includes(b)).length; const c2 = clearStreets(c, net); again += c2.filter((b, q) => b !== c[q]).length ? c2.filter((b) => !c.includes(b)).length + c.length - c2.length : 0; }
console.log(`buildings ${n}, removed ${out}, trimmed ${cut}, still touching after a second pass ${again}, ${(ms / files.length).toFixed(1)} ms per tile, worst ${worst.toFixed(0)} ms`);
await close(); process.exit(0);
