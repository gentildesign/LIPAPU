import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { T } from '@/core/i18n';
import { clamp, clamp01, lerp } from '@/core/math';
import type { Telemetry } from '@/core/types';
import { add, mul, norm, type Kit, type V3 } from '@/engine/Geo';
import { live } from '@/game/state';
import { settings } from '@/settings/SettingsManager';
import type { VehicleDef } from '../../catalog';
import type { ModelBuilder } from '../../models/common';
import { pilotEye } from '../../models/deck';
import type { Dims } from '../../models/shapes';
import { drawClock, drawIesi, drawRms } from '../atr72/displays';
import type { Palette, Panel } from '../core/Cockpit';
import { AMBER, BLUE, GREEN, RED, WHITE } from '../core/controls';
import { DEG, drawNd, drawPfd, FT, KT, RAD } from '../liner/efis';
import type { LinerStyle } from '../liner/style';
import { CDU, cduKeys, Fms, type FmsCtx } from '../liner/fms';
import { Liner, type PbOpt } from '../liner/Liner';
import { drawGauge, drawWindow } from '../n800/displays';
import { drawEwd, drawSd, SD_PAGES, type SdPage } from './ecam';

/** Okapi and Bonobo: blue-grey panels. */
const STYLE: LinerStyle = { pal: { panel: '#56687a', dark: '#26303a', frame: '#8b98a5', trim: '#c4c1b8', seat: '#363b42', cloth: '#4d5a68', floor: '#383b40', knob: '#1a1c1e', label: '#f2f2ee', glow: [1, 0.95, 0.86] }, glare: '#2b333b', ovh: '#4d5f70', ped: '#3f4c58', unit: '#2c3640' };
const light = [1, 0.94, 0.82] as [number, number, number];
/** The long carbon-winged twin has large displays that touch; the business jet is dressed in black and tan leather. */
export const STICK_STYLES: Record<string, LinerStyle> = {
  x900: { pal: { panel: '#474f58', dark: '#1d2227', frame: '#8f979f', trim: '#c8c5bc', seat: '#2a2f36', cloth: '#5a6470', floor: '#33363b', knob: '#141618', label: '#f4f4f0', glow: light }, glare: '#22282e', ovh: '#4a535c', ped: '#434b54', unit: '#272d33', big: true },
  bizjet: { pal: { panel: '#2b2d30', dark: '#141517', frame: '#54575b', trim: '#cdbfa6', seat: '#6d5238', cloth: '#a07f58', floor: '#4a3d30', knob: '#0f1011', label: '#f4f1e8', glow: light }, glare: '#191b1d', ovh: '#2f3235', ped: '#26282b', unit: '#1d1f21' },
};
const LAB = '#f1f1ec';
/** Half distance between the seats. */
const XS = 0.53;
const RANGES = [10, 20, 40, 80, 160, 320];
const ND_MODES = ['LS', 'VOR', 'NAV', 'ARC', 'PLAN'];
const FLAPS = ['0', '1', '2', '3', 'FULL'];
/** Thrust lever angle of the detents: reverse, idle, climb (autothrust), flexible / max continuous, take-off / go-around. */
const TL = { REV: -0.12, IDLE: 0, CL: 0.8, MCT: 0.9, TOGA: 1 };
const TL_STEPS = [TL.REV, 0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, TL.CL, TL.MCT, TL.TOGA];
/** Lever travel 0..1 from the thrust lever angle, and back. */
const tq = (a: number) => (a - TL.REV) / (TL.TOGA - TL.REV), ta = (q: number) => TL.REV + q * (TL.TOGA - TL.REV);
/** Inertial references: off, navigation, attitude only; alignment time (shortened). */
const IR_MODES = ['OFF', 'NAV', 'ATT'];
const ALIGN_S = 60;

/**
 * Twin jets with side sticks, in the manner of their family: the Okapi N200 (single aisle) and the Bonobo W300 (twin
 * aisle) share one flight deck, as the real family does. Dark cockpit: lit push-buttons say only what is not normal.
 * Six displays (PFD, ND, engine and warning display, system display), flight control unit and EFIS panels on the
 * glareshield, side sticks, thrust levers with detents and the engine master switches, MCDUs, ECAM control panel and
 * radio panels on the pedestal, and the overhead panel of the systems.
 */
export class SideStickLiner extends Liner {
  private readonly EY: number;
  private readonly EZ: number;
  private readonly FL: number;
  private readonly wide: boolean;
  private readonly fms: Fms[];
  // Flight control unit: managed (pushed) or selected (pulled) targets, and the windows
  private spdMgd = true;
  private altMgd = true;
  private hdgMgd = true;
  private mach = false;
  private trkFpa = false;
  private fpa = 0;
  private altStepFt = 100;
  private fdMan = false;
  /** Last turn of the heading knob (a preset heading is kept 45 s, as the window shows it). */
  private hdgTurnT = -1e9;
  private spbT = 0;
  /** Thrust levers: angle while the autothrust works, reverse. */
  private tla = TL.CL;
  private rev = false;
  // Displays
  private readonly xfr = [false, false];
  private readonly ndMode = [3, 3];
  private readonly bright = [0.9, 0.9, 0.9, 0.9, 0.9, 0.9];
  private ecamPage: SdPage | null = null;
  private readonly cleared = new Set<string>();
  private isisHpa = 1013;
  private readonly chr: [number, number] = [-1, -1];
  private prio = -1;
  // Radios
  private readonly comSby = [121.5, 118.7];
  private readonly nav: [[number, number], [number, number]] = [[113.1, 110.3], [112.7, 108.9]];
  private readonly rmsSel = [0, 0];
  // Levers
  private flapCmd = -1;
  private flapT = 0;
  private gearCmd = -1;
  private gearT = 0;
  private spb = 1;
  private trimSpin = 0;
  /** Fire push-buttons released (fuel cut) and agents discharged: engine 1, engine 2, APU. */
  private readonly firePb = [0, 0, 0];
  private readonly agent = [0, 0, 0];
  private fireTest = false;
  /** Inertial references 1, 2, 3: mode and seconds left to align; first frame decides cold or aligned. */
  private readonly ir = [1, 1, 1];
  private readonly align = [0, 0, 0];
  private irInit = false;
  private wxOn = 0;

  constructor(b: ModelBuilder, D: Dims, home: TransformNode, def: VehicleDef, private readonly st: LinerStyle = STYLE) {
    super(b, D, home, def, st.pal);
    const eye = pilotEye(D);
    this.EY = eye[1]; this.EZ = eye[2]; this.FL = this.EY - 1.224;
    this.wide = def.id === 'wide' || def.id === 'x900';
    this.fms = [0, 1, 2].slice(0, this.wide ? 3 : 2).map(() => new Fms('airbus', def.spec.ceiling));
    this.efis[0].range = this.efis[1].range = 20;
    const { EY, EZ } = this;
    this.views.push(
      { id: 'pilot', label: 'Pilot seat', eye: [-XS, EY, EZ], yaw: 0, pitch: 0.14, fov: 1 },
      { id: 'copilot', label: 'Co-pilot seat', eye: [XS, EY, EZ], yaw: 0, pitch: 0.14, fov: 1 },
      { id: 'panel', label: 'Instrument panel', eye: [0, EY - 0.144, EZ + 0.06], yaw: 0, pitch: 0.24, fov: 1 },
      { id: 'pfd', label: 'Primary flight display', eye: [-0.66, EY - 0.314, EZ + 0.4], yaw: 0, pitch: 0.15, fov: 0.58 },
      { id: 'ecam', label: 'ECAM: engine and warning display, system display', eye: [0, EY - 0.4, EZ + 0.3], yaw: 0, pitch: 0.15, fov: 0.95 },
      { id: 'glare', label: 'Glareshield: flight control unit and EFIS panels', eye: [0, EY + 0.016, EZ + 0.1], yaw: 0, pitch: 0.24, fov: 0.95 },
      { id: 'pedestal', label: 'Pedestal: MCDU, ECAM control panel, thrust levers', eye: [-0.08, EY - 0.1, EZ + 0.05], yaw: 0, pitch: 1.15, fov: 1 },
      { id: 'aft', label: 'Aft pedestal: radios and weather radar', eye: [0, EY - 0.32, EZ - 0.22], yaw: 0, pitch: 1.4, fov: 1 },
      { id: 'overhead', label: 'Overhead panel', eye: [-0.05, EY - 0.084, EZ - 0.32], yaw: 0, pitch: -1.15, fov: 1.1 },
    );
    this.shell();
    for (const s of [-1, 1]) this.crewSeat(s * XS, EZ + 0.2, this.FL, -s);
    this.crewSeat(0.12, EZ - 0.57, this.FL, 0, 'ckLiningD');
    this.mainPanel();
    this.glareshield();
    this.overhead();
    this.pedestal();
    this.sticks();
    this.consoles();
    this.finish();
    this.lights([0, EY + 0.87, EZ - 0.57], [0, EY + 0.24, EZ + 0.43]);
    this.anim((dt, t) => this.frame(dt, t));
  }

  // ------------------------------------------------------------ shell
  private wallW: (y: number, z: number) => number = () => 1;
  private shell() {
    const D = this.D, inset = 0.05, { EY, EZ } = this, cap = this.wide ? 1.62 : 9;
    const W = (y: number, z: number) => { const a = D.at(z), h = a.h - inset, q = clamp(Math.abs(y - a.y) / h, 0, 1); return Math.min(cap, Math.max(0.12, (a.w - inset) * Math.pow(1 - Math.pow(q, a.e), 1 / a.e))); };
    const top = (z: number) => { const a = D.at(z); return Math.min(a.y + a.h - inset, EY + 1.04); };
    this.wallW = W;
    this.cab({
      floor: this.FL, back: EZ - 1.07, W, top,
      ws: { yb: EY - 0.1, zb0: EZ + 1.4, zbc: EZ + 1.08, yt: EY + 0.4, zt0: EZ + 0.93, ztc: EZ + 0.68, post: 0.035 },
      side: [{ z1: EZ + 0.2, ys: EY - 0.16, yt: EY + 0.37 }, { z0: EZ + 0.1, z1: EZ - 0.32, ys: EY - 0.12, yt: EY + 0.28 }],
      glare: { y: EY - 0.127, z: EZ + 0.665 },
    });
    const k = this.k;
    for (const s of [-1, 1]) {
      // Sliding window crank, sun visor folded against the roof
      const zc = EZ + 0.28, y0 = EY - 0.084, y1 = EY + 0.036;
      k.to('ckMetal').beam([s * (W(y0, zc) - 0.03), y0, zc], [s * (W(y1, zc) - 0.03), y1, zc], 0.016, 0.02);
      k.to('ckBlack').drum([s * (W(y1, zc) - 0.035), y1, zc], [s * (W(y1, zc) - 0.07), y1, zc], [[0, 0.025], [1, 0.025], [1, 0]], 14);
      k.to('ckLiningD').box(s * 0.36, EY + 0.446, EZ + 0.5, 0.34, 0.008, 0.14);
      // The glareshield top closes on the walls beside the corner posts
      const yl = EY - 0.127, zl = EZ + 0.665;
      k.to('ckGlare').triFlat([s * 1.0, yl, zl], [s * (W(yl, zl) - 0.005), yl, zl], [s * (W(EY - 0.104, EZ + 1.08) - 0.004), EY - 0.101, EZ + 1.074], [0, 1, 0]);
    }
  }

  // ------------------------------------------------------------ main instrument panel
  private mainPanel() {
    const { EY, EZ, FL } = this, lean = 0.15, v: V3 = [0, Math.cos(lean), Math.sin(lean)], o: V3 = [0, EY - 0.474, EZ + 0.74];
    const at = (x: number, y: number): V3 => add(o, add([x, 0, 0], mul(v, y)));
    const L = this.panel('mainL', at(-0.55, 0), [1, 0, 0], v, 0.62, 0.52, this.st.pal.panel, 2400);
    const C = this.panel('mainC', at(0, 0), [1, 0, 0], v, 0.48, 0.52, this.st.pal.panel, 2400);
    const R = this.panel('mainR', at(0.55, 0), [1, 0, 0], v, 0.62, 0.52, this.st.pal.panel, 2400);
    const k = this.k, W = this.wallW;
    // Outboard wings of the panel, turned towards the pilots, then a closure to the walls
    const phi = 0.45, ww = 0.3;
    for (const s of [-1, 1]) {
      const u: V3 = [Math.cos(phi), 0, -s * Math.sin(phi)], dv = v[0] * u[0] + v[1] * u[1] + v[2] * u[2], vw = norm([v[0] - dv * u[0], v[1] - dv * u[1], v[2] - dv * u[2]]);
      const out: V3 = [s * Math.cos(phi), 0, -Math.sin(phi)], c = add(at(s * 0.86, 0), mul(out, ww / 2));
      const Wg = this.panel(s < 0 ? 'wingL' : 'wingR', c, u, vw, ww, 0.52, this.st.pal.panel, 2200);
      for (const [sx, sy] of [[-0.14, 0.25], [0.14, 0.25], [-0.14, -0.25], [0.14, -0.25]]) Wg.screw(sx, sy, 0.0026);
      this.sidePanel(Wg, s < 0 ? 0 : 1, LAB);
      Wg.text(0, -0.242, s < 0 ? 'CAPT' : 'F/O', 0.003, { color: '#d4d6d2', weight: 700, glow: false });
      k.to('ckDark').beam(at(s * 0.86, -0.26), at(s * 0.86, 0.26), 0.012, 0.006);
      const A = Wg.at(s * ww / 2, 0.26), B = Wg.at(s * ww / 2, -0.26);
      k.to('ckDark').quad(A, B, [s * (W(B[1], B[2] - 0.06) - 0.004), B[1], B[2] - 0.06], [s * (W(A[1], A[2] - 0.06) - 0.004), A[1], A[2] - 0.06], [-s, 0, -1]);
    }
    const knee: V3[][] = [];
    for (let i = 0; i <= 10; i++) { const u = -1 + i / 5; knee.push([at(u * 0.86, -0.26), [u * (W(EY - 1.034, EZ + 0.84) - 0.005), EY - 1.034, EZ + 0.84], [u * (W(FL + 0.01, EZ + 0.88) - 0.005), FL + 0.01, EZ + 0.88]]); }
    k.to('ckDark').loft(knee, { closed: false });
    const big = !!this.st.big, ds = big ? 0.204 : 0.188;
    // Six display units: PFD and ND of each pilot, engine and warning display, system display
    const du = (id: string, P: Panel, x: number, y: number, i: number, draw: (c: CanvasRenderingContext2D, t: Telemetry) => void, on: () => boolean) =>
      this.screen(id, P, x, y, ds, ds, 640, 640, draw, { hz: 12, bezel: big ? 0.007 : 0.014, depth: -0.004, on, bright: () => 0.2 + this.bright[i] * 0.85 });
    const pw = (n: 'pfd' | 'mfd' | 'ess') => () => !!this.sys?.powered(n);
    du('du1', L, -0.11, 0.11, 0, (c, t) => (this.xfr[0] ? this.ndDraw(c, t, 0) : this.pfdDraw(c, t, 0)), pw('pfd'));
    du('du2', L, 0.11, 0.11, 1, (c, t) => (this.xfr[0] ? this.pfdDraw(c, t, 0) : this.ndDraw(c, t, 0)), pw('mfd'));
    du('du3', C, 0, 0.13, 2, (c, t) => drawEwd(c, 640, 640, t, this.sys, this.shownAlerts()), pw('ess'));
    du('du4', C, 0, -0.115, 3, (c, t) => drawSd(c, 640, 640, this.sdPage(t), t, this.sys), pw('mfd'));
    du('du5', R, -0.11, 0.11, 4, (c, t) => (this.xfr[1] ? this.pfdDraw(c, t, 1) : this.ndDraw(c, t, 1)), pw('mfd'));
    du('du6', R, 0.11, 0.11, 5, (c, t) => (this.xfr[1] ? this.ndDraw(c, t, 1) : this.pfdDraw(c, t, 1)), pw('mfd'));
    for (const s of [-1, 1]) {
      const P = s < 0 ? L : R, i = s < 0 ? 0 : 1, X = (x: number) => s * x, side = i ? T('F/O') : T('Captain'), lab = (n: string) => `${side} — ${T(n)}`;
      // Brightness knobs beside the displays, outboard of the PFD and inboard of the ND
      (i ? [[-0.11, 4, 'ND'], [0.11, 5, 'PFD']] as const : [[-0.11, 0, 'PFD'], [0.11, 1, 'ND']] as const).forEach(([x, idx, name]) => {
        const kx = x + Math.sign(x) * 0.125;
        this.knob(P, kx, 0.17, { id: `du${idx + 1}.brt`, label: T('Display {0} brightness', idx + 1), size: 0.0055, get: () => this.bright[idx] ?? 0.9, set: (q) => { this.bright[idx] = q; } });
        P.text(kx, 0.185, name, 0.0015, { color: LAB });
      });
      // Displays transfer, terrain on the map, loudspeaker, panel lighting
      P.text(X(0.15), -0.03, 'PFD/ND XFR', 0.0017, { color: LAB });
      this.latch(P, X(0.15), -0.05, { id: `xfr${i + 1}`, label: lab('Displays transfer: map where the PFD is'), w: 0.02, h: 0.016, get: () => (this.xfr[i] ? 1 : 0), set: (q) => { this.xfr[i] = q > 0; }, top: () => null, bot: () => ({ t: '', col: WHITE, on: false }), text: (q) => (q ? 'XFR' : 'NORM') });
      P.text(X(0.21), -0.03, 'TERR ON ND', 0.0017, { color: LAB });
      this.latch(P, X(0.21), -0.05, { id: `terr${i + 1}`, label: lab('Terrain on the map'), w: 0.02, h: 0.016, get: () => (this.efis[i].terr ? 1 : 0), set: (q) => { this.efis[i].terr = q > 0; }, top: () => null, bot: () => ({ t: 'ON', col: BLUE, on: this.dc && this.efis[i].terr }), text: (q) => (q ? 'ON' : 'OFF') });
      P.text(X(0.265), -0.115, 'LOUD SPKR', 0.0017, { color: LAB });
      this.knob(P, X(0.265), -0.14, { id: 'spk' + (i + 1), label: T('Loudspeaker volume: radio voice'), size: 0.0075, get: () => settings.get().radioVolume, set: (q) => settings.set({ radioVolume: q }) });
      for (const [sx, sy] of [[-0.3, 0.25], [0.3, 0.25], [-0.3, -0.25], [0.3, -0.25]]) P.screw(sx, sy, 0.0026);
    }
    this.tray(L, 0.02, -0.19, 0.4, 0);
    this.tray(R, -0.02, -0.19, 0.4, 1);
    // Panel lighting on the captain's panel
    L.text(-0.2, -0.115, 'INTEG LT', 0.0017, { color: LAB });
    this.knob(L, -0.2, -0.14, { id: 'mp.integ', label: T('Panel lighting'), size: 0.0075, ...this.sw('dim.mainInteg') });
    L.text(-0.14, -0.115, 'FLOOD LT', 0.0017, { color: LAB });
    this.knob(L, -0.14, -0.14, { id: 'mp.flood', label: T('Flood lights'), size: 0.0075, ...this.sw('dim.mainFlood') });
    // Centre: standby instrument, brakes, autobrake, clock, gear
    C.text(-0.18, 0.232, 'STBY', 0.0019, { color: LAB });
    this.screen('isis', C, -0.18, 0.175, 0.08, 0.08, 340, 340, (c, t) => drawIesi(c, 340, 340, t, this.isisHpa), { hz: 12, bezel: 0.008, depth: -0.003, on: () => !!this.sys?.powered('stby') });
    this.encoder(C, -0.215, 0.118, { id: 'isis.baro', label: T('Standby altimeter setting (push: standard)'), size: 0.0055, step: (d) => { this.isisHpa = clamp(this.isisHpa + d, 945, 1050); }, press: () => { this.isisHpa = 1013; }, text: () => `${Math.round(this.isisHpa)} hPa` });
    C.text(-0.18, 0.075, 'BRAKES  ACCU', 0.0016, { color: LAB });
    this.screen('brkPress', C, -0.18, 0.035, 0.06, 0.06, 220, 220, (c, t) => drawGauge(c, 220, 220, 'PSI X 1000', 3, [0, 1, 2, 3], [{ v: (this.sys?.hyd[2] ?? 0) * 3 * 0.98, tag: 'A' }, { v: t.parkingBrake ? 2 : (this.sys?.autoBrake ?? 0) * 2.4, tag: 'B' }]), { hz: 4, bezel: 0.004, depth: -0.003, analog: true });
    C.text(-0.18, -0.03, 'AUTO BRK', 0.0018, { color: LAB });
    (['LO', 'MED', 'MAX'] as const).forEach((n, j) => {
      const x = -0.215 + j * 0.035, lvl = j + 1;
      this.latch(C, x, -0.055, { id: 'abrk.' + n.toLowerCase(), label: T('Autobrake {0}', n), w: 0.024, h: 0.018, get: () => (this.S('abrk') === lvl ? 1 : 0), set: () => { this.sys?.set('abrk', this.S('abrk') === lvl ? 0 : lvl); },
        top: () => ({ t: 'DECEL', col: GREEN, on: this.dc && this.S('abrk') === lvl && (this.sys?.autoBrake ?? 0) > 0 }), bot: () => ({ t: 'ON', col: BLUE, on: this.dc && this.S('abrk') === lvl }), text: (q) => (q ? 'ON' : 'OFF') });
      C.text(x, -0.072, n, 0.0016, { color: LAB });
    });
    C.text(0.18, 0.232, 'CLOCK', 0.0019, { color: LAB, weight: 700 });
    // The clock shows the time and the chronometer of the captain (glareshield CHRONO)
    this.screen('clk', C, 0.18, 0.2, 0.06, 0.03, 320, 160, (c) => drawClock(c, 320, 160, live.clock, this.chr[0] < 0 ? -1 : (live.clock - this.chr[0]) * 3600), { hz: 2, bezel: 0.006, depth: -0.003, on: () => this.dc });
    this.gear(C, 0.2, 0.05);
    for (const [sx, sy] of [[-0.22, 0.25], [0.22, 0.25], [-0.22, -0.25], [0.22, -0.25]]) C.screw(sx, sy, 0.0026);
  }
  private gear(P: Panel, x: number, y: number) {
    // Landing gear indicator: three triangles, green when down and locked, red while in transit
    P.text(x - 0.02, y + 0.12, 'LDG GEAR', 0.0018, { color: LAB });
    const g = () => this.tel?.gear ?? 1;
    (['L', 'NOSE', 'R'] as const).forEach((s, j) => {
      const gx = x - 0.045 + j * 0.025, gy = y + 0.098 - (j === 1 ? 0 : 0.012);
      this.annLight(P, gx, gy, 0.02, 0.008, ['\u25bc\u25bc\u25bc'], GREEN, () => g() > 0.98);
      this.annLight(P, gx, gy - 0.011, 0.02, 0.007, ['UNLK'], RED, () => { const q = g(); return q > 0.02 && q < 0.98; });
      void s;
    });
    P.rect(x, y - 0.03, 0.01, 0.1, { fill: '#0a0b0c' });
    P.text(x + 0.02, y + 0.012, 'UP', 0.0018, { color: LAB }); P.text(x + 0.02, y - 0.072, 'DOWN', 0.0016, { color: LAB });
    const pos = (v: number): V3 => P.at(x, y + 0.01 - v * 0.08, 0);
    const node = this.part('GearLever', pos(1), (q) => {
      q.to('ckMetal').beam([0, 0, 0], mul(P.n, 0.05), 0.006, 0.006);
      const c = mul(P.n, 0.056);
      q.to('ckWhite').drum(add(c, mul(P.u, -0.004)), add(c, mul(P.u, 0.004)), [[0, 0.016], [1, 0.016], [1, 0]], 18);
    });
    this.lever(node, { id: 'gear', label: T('Landing gear lever'), stops: 2, get: () => (this.gearCmd < 0 ? Math.round(this.tel?.gear ?? 1) : this.gearCmd), set: (v) => { if (v === 0 && this.tel?.onGround) { this.bus?.gear(false); return; } this.gearCmd = v; this.gearT = 0; this.bus?.gear(v === 1); }, text: (v) => (v ? T('down') : T('up')), handle: (v) => add(pos(v), mul(P.n, 0.056)), pose: (nd, v) => { const p = pos(v); nd.position.set(p[0], p[1], p[2]); }, r: 0.03, rate: 8 });
  }

  // ------------------------------------------------------------ displays
  private navValid(i: number) {
    const k = i === 0 ? 0 : 1, alt = 2;
    return (this.ir[k] === 1 && this.align[k] <= 0) || (this.ir[alt] === 1 && this.align[alt] <= 0);
  }
  private attValid(i: number) {
    const k = i === 0 ? 0 : 1;
    return this.navValid(i) || this.ir[k] === 2 || this.ir[2] === 2;
  }
  private pfdDraw(c: CanvasRenderingContext2D, t: Telemetry, i: number) {
    const e = this.efis[i];
    drawPfd(c, 640, 640, t, 'airbus', e, { spdMan: this.spdMgd, altMan: this.altMgd, hdgMan: this.hdgMgd && t.ap.lat === 'NAV', mach: this.mach }, { valid: this.attValid(i), fdOn: e.fd && (t.ap.on || this.fdMan), apOn: t.ap.on, at: t.ap.at });
  }
  private ndDraw(c: CanvasRenderingContext2D, t: Telemetry, i: number) {
    drawNd(c, 640, 640, t, 'airbus', this.efis[i], { flag: this.navValid(i) ? undefined : 'MAP NOT AVAIL' });
  }
  /** Page of the system display: chosen on the ECAM control panel, or automatic for the phase of flight. */
  private sdPage(t: Telemetry): SdPage {
    if (this.ecamPage) return this.ecamPage;
    const s = this.sys;
    if (s?.eng.some((e, i) => e.crank && !t.engines[i]?.running)) return 'ENG';
    if (s && s.apuN > 0.02 && s.apuN < 0.95 && this.S('apuMaster') > 0) return 'APU';
    if (!t.onGround && t.gear > 0.5) return 'WHEEL';
    return 'ENG';
  }
  /** Alerts of the engine and warning display, less those cleared with CLR. */
  private shownAlerts() {
    return (this.sys?.alerts ?? []).filter((a) => !this.cleared.has(a.id));
  }

  // ------------------------------------------------------------ glareshield
  private glareshield() {
    const { EY, EZ } = this, lean = 0.35, v: V3 = [0, Math.cos(lean), Math.sin(lean)], o: V3 = [0, EY - 0.169, EZ + 0.65], n: V3 = [0, Math.sin(lean), -Math.cos(lean)];
    const at = (x: number): V3 => add(o, [x, 0, 0]);
    const G1 = this.panel('gs1', at(-0.635), [1, 0, 0], v, 0.23, 0.09, this.st.glare, 2800);
    const E1 = this.panel('efis1', at(-0.42), [1, 0, 0], v, 0.2, 0.09, this.st.glare, 3000);
    const F = this.panel('fcu', at(0), [1, 0, 0], v, 0.64, 0.09, this.st.glare, 3000);
    const E2 = this.panel('efis2', at(0.42), [1, 0, 0], v, 0.2, 0.09, this.st.glare, 3000);
    const G2 = this.panel('gs2', at(0.635), [1, 0, 0], v, 0.23, 0.09, this.st.glare, 2800);
    const k = this.k, W = this.wallW;
    const b0 = add(o, mul(v, -0.045)), t0 = add(o, mul(v, 0.045)), mainTop: V3 = [0, EY - 0.474 + 0.26 * Math.cos(0.15), EZ + 0.74 + 0.26 * Math.sin(0.15)];
    for (const s of [-1, 1]) {
      const wb = W(b0[1], b0[2]) - 0.04, wt = W(t0[1], t0[2]) - 0.04;
      k.to('ckGlare').quad([s * 0.75, b0[1], b0[2]], [s * wb, b0[1], b0[2]], [s * wt, t0[1], t0[2]], [s * 0.75, t0[1], t0[2]], n);
    }
    const wu = W(b0[1], b0[2]) - 0.006, wm = W(mainTop[1], mainTop[2] + 0.01) - 0.006;
    k.to('ckGlare').quad([-wu, b0[1], b0[2]], [wu, b0[1], b0[2]], [wm, mainTop[1] + 0.002, mainTop[2] + 0.01], [-wm, mainTop[1] + 0.002, mainTop[2] + 0.01], [0, -1, 0]);
    this.outboard(G1, 0);
    this.outboard(G2, 1);
    this.efcp(E1, 0);
    this.efcp(E2, 1);
    this.fcu(F);
  }
  /** Outboard of the glareshield: master warning and caution, chronometer, side stick priority. */
  private outboard(P: Panel, i: number) {
    const s = i ? 1 : -1, X = (x: number) => s * x;
    this.masters(P, X(0.06), 0.012, i + 1);
    P.text(X(-0.02), 0.03, 'CHRONO', 0.0017, { color: LAB });
    this.button(P, X(-0.02), 0.008, 0.016, 0.012, { id: 'chr' + (i + 1), label: T('Chronometer (start, stop and reset)'), mat: 'ckBezel', act: () => { this.chr[i] = this.chr[i] < 0 ? live.clock : -1; } });
    P.text(X(-0.07), 0.03, 'SIDE STICK PRIORITY', 0.0014, { color: LAB });
    this.annLight(P, X(-0.085), 0.008, 0.02, 0.012, ['CAPT'], GREEN, () => this.prio === 0);
    this.annLight(P, X(-0.058), 0.008, 0.02, 0.012, ['F/O'], RED, () => this.prio === 1);
  }
  /** EFIS control panel: altimeter setting and its window, flight director and landing system, map. */
  private efcp(P: Panel, i: number) {
    const e = this.efis[i], side = i ? T('F/O') : T('Captain'), id = (n: string) => `efis${i + 1}.${n}`, lab = (n: string) => `${side} — ${T(n)}`;
    const txt = (x: number, y: number, s: string, sz = 0.0015) => P.text(x, y, s, sz, { color: LAB });
    // Altimeter setting: window, unit, knob (push: standard, pull: QNH)
    this.screen(id('baroWin'), P, -0.06, 0.03, 0.044, 0.012, 264, 72, (c) => drawWindow(c, 264, 72, e.std ? 'Std' : e.inHg ? (e.hpa * 0.02953).toFixed(2) : String(Math.round(e.hpa))), { hz: 6, bezel: 0.0016, depth: -0.002, on: () => this.dc });
    txt(-0.06, 0.042, 'QFE   QNH', 0.0012);
    this.rotary(P, -0.088, 0.004, { id: id('baroUnit'), label: lab('Altimeter unit (inches or hectopascals)'), angles: [-0.6, 0.6], labels: ['inHg', 'hPa'], labelSize: 0.0011, size: 0.0045, get: () => (e.inHg ? 0 : 1), set: (q) => { e.inHg = q === 0; } });
    this.encoder(P, -0.055, 0.0, { id: id('baro'), label: lab('Altimeter setting (left click: push, standard; right click: pull, QNH)'), size: 0.0085, step: (d) => { e.std = false; e.hpa = clamp(e.hpa + d, 945, 1050); }, press: (d) => { e.std = d > 0; }, text: () => (e.std ? 'STD' : `${Math.round(e.hpa)} hPa`) });
    txt(-0.055, -0.016, 'PULL      PUSH', 0.0011);
    // Flight director and landing system scales
    const pb = (x: number, n: string, key: 'fd' | 'ls', what: string) => {
      this.latch(P, x, -0.032, { id: id(key), label: lab(what), w: 0.017, h: 0.012, get: () => (e[key] ? 1 : 0), set: (q) => { e[key] = q > 0; }, top: () => null, bot: () => ({ t: '\u25ac', col: GREEN, on: this.dc && e[key] }), text: (q) => (q ? 'ON' : 'OFF') });
      txt(x, -0.0215, n, 0.0016);
    };
    pb(-0.08, 'FD', 'fd', 'Flight director');
    pb(-0.05, 'LS', 'ls', 'Landing system scales on the PFD');
    // Map overlays
    (['cstr', 'wpt', 'vor', 'ndb', 'arpt'] as const).forEach((key, j) => {
      const x = -0.004 + j * 0.022, name = ['CSTR', 'WPT', 'VOR.D', 'NDB', 'ARPT'][j] ?? '';
      this.latch(P, x, 0.03, { id: id(key), label: lab(['Constraints on the map', 'Waypoints on the map', 'Stations on the map', 'Radio beacons on the map', 'Airports on the map'][j] ?? ''), w: 0.017, h: 0.011, get: () => (e.show[key] ? 1 : 0),
        set: (q) => { for (const k2 of ['cstr', 'wpt', 'vor', 'ndb', 'arpt'] as const) e.show[k2] = false; e.show[key] = q > 0; }, top: () => null, bot: () => ({ t: '\u25ac', col: GREEN, on: this.dc && e.show[key] }), text: (q) => (q ? 'ON' : 'OFF') });
      txt(x, 0.04, name, 0.0011);
    });
    // Map mode and range
    this.rotary(P, 0.012, -0.012, { id: id('mode'), label: lab('Map mode (landing system, VOR, navigation, arc, plan)'), angles: [-1.2, -0.6, 0, 0.6, 1.2], labels: ND_MODES, labelSize: 0.0011, size: 0.0075, get: () => this.ndMode[i],
      set: (q) => { this.ndMode[i] = q; e.nd = q === 3 ? 'ARC' : q === 4 ? 'PLAN' : 'ROSE'; } });
    this.rotary(P, 0.066, -0.012, { id: id('range'), label: lab('Map range'), angles: RANGES.map((_, j) => -1.25 + j * 0.5), labels: RANGES.map(String), labelSize: 0.0011, size: 0.0075, get: () => Math.max(0, RANGES.indexOf(e.range)), set: (q) => { e.range = RANGES[q] ?? 20; } });
    // Bearing needles: ADF, off, VOR
    for (const n of [0, 1]) {
      const key = n ? 'nav2' : 'nav1', x = n ? 0.092 : -0.018;
      this.toggle(P, x, -0.036, { id: id(key), label: lab(n ? 'Bearing needle 2 (VOR / off / ADF)' : 'Bearing needle 1 (VOR / off / ADF)'), stops: 3, get: () => [1, 2, 0][e[key]] ?? 1, set: (q) => { e[key] = [2, 0, 1][q] ?? 0; }, text: (q) => ['ADF', 'OFF', 'VOR'][q] ?? '' });
      txt(x + 0.009, -0.036, String(n + 1), 0.0014);
    }
  }
  /** Flight control unit: speed, heading, altitude and vertical speed, each pushed (managed) or pulled (selected). */
  private fcu(P: Panel) {
    const t = () => this.tel, a = () => this.tel?.ap, lab = (n: string) => `${T('Flight control unit')} — ${T(n)}`;
    const txt = (x: number, y: number, s: string, sz = 0.0016) => P.text(x, y, s, sz, { color: LAB });
    const win = (id: string, x: number, w: number, text: () => string) => {
      const pw = Math.round(w * 6000);
      this.screen('fcu.win.' + id, P, x, 0.026, w, 0.013, pw, 78, (c) => drawWindow(c, pw, 78, text()), { hz: 6, bezel: 0.0016, depth: -0.002, on: () => this.dc });
    };
    const key = (x: number, y: number, name: string, what: string, act: () => void, on: () => boolean, w = 0.026) => {
      const h = 0.014;
      this.cap(P, x, y, w, h, 0.004, 'ckBezel');
      P.rect(x, y, w, h, { fill: '#3a434c' });
      P.text(x, y - 0.0018, name, name.length > 5 ? 0.0015 : 0.0019, { color: LAB, weight: 700 });
      this.annunciator(P, x, y + 0.0045, w * 0.6, 0.0018, () => (this.dc && on() ? '1' : '0'), (c, W2, H2, test) => { c.fillStyle = (this.dc && on()) || test ? '#4dff6a' : '#1d261f'; c.fillRect(0, 0, W2, H2); }, 5000);
      this.keypad(P, x, y, w, h, `fcu.${name.toLowerCase().replace(/[\s/.-]/g, '')}`, lab(what), [{ x, y, w, h, label: name, press: act }]);
    };
    const pad3 = (n: number) => String(Math.round(n)).padStart(3, '0');
    const dot = (b: boolean) => (b ? ' \u2022' : '');
    // Speed
    key(-0.285, 0.0, 'SPD MACH', 'Speed in knots or Mach', () => { this.mach = !this.mach; }, () => false, 0.03);
    txt(-0.23, 0.042, 'SPD    MACH', 0.0013);
    win('spd', -0.23, 0.036, () => (this.spdMgd ? '---' + dot(true) : this.mach ? (t()?.mach ?? 0.78).toFixed(2).slice(1) : pad3((a()?.spd ?? 0) * KT)));
    this.encoder(P, -0.23, -0.012, { id: 'fcu.spd', label: lab('Speed knob (turn: set; left click: push, managed; right click: pull, selected)'), size: 0.0085, step: (d) => { if (this.spdMgd) this.selSpd(); this.spdStep(d); }, press: (d) => { if (d > 0) this.mgd('spd'); else this.selSpd(); }, text: () => (this.spdMgd ? T('managed') : `${Math.round((a()?.spd ?? 0) * KT)} kt`) });
    key(-0.185, -0.028, 'LOC', 'Localizer (arms the approach)', () => this.bus?.ap.approach(), () => !!a()?.appr);
    // Heading or track
    txt(-0.14, 0.042, 'HDG     TRK', 0.0013);
    win('hdg', -0.14, 0.036, () => (this.hdgMgd && a()?.lat === 'NAV' ? '---' + dot(true) : pad3(((((a()?.hdg ?? 0) * DEG) % 360) + 360) % 360 || 360)));
    this.encoder(P, -0.14, -0.012, { id: 'fcu.hdg', label: lab('Heading knob (turn: set; left click: push, flight plan; right click: pull, selected heading)'), size: 0.0085, step: (d) => this.hdgKnob(d), press: (d) => this.hdgPush(d > 0), text: () => `${String(Math.round(((((a()?.hdg ?? 0) * DEG) % 360) + 360) % 360) || 360).padStart(3, '0')}°` });
    key(-0.075, 0.0, 'HDG V/S', 'Heading and vertical speed, or track and flight path angle', () => { this.trkFpa = !this.trkFpa; this.fpa = Math.round(this.vsToFpa() * 10) / 10; }, () => false, 0.034);
    txt(-0.075, 0.02, 'TRK FPA', 0.0014);
    // Autopilots and autothrust
    key(-0.022, 0.016, 'AP1', 'Autopilot 1 (press again: disengage)', () => this.apKey(), () => !!a()?.on);
    key(0.022, 0.016, 'AP2', 'Autopilot 2 (press again: disengage)', () => this.apKey(), () => !!a()?.on);
    key(0, -0.018, 'A/THR', 'Autothrust', () => this.athrKey(), () => !!a()?.at, 0.034);
    // Altitude
    txt(0.085, 0.042, 'ALT', 0.0013);
    win('alt', 0.085, 0.044, () => String(Math.round(((a()?.alt ?? 0) * FT) / 100) * 100).padStart(5, '0') + dot(this.altMgd));
    this.encoder(P, 0.085, -0.012, { id: 'fcu.alt', label: lab('Altitude knob (turn: set; left click: push, managed climb or descent; right click: pull, open climb or descent)'), size: 0.0085, step: (d) => this.altStep(d, this.altStepFt), press: (d) => this.altPush(d > 0), text: () => `${Math.round(((a()?.alt ?? 0) * FT) / 100) * 100} ft` });
    this.rotary(P, 0.122, -0.012, { id: 'fcu.altStep', label: lab('Altitude knob steps (100 or 1000 ft)'), angles: [-0.6, 0.6], labels: ['100', '1000'], labelSize: 0.0011, size: 0.0045, get: () => (this.altStepFt === 1000 ? 1 : 0), set: (q) => { this.altStepFt = q ? 1000 : 100; } });
    key(0.155, -0.028, 'EXPED', 'Expedite: climb or descend at once (open mode)', () => this.altPush(false), () => false, 0.028);
    // Vertical speed or flight path angle
    txt(0.215, 0.042, 'V/S     FPA', 0.0013);
    win('vs', 0.215, 0.04, () => {
      const q = a();
      if (!q?.on || q.vert !== 'VS') return '-----';
      if (this.trkFpa) return (this.fpa >= 0 ? '+' : '') + this.fpa.toFixed(1);
      const v = Math.round((q.vs * FT * 60) / 100);
      return (v >= 0 ? '+' : '-') + String(Math.abs(v)).padStart(2, '0') + 'oo';
    });
    this.encoder(P, 0.215, -0.012, { id: 'fcu.vs', label: lab('Vertical speed knob (turn: set; left click: push, level off; right click: pull, vertical speed)'), size: 0.0085,
      step: (d) => this.vsKnob(d), press: (d) => this.vsPush(d > 0), text: () => (this.trkFpa ? `${this.fpa.toFixed(1)}°` : `${Math.round(((a()?.vs ?? 0) * FT * 60) / 100) * 100} ft/min`) });
    key(0.275, -0.012, 'APPR', 'Approach (localizer and glide slope)', () => this.bus?.ap.approach(), () => !!a()?.appr && a()?.vert !== 'ALT');
    txt(0.275, 0.03, this.def.name.split(' ')[0].toUpperCase(), 0.0018);
  }
  // Flight control unit logic
  private gate(): boolean {
    if (!this.bus || !this.tel) return false;
    if (!this.sys?.powered('ap')) { this.bus.say('Flight control unit: no power', true); return false; }
    return true;
  }
  private mgd(k: 'spd' | 'alt') {
    if (!this.gate()) return;
    if (k === 'spd') this.spdMgd = true; else this.altMgd = true;
    this.bus?.ap.managed(k);
  }
  private selSpd() {
    const t = this.tel;
    if (!t || !this.gate()) return;
    this.spdMgd = false;
    this.bus?.ap.bug('spd', t.ap.spd > 1 ? t.ap.spd : t.ias);
  }
  private hdgFresh() {
    return performance.now() - this.hdgTurnT < 45000 || this.tel?.ap.lat === 'HDG';
  }
  private hdgKnob(d: number) {
    const t = this.tel;
    if (!t) return;
    if (!this.hdgFresh()) this.bugTo('hdg', () => t.heading);
    this.hdgTurnT = performance.now();
    this.hdgStep(d);
  }
  private hdgPush(push: boolean) {
    const bus = this.bus, t = this.tel;
    if (!bus || !t || !this.gate()) return;
    if (push) {
      if (!live.route) { bus.say('NAV: no flight plan', true); return; }
      this.hdgMgd = true;
      if (t.ap.on) bus.ap.lateral('NAV');
    } else {
      this.hdgMgd = false;
      if (!this.hdgFresh()) bus.ap.bug('hdg', t.heading);
      if (t.ap.on) bus.ap.lateral('HDG'); else this.fdMan = true;
    }
  }
  private altPush(push: boolean) {
    const bus = this.bus, t = this.tel;
    if (!bus || !t || !this.gate()) return;
    if (push) {
      if (!live.route) { bus.say('Managed climb and descent: no flight plan', true); return; }
      this.altMgd = true;
      bus.ap.managed('alt');
      if (t.ap.on) bus.ap.vertical('FLCH');
    } else {
      this.altMgd = false;
      bus.ap.bug('alt', t.ap.alt);
      if (t.ap.on) bus.ap.vertical('FLCH'); else this.fdMan = true;
    }
  }
  private vsToFpa() {
    const t = this.tel;
    if (!t) return 0;
    return (Math.atan2(t.ap.vs, Math.max(t.tas, 30)) * DEG);
  }
  private vsKnob(d: number) {
    const t = this.tel;
    if (!t) return;
    if (this.trkFpa) {
      this.fpa = clamp(Math.round((this.fpa + d * 0.1) * 10) / 10, -9.9, 9.9);
      this.bugTo('vs', () => Math.tan(this.fpa * RAD) * Math.max(t.tas, 30));
    } else this.vsStep(d);
  }
  private vsPush(push: boolean) {
    const bus = this.bus, t = this.tel;
    if (!bus || !t || !this.gate()) return;
    this.altMgd = false;
    if (push) { this.fpa = 0; bus.ap.bug('vs', 0); }
    if (t.ap.on) bus.ap.vertical('VS'); else this.fdMan = true;
  }
  private apKey() {
    const bus = this.bus, t = this.tel;
    if (!bus || !t || !this.gate()) return;
    if (t.ap.on) { bus.ap.disconnect(); return; }
    if (!this.navValid(0) && !this.navValid(1)) { bus.say('Autopilot: inertial references not aligned', true); return; }
    const nav = this.hdgMgd && !!live.route;
    if (!nav && !this.hdgFresh()) bus.ap.bug('hdg', t.heading);
    bus.ap.toggle(nav ? 'NAV' : 'HDG');
    if (this.spdMgd) bus.ap.managed('spd');
    if (this.altMgd && live.route) bus.ap.managed('alt');
  }
  private athrKey() {
    const bus = this.bus, t = this.tel;
    if (!bus || !t || !this.gate()) return;
    if (t.ap.at) { bus.ap.autothrust(); return; }
    if (!t.ap.on) { bus.say('Autothrust: engage the autopilot first (simulation)', true); return; }
    this.tla = TL.CL;
    bus.ap.autothrust();
  }

  // ------------------------------------------------------------ overhead panel
  private overhead() {
    const { EY, EZ } = this, front: V3 = [0, EY + 0.586, EZ + 0.58], rear: V3 = [0, EY + 0.916, EZ - 0.52], v = norm([0, rear[1] - front[1], rear[2] - front[2]]), len = Math.hypot(rear[1] - front[1], rear[2] - front[2]);
    const F = this.panel('ovhF', add(front, mul(v, len / 4)), [1, 0, 0], v, 0.72, len / 2, this.st.ovh, 2400);
    const R = this.panel('ovhR', add(front, mul(v, (3 * len) / 4)), [1, 0, 0], v, 0.72, len / 2, this.st.ovh, 2400);
    F.zoom = R.zoom = 1.32;
    this.sidesOf(F, 0.3, 'ckLiningD'); this.sidesOf(R, 0.3, 'ckLiningD');
    const h = len / 4;
    const sec = (P: Panel, x: number, y: number, s: string, w = 0.2) => { P.text(x, y, s, 0.0024, { color: LAB, weight: 700 }); P.line([[x - w / 2, y - 0.007], [x + w / 2, y - 0.007]], LAB, 0.0005); };
    const lbl = (P: Panel, x: number, y: number, s: string, sz = 0.0017) => P.text(x, y, s, sz, { color: LAB });
    const pbs = (P: Panel, y: number, list: [number, string, string, string, PbOpt?][]) => list.forEach(([x, id, name, what, o]) => { lbl(P, x, y + 0.0215, name); this.pbSw(P, x, y, id, what, { w: 0.021, h: 0.018, ...(o ?? {}) }); });
    const run = (i: number) => !!this.tel?.engines[i]?.running;
    const lo = (i: number) => (this.sys?.hyd[i] ?? 1) < 0.5;
    // --- aft half: inertial references, fire, hydraulics, fuel, electrics
    sec(R, -0.215, h - 0.03, 'ADIRS', 0.24);
    [0, 2, 1].forEach((k, j) => {
      const x = -0.29 + j * 0.075;
      lbl(R, x, h - 0.05, `IR ${k + 1}`);
      this.rotary(R, x, h - 0.08, { id: `ovh.ir${k + 1}`, label: T('Inertial reference {0} (off, navigation, attitude)', k + 1), angles: [-0.7, 0, 0.7], labels: IR_MODES, labelSize: 0.0013, size: 0.0085, get: () => this.ir[k] ?? 0,
        set: (q) => { const was = this.ir[k]; this.ir[k] = q; if (q === 1 && was !== 1) this.align[k] = ALIGN_S; if (q === 0) this.align[k] = 0; } });
      this.annLight(R, x, h - 0.108, 0.024, 0.009, ['ALIGN'], WHITE, () => this.ir[k] === 1 && (this.align[k] ?? 0) > 0 && Math.floor(performance.now() / 600) % 2 === 0);
    });
    sec(R, 0.17, h - 0.03, 'FIRE', 0.3);
    ([[0.07, 0, 'ENG 1'], [0.17, 2, 'APU'], [0.27, 1, 'ENG 2']] as const).forEach(([x, i, name]) => this.firePbs(R, x, h - 0.075, i, name));
    this.button(R, 0.17, h - 0.125, 0.016, 0.011, { id: 'ovh.fireTest', label: T('Fire detection test (hold)'), mat: 'ckBezel', act: () => { this.fireTest = true; }, release: () => { this.fireTest = false; } });
    lbl(R, 0.17, h - 0.112, 'TEST', 0.0014);
    sec(R, 0, 0.065, 'HYD', 0.5);
    pbs(R, 0.03, [
      [-0.18, 'hydG', 'ENG 1 PUMP', T('Green hydraulic engine pump'), { top: 'FAULT', topOn: () => lo(0) && this.S('hydG') > 0 && run(0) }],
      [-0.06, 'hydB', 'ELEC PUMP', T('Blue hydraulic electric pump'), { top: 'FAULT', topOn: () => lo(1) && this.S('hydB') > 0 && run(0) }],
      [0.06, 'ptu', 'PTU', T('Power transfer unit (green and yellow)'), { top: 'FAULT', topOn: () => false }],
      [0.18, 'hydY', 'ENG 2 PUMP', T('Yellow hydraulic engine pump'), { top: 'FAULT', topOn: () => lo(2) && this.S('hydY') > 0 && run(1) }],
    ]);
    sec(R, 0, -0.04, 'FUEL', 0.6);
    const pumpLo = (id: string) => () => this.S(id) > 0 && !this.dc;
    pbs(R, -0.075, [
      [-0.27, 'pumpL1', 'L TK 1', T('Left tank pump 1'), { top: 'FAULT', topOn: pumpLo('pumpL1') }],
      [-0.215, 'pumpL2', 'L TK 2', T('Left tank pump 2'), { top: 'FAULT', topOn: pumpLo('pumpL2') }],
      [-0.12, 'pumpC1', 'CTR TK 1', T('Centre tank pump 1'), { top: 'FAULT', topOn: pumpLo('pumpC1') }],
      [-0.065, 'pumpC2', 'CTR TK 2', T('Centre tank pump 2'), { top: 'FAULT', topOn: pumpLo('pumpC2') }],
      [0.02, 'xfeed', 'X FEED', T('Fuel cross feed'), { top: 'OPEN', topCol: GREEN, topOn: () => this.S('xfeed') > 0, bot: 'ON', botCol: WHITE, botOn: (q) => q > 0 }],
      [0.215, 'pumpR1', 'R TK 1', T('Right tank pump 1'), { top: 'FAULT', topOn: pumpLo('pumpR1') }],
      [0.27, 'pumpR2', 'R TK 2', T('Right tank pump 2'), { top: 'FAULT', topOn: pumpLo('pumpR2') }],
    ]);
    sec(R, 0, -0.14, 'ELEC', 0.6);
    this.screen('batV', R, -0.23, -0.16, 0.07, 0.016, 420, 96, (c) => { c.fillStyle = '#050505'; c.fillRect(0, 0, 420, 96); c.fillStyle = '#ff9a2a'; c.font = 'bold 60px monospace'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(`${(this.sys?.batV ?? 0).toFixed(1)}V`, 210, 50); }, { hz: 2, bezel: 0.002, depth: -0.002, on: () => (this.sys?.batV ?? 0) > 5 });
    lbl(R, -0.23, -0.145, 'BAT', 0.0015);
    pbs(R, -0.2, [
      [-0.255, 'bat1', 'BAT 1', T('Battery 1'), { top: 'FAULT', topOn: () => (this.sys?.batV ?? 24) < 21 && this.S('bat1') > 0 }],
      [-0.205, 'bat2', 'BAT 2', T('Battery 2'), { top: 'FAULT', topOn: () => (this.sys?.batV ?? 24) < 21 && this.S('bat2') > 0 }],
      [-0.1, 'gen1', 'GEN 1', T('Engine generator 1'), { top: 'FAULT', topOn: () => this.S('gen1') > 0 && !run(0) }],
      [0.0, 'apuGen', 'APU GEN', T('APU generator'), { top: 'FAULT', topOn: () => this.S('apuGen') > 0 && !this.sys?.apuAvail && this.S('apuMaster') > 0 }],
      [0.1, 'gen2', 'GEN 2', T('Engine generator 2'), { top: 'FAULT', topOn: () => this.S('gen2') > 0 && !run(1) }],
      [0.24, 'extPwr', 'EXT PWR', T('External power'), { top: 'AVAIL', topCol: GREEN, topOn: () => !!this.tel?.onGround && this.S('extPwr') === 0, bot: 'ON', botCol: BLUE, botOn: (q) => q > 0 }],
    ]);
    // --- forward half: air conditioning, anti-icing, exterior lights, APU, signs, interior lights
    sec(F, -0.13, h - 0.03, 'AIR COND', 0.4);
    pbs(F, h - 0.07, [
      [-0.28, 'pack1', 'PACK 1', T('Air conditioning pack 1'), { top: 'FAULT', topOn: () => this.S('pack1') > 0 && !this.sys?.bleedAir }],
      [-0.215, 'bleed1', 'ENG 1 BLEED', T('Engine 1 bleed'), { top: 'FAULT', topOn: () => this.S('bleed1') > 0 && !run(0) && !this.tel?.onGround }],
      [-0.13, 'apuBleed', 'APU BLEED', T('APU bleed'), { top: 'FAULT', topOn: () => false, bot: 'ON', botCol: BLUE, botOn: (q) => q > 0 }],
      [-0.045, 'bleed2', 'ENG 2 BLEED', T('Engine 2 bleed'), { top: 'FAULT', topOn: () => this.S('bleed2') > 0 && !run(1) && !this.tel?.onGround }],
      [0.02, 'pack2', 'PACK 2', T('Air conditioning pack 2'), { top: 'FAULT', topOn: () => this.S('pack2') > 0 && !this.sys?.bleedAir }],
    ]);
    lbl(F, -0.13, h - 0.11, 'X BLEED');
    this.rotary(F, -0.13, h - 0.135, { id: 'ovh.xbleed', label: T('Bleed cross valve (shut, auto, open)'), angles: [-0.7, 0, 0.7], labels: ['SHUT', 'AUTO', 'OPEN'], labelSize: 0.0013, size: 0.009, ...this.sw('xbleed') });
    sec(F, 0.19, h - 0.03, 'ANTI ICE', 0.28);
    pbs(F, h - 0.07, [
      [0.1, 'wingAI', 'WING', T('Wing anti-ice'), { top: 'FAULT', topOn: () => false, bot: 'ON', botCol: BLUE, botOn: (q) => q > 0 }],
      [0.16, 'engAI1', 'ENG 1', T('Engine 1 anti-ice'), { top: 'FAULT', topOn: () => this.S('engAI1') > 0 && !run(0), bot: 'ON', botCol: BLUE, botOn: (q) => q > 0 }],
      [0.22, 'engAI2', 'ENG 2', T('Engine 2 anti-ice'), { top: 'FAULT', topOn: () => this.S('engAI2') > 0 && !run(1), bot: 'ON', botCol: BLUE, botOn: (q) => q > 0 }],
      [0.29, 'probeHeat', 'PROBE/WINDOW HEAT', T('Probe and window heating (on: also on the ground)'), { top: 'FAULT', topOn: () => false, bot: 'ON', botCol: BLUE, botOn: (q) => q > 0 }],
    ]);
    // Exterior lights: toggles, as on the real panel
    sec(F, -0.1, 0.04, 'EXT LT', 0.5);
    const tg = (x: number, y: number, id: string, name: string, what: string, pos: string[], map?: number[]) => {
      lbl(F, x, y + 0.026, name, 0.0016);
      const n = pos.length, m = map ?? pos.map((_, q) => q);
      this.toggle(F, x, y, { id: 'ovh.' + id, label: T(what), stops: n, get: () => Math.max(0, m.indexOf(this.S(id))), set: (q) => this.sys?.set(id, m[q] ?? 0), text: (q) => pos[q] ?? '' });
      lbl(F, x, y + 0.0145, pos[n - 1] ?? '', 0.0012); lbl(F, x, y - 0.0145, pos[0] ?? '', 0.0012);
      if (n === 3) lbl(F, x + 0.019, y, pos[1] ?? '', 0.0012);
    };
    const ey = 0.0;
    tg(-0.31, ey, 'lt.strobe', 'STROBE', 'Strobe lights (off, auto, on)', ['OFF', 'AUTO', 'ON']);
    tg(-0.255, ey, 'lt.beacon', 'BEACON', 'Anti-collision light (beacon)', ['OFF', 'ON']);
    tg(-0.2, ey, 'lt.wing', 'WING', 'Wing lights', ['OFF', 'ON']);
    tg(-0.145, ey, 'lt.navlogo', 'NAV & LOGO', 'Navigation and logo lights', ['OFF', 'ON']);
    tg(-0.085, ey, 'lt.turnoff', 'RWY TURN OFF', 'Runway turnoff lights', ['OFF', 'ON']);
    tg(-0.025, ey, 'lt.landL', 'LAND L', 'Left landing light (retract, off, on)', ['RETRACT', 'OFF', 'ON']);
    tg(0.035, ey, 'lt.landR', 'LAND R', 'Right landing light (retract, off, on)', ['RETRACT', 'OFF', 'ON']);
    tg(0.1, ey, 'lt.nose', 'NOSE', 'Nose lights (off, taxi, take-off)', ['OFF', 'TAXI', 'T.O.']);
    // APU
    sec(F, 0.24, 0.04, 'APU', 0.16);
    pbs(F, ey, [
      [0.205, 'apuMaster', 'MASTER SW', T('APU master switch'), { top: 'FAULT', topOn: () => false, bot: 'ON', botCol: BLUE, botOn: (q) => q > 0 }],
      [0.275, 'apuStart', 'START', T('APU start'), { top: 'AVAIL', topCol: GREEN, topOn: () => !!this.sys?.apuAvail, bot: 'ON', botCol: BLUE, botOn: (q) => q > 0 }],
    ]);
    // Signs and interior lights
    sec(F, -0.13, -0.075, 'SIGNS', 0.3);
    const sy = -0.115;
    tg(-0.25, sy, 'seatbelt', 'SEAT BELTS', 'Fasten belts signs', ['OFF', 'ON'], [0, 1]);
    tg(-0.18, sy, 'nosmoke', 'NO SMOKING', 'No smoking signs (off, auto, on)', ['OFF', 'AUTO', 'ON']);
    tg(-0.1, sy, 'emerExit', 'EMER EXIT LT', 'Emergency exit lights (off, armed, on)', ['OFF', 'ARM', 'ON']);
    sec(F, 0.15, -0.075, 'INT LT', 0.32);
    lbl(F, 0.03, sy + 0.026, 'OVHD INTEG LT', 0.0014);
    this.knob(F, 0.03, sy, { id: 'ovh.dim.ovhd', label: T('Overhead panel lighting'), size: 0.0075, ...this.sw('dim.ovhd') });
    tg(0.1, sy, 'lt.dome', 'DOME', 'Dome light (off, dim, bright)', ['OFF', 'DIM', 'BRT']);
    lbl(F, 0.17, sy + 0.026, 'ANN LT', 0.0016);
    this.toggle(F, 0.17, sy, { id: 'ovh.ann', label: T('Annunciator lights (test, bright, dim)'), stops: 3, get: () => [0, 1, 2][this.S('ann')] ?? 1, set: (q) => this.sys?.set('ann', q), text: (q) => ['DIM', 'BRT', 'TEST'][q] ?? '' });
    lbl(F, 0.17, sy + 0.0145, 'TEST', 0.0012); lbl(F, 0.189, sy, 'BRT', 0.0012); lbl(F, 0.17, sy - 0.0145, 'DIM', 0.0012);
    lbl(F, 0.25, sy + 0.026, 'PED FLOOD', 0.0014);
    this.knob(F, 0.25, sy, { id: 'ovh.dim.ped', label: T('Pedestal flood lights'), size: 0.0075, ...this.sw('dim.pedFlood') });
    for (const P of [F, R]) for (const [sx, sy2] of [[-0.35, h - 0.008], [0.35, h - 0.008], [-0.35, -h + 0.008], [0.35, -h + 0.008]]) P.screw(sx, sy2, 0.0026);
  }
  /** Fire push-button of an engine or of the APU (guarded; released, it shuts the fuel off) and its agent. */
  private firePbs(P: Panel, x: number, y: number, i: number, name: string) {
    const g = this.guard(P, x - 0.018, y + 0.016, 0.03, 0.03, { id: `ovh.fireGuard${i === 2 ? 'Apu' : i + 1}`, label: i === 2 ? T('APU fire push-button guard') : T('Engine {0} fire push-button guard', i + 1) });
    const fire = () => this.fireTest || (i < 2 && !!this.sys?.eng[i]?.fire);
    this.latch(P, x - 0.018, y, { id: `ovh.fire${i === 2 ? 'Apu' : i + 1}`, label: i === 2 ? T('APU fire push-button (released: fuel shut off)') : T('Engine {0} fire push-button (released: fuel shut off)', i + 1), w: 0.028, h: 0.022, guardedBy: g,
      get: () => this.firePb[i] ?? 0, set: (q) => { this.firePb[i] = q; if (q) { if (i === 2) { this.sys?.set('apuMaster', 0); this.sys?.set('apuStart', 0); } else this.sys?.set('master' + (i + 1), 0); } },
      top: () => ({ t: name, col: WHITE, on: false }), bot: () => ({ t: 'FIRE', col: RED, on: fire() }), text: (q) => (q ? T('out') : T('in')) });
    this.latch(P, x + 0.018, y, { id: `ovh.agent${i === 2 ? 'Apu' : i + 1}`, label: i === 2 ? T('APU fire agent (fire push-button released first)') : T('Engine {0} fire agent (fire push-button released first)', i + 1), w: 0.02, h: 0.018, momentary: true, get: () => 0,
      set: () => { if (!this.firePb[i]) { this.bus?.say('Agent: release the fire push-button first', true); return; } this.agent[i] = 1; const e = i < 2 ? this.sys?.eng[i] : null; if (e) e.fire = false; },
      top: () => ({ t: 'SQUIB', col: WHITE, on: this.dc && !!this.firePb[i] && !this.agent[i] }), bot: () => ({ t: 'DISCH', col: AMBER, on: this.dc && !!this.agent[i] }) });
    P.text(x + 0.018, y + 0.016, 'AGENT', 0.0013, { color: LAB });
  }

  // ------------------------------------------------------------ pedestal
  private pedestal() {
    const { EY, EZ, FL } = this, k = this.k;
    const pf: V3 = [0, EY - 0.74, EZ + 0.7], pq: V3 = [0, EY - 0.88, EZ + 0.36], pr: V3 = [0, EY - 0.9, EZ - 0.02], pa: V3 = [0, EY - 0.98, EZ - 0.55];
    const seg = (id: string, a: V3, b: V3, ppm: number) => { const v = norm([0, a[1] - b[1], a[2] - b[2]]), l = Math.hypot(a[1] - b[1], a[2] - b[2]); return { P: this.panel(id, mul(add(a, b), 0.5), [1, 0, 0], v, 0.42, l, this.st.ped, ppm), l }; };
    const Fp = seg('pedF', pf, pq, 2400), Qp = seg('quadrant', pq, pr, 2400), Ap = seg('pedAft', pr, pa, 2200);
    const D = k.to('ckDark');
    for (const s of [-1, 1]) {
      const x = s * 0.21;
      for (const [a, b] of [[pf, pq], [pq, pr], [pr, pa]] as [V3, V3][]) D.quad([x, a[1], a[2]], [x, b[1], b[2]], [x, FL, b[2]], [x, FL, a[2]], [s, 0, 0]);
    }
    D.quad([-0.21, pa[1], pa[2]], [0.21, pa[1], pa[2]], [0.21, FL, pa[2]], [-0.21, FL, pa[2]], [0, 0, -1]);
    // Front: two MCDUs and the ECAM control panel
    const F = Fp.P, top = Fp.l / 2;
    for (const i of [0, 1]) this.mcdu(F, i ? 0.103 : -0.103, top - 0.015 - CDU.h / 2, i);
    this.ecamCp(F, 0, top - 0.03 - CDU.h - 0.04);
    // Middle: thrust levers, engine masters, speed brake, flaps, trim wheels, parking brake
    this.quadrant(Qp.P, Qp.l);
    // Aft: radio panels, weather radar, third MCDU of the long-haul aircraft
    const A = Ap.P, at = Ap.l / 2;
    for (const i of [0, 1]) this.rmp(A, i ? 0.103 : -0.103, at - 0.06, i);
    this.wxPanel(A, 0, at - 0.16);
    if (this.wide) this.mcdu(A, 0, at - 0.2 - CDU.h / 2 - 0.02, 2);
    else A.text(0, at - 0.26, this.def.name.toUpperCase(), 0.0035, { color: '#d4d6d2', weight: 800, glow: false });
    for (const P of [F, Qp.P, A]) for (const sx of [-0.195, 0.195]) for (const sy of [-P.h / 2 + 0.01, P.h / 2 - 0.01]) P.screw(sx, sy, 0.0024);
  }
  /** ECAM control panel: system pages, clear, recall, emergency cancel, take-off configuration test, display brightness. */
  private ecamCp(Base: Panel, x: number, y: number) {
    const w = 0.4, h = 0.07;
    Base.holes.push([x, y, w, h]);
    const P = this.panel('ecamCp', Base.at(x, y, -0.005), Base.u, Base.v, w, h, this.st.glare, 3400);
    this.sidesOf(P, 0.005, 'ckBezel');
    const lab = (n: string) => `${T('ECAM control panel')} — ${T(n)}`;
    const key = (kx: number, ky: number, name: string, label: string, act: () => void, on: () => boolean, kw = 0.03) => {
      const kh = 0.014;
      this.cap(P, kx, ky, kw, kh, 0.004, 'ckBezel');
      P.rect(kx, ky, kw, kh, { fill: '#3a434c' });
      P.text(kx, ky - 0.0012, name, name.length > 5 ? 0.0014 : 0.0018, { color: LAB, weight: 700 });
      this.annunciator(P, kx, ky + 0.0046, kw * 0.6, 0.0017, () => (this.dc && on() ? '1' : '0'), (c, W2, H2, test) => { c.fillStyle = (this.dc && on()) || test ? '#f2f2ee' : '#262a2e'; c.fillRect(0, 0, W2, H2); }, 5000);
      // The key reads lit when its page or function is on, as its light shows
      const c = this.keypad(P, kx, ky, kw, kh, `ecam.${name.toLowerCase().replace(/[\s/.-]/g, '')}`, label, [{ x: kx, y: ky, w: kw, h: kh, label: name, press: act }]);
      c.get = () => (this.dc && on() ? 1 : 0);
    };
    const page = (p: SdPage) => () => { this.ecamPage = this.ecamPage === p ? null : p; };
    SD_PAGES.forEach((p, j) => key(-0.09 + (j % 4) * 0.036, j < 4 ? 0.014 : -0.008, p, `${T('ECAM control panel')} — ${T('System page {0} (press again: automatic)', p)}`, page(p), () => this.ecamPage === p));
    const hasClr = () => this.shownAlerts().some((q) => q.level >= 2);
    key(0.07, 0.014, 'CLR', lab('Clear the first caution or warning'), () => { const q = this.shownAlerts().find((r) => r.level >= 2); if (q) this.cleared.add(q.id); if (this.sys) this.sys.masterCaution = false; }, hasClr);
    key(0.07, -0.008, 'RCL', lab('Recall the cleared cautions'), () => this.cleared.clear(), () => false);
    key(0.11, 0.014, 'ALL', lab('All system pages, one after the other'), () => { const j = this.ecamPage ? SD_PAGES.indexOf(this.ecamPage) : -1; this.ecamPage = SD_PAGES[(j + 1) % SD_PAGES.length] ?? null; }, () => false);
    key(-0.135, -0.025, 'EMER CANC', lab('Emergency cancel: silence the master warning and caution'), () => { if (this.sys) { this.sys.masterWarning = false; this.sys.masterCaution = false; } }, () => false, 0.034);
    key(0.11, -0.008, 'T.O CONFIG', lab('Take-off configuration test'), () => this.toConfig(), () => false, 0.034);
    P.text(-0.165, 0.028, 'UPPER', 0.0013, { color: LAB }); P.text(-0.165, 0.003, 'LOWER', 0.0013, { color: LAB });
    this.knob(P, -0.165, 0.016, { id: 'ecam.brtUpper', label: lab('Engine and warning display brightness'), size: 0.005, get: () => this.bright[2] ?? 0.9, set: (q) => { this.bright[2] = q; } });
    this.knob(P, -0.165, -0.009, { id: 'ecam.brtLower', label: lab('System display brightness'), size: 0.005, get: () => this.bright[3] ?? 0.9, set: (q) => { this.bright[3] = q; } });
    P.text(0.165, 0.02, 'ECAM', 0.0024, { color: LAB, weight: 700 });
  }
  /** Take-off configuration test: flaps, speed brake, parking brake, pitch trim near neutral. */
  private toConfig() {
    const t = this.tel, bus = this.bus;
    if (!t || !bus) return;
    const n = Math.max(1, t.flapSteps), f = Math.round((t.flaps * 4) / n);
    const fail = f < 1 || f > 3 ? 'T.O CONFIG: flaps not in take-off position' : t.spoilers > 0.5 ? 'T.O CONFIG: speed brakes not retracted' : t.parkingBrake ? 'T.O CONFIG: parking brake on' : '';
    if (fail) { bus.say(fail, true); if (this.sys) this.sys.masterWarning = true; } else bus.say('T.O CONFIG NORMAL');
  }
  private quadrant(Q: Panel, ql: number) {
    const txt = (x: number, y: number, s: string, sz = 0.0017) => Q.text(x, y, s, sz, { color: LAB });
    const slot = (x: number, y0: number, y1: number) => Q.rect(x, (y0 + y1) / 2, 0.008, y1 - y0, { fill: '#050505' });
    const py = 0.07;
    // Thrust levers and their detents
    for (const x of [-0.04, 0.04]) slot(x, py - 0.11, py + 0.095);
    for (const [s, a] of [['TO GA', TL.TOGA], ['FLX MCT', TL.MCT], ['CL', TL.CL], ['A/THR', 0.45], ['IDLE', TL.IDLE], ['REV', TL.REV]] as const) txt(0.085, py + 0.19 * Math.sin(lerp(-0.6, 0.5, tq(a))), s, 0.0014);
    for (const i of [0, 1]) this.thrustLever(Q, i ? 0.04 : -0.04, py, i);
    // Engine master switches and the mode selector, aft of the thrust levers
    const my = -0.1;
    txt(0, my + 0.04, 'ENG', 0.002);
    for (const i of [0, 1]) {
      const x = i ? 0.045 : -0.045, run = () => !!this.tel?.engines[i]?.running;
      this.annLight(Q, x, my + 0.026, 0.024, 0.009, ['FIRE'], RED, () => this.fireTest || !!this.sys?.eng[i]?.fire);
      this.annLight(Q, x, my + 0.015, 0.024, 0.008, ['FAULT'], AMBER, () => this.S('master' + (i + 1)) > 0 && !!this.firePb[i] && !run());
      this.toggle(Q, x, my - 0.01, { id: 'master' + (i + 1), label: T('Engine {0} master switch (on: fuel and automatic start)', i + 1), stops: 2, big: true, get: () => this.S('master' + (i + 1)),
        set: (q) => { if (q && this.firePb[i]) { this.bus?.say('Engine fire push-button released: fuel shut off', true); return; } this.sys?.set('master' + (i + 1), q); }, text: (q) => (q ? 'ON' : 'OFF') });
      txt(x, my - 0.035, String(i + 1), 0.0022); txt(x + 0.017, my + 0.002, 'ON', 0.0012); txt(x + 0.017, my - 0.022, 'OFF', 0.0012);
    }
    this.rotary(Q, 0, my - 0.012, { id: 'engMode', label: T('Engine mode selector (crank, normal, ignition and start)'), angles: [-0.8, 0, 0.8], labels: ['CRANK', 'NORM', 'IGN START'], labelSize: 0.0012, size: 0.0095, ...this.sw('engMode') });
    txt(0, my - 0.04, 'MODE', 0.0014);
    // Speed brake: armed (pulled up), retracted, half, full
    slot(-0.14, py - 0.06, py + 0.06);
    txt(-0.14, py + 0.085, 'SPEED BRAKE', 0.0016);
    [['ARM', 0.058], ['RET', 0.04], ['1/2', 0.0], ['FULL', -0.05]].forEach(([s, y]) => txt(-0.175, py + (y as number), s as string, 0.0013));
    const sbGrip = (q: Kit, top: V3) => { q.to('ckGrey').box(top[0], top[1] - 0.006, top[2], 0.05, 0.014, 0.016); q.to('ckWhite').box(top[0], top[1] + 0.002, top[2], 0.044, 0.003, 0.01); };
    this.slotLever(Q, -0.14, py, { id: 'speedBrake', label: T('Speed brake lever (armed, retracted, half, full)'), stops: 4,
      get: () => (this.sys?.spoilerArm ? 0 : this.spb === 0 ? 1 : this.spb),
      set: (v) => { this.spb = v; if (this.sys) this.sys.spoilerArm = v === 0; this.bus?.speedBrake(v >= 2); },
      text: (v) => ['ARMED', 'RET', '1/2', 'FULL'][v] ?? '', len: 0.15, a0: 0.5, a1: -0.45, depth: 0.05, grip: sbGrip, r: 0.03, rate: 8 });
    // Flaps
    slot(0.15, py - 0.06, py + 0.06);
    txt(0.15, py + 0.085, 'FLAPS', 0.0018);
    FLAPS.forEach((s, j) => txt(0.185, py + 0.05 - j * 0.025, s, 0.0014));
    const flGrip = (q: Kit, top: V3) => { q.to('ckWhite').box(top[0], top[1] - 0.008, top[2], 0.044, 0.016, 0.014); };
    const nSteps = () => Math.max(1, this.tel?.flapSteps ?? this.def.spec.flapSteps);
    this.slotLever(Q, 0.15, py, { id: 'flaps', label: T('Flap lever'), stops: FLAPS.length,
      get: () => (this.flapCmd >= 0 ? this.flapCmd : Math.round(((this.tel?.flaps ?? 0) * (FLAPS.length - 1)) / nSteps())),
      set: (v) => { this.flapCmd = v; this.flapT = 0; this.bus?.flaps(Math.round((v * nSteps()) / (FLAPS.length - 1))); },
      text: (v) => FLAPS[v] ?? '', len: 0.15, a0: 0.5, a1: -0.5, depth: 0.05, grip: flGrip, r: 0.03, rate: 8 });
    // Parking brake handle
    txt(0.14, -0.06, 'PARK BRK', 0.0016);
    this.rotary(Q, 0.14, -0.09, { id: 'park', label: T('Parking brake'), angles: [0, 1.57], labels: ['OFF', 'ON'], labelSize: 0.0014, size: 0.012, mat: 'ckRed', get: () => (this.tel?.parkingBrake ? 1 : 0), set: (v) => this.bus?.parkingBrake(v > 0), text: (v) => (v ? T('set') : T('released')) });
    // Pitch trim wheels in the sides
    for (const s of [-1, 1]) {
      const c = Q.at(s * 0.222, -0.02, 0.05);
      const node = this.part('TrimWheel' + s, c, (q) => {
        q.to('ckBlack').drum([-0.011, 0, 0], [0.011, 0, 0], [[0, 0.085], [1, 0.085], [1, 0]], 36);
        for (let j = 0; j < 8; j++) { const r = (j / 8) * Math.PI * 2; q.to('ckWhite').beam([-0.0115, Math.cos(r) * 0.07, Math.sin(r) * 0.07], [-0.0115, Math.cos(r) * 0.083, Math.sin(r) * 0.083], 0.004, 0.0015); q.to('ckWhite').beam([0.0115, Math.cos(r) * 0.07, Math.sin(r) * 0.07], [0.0115, Math.cos(r) * 0.083, Math.sin(r) * 0.083], 0.004, 0.0015); }
      });
      this.follow(node, (nd) => { nd.rotation.x = this.trimSpin; });
      this.add({ id: s < 0 ? 'trimWheel1' : 'trimWheel2', label: T('Pitch trim wheel (up: nose up)'), kind: 'wheel', p: Q.at(s * 0.222, -0.02, -0.035), r: 0.045, stops: 0, get: () => this.trimSpin, set: () => undefined,
        step: (d) => { this.bus?.trim(d * 0.004); this.trimSpin -= d * 0.7; if (this.tel?.ap.on) this.bus?.ap.disconnect(); }, text: () => T('nose up / nose down') });
    }
    txt(0, -ql / 2 + 0.015, 'PITCH TRIM', 0.0015);
  }
  /** Thrust lever with its detents and the instinctive autothrust disconnect push-button on the grip. */
  private thrustLever(Q: Panel, x: number, y: number, i: number) {
    const len = 0.19, a0 = -0.6, a1 = 0.5, piv = Q.at(x, y, 0.08), s = i ? 1 : -1;
    const dirAt = (q: number): V3 => { const a = lerp(a0, a1, q); return norm(add(mul(Q.n, Math.cos(a)), mul(Q.v, Math.sin(a)))); };
    const node = this.part('LvTl' + i, piv, (q) => {
      q.to('ckMetal').beam([0, -0.01, 0], [0, len, 0], 0.007, 0.011);
      q.to('ckBlack').box(s * 0.012, len, 0, 0.034, 0.03, 0.022);
      q.to('ckGrey').box(s * 0.012, len + 0.016, 0, 0.034, 0.004, 0.02);
      q.to('ckRed').drum([s * 0.029, len, 0], [s * 0.033, len, 0], [[0, 0.005], [1, 0.005], [1, 0]], 10);
    });
    this.lever(node, { id: 'tl' + (i + 1), label: T('Thrust lever {0} (both levers move together)', i + 1), stops: 0, get: () => tq(this.tlaNow()), set: (q) => this.tlSet(ta(q)), step: (d) => this.tlStep(d), text: (q) => this.tlText(ta(q)), r: 0.035, rate: 10,
      handle: (q) => add(piv, mul(dirAt(q), len)), pose: (nd, q) => { const d = dirAt(q); nd.rotation.set(Math.atan2(d[2], d[1]), 0, 0); } });
    this.onPart(node, [s * 0.034, len, 0], { id: 'athrDisc' + (i + 1), label: T('Autothrust instinctive disconnect'), act: () => { if (this.tel?.ap.at) this.bus?.ap.autothrust(); }, r: 0.008 });
  }
  /** Thrust lever angle now: the autothrust keeps the levers in their detent, else they follow the thrust. */
  private tlaNow() {
    const t = this.tel;
    if (!t) return TL.IDLE;
    if (this.rev && t.onGround) return TL.REV;
    return t.ap.at ? this.tla : t.throttle;
  }
  private tlSet(a: number) {
    const bus = this.bus, t = this.tel;
    if (!bus || !t) return;
    if (a < -0.03) {
      if (!t.onGround) { if (!this.rev) bus.say('Reverse thrust: only on the ground', true); return; }
      if (!this.rev) { this.rev = true; bus.speedBrake(true); }
      bus.throttle(0);
      return;
    }
    if (this.rev) { this.rev = false; bus.speedBrake(false); }
    a = clamp01(a);
    this.tla = a;
    // With the autothrust working, levers inside the climb range leave the thrust to it; idle or above climb take it back
    if (t.ap.at && a > 0.02 && a <= TL.CL + 0.01) return;
    bus.throttle(a);
  }
  private tlStep(d: number) {
    const cur = this.tlaNow();
    let j = TL_STEPS.findIndex((s) => s >= cur - 0.01);
    if (j < 0) j = TL_STEPS.length - 1;
    if (d > 0) j = TL_STEPS[j]! > cur + 0.01 ? j : j + 1; else j = TL_STEPS[j]! < cur + 0.01 && TL_STEPS[j]! > cur - 0.01 ? j - 1 : j - 1;
    this.tlSet(TL_STEPS[clamp(j, 0, TL_STEPS.length - 1)]!);
  }
  private tlText(a: number) {
    if (a < -0.03) return 'REV';
    if (a < 0.02) return 'IDLE';
    if (Math.abs(a - TL.CL) < 0.02) return 'CL';
    if (Math.abs(a - TL.MCT) < 0.02) return 'FLX MCT';
    if (a > TL.TOGA - 0.02) return 'TO GA';
    return `${Math.round(a * 100)} %`;
  }
  /** One MCDU: screen, line select keys, function keys and the keyboard, all working; lights. */
  private mcdu(Base: Panel, x: number, y: number, i: number) {
    Base.holes.push([x, y, CDU.w, CDU.h]);
    const M = this.panel('mcdu' + (i + 1), Base.at(x, y, -0.008), Base.u, Base.v, CDU.w, CDU.h, this.st.unit, 3400);
    this.sidesOf(M, 0.008, 'ckBezel');
    const f = this.fms[i]!, ctx = (): FmsCtx => ({ bus: this.bus, t: this.tel, efis: this.efis[Math.min(i, 1)]!, sys: this.sys });
    this.screen('mcdu' + (i + 1), M, 0, CDU.sy, CDU.sw, CDU.sh, 480, 384, (c) => f.draw(c, 480, 384, ctx()), { hz: 5, bezel: 0.004, depth: -0.003, on: () => this.dc, bright: () => f.bright });
    const keys = cduKeys('airbus').map((q) => {
      this.cap(M, q.x, q.y, q.w, q.h, 0.003, 'ckBezel');
      M.rect(q.x, q.y, q.w, q.h, { fill: '#46525e' });
      if (q.lsk) M.line([[q.x - q.w * 0.3, q.y], [q.x + q.w * 0.3, q.y]], LAB, 0.0008);
      else {
        const words = q.label.split(' '), sz = q.label.length <= 2 ? 0.0034 : words.length > 1 ? 0.0016 : q.label.length <= 4 ? 0.0021 : 0.0016;
        if (words.length > 1) words.forEach((w2, j) => M.text(q.x, q.y + (0.5 - j) * 0.0034, w2, sz, { color: LAB }));
        else M.text(q.x, q.y, q.label, sz, { color: LAB });
      }
      return { x: q.x, y: q.y, w: q.w, h: q.h, label: q.lsk ? `LSK ${q.k}` : q.label, press: () => { f.key(q.k, ctx()); this.bus?.sound('click'); } };
    });
    this.keypad(M, 0, 0, CDU.w, CDU.h, 'mcdu' + (i + 1), T('MCDU {0}', i + 1), keys);
    this.annLight(M, -0.058, -0.012, 0.012, 0.007, ['FAIL'], AMBER, () => false);
    this.annLight(M, 0.058, -0.012, 0.012, 0.007, ['MCDU', 'MENU'], WHITE, () => !!f.msg);
  }
  /** Radio management panel: VHF and VOR, active and standby, transfer. */
  private rmp(Base: Panel, x: number, y: number, i: number) {
    const w = 0.15, h = 0.09;
    Base.holes.push([x, y, w, h]);
    const R = this.panel('rmp' + (i + 1), Base.at(x, y, -0.006), Base.u, Base.v, w, h, this.st.unit, 3400);
    this.sidesOf(R, 0.006, 'ckBezel');
    const com = (): [number, number] => [i === 0 ? (this.bus?.com.tuned() ?? 118.1) : 121.5, this.comSby[i] ?? 118];
    this.screen('rmp' + (i + 1), R, -0.012, 0.018, 0.1, 0.036, 440, 158, (c) => drawRms(c, 440, 158, com(), this.nav[i]!, this.rmsSel[i] ?? 0), { hz: 4, bezel: 0.003, depth: -0.002, on: () => this.dc });
    R.text(-0.012, 0.042, `RMP ${i + 1}`, 0.0022, { color: LAB, weight: 700 });
    const tune = (d: number, mhz: boolean) => {
      if ((this.rmsSel[i] ?? 0) === 0) { const f = this.comSby[i] ?? 118, step = mhz ? 1 : 0.025; let g = f + d * step; if (g < 118) g = 136.975; if (g > 136.975) g = 118; this.comSby[i] = Math.round(g * 1000) / 1000; }
      else { const nv = this.nav[i]!, step = mhz ? 1 : 0.05; let g = nv[1] + d * step; if (g < 108) g = 117.95; if (g > 117.95) g = 108; nv[1] = Math.round(g * 100) / 100; }
    };
    this.dual(R, 0.055, -0.022, { outer: { id: `rmp${i + 1}.mhz`, label: T('Radio standby frequency (MHz)'), step: (d) => tune(d, true) }, inner: { id: `rmp${i + 1}.khz`, label: T('Radio standby frequency (kHz)'), step: (d) => tune(d, false) } });
    const keys = [
      { x: -0.058, y: -0.022, w: 0.018, h: 0.012, label: 'VHF', press: () => { this.rmsSel[i] = 0; } },
      { x: -0.036, y: -0.022, w: 0.018, h: 0.012, label: 'VOR', press: () => { this.rmsSel[i] = 1; } },
      { x: 0.012, y: -0.022, w: 0.022, h: 0.012, label: '\u21c6', press: () => this.swap(i) },
    ];
    for (const q of keys) { this.cap(R, q.x, q.y, q.w, q.h, 0.003, 'ckBezel'); R.rect(q.x, q.y, q.w, q.h, { fill: '#46525e' }); R.text(q.x, q.y, q.label, q.label.length > 1 ? 0.0019 : 0.0034, { color: LAB }); }
    this.keypad(R, -0.02, -0.022, 0.09, 0.014, `rmp${i + 1}.keys`, T('Radio management panel {0}', i + 1), keys);
    R.text(0.055, 0.002, 'MHz  kHz', 0.0016, { color: LAB });
  }
  /** Transfer: the standby frequency becomes active (VHF 1 is the radio of the game; RMP 2 tunes VHF 2, listening only). */
  private swap(i: number) {
    if ((this.rmsSel[i] ?? 0) === 1) { const nv = this.nav[i]!; [nv[0], nv[1]] = [nv[1], nv[0]]; const f = this.fms[i]; if (f) f.nav[0] = nv[0]; return; }
    if (i === 1) { this.bus?.say('VHF 2: listening watch only in this simulation', true); return; }
    const bus = this.bus;
    if (!bus) return;
    const act = bus.com.tuned(), sby = this.comSby[i] ?? 118;
    if (bus.com.tune(sby)) this.comSby[i] = act;
    else { this.comSby[i] = act; bus.say('No station on this frequency here', true); }
  }
  /** Weather radar: system on or off (the echoes on both maps). */
  private wxPanel(Base: Panel, x: number, y: number) {
    const w = 0.2, h = 0.05;
    Base.holes.push([x, y, w, h]);
    const P = this.panel('wxr', Base.at(x, y, -0.005), Base.u, Base.v, w, h, this.st.unit, 3000);
    this.sidesOf(P, 0.005, 'ckBezel');
    P.text(-0.07, 0.016, 'WX RADAR', 0.0019, { color: LAB, weight: 700 });
    this.rotary(P, -0.02, -0.004, { id: 'wxr.sys', label: T('Weather radar (off, system 1, system 2)'), angles: [-0.6, 0, 0.6], labels: ['1', 'OFF', '2'], labelSize: 0.0013, size: 0.0075, get: () => this.wxOn, set: (q) => { this.wxOn = q; for (const e of this.efis) e.wx = q !== 1; } });
    P.text(0.05, 0.0, 'SYS', 0.0016, { color: LAB });
    this.knob(P, 0.075, -0.004, { id: 'ped.flood', label: T('Pedestal flood lights'), size: 0.006, ...this.sw('dim.pedFlood') });
    P.text(0.075, 0.016, 'FLOOD', 0.0014, { color: LAB });
  }

  // ------------------------------------------------------------ side sticks, pedals, tillers, consoles
  private sticks() {
    const { EY, EZ, FL } = this;
    for (const s of [-1, 1]) {
      const i = s < 0 ? 0 : 1, x = s * 0.93;
      const node = this.sideStick([x, EY - 0.704, EZ + 0.28], s);
      this.onPart(node, [-s * 0.012, 0.17, 0.032], { id: 'apDisc' + (i + 1), label: T('Side stick: autopilot disconnect and take-over (hold)'), act: () => { this.prio = i; if (this.tel?.ap.on) this.bus?.ap.disconnect(); }, release: () => { this.prio = -1; } });
      this.onPart(node, [0, 0.12, 0.05], { id: 'ptt' + (i + 1), label: T('Push to talk (air traffic control)'), act: () => this.bus?.press('radio') });
      this.pedals(s * XS, EZ + 0.68, FL + 0.06);
      this.tiller(s * 0.95, EY - 0.72, EZ + 0.5);
    }
  }
  private consoles() {
    const k = this.k, { EY, EZ, FL } = this, yt = EY - 0.72;
    for (const s of [-1, 1]) {
      this.sideConsole(s, this.wallW, 0.82, yt, FL, [EZ - 0.72, EZ - 0.42, EZ - 0.12, EZ + 0.18, EZ + 0.48, EZ + 0.63], { front: EZ + 0.06 });
      // Plinth of the side stick
      k.to('ckBlack').box(s * 0.93, yt + 0.004, EZ + 0.28, 0.16, 0.016, 0.26);
    }
  }

  // ------------------------------------------------------------ every frame
  private frame(dt: number, t: Telemetry) {
    const dc = this.dc;
    // First frame: a cold aircraft has its inertial references off
    if (!this.irInit && this.sys) {
      this.irInit = true;
      if (this.sys.dcV < 1 || (this.S('bat1') === 0 && this.S('bat2') === 0)) for (let k = 0; k < 3; k++) this.ir[k] = 0;
    }
    for (let k = 0; k < 3; k++) if ((this.align[k] ?? 0) > 0 && dc) this.align[k] = (this.align[k] ?? 0) - dt;
    this.light.integ = dc ? (this.S('dim.mainInteg') + this.S('dim.ovhd')) / 2 : 0;
    this.light.flood = dc ? (this.S('dim.mainFlood') + this.S('dim.pedFlood')) / 2 : 0;
    this.light.dome = dc ? this.S('lt.dome') / 2 : 0;
    this.light.storm = 0;
    this.light.ann = dc ? (this.S('ann') === 0 ? 0.5 : 1) : 0.12;
    if (this.flapCmd >= 0 && (Math.round((t.flaps * (FLAPS.length - 1)) / Math.max(1, t.flapSteps)) === this.flapCmd || (this.flapT += dt) > 25)) { this.flapCmd = -1; this.flapT = 0; }
    if (this.gearCmd >= 0 && (Math.abs(t.gear - this.gearCmd) < 0.01 || (this.gearT += dt) > 20)) this.gearCmd = -1;
    if (!t.ap.on && !t.ap.at) this.fdMan = this.fdMan && (this.efis[0].fd || this.efis[1].fd);
    // The selected heading stays selected; the route is managed once the autopilot flies it
    if (t.ap.on && t.ap.lat === 'NAV') this.hdgMgd = true;
    if (t.ap.on && t.ap.lat === 'HDG') this.hdgMgd = false;
    // Fire push-buttons released keep the fuel off
    for (const i of [0, 1]) if (this.firePb[i] && this.S('master' + (i + 1))) this.sys?.set('master' + (i + 1), 0);
    if (this.firePb[2] && this.S('apuMaster')) this.sys?.set('apuMaster', 0);
    if (this.rev && !t.onGround) { this.rev = false; this.bus?.speedBrake(false); }
    // The speed brake lever keeps its position; ground spoilers, reverse or the keyboard move it after a while
    const out = t.spoilers > 0.5, cmd = this.spb >= 2;
    if (!this.sys?.spoilerArm && out !== cmd && !this.rev) { if ((this.spbT += dt) > 2.5) { this.spb = out ? 3 : 1; this.spbT = 0; } } else this.spbT = 0;
    // Cleared cautions come back once their cause has gone
    const ids = new Set((this.sys?.alerts ?? []).map((a) => a.id));
    for (const id of this.cleared) if (!ids.has(id)) this.cleared.delete(id);
    if (this.trimHeld && dc) this.trimSpin -= this.trimHeld * dt * 6;
    this.common(dt, t);
  }
}
