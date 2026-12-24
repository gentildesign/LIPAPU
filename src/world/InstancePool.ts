import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import '@babylonjs/core/Meshes/thinInstanceMesh';
import { BoundingInfo } from '@babylonjs/core/Culling/boundingInfo';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';

interface Cell {
  x: number;
  z: number;
  /** Row-major Babylon matrices, 16 floats each. */
  m: Float32Array;
}

/**
 * One instanced prop (tree, lamp, stall...) fed by streamed cells. Two detail levels share the same transforms:
 * cells closer than `nearR` use the detailed meshes, the rest the light ones.
 */
export class InstancePool {
  private cells = new Map<number, Cell>();
  private dirty = false;
  private lx = 1e9;
  private lz = 1e9;
  count = 0;

  constructor(private near: Mesh[], private far: Mesh[], private nearR: number, private farR: number) {
    for (const m of [...near, ...far]) {
      m.isPickable = false;
      m.isVisible = false;
      m.freezeWorldMatrix();
      m.alwaysSelectAsActiveMesh = false;
    }
  }

  set(key: number, x: number, z: number, m: Float32Array) {
    if (!m.length) return this.remove(key);
    this.cells.set(key, { x, z, m });
    this.dirty = true;
  }
  remove(key: number) {
    if (this.cells.delete(key)) this.dirty = true;
  }

  private hidden = false;
  /** Hides everything without forgetting the cells, e.g. grass seen from too high to matter. */
  show(on: boolean) {
    if (on === !this.hidden) return;
    this.hidden = !on;
    if (on) this.dirty = true;
    else for (const m of [...this.near, ...this.far]) m.isVisible = false;
  }

  update(x: number, z: number) {
    if (this.hidden || (!this.dirty && Math.hypot(x - this.lx, z - this.lz) < 40)) return;
    this.dirty = false;
    this.lx = x;
    this.lz = z;
    const a: Cell[] = [], b: Cell[] = [];
    let na = 0, nb = 0;
    for (const c of this.cells.values()) {
      const d = Math.hypot(c.x - x, c.z - z);
      if (d > this.farR) continue;
      if (d < this.nearR || !this.far.length) { a.push(c); na += c.m.length; }
      else { b.push(c); nb += c.m.length; }
    }
    this.count = (na + nb) / 16;
    this.fill(this.near, a, na);
    this.fill(this.far, b, nb);
  }

  private fill(meshes: Mesh[], cells: Cell[], n: number) {
    if (!meshes.length) return;
    if (!n) {
      for (const m of meshes) m.isVisible = false;
      return;
    }
    const buf = new Float32Array(n);
    let o = 0, x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9, y0 = 1e9, y1 = -1e9;
    for (const c of cells) {
      buf.set(c.m, o);
      o += c.m.length;
      for (let i = 12; i < c.m.length; i += 16) {
        const x = c.m[i], y = c.m[i + 1], z = c.m[i + 2];
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z; if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
    }
    for (const m of meshes) {
      m.thinInstanceSetBuffer('matrix', buf, 16, true);
      m.setBoundingInfo(new BoundingInfo(new Vector3(x0 - 12, y0 - 3, z0 - 12), new Vector3(x1 + 12, y1 + 28, z1 + 12)));
      m.doNotSyncBoundingInfo = true;
      m.isVisible = true;
    }
  }

  dispose() {
    for (const m of [...this.near, ...this.far]) m.dispose();
    this.cells.clear();
  }
}

/** Collects transforms for one cell. */
export class MatrixList {
  a: number[] = [];
  add(x: number, y: number, z: number, rot: number, s = 1, sy = s) {
    const c = Math.cos(rot), n = Math.sin(rot);
    this.a.push(c * s, 0, -n * s, 0, 0, sy, 0, 0, n * s, 0, c * s, 0, x, y, z, 1);
  }
  done() {
    return new Float32Array(this.a);
  }
}
