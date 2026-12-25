import type { V3 } from '@/engine/Geo';
import { Baked, type Style } from '@/engine/Baked';

/** Generic vehicles seen in Kinshasa traffic; shapes are original and carry no brand. */
export type ActorKind = 'sedan' | 'taxi' | 'suv' | 'minibus' | 'truck' | 'moto' | 'bus' | 'tuk' | 'tanker' | 'dumper';
export interface ActorDim {
  len: number;
  wid: number;
  hgt: number;
  wheel: number;
  /** Relative frequency on main roads and small streets. */
  main: number;
  side: number;
  accel: number;
  top: number;
}
export const ACTORS: Record<ActorKind, ActorDim> = {
  sedan: { len: 4.5, wid: 1.76, hgt: 1.45, wheel: 0.31, main: 0.12, side: 0.16, accel: 2.1, top: 19 },
  taxi: { len: 4.3, wid: 1.72, hgt: 1.5, wheel: 0.3, main: 0.21, side: 0.18, accel: 2.1, top: 18 },
  suv: { len: 4.75, wid: 1.9, hgt: 1.8, wheel: 0.37, main: 0.13, side: 0.14, accel: 2.2, top: 20 },
  minibus: { len: 5.3, wid: 1.92, hgt: 2.35, wheel: 0.35, main: 0.19, side: 0.08, accel: 1.6, top: 17 },
  truck: { len: 8.2, wid: 2.45, hgt: 3.2, wheel: 0.5, main: 0.03, side: 0.02, accel: 0.9, top: 14 },
  moto: { len: 2.0, wid: 0.75, hgt: 1.7, wheel: 0.3, main: 0.19, side: 0.32, accel: 2.8, top: 17 },
  bus: { len: 11.5, wid: 2.5, hgt: 3.1, wheel: 0.48, main: 0.03, side: 0, accel: 1.0, top: 15 },
  tuk: { len: 2.9, wid: 1.34, hgt: 1.86, wheel: 0.25, main: 0.06, side: 0.1, accel: 1.5, top: 12 },
  tanker: { len: 9.2, wid: 2.45, hgt: 3.1, wheel: 0.5, main: 0.02, side: 0, accel: 0.8, top: 13 },
  dumper: { len: 7.6, wid: 2.5, hgt: 3.1, wheel: 0.52, main: 0.02, side: 0, accel: 0.85, top: 13 },
};

const PAINT: Style = { c: '#ffffff', mix: 1, r: 0.32, m: 0.25 }, PAINT2: Style = { c: '#ffffff', mix: 2, r: 0.35, m: 0.15 }, GLASS: Style = { c: '#5d6c76', r: 0.09, m: 0.82, id: 6 }, CABIN: Style = { ...GLASS, id: 10 }, DARK: Style = { c: '#17191b', r: 0.75 }, TYRE: Style = { c: '#141414', r: 0.9 }, RIM: Style = { c: '#a9aeb1', r: 0.35, m: 0.85 }, CHROME: Style = { c: '#c9cdd0', r: 0.25, m: 0.9 };
const HEAD: Style = { c: '#e6ecef', r: 0.15, id: 1 }, TAIL: Style = { c: '#7a100c', r: 0.25, id: 2 }, INDL: Style = { c: '#a85a0c', r: 0.3, id: 3 }, INDR: Style = { c: '#a85a0c', r: 0.3, id: 4 }, SIGN: Style = { c: '#f3d14a', r: 0.5, id: 5 };

/** Side profile extruded across the width with a tucked-in cabin: list of [z, y, half width]. */
function hull(b: Baked, st: Style, ring: [number, number, number][][]) {
  b.to(st).loft(ring.map((r) => [...r.map(([z, y, w]): V3 => [w, y, z]), ...[...r].reverse().map(([z, y, w]): V3 => [-w, y, z])]), { flat: true, capStart: true, capEnd: true });
}
function wheels(b: Baked, r: number, w: number, xs: number, zf: number, zr: number[], seg = 14, twin = false) {
  for (const [z, st] of [[zf, 1], ...zr.map((q) => [q, 0])]) for (const s of [-1, 1]) {
    const rig: [number, number, number, number] = [s * xs, r, z, st], ww = twin && !st ? w * 1.8 : w, a: V3 = [s * xs - ww / 2, r, z], c: V3 = [s * xs + ww / 2, r, z];
    b.to({ ...TYRE, rig }).drum(a, c, [[0, r * 0.62], [0.05, r * 0.93], [0.2, r], [0.8, r], [0.95, r * 0.93], [1, r * 0.62]], seg);
    for (const [p, q] of [[a, c], [c, a]]) { const g = b.to({ ...RIM, rig }); g.drum(p, q, [[0.0, r * 0.62], [0.12, r * 0.5], [0.12, 0.0]], 10); }
    for (let i = 0; i < 5; i++) { const t = (i / 5) * 6.283; b.to({ ...DARK, rig }).box(s * (xs + ww / 2 - 0.028), r + Math.cos(t) * r * 0.34 - r * 0.09, z + Math.sin(t) * r * 0.34, 0.012, r * 0.18, r * 0.18); }
  }
}
/** Car with bonnet, glasshouse and boot from a few dimensions. */
function car(o: { L: number; W: number; H: number; belt: number; wr: number; bonnet: number; ws: number; roof: number; back: number; boot: number; ground: number; two?: boolean; seg?: number }): Baked {
  const b = new Baked(), hw = o.W / 2, zf = o.L / 2, zr = -o.L / 2, g = o.ground, bl = o.belt, z1 = zf - o.bonnet, z2 = z1 - o.ws, z3 = z2 - o.roof, z4 = z3 - o.back;
  // Body: cross sections along z, slightly rounded in plan and tumblehome
  const sec = (z: number, w: number, y1: number, yb = g): V3[] => [[w * 0.94, yb, z], [w, yb + 0.16, z], [w, (yb + y1) / 2 + 0.03, z], [w * 0.965, y1 - 0.05, z], [w * 0.88, y1, z], [-w * 0.88, y1, z], [-w * 0.965, y1 - 0.05, z], [-w, (yb + y1) / 2 + 0.03, z], [-w, yb + 0.16, z], [-w * 0.94, yb, z]];
  b.to(PAINT).loft([sec(zf, hw * 0.8, bl - 0.24, g + 0.1), sec(zf - 0.1, hw * 0.92, bl - 0.17, g + 0.02), sec(zf - 0.45, hw * 0.99, bl - 0.11), sec(z1 + 0.05, hw, bl), sec(0, hw, bl), sec(z4, hw, bl), sec(zr + 0.35, hw * 0.985, bl - (o.boot ? 0.02 : 0)), sec(zr + 0.08, hw * 0.92, bl - 0.06, g + 0.05), sec(zr, hw * 0.82, bl - 0.16, g + 0.12)], { capStart: true, capEnd: true, flat: false });
  // Glasshouse
  const tw = hw * 0.76, bw = hw * 0.93, H = o.H;
  const A: V3[] = [[bw, bl - 0.02, z1], [bw, bl - 0.02, z4], [-bw, bl - 0.02, z4], [-bw, bl - 0.02, z1]], T: V3[] = [[tw, H - 0.06, z2], [tw, H - 0.06, z3], [-tw, H - 0.06, z3], [-tw, H - 0.06, z2]];
  b.to(GLASS).loft([A, T], { flat: true });
  b.to(o.two ? PAINT2 : PAINT).loft([T.map(([x, y, z]): V3 => [x * 1.03, y - 0.015, z]), T.map(([x, y, z]): V3 => [x * 0.93, H, z * 0.97 + (z2 + z3) * 0.015])], { flat: false, capEnd: true });
  const P = b.to(PAINT);
  for (const s of [-1, 1]) {
    P.beam([s * bw, bl - 0.02, z1], [s * tw, H - 0.05, z2], 0.06); P.beam([s * bw, bl - 0.02, z4], [s * tw, H - 0.05, z3], 0.09);
    const zm = (z2 + z3) / 2; P.beam([s * bw * 1.0, bl - 0.02, zm], [s * tw * 1.01, H - 0.05, zm], 0.03, 0.08);
    b.to(DARK).box(s * (hw + 0.09), bl + 0.02, z1 - 0.28, 0.18, 0.12, 0.1);
    b.to(DARK).box(s * hw * 1.0, g + 0.02, 0, 0.03, 0.09, o.L * 0.52);
    b.to(HEAD).box(s * hw * 0.68, bl - 0.38, zf - 0.07, hw * 0.4, 0.13, 0.14);
    b.to(TAIL).box(s * hw * 0.72, bl - 0.33, zr + 0.05, hw * 0.32, 0.15, 0.12);
    b.to(s < 0 ? INDL : INDR).box(s * hw * 0.9, bl - 0.37, zf - 0.17, 0.08, 0.11, 0.14);
    b.to(s < 0 ? INDL : INDR).box(s * hw * 0.88, bl - 0.32, zr + 0.13, 0.08, 0.13, 0.12);
    b.to(CHROME).box(s * (hw + 0.005), bl - 0.2, -0.1, 0.02, 0.025, 0.14);
  }
  b.to(DARK).box(0, g + 0.08, zf - 0.02, o.W * 0.62, 0.2, 0.06);
  b.to(DARK).box(0, g + 0.08, zr + 0.02, o.W * 0.7, 0.14, 0.06);
  b.to({ c: '#e7e7e0', r: 0.6 }).box(0, g + 0.3, zr + 0.0, 0.44, 0.1, 0.02);
  b.to(DARK).box(0, g - 0.04, 0, o.W * 0.8, 0.08, o.L * 0.8);
  for (const z of [zf - o.L * 0.19, zr + o.L * 0.19]) for (const s of [-1, 1]) b.to(DARK).drum([s * (hw - 0.22), o.wr, z], [s * (hw + 0.004), o.wr, z], [[0, 0], [0, o.wr * 1.14], [1, o.wr * 1.14], [1, 0]], 20);
  wheels(b, o.wr, 0.2, hw - 0.075, zf - o.L * 0.19, [zr + o.L * 0.19], o.seg);
  return b;
}

/** Cab, chassis and lamps shared by every lorry; `zf` and `zr` are the ends of the vehicle. */
function lorry(b: Baked, zf: number, zr: number) {
  const cab = (z: number, y1: number, w = 1.18): V3[] => [[w, 0.62, z], [w, y1 - 0.12, z], [w * 0.92, y1, z], [-w * 0.92, y1, z], [-w, y1 - 0.12, z], [-w, 0.62, z]];
  b.to(PAINT).loft([cab(zf, 1.5, 1.14), cab(zf - 0.08, 1.75), cab(zf - 0.38, 2.75), cab(zf - 1.8, 2.8)], { flat: true, capStart: true, capEnd: true });
  b.to(GLASS).quad([-1.02, 1.8, zf - 0.07], [1.02, 1.8, zf - 0.07], [0.96, 2.6, zf - 0.31], [-0.96, 2.6, zf - 0.31], [0, 0.2, 1]);
  for (const s of [-1, 1]) {
    b.to(GLASS).quad([s * 1.186, 1.75, zf - 0.38], [s * 1.186, 1.75, zf - 1.35], [s * 1.186, 2.5, zf - 1.35], [s * 1.186, 2.5, zf - 0.5], [s, 0, 0]);
    b.to(HEAD).box(s * 0.85, 0.9, zf - 0.01, 0.36, 0.2, 0.06);
    b.to(TAIL).box(s * 0.95, 0.78, zr, 0.3, 0.14, 0.05);
    b.to(s < 0 ? INDL : INDR).box(s * 1.09, 0.92, zf - 0.04, 0.12, 0.16, 0.08);
    b.to(s < 0 ? INDL : INDR).box(s * 0.68, 0.78, zr, 0.16, 0.14, 0.05);
    b.to(DARK).box(s * 1.36, 1.6, zf - 0.3, 0.14, 0.6, 0.08);
  }
  b.to(DARK).box(0, 0.5, zf - 0.02, 2.3, 0.24, 0.16);
  b.to(DARK).box(0, 0.62, (zf - 1.8 + zr) / 2, 0.9, 0.22, zf - 1.8 - zr);
  plates(b, zf + 0.06, zr, 0.56);
}

const cache = new Map<string, Baked>();
export function buildActor(kind: ActorKind): Baked {
  const hit = cache.get(kind);
  if (hit) return hit;
  const b = make(kind);
  cache.set(kind, b);
  return b;
}
/** Rear and front number plates, and a bumper behind the bodies that have none. */
function plates(b: Baked, zf: number, zr: number, y: number, bumper = 0) {
  const st: Style = { c: '#d9dcd2', r: 0.55 }, ink: Style = { c: '#20304f', r: 0.6 };
  if (bumper) { b.to(DARK).box(0, 0.36, zr - 0.05, bumper, 0.17, 0.12); b.to(DARK).box(0, 0.62, zr - 0.012, 0.014, 1.5, 0.014); }
  for (const [z, s] of [[zr - (bumper ? 0.12 : 0.03), -1], [zf + 0.03, 1]]) { b.to(st).box(0, y, z, 0.48, 0.12, 0.012); for (let i = 0; i < 6; i++) b.to(ink).box(-0.18 + i * 0.072, y + 0.03, z + s * 0.007, 0.04, 0.06, 0.004); }
}
function make(kind: ActorKind): Baked {
  switch (kind) {
    case 'sedan': return car({ L: 4.5, W: 1.76, H: 1.45, belt: 0.95, wr: 0.31, bonnet: 1.05, ws: 0.72, roof: 1.25, back: 0.72, boot: 0.6, ground: 0.24 });
    case 'taxi': {
      const b = car({ L: 4.3, W: 1.72, H: 1.5, belt: 0.98, wr: 0.3, bonnet: 1.0, ws: 0.62, roof: 1.55, back: 0.5, boot: 0.4, ground: 0.24 });
      b.to(SIGN).box(0, 1.49, -0.05, 0.5, 0.15, 0.16);
      for (const s of [-1, 1]) for (let i = 0; i < 14; i++) b.to(DARK).box(s * 0.872, 0.62 + (i % 2) * 0.06, -0.95 + i * 0.14, 0.012, 0.06, 0.14);
      return b;
    }
    case 'suv': return car({ L: 4.75, W: 1.9, H: 1.8, belt: 1.15, wr: 0.37, bonnet: 1.05, ws: 0.55, roof: 2.35, back: 0.3, boot: 0.3, ground: 0.34 });
    case 'minibus': {
      const b = new Baked(), W = 0.96, H = 2.35, zf = 2.65, zr = -2.65, y0 = 0.34;
      const ring = (z: number, w: number, y1: number, yb = y0): V3[] => { const r: V3[] = [[w * 0.97, yb, z], [w, yb + 0.15, z], [w, 1.15, z], [w * 0.95, y1 - 0.22, z], [w * 0.8, y1, z]]; return [...r, ...[...r].reverse().map(([x, y, q]): V3 => [-x, y, q])]; };
      b.to(PAINT).loft([ring(zf - 0.02, W * 0.86, 1.18, y0 + 0.1), ring(zf - 0.18, W * 0.96, 1.36), ring(zf - 0.32, W * 0.98, 1.52), ring(zf - 0.95, W, H - 0.02), ring(0, W, H), ring(zr + 0.18, W, H - 0.02), ring(zr, W * 0.96, H - 0.1, y0 + 0.1)], { flat: true, capStart: true, capEnd: true });
      for (const z of [zf - 0.95, zr + 1.05]) for (const s of [-1, 1]) b.to(DARK).drum([s * (W - 0.2), 0.35, z], [s * (W + 0.005), 0.35, z], [[0, 0], [0, 0.41], [1, 0.41], [1, 0]], 20);
      b.to(GLASS).quad([-W * 0.84, 1.55, zf - 0.27], [W * 0.84, 1.55, zf - 0.27], [W * 0.78, 2.24, zf - 0.81], [-W * 0.78, 2.24, zf - 0.81], [0, 0.3, 1]);
      for (const s of [-1, 1]) {
        for (const [a, c] of [[1.0, 1.72], [-0.02, 0.9], [-1.12, -0.12], [-2.36, -1.22]]) b.to(GLASS).quad([s * (W + 0.006), 1.24, a], [s * (W + 0.006), 1.24, c], [s * (W * 0.955 + 0.006), 1.98, c - (a > 0.9 ? 0.3 : 0)], [s * (W * 0.955 + 0.006), 1.98, a], [s, 0, 0]);
        b.to(PAINT2).box(s * (W + 0.004), 0.92, -0.3, 0.012, 0.12, 4.4);
        b.to(HEAD).box(s * 0.68, 0.86, zf - 0.09, 0.32, 0.18, 0.1);
        b.to(TAIL).box(s * 0.82, 0.95, zr + 0.0, 0.16, 0.34, 0.06);
        b.to(s < 0 ? INDL : INDR).box(s * 0.89, 0.87, zf - 0.14, 0.09, 0.15, 0.14);
        b.to(s < 0 ? INDL : INDR).box(s * 0.82, 1.32, zr + 0.0, 0.16, 0.12, 0.06);
        b.to(DARK).box(s * (W + 0.12), 1.35, zf - 0.72, 0.2, 0.24, 0.08);
      }
      b.to(GLASS).quad([-0.72, 1.3, zr - 0.012], [0.72, 1.3, zr - 0.012], [0.68, 1.98, zr + 0.0], [-0.68, 1.98, zr + 0.0], [0, 0, -1]);
      b.to(DARK).box(0, 0.4, zf, 1.6, 0.18, 0.08);
      // Roof rack with goods
      for (const s of [-1, 1]) b.to(DARK).tube([[s * 0.62, H + 0.12, 1.2], [s * 0.62, H + 0.12, -2.2]], 0.02, 5);
      for (const z of [1.1, 0.1, -0.9, -1.9]) b.to(DARK).box(0, H, z, 1.26, 0.1, 0.03);
      b.to({ c: '#8c6b43', r: 0.95 }).box(0.1, H + 0.1, -0.3, 0.9, 0.34, 0.9); b.to({ c: '#2a5a8a', r: 0.9 }).box(-0.15, H + 0.1, -1.35, 0.8, 0.26, 0.8);
      plates(b, zf + 0.03, zr, 0.4, 1.72);
      wheels(b, 0.35, 0.22, W - 0.085, zf - 0.95, [zr + 1.05]);
      return b;
    }
    case 'truck': {
      const b = new Baked();
      lorry(b, 4.1, -4.1);
      const S = b.to(PAINT2);
      S.box(0, 0.98, -1.05, 2.42, 0.1, 6.15);
      for (const s of [-1, 1]) { S.box(s * 1.2, 1.08, -1.05, 0.05, 1.15, 6.15); for (let i = 0; i < 7; i++) b.to(DARK).box(s * 1.235, 1.0, -3.9 + i * 0.95, 0.04, 1.25, 0.07); }
      S.box(0, 1.08, -4.1, 2.4, 1.15, 0.05); S.box(0, 1.08, 2.0, 2.4, 1.5, 0.05);
      const load = b.to({ c: '#7e6a4c', r: 0.95 });
      for (let i = 0; i < 5; i++) for (let j = 0; j < 2; j++) load.box(-0.55 + j * 1.1, 1.08, -3.4 + i * 1.18, 1.0, 1.1 + ((i * 3 + j) % 3) * 0.3, 1.08, (i - 2) * 0.03);
      for (const s of [-1, 1]) b.to(DARK).drum([s * 0.7, 0.5, 3.05], [s * 1.188, 0.5, 3.05], [[0, 0], [0, 0.6], [1, 0.6], [1, 0]], 20);
      wheels(b, 0.5, 0.28, 1.06, 3.05, [-1.9, -3.1], 14, true);
      return b;
    }
    case 'moto': {
      const b = new Baked(), rig = (z: number, st: number): [number, number, number, number] => [0, 0.3, z, st];
      for (const [z, st] of [[0.64, 1], [-0.62, 0]]) { b.to({ ...TYRE, rig: rig(z, st) }).drum([-0.05, 0.3, z], [0.05, 0.3, z], [[0, 0.21], [0.1, 0.29], [0.5, 0.31], [0.9, 0.29], [1, 0.21]], 16); for (let i = 0; i < 6; i++) { const a = (i / 6) * 6.283; b.to({ ...RIM, rig: rig(z, st) }).beam([0, 0.3, z], [0, 0.3 + Math.cos(a) * 0.22, z + Math.sin(a) * 0.22], 0.02); } }
      b.to(PAINT).loft([[0.1, 0.78, 0.36], [0.17, 0.86, 0.2], [0.15, 0.84, -0.04], [0.09, 0.74, -0.1]].map(([w, y, z]): V3[] => [[w, y - 0.14, z], [w * 0.8, y, z], [-w * 0.8, y, z], [-w, y - 0.14, z]]), { capStart: true, capEnd: true });
      b.to(DARK).box(0, 0.74, -0.42, 0.26, 0.09, 0.78);
      b.to(CHROME).box(0, 0.34, 0.03, 0.26, 0.28, 0.34); b.to(DARK).box(0, 0.42, -0.35, 0.16, 0.3, 0.36);
      for (const s of [-1, 1]) { b.to(CHROME).tube([[s * 0.08, 0.3, 0.64], [s * 0.09, 0.86, 0.42]], 0.02, 6); b.to(CHROME).tube([[s * 0.13, 0.28, 0.1], [s * 0.14, 0.27, -0.72]], 0.035, 7); }
      b.to(DARK).tube([[-0.36, 1.0, 0.3], [-0.12, 0.98, 0.4], [0.12, 0.98, 0.4], [0.36, 1.0, 0.3]], 0.016, 6);
      b.to(HEAD).sphere([0, 0.86, 0.5], 0.08, 10); b.to(TAIL).box(0, 0.76, -0.84, 0.14, 0.07, 0.04); b.to(INDL).box(-0.16, 0.78, 0.46, 0.05, 0.05, 0.05); b.to(INDR).box(0.16, 0.78, 0.46, 0.05, 0.05, 0.05);
      b.to(PAINT2).box(0, 0.56, 0.68, 0.12, 0.05, 0.34); b.to(PAINT2).box(0, 0.62, -0.7, 0.13, 0.05, 0.36);
      rider(b, -0.12, { c: '#23405f', mix: 2 }, true); rider(b, -0.52, { c: '#7a3b2c', r: 0.9 }, false);
      return b;
    }
    case 'tuk': {
      // Keweseki: motor tricycle with a bench under a tarpaulin
      const b = new Baked(), rig = (x: number, z: number, st: number): [number, number, number, number] => [x, 0.25, z, st];
      for (const [x, z, st] of [[0, 1.12, 1], [-0.56, -0.92, 0], [0.56, -0.92, 0]]) { b.to({ ...TYRE, rig: rig(x, z, st) }).drum([x - 0.06, 0.25, z], [x + 0.06, 0.25, z], [[0, 0.16], [0.15, 0.24], [0.5, 0.25], [0.85, 0.24], [1, 0.16]], 14); b.to({ ...RIM, rig: rig(x, z, st) }).drum([x - 0.065, 0.25, z], [x + 0.065, 0.25, z], [[0, 0], [0, 0.15], [1, 0.15], [1, 0]], 10); }
      const sec = (z: number, w: number, y0: number, y1: number): V3[] => [[w, y0, z], [w, y1, z], [-w, y1, z], [-w, y0, z]];
      b.to(PAINT).loft([sec(1.4, 0.2, 0.52, 0.78), sec(1.18, 0.42, 0.46, 0.98), sec(0.78, 0.58, 0.3, 1.02)], { flat: true, capStart: true, capEnd: true });
      b.to(DARK).box(0, 0.26, -0.3, 1.16, 0.08, 2.1);
      b.to(PAINT).loft([sec(-0.42, 0.64, 0.3, 0.72), sec(-1.36, 0.64, 0.36, 0.82), sec(-1.44, 0.58, 0.42, 0.78)], { flat: true, capStart: true, capEnd: true });
      b.to(DARK).box(0, 0.72, -0.8, 1.14, 0.12, 0.44); b.to(DARK).box(0, 0.8, -1.08, 1.14, 0.5, 0.1); b.to(DARK).box(0, 0.6, 0.12, 0.5, 0.14, 0.4);
      b.to(GLASS).quad([-0.52, 1.02, 0.84], [0.52, 1.02, 0.84], [0.48, 1.62, 0.6], [-0.48, 1.62, 0.6], [0, 0.3, 1]);
      for (const s of [-1, 1]) { b.to(PAINT).beam([s * 0.55, 1.0, 0.82], [s * 0.52, 1.72, 0.56], 0.05); b.to(PAINT).beam([s * 0.6, 0.8, -1.32], [s * 0.56, 1.72, -1.24], 0.05); b.to(PAINT).beam([s * 0.6, 0.72, -0.42], [s * 0.56, 1.74, -0.36], 0.04); b.to(HEAD).sphere([s * 0.3, 0.8, 1.2], 0.08, 8); b.to(TAIL).box(s * 0.5, 0.6, -1.44, 0.14, 0.12, 0.04); b.to(s < 0 ? INDL : INDR).box(s * 0.48, 0.92, 1.0, 0.06, 0.06, 0.06); }
      b.to(PAINT2).loft([sec(0.74, 0.55, 1.66, 1.72), sec(0.4, 0.6, 1.7, 1.84), sec(-0.9, 0.62, 1.7, 1.86), sec(-1.34, 0.58, 1.64, 1.76)], { flat: true, capStart: true, capEnd: true });
      b.to(PAINT2).box(0, 1.24, -1.34, 1.14, 0.46, 0.03);
      rider(b, 0.02, { c: '#5b3a2a', r: 0.9 }, true); for (const x of [-0.28, 0.28]) sitter(b, x, -0.84, x < 0 ? '#c9a53a' : '#2f6b8a');
      return b;
    }
    case 'tanker': {
      const b = new Baked(), prof = Array.from({ length: 18 }, (_, i): [number, number] => { const a = (i / 18) * 6.2832; return [Math.cos(a) * 1.16, 1.95 + Math.sin(a) * 0.9]; }), sec = (z: number, k: number): V3[] => prof.map(([x, y]): V3 => [x * k, 1.95 + (y - 1.95) * k, z]);
      lorry(b, 4.6, -4.6);
      b.to(PAINT2).loft([sec(2.45, 0.72), sec(2.3, 1), sec(-4.3, 1), sec(-4.5, 0.72)], { capStart: true, capEnd: true });
      for (const z of [1.2, -0.9, -3]) { b.to(DARK).cyl(0, 2.83, z, 0.24, 0.12, 12); b.to(CHROME).loft([sec(z + 0.75, 1.012), sec(z + 0.69, 1.012)], { flat: true }); }
      b.to(DARK).box(0, 0.98, -1, 1.7, 0.16, 6.9); for (const s of [-1, 1]) b.to(CHROME).box(s * 1.05, 0.72, -0.4, 0.16, 0.34, 2.2);
      for (const s of [-1, 1]) b.to(DARK).drum([s * 0.7, 0.5, 3.55], [s * 1.188, 0.5, 3.55], [[0, 0], [0, 0.6], [1, 0.6], [1, 0]], 16);
      wheels(b, 0.5, 0.28, 1.06, 3.55, [-2.3, -3.5], 14, true);
      return b;
    }
    case 'dumper': {
      const b = new Baked(), sec = (z: number, y0: number, y1: number, w = 1.24): V3[] => [[w * 0.86, y0, z], [w, y1, z], [-w, y1, z], [-w * 0.86, y0, z]];
      lorry(b, 3.8, -3.8);
      b.to(PAINT2).loft([sec(1.75, 1.05, 2.75), sec(-3.3, 1.05, 2.55), sec(-3.8, 1.5, 2.5)], { flat: true, capStart: true, capEnd: true });
      b.to(PAINT2).box(0, 2.7, 2.2, 2.3, 0.1, 1.1);
      for (const s of [-1, 1]) for (let i = 0; i < 6; i++) b.to(PAINT2).box(s * 1.2, 1.1, 1.5 - i * 0.95, 0.12, 1.5, 0.12);
      b.to({ c: '#8a6a45', r: 0.98 }).loft([sec(1.6, 2.5, 2.8, 1.1), sec(-0.9, 2.5, 3.15, 0.95), sec(-3.2, 2.4, 2.6, 1.05)], { flat: true, capStart: true, capEnd: true });
      for (const s of [-1, 1]) b.to(DARK).drum([s * 0.7, 0.52, 2.75], [s * 1.188, 0.52, 2.75], [[0, 0], [0, 0.62], [1, 0.62], [1, 0]], 16);
      wheels(b, 0.52, 0.28, 1.06, 2.75, [-1.5, -2.75], 14, true);
      return b;
    }
    default: {
      const b = new Baked(), hw = 1.25, H = 3.05, zf = 5.75;
      const ring = (z: number, w = hw, y1 = H, y0 = 0.32): V3[] => [[w, y0, z], [w, y1 - 0.25, z], [w - 0.22, y1, z], [-w + 0.22, y1, z], [-w, y1 - 0.25, z], [-w, y0, z]];
      b.to(PAINT).loft([ring(zf, hw * 0.9, H - 0.18, 0.42), ring(zf - 0.16), ring(-zf + 0.1), ring(-zf, hw * 0.96, H - 0.06)], { flat: true, capStart: true, capEnd: true });
      b.to(GLASS).quad([-1.08, 1.12, zf + 0.012], [1.08, 1.12, zf + 0.012], [1.05, 2.5, zf + 0.012], [-1.05, 2.5, zf + 0.012], [0, 0, 1]);
      b.to(GLASS).quad([-0.95, 1.6, -zf - 0.012], [0.95, 1.6, -zf - 0.012], [0.95, 2.4, -zf - 0.012], [-0.95, 2.4, -zf - 0.012], [0, 0, -1]);
      b.to(SIGN).box(0, 2.58, zf - 0.02, 1.7, 0.24, 0.05);
      for (const s of [-1, 1]) {
        for (let i = 0; i < 8; i++) b.to(CABIN).quad([s * (hw + 0.006), 1.05, zf - 0.35 - i * 1.4], [s * (hw + 0.006), 1.05, zf - 1.66 - i * 1.4], [s * (hw + 0.006), 2.45, zf - 1.66 - i * 1.4], [s * (hw + 0.006), 2.45, zf - 0.35 - i * 1.4], [s, 0, 0]);
        b.to(PAINT2).box(s * (hw + 0.003), 0.34, 0, 0.012, 0.36, zf * 2 - 0.5);
        b.to(HEAD).box(s * 0.9, 0.72, zf, 0.4, 0.17, 0.06); b.to(TAIL).box(s * 1.02, 0.95, -zf, 0.2, 0.36, 0.05); b.to(s < 0 ? INDL : INDR).box(s * 1.13, 0.74, zf - 0.03, 0.1, 0.13, 0.08); b.to(s < 0 ? INDL : INDR).box(s * 1.02, 1.36, -zf, 0.2, 0.13, 0.05); b.to(DARK).box(s * (hw + 0.18), 1.7, zf + 0.12, 0.22, 0.42, 0.1);
      }
      for (const s of [-1, 1]) for (const z of [3.1, -2.8]) b.to(DARK).drum([s * (hw - 0.3), 0.48, z], [s * (hw + 0.008), 0.48, z], [[0, 0], [0, 0.58], [1, 0.58], [1, 0]], 20);
      plates(b, zf, -zf, 0.4, 2.3);
      wheels(b, 0.48, 0.28, hw - 0.12, 3.1, [-2.8], 16, true);
      return b;
    }
  }
}

const SKIN: Style = { c: '#4a2c1c', r: 0.7 }, HAIR: Style = { c: '#0d0b0a', r: 0.95 }, SHOE: Style = { c: '#1b1715', r: 0.8 };
/** Seated rider baked into the motorcycle, with a helmet. */
function rider(b: Baked, z: number, top: Style, front: boolean) {
  b.to({ r: 0.9, ...top }).loft([[0.17, 0.84, 0], [0.19, 1.05, 0.02], [0.21, 1.3, 0.07], [0.1, 1.42, 0.08]].map(([w, y, o]) => Array.from({ length: 10 }, (_, j): V3 => { const a = (j / 10) * 6.283; return [Math.cos(a) * w, y, z + o + Math.sin(a) * w * 0.62]; })), { capStart: true, capEnd: true });
  b.to(front ? { c: '#b3261e', r: 0.3 } : { c: '#e8e8e4', r: 0.35 }).sphere([0, 1.58, z + 0.1], 0.14, 12, 1.05); b.to({ c: '#0c1216', r: 0.08 }).sphere([0, 1.57, z + 0.14], 0.115, 10, 0.55);
  b.to(SKIN).cyl(0, 1.38, z + 0.08, 0.055, 0.1, 8);
  for (const s of [-1, 1]) {
    b.to({ r: 0.9, ...top }).tube([[s * 0.21, 1.3, z + 0.06], [s * 0.3, 1.1, z + (front ? 0.2 : 0.12)], [s * (front ? 0.34 : 0.2), 1.02, z + (front ? 0.4 : 0.34)]], [0.055, 0.048, 0.04], 7); b.to(SKIN).sphere([s * (front ? 0.34 : 0.2), 1.02, z + (front ? 0.41 : 0.36)], 0.045, 7);
    b.to({ c: '#26282c', r: 0.9 }).tube([[s * 0.1, 0.84, z + 0.02], [s * 0.2, 0.8, z + 0.36], [s * 0.2, 0.42, z + 0.24]], [0.085, 0.07, 0.05], 8); b.to(SHOE).box(s * 0.2, 0.33, z + 0.28, 0.09, 0.09, 0.24);
  }
}

/** Passenger on a bench, without a rig. */
function sitter(b: Baked, x: number, z: number, top: string) {
  b.to({ c: top, r: 0.9 }).loft([[0.15, 0.82, 0], [0.18, 1.12, -0.03], [0.17, 1.3, -0.05], [0.06, 1.38, -0.05]].map(([w, y, o]) => Array.from({ length: 7 }, (_, j): V3 => { const a = (j / 7) * 6.283; return [x + Math.cos(a) * w, y, z + o + Math.sin(a) * w * 0.65]; })), { capStart: true, capEnd: true });
  b.to(SKIN).sphere([x, 1.49, z - 0.03], 0.1, 8, 1.15); b.to(HAIR).sphere([x, 1.53, z - 0.05], 0.1, 7, 0.9);
  for (const s of [-1, 1]) b.to({ c: '#26303c', r: 0.9 }).tube([[x + s * 0.08, 0.86, z], [x + s * 0.09, 0.86, z + 0.38], [x + s * 0.09, 0.44, z + 0.42]], [0.075, 0.06, 0.05], 6);
}

/** The same vehicles in about a hundred triangles, for everything further than a hundred metres. */
export function buildLite(kind: ActorKind): Baked {
  const b = new Baked(), D = ACTORS[kind], L = D.len / 2, W = D.wid / 2, H = D.hgt;
  const sec = (z: number, w: number, y0: number, y1: number): V3[] => [[w, y0, z], [w, y1, z], [-w, y1, z], [-w, y0, z]], lamps = (y: number, w = W * 0.66) => { for (const s of [-1, 1]) { b.to(HEAD).box(s * w, y, L, W * 0.4, 0.16, 0.05); b.to(TAIL).box(s * w, y, -L, W * 0.36, 0.18, 0.05); } };
  const tyres = (zf: number, zr: number[], r = D.wheel) => { for (const z of [zf, ...zr]) b.to(DARK).box(0, 0, z, D.wid + 0.02, r * 1.9, r * 1.8); };
  if (kind === 'moto') {
    b.to(TYRE).box(0, 0, 0.64, 0.09, 0.6, 0.6); b.to(TYRE).box(0, 0, -0.62, 0.1, 0.6, 0.6); b.to(PAINT).box(0, 0.42, 0, 0.26, 0.46, 1.1);
    b.to(PAINT2).loft([sec(0.02, 0.2, 0.84, 1.42), sec(-0.24, 0.2, 0.84, 1.4)], { flat: true, capStart: true, capEnd: true }); b.to({ c: '#7a3b2c', r: 0.9 }).box(0, 0.84, -0.52, 0.4, 0.56, 0.24);
    b.to({ c: '#b3261e', r: 0.3 }).box(0, 1.44, -0.02, 0.24, 0.26, 0.26); b.to(HAIR).box(0, 1.42, -0.42, 0.2, 0.24, 0.22); b.to(HEAD).box(0, 0.8, 0.52, 0.12, 0.12, 0.05); b.to(TAIL).box(0, 0.76, -0.84, 0.14, 0.07, 0.04);
    return b;
  }
  if (kind === 'tuk') {
    b.to(PAINT).loft([sec(L, 0.22, 0.4, 0.8), sec(0.8, 0.58, 0.3, 1.02)], { flat: true, capStart: true, capEnd: true }); b.to(PAINT).box(0, 0.3, -0.92, 1.28, 0.5, 1.02);
    b.to(PAINT2).loft([sec(0.74, 0.56, 1.64, 1.72), sec(-0.3, 0.62, 1.68, 1.86), sec(-1.34, 0.58, 1.62, 1.76)], { flat: true, capStart: true, capEnd: true }); b.to(PAINT2).box(0, 1.24, -1.34, 1.14, 0.46, 0.03);
    b.to(DARK).box(0, 0.26, 0.1, 1.1, 0.1, 1.4); b.to({ c: '#5b3a2a', r: 0.9 }).box(0, 0.8, 0.02, 0.4, 0.72, 0.26); b.to({ c: '#c9a53a', r: 0.9 }).box(0, 0.8, -0.84, 0.9, 0.6, 0.26); tyres(1.12, [-0.92], 0.25);
    for (const s of [-1, 1]) for (const z of [0.68, -1.28]) b.to(PAINT).box(s * 0.56, 0.9, z, 0.05, 0.8, 0.05);
    lamps(0.6, 0.3);
    return b;
  }
  if (kind === 'minibus' || kind === 'bus') {
    const n = kind === 'bus' ? 0.12 : 0.85, y = kind === 'bus' ? 1.05 : 1.25;
    b.to(PAINT).loft([sec(L, W * 0.94, 0.34, y), sec(L - n, W, 0.34, H), sec(-L, W, 0.34, H)], { flat: true, capStart: true, capEnd: true });
    b.to(DARK).loft([sec(L - n - 0.25, W + 0.01, y, H - 0.42), sec(-L + 0.3, W + 0.01, y, H - 0.42)], { flat: true }); b.to(GLASS).quad([-W * 0.84, y + 0.1, L - 0.02], [W * 0.84, y + 0.1, L - 0.02], [W * 0.8, H - 0.1, L - n + 0.06], [-W * 0.8, H - 0.1, L - n + 0.06], [0, 0.3, 1]);
    b.to(PAINT2).box(0, 0.72, -0.2, D.wid + 0.03, 0.14, D.len * 0.86);
    if (kind === 'minibus') { b.to({ c: '#8c6b43', r: 0.95 }).box(0.1, H, -0.4, 1.1, 0.36, 1.2); b.to({ c: '#2a5a8a', r: 0.9 }).box(-0.15, H, -1.5, 0.9, 0.26, 0.8); }
    tyres(L * 0.62, [-L * 0.58]); lamps(0.8);
    return b;
  }
  if (kind === 'truck' || kind === 'tanker' || kind === 'dumper') {
    b.to(PAINT).loft([sec(L, 1.14, 0.6, 1.6), sec(L - 0.4, 1.18, 0.6, 2.78), sec(L - 1.8, 1.18, 0.6, 2.8)], { flat: true, capStart: true, capEnd: true }); b.to(GLASS).quad([-1, 1.72, L - 0.03], [1, 1.72, L - 0.03], [0.96, 2.62, L - 0.32], [-0.96, 2.62, L - 0.32], [0, 0.3, 1]);
    b.to(DARK).box(0, 0.6, -0.9, 1, 0.3, D.len - 1.8);
    if (kind === 'tanker') b.to(PAINT2).loft([L - 2.1, -L + 0.1].map((z) => Array.from({ length: 10 }, (_, i): V3 => { const a = (i / 10) * 6.2832; return [Math.cos(a) * 1.16, 1.95 + Math.sin(a) * 0.9, z]; })), { capStart: true, capEnd: true });
    else { b.to(PAINT2).loft([sec(L - 2, 1.2, 1, 2.35), sec(-L, 1.2, 1, 2.3)], { flat: true, capStart: true, capEnd: true }); b.to({ c: kind === 'truck' ? '#7e6a4c' : '#8a6a45', r: 0.98 }).loft([sec(L - 2.2, 1.05, 2.2, 2.7), sec(-0.9, 1, 2.2, 3.1), sec(-L + 0.2, 1.05, 2.2, 2.5)], { flat: true, capStart: true, capEnd: true }); }
    tyres(L - 1.05, [-L + 1.1, -L + 2.3]); lamps(0.86);
    return b;
  }
  const bl = kind === 'suv' ? 1.15 : 0.96;
  b.to(PAINT).loft([sec(L, W * 0.86, 0.32, bl - 0.24), sec(L - 0.5, W, 0.26, bl - 0.1), sec(L - 1.1, W, 0.26, bl), sec(-L + 0.3, W, 0.26, bl), sec(-L, W * 0.88, 0.34, bl - 0.16)], { flat: true, capStart: true, capEnd: true });
  const z1 = L - 1.05, z4 = kind === 'sedan' ? -L + 0.65 : -L + 0.35, t = (z: number, y: number, w: number): V3[] => [[w, y, z], [-w, y, z]];
  b.to(GLASS).loft([[...t(z1, bl, W * 0.92), ...t(z4, bl, W * 0.92).reverse()], [...t(z1 - 0.65, H - 0.04, W * 0.76), ...t(z4 + (kind === 'sedan' ? 0.6 : 0.25), H - 0.04, W * 0.76).reverse()]], { flat: true });
  b.to(PAINT).box(0, H - 0.05, (z1 - 0.65 + z4 + 0.4) / 2, W * 1.54, 0.06, z1 - 0.65 - z4 - 0.4);
  if (kind === 'taxi') b.to(SIGN).box(0, H, 0, 0.5, 0.15, 0.16);
  tyres(L * 0.62, [-L * 0.62]); lamps(bl - 0.36);
  return b;
}

/** One coloured block with a dark window band, scaled to any vehicle: traffic a kilometre away. */
export function buildDot(): Baked {
  const b = new Baked();
  b.to(PAINT).box(0, 0.12, 0, 1, 0.5, 1); b.to(DARK).box(0, 0.62, -0.06, 0.92, 0.24, 0.66); b.to(PAINT).box(0, 0.86, -0.06, 0.9, 0.14, 0.62);
  for (const s of [-1, 1]) { b.to(HEAD).box(s * 0.34, 0.36, 0.5, 0.24, 0.12, 0.02); b.to(TAIL).box(s * 0.36, 0.38, -0.5, 0.22, 0.12, 0.02); }
  return b;
}

/** Person of a few boxes for crowds seen from the air. */
export function buildFigure(dress: boolean): Baked {
  const b = new Baked(), TOP: Style = { c: '#ffffff', mix: 1, r: 0.9 }, BOT: Style = { c: '#ffffff', mix: dress ? 1 : 2, r: 0.9 }, box = (y: number, w0: number, w1: number, d: number, h: number): V3[][] => [[[w0, y, d], [w0, y, -d], [-w0, y, -d], [-w0, y, d]], [[w1, y + h, d], [w1, y + h, -d], [-w1, y + h, -d], [-w1, y + h, d]]];
  b.to(TOP).loft(box(0.9, 0.19, 0.23, 0.12, 0.55), { flat: true, capEnd: true });
  if (dress) b.to(BOT).loft(box(0.12, 0.2, 0.18, 0.15, 0.8), { flat: true });
  else for (const s of [-1, 1]) b.to({ ...BOT, rig: [s < 0 ? 1 : 2, 0.9, 0.49, 1] }).loft(box(0, 0.06, 0.08, 0.08, 0.92).map((r) => r.map(([x, y, z]): V3 => [x + s * 0.09, y, z])), { flat: true });
  b.to({ c: '#ffffff', mix: 3, r: 0.7 }).box(0, 1.45, 0, 0.16, 0.24, 0.18); b.to({ ...HAIR, mix: 4 }).box(0, 1.66, -0.02, 0.18, 0.12, 0.2);
  return b;
}

/** Adult with separate limbs rigged in the vertex shader. `dress` swaps trousers for a long wrap skirt. */
export function buildPerson(dress: boolean, lod: 0 | 1): Baked {
  const b = new Baked(), N = lod ? 6 : 11, TOP: Style = { c: '#ffffff', mix: 1, r: 0.88 }, BOT: Style = { c: '#ffffff', mix: dress ? 1 : 2, r: 0.88 }, SK: Style = { c: '#ffffff', mix: 3, r: 0.62 };
  const oval = (y: number, w: number, d: number, zo = 0): V3[] => Array.from({ length: N }, (_, j): V3 => { const a = (j / N) * 6.28318; return [Math.cos(a) * w, y, Math.sin(a) * d + zo]; });
  const slim = dress ? 0.93 : 1;
  b.to(TOP).loft([...(dress ? [oval(0.9, 0.178, 0.11)] : [oval(0.83, 0.182, 0.13), oval(0.93, 0.168, 0.114)]), oval(1.03, 0.148 * slim, 0.1), oval(1.18, 0.172 * slim, 0.115, 0.005), oval(1.34, 0.195 * slim, 0.112), oval(1.42, 0.16 * slim, 0.09), oval(1.47, 0.065, 0.06)], { capStart: true, capEnd: true });
  b.to(SK).loft([oval(1.44, 0.052, 0.052, 0.005), oval(1.53, 0.05, 0.052, 0.01)], {});
  b.to(SK).loft([oval(1.5, 0.045, 0.05, 0.03), oval(1.54, 0.066, 0.08, 0.022), oval(1.6, 0.077, 0.093, 0.012), oval(1.67, 0.077, 0.092, 0.004), oval(1.73, 0.055, 0.066, 0), oval(1.755, 0.015, 0.02, 0)], { capStart: true, capEnd: true });
  b.to({ ...HAIR, mix: 4 }).loft([oval(1.59, 0.079, 0.06, -0.045), oval(1.66, 0.086, 0.092, -0.014), oval(1.73, 0.07, 0.08, -0.006), oval(1.775, 0.02, 0.025, -0.004)], { capStart: true, capEnd: true });
  if (dress && !lod) b.to({ ...HAIR, mix: 4 }).sphere([0, 1.73, -0.085], 0.055, 8);
  if (!lod) { b.to(SK).box(0, 1.59, 0.105, 0.022, 0.035, 0.024); for (const s of [-1, 1]) { b.to(SK).box(s * 0.08, 1.6, 0.005, 0.014, 0.045, 0.028); b.to({ c: '#a8998b', r: 0.6 }).box(s * 0.031, 1.6355, 0.094, 0.019, 0.007, 0.008); b.to({ c: '#120c09', r: 0.4 }).box(s * 0.031, 1.635, 0.0955, 0.011, 0.009, 0.008); } }
  for (const s of [-1, 1]) {
    const leg = s < 0 ? 1 : 2, arm = s < 0 ? 3 : 4, rl: [number, number, number, number] = [leg, 0.9, 0.49, dress ? 2 : 1], ra: [number, number, number, number] = [arm, 1.38, 1.12, s];
    const L = (y: number, w: number, z = 0): V3[] => oval(y, w, w * 1.05, z).map(([x, yy, q]): V3 => [x + s * 0.082, yy, q]);
    b.to({ ...(dress ? SK : BOT), rig: rl }).loft([L(0.92, 0.085), L(0.72, 0.076), L(0.51, 0.058), L(0.45, 0.055, -0.004), L(0.3, 0.052, -0.008), L(0.09, 0.043)], { capStart: true, capEnd: true });
    b.to({ ...SHOE, rig: rl }).box(s * 0.082, 0, 0.045, 0.085, 0.085, 0.25);
    const A = (y: number, x: number, w: number): V3[] => oval(y, w, w, 0).map(([q, yy, z]): V3 => [q + s * x, yy, z]);
    b.to({ ...TOP, rig: ra }).loft([A(1.41, 0.18 * slim, 0.045), A(1.36, 0.205 * slim, 0.052), A(1.14, 0.222 * slim, 0.043)], { capStart: true, capEnd: dress });
    b.to({ ...(dress ? SK : TOP), rig: ra }).loft([A(1.15, 0.222 * slim, 0.04), A(0.9, 0.235 * slim, 0.032)], {});
    b.to({ ...SK, rig: ra }).sphere([s * 0.238 * slim, 0.855, 0.006], 0.042, lod ? 5 : 8, 1.35);
  }
  if (dress) b.to({ ...BOT, rig: [5, 0.92, 0.16, 0] }).loft([oval(0.95, 0.165, 0.112), oval(0.82, 0.192, 0.14), oval(0.62, 0.187, 0.148), oval(0.54, 0.186, 0.15), oval(0.47, 0.184, 0.152), oval(0.4, 0.182, 0.154), oval(0.18, 0.176, 0.158)], {});
  return b;
}
