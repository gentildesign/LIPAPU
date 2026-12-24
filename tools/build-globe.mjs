// Ground seen between the cities, navigation data and the planning map, for longitudes 9 W to 45 E and latitudes 18 S to 54 N.
// Sources: NASA Blue Marble Next Generation (GIBS), AWS Terrain Tiles, OurAirports, Natural Earth. All free to reuse; see docs/SOURCES.md.
import fs from 'node:fs';
import path from 'node:path';
import v8 from 'node:v8';
import zlib from 'node:zlib';
import sharp from 'sharp';

const CACHE = path.resolve('tools/cache'), BM = path.join(CACHE, 'bm'), OUT = path.resolve('public/data/globe');
fs.mkdirSync(BM, { recursive: true });
fs.mkdirSync(path.join(OUT, 't'), { recursive: true });
export const G = { w: -9, e: 45, s: -18, n: 54, deg: 4.5, px: 512, cols: 12, rows: 16 };
const UA = { headers: { 'User-Agent': 'sim-geodata-builder/1.0' } };
const get = async (u) => { for (let k = 0; ; k++) try { const r = await fetch(u, { ...UA, signal: AbortSignal.timeout(30000) }); if (!r.ok) throw new Error('HTTP ' + r.status); return Buffer.from(await r.arrayBuffer()); } catch (e) { if (k > 7) throw e; await new Promise((q) => setTimeout(q, 600 * (k + 1))); } };
const pool = async (jobs, n, f) => { const q = [...jobs]; await Promise.all([...Array(n)].map(async () => { while (q.length) await f(q.shift()); })); };

// ------------------------------------------------------------------ pictures from space, 976 m per pixel
const tiles = [];
for (let r = 0; r < G.rows; r++) for (let c = 0; c < G.cols; c++) tiles.push([r, c]);
await pool(tiles, 8, async ([r, c]) => {
  const f = path.join(BM, `${r}_${c}.jpg`);
  if (!fs.existsSync(f)) fs.writeFileSync(f, await get(`https://gibs.earthdata.nasa.gov/wmts/epsg4326/best/BlueMarble_NextGeneration/default/500m/6/${r + 8}/${c + 38}.jpeg`));
});
const W = G.cols * G.px, H = G.rows * G.px, raw = Buffer.alloc(W * H * 3);
let bytes = 0;
await pool(tiles, 6, async ([r, c]) => {
  const f = path.join(BM, `${r}_${c}.jpg`), { data } = await sharp(f).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  for (let j = 0; j < G.px; j++) data.copy(raw, ((r * G.px + j) * W + c * G.px) * 3, j * G.px * 3, (j + 1) * G.px * 3);
  const o = path.join(OUT, 't', `${r}_${c}.webp`);
  bytes += (await sharp(f).webp({ quality: 62 }).toFile(o)).size;
});
fs.writeFileSync(path.join(CACHE, 'bm.raw'), raw);
console.log('blue marble', W, H, (bytes / 1e6).toFixed(1) + 'MB');
await sharp(raw, { raw: { width: W, height: H, channels: 3 } }).resize(1536, 2048).modulate({ brightness: 1.15, saturation: 0.9 }).webp({ quality: 66 }).toFile(path.join(OUT, 'world.webp'));

// ------------------------------------------------------------------ elevation every 0.05 degree
{
  const Z = 6, N = 64, lx = (lon) => ((lon + 180) / 360) * N, ly = (lat) => ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * N;
  const x0 = Math.floor(lx(G.w - 0.1)), x1 = Math.floor(lx(G.e + 0.1)), y0 = Math.floor(ly(G.n + 0.1)), y1 = Math.floor(ly(G.s - 0.1)), w = (x1 - x0 + 1) * 256, h = (y1 - y0 + 1) * 256, dem = new Float32Array(w * h), jobs = [];
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) jobs.push([x, y]);
  const cf = path.join(CACHE, 'globe-dem.v8');
  if (fs.existsSync(cf)) dem.set(v8.deserialize(fs.readFileSync(cf)));
  else {
    await pool(jobs, 8, async ([x, y]) => {
      const { data, info } = await sharp(await get(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${Z}/${x}/${y}.png`)).removeAlpha().raw().toBuffer({ resolveWithObject: true });
      for (let j = 0; j < 256; j++) for (let i = 0; i < 256; i++) { const k = (j * info.width + i) * info.channels; dem[((y - y0) * 256 + j) * w + (x - x0) * 256 + i] = data[k] * 256 + data[k + 1] + data[k + 2] / 256 - 32768; }
    });
    fs.writeFileSync(cf, v8.serialize(dem));
  }
  const nw = 1081, nh = 1441, out = new Int16Array(nw * nh);
  const at = (lon, lat) => { const u = (lx(lon) - x0) * 256 - 0.5, v = (ly(lat) - y0) * 256 - 0.5, i = Math.max(0, Math.min(w - 2, Math.floor(u))), j = Math.max(0, Math.min(h - 2, Math.floor(v))), a = u - i, b = v - j, k = j * w + i; return (dem[k] * (1 - a) + dem[k + 1] * a) * (1 - b) + (dem[k + w] * (1 - a) + dem[k + w + 1] * a) * b; };
  let mx = 0;
  // Row 0 is the southern edge, like the city height grids
  for (let j = 0; j < nh; j++) for (let i = 0; i < nw; i++) { const lon = G.w + i * 0.05, lat = G.s + j * 0.05; let s = 0; for (const [a, b] of [[0, 0], [0.013, 0.013], [-0.013, 0.013], [0.013, -0.013], [-0.013, -0.013]]) s += at(lon + a, lat + b); const e = s / 5; out[j * nw + i] = Math.round(e < 0 && e > -400 && e < -3 ? e : e < -3 ? -400 : e); mx = Math.max(mx, e); }
  const b = Buffer.alloc(nw * nh * 2);
  for (let j = 0; j < nh; j++) { let p = 0; for (let i = 0; i < nw; i++) { const k = j * nw + i, d = (out[k] - p) & 0xffff; p = out[k]; b[k] = d & 255; b[nw * nh + k] = d >> 8; } }
  const z = zlib.gzipSync(b, { level: 9 });
  fs.writeFileSync(path.join(OUT, 'height.dat'), z);
  console.log('elevation', nw, nh, (z.length / 1e6).toFixed(2) + 'MB, highest', mx.toFixed(0));
}

// ------------------------------------------------------------------ navigation: radio beacons, airports, frequencies
const csv = (t) => { const rows = []; let row = [], f = '', q = false; for (let i = 0; i < t.length; i++) { const c = t[i]; if (q) { if (c === '"') { if (t[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; } else if (c === '"') q = true; else if (c === ',') { row.push(f); f = ''; } else if (c === '\n') { row.push(f); rows.push(row); row = []; f = ''; } else if (c !== '\r') f += c; } const h = rows.shift(); return rows.filter((r) => r.length >= h.length - 1).map((r) => Object.fromEntries(h.map((k, i) => [k, r[i]]))); };
for (const f of ['navaids.csv', 'airport-frequencies.csv']) if (!fs.existsSync(path.join(CACHE, f))) fs.writeFileSync(path.join(CACHE, f), await get('https://davidmegginson.github.io/ourairports-data/' + f));
const rd = (f) => csv(fs.readFileSync(path.join(CACHE, f), 'utf8')), inside = (lat, lon) => lat > G.s && lat < G.n && lon > G.w && lon < G.e, r3 = (v) => Math.round(v * 1e4) / 1e4;
const nav = rd('navaids.csv').filter((n) => /^VOR|^VORTAC/.test(n.type) && inside(+n.latitude_deg, +n.longitude_deg) && n.ident.length === 3).map((n) => [n.ident, n.name, r3(+n.latitude_deg), r3(+n.longitude_deg), +n.frequency_khz / 1000]);
const PLAY = ['FZAA', 'FZAB', 'FCBB', 'LFPG', 'LFPO', 'HAAB', 'HRYR', 'HKJK', 'HKNW', 'FZQA', 'FZNA', 'FZWA', 'FZAM'];
const ap = rd('airports.csv').filter((a) => inside(+a.latitude_deg, +a.longitude_deg) && !PLAY.includes(a.ident) && (a.type === 'large_airport' || (a.type === 'medium_airport' && a.scheduled_service === 'yes' && +a.latitude_deg < 36)) && /^[A-Z]{4}$/.test(a.ident)).map((a) => [a.ident, a.name.replace(/ (International )?Airport.*/, ''), r3(+a.latitude_deg), r3(+a.longitude_deg), a.type === 'large_airport' ? 1 : 0]);
const fq = {};
for (const f of rd('airport-frequencies.csv')) if (PLAY.includes(f.airport_ident)) (fq[f.airport_ident] ??= []).push([f.type, f.description, +f.frequency_mhz]);

// ------------------------------------------------------------------ coast lines, borders, lakes and rivers
const thin = (l, tol) => { const keep = new Uint8Array(l.length); keep[0] = keep[l.length - 1] = 1; const st = [[0, l.length - 1]]; while (st.length) { const [a, b] = st.pop(); let m = 0, mi = -1; for (let i = a + 1; i < b; i++) { const [x, y] = l[i], [ax, ay] = l[a], [bx, by] = l[b], dx = bx - ax, dy = by - ay, t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1))), d = Math.hypot(x - ax - dx * t, y - ay - dy * t); if (d > m) { m = d; mi = i; } } if (m > tol) { keep[mi] = 1; st.push([a, mi], [mi, b]); } } return l.filter((_, i) => keep[i]); };
const rings = (g) => (g.type === 'Polygon' ? g.coordinates : g.type === 'MultiPolygon' ? g.coordinates.flat() : g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : []);
const pack = (l, tol) => thin(l, tol).map(([x, y]) => [Math.round(x * 100) / 100, Math.round(y * 100) / 100]).flat();
const seen = (l) => l.some(([x, y]) => x > G.w - 3 && x < G.e + 3 && y > G.s - 3 && y < G.n + 3);
const load = (f) => JSON.parse(fs.readFileSync(path.join(CACHE, f), 'utf8')).features;
const lands = load('ne_countries.json').flatMap((f) => rings(f.geometry).filter(seen).map((l) => ({ n: f.properties.NAME_FR || f.properties.NAME, c: f.properties.ADM0_A3, l: pack(l, 0.045) }))).filter((q) => q.l.length > 9);
const lakes = load('ne_lakes.json').flatMap((f) => rings(f.geometry).filter(seen).map((l) => pack(l, 0.03))).filter((l) => l.length > 9);
const rivers = load('ne_rivers.json').filter((f) => f.properties.scalerank <= 5).flatMap((f) => rings(f.geometry).filter(seen).map((l) => pack(l, 0.04))).filter((l) => l.length > 5);
const label = {}; for (const f of load('ne_countries.json')) { const p = f.properties; if (inside(p.LABEL_Y, p.LABEL_X)) label[p.NAME_FR || p.NAME] = [r3(p.LABEL_X), r3(p.LABEL_Y), p.LABELRANK]; }
const j = JSON.stringify({ nav, airports: ap, freq: fq, lands: lands.map((q) => q.l), lakes, rivers, labels: label });
fs.writeFileSync(path.join(OUT, 'nav.json'), j);
console.log('nav', nav.length, 'airports', ap.length, 'freq', Object.keys(fq).length, 'lands', lands.length, (j.length / 1e6).toFixed(2) + 'MB');
for (const k of PLAY) console.log(k, (fq[k] ?? []).map((f) => f[0] + ' ' + f[2]).join(', '));
