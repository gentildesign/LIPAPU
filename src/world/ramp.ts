import type { V3 } from '@/engine/Geo';
import { Baked, type Style } from '@/engine/Baked';

/** Airport ground service vehicles; generic shapes, no brand. They face +z and stand on y = 0. */
export type RampKind = 'stairs' | 'fuel' | 'tug' | 'belt';
/** Height of the platform of the passenger stairs, and distance from the middle of the vehicle to its front edge. */
export const STAIRS = { top: 3.4, reach: 4.55 }, BELT = { reach: 4.3 };

const PAINT: Style = { c: '#ffffff', mix: 1, r: 0.38, m: 0.1 }, GLASS: Style = { c: '#3f4d57', r: 0.1, m: 0.8 }, DARK: Style = { c: '#1a1c1f', r: 0.8 }, STEEL: Style = { c: '#9aa0a3', r: 0.45, m: 0.6 }, WHITE: Style = { c: '#e9ebea', r: 0.45 }, RUBBER: Style = { c: '#26282a', r: 0.95 }, AMBER: Style = { c: '#d97a12', r: 0.4 };
const BAGS: Style[] = ['#7d2f2a', '#23405e', '#3d3f42', '#8a6a3c', '#2f5a45'].map((c) => ({ c, r: 0.85 }));

function wheel(b: Baked, x: number, z: number, r: number, w: number, steer = 0) {
  const rig: [number, number, number, number] = [x, r, z, steer], a: V3 = [x - w / 2, r, z], c: V3 = [x + w / 2, r, z];
  b.to({ ...RUBBER, rig }).drum(a, c, [[0, 0], [0, r * 0.9], [0.15, r], [0.85, r], [1, r * 0.9], [1, 0]], 14);
  for (const [p, q] of [[a, c], [c, a]]) b.to({ ...STEEL, rig }).drum(p, q, [[-0.03, 0], [-0.03, r * 0.55], [0.1, r * 0.55]], 10);
}
/** Forward-control lorry cab whose nose is at `z1`. */
function cab(b: Baked, z1: number, w: number, y0: number, h: number, d: number) {
  b.to(PAINT).box(0, y0, z1 - d / 2, w, h * 0.52, d);
  b.to(GLASS).box(0, y0 + h * 0.52, z1 - d / 2 - 0.05, w * 0.95, h * 0.38, d * 0.88);
  b.to(PAINT).box(0, y0 + h * 0.9, z1 - d / 2 - 0.05, w * 0.97, h * 0.1, d * 0.92);
  b.to(DARK).box(0, y0 - 0.12, z1 + 0.03, w, 0.28, 0.12);
  for (const s of [-1, 1]) b.to({ c: '#e6ecef', r: 0.15, id: 1 }).box(s * w * 0.36, y0 + 0.2, z1 + 0.02, 0.28, 0.16, 0.06);
  b.to(AMBER).cyl(w * 0.28, y0 + h, z1 - d / 2, 0.09, 0.2, 8);
}

const cache = new Map<RampKind, Baked>();
export function buildRamp(kind: RampKind): Baked {
  const hit = cache.get(kind);
  if (hit) return hit;
  const b = new Baked();
  if (kind === 'stairs') {
    b.to(DARK).box(0, 0.48, -0.3, 1.9, 0.3, 7.4);
    cab(b, 2.6, 1.9, 0.62, 1.45, 1.5);
    for (const z of [1.75, -2.6]) for (const s of [-1, 1]) wheel(b, s * 0.86, z, 0.38, 0.28, z > 0 ? 1 : 0);
    // Flight of steps, two solid sides with handrails and the platform against the door
    const N = 17, z0 = -4.1, z1 = 3.1, y0 = 0.35, y1 = STAIRS.top;
    for (let i = 0; i < N; i++) { const t = i / (N - 1), z = z0 + (z1 - z0) * t, y = y0 + (y1 - y0) * t; b.to(STEEL).box(0, y - 0.06, z, 1.5, 0.06, 0.42); }
    for (const s of [-1, 1]) {
      const W = b.to(WHITE);
      W.quad([s * 0.8, y0 - 0.25, z0 - 0.2], [s * 0.8, y1 - 0.25, z1], [s * 0.8, y1 + 0.55, z1], [s * 0.8, y0 + 0.55, z0 - 0.2], [s, 0, 0]);
      W.quad([s * 0.77, y0 - 0.25, z0 - 0.2], [s * 0.77, y1 - 0.25, z1], [s * 0.77, y1 + 0.55, z1], [s * 0.77, y0 + 0.55, z0 - 0.2], [-s, 0, 0]);
      b.to(PAINT).quad([s * 0.81, y0 - 0.25, z0 - 0.2], [s * 0.81, y1 - 0.25, z1], [s * 0.81, y1 - 0.02, z1], [s * 0.81, y0 - 0.02, z0 - 0.2], [s, 0, 0]);
      const R = b.to(STEEL);
      R.beam([s * 0.79, y0 + 0.95, z0 - 0.15], [s * 0.79, y1 + 1.05, z1], 0.05);
      R.beam([s * 0.79, y1 + 1.05, z1], [s * 0.79, y1 + 1.05, STAIRS.reach], 0.05);
      for (let k = 0; k <= 5; k++) { const t = k / 5; R.beam([s * 0.79, y0 + 0.5 + (y1 - y0) * t, z0 + (z1 - z0) * t], [s * 0.79, y0 + 0.97 + (y1 - y0) * t, z0 + (z1 - z0) * t], 0.04); }
      b.to(WHITE).box(s * 0.79, y1 - 0.1, (z1 + STAIRS.reach) / 2, 0.05, 0.75, STAIRS.reach - z1);
      // Scissor legs under the flight
      R.beam([s * 0.7, 0.75, -1.6], [s * 0.7, y0 + (y1 - y0) * 0.86, 2.0], 0.12);
      R.beam([s * 0.7, 0.75, 0.6], [s * 0.7, y0 + (y1 - y0) * 0.5, -0.5], 0.12);
    }
    b.to(STEEL).box(0, y1 - 0.12, (z1 + STAIRS.reach) / 2, 1.6, 0.12, STAIRS.reach - z1);
    b.to(RUBBER).box(0, y1 - 0.16, STAIRS.reach + 0.05, 1.7, 0.2, 0.12);
  } else if (kind === 'fuel') {
    b.to(DARK).box(0, 0.62, -0.4, 1.1, 0.3, 8.2);
    cab(b, 4.4, 2.35, 0.75, 2.0, 1.9);
    b.to(PAINT).drum([0, 2.0, -4.3], [0, 2.0, 2.2], [[0, 0], [0.015, 0.75], [0.05, 1.08], [0.95, 1.08], [0.985, 0.75], [1, 0]], 22);
    b.to({ c: '#ffffff', mix: 2, r: 0.4 }).drum([0, 2.0, -1.4], [0, 2.0, -0.6], [[0, 1.09], [1, 1.09]], 22);
    b.to(STEEL).box(0, 3.05, -1, 0.7, 0.08, 5.2);
    for (const s of [-1, 1]) { b.to(WHITE).box(s * 1.05, 0.72, -1.6, 0.35, 0.7, 2.6); b.to(DARK).drum([s * 1.0, 1.1, 1.2], [s * 1.25, 1.1, 1.2], [[0, 0], [0, 0.42], [1, 0.42], [1, 0]], 14); }
    for (const [z, st] of [[3.2, 1], [-1.9, 0], [-3.2, 0]]) for (const s of [-1, 1]) wheel(b, s * 1.02, z, 0.5, st ? 0.3 : 0.5, st);
  } else if (kind === 'tug') {
    b.to(PAINT).box(0, 0.42, 4.4, 1.35, 0.5, 2.5);
    b.to(DARK).box(0, 0.92, 4.0, 1.0, 0.45, 0.6);
    for (const s of [-1, 1]) { b.to(STEEL).beam([s * 0.6, 0.9, 3.4], [s * 0.6, 1.95, 3.4], 0.06); b.to(STEEL).beam([s * 0.6, 0.9, 4.7], [s * 0.6, 1.95, 4.6], 0.06); for (const z of [3.65, 5.2]) wheel(b, s * 0.62, z, 0.3, 0.2, z > 4 ? 1 : 0); }
    b.to(PAINT).box(0, 1.95, 4.0, 1.35, 0.07, 1.6);
    // Three baggage carts
    for (let k = 0; k < 3; k++) {
      const z = 1.3 - k * 3.0;
      b.to(DARK).box(0, 0.42, z, 1.45, 0.1, 2.5);
      b.to(STEEL).beam([0, 0.42, z + 1.2], [0, 0.42, z + 1.9], 0.07);
      for (const s of [-1, 1]) { for (const o of [-0.85, 0.85]) wheel(b, s * 0.6, z + o, 0.2, 0.14); for (const o of [-1.2, 1.2]) b.to(STEEL).beam([s * 0.7, 0.5, z + o], [s * 0.7, 1.75, z + o], 0.05); }
      b.to({ c: '#ffffff', mix: 2, r: 0.7 }).box(0, 1.75, z, 1.55, 0.06, 2.6);
      for (let i = 0; i < 8; i++) if ((i * 7 + k * 5) % 9 > 1) b.to(BAGS[(i + k * 2) % 5]).box((i % 2 ? 0.33 : -0.33), 0.52 + (i > 3 ? 0.42 : 0), z - 0.75 + ((i >> 1) % 2) * 0.95 + (i > 3 ? 0.15 : 0), 0.56, 0.38, 0.74);
    }
  } else {
    b.to(PAINT).box(0, 0.4, -0.4, 1.7, 0.5, 6.2);
    b.to(DARK).box(-0.5, 0.9, 0.9, 0.6, 0.45, 0.6);
    for (const s of [-1, 1]) for (const z of [-2.6, 1.9]) wheel(b, s * 0.78, z, 0.34, 0.24, z > 0 ? 1 : 0);
    const A: V3 = [0.35, 0.95, -4.0], C: V3 = [0.35, 2.35, BELT.reach];
    b.to(WHITE).beam([A[0], A[1] - 0.12, A[2]], [C[0], C[1] - 0.12, C[2]], 0.95, 0.24);
    b.to(RUBBER).beam([A[0], A[1] + 0.02, A[2]], [C[0], C[1] + 0.02, C[2]], 0.66, 0.05);
    for (const s of [-1, 1]) b.to(STEEL).beam([A[0] + s * 0.46, A[1] + 0.55, A[2] + 0.6], [C[0] + s * 0.46, C[1] + 0.5, C[2] - 0.3], 0.04);
    b.to(STEEL).beam([0.35, 0.8, 0.4], [0.35, 1.75, 1.9], 0.12);
    b.to(BAGS[1]).box(0.35, 1.62, 0.6, 0.5, 0.35, 0.7);
    b.to(BAGS[0]).box(0.35, 1.3, -1.5, 0.45, 0.35, 0.62);
  }
  cache.set(kind, b);
  return b;
}
