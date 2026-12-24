import type { Scene } from '@babylonjs/core/scene';
import type { CockpitApi } from '../cockpits/core/types';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Material } from '@babylonjs/core/Materials/material';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { Geo, Kit, type V3 } from '@/engine/Geo';
import type { Materials } from '@/engine/Materials';
import { castShadow } from '@/engine/Stage';
import { hex } from '@/engine/Materials';
import type { CameraMode, Telemetry } from '@/core/types';
import type { HotSpot } from './deck';

export interface VehicleModel {
  readonly root: TransformNode;
  /** Pilot or driver eye point, local. */
  readonly eye: V3;
  /** Default look direction pitch in the cockpit. */
  readonly eyePitch: number;
  /** Seat view of an interactive cockpit: yaw and field of view factor. */
  readonly eyeYaw?: number;
  readonly eyeFov?: number;
  /** Interactive cockpit, when the aircraft has one. */
  readonly interactive?: CockpitApi | null;
  /** Bounding length used by the chase camera. */
  readonly size: number;
  /** Tip of the right wing, where vapour forms. */
  readonly wingTip: V3;
  /** Views this aircraft offers. */
  readonly modes: CameraMode[];
  readonly cabin: { x: number; y: number; z0: number; z1: number } | null;
  readonly wing: { p: V3; to: V3 };
  readonly gear: { p: V3; to: V3 };
  /** Shows the inside or the outside. */
  setView(mode: CameraMode): void;
  /** Cockpit control under a point of the screen, in page pixels. */
  pick(px: number, py: number): HotSpot | null;
  update(dt: number, t: Telemetry, ctl: { pitch: number; roll: number; yaw: number }): void;
  dispose(): void;
}

/** Shared scaffolding: buckets of geometry per moving part, all parented to one root. */
export class ModelBuilder {
  readonly root: TransformNode;
  private kits: { kit: Kit; node: TransformNode; name: string }[] = [];
  readonly meshes: Mesh[] = [];
  readonly textures: DynamicTexture[] = [];
  private own: PBRMaterial[] = [];
  private hooks: (() => void)[] = [];

  constructor(readonly scene: Scene, readonly mats: Materials, readonly name: string) {
    this.root = new TransformNode(name, scene);
  }
  /** A part with its own pivot. */
  part(name: string, at: V3 = [0, 0, 0], parent: TransformNode = this.root): { k: Kit; node: TransformNode } {
    const node = new TransformNode(name, this.scene);
    node.parent = parent;
    node.position.set(at[0], at[1], at[2]);
    const k = new Kit();
    this.kits.push({ kit: k, node, name });
    return { k, node };
  }
  canvas(name: string, w: number, h: number, draw: (c: CanvasRenderingContext2D) => void, mip = true): DynamicTexture {
    const t = new DynamicTexture(this.name + name, { width: w, height: h }, this.scene, mip, Texture.TRILINEAR_SAMPLINGMODE);
    t.anisotropicFilteringLevel = 8;
    draw(t.getContext() as unknown as CanvasRenderingContext2D);
    t.update(true);
    this.textures.push(t);
    return t;
  }
  /** Surface that belongs to this aircraft alone (its paint) and goes away with it. */
  paint(key: string, color: string, roughness: number, metallic = 0, tweak?: (m: PBRMaterial) => void): PBRMaterial {
    const m = new PBRMaterial(this.name + key, this.scene);
    m.albedoColor = hex(color);
    m.roughness = roughness;
    m.metallic = metallic;
    m.maxSimultaneousLights = 4;
    tweak?.(m);
    this.own.push(m);
    return m;
  }
  /** Runs before each frame until the aircraft is disposed. */
  each(fn: () => void) {
    const o = this.scene.onBeforeRenderObservable.add(fn);
    this.hooks.push(() => this.scene.onBeforeRenderObservable.remove(o));
  }
  /** Parked aircraft never move their parts: everything is melted into one mesh per surface. */
  melt(material: (n: string) => Material): Mesh[] {
    const by = new Map<string, VertexData[]>();
    for (const { kit, node } of this.kits) {
      const M = node.computeWorldMatrix(true);
      for (const [n, g] of kit.parts()) { const d = g.vertexData(); d.transform(M); const l = by.get(n); if (l) l.push(d); else by.set(n, [d]); }
      if (node !== this.root) node.dispose();
    }
    for (const [n, l] of by) {
      const m = new Mesh(`${this.name}_${n}`, this.scene), d = l.length > 1 ? l[0].merge(l.slice(1), true) : l[0];
      d.applyToMesh(m);
      m.material = material(n);
      m.parent = this.root;
      m.receiveShadows = true;
      m.isPickable = false;
      castShadow(m);
      this.meshes.push(m);
    }
    return this.meshes;
  }
  finish(material: (n: string) => Material, shadows = true): Map<string, Mesh[]> {
    const out = new Map<string, Mesh[]>();
    for (const { kit, node, name } of this.kits) {
      const ms = kit.build(`${this.name}_${name}`, this.scene, material);
      for (const m of ms) { m.parent = node; m.receiveShadows = true; m.isPickable = false; }
      if (shadows) castShadow(...ms);
      this.meshes.push(...ms);
      // Several builders may add to the same part
      const l = out.get(name);
      if (l) l.push(...ms); else out.set(name, ms);
    }
    return out;
  }
  dispose() {
    for (const m of this.meshes) m.dispose();
    for (const f of this.hooks) f();
    for (const m of this.own) m.dispose(true, false);
    for (const t of this.textures) t.dispose();
    this.root.dispose();
  }
}

/** Symmetric-ish aerofoil section, points run around the outline from the trailing edge over the top. */
export function airfoil(chord: number, thick: number, camber = 0.02, n = 9): [number, number][] {
  const up: [number, number][] = [], lo: [number, number][] = [];
  for (let i = 0; i <= n; i++) {
    const x = (1 - Math.cos((i / n) * Math.PI)) / 2;
    const y = 5 * thick * (0.2969 * Math.sqrt(x) - 0.126 * x - 0.3516 * x * x + 0.2843 * x ** 3 - 0.1036 * x ** 4), c = camber * 4 * x * (1 - x);
    up.push([x * chord, (c + y) * chord]);
    lo.push([x * chord, (c - y) * chord]);
  }
  return [...up.reverse(), ...lo.slice(1, -1)];
}

export interface WingSection {
  /** Leading-edge position and chord; thickness ratio. */
  p: V3;
  chord: number;
  t: number;
}
/** Lofts aerofoil sections; `axis` 'x' for wings, 'y' for fins. Aerofoil runs from the leading edge backwards (-z). */
export function wing(g: Geo, secs: WingSection[], axis: 'x' | 'y' = 'x', camber = 0.02, x0 = 0, x1 = 1) {
  const rings = secs.map((s) => airfoil(s.chord, s.t, axis === 'y' ? 0 : camber).filter(() => true).map(([x, y]): V3 => {
    const xx = Math.min(Math.max(x, x0 * s.chord), x1 * s.chord);
    return axis === 'x' ? [s.p[0], s.p[1] + y, s.p[2] - xx] : [s.p[0] + y, s.p[1], s.p[2] - xx];
  }));
  g.loft(rings, { capStart: true, capEnd: true, uv: (_r, _j, p) => [p[0] * 0.05 + 0.5, p[2] * 0.05 + 0.5] });
}

/** Wheel with tyre, rim and hub, axis along x, centred at c. */
export function wheel(k: Kit, c: V3, r: number, w: number, seg = 24, tyre = 'tyre', rim = 'rim') {
  const a: V3 = [c[0] - w / 2, c[1], c[2]], b: V3 = [c[0] + w / 2, c[1], c[2]];
  k.to(tyre).drum(a, b, [[0, r * 0.62], [0.02, r * 0.86], [0.16, r], [0.84, r], [0.98, r * 0.86], [1, r * 0.62]], seg);
  k.to(rim).drum(a, b, [[0.0, r * 0.62], [0.12, r * 0.55], [0.2, r * 0.2], [0.1, r * 0.12], [0.1, 0]], seg);
  k.to(rim).drum(b, a, [[0.0, r * 0.62], [0.12, r * 0.55], [0.2, r * 0.2], [0.1, r * 0.12], [0.1, 0]], seg);
}

const W0 = new Vector3(), W1 = new Vector3(), I = Matrix.Identity();
/** Nearest cockpit control to a point of the page. */
export function pickSpot(root: TransformNode, spots: HotSpot[], px: number, py: number): HotSpot | null {
  const scene = root.getScene(), cam = scene.activeCamera, e = scene.getEngine(), c = e.getRenderingCanvas();
  if (!cam || !c || !spots.length) return null;
  const w = c.clientWidth, h = c.clientHeight, vp = cam.viewport.toGlobal(w, h), M = root.computeWorldMatrix(true), F = cam.getDirection(Vector3.Forward()), k = h / 2 / Math.tan(cam.fov / 2);
  let best: HotSpot | null = null, bd = 1e9;
  for (const s of spots) {
    Vector3.TransformCoordinatesFromFloatsToRef(s.p[0], s.p[1], s.p[2], M, W0);
    const depth = Vector3.Dot(W0.subtractToRef(cam.globalPosition, W1), F);
    if (depth < 0.1) continue;
    Vector3.ProjectToRef(W0, I, scene.getTransformMatrix(), vp, W1);
    const d = Math.hypot(W1.x - px, W1.y - py), r = Math.max(14, (s.r / depth) * k);
    if (d < r && d / r < bd) { bd = d / r; best = s; }
  }
  return best;
}
