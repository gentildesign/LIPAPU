import type { Matrix } from '@babylonjs/core/Maths/math.vector';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { T } from '@/core/i18n';
import { clamp, lerp } from '@/core/math';
import type { Telemetry } from '@/core/types';
import { add, mul, norm, type Kit, type V3 } from '@/engine/Geo';
import { Cockpit, FONT, type C2, type Panel } from './Cockpit';
import type { Ctl } from './types';

/** What every control factory needs: name, label, how to read and change the state. */
export interface CtlOpt {
  id: string;
  label: string;
  get(): number;
  set(v: number): void;
  text?(v: number): string;
  r?: number;
}

/** Lit legend of a push-button: lines of text, each lit or dark in its colour. */
export interface Leg {
  t: string;
  col: string;
  on: boolean;
  /** Boxed legend (Airbus 'ON' / 'OFF' frames are plain text; 'AVAIL' is boxed on some buttons). */
  box?: boolean;
}
export const AMBER = '#ffa51c', WHITE = '#f3f3ee', BLUE = '#3cb4ff', GREEN = '#36f06a', RED = '#ff3b2f', CYAN = '#4fe3ff';

/** Paints the face of a push-button: one or two halves, lit legends in colour, dark ones barely visible. */
export function paintPb(c: C2, W: number, H: number, test: boolean, top: Leg | null, bot: Leg | null, bars = false) {
  const half = (l: Leg | null, y0: number, h: number) => {
    if (!l) return;
    const on = l.on || test, f = Math.min(h * 0.62, (W * 1.35) / Math.max(3, l.t.length));
    c.font = `700 ${f}px ${FONT}`; c.textAlign = 'center'; c.textBaseline = 'middle';
    if (on) { c.shadowColor = l.col; c.shadowBlur = f * 0.35; }
    c.fillStyle = on ? l.col : '#2a2a28';
    c.fillText(l.t, W / 2, y0 + h / 2 + f * 0.05);
    c.shadowBlur = 0;
    if (l.box) { c.strokeStyle = on ? l.col : '#2a2a28'; c.lineWidth = Math.max(1, f * 0.1); c.strokeRect(W * 0.12, y0 + h * 0.14, W * 0.76, h * 0.72); }
  };
  c.fillStyle = '#121212'; c.fillRect(0, 0, W, H);
  if (bars) { c.fillStyle = '#1d1d1c'; c.fillRect(0, H / 2 - 1, W, 2); }
  half(top, 0, H / 2);
  half(bot, H / 2, H / 2);
}
/** Annunciator light: a block of text on a dark lens, lit or not. */
export function paintAnn(c: C2, W: number, H: number, lines: string[], col: string, on: boolean, bg = '#141413') {
  c.fillStyle = on ? mixBg(col) : bg; c.fillRect(0, 0, W, H);
  const f = Math.min((H / lines.length) * 0.72, (W * 1.5) / Math.max(4, ...lines.map((l) => l.length)));
  c.font = `700 ${f}px ${FONT}`; c.textAlign = 'center'; c.textBaseline = 'middle';
  if (on) { c.shadowColor = col; c.shadowBlur = f * 0.4; }
  c.fillStyle = on ? col : '#2e2d2a';
  lines.forEach((l, i) => c.fillText(l, W / 2, (H / lines.length) * (i + 0.5) + f * 0.05));
  c.shadowBlur = 0;
}
function mixBg(col: string) {
  const n = parseInt(col.slice(1), 16);
  return `rgb(${((n >> 16) & 255) * 0.16},${((n >> 8) & 255) * 0.16},${(n & 255) * 0.16})`;
}

/** Control factories shared by all cockpits: geometry, pivots, motion and the mouse, in panel axes. */
export abstract class Deck extends Cockpit {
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
  // ------------------------------------------------------------ switches
  /** Bat-handle toggle switch, 2 or 3 positions; position 0 is down. */
  toggle(P: Panel, x: number, y: number, o: CtlOpt & { stops?: number; spring?: number; momentary?: number[]; big?: boolean; guardedBy?: () => boolean; mat?: string }) {
    const Z = P.zoom, stops = o.stops ?? 2, L = (o.big ? 0.024 : 0.019) * Z, a = 0.42, R = (o.big ? 0.0028 : 0.0023) * Z;
    const B = this.bank('tog' + (o.big ? 'B' : '') + (Z > 1 ? 'Z' : '') + (o.mat ?? ''), (k) => {
      k.to(o.mat ?? 'ckChrome').drum([0, 0, 0.001], [0, 0, -L], [[0, R * 0.8], [0.62, R * 0.72], [0.8, R * 1.15], [0.95, R * 1.2], [1, R * 0.9], [1, 0]], 10);
    });
    // Mounting: hex nut and threaded collar, fixed
    const g = this.k.to('ckChrome');
    g.drum(P.at(x, y, 0), P.at(x, y, -0.0025), [[0, 0.0058 * Z], [1, 0.0058 * Z], [1, 0]], 6);
    g.drum(P.at(x, y, -0.0025), P.at(x, y, -0.0045), [[0, 0.0038 * Z], [1, 0.0036 * Z], [1, 0]], 10);
    return this.add({ id: o.id, label: o.label, kind: 'toggle', p: P.at(x, y, -0.012), r: o.r ?? 0.011 * Z, stops, spring: o.spring, momentary: o.momentary, get: o.get, text: o.text,
      set: (v) => { if (o.guardedBy && !o.guardedBy()) { this.bus?.say(LOCKED, true); return; } o.set(v); } },
    { bank: B, rest: P.matAt(x, y, -0.0045), pose: (v) => [stops === 1 ? 0 : -a + (2 * a * v) / (stops - 1), 0, 0] });
  }
  /** Rocker switch (light aircraft): the upper half pushed in is ON. */
  rocker(P: Panel, x: number, y: number, w: number, h: number, o: CtlOpt & { split?: boolean; color?: string }) {
    const key = `rock${Math.round(w * 1000)}x${Math.round(h * 1000)}${o.color ?? ''}`;
    const B = this.bank(key, (k) => {
      const d = 0.0055, g = k.to(o.color ?? 'ckBlack');
      g.quad([-w / 2, -h / 2, -d * 0.55], [w / 2, -h / 2, -d * 0.55], [w / 2, 0, -d], [-w / 2, 0, -d], [0, -0.3, -1]);
      g.quad([-w / 2, 0, -d], [w / 2, 0, -d], [w / 2, h / 2, -d * 0.55], [-w / 2, h / 2, -d * 0.55], [0, 0.3, -1]);
      for (const s of [-1, 1]) g.quad([s * w / 2, -h / 2, 0], [s * w / 2, h / 2, 0], [s * w / 2, h / 2, -d * 0.55], [s * w / 2, -h / 2, -d * 0.55], [s, 0, 0]);
      g.quad([-w / 2, -h / 2, 0], [w / 2, -h / 2, 0], [w / 2, -h / 2, -d * 0.55], [-w / 2, -h / 2, -d * 0.55], [0, -1, 0]);
      g.quad([-w / 2, h / 2, 0], [w / 2, h / 2, 0], [w / 2, h / 2, -d * 0.55], [-w / 2, h / 2, -d * 0.55], [0, 1, 0]);
      k.to('ckWhite').quad([-w * 0.3, h * 0.36, -d * 0.62], [w * 0.3, h * 0.36, -d * 0.62], [w * 0.3, h * 0.42, -d * 0.6], [-w * 0.3, h * 0.42, -d * 0.6], [0, 0.3, -1]);
    });
    this.frameBox(P, x, y, w + 0.004, h + 0.004, w + 0.0005, h + 0.0005, 0.002, 'ckBlack');
    return this.add({ id: o.id, label: o.label, kind: 'rocker', p: P.at(x, y, -0.005), r: o.r ?? Math.max(w, h) * 0.6, stops: 2, get: o.get, set: o.set, text: o.text },
      { bank: B, rest: P.matAt(x, y, -0.001), pose: (v) => [v > 0.5 ? 0.17 : -0.17, 0, 0] });
  }
  /** Rotary selector with a pointer; `angles` (radians, 0 up, clockwise) for each position. */
  rotary(P: Panel, x: number, y: number, o: CtlOpt & { angles: number[]; labels?: string[]; size?: number; style?: 'bar' | 'round' | 'arrow'; mat?: string; spring?: number; momentary?: number[]; labelSize?: number; key?: boolean }) {
    const r = (o.size ?? 0.009) * P.zoom, st = o.style ?? 'bar', key = `rot${st}${Math.round(r * 1e4)}${o.mat ?? ''}`;
    const B = this.bank(key, (k) => {
      const g = k.to(o.mat ?? 'ckKnob');
      if (st === 'bar') {
        g.drum([0, 0, 0], [0, 0, -0.004], [[0, r * 1.05], [1, r], [1, 0]], 18);
        g.box(0, -r * 1.05, -r * 0.6, r * 0.75, r * 2.1, r * 1.2, 0, 63);
      } else g.drum([0, 0, 0], [0, 0, -0.012], [[0, r], [0.75, r * 0.97], [0.9, r * 0.9], [1, r * 0.8], [1, 0]], 20);
      const tip = st === 'bar' ? -r * 1.2 - 0.0001 : -0.0121;
      k.to('ckWhite').quad([-r * 0.1, r * 0.15, tip], [r * 0.1, r * 0.15, tip], [r * 0.1, r * (st === 'bar' ? 1.02 : 0.95), tip], [-r * 0.1, r * (st === 'bar' ? 1.02 : 0.95), tip], [0, 0, -1]);
    });
    if (o.labels) P.dial(x, y, r * 1.5, o.labels, o.angles, o.labelSize ?? 0.0024);
    return this.add({ id: o.id, label: o.label, kind: o.key ? 'key' : 'rotary', p: P.at(x, y, -0.008), r: o.r ?? r * 1.6, stops: o.angles.length, spring: o.spring, momentary: o.momentary, get: o.get, set: o.set, text: o.text ?? ((v) => o.labels?.[v] ?? '') },
      { bank: B, rest: P.matAt(x, y, 0), pose: (v) => { const n = o.angles.length, q = clamp(v, 0, n - 1), i = Math.min(Math.floor(q), n - 2 < 0 ? 0 : n - 2), f = n > 1 ? q - i : 0; return [0, -((o.angles[i] ?? 0) * (1 - f) + (o.angles[i + 1] ?? o.angles[i] ?? 0) * f), 0]; }, rate: 18 });
  }
  /** Continuous knob 0..1 (light dimmers, volumes); turns 270°. */
  knob(P: Panel, x: number, y: number, o: CtlOpt & { size?: number; mat?: string; ring?: boolean }) {
    const r = (o.size ?? 0.008) * P.zoom, B = this.bank(`knob${Math.round(r * 1e4)}${o.mat ?? ''}`, (k) => {
      const g = k.to(o.mat ?? 'ckKnob');
      g.drum([0, 0, 0], [0, 0, -0.011], [[0, r], [0.2, r * 1.03], [0.8, r * 1.0], [0.92, r * 0.92], [1, r * 0.82], [1, 0]], 24);
      k.to('ckWhite').quad([-r * 0.09, r * 0.25, -0.0112], [r * 0.09, r * 0.25, -0.0112], [r * 0.09, r * 0.8, -0.0112], [-r * 0.09, r * 0.8, -0.0112], [0, 0, -1]);
    });
    if (o.ring !== false) P.draw((c, Q) => { c.strokeStyle = '#d8dad6'; c.lineWidth = Math.max(1, 0.0005 * Q.scale); c.beginPath(); c.arc(Q.px(x), Q.py(y), r * 1.45 * Q.scale, -Math.PI * 1.25, Math.PI * 0.25, false); c.stroke(); }, true);
    return this.add({ id: o.id, label: o.label, kind: 'knob', p: P.at(x, y, -0.008), r: o.r ?? r * 1.6, stops: 0, get: o.get, set: o.set, text: o.text ?? ((v) => `${Math.round(v * 100)} %`) },
      { bank: B, rest: P.matAt(x, y, 0), pose: (v) => [0, -(-2.36 + v * 4.71), 0] });
  }
  /**
   * Endless knob (autopilot targets, frequencies, baro): the wheel and drags turn it; a click pushes (left) or
   * pulls (right) it when `press` is given, else turns it one step.
   */
  encoder(P: Panel, x: number, y: number, o: { id: string; label: string; step(d: number): void; press?(d: number): void; text?(): string; size?: number; small?: number; mat?: string; r?: number; depth?: number }) {
    const r = o.size ?? 0.009, dz = o.depth ?? 0.012, key = `enc${Math.round(r * 1e4)}${o.small ? 's' + Math.round(o.small * 1e4) : ''}${o.mat ?? ''}`;
    const B = this.bank(key, (k) => {
      const g = k.to(o.mat ?? 'ckKnob'), n = 26;
      // Knurled skirt: alternate ridges
      g.drum([0, 0, 0], [0, 0, -dz], [[0, r], [0.85, r], [0.95, r * 0.94], [1, r * 0.88], [1, 0]], n);
      if (o.small) g.drum([0, 0, -dz], [0, 0, -dz - 0.008], [[0, o.small], [0.85, o.small], [1, o.small * 0.88], [1, 0]], 20);
      const tip = o.small ? -dz - 0.0081 : -dz - 0.0001;
      k.to('ckWhite').quad([-0.0005, (o.small ?? r) * 0.3, tip], [0.0005, (o.small ?? r) * 0.3, tip], [0.0005, (o.small ?? r) * 0.85, tip], [-0.0005, (o.small ?? r) * 0.85, tip], [0, 0, -1]);
    });
    let turn = 0;
    const c: Ctl = { id: o.id, label: o.label, kind: 'encoder', p: P.at(x, y, -dz * 0.7), r: o.r ?? r * 1.5, stops: 0, get: () => turn, set: () => undefined, text: o.text ? () => o.text!() : undefined,
      step: (d) => { turn += d; o.step(d); } };
    if (o.press) c.press = o.press;
    return this.add(c, { bank: B, rest: P.matAt(x, y, 0), pose: (v) => [0, -v * 0.26, 0], rate: 30 });
  }
  /**
   * Concentric knobs: a large outer ring and a small inner knob in front, each with its own function (radios, FMS,
   * course and baro). The inner one can also be pushed.
   */
  dual(P: Panel, x: number, y: number, o: { R?: number; r?: number; outer: Enc; inner: Enc & { press?(d: number): void } }) {
    const R = o.R ?? 0.0108, r = o.r ?? 0.0068, h1 = 0.0065, h2 = 0.0085;
    const Bo = this.bank(`dualO${Math.round(R * 1e4)}`, (k) => {
      const g = k.to('ckKnob');
      g.drum([0, 0, 0], [0, 0, -h1], [[0, R * 0.96], [0.12, R], [0.88, R], [1, R * 0.92], [1, r * 1.04]], 30);
      // Grip flutes, so that the ring is seen turning
      for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a); g.quad([c * R * 1.006 - s * 0.0007, s * R * 1.006 + c * 0.0007, -h1 * 0.15], [c * R * 1.006 + s * 0.0007, s * R * 1.006 - c * 0.0007, -h1 * 0.15], [c * R * 1.006 + s * 0.0007, s * R * 1.006 - c * 0.0007, -h1 * 0.85], [c * R * 1.006 - s * 0.0007, s * R * 1.006 + c * 0.0007, -h1 * 0.85], [c, s, 0]); }
    });
    const Bi = this.bank(`dualI${Math.round(r * 1e4)}`, (k) => {
      const g = k.to('ckKnob');
      g.drum([0, 0, -h1], [0, 0, -h1 - h2], [[0, r], [0.82, r], [1, r * 0.88], [1, 0]], 24);
      k.to('ckWhite').quad([-0.0004, r * 0.35, -h1 - h2 - 0.0001], [0.0004, r * 0.35, -h1 - h2 - 0.0001], [0.0004, r * 0.82, -h1 - h2 - 0.0001], [-0.0004, r * 0.82, -h1 - h2 - 0.0001], [0, 0, -1]);
    });
    const mk = (e: Enc, inner: boolean) => {
      let turn = 0;
      const c: Ctl = { id: e.id, label: e.label, kind: 'encoder', p: P.at(x, y, inner ? -h1 - h2 : -h1 * 0.5), r: inner ? r * 1.15 : R * 1.25, stops: 0, get: () => turn, set: () => undefined,
        text: e.text ? () => e.text!() : undefined, step: (d) => { turn += d; e.step(d); } };
      if (!inner) c.hole = r * 1.0;
      if (inner && o.inner.press) c.press = o.inner.press;
      return this.add(c, { bank: inner ? Bi : Bo, rest: P.matAt(x, y, 0), pose: (v) => [0, -v * 0.26, 0], rate: 30 });
    };
    return { outer: mk(o.outer, false), inner: mk(o.inner, true) };
  }
  /** Plain push-button (momentary); `act` runs on press. */
  button(P: Panel, x: number, y: number, w: number, h: number, o: { id: string; label: string; act(): void; release?(): void; mat?: string; text?(): string; r?: number; round?: boolean }) {
    const key = `pb${o.round ? 'r' : ''}${Math.round(w * 1e4)}x${Math.round(h * 1e4)}${o.mat ?? ''}`;
    const B = this.bank(key, (k) => {
      const g = k.to(o.mat ?? 'ckKnob'), d = 0.005;
      if (o.round) g.drum([0, 0, 0], [0, 0, -d], [[0, w / 2], [0.8, w / 2], [1, w * 0.45], [1, 0]], 16);
      else { g.quad([-w / 2, -h / 2, -d], [w / 2, -h / 2, -d], [w / 2, h / 2, -d], [-w / 2, h / 2, -d], [0, 0, -1]); for (const [a, b2, n] of [[[-w / 2, -h / 2], [w / 2, -h / 2], [0, -1, 0]], [[w / 2, -h / 2], [w / 2, h / 2], [1, 0, 0]], [[w / 2, h / 2], [-w / 2, h / 2], [0, 1, 0]], [[-w / 2, h / 2], [-w / 2, -h / 2], [-1, 0, 0]]] as [number[], number[], V3][]) g.quad([a[0], a[1], 0], [b2[0], b2[1], 0], [b2[0], b2[1], -d], [a[0], a[1], -d], n); }
    });
    let v = 0;
    return this.add({ id: o.id, label: o.label, kind: 'push', p: P.at(x, y, -0.004), r: o.r ?? Math.max(w, h) * 0.75, stops: 2, get: () => v, text: o.text ? () => o.text!() : undefined,
      set: (n) => { if (n && !v) o.act(); if (!n && v) o.release?.(); v = n; } },
    { bank: B, rest: P.matAt(x, y, 0), pose: (q) => [0, 0, q * 0.0018], rate: 30 });
  }
  /**
   * Alternate-action push-button with a lit legend (airliner overhead): each click flips it.
   * The legend is painted again whenever what it shows changes.
   */
  latch(P: Panel, x: number, y: number, o: CtlOpt & { top?: () => Leg | null; bot?: () => Leg | null; w?: number; h?: number; momentary?: boolean; guardedBy?: () => boolean }) {
    const w = (o.w ?? 0.018) * P.zoom, h = (o.h ?? 0.015) * P.zoom, ppm = 2600;
    const key = () => JSON.stringify([o.top?.(), o.bot?.()]);
    const uv = this.legend(Math.round(w * ppm), Math.round(h * ppm), key, (c, W, H, test) => paintPb(c, W, H, test, o.top?.() ?? null, o.bot?.() ?? null));
    this.boxOn(P, x, y, w + 0.003, h + 0.003, 0.0025, 'ckBlack');
    this.boxOn(P, x, y, w, h, 0.0045, 'ckBlack', -0.0025, false);
    this.faceOn(P, x, y, w, h, -0.007, 'ckLegend', uv);
    let held = 0;
    return this.add({ id: o.id, label: o.label, kind: o.momentary ? 'push' : 'latch', p: P.at(x, y, -0.007), r: o.r ?? Math.max(w, h) * 0.62, stops: 2, text: o.text,
      get: () => (o.momentary ? held : o.get()),
      set: (v) => { if (o.guardedBy && !o.guardedBy()) { this.bus?.say(LOCKED, true); return; } if (o.momentary) { if (v && !held) o.set(1); held = v; } else o.set(v); } });
  }
  /** Annunciator light (not a control): lit text block on its lens. */
  annunciator(P: Panel, x: number, y: number, w: number, h: number, key: () => string, paint: (c: C2, W: number, H: number, test: boolean) => void, ppm = 2400) {
    const z = 1 + (P.zoom - 1) * 0.7;
    w *= z; h *= z;
    const uv = this.legend(Math.round(w * ppm), Math.round(h * ppm), key, paint);
    this.boxOn(P, x, y, w + 0.002, h + 0.002, 0.003, 'ckBlack', 0, false);
    this.faceOn(P, x, y, w, h, -0.003, 'ckLegend', uv);
  }
  /** Hinged guard over a switch: it must be lifted before the switch can move. Returns a reader of its state. */
  guard(P: Panel, x: number, y: number, w: number, h: number, o: { id: string; label: string; mat?: string; open?: boolean }) {
    let open = o.open ? 1 : 0;
    const key = `gd${Math.round(w * 1e4)}x${Math.round(h * 1e4)}${o.mat ?? ''}`;
    const B = this.bank(key, (k) => {
      const g = k.to(o.mat ?? 'ckRed'), d = 0.026, t = 0.0012;
      g.quad([-w / 2, 0, -d], [w / 2, 0, -d], [w / 2, -h, -d], [-w / 2, -h, -d], [0, 0, -1]);
      g.quad([-w / 2, 0, -d + t], [w / 2, 0, -d + t], [w / 2, -h, -d + t], [-w / 2, -h, -d + t], [0, 0, 1]);
      for (const s of [-1, 1]) { g.quad([s * w / 2, 0, 0], [s * w / 2, -h, 0], [s * w / 2, -h, -d], [s * w / 2, 0, -d], [s, 0, 0]); g.quad([s * (w / 2 - t), 0, 0], [s * (w / 2 - t), -h, 0], [s * (w / 2 - t), -h, -d], [s * (w / 2 - t), 0, -d], [-s, 0, 0]); }
      g.quad([-w / 2, -h, 0], [w / 2, -h, 0], [w / 2, -h, -d], [-w / 2, -h, -d], [0, -1, 0]);
      k.to('ckMetal').drum([-w / 2 - 0.002, 0, -0.003], [w / 2 + 0.002, 0, -0.003], [[0, 0.0025], [1, 0.0025]], 8);
    });
    this.add({ id: o.id, label: o.label, kind: 'guard', p: P.at(x, y - h * 0.65, -0.026), r: Math.max(w, h) * 0.5, stops: 2, get: () => open, set: (v) => { open = v; }, text: (v) => (v ? T('open') : T('closed')) },
      { bank: B, rest: P.matAt(x, y + h / 2, -0.003), pose: (v) => [v * 1.75, 0, 0], rate: 10 });
    return () => open > 0.5;
  }
  /** Circuit breaker: pulled out it cuts its load. */
  breaker(P: Panel, x: number, y: number, o: CtlOpt) {
    const B = this.bank('cb', (k) => { k.to('ckBlack').drum([0, 0, 0], [0, 0, -0.0075], [[0, 0.0038], [0.7, 0.0038], [0.75, 0.0042], [1, 0.0042], [1, 0]], 12); k.to('ckWhite').drum([0, 0, -0.0015], [0, 0, -0.0045], [[0, 0.00385], [1, 0.00385]], 12); });
    this.k.to('ckChrome').drum(P.at(x, y, 0), P.at(x, y, -0.002), [[0, 0.0056], [1, 0.0056], [1, 0]], 6);
    return this.add({ id: o.id, label: o.label, kind: 'cb', p: P.at(x, y, -0.006), r: o.r ?? 0.0075, stops: 2, get: o.get, set: o.set, text: o.text ?? ((v) => (v ? T('pulled') : T('in'))) },
      { bank: B, rest: P.matAt(x, y, -0.002), pose: (v) => [0, 0, v ? -0.0045 : 0], rate: 20 });
  }
  /** Keypad: one control, the key is found where the click lands (MCDU, transponder, G1000 keys). */
  keypad(P: Panel, x: number, y: number, w: number, h: number, id: string, label: string, keys: { x: number; y: number; w: number; h: number; label: string; press(): void }[]) {
    const c: Ctl = { id, label, kind: 'pad', p: P.at(x, y, -0.004), r: Math.max(w, h) * 0.62, stops: 0, get: () => 0, set: () => undefined, n: P.n,
      local: (p) => { const d: V3 = [p[0] - P.o[0], p[1] - P.o[1], p[2] - P.o[2]]; return [d[0] * P.u[0] + d[1] * P.u[1] + d[2] * P.u[2], d[0] * P.v[0] + d[1] * P.v[1] + d[2] * P.v[2]]; },
      key: (lx, ly) => keys.find((q) => Math.abs(lx - q.x) <= q.w / 2 + 0.001 && Math.abs(ly - q.y) <= q.h / 2 + 0.001) ?? null };
    // The pick point sits on the panel plane, so that the ray hit is on the plane of the keys
    c.p = P.at(x, y, 0);
    return this.add(c);
  }

  // ------------------------------------------------------------ levers
  /**
   * Lever with its own part: `stops` detents (0 for a continuous lever 0..1), `handle(v)` the grip position used to
   * follow the mouse, `pose(node, v)` moves the part. The displayed value eases towards the real one.
   */
  lever(node: TransformNode, o: CtlOpt & { stops: number; handle(v: number): V3; pose(n: TransformNode, v: number): void; rate?: number; kind?: 'lever' | 'pull' | 'wheel'; step?: (d: number) => void }) {
    let cur = o.get();
    const c = this.add({ id: o.id, label: o.label, kind: o.kind ?? 'lever', p: o.handle(cur), r: o.r ?? 0.03, stops: o.stops, get: o.get, set: o.set, text: o.text, handle: o.handle, step: o.step });
    o.pose(node, cur);
    this.anim((dt) => {
      const want = o.get();
      if (want === cur) return;
      cur = Math.abs(want - cur) < 0.002 ? want : cur + (want - cur) * Math.min(1, dt * (o.rate ?? 10));
      o.pose(node, cur);
      c.p = o.handle(cur);
    });
    return c;
  }
  /** Part that only follows the aircraft (yokes, pedals, indicators). */
  follow(node: TransformNode, fn: (n: TransformNode, dt: number, t: Telemetry, c: { pitch: number; roll: number; yaw: number }) => void) {
    this.anim((dt, t, c) => fn(node, dt, t, c));
  }
  /** Builds geometry in a Kit with the panel's axes (for parts mounted on a panel). */
  static onPanel(P: Panel, k: Kit, mat: string) {
    return {
      box: (x: number, y: number, w: number, h: number, d: number, z0 = 0) => {
        const g = k.to(mat), c = [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]], z1 = z0 - d;
        g.quad(P.at(x + c[0][0], y + c[0][1], z1), P.at(x + c[1][0], y + c[1][1], z1), P.at(x + c[2][0], y + c[2][1], z1), P.at(x + c[3][0], y + c[3][1], z1), P.n);
        for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; g.quad(P.at(x + c[i][0], y + c[i][1], z0), P.at(x + c[j][0], y + c[j][1], z0), P.at(x + c[j][0], y + c[j][1], z1), P.at(x + c[i][0], y + c[i][1], z1), P.dir(c[i][0] + c[j][0], c[i][1] + c[j][1], 0)); }
      },
    };
  }
  /** Rest matrix helper, for cockpits that place instanced parts directly. */
  protected restAt(P: Panel, x: number, y: number, z = 0): Matrix {
    return P.matAt(x, y, z);
  }
}

export const LOCKED = 'Guarded switch: lift the guard first';
/** One function of an endless knob. */
export interface Enc {
  id: string;
  label: string;
  step(d: number): void;
  text?(): string;
}
