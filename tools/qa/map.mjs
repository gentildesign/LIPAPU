// Annotated overview of the Kinshasa data set: node tools/qa/map.mjs x0 z0 x1 z1 out.jpg
import fs from 'node:fs';
import sharp from 'sharp';
const [x0, z0, x1, z1] = process.argv.slice(2, 6).map(Number), out = process.argv[6] ?? 'tools/qa/out/map.jpg';
const meta = JSON.parse(fs.readFileSync('public/data/kinshasa/meta.json', 'utf8'));
const img = sharp('public/data/kinshasa/overview.webp'), { width: W } = await img.metadata(), k = W / 65536;
const S = 1500, sc = S / (x1 - x0), H = Math.round((z1 - z0) * sc);
const base = await img.extract({ left: Math.round((x0 + 32768) * k), top: Math.round((32768 - z1) * k), width: Math.round((x1 - x0) * k), height: Math.round((z1 - z0) * k) }).resize(S, H, { fit: 'fill' }).toBuffer();
const X = (x) => (x - x0) * sc, Y = (z) => (z1 - z) * sc, esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
let g = '';
const step = x1 - x0 > 20000 ? 5000 : x1 - x0 > 8000 ? 2000 : 1000;
for (let v = Math.ceil(x0 / step) * step; v <= x1; v += step) g += `<line x1="${X(v)}" y1="0" x2="${X(v)}" y2="${H}" stroke="#fff" stroke-opacity=".35"/><text x="${X(v) + 2}" y="12" font-size="12" fill="#ff0">${v}</text>`;
for (let v = Math.ceil(z0 / step) * step; v <= z1; v += step) g += `<line x1="0" y1="${Y(v)}" x2="${S}" y2="${Y(v)}" stroke="#fff" stroke-opacity=".35"/><text x="2" y="${Y(v) - 2}" font-size="12" fill="#ff0">${v}</text>`;
for (const s of meta.stops) g += `<circle cx="${X(s.x)}" cy="${Y(s.z)}" r="3" fill="#0ff"/><text x="${X(s.x) + 4}" y="${Y(s.z) + 3}" font-size="9" fill="#cff">${esc(s.n)}</text>`;
for (const s of meta.landmarks) g += `<circle cx="${X(s.x)}" cy="${Y(s.z)}" r="5" fill="#f40"/><text x="${X(s.x) + 6}" y="${Y(s.z) + 4}" font-size="13" font-weight="700" fill="#fff">${esc(s.id)}</text>`;
for (const a of meta.airports) g += `<line x1="${X(a.ax)}" y1="${Y(a.az)}" x2="${X(a.bx)}" y2="${Y(a.bz)}" stroke="#f0f" stroke-width="4"/>`;
await sharp(base).composite([{ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${S}" height="${H}" font-family="Arial">${g}</svg>`) }]).jpeg({ quality: 82 }).toFile(out);
console.log(out, S, H);
