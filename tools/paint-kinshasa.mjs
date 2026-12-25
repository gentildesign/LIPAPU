// Paints every roof, shadow and tree into the ground pictures of Kinshasa, so that the city stays dense and colourful
// far beyond the houses drawn in 3D. Start from the pictures of tools/build-kinshasa.mjs (git holds them before this
// step), as painting twice doubles the shadows: node tools/paint-kinshasa.mjs   (PART=0/3 for one third of the pictures, then ALL=1 for the overview;
// TILES=2_5,2_4 repaints some of them only)
// Roofs have the colours of the 3D houses standing on them. Run after tools/fill-kinshasa.mjs.
import fs from 'node:fs';
import zlib from 'node:zlib';
import sharp from 'sharp';
import { boot } from './qa/node.mjs';

const DIR = 'public/data/kinshasa', GT = 4096, X0 = -16384, Z0 = -16384, PX = 2048, CELL = GT / PX;
const raw = (f) => { const b = fs.readFileSync(f), o = b[0] === 0x1f && b[1] === 0x8b ? zlib.gunzipSync(b) : b; return o.buffer.slice(o.byteOffset, o.byteOffset + o.byteLength); };
const [part, parts] = (process.env.PART ?? '0/1').split('/').map(Number);

if (!process.env.ALL) {
  const { load, close } = await boot();
  const { decodeBuildings } = await load('/src/world/Buildings.ts'), { quarterOf, paintOf } = await load('/src/world/cityStyles.ts'), { RoadNetwork } = await load('/src/world/RoadNetwork.ts'), T = await load('/src/world/Terrain.ts');
  const meta = JSON.parse(fs.readFileSync(`${DIR}/meta.json`, 'utf8')), net = RoadNetwork.fromBinary(raw(`${DIR}/roads.dat`), meta.names);
  const grid = { ...meta.height, data: T.decodeHeights(raw(`${DIR}/height.dat`), meta.height.w, meta.height.h, meta.hscale ?? 20) };
  const inPoly = (p, x, z) => { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) if (p[i][1] > z !== p[j][1] > z && x < ((p[j][0] - p[i][0]) * (z - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0]) c = !c; return c; };
  // District of each 64 m square, enough for colours
  const memo = new Map(), district = (x, z) => { const k = `${Math.floor(x / 64)}_${Math.floor(z / 64)}`; let v = memo.get(k); if (v === undefined) memo.set(k, (v = meta.districts.find((d) => inPoly(d.p, x, z))?.name ?? '')); return v; };
  const hash = (a, b) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };
  // Parks, camps and campuses have no invented house: see src/world/landmarks/institutionsData.ts
  const { GROUNDS } = await load('/src/world/landmarks/institutionsData.ts'), closed = GROUNDS.map((g) => Array.from({ length: g.length / 2 }, (_, i) => [g[2 * i], g[2 * i + 1]])), shut = (x, z) => closed.some((p) => inPoly(p, x, z));
  const only = process.env.TILES?.split(','), jobs = []; for (let i = 0; i < 8; i++) for (let j = 0; j < 7; j++) if (!only || only.includes(`${i}_${j}`)) jobs.push([i, j]);
  let bytes = 0, roofs = 0, trees = 0;
  for (const [i, j] of jobs.filter((_, q) => q % parts === part)) {
    const x0 = X0 + i * GT, z0 = Z0 + j * GT, f = `${DIR}/g/${i}_${j}.webp`;
    const { data } = await sharp(f).resize(PX, PX, { kernel: 'cubic' }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    const C = new Float32Array(data), occ = new Uint8Array(PX * PX);
    // Rows run from north to south in the picture
    const dab = (x, z, w, d, ang, soft, fn) => {
      const ca = Math.cos(ang), sa = Math.sin(ang), R = Math.hypot(w, d) + soft + CELL, a0 = Math.max(0, Math.floor((x - R - x0) / CELL)), a1 = Math.min(PX - 1, Math.ceil((x + R - x0) / CELL)), b0 = Math.max(0, Math.floor((z - R - z0) / CELL)), b1 = Math.min(PX - 1, Math.ceil((z + R - z0) / CELL));
      for (let b = b0; b <= b1; b++) for (let a = a0; a <= a1; a++) {
        const dx = x0 + (a + 0.5) * CELL - x, dz = z0 + (b + 0.5) * CELL - z, u = dx * ca - dz * sa, v = dx * sa + dz * ca, e = CELL + soft;
        const cov = Math.max(0, Math.min(1, (w - Math.abs(u)) / e + 0.5)) * Math.max(0, Math.min(1, (d - Math.abs(v)) / e + 0.5));
        if (cov > 0.02) fn(((PX - 1 - b) * PX + a), cov, u, v);
      }
    };
    const mix = (k, r, g, b, a) => { C[k * 3] += (r - C[k * 3]) * a; C[k * 3 + 1] += (g - C[k * 3 + 1]) * a; C[k * 3 + 2] += (b - C[k * 3 + 2]) * a; };
    const list = [];
    for (let v = -1; v <= 4; v++) for (let u = -1; u <= 4; u++) { const ti = i * 4 + u, tj = j * 4 + v, g = `${DIR}/b/${ti}_${tj}.dat`; if (u < 0 || v < 0 || u > 3 || v > 3 || !fs.existsSync(g)) continue; for (const b of decodeBuildings(raw(g), X0 + ti * 1024, Z0 + tj * 1024, tj * 32 + ti)) if (!(b.fictional && shut(b.x, b.z))) list.push(b); }
    // Soft shade around every house, then the roofs
    for (const b of list) dab(b.x, b.z, b.w / 2 + 1.2 + b.lv * 0.35, b.d / 2 + 1.2 + b.lv * 0.35, b.ang, 1.6, (k, c) => { const s = 1 - c * 0.42; C[k * 3] *= s; C[k * 3 + 1] *= s; C[k * 3 + 2] *= s * 1.02; });
    for (const b of list) {
      const p = paintOf(b, quarterOf('kinshasa', district(b.x, b.z))), t = 0.9 + b.seed % 1 * 0.2, along = b.w > b.d, flat = b.type !== 0 || b.lv > 2;
      const [r, g, bl] = [p.roof.r, p.roof.g, p.roof.b].map((v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055) * 255);
      dab(b.x, b.z, b.w / 2, b.d / 2, b.ang, 0, (k, c, u, v) => { const s = t * (flat ? 1 : (along ? v : u) > 0 ? 1.1 : 0.84); mix(k, r * s, g * s, bl * s, c); if (c > 0.4) occ[k] = 1; });
      roofs++;
    }
    // Trees in the yards and along the streets, more of them in the leafy quarters
    const step = 13;
    for (let z = z0; z < z0 + GT; z += step) for (let x = x0; x < x0 + GT; x += step) {
      const h = hash(x, z), q = quarterOf('kinshasa', district(x, z)), near = Math.min(1, list.length / 1500);
      if (h > (0.09 + q.green * 0.24) * near) continue;
      const px = x + hash(x + 1, z) * step, pz = z + hash(x, z + 1) * step, a = Math.floor((px - x0) / CELL), b = Math.floor((pz - z0) / CELL);
      if (a < 0 || b < 0 || a >= PX || b >= PX) continue;
      const k0 = (PX - 1 - b) * PX + a;
      if (occ[k0] || T.gridHeight(grid, px, pz) < 1.5) continue;
      const road = net.nearest(px, pz, 9, (r) => !r.tunnel);
      if (road && road.dist < road.road.width / 2 + 2.5) continue;
      const R = 2.8 + hash(x, z + 2) * 4.2, tone = 0.8 + hash(x + 2, z) * 0.45;
      dab(px - 1.4, pz - 1.6, R, R, 0, 1.5, (k, c) => { const s = 1 - c * 0.3; C[k * 3] *= s; C[k * 3 + 1] *= s; C[k * 3 + 2] *= s; });
      dab(px, pz, R * 0.8, R * 0.8, 0.78, 1.6, (k, c, u, v) => { const l = 1 + (u + v) / R * 0.16; mix(k, 58 * tone * l, 82 * tone * l, 40 * tone * l, c * 0.92); });
      trees++;
    }
    const o = Buffer.alloc(PX * PX * 3);
    for (let k = 0; k < o.length; k++) o[k] = Math.max(0, Math.min(255, C[k]));
    const w = await sharp(o, { raw: { width: PX, height: PX, channels: 3 } }).resize(1024, 1024, { kernel: 'lanczos3' }).sharpen({ sigma: 0.6 }).webp({ quality: 70, effort: 5 }).toBuffer();
    if (!process.argv.includes('--dry')) fs.writeFileSync(f, w);
    bytes += w.length;
  }
  console.log(`${roofs} roofs, ${trees} trees, ${(bytes / 1048576).toFixed(1)} MB`);
  await close();
} else {
  // The overview, once at 16 m a pixel for strong devices
  const S = 4096, T = GT / 65536 * S, base = await sharp(`${DIR}/overview.webp`).resize(S, S, { kernel: 'cubic' }).toBuffer(), put = [];
  for (let i = 0; i < 8; i++) for (let j = 0; j < 7; j++) put.push({ input: await sharp(`${DIR}/g/${i}_${j}.webp`).resize(T, T, { kernel: 'lanczos3' }).toBuffer(), left: (X0 + 32768) / 16 + i * T, top: S - ((Z0 + 32768) / 16 + (j + 1) * T) });
  const big = await sharp(base).composite(put).removeAlpha().raw().toBuffer(), im = () => sharp(big, { raw: { width: S, height: S, channels: 3 } });
  const a = await im().webp({ quality: 72, effort: 5 }).toFile(`${DIR}/far.webp`), b = await im().resize(2048, 2048, { kernel: 'lanczos3' }).webp({ quality: 74, effort: 5 }).toFile(`${DIR}/overview.webp`);
  console.log(`far ${(a.size / 1024).toFixed(0)} kB, overview ${(b.size / 1024).toFixed(0)} kB`);
}
process.exit(0);
