import { clamp, clamp01 } from '@/core/math';
import type { Telemetry } from '@/core/types';
import { live } from '@/game/state';
import type { AircraftSystems } from '@/sim/systems/Systems';
import type { C2 } from '../core/Cockpit';
import { EC, KT, tx } from '../liner/efis';

/**
 * Electronic centralised monitoring of the twin jets with side sticks: engine and warning display (upper) and system
 * display (lower), in the manner of their family: green values, white legends, cyan units, amber cautions, red warnings.
 */
export const SD_PAGES = ['ENG', 'BLEED', 'ELEC', 'HYD', 'FUEL', 'APU', 'WHEEL', 'STS'] as const;
export type SdPage = (typeof SD_PAGES)[number];
const G = EC.GRN, W = '#ffffff', C = EC.CYN, A = EC.AMB, R = EC.RED;

function dial(c: C2, x: number, y: number, r: number, v: number, max: number, amber: number, red: number, digits: string, lit: boolean) {
  const a0 = Math.PI * 0.82, a1 = Math.PI * 2.05, ang = (q: number) => a0 + clamp(q / max, 0, 1.05) * (a1 - a0);
  c.lineWidth = 3; c.strokeStyle = W; c.beginPath(); c.arc(x, y, r, a0, ang(amber)); c.stroke();
  c.strokeStyle = A; c.beginPath(); c.arc(x, y, r, ang(amber), ang(red)); c.stroke();
  c.strokeStyle = R; c.lineWidth = 6; c.beginPath(); c.arc(x, y, r, ang(red), a1); c.stroke();
  c.lineWidth = 2; c.strokeStyle = W;
  for (let i = 0; i <= 5; i++) { const a = ang((i / 5) * max); c.beginPath(); c.moveTo(x + Math.cos(a) * r, y + Math.sin(a) * r); c.lineTo(x + Math.cos(a) * (r - 8), y + Math.sin(a) * (r - 8)); c.stroke(); }
  if (!lit) { tx(c, 'XX', x + r * 0.3, y + r * 0.35, r * 0.34, A, 'center', 700); return; }
  const a = ang(v);
  c.strokeStyle = v >= red ? R : v >= amber ? A : G; c.lineWidth = 4; c.beginPath(); c.moveTo(x, y); c.lineTo(x + Math.cos(a) * (r + 4), y + Math.sin(a) * (r + 4)); c.stroke();
  c.strokeStyle = '#7d7d7d'; c.lineWidth = 2; c.strokeRect(x + 4, y + r * 0.08, r * 0.95, r * 0.42);
  tx(c, digits, x + r * 0.92, y + r * 0.31, r * 0.36, v >= red ? R : G, 'right', 700);
}

/** Upper display: N1, EGT, N2, fuel flow, fuel on board, slats and flaps, warnings and memos. */
export function drawEwd(c: C2, w: number, h: number, t: Telemetry, sys: AircraftSystems | null, shown: AircraftSystems['alerts'] = sys?.alerts ?? []) {
  c.fillStyle = '#000'; c.fillRect(0, 0, w, h);
  if (!sys) return;
  const E = sys.eng;
  for (let i = 0; i < 2; i++) {
    const x = w * (0.17 + i * 0.36), n1 = (E[i]?.n1 ?? 0) * 100, egt = E[i]?.egt ?? 0, run = !!t.engines[i]?.running || !!t.engines[i]?.starting || n1 > 2;
    dial(c, x, 105, 70, n1, 110, 100, 104, n1.toFixed(1), true);
    dial(c, x, 255, 52, egt, 1000, 850, 950, String(Math.round(egt)), run || egt > 50);
    tx(c, ((E[i]?.n2 ?? 0) * 100).toFixed(1), x + 15, 345, 26, G, 'right', 700);
    tx(c, String(Math.round((E[i]?.ff ?? 0) / 10) * 10), x + 15, 385, 26, G, 'right', 700);
    if (E[i]?.crank && !t.engines[i]?.running) tx(c, 'AVAIL', x, 30, 18, G, 'center', 700);
  }
  tx(c, 'N1', w * 0.35, 105, 22, W, 'center', 700); tx(c, '%', w * 0.35, 128, 18, C, 'center', 600);
  tx(c, 'EGT', w * 0.35, 255, 22, W, 'center', 700); tx(c, '°C', w * 0.35, 278, 18, C, 'center', 600);
  tx(c, 'N2', w * 0.35, 345, 22, W, 'center', 700); tx(c, '%', w * 0.35, 365, 16, C, 'center', 600);
  tx(c, 'FF', w * 0.35, 385, 22, W, 'center', 700); tx(c, 'KG/H', w * 0.35, 405, 16, C, 'center', 600);
  // Thrust limit, fuel on board, slats and flaps
  const lim = t.onGround ? 'TOGA' : t.verticalSpeed > 2 ? 'CLB' : 'MCT';
  tx(c, lim, w * 0.82, 40, 24, C, 'center', 700); tx(c, (t.onGround ? 95.6 : 89.2).toFixed(1) + '%', w * 0.82, 70, 24, G, 'center', 700);
  tx(c, 'FOB :', w * 0.72, 140, 22, W, 'left', 600); tx(c, `${Math.round(t.fuel / 10) * 10} KG`, w * 0.98, 140, 22, G, 'right', 700);
  const f = clamp01(t.flaps / Math.max(1, t.flapSteps)), lbl = ['0', '1', '2', '3', 'FULL'][Math.round(f * 4)] ?? '';
  tx(c, 'S', w * 0.67, 215, 20, W, 'center', 700); tx(c, 'F', w * 0.97, 215, 20, W, 'center', 700);
  c.strokeStyle = W; c.lineWidth = 3;
  c.beginPath(); c.moveTo(w * 0.7, 200); c.lineTo(w * 0.7 - f * 40, 200 + f * 18); c.stroke();
  c.beginPath(); c.moveTo(w * 0.8, 200); c.lineTo(w * 0.8 + f * 70, 200 + f * 26); c.stroke();
  if (f > 0.01) tx(c, lbl, w * 0.82, 255, 26, G, 'center', 700);
  // Warnings on the left, memos on the right
  c.strokeStyle = W; c.lineWidth = 2; c.beginPath(); c.moveTo(10, 430); c.lineTo(w - 10, 430); c.moveTo(w * 0.6, 440); c.lineTo(w * 0.6, h - 10); c.stroke();
  const warn = shown.filter((a) => a.level >= 2).slice(0, 7), memo = shown.filter((a) => a.level < 2).slice(0, 7);
  warn.forEach((a, j) => tx(c, a.text, 18, 462 + j * 26, 21, a.level === 3 ? R : A, 'left', 700));
  memo.forEach((a, j) => tx(c, a.text, w * 0.62, 462 + j * 26, 19, a.level === 1 ? A : G, 'left', 700));
}

/** Lower display: the system page chosen on the ECAM control panel, and the permanent data line. */
export function drawSd(c: C2, w: number, h: number, page: SdPage, t: Telemetry, sys: AircraftSystems | null) {
  c.fillStyle = '#000'; c.fillRect(0, 0, w, h);
  if (!sys) return;
  tx(c, page === 'STS' ? 'STATUS' : page, 24, 28, 26, W, 'left', 700);
  c.strokeStyle = W; c.lineWidth = 2; c.beginPath(); c.moveTo(24, 44); c.lineTo(24 + (page.length + 1) * 16, 44); c.stroke();
  const s = (id: string) => sys.get(id), run = (i: number) => !!t.engines[i]?.running, on = (b: boolean) => (b ? G : A);
  const box = (x: number, y: number, label: string, val: string, col: string) => { tx(c, label, x, y - 26, 20, W, 'center', 700); c.strokeStyle = '#8a8a8a'; c.lineWidth = 2; c.strokeRect(x - 52, y - 14, 104, 30); tx(c, val, x, y + 2, 22, col, 'center', 700); };
  if (page === 'ENG') {
    ['F.USED', 'OIL QT', 'OIL PSI', 'VIB N1'].forEach((n, j) => {
      const y = 120 + j * 90;
      tx(c, n, w / 2, y, 21, W, 'center', 700);
      for (let i = 0; i < 2; i++) {
        const e = sys.eng[i], v = j === 0 ? String(Math.round(((t.fuelMax - t.fuel) / 2) / 10) * 10) : j === 1 ? '17.5' : j === 2 ? String(Math.round((e?.oilP ?? 0) * 60)) : (run(i) ? 0.3 + (e?.n1 ?? 0) * 0.5 : 0).toFixed(1);
        tx(c, v, w * (i ? 0.78 : 0.22), y, 26, j === 2 && run(i) && (e?.oilP ?? 1) < 0.3 ? A : G, 'center', 700);
      }
    });
  } else if (page === 'BLEED') {
    for (let i = 0; i < 2; i++) {
      const x = w * (i ? 0.75 : 0.25), open = run(i) && s('bleed' + (i + 1)) > 0;
      box(x, 170, `PACK ${i + 1}`, s('pack' + (i + 1)) > 0 ? 'ON' : 'OFF', on(s('pack' + (i + 1)) > 0));
      box(x, 300, `ENG ${i + 1} BLEED`, open ? 'OPEN' : 'SHUT', open ? G : W);
      tx(c, open ? `${Math.round(40 + (sys.eng[i]?.n2 ?? 0) * 6)} PSI` : '0 PSI', x, 360, 22, G, 'center', 700);
    }
    const x = s('xbleed') === 2 || (s('xbleed') === 1 && !!sys.apuAvail && s('apuBleed') > 0);
    box(w / 2, 420, 'X BLEED', x ? 'OPEN' : 'SHUT', G);
    box(w / 2, 510, 'APU BLEED', sys.apuAvail && s('apuBleed') > 0 ? 'OPEN' : 'SHUT', G);
  } else if (page === 'ELEC') {
    box(w * 0.2, 140, 'BAT 1', `${sys.batV.toFixed(1)} V`, on(s('bat1') > 0));
    box(w * 0.8, 140, 'BAT 2', `${sys.batV.toFixed(1)} V`, on(s('bat2') > 0));
    box(w * 0.5, 230, 'DC BUS', `${sys.dcV.toFixed(0)} V`, on(sys.dcV > 25));
    box(w * 0.2, 380, 'GEN 1', run(0) && s('gen1') > 0 ? '115 V 400 HZ' : 'OFF', on(run(0) && s('gen1') > 0));
    box(w * 0.5, 380, 'APU GEN', sys.apuAvail && s('apuGen') > 0 ? '115 V 400 HZ' : 'OFF', sys.apuAvail && s('apuGen') > 0 ? G : W);
    box(w * 0.8, 380, 'GEN 2', run(1) && s('gen2') > 0 ? '115 V 400 HZ' : 'OFF', on(run(1) && s('gen2') > 0));
    box(w * 0.5, 480, 'EXT PWR', sys.ext ? '115 V 400 HZ' : 'OFF', sys.ext ? G : W);
  } else if (page === 'HYD') {
    (['GREEN', 'BLUE', 'YELLOW'] as const).forEach((n, i) => {
      const x = w * (0.18 + i * 0.32), p = sys.hyd[i] ?? 0;
      tx(c, n, x, 110, 24, p > 0.5 ? G : A, 'center', 700);
      tx(c, String(Math.round(p * 3000)), x, 150, 28, p > 0.5 ? G : A, 'center', 700);
      c.strokeStyle = p > 0.5 ? G : A; c.lineWidth = 4; c.beginPath(); c.moveTo(x, 170); c.lineTo(x, 420); c.stroke();
      const pump = i === 0 ? run(0) && s('hydG') > 0 : i === 2 ? run(1) && s('hydY') > 0 : s('hydB') > 0 && sys.ac;
      box(x, 450, i === 1 ? 'ELEC' : `ENG ${i ? 2 : 1}`, pump ? 'ON' : 'LO', on(pump));
    });
    tx(c, `PTU ${s('ptu') > 0 ? 'AUTO' : 'OFF'}`, w * 0.34, 290, 20, s('ptu') > 0 ? G : A, 'center', 700);
  } else if (page === 'FUEL') {
    const q = sys.tank, ctr = Math.max(0, t.fuel - q[0] - q[1]);
    [['L', q[0], ['pumpL1', 'pumpL2']], ['CTR', ctr, ['pumpC1', 'pumpC2']], ['R', q[1], ['pumpR1', 'pumpR2']]].forEach(([n, v, p], i) => {
      const x = w * (0.18 + i * 0.32);
      box(x, 200, n as string, `${Math.round((v as number) / 10) * 10}`, G);
      (p as string[]).forEach((id, j) => tx(c, s(id) > 0 ? '▮' : '▯', x - 20 + j * 40, 280, 26, s(id) > 0 ? G : A, 'center', 700));
    });
    box(w / 2, 380, 'X FEED', s('xfeed') > 0 ? 'OPEN' : 'SHUT', G);
    tx(c, `FOB  ${Math.round(t.fuel / 10) * 10} KG`, w / 2, 470, 26, G, 'center', 700);
  } else if (page === 'APU') {
    box(w * 0.3, 160, 'AVAIL', sys.apuAvail ? 'AVAIL' : '—', G);
    box(w * 0.7, 160, 'BLEED', sys.apuAvail && s('apuBleed') > 0 ? 'OPEN' : 'SHUT', G);
    box(w * 0.3, 300, 'N %', String(Math.round(sys.apuN * 100)), G);
    box(w * 0.7, 300, 'EGT °C', String(Math.round(sys.apuN > 0.02 ? 330 + sys.apuN * 210 : 30)), G);
    box(w * 0.5, 430, 'GEN', sys.apuAvail && s('apuGen') > 0 ? '115 V' : 'OFF', G);
  } else if (page === 'WHEEL') {
    const g = t.gear;
    ['LEFT', 'NOSE', 'RIGHT'].forEach((n, i) => {
      const x = w * (0.2 + i * 0.3), y = i === 1 ? 150 : 300;
      c.fillStyle = g > 0.98 ? G : g > 0.02 ? R : '#333'; c.beginPath(); c.moveTo(x - 22, y); c.lineTo(x + 22, y); c.lineTo(x, y + 30); c.closePath(); c.fill();
      tx(c, n, x, y - 22, 18, W, 'center', 700);
    });
    tx(c, `AUTO BRK ${['OFF', 'LO', 'MED', 'MAX'][s('abrk')] ?? ''}`, w / 2, 430, 24, s('abrk') ? G : W, 'center', 700);
    tx(c, sys.autoBrake > 0 ? 'DECEL' : '', w / 2, 470, 24, G, 'center', 700);
    tx(c, `BRK TEMP ${Math.round(40 + t.brake * 60)} °C`, w / 2, 520, 22, G, 'center', 700);
  } else {
    const L = sys.alerts;
    if (!L.length) tx(c, 'NORMAL', w / 2, 200, 28, G, 'center', 700);
    L.slice(0, 14).forEach((a, j) => tx(c, a.text, 30, 90 + j * 30, 21, a.level >= 3 ? R : a.level === 2 ? A : a.level === 1 ? C : G, 'left', 700));
  }
  // Permanent data
  c.strokeStyle = W; c.lineWidth = 2; c.beginPath(); c.moveTo(10, h - 62); c.lineTo(w - 10, h - 62); c.stroke();
  const tat = Math.round(t.oat + (t.tas * t.tas) / 2010), hh = Math.floor(live.clock) % 24, mm = Math.floor((live.clock % 1) * 60);
  tx(c, `TAT ${tat >= 0 ? '+' : ''}${tat} °C`, 20, h - 38, 20, G, 'left', 700);
  tx(c, `SAT ${Math.round(t.oat) >= 0 ? '+' : ''}${Math.round(t.oat)} °C`, 20, h - 14, 20, G, 'left', 700);
  tx(c, `${String(hh).padStart(2, '0')} H ${String(mm).padStart(2, '0')}`, w / 2, h - 26, 22, G, 'center', 700);
  tx(c, `GW ${Math.round(t.mass / 100) * 100} KG`, w - 20, h - 26, 20, G, 'right', 700);
  void KT;
}
