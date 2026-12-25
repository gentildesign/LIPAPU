import type { Scene } from '@babylonjs/core/scene';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import type { Material } from '@babylonjs/core/Materials/material';
import type { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Geo, V3 } from '@/engine/Geo';
import type { Materials } from '@/engine/Materials';
import { castShadow } from '@/engine/Stage';
import { atmo } from '@/weather/atmosphere';
import { clamp01, lerp, smoothstep } from '@/core/math';
import { CAMERA_MODES, type CameraMode, type Telemetry } from '@/core/types';
import { GlowBatch } from '@/world/GlowPoints';
import { liveryOf, type Livery, type VehicleDef } from '../catalog';
import { buildCabin, type CabinInfo } from './cabin';
import { airfoil, ModelBuilder, pickSpot, wheel, wing, type VehicleModel } from './common';
import { buildDeck, DECK_COLORS, pilotEye, type Deck, type HotSpot } from './deck';
import { COCKPITS } from '../cockpits';
import type { Deck as Cockpit } from '../cockpits/core/controls';
import { drawEicas, drawMcp, drawNd, drawPfd } from './displays';
import { cduKeys, drawCdu, drawDials, drawInfo, drawPlan, drawSystems, paintCard, paintOverhead, paintPedestal } from './instruments';
import { paintBody, paintFin, paintGlow } from './paint';
import { dimsOf, type Dims } from './shapes';

type C2 = CanvasRenderingContext2D;
const CUT = 0.77;
const REG = '9S-WIM';

/** Every civil aircraft: built from its own measures, with moving surfaces, gear, propellers or fans, cockpit and cabin. */
export class AirlinerModel implements VehicleModel {
  root: TransformNode;
  private readonly eye0: V3;
  private readonly pitch0: number;
  readonly size: number;
  readonly wingTip: V3;
  readonly modes: CameraMode[];
  readonly cabin: CabinInfo | null = null;
  readonly wing: { p: V3; to: V3 };
  readonly gear: { p: V3; to: V3 };
  private b: ModelBuilder;
  private D: Dims;
  private L: Livery;
  private surf: Record<string, { node: TransformNode; y: number; z: number; slide: number }> = {};
  private fans: { node: TransformNode; disc: TransformNode | null; blades: TransformNode | null }[] = [];
  private legs: { node: TransformNode; axis: 'x' | 'z'; dir: number }[] = [];
  private outer: Mesh[] = [];
  private inner: Mesh[] = [];
  private inside: Mesh[] = [];
  private lamps: Mesh[] = [];
  private deck: Deck | null = null;
  /** Interactive cockpit, for the aircraft that have one; the others keep their deck. */
  readonly interactive: Cockpit | null = null;
  private screens: { t: DynamicTexture; draw: (c: C2, t: Telemetry) => void }[] = [];
  private turn = 0;
  private screenT = 0;
  private mode: CameraMode | null = null;
  private night: PBRMaterial[] = [];
  /** Printed panels: faint by day, lit from behind after dark. */
  private lit: PBRMaterial[] = [];

  constructor(scene: Scene, private mats: Materials, readonly def: VehicleDef, private detail: 'player' | 'parked' = 'player', livery = 'house') {
    const s = def.spec, player = detail === 'player', D = (this.D = dimsOf(def.id, s)), S = D.S, r = S.r;
    this.L = liveryOf(def, livery);
    const b = (this.b = new ModelBuilder(scene, mats, 'air_' + def.id + (player ? '' : 'P')));
    this.root = b.root;
    this.size = Math.max(D.L, s.span) * 0.55;
    this.eye0 = pilotEye(D);
    this.pitch0 = s.deck === 'light' ? 0.09 : 0.13;
    this.wingTip = [D.hs, D.wy(D.hs), D.le(D.hs) - D.ch(D.hs)];
    const high = S.wingY > r * 0.5, light = S.windows === 'light';
    this.wing = { p: [-(r + (light ? 0.45 : 0.55)), high ? S.wingY - (light ? 0.35 : -0.75) : S.wingY + r * (light ? 1.5 : 1.15), S.engine === 'rear' ? D.le(r) + S.rootChord * 0.45 : D.le(r) - S.rootChord * (light ? 1.5 : 1.3)], to: [-D.hs * 0.7, D.wy(D.hs * 0.7) + (high && light ? -0.4 : 0.25), D.le(D.hs * 0.7) - D.ch(D.hs * 0.7) * 0.4] };
    this.gear = light || S.body ? { p: [-(s.mainX + 0.95), -s.gearHeight * 0.3, s.mainZ + 2.3], to: [s.mainX * 0.2, -s.gearHeight * 0.9, s.mainZ] } : { p: [-r * 0.35, -(r * S.oval + 0.4), s.mainZ + s.gearHeight * 2.4], to: [s.mainX * 0.5, -s.gearHeight * 0.95, s.mainZ] };

    this.fuselage();
    for (const side of [1, -1]) this.half(side);
    this.fin();
    this.undercarriage();
    if (player) {
      const home = b.root;
      const make = COCKPITS[def.id];
      if (make) this.interactive = make(b, D, home, def);
      else this.deck = buildDeck(b, D, s.deck, home);
      this.cabin = buildCabin(b, D, home);
    }
    this.modes = CAMERA_MODES.filter((m) => m !== 'cabin' || !!this.cabin);
    const mat = this.surfaces();
    if (player) {
      const groups = b.finish(mat);
      for (const [name, ms] of groups) (name.startsWith('deck') ? this.inner : name === 'cabin' ? this.inside : name === 'skin' ? this.outer : []).push(...ms);
      // The skin is a few centimetres away: shadow maps are too coarse there and would hatch the lining, so the cabin lives on its own light
      scene.getLightByName('sun')?.excludedMeshes.push(...this.inside);
      this.lights();
      this.setView('chase');
    } else b.melt(mat);
    b.each(() => { for (const m of this.night) m.emissiveIntensity = atmo.night * 0.9; for (const m of this.lit) m.emissiveIntensity = 0.03 + atmo.night * 0.34; });
  }

  // ------------------------------------------------------------ airframe
  private fuselage() {
    const { S, L, zT, stations, s } = this.D, r = S.r, k = this.b.part('skin').k, N = this.detail === 'player' ? 28 : 14;
    // One half per side, so that the paint reads correctly on both
    for (const side of [1, -1]) {
      const rings = stations.map((q) => Array.from({ length: N + 1 }, (_, j): V3 => { const a = (j / N) * Math.PI, e = 2 / q.e, sn = Math.sin(a), cs = Math.cos(a); return [side * q.w * Math.pow(Math.max(0, sn), e), q.y + q.h * Math.sign(cs) * Math.pow(Math.abs(cs), e), q.z]; }));
      k.to('livery').loft(rings, { closed: false, uv: (_i, j, p) => { const u = (p[2] - zT) / L; return [side > 0 ? u : 1 - u, (side > 0 ? 1 : 0.5) - (j / N) * 0.5]; } });
    }
    const last = stations[stations.length - 1], first = stations[0];
    k.to('dark').drum([0, last.y, last.z + 0.004], [0, last.y, last.z], [[0, Math.min(last.w, last.h) * 0.98], [1, 0]], 14);
    if (S.engine === 'nose') k.to('white').drum([0, first.y, first.z - 0.01], [0, first.y, first.z], [[0, first.w * 1.02], [1, 0]], 18);
    // Fairing between the wing and the belly
    if (S.wingY < 0 && S.windows !== 'light') {
      const bf: V3[][] = [];
      for (const t of [0, 0.12, 0.3, 0.5, 0.7, 0.88, 1]) { const q = Math.sin(Math.PI * clamp01(t * 0.92 + 0.04)); bf.push(Array.from({ length: 16 }, (_, j): V3 => { const a = (j / 16) * 6.2832; return [Math.sin(a) * r * (0.5 + 0.55 * q), -r * S.oval * 0.74 + Math.cos(a) * r * (0.12 + 0.36 * q), lerp(S.rootChord * 0.85, -S.rootChord * 0.95, t)]; })); }
      k.to('belly').loft(bf, { capStart: true, capEnd: true });
    }
    if (S.sponson) for (const o of [1, -1]) { const f: V3[][] = []; for (const t of [0, 0.12, 0.35, 0.65, 0.88, 1]) { const q = Math.pow(Math.sin(Math.PI * clamp01(t * 0.94 + 0.03)), 0.6); f.push(Array.from({ length: 12 }, (_, j): V3 => { const a = (j / 12) * 6.2832; return [o * (r * 0.86 + Math.sin(a) * 0.62 * q), -r * 0.72 + Math.cos(a) * 0.52 * q, s.mainZ + lerp(2.7, -2.7, t)]; })); } k.to('belly').loft(f, { capStart: true, capEnd: true }); }
    if (S.wingY > r * 0.9) { const c = S.rootChord, f: V3[][] = []; for (const t of [0, 0.15, 0.5, 0.85, 1]) { const q = Math.pow(Math.sin(Math.PI * clamp01(t * 0.94 + 0.03)), 0.6); f.push(Array.from({ length: 13 }, (_, j): V3 => { const a = (j / 12) * Math.PI; return [Math.cos(a) * r * 0.78 * q, S.wingY - 0.35 + Math.sin(a) * 0.52 * q, S.wingZ * c + lerp(0.6, -c - 0.7, t)]; })); } k.to('white').loft(f, { closed: false }); }
    // Aerials, pitot tubes
    const top = this.D.at(0), aer = this.b.part('trim').k.to('white2');
    for (const z of S.body ? [-L * 0.1] : [L * 0.12, -L * 0.14]) { const q = this.D.at(z), h = Math.min(0.42, r * 0.28); wing(aer, [{ p: [0, q.y + q.h - 0.02, z], chord: h * 0.9, t: 0.09 }, { p: [0, q.y + q.h + h, z - h * 0.5], chord: h * 0.45, t: 0.09 }], 'y', 0); }
    void top;
  }

  private half(side: number) {
    const { S, s, hs, le, ch, wy, zT, tail, at } = this.D, b = this.b, r = S.r, light = S.windows === 'light', prop = s.power !== 'jet', Q = side > 0 ? 'R' : 'L', body = b.part('body' + Q).k, skin = b.part('skin').k, W = prop ? 'white' : 'wing';
    const th = (x: number) => (prop ? lerp(0.155, 0.12, x / hs) : lerp(0.135, 0.1, x / hs)), last = hs * (S.tip === 'none' ? 0.985 : 0.965);
    const sec = (x: number) => ({ p: [side * x, wy(x), le(x)] as V3, chord: ch(x), t: th(x) });
    const inner = Math.min(r * 1.02, S.body ? at(0).w * 1.02 : r * 1.02);
    wing(skin.to(W), [sec(r * 0.2), sec(inner)], 'x', 0.022, 0, CUT);
    wing(body.to(W), [inner, hs * 0.38, hs * 0.7, last].map(sec), 'x', 0.022, 0, CUT);
    wing(body.to(W), [sec(hs * 0.955), sec(last)], 'x', 0.022);
    this.tip(body.to(S.tip === 'none' || S.tip === 'rake' ? W : 'accent'), side, last);
    if (!prop) for (const [x0, x1] of [[inner * 1.02, hs * 0.36], [hs * 0.4, hs * 0.93]]) { // Slats: bright leading edge
      const e = (x: number): V3[] => { const c = ch(x), z = le(x); return [[side * x, wy(x) + c * 0.032, z - c * 0.055], [side * x, wy(x) + c * 0.014, z + 0.012], [side * x, wy(x) - c * 0.018, z - c * 0.03]]; };
      body.to('chrome').loft([e(x0), e(x1)], { closed: false });
    }
    const moving = (name: string, x0: number, x1: number, slide = 0) => {
      const xm = (x0 + x1) / 2, hz = le(xm) - ch(xm) * CUT, y = wy(xm) + ch(xm) * 0.012, p = b.part(name, [side * xm, y, hz]);
      const pt = (x: number, f: number, q: number): V3 => [side * (x - xm), wy(x) - wy(xm) + q * ch(x), le(x) - ch(x) * f - hz], h = th(xm) * 0.25;
      const ring = (x: number): V3[] => [pt(x, CUT - 0.008, h), pt(x, 1, 0.002), pt(x, 1, -0.003), pt(x, CUT - 0.008, -h * 0.65)];
      p.k.to(W).loft([ring(x0), ring(x1)], { flat: true, capStart: true, capEnd: true });
      this.surf[name] = { node: p.node, y, z: hz, slide: slide * ch(xm) };
    };
    if (prop) { moving('flapIn' + Q, inner * 1.04, hs * 0.58, 0.05); moving('ail' + Q, hs * 0.6, hs * 0.95); }
    else {
      moving('flapIn' + Q, r * 1.06, hs * 0.38, 0.13); moving('flapOut' + Q, hs * 0.39, hs * 0.7, 0.13); moving('ail' + Q, hs * 0.71, hs * 0.95);
      const x0 = hs * 0.22, x1 = hs * 0.62, xm = (x0 + x1) / 2, f0 = 0.6, hz = le(xm) - ch(xm) * f0, y = wy(xm) + ch(xm) * 0.062, p = b.part('spl' + Q, [side * xm, y, hz]), pt = (x: number, f: number, q: number): V3 => [side * (x - xm), wy(x) - wy(xm) + q * ch(x), le(x) - ch(x) * f - hz];
      const g = (x: number): V3[] => [pt(x, f0, 0.004), pt(x, CUT - 0.02, -0.022), pt(x, CUT - 0.02, -0.03), pt(x, f0, -0.006)];
      p.k.to('grey').loft([g(x0), g(x1)], { flat: true, capStart: true, capEnd: true });
      this.surf['spl' + Q] = { node: p.node, y, z: hz, slide: 0 };
      for (const f of [0.3, 0.52, 0.66]) { const x = hs * f, c = ch(x); body.to(W).tube([[side * x, wy(x) - c * 0.05, le(x) - c * 0.55], [side * x, wy(x) - c * 0.09, le(x) - c * 0.85], [side * x, wy(x) - c * 0.03, le(x) - c * 1.12]], [0.1, c * 0.045, 0.04], 8); }
    }
    if (S.strut) { const x = hs * 0.47, z = le(x) - ch(x) * 0.3; body.to('white').beam([side * 0.5, -0.42, z + 0.12], [side * x, wy(x) - 0.06, z], 0.035, 0.13); }

    // --- engines
    if (S.engine === 'pod') for (const x of S.pods) {
      const y = wy(x) - S.engineR * 1.28, z = le(x) + S.engineL * 0.14, X = side * x;
      this.nacelle(X, y, z);
      body.to('engine').loft([[[X - 0.16, y + S.engineR * 0.9, z + S.engineL * 0.2], [X + 0.16, y + S.engineR * 0.9, z + S.engineL * 0.2], [X + 0.16, y + S.engineR * 0.7, z - S.engineL * 0.45], [X - 0.16, y + S.engineR * 0.7, z - S.engineL * 0.45]], [[X - 0.13, wy(x) + 0.05, le(x) + 0.3], [X + 0.13, wy(x) + 0.05, le(x) + 0.3], [X + 0.13, wy(x) - 0.06, le(x) - ch(x) * 0.6], [X - 0.13, wy(x) - 0.06, le(x) - ch(x) * 0.6]]], { flat: true });
    }
    else if (S.engine === 'rear') { const z = zT + tail * 0.78, q = at(z), x = q.w + S.engineR * 1.35; this.nacelle(side * x, q.y + r * 0.3, z); body.to('engine').box(side * (q.w + S.engineR * 0.25), q.y + r * 0.22, z - 0.3, S.engineR * 0.95, 0.2, S.engineL * 0.5); }
    else if (S.engine === 'wingprop') {
      const x = S.pods[0], z1 = le(x) + S.engineL * 0.56, R = S.engineR, y = wy(x) - (S.wingY > 0 ? R * 0.42 : R * 0.02), rings: V3[][] = [];
      for (const [t, q, o] of [[0, 0.52, 0], [0.04, 0.72, 0], [0.16, 0.95, 0], [0.45, 1, 0], [0.72, 0.8, 0.1], [1, 0.16, 0.42]]) rings.push(Array.from({ length: 16 }, (_, j): V3 => { const a = (j / 16) * 6.2832; return [side * x + Math.sin(a) * R * q * 0.86, y + o * R + Math.cos(a) * R * q * 1.08, z1 - t * S.engineL]; }));
      body.to('engine').loft(rings, { capStart: true, capEnd: true });
      body.to('dark').box(side * x, y - R * 0.86, z1 - S.engineL * 0.05, R * 0.7, R * 0.34, 0.06);
      for (const o of [-1, 1]) body.to('grey').tube([[side * x + o * R * 0.7, y - R * 0.4, z1 - S.engineL * 0.4], [side * x + o * R * 0.95, y - R * 0.5, z1 - S.engineL * 0.52]], R * 0.14, 8);
      this.propeller(side * x, y, z1 + 0.02, R * 0.5);
    }
    if (S.engine === 'nose' && side > 0) {
      const z = this.D.zN, y = this.D.stations[0].y;
      this.propeller(0, y, z + 0.015, S.engineR * (light ? 0.42 : 0.5));
      if (!light) for (const o of [-1, 1]) skin.to('grey').tube([[o * 0.5, y - 0.12, z - 0.9], [o * 0.68, y - 0.2, z - 1.15], [o * 0.7, y - 0.24, z - 1.45]], [0.1, 0.11, 0.1], 10);
      else for (const o of [-1, 1]) skin.to('dark').box(o * 0.2, y + 0.02, z - 0.02, 0.15, 0.13, 0.06);
    }

    // --- horizontal tail
    const T = this.tailDims(), f = body.to(W), c = T.tc, tip = T.th, rise = S.tailKind === 't' ? 0 : light ? 0 : 0.1, taper = prop ? 0.62 : 0.42, back = prop ? 0.12 : 0.62;
    wing(f, [{ p: [side * (S.tailKind === 't' ? 0 : r * 0.12), T.ty, T.tz], chord: c, t: 0.1 }, { p: [side * tip, T.ty + tip * rise, T.tz - tip * back], chord: c * taper, t: 0.09 }], 'x', 0, 0, 0.7);
    const e = b.part('elev' + Q, [0, T.ty, T.tz - c * 0.7]);
    e.k.to(W).loft([0.12, 1].map((u): V3[] => { const q = c * lerp(1, taper, u), z = -tip * back * u + (c - q) * 0.7, y = tip * u * rise, x = side * tip * u; return [[x, y + q * 0.03, z], [x, y, z - q * 0.3], [x, y - q * 0.03, z]]; }), { flat: true, capStart: true, capEnd: true });
    this.surf['elev' + Q] = { node: e.node, y: T.ty, z: T.tz - c * 0.7, slide: 0 };
  }

  private tip(g: Geo, side: number, x: number) {
    const { S, hs, le, ch, wy } = this.D, h = S.tipH, c = ch(x), y = wy(x), z = le(x), P = (dx: number, dy: number, dz: number, k: number, t = 0.08) => ({ p: [side * (x + dx), y + dy, z - dz] as V3, chord: c * k, t });
    const e = hs - x;
    if (S.tip === 'none') { wing(g, [P(0, 0, 0, 1, 0.12), P(e * 0.7, 0.01, c * 0.06, 0.88, 0.1), P(e, 0.02, c * 0.2, 0.55, 0.06)], 'x', 0.02); return; }
    if (S.tip === 'rake') { wing(g, [P(0, 0, 0, 1, 0.1), P(h * 0.45, h * 0.05, h * 0.42, 0.72), P(h * 0.85, h * 0.12, h * 1.05, 0.4), P(h * 1.05, h * 0.16, h * 1.6, 0.1)], 'x', 0.01); return; }
    if (S.tip === 'curve') { wing(g, [P(0, 0, 0, 1, 0.1), P(h * 0.26, h * 0.08, h * 0.2, 0.86), P(h * 0.44, h * 0.3, h * 0.48, 0.68), P(h * 0.52, h * 0.62, h * 0.82, 0.46), P(h * 0.54, h * 1.0, h * 1.3, 0.16)], 'x', 0); return; }
    if (S.tip === 'small') { wing(g, [P(0, 0, 0, 1, 0.1), P(e + h * 0.15, h * 0.25, c * 0.22, 0.74), P(e + h * 0.28, h, c * 0.6, 0.4)], 'x', 0); return; }
    wing(g, [P(0, 0, 0, 1, 0.1), P(h * 0.14, h * 0.16, c * 0.18, 0.84), P(h * 0.24, h * 0.5, c * 0.45, 0.6), P(h * 0.32, h, c * 0.95, 0.3)], 'x', 0);
    if (S.tip === 'split') wing(g, [P(h * 0.05, 0, c * 0.2, 0.7, 0.08), P(h * 0.16, -h * 0.22, c * 0.5, 0.46), P(h * 0.22, -h * 0.42, c * 0.85, 0.16)], 'x', 0);
  }

  private nacelle(x: number, y: number, z: number) {
    const S = this.D.S, R = S.engineR, l = S.engineL, K = this.b.part('nac' + this.fans.length).k, a: V3 = [x, y, z + l * 0.5], e: V3 = [x, y, z - l * 0.5], n = this.detail === 'player' ? 30 : 16;
    K.to('chrome').drum(a, e, [[0.05, R * 0.8], [0.0, R * 0.86], [-0.006, R * 0.91], [0.012, R * 0.97], [0.05, R * 1.0]], n);
    K.to('engine').drum(a, e, [[0.05, R], [0.25, R * 1.06], [0.55, R * 1.0], [0.78, R * 0.86]], n);
    K.to('dark').drum(a, e, [[0.3, R * 0.8], [0.05, R * 0.8]], n);
    K.to('grey').drum(a, e, [[0.78, R * 0.86], [0.72, R * 0.72], [0.9, R * 0.62], [1.0, R * 0.5]], n);
    K.to('dark').drum(a, e, [[1.0, R * 0.5], [0.92, R * 0.42], [1.12, R * 0.06], [1.14, 0]], 18);
    const f = this.b.part('fan' + this.fans.length, [x, y, z + l * 0.3]), nb = this.detail === 'player' ? 22 : 10;
    for (let i = 0; i < nb; i++) { const q = (i / nb) * 6.2832, c = Math.cos(q), d = Math.sin(q), t = (2.4 / nb) * R, ux = -d, uy = c; f.k.to('fan').quad([c * R * 0.24 - ux * t * 0.5, d * R * 0.24 - uy * t * 0.5, 0.05], [c * R * 0.24 + ux * t * 0.5, d * R * 0.24 + uy * t * 0.5, -0.05], [c * R * 0.79 + ux * t, d * R * 0.79 + uy * t, -0.1], [c * R * 0.79 - ux * t, d * R * 0.79 - uy * t, 0.09], [0, 0, 1]); }
    f.k.to('dark').drum([0, 0, -0.12], [0, 0, -0.13], [[0, R * 0.8], [1, 0]], 18);
    f.k.to('grey').drum([0, 0, 0.42 * R], [0, 0, -0.05], [[0, 0.01], [0.3, R * 0.12], [0.7, R * 0.21], [1, R * 0.25]], 16);
    f.k.to('white2').quad([0.02 * R, 0.05 * R, 0.38 * R], [0.2 * R, 0.08 * R, 0.1 * R], [0.12 * R, 0.17 * R, 0.1 * R], [0.02 * R, 0.09 * R, 0.36 * R], [0, 0, 1]);
    this.fans.push({ node: f.node, disc: null, blades: null });
  }
  private propeller(x: number, y: number, z: number, sr: number) {
    const S = this.D.S, R = S.propR!, n = S.blades!, i = this.fans.length, hub = this.b.part('prop' + i, [x, y, z]), bl = this.b.part('blades' + i, [0, 0, 0], hub.node), kit = bl.k;
    hub.k.to('spinner').drum([0, 0, sr * 2.1], [0, 0, 0], [[0, 0.004], [0.12, sr * 0.36], [0.4, sr * 0.72], [0.75, sr * 0.95], [1, sr]], 18);
    for (let j = 0; j < n; j++) {
      const q = (j / n) * 6.2832, c = Math.cos(q), d = Math.sin(q), w = R * (n > 4 ? 0.085 : 0.075), curve = n > 4 ? 0.09 * R : 0;
      const ring = (t: number): V3[] => { const rr = lerp(sr * 0.7, R, t), wd = w * (t < 0.15 ? 0.55 + t * 3 : t > 0.86 ? 1 - Math.pow((t - 0.86) / 0.14, 2) * 0.6 : 1), a = lerp(1.05, 0.32, Math.pow(t, 0.7)), off = -curve * Math.pow(t, 3), P = (u: number, h: number): V3 => { const lx = u * Math.cos(a) + off, lz = -u * Math.sin(a) + h; return [c * rr - d * lx, d * rr + c * lx, lz + sr * 0.55]; }; return [P(-wd, 0), P(-wd * 0.2, 0.013 * R), P(wd, 0), P(-wd * 0.2, -0.013 * R)]; };
      kit.to('blade').loft([0, 0.1, 0.25, 0.5, 0.75, 0.89].map(ring), { capStart: true });
      kit.to('tip').loft([0.89, 0.96, 1].map(ring), { capEnd: true });
    }
    let disc: TransformNode | null = null;
    if (this.detail === 'player') { const p = this.b.part('disc' + i, [0, 0, sr * 0.55], hub.node); p.k.to('blur').quad([-R, -R, 0], [R, -R, 0], [R, R, 0], [-R, R, 0], [0, 0, 1]); disc = p.node; }
    this.fans.push({ node: hub.node, disc, blades: bl.node });
  }

  private tailDims() {
    const { S, s, hs, zT, tail, L, at } = this.D, prop = s.power !== 'jet', t = S.tailKind === 't', light = S.windows === 'light';
    const fh = light ? L * 0.165 : S.engine === 'nose' ? L * 0.19 : prop ? hs * 0.33 : hs * (t ? 0.36 : 0.42), fc = prop ? fh * (light ? 0.95 : 0.88) : S.rootChord * 0.92, fz = prop ? zT + fc * 1.02 : zT + tail * 0.6, b = at(fz - fc * 0.5), fy = S.body || prop ? b.y + b.h * 0.72 : S.r * 0.62, lean = prop ? 0.42 : 0.78, top = t ? (prop ? 0.72 : 0.6) : prop ? 0.5 : 0.42;
    const th = prop ? hs * (light ? 0.33 : t ? 0.27 : 0.33) : hs * (t ? 0.33 : 0.36), tc = prop ? hs * (light ? 0.19 : 0.15) : S.rootChord * 0.55;
    const tz = t ? fz - fh * lean + tc * 0.12 : prop ? zT + tc * 1.05 : zT + tail * 0.36, q = at(tz - tc * 0.5), ty = t ? fy + fh : S.body ? q.y + q.h * 0.25 : S.r * 0.55;
    return { fh, fc, fz, fy, lean, top, th, tc, tz, ty };
  }
  private fin() {
    const { fh, fc, fz, fy, lean, top } = this.tailDims(), k = this.b.part('fin').k.to('fin'), C = (u: number) => fc * lerp(1, top, u), Z = (u: number) => fz - fh * lean * u;
    const secs = [0, 0.33, 0.66, 1], rings = secs.map((u) => airfoil(C(u), 0.095, 0).map(([x, y]): V3 => [y, fy + fh * u, Z(u) - Math.min(x, C(u) * 0.7)]));
    // The artwork is sheared with the fin: across from the leading to the trailing edge, down from the tip to the body
    k.loft(rings, { capEnd: true, uv: (i, _j, p) => [(Z(secs[i]) - p[2]) / C(secs[i]), secs[i] * 0.995 + 0.003] });
    if (this.D.S.engine !== 'rear') wing(this.b.part('fin').k.to('accent'), [{ p: [0, fy - fh * 0.02, fz + fc * 0.55], chord: fc * 0.9, t: 0.05 }, { p: [0, fy + fh * 0.17, fz - fh * lean * 0.17 + 0.01], chord: fc * 0.5, t: 0.08 }], 'y', 0);
    const hz = fz - fc * 0.7, p = this.b.part('rudder', [0, fy, hz]), ring = (u: number): V3[] => { const c = C(u), z = Z(u) - c * 0.7 - hz, y = fh * u; return [[0.036 * c, y, z], [0, y, z - c * 0.31], [-0.036 * c, y, z]]; }, us = [0.06, 0.98];
    p.k.to('fin').loft(us.map(ring), { flat: false, crease: 0.5, capStart: true, capEnd: true, uv: (i, j) => [j === 1 ? 1 : 0.7, us[i]] });
    this.surf.rudder = { node: p.node, y: fy, z: hz, slide: 0 };
    if (this.D.S.tailKind === 't') { const T = this.tailDims(); this.b.part('fin').k.to('white').loft([0, 0.15, 0.6, 1].map((t) => { const q = Math.sin(Math.PI * clamp01(t * 0.9 + 0.07)); return Array.from({ length: 10 }, (_, j): V3 => { const a = (j / 10) * 6.2832; return [Math.sin(a) * T.tc * 0.1 * q, T.ty + Math.cos(a) * T.tc * 0.09 * q, T.tz + lerp(T.tc * 0.25, -T.tc * 1.05, t)]; }); }), { capStart: true, capEnd: true }); }
  }

  private undercarriage() {
    const { S, s } = this.D, r = S.r, gh = s.gearHeight, light = S.windows === 'light', wr = gh * (S.bogie > 1 ? 0.125 : 0.165), seg = this.detail === 'player' ? 22 : 12;
    const leg = (name: string, x: number, z: number, top: number, wheels: V3[], rr: number, axis: 'x' | 'z', dir: number, inX = 0) => {
      const p = this.b.part(name, [x, top, z]), H = -gh - top, k = p.k;
      if (s.fixedGear) {
        k.to(axis === 'x' ? 'steel' : 'white').tube([[inX, 0.05, 0], [inX * 0.45, H * 0.45, 0], [0, H + rr, 0]], axis === 'x' ? 0.03 : 0.036, 8);
        // Wheel fairings
        for (const w of wheels) k.to('white').loft([0, 0.12, 0.4, 0.75, 1].map((t) => { const q = Math.pow(Math.sin(Math.PI * clamp01(t * 0.92 + 0.05)), 0.7); return Array.from({ length: 12 }, (_, j): V3 => { const a = (j / 12) * 6.2832; return [w[0] + Math.sin(a) * 0.1 * q, H + rr * 1.2 + Math.cos(a) * rr * 0.92 * q, lerp(rr * 1.7, -rr * 2.3, t)]; }); }), { capStart: true, capEnd: true });
      } else {
        k.to('steel').tube([[inX, 0, 0], [0, H * 0.55, 0]], rr * 0.3, 10);
        k.to('chrome').tube([[0, H * 0.5, 0], [0, H + rr, 0]], rr * 0.2, 10);
        k.to('steel').tube([[0, H * 0.5, 0], [axis === 'z' ? -Math.sign(x) * rr * 2.2 : 0, 0, axis === 'z' ? 0 : -rr * 2.4]], rr * 0.12, 6);
        k.to('belly').box(axis === 'x' ? rr * 0.9 : Math.sign(x) * rr * 0.75, H * 0.62, axis === 'x' ? rr : 0, axis === 'x' ? 0.03 : 0.04, -H * 0.5, rr * 2.1);
      }
      for (const w of wheels) { wheel(k, [w[0], H + rr, w[2]], rr, rr * 0.7, seg); k.to('steel').tube([[0, H + rr, w[2]], [w[0], H + rr, w[2]]], rr * 0.14, 6); }
      if (wheels.length > 2) k.to('steel').tube([[0, H + rr, wheels[0][2]], [0, H + rr, wheels[wheels.length - 1][2]]], rr * 0.18, 8);
      this.legs.push({ node: p.node, axis, dir });
    };
    const nb = this.D.at(s.nose), single = light || S.engine === 'nose';
    leg('gearN', 0, s.nose, nb.y - nb.h * 0.7, single ? [[0, 0, 0]] : [[-wr * 0.55, 0, 0], [wr * 0.55, 0, 0]], wr * 0.82, 'x', -1);
    for (const side of [1, -1]) {
      const ws: V3[] = [], one = single || s.mass < 3000;
      for (let i = 0; i < S.bogie; i++) for (const o of one ? [0] : [-1, 1]) ws.push([o * wr * 0.62, 0, S.bogie > 1 ? ((S.bogie - 1) / 2 - i) * wr * 2.3 : 0]);
      const mb = this.D.at(s.mainZ), high = S.wingY > 0;
      leg('gear' + (side > 0 ? 'R' : 'L'), side * s.mainX, s.mainZ, high ? mb.y - mb.h * 0.78 : S.wingY + (s.mainX - r * 0.4) * Math.tan(S.dihedral) - 0.1, ws, wr, 'z', side, high ? -side * (s.mainX - r * 0.55) : 0);
    }
  }

  // ------------------------------------------------------------ surfaces and lights
  private surfaces(): (n: string) => Material {
    const { b, mats, L, D, def } = this, player = this.detail === 'player', k = player ? 1 : 0.5, s = def.spec, DC = DECK_COLORS[s.deck], base = L.body, deck = 'dk' + s.deck, cache = new Map<string, Material>();
    const body = b.canvas('livery', 4096 * k, 1024 * k, (x) => paintBody(x, 4096 * k, 1024 * k, D, L, REG)), glow = b.canvas('glow', 2048 * k, 512 * k, (x) => paintGlow(x, 2048 * k, 512 * k, D)), fin = b.canvas('fin', 512 * k, 512 * k, (x) => paintFin(x, 512 * k, 512 * k, L));
    const screen = (name: string, w: number, h: number, draw: (c: C2, t: Telemetry) => void, first?: (c: C2) => void) => { const t = b.canvas(name, w, h, (c) => { c.fillStyle = '#04070a'; c.fillRect(0, 0, w, h); first?.(c); }, true); this.screens.push({ t, draw }); return b.paint(name, '#000000', 0.5, 0, (m) => { m.directIntensity = 0.12; m.environmentIntensity = 0.35; m.emissiveTexture = t; m.emissiveColor.set(1, 1, 1); m.emissiveIntensity = 0.85; }); };
    const both = (m: PBRMaterial) => { m.backFaceCulling = false; m.twoSidedLighting = true; }, gloss = (m: PBRMaterial) => { m.clearCoat.isEnabled = true; m.clearCoat.intensity = 0.5; m.clearCoat.roughness = 0.12; };
    const C = (key: string, col: string, rough: number, glowK = 1, t?: (m: PBRMaterial) => void) => mats.cabin('cb_' + key, col, rough, glowK, t), lit = (key: string, col: string, n: number, tint = col) => mats.pbr('cb_' + key, col, 0.6, 0, (m) => { m.emissiveColor.set(0, 0, 0); m.emissiveColor = m.albedoColor.clone(); m.emissiveIntensity = n; void tint; });
    const printed = (name: string, w: number, h: number, draw: (c: C2) => void) => b.paint(name, '#ffffff', 0.82, 0, (m) => { both(m); m.albedoTexture = m.emissiveTexture = b.canvas(name, w, h, draw); m.emissiveColor.set(...((s.deck === 'glass' ? [0.62, 0.8, 1.35] : [1, 0.86, 0.68]) as [number, number, number])); this.lit.push(m); });
    // The latest decks bathe in blue light after dark
    const mood = s.deck === 'glass' ? (m: PBRMaterial) => { m.emissiveColor.r *= 0.55; m.emissiveColor.g *= 0.9; m.emissiveColor.b *= 2.6; } : undefined;
    const make = (n: string): Material => {
      if (n.startsWith('ck') && this.interactive) return this.interactive.material(n);
      switch (n) {
        case 'livery': return b.paint('L', '#ffffff', 0.32, 0.05, (m) => { m.albedoTexture = body; m.emissiveTexture = glow; m.emissiveColor.set(1, 0.85, 0.6); gloss(m); this.night.push(m); });
        case 'fin': return b.paint('F', '#ffffff', 0.33, 0.05, (m) => { m.albedoTexture = fin; gloss(m); });
        case 'white': return b.paint('W', base, 0.35, 0.05);
        case 'belly': return b.paint('B', L.side === 'belly' || L.side === 'flag' ? L.accent : D.S.windows === 'light' ? base : '#aeb5ba', 0.38, 0.05);
        case 'wing': return mats.pbr('airWing', '#b9c0c5', 0.38, 0.45);
        case 'accent': return b.paint('A', L.accent, 0.35, 0.05);
        case 'engine': return b.paint('E', L.engines ? L.accent : base, 0.32, 0.08, gloss);
        case 'spinner': return b.paint('S', L.accent, 0.25, 0.2);
        case 'white2': return mats.pbr('airWhite', '#eceeef', 0.45);
        case 'grey': return mats.pbr('airGrey', '#7f878c', 0.45, 0.6);
        case 'dark': return mats.pbr('airDark', '#15181a', 0.6, 0.3);
        case 'chrome': return mats.pbr('airChrome', '#cfd4d7', 0.2, 1);
        case 'fan': return mats.pbr('airFan', '#6b7378', 0.35, 0.85, both);
        case 'blade': return mats.pbr('airBlade', '#24272a', 0.45, 0.25, both);
        case 'tip': return mats.pbr('airBladeTip', '#e8b51c', 0.5, 0, both);
        case 'blur': { const t = b.canvas('blur', 256, 256, (c) => { c.clearRect(0, 0, 256, 256); for (let i = 0; i < 90; i++) { const a = (i / 90) * 6.2832; c.fillStyle = `rgba(30,33,36,${0.1 + 0.09 * Math.sin(i * 0.42)})`; c.beginPath(); c.moveTo(128, 128); c.arc(128, 128, 121, a, a + 0.075); c.fill(); } c.strokeStyle = 'rgba(232,181,28,.3)'; c.lineWidth = 7; c.beginPath(); c.arc(128, 128, 117, 0, 7); c.stroke(); }); t.hasAlpha = true; return b.paint('blur', '#ffffff', 0.9, 0, (m) => { m.albedoTexture = t; m.useAlphaFromAlbedoTexture = true; m.transparencyMode = 2; m.disableDepthWrite = true; both(m); }); }
        case 'steel': return mats.pbr('airSteel', '#a9afb2', 0.4, 0.75);
        case 'tyre': return mats.pbr('tyre', '#161616', 0.85);
        case 'rim': return mats.pbr('airRim', '#9aa0a3', 0.4, 0.8);
        // Flight deck
        case 'scrPfd': return screen(n, 512, 512, (c, t) => drawPfd(c, 512, t));
        case 'scrNd': return screen(n, 512, 512, (c, t) => drawNd(c, 512, t));
        case 'scrEng': return screen(n, s.deck === 'light' ? 320 : 448, 512, (c, t) => drawEicas(c, s.deck === 'light' ? 320 : 448, 512, t));
        case 'scrMcp': return screen(n, 640, 64, (c, t) => drawMcp(c, 640, 64, t));
        case 'scrPfdW': return screen(n, 768, 512, (c, t) => { c.save(); c.translate(256, 0); drawPfd(c, 512, t); c.restore(); drawInfo(c, 256, 512, t); });
        case 'scrNdW': return screen(n, 768, 512, (c, t) => { drawNd(c, 512, t); c.save(); c.translate(512, 0); drawPlan(c, 256, 512, t); c.restore(); });
        case 'scrEngW': return screen(n, 768, 512, (c, t) => { drawEicas(c, 384, 512, t); c.save(); c.translate(384, 0); drawSystems(c, 384, 512, t); c.restore(); });
        case 'scrSys': return screen(n, 512, 512, (c, t) => drawSystems(c, 512, 512, t));
        case 'scrCdu': return screen(n, 384, 512, (c, t) => drawCdu(c, 384, 512, t), (c) => cduKeys(c, 384, 512));
        case 'scrDial': return screen(n, 1024, 512, (c, t) => drawDials(c, 256, t));
        case 'ovh': return printed(n, 1024, 1024, (c) => paintOverhead(c, 1024, DC.panel, s.deck === 'yoke'));
        case 'face': return printed(n, 2048, 512, (c) => this.deck!.face(c, 2048, 512));
        case 'ped': return printed(n, 512, 1024, (c) => paintPedestal(c, 512, 1024, DC.panel, s.deck === 'yoke'));
        case 'card': return printed(n, 256, 420, (c) => paintCard(c, 256, 420));
        case 'sheep': return b.paint(n, s.deck === 'yoke' ? '#a8a29b' : '#8f8a88', 0.98, 0, (m) => { m.albedoTexture = b.canvas(n, 256, 256, (c) => { c.fillStyle = '#fff'; c.fillRect(0, 0, 256, 256); for (let i = 0; i < 5200; i++) { const q = Math.random(); c.fillStyle = `rgba(${q > 0.5 ? '40,36,32' : '255,255,255'},${0.05 + q * 0.13})`; c.fillRect(Math.random() * 256, Math.random() * 256, 2 + Math.random() * 5, 2 + Math.random() * 5); } }); });
        case 'cream': return C('cream', '#e6dfcd', 0.45, 1.6);
        case 'ambient': return b.paint(n, '#0b0d10', 0.6, 0, (m) => { m.emissiveColor.set(0.12, 0.34, 1); this.lit.push(m); });
        case 'panel': return C(deck + 'P', DC.panel, 0.8, 1, mood);
        case 'panelD': return C(deck + 'D', DC.dark, 0.7, 1.4, mood);
        case 'frame': return C(deck + 'F', s.deck === 'yoke' ? '#94836f' : DC.panel, 0.85, 0.8, (m) => { both(m); mood?.(m); });
        case 'trim': return C(deck + 'T', DC.trim, s.deck === 'business' ? 0.35 : 0.75, 1, mood);
        case 'seat': return C(deck + 'S', DC.seat, 0.85);
        case 'hood': return b.paint('H', base, 0.4, 0.05, both);
        case 'knob': return C('knob', '#c9cccd', 0.45, 1.5);
        case 'mark': return C('mark', '#f1f3f0', 0.6, 6);
        case 'amber': return lit('amber', '#ff9d1f', 0.9);
        case 'green': return lit('green', '#2ee06a', 0.8);
        case 'red': return C('red', '#c22a1e', 0.5, 2);
        // Cabin
        case 'wall': return C('wall', '#e6e2d8', 0.75, 2.4, both);
        case 'dado': return C('dado', '#b9b3a6', 0.8, 2, both);
        case 'reveal': return C('reveal', '#efece4', 0.6, 2.4, both);
        case 'bin': return C('bin', '#f0eee8', 0.45, 2.4);
        case 'ceil': return C('ceil', '#f1efe9', 0.8, 2.6, both);
        case 'doorC': return C('door', '#d3cfc5', 0.6, 2.2, both);
        case 'curtain': return C('curtain' + L.id, L.accent, 0.95, 1.6, both);
        case 'carpet': return C('carpet', '#2f3947', 0.98, 1.6);
        case 'trimC': return C('trim', '#8b9095', 0.6, 1.8);
        case 'seatC': return C('seat' + L.id + (L.id === 'house' ? def.id : ''), shade(L.accent), 0.85, 1.8);
        case 'seatLux': return C('lux' + L.id + (L.id === 'house' ? def.id : ''), '#4a4e57', 0.7, 1.8);
        case 'leather': return C('leather', '#c7b299', 0.55, 1.8);
        case 'linen': return C('linen', '#ece8df', 0.9, 2);
        case 'wood': return C('wood', '#5a3723', 0.25, 1.6);
        case 'light': return lit('light', '#fff3dd', 1.5);
        case 'mood': return lit('mood', '#ffe2b8', 0.9);
        case 'glow': return lit('dome', '#ffd9a0', 0.5);
        case 'exit': return lit('exit', '#19c95a', 1.1);
        case 'sign': return lit('sign', '#ffc36b', 0.8);
        case 'ife': return b.paint('ife', '#000000', 0.2, 0, (m) => { m.emissiveTexture = b.canvas('ife', 256, 160, (c) => { const g = c.createLinearGradient(0, 0, 256, 160); g.addColorStop(0, '#0b2a4a'); g.addColorStop(1, '#0e5a6e'); c.fillStyle = g; c.fillRect(0, 0, 256, 160); c.fillStyle = '#e9b84a'; c.beginPath(); c.moveTo(20, 118); c.quadraticCurveTo(120, 20, 232, 84); c.lineTo(232, 87); c.quadraticCurveTo(120, 25, 20, 121); c.fill(); c.fillStyle = '#fff'; c.font = '700 20px Arial'; c.fillText(L.airline, 18, 34); }); m.emissiveColor.set(1, 1, 1); m.emissiveIntensity = 0.6; });
        case 'ifeOff': return C('ifeOff', '#14181c', 0.2);
        case 'label': return C('label', '#f3f3ee', 0.7, 2);
        case 'uldA': return C('uldA', '#aab1b6', 0.45, 1.8);
        case 'uldB': return C('uldB', '#c4c8ca', 0.5, 1.8);
        case 'uldC': return C('uldC' + L.id, L.accent, 0.6, 1.8);
        case 'skin1': return C('skin1', '#5b3a26', 0.7, 1.8);
        case 'skin2': return C('skin2', '#7a4f33', 0.7, 1.8);
        case 'skin3': return C('skin3', '#c99a78', 0.7, 1.8);
        case 'hair': return C('hair', '#17120f', 0.9);
        case 'hairG': return C('hairG', '#8d8a86', 0.9, 1.6);
        case 'shirt': return C('shirt', '#d9dad8', 0.9, 0.5);
        case 'crew': return C('crew' + L.id, L.accent, 0.8, 1.8);
        default: { const P: Record<string, string> = { paxWhite: '#e9e7e1', paxBlue: '#3c5f8d', paxRed: '#a8372f', paxGreen: '#3f6f4c', paxGold: '#c08a2c', paxNavy: '#222b3a', paxGrey: '#6f7377' }; return P[n] ? C(n, P[n], 0.9, 1.8) : mats.pbr('airMisc', '#888888', 0.6); }
      }
    };
    return (n) => { let m = cache.get(n); if (!m) cache.set(n, (m = make(n))); return m; };
  }

  private lights() {
    const { S, s, hs, le, wy, zT, at } = this.D, r = S.r, b = this.b, k = S.windows === 'light' ? 0.55 : S.engine === 'nose' ? 0.7 : 1, T = this.tailDims(), top = at(0), tail = at(zT + 0.1);
    const mk = (fn: (g: GlowBatch) => void, name: string) => { const g = new GlowBatch(); fn(g); const m = g.build('lamp_' + name, b.scene)!; m.parent = this.root; this.lamps.push(m); b.meshes.push(m); };
    const ty = wy(hs) + 0.06, tz = le(hs) - 0.4 * k;
    mk((g) => { g.add(-hs, ty, tz, 1.6, 0.06, 0.04, 0.35 * k); g.add(hs, ty, tz, 0.06, 1.5, 0.25, 0.35 * k); g.add(0, tail.y, zT, 1, 1, 1, 0.3 * k); }, 'nav');
    mk((g) => { for (const o of [-1, 1]) g.add(o * hs, ty + 0.05, tz - 0.5, 3, 3.1, 3.3, 0.5 * k, [0, 0, 0], 0.4); g.add(0, S.tailKind === 't' ? T.ty + 0.3 : top.y + top.h + 0.15, S.tailKind === 't' ? T.tz - T.tc : 0, 2.6, 0.1, 0.05, 0.45 * k, [0, 0, 0], 0.1); g.add(0, top.y - top.h * 1.12, -1, 2.6, 0.1, 0.05, 0.45 * k, [0, 0, 0], 0.62); }, 'strobe');
    const lx = S.wingY > 0 ? (S.strut ? hs * 0.55 : r * 1.05) : r * 1.3, ly = S.wingY > 0 && !S.strut ? -r * 0.6 : wy(lx) + 0.02, lz = S.wingY > 0 && !S.strut ? s.mainZ + 2.8 : le(lx) + 0.05;
    mk((g) => { for (const o of [-1, 1]) g.add(o * lx, ly, lz, 4.4, 4.2, 3.7, 0.46 * k, [0, 0, 1]); if (!s.fixedGear) g.add(0, -s.gearHeight * 0.55, s.nose + 0.2, 3.6, 3.5, 3.2, 0.34 * k, [0, 0, 1]); }, 'landing');
  }

  /** A second aircraft of the same kind and colours, sharing geometry and paint. Parked aircraft only. */
  twin(name: string): TransformNode {
    const r = this.root.clone(name, null, true)!;
    for (const m of this.b.meshes) { const c = m.clone(name + '_' + m.name, r, true); c.isPickable = false; castShadow(c); }
    return r;
  }

  // ------------------------------------------------------------ life
  setView(mode: CameraMode) {
    if (mode === this.mode) return;
    this.mode = mode;
    const cock = mode === 'cockpit', cab = mode === 'cabin';
    for (const m of this.outer) m.setEnabled(!cock && !cab);
    for (const m of this.inner) m.setEnabled(cock);
    for (const m of this.inside) m.setEnabled(cab);
    this.interactive?.setVisible(cock);
  }
  // Eye point: the seat or instrument view chosen in an interactive cockpit
  get eye(): V3 {
    const c = this.interactive;
    return c ? c.views[c.view].eye : this.eye0;
  }
  get eyePitch() {
    const c = this.interactive;
    return c ? c.views[c.view].pitch : this.pitch0;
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
    return this.deck ? pickSpot(this.root, this.deck.spots, px, py) : null;
  }

  update(dt: number, t: Telemetry, ctl: { pitch: number; roll: number; yaw: number }) {
    const k = Math.min(1, dt * 9), fl = t.flaps / Math.max(1, t.flapSteps), go = (n: string, x: number, q = k) => { const o = this.surf[n]; if (o) o.node.rotation.x += (x - o.node.rotation.x) * q; };
    for (const q of ['L', 'R']) {
      const side = q === 'R' ? 1 : -1;
      for (const n of ['flapIn' + q, 'flapOut' + q]) { const o = this.surf[n]; if (!o) continue; go(n, -fl * 0.62, Math.min(1, dt * 0.6)); const u = -o.node.rotation.x / 0.62; o.node.position.z = o.z - u * o.slide; o.node.position.y = o.y - u * o.slide * 0.22; }
      go('ail' + q, ctl.roll * side * 0.36 - fl * 0.08);
      go('spl' + q, t.spoilers * 0.85);
      go('elev' + q, ctl.pitch * 0.34);
    }
    const ru = this.surf.rudder.node;
    ru.rotation.y += (-ctl.yaw * 0.4 - ru.rotation.y) * k;
    this.fans.forEach((f, i) => {
      const n = t.engines[i % Math.max(1, t.engines.length)]?.n1 ?? 0;
      if (f.blades) { const fast = n > 0.17; f.node.rotation.z -= dt * (fast ? 5 + n * 9 : n * 60); f.blades.setEnabled(!fast); f.disc?.setEnabled(fast); }
      else f.node.rotation.z += dt * n * 46;
    });
    if (!this.def.spec.fixedGear) for (const g of this.legs) { const u = 1 - smoothstep(0, 1, t.gear); g.node.setEnabled(t.gear > 0.02); if (g.axis === 'x') g.node.rotation.x = g.dir * u * 1.6; else g.node.rotation.z = -g.dir * u * 1.5; }
    const lp = t.lamps;
    this.lamps[0]?.setEnabled(lp ? lp.nav : t.lights || atmo.night > 0.3);
    this.lamps[1]?.setEnabled(lp ? lp.strobe || lp.beacon : t.lights || t.engines.some((e) => e.running));
    this.lamps[2]?.setEnabled(lp ? lp.landing && t.gear > 0.5 : t.lights && t.gear > 0.5);
    if (this.mode === 'cockpit' && this.interactive) { this.interactive.update(dt, t, ctl); return; }
    if (this.mode !== 'cockpit' || !this.deck) return;
    this.deck.update(dt, t, ctl);
    // One display is redrawn at a time, each about twelve times per second
    this.screenT -= dt;
    if (this.screenT > 0 || !this.screens.length) return;
    this.screenT = 0.02;
    for (let i = this.screens.length > 6 ? 2 : 1; i > 0; i--) { const s = this.screens[this.turn++ % this.screens.length]; s.draw(s.t.getContext() as unknown as C2, t); s.t.update(true); }
  }
  dispose() {
    this.interactive?.dispose();
    this.b.dispose();
  }
}

/** Seat cloth: the airline colour, calmer. */
function shade(h: string) {
  const n = parseInt(h.slice(1), 16), c = [(n >> 16) & 255, (n >> 8) & 255, n & 255], g = (c[0] + c[1] + c[2]) / 3;
  return '#' + c.map((v) => Math.round(Math.min(255, (g + (v - g) * 0.62) * 0.72 + 24)).toString(16).padStart(2, '0')).join('');
}
