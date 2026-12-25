import { clamp } from '@/core/math';
import type { C2 } from '../core/Cockpit';
import { FONT } from '../core/Cockpit';

/** Round instruments of the classic panels: standby airspeed, altimeter, vertical speed, heading, radio height, cabin. */
const TAU = Math.PI * 2;

function face(c: C2, S: number, title: string, unit = '') {
  const r = S / 2, g = c.createRadialGradient(r, r * 0.8, r * 0.1, r, r, r);
  c.fillStyle = '#0a0b0c'; c.fillRect(0, 0, S, S);
  g.addColorStop(0, '#22262a'); g.addColorStop(1, '#0e1012');
  c.fillStyle = g; c.beginPath(); c.arc(r, r, r * 0.95, 0, TAU); c.fill();
  c.strokeStyle = '#5b6268'; c.lineWidth = r * 0.035; c.beginPath(); c.arc(r, r, r * 0.955, 0, TAU); c.stroke();
  word(c, title, r, r * 0.62, r * 0.15);
  if (unit) word(c, unit, r, r * 1.62, r * 0.12);
}
function word(c: C2, s: string, x: number, y: number, h: number, col = '#e9ecea', w = 700) {
  c.font = `${w} ${h}px ${FONT}`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = col; c.fillText(s, x, y);
}
/** A point of the dial: angle in turns, clockwise from the top; radius as a share of the dial. */
const at = (S: number, a: number, q: number): [number, number] => [S / 2 + Math.sin(a * TAU) * q * S / 2, S / 2 - Math.cos(a * TAU) * q * S / 2];
function tick(c: C2, S: number, a: number, q0: number, q1: number, w: number, col = '#f2f4f2') {
  const [x0, y0] = at(S, a, q0), [x1, y1] = at(S, a, q1);
  c.strokeStyle = col; c.lineWidth = w * S; c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke();
}
function band(c: C2, S: number, a0: number, a1: number, q: number, w: number, col: string) {
  c.strokeStyle = col; c.lineWidth = w * S; c.beginPath(); c.arc(S / 2, S / 2, q * S / 2, a0 * TAU - Math.PI / 2, a1 * TAU - Math.PI / 2); c.stroke();
}
function hand(c: C2, S: number, a: number, len: number, w: number, col = '#f5f6f4') {
  c.save(); c.translate(S / 2, S / 2); c.rotate(a * TAU);
  c.shadowColor = 'rgba(0,0,0,.6)'; c.shadowBlur = S * 0.02; c.shadowOffsetY = S * 0.01;
  c.fillStyle = col; c.beginPath(); c.moveTo(-w * S / 2, S * 0.06); c.lineTo(-w * S / 2, -len * S / 2 * 0.8); c.lineTo(0, -len * S / 2); c.lineTo(w * S / 2, -len * S / 2 * 0.8); c.lineTo(w * S / 2, S * 0.06); c.closePath(); c.fill();
  c.restore();
  c.fillStyle = '#2b2f33'; c.beginPath(); c.arc(S / 2, S / 2, S * 0.045, 0, TAU); c.fill();
}
function drum(c: C2, S: number, y: number, s: string) {
  c.fillStyle = '#050505'; c.fillRect(S * 0.32, y - S * 0.055, S * 0.36, S * 0.11); c.strokeStyle = '#6a7076'; c.lineWidth = S * 0.006; c.strokeRect(S * 0.32, y - S * 0.055, S * 0.36, S * 0.11);
  word(c, s, S / 2, y + S * 0.004, S * 0.095);
}

export function drawAirspeed(c: C2, S: number, kt: number, vmo: number) {
  // Wider at low speed: half of the dial up to 200 kt
  const hi = Math.max(250, Math.ceil(vmo / 50) * 50 + 50), A = (v: number) => 0.03 + 0.9 * Math.pow(clamp(v, 0, hi) / hi, 0.8);
  face(c, S, 'KNOTS');
  band(c, S, A(vmo), A(hi), 0.86, 0.035, '#e0322a');
  for (let v = 0; v <= hi; v += 10) tick(c, S, A(v), v % 50 ? 0.82 : 0.74, 0.9, v % 50 ? 0.007 : 0.013);
  for (let v = 50; v <= hi; v += hi > 300 ? 100 : 50) { const [x, y] = at(S, A(v), 0.58); word(c, String(v), x, y, S * 0.085); }
  drum(c, S, S * 0.66, String(Math.round(Math.max(0, kt))).padStart(3, '0'));
  hand(c, S, A(kt), 0.8, 0.035);
}
export function drawAltimeter(c: C2, S: number, ft: number, hpa: number) {
  face(c, S, 'ALT');
  for (let i = 0; i < 50; i++) tick(c, S, i / 50, i % 5 ? 0.83 : 0.76, 0.9, i % 5 ? 0.006 : 0.013);
  for (let i = 0; i < 10; i++) { const [x, y] = at(S, i / 10, 0.62); word(c, String(i), x, y, S * 0.1); }
  drum(c, S, S * 0.4, String(Math.round(ft / 20) * 20).padStart(5, '0'));
  word(c, `${Math.round(hpa)} HPA`, S / 2, S * 0.68, S * 0.062, '#ffd98a');
  hand(c, S, (((ft % 1000) + 1000) % 1000) / 1000, 0.82, 0.03);
}
export function drawVertical(c: C2, S: number, fpm: number) {
  // Climb runs clockwise from nine o'clock; the scale tightens past 2 000 ft/min
  const A = (v: number) => { const m = Math.min(6000, Math.abs(v)) / 1000, q = m < 2 ? m * 0.12 : 0.24 + (m - 2) * 0.045; return -0.25 + Math.sign(v) * q; };
  face(c, S, 'VERT SPEED', '1000 FT/MIN');
  for (const s of [1, -1]) for (const v of [0, 0.5, 1, 1.5, 2, 3, 4, 5, 6]) { tick(c, S, A(s * v * 1000), v % 1 ? 0.8 : 0.74, 0.9, 0.012); if ([1, 2, 4, 6].includes(v)) { const [x, y] = at(S, A(s * v * 1000), 0.6); word(c, String(v), x, y, S * 0.095); } }
  { const [x, y] = at(S, -0.25, 0.6); word(c, '0', x, y, S * 0.095); }
  hand(c, S, A(fpm), 0.8, 0.032);
}
export function drawRmi(c: C2, S: number, hdg: number, brg: number | null) {
  face(c, S, '');
  const h = hdg / TAU;
  for (let i = 0; i < 72; i++) tick(c, S, i / 72 - h, i % 2 ? 0.84 : i % 6 ? 0.79 : 0.74, 0.9, 0.008);
  for (let i = 0; i < 12; i++) { const a = i / 12 - h, [x, y] = at(S, a, 0.6); c.save(); c.translate(x, y); c.rotate(a * TAU); word(c, i % 3 ? String(i * 3) : 'NESW'[i / 3], 0, 0, S * (i % 3 ? 0.085 : 0.11)); c.restore(); }
  // Needle towards the next fix, or the destination
  if (brg !== null) { c.save(); c.translate(S / 2, S / 2); c.rotate(brg - hdg); c.strokeStyle = '#5df08a'; c.lineWidth = S * 0.02; c.beginPath(); c.moveTo(0, S * 0.36); c.lineTo(0, -S * 0.34); c.stroke(); c.fillStyle = '#5df08a'; c.beginPath(); c.moveTo(0, -S * 0.42); c.lineTo(-S * 0.045, -S * 0.32); c.lineTo(S * 0.045, -S * 0.32); c.fill(); c.restore(); }
  c.fillStyle = '#ffb02e'; c.beginPath(); c.moveTo(S / 2, S * 0.1); c.lineTo(S * 0.46, S * 0.03); c.lineTo(S * 0.54, S * 0.03); c.fill();
  c.strokeStyle = '#ffb02e'; c.lineWidth = S * 0.018; c.beginPath(); c.moveTo(S * 0.5, S * 0.43); c.lineTo(S * 0.5, S * 0.58); c.moveTo(S * 0.43, S * 0.49); c.lineTo(S * 0.57, S * 0.49); c.moveTo(S * 0.465, S * 0.57); c.lineTo(S * 0.535, S * 0.57); c.stroke();
}
export function drawRadio(c: C2, S: number, ft: number, dh: number) {
  const A = (v: number) => 0.02 + (v < 500 ? (v / 500) * 0.52 : 0.52 + ((Math.min(v, 2600) - 500) / 2000) * 0.36);
  face(c, S, 'RADIO', 'FEET');
  for (let v = 0; v <= 500; v += 50) tick(c, S, A(v), v % 100 ? 0.82 : 0.74, 0.9, 0.012);
  for (let v = 1000; v <= 2500; v += 500) { tick(c, S, A(v), 0.74, 0.9, 0.012); }
  for (const v of [0, 100, 200, 300, 400, 500, 1000, 2000]) { const [x, y] = at(S, A(v), 0.58); word(c, v >= 1000 ? `${v / 1000}K` : String(v), x, y, S * 0.075); }
  tick(c, S, A(dh), 0.88, 0.97, 0.03, '#ffb02e');
  const off = ft > 2600;
  if (off) { c.fillStyle = '#e0322a'; c.fillRect(S * 0.36, S * 0.68, S * 0.28, S * 0.09); word(c, 'OFF', S / 2, S * 0.726, S * 0.075, '#fff'); }
  hand(c, S, off ? 0.94 : A(Math.max(0, ft)), 0.78, 0.032);
}
export function drawCabinAlt(c: C2, S: number, ft: number, psi: number) {
  const A = (v: number) => 0.62 + clamp(v / 50, 0, 1) * 0.76, B = (v: number) => 0.62 + clamp(v / 10, 0, 1) * 0.76;
  face(c, S, 'CABIN ALT', 'DIFF PSI');
  for (let v = 0; v <= 50; v += 5) { tick(c, S, A(v), v % 10 ? 0.84 : 0.78, 0.92, 0.012); if (v % 10 === 0) { const [x, y] = at(S, A(v), 0.68); word(c, String(v), x, y, S * 0.07); } }
  for (let v = 0; v <= 10; v++) { tick(c, S, B(v), v % 2 ? 0.44 : 0.4, 0.5, 0.01, '#ffd98a'); }
  band(c, S, B(8.6), B(10), 0.47, 0.03, '#e0322a');
  hand(c, S, B(psi), 0.46, 0.028, '#ffd98a');
  hand(c, S, A(ft / 1000), 0.76, 0.03);
}
