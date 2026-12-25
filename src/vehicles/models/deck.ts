import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { T } from '@/core/i18n';
import { clamp, lerp } from '@/core/math';
import type { Telemetry } from '@/core/types';
import type { Kit, V3 } from '@/engine/Geo';
import type { ActionId } from '@/input/bindings';
import type { AircraftSpec } from '../catalog';
import type { ModelBuilder } from './common';
import type { Dims } from './shapes';
import { paintFace, type Plate } from './instruments';

/** A seated person, kept simple: torso, neck, head, hair (0 short, 1 bun, 2 long), legs. `y` is the top of the seat cushion, `f` the way they face. */
export function person(k: Kit, x: number, y: number, z: number, f: 1 | -1, o: { shirt: string; skin: string; hair: string; legs: string; arms?: boolean; style?: number }) {
  const B = k.to(o.shirt), S = k.to(o.skin), L = k.to(o.legs);
  B.loft([[0.0, 0.17, 0.12], [0.2, 0.18, 0.12], [0.4, 0.2, 0.11], [0.47, 0.12, 0.08], [0.5, 0.06, 0.06]].map(([h, w, d]) => Array.from({ length: 8 }, (_, j): V3 => { const a = (j / 8) * 6.2832; return [x + Math.cos(a) * w, y + h, z - f * (0.06 + h * 0.18) + Math.sin(a) * d]; })), { capEnd: true });
  const hz = z - f * 0.12, hy = y + 0.65, H = k.to(o.hair), cap: [number, number][] = [], low = o.style === 2 ? -0.75 : 0.06;
  S.tube([[x, y + 0.44, z - f * 0.14], [x, y + 0.58, hz]], 0.052, 7, false);
  S.sphere([x, hy, hz], 0.094, 10, 1.22);
  // Hair covers the top and the back of the head and leaves the face free
  for (let i = 0; i <= 3; i++) { const a = low + (i / 3) * (Math.PI / 2 - low); cap.push([Math.max(0, Math.cos(a)) * 0.101, Math.sin(a) * 0.101 * 1.22]); }
  H.lathe(cap, x, hz - f * (o.style === 2 ? 0.028 : 0.014), 10, hy + 0.012, -1);
  if (o.style === 1) H.sphere([x, hy + 0.11, hz - f * 0.06], 0.05, 8);
  for (const s of [-1, 1]) { L.beam([x + s * 0.09, y + 0.07, z], [x + s * 0.1, y + 0.06, z + f * 0.42], 0.13, 0.12); L.beam([x + s * 0.1, y + 0.04, z + f * 0.42], [x + s * 0.1, y - 0.4, z + f * 0.4], 0.1, 0.1); if (o.arms) { B.beam([x + s * 0.2, y + 0.42, z - f * 0.12], [x + s * 0.23, y + 0.18, z + f * 0.02], 0.085); S.beam([x + s * 0.23, y + 0.18, z + f * 0.02], [x + s * 0.17, y + 0.16, z + f * 0.26], 0.065); } }
}

export type Knob = 'hdg' | 'alt' | 'spd' | 'vs';
/** A control that can be clicked in the cockpit. */
export interface HotSpot {
  p: V3;
  r: number;
  label: string;
  act?: ActionId;
  knob?: [Knob, number];
}
export interface Deck {
  eye: V3;
  spots: HotSpot[];
  /** Printed main panel: frames, labels and screws around the instruments. */
  face: (c: CanvasRenderingContext2D, W: number, H: number) => void;
  update(dt: number, t: Telemetry, ctl: { pitch: number; roll: number; yaw: number }): void;
}
type Kind = AircraftSpec['deck'];
/** Colours of the panels by family: grey-blue, brown, dark grey... */
export const DECK_COLORS: Record<Kind, { panel: string; dark: string; seat: string; trim: string }> = {
  side: { panel: '#54676f', dark: '#23292d', seat: '#2d3a48', trim: '#6d7f86' },
  yoke: { panel: '#6f5c4b', dark: '#231f1c', seat: '#5b534c', trim: '#a08f7a' },
  glass: { panel: '#3e4246', dark: '#17191b', seat: '#4a4540', trim: '#c3bba9' },
  wheel: { panel: '#4b4a48', dark: '#1c1b1b', seat: '#4a4540', trim: '#b7ad9b' },
  prop: { panel: '#5c6264', dark: '#222526', seat: '#33403b', trim: '#74797b' },
  business: { panel: '#393c41', dark: '#1a1b1e', seat: '#7a5f47', trim: '#6a4a30' },
  light: { panel: '#4d5054', dark: '#1f2224', seat: '#8a6f52', trim: '#9a8f7b' },
  fighter: { panel: '#3a4046', dark: '#1d2124', seat: '#2b3138', trim: '#50575d' },
};

/** Eye point of the pilot, from the shape of the nose. */
export function pilotEye(D: Dims): V3 {
  const { S, L, zN, nose } = D;
  if (S.windows === 'light') return S.engine === 'nose' ? [-0.27, 0.55, zN - L * 0.31] : [-0.31, 0.53, zN - L * 0.315];
  if (S.body) return [-0.4, 0.69, zN - L * 0.255];
  const z = zN - nose * 0.47, a = D.at(z);
  return [-Math.min(0.53, a.w * 0.34), a.y + a.h * 0.38, z];
}

/**
 * Builds a flight deck around the pilot's eyes. Every family has its own arrangement: side sticks and tables, yokes,
 * propeller levers, a sober business panel or a small touring panel. Names of the moving parts start with 'deck'.
 */
export function buildDeck(b: ModelBuilder, D: Dims, kind: Kind, home: TransformNode): Deck {
  const { S, s } = D, eye = pilotEye(D), [ex, ey, ez] = eye, px = -ex, light = kind === 'light', small = light || !!S.body, k = b.part('deck', [0, 0, 0], home).k, spots: HotSpot[] = [], stick = kind === 'side' || kind === 'glass', modern = kind === 'glass' || kind === 'wheel', plates: Plate[] = [];
  const hw = Math.min(D.at(ez).w * 0.95, 1.95), q = clamp(hw / 1.75, 0.5, 1), P = k.to('panel'), K = k.to('panelD'), Tm = k.to('trim'), N = k.to('knob'), M = k.to('mark');
  const yT = ey - (small ? 0.17 : 0.2), zp = ez + (light ? 0.74 : small ? 0.8 : 0.93), H = light ? 0.36 : 0.45, lean = 0.18;
  // Foot of the windshield: the panel and the glareshield stay inside this line, whatever the width of the nose
  const zb = ez + (light ? Math.max(0.86, D.zN - D.L * (S.engine === 'nose' ? 0.2 : 0.21) - ez) : small ? 1.22 : 1.4 * Math.max(q, 0.82)), Ax = hw * (light ? 0.86 : 0.54), Az = zb - 0.17 * q, Cx = hw * (light ? 0.93 : 0.88), Cz = zb - (light ? 0.5 : 0.95) * q;
  const foot = (x: number) => { const a = Math.abs(x); return a < Ax ? lerp(zb, Az, a / Ax) : lerp(Az, Cz, (a - Ax) / (Cx - Ax)); };
  let wP = Math.min(hw * 0.94, light ? 0.6 : 1.12);
  while (wP > 0.4 && foot(wP) < zp + 0.01) wP -= 0.01;
  const zAt = (y: number) => zp - 0.02 + (y - yT) * lean;
  const spot = (p: V3, r: number, label: string, act?: ActionId, knob?: [Knob, number]) => spots.push({ p, r, label, act, knob });

  // --- main panel and glareshield
  (light ? P : k.to('face')).quad([-wP, yT - H, zAt(yT - H)], [wP, yT - H, zAt(yT - H)], [wP, yT, zAt(yT)], [-wP, yT, zAt(yT)], [0, 0.2, -1]);
  const plate = (x: number, y: number, w: number, h: number, label = '') => plates.push({ x: (x + wP) / (2 * wP), y: y / H, w: w / (2 * wP), h: h / H, label });
  P.quad([-wP, yT - H, zAt(yT - H)], [-wP, yT - H, zp + 0.1], [wP, yT - H, zp + 0.1], [wP, yT - H, zAt(yT - H)], [0, -1, 0]);
  const gl = (x: number) => (light ? 0.02 : 0.03) * (1 - Math.pow(x / wP, 2)), G: V3[][] = [];
  for (let i = 0; i <= 12; i++) { const x = lerp(-wP - 0.02, wP + 0.02, i / 12), u = gl(x), zf = Math.max(zp - 0.02, foot(x) - 0.01); G.push([[x, yT + u - 0.012, zp - 0.14], [x, yT + u + 0.012, zp - 0.13], [x, yT + u + 0.02, zf], [x, yT - 0.03, zf], [x, yT - 0.012, zp - 0.05]]); }
  K.loft(G, { flat: false, capStart: true, capEnd: true });
  const screen = (mat: string, x: number, y: number, w: number, h: number) => {
    const z0 = zAt(yT - y - h / 2) - 0.006, z1 = zAt(yT - y + h / 2) - 0.006, o = kind === 'yoke' ? 0.016 : modern ? 0.006 : 0.012;
    plate(x, y, w + 0.05, h + 0.045);
    K.quad([x - w / 2 - o, yT - y - h / 2 - o, z0 + 0.003], [x + w / 2 + o, yT - y - h / 2 - o, z0 + 0.003], [x + w / 2 + o, yT - y + h / 2 + o, z1 + 0.003], [x - w / 2 - o, yT - y + h / 2 + o, z1 + 0.003], [0, 0.2, -1]);
    k.to(mat).quad([x - w / 2, yT - y - h / 2, z0], [x + w / 2, yT - y - h / 2, z0], [x + w / 2, yT - y + h / 2, z1], [x - w / 2, yT - y + h / 2, z1], [0, 0.2, -1], [0, 0, 1, 1]);
    if (mat.startsWith('scrNd')) spot([x, yT - y, z0], w * 0.5, T('Navigation map'), 'map');
  };
  const key = (x: number, y: number, z: number, w = 0.018, h = 0.012, mat = 'knob') => k.to(mat).box(x, y - h / 2, z, w, h, 0.012);
  const dial = (x: number, y: number, r = 0.022) => { const z = zAt(y) - 0.006; K.drum([x, y, z], [x, y, z - 0.004], [[0, r * 1.15], [1, r * 1.15], [1, 0]], 18); M.drum([x, y, z - 0.005], [x, y, z - 0.006], [[0, r], [1, r * 0.93]], 18); M.beam([x, y, z - 0.006], [x + r * 0.6, y + r * 0.45, z - 0.006], 0.003); };

  const gauge = (x: number, y: number, cell: number, w = 0.1) => {
    const z0 = zAt(yT - y - w / 2) - 0.007, z1 = zAt(yT - y + w / 2) - 0.007, u = (cell % 4) / 4, v = cell < 4 ? 0.5 : 0, o = w * 0.07;
    K.quad([x - w / 2 - o, yT - y - w / 2 - o, z0 + 0.003], [x + w / 2 + o, yT - y - w / 2 - o, z0 + 0.003], [x + w / 2 + o, yT - y + w / 2 + o, z1 + 0.003], [x - w / 2 - o, yT - y + w / 2 + o, z1 + 0.003], [0, 0.2, -1]);
    k.to('scrDial').quad([x - w / 2, yT - y - w / 2, z0], [x + w / 2, yT - y - w / 2, z0], [x + w / 2, yT - y + w / 2, z1], [x - w / 2, yT - y + w / 2, z1], [0, 0.2, -1], [u, v, u + 0.25, v + 0.5]);
    K.drum([x, yT - y, z0 - 0.001], [x, yT - y, z0 - 0.009], [[0, w * 0.485], [1, w * 0.485], [1, w * 0.45], [0, w * 0.45]], 26);
    plate(x, y, w + 0.03, w + 0.03);
  };
  // Everything shrinks together in a narrower nose
  const kx = clamp(px / 0.53, 0.74, 1);
  if (kind === 'light') {
    screen('scrPfd', -px, 0.16, 0.25, 0.25); screen('scrNd', 0.02, 0.16, 0.25, 0.25); screen('scrEng', 0.24, 0.16, 0.15, 0.25);
    dial(-px - 0.158, yT - 0.09, 0.025); dial(-px - 0.158, yT - 0.18, 0.025);
    for (let i = 0; i < 9; i++) key(-0.42 + i * 0.045, yT - 0.325, zAt(yT - 0.325) - 0.01, 0.022, 0.02, i % 3 ? 'knob' : 'amber');
  } else if (kind === 'prop') {
    screen('scrPfd', -px - 0.115, 0.165, 0.205, 0.225); screen('scrNd', -px + 0.115, 0.165, 0.205, 0.225); screen('scrEng', 0, 0.165, 0.19, 0.225); screen('scrNd', px - 0.115, 0.165, 0.205, 0.225); screen('scrPfd', px + 0.115, 0.165, 0.205, 0.225);
    dial(-0.15, yT - 0.35, 0.02); dial(0.15, yT - 0.35, 0.02);
  } else if (kind === 'business') {
    screen('scrPfd', -px, 0.17, 0.27, 0.27); screen('scrEng', -0.0, 0.17, 0.21, 0.27); screen('scrNd', px, 0.17, 0.27, 0.27);
    Tm.quad([-wP, yT - H, zAt(yT - H) - 0.004], [wP, yT - H, zAt(yT - H) - 0.004], [wP, yT - H + 0.07, zAt(yT - H + 0.07) - 0.004], [-wP, yT - H + 0.07, zAt(yT - H + 0.07) - 0.004], [0, 0.2, -1]);
  } else if (kind === 'yoke') {
    // Two stacked tubes in front of each pilot between round dials, stand-by column, two engine screens in the middle
    for (const o of [-1, 1]) {
      const X = o * px;
      screen('scrPfd', X, 0.115, 0.2 * kx, 0.18); screen('scrNd', X, 0.325, 0.2 * kx, 0.18);
      [0, 3, 4].forEach((g, i) => gauge(X - 0.17 * kx, 0.085 + i * 0.118, g, 0.098 * kx));
      [1, 2, 7].forEach((g, i) => gauge(X + 0.17 * kx, 0.085 + i * 0.118, g, 0.098 * kx));
    }
    [6, 0, 1].forEach((g, i) => gauge(-px + 0.292 * kx, 0.085 + i * 0.118, g, 0.098 * kx));
    screen('scrEng', -0.012, 0.115, 0.2 * kx, 0.18); screen('scrSys', -0.012, 0.325, 0.2 * kx, 0.18);
    gauge(0.162 * kx, 0.085, 5, 0.085 * kx);
    for (const [x, y] of [[-0.012 - 0.03, 0.222], [-0.012 + 0.03, 0.222], [px - 0.04, 0.222], [-px - 0.04, 0.222]]) for (let i = 0; i < 2; i++) key(x + i * 0.028, yT - y, zAt(yT - y) - 0.006, 0.022, 0.012, i ? 'knob' : 'amber');
  } else if (modern) {
    // Four wide displays side by side, a slim centre column with the stand-by horizon and the gear lever
    const w = 0.33 * kx, h = 0.222;
    screen('scrPfdW', -px - 0.03 * kx, 0.155, w, h); screen('scrNdW', -px + 0.313 * kx, 0.155, w, h);
    screen('scrEngW', px - 0.313 * kx, 0.155, w, h); screen('scrPfdW', px + 0.03 * kx, 0.155, w, h);
    gauge(0, 0.075, 6, 0.066);
    Tm.box(0, yT - 0.034, zAt(yT - 0.034) - 0.012, wP * 1.96, 0.007, 0.012); Tm.box(0, yT - 0.284, zAt(yT - 0.284) - 0.016, wP * 1.96, 0.009, 0.03);
    k.to('ambient').box(0, yT - 0.04, zAt(yT - 0.04) - 0.02, wP * 1.7, 0.004, 0.006);
    // Air outlets and speakers under the displays
    for (const o of [-1, 1]) for (const x of [0.2, 0.46, 0.72]) if (x < wP - 0.08) for (let i = 0; i < 4; i++) K.box(o * x, yT - 0.33 - i * 0.02, zAt(yT - 0.34) - 0.006, 0.15, 0.009, 0.008);
  } else {
    screen('scrPfd', -px - 0.118, 0.16, 0.208, 0.208); screen('scrNd', -px + 0.118, 0.16, 0.208, 0.208); screen('scrEng', 0, 0.16, 0.2, 0.208); screen('scrNd', px - 0.118, 0.16, 0.208, 0.208); screen('scrPfd', px + 0.118, 0.16, 0.208, 0.208);
    gauge(-0.178, 0.1, 6, 0.075); gauge(-0.178, 0.205, 4, 0.075); gauge(0.178, 0.075, 7, 0.06);
    for (const o of [-1, 1]) for (let i = 0; i < 5; i++) key(o * (px - 0.1 + i * 0.05), yT - 0.3, zAt(yT - 0.3) - 0.008, 0.03, 0.02, i === 2 ? 'amber' : 'knob');
  }

  // --- autopilot panel on the glareshield
  {
    const w = light ? 0.36 : 0.62, y = yT + 0.012 + gl(0), h = light ? 0.05 : 0.075, z = zp - 0.15, cx = light ? 0.02 : 0;
    P.box(cx, y - 0.005, z + 0.045, w + 0.04, h + 0.012, 0.09);
    k.to('scrMcp').quad([cx - w / 2, y + h * 0.42, z - 0.001], [cx + w / 2, y + h * 0.42, z - 0.001], [cx + w / 2, y + h * 0.98, z - 0.001], [cx - w / 2, y + h * 0.98, z - 0.001], [0, 0, -1], [0, 0, 1, 1]);
    (['spd', 'hdg', 'alt', 'vs'] as Knob[]).forEach((n, i) => {
      const x = cx - w / 2 + (w * (i + 0.5)) / 5, r = light ? 0.009 : 0.012;
      k.to(kind === 'yoke' ? 'cream' : 'knob').drum([x, y + h * 0.2, z + 0.004], [x, y + h * 0.2, z - 0.022], [[0, r], [0.9, r * 0.9], [1, 0]], 12);
      const l = { spd: T('Speed'), hdg: T('Heading'), alt: T('Altitude'), vs: T('Vertical speed') }[n];
      spot([x - 0.022, y + h * 0.35, z], 0.026, `${l} −`, undefined, [n, -1]);
      spot([x + 0.022, y + h * 0.35, z], 0.026, `${l} +`, undefined, [n, 1]);
    });
    const bx = cx + w / 2 - w * 0.1;
    k.to('green').box(bx - 0.026, y + h * 0.08, z - 0.004, 0.03, h * 0.26, 0.012); k.to('amber').box(bx + 0.026, y + h * 0.08, z - 0.004, 0.03, h * 0.26, 0.012);
    spot([bx - 0.026, y + h * 0.2, z], 0.03, T('Autopilot'), 'autopilot'); spot([bx + 0.026, y + h * 0.2, z], 0.03, T('Approach mode'), 'approach');
    if (!light) for (const o of [-1, 1]) {
      const X = cx + o * (w / 2 + 0.135), Z = z + 0.012;
      P.box(X, y - 0.005, Z + 0.04, 0.2, h * 0.9, 0.08);
      K.quad([X - 0.085, y + h * 0.4, Z - 0.001], [X + 0.085, y + h * 0.4, Z - 0.001], [X + 0.085, y + h * 0.78, Z - 0.001], [X - 0.085, y + h * 0.78, Z - 0.001], [0, 0, -1]);
      for (const q of [-0.045, 0.045]) { k.to('scrMcp').quad([X + q - 0.032, y + h * 0.44, Z - 0.003], [X + q + 0.032, y + h * 0.44, Z - 0.003], [X + q + 0.032, y + h * 0.74, Z - 0.003], [X + q - 0.032, y + h * 0.74, Z - 0.003], [0, 0, -1], q < 0 ? [0.8, 0, 1, 0.75] : [0.2, 0, 0.4, 0.75]); k.to(kind === 'yoke' ? 'cream' : 'knob').drum([X + q, y + h * 0.18, Z + 0.004], [X + q, y + h * 0.18, Z - 0.02], [[0, 0.012], [0.9, 0.011], [1, 0]], 12); }
      key(X, y + h * 0.24, Z - 0.004, 0.02, 0.014, 'amber');
      for (let i = 0; i < 3; i++) if (w / 2 + 0.27 + i * 0.05 < wP) key(cx + o * (w / 2 + 0.27 + i * 0.05), y + 0.03, z + 0.05, 0.034, 0.024, i === 0 ? 'amber' : i === 1 ? 'red' : 'knob');
    }
  }

  // --- landing gear lever, warning lights, small keys
  const gearAt: V3 = [light ? 0.36 : modern ? 0 : kind === 'yoke' ? 0.162 * kx : 0.165, yT - (light ? 0.3 : modern ? 0.215 : 0.27), zAt(yT - 0.27) - 0.01], move: Record<string, TransformNode> = {};
  const part = (n: string, at: V3, build: (q: Kit) => void) => { const p = b.part('deck' + n, at, n.startsWith('Yoke') && !small ? move['Col' + n.slice(4)] : home); build(p.k); move[n] = p.node; };
  if (!s.fixedGear) { part('Gear', gearAt, (g) => { g.to('knob').beam([0, 0, 0], [0, 0, -0.07], 0.012); g.to('white2').drum([-0.012, 0, -0.08], [0.012, 0, -0.08], [[0, 0], [0, 0.024], [1, 0.024], [1, 0]], 14); }); spot([gearAt[0], gearAt[1], gearAt[2] - 0.06], 0.05, T('Landing gear'), 'gear'); }
  for (let i = 0; i < 3; i++) k.to('green').box(gearAt[0] - 0.02 + i * 0.02, gearAt[1] + 0.055, zAt(gearAt[1] + 0.055) - 0.005, 0.013, 0.013, 0.006);
  k.to('amber').box(-px, yT - 0.022, zAt(yT - 0.022) - 0.006, 0.03, 0.018, 0.006); k.to('red').box(-px - 0.05, yT - 0.022, zAt(yT - 0.022) - 0.006, 0.03, 0.018, 0.006);

  const n0 = s.engines;
  // --- pedestal with thrust, flaps, speed brake and engine switches
  const yP = yT - (light ? 0.33 : small ? 0.4 : 0.54), wq = light ? 0.1 : small ? 0.13 : Math.min(0.265, px - 0.245), zq = ez + (light ? 0.6 : small ? 0.55 : 0.5);
  if (light) {
    P.box(0, yT - H - 0.28, zq + 0.1, 0.2, 0.3, 0.16);
    part('Thr', [0.02, yT - H + 0.02, zAt(yT - H) - 0.01], (g) => { g.to('steel').tube([[0, 0, 0.06], [0, 0, -0.07]], 0.005, 6); g.to('knob').drum([0, 0, -0.07], [0, 0, -0.095], [[0, 0.01], [0.2, 0.019], [0.9, 0.019], [1, 0]], 12); });
    k.to('red').drum([0.09, yT - H + 0.02, zAt(yT - H) - 0.03], [0.09, yT - H + 0.02, zAt(yT - H) - 0.05], [[0, 0.008], [0.2, 0.015], [0.9, 0.015], [1, 0]], 12);
    spot([0.02, yT - H + 0.02, zp - 0.1], 0.05, T('Full thrust'), 'afterburner');
    part('Flap', [0.19, yT - H + 0.03, zAt(yT - H) - 0.01], (g) => { g.to('white2').box(0, -0.008, -0.03, 0.035, 0.016, 0.05); });
    spot([0.19, yT - H + 0.06, zp - 0.1], 0.03, T('Flaps up'), 'flapsUp'); spot([0.19, yT - H, zp - 0.1], 0.03, T('Flaps down'), 'flapsDown');
    const eng: V3 = [-px - 0.16, yT - 0.3, zAt(yT - 0.3) - 0.01]; k.to('red').box(eng[0], eng[1] - 0.012, eng[2], 0.03, 0.024, 0.012); spot(eng, 0.035, T('Engine start'), 'engine');
    const lt: V3 = [-0.42 + 5 * 0.045, yT - 0.325, zAt(yT - 0.325) - 0.01]; spot(lt, 0.03, T('Lights'), 'lights');
    const pb: V3 = [-0.42 + 1 * 0.045, yT - 0.325, zAt(yT - 0.325) - 0.01]; spot(pb, 0.03, T('Parking brake'), 'parkingBrake');
    spot([0.24, yT - 0.32, zp - 0.02], 0.04, T('Radio'), 'radio');
  } else {
    P.loft([[[-wq - 0.02, yP, zq + 0.3], [wq + 0.02, yP, zq + 0.3], [wq + 0.02, yP - 0.6, zq + 0.3], [-wq - 0.02, yP - 0.6, zq + 0.3]], [[-wq - 0.02, yP, ez - 0.35], [wq + 0.02, yP, ez - 0.35], [wq + 0.02, yP - 0.6, ez - 0.35], [-wq - 0.02, yP - 0.6, ez - 0.35]]], { flat: true, capStart: true, capEnd: true });
    if (small) P.quad([-wq, yT - H, zAt(yT - H)], [wq, yT - H, zAt(yT - H)], [wq, yP, zq + 0.18], [-wq, yP, zq + 0.18], [0, 0.6, -1]);
    else {
      // Sloping part with the flight management units, then the printed radio and trim panels
      const zA = zAt(yT - H) - 0.004, zB = zq + 0.13, yA = yT - H + 0.005, at = (u: number, l = 0.004): [number, number] => [lerp(yP, yA, u) + l, lerp(zB, zA, u) - l * 0.4], W2 = wq + 0.02;
      P.quad([-W2, yA, zA], [W2, yA, zA], [W2, yP, zB], [-W2, yP, zB], [0, 0.8, -1]);
      for (const o of [-1, 1]) P.quad([o * W2, yA, zA], [o * W2, yP, zB], [o * W2, yP - 0.5, zB], [o * W2, yP - 0.5, zA], [o, 0, 0]);
      const unit = (mat: string, x: number, w: number, u0: number, u1: number) => { const [ya, za] = at(u0), [yb, zb2] = at(u1); K.quad([x - w / 2 - 0.007, ya - 0.004, za - 0.008], [x + w / 2 + 0.007, ya - 0.004, za - 0.008], [x + w / 2 + 0.007, yb - 0.001, zb2 + 0.006], [x - w / 2 - 0.007, yb - 0.001, zb2 + 0.006], [0, 0.8, -1]); k.to(mat).quad([x - w / 2, ya, za], [x + w / 2, ya, za], [x + w / 2, yb, zb2], [x - w / 2, yb, zb2], [0, 0.8, -1], [0, 0, 1, 1]); };
      if (modern) { unit('scrSys', -wq * 0.5, wq * 0.94, 0.12, 0.97); unit('scrCdu', wq * 0.5, wq * 0.94, 0.12, 0.97); }
      else for (const o of [-1, 1]) unit('scrCdu', o * wq * 0.66, wq * 0.62, 0.03, 0.97);
      k.to('ped').quad([-wq, yP + 0.002, ez - 0.35], [wq, yP + 0.002, ez - 0.35], [wq, yP + 0.002, zq + 0.12], [-wq, yP + 0.002, zq + 0.12], [0, 1, 0], [0, 0, 1, 1]);
      // Cursor balls, trim wheels, fire handles and the handset
      if (modern) for (const o of [-1, 1]) { K.cyl(o * wq * 0.68, yP, zq - 0.02, 0.036, 0.016, 20); K.sphere([o * wq * 0.68, yP + 0.016, zq - 0.02], 0.024, 14, 0.7); }
      else if (kind === 'yoke') for (const o of [-1, 1]) { K.drum([o * 0.093, yP - 0.02, zq + 0.03], [o * 0.107, yP - 0.02, zq + 0.03], [[0, 0], [0, 0.1], [1, 0.1], [1, 0]], 30); k.to('white2').drum([o * 0.1 - 0.0075, yP - 0.02, zq + 0.03], [o * 0.1 + 0.0075, yP - 0.02, zq + 0.03], [[0, 0.092], [0, 0.096], [1, 0.096], [1, 0.092]], 30); }
      for (let i = 0; i < Math.min(2, s.engines); i++) k.to('red').box((i - 0.5) * 0.05, yP + 0.002, zq - 0.175, 0.026, 0.02, 0.045);
      K.tube([[-0.05, yP + 0.03, ez - 0.3], [0.05, yP + 0.03, ez - 0.3]], 0.016, 8); for (const o of [-1, 1]) K.sphere([o * 0.055, yP + 0.022, ez - 0.3], 0.024, 10, 0.8);
      if (kind === 'yoke') { const g = k.to('white2'); for (let i = 0; i < n0; i++) g.tube([[(i - (n0 - 1) / 2) * 0.05 - 0.018, yP + 0.0, zq - 0.09], [(i - (n0 - 1) / 2) * 0.05 + 0.018, yP + 0.0, zq - 0.09]], 0.008, 6); }
    }
    const n = s.engines, eq = Math.min(small ? 0.036 : 0.05, 0.13 / n);
    part('Thr', [0, yP - 0.05, zq + 0.06], (g) => { for (let i = 0; i < n; i++) { const x = (i - (n - 1) / 2) * eq * 1.25; g.to('panelD').beam([x, 0, 0], [x, 0.17, 0], eq * 0.32, 0.03); if (small || kind === 'side') g.to(small ? 'white2' : 'panelD').box(x, 0.155, -0.005, eq, 0.045, 0.05); else { g.to('white2').drum([x - eq * 0.55, 0.17, -0.004], [x + eq * 0.55, 0.17, -0.004], [[0, 0], [0, 0.022], [0.08, 0.026], [0.92, 0.026], [1, 0.022], [1, 0]], 14); g.to('steel').beam([x, 0.1, 0.02], [x, 0.215, 0.035], eq * 0.2, 0.012); g.to('white2').box(x, 0.21, 0.035, eq * 0.62, 0.02, 0.022); } } });
    spot([0, yP + 0.13, zq + 0.06], 0.075, T('Full thrust'), 'afterburner');
    if (s.power === 'turboprop') part('Cond', [0.07 + n * 0.012, yP - 0.05, zq + 0.06], (g) => { for (let i = 0; i < n; i++) { g.to('steel').beam([i * 0.03, 0, 0], [i * 0.03, 0.14, 0], 0.01); g.to('red').box(i * 0.03, 0.135, 0, 0.022, 0.03, 0.03); } });
    part('Flap', [wq * 0.82, yP - 0.03, zq], (g) => { g.to('steel').beam([0, 0, 0], [0, 0.1, 0], 0.01, 0.02); g.to('white2').box(0, 0.095, 0, 0.045, 0.022, 0.03); });
    spot([wq * 0.82, yP + 0.08, zq + 0.07], 0.045, T('Flaps up'), 'flapsUp'); spot([wq * 0.82, yP + 0.08, zq - 0.03], 0.045, T('Flaps down'), 'flapsDown');
    part('Spd', [-wq * 0.82, yP - 0.03, zq], (g) => { g.to('steel').beam([0, 0, 0], [0, 0.1, 0], 0.01, 0.02); g.to(kind === 'yoke' || modern ? 'white2' : 'knob').box(0, 0.095, 0, 0.032, 0.028, 0.055); });
    spot([-wq * 0.82, yP + 0.07, zq], 0.055, T('Speed brake'), 'spoilers');
    for (let i = 0; i < n; i++) { const x = (i - (n - 1) / 2) * 0.05; k.to('steel').box(x, yP, zq - 0.09, 0.014, 0.035, 0.014); }
    spot([0, yP + 0.03, zq - 0.09], 0.05, s.engines > 1 ? T('Engine start') : T('Engine start'), 'engine');
    // Radio panels with their own displays, then the brake handle
    for (const x of small ? [-0.09, 0.09] : [-wq * 0.6, wq * 0.6]) { const z = ez + (small ? 0.1 : 0.12); K.quad([x - 0.075, yP + 0.003, z - 0.08], [x + 0.075, yP + 0.003, z - 0.08], [x + 0.075, yP + 0.003, z + 0.08], [x - 0.075, yP + 0.003, z + 0.08], [0, 1, 0]); k.to('scrMcp').quad([x - 0.06, yP + 0.005, z + 0.03], [x + 0.06, yP + 0.005, z + 0.03], [x + 0.06, yP + 0.005, z + 0.065], [x - 0.06, yP + 0.005, z + 0.065], [0, 1, 0], [0.8, 0, 1, 1]); for (let i = 0; i < 8; i++) N.cyl(x - 0.052 + (i % 4) * 0.035, yP + 0.003, z - 0.05 + Math.floor(i / 4) * 0.04, 0.008, 0.012, 8); spot([x, yP + 0.01, z], 0.07, T('Radio'), x < 0 ? 'radio' : 'comms'); }
    part('Park', [0.02, yP + 0.01, ez - 0.16], (g) => { g.to('red').beam([-0.03, 0.01, 0], [0.03, 0.01, 0], 0.018, 0.02); g.to('steel').cyl(0, -0.01, 0, 0.012, 0.02, 10); });
    spot([0.02, yP + 0.02, ez - 0.16], 0.055, T('Parking brake'), 'parkingBrake');
  }

  // --- controls, pedals, seats
  for (const o of [-1, 1]) {
    const x = o * px, floor = ey - (small ? 1.02 : 1.16);
    if (stick) {
      const X = o * Math.min(hw - 0.16, px + 0.36);
      P.box(X, floor, ez + 0.24, 0.24, 0.66, 0.95);
      Tm.box(X, floor + 0.66, ez + 0.06, 0.2, 0.05, 0.36);
      part('Stick' + o, [X, floor + 0.67, ez + 0.42], (g) => { g.to('panelD').drum([0, 0, 0], [0, 0.03, 0], [[0, 0.05], [1, 0.03]], 14); g.to('panelD').tube([[0, 0.02, 0], [0, 0.09, 0.005], [0, 0.16, -0.01]], [0.016, 0.019, 0.022], 9); g.to('red').box(-o * 0.012, 0.15, -0.026, 0.01, 0.012, 0.01); });
      // Folding table under the main panel
      Tm.box(x, yT - H - 0.05, zp - 0.12, 0.38, 0.015, 0.2);
    } else {
      const big = !light && !small;
      if (big) part('Col' + o, [x, floor, ez + 0.66], (g) => { g.to('panelD').tube([[0, 0, 0], [0, 0.42, -0.02], [0, yT - 0.4 - floor, -0.09]], [0.045, 0.034, 0.03], 10); g.to('panelD').cyl(0, 0, 0, 0.09, 0.05, 14); });
      part('Yoke' + o, big ? [0, yT - 0.385 - floor, -0.115] : [x, light ? yT - H * 0.62 : yT - 0.34, light ? zp - 0.03 : ez + 0.52], (g) => {
        if (big) {
          const Y = g.to('panelD');
          Y.drum([0, -0.012, 0.04], [0, -0.012, -0.03], [[0, 0.03], [0.4, 0.046], [0.85, 0.042], [1, 0]], 16);
          for (const h of [-1, 1]) { Y.tube([[0, -0.015, 0], [h * 0.06, -0.034, -0.004], [h * 0.115, -0.036, -0.008], [h * 0.152, -0.01, -0.012], [h * 0.162, 0.04, -0.016], [h * 0.152, 0.092, -0.022], [h * 0.128, 0.125, -0.028]], [0.024, 0.017, 0.016, 0.0165, 0.018, 0.0185, 0.016], 10); g.to('steel').drum([h * 0.133, 0.118, -0.036], [h * 0.133, 0.118, -0.045], [[0, 0.011], [1, 0.009], [1, 0]], 10); g.to('red').box(h * 0.158, 0.06, -0.04, 0.01, 0.014, 0.008); }
          // Check-list on its clip board
          Y.quad([-0.052, -0.112, -0.052], [0.052, -0.112, -0.052], [0.052, 0.07, -0.036], [-0.052, 0.07, -0.036], [0, 0.1, -1]);
          g.to('card').quad([-0.047, -0.107, -0.054], [0.047, -0.107, -0.054], [0.047, 0.052, -0.04], [-0.047, 0.052, -0.04], [0, 0.1, -1], [0, 0, 1, 1]);
          Y.box(0, 0.05, -0.045, 0.1, 0.028, 0.02);
          return;
        }
        const Y = g.to('panelD'), w = light ? 0.13 : 0.16;
        if (light) Y.tube([[0, 0, 0.12], [0, 0, -0.16]], 0.013, 8); else Y.tube([[0, -0.55, 0.12], [0, -0.02, 0.0]], 0.028, 9);
        const z = light ? -0.17 : 0;
        Y.tube([[-w, 0.09, z], [-w * 1.04, 0.0, z], [-w * 0.7, -0.045, z], [0, -0.03, z], [w * 0.7, -0.045, z], [w * 1.04, 0.0, z], [w, 0.09, z]], 0.014, 8);
        Y.box(0, -0.055, z, 0.1, 0.06, 0.035); g.to('red').box(-w, 0.085, z, 0.012, 0.012, 0.03);
      });
    }
    part('Ped' + o, [x, floor + 0.14, ez + (light ? 0.92 : 1.02) * (small ? 0.9 : 1)], (g) => { for (const w of [-0.09, 0.09]) { g.to('steel').box(w, -0.02, 0, 0.085, 0.15, 0.02); g.to('panelD').beam([w, 0.02, 0.0], [w, -0.14, 0.14], 0.015); } });
    const z = ez - 0.16, C = k.to('seat');
    C.box(x, floor + 0.3, z + 0.12, 0.46, 0.13, 0.46); C.slab([x, floor + 0.42, z - 0.1], [x, floor + 1.0, z - 0.24], 0.45, 0.1); C.slab([x, floor + 1.02, z - 0.23], [x, floor + 1.2, z - 0.26], 0.25, 0.08);
    if (!light) { const w = k.to('sheep'); w.box(x, floor + 0.425, z + 0.13, 0.42, 0.022, 0.42); w.slab([x, floor + 0.46, z - 0.052], [x, floor + 0.96, z - 0.178], 0.41, 0.03); for (const h of [-1, 1]) { Tm.beam([x + h * 0.27, floor + 0.64, z - 0.12], [x + h * 0.27, floor + 0.62, z + 0.2], 0.05, 0.04); } }
    P.box(x, floor, z + 0.1, 0.3, 0.3, 0.3);
    if (o > 0) person(k, x, floor + 0.43, z + 0.06, 1, { shirt: 'shirt', skin: 'skin1', hair: 'hair', legs: 'paxNavy', arms: true });
  }

  // --- windshield, side windows, walls and ceiling
  const F = k.to('frame'), sill = ey - (small ? 0.15 : 0.19), top = ey + (light ? 0.24 : small ? 0.3 : 0.4), zt = light ? ez + 0.02 : zb - 0.55 * q, zi = Math.min(zb - 1.9 * q, ez - (small ? 0.62 : 0.5)), t0 = small ? 0.045 : 0.065;
  // Light aircraft have one wide windshield without posts in the middle
  if (!light) F.beam([0, sill, zb], [0, top, zt], t0, 0.07);
  for (const o of [-1, 1]) {
    const A: V3 = [o * Ax, sill, Az], B: V3 = [o * hw * 0.45, top, zt - 0.08 * q], C: V3 = [o * Cx, sill, Cz], E: V3 = [o * hw * (light ? 0.8 : 0.68), top, zt - (light ? 0.12 : 0.5) * q], I: V3 = [o * hw * 0.95, sill, zi], J: V3 = [o * hw * 0.74, top, zi];
    if (!light) F.beam(A, B, t0, 0.09);
    F.beam(C, E, light ? 0.034 : t0 * 1.3, light ? 0.05 : 0.11);
    // Lower front and side walls, behind the pedals
    K.quad([0, sill, zb], A, [A[0], ey - 1.2, A[2]], [0, ey - 1.2, zb], [0, 0, -1]); (small ? K : P).quad(A, C, [C[0], ey - 1.2, C[2]], [A[0], ey - 1.2, A[2]], [-o, 0, -0.5]); F.beam(I, J, t0 * 1.6, 0.2);
    F.beam([0, sill, zb], A, 0.05, 0.08); F.beam(A, C, 0.05, 0.08); F.beam(C, I, 0.05, 0.08); F.beam([0, top, zt], B, 0.05, 0.08); F.beam(B, E, 0.05, 0.08); F.beam(E, J, 0.05, 0.08);
    F.quad(C, I, [I[0], ey - 1.2, I[2]], [C[0], ey - 1.2, C[2]], [-o, 0, 0]);
    F.quad([0, top, zt], B, [o * hw * 0.42, top + 0.1 * q, I[2]], [0, top + 0.13 * q, I[2]], [0, -1, 0]);
    F.quad(B, E, J, [o * hw * 0.42, top + 0.1 * q, I[2]], [0, -1, 0]);
    // Back wall with the cabin door in the middle
    F.quad([o * 0.32, ey - 1.2, I[2] - 0.02], [o * hw, ey - 1.2, I[2] - 0.02], [o * hw, top + 0.16, I[2] - 0.02], [o * 0.32, top + 0.16, I[2] - 0.02], [0, 0, 1]);
    if (!light) for (let i = 0; i < 40; i++) key(o * (0.42 + (i % 8) * 0.06), top - 0.12 - Math.floor(i / 8) * 0.07, I[2] + 0.0, 0.016, 0.022);
    F.quad([-hw * 0.95, ey - 1.18, zb], [hw * 0.95, ey - 1.18, zb], [hw * 0.95, ey - 1.18, I[2]], [-hw * 0.95, ey - 1.18, I[2]], [0, 1, 0]);
  }
  Tm.quad([-0.32, ey - 1.2, zi - 0.025], [0.32, ey - 1.2, zi - 0.025], [0.32, top + 0.16, zi - 0.025], [-0.32, top + 0.16, zi - 0.025], [0, 0, 1]);

  // --- overhead panel
  if (!light) {
    const w = small ? 0.22 : 0.34, z0 = zt - 0.12, z1 = zt - (small ? 0.42 : 0.72), y = top - 0.02;
    if (!small) { P.box(0, y + 0.028, (z0 + z1) / 2, w * 2 + 0.07, 0.02, z0 - z1 + 0.07); for (const h of [-1, 1]) F.beam([h * w * 1.06, y - 0.024, z0], [h * w * 1.06, y + 0.056, z1], 0.03, 0.04); }
    k.to('ovh').quad([-w, y - 0.02, z0], [w, y - 0.02, z0], [w, y + 0.06, z1], [-w, y + 0.06, z1], [0, -1, -0.12], [0, 0, 1, 1]);
    const rows = small ? 4 : 8, cols = small ? 6 : 10;
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) { const u = (j + 0.5) / rows, x = lerp(-w * 0.88, w * 0.88, i / (cols - 1)), Y = lerp(y - 0.02, y + 0.06, u) - 0.012, Z = lerp(z0, z1, u), g = (i * 7 + j * 13) % 9; k.to(g === 0 ? 'amber' : g === 4 ? 'green' : g === 7 ? 'steel' : 'knob').box(x, Y + (g === 7 ? -0.012 : 0.0), Z, g === 7 ? 0.007 : 0.017, g === 7 ? 0.026 : 0.012, g === 7 ? 0.007 : 0.014); }
    spot([-w * 0.5, y, lerp(z0, z1, 0.2)], 0.08, T('Lights'), 'lights'); spot([w * 0.5, y, lerp(z0, z1, 0.2)], 0.08, T('Engine start'), 'engine');
    k.to('glow').box(0, top + 0.06, z1 - 0.12, 0.3, 0.012, 0.05);
  }
  // Bonnet of the nose engine or nose cone in front of the windshield
  if (S.body) {
    const rings = D.stations.filter((o) => o.z > zb - 0.3).map((o) => Array.from({ length: 19 }, (_, j): V3 => { const a = -1.75 + (j / 18) * 3.5, e = 2 / o.e, sn = Math.sin(a), cs = Math.cos(a); return [Math.sign(sn) * Math.pow(Math.abs(sn), e) * o.w, o.y + Math.sign(cs) * Math.pow(Math.abs(cs), e) * o.h, o.z]; }));
    k.to('hood').loft(rings, { closed: false });
  }

  const gearK = { v: 1 };
  return {
    eye, spots,
    face: (c, W, Hh) => paintFace(c, W, Hh, DECK_COLORS[kind].panel, kind === 'yoke', plates),
    update(dt, t, c) {
      const m = (n: string) => move[n], e = Math.min(1, dt * 12);
      gearK.v += ((t.gear > 0.5 ? 1 : 0) - gearK.v) * e;
      if (m('Gear')) m('Gear').rotation.x = lerp(0.45, -0.45, gearK.v);
      if (light) m('Thr').position.z = zAt(yT - H) - 0.01 + lerp(-0.02, 0.05, t.throttle); else m('Thr').rotation.x = lerp(-0.62, 0.62, t.throttle);
      if (m('Cond')) m('Cond').rotation.x = t.engines.some((q2) => q2.running) ? 0.4 : -0.5;
      const f = t.flaps / Math.max(1, t.flapSteps);
      if (light) m('Flap').position.y = yT - H + lerp(0.06, 0, f); else m('Flap').rotation.x = lerp(0.6, -0.7, f);
      if (m('Spd')) m('Spd').rotation.x = lerp(0.55, -0.6, t.spoilers);
      if (m('Park')) m('Park').rotation.y = t.parkingBrake ? 1.4 : 0;
      for (const o of [-1, 1]) {
        const y = m('Yoke' + o), st = m('Stick' + o), p = m('Ped' + o);
        if (y) { y.rotation.z += (-c.roll * 0.9 - y.rotation.z) * e; const col = m('Col' + o); if (col) col.rotation.x += (-c.pitch * 0.13 - col.rotation.x) * e; else if (light) { const z = zp - 0.03 - c.pitch * 0.07; y.position.z += (z - y.position.z) * e; } else y.rotation.x += (-c.pitch * 0.16 - y.rotation.x) * e; }
        if (st && o < 0) { st.rotation.z += (-c.roll * 0.32 - st.rotation.z) * e; st.rotation.x += (-c.pitch * 0.28 - st.rotation.x) * e; }
        if (p) p.rotation.y += (c.yaw * 0.25 - p.rotation.y) * e;
      }
    },
  };
}
