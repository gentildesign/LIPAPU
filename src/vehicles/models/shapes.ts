import type { AircraftSpec } from '../catalog';

/** Section of the fuselage: distance from the nose (share of the length), half width, half height, centre height, squareness. */
export type Station = [number, number, number, number, number?];
export interface Shape {
  /** Fuselage radius and height/width ratio. */
  r: number;
  oval: number;
  /** Share of the length in front of the centre of mass, and length of the tapering tail. */
  front: number;
  tail: number;
  rootChord: number;
  /** Chord at the kink, share of the root chord. */
  kink: number;
  tipChord: number;
  sweep: number;
  dihedral: number;
  wingY: number;
  /** Leading edge at the root, share of the root chord ahead of the centre of mass. */
  wingZ: number;
  strut?: boolean;
  engine: 'pod' | 'rear' | 'nose' | 'wingprop';
  engineR: number;
  engineL: number;
  /** Lateral engine positions on the wing. */
  pods: number[];
  blades?: number;
  propR?: number;
  tailKind: 't' | 'low' | 'cross';
  tip: 'none' | 'blade' | 'split' | 'curve' | 'rake' | 'small';
  tipH: number;
  /** Rows of wheels on each main leg. */
  bogie: number;
  windows: 'line' | 'big' | 'none' | 'light';
  /** Distance between windows, metres. */
  pitch: number;
  /** Own profile instead of the airliner tube. */
  body?: Station[];
  /** Seats across, from left to right, groups separated by aisles; empty without a cabin. */
  seats: number[];
  rowPitch: number;
  /** Fairings on the belly for the main gear of high-wing aircraft. */
  sponson?: boolean;
}

const JET = { front: 0.46, tail: 0.31, kink: 0.58, wingZ: 0.62, engine: 'pod', tailKind: 'low', bogie: 1, windows: 'line', pitch: 0.53, rowPitch: 0.8, seats: [3, 3] as number[], tip: 'blade' } as const;
const PROP = { kink: 0.94, sweep: 0.02, wingZ: 0.33, tailKind: 'low', tip: 'none', tipH: 0, bogie: 1, windows: 'light', pitch: 0.8, rowPitch: 0.95, seats: [] as number[], pods: [] as number[] } as const;

export const SHAPES: Record<string, Shape> = {
  trainer: { ...PROP, pods: [], r: 0.58, oval: 1.12, front: 0.285, tail: 0.5, rootChord: 1.63, kink: 1, tipChord: 1.12, dihedral: 0.03, wingY: 0.74, strut: true, engine: 'nose', engineR: 0.4, engineL: 1, blades: 2, propR: 0.95, seats: [],
    body: [[0, 0.24, 0.24, -0.1], [0.015, 0.4, 0.36, -0.1, 2.4], [0.13, 0.5, 0.43, -0.08, 2.6], [0.2, 0.55, 0.5, -0.02, 2.6], [0.3, 0.57, 0.66, 0.1, 2.8], [0.47, 0.56, 0.66, 0.1, 2.8], [0.62, 0.36, 0.42, 0.14], [0.8, 0.19, 0.26, 0.2], [0.985, 0.05, 0.13, 0.28]] },
  twin: { ...PROP, r: 0.64, oval: 1.02, front: 0.36, tail: 0.5, rootChord: 1.75, kink: 0.92, tipChord: 0.95, dihedral: 0.1, wingY: -0.42, engine: 'wingprop', engineR: 0.36, engineL: 1.9, pods: [1.9], blades: 3, propR: 0.95, tailKind: 'low', seats: [],
    body: [[0, 0.04, 0.04, -0.12], [0.03, 0.24, 0.2, -0.11], [0.11, 0.45, 0.36, -0.06], [0.21, 0.6, 0.46, -0.02, 2.4], [0.31, 0.64, 0.62, 0.1, 2.5], [0.48, 0.63, 0.63, 0.1, 2.5], [0.64, 0.42, 0.44, 0.16], [0.82, 0.21, 0.26, 0.22], [0.985, 0.05, 0.1, 0.3]] },
  utility: { ...PROP, pods: [], r: 0.84, oval: 1.06, front: 0.375, tail: 0.38, rootChord: 1.98, kink: 0.93, tipChord: 0.95, dihedral: 0.09, wingY: -0.62, engine: 'nose', engineR: 0.5, engineL: 1.6, blades: 5, propR: 1.33, tailKind: 't', tip: 'small', tipH: 0.55, windows: 'big', pitch: 0.92, seats: [1, 1], rowPitch: 1.0,
    body: [[0, 0.24, 0.26, -0.12], [0.012, 0.36, 0.38, -0.12], [0.1, 0.55, 0.55, -0.1, 2.2], [0.17, 0.68, 0.62, -0.06, 2.2], [0.25, 0.8, 0.86, 0.08, 2.2], [0.35, 0.84, 0.9, 0.1, 2.2], [0.62, 0.84, 0.9, 0.1, 2.2], [0.78, 0.5, 0.58, 0.32], [0.92, 0.23, 0.32, 0.5], [0.99, 0.05, 0.12, 0.62]] },
  atr: { ...PROP, r: 1.43, oval: 1.0, front: 0.42, tail: 0.33, rootChord: 2.6, kink: 0.98, tipChord: 1.55, dihedral: 0.015, wingY: 1.42, engine: 'wingprop', engineR: 0.55, engineL: 3.8, pods: [4.05], blades: 6, propR: 1.96, tailKind: 't', tip: 'small', tipH: 0.35, windows: 'line', pitch: 0.79, seats: [2, 2], rowPitch: 0.79, sponson: true },
  bizjet: { ...JET, r: 1.04, oval: 1.03, front: 0.52, tail: 0.33, rootChord: 4.2, tipChord: 1.35, sweep: 0.46, dihedral: 0.05, wingY: -0.78, engine: 'rear', engineR: 0.58, engineL: 2.9, pods: [], tailKind: 't', tipH: 1.15, windows: 'big', pitch: 0.92, seats: [1, 1], rowPitch: 1.75 },
  regional: { ...JET, r: 1.42, oval: 1.04, rootChord: 5, tipChord: 1.3, sweep: 0.44, dihedral: 0.05, wingY: -0.95, engine: 'rear', engineR: 0.78, engineL: 3.7, pods: [], tailKind: 't', tipH: 1.1, pitch: 0.79, seats: [2, 2], rowPitch: 0.79 },
  narrow: { ...JET, r: 1.98, oval: 1.05, rootChord: 6.6, tipChord: 1.6, sweep: 0.47, dihedral: 0.09, wingY: -1.15, engineR: 1.12, engineL: 4.3, pods: [5.8], tipH: 2.3 },
  n800: { ...JET, r: 1.88, oval: 1.09, rootChord: 6.5, tipChord: 1.5, sweep: 0.46, dihedral: 0.105, wingY: -1.12, engineR: 1.0, engineL: 4.2, pods: [4.9], tip: 'split', tipH: 2.2, tailKind: 'low', pitch: 0.51 },
  wide: { ...JET, r: 2.82, oval: 1.02, rootChord: 11.4, tipChord: 2.5, sweep: 0.55, dihedral: 0.1, wingY: -1.7, engineR: 1.78, engineL: 6.4, pods: [9.6], tipH: 1.6, bogie: 2, seats: [2, 4, 2], rowPitch: 0.82 },
  x900: { ...JET, r: 2.98, oval: 1.03, rootChord: 12.9, tipChord: 2.4, sweep: 0.58, dihedral: 0.1, wingY: -1.75, engineR: 1.95, engineL: 6.6, pods: [10.6], tip: 'curve', tipH: 3.2, bogie: 2, seats: [3, 3, 3], rowPitch: 0.82, pitch: 0.6 },
  d9: { ...JET, r: 2.9, oval: 1.04, rootChord: 11.6, tipChord: 2.5, sweep: 0.59, dihedral: 0.12, wingY: -1.72, engineR: 1.85, engineL: 6.1, pods: [9.8], tip: 'rake', tipH: 2.6, bogie: 2, seats: [3, 3, 3], rowPitch: 0.82, pitch: 0.62 },
  t300: { ...JET, r: 3.1, oval: 1.0, rootChord: 12.7, tipChord: 2.4, sweep: 0.58, dihedral: 0.1, wingY: -1.85, engineR: 2.05, engineL: 7.2, pods: [9.9], tip: 'rake', tipH: 2.2, bogie: 3, seats: [3, 4, 3], rowPitch: 0.82 },
  cargo: { ...JET, r: 3.0, oval: 1.14, rootChord: 11.8, tipChord: 3.2, sweep: 0.6, dihedral: 0.09, wingY: -1.75, engineR: 1.4, engineL: 5.2, pods: [10.2, 19], tip: 'small', tipH: 1.3, bogie: 2, windows: 'none', seats: [] },
};
export interface Dims {
  S: Shape;
  s: AircraftSpec;
  L: number;
  /** Nose and tail ends along z. */
  zN: number;
  zT: number;
  nose: number;
  tail: number;
  hs: number;
  /** Leading edge, chord and height of the wing at a lateral position. */
  le: (x: number) => number;
  ch: (x: number) => number;
  wy: (x: number) => number;
  /** Fuselage at a z: half width, half height, centre, squareness. */
  at: (z: number) => { w: number; h: number; y: number; e: number };
  stations: { z: number; w: number; h: number; y: number; e: number }[];
}
const mixN = (a: number, b: number, t: number) => a + (b - a) * t;

/** Works out every measure shared by the exterior, the cockpit, the cabin and the paint. */
export function dimsOf(id: string, s: AircraftSpec): Dims {
  const S = SHAPES[id] ?? SHAPES.narrow, L = s.length, r = S.r, zN = L * S.front, zT = zN - L, nose = S.body ? L * 0.25 : r * 3, tail = L * S.tail, hs = s.span / 2;
  const st: Dims['stations'] = [];
  if (S.body) for (const [t, w, h, y, e] of S.body) st.push({ z: zN - t * L, w, h, y, e: e ?? 2 });
  else {
    for (const t of [0, 0.012, 0.045, 0.1, 0.18, 0.28, 0.42, 0.6, 0.8, 1]) { const k = Math.pow(1 - Math.pow(1 - t, 2.05), 0.56); st.push({ z: zN - t * nose, w: Math.max(0.02, r * k), h: Math.max(0.02, r * k) * S.oval, y: -r * 0.2 * (1 - k), e: 2 }); }
    st.push({ z: mixN(zN - nose, zT + tail, 0.5), w: r, h: r * S.oval, y: 0, e: 2 });
    for (const t of [0, 0.15, 0.32, 0.5, 0.68, 0.84, 0.95, 1]) { const k = 1 - Math.pow(t, 1.75) * 0.9; st.push({ z: zT + tail * (1 - t), w: r * k, h: r * k * S.oval, y: r * 0.72 * Math.pow(t, 1.7), e: 2 }); }
  }
  const x0 = r * 0.4, wz = S.rootChord * S.wingZ, sw = Math.tan(S.sweep), dh = Math.tan(S.dihedral);
  const at = (z: number) => {
    let i = 0;
    while (i + 2 < st.length && st[i + 1].z > z) i++;
    const a = st[i], b = st[i + 1], t = Math.min(1, Math.max(0, (a.z - z) / (a.z - b.z || 1)));
    return { w: mixN(a.w, b.w, t), h: mixN(a.h, b.h, t), y: mixN(a.y, b.y, t), e: mixN(a.e, b.e, t) };
  };
  return {
    S, s, L, zN, zT, nose, tail, hs, stations: st, at,
    le: (x) => wz - (x - x0) * sw,
    ch: (x) => { const t = Math.min(1, Math.max(0, (x - x0) / (hs - x0))); return t < 0.36 ? mixN(S.rootChord, S.rootChord * S.kink, t / 0.36) : mixN(S.rootChord * S.kink, S.tipChord, (t - 0.36) / 0.64); },
    wy: (x) => S.wingY + (x - x0) * dh + (S.engine === 'pod' ? Math.pow(x / hs, 2) * hs * (S.tip === 'rake' || S.tip === 'curve' ? 0.045 : 0.025) : 0),
  };
}
