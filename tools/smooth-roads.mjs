// Second step after build-kinshasa.mjs: eases the ground under main roads, where the 30 m radar relief is noisier than a real avenue.
// node tools/smooth-roads.mjs [--dry]   (always starts from cache/height-raw.dat, written by the build)
import fs from 'node:fs'; import zlib from 'node:zlib';
import { boot } from './qa/node.mjs';
const { load, close } = await boot(), { RoadNetwork } = await load('/src/world/RoadNetwork.ts'), { decodeHeights } = await load('/src/world/Terrain.ts');
const D = 'public/data/kinshasa/', RAW = 'tools/cache/height-raw.dat', un = (b) => { const r = zlib.gunzipSync(b); return r.buffer.slice(r.byteOffset, r.byteOffset + r.byteLength); };
const src = fs.readFileSync(RAW);
const meta = JSON.parse(fs.readFileSync(D + 'meta.json', 'utf8')), G = meta.height, W = G.w, N = W * G.h, H = decodeHeights(un(src), W, G.h);
const O = Float32Array.from(H);
// Main roads: relax the ground around them
const net = RoadNetwork.fromBinary(un(fs.readFileSync(D + 'roads.dat')), meta.names), main = new Uint8Array(N), at = (A, x, z) => { const u = (x - G.x0) / 64, v = (z - G.z0) / 64, i = Math.max(0, Math.min(W - 2, Math.floor(u))), j = Math.max(0, Math.min(G.h - 2, Math.floor(v))), a = u - i, b = v - j, k = j * W + i; return (A[k] * (1 - a) + A[k + 1] * a) * (1 - b) + (A[k + W] * (1 - a) + A[k + W + 1] * a) * b; };
const each = (fn) => { for (const r of net.roads) if (r.cls <= 2 && !r.tunnel) for (let k = 0; k + 1 < r.n.length; k++) { const L = r.s[k + 1] - r.s[k], m = Math.max(1, Math.ceil(L / 32)); for (let q = 0; q < m; q++) { const p = (t) => [r.p[k * 2] + (r.p[k * 2 + 2] - r.p[k * 2]) * t, r.p[k * 2 + 1] + (r.p[k * 2 + 3] - r.p[k * 2 + 1]) * t]; fn(p(q / m), p((q + 1) / m), L / m, r); } } };
each(([x, z]) => { const i = Math.round((x - G.x0) / 64), j = Math.round((z - G.z0) / 64); for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const u = i + a, v = j + b; if (u > 0 && v > 0 && u < W - 1 && v < G.h - 1) main[v * W + u] = Math.max(main[v * W + u], a || b ? 1 : 2); } });
const steep = (A) => { const c = [0, 0, 0, 0]; let tot = 0; each(([x, z], [u, v], L) => { if (L < 5) return; const g = Math.abs(at(A, u, v) - at(A, x, z)) / L; tot += L; if (g > 0.06) c[0] += L; if (g > 0.08) c[1] += L; if (g > 0.1) c[2] += L; if (g > 0.13) c[3] += L; }); return c.map((v, i) => `>${[6, 8, 10, 13][i]}%: ${(v / 1000).toFixed(1)} km`).join('  ') + ` of ${(tot / 1000).toFixed(0)} km`; };
console.log('main roads, raw    ', steep(H));
for (let it = 0; it < 16; it++) { const S = Float32Array.from(O); for (let k = W + 1; k < N - W - 1; k++) if (main[k] && S[k] > 0.8) { const m = (S[k - 1] + S[k + 1] + S[k - W] + S[k + W]) / 4; if (m > 0.5) O[k] = S[k] + (m - S[k]) * (main[k] === 2 ? 0.6 : 0.35); } }
console.log('main roads, smooth ', steep(O));
for (const l of meta.landmarks) { const y = at(O, l.x, l.z); if (Math.abs(y - l.y) > 1.5) console.log(l.id, l.y, '->', y.toFixed(2)); l.y = +y.toFixed(2); }
for (const a of meta.airports) console.log(a.id ?? a.name, 'y', a.y, 'ground', at(O, (a.ax + a.bx) / 2, (a.az + a.bz) / 2).toFixed(1));
console.log('tower', at(H, 1717, -3248.7).toFixed(1), '->', at(O, 1717, -3248.7).toFixed(1));
if (!process.argv.includes('--dry')) { const q = new Int16Array(N), lo = Buffer.alloc(N), hi = Buffer.alloc(N); for (let i = 0; i < N; i++) q[i] = Math.round(O[i] * 20); for (let j = 0; j < G.h; j++) { let p = 0; for (let i = 0; i < W; i++) { const k = j * W + i, d = (q[k] - p) & 0xffff; p = q[k]; lo[k] = d & 255; hi[k] = d >> 8; } } fs.writeFileSync(D + 'height.dat', zlib.gzipSync(Buffer.concat([lo, hi]), { level: 9 })); fs.writeFileSync(D + 'meta.json', JSON.stringify(meta)); console.log('written'); }
await close(); process.exit(0);
