import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { T } from '@/core/i18n';
import { clamp, clamp01 } from '@/core/math';
import type { Telemetry } from '@/core/types';
import { add, mul, norm, type Kit, type V3 } from '@/engine/Geo';
import { live } from '@/game/state';
import { settings } from '@/settings/SettingsManager';
import type { VehicleDef } from '../../catalog';
import type { ModelBuilder } from '../../models/common';
import type { Dims } from '../../models/shapes';
import { drawClock, drawIesi } from '../atr72/displays';
import type { Palette, Panel } from '../core/Cockpit';
import { AMBER, BLUE, GREEN, RED } from '../core/controls';
import { DEG, drawNd, drawPfd, FT, KT, RAD } from '../liner/efis';
import { CDU, cduKeys, Fms, type FmsCtx } from '../liner/fms';
import { Liner } from '../liner/Liner';
import type { LinerStyle } from '../liner/style';
import { drawElecMeter, drawFlapGauge, drawGauge, drawLowerEng, drawUpperEng, drawVhf, drawWindow } from './displays';

/** Likasi N800: grey-blue panels. */
const STYLE: LinerStyle = { pal: { panel: '#5c646b', dark: '#25292d', frame: '#8a9096', trim: '#bdb8ad', seat: '#33373d', cloth: '#5a616a', floor: '#3a3c40', knob: '#1a1b1c', label: '#f2f2ee', glow: [1, 0.94, 0.82] }, glare: '#2b2f33', ovh: '#5a6168', ped: '#4a5157', unit: '#3d4349' };
const light = [1, 0.94, 0.82] as [number, number, number];
/** Same family of flight deck in other aircraft: warm brown of the large twin and of the freighter, dark slate with
 *  large displays in the composite twin, light grey in the regional jet. */
export const YOKE_STYLES: Record<string, LinerStyle> = {
  t300: { pal: { panel: '#7d7263', dark: '#2c2823', frame: '#a39a8a', trim: '#c9c0ae', seat: '#3d362e', cloth: '#6e6252', floor: '#443d35', knob: '#1b1917', label: '#f4f1e8', glow: light }, glare: '#3a352d', ovh: '#776c5d', ped: '#6a6052', unit: '#4d463b' },
  cargo: { pal: { panel: '#857a68', dark: '#2e2a24', frame: '#a8a08f', trim: '#bdb5a3', seat: '#44403a', cloth: '#5d5a52', floor: '#3b3833', knob: '#1b1917', label: '#f4f1e8', glow: light }, glare: '#37332c', ovh: '#7f7462', ped: '#6f6555', unit: '#504839' },
  d9: { pal: { panel: '#3d4247', dark: '#1a1c1f', frame: '#84898d', trim: '#aca79b', seat: '#25282c', cloth: '#494f56', floor: '#2d2f32', knob: '#121314', label: '#f2f2ee', glow: light }, glare: '#1f2225', ovh: '#41464b', ped: '#363b40', unit: '#2a2e32', big: true },
  regional: { pal: { panel: '#6a7178', dark: '#23272b', frame: '#a0a6ab', trim: '#cfccc4', seat: '#23303f', cloth: '#3e566e', floor: '#393c41', knob: '#17191b', label: '#f4f4f0', glow: light }, glare: '#262b30', ovh: '#666d74', ped: '#525a61', unit: '#3a4147' },
};
/** Floor, seat track (half distance between the seats), eye height and station. */
const FL = -0.64, XS = 0.53, EY = 0.584, EZ = 15.52;
const RANGES = [5, 10, 20, 40, 80, 160, 320, 640];
const LAB = '#f1f1ec';
/** Display units: outboard and inboard of each pilot, upper and lower centre. */
type DuKind = 'PFD' | 'ND' | 'ENG' | 'MFD' | 'OFF';
const MAIN_SEL = ['NORM', 'ENG PRI', 'PFD', 'MFD'];
const LOWER_SEL = ['ENG', 'NORM', 'ND'];
const FLAPS = ['UP', '1', '5', '15', '30', '40'];

/**
 * Likasi N800: twin jet with control wheels, in the manner of the 737 of the last generation: six square displays,
 * mode control panel and EFIS panels on the glareshield, the long overhead panel of the systems, thrust levers with
 * the speed brake and flap levers and the stabilizer trim wheels, two CDUs, radios and the fire switches on the pedestal.
 */
export class LikasiN800 extends Liner {
  private readonly fms: [Fms, Fms];
  private fdMan = false;
  private fdLat: 'ROL' | 'HDG' | 'NAV' = 'ROL';
  private fdVert: 'PIT' | 'ALT' | 'VS' | 'LVL' = 'PIT';
  private vnav = false;
  private apCh: 'A' | 'B' = 'A';
  private apBar = 0;
  private atArm = 1;
  private mach = false;
  private readonly crs: [number, number] = [0, 0];
  private readonly mode: [number, number] = [2, 2];
  /** Main panel display selectors of each pilot, the lower display selector and who set it last. */
  private readonly dsel: [number, number] = [0, 0];
  private lsel = 1;
  private lside = 0;
  private mfdPage: 'ENG' | 'SYS' = 'ENG';
  private readonly bright = [0.9, 0.9, 0.9, 0.9, 0.9, 0.9];
  private isfdHpa = 1013;
  private readonly chr: [number, number] = [-1, -1];
  private comSby = 121.5;
  private readonly nav: [[number, number], [number, number]] = [[113.1, 110.3], [112.7, 108.9]];
  private flapCmd = -1;
  private flapT = 0;
  private gearCmd = -1;
  private gearT = 0;
  private spb = 0;
  private trimSpin = 0;
  /** Engine fire switches pulled (1, 2, APU): fuel shut off. */
  private readonly fire = [0, 0, 0];
  private readonly acked = new Set<string>();
  private recallUntil = 0;
  private readonly six: { n: string; cond: () => boolean }[] = [];

  constructor(b: ModelBuilder, D: Dims, home: TransformNode, def: VehicleDef, private readonly st: LinerStyle = STYLE) {
    super(b, D, home, def, st.pal);
    this.fms = [new Fms('boeing', def.spec.ceiling), new Fms('boeing', def.spec.ceiling)];
    this.efis[0].range = this.efis[1].range = 20;
    this.views.push(
      { id: 'pilot', label: 'Pilot seat', eye: [-XS, EY, EZ], yaw: 0, pitch: 0.14, fov: 1 },
      { id: 'copilot', label: 'Co-pilot seat', eye: [XS, EY, EZ], yaw: 0, pitch: 0.14, fov: 1 },
      { id: 'panel', label: 'Instrument panel', eye: [0, 0.44, 15.58], yaw: 0, pitch: 0.24, fov: 1 },
      { id: 'pfd', label: 'Primary flight display', eye: [-0.66, 0.27, 15.92], yaw: 0, pitch: 0.15, fov: 0.58 },
      { id: 'glare', label: 'Glareshield: mode control and EFIS panels', eye: [0, 0.6, 15.62], yaw: 0, pitch: 0.24, fov: 0.95 },
      { id: 'pedestal', label: 'Pedestal: thrust levers, CDU, radios', eye: [-0.08, 0.5, 15.42], yaw: 0, pitch: 1.0, fov: 1 },
      { id: 'aft', label: 'Aft pedestal: radios and fire switches', eye: [0, 0.3, 15.2], yaw: 0, pitch: 1.4, fov: 1 },
      { id: 'overhead', label: 'Overhead panel', eye: [-0.05, 0.5, 15.2], yaw: 0, pitch: -1.15, fov: 1.1 },
    );
    this.shell();
    for (const s of [-1, 1]) this.crewSeat(s * XS, EZ + 0.2, FL, -s);
    this.crewSeat(0.12, 14.95, FL, 0, 'ckLiningD');
    this.mainPanel();
    this.glareshield();
    this.overhead();
    this.pedestal();
    this.wheels();
    this.consoles();
    this.finish();
    this.lights([0, 1.45, 14.95], [0, 0.82, 15.95]);
    this.anim((dt, t) => this.frame(dt, t));
  }

  /** Name plate: the name of the aircraft as the game shows it. */
  private get name() { return this.def.name.toUpperCase(); }
  /** Engines of a side (0 left, 1 right): one, or the two of a wing. */
  private engs(i: number) { const n = this.def.spec.engines / 2; return Array.from({ length: n }, (_, j) => i * n + j); }
  private runs(i: number) { return this.engs(i).some((j) => !!this.tel?.engines[j]?.running); }
  /** What a side is called on the panels: '1', '2', or '1 · 2' and '3 · 4' with four engines. */
  private side(i: number) { return this.engs(i).map((j) => j + 1).join('·'); }

  // ------------------------------------------------------------ shell
  private wallW: (y: number, z: number) => number = () => 1;
  private shell() {
    const D = this.D, inset = 0.05;
    const W = (y: number, z: number) => { const a = D.at(z), h = a.h - inset, q = clamp(Math.abs(y - a.y) / h, 0, 1); return Math.max(0.12, (a.w - inset) * Math.pow(1 - Math.pow(q, a.e), 1 / a.e)); };
    const top = (z: number) => { const a = D.at(z); return Math.min(a.y + a.h - inset, 1.62); };
    this.wallW = W;
    this.cab({
      floor: FL, back: 14.45, W, top,
      ws: { yb: 0.48, zb0: 16.92, zbc: 16.6, yt: 0.98, zt0: 16.45, ztc: 16.2, post: 0.035 },
      side: [{ z1: 15.72, ys: 0.42, yt: 0.95 }, { z0: 15.62, z1: 15.2, ys: 0.46, yt: 0.86 }],
      glare: { y: 0.457, z: 16.185 },
    });
    const k = this.k;
    for (const s of [-1, 1]) {
      // Sliding window crank, sun visor folded against the roof
      k.to('ckMetal').beam([s * (W(0.5, 15.8) - 0.03), 0.5, 15.8], [s * (W(0.62, 15.8) - 0.03), 0.62, 15.8], 0.016, 0.02);
      k.to('ckBlack').drum([s * (W(0.62, 15.8) - 0.035), 0.62, 15.8], [s * (W(0.62, 15.8) - 0.07), 0.62, 15.8], [[0, 0.025], [1, 0.025], [1, 0]], 14);
      k.to('ckLiningD').box(s * 0.36, 1.03, 16.02, 0.34, 0.008, 0.14);
      // The glareshield top closes on the walls beside the corner posts
      const lip: V3 = [s * 1.0, 0.457, 16.185], wall: V3 = [s * (W(0.457, 16.185) - 0.005), 0.457, 16.185], post: V3 = [s * (W(0.48, 16.6) - 0.004), 0.483, 16.594];
      k.to('ckGlare').triFlat(lip, wall, post, [0, 1, 0]);
    }
  }

  // ------------------------------------------------------------ main instrument panel
  private mainPanel() {
    const lean = 0.15, v: V3 = [0, Math.cos(lean), Math.sin(lean)], o: V3 = [0, 0.11, 16.26];
    const at = (x: number, y: number): V3 => add(o, add([x, 0, 0], mul(v, y)));
    const L = this.panel('mainL', at(-0.55, 0), [1, 0, 0], v, 0.62, 0.52, this.st.pal.panel, 2400);
    const C = this.panel('mainC', at(0, 0), [1, 0, 0], v, 0.48, 0.52, this.st.pal.panel, 2400);
    const R = this.panel('mainR', at(0.55, 0), [1, 0, 0], v, 0.62, 0.52, this.st.pal.panel, 2400);
    const k = this.k, W = this.wallW;
    // Outboard wings of the panel, turned towards the pilots, then a short closure to the walls
    const phi = 0.45, ww = 0.3;
    for (const s of [-1, 1]) {
      const u: V3 = [Math.cos(phi), 0, -s * Math.sin(phi)], dv = v[1] * u[1] + v[2] * u[2] + v[0] * u[0], vw = norm([v[0] - dv * u[0], v[1] - dv * u[1], v[2] - dv * u[2]]);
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
    for (let i = 0; i <= 10; i++) { const u = -1 + i / 5; knee.push([at(u * 0.86, -0.26), [u * (W(-0.45, 16.36) - 0.005), -0.45, 16.36], [u * (W(FL + 0.01, 16.4) - 0.005), FL + 0.01, 16.4]]); }
    k.to('ckDark').loft(knee, { closed: false });
    // Six display units, or pairs of large ones that touch
    const big = !!this.st.big, ds = big ? 0.204 : 0.196;
    const du = (id: string, P: Panel, x: number, y: number, i: number, kind: () => DuKind, side: number, on: () => boolean) =>
      this.screen(id, P, x, y, ds, ds, 640, 640, (c, t) => this.duDraw(c, t, kind(), side), { hz: 12, bezel: big ? 0.007 : 0.011, depth: -0.004, on: () => on() && kind() !== 'OFF', bright: () => 0.2 + this.bright[i] * 0.85 });
    const pfdOn = () => !!this.sys?.powered('pfd'), mfdOn = () => !!this.sys?.powered('mfd');
    du('du1', L, -0.11, 0.11, 0, () => (this.dsel[0] === 2 ? 'OFF' : 'PFD'), 0, pfdOn);
    du('du2', L, 0.11, 0.11, 1, () => this.inboard(0), 0, mfdOn);
    du('du3', C, 0, 0.13, 2, () => 'ENG', 0, () => !!this.sys?.powered('ess'));
    du('du4', C, 0, -0.115, 3, () => (['ENG', 'MFD', 'ND'] as DuKind[])[this.lsel] ?? 'MFD', this.lside, mfdOn);
    du('du5', R, -0.11, 0.11, 4, () => this.inboard(1), 1, mfdOn);
    du('du6', R, 0.11, 0.11, 5, () => (this.dsel[1] === 2 ? 'OFF' : 'PFD'), 1, mfdOn);
    // The lower display shows the map of the pilot who selected it
    // Brightness knobs under the displays
    ([[L, -0.11, 0.11], [L, 0.11, 0.11], [C, 0.105, 0.13], [C, 0.105, -0.115], [R, -0.11, 0.11], [R, 0.11, 0.11]] as [Panel, number, number][]).forEach(([P, x, y], i) => {
      const kx = P === C ? x + 0.018 : x + 0.07, ky = P === C ? y - 0.075 : y - 0.13;
      this.knob(P, kx, ky, { id: `du${i + 1}.brt`, label: T('Display {0} brightness', i + 1), size: 0.0055, get: () => this.bright[i], set: (q) => { this.bright[i] = q; } });
      P.text(kx, ky + 0.011, 'BRT', 0.0016, { color: LAB });
    });
    for (const s of [-1, 1]) {
      const P = s < 0 ? L : R, i = s < 0 ? 0 : 1, X = (x: number) => s * x, side = i ? T('F/O') : T('Captain');
      // Clock, outboard
      P.text(X(0.265), 0.235, 'CLOCK', 0.0021, { color: LAB, weight: 700 });
      this.screen('clk' + i, P, X(0.265), 0.205, 0.055, 0.028, 320, 160, (c) => drawClock(c, 320, 160, live.clock, this.chr[i] < 0 ? -1 : (live.clock - this.chr[i]) * 3600), { hz: 2, bezel: 0.006, depth: -0.003, on: () => this.dc });
      this.button(P, X(0.265), 0.172, 0.014, 0.009, { id: 'chr' + (i + 1), label: T('Chronometer (start, stop and reset)'), mat: 'ckBezel', act: () => { this.chr[i] = this.chr[i] < 0 ? live.clock : -1; } });
      P.text(X(0.265), 0.16, 'CHR', 0.0017, { color: LAB });
      // Display selectors
      P.text(X(0.04), -0.06, 'MAIN PANEL DUs', 0.0018, { color: LAB });
      this.rotary(P, X(0.04), -0.09, { id: `dsel${i + 1}.main`, label: `${side} — ${T('Main panel displays (inboard: map, engines, PFD or systems)')}`, angles: [-0.9, -0.3, 0.3, 0.9], labels: MAIN_SEL, labelSize: 0.0014, size: 0.0075, get: () => this.dsel[i], set: (q) => { this.dsel[i] = q; } });
      P.text(X(0.15), -0.06, 'LOWER DU', 0.0018, { color: LAB });
      this.rotary(P, X(0.15), -0.09, { id: `dsel${i + 1}.lower`, label: `${side} — ${T('Lower centre display (engines, systems or map)')}`, angles: [-0.6, 0, 0.6], labels: LOWER_SEL, labelSize: 0.0014, size: 0.0075, get: () => this.lsel, set: (q) => { this.lsel = q; this.lside = i; } });
      // Loudspeaker volume
      P.text(X(0.265), -0.115, 'SPKR', 0.0019, { color: LAB });
      this.knob(P, X(0.265), -0.14, { id: 'spk' + (i + 1), label: T('Loudspeaker volume: radio voice'), size: 0.0075, get: () => settings.get().radioVolume, set: (q) => settings.set({ radioVolume: q }) });
      for (const [sx, sy] of [[-0.3, 0.25], [0.3, 0.25], [-0.3, -0.25], [0.3, -0.25]]) P.screw(sx, sy, 0.0026);
    }
    // Standby dials along the bottom of both panels
    this.dials(L, -0.19, 0, [-0.21, -0.125, -0.04, 0.045, 0.13, 0.215]);
    this.dials(R, -0.19, 1, [-0.215, -0.13, -0.045, 0.04, 0.125, 0.21]);
    // Lights test on the captain's panel, brake pressure on the first officer's
    L.text(-0.265, -0.03, 'LIGHTS', 0.0019, { color: LAB });
    L.text(-0.265, -0.042, 'TEST', 0.0014, { color: LAB }); L.text(-0.265, -0.078, 'DIM', 0.0014, { color: LAB });
    this.toggle(L, -0.265, -0.06, { id: 'mp.lights', label: T('Annunciator lights (test, bright, dim)'), stops: 3, spring: 1, momentary: [2], get: () => (this.S('annTest') ? 2 : this.S('ann') ? 1 : 0), set: (q) => { this.sys?.set('annTest', q === 2 ? 1 : 0); if (q < 2) this.sys?.set('ann', q); }, text: (q) => ['DIM', 'BRT', 'TEST'][q] ?? '' });
    R.text(0.265, -0.022, 'BRAKE PRESS', 0.0016, { color: LAB });
    this.screen('brkPress', R, 0.265, -0.06, 0.05, 0.05, 200, 200, (c) => drawGauge(c, 200, 200, 'PSI X 1000', 4, [0, 1, 2, 3, 4], [{ v: (Math.max(this.sys?.hyd[1] ?? 0, 0.93) * 3) }]), { hz: 3, bezel: 0.004, depth: -0.003, analog: true });
    // Centre: standby instrument, flap position, systems display keys
    C.text(-0.18, 0.232, 'STBY', 0.0019, { color: LAB });
    this.screen('isfd', C, -0.18, 0.175, 0.08, 0.08, 340, 340, (c, t) => drawIesi(c, 340, 340, t, this.isfdHpa), { hz: 12, bezel: 0.008, depth: -0.003, on: () => !!this.sys?.powered('stby') });
    this.encoder(C, -0.215, 0.118, { id: 'isfd.baro', label: T('Standby altimeter setting (push: standard)'), size: 0.0055, step: (d) => { this.isfdHpa = clamp(this.isfdHpa + d, 945, 1050); }, press: () => { this.isfdHpa = 1013; }, text: () => `${Math.round(this.isfdHpa)} hPa` });
    C.text(-0.18, 0.09, 'FLAPS', 0.0019, { color: LAB });
    this.screen('flapInd', C, -0.18, 0.045, 0.07, 0.07, 256, 256, (c, t) => drawFlapGauge(c, 256, 256, t), { hz: 8, bezel: 0.005, depth: -0.003, analog: true });
    C.text(-0.18, -0.025, 'MFD', 0.0019, { color: LAB });
    for (const [j, p] of (['ENG', 'SYS'] as const).entries()) {
      const x = -0.2 + j * 0.04;
      this.button(C, x, -0.045, 0.022, 0.013, { id: 'mfd.' + p.toLowerCase(), label: p === 'ENG' ? T('Lower display: engine secondary data') : T('Lower display: hydraulic system'), mat: 'ckBezel', act: () => { this.mfdPage = p; this.lsel = 1; } });
      C.text(x, -0.062, p, 0.0017, { color: LAB });
    }
    this.gear(C, 0.205, 0.14);
    // Autobrake
    C.text(0.18, 0.02, 'AUTO BRAKE', 0.0019, { color: LAB });
    this.rotary(C, 0.18, -0.03, { id: 'mp.abrk', label: T('Autobrake (rejected take-off, off, 1 to max)'), angles: [-1.2, -0.7, -0.2, 0.3, 0.8, 1.3], labels: ['RTO', 'OFF', '1', '2', '3', 'MAX'], labelSize: 0.0015, size: 0.0085, ...this.sw('abrk') });
    this.annLight(C, 0.18, -0.085, 0.05, 0.012, ['AUTO BRAKE', 'DISARM'], AMBER, () => this.S('abrk') === 0 && !this.tel?.onGround);
    this.annLight(C, 0.18, -0.104, 0.05, 0.012, ['ANTISKID', 'INOP'], AMBER, () => false);
    C.text(-0.18, -0.2, this.name, 0.0028, { color: '#d4d6d2', weight: 800, glow: false });
    C.text(0.18, -0.19, 'GEAR EXT 270 KT', 0.0016, { color: '#d4d6d2', glow: false });
    C.text(0.18, -0.205, 'GEAR RET 235 KT', 0.0016, { color: '#d4d6d2', glow: false });
  }
  private inboard(i: number): DuKind {
    return (['ND', 'ENG', 'PFD', 'MFD'] as DuKind[])[this.dsel[i]] ?? 'ND';
  }
  private gear(P: Panel, x: number, y: number) {
    P.rect(x, y - 0.035, 0.008, 0.09, { fill: '#0a0b0c' });
    P.text(x, y + 0.02, 'GEAR', 0.0021, { color: LAB, weight: 700 });
    P.text(x + 0.018, y, 'UP', 0.0018, { color: LAB }); P.text(x + 0.02, y - 0.07, 'DN', 0.0018, { color: LAB });
    const pos = (v: number): V3 => P.at(x, y - v * 0.07, 0);
    const node = this.part('GearLever', pos(1), (q) => {
      q.to('ckMetal').beam([0, 0, 0], mul(P.n, 0.05), 0.006, 0.006);
      const c = mul(P.n, 0.055);
      q.to('ckWhite').drum(add(c, mul(P.u, -0.014)), add(c, mul(P.u, 0.014)), [[0, 0.011], [0.15, 0.015], [0.85, 0.015], [1, 0.011], [1, 0]], 16);
    });
    this.lever(node, { id: 'gear', label: T('Landing gear lever'), stops: 2, get: () => (this.gearCmd < 0 ? Math.round(this.tel?.gear ?? 1) : this.gearCmd), set: (v) => { if (v === 0 && this.tel?.onGround) { this.bus?.gear(false); return; } this.gearCmd = v; this.gearT = 0; this.bus?.gear(v === 1); }, text: (v) => (v ? T('down') : T('up')), handle: (v) => add(pos(v), mul(P.n, 0.055)), pose: (nd, v) => { const p = pos(v); nd.position.set(p[0], p[1], p[2]); }, r: 0.03, rate: 8 });
    const g = () => this.tel?.gear ?? 1;
    (['NOSE', 'LEFT', 'RIGHT'] as const).forEach((s, j) => {
      this.annLight(P, x - 0.06, y + 0.015 - j * 0.03, 0.034, 0.013, [s, 'GEAR'], GREEN, () => g() > 0.98);
      this.annLight(P, x - 0.06, y + 0.0 - j * 0.03, 0.034, 0.011, [s, 'GEAR'], RED, () => { const q = g(); return q > 0.02 && q < 0.98; });
    });
  }

  // ------------------------------------------------------------ displays
  private duDraw(c: CanvasRenderingContext2D, t: Telemetry, kind: DuKind, i: number) {
    const W = 640, H = 640, e = this.efis[i];
    if (kind === 'PFD') drawPfd(c, W, H, t, 'boeing', e, { spdMan: !this.vnav, altMan: true, hdgMan: t.ap.lat === 'HDG', mach: this.mach }, { valid: true, fdOn: e.fd && (t.ap.on || this.fdMan), apOn: t.ap.on, at: t.ap.at });
    else if (kind === 'ND') drawNd(c, W, H, t, 'boeing', e, { crs: this.crs[i] });
    else if (kind === 'ENG') drawUpperEng(c, W, H, t, this.sys, t.onGround ? 'TO' : t.verticalSpeed > 2 ? 'CLB' : 'CRZ');
    else if (kind === 'MFD') drawLowerEng(c, W, H, t, this.sys, this.mfdPage);
  }

  // ------------------------------------------------------------ glareshield: annunciators, EFIS panels, mode control panel
  private glareshield() {
    const lean = 0.35, v: V3 = [0, Math.cos(lean), Math.sin(lean)], o: V3 = [0, 0.415, 16.17], n: V3 = [0, Math.sin(lean), -Math.cos(lean)];
    const at = (x: number): V3 => add(o, [x, 0, 0]);
    const A1 = this.panel('ann1', at(-0.635), [1, 0, 0], v, 0.23, 0.09, this.st.glare, 2800);
    const E1 = this.panel('efis1', at(-0.42), [1, 0, 0], v, 0.2, 0.09, this.st.glare, 3000);
    const M = this.panel('mcp', at(0), [1, 0, 0], v, 0.64, 0.09, this.st.glare, 3000);
    const E2 = this.panel('efis2', at(0.42), [1, 0, 0], v, 0.2, 0.09, this.st.glare, 3000);
    const A2 = this.panel('ann2', at(0.635), [1, 0, 0], v, 0.23, 0.09, this.st.glare, 2800);
    const k = this.k, W = this.wallW;
    const b0 = add(o, mul(v, -0.045)), t0 = add(o, mul(v, 0.045)), mainTop: V3 = [0, 0.11 + 0.26 * Math.cos(0.15), 16.26 + 0.26 * Math.sin(0.15)];
    for (const s of [-1, 1]) {
      // Face of the glareshield beyond the panels, out to the walls
      const wb = W(b0[1], b0[2]) - 0.04, wt = W(t0[1], t0[2]) - 0.04;
      k.to('ckGlare').quad([s * 0.75, b0[1], b0[2]], [s * wb, b0[1], b0[2]], [s * wt, t0[1], t0[2]], [s * 0.75, t0[1], t0[2]], n);
    }
    // Underside, down to the top of the instrument panel
    const wu = W(b0[1], b0[2]) - 0.006, wm = W(mainTop[1], mainTop[2] + 0.01) - 0.006;
    k.to('ckGlare').quad([-wu, b0[1], b0[2]], [wu, b0[1], b0[2]], [wm, mainTop[1] + 0.002, mainTop[2] + 0.01], [-wm, mainTop[1] + 0.002, mainTop[2] + 0.01], [0, -1, 0]);
    this.annPanel(A1, 0);
    this.annPanel(A2, 1);
    this.efcp(E1, 0);
    this.efcp(E2, 1);
    this.mcp(M);
  }
  /** Fire warning and master caution lights, and the system annunciator panel ("six pack"), which recalls the cautions. */
  private annPanel(P: Panel, i: number) {
    const s = i ? -1 : 1, X = (x: number) => s * x;
    const caution = () => !!this.sys?.masterCaution || this.six.some((q) => q.cond() && !this.acked.has(q.n));
    const fire = () => !!this.sys?.masterWarning || !!this.sys?.eng.some((e) => e.fire);
    this.pbMom(P, X(0.09), 0.02, 'mw' + (i + 1), T('Fire warning (press: silence)'), () => { if (this.sys) this.sys.masterWarning = false; }, () => ({ t: 'FIRE', col: RED, on: fire() }), () => ({ t: 'WARN', col: RED, on: fire() }), 0.026, 0.022);
    this.pbMom(P, X(0.09), -0.016, 'mc' + (i + 1), T('Master caution (press: acknowledge)'), () => { if (this.sys) this.sys.masterCaution = false; for (const q of this.six) if (q.cond()) this.acked.add(q.n); }, () => ({ t: 'MASTER', col: AMBER, on: caution() }), () => ({ t: 'CAUTION', col: AMBER, on: caution() }), 0.026, 0.022);
    const run = (j: number) => this.runs(j), air = () => !this.tel?.onGround, has = (id: string) => !!this.sys?.alerts.some((a) => a.id.startsWith(id));
    const list: [string, () => boolean][] = i === 0
      ? [['FLT CONT', () => air() && (this.sys?.hyd ?? [1, 1]).slice(0, 2).some((p) => p < 0.5)], ['IRS', () => false], ['FUEL', () => has('lowp')], ['ELEC', () => (air() && has('gen')) || (this.sys?.dcV ?? 28) < 24.5], ['APU', () => false], ['OVHT/DET', () => !!this.sys?.eng.some((e) => e.fire)]]
      : [['ANTI-ICE', () => has('wheat') || has('probe')], ['HYD', () => has('hyd') || ((run(0) || run(1)) && (this.sys?.hyd ?? [1, 1]).slice(0, 2).some((p) => p < 0.5))], ['DOORS', () => false], ['ENG', () => has('ovht') || (air() && has('start'))], ['OVERHEAD', () => this.S('emerExit') !== 1], ['AIR COND', () => air() && (this.S('packL') === 0 || this.S('packR') === 0)]];
    const cx = X(0.03);
    list.forEach(([name, cond], j) => {
      const q = { n: name, cond };
      this.six.push(q);
      this.annLight(P, cx + (j % 2 ? 0.0175 : -0.0175), 0.022 - Math.floor(j / 2) * 0.019, 0.032, 0.015, [name], AMBER, () => cond() && (!this.acked.has(name) || performance.now() < this.recallUntil));
    });
    this.keypad(P, cx, 0.003, 0.07, 0.058, 'recall' + (i + 1), T('System annunciator panel (press: recall the cautions)'), [{ x: cx, y: 0.003, w: 0.07, h: 0.058, label: 'RECALL', press: () => { this.recallUntil = performance.now() + 3000; } }]);
    P.text(X(-0.07), 0.0, i ? 'F/O' : 'CAPT', 0.0026, { color: '#9aa0a4', weight: 700, glow: false });
    for (const [sx, sy] of [[-0.11, 0.04], [0.11, 0.04], [-0.11, -0.04], [0.11, -0.04]]) P.screw(sx, sy, 0.0022);
  }
  /** EFIS control panel: minimums, map mode and range, altimeter setting, bearing needles, map layers. */
  private efcp(P: Panel, i: number) {
    const e = this.efis[i], side = i ? T('F/O') : T('Captain'), id = (n: string) => `efis${i + 1}.${n}`, lab = (n: string) => `${side} — ${T(n)}`;
    const txt = (x: number, y: number, t: string, sz = 0.0016) => P.text(x, y, t, sz, { color: LAB });
    txt(-0.075, 0.038, 'MINS'); txt(-0.075, 0.003, 'RADIO  BARO', 0.0012);
    this.dual(P, -0.075, 0.02, { R: 0.0095, r: 0.006, outer: { id: id('minsSel'), label: lab('Minimums reference (radio or baro)'), step: () => { e.radioMins = !e.radioMins; e.mins = clamp(e.mins, 0, e.radioMins ? 1000 : 5000); }, text: () => (e.radioMins ? 'RADIO' : 'BARO') }, inner: { id: id('mins'), label: lab('Minimums (push: reset)'), step: (d) => { e.mins = clamp(e.mins + d * 10, 0, e.radioMins ? 1000 : 5000); }, press: () => { e.mins = e.radioMins ? 200 : 0; }, text: () => `${e.mins} ft` } });
    txt(-0.028, 0.038, 'MODE');
    this.rotary(P, -0.028, 0.018, { id: id('mode'), label: lab('Map mode (approach, VOR, map, plan)'), angles: [-0.9, -0.3, 0.3, 0.9], labels: ['APP', 'VOR', 'MAP', 'PLN'], labelSize: 0.0012, size: 0.0068, get: () => this.mode[i], set: (q) => { this.mode[i] = q; e.nd = q === 2 ? 'ARC' : q === 3 ? 'PLAN' : 'ROSE'; e.ls = q === 0; } });
    txt(0.022, 0.038, 'RANGE');
    this.rotary(P, 0.022, 0.018, { id: id('range'), label: lab('Map range'), angles: RANGES.map((_, j) => -1.3 + j * 0.37), labels: RANGES.map(String), labelSize: 0.0011, size: 0.0068, get: () => Math.max(0, RANGES.indexOf(e.range)), set: (q) => { e.range = RANGES[q] ?? 20; } });
    txt(0.075, 0.038, 'BARO'); txt(0.075, 0.003, 'IN  HPA', 0.0012);
    this.dual(P, 0.075, 0.02, { R: 0.0095, r: 0.006, outer: { id: id('baroUnit'), label: lab('Altimeter unit (inches or hectopascals)'), step: () => { e.inHg = !e.inHg; }, text: () => (e.inHg ? 'IN' : 'HPA') }, inner: { id: id('baro'), label: lab('Altimeter setting (push: standard)'), step: (d) => { e.std = false; e.hpa = clamp(e.hpa + d, 945, 1050); }, press: () => { e.std = !e.std; }, text: () => (e.std ? 'STD' : e.inHg ? `${(e.hpa * 0.02953).toFixed(2)} in` : `${Math.round(e.hpa)} hPa`) } });
    // Bearing needles and map layers
    for (const n of [0, 1]) {
      const key = n ? 'nav2' : 'nav1', x = n ? 0.088 : -0.088;
      this.toggle(P, x, -0.025, { id: id(key), label: lab(n ? 'Bearing needle 2 (VOR / off / ADF)' : 'Bearing needle 1 (VOR / off / ADF)'), stops: 3, get: () => [1, 2, 0][e[key]] ?? 1, set: (q) => { e[key] = [2, 0, 1][q] ?? 0; }, text: (q) => ['ADF', 'OFF', 'VOR'][q] ?? '' });
      txt(x, -0.006, `VOR ${n + 1}`, 0.0012); txt(x, -0.043, `ADF ${n + 1}`, 0.0012);
    }
    const layers: [string, string, () => boolean, () => void][] = [
      ['WXR', 'Weather radar on the map', () => e.wx, () => { e.wx = !e.wx; }],
      ['STA', 'Stations on the map', () => e.show.vor, () => { e.show.vor = e.show.ndb = !e.show.vor; }],
      ['WPT', 'Waypoints on the map', () => e.show.wpt, () => { e.show.wpt = !e.show.wpt; }],
      ['ARPT', 'Airports on the map', () => e.show.arpt, () => { e.show.arpt = !e.show.arpt; }],
      ['TERR', 'Terrain on the map', () => e.terr, () => { e.terr = !e.terr; }],
    ];
    layers.forEach(([name, what, get, flip], j) => {
      const x = -0.05 + j * 0.025;
      this.button(P, x, -0.028, 0.013, 0.013, { id: id(name.toLowerCase()), label: lab(what), mat: 'ckBezel', round: true, act: flip, text: () => (get() ? 'ON' : 'OFF') });
      txt(x, -0.042, name, 0.0012);
    });
  }
  /** Mode control panel: courses, flight directors, autothrottle, speed, heading, altitude, vertical speed, autopilot. */
  private mcp(P: Panel) {
    const t = () => this.tel, a = () => this.tel?.ap, lab = (n: string) => `${T('Mode control panel')} — ${T(n)}`;
    const txt = (x: number, y: number, s: string, sz = 0.0016) => P.text(x, y, s, sz, { color: LAB });
    const win = (id: string, x: number, w: number, label: string, text: () => string) => {
      txt(x, 0.04, label, 0.0013);
      const pw = Math.round(w * 6000);
      this.screen('mcp.' + id, P, x, 0.026, w, 0.012, pw, 72, (c) => drawWindow(c, pw, 72, text()), { hz: 6, bezel: 0.0016, depth: -0.002, on: () => this.dc });
    };
    const key = (x: number, y: number, name: string, what: string, act: () => void, on: () => boolean, w = 0.026) => {
      const h = 0.013;
      this.cap(P, x, y, w, h, 0.004, 'ckBezel');
      P.rect(x, y, w, h, { fill: '#16181a', stroke: '#8b9299', lw: 0.0007, r: 0.0012 });
      const words = name.split(' ');
      if (words.length > 1) words.forEach((s, j) => P.text(x, y - 0.0017 + (0.5 - j) * 0.0038, s, 0.0019, { color: '#f6f7f3', weight: 700 }));
      else P.text(x, y - 0.0015, name, 0.0026, { color: '#f6f7f3', weight: 700 });
      this.annunciator(P, x, y + 0.0042, w * 0.62, 0.0018, () => (this.dc && on() ? '1' : '0'), (c, W2, H2, test) => { c.fillStyle = (this.dc && on()) || test ? '#4dff6a' : '#1d261f'; c.fillRect(0, 0, W2, H2); }, 5000);
      this.keypad(P, x, y, w, h, `mcp.${name.toLowerCase().replace(/[\s/]/g, '')}`, lab(what), [{ x, y, w, h, label: name, press: act }]);
    };
    const fdSwitch = (x: number, i: number) => {
      const e = this.efis[i];
      txt(x, 0.04, 'F/D', 0.0016);
      this.annLight(P, x, 0.026, 0.012, 0.007, ['MA'], GREEN, () => e.fd && (a()?.on || this.fdMan) && i === (this.efis[0].fd ? 0 : 1));
      this.toggle(P, x, 0.002, { id: `mcp.fd${i + 1}`, label: lab(i ? 'Flight director (first officer)' : 'Flight director (captain)'), stops: 2, get: () => (e.fd ? 1 : 0), set: (q) => { e.fd = q > 0; }, text: (q) => (q ? 'ON' : 'OFF') });
      txt(x, -0.017, 'ON', 0.0012); txt(x, -0.03, 'OFF', 0.0012);
    };
    // Course 1, flight director, autothrottle arm
    for (const [i, x] of [[0, -0.29], [1, 0.29]] as const) {
      win('crs' + (i + 1), x, 0.03, 'COURSE', () => String(Math.round(((this.crs[i] * DEG) + 360) % 360) || 360).padStart(3, '0'));
      this.encoder(P, x, -0.01, { id: `mcp.crs${i + 1}`, label: lab(i ? 'Course 2' : 'Course 1'), size: 0.0085, step: (d) => { this.crs[i] = (((this.crs[i] * DEG + d + 360) % 360) * RAD); }, text: () => `${String(Math.round(((this.crs[i] * DEG) + 360) % 360) || 360).padStart(3, '0')}°` });
    }
    fdSwitch(-0.25, 0);
    fdSwitch(0.25, 1);
    txt(-0.215, 0.04, 'A/T', 0.0016);
    this.annLight(P, -0.215, 0.026, 0.014, 0.007, ['ARM'], GREEN, () => this.atArm > 0);
    this.toggle(P, -0.215, 0.002, { id: 'mcp.atArm', label: lab('Autothrottle arm'), stops: 2, get: () => this.atArm, set: (q) => { this.atArm = q; if (!q && this.tel?.ap.at) this.bus?.ap.autothrust(); }, text: (q) => (q ? 'ARM' : 'OFF') });
    txt(-0.215, -0.017, 'ARM', 0.0012); txt(-0.215, -0.03, 'OFF', 0.0012);
    // Speed
    key(-0.18, 0.008, 'N1', 'Thrust mode N1 (climb thrust)', () => this.mcpMode('N1'), () => !!a()?.at && a()?.vert === 'FLCH' && (t()?.verticalSpeed ?? 0) > 0);
    key(-0.18, -0.026, 'SPEED', 'Speed mode of the autothrottle', () => this.mcpMode('SPD'), () => !!a()?.at && a()?.vert !== 'FLCH');
    win('spd', -0.135, 0.036, 'IAS/MACH', () => { const q = t(); if (!q) return ''; const kt = q.ap.spd * KT; return this.mach ? `.${String(Math.round((kt / Math.max(1, q.ias * KT)) * (q.tas / 340) * 100)).padStart(2, '0')}` : String(Math.round(kt)); });
    this.encoder(P, -0.125, -0.01, { id: 'mcp.spd', label: lab('Selected speed'), size: 0.0075, step: (d) => this.spdStep(d), text: () => `${Math.round((t()?.ap.spd ?? 0) * KT)} kt` });
    key(-0.152, -0.03, 'C/O', 'Speed in knots or Mach', () => { this.mach = !this.mach; }, () => false, 0.016);
    // Vertical: VNAV, level change
    key(-0.09, 0.008, 'VNAV', 'Vertical navigation (planned altitudes and speeds)', () => this.mcpMode('VNAV'), () => this.vnav && (!!a()?.on || this.fdMan));
    key(-0.09, -0.026, 'LVL CHG', 'Level change (climb or descend at the selected speed)', () => this.mcpMode('LVL'), () => !this.vnav && (a()?.on ? a()?.vert === 'FLCH' : this.fdMan && this.fdVert === 'LVL'));
    // Heading
    win('hdg', -0.035, 0.03, 'HEADING', () => String(Math.round((((t()?.ap.hdg ?? 0) * DEG) + 360) % 360) || 360).padStart(3, '0'));
    this.encoder(P, -0.035, -0.006, { id: 'mcp.hdg', label: lab('Selected heading'), size: 0.0085, step: (d) => this.hdgStep(d), text: () => `${String(Math.round((((t()?.ap.hdg ?? 0) * DEG) + 360) % 360) || 360).padStart(3, '0')}°` });
    key(-0.035, -0.032, 'HDG SEL', 'Heading select', () => this.mcpMode('HDG'), () => (a()?.on || this.fdMan) && this.fdLatNow() === 'HDG');
    // Lateral navigation and approach
    key(0.015, 0.02, 'LNAV', 'Lateral navigation (flight plan)', () => this.mcpMode('LNAV'), () => (a()?.on || this.fdMan) && this.fdLatNow() === 'NAV' && a()?.lat !== 'LOC');
    key(0.015, -0.005, 'VOR LOC', 'Localizer (arms the approach)', () => this.mcpMode('APP'), () => a()?.lat === 'LOC' || !!a()?.appr);
    key(0.015, -0.03, 'APP', 'Approach (localizer and glide slope)', () => this.mcpMode('APP'), () => !!a()?.appr);
    // Altitude
    win('alt', 0.065, 0.036, 'ALTITUDE', () => String(Math.round(((t()?.ap.alt ?? 0) * FT) / 100) * 100));
    this.encoder(P, 0.065, -0.006, { id: 'mcp.alt', label: lab('Selected altitude (100 ft)'), size: 0.0085, step: (d) => this.altStep(d, 100), text: () => `${Math.round(((t()?.ap.alt ?? 0) * FT) / 100) * 100} ft` });
    key(0.065, -0.032, 'ALT HLD', 'Altitude hold', () => this.mcpMode('ALT'), () => (a()?.on || this.fdMan) && this.fdVertNow() === 'ALT');
    // Vertical speed wheel
    win('vs', 0.12, 0.032, 'VERT SPEED', () => { const q = t(); return q?.ap.vert === 'VS' ? `${q.ap.vs < 0 ? '-' : '+'}${Math.abs(Math.round((q.ap.vs * FT * 60) / 50) * 50)}` : ''; });
    P.rect(0.12, -0.006, 0.01, 0.026, { fill: '#08090a' });
    const wAt = P.at(0.12, -0.006, 0.004);
    const wheel = this.part('VsWheel', wAt, (q) => {
      q.to('ckKnob').drum(mul(P.u, -0.0035), mul(P.u, 0.0035), [[0, 0.011], [1, 0.011]], 22);
      for (let j = 0; j < 14; j++) { const r = (j / 14) * Math.PI * 2, d = add(mul(P.v, Math.cos(r) * 0.0112), mul(P.n, Math.sin(r) * 0.0112)); q.to('ckKnob').beam(add(d, mul(P.u, -0.0035)), add(d, mul(P.u, 0.0035)), 0.001, 0.001); }
    });
    let turn = 0;
    this.add({ id: 'mcp.vsWheel', label: lab('Vertical speed wheel (up: climb)'), kind: 'wheel', p: P.at(0.12, -0.006, -0.008), r: 0.012, stops: 0, get: () => turn, set: () => undefined,
      step: (d) => { turn += d; if (this.fdVertNow() === 'VS' || !t()?.ap.on) this.vsStep(d); else this.bus?.say('V/S wheel: press V/S first', true); }, text: () => `${Math.round(((t()?.ap.vs ?? 0) * FT * 60) / 100) * 100} ft/min` });
    this.follow(wheel, (nd) => { nd.rotation.x = turn * 0.25; });
    key(0.12, -0.032, 'V/S', 'Vertical speed mode', () => this.mcpMode('VS'), () => (a()?.on || this.fdMan) && this.fdVertNow() === 'VS', 0.022);
    // Autopilot engage and the disengage bar
    key(0.175, 0.02, 'CMD A', 'Autopilot A (press again: disengage)', () => this.mcpMode('CMDA'), () => !!a()?.on && this.apCh === 'A', 0.024);
    key(0.205, 0.02, 'CMD B', 'Autopilot B (press again: disengage)', () => this.mcpMode('CMDB'), () => !!a()?.on && this.apCh === 'B', 0.024);
    txt(0.19, -0.012, 'A/P ENGAGE', 0.0012);
    this.toggle(P, 0.19, -0.03, { id: 'mcp.apBar', label: lab('Autopilot disengage bar'), stops: 2, get: () => this.apBar, set: (q) => { this.apBar = q; if (q && this.tel?.ap.on) this.bus?.ap.disconnect(); }, text: (q) => (q ? T('disengaged') : T('normal')) });
    this.annLight(P, 0.215, -0.03, 0.018, 0.009, ['DISENGAGE'], AMBER, () => this.apBar > 0);
  }
  private fdLatNow() { const a = this.tel?.ap; return a?.on ? (a.lat === 'HDG' ? 'HDG' : a.lat === 'NAV' || a.lat === 'LOC' ? 'NAV' : 'ROL') : this.fdLat; }
  private fdVertNow() { const a = this.tel?.ap; return a?.on ? (a.vert === 'ALT' ? 'ALT' : a.vert === 'VS' ? 'VS' : a.vert === 'FLCH' ? 'LVL' : 'PIT') : this.fdVert; }
  /** Mode keys of the mode control panel; with the autopilot off they set the flight director modes. */
  private mcpMode(k: 'CMDA' | 'CMDB' | 'HDG' | 'LNAV' | 'APP' | 'LVL' | 'VNAV' | 'VS' | 'ALT' | 'N1' | 'SPD') {
    const bus = this.bus, t = this.tel;
    if (!bus || !t) return;
    if (!this.sys?.powered('ap')) { bus.say('Mode control panel: no power', true); return; }
    const on = t.ap.on;
    switch (k) {
      case 'CMDA': case 'CMDB': {
        const ch = k === 'CMDA' ? 'A' : 'B';
        if (this.apBar) { bus.say('Autopilot disengage bar is down', true); break; }
        if (on) { if (this.apCh === ch) { this.fdLat = this.fdLatNow(); this.fdVert = this.fdVertNow(); bus.ap.disconnect(); this.fdMan = true; } else this.apCh = ch; break; }
        this.apCh = ch;
        bus.ap.toggle(this.fdLat === 'HDG' ? 'HDG' : this.fdLat === 'NAV' && live.route ? 'NAV' : undefined);
        if (!this.tel?.ap.on) break;
        if (this.vnav) bus.ap.managed();
        else if (this.fdVert === 'ALT') bus.ap.vertical('ALT'); else if (this.fdVert === 'VS') bus.ap.vertical('VS'); else if (this.fdVert === 'LVL') bus.ap.vertical('FLCH');
        // The autopilot of the simulation engages with the autothrust: the arm switch decides
        if (!this.atArm && this.tel.ap.at) bus.ap.autothrust();
        break;
      }
      case 'HDG': if (on) bus.ap.lateral('HDG'); else { this.fdMan = true; this.fdLat = this.fdLat === 'HDG' ? 'ROL' : 'HDG'; } break;
      case 'LNAV': if (!live.route) { bus.say('LNAV: no flight plan', true); break; } if (on) bus.ap.lateral('NAV'); else { this.fdMan = true; this.fdLat = this.fdLat === 'NAV' ? 'ROL' : 'NAV'; } break;
      case 'APP': bus.ap.approach(); break;
      case 'VNAV': if (!live.route) { bus.say('VNAV: no flight plan', true); break; } this.vnav = !this.vnav; if (on && this.vnav) bus.ap.managed(); else if (!on) this.fdMan = true; break;
      case 'LVL': this.vnav = false; if (on) bus.ap.vertical('FLCH'); else { this.fdMan = true; this.fdVert = this.fdVert === 'LVL' ? 'PIT' : 'LVL'; } break;
      case 'VS': this.vnav = false; if (on) bus.ap.vertical('VS'); else { this.fdMan = true; this.fdVert = this.fdVert === 'VS' ? 'PIT' : 'VS'; } break;
      case 'ALT': this.vnav = false; if (on) bus.ap.vertical('ALT'); else { this.fdMan = true; this.fdVert = this.fdVert === 'ALT' ? 'PIT' : 'ALT'; } break;
      case 'N1': case 'SPD':
        if (!this.atArm) { bus.say('A/T ARM switch is off', true); break; }
        if (!on) { bus.say('Autothrottle: engage the autopilot first (simulation)', true); break; }
        if (!t.ap.at) bus.ap.autothrust();
        if (k === 'N1' && t.ap.vert !== 'FLCH') bus.ap.vertical('FLCH');
        break;
    }
  }

  // ------------------------------------------------------------ overhead panel
  private overhead() {
    const front: V3 = [0, 1.17, 16.1], rear: V3 = [0, 1.5, 15.0], v = norm([0, rear[1] - front[1], rear[2] - front[2]]), len = Math.hypot(rear[1] - front[1], rear[2] - front[2]);
    const F = this.panel('ovhF', add(front, mul(v, len / 4)), [1, 0, 0], v, 0.72, len / 2, this.st.ovh, 2400);
    const R = this.panel('ovhR', add(front, mul(v, (3 * len) / 4)), [1, 0, 0], v, 0.72, len / 2, this.st.ovh, 2400);
    F.zoom = R.zoom = 1.32;
    this.sidesOf(F, 0.3, 'ckLiningD'); this.sidesOf(R, 0.3, 'ckLiningD');
    const h = len / 2 / 2;
    const sec = (P: Panel, x0: number, x1: number, y: number, s: string) => { const m = (x0 + x1) / 2, hw = s.length * 0.0017 + 0.008; P.text(m, y, s, 0.0022, { color: LAB, weight: 700 }); P.line([[x0, y], [m - hw, y]], LAB, 0.0005); P.line([[m + hw, y], [x1, y]], LAB, 0.0005); };
    const lbl = (P: Panel, x: number, y: number, s: string, sz = 0.0015) => P.text(x, y, s, sz, { color: LAB });
    const tg = (P: Panel, x: number, y: number, id: string, name: string, what: string, o: { pos?: string[]; stops?: number; map?: [number[], number[]] } = {}) => {
      const pos = o.pos ?? ['OFF', 'ON'], st = o.stops ?? pos.length, io = this.sw(id);
      if (name) lbl(P, x, y + 0.0275, name);
      lbl(P, x, y + 0.0185, pos[st - 1], 0.0011);
      lbl(P, x, y - 0.0165, pos[0], 0.0011);
      if (st > 2) lbl(P, x + 0.0205, y, pos[1], 0.0011);
      const [g, s] = o.map ?? [[...Array(st).keys()], [...Array(st).keys()]];
      return this.toggle(P, x, y, { id: 'ovh.' + id, label: T(what), stops: st, get: () => g[io.get()] ?? 0, set: (q) => io.set(s[q] ?? 0), text: (q) => pos[q] ?? '' });
    };
    const amber = (P: Panel, x: number, y: number, lines: string[], on: () => boolean, col = AMBER) => this.annLight(P, x, y, 0.036, 0.012, lines, col, on);
    const run = (i: number) => this.runs(i), ac = () => !!this.sys?.ac;
    const ctrFuel = () => { const t = this.tel, q = this.sys?.tank; return t && q ? t.fuel - q[0] - q[1] : 0; };
    // ---- rear half: fuel, electrical, APU and engine start; hydraulics and air
    sec(R, -0.35, -0.13, h - 0.02, 'FUEL');
    for (const [x, id, name] of [[-0.31, 'pumpCL', 'CTR L'], [-0.17, 'pumpCR', 'CTR R']] as const) {
      amber(R, x, h - 0.05, ['LOW', 'PRESSURE'], () => this.S(id) > 0 && ctrFuel() < 50);
      tg(R, x, h - 0.1, id, name, `Centre tank pump ${name.slice(-1)}`);
    }
    lbl(R, -0.24, h - 0.035, 'CROSSFEED');
    this.annLight(R, -0.24, h - 0.05, 0.03, 0.011, ['VALVE', 'OPEN'], BLUE, () => this.S('xfeed') > 0);
    this.rotary(R, -0.24, h - 0.095, { id: 'ovh.xfeed', label: T('Fuel crossfeed valve'), angles: [-0.8, 0], labels: ['CLOSE', 'OPEN'], labelSize: 0.0012, size: 0.009, style: 'bar', ...this.sw('xfeed'), text: (q) => (q ? 'OPEN' : 'CLOSED') });
    ([[-0.33, 'pumpFL', 'L FWD'], [-0.28, 'pumpAL', 'L AFT'], [-0.2, 'pumpAR', 'R AFT'], [-0.15, 'pumpFR', 'R FWD']] as const).forEach(([x, id, name]) => {
      amber(R, x, h - 0.155, ['LOW', 'PRESSURE'], () => this.S(id) === 0 || !this.dc);
      tg(R, x, h - 0.2, id, name, `Fuel pump ${name}`);
    });
    sec(R, -0.11, 0.15, h - 0.02, 'ELECTRICAL');
    this.screen('elecMeter', R, -0.04, h - 0.055, 0.075, 0.03, 300, 120, (c) => drawElecMeter(c, 300, 120, this.sys?.dcV ?? 0, ac()), { hz: 2, bezel: 0.004, depth: -0.002, on: () => this.dc });
    const batGuard = this.guard(R, 0.06, h - 0.045, 0.022, 0.036, { id: 'ovh.batGuard', label: T('Battery switch guard') });
    lbl(R, 0.06, h - 0.035, 'BAT');
    this.toggle(R, 0.06, h - 0.065, { id: 'ovh.bat', label: T('Battery'), ...this.sw('bat'), guardedBy: batGuard, text: (q) => (q ? 'ON' : 'OFF') });
    tg(R, 0.115, h - 0.065, 'stbyPwr', 'STANDBY PWR', 'Standby power', { pos: ['OFF', 'AUTO'] });
    this.annLight(R, -0.085, h - 0.12, 0.034, 0.012, ['GRD POWER', 'AVAILABLE'], BLUE, () => !!this.tel?.onGround);
    tg(R, -0.085, h - 0.17, 'grdPwr', 'GRD PWR', 'Ground power');
    for (const [x, id, name, i] of [[-0.035, 'gen1', 'GEN 1', 0], [0.105, 'gen2', 'GEN 2', 1]] as const) {
      this.annLight(R, x, h - 0.12, 0.034, 0.012, ['GEN OFF', 'BUS'], BLUE, () => !(run(i) && this.S(id) > 0));
      tg(R, x, h - 0.17, id, name, `Engine generator ${i + 1}`);
    }
    this.annLight(R, 0.035, h - 0.12, 0.04, 0.012, ['APU GEN', 'OFF BUS'], BLUE, () => !!this.sys?.apuAvail && this.S('apuGen1') + this.S('apuGen2') === 0);
    tg(R, 0.015, h - 0.17, 'apuGen1', 'APU GEN', 'APU generator, left bus');
    tg(R, 0.055, h - 0.17, 'apuGen2', '', 'APU generator, right bus');
    sec(R, 0.17, 0.35, h - 0.02, 'APU');
    this.screen('apuEgt', R, 0.215, h - 0.065, 0.045, 0.045, 180, 180, (c) => drawGauge(c, 180, 180, 'EGT', 10, [0, 2, 4, 6, 8, 10], [{ v: (this.sys?.apuN ?? 0) * 5.2 }], 7.6), { hz: 4, bezel: 0.004, depth: -0.003, analog: true });
    lbl(R, 0.3, h - 0.035, 'APU');
    this.rotary(R, 0.3, h - 0.075, { id: 'ovh.apu', label: T('APU (off, on, start)'), angles: [-0.7, 0, 0.7], labels: ['OFF', 'ON', 'START'], labelSize: 0.0013, size: 0.0095, spring: 1, momentary: [2], ...this.sw('apu'), text: (q) => ['OFF', 'ON', 'START'][q] ?? '' });
    this.annLight(R, 0.215, h - 0.11, 0.036, 0.011, ['LOW OIL', 'PRESSURE'], AMBER, () => this.S('apu') > 0 && (this.sys?.apuN ?? 0) > 0.05 && (this.sys?.apuN ?? 0) < 0.5);
    sec(R, 0.17, 0.35, h - 0.13, 'ENGINE START');
    for (const i of [0, 1]) {
      const x = i ? 0.31 : 0.21;
      lbl(R, x, h - 0.15, this.side(i), 0.0022);
      this.rotary(R, x, h - 0.19, { id: 'ovh.start' + (i + 1), label: T('Engine {0} start switch', this.side(i)), angles: [-1.0, -0.35, 0.35, 1.0], labels: ['GRD', 'OFF', 'CONT', 'FLT'], labelSize: 0.0013, size: 0.0105, ...this.sw('start' + (i + 1)), text: (q) => ['GRD', 'OFF', 'CONT', 'FLT'][q] ?? '' });
    }
    // Hydraulics: system A (engine 1, electric 2), system B (electric 1, engine 2)
    sec(R, -0.35, -0.11, -0.03, 'HYDRAULIC PUMPS');
    ([[-0.33, 'hydE1', 'ENG 1', () => run(0) && this.S('hydE1') > 0], [-0.27, 'hydX2', 'ELEC 2', () => ac() && this.S('hydX2') > 0], [-0.19, 'hydX1', 'ELEC 1', () => ac() && this.S('hydX1') > 0], [-0.13, 'hydE2', 'ENG 2', () => run(1) && this.S('hydE2') > 0]] as const).forEach(([x, id, name, ok]) => {
      amber(R, x, -0.06, ['LOW', 'PRESSURE'], () => !ok());
      tg(R, x, -0.105, id, name, `Hydraulic pump ${name}`);
    });
    lbl(R, -0.3, -0.15, 'A', 0.0024); lbl(R, -0.16, -0.15, 'B', 0.0024);
    // Air: duct pressure, packs, isolation valve, bleeds
    sec(R, -0.08, 0.35, -0.03, 'AIR CONDITIONING / BLEED');
    this.screen('duct', R, -0.035, -0.09, 0.05, 0.05, 200, 200, (c) => {
      const apu = !!this.sys?.apuAvail && this.S('apuBleed') > 0, isol = this.S('isol') > 0;
      const l = (run(0) && this.S('bleed1') > 0) || apu || (isol && run(1) && this.S('bleed2') > 0), r = (run(1) && this.S('bleed2') > 0) || (isol && (apu || (run(0) && this.S('bleed1') > 0)));
      drawGauge(c, 200, 200, 'DUCT PSI', 80, [0, 20, 40, 60, 80], [{ v: l ? 32 : 0, tag: 'L' }, { v: r ? 34 : 0, tag: 'R' }]);
    }, { hz: 3, bezel: 0.004, depth: -0.003, analog: true });
    tg(R, 0.04, -0.09, 'packL', 'L PACK', 'Left air conditioning pack', { pos: ['OFF', 'AUTO', 'HIGH'] });
    tg(R, 0.12, -0.09, 'isol', 'ISOLATION VALVE', 'Bleed isolation valve', { pos: ['CLOSE', 'AUTO', 'OPEN'] });
    tg(R, 0.2, -0.09, 'packR', 'R PACK', 'Right air conditioning pack', { pos: ['OFF', 'AUTO', 'HIGH'] });
    this.annLight(R, 0.28, -0.09, 0.036, 0.012, ['DUAL', 'BLEED'], AMBER, () => this.S('apuBleed') > 0 && !!this.sys?.apuAvail && ((run(0) && this.S('bleed1') > 0) || (run(1) && this.S('bleed2') > 0)));
    tg(R, 0.04, -0.18, 'bleed1', '1 BLEED', 'Engine 1 bleed');
    tg(R, 0.12, -0.18, 'apuBleed', 'APU BLEED', 'APU bleed');
    tg(R, 0.2, -0.18, 'bleed2', '2 BLEED', 'Engine 2 bleed');
    // ---- front half: anti-ice, lights, signs, interior lights
    sec(F, -0.35, 0.35, h - 0.02, 'WINDOW HEAT  ·  PROBE HEAT  ·  ANTI-ICE');
    ([[-0.33, 'wheatL2', 'L SIDE'], [-0.28, 'wheatL1', 'L FWD'], [-0.23, 'wheatR1', 'R FWD'], [-0.18, 'wheatR2', 'R SIDE']] as const).forEach(([x, id, name]) => {
      this.annLight(F, x, h - 0.05, 0.03, 0.011, ['ON'], GREEN, () => this.S(id) > 0);
      tg(F, x, h - 0.095, id, name, `Window heat ${name}`);
    });
    tg(F, -0.11, h - 0.095, 'probeA', 'PROBE A', 'Probe heat A');
    tg(F, -0.06, h - 0.095, 'probeB', 'PROBE B', 'Probe heat B');
    this.annLight(F, 0.03, h - 0.05, 0.036, 0.011, ['VALVE', 'OPEN'], BLUE, () => this.S('wingAI') > 0);
    tg(F, 0.03, h - 0.095, 'wingAI', 'WING ANTI-ICE', 'Wing anti-ice');
    for (const i of [1, 2]) {
      const x = i === 1 ? 0.12 : 0.19, id = 'engAI' + i;
      this.annLight(F, x, h - 0.05, 0.036, 0.011, ['COWL VALVE', 'OPEN'], BLUE, () => this.S(id) > 0 && run(i - 1));
      tg(F, x, h - 0.095, id, `ENG ${this.side(i - 1)}`, `Engine ${i} anti-ice`);
    }
    sec(F, -0.35, 0.35, h - 0.145, 'LIGHTS');
    tg(F, -0.32, h - 0.19, 'lt.landL', 'LANDING L', 'Left landing light');
    tg(F, -0.25, h - 0.19, 'lt.landR', 'LANDING R', 'Right landing light');
    tg(F, -0.18, h - 0.19, 'lt.turnoff', 'RWY TURNOFF', 'Runway turnoff lights');
    tg(F, -0.11, h - 0.19, 'lt.taxi', 'TAXI', 'Taxi light');
    tg(F, -0.03, h - 0.19, 'lt.logo', 'LOGO', 'Logo lights');
    tg(F, 0.04, h - 0.19, 'lt.nav', 'POSITION', 'Position lights (steady, off, strobe and steady)', { pos: ['STEADY', 'OFF', 'STROBE & STEADY'], map: [[1, 0, 2], [1, 0, 2]] });
    tg(F, 0.12, h - 0.19, 'lt.beacon', 'ANTI COLLISION', 'Anti-collision light (beacon)');
    tg(F, 0.2, h - 0.19, 'lt.wing', 'WING', 'Wing lights');
    sec(F, -0.35, 0.35, -0.1, 'SIGNS  ·  INTERIOR LIGHTS');
    tg(F, -0.32, -0.15, 'nosmoke', 'NO SMOKING', 'No smoking signs', { pos: ['OFF', 'AUTO', 'ON'] });
    tg(F, -0.25, -0.15, 'seatbelt', 'FASTEN BELTS', 'Fasten belts signs', { pos: ['OFF', 'AUTO', 'ON'] });
    const exitGuard = this.guard(F, -0.17, -0.14, 0.022, 0.036, { id: 'ovh.exitGuard', label: T('Emergency exit lights guard') });
    lbl(F, -0.17, -0.128, 'EMER EXIT');
    this.toggle(F, -0.17, -0.16, { id: 'ovh.emerExit', label: T('Emergency exit lights (off, armed, on)'), stops: 3, guardedBy: exitGuard, ...this.sw('emerExit'), text: (q) => ['OFF', 'ARMED', 'ON'][q] ?? '' });
    this.annLight(F, -0.17, -0.2, 0.036, 0.011, ['NOT ARMED'], AMBER, () => this.S('emerExit') !== 1);
    tg(F, -0.07, -0.15, 'lt.dome', 'DOME', 'Dome light');
    lbl(F, 0.0, -0.13, 'PANEL'); this.knob(F, 0.0, -0.15, { id: 'ovh.dim.panel', label: T('Panel lighting'), size: 0.008, ...this.sw('dim.panel') });
    lbl(F, 0.07, -0.13, 'FLOOD'); this.knob(F, 0.07, -0.15, { id: 'ovh.dim.flood', label: T('Flood lights'), size: 0.008, ...this.sw('dim.flood') });
    F.text(0.24, -0.2, this.name, 0.0026, { color: '#d4d6d2', weight: 800, glow: false });
    for (const P of [F, R]) for (const [sx, sy] of [[-0.35, h - 0.008], [0.35, h - 0.008], [-0.35, -h + 0.008], [0.35, -h + 0.008]]) P.screw(sx, sy, 0.0026);
  }

  // ------------------------------------------------------------ pedestal
  private pedestal() {
    const k = this.k;
    const qf: V3 = [0, -0.16, 16.2], qr: V3 = [0, -0.19, 15.72], qv = norm([0, qf[1] - qr[1], qf[2] - qr[2]]), ql = Math.hypot(qf[1] - qr[1], qf[2] - qr[2]);
    const Q = this.panel('quadrant', mul(add(qf, qr), 0.5), [1, 0, 0], qv, 0.4, ql, this.st.ped, 2400);
    const af: V3 = [0, -0.195, 15.71], ar: V3 = [0, -0.3, 15.0], av = norm([0, af[1] - ar[1], af[2] - ar[2]]), al = Math.hypot(af[1] - ar[1], af[2] - ar[2]);
    const A = this.panel('aft', mul(add(af, ar), 0.5), [1, 0, 0], av, 0.4, al, this.st.ped, 2200);
    const D = k.to('ckDark');
    for (const s of [-1, 1]) {
      const x = s * 0.2;
      D.quad([x, qf[1], qf[2]], [x, qr[1], qr[2]], [x, FL, qr[2]], [x, FL, qf[2]], [s, 0, 0]);
      D.quad([x, af[1], af[2]], [x, ar[1], ar[2]], [x, FL, ar[2]], [x, FL, af[2]], [s, 0, 0]);
    }
    D.quad([-0.2, ar[1], ar[2]], [0.2, ar[1], ar[2]], [0.2, FL, ar[2]], [-0.2, FL, ar[2]], [0, 0, -1]);
    D.quad([-0.2, qr[1], qr[2]], [0.2, qr[1], qr[2]], [0.2, af[1], af[2]], [-0.2, af[1], af[2]], [0, 0.3, -1]);
    this.quadrant(Q, ql);
    for (const i of [0, 1]) this.cdu(A, i ? 0.095 : -0.095, al / 2 - 0.02 - CDU.h / 2, i);
    const y1 = al / 2 - 0.06 - CDU.h - 0.035;
    this.vhf(A, -0.095, y1, 'COM');
    this.vhf(A, 0.095, y1, 'NAV1');
    this.vhf(A, -0.095, y1 - 0.08, 'NAV2');
    A.text(0.095, y1 - 0.08, this.name, 0.003, { color: '#d4d6d2', weight: 800, glow: false });
    this.firePanel(A, y1 - 0.18);
  }
  /** Thrust levers (one thrust setting in the simulation: both move together), speed brake, flaps, start levers, trim wheels. */
  private quadrant(Q: Panel, ql: number) {
    const txt = (x: number, y: number, s: string, sz = 0.0019) => Q.text(x, y, s, sz, { color: LAB });
    const slot = (x: number, y0: number, y1: number) => Q.rect(x, (y0 + y1) / 2, 0.008, y1 - y0, { fill: '#050505' });
    const py = 0.06;
    // Thrust levers
    const four = this.def.spec.engines > 2, xs = four ? [-0.066, -0.022, 0.022, 0.066] : [-0.035, 0.035], gw = four ? 0.018 : 0.03;
    for (const x of xs) slot(x, py - 0.07, py + 0.08);
    const tlGrip = (q: Kit, top: V3) => {
      q.to('ckBlack').drum([top[0] - gw, top[1], top[2]], [top[0] + gw, top[1], top[2]], [[0, 0.012], [0.2, 0.016], [0.8, 0.016], [1, 0.012], [1, 0]], 14);
      q.to('ckGrey').box(top[0], top[1] - 0.004, top[2] - 0.016, gw, 0.008, 0.004);
    };
    for (const [i, x] of xs.entries()) this.slotLever(Q, x, py, { id: 'tl' + (i + 1), label: T(four ? 'Thrust lever {0} (the four levers move together)' : 'Thrust lever {0} (both levers move together)', i + 1), stops: 0, get: () => this.tel?.throttle ?? 0, set: (v) => this.bus?.throttle(v), step: (d) => this.bus?.throttle(clamp01((this.tel?.throttle ?? 0) + d * 0.05)), text: (v) => `${Math.round(v * 100)} %`, len: 0.2, a0: -0.5, a1: 0.55, depth: 0.08, grip: tlGrip, r: 0.035, rate: 10 });
    txt(0, py + 0.1, 'FORWARD THRUST', 0.0017); txt(0, py - 0.085, 'IDLE', 0.0017);
    // Speed brake: down, armed, flight detent, up
    slot(-0.13, py - 0.06, py + 0.06);
    txt(-0.13, py + 0.09, 'SPEED BRAKE', 0.0017);
    [['DOWN', 0.055], ['ARMED', 0.035], ['FLIGHT DETENT', -0.01], ['UP', -0.055]].forEach(([s, y]) => txt(-0.17, py + (y as number), s as string, 0.0013));
    const sbGrip = (q: Kit, top: V3) => { q.to('ckGrey').box(top[0], top[1] - 0.006, top[2], 0.05, 0.014, 0.016); q.to('ckWhite').box(top[0], top[1] + 0.002, top[2], 0.044, 0.003, 0.01); };
    this.slotLever(Q, -0.13, py, { id: 'speedBrake', label: T('Speed brake lever (down, armed, flight detent, up)'), stops: 4,
      get: () => { const out = (this.tel?.spoilers ?? 0) > 0.5; return out ? (this.spb >= 2 ? this.spb : 3) : this.sys?.spoilerArm ? 1 : 0; },
      set: (v) => { this.spb = v; if (this.sys) this.sys.spoilerArm = v === 1; this.bus?.speedBrake(v >= 2); },
      text: (v) => ['DOWN', 'ARMED', 'FLIGHT DETENT', 'UP'][v] ?? '', len: 0.15, a0: 0.45, a1: -0.45, depth: 0.05, grip: sbGrip, r: 0.03, rate: 8 });
    // Flaps
    slot(0.13, py - 0.06, py + 0.06);
    txt(0.13, py + 0.09, 'FLAPS', 0.0019);
    FLAPS.forEach((s, j) => txt(0.165, py + 0.05 - j * 0.02, s, 0.0015));
    const flGrip = (q: Kit, top: V3) => { q.to('ckWhite').box(top[0], top[1] - 0.008, top[2], 0.04, 0.016, 0.012); q.to('ckWhite').box(top[0], top[1] - 0.008, top[2] - 0.01, 0.04, 0.008, 0.006); };
    const nSteps = () => Math.max(1, this.tel?.flapSteps ?? this.def.spec.flapSteps);
    this.slotLever(Q, 0.13, py, { id: 'flaps', label: T('Flap lever'), stops: FLAPS.length,
      get: () => (this.flapCmd >= 0 ? this.flapCmd : Math.round(((this.tel?.flaps ?? 0) * (FLAPS.length - 1)) / nSteps())),
      set: (v) => { this.flapCmd = v; this.flapT = 0; this.bus?.flaps(Math.round((v * nSteps()) / (FLAPS.length - 1))); },
      text: (v) => FLAPS[v] ?? '', len: 0.15, a0: 0.5, a1: -0.5, depth: 0.05, grip: flGrip, r: 0.03, rate: 8 });
    // Start levers, aft of the thrust levers
    txt(0, -0.07, 'START LEVERS', 0.0017); txt(0.075, -0.1, 'IDLE', 0.0014); txt(0.075, -0.145, 'CUTOFF', 0.0014);
    const slGrip = (q: Kit, top: V3) => { q.to('ckRed').box(top[0], top[1] - 0.006, top[2], 0.016, 0.02, 0.026); q.to('ckBlack').box(top[0], top[1] - 0.019, top[2], 0.012, 0.008, 0.02); };
    for (const [i, x] of [[0, -0.03], [1, 0.03]] as const) {
      slot(x, -0.15, -0.095);
      this.slotLever(Q, x, -0.12, { id: 'start' + (i + 1), label: T('Engine {0} start lever (idle, cutoff)', this.side(i)), stops: 2, get: () => this.S('lever' + (i + 1)),
        set: (v) => { if (v && this.fire[i]) { this.bus?.say('Engine fire switch pulled: fuel shut off', true); return; } this.sys?.set('lever' + (i + 1), v); },
        text: (v) => (v ? 'IDLE' : 'CUTOFF'), len: 0.06, a0: -0.5, a1: 0.25, depth: 0.02, grip: slGrip, r: 0.022, rate: 10 });
    }
    // Parking brake
    txt(-0.14, -0.1, 'PARKING BRAKE', 0.0015);
    const pbGrip = (q: Kit, top: V3) => q.to('ckRed').box(top[0], top[1], top[2], 0.03, 0.01, 0.012);
    this.slotLever(Q, -0.14, -0.14, { id: 'park', label: T('Parking brake'), stops: 2, get: () => (this.tel?.parkingBrake ? 1 : 0), set: (v) => this.bus?.parkingBrake(v > 0), text: (v) => (v ? T('set') : T('released')), len: 0.05, a0: -0.3, a1: 0.5, depth: 0.015, grip: pbGrip, r: 0.022, rate: 10 });
    // Stabilizer trim wheels in the sides of the quadrant
    for (const s of [-1, 1]) {
      const c = Q.at(s * 0.212, 0.0, 0.05);
      const node = this.part('TrimWheel' + s, c, (q) => {
        q.to('ckBlack').drum([-0.011, 0, 0], [0.011, 0, 0], [[0, 0.088], [1, 0.088], [1, 0]], 36);
        for (let j = 0; j < 8; j++) { const r = (j / 8) * Math.PI * 2; q.to('ckWhite').beam([-0.0115, Math.cos(r) * 0.07, Math.sin(r) * 0.07], [-0.0115, Math.cos(r) * 0.086, Math.sin(r) * 0.086], 0.004, 0.0015); q.to('ckWhite').beam([0.0115, Math.cos(r) * 0.07, Math.sin(r) * 0.07], [0.0115, Math.cos(r) * 0.086, Math.sin(r) * 0.086], 0.004, 0.0015); }
        q.to('ckMetal').drum([s * 0.011, 0, 0], [s * 0.03, 0, 0.0], [[0, 0.008], [1, 0.006], [1, 0]], 8);
      });
      this.follow(node, (nd) => { nd.rotation.x = this.trimSpin; });
      this.add({ id: s < 0 ? 'trimWheel1' : 'trimWheel2', label: T('Stabilizer trim wheel (up: nose up)'), kind: 'wheel', p: Q.at(s * 0.212, 0.0, -0.035), r: 0.045, stops: 0, get: () => this.trimSpin, set: () => undefined,
        step: (d) => { this.bus?.trim(d * 0.004); this.trimSpin -= d * 0.7; if (this.tel?.ap.on) this.bus?.ap.disconnect(); }, text: () => T('nose up / nose down') });
    }
    txt(0, -ql / 2 + 0.015, 'STAB TRIM', 0.0016);
  }
  /** One CDU: screen, line select keys, function keys and the keyboard, all working; brightness knob, lights. */
  private cdu(Base: Panel, x: number, y: number, i: number) {
    Base.holes.push([x, y, CDU.w, CDU.h]);
    const M = this.panel('cdu' + (i + 1), Base.at(x, y, -0.008), Base.u, Base.v, CDU.w, CDU.h, this.st.unit, 3400);
    this.sidesOf(M, 0.008, 'ckBezel');
    const f = this.fms[i], ctx = (): FmsCtx => ({ bus: this.bus, t: this.tel, efis: this.efis[i], sys: this.sys });
    this.screen('cdu' + (i + 1), M, 0, CDU.sy, CDU.sw, CDU.sh, 480, 384, (c) => f.draw(c, 480, 384, ctx()), { hz: 5, bezel: 0.004, depth: -0.003, on: () => this.dc, bright: () => f.bright });
    const keys = cduKeys('boeing').map((q) => {
      this.cap(M, q.x, q.y, q.w, q.h, 0.003, 'ckBezel');
      M.rect(q.x, q.y, q.w, q.h, { fill: '#50575d' });
      if (q.lsk) M.line([[q.x - q.w * 0.3, q.y], [q.x + q.w * 0.3, q.y]], LAB, 0.0008);
      else {
        const words = q.label.split(' '), sz = q.label.length <= 2 ? 0.0034 : words.length > 1 ? 0.0016 : q.label.length <= 4 ? 0.0021 : 0.0016;
        if (words.length > 1) words.forEach((w2, j) => M.text(q.x, q.y + (0.5 - j) * 0.0034, w2, sz, { color: LAB }));
        else M.text(q.x, q.y, q.label, sz, { color: LAB });
      }
      return { x: q.x, y: q.y, w: q.w, h: q.h, label: q.lsk ? `LSK ${q.k}` : q.label, press: () => { f.key(q.k, ctx()); this.bus?.sound('click'); } };
    });
    this.keypad(M, 0, 0, CDU.w, CDU.h, 'cdu' + (i + 1), i ? T('CDU 2') : T('CDU 1'), keys);
    // Execute light over the EXEC key, message light, brightness
    const ex = cduKeys('boeing').find((q) => q.k === 'EXEC');
    if (ex) this.annLight(M, ex.x, ex.y + ex.h / 2 + 0.0016, ex.w * 0.7, 0.0018, [''], GREEN, () => !!f.mod);
    this.annLight(M, -0.06, -0.012, 0.011, 0.008, ['MSG'], AMBER, () => !!f.msg);
    this.knob(M, 0.06, 0.104, { id: `cdu${i + 1}.brt`, label: T('CDU {0} brightness', i + 1), size: 0.004, get: () => clamp01((f.bright - 0.1) / 1.1), set: (q) => { f.bright = 0.1 + q * 1.1; } });
    M.text(0.06, 0.112, 'BRT', 0.0013, { color: LAB });
  }
  /** VHF radio panel: active and standby frequencies, transfer switch, frequency knobs. COM 1 is the radio of the game. */
  private vhf(Base: Panel, x: number, y: number, which: 'COM' | 'NAV1' | 'NAV2') {
    const w = 0.17, h = 0.07, id = which.toLowerCase();
    Base.holes.push([x, y, w, h]);
    const R = this.panel('vhf.' + id, Base.at(x, y, -0.006), Base.u, Base.v, w, h, this.st.unit, 3200);
    this.sidesOf(R, 0.006, 'ckBezel');
    const n = which === 'NAV2' ? 1 : 0, nav = this.nav[n];
    const pair = (): [number, number] => (which === 'COM' ? [this.bus?.com.tuned() ?? 118.1, this.comSby] : [nav[0], nav[1]]);
    R.text(0, 0.03, which === 'COM' ? 'VHF COMM 1' : `VHF NAV ${n + 1}`, 0.0022, { color: LAB, weight: 700 });
    this.screen('vhf.' + id, R, -0.01, 0.008, 0.12, 0.024, 480, 96, (c) => { const [a, s] = pair(); drawVhf(c, 480, 96, a, s, which === 'COM' ? 3 : 2); }, { hz: 4, bezel: 0.003, depth: -0.002, on: () => this.dc });
    R.text(-0.04, -0.012, 'ACTIVE', 0.0014, { color: LAB }); R.text(0.02, -0.012, 'STANDBY', 0.0014, { color: LAB });
    const tune = (d: number, mhz: boolean) => {
      if (which === 'COM') { const f = this.comSby, step = mhz ? 1 : 0.025; let g = f + d * step; if (g < 118) g = 136.975; if (g > 136.975) g = 118; this.comSby = Math.round(g * 1000) / 1000; }
      else { const step = mhz ? 1 : 0.05; let g = nav[1] + d * step; if (g < 108) g = 117.95; if (g > 117.95) g = 108; nav[1] = Math.round(g * 100) / 100; }
    };
    this.dual(R, 0.065, -0.022, { outer: { id: `vhf.${id}.mhz`, label: T('{0} standby frequency (MHz)', which === 'COM' ? 'VHF COMM 1' : `VHF NAV ${n + 1}`), step: (d) => tune(d, true) }, inner: { id: `vhf.${id}.khz`, label: T('{0} standby frequency (kHz)', which === 'COM' ? 'VHF COMM 1' : `VHF NAV ${n + 1}`), step: (d) => tune(d, false) } });
    this.toggle(R, -0.01, -0.024, { id: `vhf.${id}.xfer`, label: T('Transfer: standby frequency becomes active'), stops: 2, spring: 0, momentary: [1], get: () => 0, set: (q) => { if (q) this.xfer(which); }, text: () => 'TFR' });
    R.text(-0.01, -0.006, 'TFR', 0.0014, { color: LAB });
  }
  private xfer(which: 'COM' | 'NAV1' | 'NAV2') {
    if (which !== 'COM') { const n = which === 'NAV2' ? 1 : 0, nv = this.nav[n]; [nv[0], nv[1]] = [nv[1], nv[0]]; this.fms[0].nav[n] = this.fms[1].nav[n] = nv[0]; return; }
    const bus = this.bus;
    if (!bus) return;
    const act = bus.com.tuned(), sby = this.comSby;
    if (bus.com.tune(sby)) this.comSby = act;
    else { this.comSby = act; bus.say('No station on this frequency here', true); }
  }
  /** Engine and APU fire switches: pulled, they shut off the fuel; lit red on a fire. */
  private firePanel(A: Panel, y: number) {
    A.text(0, y + 0.05, 'FIRE PROTECTION', 0.0022, { color: LAB, weight: 700 });
    ([[-0.12, 0, `ENG ${this.side(0)}`], [0, 2, 'APU'], [0.12, 1, `ENG ${this.side(1)}`]] as [number, number, string][]).forEach(([x, i, name]) => {
      const pos = (v: number): V3 => A.at(x, y, -v * 0.03);
      const node = this.part('FireSw' + i, pos(0), (q) => {
        q.to('ckMetal').beam([0, 0, 0], mul(A.n, 0.018), 0.008, 0.008);
        const c = mul(A.n, 0.024);
        q.to(i === 2 ? 'ckRed' : 'ckRed').beam(add(c, mul(A.u, -0.03)), add(c, mul(A.u, 0.03)), 0.016, 0.018);
      });
      this.lever(node, { id: 'fire' + (i === 2 ? 'Apu' : i + 1), label: i === 2 ? T('APU fire switch (pull: fuel shut off)') : T('Engine {0} fire switch (pull: fuel shut off)', this.side(i)), kind: 'pull', stops: 2, get: () => this.fire[i],
        set: (v) => { this.fire[i] = v; if (v) { if (i === 2) this.sys?.set('apu', 0); else this.sys?.set('lever' + (i + 1), 0); } },
        text: (v) => (v ? T('pulled') : T('in')), handle: (v) => add(pos(v), mul(A.n, 0.024)), pose: (nd, v) => { const p = pos(v); nd.position.set(p[0], p[1], p[2]); }, r: 0.028, rate: 10 });
      A.text(x, y - 0.026, name, 0.002, { color: LAB });
      this.annLight(A, x, y + 0.028, 0.044, 0.01, [i === 2 ? 'APU FIRE' : `${name} OVHT`], RED, () => (i < 2 ? this.engs(i).some((j) => !!this.sys?.eng[j]?.fire) : false));
    });
  }

  // ------------------------------------------------------------ control wheels, pedals, consoles
  private wheels() {
    for (const s of [-1, 1]) {
      const x = s * XS, i = s < 0 ? 1 : 2;
      const w = this.column(x, FL, 16.08, 0.13);
      this.onPart(w, [s * -0.19, 0.06, -0.06], { id: 'apDisc' + i, label: T('Autopilot disconnect'), act: () => { if (this.tel?.ap.on) this.bus?.ap.disconnect(); } });
      this.onPart(w, [s * 0.19, 0.06, -0.06], { id: 'ptt' + i, label: T('Push to talk (air traffic control)'), act: () => this.bus?.press('radio') });
      this.onPart(w, [s * 0.165, 0.12, -0.05], { id: 'trimUp' + i, label: T('Stabilizer trim: nose up (hold)'), act: () => { this.trimHeld = 1; if (this.tel?.ap.on) this.bus?.ap.disconnect(); }, release: () => { this.trimHeld = 0; }, r: 0.008 });
      this.onPart(w, [s * 0.165, 0.1, -0.05], { id: 'trimDn' + i, label: T('Stabilizer trim: nose down (hold)'), act: () => { this.trimHeld = -1; if (this.tel?.ap.on) this.bus?.ap.disconnect(); }, release: () => { this.trimHeld = 0; }, r: 0.008 });
      this.pedals(x, 16.2, FL + 0.06);
    }
    this.tiller(-0.95, 0.0, 15.85);
  }
  private consoles() {
    for (const s of [-1, 1]) this.sideConsole(s, this.wallW, 0.82, 0, FL, [14.8, 15.1, 15.4, 15.7, 16.0, 16.15], { front: 15.6 });
  }

  // ------------------------------------------------------------ every frame
  private frame(dt: number, t: Telemetry) {
    const dc = this.dc;
    this.light.integ = dc ? this.S('dim.panel') : 0;
    this.light.flood = dc ? this.S('dim.flood') : 0;
    this.light.dome = dc && this.S('lt.dome') ? 1 : 0;
    this.light.storm = 0;
    this.light.ann = dc ? (this.S('ann') === 0 ? 0.5 : 1) : 0.12;
    if (this.flapCmd >= 0 && (Math.round((t.flaps * (FLAPS.length - 1)) / Math.max(1, t.flapSteps)) === this.flapCmd || (this.flapT += dt) > 25)) { this.flapCmd = -1; this.flapT = 0; }
    if (this.gearCmd >= 0 && (Math.abs(t.gear - this.gearCmd) < 0.01 || (this.gearT += dt) > 20)) this.gearCmd = -1;
    if (!t.ap.on && !this.fdMan) { this.fdLat = 'ROL'; this.fdVert = 'PIT'; }
    if (!t.ap.on && !this.fdMan) this.vnav = false;
    // Autothrottle only with the arm switch; the disengage bar keeps the autopilot off
    if (t.ap.at && !this.atArm) this.bus?.ap.autothrust();
    if (t.ap.on && this.apBar) this.bus?.ap.disconnect();
    // Cautions acknowledged come back when their cause has gone and returns
    for (const q of this.six) if (!q.cond()) this.acked.delete(q.n);
    // The trim wheels spin with the electric trim
    if (this.trimHeld && dc) this.trimSpin -= this.trimHeld * dt * 6;
    // The speed brake lever follows the simulation once the spoilers are stowed
    if (this.spb >= 2 && t.spoilers < 0.5 && !this.sys?.spoilerArm) this.spb = 0;
    this.common(dt, t);
  }
}
