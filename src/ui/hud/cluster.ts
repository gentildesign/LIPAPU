import { drawFlag } from './flags';
import { dec, T } from '@/core/i18n';
import { clamp, clamp01, MS_TO_KMH, MS_TO_KT, M_TO_FT, wrapPi } from '@/core/math';
import { live, mission, tel } from '@/game/state';
import type { AircraftSpec } from '@/vehicles/catalog';
import { drawIcon, type IconName } from '../icons';

/**
 * The dashboard drawn over the game view. No panels and no labels: numbers, icons and bars with a soft shadow.
 * A block is 300 units wide and is drawn from its top left corner, so it can sit in any corner of the screen.
 */
type C = CanvasRenderingContext2D;
export const COL = { white: '#f4f6f7', steel: '#b4bec7', off: 'rgba(226,234,240,.26)', hair: 'rgba(226,234,240,.5)', blue: '#66b3ef', amber: '#ffad2f', red: '#ff6250', green: '#6fd694', guide: '#ef9bff', hud: '#c8f4ff' };
const TAU = Math.PI * 2, DEG = Math.PI / 180;
export const font = (px: number, bold = false) => `${bold ? 700 : 400} ${px}px B612, "Segoe UI", sans-serif`;
export const sign = (px: number, w = 800) => `${w} ${px}px "Sofia Sans Extra Condensed", "Arial Narrow", sans-serif`;
export const text = (c: C, s: string, x: number, y: number, f: string, col = COL.white, al: CanvasTextAlign = 'left') => { c.font = f; c.fillStyle = col; c.textAlign = al; c.fillText(s, x, y); };
export const hdg = (r: number) => String(Math.round((((r / DEG) % 360) + 360) % 360) % 360 || 360).padStart(3, '0');
export const distLabel = (m: number, metric: boolean) => (metric ? (m < 1000 ? `${Math.round(m / 10) * 10} m` : `${dec(m / 1000, 1)} km`) : m < 1852 ? `${Math.round(m / 10) * 10} m` : `${dec(m / 1852, 1)} nm`);
export const shade = (c: C, on = true) => { c.shadowColor = on ? 'rgba(0,0,0,.85)' : 'transparent'; c.shadowBlur = on ? 5 : 0; };
const blink = (ms = 800) => performance.now() % ms < ms * 0.55;

/** Row of small blocks that light up from the left. */
function blocks(c: C, x: number, y: number, w: number, h: number, n: number, v: number, col: (f: number) => string) {
  const s = w / n;
  for (let i = 0; i < n; i++) { const f = (i + 0.5) / n; c.fillStyle = f <= v ? col(f) : COL.off; c.fillRect(x + i * s, y, s - 2, h); }
}
const bar = (c: C, x: number, y: number, w: number, v: number, col: string) => { c.fillStyle = COL.off; c.fillRect(x, y, w, 3); c.fillStyle = col; c.fillRect(x, y, w * clamp01(v), 3); };

/** Lamps of a real dashboard: only what is on is shown. */
function lamps(c: C, y: number, L: [IconName, string, string?][]) {
  let x = 11;
  for (const [n, col, t] of L) { drawIcon(c, n, x, y, 22, col); x += 28; if (t) { text(c, t, x - 14, y + 6, sign(20, 700), col); x += 12; } }
}

/** Lamps, speed, altitude, artificial horizon and thrust of an aircraft seen from outside. */
export function flight(c: C, sp: AircraftSpec, metric: boolean) {
  const jet = sp.cls === 'fighter', k = metric ? MS_TO_KMH : MS_TO_KT, a = metric ? 1 : M_TO_FT, on = blink();
  shade(c);
  const L: [IconName, string, string?][] = [], run = tel.engines.length > 0 && tel.engines.every((e) => e.running);
  if (!run) L.push(['engine', tel.engines.some((e) => e.starting) ? (on ? COL.amber : COL.off) : COL.red]);
  if (tel.parkingBrake) L.push(['handbrake', COL.red]);
  else if (tel.brake > 0.05) L.push(['brake', COL.amber]);
  if (tel.gear > 0.02) L.push(['gear', tel.gear > 0.98 ? COL.green : on ? COL.amber : COL.off]);
  if (tel.flaps) L.push(['flapsDown', COL.green, String(tel.flaps)]);
  if (tel.spoilers > 0.05) L.push(['spoilers', COL.amber]);
  if (tel.lights) L.push(['lights', COL.steel]);
  if (tel.ap.on) L.push(['autopilot', COL.green, tel.ap.appr ? 'APP' : tel.ap.lat]);
  lamps(c, 12, L);
  const v = tel.ias, low = !tel.onGround && v < sp.vApproach * 0.82, fast = v > sp.vMax * 0.98;
  text(c, String(Math.round(v * k)), 132, 72, sign(62), low || fast ? COL.red : COL.white, 'right');
  text(c, metric ? 'KM/H' : 'KT', 138, 72, sign(18, 700), COL.steel);
  text(c, String(Math.round(tel.altitude * a)), 132, 120, sign(62), COL.white, 'right');
  text(c, metric ? 'M' : 'FT', 138, 120, sign(18, 700), COL.steel);
  // Climb or descent beside the altitude
  const vs = clamp(tel.verticalSpeed / 12, -1, 1), y = 86;
  if (Math.abs(vs) > 0.05) { c.fillStyle = tel.verticalSpeed < -13 && tel.agl < 600 ? COL.red : COL.blue; c.fillRect(151, y - Math.max(0, vs) * 18, 3, Math.abs(vs) * 18); c.beginPath(); const e = y - vs * 18, d = Math.sign(vs); c.moveTo(152.5, e - d * 8); c.lineTo(147, e); c.lineTo(158, e); c.fill(); }
  const row = [`${hdg(tel.heading)}°`, ...(jet ? [`M ${dec(tel.mach, 2)}`, `${dec(tel.g, 1)} G`] : []), ...(!tel.onGround && !jet && tel.agl < 760 ? [`${Math.round(tel.agl * a)} ${metric ? 'M' : 'FT'} AGL`] : [])];
  let x = 0;
  row.forEach((s, i) => { const warn = (jet && i === 2 && Math.abs(tel.g) > 7.5) || (s.endsWith('AGL') && tel.agl < 60 && !tel.gear); text(c, s, x, 146, sign(21, 700), warn ? COL.red : i ? COL.steel : COL.white); x += c.measureText(s).width + 15; });
  shade(c, false);
  attitude(c, 184, 30, 116);
  blocks(c, 0, 156, 302, 7, 38, tel.throttle, () => (tel.afterburner > 0.05 ? COL.amber : COL.white));
  const n1 = tel.engines.length ? tel.engines.reduce((q, e) => q + e.n1, 0) / tel.engines.length : 0;
  bar(c, 0, 168, 300, n1, tel.afterburner > 0.05 ? COL.amber : COL.steel);
  if (live.papi >= 0 && live.ils && tel.gear > 0.5 && !tel.onGround) for (let i = 0; i < 4; i++) { c.fillStyle = i < 4 - live.papi ? '#ff3a2a' : '#fff'; c.beginPath(); c.arc(217 + i * 17, 14, 5.5, 0, TAU); c.fill(); }
}

function attitude(c: C, x: number, y: number, s: number) {
  const cx = x + s / 2, cy = y + s / 2, px = 2.3;
  c.save();
  c.beginPath(); c.rect(x, y, s, s); c.clip();
  c.translate(cx, cy);
  c.rotate(-tel.roll);
  const p = tel.pitch / DEG, o = p * px;
  c.fillStyle = 'rgba(46,104,152,.86)'; c.fillRect(-300, -500 + o, 600, 500);
  c.fillStyle = 'rgba(94,68,44,.86)'; c.fillRect(-300, o, 600, 500);
  c.fillStyle = COL.white; c.fillRect(-300, o - 1, 600, 2);
  for (let d = Math.ceil((p - 24) / 10) * 10; d <= p + 24; d += 10) if (d) { const yy = o - d * px; c.fillRect(-15, yy - 0.75, 30, 1.5); text(c, String(Math.abs(d)), 20, yy + 4, font(10), COL.white); }
  c.restore();
  c.strokeStyle = COL.amber; c.lineWidth = 3;
  c.beginPath(); c.moveTo(cx - 32, cy); c.lineTo(cx - 12, cy); c.lineTo(cx - 12, cy + 5); c.moveTo(cx + 32, cy); c.lineTo(cx + 12, cy); c.lineTo(cx + 12, cy + 5); c.moveTo(cx - 1.5, cy); c.lineTo(cx + 1.5, cy); c.stroke();
  c.strokeStyle = COL.hair; c.lineWidth = 1; c.strokeRect(x, y, s, s);
  if (live.ils) {
    // Localiser and glide path deviation: fly towards the diamonds
    c.fillStyle = COL.white;
    for (const i of [-2, -1, 1, 2]) { c.beginPath(); c.arc(cx + i * 19, y + s - 8, 1.8, 0, TAU); c.arc(x + s - 8, cy + i * 19, 1.8, 0, TAU); c.fill(); }
    const dia = (a: number, b: number) => { c.fillStyle = COL.guide; c.beginPath(); c.moveTo(a, b - 6); c.lineTo(a + 6, b); c.lineTo(a, b + 6); c.lineTo(a - 6, b); c.fill(); };
    dia(cx - live.loc * 19, y + s - 8);
    dia(x + s - 8, cy + live.gs * 19);
  }
}

/** Head-up symbols of a jet, projected on the glass in the cockpit view. */
export function glass(c: C, W: number, H: number, metric: boolean, fov: number) {
  const cx = W / 2, cy = H / 2, col = COL.hud, k = metric ? MS_TO_KMH : MS_TO_KT, bx = Math.min(250, W * 0.2), px = H / 2 / Math.tan(fov / 2);
  c.save();
  shade(c);
  const num = (x: number, big: string, al: CanvasTextAlign) => text(c, big, x, cy + 11, sign(40, 700), col, al);
  num(cx - bx, String(Math.round(tel.ias * k)), 'right');
  num(cx + bx, String(Math.round(tel.altitude * (metric ? 1 : M_TO_FT))), 'left');
  text(c, `M ${dec(tel.mach, 2)}`, cx - bx, cy + 38, sign(22, 700), col, 'right');
  text(c, `${dec(tel.g, 1)} G`, cx - bx, cy + 62, sign(22, 700), Math.abs(tel.g) > 7.5 ? COL.red : col, 'right');
  if (tel.agl < 1500) text(c, `R ${Math.round(tel.agl * (metric ? 1 : M_TO_FT))}`, cx + bx, cy + 38, sign(22, 700), tel.agl < 60 && !tel.onGround ? COL.amber : col, 'left');
  // Heading strip
  const a = tel.heading / DEG, n = 34, y = cy - H * 0.3;
  c.strokeStyle = col; c.lineWidth = 1.5;
  for (let d = Math.ceil((a - n) / 5) * 5; d <= a + n; d += 5) { const x = cx + (d - a) * 4, m = ((d % 360) + 360) % 360; c.beginPath(); c.moveTo(x, y); c.lineTo(x, y - (m % 10 ? 4 : 8)); c.stroke(); if (m % 30 === 0) text(c, ({ 0: 'N', 90: 'E', 180: 'S', 270: 'W' } as Record<number, string>)[m] ?? String(m / 10), x, y - 13, sign(20, 700), col, 'center'); }
  c.beginPath(); c.moveTo(cx, y + 3); c.lineTo(cx - 6, y + 12); c.lineTo(cx + 6, y + 12); c.closePath(); c.stroke();
  if (live.target) { const x = cx + clamp((wrapPi(live.tBearing - tel.heading) / DEG) * 4, -n * 4, n * 4); c.fillStyle = COL.amber; c.beginPath(); c.moveTo(x, y); c.lineTo(x - 6, y - 10); c.lineTo(x + 6, y - 10); c.fill(); }
  c.beginPath(); c.moveTo(cx - 14, cy); c.lineTo(cx - 5, cy); c.moveTo(cx + 5, cy); c.lineTo(cx + 14, cy); c.moveTo(cx, cy - 14); c.lineTo(cx, cy - 5); c.stroke();
  c.translate(cx, cy);
  c.rotate(-tel.roll);
  c.beginPath(); c.rect(-170, -H * 0.24, 340, H * 0.48); c.clip();
  const p = tel.pitch / DEG;
  for (let d = Math.ceil((p - 26) / 5) * 5; d <= p + 26; d += 5) {
    const yy = Math.tan(tel.pitch - d * DEG) * px, l = d === 0 ? 150 : 64;
    c.setLineDash(d < 0 ? [10, 7] : []);
    c.beginPath(); c.moveTo(-l, yy); c.lineTo(-26, yy); c.moveTo(26, yy); c.lineTo(l, yy); c.stroke();
    if (d) text(c, String(Math.abs(d)), l + 8, yy + 5, sign(17, 700), col);
  }
  c.restore();
}

let mark = '', markT = 0;
/** Diamond on the objective; when it is out of view, an arrow on a ring around the centre, clear of the instruments. */
export function target(c: C, W: number, H: number, metric: boolean) {
  const t = live.target;
  if (!t || live.tDist < 14) { if (!t) mark = ''; return; }
  if (t.label !== mark) { mark = t.label; markT = performance.now(); }
  const named = performance.now() - markT < 5200;
  let x = live.tx * W, y = live.ty * H;
  const ry = H * 0.26, ex = (x - W / 2) / (W * 0.4), ey = (y - H / 2) / ry, e = Math.hypot(ex, ey), out = !live.tOn || (e > 1.2 && y > H * 0.7);
  c.save();
  shade(c);
  c.fillStyle = COL.amber;
  if (!out) {
    c.beginPath(); c.moveTo(x, y - 8); c.lineTo(x + 8, y); c.lineTo(x, y + 8); c.lineTo(x - 8, y); c.closePath(); c.fill();
    if (named) text(c, t.label, x, y - 16, sign(24, 700), COL.white, 'center');
    text(c, distLabel(live.tDist, metric), x, y + 28, sign(20, 700), COL.white, 'center');
  } else {
    const a = Math.atan2(ey * ry, ex * W * 0.4);
    x = W / 2 + (ex / Math.max(e, 0.01)) * W * 0.4; y = H / 2 + (ey / Math.max(e, 0.01)) * ry;
    c.translate(x, y); c.rotate(a);
    c.beginPath(); c.moveTo(12, 0); c.lineTo(-7, -10); c.lineTo(-2, 0); c.lineTo(-7, 10); c.fill();
    c.rotate(-a);
    text(c, distLabel(live.tDist, metric), x < W * 0.3 ? 18 : x > W * 0.7 ? -18 : 0, x < W * 0.3 || x > W * 0.7 ? 7 : y > H / 2 ? -18 : 32, sign(20, 700), COL.white, x < W * 0.3 ? 'left' : x > W * 0.7 ? 'right' : 'center');
  }
  c.restore();
}

const KIND = { place: '', flyover: 'Flyover', roundabout: 'Roundabout', stop: 'Stop', quarter: 'Quarter', market: 'Marketplace', bridge: 'Bridge', town: '', country: '' } as const;
/** Name of the place just reached, large, then what it is and its quarter. */
export function spot(c: C, x: number, y: number, small = false) {
  const s = live.spot, t = (performance.now() - live.spotAt) / 1000;
  if (!s || t > 4.6) return;
  const a = Math.min(1, t * 4, (4.6 - t) * 1.6), q = tel.district, sub = s.sub ?? [KIND[s.kind] && T(KIND[s.kind]), q && !s.name.includes(q) && !q.includes(s.name) ? q : ''].filter(Boolean).join('  ·  ');
  c.save();
  c.globalAlpha = Math.max(0, a);
  shade(c);
  text(c, s.name, x, y, sign(small ? 30 : s.rank === 1 ? 50 : 38), COL.white, 'center');
  const w = Math.min(130, c.measureText(s.name).width * 0.5) * Math.min(1, t * 2.4);
  c.fillStyle = COL.amber; c.fillRect(x - w / 2, y + 9, w, 3);
  if (s.kind === 'country' && s.flag) {
    const fw = small ? 54 : 78, fh = fw * 0.64, half = c.measureText(s.name).width / 2;
    // Beside the name when there is room, above it on a small screen
    if (small) drawFlag(c, s.flag, x - fw / 2, y - 44 - fh, fw, fh); else drawFlag(c, s.flag, x - half - fw - 22, y - fh + 7, fw, fh);
  }
  if (sub) text(c, sub, x, y + (small ? 29 : 33), sign(small ? 16 : 20, 700), '#dfe5ea', 'center');
  c.restore();
}
/** Pins over the best known places in view, the nearest first; names never cover each other. */
export function pins(c: C, W: number, H: number, metric: boolean, keep: [number, number, number, number][]) {
  const used = [...keep];
  c.save();
  shade(c);
  for (const m of live.marks) {
    const x = m.x * W, y = m.y * H;
    c.font = sign(17, 700);
    const w = c.measureText(m.s.name).width / 2 + 8, box: [number, number, number, number] = [x - w, y - 46, x + w, y + 2];
    if (used.some((b) => box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1])) continue;
    used.push(box);
    c.globalAlpha = clamp01(1.25 - m.d / (m.s.reach ?? 5200)) * 0.92;
    c.strokeStyle = 'rgba(244,246,247,.75)'; c.lineWidth = 1.2;
    c.beginPath(); c.moveTo(x, y - 14); c.lineTo(x, y); c.stroke();
    text(c, m.s.name, x, y - 31, sign(17, 700), COL.white, 'center');
    text(c, distLabel(m.d, metric), x, y - 18, sign(13, 700), COL.steel, 'center');
  }
  c.restore();
}

/** Only what can end the flight is written on the screen. */
export function warning(c: C, W: number, y: number) {
  if (!live.warn || performance.now() % 700 > 480) return;
  c.save();
  shade(c);
  text(c, live.warn, W / 2, y, sign(40), COL.red, 'center');
  c.restore();
}

/** Progress of the flight as an arc around the round map. */
export function progress(c: C, x: number, y: number, r: number) {
  const m = mission.get(), v = live.route ? live.done : m.steps > 1 ? (m.step - 1) / m.steps : -1;
  if (v < 0) return;
  const a0 = Math.PI * 0.75, a1 = Math.PI * 2.25;
  c.save();
  c.lineCap = 'round'; c.lineWidth = 3;
  c.strokeStyle = 'rgba(226,234,240,.22)'; c.beginPath(); c.arc(x, y, r, a0, a1); c.stroke();
  c.strokeStyle = COL.amber; c.beginPath(); c.arc(x, y, r, a0, a0 + (a1 - a0) * clamp01(Math.max(v, 0.004))); c.stroke();
  c.restore();
}
export const duration = (s: number) => (s >= 3600 ? `${Math.floor(s / 3600)} h ${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}` : `${Math.max(1, Math.round(s / 60))} min`);
const km = (v: number, metric: boolean) => (metric ? `${v < 20 ? dec(v, 1) : Math.round(v)} km` : `${v / 1.852 < 20 ? dec(v / 1.852, 1) : Math.round(v / 1.852)} nm`);

/** Where the aircraft is, in bold, and what it is doing, on one line below. */
export function place(c: C, x: number, y: number, metric: boolean, small = false) {
  const low = tel.agl < 2600 ? tel.district : '', name = low || (tel.onGround ? (live.done > 0.5 && live.to) || live.from : '') || (live.next && live.left > live.nextKm + 1 ? live.next : live.to || live.from), rest: string[] = [];
  if (live.phase) rest.push(live.phase);
  if (live.to && !tel.onGround) rest.push(km(live.left, metric), ...(live.wait > 20 ? [duration(live.wait)] : []));
  c.save();
  shade(c);
  if (name) text(c, name, x, y, sign(small ? 26 : 32, 700));
  text(c, rest.join('   '), x, y + (small ? 21 : 21), small ? sign(18, 700) : font(13.5), small ? '#dfe5ea' : COL.steel);
  if (live.warp > 1) text(c, T('Time ×{0}', Math.round(live.warp)), x, y + (small ? 42 : 45), sign(small ? 20 : 23, 700), COL.amber);
  c.restore();
}

/** Soft darkening of the corners that hold instruments, instead of panels. */
export function corners(c: C, spots: [number, number, number][]) {
  for (const [x, y, r] of spots) { const g = c.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, 'rgba(0,0,0,.46)'); g.addColorStop(0.55, 'rgba(0,0,0,.2)'); g.addColorStop(1, 'rgba(0,0,0,0)'); c.fillStyle = g; c.fillRect(x - r, y - r, r * 2, r * 2); }
}
/** On a phone, one even shade behind everything that sits along the top edge. */
export function scrim(c: C, W: number, h: number) {
  const g = c.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, 'rgba(0,0,0,.5)'); g.addColorStop(0.5, 'rgba(0,0,0,.22)'); g.addColorStop(1, 'rgba(0,0,0,0)');
  c.fillStyle = g; c.fillRect(0, 0, W, h);
}

/** Phone dashboard: speed, horizon and altitude side by side in the middle of the top edge, like the main screen of an airliner. */
export function strip(c: C, cx: number, y: number, sp: AircraftSpec, metric: boolean) {
  const jet = sp.cls === 'fighter', k = metric ? MS_TO_KMH : MS_TO_KT, a = metric ? 1 : M_TO_FT, R = 35, cy = y + R, gap = R + 14, on = blink(), px = 1.5, p = tel.pitch / DEG, o = p * px;
  shade(c);
  // Speed, red outside the safe range
  const v = tel.ias, odd = (!tel.onGround && v < sp.vApproach * 0.82) || v > sp.vMax * 0.98;
  text(c, String(Math.round(v * k)), cx - gap, cy + 12, sign(52), odd ? COL.red : COL.white, 'right');
  const sw = c.measureText(String(Math.round(v * k))).width, sub = [metric ? 'KM/H' : 'KT', ...(jet ? [`M ${dec(tel.mach, 2)}`, `${dec(tel.g, 1)} G`] : [])];
  text(c, sub.join('   '), cx - gap, cy + 31, sign(17, 700), jet && Math.abs(tel.g) > 7.5 ? COL.red : COL.steel, 'right');
  // Altitude, with the climb or the descent beside it, and the height above the ground when it matters
  const alt = String(Math.round(tel.altitude * a));
  text(c, alt, cx + gap, cy + 12, sign(52), COL.white);
  const w = c.measureText(alt).width, vs = clamp(tel.verticalSpeed / 12, -1, 1), low = !tel.onGround && tel.agl < 760;
  if (Math.abs(vs) > 0.05) { const x = cx + gap + w + 11, e = cy - 4 - vs * 17, d = Math.sign(vs); c.fillStyle = tel.verticalSpeed < -13 && tel.agl < 600 ? COL.red : COL.blue; c.fillRect(x - 1.5, Math.min(cy - 4, e), 3, Math.abs(vs) * 17); c.beginPath(); c.moveTo(x, e - d * 8); c.lineTo(x - 6, e); c.lineTo(x + 6, e); c.fill(); }
  text(c, metric ? 'M' : 'FT', cx + gap, cy + 31, sign(17, 700), COL.steel);
  if (low) text(c, `${Math.round(tel.agl * a)} AGL`, cx + gap + (metric ? 17 : 21), cy + 31, sign(17, 700), tel.agl < 60 && tel.gear < 0.5 ? COL.red : COL.white);
  // What keeps the aircraft from leaving, before the speed
  const L: [IconName, string][] = [];
  if (!tel.engines.length || !tel.engines.every((e) => e.running)) L.push(['engine', tel.engines.some((e) => e.starting) ? (on ? COL.amber : COL.off) : COL.red]);
  if (tel.parkingBrake) L.push(['handbrake', COL.red]);
  L.forEach(([n, col], i) => drawIcon(c, n, cx - gap - Math.max(sw, 40) - 24 - i * 30, cy - 4, 24, col));
  // Heading, autopilot and runway lights under the horizon
  const ap = tel.ap.on ? (tel.ap.appr ? 'AP  APP' : 'AP') : '', s = `${hdg(tel.heading)}°`;
  c.font = sign(21, 700);
  const w1 = c.measureText(s).width, w2 = ap ? c.measureText(ap).width + 12 : 0, x0 = cx - (w1 + w2) / 2, by = cy + R + 21;
  text(c, s, x0, by, sign(21, 700));
  if (ap) text(c, ap, x0 + w1 + 12, by, sign(21, 700), COL.green);
  if (live.papi >= 0 && live.ils && tel.gear > 0.5 && !tel.onGround) for (let i = 0; i < 4; i++) { c.fillStyle = i < 4 - live.papi ? '#ff3a2a' : '#fff'; c.beginPath(); c.arc(cx - 21 + i * 14, by + 12, 4.6, 0, TAU); c.fill(); }
  shade(c, false);
  // Round horizon
  c.save();
  c.beginPath(); c.arc(cx, cy, R, 0, TAU); c.clip();
  c.translate(cx, cy);
  c.rotate(-tel.roll);
  c.fillStyle = '#2f6fa3'; c.fillRect(-90, -300 + o, 180, 300);
  c.fillStyle = '#6b4c30'; c.fillRect(-90, o, 180, 300);
  c.fillStyle = COL.white; c.fillRect(-90, o - 0.9, 180, 1.8);
  for (let d = Math.ceil((p - 20) / 10) * 10; d <= p + 20; d += 10) if (d) c.fillRect(-9, o - d * px - 0.6, 18, 1.2);
  c.restore();
  c.strokeStyle = COL.amber; c.lineWidth = 3; c.lineCap = 'round';
  c.beginPath(); c.moveTo(cx - 23, cy); c.lineTo(cx - 9, cy); c.moveTo(cx + 23, cy); c.lineTo(cx + 9, cy); c.moveTo(cx, cy); c.lineTo(cx, cy); c.stroke();
  c.lineCap = 'butt';
  c.strokeStyle = 'rgba(244,246,247,.8)'; c.lineWidth = 2; c.beginPath(); c.arc(cx, cy, R, 0, TAU); c.stroke();
  // Runway axis and glide path, once the destination is near: fly towards the diamonds that ride on the rim
  if (live.ils && (!live.to || live.left < 45)) for (const [x, q] of [[cx - clamp(live.loc, -1.4, 1.4) * 17, cy + R], [cx + R, cy + clamp(live.gs, -1.4, 1.4) * 17]]) { c.fillStyle = COL.guide; c.strokeStyle = '#14181c'; c.lineWidth = 1.5; c.beginPath(); c.moveTo(x, q - 7); c.lineTo(x + 7, q); c.lineTo(x, q + 7); c.lineTo(x - 7, q); c.closePath(); c.fill(); c.stroke(); }
}
