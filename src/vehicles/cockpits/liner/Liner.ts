import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { T } from '@/core/i18n';
import { clamp, clamp01, lerp } from '@/core/math';
import type { Telemetry } from '@/core/types';
import { add, cross, mul, norm, type Kit, type V3 } from '@/engine/Geo';
import type { VehicleDef } from '../../catalog';
import type { ModelBuilder } from '../../models/common';
import type { Dims } from '../../models/shapes';
import { FONT, type Palette, type Panel } from '../core/Cockpit';
import { AMBER, Deck, paintAnn, paintPb, RED, type Leg } from '../core/controls';
import type { Ctl } from '../core/types';
import { live } from '@/game/state';
import { settings } from '@/settings/SettingsManager';
import { atmo } from '@/weather/atmosphere';
import { efisSide, FT, KT, type EfisSide } from './efis';
import { drawAirspeed, drawAltimeter, drawCabinAlt, drawRadio, drawRmi, drawVertical } from './rounds';

/** Shape of a flight deck: flat windshield panes in a V, side windows in the walls, roof, floor, rear bulkhead. */
export interface Cab {
  floor: number;
  /** Rear bulkhead. */
  back: number;
  /** Inner half width of the hull at a height and station, and the inner roof height at a station. */
  W: (y: number, z: number) => number;
  top: (z: number) => number;
  /** Windshield: base (sill) height, z of its centre and of its corner; top height, z of its centre and corner. */
  ws: { yb: number; zb0: number; zbc: number; yt: number; zt0: number; ztc: number; post: number };
  /** Side windows, front to back: the first one starts at the corner post; z1 its rear edge, ys / yt its sill and top. */
  side: { z1: number; z0?: number; ys: number; yt: number }[];
  /** Glareshield: lip (rear edge) height and z. */
  glare: { y: number; z: number };
}

/** Legends of a lit push-button bound to a system switch. */
export interface PbOpt { top?: string; topCol?: string; topOn?: () => boolean; bot?: string; botCol?: string; botOn?: (v: number) => boolean; w?: number; h?: number; guard?: () => boolean; then?: (v: number) => void }

/**
 * Base of the airliner cockpits: the cab, crew seats, pedals, control columns or side sticks, the tiller, and the
 * common behaviours (lit push-buttons bound to the systems, master lights, targets of the autopilot, carried controls).
 */
export abstract class Liner extends Deck {
  readonly efis: [EfisSide, EfisSide] = [efisSide(), efisSide()];
  /** Controls carried by a moving part: their pick point follows it. */
  protected carried: { c: Ctl; node: TransformNode; p: V3 }[] = [];
  protected trimHeld = 0;
  wipers = 0;

  constructor(b: ModelBuilder, D: Dims, home: TransformNode, readonly def: VehicleDef, pal: Palette) {
    super(b, D, home, pal);
    const both = (m: { backFaceCulling: boolean; twoSidedLighting: boolean }) => { m.backFaceCulling = false; m.twoSidedLighting = true; };
    // Seen from both sides: under the panel and along the consoles nothing may let the ground through
    this.surface('ckDark', pal.dark, 0.78, 0, both);
    this.surface('ckLining', pal.trim, 0.82, 0, both);
    this.surface('ckLiningD', pal.dark, 0.85, 0, both);
    this.surface('ckGlare', '#17191a', 0.95, 0, both);
    this.surface('ckCarpet', pal.floor, 0.98, 0, both);
    this.surface('ckHead', '#d9d4c8', 0.92, 0, both);
    this.surface('ckPost', '#5a5f64', 0.7, 0, both);
    this.surface('ckSheep', '#7d7a74', 0.98, 0, (m) => { m.albedoTexture = this.b.canvas('ckFleece', 256, 256, (c) => {
      c.fillStyle = '#d8d4cc'; c.fillRect(0, 0, 256, 256);
      for (let i = 0; i < 9000; i++) { const q = Math.random(); c.strokeStyle = `rgba(${q > 0.45 ? '255,253,248' : '150,143,132'},${0.08 + Math.random() * 0.14})`; const x = Math.random() * 256, y = Math.random() * 256, a = Math.random() * 6.3; c.beginPath(); c.moveTo(x, y); c.lineTo(x + Math.cos(a) * 4, y + Math.sin(a) * 4); c.stroke(); }
    }); });
    this.surface('ckSide', pal.panel, 0.8, 0, both);
    this.surface('ckCard', '#e6e3d6', 0.8, 0, (m) => { m.albedoTexture = this.b.canvas('ckCheck', 512, 308, (c) => {
      c.fillStyle = '#fff'; c.fillRect(0, 0, 512, 308); c.fillStyle = '#17191b'; c.textBaseline = 'middle';
      c.font = `700 30px ${FONT}`; c.textAlign = 'center'; c.fillText('BEFORE TAKEOFF', 256, 30); c.fillRect(60, 48, 392, 2);
      c.font = `600 25px ${FONT}`;
      ['FLAPS|SET', 'TRIM|SET', 'FLIGHT CONTROLS|CHECKED', 'AUTOBRAKE|RTO'].forEach((l, i) => { const [a, b] = l.split('|'); c.textAlign = 'left'; c.fillText(a, 26, 74 + i * 29); c.textAlign = 'right'; c.fillText(b, 486, 74 + i * 29); });
      c.font = `700 30px ${FONT}`; c.textAlign = 'center'; c.fillText('LANDING', 256, 206); c.fillRect(60, 223, 392, 2);
      c.font = `600 25px ${FONT}`;
      ['GEAR|DOWN', 'FLAPS|SET'].forEach((l, i) => { const [a, b] = l.split('|'); c.textAlign = 'left'; c.fillText(a, 26, 248 + i * 29); c.textAlign = 'right'; c.fillText(b, 486, 248 + i * 29); });
    }); });
    this.surface('ckBook', '#8e1f1a', 0.7);
    this.surface('ckOxy', '#9b3a22', 0.6);
    this.surface('ckGrip', '#121212', 0.62);
    this.surface('ckBezel', '#2a2d30', 0.5, 0.1);
    this.surface('ckLogo', '#bfc4c8', 0.25, 0.8);
    this.efis[1].nav1 = 0; this.efis[1].nav2 = 1;
  }

  // ------------------------------------------------------------ helpers
  protected get sys() {
    return this.bus?.sys ?? null;
  }
  protected sw(id: string, then?: (v: number) => void) {
    return { get: () => this.sys?.get(id) ?? 0, set: (v: number) => { this.sys?.set(id, v); then?.(v); } };
  }
  protected S(id: string) {
    return this.sys?.get(id) ?? 0;
  }
  protected get dc() {
    return (this.sys?.dcV ?? 0) > 18;
  }
  /**
   * Lit push-button bound to a system switch (dark cockpit): lit legends say what is not normal. `off` lights the
   * lower legend when the switch is off, `fault` the upper one in amber.
   */
  protected pbSw(P: Panel, x: number, y: number, id: string, label: string, o: PbOpt = {}) {
    const io = this.sw(id, o.then), lit = () => this.dc;
    const top = (): Leg | null => (o.top ? { t: o.top, col: o.topCol ?? AMBER, on: lit() && !!o.topOn?.() } : null);
    const bot = (): Leg | null => (o.bot !== '' ? { t: o.bot ?? 'OFF', col: o.botCol ?? '#f3f3ee', on: lit() && (o.botOn ? o.botOn(io.get()) : io.get() === 0) } : null);
    return this.latch(P, x, y, { id, label, ...io, top, bot, w: o.w, h: o.h, guardedBy: o.guard, text: (v) => (v ? 'ON' : 'OFF') });
  }
  /** Momentary lit button: the master warning and caution lights, recall, test. */
  protected pbMom(P: Panel, x: number, y: number, id: string, label: string, act: () => void, top: () => Leg | null, bot: () => Leg | null = () => null, w = 0.02, h = 0.016) {
    return this.latch(P, x, y, { id, label, get: () => 0, set: () => act(), top, bot, w, h, momentary: true });
  }
  /** Master warning and caution pair, as on every glareshield. */
  protected masters(P: Panel, x: number, y: number, side: number, vertical = true) {
    const s = this.sys, d = vertical ? [0, -0.024] : [0.026, 0];
    this.pbMom(P, x, y, 'mw' + side, T('Master warning (press to silence)'), () => { if (this.sys) this.sys.masterWarning = false; }, () => ({ t: 'MASTER', col: RED, on: !!this.sys?.masterWarning && blink() }), () => ({ t: 'WARN', col: RED, on: !!this.sys?.masterWarning && blink() }), 0.024, 0.02);
    this.pbMom(P, x + d[0], y + d[1], 'mc' + side, T('Master caution (press to acknowledge)'), () => { if (this.sys) this.sys.masterCaution = false; }, () => ({ t: 'MASTER', col: AMBER, on: !!this.sys?.masterCaution }), () => ({ t: 'CAUT', col: AMBER, on: !!this.sys?.masterCaution }), 0.024, 0.02);
    void s;
  }
  /** Moves an autopilot target; several clicks within one frame all count. */
  private pend: Partial<Record<'hdg' | 'alt' | 'vs' | 'spd', { v: number; t: number }>> = {};
  protected bugTo(k: 'hdg' | 'alt' | 'vs' | 'spd', f: (cur: number) => number) {
    const p = this.pend[k], now = performance.now(), cur = p && now - p.t < 600 ? p.v : (this.tel?.ap[k] ?? 0), v = f(cur);
    this.pend[k] = { v, t: now };
    this.bus?.ap.bug(k, v);
  }
  protected hdgStep(d: number, big = false) { this.bugTo('hdg', (h) => { const deg = Math.round((h * 180) / Math.PI) + d * (big ? 10 : 1); return ((((deg % 360) + 360) % 360) * Math.PI) / 180; }); }
  protected altStep(d: number, ft = 100) { this.bugTo('alt', (a) => Math.max(0, Math.round((a * FT + d * ft) / ft) * ft) / FT); }
  protected spdStep(d: number) { this.bugTo('spd', (s) => (Math.round(s * KT) + d) / KT); }
  protected vsStep(d: number, fpm = 100) { this.bugTo('vs', (v) => clamp(Math.round((v * FT * 60 + d * fpm) / fpm) * fpm, -6000, 6000) / FT / 60); }

  // ------------------------------------------------------------ cab
  /**
   * Builds the cab, following the inside of the hull: windshield panes and posts, walls with their windows, roof,
   * glareshield top, floor, rear bulkhead with the door. Rows run along the aircraft; the front row follows the
   * corner post and the top of the windshield.
   */
  protected cab(C: Cab) {
    const k = this.k, W = C.W, w = C.ws;
    const zc = (y: number) => (y <= w.yb ? w.zbc : lerp(w.zbc, w.ztc, clamp01((y - w.yb) / (w.yt - w.yb))));
    const Xc = (y: number) => W(y, zc(y));
    const zv = (x: number, y: number) => { const t = clamp01((y - w.yb) / (w.yt - w.yb)); return lerp(lerp(w.zb0, w.zt0, t), zc(y), clamp01(Math.abs(x) / Xc(y))); };
    // Windshield panes, the centre post, frames
    for (const s of [-1, 1]) {
      const a: V3 = [s * w.post, w.yb, zv(w.post, w.yb)], b: V3 = [s * Xc(w.yb), w.yb, w.zbc], c: V3 = [s * Xc(w.yt), w.yt, w.ztc], d: V3 = [s * w.post, w.yt, zv(w.post, w.yt)];
      k.to('ckGlass').quad(a, b, c, d, [0, 0, 1]);
      k.to('ckPost').quad([0, w.yb, w.zb0], a, d, [0, w.yt, w.zt0], [0, -0.2, -1]);
      const L = k.to('ckPost');
      L.beam(add(a, [0, 0.008, -0.014]), add(b, [-s * 0.01, 0.008, -0.014]), 0.024, 0.016);
      L.beam(add(d, [0, -0.01, -0.014]), add(c, [-s * 0.01, -0.01, -0.014]), 0.024, 0.02);
      L.beam(add(b, [-s * 0.016, 0, -0.012]), add(c, [-s * 0.016, 0, -0.012]), 0.06, 0.034);
      L.beam(add(a, [-s * 0.004, 0, -0.014]), add(d, [-s * 0.004, 0, -0.014]), 0.034, 0.022);
      // Windshield wiper resting on the outside of the pane
      const ft = add(a, [s * 0.05, 0.02, 0.016]), arm: V3 = [s * 0.36, 0.03, -(w.zb0 - w.zbc) * 0.4], ax = norm(cross(add(b, mul(a, -1)), add(d, mul(a, -1)))), axis = new Vector3(...ax);
      const wip = this.part('Wiper' + s, ft, (q) => {
        q.to('ckBlack').beam([0, 0, 0], mul(arm, 0.55), 0.012, 0.008);
        q.to('ckBlack').beam(mul(arm, 0.3), arm, 0.01, 0.006);
        q.to('ckRubber').beam(add(mul(arm, 0.3), mul(ax, -0.004)), add(arm, mul(ax, -0.004)), 0.005, 0.006);
      });
      let ph = 0;
      this.follow(wip, (nd, dt) => {
        // A last sweep brings the arm back to its rest when the wipers are switched off
        if (this.wipers || Math.sin(ph / 2) > 0.03) ph = (ph + dt * (this.wipers > 1 ? 7 : 4)) % (Math.PI * 2);
        else ph = 0;
        nd.rotationQuaternion = Quaternion.RotationAxis(axis, s * (0.5 - 0.5 * Math.cos(ph)) * 1.15);
      });
    }
    // Rows along the cab; the last one is the front edge, which follows the corner post
    const sides = C.side.flatMap((q) => [q.z1, q.z0 ?? w.ztc]), zs: number[] = [];
    for (let z = C.back; z < w.ztc - 0.05; z += 0.3) zs.push(z);
    zs.push(...sides, w.ztc);
    const Z = [...new Set(zs.map((z) => Math.round(z * 1000) / 1000))].filter((z) => z >= C.back && z <= w.ztc).sort((a, b) => a - b);
    const ys = [...new Set([C.floor, C.floor + 0.3, w.yb - 0.25, w.yb, ...C.side.flatMap((q) => [q.ys, q.yt]), w.yt].map((y) => Math.round(y * 1000) / 1000))].filter((y) => y >= C.floor && y <= w.yt).sort((a, b) => a - b);
    const RX = 8;
    // One ring per row: left wall up, roof across, right wall down
    const ring = (z: number | null): V3[] => {
      const out: V3[] = [];
      for (const y of ys) { const zz = z ?? zc(y); out.push([-W(y, zz), y, zz]); }
      for (let i = 1; i < RX; i++) {
        const u = -1 + (2 * i) / RX;
        if (z === null) { const x = u * Xc(w.yt); out.push([x, w.yt, zv(x, w.yt)]); }
        else { const xe = W(w.yt, z), top = Math.max(w.yt, C.top(z)); out.push([u * xe, w.yt + (top - w.yt) * Math.sqrt(1 - u * u), z]); }
      }
      for (let j = ys.length - 1; j >= 0; j--) { const y = ys[j], zz = z ?? zc(y); out.push([W(y, zz), y, zz]); }
      return out;
    };
    const rows = [...Z.map((z) => ring(z)), ring(null)], nY = ys.length;
    const glassAt = (zm: number, ym: number, front: boolean) => C.side.some((q, i) => (front ? i === 0 && q.z0 === undefined : zm > q.z1 && zm < (q.z0 ?? w.ztc)) && ym > q.ys && ym < q.yt);
    for (let r = 0; r + 1 < rows.length; r++) {
      const A = rows[r], B = rows[r + 1], front = r + 1 === rows.length - 1, n = A.length;
      for (let j = 0; j + 1 < n; j++) {
        const a = A[j], b = A[j + 1], c = B[j + 1], d = B[j], wall = j < nY - 1 || j >= n - nY;
        const ym = (a[1] + b[1]) / 2, zm = (a[2] + d[2]) / 2;
        const mat = wall && glassAt(zm, ym, front) ? 'ckGlass' : wall ? 'ckLining' : 'ckHead';
        const mid = mul(add(add(a, b), add(c, d)), 0.25);
        k.to(mat).quad(a, d, c, b, [-mid[0], (C.top(mid[2]) + C.floor) / 2 - mid[1], 0]);
      }
    }
    // Window frames: sill, top and rear edge of each side window; the front of the first is the corner post
    for (const s of [-1, 1]) for (const q of C.side) {
      const L = k.to('ckLining'), z0 = q.z0 ?? zc((q.ys + q.yt) / 2), x = (y: number, z: number) => s * (W(y, z) - 0.014);
      L.beam([x(q.ys, q.z1), q.ys, q.z1], [x(q.ys, z0), q.ys, q.z0 ?? zc(q.ys)], 0.04, 0.03);
      L.beam([x(q.yt, q.z1), q.yt, q.z1], [x(q.yt, z0), q.yt, q.z0 ?? zc(q.yt)], 0.04, 0.03);
      L.beam([x(q.ys, q.z1), q.ys, q.z1], [x(q.yt, q.z1), q.yt, q.z1], 0.035, 0.045);
      if (q.z0 !== undefined) L.beam([x(q.ys, q.z0), q.ys, q.z0], [x(q.yt, q.z0), q.yt, q.z0], 0.035, 0.045);
    }
    // Glareshield top: from the lip to the foot of the windshield, across the cab
    const gl: V3[][] = [];
    for (let i = 0; i <= 12; i++) { const u = -1 + i / 6, x = u * (Xc(w.yb) - 0.004); gl.push([[x, C.glare.y, C.glare.z], [x, lerp(C.glare.y, w.yb, 0.65), lerp(C.glare.z, zv(x, w.yb), 0.5)], [x, w.yb + 0.003, zv(x, w.yb) - 0.006]]); }
    k.to('ckGlare').loft(gl, { closed: false });
    // Closure behind the instrument panel, under the foot of the windshield: nothing shows between the panels
    const fw: V3[][] = [];
    for (let i = 0; i <= 12; i++) { const u = -1 + i / 6, x = u * (Xc(w.yb) - 0.002); fw.push([[x, w.yb + 0.004, zv(x, w.yb) - 0.004], [u * (W(w.yb - 0.42, w.zbc) - 0.002), w.yb - 0.42, zv(x, w.yb) - 0.004], [u * (W(C.floor, w.zbc) - 0.002), C.floor, zv(x, w.yb) - 0.004]]); }
    k.to('ckDark').loft(fw, { closed: false });
    // Floor, following the hull
    const F: V3[][] = [];
    for (const z of [...Z, w.zbc]) F.push([[-W(C.floor, z), C.floor, z], [W(C.floor, z), C.floor, z]]);
    k.to('ckCarpet').loft(F, { closed: false });
    // Rear bulkhead, and the flight deck door in it
    const R = rows[0], ctr: V3 = [0, (C.floor + C.top(C.back)) / 2, C.back];
    for (let j = 0; j < R.length; j++) k.to('ckLiningD').triFlat(ctr, R[j], R[(j + 1) % R.length], [0, 0, 1]);
    const dz = C.back + 0.012, dh = Math.min(1.88, C.top(C.back) - C.floor - 0.12), dx = 0.06;
    this.k.to('ckLining').box(dx, C.floor, dz, 0.74, dh, 0.02);
    this.k.to('ckLiningD').box(dx, C.floor + dh, dz, 0.8, 0.04, 0.03);
    this.k.to('ckMetal').beam([dx + 0.3, C.floor + dh * 0.5, dz + 0.03], [dx + 0.18, C.floor + dh * 0.5, dz + 0.03], 0.02, 0.018);
    this.k.to('ckBlack').drum([dx, C.floor + dh * 0.78, dz + 0.01], [dx, C.floor + dh * 0.78, dz + 0.02], [[0, 0.012], [1, 0.012], [1, 0]], 10);
  }

  // ------------------------------------------------------------ fittings shared by the airliners
  /** Round dial behind glass, with its ring and fasteners; `again` shows the same dial on the other pilot's side. */
  protected round(id: string, P: Panel, x: number, y: number, d: number, draw: (c: CanvasRenderingContext2D, S: number, t: Telemetry) => void, again = false) {
    const S = 220;
    if (again) this.k.to('ckS' + id).quad(P.at(x - d / 2, y - d / 2, 0.003), P.at(x + d / 2, y - d / 2, 0.003), P.at(x + d / 2, y + d / 2, 0.003), P.at(x - d / 2, y + d / 2, 0.003), P.n, [0, 0, 1, 1]);
    if (again) { P.holes.push([x, y, d, d]); this.well(P, x, y, d, d, -0.0006, 0.0032); this.frameBox(P, x, y, d + 0.01, d + 0.01, d, d, 0.004, 'ckBezel'); }
    else this.screen(id, P, x, y, d, d, S, S, (c, t) => draw(c, S, t), { hz: 7, bezel: 0.005, depth: -0.003, analog: true, bright: () => this.S('dim.panel') * atmo.night });
  }
  /** Bearing of the next fix, else of the destination, for the heading dial. */
  private toFix(): number | null {
    const q = live.target, t = this.tel;
    return q && t ? Math.atan2(q.x - t.x, q.z - t.z) : null;
  }
  /** Six standby dials under the displays of a pilot: speed, height, vertical speed, heading, radio height, cabin. */
  protected dials(P: Panel, y: number, i: number, xs: number[], d = 0.076) {
    const vmo = this.def.spec.vMax * KT, a = i > 0;
    const L: [string, (c: CanvasRenderingContext2D, S: number, t: Telemetry) => void][] = [
      ['rdSpd', (c, S, t) => drawAirspeed(c, S, t.ias * KT, vmo)],
      ['rdAlt', (c, S, t) => drawAltimeter(c, S, t.altitude * FT, this.efis[0].std ? 1013 : this.efis[0].hpa)],
      ['rdVs', (c, S, t) => drawVertical(c, S, t.verticalSpeed * FT * 60)],
      ['rdHdg', (c, S, t) => drawRmi(c, S, t.heading, this.toFix())],
      ['rdRa', (c, S, t) => drawRadio(c, S, t.agl * FT, this.efis[0].mins)],
      ['rdCab', (c, S, t) => { const ft = t.altitude * FT, cab = Math.min(ft, ft < 1000 ? ft : 1000 + (ft - 1000) * 0.17), p = (h: number) => 14.7 * Math.pow(Math.max(0.05, 1 - h / 145442), 5.256); drawCabinAlt(c, S, cab, p(cab) - p(ft)); }],
    ];
    L.forEach(([id, fn], j) => { this.round(id, P, xs[j], y, d, fn, a); for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) P.screw(xs[j] + sx * (d / 2 + 0.0065) * 0.96, y + sy * (d / 2 + 0.0065) * 0.96, 0.0022); });
  }
  /**
   * Outboard panel of a pilot: loudspeaker volumes, keys to the most used functions of the game, wipers, map light,
   * and an air outlet. Everything on it works.
   */
  protected sidePanel(P: Panel, i: number, lab: string) {
    const txt = (x: number, y: number, s: string, sz = 0.0034) => P.text(x, y, s, sz, { color: lab, weight: 700 }), n = i + 1, st = settings;
    const rule = (y: number, s: string) => { const w = s.length * 0.0021 + 0.01; txt(0, y, s, 0.0042); P.line([[-0.13, y], [-w, y]], lab, 0.0006); P.line([[w, y], [0.13, y]], lab, 0.0006); };
    rule(0.235, 'AUDIO');
    ([['radioVolume', 'VHF', 'Radio volume'], ['masterVolume', 'MASTER', 'Master volume'], ['engineVolume', 'ENG', 'Engine volume'], ['environmentVolume', 'AMBIENT', 'Ambience volume'], ['uiVolume', 'CHIMES', 'Chimes and buttons volume'], ['musicVolume', 'MUSIC', 'Music volume']] as const).forEach(([key, name, what], j) => {
      const x = -0.085 + (j % 3) * 0.085, y = 0.2 - Math.floor(j / 3) * 0.055;
      txt(x, y + 0.021, name);
      this.knob(P, x, y, { id: `aud${n}.${key}`, label: T(what), size: 0.0095, get: () => st.get()[key], set: (q) => st.set({ [key]: q }), text: (q) => `${Math.round(q * 100)} %` });
    });
    rule(0.108, 'QUICK KEYS');
    const keys = ([['ATC', 'radio', 'Talk to air traffic control'], ['COMMS', 'comms', 'Radio panel'], ['MAP', 'map', 'Navigation map'], ['VIEW', 'camera', 'Next camera'], ['HUD', 'hud', 'Toggle HUD'], ['TIME +', 'warpUp', 'Time faster (cruise)'], ['TIME \u2212', 'warpDown', 'Time slower'], ['DESCENT', 'skip', 'Skip to the descent'], ['PAUSE', 'pause', 'Pause']] as const).map(([name, act, what], j) => {
      const x = -0.085 + (j % 3) * 0.085, y = 0.08 - Math.floor(j / 3) * 0.036, w = 0.066, h = 0.026;
      this.cap(P, x, y, w, h, 0.005, 'ckBezel');
      P.rect(x, y, w, h, { fill: '#23272b', stroke: '#7d868d', lw: 0.0009, r: 0.003 });
      P.text(x, y, name, name.length > 6 ? 0.0056 : 0.0066, { color: '#f6f7f4', weight: 700 });
      return { x, y, w, h, label: T(what), press: () => { this.bus?.sound('click'); this.bus?.press(act); } };
    });
    this.keypad(P, 0, 0.044, 0.26, 0.115, 'quick' + n, T('Quick keys'), keys);
    rule(-0.03, 'WIPERS  \u00b7  LIGHT');
    this.rotary(P, -0.07, -0.075, { id: 'wiper' + n, label: T('Windshield wipers (off, slow, fast)'), angles: [-0.8, 0, 0.8], labels: ['OFF', 'SLOW', 'FAST'], labelSize: 0.003, size: 0.012, get: () => this.wipers, set: (q) => { this.wipers = q; }, text: (q) => ['OFF', 'SLOW', 'FAST'][q] ?? '' });
    txt(0.02, -0.052, 'FLOOD'); this.knob(P, 0.02, -0.075, { id: 'wl.flood' + n, label: T('Flood lights'), size: 0.0095, ...this.sw('dim.flood') });
    txt(0.09, -0.052, 'DOME'); this.toggle(P, 0.09, -0.075, { id: 'wl.dome' + n, label: T('Dome light'), ...this.sw('lt.dome'), text: (q) => (q ? 'ON' : 'OFF') });
    // Air outlet: ring and louvres
    const c = P.at(0, -0.165), G = this.k, ring = (r: number, z0: number, z1: number, mat: string) => G.to(mat).drum(P.at(0, -0.165, -z0), P.at(0, -0.165, -z1), [[0, r], [1, r * 0.92], [1, r * 0.8]], 28);
    ring(0.052, 0, 0.012, 'ckBezel');
    for (let j = -3; j <= 3; j++) { const w = Math.sqrt(Math.max(0, 0.04 ** 2 - (j * 0.0115) ** 2)); G.to('ckBlack').beam(P.at(-w, -0.165 + j * 0.0115, -0.006), P.at(w, -0.165 + j * 0.0115, -0.006), 0.009, 0.0018); }
    void c;
    P.rect(0, -0.165, 0.08, 0.08, { fill: '#08090a', r: 0.04 });
  }
  /** Folding table under the displays (side-stick aircraft): a click slides it out towards the pilot. */
  protected tray(P: Panel, x: number, y: number, w: number, i: number) {
    let out = 0, q = 0;
    P.rect(x, y, w + 0.02, 0.036, { fill: '#0c0d0e', r: 0.004 });
    const o = P.at(x, y, 0.29), node = this.part('Tray' + i, o, (k) => {
      k.to('ckGrey').box(0, -0.008, -0.145, w, 0.014, 0.29);
      k.to('ckDark').box(0, -0.012, -0.292, w, 0.026, 0.008);
      k.to('ckMetal').box(0, -0.004, -0.298, 0.07, 0.008, 0.006);
    });
    this.follow(node, (nd, dt) => { q += (out - q) * Math.min(1, dt * 6); nd.position.set(o[0], o[1], o[2] - q * 0.25); });
    this.button(P, x, y - 0.032, 0.05, 0.012, { id: 'tray' + (i + 1), label: T('Folding table (in or out)'), mat: 'ckBezel', act: () => { out = 1 - out; }, text: () => (out ? T('out') : T('in')) });
    P.text(x, y - 0.046, 'TABLE', 0.002, { color: '#e9ecea' });
  }

  /**
   * Side console of a pilot, wall to knee, and what lies on it: oxygen mask box, document pocket with the quick
   * reference handbook, cup holder, headset on its hook, torch. `x` is the edge on the pilot's side.
   */
  protected sideConsole(s: number, W: (y: number, z: number) => number, x: number, yt: number, floor: number, zs: number[], o: { front: number }) {
    const k = this.k, rows = zs.map((z): V3[] => [[s * (W(yt, z) - 0.004), yt, z], [s * x, yt, z], [s * x, floor + 0.01, z]]), z0 = zs[0], cx = s * (x + 0.1);
    k.to('ckSide').loft(rows, { closed: false });
    // Closed at the front, rounded edge along the top, seams between the lids
    const z1 = zs[zs.length - 1];
    k.to('ckSide').quad([s * x, floor + 0.01, z1], [s * (W(floor + 0.01, z1) - 0.004), floor + 0.01, z1], [s * (W(yt, z1) - 0.004), yt, z1], [s * x, yt, z1], [0, 0, 1]);
    k.to('ckRubber').beam([s * x, yt, z0], [s * x, yt, z1], 0.012, 0.012);
    for (const z of [z0 + 0.32, z0 + 0.62]) k.to('ckBlack').box(s * (x + (W(yt, z) - x) / 2), yt + 0.0004, z, W(yt, z) - x - 0.02, 0.0006, 0.003);
    // Oxygen mask in its box: doors, red grips, hose
    const oz = z0 + 0.2;
    k.to('ckGrey').box(cx, yt, oz, 0.15, 0.03, 0.18);
    k.to('ckDark').box(cx, yt + 0.03, oz, 0.13, 0.004, 0.16);
    for (const q of [-1, 1]) k.to('ckOxy').box(cx + q * 0.022, yt + 0.034, oz + 0.02, 0.022, 0.022, 0.07);
    k.to('ckRubber').tube([[cx, yt + 0.04, oz - 0.03], [cx + 0.04, yt + 0.055, oz - 0.06], [cx + 0.055, yt + 0.045, oz - 0.02], [cx + 0.045, yt + 0.034, oz + 0.05]], 0.009, 8);
    // Document pocket along the wall
    const pz = z0 + 0.46, px = s * (W(yt + 0.05, pz) - 0.05);
    k.to('ckDark').box(px, yt, pz, 0.05, 0.13, 0.24);
    k.to('ckBook').box(px - s * 0.004, yt + 0.02, pz - 0.03, 0.018, 0.15, 0.16);
    k.to('ckWhite').box(px + s * 0.012, yt + 0.02, pz + 0.02, 0.012, 0.135, 0.17);
    // Cup holder with its cup, torch in its clip
    const hz = o.front;
    k.to('ckBlack').drum([cx, yt, hz], [cx, yt + 0.022, hz], [[0, 0.046], [1, 0.046], [1, 0.037], [0.2, 0.036]], 22);
    k.to('ckWhite').drum([cx, yt + 0.004, hz], [cx, yt + 0.085, hz], [[0, 0.026], [1, 0.035], [1, 0.032], [0.8, 0.031], [0.8, 0]], 22);
    k.to('ckBook').drum([cx, yt + 0.03, hz], [cx, yt + 0.05, hz], [[0, 0.0302], [1, 0.0322]], 22);
    k.to('ckMetal').drum([px, yt + 0.03, hz - 0.08], [px, yt + 0.03, hz + 0.06], [[0, 0], [0, 0.013], [0.7, 0.013], [0.76, 0.019], [1, 0.019], [1, 0]], 14);
    // Headset on its hook behind the side window
    const wz = z0 + 0.1, wy = yt + 0.42, wx = s * (W(wy, wz) - 0.03), arc: V3[] = [];
    k.to('ckMetal').beam([wx + s * 0.02, wy + 0.1, wz], [wx - s * 0.03, wy + 0.1, wz], 0.012, 0.008);
    for (let i = 0; i <= 8; i++) { const a = (i / 8) * Math.PI; arc.push([wx - s * 0.02, wy + Math.sin(a) * 0.095, wz + Math.cos(a) * 0.075]); }
    k.to('ckBlack').tube(arc, 0.007, 8);
    for (const q of [-1, 1]) k.to('ckLeather').drum([wx - s * 0.002, wy - 0.02, wz + q * 0.075], [wx - s * 0.045, wy - 0.02, wz + q * 0.075], [[0, 0.026], [0.2, 0.034], [0.85, 0.034], [1, 0.026], [1, 0]], 18);
    k.to('ckBlack').tube([[wx - s * 0.03, wy - 0.03, wz + 0.075], [wx - s * 0.06, wy - 0.07, wz + 0.1], [wx - s * 0.075, wy - 0.075, wz + 0.05]], 0.0035, 6);
  }

  // ------------------------------------------------------------ crew seats
  /** Crew seat on its rails, with armrests and a sheepskin cover. */
  protected crewSeat(x: number, z: number, floor: number, inboard: number, color = 'ckSeat') {
    const k = this.k, sy = floor + 0.46;
    for (const s of [-0.17, 0.17]) k.to('ckMetal').beam([x + s, floor + 0.01, z + 0.25], [x + s, floor + 0.01, z - 0.45], 0.03, 0.02);
    k.to('ckDark').box(x, floor + 0.02, z - 0.1, 0.34, sy - floor - 0.08, 0.4);
    const S = k.to(color), C = k.to('ckSheep');
    S.box(x, sy - 0.08, z - 0.12, 0.5, 0.1, 0.5);
    C.box(x, sy + 0.02, z - 0.12, 0.44, 0.04, 0.46);
    S.slab([x, sy, z - 0.39], [x, sy + 0.66, z - 0.5], 0.5, 0.12);
    C.slab([x, sy + 0.05, z - 0.33], [x, sy + 0.62, z - 0.43], 0.42, 0.03);
    S.slab([x, sy + 0.7, z - 0.5], [x, sy + 0.86, z - 0.52], 0.3, 0.12);
    // Armrests: the inboard one folds, both on short posts
    for (const s of [-1, 1]) {
      const ax = x + s * 0.27;
      k.to('ckDark').beam([ax, sy + 0.05, z - 0.36], [ax, sy + 0.2, z - 0.36], 0.03, 0.03);
      S.box(ax, sy + 0.2, z - 0.18, 0.06, 0.05, 0.34);
    }
    // Harness straps over the back
    for (const s of [-1, 1]) k.to('ckDark').beam([x + s * 0.12, sy + 0.82, z - 0.48], [x + s * 0.09, sy + 0.3, z - 0.36], 0.045, 0.006);
    void inboard;
  }

  // ------------------------------------------------------------ pedals, tiller
  protected pedals(xp: number, z: number, floor: number) {
    for (const s of [-1, 1]) {
      const x = xp + s * 0.1, at: V3 = [x, floor + 0.36, z];
      const node = this.part(`Ped${Math.round(xp * 100)}${s}`, at, (q) => {
        q.to('ckMetal').beam([0, 0, 0], [0, -0.18, -0.06], 0.02, 0.015);
        q.to('ckBlack').box(0, -0.31, -0.09, 0.1, 0.15, 0.02);
        q.to('ckRubber').box(0, -0.3, -0.102, 0.088, 0.13, 0.006);
      });
      this.follow(node, (nd, dt, t, c) => { const e = Math.min(1, dt * 10); nd.position.z += (at[2] - s * c.yaw * 0.06 - nd.position.z) * e; nd.rotation.x += (t.brake * 0.25 - nd.rotation.x) * e; });
    }
  }
  /** Nose wheel steering handle on the side console: it follows the rudder on the ground. */
  protected tiller(x: number, y: number, z: number) {
    const node = this.part('Tiller' + Math.round(x * 100), [x, y, z], (q) => {
      q.to('ckBlack').drum([0, 0, 0], [0, 0.012, 0], [[0, 0.045], [1, 0.045], [1, 0]], 18);
      q.to('ckGrip').beam([0, 0.016, 0], [0, 0.016, 0.07], 0.018, 0.016);
      q.to('ckGrip').drum([0, 0.016, 0.07], [0, 0.06, 0.075], [[0, 0.012], [1, 0.011], [1, 0]], 10);
    });
    this.follow(node, (nd, dt, t, c) => { const want = t.onGround ? -c.yaw * 1.2 : 0; nd.rotation.y += (want - nd.rotation.y) * Math.min(1, dt * 8); });
  }

  // ------------------------------------------------------------ control columns and side sticks
  /** Control column with a ram's horn wheel; returns the node of the wheel, for controls carried on it. */
  protected column(x: number, floor: number, z: number, top: number, o: { horns?: boolean } = {}) {
    const base: V3 = [x, floor + 0.05, z];
    const col = this.part('Col' + Math.round(x * 100), base, (q) => {
      q.to('ckDark').box(0, -0.05, 0, 0.11, 0.1, 0.16);
      q.to('ckGrip').beam([0, 0.04, 0], [0, top - floor - 0.12, -0.05], 0.06, 0.05);
    });
    const hub: V3 = [0, top - floor - 0.1, -0.06];
    // The wheel hangs from the column: its place is relative to it
    const wheel = this.part('Wheel' + Math.round(x * 100), hub, (q) => {
      const G = q.to('ckGrip');
      G.drum([0, 0, 0.01], [0, 0, -0.05], [[0, 0.035], [0.5, 0.04], [1, 0.03], [1, 0]], 18);
      for (const h of [-1, 1]) G.tube([[h * 0.03, 0, -0.04], [h * 0.1, -0.025, -0.05], [h * 0.165, -0.01, -0.055], [h * 0.19, 0.04, -0.055], [h * 0.19, 0.1, -0.05], ...(o.horns === false ? [] : [[h * 0.17, 0.13, -0.045] as V3])], [0.016, 0.017, 0.019, 0.02, 0.021, 0.018].slice(0, o.horns === false ? 5 : 6), 10);
      // Checklist card on the hub
      q.to('ckGrip').box(0, -0.034, -0.054, 0.108, 0.068, 0.012);
      q.to('ckCard').quad([-0.05, -0.03, -0.0606], [0.05, -0.03, -0.0606], [0.05, 0.03, -0.0606], [-0.05, 0.03, -0.0606], [0, 0, -1]);
    }, col);
    this.follow(col, (nd, dt, t, c) => { void t; nd.rotation.x += (c.pitch * 0.14 - nd.rotation.x) * Math.min(1, dt * 12); });
    this.follow(wheel, (nd, dt, t, c) => { void t; nd.rotation.z += (-c.roll * 1.2 - nd.rotation.z) * Math.min(1, dt * 12); });
    return wheel;
  }
  /** Side stick on its console (fly-by-wire): it follows the pilot's inputs. Returns the grip node. */
  protected sideStick(at: V3, side: number) {
    const k = this.k;
    k.to('ckRubber').drum(at, add(at, [0, 0.012, 0]), [[0, 0.04], [0.5, 0.034], [1, 0.03], [1, 0]], 16);
    const node = this.part('Stick' + side, add(at, [0, 0.01, 0]), (q) => {
      const G = q.to('ckGrip');
      G.drum([0, 0, 0], [0, 0.05, 0.004], [[0, 0.012], [1, 0.012]], 10);
      G.tube([[0, 0.05, 0.004], [0, 0.09, 0.012], [-side * 0.004, 0.14, 0.022], [-side * 0.008, 0.17, 0.03]], [0.019, 0.022, 0.021, 0.017], 14);
      q.to('ckRed').drum([-side * 0.006, 0.168, 0.03], [-side * 0.018, 0.172, 0.034], [[0, 0.008], [1, 0.008], [1, 0]], 10);
      q.to('ckBlack').box(0, 0.12, 0.042, 0.016, 0.014, 0.012);
    });
    this.follow(node, (nd, dt, t, c) => { void t; const e = Math.min(1, dt * 14); nd.rotation.x += (c.pitch * 0.3 - nd.rotation.x) * e; nd.rotation.z += (-c.roll * 0.3 - nd.rotation.z) * e; });
    return node;
  }
  /** Control without its own moving part, on a moving part: the pick point follows. */
  protected onPart(node: TransformNode, p: V3, o: { id: string; label: string; act(): void; release?(): void; r?: number; momentary?: boolean }) {
    let v = 0;
    const c = this.add({ id: o.id, label: o.label, kind: 'push', p: [0, 0, 0], r: o.r ?? 0.009, stops: 2, get: () => v, set: (n) => { if (n && !v) o.act(); if (!n && v) o.release?.(); v = n; } });
    this.carried.push({ c, node, p });
    return c;
  }

  // ------------------------------------------------------------ lit annunciators of the panels
  protected annLight(P: Panel, x: number, y: number, w: number, h: number, lines: string[], col: string, on: () => boolean) {
    this.annunciator(P, x, y, w, h, () => (this.dc && on() ? '1' : '0'), (c, W2, H2, test) => paintAnn(c, W2, H2, lines, col, (this.dc && on()) || test));
  }
  protected legendPb(c: CanvasRenderingContext2D, W2: number, H2: number, test: boolean, top: Leg | null, bot: Leg | null) {
    paintPb(c, W2, H2, test, top, bot);
  }

  /** Pick points of carried controls, every frame. */
  protected carry() {
    if (!this.carried.length) return;
    const inv = this.home.computeWorldMatrix(true).clone().invert();
    for (const q of this.carried) { const w = Vector3.TransformCoordinates(new Vector3(...q.p), q.node.computeWorldMatrix(true)), l = Vector3.TransformCoordinates(w, inv); q.c.p = [l.x, l.y, l.z]; }
  }
  /** Electric pitch trim held on a wheel or stick. */
  protected trimTick(dt: number) {
    if (this.trimHeld && this.dc) this.bus?.trim(this.trimHeld * dt * 0.006);
  }
  /** Frame of a panel standing on supports in the cab (pedestal sides, consoles). */
  protected sidesOf(P: Panel, depth: number, mat = 'ckDark') {
    const g = this.k.to(mat), c = [[-P.w / 2, -P.h / 2], [P.w / 2, -P.h / 2], [P.w / 2, P.h / 2], [-P.w / 2, P.h / 2]];
    for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; g.quad(P.at(c[i][0], c[i][1], 0.0005), P.at(c[j][0], c[j][1], 0.0005), P.at(c[j][0], c[j][1], depth), P.at(c[i][0], c[i][1], depth), P.dir(c[i][0] + c[j][0], c[i][1] + c[j][1], 0)); }
  }
  /**
   * Lever pivoting in a slot of a panel (power, condition, flap levers): `a0`..`a1` its travel, radians from the
   * panel's normal towards the panel's up direction (forwards on a pedestal); `grip(q, top)` builds the handle at the top of the shaft.
   */
  protected slotLever(P: Panel, x: number, y: number, o: { id: string; label: string; stops: number; get(): number; set(v: number): void; text(v: number): string; len: number; a0: number; a1: number; grip: (q: Kit, top: V3) => void; r?: number; rate?: number; depth?: number; step?: (d: number) => void }) {
    const piv = P.at(x, y, o.depth ?? 0.03), ang = (v: number) => lerp(o.a0, o.a1, o.stops > 1 ? v / (o.stops - 1) : v);
    const node = this.part('Lv' + o.id, piv, (q) => { q.to('ckMetal').beam([0, -0.01, 0], [0, o.len, 0], 0.007, 0.011); o.grip(q, [0, o.len, 0]); });
    const dirAt = (v: number): V3 => { const a = ang(v); return norm(add(mul(P.n, Math.cos(a)), mul(P.v, Math.sin(a)))); };
    return this.lever(node, { id: o.id, label: o.label, stops: o.stops, get: o.get, set: o.set, text: o.text, r: o.r ?? 0.035, rate: o.rate, step: o.step,
      handle: (v) => add(piv, mul(dirAt(v), o.len)),
      pose: (nd, v) => { const d = dirAt(v); nd.rotation.set(Math.atan2(d[2], d[1]), 0, 0); } });
  }
  /** Every frame: carried pick points and the electric trim; the family adds its own. */
  protected common(dt: number, t: Telemetry) {
    this.carry();
    this.trimTick(dt);
    void t;
  }
}

const blink = () => Math.floor(performance.now() / 500) % 2 === 0;
