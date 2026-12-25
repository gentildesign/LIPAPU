import { settle } from '@/engine/canvas';
import { PointLight } from '@babylonjs/core/Lights/pointLight';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Material } from '@babylonjs/core/Materials/material';
import type { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import type { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import '@babylonjs/core/Meshes/thinInstanceMesh';
import { clamp, clamp01 } from '@/core/math';
import type { Telemetry } from '@/core/types';
import { add, cross, dot, Kit, mul, norm, sub, type V3 } from '@/engine/Geo';
import { hex } from '@/engine/Materials';
import { atmo } from '@/weather/atmosphere';
import { resolvedQuality } from '@/settings/SettingsManager';
import type { ModelBuilder } from '../../models/common';
import type { Dims } from '../../models/shapes';
import type { CockpitApi, CockpitBus, Ctl, View } from './types';

export type C2 = CanvasRenderingContext2D;

/** Colours of one cockpit. `glow` tints the back-lit lettering. */
export interface Palette {
  panel: string;
  dark: string;
  frame: string;
  trim: string;
  seat: string;
  cloth: string;
  floor: string;
  knob: string;
  label: string;
  glow: [number, number, number];
}

// ------------------------------------------------------------ atlas of printed panels
/** One big canvas shared by many panels: one material, one draw call. The lettering also goes to a smaller glow canvas. */
class Atlas {
  readonly tex: DynamicTexture;
  readonly glow: DynamicTexture;
  readonly ops: ((c: C2, g: C2) => void)[] = [];
  private x = 4;
  private y = 4;
  private row = 0;
  constructor(b: ModelBuilder, readonly name: string, readonly S: number, readonly G: number) {
    this.tex = b.canvas(name, S, S, (c) => { c.fillStyle = '#4a4e52'; c.fillRect(0, 0, S, S); }, true, true);
    this.glow = b.canvas(name + 'g', G, G, (c) => { c.fillStyle = '#000'; c.fillRect(0, 0, G, G); }, true, true);
  }
  alloc(w: number, h: number): [number, number] | null {
    w = Math.ceil(w); h = Math.ceil(h);
    if (w > this.S - 8) return null;
    if (this.x + w > this.S - 4) { this.x = 4; this.y += this.row + 6; this.row = 0; }
    if (this.y + h > this.S - 4) return null;
    const at: [number, number] = [this.x, this.y];
    this.x += w + 6;
    this.row = Math.max(this.row, h);
    return at;
  }
  paint() {
    const c = this.tex.getContext() as unknown as C2, g = this.glow.getContext() as unknown as C2;
    g.save();
    g.scale(this.G / this.S, this.G / this.S);
    for (const op of this.ops) { c.save(); g.save(); op(c, g); c.restore(); g.restore(); }
    g.restore();
    settle(this.tex);
    settle(this.glow);
  }
}

export interface TextOpt {
  align?: CanvasTextAlign;
  color?: string;
  weight?: number;
  /** Lit from behind at night (default true). */
  glow?: boolean;
  /** Boxed caption, as section titles of airliner panels. */
  box?: boolean;
  italic?: boolean;
  font?: string;
}
export const FONT = '"Arial Narrow", "Roboto Condensed", "Liberation Sans Narrow", Arial, sans-serif';

/**
 * A flat panel of the cockpit, with its own frame: x to the right, y up as the pilot reads it, z into the panel.
 * Its face is printed in an atlas: paint, lettering, lines and fasteners; the controls sit on it.
 */
export class Panel {
  readonly n: V3;
  readonly rest: Matrix;
  private X = 0;
  private Y = 0;
  private k = 1;
  atlas: Atlas | null = null;
  /** Controls and lettering of the panel drawn larger than life (overhead panels, read from a distance). */
  zoom = 1;
  /** Openings cut in the plate (x, y, w, h): displays and dials sit in them, so that no two surfaces ever lie
   *  a fraction of a millimetre apart (far from the world origin the GPU cannot tell such surfaces apart). */
  readonly holes: [number, number, number, number][] = [];
  constructor(readonly id: string, readonly o: V3, readonly u: V3, readonly v: V3, readonly w: number, readonly h: number, readonly color: string, readonly ppm: number) {
    this.n = norm(cross(v, u));
    const m = norm(mul(this.n, -1));
    this.rest = Matrix.FromValues(u[0], u[1], u[2], 0, v[0], v[1], v[2], 0, m[0], m[1], m[2], 0, o[0], o[1], o[2], 1);
  }
  /** Point of the panel: x right, y up, z into it (negative z stands out towards the pilot). */
  at(x: number, y: number, z = 0): V3 {
    const { o, u, v, n } = this;
    return [o[0] + u[0] * x + v[0] * y - n[0] * z, o[1] + u[1] * x + v[1] * y - n[1] * z, o[2] + u[2] * x + v[2] * y - n[2] * z];
  }
  /** Direction in aircraft axes of a direction given in panel axes. */
  dir(x: number, y: number, z: number): V3 {
    const { u, v, n } = this;
    return [u[0] * x + v[0] * y - n[0] * z, u[1] * x + v[1] * y - n[1] * z, u[2] * x + v[2] * y - n[2] * z];
  }
  /** Rest matrix of a control at (x, y), z into the panel. */
  matAt(x: number, y: number, z = 0): Matrix {
    const p = this.at(x, y, z), m = this.rest.clone();
    m.setTranslationFromFloats(p[0], p[1], p[2]);
    return m;
  }
  /** Place the panel in an atlas at `k` pixels per metre (its own `ppm`, lowered by the quality level). */
  place(a: Atlas, X: number, Y: number, k = this.ppm) {
    this.atlas = a; this.X = X; this.Y = Y; this.k = k;
  }
  uv(): [number, number, number, number] {
    const a = this.atlas!, S = a.S;
    return [this.X / S, 1 - (this.Y + this.h * this.k) / S, (this.X + this.w * this.k) / S, 1 - this.Y / S];
  }
  /** Pixel of the atlas for a point of the panel. */
  px(x: number) { return this.X + (x + this.w / 2) * this.k; }
  py(y: number) { return this.Y + (this.h / 2 - y) * this.k; }
  get scale() { return this.k; }
  private op(fn: (c: C2) => void, glow: boolean) {
    this.pending.push({ fn, glow });
  }
  readonly pending: { fn: (c: C2) => void; glow: boolean }[] = [];
  /** Lettering; `size` is the height of the capitals in metres. */
  text(x: number, y: number, s: string, size = 0.0032, o: TextOpt = {}) {
    // Small lettering is drawn larger than on the real panels: a screen shows far less detail than an eye at half a metre
    const cap = size * this.zoom * (size < 0.0018 ? 1.42 : size < 0.0024 ? 1.34 : size < 0.0034 ? 1.2 : 1);
    this.op((c) => {
      const f = cap * this.k * 1.38;
      c.font = `${o.italic ? 'italic ' : ''}${o.weight ?? 600} ${f}px ${o.font ?? FONT}`;
      c.textAlign = o.align ?? 'center';
      c.textBaseline = 'middle';
      c.fillStyle = o.color ?? '#eef0ee';
      const X = this.px(x), Y = this.py(y);
      if (o.box) { const w = c.measureText(s).width + f * 0.7; c.strokeStyle = c.fillStyle; c.lineWidth = Math.max(1, f * 0.09); c.strokeRect(X - (o.align === 'left' ? f * 0.35 : o.align === 'right' ? w - f * 0.35 : w / 2), Y - f * 0.62, w, f * 1.24); }
      c.fillText(s, X, Y + f * 0.04);
    }, o.glow !== false);
  }
  /** Lines in panel metres; `w` line width in metres. */
  line(pts: [number, number][], color = '#eef0ee', w = 0.0006, glow = true, dash?: number[]) {
    this.op((c) => {
      c.strokeStyle = color; c.lineWidth = Math.max(1, w * this.k); c.lineCap = 'round'; c.lineJoin = 'round';
      if (dash) c.setLineDash(dash.map((d) => d * this.k));
      c.beginPath(); pts.forEach(([x, y], i) => (i ? c.lineTo(this.px(x), this.py(y)) : c.moveTo(this.px(x), this.py(y)))); c.stroke();
    }, glow);
  }
  rect(x: number, y: number, w: number, h: number, o: { fill?: string; stroke?: string; lw?: number; glow?: boolean; r?: number } = {}) {
    this.op((c) => {
      const X = this.px(x - w / 2), Y = this.py(y + h / 2), W = w * this.k, H = h * this.k, r = (o.r ?? 0) * this.k;
      c.beginPath(); c.roundRect(X, Y, W, H, r);
      if (o.fill) { c.fillStyle = o.fill; c.fill(); }
      if (o.stroke) { c.strokeStyle = o.stroke; c.lineWidth = Math.max(1, (o.lw ?? 0.0006) * this.k); c.stroke(); }
    }, o.glow ?? false);
  }
  /** Quarter-turn fastener of airliner panels. */
  screw(x: number, y: number, r = 0.0032) {
    this.op((c) => {
      const X = this.px(x), Y = this.py(y), R = r * this.k, g = c.createRadialGradient(X - R * 0.3, Y - R * 0.3, R * 0.1, X, Y, R);
      g.addColorStop(0, '#d9dcdd'); g.addColorStop(1, '#7d8286');
      c.fillStyle = 'rgba(0,0,0,.35)'; c.beginPath(); c.arc(X + R * 0.12, Y + R * 0.16, R * 1.08, 0, 7); c.fill();
      c.fillStyle = g; c.beginPath(); c.arc(X, Y, R, 0, 7); c.fill();
      c.strokeStyle = '#3c4044'; c.lineWidth = Math.max(1, R * 0.22); c.beginPath(); c.moveTo(X - R * 0.7, Y - R * 0.2); c.lineTo(X + R * 0.7, Y + R * 0.2); c.stroke();
    }, false);
  }
  /** Position marks around a rotary selector: labels at angles (radians, 0 = up, clockwise). */
  dial(x: number, y: number, r: number, labels: string[], angles: number[], size = 0.0026, color?: string) {
    labels.forEach((s, i) => {
      const a = angles[i], tx = x + Math.sin(a) * (r + size * 1.6), ty = y + Math.cos(a) * (r + size * 1.2);
      this.line([[x + Math.sin(a) * r * 0.78, y + Math.cos(a) * r * 0.78], [x + Math.sin(a) * r * 1.02, y + Math.cos(a) * r * 1.02]], color, 0.0005);
      if (s) this.text(tx, ty, s, size, { color, align: Math.abs(Math.sin(a)) < 0.3 ? 'center' : Math.sin(a) > 0 ? 'left' : 'right' });
    });
  }
  draw(fn: (c: C2, P: Panel) => void, glow = false) {
    this.op((c) => fn(c, this), glow);
  }
  /** Background: paint with a little wear, edge shading. */
  background(op: (c: C2) => void) {
    this.pending.unshift({ fn: op, glow: false });
  }
}

/** Pieces of a plate around its openings: a grid cut along every edge of every hole, holes left out. */
function plate(P: Panel): [number, number, number, number][] {
  const x0 = -P.w / 2, x1 = P.w / 2, y0 = -P.h / 2, y1 = P.h / 2;
  if (!P.holes.length) return [[x0, y0, x1, y1]];
  const cuts = (lo: number, hi: number, e: number[]) => [...new Set([lo, hi, ...e.map((v) => clamp(v, lo, hi))])].sort((a, b) => a - b);
  const xs = cuts(x0, x1, P.holes.flatMap(([x, , w]) => [x - w / 2, x + w / 2])), ys = cuts(y0, y1, P.holes.flatMap(([, y, , h]) => [y - h / 2, y + h / 2]));
  const out: [number, number, number, number][] = [];
  for (let i = 0; i + 1 < xs.length; i++) for (let j = 0; j + 1 < ys.length; j++) {
    const cx = (xs[i] + xs[i + 1]) / 2, cy = (ys[j] + ys[j + 1]) / 2;
    if (xs[i + 1] - xs[i] < 1e-6 || ys[j + 1] - ys[j] < 1e-6) continue;
    if (!P.holes.some(([x, y, w, h]) => Math.abs(cx - x) < w / 2 && Math.abs(cy - y) < h / 2)) out.push([xs[i], ys[j], xs[i + 1], ys[j + 1]]);
  }
  return out;
}

// ------------------------------------------------------------ repeated controls drawn as thin instances
class Bank {
  readonly kit = new Kit();
  meshes: Mesh[] = [];
  buf = new Float32Array(16 * 8);
  n = 0;
  dirty = false;
  constructor(readonly key: string) {}
  add(m: Matrix): number {
    if ((this.n + 1) * 16 > this.buf.length) { const b = new Float32Array(this.buf.length * 2); b.set(this.buf); this.buf = b; }
    m.copyToArray(this.buf, this.n * 16);
    return this.n++;
  }
}
interface Vis {
  bank: Bank;
  i: number;
  rest: Matrix;
  /** Local motion for a displayed value: rotation about x, about z, push along z. */
  pose: (v: number) => [number, number, number];
  cur: number;
  rate: number;
}
interface Legend {
  X: number;
  Y: number;
  W: number;
  H: number;
  key: () => string;
  paint: (c: C2, W: number, H: number, test: boolean) => void;
  last: string;
}
export interface Screen {
  id: string;
  tex: DynamicTexture;
  mat: PBRMaterial | null;
  w: number;
  h: number;
  hz: number;
  t: number;
  on: () => boolean;
  bright: () => number;
  draw: (c: C2, t: Telemetry) => void;
  dark: boolean;
  /** Dial behind glass: always drawn, lit by its own lamps at night only. */
  analog: boolean;
}

const tmpM = new Matrix(), tmpL = new Matrix(), tmpR = new Matrix(), W0 = new Vector3(), W1 = new Vector3();

/**
 * Base of every interactive cockpit: printed panels, controls with their own pivots, lit legends, displays, lighting,
 * view points, and the mouse (click, right click, drag, wheel). A cockpit module only lays out its panels and says
 * what each control does.
 */
export abstract class Cockpit implements CockpitApi {
  readonly controls: Ctl[] = [];
  readonly views: View[] = [];
  view = 0;
  bus: CockpitBus | null = null;
  /** Last telemetry seen, for controls that read the state of the aircraft. */
  tel: Telemetry | null = null;
  protected readonly k: Kit;
  protected readonly scene: Scene;
  private atlases: Atlas[] = [];
  private panels: Panel[] = [];
  private banks = new Map<string, Bank>();
  private vis = new Map<Ctl, Vis>();
  private legendTex: DynamicTexture | null = null;
  private legends: Legend[] = [];
  private legendXY = { x: 2, y: 2, row: 0 };
  private legendT = 0;
  readonly screens: Screen[] = [];
  private turn = 0;
  private mats = new Map<string, Material>();
  private matDefs = new Map<string, () => Material>();
  private lit: PBRMaterial[] = [];
  private night: PBRMaterial[] = [];
  private anims: ((dt: number, t: Telemetry, c: { pitch: number; roll: number; yaw: number }) => void)[] = [];
  private grab: { c: Ctl; x: number; y: number; vf: number; acc: number; moved: number; button: number; hold: boolean } | null = null;
  private held: Ctl | null = null;
  private visible = true;
  private dome: PointLight | null = null;
  private flood: PointLight | null = null;
  /** Daylight that comes in through the windows and bounces around the cab. */
  private fill: HemisphericLight | null = null;
  private own: Mesh[] = [];
  private lates: (() => void)[] = [];
  /** Light levels set by the cockpit each frame: lettering, flood, dome, storm, annunciators. */
  readonly light = { integ: 0.6, flood: 0.2, dome: 0, storm: 0, ann: 1 };

  constructor(protected readonly b: ModelBuilder, protected readonly D: Dims, protected readonly home: TransformNode, readonly pal: Palette) {
    this.k = b.part('deckCk', [0, 0, 0], home).k;
    this.scene = b.scene;
    this.defaults();
  }

  // ------------------------------------------------------------ materials
  /** Material by name for the vehicle model ('ck…' names belong to the cockpit). */
  material(n: string): Material {
    let m = this.mats.get(n);
    if (m) return m;
    const def = this.matDefs.get(n);
    m = def ? def() : this.b.mats.pbr('ckMissing', '#ff00ff', 0.5);
    this.mats.set(n, m);
    return m;
  }
  /** Declares a plain surface of the cockpit; it never goes fully black at night. */
  surface(n: string, color: string, rough: number, metal = 0, tweak?: (m: PBRMaterial) => void) {
    this.matDefs.set(n, () => this.b.paint(n, color, rough, metal, (m) => { m.maxSimultaneousLights = 6; m.environmentIntensity = metal > 0.3 ? 0.9 : 0.42; m.emissiveColor = hex(color).scale(0.5); this.night.push(m); tweak?.(m); }));
  }
  /** Lamp lens: the given level function sets its glow. */
  lamp(n: string, color: string, level: () => number) {
    this.matDefs.set(n, () => this.b.paint(n, '#101010', 0.3, 0, (m) => { m.emissiveColor = hex(color); this.b.each(() => { m.emissiveIntensity = level(); }); }));
  }
  private defaults() {
    const P = this.pal, both = (m: PBRMaterial) => { m.backFaceCulling = false; m.twoSidedLighting = true; };
    this.surface('ckPanel', P.panel, 0.72);
    this.surface('ckDark', P.dark, 0.78);
    this.surface('ckFrame', P.frame, 0.82, 0, both);
    this.surface('ckTrim', P.trim, 0.6);
    this.surface('ckSeat', P.seat, 0.75);
    this.surface('ckCloth', P.cloth, 0.97, 0, (m) => { m.albedoTexture = this.b.canvas('ckCloth', 256, 256, (c) => { c.fillStyle = '#fff'; c.fillRect(0, 0, 256, 256); for (let i = 0; i < 4200; i++) { const q = Math.random(); c.fillStyle = `rgba(${q > 0.5 ? '30,28,26' : '255,255,255'},${0.04 + q * 0.1})`; c.fillRect(Math.random() * 256, Math.random() * 256, 1 + Math.random() * 3, 1 + Math.random() * 3); } }); });
    this.surface('ckFloor', P.floor, 0.95);
    this.surface('ckKnob', P.knob, 0.45);
    this.surface('ckBlack', '#0d0e0f', 0.55);
    this.surface('ckWhite', '#a5a59f', 0.6);
    this.surface('ckGrey', '#8c9195', 0.5, 0.2);
    this.surface('ckMetal', '#9aa0a4', 0.32, 0.85);
    this.surface('ckChrome', '#d6dadd', 0.14, 1);
    this.surface('ckRed', '#b8261b', 0.45);
    this.surface('ckYellow', '#d9a91a', 0.5);
    this.surface('ckBlackYellow', '#d9a91a', 0.55, 0, (m) => { m.albedoTexture = this.b.canvas('ckStripes', 64, 64, (c) => { c.fillStyle = '#e0b21d'; c.fillRect(0, 0, 64, 64); c.fillStyle = '#111'; for (let i = -64; i < 128; i += 22) { c.beginPath(); c.moveTo(i, 0); c.lineTo(i + 11, 0); c.lineTo(i + 75, 64); c.lineTo(i + 64, 64); c.fill(); } }); });
    this.surface('ckRubber', '#1a1a1a', 0.92);
    this.surface('ckLeather', '#2a2622', 0.6);
    this.matDefs.set('ckGlass', () => this.b.paint('ckGlass', '#0b1216', 0.05, 0.1, (m) => { m.alpha = 0.18; both(m); m.environmentIntensity = 0.9; }));
  }

  // ------------------------------------------------------------ building
  /** A printed panel; `ppm` pixels of atlas per metre. */
  panel(id: string, o: V3, u: V3, v: V3, w: number, h: number, color = this.pal.panel, ppm = 1500): Panel {
    const P = new Panel(id, o, norm(u), norm(v), w, h, color, ppm);
    this.panels.push(P);
    return P;
  }
  /** Repeated moving part, built once in the control's own axes. */
  protected bank(key: string, build: (k: Kit) => void): Bank {
    let b = this.banks.get(key);
    if (!b) { b = new Bank(key); build(b.kit); this.banks.set(key, b); }
    return b;
  }
  /** Registers a control; with a bank, its moving part follows its value. */
  protected add(c: Ctl, show?: { bank: Bank; rest: Matrix; pose: (v: number) => [number, number, number]; rate?: number }): Ctl {
    if (this.controls.some((q) => q.id === c.id)) throw new Error('Cockpit control twice: ' + c.id);
    this.controls.push(c);
    if (show) { const i = show.bank.add(show.rest); this.vis.set(c, { bank: show.bank, i, rest: show.rest, pose: show.pose, cur: NaN, rate: show.rate ?? 14 }); }
    return c;
  }
  /** Part with its own pivot, for levers, yokes and pedals. */
  protected part(name: string, at: V3, build: (k: Kit) => void, parent: TransformNode = this.home): TransformNode {
    const p = this.b.part('deckCk' + name, at, parent);
    build(p.k);
    return p.node;
  }
  /** Runs every frame while the cockpit is shown. */
  protected anim(fn: (dt: number, t: Telemetry, c: { pitch: number; roll: number; yaw: number }) => void) {
    this.anims.push(fn);
  }
  /**
   * Lit legend (push-button cap or annunciator): a cell of the legend atlas painted again whenever `key` changes.
   * Returns the uv rectangle for the cap face.
   */
  protected legend(wpx: number, hpx: number, key: () => string, paint: Legend['paint']): [number, number, number, number] {
    const S = 1024, L = this.legendXY;
    if (!this.legendTex) this.legendTex = this.b.canvas('ckLegend', S, S, (c) => { c.fillStyle = '#0a0a0a'; c.fillRect(0, 0, S, S); }, true, true);
    if (L.x + wpx > S - 2) { L.x = 2; L.y += L.row + 3; L.row = 0; }
    const g: Legend = { X: L.x, Y: L.y, W: wpx, H: hpx, key, paint, last: '' };
    L.x += wpx + 3; L.row = Math.max(L.row, hpx);
    this.legends.push(g);
    return [g.X / S, 1 - (g.Y + g.H) / S, (g.X + g.W) / S, 1 - g.Y / S];
  }
  /** Display: a dynamic texture drawn `hz` times a second while powered. */
  protected screen(id: string, P: Panel, x: number, y: number, w: number, h: number, pw: number, ph: number, draw: Screen['draw'], o: { hz?: number; on?: () => boolean; bright?: () => number; bezel?: number; depth?: number; analog?: boolean; hud?: boolean } = {}): Screen {
    const tex = this.b.canvas('ckS' + id, pw, ph, (c) => { c.fillStyle = '#000'; c.fillRect(0, 0, pw, ph); }, true, true);
    const sc: Screen = { id, tex, mat: null, w: pw, h: ph, hz: o.hz ?? 12, t: Math.random() * 0.1, on: o.on ?? (() => true), bright: o.bright ?? (() => 1), draw, dark: false, analog: !!o.analog };
    if (o.analog) this.matDefs.set('ckS' + id, () => this.b.paint('ckS' + id, '#ffffff', 0.22, 0, (m) => { m.maxSimultaneousLights = 6; m.albedoTexture = tex; m.emissiveTexture = tex; m.emissiveColor.set(1, 0.93, 0.8); m.emissiveIntensity = 0; m.environmentIntensity = 0.45; sc.mat = m; }));
    // Head-up display: the drawing lights the glass of the combiner and its black lets the outside through
    else if (o.hud) this.matDefs.set('ckS' + id, () => this.b.paint('ckS' + id, '#000000', 1, 0, (m) => { m.emissiveTexture = tex; m.emissiveColor.set(1.4, 1.4, 1.4); m.emissiveIntensity = 0.95; tex.getAlphaFromRGB = true; m.opacityTexture = tex; m.transparencyMode = 2; m.alphaMode = 1; m.backFaceCulling = false; m.directIntensity = 0; m.environmentIntensity = 0; m.specularIntensity = 0; m.useRadianceOverAlpha = false; m.useSpecularOverAlpha = false; sc.mat = m; }));
    else this.matDefs.set('ckS' + id, () => this.b.paint('ckS' + id, '#000000', 0.5, 0, (m) => { m.emissiveTexture = tex; m.emissiveColor.set(1, 1, 1); m.emissiveIntensity = 0.95; m.directIntensity = 0.25; m.environmentIntensity = 0.22; sc.mat = m; }));
    // A negative depth sets the display back in an opening of the panel, with walls around it
    const d = o.depth ?? 0.0015, a = P.at(x - w / 2, y - h / 2, -d), b2 = P.at(x + w / 2, y - h / 2, -d), c2 = P.at(x + w / 2, y + h / 2, -d), e = P.at(x - w / 2, y + h / 2, -d);
    this.k.to('ckS' + id).quad(a, b2, c2, e, P.n, [0, 0, 1, 1]);
    const bz = o.bezel ?? 0.012;
    if (d < 0) { P.holes.push([x, y, w, h]); this.well(P, x, y, w, h, bz > 0 ? -0.0006 : -0.0005, -d + 0.0002); }
    if (bz > 0) this.frameBox(P, x, y, w + bz * 2, h + bz * 2, w, h, Math.max(d, 0) + 0.003, 'ckBlack');
    this.screens.push(sc);
    return sc;
  }
  /** Walls of an opening, from z0 to z1 (z into the panel), facing inwards. */
  protected well(P: Panel, x: number, y: number, w: number, h: number, z0: number, z1: number, mat = 'ckBlack') {
    const g = this.k.to(mat), c = [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]];
    for (let k = 0; k < 4; k++) { const j = (k + 1) % 4; g.quad(P.at(x + c[k][0], y + c[k][1], z0), P.at(x + c[j][0], y + c[j][1], z0), P.at(x + c[j][0], y + c[j][1], z1), P.at(x + c[k][0], y + c[k][1], z1), P.dir(-(c[k][0] + c[j][0]), -(c[k][1] + c[j][1]), 0)); }
  }
  /** Raised frame around an opening (bezels, instrument rings). */
  protected frameBox(P: Panel, x: number, y: number, W: number, H: number, w: number, h: number, depth: number, mat: string) {
    const g = this.k.to(mat), z = -depth;
    const o = [[-W / 2, -H / 2], [W / 2, -H / 2], [W / 2, H / 2], [-W / 2, H / 2]], i = [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]];
    for (let k = 0; k < 4; k++) {
      const j = (k + 1) % 4;
      g.quad(P.at(x + o[k][0], y + o[k][1], z), P.at(x + o[j][0], y + o[j][1], z), P.at(x + i[j][0], y + i[j][1], z), P.at(x + i[k][0], y + i[k][1], z), P.n);
      g.quad(P.at(x + o[k][0], y + o[k][1], 0), P.at(x + o[j][0], y + o[j][1], 0), P.at(x + o[j][0], y + o[j][1], z), P.at(x + o[k][0], y + o[k][1], z), P.dir(o[k][0] + o[j][0], o[k][1] + o[j][1], 0));
      g.quad(P.at(x + i[k][0], y + i[k][1], z), P.at(x + i[j][0], y + i[j][1], z), P.at(x + i[j][0], y + i[j][1], z * 0.2), P.at(x + i[k][0], y + i[k][1], z * 0.2), P.dir(-(i[k][0] + i[j][0]), -(i[k][1] + i[j][1]), 0));
    }
  }
  /** Box standing on a panel (housings, cap bodies), in panel axes; no top face when a legend covers it. */
  protected boxOn(P: Panel, x: number, y: number, w: number, h: number, depth: number, mat: string, z0 = 0, top = true) {
    const g = this.k.to(mat), c = [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]], z1 = z0 - depth;
    if (top) g.quad(P.at(x + c[0][0], y + c[0][1], z1), P.at(x + c[1][0], y + c[1][1], z1), P.at(x + c[2][0], y + c[2][1], z1), P.at(x + c[3][0], y + c[3][1], z1), P.n);
    for (let k = 0; k < 4; k++) { const j = (k + 1) % 4; g.quad(P.at(x + c[k][0], y + c[k][1], z0), P.at(x + c[j][0], y + c[j][1], z0), P.at(x + c[j][0], y + c[j][1], z1), P.at(x + c[k][0], y + c[k][1], z1), P.dir(c[k][0] + c[j][0], c[k][1] + c[j][1], 0)); }
  }
  /** Runs once the panels are laid out in their atlas (for faces that show a piece of a printed panel). */
  protected late(fn: () => void) {
    this.lates.push(fn);
  }
  /** Atlas uv rectangle of a piece of a panel, once laid out. */
  protected region(P: Panel, x: number, y: number, w: number, h: number): [number, number, number, number] {
    const S = P.atlas!.S;
    return [P.px(x - w / 2) / S, 1 - P.py(y - h / 2) / S, P.px(x + w / 2) / S, 1 - P.py(y + h / 2) / S];
  }
  /** Key cap or raised block whose top shows what is printed on the panel underneath (legends of keys, placards). */
  protected cap(P: Panel, x: number, y: number, w: number, h: number, depth: number, mat = 'ckBlack', z0 = 0) {
    const g = this.k.to(mat), c = [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]], z1 = z0 - depth;
    for (let k = 0; k < 4; k++) { const j = (k + 1) % 4; g.quad(P.at(x + c[k][0], y + c[k][1], z0), P.at(x + c[j][0], y + c[j][1], z0), P.at(x + c[j][0], y + c[j][1], z1), P.at(x + c[k][0], y + c[k][1], z1), P.dir(c[k][0] + c[j][0], c[k][1] + c[j][1], 0)); }
    this.late(() => this.k.to(P.atlas!.name).quad(P.at(x - w / 2, y - h / 2, z1), P.at(x + w / 2, y - h / 2, z1), P.at(x + w / 2, y + h / 2, z1), P.at(x - w / 2, y + h / 2, z1), P.n, this.region(P, x, y, w, h)));
  }
  /** Face of a box with a uv rectangle (cap legends, placards), in panel axes. */
  protected faceOn(P: Panel, x: number, y: number, w: number, h: number, z: number, mat: string, uv: [number, number, number, number]) {
    this.k.to(mat).quad(P.at(x - w / 2, y - h / 2, z), P.at(x + w / 2, y - h / 2, z), P.at(x + w / 2, y + h / 2, z), P.at(x - w / 2, y + h / 2, z), P.n, uv);
  }

  /** Lays out the atlases, paints panels and legends, makes the instanced meshes. Called once at the end of building. */
  protected finish() {
    // Panels, biggest first, into as many atlases as needed. The quality level sets the size of the atlases
    // and how many pixels the lettering gets: sharp close-ups in High and Ultra, light memory in Low.
    const q = resolvedQuality(), S = q === 'high' || q === 'ultra' ? 4096 : 2048, G = q === 'ultra' ? 4096 : S / 2, f = q === 'low' ? 0.5 : q === 'medium' ? 0.7 : 1;
    for (const P of [...this.panels].sort((a, b) => b.w * b.h * b.ppm ** 2 - a.w * a.h * a.ppm ** 2)) {
      const k = Math.min(P.ppm * f, (S - 16) / P.w, (S - 16) / P.h), w = P.w * k, h = P.h * k;
      let at: [number, number] | null = null, A: Atlas | undefined;
      for (const a of this.atlases) { at = a.alloc(w, h); if (at) { A = a; break; } }
      if (!at) { A = new Atlas(this.b, 'ckA' + this.atlases.length, S, G); this.atlases.push(A); at = A.alloc(w, h); if (!at) throw new Error('Panel too big for the atlas: ' + P.id); }
      P.place(A!, at[0], at[1], k);
      const name = A!.name;
      const S2 = A!.S;
      for (const [x0, y0, x1, y1] of plate(P)) this.k.to(name).quad(P.at(x0, y0), P.at(x1, y0), P.at(x1, y1), P.at(x0, y1), P.n, [P.px(x0) / S2, 1 - P.py(y0) / S2, P.px(x1) / S2, 1 - P.py(y1) / S2]);
      const X = P.px(-P.w / 2), Y = P.py(P.h / 2), W = P.w * k, H = P.h * k, col = P.color;
      A!.ops.push((cx) => paintPlate(cx, X, Y, W, H, col));
      for (const op of P.pending) A!.ops.push((cx, g) => { op.fn(cx); if (op.glow) op.fn(glowProxy(g)); });
    }
    for (const f of this.lates) f();
    for (const A of this.atlases) {
      A.paint();
      const P = this.pal;
      this.matDefs.set(A.name, () => this.b.paint(A.name, '#ffffff', 0.66, 0.05, (m) => { m.maxSimultaneousLights = 6; m.environmentIntensity = 0.42; m.albedoTexture = A.tex; m.emissiveTexture = A.glow; m.emissiveColor.set(...P.glow); this.lit.push(m); }));
    }
    if (this.legendTex) {
      const t = this.legendTex;
      this.matDefs.set('ckLegend', () => this.b.paint('ckLegend', '#000000', 0.25, 0, (m) => { m.albedoTexture = t; m.albedoColor.set(0.18, 0.18, 0.18); m.emissiveTexture = t; m.emissiveColor.set(1, 1, 1); m.emissiveIntensity = 1; this.b.each(() => { m.emissiveIntensity = this.light.ann; }); }));
      this.paintLegends(true);
    }
    // Instanced controls
    for (const B of this.banks.values()) {
      for (const [mat, g] of B.kit.parts()) {
        const m = g.mesh(`${this.b.name}_ck_${B.key}_${mat}`, this.scene, this.material(mat));
        m.parent = this.home;
        m.thinInstanceSetBuffer('matrix', B.buf.subarray(0, B.n * 16), 16, false);
        m.alwaysSelectAsActiveMesh = true;
        m.receiveShadows = true;
        B.meshes.push(m);
        this.own.push(m);
        this.b.meshes.push(m);
      }
    }
    for (const [c, v] of this.vis) { v.cur = c.get(); this.pose(v); }
    for (const B of this.banks.values()) for (const m of B.meshes) m.thinInstanceBufferUpdated('matrix');
  }
  /** Dome and flood lights of the cockpit, lighting only the cockpit itself. */
  protected lights(dome: V3, flood: V3) {
    const mk = (name: string, p: V3, col: [number, number, number]) => {
      const L = new PointLight(this.b.name + name, new Vector3(...p), this.scene);
      L.parent = this.home;
      L.diffuse.set(...col);
      L.specular.set(col[0] * 0.3, col[1] * 0.3, col[2] * 0.3);
      L.range = 3.2;
      L.intensity = 0;
      L.setEnabled(false);
      return L;
    };
    this.dome = mk('_dome', dome, [1, 0.93, 0.82]);
    this.flood = mk('_flood', flood, [1, 0.92, 0.8]);
    const f = (this.fill = new HemisphericLight(this.b.name + '_fill', new Vector3(0, 1, -0.6), this.scene));
    f.diffuse.set(1, 0.965, 0.91);
    f.groundColor.set(0.6, 0.57, 0.52);
    f.specular.set(0.12, 0.12, 0.12);
    f.setEnabled(false);
    // Meshes are made later: the lights pick them up when the view is first shown
  }
  private lightsAt = false;

  // ------------------------------------------------------------ CockpitApi
  connect(bus: CockpitBus) {
    this.bus = bus;
  }
  setVisible(on: boolean) {
    this.visible = on;
    for (const m of this.own) m.setEnabled(on);
    if (on && !this.lightsAt && (this.dome || this.flood)) {
      this.lightsAt = true;
      const ms = this.b.meshes.filter((m) => m.name.includes('deckCk') || m.name.includes('_ck_'));
      for (const L of [this.dome, this.flood, this.fill]) if (L) L.includedOnlyMeshes = ms;
    }
    if (!on) for (const L of [this.dome, this.flood, this.fill]) L?.setEnabled(false);
  }
  nextView(d = 1): View {
    this.view = (this.view + d + this.views.length) % this.views.length;
    return this.views[this.view];
  }
  dispose() {
    this.dome?.dispose();
    this.flood?.dispose();
    this.fill?.dispose();
  }

  update(dt: number, t: Telemetry, ctl: { pitch: number; roll: number; yaw: number }) {
    this.tel = t;
    if (!this.visible) return;
    this.lighting(t);
    // Moving parts of the instanced controls, eased towards their value
    const k = Math.min(1, dt * 14);
    for (const [c, v] of this.vis) {
      let want = c.get();
      if (this.held === c && c.kind === 'push') want = 1;
      if (want !== v.cur) { v.cur = Number.isNaN(v.cur) || Math.abs(want - v.cur) < 0.002 ? want : v.cur + (want - v.cur) * Math.min(1, k * (v.rate / 14)); this.pose(v); }
    }
    for (const B of this.banks.values()) if (B.dirty) { B.dirty = false; for (const m of B.meshes) m.thinInstanceBufferUpdated('matrix'); }
    for (const a of this.anims) a(dt, t, ctl);
    // Legends ten times a second
    this.legendT -= dt;
    if (this.legendT <= 0) { this.legendT = 0.1; this.paintLegends(false); }
    // Displays: each at its own rate, at most two redrawn per frame
    for (const s of this.screens) s.t -= dt;
    let n = 0;
    for (let i = 0; i < this.screens.length && n < 2; i++) {
      const s = this.screens[(this.turn + i) % this.screens.length];
      if (s.t > 0) continue;
      s.t = Math.max(s.t + 1 / s.hz, 0.25 / s.hz);
      const on = s.on(), c = s.tex.getContext() as unknown as C2;
      if (s.mat) s.mat.emissiveIntensity = s.analog ? (on ? clamp(s.bright(), 0, 1.2) : 0) : on ? 0.95 * clamp(s.bright(), 0.05, 1.2) : 0;
      if (!on && !s.analog) { if (!s.dark) { c.fillStyle = '#000'; c.fillRect(0, 0, s.w, s.h); s.tex.update(true); s.dark = true; } continue; }
      s.dark = false;
      // A fresh context each time: a slip in a drawing (a clip or a transform left behind) cannot pile up frame after frame
      const reset = (c as unknown as { reset?: () => void }).reset;
      if (reset) reset.call(c);
      c.save(); s.draw(c, t); c.restore();
      s.tex.update(true);
      n++;
    }
    this.turn = (this.turn + 1) % Math.max(1, this.screens.length);
  }
  private pose(v: Vis) {
    const [rx, rz, tz] = v.pose(v.cur);
    Matrix.RotationZToRef(rz, tmpL);
    Matrix.RotationXToRef(rx, tmpR);
    tmpL.multiplyToRef(tmpR, tmpM);
    tmpM.setTranslationFromFloats(0, 0, tz);
    tmpM.multiplyToRef(v.rest, tmpL);
    tmpL.copyToArray(v.bank.buf, v.i * 16);
    v.bank.dirty = true;
  }
  private paintLegends(all: boolean) {
    if (!this.legendTex) return;
    const c = this.legendTex.getContext() as unknown as C2, test = !!this.bus?.sys.annTest;
    let dirty = false;
    for (const g of this.legends) {
      const key = (test ? 'T' : '') + g.key();
      if (!all && key === g.last) continue;
      g.last = key;
      c.save();
      c.beginPath(); c.rect(g.X, g.Y, g.W, g.H); c.clip();
      c.fillStyle = '#0b0b0b'; c.fillRect(g.X, g.Y, g.W, g.H);
      c.translate(g.X, g.Y);
      g.paint(c, g.W, g.H, test);
      c.restore();
      dirty = true;
    }
    if (dirty) this.legendTex.update(true);
  }
  private lighting(t: Telemetry) {
    void t;
    const L = this.light, night = atmo.night;
    for (const m of this.lit) m.emissiveIntensity = L.integ * (0.12 + 0.88 * night) * 0.9 + L.storm * 0.2;
    for (const m of this.night) m.emissiveIntensity = 0.012 + night * 0.035 + L.storm * 0.12;
    if (this.fill) { const q = atmo.lightIntensity * 0.27 + atmo.ambient.g * 0.5; this.fill.setEnabled(q > 0.02); this.fill.intensity = q; }
    if (this.dome) { const on = L.dome > 0.01 || L.storm > 0.01; this.dome.setEnabled(on); this.dome.intensity = (L.dome * 0.9 + L.storm * 1.4) * (0.35 + night); }
    if (this.flood) { const on = L.flood > 0.01; this.flood.setEnabled(on); this.flood.intensity = L.flood * 0.8 * (0.25 + night); }
  }

  // ------------------------------------------------------------ mouse
  /**
   * Camera frame for picking, built relative to the camera: far from the world origin, matrices that carry the
   * world position lose millimetres, and a ray started on the far plane (reversed depth) would miss by centimetres.
   */
  private camFrame() {
    const sc = this.scene, cam = sc.activeCamera, cv = sc.getEngine().getRenderingCanvas();
    if (!cam || !cv) return null;
    const H = this.home.computeWorldMatrix(true), V = cam.getViewMatrix(), hp = H.getTranslation(), cp = cam.globalPosition;
    return { H, V, rel: new Vector3(hp.x - cp.x, hp.y - cp.y, hp.z - cp.z), f: cv.clientHeight / 2 / Math.tan(cam.fov / 2), w: cv.clientWidth, h: cv.clientHeight };
  }
  /** Screen position and depth of a cockpit point. */
  protected project(p: V3): [number, number, number] | null {
    const F = this.camFrame();
    if (!F) return null;
    Vector3.TransformNormalFromFloatsToRef(p[0], p[1], p[2], F.H, W0);
    W0.addInPlace(F.rel);
    Vector3.TransformNormalToRef(W0, F.V, W1);
    if (W1.z < 0.05) return null;
    return [F.w / 2 + (W1.x / W1.z) * F.f, F.h / 2 - (W1.y / W1.z) * F.f, W1.z];
  }
  /** Ray under a point of the screen, in aircraft axes, starting at the eye. */
  protected ray(x: number, y: number): { o: V3; d: V3 } | null {
    const F = this.camFrame();
    if (!F) return null;
    const Vi = F.V.clone().invert(), Hi = F.H.clone().invert();
    const dw = Vector3.TransformNormal(new Vector3((x - F.w / 2) / F.f, -(y - F.h / 2) / F.f, 1), Vi), d = Vector3.TransformNormal(dw, Hi), o = Vector3.TransformNormal(F.rel.scale(-1), Hi);
    return { o: [o.x, o.y, o.z], d: norm([d.x, d.y, d.z]) };
  }
  /** Control under a point of the screen. */
  pickCtl(x: number, y: number): Ctl | null {
    const sc = this.scene, cam = sc.activeCamera, cv = sc.getEngine().getRenderingCanvas();
    if (!cam || !cv) return null;
    const kk = cv.clientHeight / 2 / Math.tan(cam.fov / 2);
    let best: Ctl | null = null, bd = 1e9;
    for (const c of this.controls) {
      const s = this.project(c.p);
      if (!s) continue;
      const d = Math.hypot(s[0] - x, s[1] - y), r = Math.max(9, (c.r / s[2]) * kk), q = d / r + s[2] * 0.02;
      if (c.hole && d < Math.max(6, (c.hole / s[2]) * kk)) continue;
      // A key pad is only picked where a key is
      if (c.kind === 'pad' && d < r && !this.padKey(c, x, y)) continue;
      if (d < r && q < bd) { bd = q; best = c; }
    }
    return best;
  }
  hover(x: number, y: number): string {
    const c = this.grab?.c ?? this.pickCtl(x, y);
    if (!c) return '';
    if (c.kind === 'pad') { const k = this.padKey(c, x, y); return k ? `${c.label} : ${k.label}` : c.label; }
    const s = c.text?.(c.get());
    return s ? `${c.label} : ${s}` : c.label;
  }
  private padKey(c: Ctl, x: number, y: number) {
    const r = this.ray(x, y);
    if (!r || !c.local || !c.key) return null;
    // The pad's local() turns a hit on its plane into panel metres; first find the hit on the plane through c.p
    const [lx, ly] = c.local(hitPlane(r.o, r.d, c));
    return c.key(lx, ly);
  }
  down(x: number, y: number, button: number): boolean {
    const c = this.pickCtl(x, y);
    if (!c) return false;
    this.grab = { c, x, y, vf: c.get(), acc: 0, moved: 0, button, hold: false };
    if (c.kind === 'push') { this.held = c; c.set(1); this.bus?.sound('click'); }
    // Spring-loaded position (START of a key, TEST of a switch): held while the button is down
    if (c.momentary && c.spring !== undefined && c.get() === c.spring) {
      const n = c.kind === 'key' && button === 0 ? c.stops - 1 : c.spring + (button === 2 ? -1 : 1);
      if (c.momentary.includes(n)) { c.set(n); this.grab.hold = true; this.bus?.sound('switch'); }
    }
    return true;
  }
  move(dx: number, dy: number, x: number, y: number) {
    const g = this.grab;
    if (!g) return;
    void x; void y;
    g.moved += Math.abs(dx) + Math.abs(dy);
    if (g.moved < 5) return;
    const c = g.c, v = c.get();
    if (c.handle && (c.kind === 'lever' || c.kind === 'pull' || c.kind === 'wheel')) {
      // Follow the handle's own path on the screen
      const step = c.stops ? 1 : 0.05, max = c.stops ? c.stops - 1 : 1, lo = Math.max(0, Math.min(g.vf, max - step)), a = this.project(c.handle(lo)), b = this.project(c.handle(lo + step));
      if (!a || !b) return;
      const sx = b[0] - a[0], sy = b[1] - a[1], l2 = sx * sx + sy * sy;
      // A knob pulled straight towards the eye barely moves on the screen: then a drag up pushes it in
      if (l2 < 4) g.vf = clamp(g.vf - dy * (c.stops ? 0.05 : 0.009) * Math.sign(b[2] - a[2] || 1), 0, max);
      else g.vf = clamp(g.vf + ((dx * sx + dy * sy) / l2) * step, 0, max);
      const nv = c.stops ? Math.round(g.vf) : g.vf;
      if (nv !== v) { c.set(nv); if (c.stops) this.bus?.sound('tick'); }
      return;
    }
    if (c.kind === 'knob') { const nv = clamp01(v + (dx - dy) / 260); if (nv !== v) c.set(nv); return; }
    if (c.kind === 'encoder' || c.kind === 'rotary' || c.kind === 'wheel') {
      g.acc += (dx - dy) / 22;
      while (Math.abs(g.acc) >= 1) { const d = Math.sign(g.acc); g.acc -= d; this.turnBy(c, d); }
      return;
    }
    if (c.kind === 'toggle' || c.kind === 'rocker' || c.kind === 'lever') {
      g.acc += -dy;
      if (g.acc > 14 && v < c.stops - 1) { c.set(v + 1); g.acc = 0; this.bus?.sound('switch'); }
      if (g.acc < -14 && v > 0) { c.set(v - 1); g.acc = 0; this.bus?.sound('switch'); }
    }
  }
  up(x: number, y: number, click: boolean) {
    const g = this.grab;
    this.grab = null;
    if (!g) return;
    const c = g.c, right = g.button === 2;
    if (click && g.moved < 6 && !g.hold) this.click(c, right, x, y);
    if (this.held === c) { this.held = null; c.set(0); }
    if (c.spring !== undefined && c.momentary?.includes(c.get())) c.set(c.spring);
  }
  wheel(x: number, y: number, d: number): boolean {
    const c = this.pickCtl(x, y);
    if (!c || !['rotary', 'knob', 'encoder', 'lever', 'wheel'].includes(c.kind)) return false;
    if (c.kind === 'knob') c.set(clamp01(c.get() - d * 0.06));
    else this.turnBy(c, -d);
    return true;
  }
  private turnBy(c: Ctl, d: number) {
    if (c.step) { c.step(d); this.bus?.sound('tick'); return; }
    const v = c.get(), n = c.stops ? clamp(v + d, 0, c.stops - 1) : clamp01(v + d * 0.05);
    if (n !== v) { c.set(n); this.bus?.sound(c.kind === 'lever' ? 'tick' : 'tick'); }
  }
  private click(c: Ctl, right: boolean, x: number, y: number) {
    const v = c.get(), d = right ? -1 : 1;
    switch (c.kind) {
      case 'push': return;
      case 'pad': { const k = this.padKey(c, x, y); if (k) { k.press(); this.bus?.sound('click'); } return; }
      case 'knob': c.set(clamp01(v + d * 0.12)); this.bus?.sound('tick'); return;
      case 'encoder': if (c.press) { c.press(d); this.bus?.sound('click'); } else this.turnBy(c, d); return;
      case 'rotary': if (c.stops === 2 && !c.step) { c.set(v ? 0 : 1); this.bus?.sound('switch'); } else this.turnBy(c, d); return;
      case 'wheel': this.turnBy(c, d); return;
      case 'lever': if (c.stops === 2) { c.set(v ? 0 : 1); this.bus?.sound('switch'); } else this.turnBy(c, d); return;
      case 'key': { const n = clamp(v + d, 0, c.momentary ? (c.spring ?? c.stops - 1) : c.stops - 1); if (n !== v) { c.set(n); this.bus?.sound('switch'); } return; }
      default:
        if (c.stops === 2) c.set(v ? 0 : 1);
        else if (c.stops > 2) { const n = clamp(v + d, 0, c.stops - 1); if (!c.momentary?.includes(n)) c.set(n); }
        else c.set(v > 0.5 ? 0 : 1);
        this.bus?.sound(c.kind === 'latch' || c.kind === 'cb' ? 'click' : 'switch');
    }
  }
}

/** Point where a ray meets the plane of a keypad (stored as its pick point and normal). */
function hitPlane(o: V3, d: V3, c: Ctl): V3 {
  const n = c.n ?? [0, 0, -1], den = dot(d, n);
  if (Math.abs(den) < 1e-6) return c.p;
  const t = dot(sub(c.p, o), n) / den;
  return add(o, mul(d, t));
}

/** Plate of a panel: base paint with faint mottling and a darker rim. */
function paintPlate(c: C2, X: number, Y: number, W: number, H: number, col: string) {
  c.fillStyle = col;
  c.fillRect(X, Y, W, H);
  const n = Math.floor((W * H) / 900);
  for (let i = 0; i < n; i++) { const q = Math.random(); c.fillStyle = q > 0.5 ? 'rgba(255,255,255,0.025)' : 'rgba(0,0,0,0.03)'; c.fillRect(X + Math.random() * W, Y + Math.random() * H, 2 + Math.random() * 6, 2 + Math.random() * 6); }
  const e = Math.max(2, Math.min(W, H) * 0.012);
  c.fillStyle = 'rgba(0,0,0,0.22)'; c.fillRect(X, Y + H - e, W, e); c.fillRect(X + W - e, Y, e, H);
  c.fillStyle = 'rgba(255,255,255,0.08)'; c.fillRect(X, Y, W, e * 0.7); c.fillRect(X, Y, e * 0.7, H);
}

/** Draws on the glow canvas in white, whatever colours the panel op asks for. */
function glowProxy(g: C2): C2 {
  return new Proxy(g, {
    set(t, p, v) { if (p === 'fillStyle' || p === 'strokeStyle') (t as unknown as Record<string, unknown>)[p as string] = typeof v === 'string' && /^(#0|#1|#2|rgba?\(0)/.test(v) ? '#000' : '#fff'; else (t as unknown as Record<string, unknown>)[p as string] = v; return true; },
    get(t, p) { const v = (t as unknown as Record<string, unknown>)[p as string]; return typeof v === 'function' ? (v as (...a: unknown[]) => unknown).bind(t) : v; },
  });
}

