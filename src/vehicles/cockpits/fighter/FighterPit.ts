import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { T } from '@/core/i18n';
import { clamp, lerp } from '@/core/math';
import type { Telemetry } from '@/core/types';
import { add, mul, norm, type Kit, type V3 } from '@/engine/Geo';
import type { AircraftSpec, VehicleDef } from '../../catalog';
import type { ModelBuilder } from '../../models/common';
import { dimsOf } from '../../models/shapes';
import { drawIesi } from '../atr72/displays';
import type { Palette, Panel } from '../core/Cockpit';
import { AMBER, GREEN, RED } from '../core/controls';
import { DEG, efisSide, FT, RAD, type EfisSide } from '../liner/efis';
import { Liner } from '../liner/Liner';
import { drawAlt, drawAtt } from '../light172/lx1000';
import { drawGauge } from '../n800/displays';
import { drawHud, drawMfd, drawUfc, MFD_PAGES, type MfdPage } from './hud';

/** The canopy and the fuselage around the pilot, as the exterior model builds them. */
export interface FighterFrame {
  canopy: { z0: number; z1: number; y: number; w: number; h: number };
  /** Fuselage at a station: half width, half height, centre height. */
  at(z: number): { w: number; h: number; y: number };
  /** Half width of the canopy at a height and a station (0 above it or beyond its ends). */
  sill(y: number, z: number): number;
}
type Layout = 'three' | 'pano' | 'gauges';
interface Variant { name: string; layout: Layout; stick: 'centre' | 'side'; pal: Palette }
/**
 * Three fictional jets, three different cockpits: the Simba F-1 has three square displays and a centre stick; the
 * Nkoy F-2 one wide panoramic display, a side stick and two throttles; the Mbemba F-3 two displays, round standby
 * instruments and a turquoise panel. None carries weapons: there is no armament panel.
 */
const VARIANTS: Record<string, Variant> = {
  falcon: { name: 'SIMBA F-1', layout: 'three', stick: 'centre', pal: { panel: '#3a4046', dark: '#1d2125', frame: '#5b636a', trim: '#4a5157', seat: '#2f3a2f', cloth: '#556052', floor: '#24282b', knob: '#141618', label: '#eef0ec', glow: [0.85, 0.95, 1] } },
  raptor: { name: 'NKOY F-2', layout: 'pano', stick: 'side', pal: { panel: '#2a2d31', dark: '#16181a', frame: '#45494e', trim: '#383c40', seat: '#2b2b2b', cloth: '#3b3d40', floor: '#1d1f21', knob: '#0f1011', label: '#e8ebee', glow: [0.8, 0.9, 1] } },
  viper: { name: 'MBEMBA F-3', layout: 'gauges', stick: 'centre', pal: { panel: '#3f7f7c', dark: '#24403f', frame: '#5c8f8b', trim: '#4f8783', seat: '#5a3f2c', cloth: '#6b5a48', floor: '#2b3534', knob: '#121414', label: '#f4f6f2', glow: [1, 0.96, 0.85] } },
};
/** Throttle detents: cut-off, idle, part thrust, military (full dry thrust), afterburner. */
const THR = ['OFF', 'IDLE', '20 %', '40 %', '60 %', '80 %', 'MIL', 'AB'];
const FLAP_POS = ['UP', 'T/O', 'LDG'];

/**
 * Cockpit of the demonstration jets: head-up display, up-front control panel, multifunction displays, throttle with
 * cut-off and afterburner detents, stick, side consoles (engine start, lights, electrical, canopy, seat), caution
 * lights, landing gear, ejection seat. Everything works through the same systems and bus as the airliners.
 */
export class FighterPit extends Liner {
  private readonly V: Variant;
  private readonly C: FighterFrame['canopy'];
  private readonly F: FighterFrame;
  private readonly EY: number;
  private readonly EZ: number;
  private readonly FL: number;
  /** Height of the side consoles, half width of the tub at the consoles. */
  private readonly CY: number;
  private readonly TW: number;
  /** Glareshield lip (height, station), firewall station, width of the main panel. */
  private readonly GY: number;
  private readonly GZ: number;
  private readonly WZ: number;
  private readonly PW = 0.68;
  private hpa = 1013;
  private std = false;
  private scratch = '';
  private com = 0;
  private readonly page: MfdPage[];
  private readonly mfdE: EfisSide[] = [efisSide(), efisSide(), efisSide()];
  private readonly bright = [0.9, 0.9, 0.9, 0.9];
  private reheat = false;
  private abPrev = 0;
  private spbCmd = -1;
  private spbT = 0;
  private flapCmd = -1;
  private flapT = 0;
  private gearCmd = -1;
  private gearT = 0;

  constructor(b: ModelBuilder, home: TransformNode, def: VehicleDef, F: FighterFrame) {
    const V = VARIANTS[def.id] ?? VARIANTS.falcon;
    // The airliner helpers need hull measures; the fighter cockpit takes its own from the frame
    super(b, dimsOf(def.id, def.spec as AircraftSpec), home, def, V.pal);
    this.V = V; this.F = F; this.C = F.canopy;
    const C = this.C, eyeZ = C.z0 - (C.z0 - C.z1) * 0.5;
    this.EY = C.y + C.h * 0.62; this.EZ = eyeZ + 0.05; this.FL = this.EY - 1.0; this.CY = C.y - 0.16;
    this.TW = Math.min(C.w + 0.05, F.at(this.EZ).w - 0.05);
    this.GY = this.EY - 0.15; this.GZ = this.EZ + 0.57; this.WZ = this.EZ + 0.72;
    this.page = V.layout === 'three' ? ['ENG', 'HSI', 'SYS'] : V.layout === 'pano' ? ['HSI', 'ENG'] : ['HSI', 'ENG'];
    for (const e of this.mfdE) { e.nd = 'ROSE'; e.range = 20; }
    this.surface('ckSeatPad', V.pal.cloth, 0.95);
    this.surface('ckHudGlass', '#0c1a12', 0.3, 0.1, (m) => { m.alpha = 0.12; m.backFaceCulling = false; });
    const { EY, EZ, CY, TW } = this;
    // Views aimed at what they show: yaw to the right, pitch down
    const look = (id: string, label: string, eye: V3, at: V3, fov: number) => {
      const d: V3 = [at[0] - eye[0], at[1] - eye[1], at[2] - eye[2]];
      this.views.push({ id, label, eye, yaw: Math.atan2(d[0], d[2]), pitch: Math.atan2(-d[1], Math.hypot(d[0], d[2])), fov });
    };
    look('pilot', 'Pilot seat', [0, EY, EZ], [0, EY - 0.1, EZ + 1], 1);
    look('hud', 'Head-up display', [0, EY + 0.005, EZ + 0.08], [0, EY - 0.04, EZ + 1], 0.55);
    look('panel', 'Instrument panel', [0, EY - 0.05, EZ + 0.1], [0, EY - 0.38, EZ + 0.66], 0.95);
    look('left', 'Left console: throttle, engine, lights', [-0.08, EY - 0.04, EZ - 0.12], [-(TW - 0.1), CY, EZ + 0.08], 1.05);
    look('right', 'Right console: electrical, lighting, canopy, seat', [0.08, EY - 0.04, EZ - 0.12], [TW - 0.1, CY, EZ + 0.08], 1.05);
    this.tub();
    this.seat();
    this.glareshield();
    this.mainPanel();
    this.auxPanels();
    this.leftConsole();
    this.rightConsole();
    this.stick();
    this.pedals(0, EZ + 0.9, this.FL + 0.02);
    this.finish();
    this.lights([0, EY + 0.12, EZ - 0.35], [0, EY - 0.15, EZ + 0.25]);
    this.anim((dt, t) => this.frame(dt, t));
  }

  // ------------------------------------------------------------ helpers
  private lab(P: Panel, x: number, y: number, s: string, size = 0.0019, box = false) {
    P.text(x, y, s, size, { color: this.V.pal.label, weight: 700, box });
  }
  private tg(P: Panel, x: number, y: number, id: string, name: string, label: string, pos: string[], o: { guard?: () => boolean; big?: boolean; mat?: string } = {}) {
    this.lab(P, x, y + 0.022, name, 0.0016);
    if (pos.length) { this.lab(P, x, y + 0.013, pos[pos.length - 1], 0.0012); this.lab(P, x, y - 0.015, pos[0], 0.0012); }
    return this.toggle(P, x, y, { id, label: T(label), stops: pos.length || 2, ...this.sw(id), guardedBy: o.guard, big: o.big, mat: o.mat, text: (v) => pos[v] ?? '' });
  }
  /** Panel facing the eye from a point of the cab, its top leaning away by `lean`. */
  private facing(id: string, c: V3, w: number, h: number, lean: number, ppm = 2400, yaw = 0) {
    const v: V3 = [0, Math.cos(lean), Math.sin(lean)], u: V3 = [Math.cos(yaw), 0, -Math.sin(yaw)];
    const dv = v[0] * u[0] + v[2] * u[2], vv = norm([v[0] - dv * u[0], v[1], v[2] - dv * u[2]]);
    return this.panel(id, c, u, vv, w, h, this.V.pal.panel, ppm);
  }
  private get pw() {
    return !!this.sys?.avionics;
  }

  // ------------------------------------------------------------ tub, seat, glareshield
  /**
   * Cockpit tub: walls from the canopy sill down to the floor, a firewall under the glareshield with a well for the
   * legs and the rudder pedals, the floor and a bulkhead behind the seat. Nothing stands outside the canopy.
   */
  private tub() {
    const { EY, FL, CY, TW, WZ, GY } = this, C = this.C, F = this.F, k = this.k, z0 = this.EZ - 0.6, wall = (z: number) => Math.min(TW + 0.04, F.at(z).w - 0.04);
    for (const s of [-1, 1]) {
      const rows: V3[][] = [];
      for (let i = 0; i <= 8; i++) { const z = lerp(z0, WZ, i / 8), w = wall(z), sw = Math.min(w, F.sill(C.y + 0.005, z)); rows.push([[s * sw, C.y, z], [s * w, CY - 0.02, z], [s * (w - 0.02), FL, z]]); }
      k.to('ckLiningD').loft(s < 0 ? rows : rows.map((r) => [...r].reverse()), { closed: false });
    }
    // Firewall: above the sill it follows the canopy up to the glareshield; below, the leg well opens in it
    const wl = wall(WZ), fw = 0.24, fy = EY - 0.58, fz = WZ + 0.4, n: V3 = [0, 0, -1];
    const top = F.sill(GY, WZ) - 0.01, sill = Math.min(wl, F.sill(C.y + 0.005, WZ));
    k.to('ckLiningD').quad([-sill, C.y, WZ], [sill, C.y, WZ], [top, GY, WZ], [-top, GY, WZ], n);
    k.to('ckLiningD').quad([-wl, fy, WZ], [wl, fy, WZ], [wl, C.y, WZ], [-wl, C.y, WZ], n);
    for (const s of [-1, 1]) k.to('ckLiningD').quad([s * fw, FL, WZ], [s * wl, FL, WZ], [s * wl, fy, WZ], [s * fw, fy, WZ], n);
    // The well: its walls, roof and end
    k.to('ckLiningD').box(0, fy, (WZ + fz) / 2, fw * 2, 0.015, fz - WZ);
    for (const s of [-1, 1]) k.to('ckLiningD').box(s * fw, FL, (WZ + fz) / 2, 0.015, fy - FL, fz - WZ);
    k.to('ckLiningD').box(0, FL, fz, fw * 2, fy - FL, 0.015);
    k.to('ckFloor').box(0, FL - 0.02, (z0 + WZ) / 2, wall(z0) * 2, 0.02, WZ - z0);
    k.to('ckFloor').box(0, FL - 0.02, (WZ + fz) / 2, fw * 2, 0.02, fz - WZ);
    // Bulkhead behind the seat, up to the sill
    k.to('ckLiningD').box(0, FL, z0 - 0.01, wall(z0) * 2, C.y - FL, 0.02);
  }
  /** Ejection seat: bucket, back, head box, harness; the firing handle is part of the seat, not a control. */
  private seat() {
    const { EY, EZ, FL } = this, k = this.k, z = EZ - 0.12, sy = EY - 0.78;
    k.to('ckDark').box(0, FL, z - 0.05, 0.5, sy - FL - 0.04, 0.42);
    k.to('ckSeatPad').box(0, sy - 0.04, z + 0.02, 0.44, 0.08, 0.42);
    k.to('ckDark').slab([0, sy, z - 0.2], [0, EY + 0.04, z - 0.36], 0.5, 0.1);
    k.to('ckSeatPad').slab([0, sy + 0.06, z - 0.15], [0, EY - 0.08, z - 0.29], 0.4, 0.04);
    k.to('ckDark').box(0, EY - 0.02, z - 0.44, 0.34, 0.26, 0.16);
    k.to('ckYellow').box(0, EY + 0.1, z - 0.36, 0.08, 0.04, 0.04);
    for (const s of [-1, 1]) {
      k.to('ckDark').beam([s * 0.27, FL + 0.05, z - 0.3], [s * 0.27, EY + 0.15, z - 0.46], 0.04, 0.05);
      k.to('ckSeatPad').beam([s * 0.12, EY - 0.08, z - 0.28], [s * 0.1, sy + 0.08, z - 0.08], 0.05, 0.008);
    }
    // Firing handle between the knees, yellow and black
    k.to('ckBlackYellow').tube([[-0.06, sy + 0.02, z + 0.24], [-0.05, sy + 0.09, z + 0.27], [0.05, sy + 0.09, z + 0.27], [0.06, sy + 0.02, z + 0.24]], 0.009, 8);
  }
  /** Glareshield: head-up display and its combiner, up-front control panel, master lights. */
  private glareshield() {
    const { EY, EZ, GY, GZ, WZ } = this, F = this.F, k = this.k, hz = EZ + 0.6, hy = EY - 0.04, hh = 0.17, hw = 0.2;
    // Coaming over the panel, from its lip to the foot of the windscreen arch, as wide as the canopy lets it
    const fz = EZ + 0.93, fy = EY - 0.205, mz = (GZ + fz) / 2, my = GY - 0.01;
    const wr = F.sill(GY, GZ + 0.01) - 0.015, wm = F.sill(my, mz) - 0.015, wf = F.sill(fy, fz) - 0.015, rows: V3[][] = [];
    for (let i = 0; i <= 12; i++) {
      const x = -1 + i / 6, c = 1 - x * x * 0.35;
      rows.push([[x * wr, GY - 0.035, GZ + 0.012], [x * wr, GY - 0.004, GZ], [x * wr, GY + 0.004 * c, GZ + 0.03], [x * wm, my + 0.012 * c, mz], [x * wf, fy, fz]]);
    }
    k.to('ckGlare').loft(rows, { closed: false });
    // Projector of the head-up display on the coaming, its combiner in a thin frame
    const hb = hy - hh / 2 - 0.004;
    k.to('ckDark').box(0, GY - 0.01, (hz + 0.005 + WZ) / 2, 0.22, hb - GY + 0.01, WZ - hz - 0.005);
    const d = norm([0, hy - EY, hz - EZ]), v: V3 = norm([0, d[2], -d[1]]);
    const H = this.panel('hudC', [0, hy, hz], [1, 0, 0], v, hw, hh, '#000000', 200);
    H.holes.push([0, 0, hw, hh]);
    const fr = k.to('ckDark');
    for (const s of [-1, 1]) fr.beam(H.at(s * (hw / 2 + 0.003), -hh / 2 - 0.01), H.at(s * (hw / 2 + 0.003), hh / 2 + 0.003), 0.006, 0.006);
    fr.beam(H.at(-hw / 2 - 0.006, hh / 2 + 0.003), H.at(hw / 2 + 0.006, hh / 2 + 0.003), 0.006, 0.004);
    k.to('ckHudGlass').quad(H.at(-hw / 2, -hh / 2, 0.002), H.at(hw / 2, -hh / 2, 0.002), H.at(hw / 2, hh / 2, 0.002), H.at(-hw / 2, hh / 2, 0.002), H.n);
    const centre = Math.atan2(EY - hy, hz - EZ), fov = 2 * Math.atan2(hh / 2, Math.hypot(hy - EY, hz - EZ));
    // The black of the drawing lets the outside through: only the green symbols show on the glass
    this.screen('hud', H, 0, 0, hw, hh, 512, 436, (c, t) => drawHud(c, 512, 436, t, { centre, fov, hpa: this.hpa, std: this.std, ap: this.apText(t), warn: this.warnText(t) }), { hz: 20, bezel: 0, depth: 0.001, hud: true, on: () => this.pw, bright: () => 0.25 + this.S('dim.hud') * 0.95 });
    // Up-front control panel under the head-up display
    const U = this.facing('ufc', [0, EY - 0.2, EZ + 0.6], 0.32, 0.09, 0.35, 3000);
    this.sidesOf(U, 0.02, 'ckDark');
    this.screen('ufcScr', U, -0.075, 0.016, 0.15, 0.044, 600, 176, (c, t) => drawUfc(c, 600, 176, this.scratch, this.com || this.bus?.com.tuned() || 0, this.apText(t)), { hz: 8, bezel: 0.004, depth: -0.002, on: () => this.pw });
    const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'CLR', '0', '.'];
    const kx = (j: number) => 0.06 + (j % 3) * 0.03, ky = (j: number) => 0.03 - Math.floor(j / 3) * 0.02;
    keys.forEach((s, j) => { this.cap(U, kx(j), ky(j), 0.024, 0.015, 0.004, 'ckBlack'); U.text(kx(j), ky(j) - 0.001, s, s.length > 1 ? 0.0019 : 0.0028, { color: '#e8f0e8', weight: 700 }); });
    const pad = this.keypad(U, kx(4), ky(4), 0.09, 0.08, 'ufc.keys', T('Up-front control keypad (frequency, heading, altitude, pressure)'), keys.map((s, j) => ({ x: kx(j), y: ky(j), w: 0.024, h: 0.015, label: s, press: () => this.key(s) })));
    pad.get = () => this.scratch.length;
    pad.text = () => this.scratch;
    const fn: [string, string, () => void][] = [
      ['COM', 'Radio: tune the frequency typed (or show the one in use)', () => this.ufcCom()],
      ['HDG', 'Heading: hold the heading typed (or the present heading)', () => this.ufcHdg()],
      ['ALT', 'Altitude: climb or descend to the altitude typed (or hold this one)', () => this.ufcAlt()],
      ['A/P', 'Autopilot on or off', () => this.ufcAp()],
      ['BARO', 'Altimeter: pressure typed in hPa (or standard / local)', () => this.ufcBaro()],
    ];
    fn.forEach(([s, label, act], j) => {
      const x = -0.135 + j * 0.03, y = -0.03;
      this.button(U, x, y, 0.026, 0.014, { id: 'ufc.' + s.toLowerCase().replace('/', ''), label: T(label), act });
      U.text(x, y - 0.0185 + 0.0185, s, 0.0017, { color: '#e8f0e8', weight: 700 });
    });
    this.knob(U, 0.142, 0.026, { id: 'hud.brt', label: T('Head-up display brightness'), size: 0.006, ...this.sw('dim.hud') });
    this.lab(U, 0.142, 0.04, 'HUD', 0.0013);
    // Master caution and warning, either side of the panel
    for (const s of [-1, 1]) {
      const M = this.facing(s < 0 ? 'mastL' : 'mastR', [s * 0.235, EY - 0.2, EZ + 0.585], 0.1, 0.05, 0.35, 3000);
      this.sidesOf(M, 0.015, 'ckDark');
      if (s < 0) this.pbMom(M, 0, 0, 'mw', T('Master warning (press to silence)'), () => { if (this.sys) this.sys.masterWarning = false; }, () => ({ t: 'WARN', col: RED, on: !!this.sys?.masterWarning }), () => null, 0.034, 0.024);
      else this.pbMom(M, 0, 0, 'mc', T('Master caution (press to acknowledge)'), () => { if (this.sys) this.sys.masterCaution = false; }, () => ({ t: 'CAUTION', col: AMBER, on: !!this.sys?.masterCaution }), () => null, 0.034, 0.024);
    }
  }

  // ------------------------------------------------------------ main panel
  private mainPanel() {
    const { EY, EZ, PW } = this, P = this.facing('main', [0, EY - 0.4, EZ + 0.66], PW, 0.3, 0.22, 2200);
    this.sidesOf(P, 0.04, 'ckDark');
    this.lab(P, PW / 2 - 0.06, -0.135, this.V.name, 0.0024);
    const L = this.V.layout;
    if (L === 'three') [-0.235, 0, 0.235].forEach((x, i) => this.mfd(P, x, 0.012, 0.145, i));
    else if (L === 'gauges') {
      [-0.2, 0.2].forEach((x, i) => this.mfd(P, x, 0.03, 0.13, i));
      this.gauges(P);
    } else this.pano(P);
  }
  /** Multifunction display with its bezel keys: pages along the bottom, map range at the top, brightness. */
  private mfd(P: Panel, x: number, y: number, s: number, i: number) {
    const e = this.mfdE[i];
    this.screen('mfd' + i, P, x, y, s, s, 512, 512, (c, t) => drawMfd(c, 512, 512, this.page[i], t, this.sys, e), { hz: 10, bezel: 0.014, depth: -0.003, on: () => this.pw, bright: () => 0.15 + this.bright[i] * 0.85 });
    const kw = s * 0.15, by = y - s / 2 - 0.022;
    MFD_PAGES.forEach((p, j) => {
      const bx = x + s * (-0.36 + j * 0.18);
      // The key of the page shown is lit
      this.button(P, bx, by, kw, 0.011, { id: `mfd${i + 1}.${p.toLowerCase()}`, label: T('Display {0}: {1} page', i + 1, T(PAGE_NAME[p])), act: () => { this.page[i] = p; } }).get = () => (this.page[i] === p ? 1 : 0);
    });
    for (const [d, bx] of [[-1, x - s * 0.36], [1, x + s * 0.36]] as const)
      this.button(P, bx, y + s / 2 + 0.022, kw, 0.011, { id: `mfd${i + 1}.rng${d > 0 ? 'Up' : 'Dn'}`, label: T(d > 0 ? 'Display {0}: map range up' : 'Display {0}: map range down', i + 1), act: () => this.range(e, d), text: () => `${e.range} NM` });
    this.knob(P, x, y + s / 2 + 0.022, { id: `mfd${i + 1}.brt`, label: T('Display {0} brightness', i + 1), size: 0.005, get: () => this.bright[i], set: (q) => { this.bright[i] = q; } });
  }
  private range(e: EfisSide, d: number) {
    const R = [5, 10, 20, 40, 80, 160], j = R.indexOf(e.range);
    e.range = R[clamp((j < 0 ? 2 : j) + d, 0, R.length - 1)];
  }
  /** Wide panoramic display: two portals, each with its page tabs and range zones; one tab swaps them. */
  private pano(P: Panel) {
    const w = 0.6, h = 0.2, y = 0.02, half = (j: number) => (j ? w / 4 : -w / 4);
    this.screen('pano', P, 0, y, w, h, 1536, 512, (c, t) => {
      for (const j of [0, 1]) { c.save(); c.translate(j * 768, 0); c.beginPath(); c.rect(0, 0, 768, 512); c.clip(); drawMfd(c, 768, 512, this.page[j], t, this.sys, this.mfdE[j]); c.restore(); }
      c.fillStyle = '#1b1e21'; c.fillRect(766, 0, 4, 512);
      c.fillStyle = '#7fd0ff'; c.font = '700 22px Arial'; c.textAlign = 'center'; c.fillText('⇄', 768, 26);
    }, { hz: 10, bezel: 0.016, depth: -0.003, on: () => this.pw, bright: () => 0.15 + this.bright[0] * 0.85 });
    const keys: { x: number; y: number; w: number; h: number; label: string; press(): void }[] = [{ x: 0, y: y + h / 2 - 0.012, w: 0.03, h: 0.022, label: T('Swap the two portals'), press: () => { this.page.reverse(); this.mfdE.splice(0, 2, this.mfdE[1], this.mfdE[0]); } }];
    for (const j of [0, 1]) {
      MFD_PAGES.forEach((p, i) => keys.push({ x: half(j) + (w / 2) * (-0.36 + i * 0.18), y: y - h / 2 + 0.012, w: 0.04, h: 0.022, label: T('Portal {0}: {1} page', j + 1, T(PAGE_NAME[p])), press: () => { this.page[j] = p; } }));
      for (const d of [-1, 1]) keys.push({ x: half(j) + d * (w / 2) * 0.36, y: y + h / 2 - 0.012, w: 0.04, h: 0.022, label: T(d > 0 ? 'Portal {0}: map range up' : 'Portal {0}: map range down', j + 1), press: () => this.range(this.mfdE[j], d) });
    }
    // The touch zone reports the two pages shown and the map ranges
    const pad = this.keypad(P, 0, y + h / 2 - 0.012, w, h, 'pano.touch', T('Panoramic display (touch: page tabs, map range, swap)'), keys);
    pad.get = () => MFD_PAGES.indexOf(this.page[0]) * 10 + MFD_PAGES.indexOf(this.page[1]);
    pad.text = () => `${this.page[0]} ${this.mfdE[0].range} NM / ${this.page[1]} ${this.mfdE[1].range} NM`;
    this.knob(P, w / 2 + 0.02, y + 0.06, { id: 'pano.brt', label: T('Panoramic display brightness'), size: 0.006, get: () => this.bright[0], set: (q) => { this.bright[0] = q; } });
    this.lab(P, w / 2 + 0.02, y + 0.078, 'BRT', 0.0013);
  }
  /** Round standby instruments of the F-3: airspeed, attitude, altimeter with its pressure knob. */
  private gauges(P: Panel) {
    const y = -0.095, r = 0.075, S = 320;
    this.screen('asi', P, -0.09, y, r, r, S, S, (c, t) => drawGauge(c, S, S, 'KT', 800, [0, 200, 400, 600, 800], [{ v: t.ias * 1.943844 }], 760), { hz: 15, bezel: 0.006, depth: -0.003, analog: true });
    this.screen('adi', P, 0, y, r, r, S, S, (c, t) => drawAtt(c, S, t.pitch, t.roll, !!this.sys && this.sys.dcV > 18), { hz: 20, bezel: 0.006, depth: -0.003, analog: true });
    this.screen('alt', P, 0.09, y, r, r, S, S, (c, t) => drawAlt(c, S, t.altitude * FT, this.std ? 1013.25 : this.hpa), { hz: 15, bezel: 0.006, depth: -0.003, analog: true });
    this.encoder(P, 0.142, y - 0.03, { id: 'alt.baro', label: T('Altimeter pressure (push: standard)'), size: 0.006, step: (d) => { this.std = false; this.hpa = clamp(this.hpa + d, 900, 1080); }, press: () => { this.std = !this.std; }, text: () => (this.std ? 'STD' : `${this.hpa} hPa`) });
  }

  // ------------------------------------------------------------ lower side panels
  /** Left: landing gear and flaps; right: standby display and caution lights. */
  private auxPanels() {
    const { EZ, CY, TW } = this, x = Math.min(TW - 0.1, this.F.sill(this.C.y + 0.005, EZ + 0.5) - 0.07), y0 = CY, y1 = CY + 0.2, z0 = EZ + 0.43, z1 = EZ + 0.56;
    const c: V3 = [0, (y0 + y1) / 2, (z0 + z1) / 2], lean = Math.atan2(z1 - z0, y1 - y0), h = Math.hypot(y1 - y0, z1 - z0);
    const L = this.facing('auxL', [-x, c[1], c[2]], 0.13, h, lean, 2600, -0.25);
    const R = this.facing('auxR', [x, c[1], c[2]], 0.13, h, lean, 2600, 0.25);
    for (const P of [L, R]) this.sidesOf(P, 0.12, 'ckDark');
    // Landing gear handle, its lights and the flaps
    this.lab(L, 0.0, 0.088, 'LDG GEAR', 0.0018);
    (['NOSE', 'LEFT', 'RIGHT'] as const).forEach((s, j) => this.annLight(L, -0.035 + j * 0.035, 0.068, 0.028, 0.012, [s], GREEN, () => (this.tel?.gear ?? 1) > 0.98));
    this.annLight(L, 0.035, 0.045, 0.03, 0.012, ['TRANSIT'], RED, () => { const g = this.tel?.gear ?? 1; return g > 0.02 && g < 0.98; });
    const pos = (v: number): V3 => L.at(-0.03, 0.035 - v * 0.07, 0);
    this.lab(L, -0.055, 0.04, 'UP', 0.0013); this.lab(L, -0.055, -0.035, 'DN', 0.0013);
    L.rect(-0.03, 0, 0.008, 0.08, { fill: '#0a0b0c' });
    const node = this.part('FGear', pos(1), (q) => {
      q.to('ckMetal').beam([0, 0, 0], mul(L.n, 0.04), 0.005, 0.005);
      const c = mul(L.n, 0.046);
      q.to('ckWhite').drum(add(c, mul(L.u, -0.004)), add(c, mul(L.u, 0.004)), [[0, 0.013], [1, 0.013], [1, 0]], 16);
    });
    this.lever(node, { id: 'gear', label: T('Landing gear lever'), stops: 2, get: () => (this.gearCmd < 0 ? Math.round(this.tel?.gear ?? 1) : this.gearCmd),
      set: (v) => { if (v === 0 && this.tel?.onGround) { this.bus?.say('Landing gear: locked down on the ground', true); return; } this.gearCmd = v; this.gearT = 0; this.bus?.gear(v === 1); },
      text: (v) => (v ? 'DOWN' : 'UP'), handle: pos, pose: (nd, v) => { const p = pos(v); nd.position.set(p[0], p[1], p[2]); }, r: 0.02, rate: 6 });
    const nF = () => Math.max(1, this.tel?.flapSteps ?? this.def.spec.flapSteps);
    this.lab(L, 0.03, 0.005, 'FLAPS', 0.0016);
    // Switch up: flaps up; down: landing flaps (flapCmd counts flap positions, 0 = up)
    this.toggle(L, 0.03, -0.025, { id: 'flaps', label: T('Flap switch (up, take-off, landing)'), stops: 3, get: () => 2 - (this.flapCmd >= 0 ? this.flapCmd : Math.round(((this.tel?.flaps ?? 0) * 2) / nF())),
      set: (v) => { this.flapCmd = 2 - v; this.flapT = 0; this.bus?.flaps(Math.round(((2 - v) * nF()) / 2)); }, text: (v) => FLAP_POS[2 - v] ?? '' });
    this.lab(L, 0.03, -0.008, 'UP', 0.0011); this.lab(L, 0.03, -0.043, 'LDG', 0.0011);
    this.lab(L, -0.03, -0.068, 'PARK BRK', 0.0015);
    this.toggle(L, -0.03, -0.085, { id: 'park', label: T('Parking brake'), big: true, mat: 'ckRed', get: () => (this.tel?.parkingBrake ? 1 : 0), set: (v) => this.bus?.parkingBrake(v > 0), text: (v) => (v ? T('set') : T('released')) });
    this.button(L, 0.035, -0.085, 0.018, 0.012, { id: 'lightTest', label: T('Lights test (hold)'), act: () => { if (this.sys) this.sys.annTest = true; }, release: () => { if (this.sys) this.sys.annTest = false; } });
    this.lab(L, 0.035, -0.07, 'LT TEST', 0.0012);
    // Standby display, then the caution lights
    if (this.V.layout !== 'gauges') {
      this.screen('stby', R, 0, 0.045, 0.075, 0.075, 340, 340, (c, t) => drawIesi(c, 340, 340, t, this.std ? 1013.25 : this.hpa), { hz: 12, bezel: 0.006, depth: -0.003, on: () => !!this.sys?.powered('stby') });
      this.encoder(R, 0.048, 0.0, { id: 'stby.baro', label: T('Altimeter pressure (push: standard)'), size: 0.005, step: (d) => { this.std = false; this.hpa = clamp(this.hpa + d, 900, 1080); }, press: () => { this.std = !this.std; }, text: () => (this.std ? 'STD' : `${this.hpa} hPa`) });
    } else this.lab(R, 0, 0.06, 'CAUTION', 0.0024, true);
    const al = (id: string) => () => !!this.sys?.alerts.some((a) => a.id === id);
    const cautions: [string, string, () => boolean][] = [
      ['GEN', AMBER, al('gen')], ['FUEL LOW', AMBER, al('fuel')], ['SEAT', AMBER, al('seat')], ['CANOPY', RED, al('canopy')],
      ['JFS RUN', AMBER, al('jfs')], ['PARK BRK', AMBER, () => !!this.tel?.parkingBrake], ['SPD BRK', AMBER, () => (this.tel?.spoilers ?? 0) > 0.5], ['AP', GREEN, () => !!this.tel?.ap.on],
    ];
    cautions.forEach(([s, col, on], j) => this.annLight(R, -0.026 + (j % 2) * 0.052, -0.02 - Math.floor(j / 2) * 0.016, 0.048, 0.013, [s], col, on));
  }

  // ------------------------------------------------------------ consoles
  private console(s: number, id: string, len: number, z: number) {
    const { CY, TW } = this, w = 0.24;
    const P = this.panel(id, [s * (TW + 0.04 - w / 2), CY, z], [1, 0, 0], [0, 0, 1], w, len, this.V.pal.panel, 2200);
    this.sidesOf(P, CY - this.FL - 0.02, 'ckDark');
    return P;
  }
  /** Left console: throttle (and its thumb switches), engine start, trim, exterior lights. */
  private leftConsole() {
    const P = this.console(-1, 'conL', 0.72, this.EZ + 0.05), two = this.V.layout === 'pano';
    this.lab(P, 0.06, 0.345, 'THROTTLE', 0.0018);
    THR.forEach((s, j) => this.lab(P, 0.0, 0.07 + j * 0.035, s, 0.0012));
    P.rect(two ? 0.07 : 0.06, 0.19, two ? 0.06 : 0.016, 0.27, { fill: '#0a0b0c' });
    for (const [k, x] of (two ? [[0, 0.055], [1, 0.085]] : [[0, 0.06]]) as [number, number][]) this.throttle(P, x, k, two);
    // Engine start
    this.lab(P, 0.0, -0.035, 'ENGINE', 0.0018, true);
    const gE = this.guard(P, 0.0, -0.065, 0.02, 0.03, { id: 'engMasterGuard', label: T('Engine master switch guard') });
    const gF = this.guard(P, 0.055, -0.065, 0.02, 0.03, { id: 'fuelMasterGuard', label: T('Fuel master switch guard') });
    this.tg(P, -0.055, -0.08, 'jfs', 'JFS', 'Jet fuel starter (turns the engine for the start)', ['OFF', 'START']);
    this.tg(P, 0.0, -0.08, 'engMaster', 'ENG MASTER', 'Engine master switch', ['OFF', 'ON'], { guard: gE });
    this.tg(P, 0.055, -0.08, 'fuelMaster', 'FUEL MASTER', 'Fuel master switch', ['OFF', 'ON'], { guard: gF });
    this.tg(P, -0.07, -0.15, 'ign', 'IGN', 'Ignition', ['OFF', 'ON']);
    this.lab(P, -0.022, -0.128, 'SPD BRK', 0.0016);
    this.toggle(P, -0.022, -0.15, { id: 'spdBrk', label: T('Speed brake (in, out)'), get: () => (this.spbCmd >= 0 ? this.spbCmd : (this.tel?.spoilers ?? 0) > 0.5 ? 1 : 0), set: (v) => { this.spbCmd = v; this.spbT = 0; this.bus?.speedBrake(v > 0); }, text: (v) => (v ? 'OUT' : 'IN') });
    this.lab(P, 0.03, -0.128, 'TRIM', 0.0016);
    this.toggle(P, 0.03, -0.15, { id: 'trim', label: T('Pitch trim (forward: nose down, aft: nose up)'), stops: 3, spring: 1, momentary: [0, 2], get: () => this.trimHeld === 0 ? 1 : this.trimHeld > 0 ? 0 : 2, set: (v) => { this.trimHeld = v === 0 ? 1 : v === 2 ? -1 : 0; }, text: (v) => ['NOSE UP', '', 'NOSE DN'][v] ?? '' });
    // Exterior lights
    this.lab(P, 0.0, -0.215, 'EXT LIGHTS', 0.0018, true);
    this.tg(P, -0.07, -0.26, 'lt.nav', 'NAV', 'Navigation lights', ['OFF', 'ON']);
    this.tg(P, -0.025, -0.26, 'lt.beacon', 'ANTI-COLL', 'Anti-collision light', ['OFF', 'ON']);
    this.tg(P, 0.02, -0.26, 'lt.strobe', 'STROBE', 'Strobe lights', ['OFF', 'ON']);
    this.lab(P, 0.065, -0.238, 'LDG/TAXI', 0.0016);
    this.toggle(P, 0.065, -0.26, { id: 'lt.ldg', label: T('Landing and taxi light (off, taxi, landing)'), stops: 3, get: () => (this.S('lt.land') ? 2 : this.S('lt.taxi') ? 1 : 0), set: (v) => { this.sys?.set('lt.taxi', v === 1 ? 1 : 0); this.sys?.set('lt.land', v === 2 ? 1 : 0); }, text: (v) => ['OFF', 'TAXI', 'LDG'][v] ?? '' });
    for (const [sx, sy] of [[-0.11, 0.35], [0.11, 0.35], [-0.11, -0.35], [0.11, -0.35]]) P.screw(sx, sy, 0.0022);
  }
  /** Throttle lever in its slot: OFF (fuel cut), IDLE, steps, MIL (full dry thrust), AB (afterburner). */
  private throttle(P: Panel, x: number, k: number, two: boolean) {
    const grip = (q: Kit, top: V3) => {
      const r = two ? 0.014 : 0.02, ox = two ? 0 : -0.01;
      q.to('ckGrip').drum([top[0] + ox, top[1] - 0.005, top[2]], [top[0] + ox, top[1] + 0.06, top[2] + 0.012], [[0, r * 0.8], [0.35, r * 1.1], [0.8, r], [1, r * 0.55], [1, 0]], 14);
      q.to('ckGrey').drum([top[0] + ox - r * 0.9, top[1] + 0.045, top[2] + 0.01], [top[0] + ox - r * 1.2, top[1] + 0.045, top[2] + 0.01], [[0, 0.006], [1, 0.006], [1, 0]], 8);
    };
    this.slotLever(P, x, 0.19, { id: 'thr' + (k + 1), label: two ? T('Throttle {0} (both move together)', k + 1) : T('Throttle (off, idle, military, afterburner)'), stops: THR.length,
      get: () => this.thrNow(), set: (v) => this.thrSet(v), text: (v) => THR[v] ?? '', len: 0.13, a0: -0.55, a1: 0.55, depth: 0.03, grip, r: 0.035, rate: 8 });
  }
  private thrNow() {
    const t = this.tel;
    if (!t) return 0;
    if (this.S('throttleOff')) return 0;
    if (this.reheat) return 7;
    if (t.throttle >= 0.98) return 6;
    if (t.throttle < 0.1) return 1;
    return clamp(Math.round(t.throttle * 5) + 1, 2, 5);
  }
  private thrSet(v: number) {
    const bus = this.bus, sys = this.sys;
    if (!bus || !sys) return;
    sys.set('throttleOff', v === 0 ? 1 : 0);
    if (v < 7 && this.reheat) { this.reheat = false; bus.reheat(false); }
    if (v === 7) { this.reheat = true; bus.reheat(true); return; }
    bus.throttle(v <= 1 ? 0 : v === 6 ? 1 : (v - 1) * 0.2);
  }
  /** Right console: electrical, interior lighting, canopy and seat; the side stick of the F-2 at its front. */
  private rightConsole() {
    // Front end of the consoles: EZ + 0.41, rear end: EZ - 0.31; the side stick of the F-2 takes the front of the right one
    const side = this.V.stick === 'side', len = side ? 0.48 : 0.42, zc = side ? this.EZ - 0.07 : this.EZ + 0.2;
    const P = this.console(1, 'conR', len, zc), top = P.h / 2;
    if (!side) this.k.to('ckDark').box(this.TW + 0.04 - 0.12, this.FL, this.EZ - 0.16, 0.24, this.CY - 0.004 - this.FL, 0.3);
    this.lab(P, 0, top - 0.025, 'ELECTRICAL', 0.0018, true);
    this.tg(P, -0.05, top - 0.07, 'bat', 'BATT', 'Battery', ['OFF', 'ON']);
    this.tg(P, 0.0, top - 0.07, 'gen', 'GEN', 'Generator', ['OFF', 'ON']);
    this.lab(P, 0, top - 0.115, 'INT LIGHTS', 0.0018, true);
    this.knob(P, -0.04, top - 0.15, { id: 'dim.panel', label: T('Panel lighting'), size: 0.008, ...this.sw('dim.panel') });
    this.lab(P, -0.04, top - 0.132, 'PANEL', 0.0013);
    this.knob(P, 0.04, top - 0.15, { id: 'dim.flood', label: T('Flood lights'), size: 0.008, ...this.sw('dim.flood') });
    this.lab(P, 0.04, top - 0.132, 'FLOOD', 0.0013);
    const yb = -P.h / 2 + 0.09;
    this.lab(P, 0, yb + 0.05, 'CANOPY / SEAT', 0.0018, true);
    this.tg(P, -0.045, yb, 'canopy', 'CANOPY', 'Canopy (closed, open)', ['CLOSE', 'OPEN'], { big: true });
    this.tg(P, 0.045, yb, 'seatArm', 'SEAT', 'Ejection seat safety (safe, armed)', ['SAFE', 'ARMED'], { big: true, mat: 'ckYellow' });
    for (const [sx, sy] of [[-0.11, top - 0.01], [0.11, top - 0.01], [-0.11, -top + 0.01], [0.11, -top + 0.01]]) P.screw(sx, sy, 0.0022);
  }

  // ------------------------------------------------------------ stick
  private stick() {
    const { EY, EZ, FL, CY, TW } = this;
    if (this.V.stick === 'side') {
      const x = TW - 0.11, node = this.sideStick([x, CY + 0.005, EZ + 0.28], 1);
      this.k.to('ckDark').box(x, FL, EZ + 0.28, 0.16, CY - FL, 0.2);
      this.onPart(node, [-0.012, 0.17, 0.032], { id: 'apDisc', label: T('Stick: autopilot disconnect'), act: () => { if (this.tel?.ap.on) this.bus?.ap.disconnect(); } });
      this.onPart(node, [0, 0.12, 0.05], { id: 'ptt', label: T('Push to talk (air traffic control)'), act: () => this.bus?.press('radio') });
      return;
    }
    const base: V3 = [0, FL + 0.08, EZ + 0.36], top = EY - 0.52 - base[1];
    this.k.to('ckRubber').drum([0, FL, EZ + 0.36], [0, FL + 0.08, EZ + 0.36], [[0, 0.07], [0.5, 0.05], [1, 0.03], [1, 0]], 14);
    const node = this.part('FStick', base, (q) => {
      q.to('ckMetal').beam([0, 0, 0], [0, top, 0.02], 0.016, 0.016);
      const G = q.to('ckGrip');
      G.tube([[0, top - 0.01, 0.02], [0, top + 0.05, 0.03], [0, top + 0.11, 0.04], [0, top + 0.14, 0.045]], [0.019, 0.022, 0.021, 0.017], 14);
      q.to('ckRed').box(-0.012, top + 0.03, 0.058, 0.012, 0.03, 0.01);
      q.to('ckBlack').drum([0, top + 0.14, 0.045], [0, top + 0.15, 0.045], [[0, 0.008], [1, 0.008], [1, 0]], 10);
    });
    this.follow(node, (nd, dt, t, c) => { void t; const e = Math.min(1, dt * 14); nd.rotation.x += (c.pitch * 0.22 - nd.rotation.x) * e; nd.rotation.z += (-c.roll * 0.22 - nd.rotation.z) * e; });
    this.onPart(node, [-0.012, top + 0.03, 0.064], { id: 'apDisc', label: T('Stick: autopilot disconnect'), act: () => { if (this.tel?.ap.on) this.bus?.ap.disconnect(); } });
    this.onPart(node, [0, top + 0.15, 0.045], { id: 'ptt', label: T('Push to talk (air traffic control)'), act: () => this.bus?.press('radio') });
  }

  // ------------------------------------------------------------ up-front control logic
  private key(s: string) {
    if (s === 'CLR') { this.scratch = ''; return; }
    if (this.scratch.length >= 7 || (s === '.' && this.scratch.includes('.'))) return;
    this.scratch += s;
  }
  private typed(): number | null {
    const v = parseFloat(this.scratch);
    this.scratch = '';
    return Number.isFinite(v) ? v : null;
  }
  private ufcCom() {
    const bus = this.bus;
    if (!bus) return;
    const v = this.typed();
    if (v === null) { const f = bus.com.tuned(); bus.say(f ? T('COM {0}', f.toFixed(3)) : 'COM: no station tuned'); return; }
    if (v < 118 || v >= 137) { bus.say('COM: frequency out of the band (118 to 136.975)', true); return; }
    this.com = v;
    if (!bus.com.tune(v)) bus.say(T('COM {0}: no station heard on this frequency', v.toFixed(3)), true);
  }
  private ufcHdg() {
    const t = this.tel, bus = this.bus;
    if (!t || !bus) return;
    const v = this.typed();
    if (v !== null && (v < 0 || v > 360)) { bus.say('Heading: 0 to 360', true); return; }
    const h = v ?? Math.round(((t.heading * DEG) % 360 + 360) % 360);
    bus.ap.bug('hdg', h * RAD);
    if (t.ap.on) bus.ap.lateral('HDG');
    bus.say(T('Heading {0}', String(Math.round(h) % 360).padStart(3, '0')));
  }
  private ufcAlt() {
    const t = this.tel, bus = this.bus;
    if (!t || !bus) return;
    const v = this.typed();
    if (v === null) { if (t.ap.on) bus.ap.vertical('ALT'); else bus.ap.bug('alt', t.altitude); bus.say(T('Altitude {0} ft', Math.round((t.altitude * FT) / 100) * 100)); return; }
    if (v < 0 || v > 60000) { bus.say('Altitude: 0 to 60000 ft', true); return; }
    bus.ap.bug('alt', Math.round(v / 100) * 100 / FT);
    bus.say(T('Altitude {0} ft', Math.round(v / 100) * 100));
  }
  private ufcAp() {
    const t = this.tel, bus = this.bus;
    if (!t || !bus) return;
    if (!t.ap.on) bus.ap.bug('hdg', t.heading);
    bus.ap.toggle('HDG');
  }
  private ufcBaro() {
    const v = this.typed();
    if (v === null) { this.std = !this.std; this.bus?.say(this.std ? 'Altimeter: standard' : T('Altimeter {0} hPa', this.hpa)); return; }
    if (v < 900 || v > 1080) { this.bus?.say('Pressure: 900 to 1080 hPa', true); return; }
    this.hpa = Math.round(v); this.std = false;
    this.bus?.say(T('Altimeter {0} hPa', this.hpa));
  }
  private apText(t: Telemetry) {
    if (!t.ap.on) return '';
    const alt = Math.round((t.ap.alt * FT) / 100) * 100;
    return `AP ${t.ap.lat === 'HDG' ? `HDG ${String(Math.round(((t.ap.hdg * DEG) % 360 + 360) % 360)).padStart(3, '0')}` : t.ap.lat} ${t.ap.vert === 'ALT' ? `ALT ${alt}` : `${t.ap.vert} ${alt}`}`;
  }
  private warnText(t: Telemetry) {
    if (!t.onGround && t.agl < 300 && t.verticalSpeed < -25) return 'PULL UP';
    if (t.stall) return 'STALL';
    if (this.sys?.masterWarning) return 'WARNING';
    return '';
  }

  // ------------------------------------------------------------ every frame
  private frame(dt: number, t: Telemetry) {
    const dc = this.dc;
    this.light.integ = dc ? this.S('dim.panel') : 0;
    this.light.flood = dc ? this.S('dim.flood') : 0;
    this.light.dome = 0;
    this.light.storm = 0;
    this.light.ann = dc ? 1 : 0.12;
    // Afterburner: lit from the keyboard too (it rises), out when it falls or the thrust drops (the flight model's rule)
    const ab = t.afterburner;
    if (ab > this.abPrev + 1e-4 && ab > 0.05) this.reheat = true;
    else if (ab < this.abPrev - 1e-4 || t.throttle < 0.9) this.reheat = false;
    this.abPrev = ab;
    if (this.spbCmd >= 0 && (this.spbT += dt) > 2.5) this.spbCmd = -1;
    if (this.flapCmd >= 0 && (Math.round((t.flaps * 2) / Math.max(1, t.flapSteps)) === this.flapCmd || (this.flapT += dt) > 15)) { this.flapCmd = -1; this.flapT = 0; }
    if (this.gearCmd >= 0 && (Math.abs(t.gear - this.gearCmd) < 0.01 || (this.gearT += dt) > 15)) this.gearCmd = -1;
    this.common(dt, t);
  }
}

const PAGE_NAME: Record<MfdPage, string> = { HSI: 'navigation', ENG: 'engine', FUEL: 'fuel', SYS: 'systems', CHK: 'checklist' };
