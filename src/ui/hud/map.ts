import { game } from '@/game/Game';
import { live, tel, ui } from '@/game/state';
import { airportBy } from '@/nav/airports';
import type { RoadNetwork } from '@/world/RoadNetwork';
import { atmo } from '@/weather/atmosphere';
import type { World } from '@/world/World';
import { drawAirports, drawCity, drawGround, drawLabels, drawPlane, drawRoute, drawScale, prepareChart, project, type ChartView } from './chart';
import { COL, font } from './cluster';

type C = CanvasRenderingContext2D;
const N = 1024;
const WIDTH = [20, 17, 14, 11, 9, 7, 5, 4], TONE = ['#e3e8ec', '#d6dce1', '#bcc5cd', '#9aa5ae', '#7f8a94', '#6d7882', '#5a646d', '#4c5259'];

/** Street plan around a point, drawn once and reused until the player leaves its centre. */
class StreetTile {
  readonly canvas = document.createElement('canvas');
  private world: World | null = null;
  x = 0; z = 0; span = 0;
  private pic = true;
  constructor() { this.canvas.width = this.canvas.height = N; }
  need(w: World, x: number, z: number, span: number, slack = 0.2) {
    if (w === this.world && (this.pic || !image?.w) && Math.abs(span / this.span - 1) < 0.02 && Math.hypot(x - this.x, z - this.z) < span * slack) return;
    this.world = w; this.x = x; this.z = z; this.span = span;
    const c = this.canvas.getContext('2d')!, k = N / span, X = (q: number) => (q - x) * k + N / 2, Y = (q: number) => N / 2 - (q - z) * k;
    c.fillStyle = '#22282d';
    c.fillRect(0, 0, N, N);
    // From high up the aerial picture gives cleaner shores than a grid of samples
    const o = span > 3500 && w.map ? overview(w) : null;
    this.pic = !o || o.w > 0;
    const g = 96, s = span / g;
    c.fillStyle = '#2f658c';
    if (o?.w && w.map) { c.globalAlpha = 0.62; c.drawImage(o.el, X(w.map.x0), Y(w.map.z0 + w.map.size), w.map.size * k, w.map.size * k); c.globalAlpha = 1; }
    else for (let j = 0; j < g; j++) for (let i = 0; i < g; i++) { const px = x + (i + 0.5) * s - span / 2, pz = z + (j + 0.5) * s - span / 2; if (w.isWater(px, pz)) c.fillRect(X(px - s / 2) - 0.5, Y(pz + s / 2) - 0.5, s * k + 1, s * k + 1); }
    c.lineCap = c.lineJoin = 'round';
    const net = (n: RoadNetwork, tone: (r: { cls: number }) => string, min: number) => {
      const by = new Map<number, Path2D>(), wide = new Map<number, number>();
      n.forSegments(x, z, span * 0.72, (r, i) => { if (r.tunnel) return; let p = by.get(r.cls); if (!p) by.set(r.cls, (p = new Path2D())); wide.set(r.cls, Math.max(min, Math.min(r.width, WIDTH[r.cls] * 1.3 + (min > 2 ? 40 : 0)) * k)); p.moveTo(X(r.p[i * 2]), Y(r.p[i * 2 + 1])); p.lineTo(X(r.p[i * 2 + 2]), Y(r.p[i * 2 + 3])); });
      for (const cls of [...by.keys()].sort((a, b) => b - a)) { c.strokeStyle = tone({ cls }); c.lineWidth = wide.get(cls)!; c.stroke(by.get(cls)!); }
    };
    if (w.roads) net(w.roads, (r) => TONE[r.cls] ?? '#66717b', 1.2);
    for (const a of w.airports) if (Math.hypot(a.cx - x, a.cz - z) < span + 4000) {
      net(a.net, () => '#7e8992', 2);
      for (const r of a.def.runways) { c.strokeStyle = '#eef2f5'; c.lineWidth = Math.max(3, r.width * k); c.lineCap = 'butt'; c.beginPath(); c.moveTo(X(r.a[0]), Y(r.a[1])); c.lineTo(X(r.b[0]), Y(r.b[1])); c.stroke(); c.lineCap = 'round'; }
    }
  }
}
const small = new StreetTile(), large = new StreetTile();
let image: { id: string; el: CanvasImageSource; w: number } | null = null;
function overview(w: World) {
  if (image?.id === w.id) return image;
  if (!w.map) return null;
  const s = w.map.src;
  if (typeof s !== 'string') return (image = { id: w.id, el: s, w: s.width });
  const el = new Image(), o = (image = { id: w.id, el, w: 0 });
  el.onload = () => { o.w = el.naturalWidth; };
  el.src = s;
  return o;
}

/** Metres shown around the aircraft: close on the ground, wide in cruise. */
const reach = () => (tel.onGround ? 900 : tel.agl < 400 ? 2600 : tel.agl < 1800 ? 5200 : tel.agl < 4500 ? 14000 : Math.min(150000, 34000 + live.warp * 2200));
const marks = () => ({ from: airportBy(ui.get().config.from), to: airportBy(ui.get().config.to) });

function taxiway(c: C, P: (x: number, z: number) => [number, number], w: number) {
  if (!live.path) return;
  c.strokeStyle = COL.amber; c.lineWidth = w; c.lineJoin = c.lineCap = 'round';
  c.beginPath();
  for (let i = 0; i < live.path.length; i += 2) { const [x, y] = P(live.path[i], live.path[i + 1]); if (i) c.lineTo(x, y); else c.moveTo(x, y); }
  c.stroke();
}

let zoom = 900;
/** Round heading-up map of the screen: streets near the ground, chart with the route higher up. */
export function minimap(c: C, cx: number, cy: number, r: number, dt: number) {
  const w = game.world;
  if (!w) return;
  zoom += (reach() - zoom) * Math.min(1, dt * 1.5);
  const k = r / zoom, h = tel.heading, night = atmo.night > 0.5;
  c.save();
  c.beginPath();
  c.arc(cx, cy, r, 0, Math.PI * 2);
  c.clip();
  c.fillStyle = '#1b2127';
  c.fillRect(cx - r, cy - r, r * 2, r * 2);
  c.save();
  c.translate(cx, cy);
  c.rotate(-h);
  const local = (x: number, z: number): [number, number] => [(x - tel.x) * k, -(z - tel.z) * k];
  if (zoom < 3400 && w.half) {
    small.need(w, tel.x, tel.z, Math.round(zoom < 1200 ? 4000 : 11500));
    const d = small.span * k, [x, y] = local(small.x, small.z);
    c.drawImage(small.canvas, x - d / 2, y - d / 2, d, d);
  } else {
    prepareChart();
    const v: ChartView = { lat: live.lat, lon: live.lon, km: (zoom * 2) / 1000 }, P = project(v, r * 2, r * 2, 0, 0), R = r * 1.45, o = w.map ? overview(w) : null;
    c.save();
    c.translate(-R, -R);
    drawGround(c, project(v, r * 2, r * 2, R, R), { ...v, km: v.km * 1.45 }, R * 2, R * 2, night ? 0.4 : 0.85);
    c.restore();
    if (o?.w) drawCity(c, P, w, o.el, night ? 0.45 : 1);
    if (live.route) drawRoute(c, P, live.route, { active: { done: live.done }, wide: 2.6 });
    drawAirports(c, P, v, 1e5, 1e5, { ...marks(), names: false });
  }
  taxiway(c, local, 3.5);
  const T = live.target;
  if (T) { const [x, y] = local(T.x, T.z), d = Math.hypot(x, y), q = Math.min(1, (r - 9) / Math.max(d, 1)); c.fillStyle = COL.amber; c.strokeStyle = '#0d1013'; c.lineWidth = 2; c.beginPath(); c.arc(x * q, y * q, 5, 0, 7); c.fill(); c.stroke(); }
  c.restore();
  drawPlane(c, cx, cy, 0, 11);
  c.restore();
  // Rim with the north mark riding on it
  c.strokeStyle = 'rgba(244,246,247,.75)'; c.lineWidth = 2;
  c.beginPath(); c.arc(cx, cy, r, 0, Math.PI * 2); c.stroke();
  const nx = cx - Math.sin(h) * r, ny = cy - Math.cos(h) * r;
  c.fillStyle = '#11161a'; c.beginPath(); c.arc(nx, ny, 9.5, 0, 7); c.fill();
  c.font = font(11.5, true); c.textAlign = 'center'; c.fillStyle = COL.white;
  c.fillText('N', nx, ny + 4);
}

/** Picture of the city behind the menus, on the planning chart. */
export function cityOnChart(c: C, P: ReturnType<typeof project>, v: ChartView) {
  const w = game.world, o = w?.map && v.km < 500 ? overview(w) : null;
  if (w && o?.w) drawCity(c, P, w, o.el, Math.min(1, (500 - v.km) / 200));
}

/** Full navigation map: the Earth from afar, streets and taxiways up close. */
export function fullMap(c: C, W: number, H: number, v: ChartView) {
  const w = game.world;
  if (!w) return;
  prepareChart();
  const F = w.frame, P = project(v, W, H), at = (x: number, z: number): [number, number] => [P.X(F.lonAt(x)), P.Y(F.latAt(z))], real = game.earth?.real ?? true;
  if (real) drawGround(c, P, v, W, H, 0.85);
  else { c.fillStyle = '#10161b'; c.fillRect(0, 0, W, H); }
  const o = w.map && v.km < 700 ? overview(w) : null;
  if (o?.w) drawCity(c, P, w, o.el);
  if (v.km < 9 && w.roads) { large.need(w, F.x(v.lon), F.z(v.lat), v.km * 1500, 0.16); const [x, y] = at(large.x - large.span / 2, large.z + large.span / 2), [x1, y1] = at(large.x + large.span / 2, large.z - large.span / 2); c.drawImage(large.canvas, x, y, x1 - x, y1 - y); }
  if (real) drawLabels(c, P, v, W, H);
  if (live.route) drawRoute(c, P, live.route, { active: { done: live.done }, names: v.km < 4500 });
  if (real) drawAirports(c, P, v, W, H, { ...marks(), others: true });
  taxiway(c, at, 4);
  if (v.km < 45) for (const l of w.landmarks) {
    const [x, y] = at(l.x, l.z);
    if (x < 0 || y < 0 || x > W || y > H) continue;
    c.fillStyle = '#ffe2ae'; c.fillRect(x - 3.5, y - 3.5, 7, 7);
    if (v.km < 26) { c.font = font(12.5); c.textAlign = 'left'; c.lineWidth = 3.5; c.strokeStyle = 'rgba(6,10,14,.85)'; c.lineJoin = 'round'; c.strokeText(l.name, x + 9, y + 4); c.fillText(l.name, x + 9, y + 4); }
  }
  drawPlane(c, P.X(live.lon), P.Y(live.lat), tel.heading, 14);
  drawScale(c, P, 24, H - 58);
}
