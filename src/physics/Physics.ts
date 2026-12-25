import RAPIER from '@dimforge/rapier3d-compat';
import type { World } from '@/world/World';
import { buildingHeight, earclip, type BuildingRec } from '@/world/Buildings';

export const FIXED_DT = 1 / 120;
export type SolidKind = 'terrain' | 'building' | 'deck' | 'traffic' | 'object';
export interface Impact {
  force: number;
  kind: SolidKind;
  /** Collider handle of the thing that was hit. */
  handle: number;
}

let ready: Promise<void> | null = null;
export const initPhysics = () => (ready ??= RAPIER.init());

export interface Pose {
  x: number; y: number; z: number;
  qx: number; qy: number; qz: number; qw: number;
}

/** Rapier world with fixed-step integration, streamed static colliders and pose interpolation. */
export class Physics {
  readonly world: RAPIER.World;
  private events = new RAPIER.EventQueue(true);
  private kinds = new Map<number, SolidKind>();
  private acc = 0;
  private statics = new Map<BuildingRec, RAPIER.Collider>();
  private decks = new Map<number, RAPIER.Collider>();
  private lastX = 1e9;
  private lastZ = 1e9;
  /** Fraction of a step left over, for render interpolation. */
  alpha = 0;
  onStep: ((dt: number) => void) | null = null;
  onAfterStep: (() => void) | null = null;
  onImpact: ((i: Impact) => void) | null = null;
  steps = 0;

  private env!: World;
  private fixed: RAPIER.Collider[] = [];

  constructor(env: World) {
    this.world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    this.world.timestep = FIXED_DT;
    this.setWorld(env);
  }

  /** Replaces the ground, landmarks and buildings; moving bodies stay. */
  setWorld(env: World) {
    this.env = env;
    for (const c of this.fixed) this.remove(c);
    for (const c of this.statics.values()) this.remove(c);
    for (const c of this.decks.values()) this.remove(c);
    this.fixed.length = 0;
    this.statics.clear();
    this.decks.clear();
    this.lastX = this.lastZ = 1e9;
    const g = env.grid;
    if (g) {
      const h = new Float32Array(g.w * g.h);
      // Rapier stores heights column by column with rows along z
      for (let i = 0; i < g.w; i++) for (let j = 0; j < g.h; j++) h[i * g.h + j] = g.data[j * g.w + i];
      const c = RAPIER.ColliderDesc.heightfield(g.h - 1, g.w - 1, h, { x: (g.w - 1) * g.cell, y: 1, z: (g.h - 1) * g.cell })
        .setTranslation(g.x0 + ((g.w - 1) * g.cell) / 2, 0, g.z0 + ((g.h - 1) * g.cell) / 2).setFriction(0.9);
      this.fixed.push(this.tag(this.world.createCollider(c), 'terrain'));
    }
    for (const s of env.solids) this.fixed.push(this.box(s.x, s.y, s.z, s.w, s.h, s.d, s.ang, 'building'));
  }
  tag(c: RAPIER.Collider, kind: SolidKind) {
    this.kinds.set(c.handle, kind);
    return c;
  }
  kindOf(handle: number): SolidKind {
    return this.kinds.get(handle) ?? 'object';
  }
  remove(c: RAPIER.Collider) {
    this.kinds.delete(c.handle);
    this.world.removeCollider(c, false);
  }

  /** Static box standing on y; width axis = (cos ang, sin ang). */
  box(x: number, y: number, z: number, w: number, h: number, d: number, ang: number, kind: SolidKind) {
    const r = -ang / 2;
    return this.tag(this.world.createCollider(RAPIER.ColliderDesc.cuboid(w / 2, h / 2, d / 2).setTranslation(x, y + h / 2, z).setRotation({ x: 0, y: Math.sin(r), z: 0, w: Math.cos(r) }).setFriction(0.5)), kind);
  }

  /** Walls and roof edge of a building with an irregular footprint. */
  private prism(x: number, y: number, z: number, p: number[], h: number) {
    const n = p.length / 2, v = new Float32Array(n * 6), i: number[] = [];
    for (let k = 0; k < n; k++) {
      v.set([x + p[k * 2], y, z + p[k * 2 + 1], x + p[k * 2], y + h, z + p[k * 2 + 1]], k * 6);
      const a = k * 2, b = ((k + 1) % n) * 2;
      i.push(a, b, b + 1, a, b + 1, a + 1);
    }
    for (const t of earclip(p)) i.push(t * 2 + 1);
    return this.tag(this.world.createCollider(RAPIER.ColliderDesc.trimesh(v, new Uint32Array(i)).setFriction(0.5)), 'building');
  }

  deck(key: number, mesh: { p: Float32Array; i: Uint32Array } | null) {
    const old = this.decks.get(key);
    if (old) { this.remove(old); this.decks.delete(key); }
    if (mesh) this.decks.set(key, this.tag(this.world.createCollider(RAPIER.ColliderDesc.trimesh(mesh.p, mesh.i).setFriction(0.9)), 'deck'));
  }

  /** Forgets the collider of a building that is no longer there. */
  drop(b: BuildingRec) {
    const c = this.statics.get(b);
    if (c) { this.remove(c); this.statics.delete(b); }
  }

  /** Keeps building colliders only around the vehicle. */
  stream(x: number, z: number, radius: number) {
    if (Math.hypot(x - this.lastX, z - this.lastZ) < radius * 0.25) return;
    this.lastX = x;
    this.lastZ = z;
    const b = this.env.buildings;
    if (!b) return;
    const keep = new Set<BuildingRec>();
    b.forNear(x, z, radius, (r) => {
      keep.add(r);
      if (!this.statics.has(r)) this.statics.set(r, r.poly ? this.prism(r.x, this.env.height(r.x, r.z) - 1, r.z, r.poly, buildingHeight(r) + 1.2) : this.box(r.x, this.env.height(r.x, r.z) - 1, r.z, r.w, buildingHeight(r) + 1.2, r.d, r.ang, 'building'));
    });
    for (const [r, c] of this.statics) if (!keep.has(r)) { this.remove(c); this.statics.delete(r); }
    if (!keep.size) this.lastX = 1e9; // tile still loading: try again
  }

  /** Runs as many fixed steps as the frame needs (bounded, so a slow frame cannot spiral). */
  advance(dt: number, limit = 0.1) {
    this.acc = Math.min(this.acc + dt, limit);
    this.steps = 0;
    while (this.acc >= FIXED_DT) {
      this.onStep?.(FIXED_DT);
      this.world.step(this.events);
      this.events.drainContactForceEvents((e) => {
        const a = this.kindOf(e.collider1()), b = this.kindOf(e.collider2());
        const other = a === 'object' ? b : a, handle = a === 'object' ? e.collider2() : e.collider1();
        this.onImpact?.({ force: e.totalForceMagnitude(), kind: other, handle });
      });
      this.onAfterStep?.();
      this.acc -= FIXED_DT;
      this.steps++;
    }
    this.alpha = this.acc / FIXED_DT;
  }

  dispose() {
    this.events.free();
    this.world.free();
    this.kinds.clear();
    this.statics.clear();
    this.decks.clear();
  }
}
export { RAPIER };

export const readPose = (b: RAPIER.RigidBody, o: Pose) => {
  const t = b.translation(), r = b.rotation();
  o.x = t.x; o.y = t.y; o.z = t.z; o.qx = r.x; o.qy = r.y; o.qz = r.z; o.qw = r.w;
};
export const newPose = (): Pose => ({ x: 0, y: 0, z: 0, qx: 0, qy: 0, qz: 0, qw: 1 });
export const copyPose = (a: Pose, o: Pose) => Object.assign(o, a);
export function mixPose(a: Pose, b: Pose, t: number, o: Pose) {
  const s = a.qx * b.qx + a.qy * b.qy + a.qz * b.qz + a.qw * b.qw < 0 ? -1 : 1, u = 1 - t;
  o.x = a.x * u + b.x * t; o.y = a.y * u + b.y * t; o.z = a.z * u + b.z * t;
  o.qx = a.qx * u + b.qx * t * s; o.qy = a.qy * u + b.qy * t * s; o.qz = a.qz * u + b.qz * t * s; o.qw = a.qw * u + b.qw * t * s;
  const l = Math.hypot(o.qx, o.qy, o.qz, o.qw) || 1;
  o.qx /= l; o.qy /= l; o.qz /= l; o.qw /= l;
}
export const headingQuat = (h: number) => ({ x: 0, y: Math.sin(h / 2), z: 0, w: Math.cos(h / 2) });
