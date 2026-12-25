import type { Kit, V3 } from '@/engine/Geo';
import type { Site } from './sites';
import { annulus, kerb, lamp, P } from './kinshasa';
import { along, billboard, from, ground, grow, parasol, seeded, type Gathering, type P2, type Parked } from './places';

/**
 * Busy crossings known by name (Magasin, UPN, Brikin). Roads and shops come from OpenStreetMap; the islands, the
 * vendors and the bus stops are laid out where the map leaves room, since no photo of these places was available.
 * Local axes: x east, z north, metres.
 */
interface Crossing {
  id: string;
  /** World position of the origin. */
  at: P2;
  clear: number;
  /** Paved or planted island between the roads. */
  island?: P2[];
  /** Round flower bed with a clock column. */
  clock?: P2;
  /** Lines of umbrellas and stalls. */
  market: P2[][];
  /** Shared taxis and minibuses waiting along these lines. */
  ranks: P2[][];
  crowd: Gathering[];
  boards: [number, number, number, number][];
  trees: [string, number, number, number][];
  lamps: P2[];
}
const LIST: Crossing[] = [
  {
    id: 'magasin', at: [-8007, 1245], clear: 10, island: [[-17, 7.5], [13, 9.5], [6, -18]], clock: [1, 1],
    market: [[[-12, 5], [4, -13]], [[10, 7], [5, -13]], [[-62, 22], [-34, 28]], [[24, 30], [66, 33]]],
    ranks: [[[-30, 4], [0, -28]], [[20, 4], [12, -26]], [[24, 9], [60, 12]], [[-14, 27], [16, 30]]],
    crowd: [[-4, 0, 14, 46], [30, 22, 16, 30], [-46, 22, 14, 24], [20, -34, 12, 22]],
    boards: [[-20, 34, 2.9, 3], [30, -14, 0.9, 6]],
    trees: [['mango', -12, 5, 0.6], ['palm', 9, 6, 0.7], ['palm', 5, -13, 0.7]], lamps: [[-20, 7], [12, 9], [6, -20]],
  },
  {
    id: 'upn', at: [-8176, -6800], clear: 3,
    market: [[[-26, 14], [-22, -26], [-10, -58]], [[14, 6], [18, 30]], [[10, -28], [36, -30]], [[14, -36], [26, -52]]],
    ranks: [[[-11, 24], [-9, -14]], [[9, 40], [7, 0]], [[14, -8], [40, -12]]],
    crowd: [[-18, -8, 16, 44], [14, 16, 12, 28], [20, -34, 14, 34], [-12, -52, 12, 24]],
    boards: [[-22, 26, 1.7, 4], [24, 8, 4.4, 1]],
    trees: [['mango', -34, 4, 0.8], ['mango', 28, 24, 0.9], ['shade', 34, 6, 0.7]], lamps: [[-13, 20], [-10, -24], [12, 12]],
  },
  {
    id: 'brikin', at: [-12293, 98], clear: 3,
    market: [[[-52, -24], [-10, -16]], [[12, -14], [42, -9]], [[-12, 14], [-10, 44]], [[13, 16], [15, 34]]],
    ranks: [[[-44, -4], [-12, 2]], [[16, 11], [48, 17]], [[8, 18], [9, 46]]],
    crowd: [[-26, -18, 14, 34], [20, -12, 12, 26], [14, 20, 10, 22], [-14, 22, 9, 18]],
    boards: [[-16, 10, 2.2, 0], [22, 26, 4, 5]],
    trees: [['mango', -22, 18, 0.8], ['mango', 24, 36, 0.9], ['shade', -44, -30, 0.7]], lamps: [[-9, 10], [11, -11], [12, 14]],
  },
];

const build = (c: Crossing) => (k: Kit, g: (x: number, z: number) => number, free: (x: number, z: number) => boolean) => {
  const r = seeded(c.id.length * 131 + 7), out: V3[] = [];
  let i = 0;
  if (c.island) {
    along(c.island, 1.6, true, (x, z, ux, uz, q) => k.to(q % 2 ? 'rouge' : 'blanc').box(x, -0.3, z, 1.6, 0.62, 0.34, -Math.atan2(uz, ux)));
    ground(k.to('beton'), grow(c.island, -0.1), 0.26, 0.4);
  }
  if (c.clock) {
    const [x, z] = c.clock, K = { to: (m: string) => k.to(m).at(x, 0.26, z) } as unknown as Kit;
    kerb(K, 4.4, 0.4, 0.4, 20);
    annulus(K.to('pelouse'), 0, 4, 0.34, 28, 0.3);
    // Four-faced clock on a column
    K.to('pierreG').lathe([[1.5, 0], [1.5, 0.7], [0.8, 0.9], [0.55, 1.2], [0.42, 6.6], [0.9, 7.1], [0.9, 7.3], [0, 7.3]], 0, 0, 16, 0.2);
    K.to('fer').box(0, 7.5, 0, 1.9, 1.9, 1.9);
    for (let s = 0; s < 4; s++) {
      const a = (s * Math.PI) / 2, n = P(Math.sin(a), 0, Math.cos(a)), at = (u: number, h: number, d: number): V3 => P(n[2] * u + n[0] * d, 8.45 + h, -n[0] * u + n[2] * d);
      K.to('blanc').poly(Array.from({ length: 20 }, (_, q) => at(Math.cos((q / 20) * 6.2832) * 0.78, Math.sin((q / 20) * 6.2832) * 0.78, 0.97)), n);
      K.to('sombre').beam(at(0, 0, 1), at(0.3, 0.36, 1), 0.08);
      K.to('sombre').beam(at(0, 0, 1), at(-0.12, 0.62, 1), 0.06);
    }
    K.to('toleRouge').lathe([[1.5, 9.4], [0, 10.4]], 0, 0, 4, 0.2);
  }
  for (const l of c.market) along(l, 3, false, (x, z) => { const X = x + (r() - 0.5) * 1.4, Z = z + (r() - 0.5) * 1.4; i++; if (free(X, Z) && r() < 0.88) parasol(k, X, Z, (c.island && l === c.market[0]) || (c.island && l === c.market[1]) ? 0.26 : g(X, Z), i * 5 + c.id.length); });
  for (const [x, z, h, cell] of c.boards) if (free(x, z)) billboard(k, x, z, h, cell, g(x, z));
  for (const [x, z] of c.lamps) { const L = lamp(k, x, z, x * 0.3, Math.max(0, c.island ? 0.2 : g(x, z)), 9); out.push(P(L[0], L[1], L[2])); }
  LIGHTS.set(c.id, out);
};
const LIGHTS = new Map<string, V3[]>();
const parked = (c: Crossing): Parked[] => { const r = seeded(c.id.length * 17 + 3), o: Parked[] = []; for (const l of c.ranks) along(l, 6.8, false, (x, z, ux, uz) => { if (r() < 0.8) o.push([r() < 0.72 ? 'minibus' : 'taxi', x + (r() - 0.5) * 0.7, z + (r() - 0.5) * 0.7, Math.atan2(ux, uz) + (r() - 0.5) * 0.14]); }); return o; };
const O = { lat: -4.345, lon: 15.33 };
/** The names are shown by the list of known places (spots.ts). */
export const CROSSING_SITES: Site[] = LIST.map((c) => ({
  id: c.id, name: '', ...from(O, c.at), clear: c.clear, build: build(c), cull: 3200, cars: parked(c), crowd: c.crowd, trees: c.trees as Site['trees'],
  lamps: () => (LIGHTS.get(c.id) ?? []).map((p) => [p[0], p[1], p[2], 1.3, 0.9, 0.55, 1.1] as [number, number, number, number, number, number, number]),
}));
