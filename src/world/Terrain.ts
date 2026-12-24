import type { Scene } from '@babylonjs/core/scene';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Material } from '@babylonjs/core/Materials/material';
import { clamp } from '@/core/math';

export interface HeightGrid {
  x0: number;
  z0: number;
  cell: number;
  w: number;
  h: number;
  data: Float32Array;
}

/** Height on the exact triangles that are drawn and collided with. */
export function gridHeight(g: HeightGrid, x: number, z: number): number {
  const u = clamp((x - g.x0) / g.cell, 0, g.w - 1.0001), v = clamp((z - g.z0) / g.cell, 0, g.h - 1.0001);
  const i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, k = j * g.w + i, d = g.data;
  const h00 = d[k], h10 = d[k + 1], h01 = d[k + g.w], h11 = d[k + g.w + 1];
  // Cell split along the (1,0)-(0,1) diagonal, like Rapier's height field
  return a + b < 1 ? h00 + (h10 - h00) * a + (h01 - h00) * b : h11 + (h01 - h11) * (1 - a) + (h10 - h11) * (1 - b);
}

/** Square terrain tiles with three levels of detail and skirts. */
export class TerrainMesh {
  readonly tiles: { mesh: Mesh; i: number; j: number; cx: number; cz: number }[] = [];

  private constructor(readonly grid: HeightGrid) {}

  /** `rest` is awaited between tiles, so that a city can be prepared while the game goes on. */
  static async create(scene: Scene, grid: HeightGrid, cells: number, material: (i: number, j: number) => Material, uvFor: (i: number, j: number) => { x0: number; z0: number; size: number }, lod: [number, number], rest?: () => Promise<void> | null): Promise<TerrainMesh> {
    const M = new TerrainMesh(grid), ni = Math.floor((grid.w - 1) / cells), nj = Math.floor((grid.h - 1) / cells), size = cells * grid.cell;
    for (let j = 0; j < nj; j++) for (let i = 0; i < ni; i++) {
      const mat = material(i, j), uv = uvFor(i, j);
      const m0 = M.build(scene, i, j, cells, 1, uv);
      m0.material = mat;
      const m1 = M.build(scene, i, j, cells, 2, uv), m2 = M.build(scene, i, j, cells, 4, uv);
      m1.material = mat;
      m2.material = mat;
      m0.addLODLevel(lod[0], m1);
      m0.addLODLevel(lod[1], m2);
      m0.receiveShadows = true;
      M.tiles.push({ mesh: m0, i, j, cx: grid.x0 + (i + 0.5) * size, cz: grid.z0 + (j + 0.5) * size });
      const w = rest?.();
      if (w) await w;
    }
    return M;
  }
  private build(scene: Scene, ti: number, tj: number, cells: number, step: number, uvr: { x0: number; z0: number; size: number }): Mesh {
    const g = this.grid, n = cells / step + 1;
    const ox = g.x0 + ti * cells * g.cell, oz = g.z0 + tj * cells * g.cell;
    const count = n * n + n * 4;
    const p = new Float32Array(count * 3), nn = new Float32Array(count * 3), uv = new Float32Array(count * 2);
    const H = (i: number, j: number) => g.data[clamp(j, 0, g.h - 1) * g.w + clamp(i, 0, g.w - 1)];
    let q = 0;
    const put = (i: number, j: number, drop: number) => {
      const gi = ti * cells + i * step, gj = tj * cells + j * step;
      const x = i * step * g.cell, z = j * step * g.cell;
      p[q * 3] = x;
      p[q * 3 + 1] = H(gi, gj) - drop;
      p[q * 3 + 2] = z;
      const dx = (H(gi + 1, gj) - H(gi - 1, gj)) / (2 * g.cell), dz = (H(gi, gj + 1) - H(gi, gj - 1)) / (2 * g.cell), l = Math.hypot(dx, 1, dz);
      nn[q * 3] = -dx / l;
      nn[q * 3 + 1] = 1 / l;
      nn[q * 3 + 2] = -dz / l;
      uv[q * 2] = (ox + x - uvr.x0) / uvr.size;
      uv[q * 2 + 1] = (oz + z - uvr.z0) / uvr.size;
      return q++;
    };
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) put(i, j, 0);
    const idx: number[] = [];
    for (let j = 0; j + 1 < n; j++) for (let i = 0; i + 1 < n; i++) {
      const a = j * n + i, b = a + 1, c = a + n, d = c + 1;
      idx.push(a, b, c, b, d, c);
    }
    const skirt = 14 * step * (g.cell / 64);
    const side = (get: (k: number) => [number, number], flip: boolean) => {
      const base = q;
      for (let k = 0; k < n; k++) { const [i, j] = get(k); put(i, j, skirt); }
      for (let k = 0; k + 1 < n; k++) {
        const [i0, j0] = get(k), [i1, j1] = get(k + 1);
        const a = j0 * n + i0, b = j1 * n + i1, c = base + k, d = base + k + 1;
        if (flip) idx.push(a, d, b, a, c, d);
        else idx.push(a, b, d, a, d, c);
      }
    };
    side((k) => [k, 0], true);
    side((k) => [k, n - 1], false);
    side((k) => [0, k], false);
    side((k) => [n - 1, k], true);
    const vd = new VertexData();
    vd.positions = p;
    vd.normals = nn;
    vd.uvs = uv;
    // Babylon's default front face for left-handed scenes
    vd.indices = idx;
    const m = new Mesh(`terrain_${ti}_${tj}_${step}`, scene);
    vd.applyToMesh(m);
    m.position.set(ox, 0, oz);
    m.freezeWorldMatrix();
    m.isPickable = false;
    m.doNotSyncBoundingInfo = true;
    return m;
  }

  dispose() {
    for (const t of this.tiles) {
      for (const l of t.mesh.getLODLevels()) l.mesh?.dispose();
      t.mesh.dispose();
    }
    this.tiles.length = 0;
  }
}

/** Decodes the row-delta coded height file. */
export function decodeHeights(buf: ArrayBuffer, w: number, h: number, scale = 20): Float32Array {
  const b = new Uint8Array(buf), n = w * h, out = new Float32Array(n);
  for (let j = 0; j < h; j++) {
    let p = 0;
    for (let i = 0; i < w; i++) {
      const k = j * w + i;
      p = ((p + (b[k] | (b[n + k] << 8))) << 16) >> 16;
      out[k] = p / scale;
    }
  }
  return out;
}
