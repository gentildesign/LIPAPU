import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { hash1, lerp } from '@/core/math';
import type { Kit, V3 } from '@/engine/Geo';
import type { ModelBuilder } from './common';
import type { Dims } from './shapes';

export interface CabinInfo {
  /** Standing in the aisle: position across, eye height, first and last row. */
  x: number;
  y: number;
  z0: number;
  z1: number;
  /** Window seat: position across and eye height. */
  seat: { x: number; y: number } | null;
}
const SHIRTS = ['paxWhite', 'paxBlue', 'paxRed', 'paxGreen', 'paxGold', 'paxNavy', 'paxGrey'], SKINS = ['skin1', 'skin2', 'skin3', 'skin1', 'skin2'];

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

/** Passenger cabin or cargo hold, drawn only when the camera is inside. */
export function buildCabin(b: ModelBuilder, D: Dims, home: TransformNode): CabinInfo | null {
  const { S, L, zN, zT, nose, tail } = D, r = S.r, cargo = S.windows === 'none';
  if (!S.seats.length && !cargo) return null;
  const k = b.part('cabin', [0, 0, 0], home).k, mid = D.at((zN + zT) / 2), h = mid.h, w = mid.w * 0.955, y0 = mid.y, small = r < 1.2;
  const fl = y0 - (small ? h * 0.72 : r > 2.4 ? r * 0.24 : r * 0.33), roof = y0 + Math.min(h * 0.93, fl - y0 + (small ? 1.5 : 2.12)), X = (y: number) => w * Math.sqrt(Math.max(0.02, 1 - Math.pow((y - y0) / (h * 0.96), 2)));
  // Rows between the front and rear galleys; long cabins are closed by a curtain after thirty rows
  const zF = zN - nose * (S.body ? 1.32 : 1.18), zR = Math.max(zT + tail * 0.95, zF - 31 * S.rowPitch), W = k.to('wall'), F = k.to('carpet');
  F.quad([-X(fl), fl, zR], [X(fl), fl, zR], [X(fl), fl, zF], [-X(fl), fl, zF], [0, 1, 0]);

  if (cargo) {
    // Main deck with containers on rollers
    for (const s of [-1, 1]) for (let i = 0; i < 7; i++) { const a = -0.9 + (i / 7) * 2.35, c = a + 2.35 / 7, p = (q: number, z: number): V3 => [s * w * Math.cos(q), y0 + h * 0.95 * Math.sin(q), z]; W.quad(p(a, zR), p(a, zF), p(c, zF), p(c, zR), [-s * Math.cos(a), -Math.sin(a), 0]); }
    for (let z = zR; z < zF; z += 1.05) for (const s of [-1, 1]) k.to('steel').tube(Array.from({ length: 9 }, (_, i): V3 => { const a = -0.6 + (i / 8) * 2.15; return [s * w * 0.985 * Math.cos(a), y0 + h * 0.935 * Math.sin(a), z]; }), 0.045, 5);
    for (let z = zF - 1.6, i = 0; z > zR + 1.5; z -= 3.35, i++) for (const s of [-1, 1]) {
      if (hash1(i * 5 + s) < 0.16) continue;
      const x = s * 1.36, m = ['uldA', 'uldB', 'uldC'][Math.floor(hash1(i * 3 + s * 2 + 9) * 3)], H = 2.35;
      k.to(m).loft([0, 1].map((e): V3[] => { const Z = z - 1.5 + e * 3; return [[x - s * 1.12, fl + 0.12, Z], [x + s * 1.12, fl + 0.12, Z], [x + s * 1.12, fl + H * 0.62, Z], [x + s * 0.5, fl + H, Z], [x - s * 1.12, fl + H, Z]]; }), { flat: true, capStart: true, capEnd: true });
      k.to('steel').box(x, fl + 0.06, z, 2.3, 0.08, 3.1); for (const e of [-1.51, 1.51]) for (const v of [-0.55, 0.55]) k.to('steel').box(x + v, fl + 0.14, z + e, 0.05, H * 0.6, 0.02);
      k.to('label').quad([x - s * 1.125, fl + 1.1, z - 0.5], [x - s * 1.125, fl + 1.1, z + 0.5], [x - s * 1.125, fl + 1.6, z + 0.5], [x - s * 1.125, fl + 1.6, z - 0.5], [-s, 0, 0]);
    }
    W.quad([-w * 0.45, y0 + h * 0.93, zR], [w * 0.45, y0 + h * 0.93, zR], [w * 0.45, y0 + h * 0.93, zF], [-w * 0.45, y0 + h * 0.93, zF], [0, -1, 0]);
    for (let z = zR + 1; z < zF; z += 4) k.to('light').box(0, y0 + h * 0.88, z, 0.9, 0.04, 0.16);
    for (const z of [zF, zR]) W.quad([-w, fl, z], [w, fl, z], [w, y0 + h, z], [-w, y0 + h, z], [0, 0, z === zF ? -1 : 1]);
    return { x: 0, y: fl + 1.65, z0: zF - 1.2, z1: zR + 1.5, seat: null };
  }

  const club = S.rowPitch > 1.5, sw = small ? 0.58 : r > 1.6 ? 0.47 : 0.45, aisle = small ? 0.42 : 0.5, n = S.seats.reduce((a, c) => a + c, 0), span = n * sw + (S.seats.length - 1) * aisle;
  const seats: { x: number; g: number; i: number }[] = [], aisles: number[] = [];
  let cx = -span / 2;
  S.seats.forEach((c, g) => { for (let i = 0; i < c; i++) { seats.push({ x: cx + sw / 2, g, i }); cx += sw; } if (g < S.seats.length - 1) { aisles.push(cx + aisle / 2); cx += aisle; } });

  // --- walls with real openings
  const big = S.windows === 'big', ow = big ? 0.42 : 0.25, oh = big ? 0.32 : 0.36, yc = y0 + h * Math.cos(1.33), a0 = yc - oh / 2, a1 = yc + oh / 2, bin = small ? roof - 0.12 : y0 + h * 0.5;
  for (const s of [-1, 1]) {
    const strip = (ya: number, yb: number, z0: number, z1: number, m = W) => m.quad([s * X(ya), ya, z0], [s * X(ya), ya, z1], [s * X(yb), yb, z1], [s * X(yb), yb, z0], [-s, 0, 0]);
    for (const [p, q] of [[fl, lerp(fl, a0, 0.35)], [lerp(fl, a0, 0.35), lerp(fl, a0, 0.7)], [lerp(fl, a0, 0.7), a0], [a1, lerp(a1, bin, 0.5)], [lerp(a1, bin, 0.5), bin], [bin, lerp(bin, roof, 0.5)], [lerp(bin, roof, 0.5), roof]]) strip(p, q, zR, zF, p === fl ? k.to('dado') : W);
    let z = zR;
    // Same window positions as on the outside
    for (let m = tail * 0.92; m < L - nose * 1.08; m += S.pitch) {
      const c = zT + m, e0 = c - ow / 2, e1 = c + ow / 2;
      if (e0 < zR + 0.1 || e1 > zF - 0.1) continue;
      strip(a0, a1, z, e0);
      const o = 0.07, xi = s * X(a0), xj = s * X(a1), R = k.to('reveal');
      R.quad([xi, a0, e0], [xi, a0, e1], [xi + s * o, a0 + 0.02, e1 - 0.02], [xi + s * o, a0 + 0.02, e0 + 0.02], [0, 1, 0]); R.quad([xj, a1, e0], [xj, a1, e1], [xj + s * o, a1 - 0.02, e1 - 0.02], [xj + s * o, a1 - 0.02, e0 + 0.02], [0, -1, 0]);
      R.quad([xi, a0, e0], [xj, a1, e0], [xj + s * o, a1 - 0.02, e0 + 0.02], [xi + s * o, a0 + 0.02, e0 + 0.02], [0, 0, 1]); R.quad([xi, a0, e1], [xj, a1, e1], [xj + s * o, a1 - 0.02, e1 - 0.02], [xi + s * o, a0 + 0.02, e1 - 0.02], [0, 0, -1]);
      // A few blinds are half closed
      if (hash1(m * 3.7 + s) > 0.8) R.quad([xj + s * o * 0.6, a1, e0], [xj + s * o * 0.6, a1, e1], [xj + s * o * 0.6, lerp(a1, a0, 0.45), e1], [xj + s * o * 0.6, lerp(a1, a0, 0.45), e0], [-s, 0, 0]);
      z = e1;
    }
    strip(a0, a1, z, zF);
  }
  // --- overhead lockers, vents, reading lights and ceiling
  const len = zF - zR, door = small ? 0 : 1.05;
  if (!small) {
    const loc = (xo: number, xi: number, yb: number, yt: number, dir: number) => {
      const sec = (z: number): V3[] => [[xo, yb + 0.05, z], [xi + dir * 0.1, yb, z], [xi, yb + 0.07, z], [xi + dir * 0.03, yb + (yt - yb) * 0.6, z], [xi + dir * 0.14, yt, z], [xo, yt, z]];
      for (let z = zR; z < zF - 0.2; z += door) k.to('bin').loft([sec(z + 0.012), sec(Math.min(zF, z + door - 0.012))], { flat: false, crease: 0.7, capStart: true, capEnd: true });
      for (let z = zR + door / 2; z < zF; z += door) k.to('trimC').box(xi - dir * 0.005, yb + 0.09, z, 0.02, 0.025, 0.12);
    };
    const dx = r > 2.4 ? 0.62 : r > 1.6 ? 0.55 : 0.38;
    for (const s of [-1, 1]) loc(s * X(bin), s * (X(bin) - dx), bin, Math.min(roof - 0.04, bin + 0.44), s);
    if (S.seats.length > 2) for (const s of [-1, 1]) loc(0, s * 0.55, bin + 0.08, Math.min(roof - 0.04, bin + 0.5), -s);
  }
  const cxw = X(roof) * 1.01;
  k.to('ceil').quad([-cxw, roof, zR], [cxw, roof, zR], [cxw, roof, zF], [-cxw, roof, zF], [0, -1, 0]);
  if (small) for (const s of [-1, 1]) k.to('ceil').quad([s * X(bin), bin, zR], [s * X(bin), bin, zF], [s * cxw, roof, zF], [s * cxw, roof, zR], [-s, -0.6, 0]);
  for (const a of aisles) for (let z = zR + 0.4; z < zF - 0.6; z += 1.5) k.to('light').box(a, roof - 0.015, z + 0.55, small ? 0.05 : 0.22, 0.012, 1.1);
  for (const s of [-1, 1]) if (!small) k.to('mood').quad([s * (X(bin) - 0.02), bin - 0.02, zR], [s * (X(bin) - 0.02), bin - 0.02, zF], [s * (X(bin) - 0.1), bin - 0.01, zF], [s * (X(bin) - 0.1), bin - 0.01, zR], [0, -1, 0]);

  // --- seats and passengers
  const rows = Math.floor((len - (small ? 0.5 : 1.7)) / S.rowPitch), first = zF - (small ? 0.75 : 1.55);
  for (let i = 0; i < rows; i++) {
    const z = first - i * S.rowPitch - 0.25;
    for (const q of seats) {
      const f: 1 | -1 = club && i % 2 === 0 ? -1 : 1, lux = small || i < (r > 2.4 ? 3 : 2), C = k.to(small ? 'leather' : lux ? 'seatLux' : 'seatC'), y = fl + 0.42, sW = sw * (small ? 0.86 : 0.94), H = small ? 0.72 : 0.7;
      C.box(q.x, y - 0.12, z + f * 0.02, sW, small ? 0.16 : 0.12, 0.46);
      C.slab([q.x, y, z - f * 0.2], [q.x, y + H, z - f * 0.34], sW, small ? 0.15 : 0.09);
      k.to(small ? 'leather' : 'linen').slab([q.x, y + H * 0.76, z - f * 0.3], [q.x, y + H * 1.0, z - f * 0.335], sW * 0.7, small ? 0.17 : 0.11);
      k.to('trimC').box(q.x, fl, z, sW * 0.7, 0.3, 0.05);
      k.to('trimC').beam([q.x - sw / 2, y + 0.19, z - f * 0.22], [q.x - sw / 2, y + 0.19, z + f * 0.2], 0.045, 0.04);
      if (q.i === S.seats[q.g] - 1) k.to('trimC').beam([q.x + sw / 2, y + 0.19, z - f * 0.22], [q.x + sw / 2, y + 0.19, z + f * 0.2], 0.045, 0.04);
      if (!small) {
        // Table, screen and pocket on the back of the seat
        k.to('trimC').slab([q.x, y + 0.2, z - 0.31], [q.x, y + 0.42, z - 0.345], sW * 0.8, 0.02);
        if (r > 2.4) k.to(hash1(i * 13 + q.x * 7) > 0.45 ? 'ife' : 'ifeOff').quad([q.x + 0.12, y + 0.46, z - 0.352], [q.x - 0.12, y + 0.46, z - 0.352], [q.x - 0.12, y + 0.6, z - 0.378], [q.x + 0.12, y + 0.6, z - 0.378], [0, 0, -1]);
      }
      const hs = hash1(i * 31 + q.x * 17 + 5);
      if (hs < (small ? 0.55 : 0.78)) person(k, q.x, y, z, f, { shirt: SHIRTS[Math.floor(hash1(i * 7 + q.x * 29) * SHIRTS.length)], skin: SKINS[Math.floor(hash1(i * 11 + q.x * 3) * SKINS.length)], hair: hash1(i + q.x * 41) > 0.86 ? 'hairG' : 'hair', legs: hash1(i * 3 + q.x) > 0.5 ? 'paxNavy' : 'paxGrey', style: Math.floor(hash1(i * 19 + q.x * 13) * 4) % 3 });
    }
    // Service unit above each group: vents, lights, signs
    if (!small) S.seats.forEach((_, g) => { const G = seats.filter((q) => q.g === g), xm = G.reduce((a, q) => a + q.x, 0) / G.length, yb = bin - 0.012 + (g > 0 && g < S.seats.length - 1 ? 0.08 : 0), xs = Math.sign(xm) * Math.min(Math.abs(xm), X(bin) - 0.32); for (const o of [-0.12, 0, 0.12]) k.to('knob').cyl(xs + o, yb - 0.012, z + 0.18, 0.018, 0.014, 8); k.to(i % 4 === 1 ? 'light' : 'trimC').box(xs, yb - 0.006, z + 0.05, 0.06, 0.008, 0.04); k.to('sign').box(xs, yb - 0.01, z - 0.06, 0.09, 0.012, 0.03); });
    if (club && i % 2 === 0 && i + 1 < rows) for (const q of seats) k.to('wood').box(q.x + Math.sign(q.x) * 0.04, fl + 0.66, z - S.rowPitch / 2, 0.5, 0.03, 0.42);
  }
  // --- front and rear: partitions, doors, exit signs, crew seats
  for (const [z, d] of [[zF, -1], [zR, 1]] as const) {
    for (const s of [-1, 1]) {
      const xi = small ? 0.24 : 0.36;
      // Partition cut to the curve of the wall
      for (let i = 0; i < 8; i++) { const ya = lerp(fl, roof, i / 8), yb = lerp(fl, roof, (i + 1) / 8); W.quad([s * xi, ya, z], [s * X(ya) * 1.02, ya, z], [s * X(yb) * 1.02, yb, z], [s * xi, yb, z], [0, 0, d]); }
      if (!small && z === zF) {
        const X1 = s * X(yc) * 0.985; k.to('doorC').quad([X1, fl + 0.02, z - 1.15], [X1, fl + 0.02, z - 0.3], [s * X(bin) * 0.985, bin, z - 0.3], [s * X(bin) * 0.985, bin, z - 1.15], [-s, 0, 0]);
        k.to('steel').box(X1 - s * 0.05, fl + 1.0, z - 0.72, 0.03, 0.05, 0.3); k.to('exit').box(s * X(bin) * 0.86, bin - 0.1, z - 0.72, 0.03, 0.09, 0.26);
        k.to('trimC').box(s * 0.62, fl + 0.36, z - 0.16, 0.42, 0.06, 0.32); if (s > 0) person(k, 0.62, fl + 0.43, z - 0.2, -1, { shirt: 'crew', skin: 'skin1', hair: 'hair', legs: 'crew', arms: true });
      }
    }
    k.to(z === zF ? 'doorC' : 'curtain').quad([-0.36, fl, z + d * 0.004], [0.36, fl, z + d * 0.004], [0.36, roof, z + d * 0.004], [-0.36, roof, z + d * 0.004], [0, 0, d]);
    k.to('exit').box(0, roof - 0.12, z + d * 0.03, 0.3, 0.09, 0.03);
  }
  const ends = seats.filter((q) => q.x < 0)[0] ?? seats[0];
  return { x: aisles[0] ?? 0, y: fl + (small ? 1.12 : 1.58), z0: first - 0.4, z1: first - (rows - 1.5) * S.rowPitch, seat: { x: ends.x + 0.05, y: fl + 1.13 } };
}
