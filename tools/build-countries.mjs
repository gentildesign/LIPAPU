// Countries and towns under the routes, longitudes 9 W to 45 E and latitudes 18 S to 54 N: node tools/build-countries.mjs
// Source: Natural Earth (public domain), see docs/SOURCES.md. Writes public/data/globe/lands.json.
import fs from 'node:fs';
import path from 'node:path';

const CACHE = path.resolve('tools/cache'), G = { w: -9, e: 45, s: -18, n: 54 }, BASE = 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/';
fs.mkdirSync(CACHE, { recursive: true });
const load = async (file, url) => { const f = path.join(CACHE, file); if (!fs.existsSync(f)) fs.writeFileSync(f, Buffer.from(await (await fetch(BASE + url)).arrayBuffer())); return JSON.parse(fs.readFileSync(f, 'utf8')).features; };
const [C, P] = [await load('ne_50m_countries.json', 'ne_50m_admin_0_countries.geojson'), await load('ne_10m_places.json', 'ne_10m_populated_places.geojson')];
/** Douglas-Peucker. */
const thin = (l, tol) => { const keep = new Uint8Array(l.length); keep[0] = keep[l.length - 1] = 1; const st = [[0, l.length - 1]]; while (st.length) { const [a, b] = st.pop(), [ax, ay] = l[a], [bx, by] = l[b], L = Math.hypot(bx - ax, by - ay); let m = 0, mi = -1; for (let i = a + 1; i < b; i++) { const [x, y] = l[i], d = L < 1e-9 ? Math.hypot(x - ax, y - ay) : Math.abs((x - ax) * (by - ay) - (y - ay) * (bx - ax)) / L; if (d > m) { m = d; mi = i; } } if (m > tol) { keep[mi] = 1; st.push([a, mi], [mi, b]); } } return l.filter((_, i) => keep[i]); };
const r2 = (v) => Math.round(v * 100) / 100, r3 = (v) => Math.round(v * 1000) / 1000;
const near = (l) => l.some(([x, y]) => x > G.w - 1 && x < G.e + 1 && y > G.s - 1 && y < G.n + 1);
const countries = [];
for (const f of C) {
  const p = f.properties, polys = (f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates).filter((q) => near(q[0]));
  // Outer rings only: the few enclaves are countries of their own and are tested first
  const r = polys.map((q) => thin(q[0], 0.03).map(([x, y]) => [r2(x), r2(y)]).flat()).filter((l) => l.length > 7);
  if (r.length) countries.push({ a: p.ADM0_A3, f: p.NAME_FR || p.NAME, e: p.NAME, r });
}
// The smallest first, so that an enclave wins over the country around it
const size = (c) => c.r.reduce((s, l) => { let a = 0; for (let i = 0; i < l.length; i += 2) { const j = (i + 2) % l.length; a += l[i] * l[j + 1] - l[j] * l[i + 1]; } return s + Math.abs(a); }, 0);
countries.sort((a, b) => size(a) - size(b));
const PLAY = new Set(['Kinshasa', 'Brazzaville', 'Paris', 'Addis Ababa', 'Kigali', 'Nairobi', 'Lubumbashi', 'Goma', 'Mbuji-Mayi', 'Matadi', 'Gisenyi']);
/** Official seats, where Natural Earth marks the largest city instead. */
const SEAT = { CIV: 'Yamoussoukro', BEN: 'Porto-Novo', TZA: 'Dodoma', BDI: 'Gitega', NGA: 'Abuja' };
const towns = P.filter((f) => { const p = f.properties, x = p.LONGITUDE, y = p.LATITUDE; return x > G.w && x < G.e && y > G.s && y < G.n && (p.POP_MAX >= (y < 37 ? 60000 : 250000) || /capital/i.test(p.FEATURECLA) || SEAT[p.ADM0_A3] === p.NAME); })
  .map((f) => { const p = f.properties; return [p.NAME_FR || p.NAME, r3(p.LATITUDE), r3(p.LONGITUDE), Math.max(20, Math.round(p.POP_MAX / 1000)), p.ADM0_A3 === 'SSD' ? 'SDS' : p.ADM0_A3, (SEAT[p.ADM0_A3] ? p.NAME === SEAT[p.ADM0_A3] : p.FEATURECLA === 'Admin-0 capital') ? 1 : 0, PLAY.has(p.NAME) ? 1 : 0, p.NAME === (p.NAME_FR || p.NAME) ? 0 : p.NAME]; })
  .sort((a, b) => b[3] - a[3]);
const j = JSON.stringify({ countries, towns });
fs.writeFileSync(path.resolve('public/data/globe/lands.json'), j);
console.log(countries.length, 'countries', towns.length, 'towns', (j.length / 1024).toFixed(0) + ' KB');
console.log(countries.map((c) => `${c.f}: ${towns.find((t) => t[4] === c.a && t[5])?.[0] ?? '-'}`).join(' | '));
