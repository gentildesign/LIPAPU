import { dec, T } from '@/core/i18n';
import type { Telemetry } from '@/core/types';
import { live } from '@/game/state';
import { gcCourse } from '@/nav/geo';

/** Second set of cockpit drawings: round dials, flight management units, system pages and the printed panels around them. */
type C2 = CanvasRenderingContext2D;
const KT = 1.943844, FT = 3.28084, D = 57.29578;
const GREEN = '#59e38a', CYAN = '#58d3f2', MAG = '#ef6be0', AMBER = '#ffb52e', RED = '#ff4d3d', GREY = '#93a4b0', WHITE = '#e9eff2';
const pad = (n: number, l = 3) => String(n).padStart(l, '0'), hdg = (a: number) => pad(Math.round(((a * D) % 360 + 360) % 360) || 360);
const text = (c: C2, s: string, x: number, y: number, px: number, col: string, al: CanvasTextAlign = 'center', w = 600, face = '"Segoe UI", Arial, sans-serif') => { c.font = `${w} ${px}px ${face}`; c.fillStyle = col; c.textAlign = al; c.textBaseline = 'middle'; c.fillText(s, x, y); };
/** Course and length of the leg that ends at way point i. */
const leg = (i: number) => { const R = live.route!, a = R.fixes[i - 1], b = R.fixes[i]; return a && b ? { course: gcCourse(a, b), km: R.at[i] - R.at[i - 1] } : { course: live.course, km: 0 }; };
const hm = (s: number) => { const m = Math.round(s / 60); return `${pad(Math.floor(m / 60), 2)}:${pad(m % 60, 2)}`; };

// ------------------------------------------------------------ round dials
let turn = 0;
/** Sheet of eight live dials, four per row: speed, altitude, climb, compass, clock, flaps, stand-by horizon, brakes. */
export function drawDials(c: C2, S: number, t: Telemetry) {
  const half = turn++ & 1;
  for (let i = half; i < 8; i += 2) { c.save(); c.translate((i % 4) * S, Math.floor(i / 4) * S); c.beginPath(); c.rect(0, 0, S, S); c.clip(); c.fillStyle = '#0a0b0c'; c.fillRect(0, 0, S, S); c.translate(S / 2, S / 2); DIAL[i](c, S * 0.44, t); c.restore(); }
}
const A0 = -Math.PI / 2;
const ticks = (c: C2, R: number, from: number, to: number, n: number, big: number, label?: (i: number) => string, col = WHITE) => {
  for (let i = 0; i <= n; i++) { const a = A0 + from + ((to - from) * i) / n, b = i % big === 0; c.strokeStyle = col; c.lineWidth = b ? 4 : 2; c.beginPath(); c.moveTo(Math.cos(a) * R, Math.sin(a) * R); c.lineTo(Math.cos(a) * R * (b ? 0.85 : 0.92), Math.sin(a) * R * (b ? 0.85 : 0.92)); c.stroke(); if (b && label) text(c, label(i / big), Math.cos(a) * R * 0.68, Math.sin(a) * R * 0.68, R * 0.2, col, 'center', 700); }
};
const needle = (c: C2, R: number, a: number, w = 7, l = 0.84, col = WHITE) => { c.save(); c.rotate(a); c.fillStyle = col; c.beginPath(); c.moveTo(-w / 2, R * 0.2); c.lineTo(-w / 2, -R * l + w * 1.6); c.lineTo(0, -R * l); c.lineTo(w / 2, -R * l + w * 1.6); c.lineTo(w / 2, R * 0.2); c.fill(); c.restore(); c.fillStyle = '#1c1f22'; c.beginPath(); c.arc(0, 0, R * 0.1, 0, 7); c.fill(); };
const box = (c: C2, s: string, y: number, R: number, col = WHITE) => { c.fillStyle = '#000'; c.strokeStyle = '#59636a'; c.lineWidth = 2; c.fillRect(-R * 0.36, y - R * 0.13, R * 0.72, R * 0.26); c.strokeRect(-R * 0.36, y - R * 0.13, R * 0.72, R * 0.26); text(c, s, 0, y + 1, R * 0.23, col, 'center', 700); };
const DIAL: ((c: C2, R: number, t: Telemetry) => void)[] = [
  // Airspeed: 60 to 400 kt, with the limit in red
  (c, R, t) => { const v = t.ias * KT, at = (k: number) => Math.max(0, Math.min(1, (k - 40) / 360)) * 5.6 + 0.25; ticks(c, R, 0.25, 5.85, 36, 4, (i) => String(40 + i * 40)); const m = A0 + at(t.vMax * KT); c.strokeStyle = RED; c.lineWidth = 7; c.beginPath(); c.moveTo(Math.cos(m) * R, Math.sin(m) * R); c.lineTo(Math.cos(m) * R * 0.82, Math.sin(m) * R * 0.82); c.stroke(); box(c, pad(Math.round(v)), R * 0.36, R); text(c, 'KNOTS', 0, -R * 0.34, R * 0.14, GREY); needle(c, R, at(v)); },
  // Altitude: one turn per thousand feet
  (c, R, t) => { const h = Math.max(0, t.altitude * FT); ticks(c, R, 0, Math.PI * 2, 50, 5, (i) => (i < 10 ? String(i) : '')); box(c, String(Math.round(h / 20) * 20), -R * 0.02 + R * 0.36, R); text(c, 'ALT', 0, -R * 0.34, R * 0.15, GREY); needle(c, R, ((h % 1000) / 1000) * Math.PI * 2); },
  // Vertical speed, thousands of feet per minute
  (c, R, t) => { const v = Math.max(-6, Math.min(6, (t.verticalSpeed * FT * 60) / 1000)), a = Math.sign(v) * Math.sqrt(Math.abs(v) / 6) * 2.75; for (const o of [-1, 1]) for (const q of [0, 0.5, 1, 2, 4, 6]) { const p = A0 - Math.PI / 2 + o * Math.sqrt(q / 6) * 2.75, b = q !== 0.5; c.strokeStyle = WHITE; c.lineWidth = b ? 4 : 2; c.beginPath(); c.moveTo(Math.cos(p) * R, Math.sin(p) * R); c.lineTo(Math.cos(p) * R * 0.86, Math.sin(p) * R * 0.86); c.stroke(); if (b) text(c, String(q), Math.cos(p) * R * 0.68, Math.sin(p) * R * 0.68, R * 0.21, WHITE, 'center', 700); } text(c, 'VERTICAL', R * 0.16, -R * 0.2, R * 0.13, GREY); text(c, 'SPEED', R * 0.16, R * 0.2, R * 0.13, GREY); needle(c, R, a - Math.PI / 2); },
  // Compass with the course needle
  (c, R, t) => { c.save(); c.rotate(-t.heading); ticks(c, R, 0, Math.PI * 2, 72, 6, (i) => (i === 12 ? '' : i % 3 ? String(i * 3) : ['N', 'E', 'S', 'W'][i / 3])); c.restore(); needle(c, R, live.course - t.heading, 9, 0.8, AMBER); c.fillStyle = WHITE; c.beginPath(); c.moveTo(0, -R * 1.02); c.lineTo(-R * 0.08, -R * 1.14); c.lineTo(R * 0.08, -R * 1.14); c.fill(); },
  // Clock
  (c, R) => { const h = live.clock; ticks(c, R, 0, Math.PI * 2, 60, 5, (i) => (i && i % 3 === 0 ? String(i) : '')); box(c, hm(live.time), R * 0.38, R, AMBER); needle(c, R, ((h % 12) / 12) * Math.PI * 2, 10, 0.5); needle(c, R, (h % 1) * Math.PI * 2, 6, 0.82); },
  // Flaps
  (c, R, t) => { const n = Math.max(1, t.flapSteps); for (let i = 0; i <= n; i++) { const a = A0 - 2.2 + (i / n) * 4.4; c.strokeStyle = WHITE; c.lineWidth = 4; c.beginPath(); c.moveTo(Math.cos(a) * R, Math.sin(a) * R); c.lineTo(Math.cos(a) * R * 0.84, Math.sin(a) * R * 0.84); c.stroke(); text(c, i ? String(i) : 'UP', Math.cos(a) * R * 0.65, Math.sin(a) * R * 0.65, R * 0.22, WHITE, 'center', 700); } text(c, 'FLAPS', 0, R * 0.5, R * 0.17, GREY); needle(c, R, -2.2 + (t.flaps / n) * 4.4); },
  // Stand-by horizon
  (c, R, t) => { c.save(); c.beginPath(); c.arc(0, 0, R, 0, 7); c.clip(); c.rotate(-t.roll); const y = t.pitch * D * (R / 26); c.fillStyle = '#3f95cf'; c.fillRect(-R * 2, y - R * 4, R * 4, R * 4); c.fillStyle = '#7a4f2b'; c.fillRect(-R * 2, y, R * 4, R * 4); c.fillStyle = '#fff'; c.fillRect(-R * 2, y - 2, R * 4, 4); c.strokeStyle = '#fff'; c.lineWidth = 3; for (const d of [-20, -10, 10, 20]) { c.beginPath(); c.moveTo(-R * 0.24, y - d * (R / 26)); c.lineTo(R * 0.24, y - d * (R / 26)); c.stroke(); } c.restore(); c.strokeStyle = '#ffd23b'; c.lineWidth = 7; c.beginPath(); c.moveTo(-R * 0.62, 0); c.lineTo(-R * 0.22, 0); c.lineTo(-R * 0.22, R * 0.12); c.moveTo(R * 0.62, 0); c.lineTo(R * 0.22, 0); c.lineTo(R * 0.22, R * 0.12); c.stroke(); c.fillStyle = '#ffd23b'; c.fillRect(-4, -4, 8, 8); },
  // Hydraulic pressure of the brakes
  (c, R, t) => { const run = t.engines.some((e) => e.running), p = run ? 3 : 1.1; ticks(c, R, -2.2, 2.2, 20, 5, (i) => String(i)); c.strokeStyle = GREEN; c.lineWidth = 6; c.beginPath(); c.arc(0, 0, R * 0.94, A0 + 0.95, A0 + 1.35); c.stroke(); text(c, 'BRAKE', 0, R * 0.4, R * 0.15, GREY); text(c, 'PSI ×1000', 0, R * 0.6, R * 0.13, GREY); needle(c, R, -2.2 + (p / 4) * 4.4); },
];

// ------------------------------------------------------------ flight management unit
const MONO = '"Consolas", "Courier New", monospace';
/** Keyboard printed once under the screen of the flight management unit. */
export function cduKeys(c: C2, W: number, H: number) {
  c.fillStyle = '#2a2623'; c.fillRect(0, 0, W, H);
  c.fillStyle = '#0b0c0d'; c.beginPath(); c.roundRect(W * 0.1, H * 0.03, W * 0.8, H * 0.5, 8); c.fill();
  for (let i = 0; i < 6; i++) for (const x of [0.03, 0.92]) { c.fillStyle = '#4a4541'; c.fillRect(W * x, H * (0.09 + i * 0.072), W * 0.05, H * 0.032); }
  const K = ['INIT', 'RTE', 'DEP', 'ATC', 'VNAV', 'FIX', 'LEGS', 'HOLD', 'PERF', 'EXEC'];
  K.forEach((s, i) => { const x = W * (0.08 + (i % 5) * 0.172), y = H * (0.565 + Math.floor(i / 5) * 0.062); c.fillStyle = '#3b3733'; c.beginPath(); c.roundRect(x, y, W * 0.15, H * 0.05, 5); c.fill(); text(c, s, x + W * 0.075, y + H * 0.027, 16, i === 9 ? '#8fe6a6' : '#ece7dd', 'center', 700); });
  const L = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ/_', N = '123456789.0-';
  for (let i = 0; i < 28; i++) { const x = W * (0.42 + (i % 7) * 0.077), y = H * (0.71 + Math.floor(i / 7) * 0.068); c.fillStyle = '#1b1a19'; c.beginPath(); c.roundRect(x, y, W * 0.066, H * 0.054, 5); c.fill(); text(c, L[i], x + W * 0.033, y + H * 0.029, 17, '#f3efe6', 'center', 700); }
  for (let i = 0; i < 12; i++) { const x = W * (0.08 + (i % 3) * 0.1), y = H * (0.71 + Math.floor(i / 3) * 0.068); c.fillStyle = '#1b1a19'; c.beginPath(); c.arc(x + W * 0.04, y + H * 0.028, W * 0.04, 0, 7); c.fill(); text(c, N[i], x + W * 0.04, y + H * 0.03, 18, '#f3efe6', 'center', 700); }
}
/** Live page of the flight management unit: the next legs of the route, or the present flight. */
export function drawCdu(c: C2, W: number, H: number, t: Telemetry) {
  c.fillStyle = '#030604'; c.fillRect(W * 0.115, H * 0.04, W * 0.77, H * 0.475);
  const R = live.route, L = W * 0.135, r = W * 0.865, y = (i: number) => H * (0.075 + i * 0.041), line = (i: number, a: string, b = '', col = GREEN) => { text(c, a, L, y(i), 17.5, col, 'left', 600, MONO); if (b) text(c, b, r, y(i), 17.5, col, 'right', 600, MONO); };
  if (R) {
    line(0, 'ACT RTE 1 LEGS', `${Math.min(live.leg, R.fixes.length - 1)}/${R.fixes.length - 1}`, CYAN);
    const i0 = Math.max(1, live.leg);
    R.fixes.slice(i0, i0 + 4).forEach((f, i) => { const q = leg(i0 + i); line(1.4 + i * 2, `${hdg(i ? q.course : live.course)}°`, `${Math.round((i ? q.km : live.nextKm) / 1.852)} NM`, GREY); line(2.3 + i * 2, f.id.slice(0, 11), '', i ? GREEN : MAG); });
    line(10.3, `DEST ${Math.round(live.left / 1.852)} NM`, live.eta > 0 ? hm(live.eta) : '--:--', WHITE);
  } else {
    line(0, 'POS INIT', '1/1', CYAN);
    line(2, 'POS', `${dec(live.lat, 2)} ${dec(live.lon, 2)}`); line(3.4, 'GS', `${Math.round(t.speed * KT)} KT`); line(4.8, 'WIND', `${hdg(t.windDir)}/${Math.round(t.windKt)}`); line(6.2, 'FUEL', `${dec(t.fuel / 1000, 1)} T`); line(7.6, 'TIME', hm(live.clock * 3600));
  }
}

// ------------------------------------------------------------ wide displays
/** Column beside the attitude: flight, times, radio, wind. */
export function drawInfo(c: C2, W: number, H: number, t: Telemetry) {
  c.fillStyle = '#04070a'; c.fillRect(0, 0, W, H);
  c.fillStyle = '#12191f'; c.fillRect(6, 6, W - 12, H - 12);
  const row = (i: number, a: string, b: string, col = GREEN) => { const y = H * (0.09 + i * 0.125); text(c, a, W * 0.09, y - 11, 19, GREY, 'left'); text(c, b, W * 0.09, y + 16, 28, col, 'left', 700); };
  row(0, 'UTC', hm(live.clock * 3600), WHITE);
  row(1, 'ELAPSED', hm(live.time), WHITE);
  row(2, 'COM 1', live.freq ? live.freq.toFixed(3) : '---.---', CYAN);
  row(3, 'WIND', `${hdg(t.windDir)}° ${Math.round(t.windKt)}`);
  row(4, 'GS', `${Math.round(t.speed * KT)} kt`);
  row(5, live.route ? 'DEST' : 'ALT', live.route ? `${Math.round(live.left / 1.852)} NM` : `${Math.round((t.altitude * FT) / 100) * 100}`, live.route ? MAG : GREEN);
  row(6, 'ETE', live.route && live.eta > 0 ? hm(live.eta) : '--:--', WHITE);
}
/** Column beside the map: the legs still to fly. */
export function drawPlan(c: C2, W: number, H: number, t: Telemetry) {
  c.fillStyle = '#04070a'; c.fillRect(0, 0, W, H);
  c.fillStyle = '#12191f'; c.fillRect(6, 6, W - 12, H - 12);
  text(c, 'FLIGHT PLAN', W * 0.5, H * 0.055, 21, WHITE, 'center', 700);
  c.strokeStyle = '#3a4751'; c.lineWidth = 2; c.beginPath(); c.moveTo(14, H * 0.09); c.lineTo(W - 14, H * 0.09); c.stroke();
  const F = live.route?.fixes ?? [], i0 = Math.max(0, live.leg - 1);
  F.slice(i0, i0 + 8).forEach((f, i) => { const y = H * (0.14 + i * 0.095), now = i0 + i === live.leg; text(c, f.id.slice(0, 8), W * 0.08, y, 25, now ? MAG : i0 + i < live.leg ? GREY : GREEN, 'left', 700); text(c, i0 + i < live.leg ? '' : `${Math.round((now ? live.nextKm : leg(i0 + i).km) / 1.852)}`, W * 0.92, y, 23, now ? MAG : WHITE, 'right'); });
  if (!F.length) { text(c, 'LOCAL', W * 0.5, H * 0.3, 26, GREEN); text(c, `TAS ${Math.round(t.tas * KT)}`, W * 0.5, H * 0.38, 24, WHITE); }
  text(c, `${dec(t.fuel / 1000, 1)} t`, W * 0.5, H * 0.93, 26, CYAN, 'center', 700);
}
/** Synoptic page: the aircraft from above with doors, brakes, hydraulics and moving surfaces. */
export function drawSystems(c: C2, W: number, H: number, t: Telemetry) {
  c.fillStyle = '#04070a'; c.fillRect(0, 0, W, H);
  const u = Math.min(W, H) / 512, cx = W / 2, on = t.engines.some((e) => e.running), P = on ? GREEN : AMBER;
  text(c, 'STATUS', cx, 26 * u, 24 * u, WHITE, 'center', 700);
  c.strokeStyle = '#c9d4da'; c.lineWidth = 3 * u; c.lineJoin = 'round';
  c.beginPath(); c.moveTo(cx, 58 * u); c.quadraticCurveTo(cx + 22 * u, 78 * u, cx + 22 * u, 120 * u); c.lineTo(cx + 22 * u, 175 * u); c.lineTo(cx + 172 * u, 262 * u); c.lineTo(cx + 172 * u, 284 * u); c.lineTo(cx + 22 * u, 244 * u); c.lineTo(cx + 17 * u, 330 * u); c.lineTo(cx + 66 * u, 366 * u); c.lineTo(cx + 66 * u, 382 * u); c.lineTo(cx, 366 * u);
  c.lineTo(cx - 66 * u, 382 * u); c.lineTo(cx - 66 * u, 366 * u); c.lineTo(cx - 17 * u, 330 * u); c.lineTo(cx - 22 * u, 244 * u); c.lineTo(cx - 172 * u, 284 * u); c.lineTo(cx - 172 * u, 262 * u); c.lineTo(cx - 22 * u, 175 * u); c.lineTo(cx - 22 * u, 120 * u); c.quadraticCurveTo(cx - 22 * u, 78 * u, cx, 58 * u); c.stroke();
  // Hydraulic lines
  c.strokeStyle = P; c.lineWidth = 4 * u; c.beginPath(); c.moveTo(cx, 140 * u); c.lineTo(cx, 350 * u); c.moveTo(cx - 130 * u, 262 * u); c.lineTo(cx, 200 * u); c.lineTo(cx + 130 * u, 262 * u); c.stroke();
  // Engines
  t.engines.forEach((e, i) => { const n = t.engines.length, x = n === 1 ? cx : cx + ((i < n / 2 ? -1 : 1) * (n > 2 ? [112, 66, 66, 112][i] : 74)) * u, y = (n > 2 && (i === 0 || i === 3) ? 226 : 202) * u; c.fillStyle = e.running ? '#12331f' : '#30260f'; c.strokeStyle = e.running ? GREEN : AMBER; c.lineWidth = 3 * u; c.fillRect(x - 13 * u, y - 22 * u, 26 * u, 44 * u); c.strokeRect(x - 13 * u, y - 22 * u, 26 * u, 44 * u); text(c, String(Math.round(e.n1 * 100)), x, y, 18 * u, WHITE, 'center', 700); });
  // Wheels
  const g = t.gear > 0.98 ? GREEN : t.gear < 0.02 ? '#46545e' : AMBER;
  for (const [x, y] of [[0, 108], [-34, 252], [34, 252]]) { c.fillStyle = g; c.fillRect(cx + (x - 7) * u, y * u, 14 * u, 20 * u); }
  const f = t.flaps / Math.max(1, t.flapSteps);
  if (f > 0.02) { c.fillStyle = CYAN; for (const o of [-1, 1]) c.fillRect(cx + (o > 0 ? 30 : -100) * u, 268 * u, 70 * u, (4 + f * 12) * u); }
  const R: [string, string, string][] = [['HYD', on ? '3000 PSI' : '1100 PSI', P], ['ELEC', on ? '115 V' : '28 V', P], [T('FUEL'), `${dec(t.fuel / 1000, 1)} t`, t.fuel < t.fuelMax * 0.05 ? AMBER : GREEN], ['CABIN', `${Math.round(Math.min(2400, Math.max(live.level, t.altitude * 0.2)) * FT / 100) * 100} FT`, GREEN]];
  R.forEach(([a, b, col], i) => { const x = W * (i % 2 ? 0.54 : 0.05), y = (424 + Math.floor(i / 2) * 44) * u; text(c, a, x, y, 19 * u, GREY, 'left'); text(c, b, x + 72 * u, y, 21 * u, col, 'left', 700); });
}

// ------------------------------------------------------------ printed panels
/** Instrument on the main panel, in shares of its width and height (y from the top). */
export interface Plate {
  x: number;
  y: number;
  w: number;
  h: number;
  label: string;
}
const tint = (hex: string, k: number) => { const n = parseInt(hex.slice(1), 16), q = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => Math.round(Math.max(0, Math.min(255, v * k)))); return `rgb(${q.join(',')})`; };
const rnd = (i: number) => { const s = Math.sin(i * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };
const screw = (c: C2, x: number, y: number, r: number, i: number) => { c.fillStyle = 'rgba(0,0,0,.45)'; c.beginPath(); c.arc(x + 0.8, y + 1, r + 1, 0, 7); c.fill(); c.fillStyle = '#8d877d'; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill(); const a = rnd(i) * 3.1; c.strokeStyle = 'rgba(20,18,16,.8)'; c.lineWidth = Math.max(1, r * 0.34); c.beginPath(); c.moveTo(x - Math.cos(a) * r * 0.8, y - Math.sin(a) * r * 0.8); c.lineTo(x + Math.cos(a) * r * 0.8, y + Math.sin(a) * r * 0.8); c.stroke(); };
/** Painted metal with a little wear. */
const metal = (c: C2, W: number, H: number, col: string) => { c.fillStyle = col; c.fillRect(0, 0, W, H); for (let i = 0; i < W * 1.6; i++) { const q = rnd(i); c.fillStyle = q > 0.5 ? 'rgba(0,0,0,.05)' : 'rgba(255,255,255,.035)'; c.fillRect(rnd(i + 0.3) * W, rnd(i + 0.7) * H, 2 + q * 3, 2); } };
const cell = (c: C2, x: number, y: number, w: number, h: number, col: string, r = 5) => { c.fillStyle = 'rgba(0,0,0,.35)'; c.beginPath(); c.roundRect(x + 2, y + 3, w, h, r); c.fill(); c.fillStyle = col; c.beginPath(); c.roundRect(x, y, w, h, r); c.fill(); c.strokeStyle = 'rgba(255,255,255,.13)'; c.lineWidth = 1.5; c.stroke(); };
const NAMES = ['HDG REF', 'BARO', 'BRG 1', 'BRG 2', 'FO DU', 'INBD DU', 'GND PROX', 'FLAP INHIB', 'AUTO BRAKE', 'A/P DISC', 'FMC', 'MASTER LTS', 'STBY PWR', 'RDR ALT', 'CLOCK', 'NAV', 'VOR L', 'ADF R', 'EFI', 'IRS', 'TERR', 'WXR'];

export function paintFace(c: C2, W: number, H: number, col: string, classic: boolean, plates: Plate[]) {
  metal(c, W, H, col);
  // Seams between the panels
  c.strokeStyle = 'rgba(0,0,0,.4)'; c.lineWidth = 3;
  for (const x of [0.03, 0.405, 0.595, 0.97]) { c.beginPath(); c.moveTo(W * x, 0); c.lineTo(W * x, H); c.stroke(); }
  for (const p of plates) {
    const w = p.w * W, h = p.h * H, x = p.x * W - w / 2, y = p.y * H - h / 2;
    if (classic) { cell(c, x, y, w, h, tint(col, 1.1), 7); for (const [i, j] of [[0, 0], [1, 0], [0, 1], [1, 1]]) screw(c, x + 7 + i * (w - 14), y + 7 + j * (h - 14), 4.2, x + y + i * 3 + j); }
    else { c.strokeStyle = 'rgba(0,0,0,.45)'; c.lineWidth = 2; c.strokeRect(x, y, w, h); }
  }
  // Knobs, keys and names in the free places
  const free = (x: number, y: number, w: number, h: number) => plates.every((p) => Math.abs(p.x * W - x) > (p.w * W + w) / 2 || Math.abs(p.y * H - y) > (p.h * H + h) / 2);
  let n = 0;
  for (let y = 26; y < H - 14; y += 46) for (let x = 40; x < W - 30; x += 62) {
    if (!free(x, y, 56, 40)) continue;
    const q = rnd(x * 3 + y);
    if (q < 0.42) { cell(c, x - 21, y - 9, 42, 19, '#17191b', 3); c.fillStyle = q < 0.1 ? '#f0a53a' : q < 0.17 ? '#7fd6ef' : 'rgba(255,255,255,.16)'; c.fillRect(x - 15, y - 3, 30, 5); }
    else if (q < 0.72) { c.fillStyle = 'rgba(0,0,0,.4)'; c.beginPath(); c.arc(x + 1, y + 3, 13, 0, 7); c.fill(); c.fillStyle = classic ? '#ddd5c2' : '#2a2d30'; c.beginPath(); c.arc(x, y, 11.5, 0, 7); c.fill(); c.strokeStyle = classic ? '#6d6455' : '#dfe4e6'; c.lineWidth = 2.5; c.beginPath(); c.moveTo(x, y); c.lineTo(x + Math.cos(q * 40) * 10, y + Math.sin(q * 40) * 10); c.stroke(); }
    else if (q < 0.8) screw(c, x, y, 5, n);
    if (q < 0.72) text(c, NAMES[n++ % NAMES.length], x, y - 17, 10.5, 'rgba(240,238,230,.86)', 'center', 700);
  }
  for (let i = 0; i < 22; i++) for (const y of [9, H - 9]) screw(c, (W * (i + 0.5)) / 22, y, 4.4, i + y);
  if (classic) {
    const p = { x: W * 0.612, y: H * 0.87, w: 190, h: 62 };
    c.fillStyle = '#f2efe6'; c.fillRect(p.x, p.y, p.w, p.h); c.fillStyle = '#161412'; c.fillRect(p.x + 3, p.y + 3, p.w - 6, p.h - 6);
    text(c, T('COCKPIT SAFETY CHECK'), p.x + p.w / 2, p.y + 13, 12, '#fff', 'center', 700);
    [[T('Battery'), 'ON'], [T('Landing gear'), T('DOWN')], [T('Flaps'), T('CHECK')]].forEach(([a, b], i) => { text(c, a, p.x + 10, p.y + 28 + i * 12, 10, '#fff', 'left'); text(c, b, p.x + p.w - 10, p.y + 28 + i * 12, 10, '#fff', 'right'); });
  }
}
/** Top of the centre pedestal: engine start, trim, radios, transponder, lights. */
export function paintPedestal(c: C2, W: number, H: number, col: string, classic: boolean) {
  metal(c, W, H, tint(col, 0.94));
  const P = (x: number, y: number, w: number, h: number, name: string) => { cell(c, x, y, w, h, tint(col, classic ? 1.1 : 1.16)); for (const [i, j] of [[0, 0], [1, 0], [0, 1], [1, 1]]) screw(c, x + 8 + i * (w - 16), y + 8 + j * (h - 16), 4, x + y + i + j); if (name) text(c, name, x + w / 2, y + 16, 15, '#efece3', 'center', 700); };
  const knob = (x: number, y: number, r: number) => { c.fillStyle = 'rgba(0,0,0,.45)'; c.beginPath(); c.arc(x + 1, y + 3, r + 2, 0, 7); c.fill(); c.fillStyle = classic ? '#ddd5c2' : '#26292c'; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill(); c.fillStyle = classic ? '#8d8371' : '#e4e8ea'; c.fillRect(x - 1.5, y - r, 3, r * 0.8); };
  const keys = (x: number, y: number, nx: number, ny: number, s: number) => { for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { cell(c, x + i * s, y + j * s, s * 0.78, s * 0.7, '#17191b', 3); const q = rnd(i * 7 + j * 3 + x); if (q < 0.4) { c.fillStyle = q < 0.09 ? '#f0a53a' : q < 0.2 ? '#6fdc8c' : 'rgba(255,255,255,.35)'; c.fillRect(x + i * s + s * 0.14, y + j * s + s * 0.28, s * 0.5, s * 0.12); } } };
  // Throttle quadrant with its slots and scales
  c.fillStyle = '#121314'; c.fillRect(W * 0.34, 14, W * 0.32, H * 0.27);
  c.strokeStyle = '#3a3d40'; c.lineWidth = 5; for (const x of [0.4, 0.47, 0.53, 0.6]) { c.beginPath(); c.moveTo(W * x, 26); c.lineTo(W * x, H * 0.26); c.stroke(); }
  for (let i = 0; i < 6; i++) { const y = 36 + i * H * 0.042; for (const x of [0.2, 0.8]) { c.fillStyle = '#efece3'; c.fillRect(W * x - 12, y, 24, 2.5); } text(c, ['0', '1', '5', '15', '25', '30'][i], W * 0.88, y, 17, '#efece3', 'center', 700); text(c, ['ARM', '', '1/2', '', 'FULL', ''][i], W * 0.1, y, 14, '#efece3', 'center', 700); }
  P(16, H * 0.3, W * 0.3, H * 0.12, 'STAB TRIM'); keys(40, H * 0.335, 3, 2, 38);
  P(W * 0.34, H * 0.3, W * 0.32, H * 0.12, 'FUEL CONTROL'); knob(W * 0.43, H * 0.37, 15); knob(W * 0.57, H * 0.37, 15);
  P(W * 0.67, H * 0.3, W * 0.3, H * 0.12, 'EICAS'); keys(W * 0.7, H * 0.335, 3, 2, 38);
  for (const o of [0, 1]) { const x = o ? W * 0.52 : 14, w = W * 0.45; P(x, H * 0.435, w, H * 0.135, o ? 'VHF COMM 2' : 'VHF COMM 1'); c.fillStyle = '#050403'; c.fillRect(x + 26, H * 0.468, w - 52, 34); knob(x + 46, H * 0.542, 14); knob(x + w - 46, H * 0.542, 14); keys(x + w / 2 - 34, H * 0.522, 2, 1, 38);
    P(x, H * 0.585, w, H * 0.135, o ? 'AUDIO R' : 'AUDIO L'); keys(x + 22, H * 0.612, 6, 1, 32); for (let i = 0; i < 4; i++) knob(x + 38 + i * 48, H * 0.685, 12); }
  P(14, H * 0.735, W * 0.45, H * 0.11, 'ATC / TCAS'); c.fillStyle = '#050403'; c.fillRect(44, H * 0.765, 92, 30); text(c, '4 2 7 1', 90, H * 0.78, 22, '#ffb84d', 'center', 700); knob(180, H * 0.8, 15);
  P(W * 0.52, H * 0.735, W * 0.45, H * 0.11, 'WEATHER RADAR'); knob(W * 0.62, H * 0.8, 15); knob(W * 0.74, H * 0.8, 15); knob(W * 0.86, H * 0.8, 15);
  P(14, H * 0.86, W * 0.95, H * 0.125, 'PANEL LIGHTS'); keys(60, H * 0.9, 10, 1, 40);
}
/** Printed overhead panel: framed systems with their names. */
export function paintOverhead(c: C2, S: number, col: string, classic: boolean) {
  metal(c, S, S, tint(col, classic ? 0.92 : 0.7));
  const N = ['FUEL', 'HYD', 'ELEC', 'BLEED', 'A/COND', 'PRESS', 'ANTI ICE', 'EXT LT', 'APU', 'FIRE', 'OXY', 'INT LT'];
  for (let i = 0; i < 12; i++) {
    const x = (i % 3) * (S / 3) + 9, y = Math.floor(i / 3) * (S / 4) + 9, w = S / 3 - 18, h = S / 4 - 18;
    cell(c, x, y, w, h, tint(col, classic ? 1.06 : 0.86), 8);
    for (const [a, b] of [[0, 0], [1, 0], [0, 1], [1, 1]]) screw(c, x + 12 + a * (w - 24), y + 12 + b * (h - 24), 5, i + a + b);
    text(c, N[i], x + w / 2, y + h / 2, 23, '#efece3', 'center', 700);
    c.strokeStyle = 'rgba(239,236,227,.45)'; c.lineWidth = 2.5;
    c.beginPath(); c.moveTo(x + 26, y + h * 0.28); c.lineTo(x + w - 26, y + h * 0.28); c.moveTo(x + 26, y + h * 0.76); c.lineTo(x + w - 26, y + h * 0.76); c.stroke();
    for (let q = 0; q < 6; q++) text(c, ['ON', 'OFF', 'AUTO', '1', '2', 'TEST'][q], x + 34 + q * ((w - 68) / 5), y + h * (q % 2 ? 0.88 : 0.15), 12, 'rgba(239,236,227,.8)', 'center', 700);
  }
}
/** Check-list clipped to the yoke. */
export function paintCard(c: C2, W: number, H: number) {
  c.fillStyle = '#0d0e10'; c.fillRect(0, 0, W, H);
  c.strokeStyle = '#e8e4da'; c.lineWidth = 3; c.strokeRect(6, 6, W - 12, H - 12);
  const B: [string, [string, string][]][] = [
    [T('Taxi'), [[T('Brakes'), T('CHECK')], [T('Flaps'), '1'], [T('Flight controls'), T('FREE')], [T('Radio'), T('ON')], [T('Lights'), T('ON')]]],
    [T('Approach'), [[T('Altimeter'), T('SET')], [T('Speed'), 'VREF'], [T('Radio'), T('ON')]]],
    [T('Final'), [[T('Landing gear'), T('DOWN')], [T('Speed brake'), T('ARMED')], [T('Flaps'), T('FULL')]]],
  ];
  let y = 34;
  for (const [h, L] of B) {
    text(c, `— ${h.toUpperCase()} —`, W / 2, y, 19, '#fff', 'center', 700); y += 26;
    for (const [a, b] of L) { text(c, a, 18, y, 15.5, '#f0ede4', 'left'); text(c, b, W - 18, y, 15, '#f0ede4', 'right', 700); y += 22; }
    y += 14;
  }
}
