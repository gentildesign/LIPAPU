// Elevation: AWS Open Data "Terrain Tiles" (terrarium encoding, SRTM based). Writes cache/dem.v8 (z12 mosaic), or cache/<city>-dem.v8 with a city id as argument.
import fs from 'node:fs';
import path from 'node:path';
import v8 from 'node:v8';
import sharp from 'sharp';
import { CACHE } from './overpass.mjs';
import { CITIES, bounds } from './cities.mjs';

const Z = 12, N = 2 ** Z;
const lx = (lon) => ((lon + 180) / 360) * N;
const ly = (lat) => ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * N;
const id = process.argv[2], B = CITIES[id] ? bounds(CITIES[id]) : { w: 14.95, e: 15.75, n: -4.05, s: -4.7 };
const x0 = Math.floor(lx(B.w)), x1 = Math.floor(lx(B.e)), y0 = Math.floor(ly(B.n)), y1 = Math.floor(ly(B.s));
const w = (x1 - x0 + 1) * 256, h = (y1 - y0 + 1) * 256;
const dem = new Float32Array(w * h);
const jobs = [];
for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) jobs.push([x, y]);
console.log(`${jobs.length} tiles, mosaic ${w}x${h}`);
await Promise.all([...Array(6)].map(async () => {
  while (jobs.length) {
    const [x, y] = jobs.shift();
    try {
      const r = await fetch(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${Z}/${x}/${y}.png`, { signal: AbortSignal.timeout(30000) });
      if (!r.ok) throw new Error(r.status);
      const { data, info } = await sharp(Buffer.from(await r.arrayBuffer())).removeAlpha().raw().toBuffer({ resolveWithObject: true });
      for (let j = 0; j < 256; j++) for (let i = 0; i < 256; i++) {
        const k = (j * info.width + i) * info.channels;
        dem[((y - y0) * 256 + j) * w + (x - x0) * 256 + i] = data[k] * 256 + data[k + 1] + data[k + 2] / 256 - 32768;
      }
    } catch (e) { console.log('retry', x, y, e.message); jobs.push([x, y]); await new Promise((r) => setTimeout(r, 800)); }
  }
}));
fs.writeFileSync(path.join(CACHE, id ? id + '-dem.v8' : 'dem.v8'), v8.serialize({ Z, x0, y0, w, h, dem }));
let mn = 1e9, mx = -1e9; for (const v of dem) { if (v < mn) mn = v; if (v > mx) mx = v; }
console.log('DEM ok', mn, mx);
