import { clamp, clamp01 } from '@/core/math';
import type { Telemetry } from '@/core/types';
import { live } from '@/game/state';
import { AIRPORTS } from '@/nav/airports';
import { drawGround, prepareChart, project } from '@/ui/hud/chart';
import { atmo } from '@/weather/atmosphere';
import type { C2 } from '../core/Cockpit';

/**
 * Electronic flight instruments of the airliners: primary flight display (PFD) and navigation display (ND), drawn
 * in the manner of each family. 'atr' for the twin turboprop, 'boeing' for the N800, 'airbus' for the N200 and W300.
 * Everything is read from the telemetry, the live route and the side's EFIS control panel; nothing here acts on the
 * aircraft.
 */
export type Sty = 'atr' | 'boeing' | 'airbus';
export const KT = 1.943844, FT = 3.28084, DEG = 180 / Math.PI, RAD = Math.PI / 180, NM = 1.852;
export const EC = { GRN: '#2ef25c', CYN: '#3ad8ff', MAG: '#ff4cf2', AMB: '#ffa31a', WHT: '#ffffff', YEL: '#fff200', RED: '#ff2a1a', GRY: '#a9b0b6' };
export const EF = '"Arial Narrow", "Roboto Condensed", "Liberation Sans Narrow", "Liberation Sans", Arial, sans-serif';

/** One side's EFIS control panel: what its two displays show. */
export interface EfisSide {
  nd: 'ROSE' | 'ARC' | 'PLAN';
  /** Range of the map, nautical miles (radius of the arc or of the rose). */
  range: number;
  std: boolean;
  hpa: number;
  inHg: boolean;
  fd: boolean;
  /** Localizer and glide scales on the PFD. */
  ls: boolean;
  terr: boolean;
  wx: boolean;
  /** Map overlays: constraints, waypoints, VOR, NDB, airports. */
  show: { cstr: boolean; wpt: boolean; vor: boolean; ndb: boolean; arpt: boolean };
  mins: number;
  radioMins: boolean;
  /** Bearing needles of the map: 0 off, 1 VOR, 2 ADF. */
  nav1: number;
  nav2: number;
}
export function efisSide(): EfisSide {
  return { nd: 'ARC', range: 20, std: false, hpa: 1013, inHg: false, fd: true, ls: false, terr: false, wx: false, show: { cstr: false, wpt: true, vor: true, ndb: false, arpt: true }, mins: 200, radioMins: true, nav1: 1, nav2: 0 };
}
/** Targets as the glareshield panel holds them: managed by the flight plan (pushed knob) or selected (pulled). */
export interface Targets {
  spdMan: boolean;
  altMan: boolean;
  hdgMan: boolean;
  mach: boolean;
}

export function tx(c: C2, s: string, x: number, y: number, px: number, col: string, al: CanvasTextAlign = 'center', w = 600) {
  c.font = `${w} ${px}px ${EF}`; c.textAlign = al; c.textBaseline = 'middle'; c.fillStyle = col; c.fillText(s, x, y);
}
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
export const hdg360 = (a: number) => { const d = Math.round((((a * DEG) % 360) + 360) % 360); return d === 0 ? 360 : d; };
export const p3 = (n: number) => String(n).padStart(3, '0');
/** Indicated altitude for a baro setting: the world's pressure is standard, so QNH 1013 shows the true altitude. */
export const baroAlt = (t: Telemetry, e: EfisSide) => t.altitude * FT + (e.std ? 0 : (e.hpa - 1013.25) * 27.3);

// Speed trend: acceleration smoothed per display
const trend = new WeakMap<object, { v: number; a: number; t: number }>();
function accel(key: object, v: number) {
  const now = performance.now() / 1000;
  let s = trend.get(key);
  if (!s) { s = { v, a: 0, t: now }; trend.set(key, s); }
  const dt = now - s.t;
  if (dt > 0.05) { s.a += (clamp((v - s.v) / dt, -15, 15) - s.a) * Math.min(1, dt * 1.6); s.v = v; s.t = now; }
  return s.a;
}
// Boeing mode change boxes: a new mode is boxed for ten seconds
const changes = new WeakMap<object, Record<string, { m: string; t: number }>>();
function changed(key: object, slot: string, m: string) {
  let r = changes.get(key);
  if (!r) { r = {}; changes.set(key, r); }
  const now = performance.now() / 1000, q = r[slot];
  if (!q || q.m !== m) { r[slot] = { m, t: q ? now : now - 20 }; return !!q && !!m; }
  return now - q.t < 10;
}

interface Lay { u: number; top: number; cx: number; cy: number; aw: number; ah: number; sx: number; sw: number; ax: number; aW: number; vx: number; th: number }
function lay(W: number, H: number, sty: Sty): Lay {
  const u = Math.min(W, H) / 768;
  if (H > W * 1.15) return { u, top: 96 * u, cx: W * 0.47, cy: H * 0.385, aw: 178 * u, ah: 190 * u, sx: 18 * u, sw: 96 * u, ax: W - 196 * u, aW: 104 * u, vx: W - 72 * u, th: 222 * u };
  return { u, top: 100 * u, cx: W * 0.455, cy: H * 0.47, aw: 172 * u, ah: 182 * u, sx: 26 * u, sw: 98 * u, ax: W * 0.745, aW: 100 * u, vx: W * 0.915, th: sty === 'airbus' ? 232 * u : 222 * u };
}

// ============================================================ primary flight display
export interface PfdOpt {
  /** Attitude and air data valid (aligned, powered). */
  valid: boolean;
  /** Flight director bars shown (the side's FD on and a mode engaged). */
  fdOn: boolean;
  apOn: boolean;
  /** Autothrust engaged / armed (none on the turboprop). */
  at: boolean;
  /** Yaw damper engaged (turboprop). */
  yd?: boolean;
}

export function drawPfd(c: C2, W: number, H: number, t: Telemetry, sty: Sty, e: EfisSide, g: Targets, o: PfdOpt) {
  const L = lay(W, H, sty);
  c.fillStyle = '#000'; c.fillRect(0, 0, W, H);
  if (!o.valid) { tx(c, 'ATT', L.cx, L.cy, 40 * L.u, EC.RED, 'center', 700); tx(c, 'SPD', L.sx + L.sw / 2, L.cy, 32 * L.u, EC.RED); tx(c, 'ALT', L.ax + L.aW / 2, L.cy, 32 * L.u, EC.RED); return; }
  attitude(c, L, t, sty, e, o);
  speedTape(c, L, t, sty, g);
  altTape(c, L, t, sty, e, g);
  vsi(c, L, t, sty);
  heading(c, W, H, L, t, sty, g);
  fma(c, W, L, t, sty, e, g, o);
  if (e.ls || t.ap.appr || t.ap.lat === 'LOC') ils(c, L, sty);
  // Radio height near the ground, minimums
  const ra = t.agl * FT;
  if (ra < 2500 && !t.onGround) {
    const dh = e.radioMins && ra < e.mins;
    if (sty === 'airbus') tx(c, String(Math.round(ra > 50 ? Math.round(ra / 10) * 10 : ra)), L.cx, L.cy + L.ah * 0.78, 30 * L.u, dh ? EC.AMB : EC.GRN, 'center', 700);
    else { tx(c, sty === 'boeing' ? 'RADIO' : 'RA', L.cx, L.cy + L.ah * 0.66, 17 * L.u, EC.WHT); tx(c, String(Math.round(ra / 10) * 10), L.cx, L.cy + L.ah * 0.8, 28 * L.u, dh ? EC.AMB : EC.WHT, 'center', 700); }
  }
  if (sty !== 'airbus') { tx(c, e.radioMins ? 'RADIO' : 'BARO', L.ax + L.aW + 6 * L.u, L.top + 30 * L.u, 15 * L.u, EC.GRN, 'left'); tx(c, String(e.mins), L.ax + L.aW + 6 * L.u, L.top + 50 * L.u, 19 * L.u, EC.GRN, 'left', 700); }
}

function attitude(c: C2, L: Lay, t: Telemetry, sty: Sty, e: EfisSide, o: PfdOpt) {
  const { cx, cy, aw, ah, u } = L, ppd = ah / 21, y0 = t.pitch * DEG * ppd;
  c.save();
  c.beginPath();
  if (sty === 'airbus') { c.moveTo(cx - aw, cy - ah * 0.82); c.quadraticCurveTo(cx, cy - ah * 1.08, cx + aw, cy - ah * 0.82); c.lineTo(cx + aw, cy + ah * 0.82); c.quadraticCurveTo(cx, cy + ah * 1.08, cx - aw, cy + ah * 0.82); c.closePath(); }
  else c.roundRect(cx - aw, cy - ah, aw * 2, ah * 2, (sty === 'boeing' ? 26 : 14) * u);
  c.clip();
  c.translate(cx, cy); c.rotate(-t.roll);
  const sky = sty === 'airbus' ? '#2d87d8' : sty === 'boeing' ? '#2f92de' : '#2479cf', gnd = sty === 'airbus' ? '#8a5a2e' : sty === 'boeing' ? '#a06a37' : '#875530';
  c.fillStyle = sky; c.fillRect(-1500, y0 - 1500, 3000, 1500);
  c.fillStyle = gnd; c.fillRect(-1500, y0, 3000, 1500);
  c.fillStyle = '#fff'; c.fillRect(-1500, y0 - 1.5 * u, 3000, 3 * u);
  // Heading marks on the horizon (Airbus)
  if (sty === 'airbus') for (let d = -40; d <= 40; d += 10) { const a = Math.round(t.heading * DEG / 10) * 10 + d, x = (a - t.heading * DEG) * ppd * 0.9; c.fillRect(x - 1, y0, 2 * u, 8 * u); }
  // Pitch ladder in a central window
  c.save();
  c.beginPath(); c.rect(-aw * 0.7, -ah * 0.72, aw * 1.4, ah * 1.38); c.clip();
  c.strokeStyle = '#fff'; c.lineWidth = 2.5 * u;
  for (let d = -90; d <= 90; d += 2.5) {
    if (!d) continue;
    const y = y0 - d * ppd;
    if (Math.abs(y) > ah) continue;
    const w = (d % 10 === 0 ? 58 : d % 5 === 0 ? 28 : 13) * u;
    if (sty === 'boeing' && d < 0 && d % 5 === 0) { c.setLineDash([9 * u, 6 * u]); }
    c.beginPath(); c.moveTo(-w, y); c.lineTo(w, y); c.stroke(); c.setLineDash([]);
    if (d % 10 === 0) { const s = String(Math.abs(d)); tx(c, s, -w - 18 * u, y, 19 * u, '#fff', 'center', 700); tx(c, s, w + 18 * u, y, 19 * u, '#fff', 'center', 700); }
  }
  c.restore();
  // Airbus: the bank scale turns with the horizon, the yellow index stays at the top
  if (sty === 'airbus') bankScale(c, ah * 0.9, u, '#fff');
  c.restore();
  c.save(); c.translate(cx, cy);
  const R = ah * 0.9;
  if (sty === 'airbus') {
    c.fillStyle = EC.YEL; c.beginPath(); c.moveTo(0, -R + 2 * u); c.lineTo(-11 * u, -R + 20 * u); c.lineTo(11 * u, -R + 20 * u); c.fill();
    const sl = clamp(t.slip * 60, -22, 22) * u;
    c.fillRect(-12 * u + sl, -R + 24 * u, 24 * u, 6 * u);
  } else {
    bankScale(c, R, u, '#fff');
    c.rotate(-t.roll);
    c.fillStyle = Math.abs(t.roll) > 35 * RAD ? EC.AMB : '#fff';
    c.beginPath(); c.moveTo(0, -R + 2 * u); c.lineTo(-12 * u, -R + 22 * u); c.lineTo(12 * u, -R + 22 * u); c.fill();
    const sl = clamp(t.slip * 60, -22, 22) * u;
    c.fillRect(-13 * u + sl, -R + 26 * u, 26 * u, 6 * u);
  }
  c.restore();
  // Flight director bars
  if (o.fdOn && e.fd) {
    const [cb, cp] = fdCommand(t), dx = clamp(wrap(cb - t.roll) * DEG * 3.2, -110, 110) * u, dy = clamp((t.pitch - cp) * DEG * ppd, -110 * u, 110 * u);
    const col = sty === 'boeing' ? EC.MAG : EC.GRN;
    c.strokeStyle = '#000'; c.lineWidth = 7 * u; c.lineCap = 'round';
    c.beginPath(); c.moveTo(cx + dx, cy - 95 * u); c.lineTo(cx + dx, cy + 95 * u); c.moveTo(cx - 120 * u, cy + dy); c.lineTo(cx + 120 * u, cy + dy); c.stroke();
    c.strokeStyle = col; c.lineWidth = 4 * u;
    c.beginPath(); c.moveTo(cx + dx, cy - 95 * u); c.lineTo(cx + dx, cy + 95 * u); c.moveTo(cx - 120 * u, cy + dy); c.lineTo(cx + 120 * u, cy + dy); c.stroke();
    c.lineCap = 'butt';
  }
  // Aircraft symbol
  const fill = sty === 'boeing' ? '#000' : EC.YEL, edge = sty === 'boeing' ? '#fff' : '#000';
  c.fillStyle = fill; c.strokeStyle = edge; c.lineWidth = 2.5 * u;
  for (const s of [-1, 1]) {
    const x0 = cx + s * 62 * u, x1 = cx + s * 142 * u;
    c.beginPath(); c.moveTo(x1, cy - 5 * u); c.lineTo(x0, cy - 5 * u); c.lineTo(x0, cy + 18 * u); c.lineTo(x0 + s * 11 * u, cy + 18 * u); c.lineTo(x0 + s * 11 * u, cy + 6 * u); c.lineTo(x1, cy + 6 * u); c.closePath(); c.fill(); c.stroke();
  }
  c.fillRect(cx - 6 * u, cy - 6 * u, 12 * u, 12 * u); c.strokeRect(cx - 6 * u, cy - 6 * u, 12 * u, 12 * u);
  // Autopilot status in the attitude (Boeing)
  if (sty === 'boeing') tx(c, o.apOn ? 'CMD' : e.fd ? 'FD' : '', cx, cy - ah - 14 * u, 22 * u, EC.GRN, 'center', 700);
}
function bankScale(c: C2, R: number, u: number, col: string) {
  c.strokeStyle = col; c.fillStyle = col; c.lineWidth = 2.5 * u;
  c.beginPath(); c.arc(0, 0, R, -Math.PI / 2 - 45 * RAD, -Math.PI / 2 + 45 * RAD); c.stroke();
  for (const d of [-60, -45, -30, -20, -10, 10, 20, 30, 45, 60]) {
    const a = d * RAD, l = (Math.abs(d) === 30 || Math.abs(d) === 60 ? 20 : Math.abs(d) === 45 ? 14 : 11) * u, r = Math.abs(d) > 45 ? R + 4 * u : R;
    c.beginPath(); c.moveTo(Math.sin(a) * r, -Math.cos(a) * r); c.lineTo(Math.sin(a) * (r + l), -Math.cos(a) * (r + l)); c.stroke();
  }
  c.beginPath(); c.moveTo(0, -R - 2 * u); c.lineTo(-10 * u, -R - 18 * u); c.lineTo(10 * u, -R - 18 * u); c.closePath(); c.stroke();
}
/** Bank and pitch the flight director asks for, radians. */
export function fdCommand(t: Telemetry): [number, number] {
  const a = t.ap;
  let bank = 0;
  if (a.lat === 'HDG') bank = clamp(wrap(a.hdg - t.heading) * 2.2, -0.44, 0.44);
  else if (a.lat === 'NAV') bank = live.route ? clamp(wrap(live.course - t.heading) * 2.2, -0.44, 0.44) : 0;
  else if (a.lat === 'LOC') bank = clamp(-live.loc * 0.12 + wrap(live.course - t.heading), -0.3, 0.3);
  const err = (a.alt - t.altitude) * FT, sp = Math.max(t.tas, 30);
  const pitch = a.vert === 'ALT' ? clamp(err / 1500, -0.05, 0.05) + 0.03 : a.vert === 'VS' ? clamp(a.vs / sp, -0.14, 0.14) + 0.03 : a.vert === 'FLCH' ? clamp((t.ias - a.spd) * 0.01 + (err > 0 ? 0.08 : -0.04), -0.1, 0.16) : a.vert === 'GS' ? -0.05 - live.gs * 0.015 : a.vert === 'FLARE' ? 0.06 : t.pitch;
  return [bank, pitch];
}

function speedTape(c: C2, L: Lay, t: Telemetry, sty: Sty, g: Targets) {
  const { sx, sw, cy, th, u } = L, ias = Math.max(0, t.ias * KT), ds = sty === 'airbus' ? Math.max(ias, 30) : Math.max(ias, 45), k = th / 42, y = (v: number) => cy - (v - ds) * k;
  const top = cy - th, x1 = sx + sw;
  c.save();
  c.beginPath(); c.rect(sx, top, sw, th * 2); c.clip();
  c.fillStyle = sty === 'airbus' ? '#4e555b' : sty === 'boeing' ? '#5b6166' : '#40464b'; c.fillRect(sx, top, sw, th * 2);
  c.strokeStyle = '#fff'; c.lineWidth = 2.5 * u;
  for (let v = Math.floor((ds - 46) / 10) * 10; v <= ds + 46; v += 10) {
    if (v < (sty === 'airbus' ? 30 : 30)) continue;
    const Y = y(v);
    c.beginPath(); c.moveTo(x1 - 14 * u, Y); c.lineTo(x1, Y); c.stroke();
    if (v % 20 === 0) tx(c, String(v), x1 - 20 * u, Y, 24 * u, '#fff', 'right', 600);
  }
  // Limits: maximum speed barber pole, low speed bands
  const vmax = t.vMax * KT, vs = t.vStall * KT;
  barber(c, x1 - 11 * u, y(vmax + 200), 11 * u, y(vmax) - y(vmax + 200), EC.RED, u);
  if (!t.onGround) {
    if (sty === 'airbus') {
      const vls = t.vApproach * KT * 0.94, prot = vs * 1.13, amax = vs * 1.02;
      c.fillStyle = EC.AMB; c.fillRect(x1 - 4 * u, y(vls), 4 * u, y(prot) - y(vls));
      barber(c, x1 - 11 * u, y(prot), 11 * u, y(amax) - y(prot), EC.AMB, u);
      c.fillStyle = EC.RED; c.fillRect(x1 - 11 * u, y(amax), 11 * u, y(0) - y(amax));
    } else {
      const mm = vs * 1.25, shake = vs * 1.06;
      c.strokeStyle = EC.AMB; c.lineWidth = 3 * u; c.beginPath(); c.moveTo(x1 - 6 * u, y(mm)); c.lineTo(x1 - 6 * u, y(shake)); c.stroke();
      barber(c, x1 - 11 * u, y(shake), 11 * u, y(0) - y(shake), EC.RED, u);
    }
  } else if (sty !== 'atr') {
    // Take-off speeds: V1 and VR
    const v1 = t.vRotate * KT * 0.97, vr = t.vRotate * KT;
    tx(c, '1', x1 + 4 * u, y(v1), 20 * u, EC.CYN, 'left', 700);
    c.strokeStyle = EC.CYN; c.lineWidth = 2.5 * u; c.beginPath(); c.arc(x1 + 8 * u, y(vr), 5 * u, 0, Math.PI * 2); c.stroke();
  }
  // Speed target
  const tgt = t.ap.spd * KT, man = g.spdMan, col = sty === 'airbus' ? (man ? EC.MAG : EC.CYN) : sty === 'boeing' ? EC.MAG : EC.CYN;
  if (t.ap.on || t.ap.at || sty !== 'airbus') {
    const Y = clamp(y(tgt), top + 4 * u, top + th * 2 - 4 * u);
    c.fillStyle = col; c.strokeStyle = col; c.lineWidth = 2.5 * u;
    if (sty === 'boeing') { c.beginPath(); c.moveTo(x1, Y); c.lineTo(x1 - 10 * u, Y - 10 * u); c.lineTo(x1 - 10 * u, Y - 15 * u); c.lineTo(x1 + 2 * u, Y - 15 * u); c.lineTo(x1 + 2 * u, Y + 15 * u); c.lineTo(x1 - 10 * u, Y + 15 * u); c.lineTo(x1 - 10 * u, Y + 10 * u); c.closePath(); c.stroke(); }
    else { c.beginPath(); c.moveTo(x1 - 2 * u, Y); c.lineTo(x1 + 12 * u, Y - 9 * u); c.lineTo(x1 + 12 * u, Y + 9 * u); c.closePath(); if (man) c.fill(); else c.stroke(); }
  }
  // Trend over the next ten seconds
  const a = accel(c, ias), d10 = a * 10;
  if (Math.abs(d10) > 2 && !t.onGround) {
    const tc = sty === 'boeing' ? EC.GRN : EC.YEL, Y = y(ds + d10);
    c.strokeStyle = tc; c.fillStyle = tc; c.lineWidth = 2.5 * u;
    c.beginPath(); c.moveTo(x1 - 26 * u, cy); c.lineTo(x1 - 26 * u, Y); c.stroke();
    const s = Math.sign(d10); c.beginPath(); c.moveTo(x1 - 26 * u, Y - s * 4 * u); c.lineTo(x1 - 33 * u, Y + s * 6 * u); c.lineTo(x1 - 19 * u, Y + s * 6 * u); c.closePath(); c.fill();
  }
  c.restore();
  // Readout of the present speed
  if (sty === 'airbus') {
    c.fillStyle = EC.YEL; c.fillRect(sx - 6 * u, cy - 2 * u, sw + 6 * u, 4 * u);
    c.beginPath(); c.moveTo(x1 - 2 * u, cy); c.lineTo(x1 + 14 * u, cy - 8 * u); c.lineTo(x1 + 14 * u, cy + 8 * u); c.closePath(); c.fill();
  } else drumBox(c, sx + 4 * u, cy, sw - 4 * u, 46 * u, ias < 45 && sty === 'boeing' ? 0 : ias, 1, 3, 30 * u, u, 'speed');
  // Target figures, Mach number
  if (sty !== 'airbus') tx(c, t.ap.on || t.ap.at || sty === 'atr' ? String(Math.round(tgt)) : '', sx + sw / 2, top - 16 * u, 26 * u, col, 'center', 700);
  else if (Math.abs(tgt - ds) > 42 && (t.ap.on || t.ap.at)) tx(c, String(Math.round(tgt)), sx + sw / 2, tgt > ds ? top - 14 * u : top + th * 2 + 14 * u, 24 * u, col, 'center', 700);
  if (t.mach > 0.45) tx(c, sty === 'airbus' ? '.' + String(Math.round(t.mach * 100)).padStart(2, '0') : '.' + String(Math.round(t.mach * 1000)).padStart(3, '0'), sx + sw / 2, cy + th + 24 * u, 24 * u, sty === 'airbus' ? EC.GRN : EC.WHT, 'center', 700);
}
function barber(c: C2, x: number, y: number, w: number, h: number, col: string, u: number) {
  if (h < 0) { y += h; h = -h; }
  if (h < 1) return;
  c.save(); c.beginPath(); c.rect(x, y, w, h); c.clip();
  c.fillStyle = '#000'; c.fillRect(x, y, w, h);
  c.fillStyle = col;
  for (let q = y - 20 * u; q < y + h + 20 * u; q += 14 * u) { c.beginPath(); c.moveTo(x, q); c.lineTo(x + w, q - 7 * u); c.lineTo(x + w, q); c.lineTo(x, q + 7 * u); c.closePath(); c.fill(); }
  c.restore();
}
/** Readout box with a rolling last drum (Boeing and Thales style). */
function drumBox(c: C2, x: number, cy: number, w: number, h: number, v: number, step: number, digits: number, px: number, u: number, kind: 'speed' | 'alt') {
  c.fillStyle = '#000'; c.strokeStyle = '#fff'; c.lineWidth = 2 * u;
  c.beginPath(); c.rect(x, cy - h / 2, w, h); c.fill(); c.stroke();
  const whole = Math.floor(v / step), frac = v / step - whole, last = whole % 10, head = Math.floor(whole / 10);
  if (kind === 'speed') {
    const dw = px * 0.56;
    tx(c, head ? String(head) : '', x + w - dw - 4 * u, cy, px, EC.WHT, 'right', 700);
    c.save(); c.beginPath(); c.rect(x + w - dw - 4 * u, cy - h / 2 + 2 * u, dw + 2 * u, h - 4 * u); c.clip();
    for (let q = -1; q <= 1; q++) tx(c, String((last + q + 10) % 10), x + w - dw / 2 - 3 * u, cy + (frac - q) * px * 0.95, px, EC.WHT, 'center', 700);
    c.restore();
  }
  void digits;
}

function altTape(c: C2, L: Lay, t: Telemetry, sty: Sty, e: EfisSide, g: Targets) {
  const { ax, aW, cy, th, u } = L, alt = baroAlt(t, e), k = th / (sty === 'airbus' ? 560 : 440), y = (v: number) => cy - (v - alt) * k, top = cy - th;
  c.save();
  c.beginPath(); c.rect(ax, top, aW, th * 2); c.clip();
  c.fillStyle = sty === 'airbus' ? '#4e555b' : sty === 'boeing' ? '#5b6166' : '#40464b'; c.fillRect(ax, top, aW, th * 2);
  c.strokeStyle = '#fff'; c.lineWidth = 2.5 * u;
  const span = th / k + 200;
  for (let v = Math.floor((alt - span) / 100) * 100; v <= alt + span; v += 100) {
    const Y = y(v);
    c.beginPath(); c.moveTo(ax, Y); c.lineTo(ax + (v % 500 === 0 ? 16 : 9) * u, Y); c.stroke();
    if (sty === 'airbus' && v % 500 === 0) tx(c, String(Math.round(v / 100)).padStart(3, '0'), ax + 22 * u, Y, 24 * u, '#fff', 'left', 600);
    if (sty !== 'airbus' && v % 200 === 0) {
      const th2 = Math.floor(Math.abs(v) / 1000), hu = String(Math.abs(v) % 1000).padStart(3, '0');
      tx(c, (v < 0 ? '-' : '') + (th2 ? String(th2) : ''), ax + 58 * u, Y, 23 * u, '#fff', 'right', 600);
      tx(c, hu, ax + 58 * u, Y, 17 * u, '#fff', 'left', 600);
    }
  }
  // Ground: elevation band
  const gr = alt - t.agl * FT;
  if (y(gr) < top + th * 2) { c.fillStyle = sty === 'airbus' ? '#c03a1a' : EC.AMB; c.fillRect(ax, y(gr), sty === 'airbus' ? aW : 8 * u, top + th * 2 - y(gr)); }
  // Target altitude
  const tgt = t.ap.alt * FT + (e.std ? 0 : (e.hpa - 1013.25) * 27.3), col = sty === 'airbus' ? (g.altMan ? EC.MAG : EC.CYN) : sty === 'boeing' ? EC.MAG : EC.CYN;
  const Yt = clamp(y(tgt), top + 6 * u, top + th * 2 - 6 * u);
  c.strokeStyle = col; c.lineWidth = 3 * u;
  c.beginPath(); c.moveTo(ax + 2 * u, Yt - 14 * u); c.lineTo(ax + 14 * u, Yt - 14 * u); c.lineTo(ax + 14 * u, Yt - 5 * u); c.lineTo(ax + 6 * u, Yt); c.lineTo(ax + 14 * u, Yt + 5 * u); c.lineTo(ax + 14 * u, Yt + 14 * u); c.lineTo(ax + 2 * u, Yt + 14 * u); c.stroke();
  c.restore();
  // Readout
  const rw = aW + 10 * u, rh = sty === 'airbus' ? 46 * u : 50 * u;
  if (sty === 'airbus') {
    c.fillStyle = '#000'; c.fillRect(ax + 2 * u, cy - rh / 2, rw - 18 * u, rh);
    c.strokeStyle = EC.YEL; c.lineWidth = 3 * u; c.strokeRect(ax + 2 * u, cy - rh / 2, rw - 18 * u, rh);
    const hundreds = Math.floor(alt / 100), rest = alt - hundreds * 100;
    tx(c, String(Math.max(0, hundreds)).padStart(3, '0'), ax + 58 * u, cy, 30 * u, EC.GRN, 'right', 700);
    c.save(); c.beginPath(); c.rect(ax + 60 * u, cy - rh / 2 - 14 * u, 36 * u, rh + 28 * u); c.clip();
    c.fillStyle = '#000'; c.fillRect(ax + 60 * u, cy - rh / 2 - 14 * u, 36 * u, rh + 28 * u);
    c.strokeStyle = EC.YEL; c.strokeRect(ax + 60 * u, cy - rh / 2 - 14 * u, 36 * u, rh + 28 * u);
    const r20 = rest / 20, i0 = Math.floor(r20);
    for (let q = -2; q <= 2; q++) { const v = (((i0 + q) * 20) % 100 + 100) % 100; tx(c, String(v).padStart(2, '0'), ax + 78 * u, cy + (r20 - i0 - q) * 22 * u, 20 * u, EC.GRN, 'center', 700); }
    c.restore();
  } else {
    c.fillStyle = '#000'; c.strokeStyle = '#fff'; c.lineWidth = 2 * u;
    c.beginPath(); c.rect(ax + 2 * u, cy - rh / 2, rw - 12 * u, rh); c.fill(); c.stroke();
    const a = Math.max(-1000, alt), th2 = Math.floor(Math.abs(a) / 1000), hu = Math.floor((Math.abs(a) % 1000) / 100), r20 = (Math.abs(a) % 100) / 20, i0 = Math.floor(r20);
    tx(c, (a < 0 ? '-' : '') + (th2 ? String(th2) : ''), ax + 44 * u, cy, 30 * u, EC.WHT, 'right', 700);
    tx(c, String(hu), ax + 46 * u, cy, 23 * u, EC.WHT, 'left', 700);
    c.save(); c.beginPath(); c.rect(ax + 62 * u, cy - rh / 2 + 2 * u, rw - 74 * u, rh - 4 * u); c.clip();
    for (let q = -2; q <= 2; q++) { const v = (((i0 + q) * 20) % 100 + 100) % 100; tx(c, String(v).padStart(2, '0'), ax + 62 * u + (rw - 74 * u) / 2, cy + (r20 - i0 - q) * 21 * u, 19 * u, EC.WHT, 'center', 700); }
    c.restore();
  }
  // Selected altitude figures and baro setting
  const sel = Math.round(tgt / 100) * 100;
  if (sty === 'airbus') { if (Math.abs(tgt - alt) > 520) tx(c, e.std ? 'FL' + String(Math.round(sel / 100)).padStart(3, '0') : String(sel), ax + aW / 2, tgt > alt ? top - 14 * u : top + th * 2 + 14 * u, 24 * u, col, 'center', 700); }
  else tx(c, String(sel), ax + aW / 2, top - 16 * u, 26 * u, col, 'center', 700);
  const baro = e.std ? 'STD' : e.inHg ? (e.hpa * 0.02953).toFixed(2) + (sty === 'airbus' ? '' : ' IN') : String(Math.round(e.hpa)) + (sty === 'airbus' ? '' : ' HPA');
  const by = cy + th + 26 * u;
  if (sty === 'airbus') { if (e.std) { tx(c, 'STD', ax + aW / 2, by, 24 * u, EC.CYN, 'center', 700); c.strokeStyle = EC.YEL; c.lineWidth = 2 * u; c.strokeRect(ax + aW / 2 - 30 * u, by - 15 * u, 60 * u, 30 * u); } else { tx(c, 'QNH', ax + 4 * u, by, 20 * u, EC.WHT, 'left'); tx(c, baro, ax + aW + 4 * u, by, 24 * u, EC.CYN, 'right', 700); } }
  else tx(c, baro, ax + aW / 2, by, 22 * u, sty === 'boeing' ? EC.GRN : EC.CYN, 'center', 700);
}

const vsY = (fpm: number, h: number) => { const a = Math.abs(fpm), s = Math.sign(fpm), f = a <= 1000 ? (a / 1000) * 0.45 : a <= 2000 ? 0.45 + ((a - 1000) / 1000) * 0.25 : 0.7 + (Math.min(4000, a - 2000) / 4000) * 0.3; return -s * f * h; };
function vsi(c: C2, L: Lay, t: Telemetry, sty: Sty) {
  const { vx, cy, th, u } = L, h = th * 0.86, fpm = t.verticalSpeed * FT * 60, w = 34 * u;
  c.fillStyle = sty === 'airbus' ? '#4e555b' : '#3f4549';
  c.beginPath(); c.moveTo(vx, cy - h); c.lineTo(vx + w * 0.6, cy - h); c.lineTo(vx + w, cy - h * 0.3); c.lineTo(vx + w, cy + h * 0.3); c.lineTo(vx + w * 0.6, cy + h); c.lineTo(vx, cy + h); c.closePath(); c.fill();
  c.strokeStyle = '#fff'; c.lineWidth = 2.5 * u;
  for (const v of [-6000, -2000, -1500, -1000, -500, 0, 500, 1000, 1500, 2000, 6000]) {
    const Y = cy + vsY(v, h), big = v % 1000 === 0 || Math.abs(v) === 6000;
    c.beginPath(); c.moveTo(vx + 2 * u, Y); c.lineTo(vx + (big ? 12 : 7) * u, Y); c.stroke();
    if (big && v) tx(c, String(Math.abs(v) / 1000), vx - 2 * u, Y, 17 * u, '#fff', 'right', 600);
  }
  const Y = cy + vsY(fpm, h), col = sty === 'airbus' ? (Math.abs(fpm) > 6000 ? EC.AMB : EC.GRN) : EC.WHT;
  c.strokeStyle = col; c.lineWidth = 4 * u;
  c.beginPath(); c.moveTo(vx + w + 36 * u, cy); c.lineTo(vx + 4 * u, Y); c.stroke();
  if (Math.abs(fpm) >= (sty === 'airbus' ? 200 : 400)) {
    const s = sty === 'airbus' ? String(Math.round(Math.abs(fpm) / 100)).padStart(2, '0') : String(Math.round(Math.abs(fpm) / 50) * 50);
    if (sty === 'airbus') { c.fillStyle = '#000'; c.fillRect(vx + 6 * u, Y + (fpm > 0 ? -26 : 4) * u, 30 * u, 22 * u); tx(c, s, vx + 21 * u, Y + (fpm > 0 ? -15 : 15) * u, 19 * u, col, 'center', 700); }
    else tx(c, s, vx + w / 2, fpm > 0 ? cy - h - 16 * u : cy + h + 16 * u, 19 * u, EC.WHT, 'center', 700);
  }
  if (t.ap.vert === 'VS' && sty !== 'airbus') { const Yb = cy + vsY(t.ap.vs * FT * 60, h); c.strokeStyle = sty === 'boeing' ? EC.MAG : EC.CYN; c.lineWidth = 3 * u; c.strokeRect(vx + 1 * u, Yb - 4 * u, 13 * u, 8 * u); }
}

function heading(c: C2, W: number, H: number, L: Lay, t: Telemetry, sty: Sty, g: Targets) {
  const { cx, cy, ah, u } = L, h = t.heading * DEG, sel = t.ap.hdg * DEG;
  if (sty === 'airbus') {
    const y0 = cy + ah + 34 * u, w = 2 * L.aw + 30 * u, ppd = w / 52;
    c.save(); c.beginPath(); c.rect(cx - w / 2, y0, w, 46 * u); c.clip();
    c.fillStyle = '#4e555b'; c.fillRect(cx - w / 2, y0, w, 46 * u);
    c.strokeStyle = '#fff'; c.lineWidth = 2.5 * u;
    for (let d = Math.floor((h - 30) / 5) * 5; d <= h + 30; d += 5) {
      const x = cx + (d - h) * ppd; c.beginPath(); c.moveTo(x, y0); c.lineTo(x, y0 + (d % 10 === 0 ? 14 : 8) * u); c.stroke();
      if (d % 10 === 0) { const n = ((d % 360) + 360) % 360 / 10; tx(c, String(n), x, y0 + 28 * u, (n % 3 === 0 ? 23 : 19) * u, '#fff', 'center', 600); }
    }
    if (!g.hdgMan && (t.ap.on || t.ap.lat === 'HDG')) { const x = cx + clamp(wrap((sel - h) * RAD) * DEG, -27, 27) * ppd; c.fillStyle = EC.CYN; c.beginPath(); c.moveTo(x, y0 + 2 * u); c.lineTo(x - 8 * u, y0 - 0); c.lineTo(x - 8 * u, y0 - 10 * u); c.lineTo(x + 8 * u, y0 - 10 * u); c.lineTo(x + 8 * u, y0); c.closePath(); c.fill(); }
    c.restore();
    c.fillStyle = EC.YEL; c.fillRect(cx - 2 * u, y0 - 6 * u, 4 * u, 22 * u);
    return;
  }
  // Compass rose at the bottom (Boeing, Thales)
  const R = sty === 'atr' ? 200 * u : 260 * u, rcy = sty === 'atr' ? H - 230 * u : H + 140 * u;
  c.save();
  c.beginPath(); c.rect(0, cy + ah + 8 * u, W, H); c.clip();
  c.fillStyle = 'rgba(70,76,82,0.55)'; c.beginPath(); c.arc(cx, rcy, R, 0, Math.PI * 2); c.fill();
  c.translate(cx, rcy); c.rotate(-h * RAD);
  c.strokeStyle = '#fff'; c.lineWidth = 2.5 * u;
  for (let d = 0; d < 360; d += 5) {
    c.save(); c.rotate(d * RAD);
    c.beginPath(); c.moveTo(0, -R); c.lineTo(0, -R + (d % 10 === 0 ? 16 : 9) * u); c.stroke();
    if (d % 30 === 0) tx(c, d === 0 ? 'N' : d === 90 ? 'E' : d === 180 ? 'S' : d === 270 ? 'W' : String(d / 10), 0, -R + 32 * u, 22 * u, '#fff', 'center', 700);
    else if (d % 10 === 0) tx(c, String(d / 10), 0, -R + 30 * u, 15 * u, '#fff', 'center', 600);
    c.restore();
  }
  // Selected heading bug
  c.save(); c.rotate(sel * RAD);
  c.strokeStyle = sty === 'boeing' ? EC.MAG : EC.CYN; c.lineWidth = 3 * u;
  c.beginPath(); c.moveTo(-14 * u, -R); c.lineTo(-14 * u, -R - 10 * u); c.lineTo(14 * u, -R - 10 * u); c.lineTo(14 * u, -R); c.lineTo(6 * u, -R); c.lineTo(0, -R + 8 * u); c.lineTo(-6 * u, -R); c.closePath(); c.stroke();
  c.restore();
  c.restore();
  // Index box at the top of the rose
  c.fillStyle = '#000'; c.strokeStyle = '#fff'; c.lineWidth = 2 * u;
  c.beginPath(); c.rect(cx - 34 * u, rcy - R - 36 * u, 68 * u, 30 * u); c.fill(); c.stroke();
  tx(c, p3(hdg360(t.heading)), cx, rcy - R - 21 * u, 24 * u, EC.WHT, 'center', 700);
  c.fillStyle = '#fff'; c.beginPath(); c.moveTo(cx, rcy - R + 4 * u); c.lineTo(cx - 8 * u, rcy - R - 6 * u); c.lineTo(cx + 8 * u, rcy - R - 6 * u); c.fill();
  if (sty === 'boeing') { tx(c, 'H', cx - 52 * u, rcy - R - 21 * u, 18 * u, EC.GRN, 'center', 700); tx(c, 'MAG', cx + 62 * u, rcy - R - 21 * u, 18 * u, EC.GRN, 'center', 700); }
  tx(c, `${p3(hdg360(t.ap.hdg))}${sty === 'boeing' ? ' H' : ''}`, cx - R * 0.95, rcy - R + 6 * u, 22 * u, sty === 'boeing' ? EC.MAG : EC.CYN, 'left', 700);
}

function ils(c: C2, L: Lay, sty: Sty) {
  const { cx, cy, aw, ah, u } = L, ok = live.ils, col = EC.MAG;
  const dot = 34 * u;
  c.strokeStyle = '#fff'; c.lineWidth = 2 * u;
  for (const i of [-2, -1, 1, 2]) {
    c.beginPath(); c.arc(cx + i * dot, cy + ah + 18 * u, 4.5 * u, 0, Math.PI * 2); c.stroke();
    c.beginPath(); c.arc(cx + aw + 20 * u, cy + i * dot, 4.5 * u, 0, Math.PI * 2); c.stroke();
  }
  c.fillStyle = '#fff'; c.fillRect(cx - 1, cy + ah + 8 * u, 2 * u, 20 * u); c.fillRect(cx + aw + 10 * u, cy - 1, 20 * u, 2 * u);
  if (!ok) { tx(c, sty === 'airbus' ? 'LOC' : 'NO ILS', cx - aw + 10 * u, cy + ah - 14 * u, 17 * u, EC.AMB, 'left'); return; }
  const dm = (x: number, y: number) => { c.fillStyle = col; c.beginPath(); c.moveTo(x, y - 10 * u); c.lineTo(x + 8 * u, y); c.lineTo(x, y + 10 * u); c.lineTo(x - 8 * u, y); c.closePath(); c.fill(); };
  dm(cx - clamp(live.loc, -2.3, 2.3) * dot, cy + ah + 18 * u);
  dm(cx + aw + 20 * u, cy + clamp(live.gs, -2.3, 2.3) * dot);
  if (live.rwy) tx(c, `ILS ${live.rwy}`, cx - aw + 6 * u, cy - ah + 18 * u, 18 * u, EC.MAG, 'left', 700);
}

// ------------------------------------------------------------ flight mode annunciator
function fma(c: C2, W: number, L: Lay, t: Telemetry, sty: Sty, e: EfisSide, g: Targets, o: PfdOpt) {
  const u = L.u, a = t.ap, H = L.top, alt = a.alt * FT, cap = Math.abs(alt - t.altitude * FT) < 60;
  const lat = a.lat === 'ROLL' && !a.on ? '' : a.lat, vert = a.vert === 'PITCH' && !a.on ? '' : a.vert, climb = alt > t.altitude * FT;
  if (sty === 'airbus') {
    const xs = [0, W * 0.21, W * 0.41, W * 0.61, W * 0.8, W], col = (i: number) => (xs[i] + xs[i + 1]) / 2, row = (r: number) => H * (0.2 + r * 0.3);
    c.strokeStyle = '#d0d4d6'; c.lineWidth = 2 * u;
    for (let i = 1; i < 5; i++) { c.beginPath(); c.moveTo(xs[i], 6 * u); c.lineTo(xs[i], H - 6 * u); c.stroke(); }
    const thr = o.at ? (vert === 'FLCH' ? (climb ? 'THR CLB' : 'THR IDLE') : g.mach ? 'MACH' : 'SPEED') : t.throttle > 0.95 && !t.onGround ? 'MAN TOGA' : '';
    const v = vert === 'ALT' ? (cap ? 'ALT' : 'ALT*') : vert === 'VS' ? `V/S ${a.vs * FT * 60 >= 0 ? '+' : ''}${Math.round(a.vs * FT * 60 / 100) * 100}` : vert === 'FLCH' ? `${g.altMan ? '' : 'OP '}${climb ? 'CLB' : 'DES'}` : vert === 'GS' ? 'G/S' : vert === 'FLARE' ? 'FLARE' : '';
    const l = lat === 'HDG' ? 'HDG' : lat === 'NAV' ? 'NAV' : lat === 'LOC' ? 'LOC' : '';
    tx(c, thr, col(0), row(0), 22 * u, thr === 'MAN TOGA' ? EC.WHT : EC.GRN, 'center', 700);
    tx(c, v, col(1), row(0), 22 * u, EC.GRN, 'center', 700);
    tx(c, l, col(2), row(0), 22 * u, EC.GRN, 'center', 700);
    if (a.appr && vert !== 'GS') tx(c, 'G/S', col(1), row(1), 20 * u, EC.CYN, 'center', 700);
    else if (vert === 'VS' || vert === 'FLCH') tx(c, 'ALT', col(1), row(1), 20 * u, EC.CYN, 'center', 700);
    if (a.appr && lat !== 'LOC') tx(c, 'LOC', col(2), row(1), 20 * u, EC.CYN, 'center', 700);
    if (a.appr || lat === 'LOC') { tx(c, 'CAT 3', col(3), row(0), 20 * u, EC.WHT, 'center', 700); tx(c, 'DUAL', col(3), row(1), 20 * u, EC.WHT, 'center', 700); }
    tx(c, e.radioMins ? `RA ${e.mins}` : `BARO ${e.mins}`, col(3), row(2), 18 * u, EC.WHT, 'center', 600);
    tx(c, o.apOn ? 'AP1' : '', col(4), row(0), 21 * u, EC.WHT, 'center', 700);
    tx(c, e.fd ? '1 FD 2' : '', col(4), row(1), 21 * u, EC.WHT, 'center', 700);
    tx(c, o.at ? 'A/THR' : '', col(4), row(2), 21 * u, EC.WHT, 'center', 700);
    return;
  }
  if (sty === 'boeing') {
    const bx = [L.cx - L.aw - 10 * u, L.cx - L.aw * 0.36, L.cx + L.aw * 0.36, L.cx + L.aw + 10 * u];
    c.fillStyle = '#1b1e21'; c.fillRect(bx[0], 8 * u, bx[3] - bx[0], 72 * u);
    c.strokeStyle = '#d0d4d6'; c.lineWidth = 2 * u;
    for (let i = 1; i < 3; i++) { c.beginPath(); c.moveTo(bx[i], 10 * u); c.lineTo(bx[i], 78 * u); c.stroke(); }
    const at = o.at ? (vert === 'FLCH' ? (climb ? 'N1' : 'RETARD') : 'MCP SPD') : '';
    const r = lat === 'HDG' ? 'HDG SEL' : lat === 'NAV' ? 'LNAV' : lat === 'LOC' ? 'VOR/LOC' : '';
    const p = vert === 'ALT' ? (cap ? 'ALT HOLD' : 'ALT ACQ') : vert === 'VS' ? 'V/S' : vert === 'FLCH' ? 'MCP SPD' : vert === 'GS' ? 'G/S' : vert === 'FLARE' ? 'FLARE' : '';
    [at, r, p].forEach((m, i) => {
      const x = (bx[i] + bx[i + 1]) / 2;
      tx(c, m, x, 30 * u, 22 * u, EC.GRN, 'center', 700);
      if (changed(c, 'm' + i, m)) { c.strokeStyle = '#fff'; c.lineWidth = 2 * u; c.strokeRect(x - (bx[i + 1] - bx[i]) / 2 + 6 * u, 14 * u, bx[i + 1] - bx[i] - 12 * u, 32 * u); }
    });
    if (a.appr && lat !== 'LOC') tx(c, 'VOR/LOC', (bx[1] + bx[2]) / 2, 62 * u, 18 * u, EC.WHT, 'center', 600);
    if (a.appr && vert !== 'GS') tx(c, 'G/S', (bx[2] + bx[3]) / 2, 62 * u, 18 * u, EC.WHT, 'center', 600);
    if (vert === 'VS' || vert === 'FLCH') tx(c, '', (bx[2] + bx[3]) / 2, 62 * u, 18 * u, EC.WHT);
    return;
  }
  // Thales style (turboprop): autopilot and yaw damper, lateral, vertical; armed modes in cyan underneath
  c.fillStyle = '#16191b'; c.fillRect(8 * u, 6 * u, W - 16 * u, H - 12 * u);
  const xs = [W * 0.17, W * 0.45, W * 0.75];
  c.strokeStyle = '#8c9296'; c.lineWidth = 2 * u;
  for (const x of [W * 0.3, W * 0.6]) { c.beginPath(); c.moveTo(x, 12 * u); c.lineTo(x, H - 12 * u); c.stroke(); }
  tx(c, o.apOn ? 'AP' : '', xs[0] - 34 * u, H * 0.36, 24 * u, EC.GRN, 'center', 700);
  tx(c, o.yd ?? (o.apOn || e.fd) ? 'YD' : '', xs[0] + 34 * u, H * 0.36, 24 * u, EC.GRN, 'center', 700);
  tx(c, lat === 'HDG' ? 'HDG SEL' : lat === 'NAV' ? 'LNAV' : lat === 'LOC' ? 'LOC' : '', xs[1], H * 0.36, 24 * u, EC.GRN, 'center', 700);
  tx(c, vert === 'ALT' ? (cap ? 'ALT' : 'ALT*') : vert === 'VS' ? 'VS' : vert === 'FLCH' ? 'IAS' : vert === 'GS' ? 'GS' : vert === 'FLARE' ? 'GS' : '', xs[2] - 40 * u, H * 0.36, 24 * u, EC.GRN, 'center', 700);
  if (vert === 'VS') tx(c, `${a.vs * FT * 60 >= 0 ? '+' : ''}${Math.round(a.vs * FT * 60 / 100) * 100}`, xs[2] + 50 * u, H * 0.36, 22 * u, EC.CYN, 'center', 700);
  if (vert === 'FLCH') tx(c, `${Math.round(a.spd * KT)}`, xs[2] + 50 * u, H * 0.36, 22 * u, EC.CYN, 'center', 700);
  if (a.appr && lat !== 'LOC') tx(c, 'LOC', xs[1], H * 0.74, 20 * u, EC.CYN, 'center', 700);
  if (a.appr && vert !== 'GS') tx(c, 'GS', xs[2] - 40 * u, H * 0.74, 20 * u, EC.CYN, 'center', 700);
  else if (vert === 'VS' || vert === 'FLCH') tx(c, 'ALT', xs[2] - 40 * u, H * 0.74, 20 * u, EC.CYN, 'center', 700);
}

// ============================================================ navigation display
/** Planned altitude over a fix of the route, feet: climb from the start, cruise, descent of about three degrees. */
export function plannedAlt(i: number): number {
  const R = live.route;
  if (!R || !R.at[i] || i >= R.fixes.length - 1) return 0;
  const clb = R.at[i] * 1000 * 0.065, des = (R.km - R.at[i]) * 1000 * 0.052, m = Math.min(live.cruise || 3000, clb, des);
  return Math.round((m * FT) / 100) * 100;
}
export interface NdOpt {
  /** A failure flag over the map ('MAP NOT AVAIL'...) or nothing. */
  flag?: string;
  /** Selected course for the VOR needles, radians. */
  crs?: number;
}
const ICON_PLANE = (c: C2, x: number, y: number, u: number, col: string) => {
  c.strokeStyle = col; c.lineWidth = 4 * u; c.lineCap = 'round';
  c.beginPath(); c.moveTo(x, y - 18 * u); c.lineTo(x, y + 26 * u); c.moveTo(x - 24 * u, y); c.lineTo(x + 24 * u, y); c.moveTo(x - 9 * u, y + 22 * u); c.lineTo(x + 9 * u, y + 22 * u); c.stroke();
  c.lineCap = 'butt';
};

export function drawNd(c: C2, W: number, H: number, t: Telemetry, sty: Sty, e: EfisSide, o: NdOpt = {}) {
  const u = Math.min(W, H) / 768, arc = e.nd === 'ARC', plan = e.nd === 'PLAN';
  c.fillStyle = '#000'; c.fillRect(0, 0, W, H);
  const tall = H > W * 1.15, cx = W / 2, cy = tall ? (arc ? H * 0.7 : H * 0.5) : arc ? H * 0.8 : H * 0.53, R = tall ? (arc ? W * 0.46 : W * 0.4) : arc ? H * 0.66 : H * 0.36, k = R / e.range;
  const F = live.route?.fixes ?? [], leg = Math.min(Math.max(1, live.leg), Math.max(1, F.length - 1));
  const lat0 = live.lat, lon0 = live.lon, kx = 111.32 * Math.cos(lat0 * RAD), hd = plan ? 0 : t.heading;
  // Plan mode: north up, centred on the next waypoint
  const ctr = plan && F[leg] ? F[leg] : { lat: lat0, lon: lon0 };
  const P = (lat: number, lon: number): [number, number] => {
    const dx = ((lon - ctr.lon) * 111.32 * Math.cos(ctr.lat * RAD)) / NM, dy = ((lat - ctr.lat) * 111.32) / NM, ch = Math.cos(hd), sh = Math.sin(hd);
    return [cx + (dx * ch - dy * sh) * k, cy - (dx * sh + dy * ch) * k];
  };
  void kx;
  const green = sty === 'airbus' ? EC.GRN : EC.MAG, active = sty === 'airbus' ? EC.GRN : EC.MAG;
  c.save();
  c.beginPath();
  if (arc) { c.rect(0, 70 * u, W, cy - 60 * u); } else c.arc(cx, cy, R + 4 * u, 0, Math.PI * 2);
  c.clip();
  // Terrain under the map
  if (e.terr && !plan) {
    prepareChart();
    const S = R * 2.6, v = { lat: lat0, lon: lon0, km: (e.range * NM * S) / R };
    c.save(); c.translate(cx, cy); c.rotate(-hd); c.translate(-S / 2, -S / 2);
    const Pc = project(v, S, S);
    drawGround(c, Pc, v, S, S, 0.5);
    c.fillStyle = 'rgba(0,0,0,0.45)'; c.fillRect(0, 0, S, S);
    c.restore();
  }
  // Weather returns from the present rain, ahead of the aircraft
  if (e.wx && atmo.rain > 0.05 && !plan) {
    for (let i = 0; i < 26; i++) {
      const s = Math.sin(i * 12.9898 + Math.floor(live.lat * 40) * 78.233) * 43758.5453, f = s - Math.floor(s), b = (f - 0.5) * 1.6, d = (0.2 + ((f * 7.3) % 1) * 0.8) * e.range;
      const x = cx + Math.sin(b) * d * k, y = cy - Math.cos(b) * d * k, r = (8 + ((f * 31) % 1) * 22) * u * (0.6 + atmo.rain);
      c.fillStyle = atmo.rain > 0.6 && i % 4 === 0 ? 'rgba(255,40,30,0.55)' : atmo.rain > 0.3 && i % 3 === 0 ? 'rgba(255,220,0,0.5)' : 'rgba(30,200,60,0.45)';
      c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill();
    }
  }
  // Airports
  if (e.show.arpt) for (const a of AIRPORTS) {
    const [x, y] = P(a.lat, a.lon);
    if (x < -50 || y < -50 || x > W + 50 || y > H + 50) continue;
    c.strokeStyle = sty === 'airbus' ? EC.MAG : EC.CYN; c.lineWidth = 2.5 * u;
    if (sty === 'airbus') { c.beginPath(); c.moveTo(x - 9 * u, y); c.lineTo(x + 9 * u, y); c.moveTo(x, y - 9 * u); c.lineTo(x, y + 9 * u); c.moveTo(x - 6 * u, y - 6 * u); c.lineTo(x + 6 * u, y + 6 * u); c.moveTo(x - 6 * u, y + 6 * u); c.lineTo(x + 6 * u, y - 6 * u); c.stroke(); }
    else { c.beginPath(); c.arc(x, y, 8 * u, 0, Math.PI * 2); c.stroke(); }
    if (e.range <= 40) for (const r of a.runways) { const [x1, y1] = P(r.a[0], r.a[1]), [x2, y2] = P(r.b[0], r.b[1]); c.strokeStyle = '#fff'; c.lineWidth = 3 * u; c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2); c.stroke(); }
    tx(c, a.icao, x + 14 * u, y + 14 * u, 17 * u, sty === 'airbus' ? EC.MAG : EC.CYN, 'left', 600);
  }
  // Route: flown legs hidden, active leg and the rest
  for (let i = Math.max(1, leg); i < F.length; i++) {
    const [x1, y1] = i === leg && !plan ? [cx, cy] : P(F[i - 1].lat, F[i - 1].lon), [x2, y2] = P(F[i].lat, F[i].lon);
    c.strokeStyle = i === leg ? (sty === 'airbus' ? EC.GRN : EC.MAG) : sty === 'airbus' ? EC.GRN : EC.MAG; c.lineWidth = 3 * u;
    if (i > leg && sty !== 'airbus') c.strokeStyle = EC.MAG;
    c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2); c.stroke();
  }
  if (e.show.wpt || e.show.vor) F.forEach((f, i) => {
    if (i < leg - 1 && !plan) return;
    if (f.kind === 'dep' || f.kind === 'dest') return;
    if (f.kind === 'vor' && !e.show.vor && !e.show.wpt) return;
    const [x, y] = P(f.lat, f.lon), cur = i === leg, col = cur ? (sty === 'airbus' ? EC.WHT : EC.MAG) : sty === 'airbus' ? EC.GRN : EC.WHT;
    c.strokeStyle = col; c.lineWidth = 2.5 * u;
    if (f.kind === 'vor') { c.beginPath(); for (let q = 0; q < 6; q++) c.lineTo(x + Math.cos((q * Math.PI) / 3) * 9 * u, y + Math.sin((q * Math.PI) / 3) * 9 * u); c.closePath(); c.stroke(); }
    else if (sty === 'airbus') { c.beginPath(); c.moveTo(x, y - 9 * u); c.lineTo(x + 9 * u, y); c.lineTo(x, y + 9 * u); c.lineTo(x - 9 * u, y); c.closePath(); c.stroke(); }
    else { c.beginPath(); for (let q = 0; q < 8; q++) { const r = q % 2 ? 4 * u : 11 * u, a = (q * Math.PI) / 4; c.lineTo(x + Math.sin(a) * r, y - Math.cos(a) * r); } c.closePath(); c.stroke(); }
    tx(c, f.id, x + 14 * u, y - 12 * u, 18 * u, col, 'left', 600);
    if (e.show.cstr) { const q = plannedAlt(i); if (q > 0) tx(c, q >= 10000 ? `FL${String(Math.round(q / 100)).padStart(3, '0')}` : String(q), x + 14 * u, y + 10 * u, 15 * u, EC.MAG, 'left', 600); }
  });
  c.restore();
  // Compass: arc or rose, heading index, selected heading
  const hs = t.ap.hdg;
  c.save(); c.translate(cx, cy);
  if (!plan) {
    c.strokeStyle = '#fff'; c.lineWidth = 2.5 * u;
    c.beginPath(); if (arc) c.arc(0, 0, R, -Math.PI / 2 - 0.85, -Math.PI / 2 + 0.85); else c.arc(0, 0, R, 0, Math.PI * 2); c.stroke();
    c.rotate(-hd);
    for (let d = 0; d < 360; d += 5) {
      const rel = wrap(d * RAD - hd);
      if (arc && Math.abs(rel) > 0.86) continue;
      c.save(); c.rotate(d * RAD);
      c.beginPath(); c.moveTo(0, -R); c.lineTo(0, -R - (d % 10 === 0 ? 14 : 8) * u); c.stroke();
      if (d % 30 === 0) tx(c, String(d / 10), 0, -R - 30 * u, 24 * u, '#fff', 'center', 600);
      c.restore();
    }
    c.save(); c.rotate(hs);
    c.strokeStyle = sty === 'boeing' ? EC.MAG : EC.CYN; c.lineWidth = 3 * u;
    if (!arc || Math.abs(wrap(hs - hd)) < 0.86) { c.beginPath(); c.moveTo(-12 * u, -R); c.lineTo(-12 * u, -R - 12 * u); c.lineTo(12 * u, -R - 12 * u); c.lineTo(12 * u, -R); c.lineTo(5 * u, -R); c.lineTo(0, -R + 9 * u); c.lineTo(-5 * u, -R); c.closePath(); c.stroke(); }
    c.restore();
    c.restore();
    // Fixed index and the heading figures
    c.fillStyle = EC.YEL; c.fillRect(cx - 2 * u, cy - R - 26 * u, 4 * u, 22 * u);
    if (sty !== 'airbus') { c.fillStyle = '#000'; c.strokeStyle = '#fff'; c.lineWidth = 2 * u; c.beginPath(); c.rect(cx - 36 * u, 6 * u, 72 * u, 32 * u); c.fill(); c.stroke(); tx(c, p3(hdg360(t.heading)), cx, 22 * u, 26 * u, EC.WHT, 'center', 700); tx(c, 'HDG', cx - 64 * u, 22 * u, 18 * u, EC.GRN, 'center', 700); tx(c, 'MAG', cx + 66 * u, 22 * u, 18 * u, EC.GRN, 'center', 700); }
    // Range ring at half range
    c.strokeStyle = 'rgba(255,255,255,0.75)'; c.lineWidth = 2 * u; c.setLineDash([8 * u, 10 * u]);
    c.beginPath(); if (arc) c.arc(cx, cy, R / 2, -Math.PI / 2 - 0.85, -Math.PI / 2 + 0.85); else c.arc(cx, cy, R / 2, 0, Math.PI * 2); c.stroke(); c.setLineDash([]);
    tx(c, String(e.range / 2), cx - (R / 2) * Math.sin(0.75) - 10 * u, cy - (R / 2) * Math.cos(0.75), 17 * u, sty === 'airbus' ? EC.CYN : EC.WHT, 'right', 600);
    // Bearing needles
    const needle = (n: number, col: string, dbl: boolean) => {
      if (!n) return;
      const st = F.find((f) => f.kind === 'vor' && f.mhz) ?? null;
      if (!st) return;
      const b = Math.atan2(((st.lon - lon0) * 111.32 * Math.cos(lat0 * RAD)), (st.lat - lat0) * 111.32), a = b - hd;
      c.save(); c.translate(cx, cy); c.rotate(a); c.strokeStyle = col; c.lineWidth = 3 * u;
      for (const s of dbl ? [-5, 5] : [0]) { c.beginPath(); c.moveTo(s * u, -R + 8 * u); c.lineTo(s * u, -R * 0.55); c.moveTo(s * u, R * 0.55); c.lineTo(s * u, R - 8 * u); c.stroke(); }
      c.beginPath(); c.moveTo(-9 * u, -R * 0.84); c.lineTo(0, -R * 0.92); c.lineTo(9 * u, -R * 0.84); c.stroke();
      c.restore();
    };
    needle(e.nav1, sty === 'airbus' ? '#fff' : EC.GRN, false);
    needle(e.nav2, sty === 'airbus' ? '#fff' : EC.GRN, true);
    ICON_PLANE(c, cx, cy, u, EC.YEL);
  } else {
    c.restore();
    c.strokeStyle = '#fff'; c.lineWidth = 2 * u; c.beginPath(); c.arc(cx, cy, R, 0, Math.PI * 2); c.stroke();
    for (const [s, a] of [['N', 0], ['E', 90], ['S', 180], ['W', 270]] as [string, number][]) tx(c, s, cx + Math.sin(a * RAD) * (R + 22 * u), cy - Math.cos(a * RAD) * (R + 22 * u), 24 * u, EC.CYN, 'center', 700);
    const [x, y] = P(lat0, lon0);
    c.save(); c.translate(x, y); c.rotate(t.heading); ICON_PLANE(c, 0, 0, u * 0.8, EC.YEL); c.restore();
  }
  // Top lines: ground and true air speed, wind; next waypoint
  const gs = Math.round(t.speed * KT), tas = Math.round(t.tas * KT);
  tx(c, 'GS', 14 * u, 22 * u, 18 * u, EC.WHT, 'left'); tx(c, String(gs), 48 * u, 22 * u, 24 * u, EC.GRN, 'left', 700);
  tx(c, 'TAS', 108 * u, 22 * u, 18 * u, EC.WHT, 'left'); tx(c, String(tas), 150 * u, 22 * u, 24 * u, EC.GRN, 'left', 700);
  tx(c, `${p3(Math.round(t.windDir) % 360 || 360)}°/${Math.round(t.windKt)}`, 14 * u, 50 * u, 21 * u, EC.GRN, 'left', 700);
  if (t.windKt > 2) { c.save(); c.translate(40 * u, 86 * u); c.rotate(t.windDir * RAD + Math.PI - hd); c.strokeStyle = EC.GRN; c.lineWidth = 3 * u; c.beginPath(); c.moveTo(0, -18 * u); c.lineTo(0, 18 * u); c.moveTo(-6 * u, 10 * u); c.lineTo(0, 18 * u); c.lineTo(6 * u, 10 * u); c.stroke(); c.restore(); }
  const nx = F[leg];
  if (nx && F.length > 1) {
    const d = live.nextKm / NM;
    tx(c, nx.id, W - 14 * u, 22 * u, 22 * u, sty === 'airbus' ? EC.WHT : EC.MAG, 'right', 700);
    tx(c, `${p3(hdg360(live.course))}°`, W - 14 * u, 48 * u, 21 * u, EC.GRN, 'right', 700);
    tx(c, `${d < 100 ? d.toFixed(1) : Math.round(d)} NM`, W - 14 * u, 74 * u, 21 * u, EC.WHT, 'right', 700);
    if (t.speed > 20) { const s = (live.nextKm * 1000) / t.speed, h = (live.clock + s / 3600) % 24; tx(c, `${String(Math.floor(h)).padStart(2, '0')}${String(Math.floor((h % 1) * 60)).padStart(2, '0')}${sty === 'boeing' ? 'Z' : ''}`, W - 14 * u, 100 * u, 20 * u, EC.WHT, 'right', 600); }
  }
  // Bottom: mode, range, overlays
  tx(c, sty === 'airbus' ? '' : e.nd === 'ARC' ? 'MAP' : e.nd === 'ROSE' ? 'APP' : 'PLN', W / 2, H - 20 * u, 17 * u, EC.WHT);
  const notes: string[] = [];
  if (e.terr) notes.push('TERR');
  if (e.wx) notes.push(atmo.rain > 0.05 ? 'WXR' : 'WXR +0');
  tx(c, notes.join('  '), W - 14 * u, H - 20 * u, 19 * u, EC.CYN, 'right', 700);
  for (const [n, x, al, lbl] of [[e.nav1, 14 * u, 'left', '1'], [e.nav2, W - 14 * u, 'right', '2']] as [number, number, CanvasTextAlign, string][]) {
    if (!n || (al === 'right' && (e.terr || e.wx))) continue;
    const st = F.find((f) => f.kind === 'vor' && f.mhz);
    tx(c, `${n === 2 ? 'ADF' : 'VOR'}${lbl}`, x, H - 62 * u, 19 * u, EC.WHT, al, 700);
    tx(c, st && n === 1 ? st.id : '---', x, H - 38 * u, 19 * u, n === 1 && st ? EC.GRN : EC.AMB, al, 700);
  }
  if (o.flag) tx(c, o.flag, cx, H * 0.45, 30 * u, EC.RED, 'center', 700);
  void clamp01;
}
