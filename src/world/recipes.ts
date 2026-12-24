import { T } from '@/core/i18n';
import { clamp, fbm2, hash2, lerp, noise2, ridged2, smoothstep } from '@/core/math';
import type { FictionId } from '@/core/types';
import type { AirportDef } from './Airport';
import type { Road, RoadSpec } from './RoadNetwork';

type P2 = [number, number];
type RGB = [number, number, number];
type Ground = (x: number, z: number) => number;

/** Everything that makes one procedural environment different from the others. All places here are fictional. */
export interface Recipe {
  id: FictionId;
  label: string;
  cell: number;
  /** Height of the land beyond the edge of the map; below zero means open sea. */
  edge: number;
  farColor: string;
  water: { color: string; wave: number; flow: P2 };
  height: Ground;
  airports: { name: string; sign: string; x: number; z: number; heading: number; length: number; width: number; side: 1 | -1; big: boolean }[];
  roads(): RoadSpec[];
  tint(x: number, z: number, h: number, slope: number): RGB;
  trees(x: number, z: number, h: number): number;
  lot(r: Road, x: number, z: number, rnd: number, rnd2: number): { w: number; d: number; lv: number; type: number; set: number; gap: number } | null;
  places: { n: string; x: number; z: number }[];
  signals: P2[];
  spawn: { x: number; z: number };
  density: number;
  district(x: number, z: number): string;
}

const mix = (a: RGB, b: RGB, t: number): RGB => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const line = (cls: number, width: number, lanes: number, name: string, p: P2[], paved = true): RoadSpec => ({ cls, width, lanes, paved, oneway: false, name, p: p.flat().map((v) => Math.round(v * 10) / 10) });
const curve = (f: (t: number) => P2, t0: number, t1: number, step: number, keep: number[] = []): P2[] => {
  const T = new Set<number>([t0, t1, ...keep]);
  for (let t = t0; t < t1; t += step) if (!keep.some((k) => Math.abs(k - t) < step * 0.45)) T.add(t);
  return [...T].sort((a, b) => a - b).map(f);
};

/** Runway with parallel taxiway, connectors, apron, stands, terminal and hangars, laid out from one centre point. */
export function makeAirport(o: Recipe['airports'][number], y: number): AirportDef {
  const s = Math.sin(o.heading), c = Math.cos(o.heading), L = o.length, S = o.side;
  const P = (u: number, v: number): P2 => [Math.round((o.x + s * (u - L / 2) + c * v * S) * 10) / 10, Math.round((o.z + c * (u - L / 2) - s * v * S) * 10) / 10];
  const T = o.big ? 170 : 120, conn = [12, L * 0.3, L * 0.7, L - 12], n = o.big ? 6 : 3, gap = o.big ? 72 : 52, m = L / 2, D = o.big ? 82 : 58;
  const stands = Array.from({ length: n }, (_, i) => m + (i - (n - 1) / 2) * gap), half = (n * gap) / 2 + 26, us = [...new Set([...conn, ...stands])].sort((a, b) => a - b);
  const rect = (u0: number, u1: number, v0: number, v1: number): P2[] => [P(u0, v0), P(u1, v0), P(u1, v1), P(u0, v1)];
  const deg = ((Math.round((o.heading * 18) / Math.PI) % 36) + 36) % 36 || 36, opp = deg > 18 ? deg - 18 : deg + 18, two = (q: number) => String(q).padStart(2, '0');
  return {
    icao: o.name.slice(0, 4).toUpperCase(), name: o.name, sign: o.sign, y, runways: [{ n: `${two(deg)}/${two(opp)}`, a: P(0, 0), b: P(L, 0), width: o.width }],
    taxi: [us.map((u) => P(u, T)), ...conn.map((u) => [P(u, 0), P(u, T)])],
    aprons: [rect(m - half, m + half, T + 12, T + D + 34)],
    terminals: [rect(m - half * 0.62, m + half * 0.62, T + D + 52, T + D + (o.big ? 88 : 70))],
    hangars: [rect(m + half + 14, m + half + (o.big ? 78 : 50), T + 40, T + (o.big ? 104 : 78)), ...(o.big ? [rect(m - half - 82, m - half - 16, T + 40, T + 98)] : [])],
    stands: stands.map((u) => [P(u, T), P(u, T + D)]),
  };
}

// ---------------------------------------------------------------- Highlands
const axis = (z: number) => 1800 * Math.sin(z / 6000);
export const gorge = (z: number) => 7600 + 820 * Math.sin(z / 1250) + 90 * Math.sin(z / 620 + 2);
const VILLAGES: [string, number][] = [[T('Lubero Bridge'), -5200], [T('Tea Market'), -2600], [T('Mission Hill'), 2300], [T('Ridge View'), 4600], [T('Waterfall Camp'), 7200]];
const mountains: Recipe = {
  id: 'mountains', label: T('Virunga Highlands'), cell: 32, edge: 240, farColor: '#4f6238',
  water: { color: '#1f3d44', wave: 0.5, flow: [0.1, 0.3] },
  height: (x, z) => {
    const dv = Math.abs(x - axis(z)), dg = Math.abs(x - gorge(z)) * 0.72;
    const floor = lerp(34, -9, smoothstep(-6600, -8600, z)) + noise2(x / 420, z / 420, 3) * 7 + smoothstep(500, 1500, dv) * 24;
    const m = 180 + ridged2(x / 4300, z / 4300, 6, 4) * 2050 + fbm2(x / 1500, z / 1500, 4, 9) * 260;
    let h = lerp(floor, m, smoothstep(1050, 4300, dv));
    h = lerp(42 + noise2(x / 200, z / 200, 5) * 8, h, smoothstep(75, 400, dg) * 0.999 + 0.001);
    return h;
  },
  airports: [{ name: T('Virunga Valley'), sign: T('VIRUNGA VALLEY AIRPORT'), x: axis(0) + 330, z: 0, heading: Math.atan2(1800 / 6000, 1), length: 2300, width: 40, side: 1, big: false }],
  roads: () => {
    const a = (z: number): P2 => [axis(z) - 430 + 60 * Math.sin(z / 700), z], zs = VILLAGES.map((v) => v[1]);
    const out = [line(2, 9, 2, T('Valley Road'), curve(a, -6200, 10500, 45, zs))];
    for (const [n, z] of VILLAGES) {
      const [x] = a(z);
      out.push(line(5, 6.5, 2, T('{0} Lane', n), [[x, z], [x - 90, z + 12], [x - 190, z + 40], [x - 280, z + 95]], false), line(5, 6.5, 2, T('{0} Street', n), [[x, z], [x + 85, z - 8], [x + 175, z - 5], [x + 260, z + 30]], false));
    }
    return out;
  },
  tint: (x, z, h, sl) => {
    const n = noise2(x / 260, z / 260, 7), g = mix([84, 104, 52], [116, 122, 66], n), f = mix([44, 66, 36], [60, 80, 44], n);
    let c = mix(g, f, smoothstep(0.35, 0.62, noise2(x / 900, z / 900, 11)) * smoothstep(60, 200, h));
    c = mix(c, [112, 106, 94], smoothstep(1050, 1450, h + n * 220));
    c = mix(c, [236, 240, 246], smoothstep(1620, 1820, h + n * 260) * (1 - smoothstep(0.5, 0.75, sl)));
    return h < 2 ? [96, 90, 66] : c;
  },
  trees: (x, z, h) => (h > 1250 ? 0 : 0.35 + smoothstep(0.35, 0.62, noise2(x / 900, z / 900, 11)) * smoothstep(60, 200, h) * 1.9),
  lot: (r, _x, _z, a, b) => (r.cls === 5 ? { w: 8 + a * 5, d: 7 + b * 4, lv: 1, type: a > 0.9 ? 7 : a < 0.18 ? 2 : 0, set: 5 + b * 5, gap: 9 } : a < 0.16 ? { w: 8 + b * 4, d: 7, lv: 1, type: b > 0.6 ? 2 : 0, set: 7 + b * 7, gap: 30 } : null),
  places: VILLAGES.map(([n, z]) => ({ n, x: axis(z) - 430 + 60 * Math.sin(z / 700), z })), signals: [], spawn: { x: axis(-5600) - 430, z: -5600 }, density: 0.35,
  district: (_x, z) => (z < -6300 ? T('Mirror Lake') : z < -1300 ? T('Lower Valley') : z < 1400 ? T('Airfield Plain') : z < 6000 ? T('Upper Valley') : T('Glacier Road')),
};

// ---------------------------------------------------------------- Coast and modern downtown
export const shore = (z: number) => 850 + 230 * Math.sin(z / 1500) + 480 * Math.sin(z / 5200 + 0.6);
const NS = Array.from({ length: 17 }, (_, i) => 1750 + i * 150), EW = Array.from({ length: 23 }, (_, j) => -1210 + j * 110);
const AV = [T('Ocean View'), T('Coral'), T('Palm'), T('Harbour'), T('Market'), T('Garden'), T('Union'), T('Lantern'), T('Central'), T('Lagoon'), T('Museum'), T('Station'), T('Summit'), T('Mangrove'), T('Orchard'), T('Baobab'), T('Eastgate')];
const coast: Recipe = {
  id: 'coast', label: T('Azure Coast'), cell: 32, edge: -40, farColor: '#5e7046',
  water: { color: '#0d4a5a', wave: 1.25, flow: [0.5, 0.15] },
  height: (x, z) => {
    const c = shore(z), d = x - c;
    if (d < 0) {
      let y = Math.max(-46, d * 0.032);
      for (const [ix, iz, r, t] of [[-4200, 3600, 900, 210], [-6100, 1200, 620, 120], [-3400, -3800, 760, 160], [-8200, -2600, 1200, 340], [-5200, 7400, 1000, 230], [-9800, 4800, 900, 180]]) {
        const q = Math.hypot(x - ix, z - iz) / (r * (0.72 + 0.5 * noise2(x / 420, z / 420, 8)));
        if (q < 1.6) y = Math.max(y, q < 1 ? 1.2 + t * (1 - q) ** 1.6 * (0.55 + 0.9 * noise2(x / 260, z / 260, 2)) : (1 - q) * 34 + 1.2);
      }
      return y;
    }
    const flat = 1.2 + Math.min(d, 260) * 0.026 + Math.max(0, d - 260) * 0.0024, hills = smoothstep(4200, 8200, d + 500 * noise2(z / 1700, 3, 1)) * (120 + ridged2(x / 3600, z / 3600, 5, 6) * 720) + smoothstep(3600, 5000, d) * fbm2(x / 900, z / 900, 3, 2) * 46;
    // Headland closing the bay to the north
    const hd = smoothstep(8200, 10400, z) * smoothstep(0, 420, d) * (70 + 190 * fbm2(x / 1100, z / 1100, 4, 5));
    return flat + hills + hd;
  },
  airports: [{ name: T('Azure Bay International'), sign: T('AZURE BAY INTERNATIONAL AIRPORT'), x: 3400, z: -7400, heading: 0.18, length: 3200, width: 45, side: 1, big: true }],
  roads: () => {
    const out: RoadSpec[] = [], b = (z: number): P2 => [shore(z) + 175, z];
    out.push(line(1, 19, 4, T('Seafront Boulevard'), curve(b, -11200, 10800, 40, [...EW, -5000, 7400])));
    NS.forEach((x, i) => out.push(i % 4 === 0 ? line(1, 19, 4, T('{0} Avenue', AV[i]), EW.map((z): P2 => [x, z])) : line(4, 9, 2, T('{0} Street', AV[i]), EW.map((z): P2 => [x, z]))));
    EW.forEach((z, j) => out.push(line(j % 4 === 2 ? 2 : 5, j % 4 === 2 ? 14.5 : 8, j % 4 === 2 ? 4 : 2, j % 4 === 2 ? T('{0}th Cross Avenue', j + 1) : T('{0}th Street', j + 1), [b(z), ...NS.map((x): P2 => [x, z])])));
    const x8 = NS[8];
    out.push(line(1, 15, 4, T('Airport Parkway'), [[x8, EW[0]], [x8 + 5, -1700], [x8 + 60, -2300], [x8 + 190, -3000], [x8 + 420, -3700], [x8 + 700, -4400], [x8 + 960, -5100], [x8 + 1130, -5800], [x8 + 1200, -6500], [x8 + 1190, -7200]]));
    out.push(line(3, 9, 2, T('Lagoon Road'), [b(-5000), [1650, -4960], [2150, -4850], [2700, -4640], [3200, -4480], [x8 + 700, -4400]]));
    out.push(line(3, 9, 2, T('Panorama Road'), [[x8, EW[22]], [x8 + 20, 1650], [x8 + 130, 2150], [x8 + 330, 2650], [x8 + 480, 3200], [x8 + 470, 3800], [x8 + 260, 4400], [x8 - 60, 4950], [x8 - 420, 5500], [x8 - 760, 6100], [x8 - 1050, 6750], [x8 - 1420, 7180], b(7400)]));
    return out;
  },
  tint: (x, z, h, sl) => {
    const d = x - shore(z), n = noise2(x / 200, z / 200, 4), city = smoothstep(260, 120, Math.max(0, 1560 - x, x - 4350, -1420 - z, z - 1420));
    if (h < 0) return mix([150, 140, 104], [40, 66, 70], smoothstep(0, -9, h));
    let c = mix([98, 116, 58], [126, 126, 74], n);
    c = mix(c, [62, 86, 44], smoothstep(120, 380, h));
    c = mix(c, [214, 196, 152], smoothstep(5.2, 3, h) * (d < 400 || d < 0 ? 1 : 0));
    void sl;
    return mix(c, [134, 130, 122], city * 0.85);
  },
  trees: (x, z, h) => (h < 3.4 ? 0.35 : x > 1560 && x < 4350 && Math.abs(z) < 1400 ? 0.45 : 0.6 + smoothstep(80, 300, h) * 0.8),
  lot: (r, x, z, a, b) => {
    const dx = x - 2950, dz = z, core = Math.exp(-(dx * dx + dz * dz) / (2 * 620 * 620)), inCity = x > 1500 && x < 4400 && Math.abs(z) < 1420;
    if (inCity) {
      if (core > 0.42) { const lv = Math.round(8 + core * 34 * (0.35 + a)); return { w: 26 + b * 16, d: 24 + a * 14, lv, type: a > 0.32 ? 3 : 4, set: 4.5, gap: 8 }; }
      if (core > 0.12) return { w: 20 + b * 14, d: 17 + a * 10, lv: 4 + Math.floor(a * 9), type: b > 0.62 ? 3 : b > 0.3 ? 4 : 1, set: 4, gap: 5 };
      return { w: 13 + b * 9, d: 12 + a * 7, lv: 2 + Math.floor(a * 3.4), type: b > 0.6 ? 2 : 1, set: 4, gap: 5 };
    }
    if (r.name === T('Seafront Boulevard')) return Math.abs(z) < 4200 && a > 0.3 && x > shore(z) + 175 ? { w: 24 + b * 18, d: 15 + a * 6, lv: 3 + Math.floor(b * 8), type: a > 0.7 ? 3 : 1, set: 12, gap: 24 } : a > 0.72 && x > shore(z) + 175 ? { w: 11 + b * 6, d: 10, lv: 1 + Math.round(a - 0.2), type: 1, set: 9, gap: 34 } : null;
    return a > 0.62 ? { w: 11 + b * 5, d: 9 + a * 4, lv: 1 + Math.round(b * 0.7), type: 0, set: 9, gap: 26 } : null;
  },
  places: [{ n: T('Ferry Pier'), x: shore(-770) + 175, z: -770 }, { n: T('Aquarium'), x: shore(330) + 175, z: 330 }, { n: T('Lighthouse Point'), x: shore(7400) + 175, z: 7400 }, { n: T('Grand Museum'), x: NS[8], z: EW[10] }, { n: T('Central Station'), x: NS[12], z: EW[6] }, { n: T('Market Hall'), x: NS[4], z: EW[14] }, { n: T('Azure Bay Airport'), x: NS[8] + 1190, z: -7150 }],
  signals: [0, 4, 8, 12, 16].flatMap((i) => [2, 6, 10, 14, 18, 22].map((j): P2 => [NS[i], EW[j]])), spawn: { x: NS[8], z: EW[4] }, density: 1,
  district: (x, z) => (x < shore(z) ? T('Open sea') : x > 1500 && x < 4400 && Math.abs(z) < 1420 ? (Math.hypot(x - 2950, z) < 800 ? T('Downtown') : T('Bayside')) : x < shore(z) + 600 ? T('Seafront') : z < -5200 ? T('Airport') : T('Green Hills')),
};

// ---------------------------------------------------------------- Desert
const hwy = (x: number) => 1500 * Math.sin(x / 7000) + 260 * Math.sin(x / 2300 + 1);
const desert: Recipe = {
  id: 'desert', label: T('Red Dune Desert'), cell: 32, edge: 46, farColor: '#b98b56',
  water: { color: '#1e4c48', wave: 0.35, flow: [0.05, 0.05] },
  height: (x, z) => {
    const wx = x + 260 * noise2(x / 1300, z / 1300, 3), wz = z + 260 * noise2(x / 1300 + 9, z / 1300, 4), u = (wx * 0.8 + wz * 0.6) / 420, f = u - Math.floor(u);
    // Dunes: long windward slope and a short slip face
    const ridge = f < 0.72 ? f / 0.72 : (1 - f) / 0.28, amp = 34 * smoothstep(0.28, 0.72, noise2(x / 3100, z / 3100, 6)), dune = ridge * ridge * (3 - 2 * ridge) * amp * (0.55 + 0.45 * noise2((wx * 0.6 - wz * 0.8) / 520, 2, 1));
    const m = fbm2(x / 2600, z / 2600, 4, 12), mesa = smoothstep(0.57, 0.6, m) * 150 + smoothstep(0.65, 0.675, m) * 130 + smoothstep(0.73, 0.75, m) * 90;
    const road = Math.min(1, smoothstep(180, 900, Math.abs(z - hwy(x)))), oasis = Math.hypot(x + 3300, z - 2100) / 420;
    let h = 26 + noise2(x / 700, z / 700, 2) * 10 + (dune + mesa) * road;
    if (oasis < 1.6) h = lerp(-5, h, smoothstep(0.45, 1.5, oasis));
    return h;
  },
  airports: [{ name: T('Red Dune Test Field'), sign: T('RED DUNE TEST FIELD'), x: 1200, z: -3600, heading: 1.25, length: 3800, width: 60, side: -1, big: true }],
  roads: () => {
    const out = [line(1, 12, 2, T('Trans-Dune Highway'), curve((x): P2 => [x, hwy(x)], -13500, 13500, 60, [-3000, -2900, -2800, -2700, 1200, 8200]))];
    for (const x of [-3000, -2900, -2800, -2700]) out.push(line(5, 7, 2, T('{0} Street', [T('Well'), T('Date Palm'), T('Caravan'), T('Clay')][(x + 3000) / 100]), [[x, hwy(x)], [x, hwy(x) + 60], [x, hwy(x) + 130], [x, hwy(x) + 210]], false));
    out.push(line(4, 8, 2, T('Test Field Road'), [[1200, hwy(1200)], [1230, hwy(1200) - 300], [1270, hwy(1200) - 800], [1290, hwy(1200) - 1400], [1260, hwy(1200) - 2100], [1180, -2150], [1090, -2700]]));
    return out;
  },
  tint: (x, z, h, sl) => {
    const n = noise2(x / 340, z / 340, 5);
    let c = mix([206, 150, 92], [222, 176, 120], n);
    c = mix(c, [168, 104, 66], smoothstep(60, 130, h));
    c = mix(c, [150, 92, 60], smoothstep(0.16, 0.4, sl));
    const o = Math.hypot(x + 3300, z - 2100);
    return mix([88, 110, 52], c, smoothstep(330, 660, o + n * 160));
  },
  trees: (x, z) => (Math.hypot(x + 3300, z - 2100) < 560 ? 1.7 : 0.02),
  lot: (r, x, _z, a, b) => (r.cls === 5 ? { w: 9 + a * 5, d: 8 + b * 4, lv: 1 + Math.round(a * 0.7), type: a > 0.75 ? 2 : 1, set: 4 + b * 3, gap: 6 } : Math.abs(x - 8200) < 260 || Math.abs(x + 2850) < 320 ? { w: 10 + a * 8, d: 9, lv: 1, type: b > 0.5 ? 2 : 5, set: 9, gap: 16 } : null),
  places: [{ n: T('Oasis Town'), x: -2850, z: hwy(-2850) }, { n: T('Test Field Junction'), x: 1200, z: hwy(1200) }, { n: T('Red Mesa Roadhouse'), x: 8200, z: hwy(8200) }, { n: T('Caravan Camp'), x: -8200, z: hwy(-8200) }],
  signals: [], spawn: { x: -3400, z: hwy(-3400) }, density: 0.3,
  district: (x, z) => (Math.hypot(x + 3000, z - 1500) < 1200 ? T('Oasis Town') : z < -2300 && Math.abs(x) < 4000 ? T('Test Field') : T('Red Dunes')),
};

// ---------------------------------------------------------------- Open sky: archipelago under a sea of clouds
const ISLES: [number, number, number, number][] = [[0, 0, 3000, 60], [-5200, 3800, 1500, 620], [4900, 4600, 1300, 420], [6200, -3600, 1700, 760], [-4600, -4900, 1500, 380], [-10200, -800, 1300, 520], [900, 9600, 1600, 690], [10900, 1400, 1200, 330], [-900, -10400, 1400, 460], [-9600, 8800, 1200, 300], [9800, 9000, 1100, 410], [10300, -9800, 1500, 560], [-10400, -9000, 1200, 350]];
const opensky: Recipe = {
  id: 'opensky', label: T('Cloud Archipelago'), cell: 32, edge: -60, farColor: '#5a6b45',
  water: { color: '#0b3f5c', wave: 1.1, flow: [0.4, 0.2] },
  height: (x, z) => {
    let y = -60;
    for (const [ix, iz, r, t] of ISLES) {
      const d = Math.hypot(x - ix, z - iz);
      if (d > r * 1.7) continue;
      const q = d / (r * (0.74 + 0.5 * noise2(x / 700, z / 700, 8)));
      const main = ix === 0 && iz === 0;
      y = Math.max(y, q < 1 ? 1.5 + (main ? 14 * smoothstep(1, 0.8, q) + 90 * smoothstep(0.5, 0.1, Math.hypot(x + 1100, z - 1100) / 1500) * fbm2(x / 500, z / 500, 4, 3) : t * (1 - q) ** 1.45 * (0.5 + ridged2(x / 900, z / 900, 4, 5) * 0.9)) : 1.5 - (q - 1) * 90);
    }
    return y;
  },
  airports: [{ name: T('Cloud Harbour'), sign: T('CLOUD HARBOUR AIRPORT'), x: 250, z: -350, heading: 1.05, length: 2700, width: 45, side: 1, big: true }],
  roads: () => [line(4, 8, 2, T('Island Road'), curve((a): P2 => [-900 + 420 * Math.cos(a), 1150 + 420 * Math.sin(a)], 0, 6.2, 0.16))],
  tint: (x, z, h, sl) => {
    const n = noise2(x / 180, z / 180, 4);
    if (h < 0) return mix([152, 160, 120], [34, 74, 84], smoothstep(0, -10, h));
    let c = mix([82, 112, 50], [112, 126, 62], n);
    c = mix(c, [112, 100, 84], smoothstep(300, 520, h + n * 90));
    void sl;
    return mix(c, [222, 208, 166], smoothstep(4.5, 2.4, h));
  },
  trees: (_x, _z, h) => (h > 420 ? 0.1 : 0.9),
  lot: (_r, _x, _z, a, b) => (a > 0.25 ? { w: 9 + a * 5, d: 8 + b * 4, lv: 1 + Math.round(b * 0.7), type: 0, set: 6, gap: 9 } : null),
  places: [{ n: T('Cloud Harbour'), x: -480, z: 1150 }], signals: [], spawn: { x: -480, z: 1150 }, density: 0.25,
  district: (x, z) => { const i = ISLES.findIndex(([ix, iz, r]) => Math.hypot(x - ix, z - iz) < r); return i < 0 ? T('Open ocean') : i === 0 ? T('Cloud Harbour') : T('Isle {0}', [T('One'), T('Two'), T('Three'), T('Four'), T('Five'), T('Six'), T('Seven'), T('Eight'), T('Nine'), T('Ten'), T('Eleven'), T('Twelve')][i - 1]); },
};
export const ISLAND_LIST = ISLES;
export const highway = hwy;
export const valley = axis;

export const RECIPES: Record<FictionId, Recipe> = { mountains, coast, desert, opensky };
/** Invented regions, always presented as such. */
export const FICTION_INFO: Record<FictionId, { label: string; text: string }> = {
  coast: { label: T('Azure Coast'), text: T('A modern seaside city with a high-rise downtown, beaches, islands and a large airport.') },
  mountains: { label: T('Virunga Highlands'), text: T('Snow-capped peaks, a winding gorge and rural villages around a valley airstrip.') },
  desert: { label: T('Red Dune Desert'), text: T('Endless dunes, red mesas, an oasis town and a long test runway.') },
  opensky: { label: T('Cloud Archipelago'), text: T('Green volcanic islands scattered below towering cloud layers.') },
};
