import { clamp, clamp01 } from '@/core/math';
import type { Telemetry } from '@/core/types';
import type { AircraftSystems } from '@/sim/systems/Systems';
import type { C2 } from '../core/Cockpit';
import { EC, tx } from '../liner/efis';

/**
 * Engine displays of the twin jet, in the manner of the common display system of its family: N1 and EGT dials on the
 * upper centre display, secondary engine data or the hydraulic page on the lower one; analog flap position gauge.
 */
function arcDial(c: C2, x: number, y: number, R: number, v: number, max: number, red: number, o: { amber?: number; cmd?: number; ref?: number; digits: string; lit: boolean }) {
  const a0 = Math.PI * 0.95, a1 = Math.PI * 2.2, A = (q: number) => a0 + clamp(q / max, 0, 1.06) * (a1 - a0);
  // Filled sector up to the value, then the scale
  if (o.lit && v > 0.5) { c.fillStyle = '#3e4246'; c.beginPath(); c.moveTo(x, y); c.arc(x, y, R, a0, A(v)); c.closePath(); c.fill(); }
  c.strokeStyle = '#fff'; c.lineWidth = 3;
  c.beginPath(); c.arc(x, y, R, a0, A(o.amber ?? red)); c.stroke();
  if (o.amber !== undefined) { c.strokeStyle = EC.AMB; c.beginPath(); c.arc(x, y, R, A(o.amber), A(red)); c.stroke(); }
  c.strokeStyle = EC.RED; c.lineWidth = 5; const ar = A(red); c.beginPath(); c.moveTo(x + Math.cos(ar) * (R - 2), y + Math.sin(ar) * (R - 2)); c.lineTo(x + Math.cos(ar) * (R + 12), y + Math.sin(ar) * (R + 12)); c.stroke();
  c.strokeStyle = '#fff'; c.lineWidth = 2;
  for (let i = 0; i <= 10; i += 2) { const a = A((i / 10) * max); c.beginPath(); c.moveTo(x + Math.cos(a) * R, y + Math.sin(a) * R); c.lineTo(x + Math.cos(a) * (R - 9), y + Math.sin(a) * (R - 9)); c.stroke(); }
  if (o.ref !== undefined) { const a = A(o.ref); c.strokeStyle = EC.GRN; c.lineWidth = 3; c.beginPath(); c.moveTo(x + Math.cos(a) * (R + 2), y + Math.sin(a) * (R + 2)); c.lineTo(x + Math.cos(a) * (R + 14), y + Math.sin(a) * (R + 14)); c.stroke(); }
  if (o.cmd !== undefined) { const a = A(o.cmd); c.fillStyle = '#fff'; c.beginPath(); c.arc(x + Math.cos(a) * (R + 8), y + Math.sin(a) * (R + 8), 4, 0, 7); c.fill(); }
  if (o.lit) { const a = A(v); c.strokeStyle = v >= red ? EC.RED : '#fff'; c.lineWidth = 4; c.beginPath(); c.moveTo(x, y); c.lineTo(x + Math.cos(a) * (R - 4), y + Math.sin(a) * (R - 4)); c.stroke(); }
  c.strokeStyle = '#fff'; c.lineWidth = 2; c.strokeRect(x + 2, y - R * 0.62, R * 1.02, R * 0.44);
  tx(c, o.lit ? o.digits : '', x + 2 + R * 0.98, y - R * 0.4, R * 0.36, v >= red ? EC.RED : '#fff', 'right', 700);
}

/** Upper centre display: N1, EGT, fuel, TAT and the engine alerts. */
export function drawUpperEng(c: C2, W: number, H: number, t: Telemetry, sys: AircraftSystems | null, n1Ref: string) {
  c.fillStyle = '#000'; c.fillRect(0, 0, W, H);
  if (!sys) return;
  const E = sys.eng, run = t.engines.map((e) => e.running || e.starting);
  tx(c, `TAT ${Math.round(t.oat + (t.tas * t.tas) / 2010) >= 0 ? '+' : ''}${Math.round(t.oat + (t.tas * t.tas) / 2010)}c`, 16, 22, 20, '#fff', 'left', 600);
  tx(c, n1Ref, W / 2, 22, 22, EC.GRN, 'center', 700);
  tx(c, t.ap.at ? 'A/T' : '', W - 16, 22, 20, EC.GRN, 'right', 700);
  const ref = n1Ref === 'TO' ? 96 : n1Ref === 'CLB' ? 92 : n1Ref === 'CRZ' ? 85 : 89;
  // Two dials either side of the captions, or two pairs of smaller ones
  const n = E.length, k = n > 2 ? 0.62 : 1, X = (i: number) => (n > 2 ? W * [0.1, 0.265, 0.505, 0.67][i] : W * (0.24 + i * 0.33)), mid = n > 2 ? W * 0.385 : W * 0.405;
  for (let i = 0; i < n; i++) {
    const x = X(i), n1 = (E[i]?.n1 ?? 0) * 100, egt = E[i]?.egt ?? 0;
    arcDial(c, x, 150, 84 * k, n1, 110, 104, { cmd: t.throttle * 100, ref, digits: n1.toFixed(1), lit: run[i] || n1 > 1 });
    arcDial(c, x, 340, 70 * k, egt, 1000, 950, { amber: 925, digits: String(Math.round(egt)), lit: run[i] || egt > 40 });
    if (E[i]?.crank && !t.engines[i]?.running) tx(c, n > 2 ? 'START' : 'START VALVE', x, 248, 16, EC.AMB, 'center', 700);
  }
  tx(c, 'N1', mid, 150, 22, EC.CYN, 'center', 700);
  tx(c, 'EGT', mid, 340, 22, EC.CYN, 'center', 700);
  // Fuel: tank 1, centre, tank 2
  const fx = W * 0.86, q = sys.tank, ctr = Math.max(0, t.fuel - q[0] - q[1]);
  tx(c, 'FUEL', fx, 90, 20, EC.CYN, 'center', 700);
  [['1', q[0]], ['CTR', ctr], ['2', q[1]]].forEach(([n, v], j) => {
    const y = 140 + j * 70;
    c.strokeStyle = '#fff'; c.lineWidth = 2; c.strokeRect(fx - 50, y - 18, 100, 36);
    tx(c, String(Math.round((v as number) / 10) * 10), fx + 44, y, 24, (v as number) < 450 && n !== 'CTR' ? EC.AMB : '#fff', 'right', 700);
    tx(c, n as string, fx - 64, y, 16, EC.CYN, 'right', 600);
  });
  tx(c, 'KGS X 1', fx, 360, 15, EC.CYN, 'center', 600);
  // Engine alerts in amber under the dials
  const A = sys.alerts.filter((a) => a.level >= 2).slice(0, 4);
  A.forEach((a, j) => tx(c, a.text, 18, H - 100 + j * 24, 18, a.level === 3 ? EC.RED : EC.AMB, 'left', 700));
}

/** Lower centre display: secondary engine data, or the hydraulic system page. */
export function drawLowerEng(c: C2, W: number, H: number, t: Telemetry, sys: AircraftSystems | null, page: 'ENG' | 'SYS') {
  c.fillStyle = '#000'; c.fillRect(0, 0, W, H);
  if (!sys) return;
  if (page === 'SYS') {
    tx(c, 'HYDRAULIC', W / 2, 30, 22, EC.CYN, 'center', 700);
    ['A', 'B'].forEach((n, i) => {
      const x = W * (0.3 + i * 0.4), p = sys.hyd[i] ?? 0;
      tx(c, n, x, 80, 28, '#fff', 'center', 700);
      tx(c, 'PRESS', x - 90, 140, 18, EC.CYN, 'left', 600); tx(c, String(Math.round(p * 3000)), x + 90, 140, 26, p < 0.5 ? EC.AMB : '#fff', 'right', 700);
      tx(c, 'QTY', x - 90, 190, 18, EC.CYN, 'left', 600); tx(c, '96', x + 90, 190, 26, '#fff', 'right', 700);
    });
    tx(c, 'STBY', W / 2, 260, 20, '#fff', 'center', 700);
    tx(c, String(Math.round((sys.hyd[2] ?? 0) * 3000)), W / 2, 300, 24, '#fff', 'center', 700);
    tx(c, `FLAPS ${Math.round(clamp01(t.flaps / Math.max(1, t.flapSteps)) * 40)}`, W / 2, H - 60, 22, EC.GRN, 'center', 700);
    return;
  }
  const rows: [string, (i: number) => string, (i: number) => boolean][] = [
    ['N2', (i) => ((sys.eng[i]?.n2 ?? 0) * 100).toFixed(1), () => true],
    ['FF', (i) => ((sys.eng[i]?.ff ?? 0) / 1000).toFixed(2), () => true],
    ['OIL PRESS', (i) => String(Math.round((sys.eng[i]?.oilP ?? 0) * 60)), (i) => (sys.eng[i]?.oilP ?? 1) > 0.35 || !t.engines[i]?.running],
    ['OIL TEMP', (i) => String(Math.round(sys.eng[i]?.oilT ?? 0)), () => true],
    ['OIL QTY', () => '82', () => true],
    ['VIB', (i) => (t.engines[i]?.running ? 0.4 + (sys.eng[i]?.n1 ?? 0) * 0.5 : 0).toFixed(1), () => true],
  ];
  rows.forEach(([name, val, ok], j) => {
    const y = 50 + j * ((H - 80) / rows.length);
    tx(c, name, W / 2, y, 19, EC.CYN, 'center', 700);
    for (let i = 0; i < sys.eng.length; i++) { const four = sys.eng.length > 2, x = four ? W * [0.095, 0.255, 0.745, 0.905][i] : W * (0.2 + i * 0.6), hw = four ? 46 : 62; c.strokeStyle = '#fff'; c.lineWidth = 2; c.strokeRect(x - hw, y - 17, hw * 2, 34); tx(c, val(i), x + hw - 8, y, 24, ok(i) ? '#fff' : EC.AMB, 'right', 700); }
  });
}

/** Analog flap position gauge: two needles (left and right flaps) on one dial. */
export function drawFlapGauge(c: C2, W: number, H: number, t: Telemetry) {
  const x = W / 2, y = H / 2, R = W * 0.42;
  c.fillStyle = '#0c0d0e'; c.fillRect(0, 0, W, H);
  c.fillStyle = '#16181a'; c.beginPath(); c.arc(x, y, R * 1.08, 0, 7); c.fill();
  const marks = [0, 1, 2, 5, 10, 15, 25, 30, 40], A = (deg: number) => -Math.PI / 2 + (marks.findIndex((m) => m >= deg) / (marks.length - 1)) * Math.PI * 1.6;
  c.strokeStyle = '#eee'; c.lineWidth = 3;
  marks.forEach((m) => { const a = A(m); c.beginPath(); c.moveTo(x + Math.cos(a) * R, y + Math.sin(a) * R); c.lineTo(x + Math.cos(a) * R * 0.84, y + Math.sin(a) * R * 0.84); c.stroke(); tx(c, m ? String(m) : 'UP', x + Math.cos(a) * R * 0.66, y + Math.sin(a) * R * 0.66, R * 0.17, '#eee', 'center', 700); });
  tx(c, 'FLAPS', x, y + R * 0.42, R * 0.15, '#eee', 'center', 700);
  // The game's flap steps against the detents 0, 1, 5, 15, 30, 40
  const det = [0, 1, 5, 15, 30, 40], f = clamp(t.flaps, 0, det.length - 1), i = Math.floor(f), deg = det[i] + (det[Math.min(det.length - 1, i + 1)] - det[i]) * (f - i);
  const a = (() => { const k = marks.findIndex((m) => m >= deg); if (k <= 0) return A(0); const lo = marks[k - 1], hi = marks[k], aLo = -Math.PI / 2 + ((k - 1) / (marks.length - 1)) * Math.PI * 1.6, aHi = -Math.PI / 2 + (k / (marks.length - 1)) * Math.PI * 1.6; return aLo + ((deg - lo) / (hi - lo)) * (aHi - aLo); })();
  for (const [col, off] of [['#f2f2f2', 0.015], ['#f2f2f2', -0.015]] as const) { c.strokeStyle = col; c.lineWidth = 5; c.beginPath(); c.moveTo(x, y); c.lineTo(x + Math.cos(a + off) * R * 0.8, y + Math.sin(a + off) * R * 0.8); c.stroke(); }
  c.fillStyle = '#444'; c.beginPath(); c.arc(x, y, R * 0.08, 0, 7); c.fill();
}

/** VHF radio panel: active and standby frequencies, transfer. */
export function drawVhf(c: C2, W: number, H: number, act: number, sby: number, dec = 3) {
  c.fillStyle = '#050505'; c.fillRect(0, 0, W, H);
  tx(c, act.toFixed(dec), W * 0.27, H / 2, H * 0.6, '#ffb03a', 'center', 700);
  tx(c, sby.toFixed(dec), W * 0.75, H / 2, H * 0.6, '#ffb03a', 'center', 700);
}

/** Round analog gauge: one or two needles over a scale (duct pressure, brake pressure, APU temperature). */
export function drawGauge(c: C2, W: number, H: number, label: string, max: number, marks: number[], needles: { v: number; tag?: string }[], red?: number) {
  const x = W / 2, y = H * 0.54, R = Math.min(W, H) * 0.42, a0 = Math.PI * 0.75, a1 = Math.PI * 2.25, A = (v: number) => a0 + clamp01(v / max) * (a1 - a0);
  c.fillStyle = '#0c0d0e'; c.fillRect(0, 0, W, H);
  c.fillStyle = '#151719'; c.beginPath(); c.arc(x, y, R * 1.1, 0, 7); c.fill();
  c.strokeStyle = '#eee'; c.lineWidth = Math.max(2, R * 0.03);
  for (const m of marks) { const a = A(m); c.beginPath(); c.moveTo(x + Math.cos(a) * R, y + Math.sin(a) * R); c.lineTo(x + Math.cos(a) * R * 0.82, y + Math.sin(a) * R * 0.82); c.stroke(); tx(c, String(m), x + Math.cos(a) * R * 0.62, y + Math.sin(a) * R * 0.62, R * 0.2, '#eee', 'center', 700); }
  if (red !== undefined) { c.strokeStyle = EC.RED; c.lineWidth = R * 0.08; c.beginPath(); c.arc(x, y, R * 0.94, A(red), A(max)); c.stroke(); }
  tx(c, label, x, y + R * 0.5, R * 0.17, '#eee', 'center', 700);
  for (const n of needles) {
    const a = A(n.v);
    c.strokeStyle = '#f4f4f4'; c.lineWidth = R * 0.07; c.lineCap = 'round';
    c.beginPath(); c.moveTo(x, y); c.lineTo(x + Math.cos(a) * R * 0.86, y + Math.sin(a) * R * 0.86); c.stroke();
    if (n.tag) tx(c, n.tag, x + Math.cos(a) * R * 0.5, y + Math.sin(a) * R * 0.5 - R * 0.12, R * 0.16, '#111', 'center', 800);
  }
  c.fillStyle = '#444'; c.beginPath(); c.arc(x, y, R * 0.1, 0, 7); c.fill();
}

/** Digital window of the mode control panel. */
export function drawWindow(c: C2, W: number, H: number, s: string) {
  c.fillStyle = '#0b0c0b'; c.fillRect(0, 0, W, H);
  tx(c, s, W / 2, H * 0.56, H * 0.78, '#f2eee2', 'center', 600);
}

/** Electrical meters of the overhead panel: DC volts and amps, AC volts and frequency. */
export function drawElecMeter(c: C2, W: number, H: number, dcV: number, ac: boolean) {
  c.fillStyle = '#050605'; c.fillRect(0, 0, W, H);
  const col = '#ffb03a', f = H * 0.36;
  tx(c, `DC ${dcV.toFixed(0)} V`, W * 0.27, H * 0.32, f, col, 'center', 700);
  tx(c, ac ? '115 V' : '0 V', W * 0.75, H * 0.32, f, col, 'center', 700);
  tx(c, dcV > 25 ? '+18 A' : dcV > 1 ? '-24 A' : '0 A', W * 0.27, H * 0.74, f, col, 'center', 700);
  tx(c, ac ? '400 HZ' : '0 HZ', W * 0.75, H * 0.74, f, col, 'center', 700);
}
