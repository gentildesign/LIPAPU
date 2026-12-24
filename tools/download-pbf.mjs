// Resumable, chunked download of a Geofabrik extract (OpenStreetMap data, ODbL). Usage: node tools/download-pbf.mjs [drc|brz|idf|eth|rwa|ken]
import fs from 'node:fs';
import path from 'node:path';
import { CACHE } from './overpass.mjs';
import { PBF } from './cities.mjs';

const id = process.argv[2] === 'brazzaville' ? 'brz' : process.argv[2] || 'drc', which = [PBF[id], id];
const URL_ = `https://download.geofabrik.de/${which[0]}-latest.osm.pbf`;
const out = path.join(CACHE, `${which[1]}.osm.pbf`);
const CH = 8 * 1024 * 1024;
// A socket that dies after its answer was read must not stop the whole download
process.on('uncaughtException', (e) => console.log('ignored', e.message));
const H = { 'User-Agent': 'sim-geodata-builder/1.0' };
let head; while (!head) head = await fetch(URL_, { method: 'HEAD', headers: H, signal: AbortSignal.timeout(20000) }).catch(async (e) => { console.log('retry head', e.message); await new Promise((r) => setTimeout(r, 3000)); });
const size = +head.headers.get('content-length');
const src = head.url;
const n = Math.ceil(size / CH);
const stateFile = out + '.state';
const state = fs.existsSync(stateFile) ? new Set(JSON.parse(fs.readFileSync(stateFile, 'utf8'))) : new Set();
const fd = fs.openSync(out, fs.existsSync(out) ? 'r+' : 'w+');
const todo = [...Array(n).keys()].filter((i) => !state.has(i));
console.log(`size ${(size / 1e6).toFixed(0)}MB, ${todo.length}/${n} chunks to go`);
const t0 = Date.now();
await Promise.all(
  [...Array(5)].map(async () => {
    while (todo.length) {
      const i = todo.shift();
      try {
        const r = await fetch(src, { headers: { ...H, Range: `bytes=${i * CH}-${Math.min(size, (i + 1) * CH) - 1}` }, signal: AbortSignal.timeout(120000) });
        if (r.status !== 206) throw new Error('status ' + r.status);
        const b = Buffer.from(await r.arrayBuffer());
        fs.writeSync(fd, b, 0, b.length, i * CH);
        state.add(i);
        fs.writeFileSync(stateFile, JSON.stringify([...state]));
        if (state.size % 6 === 0) console.log(`${state.size}/${n} ${((Date.now() - t0) / 1000).toFixed(0)}s`);
      } catch (e) {
        console.log('retry', i, e.message);
        todo.push(i);
        await new Promise((r) => setTimeout(r, 1500));
      }
    }
  }),
);
fs.closeSync(fd);
console.log('DONE', fs.statSync(out).size === size);
