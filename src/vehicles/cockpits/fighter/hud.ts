import type { Telemetry } from '@/core/types';
import type { AircraftSystems } from '@/sim/systems/Systems';
import type { C2 } from '../core/Cockpit';
import { DEG, drawNd, EC, FT, KT, tx, type EfisSide } from '../liner/efis';

/** Pages of the multifunction displays. */
export const MFD_PAGES = ['HSI', 'ENG', 'FUEL', 'SYS', 'CHK'] as const;
export type MfdPage = (typeof MFD_PAGES)[number];
const HUD_GREEN = '#58ff7a';

/** What the head-up display shows besides the flight data. */
export interface HudOpt {
  /** Angles of the combiner seen from the eye: its centre below the boresight and its full height, radians. */
  centre: number;
  fov: number;
  hpa: number;
  std: boolean;
  /** Text of the autopilot modes, empty when off. */
  ap: string;
  warn: string;
}

/**
 * Head-up display: drawn in green on black, the black is see-through on the combiner. Conformal to the outside: the
 * horizon and the flight path marker sit where they are seen.
 */
export function drawHud(c: C2, W: number, H: number, t: Telemetry, o: HudOpt) {
  c.fillStyle = '#000'; c.fillRect(0, 0, W, H);
  const u = W / 512, ppr = H / o.fov, cx = W / 2, cy = H / 2 - o.centre * ppr, g = HUD_GREEN;
  c.strokeStyle = g; c.fillStyle = g; c.lineWidth = 3 * u;
  c.shadowColor = g; c.shadowBlur = 2 * u;
  // Pitch ladder, turning with the bank, every 5 degrees; dashed under the horizon
  c.save();
  c.beginPath(); c.rect(W * 0.1, H * 0.12, W * 0.8, H * 0.76); c.clip();
  c.translate(cx, cy); c.rotate(-t.roll);
  const p0 = t.pitch * ppr;
  for (let d = -30; d <= 30; d += 5) {
    const y = p0 - d * (Math.PI / 180) * ppr, w = d === 0 ? 210 * u : 70 * u, gap = d === 0 ? 30 * u : 28 * u;
    if (Math.abs(y) > H) continue;
    c.setLineDash(d < 0 ? [10 * u, 7 * u] : []);
    c.beginPath(); c.moveTo(-gap - w, y); c.lineTo(-gap, y); c.moveTo(gap, y); c.lineTo(gap + w, y);
    if (d !== 0) { const tip = d > 0 ? 10 * u : -10 * u; c.moveTo(-gap - w, y); c.lineTo(-gap - w, y + tip); c.moveTo(gap + w, y); c.lineTo(gap + w, y + tip); }
    c.stroke();
    if (d !== 0) { tx(c, String(Math.abs(d)), -gap - w - 20 * u, y + 7 * u, 18 * u, g); tx(c, String(Math.abs(d)), gap + w + 20 * u, y + 7 * u, 18 * u, g); }
  }
  c.setLineDash([]);
  c.restore();
  // Boresight cross and flight path marker (where the aircraft goes: below the nose by the angle of attack)
  c.beginPath(); c.moveTo(cx - 12 * u, cy); c.lineTo(cx + 12 * u, cy); c.moveTo(cx, cy - 12 * u); c.lineTo(cx, cy + 4 * u); c.stroke();
  const gamma = Math.asin(Math.max(-1, Math.min(1, t.verticalSpeed / Math.max(t.speed, 1)))), fx = cx + Math.max(-0.2, Math.min(0.2, t.slip)) * ppr, fy = cy + (t.pitch - gamma) * ppr * (t.speed > 15 ? 1 : 0);
  c.beginPath(); c.arc(fx, fy, 9 * u, 0, Math.PI * 2); c.moveTo(fx - 9 * u, fy); c.lineTo(fx - 24 * u, fy); c.moveTo(fx + 9 * u, fy); c.lineTo(fx + 24 * u, fy); c.moveTo(fx, fy - 9 * u); c.lineTo(fx, fy - 18 * u); c.stroke();
  // Heading tape at the top
  const hd = t.heading * DEG, ty = H * 0.1;
  c.save(); c.beginPath(); c.rect(cx - 150 * u, 0, 300 * u, ty + 30 * u); c.clip();
  for (let d = Math.floor(hd / 5) * 5 - 30; d <= hd + 30; d += 5) {
    const x = cx + (d - hd) * 5 * u, n = ((d % 360) + 360) % 360;
    c.beginPath(); c.moveTo(x, ty); c.lineTo(x, ty - (n % 10 ? 6 : 12) * u); c.stroke();
    if (n % 10 === 0) tx(c, String(n / 10).padStart(2, '0'), x, ty - 18 * u, 17 * u, g);
  }
  c.restore();
  c.beginPath(); c.moveTo(cx, ty + 2 * u); c.lineTo(cx - 7 * u, ty + 12 * u); c.lineTo(cx + 7 * u, ty + 12 * u); c.closePath(); c.stroke();
  if (t.ap.on) { const bx = cx + Math.max(-150, Math.min(150, ((((t.ap.hdg * DEG - hd + 540) % 360) - 180) * 5))) * u; c.fillRect(bx - 4 * u, ty + 14 * u, 8 * u, 6 * u); }
  // Speed and altitude boxes, Mach, g, angle of attack, vertical speed: at a fixed height, under the horizon line
  const by = Math.max(cy + 40 * u, H * 0.42);
  const box = (x: number, w: number, s: string) => { c.strokeRect(x, by - 18 * u, w, 36 * u); tx(c, s, x + w / 2, by + 9 * u, 26 * u, g, 'center', 700); };
  box(W * 0.06, 74 * u, String(Math.round(t.ias * KT)));
  const alt = t.altitude * FT + (o.std ? 0 : (o.hpa - 1013.25) * 27.3);
  box(W * 0.94 - 92 * u, 92 * u, String(Math.round(alt / 10) * 10));
  tx(c, `M ${t.mach.toFixed(2)}`, W * 0.06, by + 52 * u, 18 * u, g, 'left');
  tx(c, `G ${t.g.toFixed(1)}`, W * 0.06, by + 74 * u, 18 * u, g, 'left');
  tx(c, `α ${(t.aoa * DEG).toFixed(1)}`, W * 0.06, by + 96 * u, 18 * u, g, 'left');
  tx(c, `${Math.round((t.verticalSpeed * FT * 60) / 10) * 10}`, W * 0.94, by + 52 * u, 18 * u, g, 'right');
  tx(c, o.std ? 'STD' : `${Math.round(o.hpa)}`, W * 0.94, by + 74 * u, 16 * u, g, 'right');
  if (t.agl < 1500 && !t.onGround) tx(c, `R ${Math.round(t.agl * FT)}`, W * 0.94, by + 96 * u, 18 * u, g, 'right');
  if (o.ap) tx(c, o.ap, W * 0.08, H * 0.97, 16 * u, g, 'left');
  if (t.afterburner > 0.3) tx(c, 'AB', W * 0.92, H * 0.97, 18 * u, g, 'right');
  if (t.gear > 0.5) tx(c, 'GEAR', W * 0.06, H * 0.9, 18 * u, g, 'left');
  if (o.warn) tx(c, o.warn, cx, cy + 70 * u, 26 * u, g, 'center', 800);
  c.shadowBlur = 0;
}

const pageTitle = (c: C2, W: number, u: number, s: string) => tx(c, s, W / 2, 34 * u, 20 * u, EC.WHT, 'center', 700);
/** Labels beside the push-buttons of the bezel: the page keys at the bottom, range keys at the top. */
function osbLabels(c: C2, W: number, H: number, u: number, page: MfdPage, keys: readonly string[]) {
  keys.forEach((k, i) => {
    const x = W * (0.14 + i * 0.18), on = k === page;
    if (on) { c.strokeStyle = EC.WHT; c.lineWidth = 2 * u; c.strokeRect(x - 30 * u, H - 34 * u, 60 * u, 24 * u); }
    tx(c, k, x, H - 16 * u, 16 * u, on ? EC.WHT : EC.GRN, 'center', 700);
  });
  tx(c, 'RNG-', W * 0.14, 18 * u, 14 * u, EC.GRN); tx(c, 'RNG+', W * 0.86, 18 * u, 14 * u, EC.GRN);
}
/** Round gauge of an engine: arc 0..max with a red mark and the value underneath. */
function dial(c: C2, x: number, y: number, r: number, u: number, label: string, v: number, max: number, red: number, txt: string) {
  const a0 = Math.PI * 0.75, a1 = Math.PI * 2.25, a = a0 + (Math.max(0, Math.min(v, max * 1.05)) / max) * (a1 - a0);
  c.lineWidth = 3 * u; c.strokeStyle = '#d8d8d8'; c.beginPath(); c.arc(x, y, r, a0, a0 + (red / max) * (a1 - a0)); c.stroke();
  c.strokeStyle = EC.RED; c.beginPath(); c.arc(x, y, r, a0 + (red / max) * (a1 - a0), a1); c.stroke();
  c.strokeStyle = v > red ? EC.RED : EC.WHT; c.lineWidth = 4 * u; c.beginPath(); c.moveTo(x, y); c.lineTo(x + Math.cos(a) * r * 0.9, y + Math.sin(a) * r * 0.9); c.stroke();
  tx(c, label, x, y - r - 10 * u, 15 * u, EC.CYN);
  tx(c, txt, x, y + r * 0.62, 20 * u, v > red ? EC.RED : EC.GRN, 'center', 700);
}

/** One page of a multifunction display. */
export function drawMfd(c: C2, W: number, H: number, page: MfdPage, t: Telemetry, sys: AircraftSystems | null, e: EfisSide, keys: readonly string[] = MFD_PAGES) {
  const u = W / 512;
  if (page === 'HSI') drawNd(c, W, H, t, 'boeing', e);
  else {
    c.fillStyle = '#000'; c.fillRect(0, 0, W, H);
    if (page === 'ENG') engPage(c, W, H, u, t, sys);
    else if (page === 'FUEL') fuelPage(c, W, H, u, t, sys);
    else if (page === 'SYS') sysPage(c, W, H, u, t, sys);
    else chkPage(c, W, H, u, t, sys);
  }
  osbLabels(c, W, H, u, page, keys);
}

function engPage(c: C2, W: number, H: number, u: number, t: Telemetry, sys: AircraftSystems | null) {
  pageTitle(c, W, u, 'ENGINE');
  const n = Math.max(1, t.engines.length);
  for (let i = 0; i < n; i++) {
    const E = sys?.eng[i], x = n === 1 ? W / 2 : W * (0.3 + i * 0.4), rpm = (E?.n2 ?? 0) * 100, egt = E?.egt ?? 0;
    if (n === 2) tx(c, `ENG ${i + 1}`, x, 66 * u, 15 * u, EC.WHT);
    dial(c, n === 1 ? W * 0.3 : x, 140 * u, 52 * u, u, 'RPM %', rpm, 110, 104, rpm.toFixed(0));
    dial(c, n === 1 ? W * 0.7 : x, 280 * u, 52 * u, u, 'EGT °C', egt, 1000, 900, egt.toFixed(0));
    const rows: [string, string][] = [['FF', `${Math.round(E?.ff ?? 0)} KG/H`], ['OIL', `${Math.round(E?.oilP ?? 0)} PSI`], ['NOZ', `${Math.round(t.afterburner * 60 + 20)} %`]];
    rows.forEach(([k, v], j) => { const y = (n === 1 ? 250 : 360) * u + j * 26 * u, x0 = n === 1 ? W * 0.12 : x - 70 * u; tx(c, k, x0, y, 15 * u, EC.CYN, 'left'); tx(c, v, x0 + 140 * u, y, 15 * u, EC.GRN, 'right'); });
  }
  tx(c, t.afterburner > 0.3 ? 'AFTERBURNER' : t.throttle > 0.97 ? 'MIL' : '', W / 2, H - 60 * u, 18 * u, EC.AMB, 'center', 700);
  if (sys?.eng.some((E) => E.crank)) tx(c, 'JFS', W / 2, H - 86 * u, 18 * u, EC.CYN, 'center', 700);
}
function fuelPage(c: C2, W: number, H: number, u: number, t: Telemetry, sys: AircraftSystems | null) {
  pageTitle(c, W, u, 'FUEL');
  const tanks = sys ? sys.tank : [t.fuel / 2, t.fuel / 2], half = Math.max(1, t.fuelMax / 2);
  tanks.forEach((q, i) => {
    const x = W * (0.32 + i * 0.36), h = 200 * u, y = 90 * u, f = Math.max(0, Math.min(1, q / half));
    c.strokeStyle = EC.WHT; c.lineWidth = 2 * u; c.strokeRect(x - 40 * u, y, 80 * u, h);
    c.fillStyle = f < 0.15 ? EC.AMB : EC.GRN; c.fillRect(x - 38 * u, y + h * (1 - f), 76 * u, h * f);
    tx(c, i ? 'R FEED' : 'L FEED', x, y - 10 * u, 14 * u, EC.CYN);
    tx(c, `${Math.round(q)}`, x, y + h + 24 * u, 18 * u, EC.GRN, 'center', 700);
  });
  const flow = Math.max(1, t.fuelFlow), min = (t.fuel / flow) * 60;
  tx(c, `TOTAL ${Math.round(t.fuel)} KG`, W / 2, 360 * u, 20 * u, EC.GRN, 'center', 700);
  tx(c, `FLOW ${Math.round(t.fuelFlow)} KG/H`, W / 2, 390 * u, 16 * u, EC.WHT);
  tx(c, `ENDURANCE ${min > 999 ? '---' : Math.round(min)} MIN`, W / 2, 416 * u, 16 * u, EC.WHT);
  if (t.fuel < t.fuelMax * 0.12) tx(c, 'BINGO', W / 2, 446 * u, 20 * u, EC.AMB, 'center', 800);
}
function sysPage(c: C2, W: number, H: number, u: number, t: Telemetry, sys: AircraftSystems | null) {
  pageTitle(c, W, u, 'SYSTEMS');
  const rows: [string, string, string][] = [
    ['BATT', `${(sys?.batV ?? 0).toFixed(1)} V`, EC.GRN],
    ['MAIN BUS', `${(sys?.dcV ?? 0).toFixed(1)} V`, (sys?.dcV ?? 0) > 18 ? EC.GRN : EC.AMB],
    ['GEN', sys?.ac ? 'ON' : 'OFF', sys?.ac ? EC.GRN : EC.AMB],
    ['HYD A', `${Math.round((sys?.hyd[0] ?? 0) * 3000)} PSI`, (sys?.hyd[0] ?? 0) > 0.5 ? EC.GRN : EC.AMB],
    ['HYD B', `${Math.round((sys?.hyd[1] ?? 0) * 3000)} PSI`, (sys?.hyd[1] ?? 0) > 0.5 ? EC.GRN : EC.AMB],
    ['OAT', `${Math.round(t.oat)} °C`, EC.WHT],
  ];
  rows.forEach(([k, v, col], i) => { const y = 80 * u + i * 30 * u; tx(c, k, W * 0.12, y, 16 * u, EC.CYN, 'left'); tx(c, v, W * 0.6, y, 16 * u, col, 'right', 700); });
  tx(c, 'CAUTIONS', W * 0.12, 280 * u, 16 * u, EC.WHT, 'left', 700);
  const al = (sys?.alerts ?? []).filter((a) => a.level >= 1).slice(0, 6);
  al.forEach((a, i) => tx(c, a.text, W * 0.12, 306 * u + i * 24 * u, 15 * u, a.level >= 3 ? EC.RED : a.level === 2 ? EC.AMB : EC.WHT, 'left'));
  if (!al.length) tx(c, 'NONE', W * 0.12, 306 * u, 15 * u, EC.GRN, 'left');
}
/** Start and take-off checklist: each line turns green once the aircraft is as it says. */
function chkPage(c: C2, W: number, H: number, u: number, t: Telemetry, sys: AircraftSystems | null) {
  pageTitle(c, W, u, 'CHECKLIST');
  const S = (k: string) => sys?.get(k) ?? 0, run = t.engines.length > 0 && t.engines.every((e) => e.running);
  const items: [string, boolean][] = [
    ['BATTERY ON', S('bat') > 0], ['CANOPY CLOSED', S('canopy') === 0], ['JFS START', S('jfs') > 0 || run], ['THROTTLE IDLE', S('throttleOff') === 0],
    ['ENGINE RUNNING', run], ['GENERATOR ON', S('gen') > 0 && !!sys?.ac], ['ANTI-COLL ON', S('lt.beacon') > 0], ['SEAT ARMED', S('seatArm') > 0],
    ['FLAPS T/O', t.flaps >= 1], ['PARK BRAKE OFF', !t.parkingBrake],
  ];
  items.forEach(([k, ok], i) => { const y = 72 * u + i * 30 * u; tx(c, k, W * 0.12, y, 16 * u, ok ? EC.GRN : EC.WHT, 'left'); tx(c, ok ? '✓' : '…', W * 0.86, y, 18 * u, ok ? EC.GRN : EC.AMB, 'right', 700); });
}

/** Up-front control display: the scratchpad, the radio in use and the autopilot. */
export function drawUfc(c: C2, W: number, H: number, scratch: string, com: number, ap: string) {
  c.fillStyle = '#06100a'; c.fillRect(0, 0, W, H);
  const u = H / 96, g = '#7dffa0';
  tx(c, scratch || '_', W * 0.06, 36 * u, 30 * u, g, 'left', 700);
  tx(c, `COM ${com ? com.toFixed(3) : '---.---'}`, W * 0.06, 80 * u, 20 * u, g, 'left');
  tx(c, ap, W * 0.94, 80 * u, 20 * u, g, 'right');
}
