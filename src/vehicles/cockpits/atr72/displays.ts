import { clamp, clamp01 } from '@/core/math';
import type { Telemetry } from '@/core/types';
import type { AircraftSystems } from '@/sim/systems/Systems';
import type { C2 } from '../core/Cockpit';
import { EC, tx } from '../liner/efis';

/**
 * Engine and warning display (EWD) of the twin turboprop and the system pages of its multi-function displays.
 * Torque, propeller and gas generator speeds, turbine temperature, fuel flow and oil come from the simplified
 * systems; crew alerts and memos from their alerting.
 */
export const PWR_MGT = ['TO', 'MCT', 'CLB', 'CRZ'];
const TQ_LIMIT = [100, 95, 90, 80];

function dial(c: C2, x: number, y: number, R: number, v: number, lo: number, hi: number, red: number, o: { bug?: number; amber?: number; ticks: number[]; labels?: number[]; digits: string; col?: string }) {
  const a0 = Math.PI * 0.75, a1 = Math.PI * 2.1, A = (q: number) => a0 + ((clamp(q, lo, hi * 1.05) - lo) / (hi - lo)) * (a1 - a0);
  c.lineWidth = 4; c.strokeStyle = '#fff';
  c.beginPath(); c.arc(x, y, R, a0, A(red)); c.stroke();
  c.strokeStyle = EC.RED; c.beginPath(); c.arc(x, y, R, A(red), A(hi)); c.stroke();
  if (o.amber !== undefined) { c.strokeStyle = EC.AMB; c.beginPath(); c.arc(x, y, R, A(o.amber), A(red)); c.stroke(); }
  c.strokeStyle = '#fff'; c.lineWidth = 3;
  for (const q of o.ticks) { const a = A(q); c.beginPath(); c.moveTo(x + Math.cos(a) * R, y + Math.sin(a) * R); c.lineTo(x + Math.cos(a) * (R - 12), y + Math.sin(a) * (R - 12)); c.stroke(); }
  for (const q of o.labels ?? []) { const a = A(q); tx(c, String(q / (hi > 200 ? 100 : 10)), x + Math.cos(a) * (R - 28), y + Math.sin(a) * (R - 28), 18, '#fff', 'center', 600); }
  if (o.bug !== undefined) { const a = A(o.bug); c.fillStyle = EC.CYN; c.beginPath(); c.moveTo(x + Math.cos(a) * (R + 3), y + Math.sin(a) * (R + 3)); c.lineTo(x + Math.cos(a - 0.09) * (R + 18), y + Math.sin(a - 0.09) * (R + 18)); c.lineTo(x + Math.cos(a + 0.09) * (R + 18), y + Math.sin(a + 0.09) * (R + 18)); c.closePath(); c.fill(); }
  const a = A(v);
  c.strokeStyle = v >= red ? EC.RED : o.col ?? EC.GRN; c.lineWidth = 6; c.lineCap = 'round';
  c.beginPath(); c.moveTo(x, y); c.lineTo(x + Math.cos(a) * (R - 6), y + Math.sin(a) * (R - 6)); c.stroke(); c.lineCap = 'butt';
  c.fillStyle = '#000'; c.strokeStyle = '#8b9196'; c.lineWidth = 2;
  c.beginPath(); c.rect(x + 4, y + R * 0.18, R * 0.9, R * 0.42); c.fill(); c.stroke();
  tx(c, o.digits, x + 4 + R * 0.86, y + R * 0.39, R * 0.3, v >= red ? EC.RED : o.col ?? EC.GRN, 'right', 700);
}

export function drawEwd(c: C2, W: number, H: number, t: Telemetry, sys: AircraftSystems | null, mode: number) {
  c.fillStyle = '#000'; c.fillRect(0, 0, W, H);
  if (!sys) return;
  const E = sys.eng, run = t.engines.map((e) => e.running), n = Math.min(2, run.length), X = (i: number) => (n === 1 ? W * 0.5 : W * (0.27 + i * 0.46)), ux = n === 1 ? W * 0.2 : W / 2;
  // Power management and the automatic propeller feathering system
  tx(c, PWR_MGT[mode] ?? 'TO', W / 2, 30, 30, EC.CYN, 'center', 700);
  tx(c, 'ATPCS', 24, 30, 20, EC.WHT, 'left', 600);
  tx(c, mode === 0 && run.every(Boolean) ? 'ARM' : '', 112, 30, 22, EC.GRN, 'left', 700);
  tx(c, `TAT ${Math.round(t.oat + (t.tas * t.tas) / 2010)}`, W - 20, 22, 18, EC.WHT, 'right', 600);
  tx(c, `SAT ${Math.round(t.oat)}`, W - 20, 44, 18, EC.WHT, 'right', 600);
  // Torque
  const lim = TQ_LIMIT[mode] ?? 100;
  for (let i = 0; i < n; i++) {
    const e = E[i], x = X(i), tq = (e?.tq ?? 0) * 100 * (run[i] || t.engines[i]?.starting ? 1 : 0);
    dial(c, x, 205, 128, tq, 0, 120, 106, { bug: lim, amber: 100, ticks: [0, 20, 40, 60, 80, 100, 120], labels: [0, 40, 80, 120], digits: tq.toFixed(1) });
    tx(c, 'NP', x - 60, 380, 20, EC.WHT, 'left', 600);
    const np = (e?.np ?? 0) * 100;
    tx(c, np.toFixed(1), x + 70, 380, 28, np > 101 ? EC.RED : EC.GRN, 'right', 700);
  }
  tx(c, 'TQ', ux, 190, 22, EC.CYN, 'center', 700); tx(c, '%', ux, 216, 20, EC.CYN);
  tx(c, '%', ux, 380, 20, EC.CYN);
  // Gas generator and turbine temperature
  for (let i = 0; i < n; i++) {
    const e = E[i], x = X(i), itt = e?.egt ?? 0, nh = (e?.n2 ?? 0) * 100;
    dial(c, x, 500, 84, itt, 0, 1000, 800, { amber: 765, ticks: [0, 200, 400, 600, 800, 1000], labels: [200, 600, 1000], digits: String(Math.round(itt)), col: EC.GRN });
    tx(c, 'NH', x - 60, 618, 20, EC.WHT, 'left', 600);
    tx(c, nh.toFixed(1), x + 70, 618, 26, nh > 103 ? EC.RED : EC.GRN, 'right', 700);
    tx(c, 'FF', x - 60, 652, 20, EC.WHT, 'left', 600);
    tx(c, String(Math.round((e?.ff ?? 0) / 10) * 10), x + 70, 652, 26, EC.GRN, 'right', 700);
    if (e?.crank && !run[i]) tx(c, 'START', x, 440, 20, EC.WHT, 'center', 700);
    if (sys.get('cl' + (i + 1)) === 1) tx(c, 'FEATHER', x, 418, 20, EC.WHT, 'center', 700);
  }
  tx(c, 'ITT', ux, 490, 22, EC.CYN, 'center', 700); tx(c, '\u00b0C', ux, 514, 20, EC.CYN);
  tx(c, '%', ux, 618, 20, EC.CYN); tx(c, 'KG/H', ux, 652, 18, EC.CYN);
  // Separation, then the alert messages, memos, flaps
  c.strokeStyle = '#8b9196'; c.lineWidth = 2; c.beginPath(); c.moveTo(16, 680); c.lineTo(W - 16, 680); c.stroke();
  const A = sys.alerts, warn = A.filter((a) => a.level >= 1), memo = A.filter((a) => a.level === 0);
  warn.slice(0, 7).forEach((a, i) => tx(c, a.text, 22, 708 + i * 30, 23, a.level === 3 ? EC.RED : a.level === 2 ? EC.AMB : EC.CYN, 'left', 700));
  const memos = [...memo.map((a) => a.text), ...(sys.get('seatbelt') ? ['SEAT BELTS'] : []), ...(sys.get('nosmoke') ? ['NO SMOKING'] : [])];
  memos.slice(0, 7).forEach((s, i) => tx(c, s, W * 0.56, 708 + i * 30, 21, EC.GRN, 'left', 700));
  // Flaps: real position against the 0, 15 and 30 marks
  const fx = W - 54, fy = 720, fh = 160, steps = Math.max(1, t.flapSteps), f = clamp01(t.flaps / steps);
  tx(c, 'FLAPS', fx, 700, 18, EC.WHT, 'center', 600);
  c.strokeStyle = '#fff'; c.lineWidth = 2; c.strokeRect(fx - 8, fy, 16, fh);
  ['0', '15', '30'].forEach((s, i) => tx(c, s, fx - 16, fy + (i / 2) * fh, 16, EC.WHT, 'right', 600));
  c.fillStyle = EC.GRN; c.fillRect(fx - 6, fy + f * fh - 4, 12, 8);
  tx(c, String(Math.round(f * 30)), fx, fy + fh + 22, 20, EC.GRN, 'center', 700);
}

/** Integrated standby instrument: attitude, airspeed, altitude and its own altimeter setting. */
export function drawIesi(c: C2, W: number, H: number, t: Telemetry, hpa: number) {
  const u = W / 340, cx = W / 2, cy = H * 0.52, R = 120 * u, ppd = R / 25;
  c.fillStyle = '#000'; c.fillRect(0, 0, W, H);
  c.save(); c.beginPath(); c.rect(cx - R * 0.85, cy - R, R * 1.7, R * 2); c.clip();
  c.translate(cx, cy); c.rotate(-t.roll);
  const y0 = t.pitch * (180 / Math.PI) * ppd;
  c.fillStyle = '#2878d0'; c.fillRect(-400 * u, y0 - 400 * u, 800 * u, 400 * u);
  c.fillStyle = '#87552c'; c.fillRect(-400 * u, y0, 800 * u, 400 * u);
  c.fillStyle = '#fff'; c.fillRect(-400 * u, y0 - u, 800 * u, 2 * u);
  for (let d = -20; d <= 20; d += 5) { if (!d) continue; const y = y0 - d * ppd, w = d % 10 ? 14 : 28; c.fillRect(-w * u, y - u, w * 2 * u, 2 * u); if (!(d % 10)) tx(c, String(Math.abs(d)), (w + 14) * u, y, 13 * u, '#fff', 'center', 600); }
  c.restore();
  // Aircraft symbol and bank pointer
  c.fillStyle = EC.YEL; c.fillRect(cx - 60 * u, cy - 3 * u, 40 * u, 6 * u); c.fillRect(cx + 20 * u, cy - 3 * u, 40 * u, 6 * u); c.fillRect(cx - 4 * u, cy - 4 * u, 8 * u, 8 * u);
  c.strokeStyle = '#fff'; c.lineWidth = 2 * u; c.beginPath(); c.arc(cx, cy, R * 0.9, -Math.PI * 0.75, -Math.PI * 0.25); c.stroke();
  // Speed on the left, altitude on the right, in boxes
  const box = (x: number, w: number, s: string) => { c.fillStyle = '#000'; c.fillRect(x, cy - 18 * u, w, 36 * u); c.strokeStyle = '#fff'; c.strokeRect(x, cy - 18 * u, w, 36 * u); tx(c, s, x + w / 2, cy, 24 * u, '#fff', 'center', 700); };
  box(4 * u, 62 * u, String(Math.round(t.ias * 1.943844)));
  const alt = t.altitude * 3.28084 + (hpa - 1013.25) * 27.3;
  box(W - 84 * u, 80 * u, String(Math.round(alt / 10) * 10));
  tx(c, `${Math.round(hpa)} HPA`, W - 44 * u, H - 16 * u, 15 * u, EC.CYN, 'center', 600);
  tx(c, 'KT', 35 * u, cy + 32 * u, 13 * u, '#fff');
  // Heading strip at the bottom
  const hd = (t.heading * 180) / Math.PI;
  tx(c, String(Math.round((hd + 360) % 360) || 360).padStart(3, '0'), cx, H - 16 * u, 18 * u, '#fff', 'center', 700);
}

/** Digital clock: UTC on top, the chronometer underneath when running. */
export function drawClock(c: C2, W: number, H: number, utcH: number, chrS: number) {
  c.fillStyle = '#050605'; c.fillRect(0, 0, W, H);
  const hh = Math.floor(utcH) % 24, mm = Math.floor((utcH % 1) * 60), ss = Math.floor((utcH * 3600) % 60);
  tx(c, `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`, W / 2, H * 0.32, H * 0.36, '#ff5a2a', 'center', 700);
  tx(c, chrS >= 0 ? `CHR ${String(Math.floor(chrS / 60)).padStart(2, '0')}:${String(Math.floor(chrS % 60)).padStart(2, '0')}` : 'UTC', W / 2, H * 0.76, H * 0.26, '#ff5a2a', 'center', 700);
}

/** Radio management display: COM and NAV frequencies, active and standby; the field being tuned is boxed. */
export function drawRms(c: C2, W: number, H: number, com: [number, number], nav: [number, number], sel: number) {
  c.fillStyle = '#000'; c.fillRect(0, 0, W, H);
  const row = (y: number, name: string, f: [number, number], on: boolean, dec: number) => {
    tx(c, name, 12, y, H * 0.2, EC.WHT, 'left', 700);
    tx(c, f[0].toFixed(dec), W * 0.45, y, H * 0.28, EC.GRN, 'center', 700);
    tx(c, f[1].toFixed(dec), W * 0.8, y, H * 0.28, EC.CYN, 'center', 700);
    if (on) { c.strokeStyle = EC.CYN; c.lineWidth = 3; c.strokeRect(W * 0.64, y - H * 0.19, W * 0.32, H * 0.38); }
  };
  row(H * 0.28, 'COM', com, sel === 0, 3);
  row(H * 0.74, 'NAV', nav, sel === 1, 2);
  c.fillStyle = '#5a6066'; c.fillRect(0, H * 0.5 - 1, W, 2);
}

/** System pages of the multi-function display. */
export const MFD_PAGES = ['ND', 'ENG', 'HYD', 'ELEC', 'FUEL', 'STS'];

export function drawSysPage(c: C2, W: number, H: number, page: string, t: Telemetry, sys: AircraftSystems | null) {
  c.fillStyle = '#000'; c.fillRect(0, 0, W, H);
  if (!sys) return;
  tx(c, page, W / 2, 30, 28, EC.WHT, 'center', 700);
  c.strokeStyle = EC.WHT; c.lineWidth = 2; c.beginPath(); c.moveTo(W / 2 - 50, 50); c.lineTo(W / 2 + 50, 50); c.stroke();
  const run = t.engines.map((e) => e.running), one = run.length === 1, r2 = one ? run[0] : run[1], line = (pts: [number, number][], on: boolean, w = 5) => { c.strokeStyle = on ? EC.GRN : EC.AMB; c.lineWidth = w; c.beginPath(); pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.stroke(); };
  const box = (x: number, y: number, w: number, h: number, s: string, on: boolean, sub?: string) => { c.strokeStyle = on ? EC.GRN : EC.AMB; c.lineWidth = 3; c.strokeRect(x - w / 2, y - h / 2, w, h); tx(c, s, x, y - (sub ? 9 : 0), 20, on ? EC.GRN : EC.AMB, 'center', 700); if (sub) tx(c, sub, x, y + 13, 17, EC.GRN, 'center', 600); };
  switch (page) {
    case 'ENG': {
      for (let i = 0; i < (one ? 1 : 2); i++) {
        const e = sys.eng[i], x = one ? W / 2 : W * (0.3 + i * 0.4);
        tx(c, `ENG ${i + 1}`, x, 100, 24, EC.WHT, 'center', 700);
        const rows: [string, string, boolean][] = [['OIL PRESS', `${Math.round((e?.oilP ?? 0) * 75)} PSI`, (e?.oilP ?? 0) > 0.4 || !run[i]], ['OIL TEMP', `${Math.round(e?.oilT ?? 0)} \u00b0C`, true], ['NL', `${((e?.n1 ?? 0) * 100).toFixed(1)} %`, true], ['NH', `${((e?.n2 ?? 0) * 100).toFixed(1)} %`, true], ['VIB', `${run[i] ? (0.3 + (e?.tq ?? 0) * 0.4).toFixed(1) : '0.0'}`, true], ['FU', `${Math.round(((t.fuelMax - t.fuel) / 2) / 10) * 10} KG`, true]];
        rows.forEach(([a, b, ok], j) => { tx(c, a, x - 120, 160 + j * 62, 19, EC.WHT, 'left', 600); tx(c, b, x + 120, 160 + j * 62, 24, ok ? EC.GRN : EC.AMB, 'right', 700); });
      }
      tx(c, `GW ${Math.round(t.mass / 10) * 10} KG`, W / 2, H - 70, 22, EC.GRN, 'center', 700);
      break;
    }
    case 'HYD': {
      const names = ['BLUE', 'GREEN'], acw = run.some(Boolean);
      for (let i = 0; i < 2; i++) {
        const x = W * (0.3 + i * 0.4), p = sys.hyd[i], ok = p > 0.5;
        tx(c, names[i], x, 100, 26, i ? EC.GRN : EC.CYN, 'center', 700);
        tx(c, `${Math.round(p * 3000)}`, x, 150, 30, ok ? EC.GRN : EC.AMB, 'center', 700); tx(c, 'PSI', x + 70, 152, 17, EC.CYN, 'left');
        line([[x, 175], [x, 420]], ok);
        box(x, 460, 110, 56, 'MAIN', (i ? sys.get('hydGreen') : sys.get('hydBlue')) > 0 && acw, 'PUMP');
        if (i === 1) box(x + 120, 460, 90, 56, 'AUX', sys.get('hydAux') > 0 && sys.dcV > 22, 'PUMP');
        c.strokeStyle = EC.WHT; c.lineWidth = 3; c.strokeRect(x - 40, 560, 80, 140); c.fillStyle = EC.GRN; c.fillRect(x - 36, 600, 72, 96);
        tx(c, 'RSVR', x, 724, 18, EC.WHT);
      }
      tx(c, 'X FEED', W / 2, 300, 19, EC.WHT); line([[W * 0.3, 330], [W * 0.7, 330]], sys.get('hydXfeed') > 0, 4);
      break;
    }
    case 'ELEC': {
      const ext = sys.ext, g1 = sys.get('dcgen1') > 0 && run[0], g2 = sys.get('dcgen2') > 0 && r2, bat = sys.get('bat') > 0;
      box(W * 0.2, 150, 120, 60, 'DC GEN 1', g1, g1 ? '28V 150A' : '');
      box(W * 0.8, 150, 120, 60, 'DC GEN 2', g2, g2 ? '28V 150A' : '');
      box(W * 0.5, 150, 110, 60, 'EXT PWR', ext, ext ? '28V' : '');
      box(W * 0.2, 330, 140, 50, 'DC BUS 1', sys.dcV > 18);
      box(W * 0.8, 330, 140, 50, 'DC BUS 2', sys.dcV > 18);
      box(W * 0.5, 450, 140, 50, 'DC ESS BUS', sys.dcV > 18 || bat);
      box(W * 0.5, 600, 120, 60, 'BAT', bat, `${sys.batV.toFixed(1)}V`);
      line([[W * 0.2, 180], [W * 0.2, 305]], g1); line([[W * 0.8, 180], [W * 0.8, 305]], g2); line([[W * 0.5, 180], [W * 0.5, 230], [W * 0.2, 230]], ext); line([[W * 0.5, 230], [W * 0.8, 230]], ext);
      line([[W * 0.2, 355], [W * 0.2, 450], [W * 0.43, 450]], sys.dcV > 18, 4); line([[W * 0.5, 475], [W * 0.5, 570]], bat, 4);
      box(W * 0.2, 760, 130, 56, 'ACW GEN 1', sys.get('acwgen1') > 0 && run[0], run[0] ? '115V' : '');
      box(W * 0.8, 760, 130, 56, 'ACW GEN 2', sys.get('acwgen2') > 0 && r2, r2 ? '115V' : '');
      break;
    }
    case 'FUEL': {
      for (let i = 0; i < 2; i++) {
        const x = W * (0.25 + i * 0.5), q = sys.tank[i], pump = sys.get('pump' + (i + 1)) > 0;
        c.strokeStyle = EC.WHT; c.lineWidth = 3; c.strokeRect(x - 110, 110, 220, 160);
        tx(c, `${Math.round(q / 10) * 10}`, x, 170, 36, q > 150 ? EC.GRN : EC.AMB, 'center', 700); tx(c, 'KG', x, 214, 19, EC.CYN);
        box(x, 330, 110, 50, 'PUMP', pump);
        line([[x, 355], [x, 480]], pump || sys.get('xfeed') > 0);
        if (one) line([[x, 480], [W / 2, 480], [W / 2, 500]], pump);
        if (one ? !i : true) box(one ? W / 2 : x, 520, 130, 60, one ? 'ENGINE' : `ENG ${i + 1}`, run[i], `${Math.round((sys.eng[i]?.ff ?? 0) / 10) * 10} KG/H`);
      }
      tx(c, 'X FEED', W / 2, 400, 19, EC.WHT); line([[W * 0.25, 430], [W * 0.75, 430]], sys.get('xfeed') > 0, 4);
      tx(c, `FOB ${Math.round(t.fuel / 10) * 10} KG`, W / 2, 680, 26, EC.GRN, 'center', 700);
      tx(c, `FU ${Math.round((t.fuelMax - t.fuel) / 10) * 10} KG`, W / 2, 720, 22, EC.GRN, 'center', 600);
      break;
    }
    default: {
      tx(c, 'STATUS', 30, 90, 22, EC.WHT, 'left', 700);
      const A = sys.alerts;
      if (!A.length) tx(c, 'NORMAL', 30, 130, 24, EC.GRN, 'left', 700);
      A.slice(0, 18).forEach((a, i) => tx(c, a.text, 30, 130 + i * 34, 22, a.level === 3 ? EC.RED : a.level === 2 ? EC.AMB : a.level === 1 ? EC.CYN : EC.GRN, 'left', 700));
    }
  }
}
