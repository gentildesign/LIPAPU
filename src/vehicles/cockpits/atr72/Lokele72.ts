import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { T } from '@/core/i18n';
import { clamp, clamp01, lerp } from '@/core/math';
import type { Telemetry } from '@/core/types';
import { add, mul, norm, type Kit, type V3 } from '@/engine/Geo';
import { live } from '@/game/state';
import { settings } from '@/settings/SettingsManager';
import type { VehicleDef } from '../../catalog';
import type { ModelBuilder } from '../../models/common';
import type { Dims } from '../../models/shapes';
import type { Palette, Panel } from '../core/Cockpit';
import { AMBER, BLUE, GREEN, RED, WHITE } from '../core/controls';
import { DEG, drawNd, drawPfd, FT, KT, RAD } from '../liner/efis';
import { CDU, cduKeys, Fms, type FmsCtx } from '../liner/fms';
import { Liner, type PbOpt } from '../liner/Liner';
import { drawAirspeed, drawAltimeter, drawVertical } from '../liner/rounds';
import { drawClock, drawEwd, drawIesi, drawRms, drawSysPage, MFD_PAGES, PWR_MGT } from './displays';

const PAL: Palette = { panel: '#3e444b', dark: '#1b1e21', frame: '#80868c', trim: '#b7b2a8', seat: '#2b3442', cloth: '#56606d', floor: '#34373b', knob: '#17191b', label: '#eeeeea', glow: [0.86, 0.92, 1] };
/** Floor, seat track (half distance between the seats), eye height and station. */
const FL = -0.8, XS = 0.45, EY = 0.43, EZ = 9.42;
const RANGES = [10, 20, 40, 80, 160, 320];
/** Power lever positions: reverse, ground idle, flight idle; above flight idle the lever sets the power. */
const PL_GI = 0.12, PL_FI = 0.2, PL_REV = 0.08;
const LAB = '#e9ebe8';
/** Push-button of the overhead panel: place, switch, name on the panel, spoken name, legends. */
type Pb = [number, string, string, string, PbOpt?];
/** Light grey panels and tan leather of the single-engine aircraft. */
export const TAN: Palette = { panel: '#5b5e60', dark: '#24262a', frame: '#8e9296', trim: '#aa9f8b', seat: '#7a5a3c', cloth: '#a9855c', floor: '#4a4038', knob: '#17191b', label: '#f4f2ec', glow: [1, 0.95, 0.84] };

/**
 * Lokele 72: twin turboprop regional airliner, glass cockpit of five portrait displays (in the manner of the 72-600).
 * Flight guidance on the glareshield, overhead panel of the systems, power and condition levers on the pedestal,
 * two MCDUs and the radio management panels, control wheels, pedals and the nose wheel tiller.
 */
export class Lokele72 extends Liner {
  private readonly fms: [Fms, Fms];
  private yd = false;
  private fdMan = false;
  private fdLat: 'ROL' | 'HDG' | 'NAV' = 'ROL';
  private fdVert: 'PIT' | 'ALT' | 'VS' | 'IAS' = 'PIT';
  private readonly crs: [number, number] = [0, 0];
  private readonly mfd: [number, number] = [0, 0];
  /** Display brightness: PFD 1, MFD 1, EWD, MFD 2, PFD 2. */
  private readonly bright = [0.9, 0.9, 0.9, 0.9, 0.9];
  private iesiHpa = 1013;
  private readonly chr: [number, number] = [-1, -1];
  private readonly rmsSel: [number, number] = [0, 0];
  private readonly comSby: [number, number] = [121.5, 118.7];
  private readonly nav: [[number, number], [number, number]] = [[113.1, 110.3], [112.7, 108.9]];
  private rev = false;
  private flapCmd = -1;
  private gearCmd = -1;
  private flapT = 0;
  private gearT = 0;

  /** Single-engine aircraft: one power lever, one condition lever, one fire handle, both generators on the engine. */
  private readonly one: boolean;
  private readonly es: number[];

  constructor(b: ModelBuilder, D: Dims, home: TransformNode, def: VehicleDef, pal: Palette = PAL) {
    super(b, D, home, def, pal);
    this.one = def.spec.engines === 1;
    this.es = this.one ? [0] : [0, 1];
    this.fms = [new Fms('atr', def.spec.ceiling), new Fms('atr', def.spec.ceiling)];
    this.efis[0].range = this.efis[1].range = 20;
    const E: V3 = [-XS, EY, EZ];
    this.views.push(
      { id: 'pilot', label: 'Pilot seat', eye: E, yaw: 0, pitch: 0.13, fov: 1 },
      { id: 'copilot', label: 'Co-pilot seat', eye: [XS, EY, EZ], yaw: 0, pitch: 0.13, fov: 1 },
      { id: 'panel', label: 'Instrument panel', eye: [-0.1, 0.22, 9.5], yaw: 0, pitch: 0.12, fov: 0.92 },
      { id: 'pfd', label: 'Primary flight display', eye: [-0.47, 0.12, 9.73], yaw: 0, pitch: 0.06, fov: 0.42 },
      { id: 'glare', label: 'Glareshield: flight guidance and EFIS panels', eye: [0, 0.4, 9.42], yaw: 0, pitch: 0.2, fov: 0.95 },
      { id: 'pedestal', label: 'Pedestal: power levers, MCDU, radios', eye: [-0.1, 0.34, 9.28], yaw: 0, pitch: 1.05, fov: 0.95 },
      { id: 'overhead', label: 'Overhead panel', eye: [-0.06, 0.42, 8.95], yaw: 0, pitch: -0.95, fov: 1.05 },
    );
    this.shell();
    for (const s of [-1, 1]) this.crewSeat(s * XS, 9.62, FL, -s);
    this.mainPanel();
    this.glareshield();
    this.overhead();
    this.pedestal();
    this.wheels();
    this.consoles();
    this.finish();
    this.lights([0, 1.0, 8.85], [0, 0.6, 9.8]);
    this.anim((dt, t) => this.frame(dt, t));
  }

  // ------------------------------------------------------------ shell
  private shell() {
    const D = this.D, inset = 0.045;
    const W = (y: number, z: number) => { const a = D.at(z), h = a.h - inset, q = clamp(Math.abs(y - a.y) / h, 0, 1); return Math.max(0.12, (a.w - inset) * Math.pow(1 - Math.pow(q, a.e), 1 / a.e)); };
    const top = (z: number) => { const a = D.at(z); return a.y + a.h - inset; };
    this.wallW = W;
    this.cab({
      floor: FL, back: 8.45, W, top,
      ws: { yb: 0.32, zb0: 10.6, zbc: 10.26, yt: 0.84, zt0: 10.1, ztc: 9.86, post: 0.032 },
      side: [{ z1: 9.5, ys: 0.3, yt: 0.8 }, { z0: 9.42, z1: 9.02, ys: 0.34, yt: 0.72 }],
      glare: { y: 0.3, z: 10.043 },
    });
    // Sliding window handle, sun visors folded against the roof
    const k = this.k;
    for (const s of [-1, 1]) {
      k.to('ckMetal').beam([s * (W(0.55, 9.56) - 0.03), 0.5, 9.56], [s * (W(0.62, 9.56) - 0.03), 0.62, 9.56], 0.016, 0.02);
      k.to('ckLiningD').box(s * 0.3, 0.872, 9.72, 0.3, 0.008, 0.12);
    }
  }
  private wallW: (y: number, z: number) => number = () => 1;

  // ------------------------------------------------------------ main instrument panel
  private mainPanel() {
    const lean = 0.2, v: V3 = [0, Math.cos(lean), Math.sin(lean)], o: V3 = [0, -0.03, 10.13];
    const at = (x: number, y: number): V3 => add(o, add([x, 0, 0], mul(v, y)));
    const L = this.panel('mainL', at(-0.5625, 0), [1, 0, 0], v, 0.415, 0.52, PAL.panel, 2600);
    const C = this.panel('mainC', at(0, 0), [1, 0, 0], v, 0.71, 0.52, PAL.panel, 2600);
    const R = this.panel('mainR', at(0.5625, 0), [1, 0, 0], v, 0.415, 0.52, PAL.panel, 2600);
    const k = this.k, W = this.wallW;
    // Panel edges to the walls, the knee panel under it and the forward bulkhead
    for (const s of [-1, 1]) {
      const P = s < 0 ? L : R, A = P.at(s * 0.2075, 0.26), B = P.at(s * 0.2075, -0.26);
      k.to('ckDark').quad(A, B, [s * (W(B[1], B[2] - 0.1) - 0.004), B[1], B[2] - 0.1], [s * (W(A[1], A[2] - 0.1) - 0.004), A[1], A[2] - 0.1], [-s, 0, -1]);
    }
    const knee: V3[][] = [];
    for (let i = 0; i <= 10; i++) { const u = -1 + i / 5; knee.push([at(u * 0.77, -0.26), [u * (W(-0.42, 10.22) - 0.005), -0.42, 10.22], [u * (W(FL + 0.01, 10.24) - 0.005), FL + 0.01, 10.24]]); }
    k.to('ckDark').loft(knee, { closed: false });
    // Five displays: PFD, MFD, EWD, MFD, PFD
    const du = (id: string, P: Panel, x: number, i: number, pw: number, ph: number, draw: (c: CanvasRenderingContext2D, t: Telemetry) => void, on: () => boolean) =>
      this.screen(id, P, x, 0.115, 0.152, 0.203, pw, ph, draw, { hz: i === 0 || i === 4 ? 15 : 7, bezel: 0.016, depth: -0.004, on, bright: () => 0.2 + this.bright[i] * 0.85 });
    const pfdOn = () => !!this.sys?.powered('pfd'), mfdOn = () => !!this.sys?.powered('mfd');
    du('pfd1', L, 0.0925, 0, 600, 800, (c, t) => this.pfd(c, t, 0), pfdOn);
    du('mfd1', C, -0.235, 1, 600, 800, (c, t) => this.mfdDraw(c, t, 0), mfdOn);
    du('ewd', C, 0, 2, 675, 900, (c, t) => drawEwd(c, 675, 900, t, this.sys, this.S('pwrMgt')), () => !!this.sys?.powered('ess'));
    du('mfd2', C, 0.235, 3, 600, 800, (c, t) => this.mfdDraw(c, t, 1), mfdOn);
    du('pfd2', R, -0.0925, 4, 600, 800, (c, t) => this.pfd(c, t, 1), mfdOn);
    // Brightness knobs under each display
    const names = ['PFD', 'MFD', 'EWD', 'MFD', 'PFD'];
    ([[L, 0.0925], [C, -0.235], [C, 0], [C, 0.235], [R, -0.0925]] as [Panel, number][]).forEach(([P, x], i) => {
      P.text(x + 0.045, -0.0225, `${names[i]} BRT`, 0.0021, { color: LAB });
      this.knob(P, x + 0.07, -0.03, { id: `du${i + 1}.brt`, label: T('{0} brightness', `${names[i]}${i === 2 ? '' : i < 2 ? ' 1' : ' 2'}`), size: 0.0065, get: () => this.bright[i], set: (q) => { this.bright[i] = q; } });
    });
    // Clocks and loudspeaker volumes, outboard
    for (const s of [-1, 1]) {
      const P = s < 0 ? L : R, x = s * 0.1125, i = s < 0 ? 0 : 1;
      P.text(x, 0.215, 'CLOCK', 0.0024, { color: LAB, weight: 700 });
      this.screen('clk' + i, P, x, 0.18, 0.06, 0.03, 320, 160, (c) => drawClock(c, 320, 160, live.clock, this.chr[i] < 0 ? -1 : (live.clock - this.chr[i]) * 3600), { hz: 2, bezel: 0.006, depth: -0.003, on: () => this.dc });
      this.button(P, x, 0.145, 0.016, 0.009, { id: 'chr' + (i + 1), label: T('Chronometer (start, stop and reset)'), mat: 'ckBezel', act: () => { this.chr[i] = this.chr[i] < 0 ? live.clock : -1; } });
      P.text(x, 0.132, 'CHR', 0.0019, { color: LAB });
      P.text(x, 0.065, 'LOUDSPEAKER', 0.0021, { color: LAB });
      this.knob(P, x, 0.04, { id: 'spk' + (i + 1), label: T('Loudspeaker volume: radio voice'), size: 0.008, get: () => settings.get().radioVolume, set: (q) => settings.set({ radioVolume: q }) });
      this.quickKeys(P, 0, -0.125, i, 1.05);
      P.text(0, -0.058, 'QUICK KEYS', 0.0034, { color: LAB, weight: 700 }); P.line([[-0.125, -0.058], [-0.03, -0.058]], LAB, 0.0005); P.line([[0.03, -0.058], [0.125, -0.058]], LAB, 0.0005);
      P.text(x, 0.005, 'WIPERS', 0.0024, { color: LAB, weight: 700 });
      this.rotary(P, x, -0.025, { id: 'wiper' + (i + 1), label: T('Windshield wipers (off, slow, fast)'), angles: [-0.8, 0, 0.8], labels: ['OFF', 'SLOW', 'FAST'], labelSize: 0.0022, size: 0.01, get: () => this.wipers, set: (q) => { this.wipers = q; }, text: (q) => ['OFF', 'SLOW', 'FAST'][q] ?? '' });
      P.text(0, -0.218, s < 0 ? 'CAPT' : 'F/O', 0.003, { color: '#c9ccc9', weight: 700, glow: false });
      for (const [sx, sy] of [[-0.19, 0.24], [0.19, 0.24], [-0.19, -0.24], [0.19, -0.24]]) P.screw(sx, sy, 0.0028);
    }
    // Standby instrument with its own altimeter setting
    C.text(-0.235, -0.052, 'STBY', 0.0021, { color: LAB });
    this.screen('iesi', C, -0.235, -0.105, 0.08, 0.08, 340, 340, (c, t) => drawIesi(c, 340, 340, t, this.iesiHpa), { hz: 12, bezel: 0.008, depth: -0.003, on: () => !!this.sys?.powered('stby') });
    this.encoder(C, -0.175, -0.135, { id: 'iesi.baro', label: T('Standby altimeter setting (push: standard)'), size: 0.006, step: (d) => { this.iesiHpa = clamp(this.iesiHpa + d, 945, 1050); }, press: () => { this.iesiHpa = 1013; }, text: () => `${Math.round(this.iesiHpa)} hPa` });
    // Landing gear lever and its lights
    this.gear(C, 0.27, -0.1);
    // Round standby dials
    this.dials3(C, -0.105);
    // Placards
    C.text(0, -0.2, this.def.name.toUpperCase(), 0.0034, { color: '#c9ccc9', weight: 800, glow: false });
    C.text(0, -0.215, `MAX OPERATING SPEED ${Math.round(this.def.spec.vMax * KT)} KT   GEAR EXT ${Math.round(this.def.spec.vMax * KT * 0.72)} KT`, 0.0016, { color: '#c9ccc9', glow: false });
  }
  /** Airspeed, altitude and vertical speed on dials of their own. */
  private dials3(P: Panel, y: number) {
    const vmo = this.def.spec.vMax * KT, d = 0.084;
    this.round('rdSpd', P, -0.1, y, d, (c, S, t) => drawAirspeed(c, S, t.ias * KT, vmo));
    this.round('rdAlt', P, 0, y, d, (c, S, t) => drawAltimeter(c, S, t.altitude * FT, this.iesiHpa));
    this.round('rdVs', P, 0.1, y, d, (c, S, t) => drawVertical(c, S, t.verticalSpeed * FT * 60));
  }
  private gear(P: Panel, x: number, y: number) {
    P.rect(x, y, 0.008, 0.09, { fill: '#08090a' });
    P.text(x, y + 0.055, 'LDG GEAR', 0.0022, { color: LAB, weight: 700 });
    P.text(x + 0.022, y + 0.035, 'UP', 0.0021, { color: LAB }); P.text(x + 0.024, y - 0.035, 'DOWN', 0.0021, { color: LAB });
    const pos = (v: number): V3 => P.at(x, y + 0.035 - v * 0.07, 0);
    const node = this.part('GearLever', pos(1), (q) => {
      q.to('ckMetal').beam([0, 0, 0], mul(P.n, 0.045), 0.006, 0.006);
      const c = mul(P.n, 0.05);
      q.to('ckWhite').drum(add(c, mul(P.u, -0.012)), add(c, mul(P.u, 0.012)), [[0, 0.01], [0.15, 0.014], [0.85, 0.014], [1, 0.01], [1, 0]], 16);
    });
    this.lever(node, { id: 'gear', label: T('Landing gear lever'), stops: 2, get: () => (this.gearCmd < 0 ? Math.round(this.tel?.gear ?? 1) : this.gearCmd), set: (v) => { if (v === 0 && this.tel?.onGround) { this.bus?.gear(false); return; } this.gearCmd = v; this.gearT = 0; this.bus?.gear(v === 1); }, text: (v) => (v ? T('down') : T('up')), handle: (v) => add(pos(v), mul(P.n, 0.05)), pose: (nd, v) => { const p = pos(v); nd.position.set(p[0], p[1], p[2]); }, r: 0.03, rate: 8 });
    // Three green, red while in transit
    const g = () => this.tel?.gear ?? 1;
    ['LH', 'NOSE', 'RH'].forEach((s, i) => this.annLight(P, x - 0.045, y + 0.03 - i * 0.02, 0.026, 0.015, [s, 'DOWN'], GREEN, () => g() > 0.98));
    this.annLight(P, x - 0.045, y - 0.032, 0.026, 0.013, ['UNLK'], RED, () => { const q = g(); return q > 0.02 && q < 0.98; });
  }

  // ------------------------------------------------------------ displays
  private pfd(c: CanvasRenderingContext2D, t: Telemetry, i: number) {
    const e = this.efis[i];
    drawPfd(c, 600, 800, t, 'atr', e, { spdMan: true, altMan: true, hdgMan: t.ap.lat === 'HDG', mach: false }, { valid: true, fdOn: e.fd && (t.ap.on || this.fdMan), apOn: t.ap.on, at: false, yd: this.yd });
  }
  private mfdDraw(c: CanvasRenderingContext2D, t: Telemetry, i: number) {
    const page = MFD_PAGES[this.mfd[i]] ?? 'ND';
    if (page === 'ND') drawNd(c, 600, 800, t, 'atr', this.efis[i], { crs: this.crs[i] });
    else drawSysPage(c, 600, 800, page, t, this.sys);
  }

  // ------------------------------------------------------------ glareshield: flight guidance and EFIS control panels
  private glareshield() {
    const lean = 0.35, v: V3 = [0, Math.cos(lean), Math.sin(lean)], o: V3 = [0, 0.265, 10.03];
    const at = (x: number): V3 => add(o, [x, 0, 0]);
    const G1 = this.panel('efcp1', at(-0.555), [1, 0, 0], v, 0.39, 0.075, '#25292d', 3000);
    const FG = this.panel('fgcp', at(0), [1, 0, 0], v, 0.72, 0.075, '#25292d', 3000);
    const G2 = this.panel('efcp2', at(0.555), [1, 0, 0], v, 0.39, 0.075, '#25292d', 3000);
    const k = this.k;
    // Underside of the glareshield, down to the top of the instrument panel, and its ends
    const b0 = add(o, mul(v, -0.0375)), mainTop: V3 = [0, -0.03 + 0.26 * Math.cos(0.2), 10.13 + 0.26 * Math.sin(0.2)];
    k.to('ckGlare').quad([-0.75, b0[1], b0[2]], [0.75, b0[1], b0[2]], [0.75, mainTop[1] + 0.002, mainTop[2] + 0.01], [-0.75, mainTop[1] + 0.002, mainTop[2] + 0.01], [0, -1, 0]);
    for (const s of [-1, 1]) k.to('ckGlare').quad([s * 0.75, b0[1], b0[2]], [s * 0.75, 0.3, 10.043], [s * 0.75, 0.32, 10.26], [s * 0.75, mainTop[1] + 0.002, 10.19], [s, 0, 0]);
    this.efcp(G1, 0);
    this.efcp(G2, 1);
    this.fgcp(FG);
  }
  /** EFIS control panel of one pilot: masters, map mode and range, baro, minimums, bearings, layers, MFD page. */
  private efcp(P: Panel, i: number) {
    const s = i ? -1 : 1, e = this.efis[i], X = (x: number) => s * x, side = i ? T('F/O') : T('Captain'), id = (n: string) => `efcp${i + 1}.${n}`, lab = (n: string) => `${side} — ${T(n)}`;
    this.masters(P, X(-0.165), 0.012, i + 1);
    const txt = (x: number, y: number, t: string, sz = 0.0018) => P.text(X(x), y, t, sz, { color: LAB });
    // Map mode and range
    txt(-0.12, 0.031, 'ND MODE');
    this.rotary(P, X(-0.12), -0.006, { id: id('mode'), label: lab('Navigation display mode'), angles: [-0.8, 0, 0.8], labels: ['ROSE', 'ARC', 'PLAN'], labelSize: 0.0016, size: 0.0075, get: () => ['ROSE', 'ARC', 'PLAN'].indexOf(e.nd), set: (q) => { e.nd = (['ROSE', 'ARC', 'PLAN'] as const)[q] ?? 'ARC'; } });
    txt(-0.075, 0.031, 'RANGE NM');
    this.rotary(P, X(-0.075), -0.006, { id: id('range'), label: lab('Map range'), angles: RANGES.map((_, j) => -1.25 + j * 0.5), labels: RANGES.map(String), labelSize: 0.0015, size: 0.0075, get: () => Math.max(0, RANGES.indexOf(e.range)), set: (q) => { e.range = RANGES[q] ?? 20; } });
    // Altimeter setting and minimums
    txt(-0.03, 0.031, 'BARO'); txt(-0.03, -0.031, 'PUSH STD', 0.0015);
    this.encoder(P, X(-0.03), -0.004, { id: id('baro'), label: lab('Altimeter setting (push: standard)'), size: 0.0075, step: (d) => { e.std = false; e.hpa = clamp(e.hpa + d, 945, 1050); }, press: () => { e.std = !e.std; }, text: () => (e.std ? 'STD' : `${Math.round(e.hpa)} hPa`) });
    txt(0.012, 0.031, 'MINIMUM'); txt(0.012, -0.031, 'PUSH RA/BARO', 0.0014);
    this.encoder(P, X(0.012), -0.004, { id: id('mins'), label: lab('Minimums (push: radio or baro)'), size: 0.0065, step: (d) => { e.mins = clamp(e.mins + d * 10, 0, e.radioMins ? 1000 : 5000); }, press: () => { e.radioMins = !e.radioMins; }, text: () => `${e.radioMins ? 'RA' : 'BARO'} ${e.mins} ft` });
    // Bearing needles
    txt(0.058, 0.031, 'BRG');
    for (const n of [0, 1]) {
      const key = n ? 'nav2' : 'nav1', x = 0.05 + n * 0.02;
      this.toggle(P, X(x), -0.006, { id: id(key), label: lab(n ? 'Bearing needle 2 (VOR / off / ADF)' : 'Bearing needle 1 (VOR / off / ADF)'), stops: 3, get: () => [1, 2, 0][e[key]] ?? 1, set: (q) => { e[key] = [2, 0, 1][q] ?? 0; }, text: (q) => ['ADF', 'OFF', 'VOR'][q] ?? '' });
      txt(x, -0.028, String(n + 1), 0.0016);
    }
    txt(0.06, 0.016, 'VOR', 0.0013); txt(0.06, -0.019, 'ADF', 0.0013);
    // Flight director, terrain, weather
    const pb = (y: number, n: string, key: 'fd' | 'terr' | 'wx', what: string) => {
      this.latch(P, X(0.1), y, { id: id(key), label: lab(what), w: 0.016, h: 0.0115, get: () => (e[key] ? 1 : 0), set: (q) => { e[key] = q > 0; }, top: () => ({ t: n, col: WHITE, on: this.dc }), bot: () => ({ t: '\u25ac', col: GREEN, on: this.dc && e[key] }), text: (q) => (q ? 'ON' : 'OFF') });
    };
    pb(0.021, 'FD', 'fd', 'Flight director'); pb(0, 'TERR', 'terr', 'Terrain on the map'); pb(-0.021, 'WX', 'wx', 'Weather radar on the map');
    // MFD page
    txt(0.15, 0.031, 'MFD');
    this.rotary(P, X(0.15), -0.006, { id: id('mfd'), label: lab('Multi-function display page'), angles: MFD_PAGES.map((_, j) => -1.25 + j * 0.5), labels: MFD_PAGES, labelSize: 0.0014, size: 0.0075, get: () => this.mfd[i], set: (q) => { this.mfd[i] = q; } });
  }
  /** Flight guidance control panel: courses, heading, modes, autopilot and yaw damper, pitch wheel, altitude. */
  private fgcp(P: Panel) {
    const t = () => this.tel, lab = (n: string) => `${T('Flight guidance')} — ${T(n)}`;
    const txt = (x: number, y: number, s: string, sz = 0.0019) => P.text(x, y, s, sz, { color: LAB });
    for (const [i, x] of [[0, -0.32], [1, 0.32]] as const) {
      txt(x, 0.03, `CRS ${i + 1}`);
      this.encoder(P, x, -0.004, { id: `fg.crs${i + 1}`, label: lab(i ? 'Course 2 (push: direct to the station)' : 'Course 1 (push: direct to the station)'), size: 0.0085, step: (d) => { this.crs[i] = (((this.crs[i] * DEG + d + 360) % 360) * RAD); }, press: () => { this.crs[i] = this.tel?.heading ?? 0; }, text: () => `${String(Math.round(((this.crs[i] * DEG) + 360) % 360) || 360).padStart(3, '0')}°` });
    }
    // Mode keys: printed legend, green bars when the mode is engaged
    const key = (x: number, name: string, what: string, act: () => void, on: () => boolean) => {
      const w = 0.026, h = 0.016, y = -0.006;
      this.cap(P, x, y, w, h, 0.004, 'ckBezel');
      P.rect(x, y, w, h, { fill: '#33383d' });
      txt(x, y - 0.001, name, 0.0024);
      this.annunciator(P, x, y + 0.0055, 0.014, 0.0022, () => (this.dc && on() ? '1' : '0'), (c, W, H, test) => { c.fillStyle = (this.dc && on()) || test ? '#4dff6a' : '#18231a'; c.fillRect(0, 0, W, H); }, 5000);
      this.keypad(P, x, y, w, h, `fg.${name.toLowerCase().replace(/\s/g, '')}`, lab(what), [{ x, y, w, h, label: name, press: act }]);
    };
    const a = () => t()?.ap;
    key(-0.27, 'NAV', 'Navigation mode (flight plan)', () => this.mode('NAV'), () => (a()?.on || this.fdMan) && this.fdLatNow() === 'NAV');
    key(-0.238, 'APP', 'Approach mode', () => this.mode('APP'), () => !!a()?.appr);
    txt(-0.185, 0.03, 'HDG');
    this.encoder(P, -0.185, -0.004, { id: 'fg.hdgSel', label: lab('Selected heading (push: present heading)'), size: 0.0085, step: (d) => this.hdgStep(d), press: () => this.bugTo('hdg', () => t()?.heading ?? 0), text: () => `${String(Math.round((((t()?.ap.hdg ?? 0) * DEG) + 360) % 360) || 360).padStart(3, '0')}°` });
    key(-0.14, 'HDG', 'Heading mode', () => this.mode('HDG'), () => (a()?.on || this.fdMan) && this.fdLatNow() === 'HDG');
    key(-0.085, 'AP', 'Autopilot', () => this.mode('AP'), () => !!a()?.on);
    key(-0.053, 'YD', 'Yaw damper', () => this.mode('YD'), () => this.yd);
    key(0.0, 'IAS', 'Airspeed hold on the elevator', () => this.mode('IAS'), () => (a()?.on || this.fdMan) && this.fdVertNow() === 'IAS');
    key(0.032, 'VS', 'Vertical speed mode', () => this.mode('VS'), () => (a()?.on || this.fdMan) && this.fdVertNow() === 'VS');
    key(0.064, 'ALT', 'Altitude hold', () => this.mode('ALT'), () => (a()?.on || this.fdMan) && this.fdVertNow() === 'ALT');
    // Pitch wheel: vertical speed or airspeed target
    txt(0.11, 0.03, 'PITCH');
    txt(0.11, 0.021, 'UP', 0.0016); txt(0.11, -0.03, 'DN', 0.0016);
    P.rect(0.11, -0.004, 0.012, 0.034, { fill: '#08090a' });
    const wAt = P.at(0.11, -0.004, 0.004);
    const wheel = this.part('PitchWheel', wAt, (q) => {
      q.to('ckKnob').drum(mul(P.u, -0.004), mul(P.u, 0.004), [[0, 0.014], [1, 0.014]], 24);
      for (let j = 0; j < 16; j++) { const r = (j / 16) * Math.PI * 2, d = add(mul(P.v, Math.cos(r) * 0.0142), mul(P.n, Math.sin(r) * 0.0142)); q.to('ckKnob').beam(add(d, mul(P.u, -0.004)), add(d, mul(P.u, 0.004)), 0.0012, 0.0012); }
    });
    let turn = 0;
    this.add({ id: 'fg.pitch', label: lab('Pitch wheel: vertical speed or airspeed target'), kind: 'wheel', p: P.at(0.11, -0.004, -0.009), r: 0.014, stops: 0, get: () => turn, set: () => undefined,
      step: (d) => { turn += d; this.pitchWheel(d); }, text: () => { const q = t(); return q?.ap.vert === 'FLCH' ? `${Math.round(q.ap.spd * KT)} kt` : `${Math.round(((q?.ap.vs ?? 0) * FT * 60) / 100) * 100} ft/min`; } });
    this.follow(wheel, (nd) => { nd.rotation.x = turn * 0.2; });
    // Selected altitude
    txt(0.17, 0.03, 'ALT SEL');
    this.dual(P, 0.17, -0.004, { R: 0.0105, r: 0.0068, outer: { id: 'fg.altK', label: lab('Selected altitude (1000 ft)'), step: (d) => this.altStep(d, 1000), text: () => `${Math.round(((t()?.ap.alt ?? 0) * FT) / 100) * 100} ft` }, inner: { id: 'fg.altH', label: lab('Selected altitude (100 ft)'), step: (d) => this.altStep(d, 100), text: () => `${Math.round(((t()?.ap.alt ?? 0) * FT) / 100) * 100} ft` } });
    // Speed target (manual on this aircraft): a knob beside the altitude
    txt(0.225, 0.03, 'IAS');
    this.encoder(P, 0.225, -0.004, { id: 'fg.spd', label: lab('Airspeed target'), size: 0.0068, step: (d) => this.spdStep(d), text: () => `${Math.round((t()?.ap.spd ?? 0) * KT)} kt` });
    txt(0.27, 0.0, this.def.name.split(' ')[0].toUpperCase(), 0.0022);
  }
  private fdLatNow() { const a = this.tel?.ap; return a?.on ? (a.lat === 'HDG' ? 'HDG' : a.lat === 'NAV' || a.lat === 'LOC' ? 'NAV' : 'ROL') : this.fdLat; }
  private fdVertNow() { const a = this.tel?.ap; return a?.on ? (a.vert === 'ALT' ? 'ALT' : a.vert === 'VS' ? 'VS' : a.vert === 'FLCH' ? 'IAS' : 'PIT') : this.fdVert; }
  /** Mode keys of the flight guidance panel; with the autopilot off they arm the flight director. */
  private mode(k: 'AP' | 'YD' | 'HDG' | 'NAV' | 'APP' | 'IAS' | 'VS' | 'ALT') {
    const bus = this.bus, t = this.tel;
    if (!bus || !t) return;
    if (!this.sys?.powered('ap')) { bus.say('Flight guidance: no power', true); return; }
    const on = t.ap.on;
    switch (k) {
      case 'AP':
        if (on) { this.fdLat = this.fdLatNow(); this.fdVert = this.fdVertNow(); bus.ap.disconnect(); this.fdMan = true; break; }
        this.yd = true;
        bus.ap.toggle(this.fdLat === 'HDG' ? 'HDG' : this.fdLat === 'NAV' && live.route ? 'NAV' : undefined);
        if (this.fdVert === 'ALT') bus.ap.vertical('ALT'); else if (this.fdVert === 'VS') bus.ap.vertical('VS'); else if (this.fdVert === 'IAS') bus.ap.vertical('FLCH');
        break;
      case 'YD':
        if (this.yd && on) bus.ap.disconnect();
        this.yd = !this.yd;
        break;
      case 'HDG': if (on) bus.ap.lateral('HDG'); else { this.fdMan = true; this.fdLat = this.fdLat === 'HDG' ? 'ROL' : 'HDG'; } break;
      case 'NAV': if (!live.route) { bus.say('NAV: no flight plan', true); break; } if (on) bus.ap.lateral('NAV'); else { this.fdMan = true; this.fdLat = this.fdLat === 'NAV' ? 'ROL' : 'NAV'; } break;
      case 'APP': bus.ap.approach(); break;
      case 'ALT': if (on) bus.ap.vertical('ALT'); else { this.fdMan = true; this.fdVert = this.fdVert === 'ALT' ? 'PIT' : 'ALT'; } break;
      case 'VS': if (on) bus.ap.vertical('VS'); else { this.fdMan = true; this.fdVert = this.fdVert === 'VS' ? 'PIT' : 'VS'; } break;
      case 'IAS': if (on) bus.ap.vertical('FLCH'); else { this.fdMan = true; this.fdVert = this.fdVert === 'IAS' ? 'PIT' : 'IAS'; } break;
    }
  }
  private pitchWheel(d: number) {
    const t = this.tel;
    if (!t) return;
    const m = this.fdVertNow();
    if (m === 'IAS') this.spdStep(-d);
    else if (m === 'VS' || !t.ap.on) this.vsStep(d);
    else this.bus?.say('Pitch wheel: vertical speed or airspeed modes only', true);
  }

  // ------------------------------------------------------------ overhead panel
  private overhead() {
    const front: V3 = [0, 0.905, 9.88], rear: V3 = [0, 1.07, 9.06], v = norm([0, rear[1] - front[1], rear[2] - front[2]]), len = Math.hypot(rear[1] - front[1], rear[2] - front[2]);
    const F = this.panel('ovhF', add(front, mul(v, len / 4)), [1, 0, 0], v, 0.56, len / 2, '#3b4148', 2600);
    const R = this.panel('ovhR', add(front, mul(v, (3 * len) / 4)), [1, 0, 0], v, 0.56, len / 2, '#3b4148', 2600);
    F.zoom = R.zoom = 1.22;
    this.sidesOf(F, 0.04, 'ckLiningD'); this.sidesOf(R, 0.04, 'ckLiningD');
    const h = len / 4, sec = (P: Panel, y: number, s: string, x0 = -0.27, x1 = 0.27) => { P.text((x0 + x1) / 2, y, s, 0.0026, { color: LAB, weight: 700 }); P.line([[x0, y - 0.006], [(x0 + x1) / 2 - s.length * 0.0015 - 0.01, y - 0.006]], LAB, 0.0005); P.line([[(x0 + x1) / 2 + s.length * 0.0012 + 0.01, y - 0.006], [x1, y - 0.006]], LAB, 0.0005); };
    const lbl = (P: Panel, x: number, y: number, s: string, sz = 0.0019) => P.text(x, y, s, sz, { color: LAB });
    const pw = 0.022, ph = 0.019;
    const pbs = (P: Panel, y: number, list: Pb[]) => list.forEach(([x, id, name, what, o]) => { lbl(P, x, y + 0.0215, name); this.pbSw(P, x, y, id, `${what}`, { w: pw, h: ph, ...(o ?? {}) }); });
    const one = this.one, run = (i: number) => !!this.tel?.engines[one ? 0 : i]?.running;
    // --- rear half: fire handles and engine start, electrical, fuel and hydraulics
    sec(R, h - 0.02, 'ENG FIRE   ·   ENG START');
    for (const i of this.es) this.fireHandle(R, i ? 0.19 : -0.19, h - 0.07, i);
    this.rotary(R, -0.045, h - 0.075, { id: 'ovh.startSel', label: T('Engine start selector'), angles: [-1.2, -0.6, 0, 0.6, 1.2], labels: ['OFF', 'START A', 'START B', 'A & B', 'CRANK'], labelSize: 0.0016, size: 0.011, ...this.sw('startSel'), text: (q) => ['OFF / START ABORT', 'START A', 'START B', 'START A & B', 'CRANK'][q] ?? '' });
    for (const i of this.es) { const x = 0.035 + i * 0.045; lbl(R, x, h - 0.05, one ? 'START' : `START ${i + 1}`); this.pbSw(R, x, h - 0.07, 'start' + (i + 1), T('Engine {0} start', i + 1), { w: pw, h: ph, bot: 'ON', botCol: WHITE, botOn: (q) => q > 0, top: 'FAULT', topOn: () => false }); }
    sec(R, 0.06, 'ELECTRICAL');
    pbs(R, 0.025, [
      [-0.22, 'dcgen1', 'DC GEN 1', T('DC generator 1'), { top: 'FAULT', topOn: () => this.S('dcgen1') > 0 && !run(0) }],
      [-0.15, 'acwgen1', 'ACW GEN 1', T('AC wild frequency generator 1'), { top: 'FAULT', topOn: () => this.S('acwgen1') > 0 && !run(0) }],
      [-0.075, 'bat', 'BAT', T('Battery'), { top: 'FAULT', topOn: () => (this.sys?.batV ?? 24) < 21 }],
      [0.0, 'extpwr', 'EXT PWR', T('External power'), { top: 'AVAIL', topCol: GREEN, topOn: () => !!this.tel?.onGround, bot: 'ON', botCol: BLUE, botOn: (q) => q > 0 }],
      [0.15, 'acwgen2', 'ACW GEN 2', T('AC wild frequency generator 2'), { top: 'FAULT', topOn: () => this.S('acwgen2') > 0 && !run(1) }],
      [0.22, 'dcgen2', 'DC GEN 2', T('DC generator 2'), { top: 'FAULT', topOn: () => this.S('dcgen2') > 0 && !run(1) }],
    ]);
    R.line([[-0.22, 0.004], [-0.22, -0.006], [0.22, -0.006], [0.22, 0.004]], LAB, 0.0005); R.line([[-0.075, 0.004], [-0.075, -0.006]], LAB, 0.0005); R.line([[0, 0.004], [0, -0.006]], LAB, 0.0005);
    sec(R, -0.05, 'FUEL', -0.27, -0.02); sec(R, -0.05, 'HYDRAULIC', 0.02, 0.27);
    pbs(R, -0.088, [
      [-0.225, 'pump1', 'PUMP 1', T('Fuel pump 1'), { top: 'LO PR', topOn: () => this.S('pump1') > 0 && !this.dc }],
      [-0.145, 'xfeed', 'X FEED', T('Fuel cross feed'), { bot: 'OPEN', botCol: WHITE, botOn: (q) => q > 0 }],
      [-0.065, 'pump2', 'PUMP 2', T('Fuel pump 2'), { top: 'LO PR', topOn: () => this.S('pump2') > 0 && !this.dc }],
      [0.045, 'hydBlue', 'BLUE', T('Blue hydraulic main pump'), { top: 'LO PR', topOn: () => (this.sys?.hyd[0] ?? 1) < 0.5 }],
      [0.105, 'hydAux', 'AUX', T('Auxiliary hydraulic pump'), { bot: 'ON', botCol: BLUE, botOn: (q) => q > 0 }],
      [0.165, 'hydXfeed', 'X FEED', T('Hydraulic cross feed'), { bot: 'OPEN', botCol: WHITE, botOn: (q) => q > 0 }],
      [0.225, 'hydGreen', 'GREEN', T('Green hydraulic main pump'), { top: 'LO PR', topOn: () => (this.sys?.hyd[1] ?? 1) < 0.5 }],
    ]);
    lbl(R, -0.145, -0.165, one ? 'EITHER PUMP FEEDS THE ENGINE' : 'FUEL CROSS FEED: ONE PUMP FEEDS BOTH ENGINES', 0.0014);
    // --- front half: air, anti-icing, lights, signs
    sec(F, h - 0.02, 'ANTI ICING / DE ICING');
    pbs(F, h - 0.06, [
      [-0.225, 'probes1', 'PROBES 1', T('Probes heating 1'), {}],
      [-0.165, 'probes2', 'PROBES 2', T('Probes heating 2'), {}],
      [-0.09, 'wshL', 'WSH L', T('Left windshield heating'), {}],
      [-0.03, 'wshR', 'WSH R', T('Right windshield heating'), {}],
      [0.05, 'deiceAF', 'AIRFRAME', T('Airframe de-icing boots'), { bot: 'ON', botCol: BLUE, botOn: (q) => q > 0 }],
      [0.13, 'deiceEng1', one ? 'ENGINE' : 'ENG 1', T('Engine 1 de-icing'), { bot: 'ON', botCol: BLUE, botOn: (q) => q > 0 }],
      ...(one ? [] : [[0.2, 'deiceEng2', 'ENG 2', T('Engine 2 de-icing'), { bot: 'ON', botCol: BLUE, botOn: (q: number) => q > 0 }] as Pb]),
    ]);
    sec(F, 0.07, 'AIR');
    pbs(F, 0.032, [
      [-0.2, 'bleed1', 'BLEED 1', T('Engine 1 bleed'), { top: 'FAULT', topOn: () => this.S('bleed1') > 0 && !run(0) && !this.tel?.onGround }],
      [-0.12, 'pack1', 'PACK 1', T('Air conditioning pack 1'), {}],
      ...(one ? [] : [[0, 'xvalve', 'X VALVE', T('Bleed cross valve'), { bot: 'OPEN', botCol: WHITE, botOn: (q: number) => q > 0 }] as Pb]),
      [0.12, 'pack2', 'PACK 2', T('Air conditioning pack 2'), {}],
      ...(one ? [] : [[0.2, 'bleed2', 'BLEED 2', T('Engine 2 bleed'), { top: 'FAULT', topOn: () => this.S('bleed2') > 0 && !run(1) && !this.tel?.onGround }] as Pb]),
    ]);
    sec(F, -0.025, 'EXTERIOR LIGHTS');
    const ext: [string, string, string][] = [['lt.nav', 'NAV', 'Navigation lights'], ['lt.beacon', 'BEACON', 'Beacon'], ['lt.strobe', 'STROBE', 'Strobe lights'], ['lt.landL', 'LAND L', 'Left landing light'], ['lt.landR', 'LAND R', 'Right landing light'], ['lt.taxi', 'TAXI & TO', 'Taxi and take-off lights'], ['lt.logo', 'LOGO', 'Logo lights'], ['lt.wing', 'WING', 'Wing inspection lights']];
    ext.forEach(([id, name, what], j) => { const x = -0.245 + j * 0.07; lbl(F, x, -0.045, name, 0.0017); this.toggle(F, x, -0.07, { id: 'ovh.' + id, label: T(what), ...this.sw(id), text: (q) => (q ? 'ON' : 'OFF') }); lbl(F, x, -0.088, 'OFF', 0.0013); });
    sec(F, -0.115, 'INTERIOR LIGHTS   ·   SIGNS');
    const row = -0.15;
    lbl(F, -0.245, row + 0.02, 'DOME'); this.toggle(F, -0.245, row, { id: 'ovh.lt.dome', label: T('Dome light'), ...this.sw('lt.dome'), text: (q) => (q ? 'ON' : 'OFF') });
    lbl(F, -0.185, row + 0.02, 'STORM'); this.toggle(F, -0.185, row, { id: 'ovh.lt.storm', label: T('Storm light (all lights bright)'), ...this.sw('lt.storm'), text: (q) => (q ? 'ON' : 'OFF') });
    lbl(F, -0.12, row + 0.02, 'PANEL'); this.knob(F, -0.12, row, { id: 'ovh.dim.panel', label: T('Panel lighting'), size: 0.0075, ...this.sw('dim.panel') });
    lbl(F, -0.06, row + 0.02, 'FLOOD'); this.knob(F, -0.06, row, { id: 'ovh.dim.flood', label: T('Flood lights'), size: 0.0075, ...this.sw('dim.flood') });
    lbl(F, 0.005, row + 0.02, 'ANN LT'); lbl(F, 0.005, row - 0.024, 'DIM  BRT  TEST', 0.0013);
    this.toggle(F, 0.005, row, { id: 'ovh.ann', label: T('Annunciator lights (dim, bright, test)'), stops: 3, spring: 1, momentary: [2], get: () => (this.S('annTest') ? 2 : this.S('ann') ? 1 : 0), set: (q) => { this.sys?.set('annTest', q === 2 ? 1 : 0); if (q < 2) this.sys?.set('ann', q); }, text: (q) => ['DIM', 'BRT', 'TEST'][q] ?? '' });
    const sign = (x: number, id: string, name: string, what: string) => { lbl(F, x, row + 0.02, name); this.toggle(F, x, row, { id: 'ovh.' + id, label: T(what), ...this.sw(id), text: (q) => (q ? 'ON' : 'OFF') }); };
    sign(0.075, 'seatbelt', 'SEAT BELTS', 'Seat belt signs');
    sign(0.145, 'nosmoke', 'NO SMOKING', 'No smoking signs');
    sign(0.215, 'emerExit', 'EMER EXIT LT', 'Emergency exit lights (armed)');
    for (const P of [F, R]) for (const [sx, sy] of [[-0.268, h - 0.008], [0.268, h - 0.008], [-0.268, -h + 0.008], [0.268, -h + 0.008]]) P.screw(sx, sy, 0.0026);
  }
  /** Engine fire handle: pulled, it cuts the fuel of its engine; lit red on a fire. */
  private fireHandle(P: Panel, x: number, y: number, i: number) {
    const pos = (v: number): V3 => P.at(x, y, -v * 0.045);
    const node = this.part('Fire' + i, pos(0), (q) => {
      q.to('ckMetal').beam([0, 0, 0], mul(P.n, 0.02), 0.008, 0.008);
      const c = mul(P.n, 0.026);
      q.to('ckRed').beam(add(c, mul(P.u, -0.035)), add(c, mul(P.u, 0.035)), 0.016, 0.018);
    });
    this.lever(node, { id: 'ovh.fire' + (i + 1), label: T('Engine {0} fire handle (pull: fuel and bleed cut)', i + 1), kind: 'pull', stops: 2, get: () => this.S('fireH' + (i + 1)), set: (v) => this.sys?.set('fireH' + (i + 1), v), text: (v) => (v ? T('pulled') : T('in')), handle: (v) => add(pos(v), mul(P.n, 0.026)), pose: (nd, v) => { const p = pos(v); nd.position.set(p[0], p[1], p[2]); }, r: 0.03, rate: 10 });
    this.annLight(P, x, y + 0.03, 0.05, 0.012, [`ENG ${i + 1} FIRE`], RED, () => !!this.sys?.eng[i]?.fire);
    P.text(x, y - 0.03, 'PULL', 0.0018, { color: LAB });
  }

  // ------------------------------------------------------------ pedestal
  private pedestal() {
    const k = this.k;
    // Lever quadrant, close to the panel
    const qf: V3 = [0, -0.19, 10.08], qr: V3 = [0, -0.21, 9.64], qv = norm([0, qf[1] - qr[1], qf[2] - qr[2]]), ql = Math.hypot(qf[1] - qr[1], qf[2] - qr[2]);
    const Q = this.panel('quadrant', mul(add(qf, qr), 0.5), [1, 0, 0], qv, 0.34, ql, '#30353a', 2600);
    // Aft part: MCDUs and radio panels, sloping down towards the seats
    const af: V3 = [0, -0.215, 9.63], ar: V3 = [0, -0.33, 9.06], av = norm([0, af[1] - ar[1], af[2] - ar[2]]), al = Math.hypot(af[1] - ar[1], af[2] - ar[2]);
    const A = this.panel('aft', mul(add(af, ar), 0.5), [1, 0, 0], av, 0.34, al, '#30353a', 2200);
    // Sides and the rear down to the floor
    const D = k.to('ckDark');
    for (const s of [-1, 1]) {
      const x = s * 0.17;
      D.quad([x, qf[1], qf[2]], [x, qr[1], qr[2]], [x, FL, qr[2]], [x, FL, qf[2]], [s, 0, 0]);
      D.quad([x, af[1], af[2]], [x, ar[1], ar[2]], [x, FL, ar[2]], [x, FL, af[2]], [s, 0, 0]);
    }
    D.quad([-0.17, ar[1], ar[2]], [0.17, ar[1], ar[2]], [0.17, FL, ar[2]], [-0.17, FL, ar[2]], [0, 0, -1]);
    D.quad([-0.17, qr[1], qr[2]], [0.17, qr[1], qr[2]], [0.17, af[1], af[2]], [-0.17, af[1], af[2]], [0, 0.3, -1]);
    this.quadrant(Q);
    // Two MCDUs side by side, the radio management panels behind them
    for (const i of [0, 1]) {
      const x = i ? 0.083 : -0.083;
      this.mcdu(A, x, al / 2 - 0.02 - CDU.h / 2, i);
      this.rms(A, x, al / 2 - 0.04 - CDU.h - 0.05, i);
    }
    A.text(0, -al / 2 + 0.06, this.def.name.toUpperCase(), 0.003, { color: '#c9ccc9', weight: 800, glow: false });
    A.text(0, -al / 2 + 0.04, 'CHECK LIST IN THE SIDE POCKET', 0.0017, { color: '#c9ccc9', glow: false });
  }
  /** Power levers (one thrust setting in the simulation: both move together), condition levers, flaps, trim, brake. */
  private quadrant(Q: Panel) {
    const txt = (x: number, y: number, s: string, sz = 0.0021) => Q.text(x, y, s, sz, { color: LAB });
    const py = -0.02, slot = (x: number, y0: number, y1: number) => Q.rect(x, (y0 + y1) / 2, 0.007, y1 - y0, { fill: '#050505' });
    // Power levers
    const one = this.one, px = (i: number) => (one ? -0.055 : i ? -0.035 : -0.075), cx = (i: number) => (one ? 0.048 : i ? 0.065 : 0.03);
    for (const i of this.es) slot(px(i), py - 0.042, py + 0.04);
    txt(-0.055, 0.17, 'PL', 0.0028);
    [['RAMP', 0.033], ['NOTCH', 0.021], ['FI', -0.019], ['GI', -0.027], ['REV', -0.036]].forEach(([s, y]) => txt(-0.108, py + (y as number), s as string, 0.0017));
    const plGrip = (q: Kit, top: V3) => {
      q.to('ckBlack').box(top[0], top[1] - 0.012, top[2], 0.034, 0.03, 0.028);
      q.to('ckBlack').box(top[0], top[1] + 0.012, top[2] - 0.004, 0.04, 0.012, 0.036);
      q.to('ckGrey').box(top[0], top[1] - 0.006, top[2] - 0.018, 0.02, 0.012, 0.006);
    };
    for (const i of this.es) this.slotLever(Q, px(i), py, { id: 'pl' + (i + 1), label: one ? T('Power lever') : T('Power lever {0} (both levers move together)', i + 1), stops: 0, get: () => this.plPos(), set: (v) => this.plSet(v), step: (d) => this.plStep(d), text: (v) => this.plText(v), len: 0.17, a0: -0.55, a1: 0.5, depth: 0.06, grip: plGrip, r: 0.03, rate: 10 });
    // Condition levers
    for (const i of this.es) slot(cx(i), py - 0.03, py + 0.03);
    txt(0.048, 0.17, 'CL', 0.0028);
    [['100 OVRD', 0.024], ['AUTO', 0.008], ['FTR', -0.008], ['FUEL SO', -0.024]].forEach(([s, y]) => txt(0.098, py + (y as number), s as string, 0.0015));
    const clGrip = (q: Kit, top: V3) => {
      q.to('ckKnob').box(top[0], top[1] - 0.008, top[2], 0.026, 0.022, 0.022);
      q.to('ckWhite').box(top[0], top[1] + 0.0035, top[2], 0.02, 0.002, 0.016);
    };
    for (const i of this.es) this.slotLever(Q, cx(i), py, { id: 'cl' + (i + 1), label: T('Condition lever {0}', i + 1), stops: 4, ...this.sw('cl' + (i + 1)), text: (v) => ['FUEL SO', 'FEATHER', 'AUTO', '100 OVRD'][v] ?? '', len: 0.14, a0: -0.45, a1: 0.45, depth: 0.05, grip: clGrip, r: 0.025, rate: 8 });
    // Flap lever: 0, 15, 30
    slot(0.135, py - 0.025, py + 0.025);
    txt(0.135, 0.17, 'FLAPS', 0.0026);
    [['0', 0.017], ['15', 0], ['30', -0.017]].forEach(([s, y]) => txt(0.155, py + (y as number), s as string, 0.0021));
    const flapGrip = (q: Kit, top: V3) => {
      q.to('ckWhite').box(top[0], top[1] - 0.008, top[2], 0.03, 0.016, 0.012);
      q.to('ckWhite').box(top[0], top[1] - 0.008, top[2] - 0.009, 0.03, 0.01, 0.006);
    };
    const n = Math.max(1, this.tel?.flapSteps ?? this.def.spec.flapSteps), steps = [0, Math.round(n / 3), n];
    this.slotLever(Q, 0.135, py, { id: 'flaps', label: T('Flap lever'), stops: 3, get: () => (this.flapCmd >= 0 ? this.flapCmd : this.flapDetent()), set: (v) => { this.flapCmd = v; this.flapT = 0; const N = this.tel?.flapSteps ?? n; this.bus?.flaps([0, Math.max(1, Math.round(N / 3)), N][v] ?? 0); }, text: (v) => ['0', '15', '30'][v] ?? '', len: 0.12, a0: 0.4, a1: -0.4, depth: 0.04, grip: flapGrip, r: 0.025, rate: 8 });
    void steps;
    // Pitch trim (dual switch), parking brake, power management
    txt(-0.135, 0.165, 'PITCH TRIM', 0.0018);
    txt(-0.135, 0.148, 'NOSE DN', 0.0015); txt(-0.135, 0.092, 'NOSE UP', 0.0015);
    this.toggle(Q, -0.135, 0.12, { id: 'ped.trim', label: T('Pitch trim (hold)'), stops: 3, spring: 1, momentary: [0, 2], big: true, get: () => 1 - this.trimHeld, set: (v) => { this.trimHeld = 1 - v; if (v !== 1 && this.tel?.ap.on) this.bus?.ap.disconnect(); }, text: (v) => (v === 0 ? T('nose up') : v === 2 ? T('nose down') : '') });
    txt(-0.135, -0.07, 'PARKING BRAKE', 0.0017);
    this.rotary(Q, -0.135, -0.11, { id: 'ped.park', label: T('Parking brake'), angles: [-0.6, 0.6], labels: ['OFF', 'PARK'], labelSize: 0.0017, size: 0.014, style: 'bar', mat: 'ckRed', get: () => (this.tel?.parkingBrake ? 1 : 0), set: (v) => this.bus?.parkingBrake(v > 0), text: (v) => (v ? T('set') : T('released')) });
    txt(0.135, 0.13, 'PWR MGT', 0.0018);
    this.rotary(Q, 0.135, 0.1, { id: 'ped.pwrMgt', label: T('Power management (torque limit shown on the engine display)'), angles: [-0.9, -0.3, 0.3, 0.9], labels: PWR_MGT, labelSize: 0.0016, size: 0.008, ...this.sw('pwrMgt') });
  }
  private flapDetent() {
    const t = this.tel;
    if (!t) return 0;
    const f = t.flaps / Math.max(1, t.flapSteps);
    return f < 0.2 ? 0 : f < 0.7 ? 1 : 2;
  }
  /** Power lever position from the simulation: reverse, ground or flight idle, then the power setting. */
  private plPos() {
    const t = this.tel;
    if (!t) return PL_GI;
    if (this.rev && t.onGround) return PL_REV * 0.5;
    if (t.throttle < 0.01) return t.onGround ? PL_GI : PL_FI;
    return PL_FI + t.throttle * (1 - PL_FI);
  }
  private plSet(v: number) {
    const bus = this.bus, t = this.tel;
    if (!bus || !t) return;
    if (v < PL_REV) {
      if (!t.onGround) { bus.throttle(0); if (!this.rev) bus.say('Flight idle gate: reverse only on the ground', true); return; }
      if (!this.rev) { this.rev = true; bus.speedBrake(true); }
      bus.throttle(0);
      return;
    }
    if (this.rev) { this.rev = false; bus.speedBrake(false); }
    bus.throttle(clamp01((v - PL_FI) / (1 - PL_FI)));
  }
  /** Click or wheel: power in 5 % steps; below idle on the ground, the reverse. */
  private plStep(d: number) {
    const t = this.tel, bus = this.bus;
    if (!t || !bus) return;
    if (this.rev) { if (d > 0) this.plSet(PL_GI); return; }
    if (d < 0 && t.throttle < 0.01) { if (t.onGround) this.plSet(PL_REV * 0.5); else bus.say('Flight idle gate: reverse only on the ground', true); return; }
    this.plSet(PL_FI + clamp01(t.throttle + d * 0.05) * (1 - PL_FI));
  }
  private plText(v: number) {
    if (v < PL_REV) return 'REVERSE';
    if (v < (PL_GI + PL_FI) / 2) return 'GROUND IDLE';
    if (v < PL_FI + 0.02) return 'FLIGHT IDLE';
    return `${Math.round(((v - PL_FI) / (1 - PL_FI)) * 100)} %`;
  }
  /** One MCDU: screen, line select keys, function keys and the keyboard, all working. */
  private mcdu(Base: Panel, x: number, y: number, i: number) {
    Base.holes.push([x, y, CDU.w, CDU.h]);
    const M = this.panel('mcdu' + (i + 1), Base.at(x, y, -0.008), Base.u, Base.v, CDU.w, CDU.h, '#2c3035', 3400);
    this.sidesOf(M, 0.008, 'ckBezel');
    const f = this.fms[i], ctx = (): FmsCtx => ({ bus: this.bus, t: this.tel, efis: this.efis[i], sys: this.sys });
    this.screen('mcdu' + (i + 1), M, 0, CDU.sy, CDU.sw, CDU.sh, 480, 384, (c) => f.draw(c, 480, 384, ctx()), { hz: 5, bezel: 0.004, depth: -0.003, on: () => this.dc, bright: () => f.bright });
    const keys = cduKeys('atr').map((q) => {
      this.cap(M, q.x, q.y, q.w, q.h, 0.003, 'ckBezel');
      M.rect(q.x, q.y, q.w, q.h, { fill: '#41474d' });
      if (q.lsk) M.line([[q.x - q.w * 0.3, q.y], [q.x + q.w * 0.3, q.y]], LAB, 0.0008);
      else {
        const words = q.label.split(' '), sz = q.label.length <= 2 ? 0.0034 : words.length > 1 ? 0.0016 : q.label.length <= 4 ? 0.0021 : 0.0016;
        if (words.length > 1) words.forEach((w2, j) => M.text(q.x, q.y + (0.5 - j) * 0.0034, w2, sz, { color: LAB }));
        else M.text(q.x, q.y, q.label, sz, { color: LAB });
      }
      return { x: q.x, y: q.y, w: q.w, h: q.h, label: q.lsk ? `LSK ${q.k}` : q.label, press: () => { f.key(q.k, ctx()); this.bus?.sound('click'); } };
    });
    this.keypad(M, 0, 0, CDU.w, CDU.h, 'mcdu' + (i + 1), i ? T('MCDU 2') : T('MCDU 1'), keys);
    this.annLight(M, 0.058, 0.107, 0.016, 0.006, ['MSG'], AMBER, () => !!f.msg);
  }
  /** Radio management panel: COM and NAV, active and standby, swap. */
  private rms(Base: Panel, x: number, y: number, i: number) {
    const w = 0.146, h = 0.09;
    Base.holes.push([x, y, w, h]);
    const R = this.panel('rms' + (i + 1), Base.at(x, y, -0.006), Base.u, Base.v, w, h, '#2c3035', 3400);
    this.sidesOf(R, 0.006, 'ckBezel');
    const com = (): [number, number] => [this.bus?.com.tuned() ?? 118.1, this.comSby[i]];
    this.screen('rms' + (i + 1), R, -0.012, 0.018, 0.1, 0.036, 440, 158, (c) => drawRms(c, 440, 158, com(), this.nav[i], this.rmsSel[i]), { hz: 4, bezel: 0.003, depth: -0.002, on: () => this.dc });
    R.text(-0.012, 0.042, `RMS ${i + 1}`, 0.0022, { color: LAB, weight: 700 });
    const tune = (d: number, mhz: boolean) => {
      if (this.rmsSel[i] === 0) { const f = this.comSby[i], step = mhz ? 1 : 0.025; this.comSby[i] = Math.round(clamp(f + d * step < 118 ? 136.975 : f + d * step > 136.975 ? 118 : f + d * step, 118, 136.975) * 1000) / 1000; }
      else { const nv = this.nav[i], step = mhz ? 1 : 0.05; let f = nv[1] + d * step; if (f < 108) f = 117.95; if (f > 117.95) f = 108; nv[1] = Math.round(f * 100) / 100; }
    };
    this.dual(R, 0.052, -0.022, { outer: { id: `rms${i + 1}.mhz`, label: T('Radio standby frequency (MHz)'), step: (d) => tune(d, true) }, inner: { id: `rms${i + 1}.khz`, label: T('Radio standby frequency (kHz)'), step: (d) => tune(d, false) } });
    const keys = [
      { x: -0.055, y: -0.022, w: 0.018, h: 0.012, label: 'COM', press: () => { this.rmsSel[i] = 0; } },
      { x: -0.033, y: -0.022, w: 0.018, h: 0.012, label: 'NAV', press: () => { this.rmsSel[i] = 1; } },
      { x: 0.012, y: -0.022, w: 0.022, h: 0.012, label: '\u21c6', press: () => this.swap(i) },
    ];
    for (const q of keys) { this.cap(R, q.x, q.y, q.w, q.h, 0.003, 'ckBezel'); R.rect(q.x, q.y, q.w, q.h, { fill: '#41474d' }); R.text(q.x, q.y, q.label, q.label.length > 1 ? 0.0021 : 0.0034, { color: LAB }); }
    this.keypad(R, -0.02, -0.022, 0.09, 0.014, `rms${i + 1}.keys`, i ? T('Radio management panel 2') : T('Radio management panel 1'), keys);
    R.text(0.052, 0.002, 'MHz  kHz', 0.0016, { color: LAB });
  }
  private swap(i: number) {
    if (this.rmsSel[i] === 1) { const nv = this.nav[i]; [nv[0], nv[1]] = [nv[1], nv[0]]; this.fms[i].nav[0] = nv[0]; return; }
    const bus = this.bus;
    if (!bus) return;
    const act = bus.com.tuned(), sby = this.comSby[i];
    if (bus.com.tune(sby)) this.comSby[i] = act;
    else { this.comSby[i] = act; this.bus?.say('No station on this frequency here', true); }
  }

  // ------------------------------------------------------------ control wheels, pedals, consoles
  private wheels() {
    for (const s of [-1, 1]) {
      const x = s * XS, i = s < 0 ? 1 : 2;
      const w = this.column(x, FL, 9.96, 0.0);
      this.onPart(w, [s * -0.19, 0.06, -0.06], { id: 'apDisc' + i, label: T('Autopilot disconnect'), act: () => { if (this.tel?.ap.on) this.bus?.ap.disconnect(); } });
      this.onPart(w, [s * 0.19, 0.06, -0.06], { id: 'ptt' + i, label: T('Push to talk (air traffic control)'), act: () => this.bus?.press('radio') });
      this.pedals(x, 10.12, FL + 0.06);
    }
    this.tiller(-0.86, -0.12, 9.74);
  }
  private consoles() {
    for (const s of [-1, 1]) this.sideConsole(s, this.wallW, 0.74, -0.12, FL, [9.05, 9.3, 9.55, 9.8, 10.0], { front: 9.6 });
  }

  // ------------------------------------------------------------ every frame
  private frame(dt: number, t: Telemetry) {
    const dc = this.dc;
    this.light.integ = dc ? this.S('dim.panel') : 0;
    this.light.flood = dc ? Math.max(this.S('dim.flood'), this.S('lt.storm')) : 0;
    this.light.dome = dc && (this.S('lt.dome') || this.S('lt.storm')) ? 1 : 0;
    this.light.storm = dc ? this.S('lt.storm') : 0;
    this.light.ann = dc ? (this.S('ann') === 0 ? 0.5 : 1) : 0.12;
    // The levers follow the simulation again once it has caught up (or after a refused command)
    if (this.flapCmd >= 0 && (this.flapDetent() === this.flapCmd || (this.flapT += dt) > 25)) { this.flapCmd = -1; this.flapT = 0; }
    if (this.gearCmd >= 0 && (Math.abs(t.gear - this.gearCmd) < 0.01 || (this.gearT += dt) > 20)) this.gearCmd = -1;
    if (!t.ap.on && !this.fdMan) { this.fdLat = 'ROL'; this.fdVert = 'PIT'; }
    if (this.rev && !t.onGround) { this.rev = false; this.bus?.speedBrake(false); }
    this.common(dt, t);
    void lerp;
  }
}
