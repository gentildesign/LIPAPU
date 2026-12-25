import { BoundingInfo } from '@babylonjs/core/Culling/boundingInfo';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import { clamp, hash2 } from '@/core/math';
import type { Materials } from '@/engine/Materials';
import { farBase } from './Buildings';
import type { Town } from './Lands';

const WALL = [[0.52, 0.48, 0.42], [0.60, 0.57, 0.52], [0.44, 0.40, 0.35], [0.50, 0.42, 0.33], [0.55, 0.56, 0.56]], ROOF = [[0.30, 0.13, 0.08], [0.33, 0.32, 0.30], [0.42, 0.40, 0.37], [0.11, 0.20, 0.34], [0.24, 0.14, 0.09]];
interface Placed { t: Town; x: number; z: number }

/**
 * Volumes of the towns without a detailed map, seen on the way: simple houses along the same street grid as the ground
 * picture, taller towards the centre. Their layout is invented; position and size of the town are real.
 */
export class TownBlocks {
  private made = new Map<Town, Mesh | null>();
  private todo: Placed[] = [];
  constructor(private scene: Scene, private mats: Materials, private ground: (x: number, z: number) => number) {}

  want(list: Placed[]) {
    for (const [t, m] of this.made) if (!list.some((q) => q.t === t)) { m?.dispose(); this.made.delete(t); }
    this.todo = list.filter((q) => !this.made.has(q.t));
  }
  /** One town per call; nothing is built from very high, where houses are smaller than a pixel. */
  update(y: number) {
    const q = y < 9000 ? this.todo.shift() : undefined;
    if (q) this.made.set(q.t, this.build(q));
  }
  private build({ t, x: X, z: Z }: Placed): Mesh | null {
    const N = Math.round(clamp(t.pop * 2.2, 260, 2400)), R = Math.min(t.r, 7000), ca = Math.cos(t.seed), sa = Math.sin(t.seed), M = new Float32Array(N * 16), F = new Float32Array(N * 4), T = new Float32Array(N * 4), tall = clamp((t.pop - 250) / 2500, 0, 1);
    let n = 0, lo = 1e9, hi = -1e9;
    for (let i = 0; i < N; i++) {
      const h = (k: number) => hash2(i, Math.round(t.seed * 100), k), a = h(1) * 6.2832, d = Math.pow(h(2), 0.85) * R, core = 1 - d / R;
      // Snapped to the blocks, set back from the street
      const u = Math.floor((Math.cos(a) * d) / 27) * 27 + 13.5, v = Math.floor((Math.sin(a) * d) / 27) * 27 + 13.5, x = X + u * ca - v * sa, z = Z + u * sa + v * ca, g = this.ground(x, z);
      if (g < 1 && this.ground(x + 1, z) < 1 && g < 0.6) continue;
      const high = h(3) < core * core * (0.1 + tall * 0.35), w = high ? 15 + h(4) * 8 : 9 + h(4) * 12, l = high ? 16 + h(5) * 9 : 9 + h(5) * 13, H = high ? 12 + h(6) * (14 + tall * 60 * core) : 3.6 + h(6) * 3.4, ty = high ? 1 + Math.floor(h(7) * 3) : 0, o = n * 16, c = high || h(8) < 0.3 ? WALL[Math.floor(h(9) * WALL.length)] : ROOF[Math.floor(h(9) * ROOF.length)];
      M[o] = ca * w; M[o + 2] = sa * w; M[o + 5] = H; M[o + 8] = -sa * l; M[o + 10] = ca * l; M[o + 12] = x; M[o + 13] = g - 2; M[o + 14] = z; M[o + 15] = 1;
      F[n * 4 + 2] = ty; F[n * 4 + 3] = h(10);
      T[n * 4] = c[0]; T[n * 4 + 1] = c[1]; T[n * 4 + 2] = c[2]; T[n * 4 + 3] = 0.25 + h(11) * 0.75;
      lo = Math.min(lo, g); hi = Math.max(hi, g + H);
      n++;
    }
    if (!n) return null;
    const m = farBase(this.scene, 'town_' + t.name);
    m.thinInstanceSetBuffer('matrix', M.subarray(0, n * 16), 16, true);
    m.thinInstanceSetBuffer('aFac', F.subarray(0, n * 4), 4, true);
    m.thinInstanceSetBuffer('aTint', T.subarray(0, n * 4), 4, true);
    m.material = this.mats.building(true);
    m.setBoundingInfo(new BoundingInfo(new Vector3(X - R - 40, lo - 5, Z - R - 40), new Vector3(X + R + 40, hi, Z + R + 40)));
    m.doNotSyncBoundingInfo = true;
    m.freezeWorldMatrix();
    m.isPickable = false;
    return m;
  }
  clear() {
    for (const m of this.made.values()) m?.dispose();
    this.made.clear();
    this.todo = [];
  }
}
