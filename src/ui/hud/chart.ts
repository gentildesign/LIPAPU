import { clamp } from '@/core/math';
import { lang } from '@/core/i18n';
import { AIRPORTS, type AirportInfo } from '@/nav/airports';
import type { LatLon } from '@/nav/geo';
import { loadNav, navData, traceRoute, type Route } from '@/nav/route';
import { Globe, GLOBE } from '@/world/Globe';
import { Lands } from '@/world/Lands';
import type { World } from '@/world/World';
import { COL, font, sign } from './cluster';

/**
 * Aeronautical chart in Mercator projection, used by the planner, the full-screen map in flight and the round map of the
 * screen. Coast lines, lakes and rivers: Natural Earth. Ground picture: NASA Blue Marble. Airports and beacons: OurAirports.
 */
type C = CanvasRenderingContext2D;
const D = Math.PI / 180, RE = 6371.0088;
/** Centre of the view and kilometres across its larger side. */
export interface ChartView extends LatLon {
  km: number;
}
export interface Proj {
  /** Pixels per kilometre at the centre. */
  s: number;
  k: number;
  X: (lon: number) => number;
  Y: (lat: number) => number;
  ll: (x: number, y: number) => LatLon;
}
const my = (lat: number) => Math.asinh(Math.tan(clamp(lat, -80, 82) * D));
export function project(v: ChartView, W: number, H: number, cx = W / 2, cy = H / 2): Proj {
  const s = Math.max(W, H) / v.km, k = s * RE * Math.cos(v.lat * D), y0 = my(v.lat);
  return { s, k, X: (lon) => cx + (lon - v.lon) * D * k, Y: (lat) => cy - (my(lat) - y0) * k, ll: (x, y) => ({ lon: v.lon + (x - cx) / k / D, lat: Math.atan(Math.sinh(y0 - (y - cy) / k)) / D }) };
}

let paths: { land: Path2D; lakes: Path2D; rivers: Path2D } | null = null;
function shapes() {
  const n = navData();
  if (paths || !n) return paths;
  const make = (L: number[][], close: boolean) => { const p = new Path2D(); for (const q of L) { for (let i = 0; i < q.length; i += 2) { const x = q[i] * D, y = -my(q[i + 1]); if (i) p.lineTo(x, y); else p.moveTo(x, y); } if (close) p.closePath(); } return p; };
  return (paths = { land: make(n.lands, true), lakes: make(n.lakes, true), rivers: make(n.rivers, false) });
}

let globe: Globe | null = null, asked = false;
/** Satellite picture of the whole region, redrawn once in the projection of the chart. */
let relief: HTMLCanvasElement | null = null;
/** Starts loading what the chart needs; safe to call often. */
export function prepareChart() {
  if (asked) return;
  asked = true;
  void loadNav().catch(() => { asked = false; });
  void Globe.load().then((g) => { globe = g; }).catch(() => undefined);
  void Lands.load();
}
function mercator(img: HTMLImageElement) {
  if (relief) return relief;
  const { lon0, lon1, lat0, lat1 } = GLOBE, w = Math.min(1400, img.naturalWidth), k = w / ((lon1 - lon0) * D), y1 = my(lat1), h = Math.round((y1 - my(lat0)) * k), cv = document.createElement('canvas'), c = cv.getContext('2d')!;
  cv.width = w; cv.height = h;
  for (let y = 0; y < h; y += 2) { const a = Math.atan(Math.sinh(y1 - y / k)) / D, b = Math.atan(Math.sinh(y1 - (y + 2) / k)) / D, sy = ((lat1 - a) / (lat1 - lat0)) * img.naturalHeight; c.drawImage(img, 0, sy, img.naturalWidth, Math.max(0.5, ((a - b) / (lat1 - lat0)) * img.naturalHeight), 0, y, w, 2); }
  // The picture melts into the plain land colour instead of ending on a hard edge
  c.globalCompositeOperation = 'destination-out';
  const fade = (x0: number, y0: number, x1: number, y1: number, m: number) => { const g = c.createLinearGradient(x0, y0, x0 + (x1 - x0) * m, y0 + (y1 - y0) * m); g.addColorStop(0, '#000'); g.addColorStop(1, 'rgba(0,0,0,0)'); c.fillStyle = g; c.fillRect(0, 0, w, h); };
  fade(0, 0, w, 0, 0.09); fade(w, 0, 0, 0, 0.09); fade(0, 0, 0, h, 0.06); fade(0, h, 0, 0, 0.06);
  c.globalCompositeOperation = 'source-over';
  return (relief = cv);
}

/** Ground: sea, satellite picture, coast, lakes and rivers. */
export function drawGround(c: C, P: Proj, v: ChartView, W: number, H: number, light: number) {
  c.fillStyle = '#0d1a24';
  c.fillRect(0, 0, W, H);
  const S = shapes(), at = (f: () => void) => { c.save(); c.translate(P.X(0), P.Y(0)); c.scale(P.k, P.k); f(); c.restore(); };
  if (S) at(() => { c.fillStyle = '#26322f'; c.fill(S.land); });
  if (globe) {
    const { lon0, lon1, lat0, lat1, tile, rows, cols } = GLOBE, m = mercator(globe.world), x = P.X(lon0), y = P.Y(lat1);
    c.save();
    c.globalAlpha = light;
    c.imageSmoothingQuality = 'high';
    if (v.km > 900) c.drawImage(m, x, y, P.X(lon1) - x, P.Y(lat0) - y);
    else {
      // Close in, the full-resolution tiles, numbered from the north; the wide picture stands in while they load
      const a = P.ll(0, 0), b = P.ll(W, H), pad = 0.4;
      c.drawImage(m, x, y, P.X(lon1) - x, P.Y(lat0) - y);
      for (let r = clamp(Math.floor((b.lat - lat0) / tile - pad), 0, rows - 1); r <= clamp(Math.floor((a.lat - lat0) / tile + pad), 0, rows - 1); r++) for (let q = clamp(Math.floor((a.lon - lon0) / tile - pad), 0, cols - 1); q <= clamp(Math.floor((b.lon - lon0) / tile + pad), 0, cols - 1); q++) {
        const im = globe.tile(rows - 1 - r, q, () => undefined);
        if (!im) continue;
        const tx = P.X(lon0 + q * tile), tw = P.X(lon0 + (q + 1) * tile) - tx, n = 6;
        for (let i = 0; i < n; i++) { const top = P.Y(lat0 + (r + 1 - i / n) * tile), bot = P.Y(lat0 + (r + 1 - (i + 1) / n) * tile); c.drawImage(im, 0, (i / n) * im.naturalHeight, im.naturalWidth, im.naturalHeight / n, tx, top, tw + 0.6, bot - top + 0.6); }
      }
    }
    c.restore();
  }
  if (S && v.km > 120) at(() => {
    c.lineJoin = 'round';
    c.fillStyle = 'rgba(37,86,120,.72)'; c.fill(S.lakes);
    c.strokeStyle = 'rgba(98,160,200,.55)'; c.lineWidth = clamp(900 / v.km, 0.7, 2.2) / P.k; c.stroke(S.rivers);
    c.strokeStyle = 'rgba(226,234,240,.5)'; c.lineWidth = 1 / P.k; c.stroke(S.land);
  });
}
export function drawLabels(c: C, P: Proj, v: ChartView, W: number, H: number) {
  const n = navData();
  if (!n || v.km < 700) return;
  c.textAlign = 'center';
  for (const [name, [lon, lat, rank]] of Object.entries(n.labels)) {
    if (rank > (v.km > 5200 ? 2 : v.km > 3000 ? 3 : v.km > 1700 ? 4 : 6)) continue;
    const x = P.X(lon), y = P.Y(lat);
    if (x < -40 || y < 0 || x > W + 40 || y > H) continue;
    c.font = sign(clamp(19 - rank, 13, 17), 700);
    c.fillStyle = 'rgba(226,234,240,.5)';
    c.fillText(name.toUpperCase(), x, y);
  }
}
/** Towns between the airports: capitals first, then smaller towns as the view comes closer. Names never overlap. */
export function drawTowns(c: C, P: Proj, v: ChartView, W: number, H: number) {
  const L = Lands.now;
  if (!L || v.km > 5400) return;
  const min = v.km > 3200 ? 1e9 : v.km > 1900 ? 1600 : v.km > 1100 ? 600 : v.km > 500 ? 200 : 0, put: [number, number, number, number][] = [];
  c.save();
  c.textAlign = 'left';
  // The list goes from the largest to the smallest, capitals ahead of the others
  for (const capital of [true, false]) for (const t of L.towns) {
    // Towns with an airport of the game already carry their name
    if (t.capital !== capital || t.play || (!capital && t.pop < min)) continue;
    const x = P.X(t.lon), y = P.Y(t.lat);
    if (x < 4 || y < 10 || x > W - 4 || y > H - 4) continue;
    c.font = sign(capital ? 14 : 12.5, capital ? 700 : 600);
    const w = c.measureText(t.name).width + 12, b: [number, number, number, number] = [x - 5, y - 9, x + w, y + 9];
    if (put.some((q) => q[0] < b[2] && q[2] > b[0] && q[1] < b[3] && q[3] > b[1])) continue;
    put.push(b);
    c.fillStyle = 'rgba(0,0,0,.55)'; c.beginPath(); c.arc(x, y, capital ? 4.2 : 3.2, 0, 7); c.fill();
    c.fillStyle = capital ? 'rgba(255,214,140,.95)' : 'rgba(226,234,240,.8)'; c.beginPath(); c.arc(x, y, capital ? 2.8 : 2, 0, 7); c.fill();
    c.fillStyle = 'rgba(0,0,0,.6)'; c.fillText(t.name, x + 8, y + 5.5);
    c.fillStyle = capital ? 'rgba(255,232,190,.92)' : 'rgba(226,234,240,.72)'; c.fillText(t.name, x + 7, y + 4.5);
  }
  c.restore();
}
/** Detailed city picture laid on the chart when the view is close enough. */
export function drawCity(c: C, P: Proj, w: World | null, img: CanvasImageSource | null, alpha = 1) {
  if (!w?.map || !img) return;
  const M = w.map, a = w.frame.ll(M.x0, M.z0 + M.size), b = w.frame.ll(M.x0 + M.size, M.z0), x = P.X(a.lon), y = P.Y(a.lat);
  c.save();
  c.globalAlpha = alpha;
  c.imageSmoothingQuality = 'high';
  c.drawImage(img, x, y, P.X(b.lon) - x, P.Y(b.lat) - y);
  c.restore();
}

const traces = new WeakMap<Route, LatLon[]>();
const trace = (r: Route) => { let t = traces.get(r); if (!t) traces.set(r, (t = traceRoute(r, 45))); return t; };
const line = (c: C, P: Proj, L: LatLon[]) => { c.beginPath(); L.forEach((q, i) => { const x = P.X(q.lon), y = P.Y(q.lat); if (i) c.lineTo(x, y); else c.moveTo(x, y); }); };
/** Planned route: dashed. Active route: solid amber ahead of the aircraft, faded behind it. */
export function drawRoute(c: C, P: Proj, r: Route, o: { active?: { done: number }; names?: boolean; wide?: number }) {
  const T = trace(r), w = o.wide ?? 3;
  c.save();
  c.lineCap = c.lineJoin = 'round';
  c.strokeStyle = 'rgba(0,0,0,.55)'; c.lineWidth = w + 3; line(c, P, T); c.stroke();
  if (o.active) {
    const i = clamp(Math.round(o.active.done * (T.length - 1)), 0, T.length - 1);
    c.strokeStyle = 'rgba(255,173,47,.34)'; c.lineWidth = w; line(c, P, T.slice(0, i + 1)); c.stroke();
    c.strokeStyle = COL.amber; line(c, P, T.slice(i)); c.stroke();
  } else { c.strokeStyle = COL.amber; c.lineWidth = w; c.setLineDash([w * 3.2, w * 2.6]); line(c, P, T); c.stroke(); c.setLineDash([]); }
  // Way points: a triangle for a radio beacon, a small diamond for a coordinate fix
  for (const f of r.fixes) {
    if (f.kind === 'dep' || f.kind === 'dest') continue;
    const x = P.X(f.lon), y = P.Y(f.lat);
    c.fillStyle = '#0d1a24'; c.strokeStyle = COL.white; c.lineWidth = 1.6;
    c.beginPath();
    if (f.kind === 'vor') { c.moveTo(x, y - 6); c.lineTo(x + 5.5, y + 4); c.lineTo(x - 5.5, y + 4); } else { c.moveTo(x, y - 5); c.lineTo(x + 5, y); c.lineTo(x, y + 5); c.lineTo(x - 5, y); }
    c.closePath(); c.fill(); c.stroke();
    if (o.names) { c.font = font(11.5); c.textAlign = 'left'; halo(c, f.id, x + 10, y + 4, COL.white); }
  }
  c.restore();
}
const halo = (c: C, s: string, x: number, y: number, col: string) => { c.lineJoin = 'round'; c.lineWidth = 3.5; c.strokeStyle = 'rgba(6,10,14,.85)'; c.strokeText(s, x, y); c.fillStyle = col; c.fillText(s, x, y); };

export interface AirportMarks {
  from?: AirportInfo | null;
  to?: AirportInfo | null;
  hover?: AirportInfo | null;
  /** Cannot be used by the chosen aircraft. */
  barred?: (a: AirportInfo) => boolean;
  /** Also show airports that exist but cannot be flown to in the game. */
  others?: boolean;
  names?: boolean;
}
export function drawAirports(c: C, P: Proj, v: ChartView, W: number, H: number, o: AirportMarks) {
  const on = (x: number, y: number) => x > -60 && y > -20 && x < W + 60 && y < H + 20;
  if (o.others) for (const [, name, lat, lon, size] of navData()?.airports ?? []) {
    if (v.km > (size > 1 ? 4200 : 2200)) continue;
    const x = P.X(lon), y = P.Y(lat);
    if (!on(x, y)) continue;
    c.fillStyle = 'rgba(226,234,240,.5)'; c.beginPath(); c.arc(x, y, 1.8, 0, 7); c.fill();
    if (v.km < 700) { c.font = font(10.5); c.textAlign = 'left'; halo(c, name, x + 6, y + 4, 'rgba(226,234,240,.7)'); }
  }
  const used: [number, number][] = [], main = (a: AirportInfo) => a === o.from || a === o.to || a === o.hover;
  for (const a of [...AIRPORTS].sort((p, q) => Number(main(q)) - Number(main(p)))) {
    const x = P.X(a.lon), y = P.Y(a.lat);
    if (!on(x, y)) continue;
    const dest = a === o.to, dep = a === o.from, off = !dest && !dep && (o.barred?.(a) ?? false), r = dest || dep ? 7.5 : a === o.hover ? 7 : 5;
    // Runways to scale once they are wider than the symbol
    if (v.km < 60) for (const q of a.runways) { c.strokeStyle = '#eef2f5'; c.lineCap = 'butt'; c.lineWidth = Math.max(3, (q.width / 1000) * P.s); c.beginPath(); c.moveTo(P.X(q.a[1]), P.Y(q.a[0])); c.lineTo(P.X(q.b[1]), P.Y(q.b[0])); c.stroke(); }
    c.lineWidth = 2; c.strokeStyle = '#0d1013'; c.fillStyle = off ? '#6c7780' : dest ? COL.amber : dep ? COL.white : COL.blue;
    c.beginPath(); c.arc(x, y, r, 0, 7); c.fill(); c.stroke();
    if (dest || dep) { c.strokeStyle = dest ? COL.amber : COL.white; c.lineWidth = 2; c.beginPath(); c.arc(x, y, r + 5, 0, 7); c.stroke(); }
    if (o.names === false) continue;
    const text = a.city === 'Kinshasa' || a.city === 'Paris' || a.city === 'Nairobi' ? (v.km < 500 || main(a) ? a.name : a.city) : a.city, side = used.some(([p, q]) => Math.abs(p - x) < 90 && Math.abs(q - y) < 16) ? -1 : 1;
    if (side < 0 && used.some(([p, q]) => Math.abs(p - x) < 24 && Math.abs(q - y) < 10) && !main(a)) continue;
    used.push([x, y]);
    c.font = main(a) ? sign(21, 700) : font(12.5, true);
    c.textAlign = side > 0 ? 'left' : 'right';
    halo(c, text, x + side * (r + 9), y + (main(a) ? 6 : 4), off ? '#a9b3bc' : COL.white);
  }
}
export function drawPlane(c: C, x: number, y: number, h: number, s = 13) {
  c.save();
  c.translate(x, y);
  c.rotate(h);
  c.fillStyle = COL.white; c.strokeStyle = '#0d1013'; c.lineWidth = 2; c.lineJoin = 'round';
  c.beginPath(); c.moveTo(0, -s); c.lineTo(s * 0.68, s * 0.8); c.lineTo(0, s * 0.42); c.lineTo(-s * 0.68, s * 0.8); c.closePath(); c.stroke(); c.fill();
  c.restore();
}
/** Scale bar in kilometres and nautical miles. */
export function drawScale(c: C, P: Proj, x: number, y: number) {
  const km = [0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500, 1000].find((q) => q * P.s > 76) ?? 2000;
  c.fillStyle = COL.white; c.fillRect(x, y, km * P.s, 2.5);
  c.font = font(11.5); c.textAlign = 'left';
  halo(c, km < 1 ? `${km * 1000} m` : `${km.toLocaleString(lang)} km`, x, y - 7, COL.white);
}
/** Keeps a view inside the part of the world the game covers. */
export function limitView(v: ChartView, min = 0.8, max = 9000) {
  v.km = clamp(v.km, min, max);
  v.lat = clamp(v.lat, -30, 60);
  v.lon = clamp(v.lon, -20, 55);
}
/** View that holds a whole route with some air around it. `free` = share of the screen not covered by panels. */
export function frameRoute(a: LatLon, b: LatLon | null, W: number, H: number, free = 0.62): ChartView {
  if (!b) return { lat: a.lat, lon: a.lon, km: 900 };
  const y = (my(a.lat) + my(b.lat)) / 2, lat = Math.atan(Math.sinh(y)) / D, k = RE * Math.cos(lat * D), w = Math.abs(a.lon - b.lon) * D * k, h = Math.abs(my(a.lat) - my(b.lat)) * k, M = Math.max(W, H);
  return { lat, lon: (a.lon + b.lon) / 2, km: Math.max(30, (w * M) / (W * free * 0.8), (h * M) / (H * 0.7)) };
}
