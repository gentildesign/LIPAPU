import type { Livery } from '../catalog';
import type { Dims } from './shapes';

type C2 = CanvasRenderingContext2D;
type Pts = [number, number][];

/** Five-pointed star. */
function star(c: C2, x: number, y: number, r: number, col: string) {
  c.fillStyle = col;
  c.beginPath();
  for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + (i * Math.PI) / 5, q = i % 2 ? r * 0.4 : r; c.lineTo(x + Math.cos(a) * q, y + Math.sin(a) * q); }
  c.fill();
}

/**
 * Tail artwork on a square: x from the leading edge to the trailing edge, y from the top to the fuselage.
 * Every design is original; none copies the emblem of an existing airline.
 */
export function paintFin(c: C2, W: number, H: number, l: Livery) {
  const third = l.third ?? l.second, P = (col: string, pts: Pts) => { c.fillStyle = col; c.beginPath(); pts.forEach(([x, y]) => c.lineTo(x * W, y * H)); c.fill(); };
  c.fillStyle = l.tail === 'star' ? l.accent : l.tail === 'bands' && l.side === 'bare' ? l.body : l.accent;
  c.fillRect(0, 0, W, H);
  switch (l.tail) {
    case 'plain': P(l.second, [[0, 0.72], [1, 0.5], [1, 0.62], [0, 0.86]]); break;
    case 'bands': {
      const cols = l.side === 'bare' ? [l.accent, l.accent, l.second] : [l.second, third, l.second];
      [[0.18, 0.2], [0.44, 0.13], [0.62, 0.09]].forEach(([x, w], i) => P(cols[i], [[x + 0.26, 0], [x + 0.26 + w, 0], [x - 0.12 + w, 1], [x - 0.12, 1]]));
      break;
    }
    case 'star': P(third, [[0, 0.98], [0, 0.6], [1, 0.12], [1, 0.5]]); P(l.second, [[0, 0.92], [0, 0.67], [1, 0.19], [1, 0.43]]); star(c, W * 0.34, H * 0.3, W * 0.15, third); break;
    case 'waves': [[l.second, 0.34], [third, 0.55], [l.accent, 0.74]].forEach(([col, y0]) => { c.fillStyle = col as string; c.beginPath(); c.moveTo(0, H * ((y0 as number) + 0.16)); c.bezierCurveTo(W * 0.35, H * (y0 as number), W * 0.6, H * ((y0 as number) + 0.18), W, H * ((y0 as number) - 0.14)); c.lineTo(W, H * ((y0 as number) + 0.02)); c.bezierCurveTo(W * 0.6, H * ((y0 as number) + 0.32), W * 0.35, H * ((y0 as number) + 0.14), 0, H * ((y0 as number) + 0.3)); c.fill(); }); break;
    case 'rays': for (let i = 0; i < 9; i++) { const a = -1.45 + i * 0.27, b = a + 0.12; P(i % 3 === 0 ? l.second : i % 3 === 1 ? third : l.body, [[0.1, 1], [0.1 + Math.cos(a) * 1.7, 1 + Math.sin(a) * 1.7], [0.1 + Math.cos(b) * 1.7, 1 + Math.sin(b) * 1.7]]); } break;
    case 'river': {
      // Blue fin tipped with red and yellow; a white disc crossed by the three arms of the river
      P(third, [[0, 0], [1, 0], [1, 0.1], [0, 0.2]]); P(l.second, [[0, 0.2], [1, 0.1], [1, 0.18], [0, 0.29]]);
      const x = W * 0.5, y = H * 0.56, r = W * 0.27;
      c.save();
      c.fillStyle = l.body; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill(); c.clip();
      c.strokeStyle = l.accent; c.lineCap = 'round';
      [[-0.5, 0.17], [0.02, 0.2], [0.55, 0.17]].forEach(([o, w]) => { c.lineWidth = r * w; c.beginPath(); c.moveTo(x - r * 1.2, y + r * (o + 0.22)); c.bezierCurveTo(x - r * 0.5, y + r * (o - 0.34), x + r * 0.35, y + r * (o + 0.42), x + r * 1.2, y + r * (o - 0.2)); c.stroke(); });
      c.restore();
      c.strokeStyle = l.second; c.lineWidth = W * 0.018; c.beginPath(); c.arc(x, y, r * 1.13, 0, 7); c.stroke();
      break;
    }
    case 'hills': [[l.second, 0.42], ['#8ac54b', 0.58], [third, 0.74]].forEach(([col, y], i) => { c.fillStyle = col as string; c.beginPath(); c.moveTo(0, H); for (let k = 0; k <= 24; k++) c.lineTo((k / 24) * W, H * ((y as number) + 0.07 * Math.sin(k * 0.55 + i * 1.9) + 0.03 * Math.sin(k * 1.3 + i))); c.lineTo(W, H); c.fill(); }); break;
  }
}

/** Fuselage sides: right side in the upper half, left side in the lower half. x runs from the tail to the nose. */
export function paintBody(c: C2, W: number, H: number, D: Dims, l: Livery, reg: string) {
  const { S, L, nose, tail } = D, half = H / 2, px = W / L, third = l.third ?? l.second, light = S.windows === 'light', k = H / 1024;
  for (const side of [1, -1]) {
    c.save();
    c.translate(0, side > 0 ? 0 : half);
    c.beginPath(); c.rect(0, 0, W, half); c.clip();
    const X = (m: number) => (side > 0 ? m * px : W - m * px), Y = (deg: number) => (deg / 180) * half;
    const poly = (col: string, pts: Pts) => { c.fillStyle = col; c.beginPath(); pts.forEach(([m, d]) => c.lineTo(X(m), Y(d))); c.fill(); };
    // Curved band between two angle profiles
    const band = (col: string, a: (t: number) => number, b: (t: number) => number, m0 = 0, m1 = L) => { c.fillStyle = col; c.beginPath(); for (let i = 0; i <= 40; i++) c.lineTo(X(m0 + ((m1 - m0) * i) / 40), Y(a(i / 40))); for (let i = 40; i >= 0; i--) c.lineTo(X(m0 + ((m1 - m0) * i) / 40), Y(b(i / 40))); c.fill(); };
    c.fillStyle = l.body;
    c.fillRect(0, 0, W, half);
    const belly = light ? 125 : 142;
    switch (l.side) {
      case 'sweep':
        poly(l.accent, [[0, 0], [tail * 0.75, 0], [tail * 1.35, 180], [0, 180]]);
        poly(l.second, [[tail * 0.75, 0], [tail * 0.86, 0], [tail * 1.5, 180], [tail * 1.35, 180]]);
        if (l.third) poly(l.third, [[tail * 0.9, 0], [tail * 0.96, 0], [tail * 1.6, 180], [tail * 1.54, 180]]);
        break;
      case 'crest': {
        const q = (col: string, a: number, b: number) => poly(col, [[tail * a, 0], [tail * b, 0], [tail * (b + 0.42), 180], [tail * (a + 0.42), 180]]);
        poly(l.accent, [[0, 0], [tail * 0.8, 0], [tail * 1.22, 180], [0, 180]]);
        q(l.second, 0.8, 0.9); q(third, 0.9, 1.2);
        break;
      }
      case 'line':
        band(l.accent, (t) => 104 - 34 * Math.pow(1 - t, 3), (t) => 114 - 20 * Math.pow(1 - t, 3));
        band(l.second, (t) => 116 - 18 * Math.pow(1 - t, 3), (t) => 119.5 - 16 * Math.pow(1 - t, 3));
        if (l.third) band(l.third, (t) => 121 - 15 * Math.pow(1 - t, 3), (t) => 123 - 14 * Math.pow(1 - t, 3));
        break;
      case 'belly':
        band(l.accent, (t) => 122 - 82 * Math.pow(1 - t, 5) - 6 * t, () => 181);
        band(l.second, (t) => 117 - 84 * Math.pow(1 - t, 5) - 6 * t, (t) => 122 - 82 * Math.pow(1 - t, 5) - 6 * t);
        if (l.third) band(l.third, (t) => 114.5 - 85 * Math.pow(1 - t, 5) - 6 * t, (t) => 117 - 84 * Math.pow(1 - t, 5) - 6 * t);
        break;
      case 'flag':
        band(l.accent, (t) => 128 - 126 * Math.pow(1 - t, 2.4), () => 181, 0, L * 0.92);
        band(third, (t) => 121 - 126 * Math.pow(1 - t, 2.4), (t) => 131 - 126 * Math.pow(1 - t, 2.4), 0, L * 0.92);
        band(l.second, (t) => 123 - 126 * Math.pow(1 - t, 2.4), (t) => 129 - 126 * Math.pow(1 - t, 2.4), 0, L * 0.92);
        break;
      case 'bare':
        band(l.second, () => 118, () => 121, L * 0.76, L - nose * 0.9);
        break;
    }
    if (l.side !== 'belly' && l.side !== 'flag' && !light) band('#aeb5ba', () => belly + 6, () => 181, tail * (l.side === 'crest' ? 1.6 : 1.2), L - nose * 0.25);
    // Panel lines
    c.strokeStyle = 'rgba(40,50,60,.15)';
    c.lineWidth = 1.5 * k;
    for (let m = light ? 0.8 : 2; m < L; m += light ? 0.85 : 2.4) { c.beginPath(); c.moveTo(X(m), 0); c.lineTo(X(m), half); c.stroke(); }
    for (const d of [28, 62, 112, 150]) { c.beginPath(); c.moveTo(0, Y(d)); c.lineTo(W, Y(d)); c.stroke(); }
    const rr = (x: number, y: number, w: number, h: number, q: number) => { c.beginPath(); c.roundRect(x, y, w, h, q); };
    const mDeg = (m: number) => (m / (S.r * S.oval)) * 57.3, door = (m: number, w = 0.9, h = 1.85) => { c.strokeStyle = 'rgba(30,40,50,.72)'; c.lineWidth = 3 * k; const y0 = 88 - mDeg(h * 0.55), y1 = 88 + mDeg(h * 0.45); rr(X(m) - (w * px) / 2, Y(y0), w * px, Y(y1) - Y(y0), 10 * k); c.stroke(); c.fillStyle = '#1b242b'; c.fillRect(X(m) - 0.09 * px, Y(y0) + 0.18 * (Y(y1) - Y(y0)), 0.18 * px, 0.14 * (Y(y1) - Y(y0))); };
    const z0 = tail * 0.92, z1 = L - nose * 1.08, glass = '#10181e';
    if (S.windows === 'line') {
      const w = 0.25 * px, h = Y(mDeg(0.36));
      for (let m = z0; m < z1; m += S.pitch) { c.fillStyle = 'rgba(20,28,34,.2)'; rr(X(m) - w * 0.66, Y(76) - 2 * k, w * 1.32, h + 5 * k, 7 * k); c.fill(); c.fillStyle = glass; rr(X(m) - w / 2, Y(76), w, h, 6 * k); c.fill(); }
      door(z1 + 0.9); door(z0 - 0.9);
      if (L > 30) { door((z0 + z1) / 2 + 1.5, 0.6, 1.1); if (L > 55) { door((z0 + z1) / 2 + L * 0.17); door((z0 + z1) / 2 - L * 0.17); } }
    } else if (S.windows === 'big') {
      const w = 0.46 * px, h = Y(mDeg(0.34));
      for (let m = z0; m < z1; m += S.pitch) { c.fillStyle = 'rgba(200,205,210,.8)'; c.beginPath(); c.ellipse(X(m), Y(78), w * 0.6, h * 0.62, 0, 0, 7); c.fill(); c.fillStyle = glass; c.beginPath(); c.ellipse(X(m), Y(78), w / 2, h / 2, 0, 0, 7); c.fill(); }
      door(z1 + 0.75, 0.75, 1.4);
    } else if (S.windows === 'none') { door(z1 + 0.6); c.strokeStyle = 'rgba(30,40,50,.7)'; c.lineWidth = 4 * k; c.strokeRect(X(L * 0.68) - 1.9 * px, Y(42), 3.8 * px, Y(108) - Y(42)); }
    // Titles
    if (l.id !== 'house' || !light) {
      const big = S.windows === 'none', size = (light ? 0.34 : big ? 2.3 : S.windows === 'big' ? 0.5 : Math.min(1.35, S.r * 0.62)) * px;
      const txt = l.airline, dark = l.side === 'crest' ? '#1787d2' : l.accent;
      c.fillStyle = dark;
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.font = `800 ${size}px "Arial Narrow", Arial, sans-serif`;
      const room = L * 0.3 * px, w = c.measureText(txt).width;
      c.save();
      c.translate(X(L * (light ? 0.33 : big ? 0.47 : 0.7)), Y(light ? 96 : big ? 80 : l.side === 'bare' ? 52 : 50));
      if (w > room) c.scale(room / w, 1);
      c.fillText(txt, 0, 0);
      c.restore();
    }
    c.fillStyle = l.side === 'crest' || l.side === 'sweep' || l.side === 'belly' || l.side === 'flag' ? l.body : l.accent;
    c.font = `700 ${(light ? 0.3 : 0.62) * px}px Arial`;
    c.textAlign = 'center';
    c.fillText(reg, X(tail * (light ? 0.5 : 0.86)), Y(light ? 88 : 116));
    // Windshield and side windows of the cockpit
    if (light) {
      const A = L * 0.7, B = L * 0.8, q = L * 0.53;
      poly(glass, [[A + 0.03, 4], [B - 0.05, 4], [B - 0.02, 58], [A + 0.16, 66], [A + 0.03, 60]]);
      poly(glass, [[A - 0.02, 40], [A + 0.1, 70], [B - 0.1, 78], [A - 0.62 * (A - q), 80], [A - 0.62 * (A - q), 40]]);
      poly(glass, [[A - 0.68 * (A - q), 40], [A - 0.68 * (A - q), 80], [q, 76], [q + 0.12, 44]]);
      c.strokeStyle = 'rgba(30,40,50,.6)'; c.lineWidth = 3 * k; c.strokeRect(Math.min(X(A - 0.1), X(A - 0.95)), Y(38), 0.85 * px, Y(122) - Y(38));
    } else if (S.body) { const A = L * 0.75; poly(glass, [[A + 0.02, 5], [A + L * 0.062, 5], [A + L * 0.066, 60], [A + 0.05, 66]]); poly(glass, [[A - 0.05, 40], [A + 0.0, 70], [A + L * 0.05, 76], [A - 0.62, 79], [A - 0.62, 44]]); }
    else { const zw = L - nose; for (const [a, b, d0, d1] of [[0.62, 0.8, 26, 60], [0.42, 0.6, 38, 64], [0.27, 0.4, 44, 65]] as const) poly('#0c1216', [[zw + nose * a, d0 + 6], [zw + nose * b, d0 + (b > 0.7 ? 10 : 2)], [zw + nose * b, d1 + (b > 0.7 ? 2 : 0)], [zw + nose * a, d1]]); }
    // Soot and dirt
    const g = c.createLinearGradient(0, half * 0.74, 0, half);
    g.addColorStop(0, 'rgba(60,50,40,0)');
    g.addColorStop(1, 'rgba(60,50,40,.26)');
    c.fillStyle = g;
    c.fillRect(0, half * 0.74, W, half * 0.26);
    c.restore();
  }
}
/** Cabin windows lit from inside at night. */
export function paintGlow(c: C2, W: number, H: number, D: Dims) {
  const { S, L, nose, tail } = D;
  c.fillStyle = '#000';
  c.fillRect(0, 0, W, H);
  if (S.windows === 'none' || S.windows === 'light') return;
  const big = S.windows === 'big';
  c.fillStyle = '#ffd9a0';
  for (const side of [1, -1]) for (let m = tail * 0.92, i = 0; m < L - nose * 1.08; m += S.pitch, i++) { if ((i * 7) % 5 === 0 && !big) continue; const x = (m / L) * W, w = ((big ? 0.4 : 0.22) / L) * W; c.fillRect((side > 0 ? x : W - x) - w / 2, (side > 0 ? 0 : H / 2) + (76 / 180) * (H / 2), w, H * 0.022); }
}
