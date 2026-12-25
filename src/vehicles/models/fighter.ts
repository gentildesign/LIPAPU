import type { Scene } from '@babylonjs/core/scene';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import type { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { V3 } from '@/engine/Geo';
import { hex, type Materials } from '@/engine/Materials';
import { atmo } from '@/weather/atmosphere';
import { Rng, clamp, smoothstep } from '@/core/math';
import { T } from '@/core/i18n';
import { CAMERA_MODES, type CameraMode, type Telemetry } from '@/core/types';
import type { AircraftSpec, VehicleDef } from '../catalog';
import { ModelBuilder, pickSpot, wheel, wing, type VehicleModel, type WingSection } from './common';
import type { HotSpot } from './deck';
import { drawEicas, drawNd, drawPfd } from './displays';
import { FIGHTER_PITS } from '../cockpits';
import type { Deck as Cockpit } from '../cockpits/core/controls';
import { GlowBatch } from '@/world/GlowPoints';
import { plumeMaterial } from '@/effects/plume';

/** Fuselage cross-section at a station: z, half width, half height, centre height, squareness (2 = ellipse). */
type St = [number, number, number, number, number];
interface Shape {
  st: St[];
  wing: WingSection[];
  elevonSpan: [number, number];
  canard?: WingSection[];
  tail?: WingSection[];
  fins: { x: number; z: number; h: number; root: number; tip: number; sweep: number; cant: number; y: number }[];
  nozzles: { x: number; y: number; z: number; r: number }[];
  intake: { x: number; y: number; z: number; w: number; h: number; l: number }[];
  canopy: { z0: number; z1: number; y: number; w: number; h: number };
}

const SHAPES: Record<string, Shape> = {
  falcon: {
    st: [[8.1, 0.02, 0.02, -0.06, 2], [7.5, 0.17, 0.16, -0.05, 2], [6.3, 0.36, 0.36, 0, 2], [4.9, 0.5, 0.52, 0.06, 2.1], [3.3, 0.66, 0.64, 0.08, 2.4], [1.4, 1.02, 0.7, 0, 3], [-1.6, 1.0, 0.7, 0, 3], [-4.4, 0.82, 0.68, 0.02, 2.5], [-6.6, 0.62, 0.6, 0.05, 2]],
    wing: [{ p: [0.7, -0.2, 3.1], chord: 8, t: 0.045 }, { p: [2.2, -0.24, -0.7], chord: 4.6, t: 0.045 }, { p: [4.7, -0.3, -3.4], chord: 1.4, t: 0.04 }],
    elevonSpan: [0.9, 4.2], canard: [{ p: [0.62, 0.42, 4.6], chord: 1.7, t: 0.05 }, { p: [1.95, 0.5, 3.5], chord: 0.6, t: 0.04 }],
    fins: [{ x: 0, z: -2.9, h: 2.75, root: 3.5, tip: 1.1, sweep: 2.5, cant: 0, y: 0.5 }], nozzles: [{ x: 0, y: 0.05, z: -6.7, r: 0.58 }],
    intake: [{ x: 0.86, y: 0.02, z: 2.75, w: 0.42, h: 0.94, l: 3.4 }, { x: -0.86, y: 0.02, z: 2.75, w: 0.42, h: 0.94, l: 3.4 }], canopy: { z0: 5.6, z1: 2.1, y: 0.42, w: 0.43, h: 0.56 },
  },
  raptor: {
    st: [[9.9, 0.02, 0.02, -0.1, 2], [9.1, 0.24, 0.2, -0.08, 2], [7.6, 0.55, 0.44, 0, 2], [5.8, 0.82, 0.62, 0.05, 1.8], [3.8, 1.35, 0.7, 0.05, 2.2], [1, 1.95, 0.72, 0, 3.4], [-3, 1.95, 0.7, 0, 3.6], [-6.4, 1.7, 0.62, 0.02, 3.6], [-8.3, 1.4, 0.45, 0.05, 3.4]],
    wing: [{ p: [1.4, 0.05, 3.2], chord: 7.6, t: 0.04 }, { p: [6.6, -0.05, -2.2], chord: 1.7, t: 0.035 }], elevonSpan: [1.9, 5.8],
    tail: [{ p: [1.5, 0, -5.7], chord: 3.2, t: 0.04 }, { p: [4.2, -0.05, -8.1], chord: 1.2, t: 0.035 }],
    fins: [{ x: 1.75, z: -3.6, h: 2.7, root: 3.3, tip: 1.3, sweep: 1.9, cant: 0.46, y: 0.35 }, { x: -1.75, z: -3.6, h: 2.7, root: 3.3, tip: 1.3, sweep: 1.9, cant: -0.46, y: 0.35 }],
    nozzles: [{ x: 0.72, y: 0.05, z: -8.4, r: 0.6 }, { x: -0.72, y: 0.05, z: -8.4, r: 0.6 }],
    intake: [{ x: 1.4, y: -0.1, z: 4.6, w: 0.72, h: 0.96, l: 4.2 }, { x: -1.4, y: -0.1, z: 4.6, w: 0.72, h: 0.96, l: 4.2 }], canopy: { z0: 7.4, z1: 3.4, y: 0.4, w: 0.5, h: 0.62 },
  },
  viper: {
    st: [[8.9, 0.02, 0.02, -0.04, 2], [8.2, 0.18, 0.17, -0.03, 2], [6.8, 0.42, 0.4, 0, 2], [5.2, 0.56, 0.56, 0.05, 2], [3.2, 0.76, 0.66, 0.05, 2.3], [0.5, 1.08, 0.7, 0, 3], [-3, 1.02, 0.7, 0, 3], [-5.6, 0.84, 0.66, 0.02, 2.4], [-7.2, 0.66, 0.6, 0.05, 2]],
    wing: [{ p: [0.8, 0, 0.3], chord: 5.2, t: 0.05 }, { p: [5.9, 0, 1.5], chord: 1.7, t: 0.045 }], elevonSpan: [1.1, 5.2],
    canard: [{ p: [0.7, 0.15, 5.2], chord: 2.2, t: 0.05 }, { p: [2.5, 0.2, 3.7], chord: 0.9, t: 0.045 }],
    fins: [{ x: 0.95, z: -3.6, h: 2.25, root: 2.7, tip: 1, sweep: 1.6, cant: 0.3, y: 0.4 }, { x: -0.95, z: -3.6, h: 2.25, root: 2.7, tip: 1, sweep: 1.6, cant: -0.3, y: 0.4 }],
    nozzles: [{ x: 0, y: 0.05, z: -7.3, r: 0.64 }], intake: [{ x: 0, y: -0.72, z: 3.1, w: 1.2, h: 0.62, l: 4.2 }], canopy: { z0: 6.4, z1: 2.5, y: 0.42, w: 0.45, h: 0.6 },
  },
};

/** Fictional fighter jets: blended bodies, moving surfaces, vectoring nozzle petals, reheat plume and glass canopy. */
export class FighterModel implements VehicleModel {
  readonly root: TransformNode;
  private eye0: V3 = [0, 0, 0];
  /** Interactive cockpit of the flown aircraft; parked ones keep the simple one. */
  readonly interactive: Cockpit | null = null;
  private mode: CameraMode = 'chase';
  private shown: boolean | null = null;
  readonly size: number;
  private b: ModelBuilder;
  private surf: Record<string, TransformNode> = {};
  private gearN: { node: TransformNode; dir: number; axis: 'x' | 'z' }[] = [];
  private plumes: TransformNode[] = [];
  private readonly plume = { level: 0, time: 0 };
  private hot!: PBRMaterial;
  private inner: Mesh[] = [];
  private hide: Mesh[] = [];
  private deck: Mesh[] = [];
  private lights: Mesh[] = [];
  private screens: DynamicTexture | null = null;
  private screenT = 0;
  private t = 0;
  readonly wingTip: V3;
  readonly modes: CameraMode[] = CAMERA_MODES.filter((m) => m !== 'cabin');
  readonly cabin = null;
  readonly wing: { p: V3; to: V3 };
  readonly gear: { p: V3; to: V3 };
  private spots: HotSpot[] = [];

  constructor(scene: Scene, mats: Materials, readonly def: VehicleDef, detail: 'player' | 'parked' = 'player') {
    const s = def.spec as AircraftSpec, S = SHAPES[def.id] ?? SHAPES.falcon, b = (this.b = new ModelBuilder(scene, mats, 'jet_' + def.id + (detail === 'parked' ? 'P' : '')));
    this.root = b.root;
    this.size = s.length * 0.62;
    const zMax = S.st[0][0], zMin = S.st[S.st.length - 1][0], uv = (_r: number, _j: number, p: V3): [number, number] => [p[0] / 14 + 0.5, (p[2] - zMin) / (zMax - zMin)];
    const body = b.part('body').k, N = 28;
    // Smoothly interpolated stations
    const rings: V3[][] = [];
    for (let i = 0; i + 1 < S.st.length; i++) for (let q = 0; q < 4; q++) {
      const f = q / 4, a = S.st[Math.max(0, i - 1)], c0 = S.st[i], c1 = S.st[i + 1], d = S.st[Math.min(S.st.length - 1, i + 2)];
      const cr = (k: number) => 0.5 * (2 * c0[k] + (c1[k] - a[k]) * f + (2 * a[k] - 5 * c0[k] + 4 * c1[k] - d[k]) * f * f + (3 * c0[k] - a[k] - 3 * c1[k] + d[k]) * f ** 3);
      rings.push(section(c0[0] + (c1[0] - c0[0]) * f, Math.max(0.015, cr(1)), Math.max(0.015, cr(2)), cr(3), cr(4), N));
    }
    const e = S.st[S.st.length - 1];
    rings.push(section(e[0], e[1], e[2], e[3], e[4], N));
    // Tub for the pilot, cut into the upper fuselage under the canopy
    for (const r of rings) if (r[0][2] < S.canopy.z0 - 0.3 && r[0][2] > S.canopy.z1 + 0.5) for (let j = 0; j < r.length; j++) if (Math.abs(r[j][0]) < S.canopy.w * 0.98 && r[j][1] > S.canopy.y - 0.5) r[j] = [r[j][0], S.canopy.y - 0.62, r[j][2]];
    body.to('skin').loft(rings, { uv, capEnd: true });

    // Intakes: open boxes with dark throats, faired into the body
    for (const q of S.intake) {
      const z1 = q.z - q.l, hw = q.w / 2, hh = q.h / 2, sl = 0.35, R = (z: number, k: number, dy: number): V3[] => [[q.x - hw * k, q.y - hh * k + dy, z], [q.x + hw * k, q.y - hh * k + dy, z], [q.x + hw * k, q.y + hh * k + dy, z + sl * k], [q.x - hw * k, q.y + hh * k + dy, z + sl * k]];
      body.to('skin').loft([R(q.z, 1, 0), R(q.z - q.l * 0.5, 0.98, 0), R(z1, 0.55, 0.05)], { flat: true, uv });
      body.to('dark').loft([R(q.z - 0.02, 0.88, 0), R(q.z - 1.3, 0.5, 0)], { flat: true, capEnd: true });
      body.to('edge').loft([R(q.z, 1.0, 0), R(q.z + 0.02, 0.88, 0)], { flat: true });
    }
    // Wings, canards, tails, fins
    const mirror = (w: WingSection[], k: number): WingSection[] => w.map((x) => ({ ...x, p: [x.p[0] * k, x.p[1], x.p[2]] as V3 }));
    const cut = 0.8, at = (w: WingSection[], x: number): { le: number; c: number; y: number } => { for (let i = 0; i + 1 < w.length; i++) if (x <= w[i + 1].p[0] || i + 2 === w.length) { const f = (x - w[i].p[0]) / (w[i + 1].p[0] - w[i].p[0]); return { le: w[i].p[2] + (w[i + 1].p[2] - w[i].p[2]) * f, c: w[i].chord + (w[i + 1].chord - w[i].chord) * f, y: w[i].p[1] + (w[i + 1].p[1] - w[i].p[1]) * f }; } return { le: 0, c: 1, y: 0 }; };
    for (const k of [1, -1]) {
      const q = k > 0 ? 'R' : 'L';
      wing(body.to('skin'), mirror(S.wing, k), 'x', 0.004, 0, cut);
      const [x0, x1] = S.elevonSpan, A = at(S.wing, x0), B = at(S.wing, x1), xm = (x0 + x1) / 2, M = at(S.wing, xm), hz = M.le - M.c * cut, p = b.part('elevon' + q, [k * xm, M.y, hz]);
      const ring = (x: number, o: { le: number; c: number; y: number }): V3[] => [[k * (x - xm), o.y - M.y + o.c * 0.014, o.le - o.c * cut - hz], [k * (x - xm), o.y - M.y, o.le - o.c - hz], [k * (x - xm), o.y - M.y - o.c * 0.014, o.le - o.c * cut - hz]];
      p.k.to('skin').loft([ring(x0, A), ring(x1, B)], { flat: true, capStart: true, capEnd: true, uv: (_r, _j, v) => [(v[0] + k * xm) / 14 + 0.5, (v[2] + hz - zMin) / (zMax - zMin)] });
      this.surf['elevon' + q] = p.node;
      for (const [name, w] of [['canard', S.canard], ['tail', S.tail]] as const) if (w) {
        const piv: V3 = [k * w[0].p[0], w[0].p[1], w[0].p[2] - w[0].chord * 0.5], n = b.part(name + q, piv);
        wing(n.k.to('skin'), w.map((x) => ({ ...x, p: [k * (x.p[0] - w[0].p[0]), x.p[1] - piv[1], x.p[2] - piv[2]] as V3 })), 'x', 0);
        this.surf[name + q] = n.node;
      }
      // Wing-tip rails (plain aerodynamic fairings)
      const tip = S.wing[S.wing.length - 1];
      body.to('edge').tube([[k * (tip.p[0] + 0.05), tip.p[1], tip.p[2] + 0.5], [k * (tip.p[0] + 0.05), tip.p[1], tip.p[2] - tip.chord - 0.1]], 0.06, 8);
    }
    const tp = S.wing[S.wing.length - 1];
    this.wingTip = [tp.p[0], tp.p[1], tp.p[2] - tp.chord];
    // With two fins the camera sits ahead of them and looks back along the wing
    this.wing = S.fins.length > 1 ? { p: [-0.75, 1.5, S.canopy.z1 - 0.4], to: [-tp.p[0] * 0.86, tp.p[1] + 0.1, tp.p[2] - tp.chord * 0.4] } : { p: [-0.9, 1.25, zMin * 0.62], to: [-tp.p[0] * 0.62, tp.p[1] + 0.1, tp.p[2] + 0.6] };
    this.gear = { p: [-(s.mainX + 1.4), -s.gearHeight * 0.35, s.mainZ + 3.4], to: [s.mainX * 0.2, -s.gearHeight * 0.85, s.mainZ] };
    S.fins.forEach((f, i) => {
      const n = b.part('fin' + i, [f.x, f.y, f.z]);
      wing(n.k.to('skin'), [{ p: [0, 0, f.root * 0.5], chord: f.root, t: 0.05 }, { p: [0, f.h, f.root * 0.5 - f.sweep], chord: f.tip, t: 0.045 }], 'y', 0, 0, 0.74);
      n.node.rotation.z = -f.cant;
      const rz = f.root * 0.5 - f.root * 0.74, r = b.part('rud' + i, [0, 0, rz], n.node);
      const rr = (h: number): V3[] => { const u = h / f.h, c = f.root + (f.tip - f.root) * u, z = f.root * 0.5 - f.sweep * u - c * 0.74 - rz; return [[c * 0.022, h, z], [0, h, z - c * 0.26], [-c * 0.022, h, z]]; };
      r.k.to('accent').loft([rr(f.h * 0.12), rr(f.h * 0.92)], { flat: true, capStart: true, capEnd: true });
      this.surf['rud' + i] = r.node;
    });
    // Nozzles, hot interiors, plumes
    for (const n of S.nozzles) {
      const a: V3 = [n.x, n.y, n.z + 0.5], z: V3 = [n.x, n.y, n.z - 0.75];
      body.to('burnt').drum(a, z, [[0, n.r * 1.06], [0.4, n.r * 1.08], [1, n.r * 0.86]], 26);
      body.to('dark').drum(a, z, [[1, n.r * 0.86], [0.6, n.r * 0.78], [0.35, n.r * 0.7]], 26);
      body.to('hot').drum(a, z, [[0.4, n.r * 0.74], [0.35, 0.02]], 22);
      for (let i = 0; i < 18; i++) { const q = (i / 18) * 6.2832; body.to('edge').beam([n.x + Math.cos(q) * n.r * 1.09, n.y + Math.sin(q) * n.r * 1.09, n.z + 0.02], [n.x + Math.cos(q) * n.r * 0.87, n.y + Math.sin(q) * n.r * 0.87, n.z - 0.74], 0.03); }
      const p = b.part('plume' + this.plumes.length, [n.x, n.y, n.z - 0.7]);
      for (const [r, l] of [[0.86, 1], [0.46, 0.72]]) p.k.to('plume').drum([0, 0, 0], [0, 0, -6.5 * l], [[0, n.r * r], [0.1, n.r * r * 1.1], [0.3, n.r * r * 0.98], [0.6, n.r * r * 0.68], [1, 0.03]], 24);
      this.plumes.push(p.node);
    }
    // Canopy and cockpit
    const C = S.canopy, cl = C.z0 - C.z1, eyeZ = C.z0 - cl * 0.5, cz: V3[][] = [];
    for (let i = 0; i <= 14; i++) { const f = i / 14, k = canopyK(f); cz.push(Array.from({ length: 15 }, (_, j): V3 => { const a = (j / 14) * Math.PI; return [Math.cos(a) * C.w * k, C.y + Math.sin(a) * C.h * k, C.z0 - cl * f]; })); }
    const can = b.part('canopy');
    can.k.to('canopy').loft(cz, { closed: false });
    const fr = b.part('frame').k;
    for (const i of [3, 13]) fr.to('edge').tube(cz[i], 0.022, 6);
    fr.to('edge').tube(cz.map((r) => r[0]), 0.03, 6);
    fr.to('edge').tube(cz.map((r) => r[14]), 0.03, 6);
    this.eye0 = [0, C.y + C.h * 0.62, eyeZ + 0.05];
    const make = detail === 'player' ? FIGHTER_PITS[def.id] : undefined;
    if (make) {
      this.interactive = make(b, this.root, def, { canopy: C, at: (z) => stationAt(S.st, z), sill: (y, z) => canopyW(C, y, z) });
      // Seat seen through the canopy from outside; the interactive cockpit has its own
      can.k.to('panelD').box(0, C.y - 0.25, eyeZ - 0.45, 0.5, 0.75, 0.16);
    } else {
      if (detail === 'player') this.cockpit(C, eyeZ);
      fr.to('panelD').box(0, C.y - 0.25, eyeZ - 0.45, 0.5, 0.75, 0.16);
    }
    // Pitot
    body.to('edge').tube([[0, S.st[0][3], zMax - 0.05], [0, S.st[0][3], zMax + 0.7]], [0.03, 0.008], 6);

    // Landing gear
    const gh = s.gearHeight, leg = (name: string, x: number, z: number, top: number, r: number, axis: 'x' | 'z', dir: number, twin: boolean) => {
      const p = b.part(name, [x, top, z]), H = -gh - top;
      p.k.to('steel').tube([[0, 0, 0], [0, H + r, 0]], r * 0.2, 8);
      p.k.to('steel').tube([[0, H * 0.55, 0], [0, 0, -r * 1.6]], r * 0.1, 6);
      for (const o of twin ? [-0.13, 0.13] : [0.12 * Math.sign(x || 1)]) wheel(p.k, [o, H + r, 0], r, twin ? 0.13 : 0.22, 20);
      p.k.to('skinFlat').box(axis === 'x' ? 0 : dir * 0.24, H * 0.62, axis === 'x' ? -0.24 : 0, axis === 'x' ? 0.4 : 0.03, -H * 0.55, axis === 'x' ? 0.03 : 0.75);
      this.gearN.push({ node: p.node, dir, axis });
    };
    leg('gn', 0, s.nose, -0.35, 0.27, 'x', 1, true);
    leg('gr', s.mainX, s.mainZ, -0.4, 0.38, 'z', 1, false);
    leg('gl', -s.mainX, s.mainZ, -0.4, 0.38, 'z', -1, false);

    const col = def.colors, paint = b.canvas('paint', 1024, 1024, (c) => paintJet(c, def));
    const P = 'jet' + def.id;
    const groups = b.finish((n) => {
      if (n.startsWith('ck') && this.interactive) return this.interactive.material(n);
      switch (n) {
        case 'skin': return mats.pbr(P + 'S', '#ffffff', 0.44, 0.25, (m) => { m.albedoTexture = paint; m.clearCoat.isEnabled = true; m.clearCoat.intensity = 0.25; m.clearCoat.roughness = 0.3; });
        case 'skinFlat': return mats.pbr(P + 'SF', col.body, 0.5, 0.2);
        case 'accent': return mats.pbr(P + 'A', col.accent, 0.45, 0.1);
        case 'edge': return mats.pbr(P + 'E', col.second, 0.5, 0.4);
        case 'dark': return mats.pbr('airDark', '#15181a', 0.6, 0.3);
        case 'burnt': return mats.pbr('jetBurnt', '#5a5048', 0.38, 0.9);
        case 'hot': return (this.hot = mats.pbr(P + 'H', '#1a1210', 0.8, 0, (m) => { m.emissiveColor = hex('#ff7a2a'); }));
        case 'plume': return plumeMaterial(scene, () => this.plume);
        case 'canopy': return mats.pbr('jetCanopy', '#20282c', 0.03, 0.1, (m) => { m.alpha = 0.3; m.backFaceCulling = false; m.environmentIntensity = 1.2; });
        case 'steel': return mats.pbr('airSteel', '#a9afb2', 0.4, 0.75);
        case 'tyre': return mats.pbr('tyre', '#161616', 0.85);
        case 'rim': return mats.pbr('airRim', '#9aa0a3', 0.4, 0.8);
        case 'screen': return mats.pbr(P + 'Scr', '#000000', 0.25, 0, (m) => { m.emissiveTexture = this.screens; m.emissiveColor.set(1, 1, 1); m.emissiveIntensity = 0.85; });
        case 'panel': return mats.cabin('cpPanel', '#4a5358', 0.8);
        case 'panelD': return mats.cabin('cpPanelD', '#2a3035', 0.85, 1.6);
        default: return mats.pbr('cpKnob', '#d7dadb', 0.4, 0.4);
      }
    });
    for (const m of groups.get('cockpit') ?? []) this.inner.push(m);
    // The interactive cockpit is drawn only from the cockpit view
    for (const [name, ms] of groups) if (name.startsWith('deck')) this.deck.push(...ms);
    this.hide.push(...(groups.get('canopy') ?? []));
    // Reheat light on nozzle and glow sprites
    const mk = (fn: (g: GlowBatch) => void) => { const g = new GlowBatch(); fn(g); const m = g.build('lamp_jet', scene)!; m.parent = this.root; this.lights.push(m); b.meshes.push(m); };
    mk((g) => { g.add(-tp.p[0], tp.p[1], tp.p[2] - 0.6, 1.6, 0.06, 0.04, 0.22); g.add(tp.p[0], tp.p[1], tp.p[2] - 0.6, 0.06, 1.5, 0.25, 0.22); });
    mk((g) => { const f = S.fins[0]; g.add(0, f.y + f.h * Math.cos(f.cant), f.z - f.sweep, 2.4, 2.5, 2.6, 0.3, [0, 0, 0], 0.3); });
    mk((g) => g.add(0, -gh * 0.5, s.nose + 0.15, 4, 3.9, 3.5, 0.35));
    mk((g) => { for (const n of S.nozzles) g.add(n.x, n.y, n.z - 1.2, 3.2, 1.5, 0.55, n.r * 2.1, [0, 0, -1]); });
  }

  private cockpit(C: Shape['canopy'], z: number) {
    const k = this.b.part('cockpit').k, w = C.w * 0.94, y = C.y + 0.1;
    this.screens = this.b.canvas('screens', 1536, 512, (c) => { c.fillStyle = '#05080b'; c.fillRect(0, 0, 1536, 512); }, false);
    k.to('panelD').loft([[[-w, y - 0.06, z + 0.62], [w, y - 0.06, z + 0.62], [w * 0.86, y + 0.0, z + 0.6], [-w * 0.86, y + 0.0, z + 0.6]], [[-w * 0.8, y - 0.16, z + 1.0], [w * 0.8, y - 0.16, z + 1.0], [w * 0.6, y - 0.07, z + 1.0], [-w * 0.6, y - 0.07, z + 1.0]]], { flat: true, capStart: true });
    k.to('panel').quad([-w, y - 0.6, z + 0.56], [w, y - 0.6, z + 0.56], [w, y - 0.03, z + 0.64], [-w, y - 0.03, z + 0.64], [0, 0, -1]);
    for (const [x0, x1, u] of [[-w * 0.96, -w * 0.36, 0], [-w * 0.3, w * 0.3, 1], [w * 0.36, w * 0.96, 2]]) k.to('screen').quad([x0, y - 0.36, z + 0.585], [x1, y - 0.36, z + 0.585], [x1, y - 0.07, z + 0.625], [x0, y - 0.07, z + 0.625], [0, 0, -1], [u / 3, 0, (u + 1) / 3, 1]);
    for (const s of [-1, 1]) { k.to('panel').box(s * w * 0.86, y - 0.55, z, w * 0.34, 0.4, 1.4); for (let i = 0; i < 8; i++) k.to('knob').cyl(s * w * 0.86, y - 0.15, z + 0.45 - i * 0.09, 0.013, 0.025, 6); }
    k.to('panelD').tube([[w * 0.72, y - 0.2, z + 0.2], [w * 0.7, y - 0.03, z + 0.24]], 0.028, 8);
    k.to('panelD').box(-w * 0.72, y - 0.16, z + 0.2, 0.07, 0.12, 0.13);
    this.spots.push({ p: [w * 0.03, y - 0.2, z + 0.6], r: 0.16, label: T('Navigation map'), act: 'map' }, { p: [-w * 0.72, y - 0.1, z + 0.2], r: 0.09, label: T('Afterburner'), act: 'afterburner' }, { p: [-w * 0.86, y - 0.15, z + 0.42], r: 0.05, label: T('Landing gear'), act: 'gear' }, { p: [w * 0.86, y - 0.15, z + 0.42], r: 0.05, label: T('Engine start'), act: 'engine' }, { p: [w * 0.86, y - 0.15, z + 0.15], r: 0.05, label: T('Lights'), act: 'lights' });
    // Head-up display combiner frame
    for (const s of [-1, 1]) k.to('panelD').beam([s * 0.13, y - 0.01, z + 0.72], [s * 0.12, y + 0.24, z + 0.6], 0.012);
  }

  setView(mode: CameraMode) {
    // Called every frame: the meshes change only when the view does
    const on = mode === 'cockpit';
    this.mode = mode;
    if (on === this.shown) return;
    this.shown = on;
    for (const m of this.hide) m.setEnabled(!on);
    this.interactive?.setVisible(on);
    for (const m of this.deck) m.setEnabled(on);
  }
  // Eye point: the seat or instrument view chosen in the interactive cockpit
  get eye(): V3 {
    const c = this.interactive;
    return c ? c.views[c.view].eye : this.eye0;
  }
  get eyePitch() {
    const c = this.interactive;
    return c ? c.views[c.view].pitch : 0.17;
  }
  get eyeYaw() {
    const c = this.interactive;
    return c ? c.views[c.view].yaw : 0;
  }
  get eyeFov() {
    const c = this.interactive;
    return c ? c.views[c.view].fov : 1;
  }
  pick(px: number, py: number): HotSpot | null {
    if (this.interactive) { const label = this.interactive.hover(px, py); return label ? { p: [0, 0, 0], r: 0, label } : null; }
    return pickSpot(this.root, this.spots, px, py);
  }

  update(dt: number, t: Telemetry, ctl: { pitch: number; roll: number; yaw: number }) {
    this.t += dt;
    const k = Math.min(1, dt * 14), go = (n: string, x: number, ax: 'x' | 'y' = 'x') => { const o = this.surf[n]; if (o) o.rotation[ax] += (x - o.rotation[ax]) * k; };
    const fl = (t.flaps / t.flapSteps) * 0.3;
    for (const [q, s] of [['R', 1], ['L', -1]] as const) {
      go('elevon' + q, ctl.roll * s * 0.38 + ctl.pitch * (this.surf.tailR ? 0.05 : 0.32) - fl);
      go('tail' + q, ctl.pitch * 0.34 + ctl.roll * s * 0.16);
      go('canard' + q, -ctl.pitch * 0.34 - fl * 0.4 + t.aoa * 0.5);
    }
    for (const i of [0, 1]) go('rud' + i, -ctl.yaw * 0.45 + (t.spoilers * 0.5 * (i ? -1 : 1) * (this.surf.rud1 ? 1 : 0)), 'y');
    for (const g of this.gearN) { const r = 1 - smoothstep(0, 1, t.gear); g.node.setEnabled(t.gear > 0.02); if (g.axis === 'x') g.node.rotation.x = -r * 1.6; else g.node.rotation.z = -g.dir * r * 1.55; }
    const n1 = t.engines.reduce((a, e) => a + e.n1, 0) / (t.engines.length || 1), ab = t.afterburner;
    this.hot.emissiveIntensity = Math.pow(n1, 3) * 1.6 + ab * 9;
    this.plume.level = ab * 1.15 + Math.max(0, n1 - 0.85) * 0.5;
    this.plume.time = this.t;
    for (const p of this.plumes) { p.setEnabled(ab > 0.02 || n1 > 0.88); const f = 0.35 + ab * (0.9 + 0.1 * Math.sin(this.t * 83)); p.scaling.set(1, 1, f); }
    // Exterior lamps follow the cockpit switches when the aircraft has its systems
    const lp = t.lamps;
    this.lights[0].setEnabled(lp ? lp.nav : t.lights || atmo.night > 0.3);
    this.lights[1].setEnabled(lp ? lp.strobe || lp.beacon : t.lights);
    this.lights[2].setEnabled(lp ? (lp.landing || lp.taxi) && t.gear > 0.5 : t.lights && t.gear > 0.5);
    this.lights[3].setEnabled(ab > 0.1);
    if (this.mode === 'cockpit' && this.interactive) this.interactive.update(dt, t, ctl);
    if (this.screens) { this.screenT -= dt; if (this.screenT <= 0) { this.screenT = 0.08; const c = this.screens.getContext() as unknown as CanvasRenderingContext2D; c.save(); drawPfd(c, 512, t); c.translate(512, 0); drawNd(c, 512, t); c.translate(512, 0); drawEicas(c, 512, 512, t); c.restore(); this.screens.update(true); } }
  }
  dispose() {
    this.interactive?.dispose();
    this.b.dispose();
  }
}

/** Size of the canopy section along its length (f 0 at the front, 1 at the rear). */
function canopyK(f: number) {
  return Math.pow(Math.sin(Math.PI * clamp(f * 0.94 + 0.03, 0, 1)), 0.62) * (f < 0.5 ? 1 : 1 - (f - 0.5) * 0.25);
}
/** Half width of the canopy at a height and a station: its sections are half ellipses on the sill. */
function canopyW(C: Shape['canopy'], y: number, z: number) {
  const f = (C.z0 - z) / (C.z0 - C.z1);
  if (f < 0 || f > 1) return 0;
  const k = canopyK(f), q = (y - C.y) / (C.h * k);
  return q > 1 ? 0 : C.w * k * Math.sqrt(1 - Math.max(0, q) ** 2);
}

/** Fuselage at a station, between the stations of the shape: half width, half height, centre height. */
function stationAt(st: St[], z: number) {
  let i = 0;
  while (i + 2 < st.length && st[i + 1][0] > z) i++;
  const a = st[i], b = st[i + 1], f = clamp((a[0] - z) / Math.max(1e-6, a[0] - b[0]), 0, 1);
  return { w: a[1] + (b[1] - a[1]) * f, h: a[2] + (b[2] - a[2]) * f, y: a[3] + (b[3] - a[3]) * f };
}

/** Superellipse ring. */
function section(z: number, w: number, h: number, y: number, p: number, n: number): V3[] {
  return Array.from({ length: n }, (_, j): V3 => { const a = (j / n) * 6.28318, c = Math.cos(a), s = Math.sin(a), e = 2 / Math.max(1.6, p); return [Math.sign(c) * Math.pow(Math.abs(c), e) * w, y + Math.sign(s) * Math.pow(Math.abs(s), e) * h, z]; });
}

/** Display-team paint: panel lines, soft camouflage or stripes, and an invented squadron number. */
function paintJet(c: CanvasRenderingContext2D, def: VehicleDef) {
  const N = 1024, { body, accent, second } = def.colors, r = new Rng(def.id.length * 131 + def.name.charCodeAt(0));
  c.fillStyle = body;
  c.fillRect(0, 0, N, N);
  if (def.id !== 'viper') { c.globalAlpha = 0.34; c.fillStyle = second; for (let i = 0; i < 15; i++) { const x = r.range(0, N), y = r.range(0, N), w = r.range(70, 190); c.beginPath(); for (let a = 0; a <= 12; a++) { const q = (a / 12) * 6.283, d = w * (0.6 + 0.4 * Math.sin(q * 3 + i)); c.lineTo(x + Math.cos(q) * d, y + Math.sin(q) * d * 0.7); } c.fill(); } c.globalAlpha = 1; }
  else { c.fillStyle = accent; for (const s of [-1, 1]) { c.beginPath(); c.moveTo(512 + s * 40, 300); c.lineTo(512 + s * 460, 520); c.lineTo(512 + s * 460, 600); c.lineTo(512 + s * 40, 400); c.fill(); } c.fillStyle = second; c.fillRect(498, 0, 28, N); }
  c.fillStyle = accent;
  for (const s of [-1, 1]) { c.beginPath(); c.moveTo(512 + s * 300, 640); c.lineTo(512 + s * 420, 700); c.lineTo(512 + s * 420, 724); c.lineTo(512 + s * 300, 668); c.fill(); }
  c.strokeStyle = 'rgba(10,14,18,.2)';
  c.lineWidth = 2;
  for (let i = 0; i < 11; i++) { const y = 50 + i * 88; c.beginPath(); c.moveTo(r.range(0, 420), y); c.lineTo(r.range(600, N), y + r.range(-8, 8)); c.stroke(); }
  for (const x of [430, 470, 554, 594, 250, 774]) { c.beginPath(); c.moveTo(x, 40); c.lineTo(x + r.range(-20, 20), 980); c.stroke(); }
  c.fillStyle = 'rgba(10,14,18,.25)';
  for (let i = 0; i < 260; i++) c.fillRect(r.range(120, 900), r.range(60, 980), 2, 2);
  c.fillStyle = second;
  c.font = '800 54px Arial';
  c.textAlign = 'center';
  c.fillText(def.id === 'falcon' ? '07' : def.id === 'raptor' ? '21' : '33', 330, 590);
}
