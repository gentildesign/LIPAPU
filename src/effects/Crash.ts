import type { Scene } from '@babylonjs/core/scene';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import '@babylonjs/core/Meshes/thinInstanceMesh';
import { Geo } from '@/engine/Geo';
import type { Materials } from '@/engine/Materials';
import { Rng } from '@/core/math';
import { buildingHeight, type BuildingRec } from '@/world/Buildings';
import { Puffs } from './Effects';

type Ground = (x: number, z: number) => number;

interface Fire { x: number; y: number; z: number; r: number; power: number; t: number; life: number; fa: number; sa: number }
interface Piece { x: number; y: number; z: number; vx: number; vy: number; vz: number; axis: Vector3; w: number; ang: number; s: Vector3; rest: boolean; smoke: number; dark: boolean }
interface Fall { m: Mesh; b: BuildingRec; gy: number; h: number; t: number; dx: number; dz: number; da: number; db: number; done: boolean }

const FLAME: readonly (readonly [number, number, number])[] = [[1, 0.62, 0.2], [1, 0.42, 0.1], [1, 0.78, 0.36], [0.95, 0.3, 0.06]];
const DUST: readonly [number, number, number] = [0.64, 0.56, 0.47];
const SOOT: readonly [number, number, number] = [0.075, 0.07, 0.065];

/**
 * What a crash leaves behind: the fireball, a fire that burns down over a minute, black smoke drifting downwind,
 * smoking debris, a scorched patch of ground, and buildings that come down in their own dust and keep burning as rubble.
 * Nothing here touches the flight model: it only draws.
 */
export class CrashFx {
  private fire: Puffs;
  private smoke: Puffs;
  private fires: Fire[] = [];
  private pieces: Piece[] = [];
  private falls: Fall[] = [];
  private keep: Mesh[] = [];
  private debris: [Mesh, Mesh];
  private rnd = new Rng(7);
  private m = new Matrix();
  private q = new Quaternion();
  private v = new Vector3();

  constructor(private scene: Scene, private mats: Materials, private ground: Ground, low: boolean) {
    this.fire = new Puffs(scene, low ? 220 : 520, true);
    this.smoke = new Puffs(scene, low ? 260 : 640);
    const plate = (name: string, mat: string, color: string, metal: number) => {
      const g = new Geo();
      g.box(0, -0.5, 0, 1, 1, 1);
      const m = g.mesh(name, scene, mats.pbr(mat, color, 0.55, metal));
      m.isPickable = false;
      m.receiveShadows = true;
      m.isVisible = false;
      m.alwaysSelectAsActiveMesh = true;
      return m;
    };
    this.debris = [plate('debrisPaint', 'debrisPaint', '#c9ccd0', 0.4), plate('debrisChar', 'debrisChar', '#24211e', 0.2)];
  }

  private flame(x: number, y: number, z: number, r: number, k: number) {
    const R = this.rnd, c = FLAME[Math.floor(R.next() * FLAME.length)];
    this.fire.add(x + R.range(-r, r) * 0.7, y + R.range(0, r * 0.25), z + R.range(-r, r) * 0.7, { vy: 2 + 4 * k, spread: 0.9, col: c, a: 0.28 + 0.14 * k, s0: r * 0.28, s1: r * (0.5 + 0.3 * k), life: R.range(0.7, 1.3), grav: -3 });
  }
  private soot(x: number, y: number, z: number, r: number, k: number) {
    const R = this.rnd, g = R.range(0.8, 1.5);
    this.smoke.add(x + R.range(-r, r) * 0.4, y + r * 0.8, z + R.range(-r, r) * 0.4, { vy: 5 + 4 * k, spread: 1, col: [SOOT[0] * g, SOOT[1] * g, SOOT[2] * g], a: 0.45 + 0.2 * k, s0: r * 0.5, s1: r * 1.8 + 9, life: R.range(6, 9), grav: -10 });
  }

  /** The aircraft breaks up: flash, fireball, debris, a burning patch of fuel. size: length of the aircraft in metres. */
  explode(x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number) {
    const R = this.rnd, k = Math.min(2.2, Math.max(0.6, size / 12)), gy = this.ground(x, z), cy = Math.max(y, gy + 1);
    for (let i = 0; i < 3; i++) this.fire.add(x, cy + 1, z, { spread: 1, col: [1, 0.85, 0.6], a: 0.5, s0: 2 * k, s1: 8 * k, life: 0.25 });
    for (let i = 0, n = Math.round(16 * k); i < n; i++) {
      const u = R.range(-0.2, 1), a = R.range(0, 6.283), c = Math.sqrt(1 - u * u), sp = R.range(6, 18) * k;
      this.fire.add(x + Math.cos(a) * c, cy + u, z + Math.sin(a) * c, { vx: Math.cos(a) * c * sp + vx * 0.25, vy: u * sp + 3, vz: Math.sin(a) * c * sp + vz * 0.25, spread: 1, col: FLAME[i % FLAME.length], a: 0.42, s0: 2 * k, s1: R.range(6, 10) * k, life: R.range(0.9, 2.2), grav: -2.5 });
    }
    for (let i = 0; i < 18; i++) this.soot(x, cy, z, 3 * k, 1);
    // Fragments: most of them small, a few big sections; painted skin or burnt metal
    for (let i = 0, n = Math.round(14 * k); i < n; i++) {
      const big = i < 3 && k > 1, s = big ? R.range(0.12, 0.22) * size : R.range(0.3, 1.6) * k, a = R.range(0, 6.283), sp = big ? R.range(3, 8) : R.range(8, 24);
      this.pieces.push({
        x, y: cy + 0.5, z, vx: vx * 0.35 + Math.cos(a) * sp, vy: Math.max(vy, 0) * 0.2 + R.range(4, 13), vz: vz * 0.35 + Math.sin(a) * sp,
        axis: new Vector3(R.range(-1, 1), R.range(-1, 1), R.range(-1, 1)).normalize(), w: R.range(-9, 9), ang: R.range(0, 6.283),
        s: new Vector3(s, Math.max(0.05, s * R.range(0.06, 0.25)), s * R.range(0.4, 1)), rest: false, smoke: R.range(1.5, 5), dark: R.next() < 0.5,
      });
    }
    this.burn(x, gy, z, 1.4 + 1.6 * k, 1, 20 + 25 * k);
    this.scorch(x, z, 3 + size * 0.45);
  }

  /** A fire that dies down over `life` seconds. */
  burn(x: number, y: number, z: number, r: number, power: number, life: number) {
    this.fires.push({ x, y, z, r, power, t: 0, life, fa: 0, sa: 0 });
  }

  /** Dark patch on the ground, fading at the edge, following the slope. */
  private scorch(x: number, z: number, r: number) {
    const N = 28, pos: number[] = [], col: number[] = [], nrm: number[] = [], idx: number[] = [];
    const put = (px: number, pz: number, a: number) => { pos.push(px, this.ground(px, pz) + 0.14, pz); nrm.push(0, 1, 0); col.push(0.02, 0.018, 0.016, a); };
    put(x, z, 0.82);
    for (const [f, a] of [[0.55, 0.62], [1, 0]] as const) for (let i = 0; i < N; i++) { const t = (i / N) * 6.283, w = f * r * (0.85 + 0.3 * Math.sin(i * 2.7)); put(x + Math.cos(t) * w, z + Math.sin(t) * w, a); }
    for (let i = 0; i < N; i++) { const j = (i + 1) % N; idx.push(0, 1 + j, 1 + i, 1 + i, 1 + j, 1 + N + j, 1 + i, 1 + N + j, 1 + N + i); }
    const m = new Mesh('scorch', this.scene), d = new VertexData();
    d.positions = pos; d.normals = nrm; d.colors = col; d.indices = idx;
    d.applyToMesh(m);
    m.hasVertexAlpha = true;
    m.material = this.mats.pbr('scorch', '#ffffff', 1, 0, (mm) => { mm.transparencyMode = 2; mm.zOffset = -2; mm.backFaceCulling = false; });
    m.isPickable = false;
    m.freezeWorldMatrix();
    this.keep.push(m);
  }

  /**
   * A building comes down: it settles floor by floor into the ground, leaning towards where it was hit, in a cloud of
   * dust that rolls out into the street; rubble stays and burns. `m` is the building as it stood (world coordinates).
   */
  collapse(m: Mesh, b: BuildingRec, dx: number, dz: number, delay = 0.35) {
    const gy = this.ground(b.x, b.z), h = buildingHeight(b), l = Math.hypot(dx, dz) || 1;
    m.unfreezeWorldMatrix();
    m.setPivotPoint(new Vector3(b.x, gy, b.z));
    this.falls.push({ m, b, gy, h, t: -delay, dx: dx / l, dz: dz / l, da: 0, db: 0, done: false });
  }

  /** A heap of broken concrete and charred pieces over the footprint, with fallen dust around it. */
  private rubble(b: BuildingRec, h: number) {
    const R = new Rng(Math.floor(b.seed * 1e6) + 3), c = Math.cos(b.ang), s = Math.sin(b.ang), hw = b.w / 2, hd = b.d / 2;
    const conc = new Geo(), dark = new Geo(), wall = new Geo(), dirt = new Geo(), top = Math.min(7, Math.max(1.2, h * 0.18));
    const at = (u: number, v: number): [number, number] => [b.x + u * c - v * s, b.z + u * s + v * c];
    const ring: [number, number, number][] = [];
    for (let i = 0; i < 20; i++) { const t = (i / 20) * 6.283, e = 1.18 + 0.12 * Math.sin(i * 1.9); const [x, z] = at(Math.cos(t) * (hw + 1.5) * e, Math.sin(t) * (hd + 1.5) * e); ring.push([x, this.ground(x, z) + 0.06, z]); }
    dirt.poly(ring.reverse(), [0, 1, 0], 0.25);
    const n = Math.round(Math.min(220, Math.max(25, (b.w * b.d) / 5)));
    for (let i = 0; i < n; i++) {
      const u = R.range(-1, 1), v = R.range(-1, 1), f = Math.max(0, 1 - (u * u + v * v) * 0.5), [x, z] = at(u * hw, v * hd), y = this.ground(x, z) - 0.2 + R.range(0, top * f);
      const g = R.next() < 0.18 ? dark : R.next() < 0.3 ? wall : conc;
      g.box(x, y, z, R.range(0.6, 2.6), R.range(0.25, 1.1), R.range(0.6, 2.4), R.range(0, 3.14));
    }
    // Bent bars sticking out of the slabs
    for (let i = 0; i < n / 6; i++) { const [x, z] = at(R.range(-0.8, 0.8) * hw, R.range(-0.8, 0.8) * hd), y = this.ground(x, z) + R.range(0.2, top * 0.8); dark.beam([x, y, z], [x + R.range(-0.8, 0.8), y + R.range(0.6, 1.6), z + R.range(-0.8, 0.8)], 0.04); }
    const M = this.mats;
    const parts: [Geo, string, string][] = [[dirt, 'rubbleDirt', '#7a6a58'], [conc, 'rubbleConc', '#8e877c'], [dark, 'rubbleChar', '#2b2724'], [wall, 'rubbleWall', '#c4b394']];
    for (const [g, key, col] of parts) {
      if (!g.vertexData().indices?.length) continue;
      const mesh = g.mesh(key, this.scene, M.pbr(key, col, 0.97, 0, (mm) => { mm.albedoTexture = M.texture('rock'); mm.backFaceCulling = false; }));
      mesh.receiveShadows = true;
      mesh.isPickable = false;
      mesh.freezeWorldMatrix();
      this.keep.push(mesh);
    }
  }

  update(dt: number) {
    const R = this.rnd;
    for (const f of this.fires) {
      f.t += dt;
      const k = f.power * Math.pow(Math.max(0, 1 - f.t / f.life), 0.7) * Math.min(1, 0.4 + f.t * 2);
      f.fa += dt * 30 * k * (0.6 + f.r * 0.1);
      f.sa += dt * 6 * k * (0.6 + f.r * 0.1);
      for (; f.fa >= 1; f.fa--) this.flame(f.x, f.y, f.z, f.r, k);
      for (; f.sa >= 1; f.sa--) this.soot(f.x, f.y, f.z, f.r, k);
    }
    this.fires = this.fires.filter((f) => f.t < f.life);

    for (const p of this.pieces) {
      if (p.rest) { if (p.smoke > 0 && R.next() < dt * 3) this.soot(p.x, p.y, p.z, 0.8, 0.3); p.smoke -= dt * 0.2; continue; }
      p.vy -= 9.81 * dt;
      const dr = Math.exp(-dt * 0.12);
      p.vx *= dr; p.vz *= dr;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.ang += p.w * dt;
      if (p.smoke > 0) { p.smoke -= dt; if (R.next() < dt * 30) { this.fire.add(p.x, p.y, p.z, { spread: 0.2, col: FLAME[1], a: 0.6, s0: 0.5, s1: 1.4, life: 0.4 }); this.smoke.add(p.x, p.y, p.z, { spread: 0.3, col: SOOT, a: 0.45, s0: 0.6, s1: 4, life: 2.5, grav: -1 }); } }
      const g = this.ground(p.x, p.z) + p.s.y * 0.5;
      if (p.y < g) {
        p.y = g;
        p.vy = -p.vy * 0.25; p.vx *= 0.55; p.vz *= 0.55; p.w *= 0.5;
        if (Math.abs(p.vy) < 1.2 && Math.hypot(p.vx, p.vz) < 1.5) { p.rest = true; p.smoke = R.range(4, 12); }
      }
    }
    this.drawDebris();

    for (const f of this.falls) {
      f.t += dt;
      if (f.done || f.t < 0) continue;
      const { b, gy, h } = f, a = 9.81 * 0.55, k = Math.min(1, (0.5 * a * f.t * f.t) / h), sq = 1 - 0.9 * k, tilt = 0.09 * Math.sqrt(k);
      f.m.scaling.y = sq;
      f.m.rotation.set(f.dz * tilt, 0, -f.dx * tilt);
      f.m.position.set((R.next() - 0.5) * 0.25 * (1 - k), 0, (R.next() - 0.5) * 0.25 * (1 - k));
      // Dust bursts out of each floor as it gives way, and rolls out along the ground
      const roof = gy + h * sq, ca = Math.cos(b.ang), sa = Math.sin(b.ang);
      f.da += dt * 50; f.db += dt * 32;
      for (; f.da >= 1; f.da--) {
        const u = R.range(-0.5, 0.5) * b.w, v = R.range(-0.5, 0.5) * b.d;
        this.smoke.add(b.x + u * ca - v * sa, roof - R.range(0, 3), b.z + u * sa + v * ca, { vy: R.range(0, 2), spread: 3, col: DUST, a: 0.5, s0: 3, s1: R.range(9, 15), life: R.range(4, 7), grav: -0.6 });
      }
      for (; f.db >= 1; f.db--) {
        const t = R.range(0, 6.283), r = Math.max(b.w, b.d) * 0.55, sp = R.range(5, 10);
        this.smoke.add(b.x + Math.cos(t) * r, gy + 1, b.z + Math.sin(t) * r, { vx: Math.cos(t) * sp, vy: R.range(0.5, 2.5), vz: Math.sin(t) * sp, spread: 1.5, col: DUST, a: 0.55, s0: 4, s1: R.range(12, 20), life: R.range(5, 8), grav: -0.3 });
      }
      if (k >= 1) {
        f.done = true;
        f.m.dispose();
        this.rubble(b, h);
        this.burn(b.x, gy + Math.min(7, Math.max(1.2, h * 0.18)) * 0.5, b.z, Math.min(6, 2 + Math.max(b.w, b.d) * 0.12), 0.8, 60);
      }
    }
    this.falls = this.falls.filter((f) => !f.done);
    this.fire.update(dt);
    this.smoke.update(dt);
  }

  private drawDebris() {
    for (let d = 0; d < 2; d++) {
      const mesh = this.debris[d], list = this.pieces.filter((p) => p.dark === (d === 1));
      if (!list.length) { mesh.isVisible = false; continue; }
      const buf = new Float32Array(list.length * 16);
      list.forEach((p, i) => {
        Quaternion.RotationAxisToRef(p.axis, p.ang, this.q);
        this.v.set(p.x, p.y, p.z);
        Matrix.ComposeToRef(p.s, this.q, this.v, this.m);
        this.m.copyToArray(buf, i * 16);
      });
      mesh.thinInstanceSetBuffer('matrix', buf, 16, false);
      mesh.isVisible = true;
    }
  }

  /** The world origin moved by (dx, dy, dz). */
  shift(dx: number, dy: number, dz: number) {
    for (const f of this.fires) { f.x += dx; f.y += dy; f.z += dz; }
    for (const p of this.pieces) { p.x += dx; p.y += dy; p.z += dz; }
    for (const f of this.falls) { f.m.dispose(); f.done = true; }
    this.falls.length = 0;
    for (const m of this.keep) { m.unfreezeWorldMatrix(); m.position.addInPlaceFromFloats(dx, dy, dz); m.freezeWorldMatrix(); }
    this.fire.clear();
    this.smoke.clear();
  }

  /** A new world: everything that belonged to the old one goes. */
  reset() {
    this.fires.length = 0;
    this.pieces.length = 0;
    for (const f of this.falls) f.m.dispose();
    this.falls.length = 0;
    for (const m of this.keep) m.dispose();
    this.keep.length = 0;
    this.fire.clear();
    this.smoke.clear();
  }

  dispose() {
    this.reset();
    this.fire.dispose();
    this.smoke.dispose();
    for (const m of this.debris) m.dispose();
  }
}
