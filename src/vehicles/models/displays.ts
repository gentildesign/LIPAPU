import { dec, T } from '@/core/i18n';
import type { Telemetry } from '@/core/types';
import { live } from '@/game/state';
import { AIRPORTS, endsOf } from '@/nav/airports';

type C2 = CanvasRenderingContext2D;
const KT = 1.943844, FT = 3.28084, D = 57.29578;
const GREEN = '#59e38a', CYAN = '#58d3f2', MAG = '#ef6be0', AMBER = '#ffb52e', RED = '#ff4d3d', GREY = '#93a4b0';
const deg = (a: number) => Math.round(((a * D) % 360 + 360) % 360) % 360;
const pad = (n: number) => String(n || 360).padStart(3, '0');
const text = (c: C2, s: string, x: number, y: number, px: number, col: string, al: CanvasTextAlign = 'center', w = 600) => { c.font = `${w} ${px}px "Segoe UI", Arial, sans-serif`; c.fillStyle = col; c.textAlign = al; c.textBaseline = 'middle'; c.fillText(s, x, y); };

/** Primary flight display on a square of size S: modes, attitude, speed and altitude tapes, heading, ILS. */
export function drawPfd(c: C2, S: number, t: Telemetry) {
  c.fillStyle = '#04070a';
  c.fillRect(0, 0, S, S);
  const cx = S * 0.47, cy = S * 0.49, R = S * 0.27, a = t.ap;
  // --- modes
  const col = [0.14, 0.38, 0.62, 0.86], m = [a.at ? 'SPD' : T('MAN THR'), a.on ? a.vert : '', a.on ? a.lat : '', a.on ? 'AP1' : T('MANUAL')];
  m.forEach((s, i) => text(c, s, S * col[i], S * 0.05, S * 0.042, i === 3 && !a.on ? GREY : GREEN));
  if (a.appr) text(c, 'APPR', S * 0.62, S * 0.095, S * 0.034, CYAN);
  c.strokeStyle = '#3a4751'; c.lineWidth = 2;
  for (const x of [0.26, 0.5, 0.74]) { c.beginPath(); c.moveTo(S * x, S * 0.02); c.lineTo(S * x, S * 0.115); c.stroke(); }
  // --- attitude
  c.save();
  c.beginPath(); c.roundRect(cx - R, cy - R * 1.12, R * 2, R * 2.24, S * 0.05); c.clip();
  c.translate(cx, cy); c.rotate(-t.roll);
  const pp = R / 17, y0 = t.pitch * D * pp;
  c.fillStyle = '#2489d6'; c.fillRect(-S, y0 - S * 2, S * 2, S * 2);
  c.fillStyle = '#80552f'; c.fillRect(-S, y0, S * 2, S * 2);
  c.fillStyle = '#fff'; c.fillRect(-S, y0 - 1.5, S * 2, 3);
  c.strokeStyle = '#fff'; c.lineWidth = 2.5;
  for (let d = -90; d <= 90; d += 2.5) { if (!d) continue; const y = y0 - d * pp; if (Math.abs(y) > R * 0.86) continue; const w = d % 10 === 0 ? R * 0.34 : d % 5 === 0 ? R * 0.19 : R * 0.09; c.beginPath(); c.moveTo(-w, y); c.lineTo(w, y); c.stroke(); if (d % 10 === 0) { text(c, String(Math.abs(d)), -w - S * 0.03, y, S * 0.03, '#fff'); text(c, String(Math.abs(d)), w + S * 0.03, y, S * 0.03, '#fff'); } }
  c.restore();
  // Bank scale
  c.save();
  c.translate(cx, cy);
  c.strokeStyle = '#fff'; c.lineWidth = 2.5;
  for (const d of [-60, -45, -30, -20, -10, 10, 20, 30, 45, 60]) { const q = d / D, l = d % 30 ? 0.05 : 0.09; c.beginPath(); c.moveTo(Math.sin(q) * R * 1.0, -Math.cos(q) * R * 1.0); c.lineTo(Math.sin(q) * R * (1 + l), -Math.cos(q) * R * (1 + l)); c.stroke(); }
  c.rotate(-t.roll);
  c.fillStyle = Math.abs(t.roll) > 0.6 ? AMBER : '#ffe14a'; c.beginPath(); c.moveTo(0, -R * 0.99); c.lineTo(-R * 0.055, -R * 0.89); c.lineTo(R * 0.055, -R * 0.89); c.fill();
  const sl = Math.max(-1, Math.min(1, t.slip * 6)) * R * 0.08; c.fillRect(-R * 0.055 + sl, -R * 0.87, R * 0.11, R * 0.03);
  c.restore();
  // Aircraft symbol
  c.fillStyle = '#0a0d10'; c.strokeStyle = '#ffe14a'; c.lineWidth = 3;
  for (const s of [-1, 1]) { c.beginPath(); c.moveTo(cx + s * R * 0.72, cy - 5); c.lineTo(cx + s * R * 0.3, cy - 5); c.lineTo(cx + s * R * 0.3, cy + R * 0.12); c.lineTo(cx + s * (R * 0.3 + 10), cy + R * 0.12); c.lineTo(cx + s * (R * 0.3 + 10), cy + 5); c.lineTo(cx + s * R * 0.72, cy + 5); c.closePath(); c.fill(); c.stroke(); }
  c.fillRect(cx - 5, cy - 5, 10, 10); c.strokeRect(cx - 5, cy - 5, 10, 10);
  // Flight director towards the route
  if (a.on || live.route || live.ils) { let e = (a.lat === 'HDG' && a.on ? a.hdg : live.course) - t.heading; e = Math.atan2(Math.sin(e), Math.cos(e)); const x = cx + Math.max(-1, Math.min(1, e * 1.6 - t.roll * 0.9)) * R * 0.5; c.strokeStyle = GREEN; c.lineWidth = 4; c.beginPath(); c.moveTo(x, cy - R * 0.4); c.lineTo(x, cy + R * 0.4); c.stroke(); }

  // --- speed tape
  const tape = (x: number, w: number, right: boolean, v: number, step: number, per: number, fmt: (n: number) => string, marks: { v: number; col: string; w?: number }[], bug: number | null) => {
    c.save();
    c.beginPath(); c.rect(x - S * 0.02, cy - R * 1.12, w + S * 0.04, R * 2.24); c.clip();
    c.fillStyle = '#29333b'; c.fillRect(x, cy - R * 1.12, w, R * 2.24);
    const Y = (n: number) => cy - ((n - v) / per) * R;
    for (const q of marks) { c.fillStyle = q.col; if (q.w) c.fillRect(right ? x - q.w : x + w - q.w, Math.min(Y(q.v), cy + R * 1.12), q.w, S); else c.fillRect(right ? x : x + w * 0.62, Y(q.v) - 2, w * 0.38, 4); }
    c.strokeStyle = '#fff'; c.lineWidth = 2;
    for (let n = Math.ceil((v - per * 1.2) / step) * step; n < v + per * 1.2; n += step) { if (n < 0) continue; const y = Y(n); c.beginPath(); if (right) { c.moveTo(x, y); c.lineTo(x + w * 0.16, y); } else { c.moveTo(x + w, y); c.lineTo(x + w * 0.84, y); } c.stroke(); if (n % (step * 2) === 0) text(c, fmt(n), right ? x + w * 0.24 : x + w * 0.76, y, S * 0.032, '#fff', right ? 'left' : 'right'); }
    if (bug !== null) { c.strokeStyle = CYAN; c.lineWidth = 4; const y = Math.max(cy - R * 1.1, Math.min(cy + R * 1.1, Y(bug))); c.beginPath(); if (right) { c.moveTo(x + w * 0.02, y - 12); c.lineTo(x + w * 0.02, y + 12); } else { c.moveTo(x + w * 0.98, y - 12); c.lineTo(x + w * 0.98, y + 12); } c.stroke(); }
    c.restore();
  };
  const v = t.ias * KT, h = t.altitude * FT;
  tape(S * 0.02, S * 0.14, false, v, 10, 45, String, [...(t.onGround ? [{ v: t.vRotate * KT, col: CYAN }] : t.gear > 0.5 ? [{ v: t.vApproach * 1.05 * KT, col: GREEN }] : [])], a.at ? a.spd * KT : null);
  tape(S * 0.79, S * 0.145, true, h, 100, 480, (n) => String(Math.round(n / 100)), [], a.on ? a.alt * FT : null);
  // Low and high speed limits
  c.save(); c.beginPath(); c.rect(S * 0.16, cy - R * 1.12, 8, R * 2.24); c.clip();
  if (!t.onGround) { const ys = cy - ((t.vStall * 1.06 * KT - v) / 45) * R; c.fillStyle = RED; c.fillRect(S * 0.16, ys, 8, S); c.fillStyle = AMBER; c.fillRect(S * 0.16, ys - ((t.vStall * 0.15 * KT) / 45) * R, 8, ((t.vStall * 0.15 * KT) / 45) * R); }
  { const ym = cy - ((t.vMax * KT - v) / 45) * R; c.fillStyle = RED; for (let y = ym; y > cy - R * 1.2; y -= 14) c.fillRect(S * 0.16, y - 8, 8, 8); }
  c.restore();
  const win = (x: number, w: number, s: string, colr: string) => { c.fillStyle = '#04070a'; c.strokeStyle = '#ffe14a'; c.lineWidth = 2.5; c.beginPath(); c.roundRect(x, cy - S * 0.032, w, S * 0.064, 4); c.fill(); c.stroke(); text(c, s, x + w / 2, cy + 1, S * 0.046, colr, 'center', 700); };
  win(S * 0.025, S * 0.125, String(Math.round(v)), t.stall ? RED : GREEN);
  win(S * 0.795, S * 0.16, String(Math.round(h / 10) * 10), GREEN);
  text(c, a.at ? String(Math.round(a.spd * KT)) : '', S * 0.09, cy - R * 1.24, S * 0.036, CYAN);
  text(c, a.on ? String(Math.round((a.alt * FT) / 100) * 100) : '', S * 0.865, cy - R * 1.24, S * 0.036, CYAN);
  text(c, t.mach > 0.4 ? 'M' + dec(t.mach, 2) : `GS ${Math.round(t.speed * KT)}`, S * 0.09, cy + R * 1.24, S * 0.032, GREEN);
  // Vertical speed
  const vs = t.verticalSpeed * FT * 60, vy = cy - Math.max(-1, Math.min(1, Math.sign(vs) * Math.sqrt(Math.abs(vs) / 4000))) * R;
  c.strokeStyle = Math.abs(vs) > 4500 ? AMBER : GREEN; c.lineWidth = 4; c.beginPath(); c.moveTo(S * 0.995, cy); c.lineTo(S * 0.96, vy); c.stroke();
  if (Math.abs(vs) > 200) text(c, String(Math.round(Math.abs(vs) / 100)), S * 0.975, vy + (vs > 0 ? -1 : 1) * S * 0.026, S * 0.03, GREEN);
  // Radio altitude
  if (t.agl < 760 && !t.onGround) text(c, String(Math.round((t.agl * FT) / (t.agl < 30 ? 5 : 10)) * (t.agl < 30 ? 5 : 10)), cx, cy + R * 0.92, S * 0.052, t.agl < 60 ? AMBER : GREEN, 'center', 700);
  // --- ILS
  if (live.ils) {
    c.fillStyle = '#fff';
    for (const d of [-2, -1, 1, 2]) { c.beginPath(); c.arc(cx + d * R * 0.34, cy + R * 1.2, 4, 0, 7); c.fill(); c.beginPath(); c.arc(cx + R * 1.12, cy + d * R * 0.34, 4, 0, 7); c.fill(); }
    const dm = (x: number, y: number) => { c.fillStyle = MAG; c.beginPath(); c.moveTo(x, y - 9); c.lineTo(x + 9, y); c.lineTo(x, y + 9); c.lineTo(x - 9, y); c.fill(); };
    dm(cx - Math.max(-2.2, Math.min(2.2, live.loc)) * R * 0.34, cy + R * 1.2);
    dm(cx + R * 1.12, cy + Math.max(-2.2, Math.min(2.2, live.gs)) * R * 0.34);
    text(c, `ILS ${live.rwy}`, S * 0.02, S * 0.96, S * 0.032, MAG, 'left');
  }
  // --- heading
  const hy = S * 0.93, hw = R * 1.05, hd = t.heading * D;
  c.save(); c.beginPath(); c.rect(cx - hw, hy - S * 0.035, hw * 2, S * 0.09); c.clip();
  c.fillStyle = '#29333b'; c.fillRect(cx - hw, hy - S * 0.035, hw * 2, S * 0.09);
  c.strokeStyle = '#fff'; c.lineWidth = 2;
  for (let d = Math.ceil((hd - 26) / 5) * 5; d < hd + 26; d += 5) { const x = cx + ((d - hd) / 24) * hw; c.beginPath(); c.moveTo(x, hy - S * 0.035); c.lineTo(x, hy - S * (d % 10 ? 0.022 : 0.014)); c.stroke(); if (d % 10 === 0) text(c, String((((d / 10) % 36) + 36) % 36), x, hy + S * 0.014, S * 0.032, '#fff'); }
  if (a.on) { const e = Math.atan2(Math.sin(a.hdg - t.heading), Math.cos(a.hdg - t.heading)) * D, x = cx + Math.max(-1, Math.min(1, e / 24)) * hw; c.fillStyle = CYAN; c.beginPath(); c.moveTo(x, hy - S * 0.012); c.lineTo(x - 9, hy - S * 0.036); c.lineTo(x + 9, hy - S * 0.036); c.fill(); }
  c.restore();
  c.fillStyle = '#ffe14a'; c.fillRect(cx - 2, hy - S * 0.055, 4, S * 0.045);
  if (live.warn) { c.fillStyle = 'rgba(4,7,10,.72)'; c.fillRect(cx - R * 0.8, cy - R * 0.62, R * 1.6, S * 0.07); text(c, live.warn, cx, cy - R * 0.62 + S * 0.036, S * 0.045, RED, 'center', 800); }
}

const RANGES = [5, 10, 20, 40, 80, 160, 320];
/** Moving map with the route, nearby airports and runways, wind and time to go. Heading up. */
export function drawNd(c: C2, S: number, t: Telemetry) {
  c.fillStyle = '#04070a';
  c.fillRect(0, 0, S, S);
  const cx = S * 0.5, cy = S * 0.72, R = S * 0.52, far = live.route ? Math.max(live.nextKm, Math.min(live.left, 60)) : 18, nm = RANGES.find((q) => q * 1.852 > Math.max(far * 0.8, t.agl / 220, 5)) ?? 320, k = R / (nm * 1.852), kx = 111.32 * Math.cos(live.lat / D);
  const P = (lat: number, lon: number): [number, number] => { const e = (lon - live.lon) * kx, n = (lat - live.lat) * 110.57, s = Math.sin(t.heading), q = Math.cos(t.heading); return [cx + (e * q - n * s) * k, cy - (e * s + n * q) * k]; };
  c.save();
  c.beginPath(); c.arc(cx, cy, R * 1.08, 0, 7); c.clip();
  // Range arcs
  c.strokeStyle = '#4a5963'; c.lineWidth = 2; c.setLineDash([10, 10]); c.beginPath(); c.arc(cx, cy, R / 2, 0, 7); c.stroke(); c.setLineDash([]);
  // Airports with their runways
  for (const a of AIRPORTS) {
    const [x, y] = P(a.lat, a.lon);
    if (Math.hypot(x - cx, y - cy) > R * 1.1) continue;
    const mine = a.city === live.to || a.city === live.from, colr = a.city === live.to ? MAG : mine ? '#fff' : CYAN;
    if (nm <= 20) for (const r of a.runways) { const p = P(r.a[0], r.a[1]), q = P(r.b[0], r.b[1]); c.strokeStyle = '#fff'; c.lineWidth = Math.max(3, 0.05 * k); c.beginPath(); c.moveTo(p[0], p[1]); c.lineTo(q[0], q[1]); c.stroke(); if (a.city === live.to && live.arrival) { const e = endsOf(r).find((z) => z.name === live.arrival); if (e) { const o = P(e.lat - (Math.cos(e.heading) * 18) / 110.57, e.lon - (Math.sin(e.heading) * 18) / kx), b = P(e.lat, e.lon); c.strokeStyle = MAG; c.setLineDash([12, 8]); c.lineWidth = 2.5; c.beginPath(); c.moveTo(o[0], o[1]); c.lineTo(b[0], b[1]); c.stroke(); c.setLineDash([]); } } }
    else { c.strokeStyle = colr; c.lineWidth = 3; c.beginPath(); c.arc(x, y, 8, 0, 7); c.stroke(); }
    text(c, a.icao, x + 14, y - 16, S * 0.03, colr, 'left');
  }
  // Route
  const F = live.route?.fixes;
  if (F) {
    c.strokeStyle = GREEN; c.lineWidth = 3.5;
    for (let i = Math.max(1, live.leg); i < F.length; i++) { const a = i === live.leg ? [cx, cy] : P(F[i - 1].lat, F[i - 1].lon), b = P(F[i].lat, F[i].lon); c.beginPath(); c.moveTo(a[0], a[1]); c.lineTo(b[0], b[1]); c.stroke(); }
    c.strokeStyle = '#3f8f5d'; c.setLineDash([8, 8]); for (let i = 1; i < live.leg; i++) { const a = P(F[i - 1].lat, F[i - 1].lon), b = P(F[i].lat, F[i].lon); c.beginPath(); c.moveTo(a[0], a[1]); c.lineTo(b[0], b[1]); c.stroke(); } c.setLineDash([]);
    F.forEach((f, i) => { if (f.kind === 'dep' || f.kind === 'dest') return; const [x, y] = P(f.lat, f.lon), n = i === live.leg; c.strokeStyle = n ? '#fff' : GREEN; c.lineWidth = 3; c.beginPath(); if (f.kind === 'vor') for (let q = 0; q < 6; q++) c.lineTo(x + Math.cos((q * Math.PI) / 3) * 9, y + Math.sin((q * Math.PI) / 3) * 9); else { c.moveTo(x, y - 9); c.lineTo(x + 8, y + 6); c.lineTo(x - 8, y + 6); } c.closePath(); c.stroke(); text(c, f.id, x + 15, y + 15, S * 0.03, n ? '#fff' : GREEN, 'left'); });
  }
  c.restore();
  // Compass
  c.save();
  c.beginPath(); c.rect(0, S * 0.1, S, S * 0.9); c.clip();
  c.strokeStyle = '#dfe8ee'; c.lineWidth = 2.5; c.beginPath(); c.arc(cx, cy, R, 0, 7); c.stroke();
  for (let d = 0; d < 360; d += 5) { const a = d / D - t.heading, sx = Math.sin(a), sy = -Math.cos(a), l = d % 10 ? 8 : 16; c.beginPath(); c.moveTo(cx + sx * R, cy + sy * R); c.lineTo(cx + sx * (R + l), cy + sy * (R + l)); c.stroke(); if (d % 30 === 0) { c.save(); c.translate(cx + sx * (R + 34), cy + sy * (R + 34)); c.rotate(a); text(c, String(d / 10), 0, 0, S * 0.038, '#fff'); c.restore(); } }
  const pt = (h: number, colr: string) => { const a = h - t.heading; c.save(); c.translate(cx + Math.sin(a) * R, cy - Math.cos(a) * R); c.rotate(a); c.fillStyle = colr; c.beginPath(); c.moveTo(0, 2); c.lineTo(-10, 20); c.lineTo(10, 20); c.fill(); c.restore(); };
  if (t.ap.on) pt(t.ap.hdg, CYAN);
  pt(live.course, GREEN);
  c.restore();
  // Aircraft
  c.strokeStyle = '#ffe14a'; c.lineWidth = 5; c.beginPath(); c.moveTo(cx, cy - 20); c.lineTo(cx, cy + 24); c.moveTo(cx - 22, cy); c.lineTo(cx + 22, cy); c.moveTo(cx - 9, cy + 20); c.lineTo(cx + 9, cy + 20); c.stroke();
  // Header
  c.fillStyle = '#04070a'; c.fillRect(0, 0, S, S * 0.105);
  text(c, `GS ${Math.round(t.speed * KT)}  TAS ${Math.round(t.tas * KT)}`, S * 0.02, S * 0.035, S * 0.034, GREEN, 'left');
  text(c, t.windKt > 2 ? `${pad(deg(t.windDir))}° / ${Math.round(t.windKt)}` : '', S * 0.02, S * 0.08, S * 0.034, GREEN, 'left');
  if (live.route) { text(c, `${live.next}  ${pad(deg(live.course))}°`, S * 0.98, S * 0.035, S * 0.036, '#fff', 'right'); text(c, `${Math.round(live.nextKm / 1.852)} NM`, S * 0.98, S * 0.08, S * 0.034, GREEN, 'right'); }
  text(c, pad(deg(t.heading)), cx, S * 0.05, S * 0.052, '#ffe14a', 'center', 700);
  text(c, `${nm} NM`, S * 0.03, S * 0.965, S * 0.03, CYAN, 'left');
  if (live.route && live.eta > 0) { const m = Math.round(live.eta / 60); text(c, `${T('ARR')} ${m >= 60 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}` : `${m} min`}`, S * 0.97, S * 0.965, S * 0.032, '#fff', 'right'); }
}

/** Engines, fuel, controls and messages. */
export function drawEicas(c: C2, W: number, H: number, t: Telemetry) {
  c.fillStyle = '#04070a';
  c.fillRect(0, 0, W, H);
  const n = t.engines.length || 1, u = Math.min(W, H);
  t.engines.forEach((e, i) => {
    const x = (W * (i + 0.5)) / n, y = H * 0.18, r = Math.min(H * 0.13, (W * 0.38) / n);
    c.strokeStyle = '#46545e'; c.lineWidth = 5; c.beginPath(); c.arc(x, y, r, 2.6, 6.6); c.stroke();
    c.strokeStyle = RED; c.beginPath(); c.arc(x, y, r, 6.25, 6.6); c.stroke();
    const a = 2.6 + 3.7 * Math.min(1.05, e.n1);
    c.strokeStyle = e.starting ? AMBER : GREEN; c.lineWidth = 6; c.beginPath(); c.moveTo(x, y); c.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r); c.stroke();
    text(c, dec(e.n1 * 100, 1), x + r * 0.2, y + r * 0.5, r * 0.44, e.running ? GREEN : GREY, 'center', 700);
    text(c, e.running ? (t.prop ? T('PROP %') : 'N1 %') : e.starting ? T('START') : T('OFF'), x, y + r * 1.02, r * 0.28, e.starting ? AMBER : GREY);
  });
  const egt = (e: Telemetry['engines'][number]) => Math.round((e.running || e.starting ? 320 + e.n1 * 520 : 28) / 5) * 5;
  text(c, 'EGT', W * 0.5, H * 0.375, u * 0.036, GREY);
  t.engines.forEach((e, i) => text(c, String(egt(e)), n === 1 ? W * 0.72 : (W * (i + 0.5)) / n, H * 0.375, u * 0.042, GREEN));
  c.strokeStyle = '#33404a'; c.lineWidth = 2; c.beginPath(); c.moveTo(W * 0.05, H * 0.42); c.lineTo(W * 0.95, H * 0.42); c.stroke();
  const kg = (v: number) => (v >= 2000 ? `${dec(v / 1000, 1)} t` : `${Math.round(v / 10) * 10} kg`);
  text(c, T('FUEL'), W * 0.06, H * 0.47, u * 0.038, GREY, 'left'); text(c, kg(t.fuel), W * 0.94, H * 0.47, u * 0.046, t.fuel < t.fuelMax * 0.05 ? AMBER : GREEN, 'right');
  text(c, T('FLOW'), W * 0.06, H * 0.525, u * 0.038, GREY, 'left'); text(c, `${kg(t.fuelFlow)}/h`, W * 0.94, H * 0.525, u * 0.04, GREEN, 'right');
  if (live.route) { text(c, T('ON ARRIVAL'), W * 0.06, H * 0.58, u * 0.038, GREY, 'left'); text(c, kg(Math.max(0, live.fuelAt)), W * 0.94, H * 0.58, u * 0.04, live.fuelAt < t.fuelMax * 0.02 ? RED : GREEN, 'right'); }
  // Gear, flaps, spoilers
  const gy = H * 0.68;
  ['', '', ''].forEach((_, i) => { const x = W * (0.13 + i * 0.1), y = gy - (i === 1 ? H * 0.03 : 0), dn = t.gear > 0.98; c.strokeStyle = c.fillStyle = dn ? GREEN : t.gear < 0.02 ? '#46545e' : AMBER; c.lineWidth = 3; c.beginPath(); c.moveTo(x - 11, y - 9); c.lineTo(x + 11, y - 9); c.lineTo(x, y + 11); c.closePath(); if (dn) c.fill(); else c.stroke(); });
  text(c, T('GEAR'), W * 0.23, gy + H * 0.055, u * 0.034, GREY);
  c.strokeStyle = '#dfe8ee'; c.lineWidth = 5; c.beginPath(); c.moveTo(W * 0.55, gy - 6); c.lineTo(W * 0.72, gy - 6); const fa = (t.flaps / Math.max(1, t.flapSteps)) * 0.8; c.lineTo(W * 0.72 + Math.cos(fa) * W * 0.12, gy - 6 + Math.sin(fa) * W * 0.12); c.stroke();
  text(c, `${T('FLAPS')} ${t.flaps}`, W * 0.72, gy + H * 0.055, u * 0.034, t.flaps ? GREEN : GREY);
  const msgs = [t.parkingBrake && T('PARK BRAKE'), t.spoilers > 0.05 && T('SPEED BRAKE'), t.lights && T('LIGHTS ON'), !t.engines.some((e) => e.running) && T('ENGINES OFF'), live.warn].filter(Boolean) as string[];
  msgs.slice(0, 4).forEach((s, i) => text(c, s, W * 0.06, H * (0.79 + i * 0.052), u * 0.038, s === live.warn ? RED : i === 1 ? AMBER : GREEN, 'left'));
}

/** Strip of windows on the autopilot panel under the windshield, and the radio beside it. */
export function drawMcp(c: C2, W: number, H: number, t: Telemetry) {
  c.fillStyle = '#0a0705';
  c.fillRect(0, 0, W, H);
  const a = t.ap, v = [['SPD', a.at ? String(Math.round(a.spd * KT)) : '---'], ['HDG', a.on ? pad(deg(a.hdg)) : '---'], ['ALT', a.on ? String(Math.round((a.alt * FT) / 100) * 100) : '-----'], ['V/S', a.on && a.vert === 'VS' ? String(Math.round((a.vs * FT * 60) / 100) * 100) : '----'], ['COM', live.freq ? live.freq.toFixed(3) : '---.---']];
  v.forEach(([l, s], i) => { const x = (W * (i + 0.5)) / v.length; text(c, l, x, H * 0.2, H * 0.24, '#a98b5b'); text(c, s, x, H * 0.64, H * 0.52, '#ffb84d', 'center', 700); });
}
