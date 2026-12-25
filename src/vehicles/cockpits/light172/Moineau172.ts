import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { T } from '@/core/i18n';
import { clamp, clamp01, lerp } from '@/core/math';
import type { Telemetry } from '@/core/types';
import { add, mul, norm, type Kit, type V3 } from '@/engine/Geo';
import { settings } from '@/settings/SettingsManager';
import { atmo } from '@/weather/atmosphere';
import type { VehicleDef } from '../../catalog';
import type { ModelBuilder } from '../../models/common';
import { pilotEye } from '../../models/deck';
import type { Dims } from '../../models/shapes';
import type { Palette, Panel } from '../core/Cockpit';
import { Deck, GREEN, paintAnn, RED } from '../core/controls';
import type { Ctl } from '../core/types';
import { drawAlt, drawAsi, drawAtt, drawCompass, drawHobbs, drawMfd, drawPfd, Lx1000, lastRadio } from './lx1000';

const PAL: Palette = { panel: '#2b2e32', dark: '#141617', frame: '#cfc5b2', trim: '#b5a68c', seat: '#4a4541', cloth: '#d9d1c1', floor: '#4e4c49', knob: '#121314', label: '#ececea', glow: [0.86, 0.9, 1] };
/** Black panels and cream leather of the light twin. */
const BLACK: Palette = { panel: '#26282b', dark: '#121314', frame: '#c9c2b4', trim: '#8d8577', seat: '#b9a68a', cloth: '#d8c9ae', floor: '#3c3a38', knob: '#111213', label: '#f0f0ec', glow: [0.86, 0.9, 1] };
const KT = 1.943844, FT = 3.28084;
const AP_KEYS = [['AP', 'FD'], ['HDG', 'ALT'], ['NAV', 'VNV'], ['APR', 'BC'], ['VS', 'FLC'], ['UP', 'DN']];

/**
 * Moineau 172: four-seat high-wing trainer with an integrated glass cockpit (LX 1000 avionics suite).
 * Panel, displays, switches, breakers, engine and fuel controls, yokes, pedals, seats and cabin, all built in code.
 */
export class Moineau172 extends Deck {
  readonly g = new Lx1000();
  private trimPos = 0;
  private trimHeld = 0;
  private elt = 0;
  /** Twin: levers on a quadrant, two ignition switches, two alternators, retractable gear. */
  private readonly two: boolean;
  private gearCmd = -1;
  private gearT = 0;
  private visor = [0, 0];
  private readonly yokes: TransformNode[] = [];
  /** Controls carried by a moving part: their pick point follows it. */
  private carried: { c: Ctl; node: TransformNode; p: V3 }[] = [];

  constructor(b: ModelBuilder, D: Dims, home: TransformNode, readonly def: VehicleDef) {
    super(b, D, home, def.spec.engines > 1 ? BLACK : PAL);
    this.two = def.spec.engines > 1;
    const E = pilotEye(D);
    this.views.push(
      { id: 'pilot', label: 'Pilot seat', eye: E, yaw: 0, pitch: 0.09, fov: 1 },
      { id: 'copilot', label: 'Co-pilot seat', eye: [-E[0], E[1], E[2]], yaw: 0, pitch: 0.09, fov: 1 },
      { id: 'panel', label: 'Instrument panel', eye: [-0.06, 0.43, 0.0], yaw: 0, pitch: 0.3, fov: 0.72 },
      { id: 'pfd', label: 'Primary flight display', eye: [-0.225, 0.36, 0.2], yaw: 0, pitch: 0.12, fov: 0.52 },
      { id: 'switches', label: 'Switches and breakers', eye: [-0.33, 0.29, 0.06], yaw: 0, pitch: 0.24, fov: 0.74 },
      { id: 'pedestal', label: 'Pedestal, trim and fuel selector', eye: [-0.05, 0.3, 0.0], yaw: 0, pitch: 0.8, fov: 0.86 },
      { id: 'overhead', label: 'Overhead console', eye: [-0.1, 0.45, -0.05], yaw: 0, pitch: -1.0, fov: 0.9 },
    );
    this.extra();
    this.shell();
    this.seats();
    const P = this.mainPanel();
    this.gdus(P);
    this.audio(P);
    this.lowerPanel(P);
    this.pedestal();
    if (this.two) { this.quadrant(); this.gearLever(P, -0.138, -0.082); }
    this.yokesAndPedals(P);
    this.overhead();
    this.finish();
    this.lights([0, 0.69, -0.1], [0, 0.39, 0.33]);
    this.anim((dt, t) => this.frame(dt, t));
  }

  // ------------------------------------------------------------ helpers
  private get sys() {
    return this.bus?.sys ?? null;
  }
  private sw(id: string, then?: (v: number) => void) {
    return { get: () => this.sys?.get(id) ?? 0, set: (v: number) => { this.sys?.set(id, v); then?.(v); } };
  }
  private extra() {
    const both = (m: { backFaceCulling: boolean; twoSidedLighting: boolean }) => { m.backFaceCulling = false; m.twoSidedLighting = true; };
    this.surface('ckBezel', '#36393c', 0.55, 0.1);
    this.surface('ckCowl', '#e6e7e3', 0.32, 0, both);
    this.surface('ckHead', '#d6cfc0', 0.92, 0, both);
    this.surface('ckDoor', PAL.trim, 0.7, 0, both);
    this.surface('ckLining', '#c3b8a3', 0.8, 0, both);
    this.surface('ckGlare', '#101112', 0.93, 0, both);
    this.surface('ckCarpet', PAL.floor, 0.98, 0, both);
    this.surface('ckSeatT', '#57504a', 0.85, 0, both);
    this.surface('ckSeatC', '#8f8473', 0.9);
    this.surface('ckGrip', '#0e0e0e', 0.7);
    this.surface('ckRedKnob', '#a3241b', 0.4);
    this.surface('ckBlueKnob', '#1f4f9e', 0.4);
    this.surface('ckLogo', '#bfc4c8', 0.25, 0.8);
    this.lamp('ckDomeLens', '#fff2d8', () => this.light.dome * 3);
  }
  /** Side walls of a box standing on a panel (units that stand out of it). */
  private sides(P: Panel, x: number, y: number, w: number, h: number, d: number, mat: string) {
    const g = this.k.to(mat), c = [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]];
    for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; g.quad(P.at(x + c[i][0], y + c[i][1], 0), P.at(x + c[j][0], y + c[j][1], 0), P.at(x + c[j][0], y + c[j][1], -d), P.at(x + c[i][0], y + c[i][1], -d), P.dir(c[i][0] + c[j][0], c[i][1] + c[j][1], 0)); }
  }
  /** Round instrument opening: annulus in the panel colour and a black bezel ring. */
  private ring(P: Panel, x: number, y: number, r: number) {
    this.k.to('ckPanel').drum(P.at(x, y, -0.0042), P.at(x, y, -0.0044), [[0, r + 0.017], [0, r]], 32);
    this.k.to('ckBlack').drum(P.at(x, y, -0.0044), P.at(x, y, -0.0075), [[0, r + 0.0045], [0.6, r + 0.004], [1, r + 0.002], [1, r]], 32);
  }

  // ------------------------------------------------------------ cabin
  private shell() {
    const D = this.D, k = this.k, wx = (z: number) => Math.min(0.535, D.at(z).w - 0.033);
    const zb = (x: number) => 0.79 - 0.05 * (x / 0.52) ** 2, zt = (x: number) => 0.475 - 0.03 * (x / 0.52) ** 2, yb = 0.452, yt = 0.722;
    // Windshield in one piece, A-pillars and the roof edge
    const G: V3[][] = [];
    for (let i = 0; i <= 12; i++) { const x = lerp(-0.52, 0.52, i / 12); G.push([[x, yb, zb(x)], [x * 0.97, yt, zt(x)]]); }
    k.to('ckGlass').loft(G, { closed: false });
    for (const o of [-1, 1]) k.to('ckLining').beam([o * 0.52, yb - 0.01, zb(0.52)], [o * 0.505, yt + 0.005, zt(0.52)], 0.04, 0.035);
    k.to('ckLining').beam([-0.52, yt + 0.008, zt(0.52) - 0.01], [0.52, yt + 0.008, zt(0.52) - 0.01], 0.05, 0.03);
    // Glareshield: black cover from the lip over the panel to the foot of the windshield
    const Gs: V3[][] = [];
    for (let i = 0; i <= 14; i++) { const x = lerp(-0.515, 0.515, i / 14); Gs.push([[x, 0.37, 0.528], [x, 0.396, 0.52], [x, 0.412, 0.56], [x, 0.44, zb(x) - 0.025], [x, yb + 0.004, zb(x) + 0.004]]); }
    k.to('ckGlare').loft(Gs, { closed: false });
    // Engine cowling seen over the glareshield. The outer skin is hidden in this view; the top of the
    // cowling stays nearly level as on the real aircraft, then rounds down to the spinner.
    const rings: V3[][] = [], z0 = 0.79, z1 = D.zN - 0.12;
    for (let i = 0; i <= 10; i++) {
      const t = i / 10, z = lerp(z0, z1, t), a = D.at(z), top = lerp(0.455, 0.36, Math.pow(t, 1.6)) - 0.12 * Math.pow(t, 6), w = Math.max(a.w, lerp(0.52, 0.36, t));
      rings.push(Array.from({ length: 15 }, (_, j): V3 => { const q = -1.45 + (j / 14) * 2.9, sn = Math.sin(q), cs = Math.cos(q); return [Math.sign(sn) * Math.pow(Math.abs(sn), 0.8) * w, top - (1 - Math.pow(Math.abs(cs), 0.6)) * 0.42, z]; }));
    }
    k.to('ckCowl').loft(rings, { closed: false });
    // Cowling fasteners and the oil filler door
    for (const t of [0.25, 0.55, 0.85]) for (const s2 of [-1, 1]) { const z = lerp(z0, z1, t); k.to('ckMetal').sphere([s2 * 0.24 * (1 - t * 0.25), lerp(0.455, 0.36, Math.pow(t, 1.6)) - 0.035, z], 0.008, 6); }
    k.to('ckLining').box(0.0, lerp(0.455, 0.36, Math.pow(0.5, 1.6)) - 0.004, lerp(z0, z1, 0.5), 0.12, 0.006, 0.14);
    // Floor, firewall, the underside of the panel
    const F = k.to('ckCarpet');
    F.quad([-0.53, -0.47, 0.8], [0.53, -0.47, 0.8], [0.53, -0.47, -1.6], [-0.53, -0.47, -1.6], [0, 1, 0]);
    k.to('ckDark').quad([-0.53, -0.47, 0.8], [0.53, -0.47, 0.8], [0.53, 0.45, 0.8], [-0.53, 0.45, 0.8], [0, 0, -1]);
    k.to('ckDark').quad([-0.51, 0.025, 0.51], [0.51, 0.025, 0.51], [0.51, -0.01, 0.8], [-0.51, -0.01, 0.8], [0, -1, 0]);
    // Walls, windows, door frames
    for (const o of [-1, 1]) {
      const W = (z: number) => o * wx(z), zs = [0.8, 0.62, 0.3, 0, -0.42, -0.8, -1.25, -1.6], sill = 0.3;
      k.to('ckDoor').loft(zs.map((z): V3[] => [[W(z), -0.47, z], [W(z), sill, z]]), { closed: false });
      k.to('ckLining').quad([o * 0.51, -0.47, 0.8], [W(0.8), -0.47, 0.8], [W(0.8), yb, 0.8], [o * 0.51, yb, 0.8], [0, 0, -1]);
      // Door window and rear window
      k.to('ckGlass').poly([[W(0.8), sill, 0.8], [W(0.8), yb, 0.8], [o * 0.505, yt - 0.01, zt(0.52)], [W(-0.4), 0.70, -0.4], [W(-0.4), sill, -0.4]], [o, 0, 0]);
      k.to('ckGlass').poly([[W(-0.47), sill + 0.02, -0.47], [W(-0.47), 0.68, -0.47], [W(-1.05), 0.66, -1.05], [W(-1.3), 0.42, -1.3], [W(-1.3), sill + 0.02, -1.3]], [o, 0, 0]);
      const L = k.to('ckLining');
      L.beam([W(-0.43), -0.47, -0.43], [W(-0.43) * 0.97, 0.72, -0.43], 0.035, 0.085);
      L.beam([W(0.8), sill, 0.8], [W(-1.3), sill, -1.3], 0.03, 0.03);
      L.beam([o * 0.5, 0.708, zt(0.52)], [W(-1.1) * 0.95, 0.69, -1.1], 0.03, 0.04);
      L.beam([W(0.8) - o * 0.01, sill, 0.8], [W(0.8) - o * 0.01, yb, 0.8], 0.03, 0.03);
      L.quad([W(-1.3), sill, -1.3], [W(-1.6), sill, -1.6], [W(-1.6) * 0.96, 0.7, -1.6], [W(-1.05) * 0.97, 0.66, -1.05], [-o, 0, 0]);
      // Door: armrest, handle, map pocket
      const d = k.to('ckSeatT');
      d.box(W(-0.2) - o * 0.03, -0.02, -0.18, 0.06, 0.045, 0.34);
      k.to('ckChrome').beam([W(-0.32) - o * 0.02, 0.05, -0.36], [W(-0.32) - o * 0.02, 0.05, -0.26], 0.012, 0.01);
      k.to('ckDark').box(W(0.15) - o * 0.015, -0.33, 0.15, 0.03, 0.16, 0.36);
      // Fresh air vent in the upper corner
      k.to('ckLining').drum([o * 0.46, 0.68, 0.42], [o * 0.44, 0.66, 0.41], [[0, 0.03], [1, 0.026], [1, 0]], 14);
      k.to('ckDark').sphere([o * 0.443, 0.665, 0.412], 0.013, 10);
    }
    // Headliner and back wall
    const roof: V3[][] = [];
    for (const z of [zt(0) + 0.002, 0.2, -0.3, -0.8, -1.3, -1.6]) roof.push([-0.5, -0.35, 0, 0.35, 0.5].map((x): V3 => [x * (wx(z) / 0.535), 0.7 + 0.03 * (1 - (x / 0.5) ** 2), z]));
    k.to('ckHead').loft(roof, { closed: false });
    k.to('ckLining').quad([-0.53, -0.47, -1.6], [0.53, -0.47, -1.6], [0.53, 0.72, -1.6], [-0.53, 0.72, -1.6], [0, 0, 1]);
    // Magnetic compass under the top of the windshield
    const Pc = this.panel('compass', [0, 0.676, 0.452], [1, 0, 0], [0, 1, 0.12], 0.058, 0.03, '#0d0d0d', 2400);
    this.k.to('ckBlack').box(0, 0.655, 0.486, 0.07, 0.055, 0.056);
    this.k.to('ckBlack').beam([0, 0.708, 0.49], [0, 0.72, 0.47], 0.02, 0.012);
    this.screen('compass', Pc, 0, 0, 0.05, 0.022, 256, 112, (c, t) => drawCompass(c, 256, 112, t.heading), { analog: true, hz: 20, bezel: 0.003, depth: -0.003, bright: () => this.glowDim('dim.panel') });
    Pc.text(0, -0.013, 'CALIBRATE ON GROUND', 0.0013, { glow: false, color: '#ccc' });
    // Sun visors, hinged on the roof
    for (const o of [-1, 1]) {
      const i = o < 0 ? 0 : 1, at: V3 = [o * 0.24, 0.712, zt(0.24) - 0.012];
      const node = this.part('Visor' + o, at, (q) => { q.to('ckSeatT').box(0, -0.006, -0.075, 0.3, 0.012, 0.15); q.to('ckLining').drum([-0.16, 0, 0], [0.16, 0, 0], [[0, 0.006], [1, 0.006]], 8); });
      this.lever(node, { id: 'visor' + (i + 1), label: T('Sun visor'), stops: 2, get: () => this.visor[i], set: (v) => { this.visor[i] = v; }, text: (v) => (v ? T('down') : T('stowed')), handle: (v) => add(at, [0, -0.015 - Math.sin(v * 1.3) * 0.15, -Math.cos(v * 1.3) * 0.15]), pose: (n, v) => { n.rotation.x = -v * 1.3; }, r: 0.07 });
    }
  }
  private seats() {
    const k = this.k, seat = (x: number, z: number, w: number, bench = false) => {
      const C = k.to('ckSeatC'), S = k.to('ckSeatT');
      if (!bench) for (const s of [-1, 1]) k.to('ckMetal').beam([x + s * 0.15, -0.46, z + 0.12], [x + s * 0.15, -0.46, z - 0.5], 0.025, 0.02);
      k.to('ckDark').box(x, -0.44, z - 0.2, w * 0.85, 0.2, 0.4);
      S.box(x, -0.25, z - 0.22, w, 0.06, 0.46);
      C.box(x, -0.2, z - 0.22, w * 0.82, 0.03, 0.42);
      S.drum([x - w / 2, -0.215, z + 0.005], [x + w / 2, -0.215, z + 0.005], [[0, 0.03], [0.05, 0.035], [0.95, 0.035], [1, 0.03]], 12);
      S.slab([x, -0.22, z - 0.47], [x, bench ? 0.3 : 0.38, z - 0.58], w, 0.09);
      C.slab([x, -0.17, z - 0.425], [x, bench ? 0.26 : 0.33, z - 0.53], w * 0.8, 0.012);
      if (!bench) { S.slab([x, 0.4, z - 0.585], [x, 0.56, z - 0.6], w * 0.55, 0.08); k.to('ckMetal').beam([x - 0.08, 0.36, z - 0.58], [x - 0.08, 0.41, z - 0.59], 0.008, 0.008); k.to('ckMetal').beam([x + 0.08, 0.36, z - 0.58], [x + 0.08, 0.41, z - 0.59], 0.008, 0.008); }
      // Shoulder harness hanging from the side
      k.to('ckDark').beam([x + (x < 0 ? -1 : 1) * w * 0.48, 0.66, z - 0.6], [x - (x < 0 ? -1 : 1) * w * 0.1, -0.2, z - 0.43], 0.045, 0.004);
    };
    const E = pilotEye(this.D);
    for (const o of [-1, 1]) seat(o * Math.abs(E[0]), E[2] + 0.2, 0.46);
    seat(0, -0.75, 0.98, true);
  }

  // ------------------------------------------------------------ main panel
  private mainPanel(): Panel {
    const lean = 0.14, v: V3 = [0, Math.cos(lean), Math.sin(lean)];
    const P = this.panel('main', [0, 0.205, 0.535], [1, 0, 0], v, 1.02, 0.37, PAL.panel, 3800);
    // Panel edges down to the walls
    for (const o of [-1, 1]) this.k.to('ckDark').quad(P.at(o * 0.51, -0.185), P.at(o * 0.51, 0.185), add(P.at(o * 0.51, 0.185), [0, 0, 0.2]), add(P.at(o * 0.51, -0.185), [0, 0, 0.2]), [o, 0, 0]);
    for (const [x, y] of [[-0.495, 0.17], [0.495, 0.17], [-0.495, -0.17], [0.495, -0.17], [-0.35, 0.17], [0.3, 0.17], [-0.05, -0.17], [0.3, -0.17]]) P.screw(x, y, 0.0028);
    return P;
  }
  /** The two display units with their knobs and keys. */
  private gdus(P: Panel) {
    for (const [unit, cx] of [['pfd', -0.225], ['mfd', 0.115]] as const) {
      this.sides(P, cx, 0.075, 0.27, 0.205, 0.012, 'ckBezel');
      const B = this.panel(unit + 'Bezel', P.at(cx, 0.075, -0.012), P.u, P.v, 0.27, 0.205, '#383b3e', 3000);
      this.frameBox(B, 0, 0.012, 0.217, 0.164, 0.211, 0.158, 0.002, 'ckBlack');
      const i = unit === 'pfd' ? 0 : 1;
      this.screen(unit, B, 0, 0.012, 0.211, 0.158, 1024, 768, (c, t) => (unit === 'pfd' ? drawPfd(c, 1024, 768, this.g, t, this.sys) : drawMfd(c, 1024, 768, this.g, t, this.sys)),
        { hz: unit === 'pfd' ? 16 : 9, bezel: 0, depth: -0.003, on: () => !!this.sys?.powered(unit) || (i === 0 && this.g.reversion && !!this.sys?.powered('mfd')), bright: () => 0.25 + 0.8 * (this.sys?.get('dim.avn') ?? 1) });
      B.text(0, 0.098, 'LUALABA', 0.0032, { weight: 800, glow: false, color: '#d9dcde' });
      this.bezel(B, unit);
    }
  }
  private bezel(B: Panel, unit: 'pfd' | 'mfd') {
    const g = this.g, L = -0.121, R = 0.121, id = (s: string) => `${unit}.${s}`, lab = (s: string) => `${unit === 'pfd' ? 'PFD' : 'MFD'} — ${T(s)}`, bus = () => this.bus;
    const t = () => this.tel;
    const txt = (x: number, y: number, s: string, size = 0.0021) => B.text(x, y, s, size, { color: '#e6e8ea' });
    // --- left: NAV radio, heading, autopilot, altitude
    txt(L, 0.098, 'VOL/ID'); txt(L, 0.0605, 'NAV'); txt(L, 0.03, 'HDG'); txt(L, -0.1, 'ALT');
    this.encoder(B, L, 0.088, { id: id('navVol'), label: lab('NAV volume (push: identification)'), size: 0.0055, depth: 0.008, step: (d) => { const n = g.navBox; g.navVol[n] = clamp01(g.navVol[n] + d * 0.05); g.showPop(`NAV${n + 1} VOL ${Math.round(g.navVol[n] * 100)}%`, unit); }, press: () => { g.navAud[g.navBox] = !g.navAud[g.navBox]; } });
    this.dual(B, L, 0.049, { outer: { id: id('navMhz'), label: lab('NAV frequency (MHz)'), step: (d) => g.navTune(d, true), text: () => g.nav[g.navBox].sby.toFixed(2) }, inner: { id: id('navKhz'), label: lab('NAV frequency (kHz), push: NAV1/NAV2'), step: (d) => g.navTune(d, false), press: () => { g.navBox = 1 - g.navBox; }, text: () => g.nav[g.navBox].sby.toFixed(2) } });
    this.encoder(B, L, 0.018, { id: id('hdg'), label: lab('Heading bug (push: sync)'), size: 0.0075, depth: 0.009, step: (d) => this.bugTo('hdg', (h) => h + (d * Math.PI) / 180), press: () => this.bugTo('hdg', () => t()?.heading ?? 0), text: () => `${Math.round((((t()?.ap.hdg ?? 0) * 180) / Math.PI + 360) % 360)}°` });
    this.dual(B, L, -0.088, { outer: { id: id('altK'), label: lab('Selected altitude (1000 ft)'), step: (d) => this.altStep(d * 1000), text: () => `${Math.round(((t()?.ap.alt ?? 0) * FT) / 100) * 100} ft` }, inner: { id: id('altH'), label: lab('Selected altitude (100 ft)'), step: (d) => this.altStep(d * 100), text: () => `${Math.round(((t()?.ap.alt ?? 0) * FT) / 100) * 100} ft` } });
    const left: { x: number; y: number; w: number; h: number; label: string; press(): void }[] = [{ x: L, y: 0.071, w: 0.016, h: 0.0075, label: T('NAV standby/active swap'), press: () => { const r = g.nav[g.navBox]; [r.act, r.sby] = [r.sby, r.act]; } }];
    AP_KEYS.forEach((row, j) => row.forEach((k, i) => {
      const x = L + (i ? 0.0075 : -0.0075), y = -0.004 - j * 0.0128;
      this.cap(B, x, y, 0.0125, 0.0085, 0.003, 'ckBlack');
      B.rect(x, y, 0.0125, 0.0085, { fill: '#26282a' });
      txt(x, y, k, 0.0021);
      if (k !== 'BC') left.push({ x, y, w: 0.0125, h: 0.0085, label: `${T('Autopilot')} ${k}`, press: () => this.apKey(k) });
    }));
    this.cap(B, L, 0.071, 0.016, 0.0075, 0.003); B.rect(L, 0.071, 0.016, 0.0075, { fill: '#26282a' }); txt(L, 0.071, '⇆', 0.0028);
    this.keypad(B, L, 0.03, 0.03, 0.09, id('keysL'), lab('NAV and autopilot keys'), left);
    // --- right: COM radio, course and baro, map range, flight management
    txt(R, 0.098, 'VOL/SQ'); txt(R, 0.0605, 'COM'); txt(R, 0.03, 'CRS/BARO'); txt(R, 0.0, 'RANGE'); txt(R, -0.1, 'FMS');
    this.encoder(B, R, 0.088, { id: id('comVol'), label: lab('COM volume: radio voice'), size: 0.0055, depth: 0.008, step: (d) => { const v = clamp01(settings.get().radioVolume + d * 0.05); settings.set({ radioVolume: v }); g.showPop(`COM VOL ${Math.round(v * 100)}%`, unit); }, text: () => `${Math.round(settings.get().radioVolume * 100)} %` });
    this.dual(B, R, 0.049, { outer: { id: id('comMhz'), label: lab('COM frequency (MHz)'), step: (d) => g.comTune(d, true), text: () => g.com[g.comBox].sby.toFixed(3) }, inner: { id: id('comKhz'), label: lab('COM frequency (kHz), push: COM1/COM2'), step: (d) => g.comTune(d, false), press: () => { g.comBox = 1 - g.comBox; }, text: () => g.com[g.comBox].sby.toFixed(3) } });
    this.dual(B, R, 0.018, { outer: { id: id('baro'), label: lab('Altimeter setting'), step: (d) => g.baroStep(d), text: () => `${Math.round(g.baro)} hPa` }, inner: { id: id('crs'), label: lab('Course (push: centre)'), step: (d) => g.crsStep(d), press: () => g.crsCentre(), text: () => `${Math.round((g.crs * 180) / Math.PI)}°` } });
    this.encoder(B, R, -0.012, { id: id('range'), label: lab('Map range (push: default)'), size: 0.0062, depth: 0.012, step: (d) => g.rangeStep(unit, d), press: () => { if (unit === 'pfd') g.insetRange = 5; else g.range = 7; } });
    this.dual(B, R, -0.088, { outer: { id: id('fmsO'), label: lab('FMS: page group'), step: (d) => g.fmsOuter(d) }, inner: { id: id('fmsI'), label: lab('FMS: page / line (push: select)'), step: (d) => g.fmsInner(d), press: (d) => { if (g.page === 'CHK') g.key('ENT', this.bus); else if (g.page === 'FPL') g.cursor = live().leg; else g.fmsInner(d); } } });
    const right: { x: number; y: number; w: number; h: number; label: string; press(): void }[] = [{ x: R, y: 0.071, w: 0.016, h: 0.0075, label: T('COM standby/active swap'), press: () => { const r = g.com[g.comBox]; [r.act, r.sby] = [r.sby, r.act]; g.tuneCom(this.bus, g.comBox); } }];
    this.cap(B, R, 0.071, 0.016, 0.0075, 0.003); B.rect(R, 0.071, 0.016, 0.0075, { fill: '#26282a' }); txt(R, 0.071, '⇆', 0.0028);
    ([['D→', 'MENU'], ['FPL', 'PROC'], ['CLR', 'ENT']] as const).forEach((row, j) => row.forEach((k, i) => {
      const x = R + (i ? 0.0075 : -0.0075), y = -0.036 - j * 0.0128;
      this.cap(B, x, y, 0.0125, 0.0085, 0.003); B.rect(x, y, 0.0125, 0.0085, { fill: '#26282a' }); txt(x, y, k, 0.0021);
      right.push({ x, y, w: 0.0125, h: 0.0085, label: k === 'D→' ? T('Direct to') : k, press: () => g.key(k === 'D→' ? 'DIRECT' : k, this.bus) });
    }));
    this.keypad(B, R, 0.02, 0.03, 0.11, id('keysR'), lab('Radio and FMS keys'), right);
    // --- soft keys under the screen
    const soft: { x: number; y: number; w: number; h: number; label: string; press(): void }[] = [];
    for (let i = 0; i < 12; i++) {
      const x = -0.1015 + i * 0.01845, y = -0.083;
      this.cap(B, x, y, 0.0145, 0.0075, 0.0028); B.rect(x, y, 0.0145, 0.0075, { fill: '#26282a' });
      soft.push({ x, y, w: 0.0145, h: 0.0075, label: T('Soft key'), press: () => { const L2 = g.labels(unit)[i]; if (!g.soft(unit, i, this.bus)) this.bus?.say('This soft key has no function on this page'); else if (L2 === 'IDENT') this.bus?.sound('chime'); } });
    }
    this.keypad(B, 0, -0.083, 0.22, 0.01, id('soft'), lab('Soft keys'), soft);
  }
  private altStep(ft: number) {
    this.bugTo('alt', (a) => Math.max(0, Math.round((a * FT + ft) / Math.abs(ft)) * Math.abs(ft)) / FT);
  }
  /** Last value sent for each bug: several clicks of a knob within one frame all count. */
  private pend: Partial<Record<'hdg' | 'alt' | 'vs' | 'spd', { v: number; t: number }>> = {};
  private bugTo(k: 'hdg' | 'alt' | 'vs' | 'spd', f: (cur: number) => number) {
    const p = this.pend[k], now = performance.now(), cur = p && now - p.t < 600 ? p.v : (this.tel?.ap[k] ?? 0), v = f(cur);
    this.pend[k] = { v, t: now };
    this.bus?.ap.bug(k, v);
  }
  /** Autopilot keys: with the autopilot off they set the modes of the flight director. */
  private apKey(k: string) {
    const bus = this.bus, t = this.tel, g = this.g;
    if (!bus || !t) return;
    if (!this.sys?.powered('ap')) { bus.say('Autopilot: no power (AVIONICS BUS 2 or breaker)', true); return; }
    const on = t.ap.on;
    switch (k) {
      case 'AP':
        if (on) { g.fdLat = t.ap.lat === 'HDG' ? 'HDG' : t.ap.lat === 'NAV' || t.ap.lat === 'LOC' ? 'NAV' : 'ROL'; g.fdVert = t.ap.vert === 'ALT' ? 'ALT' : t.ap.vert === 'VS' ? 'VS' : t.ap.vert === 'FLCH' ? 'FLC' : 'PIT'; bus.ap.toggle(); }
        else { bus.ap.toggle(g.fdLat === 'HDG' ? 'HDG' : g.fdLat === 'NAV' ? 'NAV' : undefined); if (g.fdVert === 'ALT') bus.ap.vertical('ALT'); else if (g.fdVert === 'VS') bus.ap.vertical('VS'); else if (g.fdVert === 'FLC') bus.ap.vertical('FLCH'); g.fd = true; }
        break;
      case 'FD': if (on) bus.say('The flight director stays on while the autopilot flies', true); else g.fd = !g.fd; break;
      case 'HDG': if (on) bus.ap.lateral('HDG'); else { g.fd = true; g.fdLat = g.fdLat === 'HDG' ? 'ROL' : 'HDG'; } break;
      case 'NAV': if (!live().route) { bus.say('NAV: no flight plan', true); break; } if (on) bus.ap.lateral('NAV'); else { g.fd = true; g.fdLat = g.fdLat === 'NAV' ? 'ROL' : 'NAV'; } break;
      case 'ALT': if (on) bus.ap.vertical('ALT'); else { g.fd = true; g.fdVert = g.fdVert === 'ALT' ? 'PIT' : 'ALT'; } break;
      case 'VS': if (on) bus.ap.vertical('VS'); else { g.fd = true; g.fdVert = g.fdVert === 'VS' ? 'PIT' : 'VS'; } break;
      case 'FLC': if (on) bus.ap.vertical('FLCH'); else { g.fd = true; g.fdVert = g.fdVert === 'FLC' ? 'PIT' : 'FLC'; } break;
      case 'VNV': if (!on) bus.say('VNV: engage the autopilot first', true); else { bus.ap.managed(); bus.say('Vertical navigation: planned altitudes and speeds'); } break;
      case 'APR': bus.ap.approach(); break;
      case 'UP': case 'DN': {
        const s = k === 'UP' ? 1 : -1;
        if (on && t.ap.vert === 'VS') this.bugTo('vs', (v) => v + (s * 100) / FT / 60);
        else if (on && t.ap.vert === 'FLCH') this.bugTo('spd', (v) => v - s / KT);
        else bus.say('NOSE UP/DN: only in VS and FLC modes', true);
        break;
      }
    }
  }
  /** Audio panel between the displays. */
  private audio(P: Panel) {
    this.sides(P, -0.055, 0.075, 0.064, 0.205, 0.012, 'ckBezel');
    const A = this.panel('audio', P.at(-0.055, 0.075, -0.012), P.u, P.v, 0.064, 0.205, '#383b3e', 3000), g = this.g;
    const rows = [['COM1 MIC', 'COM1'], ['COM2 MIC', 'COM2'], ['COM3 MIC', 'COM3'], ['COM1/2', 'TEL'], ['PA', 'SPKR'], ['MKR/MUTE', 'HI SENS'], ['DME', 'NAV1'], ['ADF', 'NAV2'], ['AUX', 'MAN SQ'], ['PILOT', 'COPLT'], ['PLAY', '']];
    const keys: { x: number; y: number; w: number; h: number; label: string; press(): void }[] = [];
    const act: Record<string, { on: () => boolean; press: () => void }> = {
      'COM1 MIC': { on: () => g.mic === 0, press: () => { g.mic = 0; g.rx[0] = true; g.tuneCom(this.bus, 0); } },
      'COM2 MIC': { on: () => g.mic === 1, press: () => { g.mic = 1; g.rx[1] = true; g.tuneCom(this.bus, 1); } },
      COM1: { on: () => g.rx[0], press: () => { if (g.mic !== 0) g.rx[0] = !g.rx[0]; } },
      COM2: { on: () => g.rx[1], press: () => { if (g.mic !== 1) g.rx[1] = !g.rx[1]; } },
      NAV1: { on: () => g.navAud[0], press: () => { g.navAud[0] = !g.navAud[0]; } },
      NAV2: { on: () => g.navAud[1], press: () => { g.navAud[1] = !g.navAud[1]; } },
      PLAY: { on: () => false, press: () => { const s = lastRadio(); this.bus?.say(s || 'No recorded message'); } },
    };
    A.text(0, 0.098, 'AUDIO', 0.0024, { weight: 700, color: '#e6e8ea' });
    rows.forEach((r, j) => r.forEach((k, i) => {
      if (!k) return;
      const x = r[1] ? (i ? 0.0145 : -0.0145) : 0, y = 0.083 - j * 0.0136;
      this.cap(A, x, y, 0.024, 0.0078, 0.0028); A.rect(x, y, 0.024, 0.0078, { fill: '#26282a' }); A.text(x, y, k, k.length > 6 ? 0.0016 : 0.002, { color: '#e6e8ea' });
      const f = act[k];
      if (f) {
        keys.push({ x, y, w: 0.024, h: 0.0078, label: `${T('Audio')} ${k}`, press: f.press });
        this.annunciator(A, x, y + 0.0055, 0.006, 0.0016, () => (f.on() && this.sys?.avionics ? '1' : '0'), (c, W, H, test) => { c.fillStyle = f.on() && this.sys?.avionics || test ? '#5dff6b' : '#1b2a1c'; c.fillRect(0, 0, W, H); }, 4000);
      }
    }));
    this.keypad(A, 0, 0.015, 0.06, 0.15, 'audio.keys', T('Audio panel'), keys);
    // Volume knob (decoration of the intercom) and the display back-up button
    this.k.to('ckKnob').drum(A.at(0, -0.068, 0), A.at(0, -0.068, -0.008), [[0, 0.009], [0.9, 0.009], [1, 0.008], [1, 0]], 22);
    A.text(0, -0.054, 'PILOT  PASS', 0.0016, { color: '#e6e8ea' });
    this.cap(A, 0, -0.091, 0.03, 0.011, 0.003, 'ckRed'); A.rect(0, -0.091, 0.03, 0.011, { fill: '#a1261c' }); A.text(0, -0.091, 'DISPLAY BACKUP', 0.0015, { weight: 700, color: '#fff' });
    this.keypad(A, 0, -0.091, 0.03, 0.011, 'audio.backup', T('Display backup (reversionary mode)'), [{ x: 0, y: -0.091, w: 0.03, h: 0.011, label: 'DISPLAY BACKUP', press: () => { g.reversion = !g.reversion; this.bus?.say(g.reversion ? 'Reversionary mode: flight instruments on both displays' : 'Normal display mode'); } }]);
  }

  // ------------------------------------------------------------ switches, breakers, engine controls
  private lowerPanel(P: Panel) {
    const s = () => this.sys, lab = (t: string, x: number, y: number, size = 0.0024) => P.text(x, y, t, size * 1.15, { color: '#ececea' });
    // Standby battery, master and avionics
    lab('STBY BATT', -0.455, 0.158);
    this.toggle(P, -0.465, 0.135, { id: 'stbyBat', label: T('Standby battery (ARM / OFF / TEST)'), stops: 3, spring: 1, momentary: [0], ...this.sw('stbyBat'), text: (v) => ['TEST', 'OFF', 'ARM'][v] ?? '' });
    lab('ARM', -0.445, 0.146, 0.0018); lab('OFF', -0.445, 0.135, 0.0018); lab('TEST', -0.445, 0.124, 0.0018);
    this.annunciator(P, -0.42, 0.135, 0.008, 0.006, () => (this.stbyTest() ? '1' : '0'), (c, W, H, test) => paintAnn(c, W, H, ['TEST'], GREEN, this.stbyTest() || test));
    const two = this.two, ax = two ? 0.014 : 0;
    lab('MASTER', two ? -0.45 : -0.459, 0.072); lab('AVIONICS', -0.409 + ax, 0.072);
    if (two) { this.rocker(P, -0.432, 0.045, 0.016, 0.03, { id: 'alt2', label: T('Master switch ALT 2 (right alternator)'), color: 'ckRed', get: () => s()?.get('alt2') ?? 0, set: (v) => { s()?.set('alt2', v); if (v) s()?.set('bat', 1); }, text: (v) => (v ? 'ON' : 'OFF') }); lab('ALT 2', -0.432, 0.022, 0.0019); }
    this.rocker(P, -0.468, 0.045, 0.016, 0.03, { id: 'alt', label: T('Master switch ALT (alternator)'), color: 'ckRed', get: () => s()?.get('alt') ?? 0, set: (v) => { s()?.set('alt', v); if (v) s()?.set('bat', 1); }, text: (v) => (v ? 'ON' : 'OFF') });
    this.rocker(P, -0.450, 0.045, 0.016, 0.03, { id: 'bat', label: T('Master switch BAT (battery)'), color: 'ckRed', get: () => s()?.get('bat') ?? 0, set: (v) => { s()?.set('bat', v); if (!v) { s()?.set('alt', 0); s()?.set('alt2', 0); } }, text: (v) => (v ? 'ON' : 'OFF') });
    lab(two ? 'ALT 1' : 'ALT', -0.468, 0.022, 0.0019); lab('BAT', -0.45, 0.022, 0.0019);
    this.rocker(P, -0.418 + ax, 0.045, 0.016, 0.03, { id: 'avn1', label: T('Avionics bus 1 (MFD, COM 1)'), color: 'ckGrey', ...this.sw('avn1'), text: (v) => (v ? 'ON' : 'OFF') });
    this.rocker(P, -0.400 + ax, 0.045, 0.016, 0.03, { id: 'avn2', label: T('Avionics bus 2 (autopilot)'), color: 'ckGrey', ...this.sw('avn2'), text: (v) => (v ? 'ON' : 'OFF') });
    lab('BUS 1', -0.418 + ax, 0.022, 0.0017); lab('BUS 2', -0.4 + ax, 0.022, 0.0017);
    // Dimmers
    P.text(-0.4475, -0.012, 'DIMMING', 0.0022, { box: true });
    const dims: [string, string, string, number, number][] = [['dim.panel', 'PANEL', 'Panel lighting', -0.47, -0.04], ['dim.stby', 'STBY IND', 'Standby instruments lighting', -0.425, -0.04], ['dim.glare', 'GLARE', 'Glareshield flood light', -0.47, -0.088], ['dim.avn', 'AVIONICS', 'Display brightness', -0.425, -0.088]];
    for (const [id, short, long, x, y] of dims) { this.knob(P, x, y, { id, label: T(long), size: 0.0065, ...this.sw(id) }); lab(short, x, y - 0.0175, 0.0017); }
    // Switch row: fuel pump, exterior lights, pitot heat
    const row: [string, string, string][] = [['fuelPump', 'FUEL PUMP', 'Electric fuel pump'], ['lt.beacon', 'BCN', 'Beacon'], ['lt.land', 'LAND', 'Landing light'], ['lt.taxi', 'TAXI', 'Taxi light'], ['lt.nav', 'NAV', 'Navigation lights'], ['lt.strobe', 'STROBE', 'Strobe lights'], ['pitot', 'PITOT HEAT', 'Pitot heat']];
    row.forEach(([id, short, long], i) => { const x = -0.365 + i * 0.028; this.rocker(P, x, -0.07, 0.014, 0.026, { id, label: T(long), ...this.sw(id), text: (v) => (v ? 'ON' : 'OFF') }); lab(short, x, -0.047, short.length > 6 ? 0.0017 : 0.0021); });
    P.line([[-0.343, -0.04], [-0.343, -0.037], [-0.217, -0.037], [-0.217, -0.04]], '#ececea', 0.0005); lab('LIGHTS', -0.28, -0.032, 0.0019);
    // Ignition key
    this.magKey(P, -0.468, -0.148);
    if (two) { this.magKey(P, -0.41, -0.148, 2); lab('L ENGINE', -0.468, -0.178, 0.0018); lab('R ENGINE', -0.41, -0.178, 0.0018); }
    const bx = two ? 0.058 : 0;
    // Circuit breakers
    const cbs: [string, string][] = [['altfld', 'ALT FLD'], ['pfd', 'PFD'], ['stby', 'STBY IND'], ['flaps', 'FLAP'], ['pitot', 'PITOT HT'], ['fuelPump', 'FUEL PUMP'], ['lt.beacon', 'BCN LT'], ['lt.land', 'LAND LT'], ['lt.taxi', 'TAXI LT'], ['lt.nav', 'NAV LT'], ['lt.strobe', 'STROBE'], ['mfd', 'MFD'], ['ap', 'AUTO PILOT'], ['com1', 'COM 1'], ['xpdr', 'XPDR']];
    cbs.forEach(([k, name], i) => { const x = -0.43 + bx + i * 0.0195, y = -0.158; this.breaker(P, x, y, { id: 'cb.' + k, label: `${T('Circuit breaker')} ${name}`, ...this.sw('cb.' + k) }); lab(name, x, y + 0.0105, name.length > 7 ? 0.00145 : 0.0016); });
    P.line([[-0.437 + bx, -0.136], [-0.437 + bx, -0.133], [-0.211 + bx, -0.133], [-0.211 + bx, -0.136]], '#ececea', 0.0005); lab('ESSENTIAL BUS', -0.324 + bx, -0.128, 0.0018);
    P.line([[-0.2 + bx, -0.136], [-0.2 + bx, -0.133], [-0.157 + bx, -0.133], [-0.157 + bx, -0.136]], '#ececea', 0.0005); lab('AVIONICS', -0.178 + bx, -0.128, 0.0018);
    // Standby instruments
    const st = (id: string, x: number, draw: (c: CanvasRenderingContext2D, t: Telemetry) => void) => {
      this.ring(P, x, -0.078, 0.036);
      this.screen(id, P, x, -0.078, 0.072, 0.072, 256, 256, draw, { analog: true, hz: 20, bezel: 0, depth: -0.003, bright: () => this.glowDim('dim.stby') });
    };
    st('asi', -0.06, (c, t) => drawAsi(c, 256, t.ias * KT + (this.g.altStatic ? 2 : 0), t.vStall * KT, t.vApproach * KT * 1.32, t.vMax * KT * 0.79, t.vMax * KT));
    let ap = 0, ar = 0;
    st('att', 0.035, (c, t) => { const on = !!this.sys?.powered('stby'); ap += ((on ? t.pitch : 0.25) - ap) * (on ? 0.6 : 0.01); ar += ((on ? t.roll : 0.6) - ar) * (on ? 0.6 : 0.01); drawAtt(c, 256, ap, ar, on); });
    st('alt', 0.13, (c, t) => drawAlt(c, 256, t.altitude * FT + (this.g.stbyBaro - 1013.25) * 27.3 + (this.g.altStatic ? 40 : 0), this.g.stbyBaro));
    this.encoder(P, 0.13 - 0.03, -0.078 - 0.03, { id: 'stbyBaro', label: T('Standby altimeter setting'), size: 0.0055, depth: 0.009, step: (d) => { this.g.stbyBaro = clamp(this.g.stbyBaro + d, 940, 1060); }, text: () => `${Math.round(this.g.stbyBaro)} hPa` });
    // Alternate static, throttle, mixture, flaps
    const sx = two ? -0.02 : -0.11;
    this.push(P, sx, -0.16, 'altStatic', T('Alternate static air'), 'ckRedKnob', 0.007, 0.03, { get: () => (this.g.altStatic ? 1 : 0), set: (v) => { this.g.altStatic = v > 0; } }, 2, (v) => (v ? T('pulled (alternate)') : T('in (normal)')));
    lab('ALT STATIC AIR', sx, -0.142, 0.0016); lab('PULL ON', sx, -0.176, 0.0016);
    if (!two) {
    this.push(P, -0.035, -0.163, 'throttle', T('Throttle'), 'ckKnob', 0.016, 0.075, { get: () => this.tel?.throttle ?? 0, set: (v) => this.bus?.throttle(v) }, 0, (v) => `${Math.round(v * 100)} %`, true);
    lab('THROTTLE', -0.035, -0.136, 0.0019);
    this.push(P, 0.045, -0.166, 'mixture', T('Mixture'), 'ckRedKnob', 0.013, 0.075, this.sw('mix'), 0, (v) => (v < 0.08 ? T('idle cut-off') : v > 0.9 ? T('rich') : `${Math.round(v * 100)} %`), false, true);
    lab('MIXTURE', 0.045, -0.142, 0.0019); lab('RICH', 0.07, -0.152, 0.0015); lab('LEAN', 0.07, -0.178, 0.0015);
    }
    this.flapLever(P, 0.205, -0.12);
    // Cabin heat and air (decoration), hour meter, emergency locator, placards
    for (const [x, n] of [[0.27, 'CABIN HT'], [0.315, 'CABIN AIR']] as [number, string][]) { this.k.to('ckMetal').drum(P.at(x, -0.165, 0), P.at(x, -0.165, -0.02), [[0, 0.003], [1, 0.003]], 8); this.k.to('ckKnob').drum(P.at(x, -0.165, -0.02), P.at(x, -0.165, -0.032), [[0, 0.009], [0.8, 0.009], [1, 0.007], [1, 0]], 14); lab(n, x, -0.148, 0.0016); }
    this.screen('hobbs', P, 0.43, -0.04, 0.05, 0.016, 192, 64, () => undefined, { analog: true, hz: 1, bezel: 0.004, depth: -0.002, bright: () => this.glowDim('dim.panel') }).draw = (c) => drawHobbs(c, 192, 64, this.g.hobbs);
    lab('HOURS', 0.43, -0.026, 0.0018);
    lab('ELT', 0.4, 0.175, 0.0024);
    const open = this.guard(P, 0.4, 0.15, 0.016, 0.03, { id: 'eltGuard', label: T('ELT switch guard') });
    this.toggle(P, 0.4, 0.15, { id: 'elt', label: T('Emergency locator transmitter (ARM / ON)'), guardedBy: open, get: () => this.elt, set: (v) => { this.elt = v; this.bus?.say(v ? 'Emergency locator transmitting on 121.5 / 406 MHz' : 'Emergency locator armed'); }, text: (v) => (v ? 'ON' : 'ARM') });
    this.annunciator(P, 0.43, 0.15, 0.008, 0.006, () => (this.elt && Math.floor(this.g.time * 2) % 2 ? '1' : '0'), (c, W, H, test) => paintAnn(c, W, H, ['ELT'], RED, (this.elt > 0 && Math.floor(this.g.time * 2) % 2 === 1) || test));
    const plac = ['FLY IN THE NORMAL OR UTILITY CATEGORY ONLY,', 'WITHIN THE LIMITS OF THE FLIGHT MANUAL', 'AND OF THE MARKINGS IN THIS AIRCRAFT.', 'NO AEROBATICS. NO INTENTIONAL SPINS.'];
    plac.forEach((s2, i) => P.text(0.39, 0.105 - i * 0.0055, s2, 0.0012, { glow: false, color: '#d7d9d6' }));
    P.text(0.39, 0.07, `MANEUVERING SPEED ${Math.round(this.def.spec.vApproach * KT * 1.5)} KIAS`, 0.0017, { glow: false, color: '#d7d9d6' });
    P.text(0.39, 0.06, `FLAPS: ${Math.round(this.def.spec.vApproach * KT * 1.32)} KIAS MAX`, 0.0017, { glow: false, color: '#d7d9d6' });
    // Glove box
    this.k.to('ckDark').box(0.43, P.at(0, -0.15)[1] - 0.04, P.at(0, -0.15)[2] - 0.002, 0.13, 0.05, 0.004);
    this.k.to('ckChrome').drum(P.at(0.43, -0.135, 0), P.at(0.43, -0.135, -0.008), [[0, 0.005], [1, 0.005], [1, 0]], 10);
    // Parking brake handle under the panel
    const pbAt = P.at(-0.15, -0.184, -0.01), pb = this.part('Park', pbAt, (q) => { q.to('ckMetal').beam([0, 0, 0.04], [0, 0, -0.012], 0.007, 0.007); q.to('ckRedKnob').beam([-0.03, 0, -0.016], [0.03, 0, -0.016], 0.012, 0.014); });
    lab('PARK BRAKE', -0.15, -0.172, 0.0017);
    this.lever(pb, { id: 'parkBrake', label: T('Parking brake'), kind: 'pull', stops: 2, get: () => (this.tel?.parkingBrake ? 1 : 0), set: (v) => this.bus?.parkingBrake(v > 0), text: (v) => (v ? T('set') : T('released')), handle: (v) => add(pbAt, mul(P.n, 0.016 + v * 0.06)), pose: (n, v) => { const p = add(pbAt, mul(P.n, v * 0.06)); n.position.set(p[0], p[1], p[2]); }, r: 0.035 });
  }
  /** Lit lettering level of a dimmer, only after dark and with power. */
  private glowDim(id: string) {
    const s = this.sys;
    return s && s.dcV > 18 ? (s.get(id) ?? 0) * atmo.night * 1.1 : 0;
  }
  private stbyTest() {
    const s = this.sys;
    return !!s && s.get('stbyBat') === 0 && s.stby > 0.1;
  }
  /** Push-pull control with a knob on a shaft: `stops` 0 for a continuous one; in = value 1 unless `outIsOne`. */
  private push(P: Panel, x: number, y: number, id: string, label: string, mat: string, r: number, travel: number, io: { get(): number; set(v: number): void }, stops: number, text: (v: number) => string, big = false, ribbed = false, outIsOne = false) {
    const at = P.at(x, y, 0), n = P.n, out = (v: number) => (outIsOne ? v : 1 - v) * travel;
    this.k.to('ckChrome').drum(P.at(x, y, 0), P.at(x, y, -0.004), [[0, r * 0.75], [1, r * 0.7], [1, 0]], 14);
    const node = this.part('Push' + id, at, (q) => {
      q.to('ckChrome').drum([0, 0, 0], mul(n, 0.02 + travel), [[0, 0.003], [1, 0.003]], 8);
      const a = mul(n, 0.004), b = mul(n, 0.004 + (big ? 0.026 : 0.018));
      q.to(mat).drum(a, b, big ? [[0, r * 0.5], [0.15, r], [0.8, r], [0.95, r * 0.88], [1, r * 0.6], [1, 0]] : [[0, r * 0.7], [0.12, r], [0.85, r], [1, r * 0.85], [1, 0]], ribbed ? 12 : 20);
      if (ribbed) for (let i = 0; i < 12; i++) { const q2 = (i / 12) * Math.PI * 2, o: V3 = add(mul(P.u, Math.cos(q2) * r * 1.02), mul(P.v, Math.sin(q2) * r * 1.02)); q.to(mat).beam(add(a, o), add(b, o), 0.0016, 0.0016); }
      if (big) q.to('ckWhite').drum(mul(n, 0.0302), mul(n, 0.0304), [[0, r * 0.35], [1, r * 0.35]], 14);
    });
    this.lever(node, { id, label, kind: 'pull', stops, get: io.get, set: io.set, text, handle: (v) => add(at, mul(n, 0.02 + out(v))), pose: (nd, v) => { const p = add(at, mul(n, out(v))); nd.position.set(p[0], p[1], p[2]); }, r: r * 1.8, rate: 12 });
  }
  /** Ignition key: OFF, right magneto, left magneto, both, start (held while the mouse button is down). */
  private magKey(P: Panel, x: number, y: number, n = 1) {
    const angles = [-1.15, -0.6, -0.1, 0.42, 1.0], names = ['OFF', 'R', 'L', 'BOTH', 'START'];
    this.k.to('ckChrome').drum(P.at(x, y, 0), P.at(x, y, -0.005), [[0, 0.013], [0.5, 0.0125], [1, 0.011], [1, 0.006]], 24);
    P.dial(x, y, 0.017, names, angles, 0.0019);
    const key = n > 1 ? 'mag2' : 'mag', B = this.bank('magKey' + n, (k: Kit) => {
      k.to('ckMetal').box(0, -0.0015, -0.012, 0.005, 0.003, 0.016);
      k.to('ckBlack').box(0, -0.002, -0.026, 0.024, 0.004, 0.014);
      k.to('ckBlack').drum([0, 0, -0.02], [0, 0, -0.033], [[0, 0.012], [1, 0.012]], 16);
    });
    this.add({ id: key, label: this.two ? T('Ignition of engine {0} (magnetos and starter)', n) : T('Ignition (magnetos and starter)'), kind: 'key', p: P.at(x, y, -0.02), r: 0.016, stops: 5, spring: 3, momentary: [4], ...this.sw(key), text: (v) => names[v] ?? '' },
      { bank: B, rest: P.matAt(x, y, -0.005), pose: (v) => { const i = clamp(v, 0, 4), f = i - Math.floor(i), a = lerp(angles[Math.floor(i)], angles[Math.min(4, Math.floor(i) + 1)], f); return [0, -a + Math.PI / 2, 0]; }, rate: 16 });
  }
  /** Power quadrant of the twin: throttles, propellers and mixtures, one pair each. */
  private quadrant() {
    const Q = this.panel('quadrant', [0, -0.022, 0.44], [1, 0, 0], norm([0, 0.22, 1]), 0.27, 0.18, this.pal.panel, 2600), c = (x: number, y: number, d: number) => Q.at(x, y, d), h = 0.09, w = 0.135, k = this.k.to('ckPanel');
    for (const o of [-1, 1]) k.quad(c(o * w, -h, 0), c(o * w, h, 0), c(o * w, h, 0.05), c(o * w, -h, 0.05), [o, 0, 0]);
    k.quad(c(-w, -h, 0), c(w, -h, 0), c(w, -h, 0.05), c(-w, -h, 0.05), [0, 0, -1]);
    this.k.to('ckDark').quad(c(-w, -h, 0.05), c(w, -h, 0.05), c(w, h, 0.05), c(-w, h, 0.05), [0, -1, 0]);
    const txt = (x: number, y: number, s: string, z = 0.0032) => Q.text(x, y, s, z, { color: '#f0f0ec', weight: 700 });
    const group = (x: number, name: string, up: string, down: string, mat: string, ids: [string, string], label: string, io: (i: number) => { get(): number; set(v: number): void }, text: (v: number) => string, ribs: boolean) => {
      txt(x, 0.078, name); txt(x, 0.066, up, 0.0022); txt(x, -0.066, down, 0.0022);
      for (const i of [0, 1]) {
        const lx = x + (i ? 0.017 : -0.017);
        Q.rect(lx, 0, 0.007, 0.112, { fill: '#050505' });
        this.slotLever(Q, lx, 0, { id: ids[i], label: `${T(label)} ${i + 1}`, stops: 0, ...io(i), text, len: 0.095, a0: -0.5, a1: 0.5, depth: 0.012, r: 0.022, rate: 12, grip: (q, t) => {
          q.to(mat).drum([t[0] - 0.0135, t[1], t[2]], [t[0] + 0.0135, t[1], t[2]], [[0, 0.008], [0.15, 0.012], [0.85, 0.012], [1, 0.008], [1, 0]], ribs ? 8 : 18);
          q.to('ckWhite').box(t[0], t[1] + 0.0122, t[2], 0.007, 0.0006, 0.007);
        } });
      }
    };
    const pc = (v: number) => `${Math.round(v * 100)} %`;
    group(-0.084, 'THROTTLE', 'OPEN', 'IDLE', 'ckKnob', ['throttle', 'throttle2'], 'Throttle (both move together)', () => ({ get: () => this.tel?.throttle ?? 0, set: (v) => this.bus?.throttle(v) }), pc, false);
    group(0, 'PROP', 'HIGH RPM', 'FEATHER', 'ckBlueKnob', ['prop1', 'prop2'], 'Propeller', (i) => this.sw(i ? 'prop2' : 'prop1'), (v) => (v < 0.06 ? T('feathered') : `${Math.round(1900 + v * 800)} RPM`), true);
    group(0.084, 'MIXTURE', 'RICH', 'CUT-OFF', 'ckRedKnob', ['mixture', 'mixture2'], 'Mixture', (i) => this.sw(i ? 'mix2' : 'mix'), (v) => (v < 0.08 ? T('idle cut-off') : v > 0.9 ? T('rich') : pc(v)), true);
  }
  /** Landing gear switch with its wheel-shaped knob, three green lights and the transit light. */
  private gearLever(P: Panel, x: number, y: number) {
    P.rect(x, y, 0.007, 0.07, { fill: '#08090a' });
    P.text(x, y + 0.046, 'LDG GEAR', 0.0023, { color: '#f0f0ec', weight: 700 });
    P.text(x + 0.015, y + 0.026, 'UP', 0.002, { color: '#f0f0ec' }); P.text(x + 0.017, y - 0.026, 'DN', 0.002, { color: '#f0f0ec' });
    const pos = (v: number): V3 => P.at(x, y + 0.026 - v * 0.052, 0), g = () => this.tel?.gear ?? 1;
    const node = this.part('Gear', pos(1), (q) => {
      q.to('ckMetal').beam([0, 0, 0], mul(P.n, 0.03), 0.005, 0.005);
      const c = mul(P.n, 0.034);
      q.to('ckWhite').drum(add(c, mul(P.u, -0.009)), add(c, mul(P.u, 0.009)), [[0, 0.008], [0.15, 0.012], [0.85, 0.012], [1, 0.008], [1, 0]], 16);
    });
    this.lever(node, { id: 'gear', label: T('Landing gear lever'), stops: 2, get: () => (this.gearCmd < 0 ? Math.round(g()) : this.gearCmd), set: (v) => { if (v === 0 && this.tel?.onGround) { this.bus?.gear(false); return; } this.gearCmd = v; this.gearT = 0; this.bus?.gear(v === 1); }, text: (v) => (v ? T('down') : T('up')), handle: (v) => add(pos(v), mul(P.n, 0.035)), pose: (nd, v) => { const p = pos(v); nd.position.set(p[0], p[1], p[2]); }, r: 0.022, rate: 8 });
    const lamp = (n: string, lx: number, ly: number, col: string, on: () => boolean) => this.annunciator(P, lx, ly, 0.014, 0.0085, () => (on() && (this.sys?.dcV ?? 0) > 18 ? '1' : '0'), (c, W, H, test) => paintAnn(c, W, H, [n], col, (on() && (this.sys?.dcV ?? 0) > 18) || test));
    ['NOSE', 'L', 'R'].forEach((n, i) => lamp(n, x - 0.024, y + 0.022 - i * 0.013, GREEN, () => g() > 0.98));
    lamp('UNLK', x - 0.024, y - 0.022, RED, () => { const q = g(); return q > 0.02 && q < 0.98; });
  }
  /** Flap selector in its slot, with the indicator of the real flap position beside it. */
  private flapLever(P: Panel, x: number, y: number) {
    const n = this.def.spec.flapSteps, top = y + 0.03, step = 0.06 / n;
    P.rect(x, y, 0.006, 0.07, { fill: '#0a0a0a' });
    const names = ['UP', '10°', '20°', 'FULL'];
    for (let i = 0; i <= n; i++) { P.line([[x + 0.006, top - i * step], [x + 0.012, top - i * step]], '#ececea', 0.0006); P.text(x + 0.022, top - i * step, names[i] ?? `${i}`, 0.0019, { color: '#ececea' }); }
    P.text(x, y + 0.045, 'FLAPS', 0.0022, { color: '#ececea' });
    const at = P.at(x, top, 0), node = this.part('Flap', at, (q) => {
      q.to('ckMetal').beam([0, 0, 0], mul(P.n, 0.02), 0.004, 0.004);
      const c = mul(P.n, 0.026);
      q.to('ckWhite').box(c[0], c[1] - 0.006, c[2], 0.03, 0.012, 0.012);
    });
    this.lever(node, { id: 'flaps', label: T('Flap selector'), stops: n + 1, get: () => Math.round((this.tel?.flaps ?? 0) / Math.max(1, (this.tel?.flapSteps ?? n)) * n) === 0 && this.flapCmd < 0 ? 0 : this.flapCmd < 0 ? 0 : this.flapCmd, set: (v) => { this.flapCmd = v; this.bus?.flaps(v); }, text: (v) => names[v] ?? `${v}`, handle: (v) => add(P.at(x, top - v * step, 0), mul(P.n, 0.03)), pose: (nd, v) => { const p = P.at(x, top - v * step, 0); nd.position.set(p[0], p[1], p[2]); }, r: 0.022, rate: 9 });
    // Pointer of the real flap position
    const ind = this.part('FlapInd', P.at(x - 0.012, top, -0.002), (q) => { q.to('ckWhite').triFlat([0, 0, 0], mul(add(mul(P.u, -0.006), mul(P.v, 0.003)), 1), mul(add(mul(P.u, -0.006), mul(P.v, -0.003)), 1)); });
    this.follow(ind, (nd, _dt, t) => { const f = t.flaps; const p = P.at(x - 0.009, top - clamp(f, 0, n) * step, -0.002); nd.position.set(p[0], p[1], p[2]); });
  }
  private flapCmd = -1;

  // ------------------------------------------------------------ pedestal and floor
  private pedestal() {
    const top: V3 = [0, 0.005, 0.52], bot: V3 = [0, -0.45, 0.4], o: V3 = mul(add(top, bot), 0.5), v = norm([0, top[1] - bot[1], top[2] - bot[2]]), h = Math.hypot(top[1] - bot[1], top[2] - bot[2]);
    const Pp = this.panel('pedestal', o, [1, 0, 0], v, 0.15, h, PAL.panel, 1500);
    for (const s of [-1, 1]) this.k.to('ckPanel').quad([s * 0.075, top[1], top[2]], [s * 0.075, bot[1], bot[2]], [s * 0.075, bot[1], 0.8], [s * 0.075, top[1], 0.8], [s, 0, 0]);
    // Elevator trim wheel and its indicator
    const wy = 0.08, wAt = add(Pp.at(-0.035, wy, 0), mul(Pp.n, -0.035));
    Pp.rect(-0.035, wy, 0.022, 0.11, { fill: '#050505' });
    const wheel = this.part('Trim', wAt, (q) => {
      q.to('ckBlack').drum([-0.008, 0, 0], [0.008, 0, 0], [[0, 0.054], [0.15, 0.058], [0.85, 0.058], [1, 0.054], [1, 0.01]], 36);
      for (let i = 0; i < 30; i++) { const a = (i / 30) * Math.PI * 2; q.to('ckBlack').box(0, Math.cos(a) * 0.058 - 0.002, Math.sin(a) * 0.058, 0.014, 0.004, 0.004); }
      q.to('ckWhite').box(0.0085, 0.04, 0.0, 0.001, 0.012, 0.004);
    });
    this.add({ id: 'trim', label: T('Elevator trim wheel'), kind: 'wheel', p: add(wAt, mul(Pp.n, 0.06)), r: 0.04, stops: 0, get: () => this.trimPos, set: () => undefined, step: (d) => this.trimBy(d * 0.04), text: () => this.trimText() });
    this.follow(wheel, (nd) => { nd.rotation.x = -this.trimPos * 7; });
    Pp.text(0.01, wy + 0.062, 'NOSE DN', 0.0019, { color: '#ececea' }); Pp.text(0.01, wy - 0.062, 'NOSE UP', 0.0019, { color: '#ececea' });
    Pp.rect(0.01, wy, 0.004, 0.09, { fill: '#050505' }); Pp.line([[0.004, wy + 0.006], [0.016, wy + 0.006]], '#ececea', 0.0006); Pp.text(0.03, wy + 0.006, 'T/O', 0.0017, { color: '#ececea' });
    const ind = this.part('TrimInd', Pp.at(0.01, wy, -0.002), (q) => q.to('ckWhite').box(0, -0.002, 0, 0.008, 0.004, 0.003));
    this.follow(ind, (nd) => { const p = Pp.at(0.01, wy + clamp(this.trimPos, -1, 1) * 0.04, -0.002); nd.position.set(p[0], p[1], p[2]); });
    Pp.text(0, wy + 0.075, 'ELEVATOR TRIM', 0.002, { color: '#ececea' });
    // Fuel shutoff valve
    this.push(Pp, 0.035, -0.17, 'fuelShut', T('Fuel shutoff valve'), 'ckRedKnob', 0.011, 0.05, this.sw('fuelShut'), 2, (v) => (v ? T('OFF (pulled)') : T('ON')), false, false, true);
    Pp.text(0.035, -0.148, 'FUEL SHUTOFF', 0.0017, { color: '#ececea' }); Pp.text(0.035, -0.19, 'PUSH ON', 0.0016, { color: '#ececea' });
    // Microphone on its hook (decoration)
    if (!this.two) {
    this.k.to('ckBlack').box(0.05, -0.02, Pp.at(0.05, 0.02)[2] - 0.03, 0.04, 0.07, 0.025);
    this.k.to('ckBlack').tube([[0.05, -0.02, Pp.at(0.05, 0.02)[2] - 0.03], [0.07, -0.18, 0.4], [0.04, -0.3, 0.38], [0.06, -0.42, 0.42]], 0.003, 6, false);
    }
    // Fuel selector on the floor, between the seats
    const Pf = this.panel('fuelSel', [0, -0.442, 0.3], [1, 0, 0], norm([0, 0.3, 1]), 0.17, 0.15, '#1d1f21', 1500);
    this.k.to('ckDark').box(0, -0.47, 0.3, 0.18, 0.03, 0.16);
    Pf.text(0, 0.066, 'FUEL SELECTOR', 0.0028, { weight: 700, color: '#ececea' });
    Pf.text(-0.058, 0.0, 'LEFT', 0.0024, { color: '#ececea' }); Pf.text(0.058, 0.0, 'RIGHT', 0.0024, { color: '#ececea' }); Pf.text(0, 0.044, 'BOTH', 0.0024, { color: '#ececea' });
    Pf.text(-0.058, -0.012, `${(this.def.spec.tank / 2 / 2.72).toFixed(1)} GAL`, 0.0017, { color: '#ececea' }); Pf.text(0.058, -0.012, `${(this.def.spec.tank / 2 / 2.72).toFixed(1)} GAL`, 0.0017, { color: '#ececea' });
    Pf.text(0, -0.058, 'TAKEOFF AND LANDING: BOTH', 0.0017, { color: '#ececea' });
    this.rotary(Pf, 0, 0, { id: 'fuelSel', label: T('Fuel selector valve'), angles: [-Math.PI / 2, 0, Math.PI / 2], size: 0.022, style: 'bar', ...this.sw('fuelSel'), text: (v) => ['LEFT', 'BOTH', 'RIGHT'][v] ?? '' });
  }
  private trimBy(d: number) {
    this.trimPos = clamp(this.trimPos + d, -1, 1);
    this.bus?.trim(-d * 0.06);
  }
  private trimText() {
    return this.trimPos > 0.05 ? T('nose down') : this.trimPos < -0.05 ? T('nose up') : T('neutral');
  }

  // ------------------------------------------------------------ yokes, pedals
  private yokesAndPedals(P: Panel) {
    const E = pilotEye(this.D);
    for (const o of [-1, 1]) {
      const x = o * Math.abs(E[0]), at = P.at(x, -0.12, 0), pilot = o < 0;
      this.k.to('ckChrome').drum(P.at(x, -0.12, 0), P.at(x, -0.12, -0.012), [[0, 0.022], [0.4, 0.02], [1, 0.016], [1, 0.012]], 18);
      const node = this.part('Yoke' + o, at, (q) => {
        q.to('ckChrome').drum([0, 0, 0.06], [0, 0, -0.2], [[0, 0.0105], [1, 0.0105]], 12);
        const Y = q.to('ckGrip');
        Y.drum([0, 0, -0.2], [0, 0, -0.238], [[0, 0.02], [0.3, 0.034], [0.85, 0.034], [1, 0.028], [1, 0]], 20);
        q.to('ckLogo').drum([0, 0, -0.2385], [0, 0, -0.239], [[0, 0.02], [1, 0.02]], 20);
        for (const h of [-1, 1]) Y.tube([[h * 0.02, -0.006, -0.222], [h * 0.07, -0.022, -0.226], [h * 0.113, -0.018, -0.23], [h * 0.136, 0.016, -0.232], [h * 0.142, 0.066, -0.23], [h * 0.132, 0.103, -0.225]], [0.013, 0.013, 0.014, 0.016, 0.017, 0.015], 10);
        if (pilot) {
          q.to('ckRed').drum([-0.142, 0.04, -0.243], [-0.142, 0.04, -0.25], [[0, 0.0055], [1, 0.005], [1, 0]], 10);
          q.to('ckBlack').box(-0.131, 0.113, -0.225, 0.009, 0.007, 0.014);
        }
        q.to('ckBlack').box(o * -0.119, 0.07, -0.243, 0.008, 0.014, 0.006);
      });
      this.yokes.push(node);
      this.follow(node, (nd, dt, t, c) => {
        void t;
        const e = Math.min(1, dt * 12), z = -c.pitch * 0.075, r = -c.roll * 0.85;
        nd.rotation.z += (r - nd.rotation.z) * e;
        const p = add(at, mul(P.n, 0)), want = p[2] + (-z);
        nd.position.z += (want - nd.position.z) * e;
      });
      // Push-to-talk on each yoke; autopilot disconnect and electric trim on the pilot's
      this.onYoke(node, [o * -0.119, 0.07, -0.247], { id: 'ptt' + (pilot ? 1 : 2), label: T('Push to talk (air traffic control)'), kind: 'push', act: () => this.bus?.press('radio') });
      if (pilot) {
        this.onYoke(node, [-0.142, 0.04, -0.25], { id: 'apDisc', label: T('Autopilot disconnect / trim interrupt'), kind: 'push', act: () => this.bus?.ap.disconnect() });
        let tv = 1;
        const c = this.add({ id: 'eltrim', label: T('Electric trim (hold up or down)'), kind: 'toggle', p: [0, 0, 0], r: 0.009, stops: 3, spring: 1, momentary: [0, 2], get: () => tv, set: (v) => { tv = v; this.trimHeld = v - 1; if (v !== 1 && this.tel?.ap.on) this.bus?.ap.disconnect(); }, text: (v) => (v === 2 ? T('nose up') : v === 0 ? T('nose down') : '') });
        this.carried.push({ c, node, p: [-0.131, 0.113, -0.225] });
      }
    }
    // Rudder pedals with toe brakes
    for (const o of [-1, 1]) for (const s of [-1, 1]) {
      const x = o * Math.abs(E[0]) + s * 0.09, at: V3 = [x, -0.12, 0.72];
      const node = this.part(`Ped${o}${s}`, at, (q) => {
        q.to('ckMetal').beam([0, 0, 0], [0, -0.2, -0.07], 0.016, 0.012);
        q.to('ckBlack').box(0, -0.3, -0.105, 0.085, 0.13, 0.016);
        q.to('ckRubber').box(0, -0.29, -0.115, 0.075, 0.11, 0.006);
      });
      this.follow(node, (nd, dt, t, c) => { const e = Math.min(1, dt * 10); nd.position.z += (at[2] - s * c.yaw * 0.045 - nd.position.z) * e; nd.rotation.x += (t.brake * 0.22 - nd.rotation.x) * e; });
    }
  }
  /** Control on a yoke: no instanced part, the pick point follows the yoke. */
  private onYoke(node: TransformNode, p: V3, o: { id: string; label: string; kind: 'push'; act(): void }) {
    let v = 0;
    const c = this.add({ id: o.id, label: o.label, kind: o.kind, p: [0, 0, 0], r: 0.008, stops: 2, get: () => v, set: (n) => { if (n && !v) o.act(); v = n; } });
    this.carried.push({ c, node, p });
  }

  // ------------------------------------------------------------ overhead console
  private overhead() {
    const Po = this.panel('overhead', [0, 0.698, 0.1], [1, 0, 0], [0, 0, -1], 0.16, 0.26, '#cfc5b2', 1500);
    this.sides(Po, 0, 0, 0.16, 0.26, -0.03, 'ckLining');
    // Dome light between the two rear-seat air outlets, its switch in front
    this.k.to('ckDomeLens').drum(Po.at(0, 0.04, 0), Po.at(0, 0.04, -0.006), [[0, 0.032], [0.7, 0.03], [1, 0.024], [1, 0]], 24);
    for (const s of [-1, 1]) { this.k.to('ckDark').drum(Po.at(s * 0.058, 0.04, 0), Po.at(s * 0.058, 0.04, -0.008), [[0, 0.013], [1, 0.012], [1, 0]], 14); this.k.to('ckMetal').drum(Po.at(s * 0.058, 0.04, -0.008), Po.at(s * 0.058, 0.04, -0.012), [[0, 0.006], [1, 0.005], [1, 0]], 10); }
    this.rocker(Po, 0, -0.06, 0.014, 0.024, { id: 'lt.cabin', label: T('Cabin dome light'), ...this.sw('lt.cabin'), text: (v) => (v ? 'ON' : 'OFF') });
    Po.text(0, -0.085, 'CABIN LT', 0.0026, { color: '#333', glow: false });
    Po.text(-0.03, -0.06, 'OFF', 0.0022, { color: '#333', glow: false }); Po.text(0.03, -0.06, 'ON', 0.0022, { color: '#333', glow: false });
  }

  // ------------------------------------------------------------ every frame
  private frame(dt: number, t: Telemetry) {
    const s = this.sys, dc = !!s && s.dcV > 18;
    this.g.tick(dt, t, s, this.bus);
    this.light.integ = dc ? s!.get('dim.panel') : 0;
    this.light.flood = dc ? s!.get('dim.glare') : 0;
    this.light.dome = dc && s!.get('lt.cabin') ? 1 : 0;
    this.light.ann = dc ? 0.7 + 0.5 * atmo.night * 0 + 0.3 : 0.15;
    if (this.flapCmd < 0) this.flapCmd = Math.round(t.flaps);
    if (this.gearCmd >= 0 && (Math.abs(t.gear - this.gearCmd) < 0.01 || (this.gearT += dt) > 20)) this.gearCmd = -1;
    // Electric trim held on the yoke
    if (this.trimHeld && dc) this.trimBy(-this.trimHeld * dt * 0.12);
    // Pick points of the controls carried by the yokes
    if (this.carried.length) {
      const inv = this.home.computeWorldMatrix(true).clone().invert();
      for (const q of this.carried) { const w = Vector3.TransformCoordinates(new Vector3(...q.p), q.node.computeWorldMatrix(true)), l = Vector3.TransformCoordinates(w, inv); q.c.p = [l.x, l.y, l.z]; }
    }
    void Matrix;
  }
}

/** Live navigation state (kept behind a function so that the module loads without the game state). */
import { live as liveState } from '@/game/state';
function live() {
  return liveState;
}
