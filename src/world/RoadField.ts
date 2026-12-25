import type { Scene } from '@babylonjs/core/scene';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import type { Materials } from '@/engine/Materials';
import { clamp, smoothstep } from '@/core/math';
import { atmo } from '@/weather/atmosphere';
import { flyoverMaterial } from './landmarks/flyover';
import type { Road, RoadNetwork } from './RoadNetwork';

const CHUNK = 512;
const LAMP_STEP = 38;
/** Ramps are filled in up to this height; above it the deck stands on columns. */
const SOLID = 4.4;
/** Narrowest half width between parapets: a slip road on a bridge keeps a hard shoulder. */
const SHOULDER = 3.3;

export interface LampPost {
  x: number;
  y: number;
  z: number;
  heading: number;
}
export interface RoadChunk {
  key: number;
  meshes: Mesh[];
  lamps: LampPost[];
  /** Solid triangles of elevated decks, for physics. */
  deck: { p: Float32Array; i: Uint32Array } | null;
}

class Buf {
  p: number[] = [];
  n: number[] = [];
  a: number[] = [];
  b: number[] = [];
  uv: number[] = [];
  i: number[] = [];
}

/** Turns the road graph into draped ribbons, kerbs, overpass decks and street lights, streamed in 512 m chunks. */
export class RoadField {
  private chunks = new Map<number, RoadChunk | null>();
  private index = new Map<number, number[]>();
  onChunk: ((key: number, c: RoadChunk | null) => void) | null = null;
  /** Segments to leave out (for example inside a landmark's own park). */
  skip: ((r: Road, x: number, z: number) => boolean) | null = null;
  /** Advertising on the walls of the ramps. */
  posters = false;
  ready = false;

  constructor(private scene: Scene, private mats: Materials, readonly net: RoadNetwork, private height: (x: number, z: number) => number, private radius: number, private kerbs = true) {
    for (const r of net.roads) {
      if (r.tunnel) continue;
      for (let k = 0; k + 1 < r.n.length; k++) {
        const key = this.key(Math.floor((r.p[k * 2] + r.p[k * 2 + 2]) / 2 / CHUNK), Math.floor((r.p[k * 2 + 1] + r.p[k * 2 + 3]) / 2 / CHUNK));
        let a = this.index.get(key);
        if (!a) this.index.set(key, (a = []));
        a.push(r.id, k);
      }
    }
  }
  private key(i: number, j: number) {
    return (i + 512) * 1024 + (j + 512);
  }

  update(x: number, z: number, budgetMs: number) {
    const t0 = performance.now(), R = this.radius, ci = Math.floor(x / CHUNK), cj = Math.floor(z / CHUNK), k = Math.ceil(R / CHUNK);
    const todo: [number, number][] = [];
    for (let i = ci - k; i <= ci + k; i++) for (let j = cj - k; j <= cj + k; j++) {
      const key = this.key(i, j);
      if (this.chunks.has(key) || !this.index.has(key)) continue;
      const d = Math.hypot((i + 0.5) * CHUNK - x, (j + 0.5) * CHUNK - z);
      if (d < R + CHUNK * 0.5) todo.push([d, key]);
    }
    todo.sort((a, b) => a[0] - b[0]);
    for (const [, key] of todo) {
      const c = this.build(key);
      this.chunks.set(key, c);
      this.onChunk?.(key, c);
      if (performance.now() - t0 > budgetMs) break;
    }
    this.ready = todo.length < 4;
    for (const [key, c] of this.chunks) {
      const i = Math.floor(key / 1024) - 512, j = (key % 1024) - 512;
      if (Math.hypot((i + 0.5) * CHUNK - x, (j + 0.5) * CHUNK - z) > R + CHUNK * 1.6) {
        c?.meshes.forEach((m) => m.dispose());
        this.chunks.delete(key);
        this.onChunk?.(key, null);
      }
    }
  }

  /** Decks already built, for a physics world created later. */
  eachDeck(fn: (key: number, mesh: { p: Float32Array; i: Uint32Array }) => void) {
    for (const [k, c] of this.chunks) if (c?.deck) fn(k, c.deck);
  }

  /** 0 inside a junction, 1 on open road. */
  private junctions(r: Road): [number, number][] {
    const out: [number, number][] = [];
    for (let k = 0; k < r.n.length; k++) {
      if (this.net.degree(r.n[k]) < 3) continue;
      const a = this.net.at[r.n[k]];
      let w = 0;
      for (let i = 0; i < a.length; i += 2) if (a[i] !== r.id) w = Math.max(w, this.net.roads[a[i]].cls >= 6 && r.cls < 4 ? 0 : this.net.roads[a[i]].width);
      if (w > 0) out.push([r.s[k], w / 2]);
    }
    return out;
  }

  private build(key: number): RoadChunk {
    const list = this.index.get(key)!;
    const surf = new Buf(), kerb = new Buf(), deck = new Buf(), lamps: LampPost[] = [];
    this.tall = [];
    const cache = new Map<number, [number, number][]>();
    // Smaller streets first so that main roads are painted over them.
    const order: number[] = [];
    for (let q = 0; q < list.length; q += 2) order.push(q);
    order.sort((a, b) => this.net.roads[list[b]].cls - this.net.roads[list[a]].cls || (this.net.roads[list[a]].e ? 1 : 0) - (this.net.roads[list[b]].e ? 1 : 0));
    for (const q of order) {
      const r = this.net.roads[list[q]], k = list[q + 1];
      let J = cache.get(r.id);
      if (!J) cache.set(r.id, (J = this.junctions(r)));
      this.segment(r, k, J, surf, kerb, deck, lamps);
    }
    const meshes: Mesh[] = [];
    if (surf.i.length) {
      const m = this.mesh('road_' + key, surf);
      const e = this.scene.getEngine();
      m.setVerticesBuffer(new VertexBuffer(e, new Float32Array(surf.a), 'aRoad', false, false, 4));
      m.setVerticesBuffer(new VertexBuffer(e, new Float32Array(surf.b), 'aRoad2', false, false, 4));
      m.material = this.mats.road();
      m.alphaIndex = 0;
      m.receiveShadows = true;
      meshes.push(m);
    }
    if (kerb.i.length) {
      const m = this.mesh('kerb_' + key, kerb);
      m.material = this.mats.pbr('kerb', '#c6bfb2', 0.92, 0, (x) => {
        // Pavements catch the amber light of the street lamps after dark
        x.albedoTexture = x.emissiveTexture = this.mats.texture('pavement'); x.emissiveColor = new Color3(1, 0.68, 0.36);
        this.scene.onBeforeRenderObservable.add(() => { x.emissiveIntensity = atmo.time === 'night' ? 0.16 : 0; });
      });
      m.receiveShadows = true;
      meshes.push(m);
    }
    let solid: RoadChunk['deck'] = null;
    if (deck.i.length) {
      const m = this.mesh('deck_' + key, deck);
      m.setVerticesBuffer(new VertexBuffer(this.scene.getEngine(), new Float32Array(deck.a), 'aDeck', false, false, 4));
      m.material = flyoverMaterial(this.mats, this.posters);
      m.receiveShadows = true;
      meshes.push(m);
      solid = { p: new Float32Array(deck.p), i: new Uint32Array(deck.i) };
      // Parapets are solid higher than they look: tall vehicles must not tip over them
      for (const k of this.tall) solid.p[k * 3 + 1] += 1;
    }
    return { key, meshes, lamps, deck: solid };
  }

  private mesh(name: string, b: Buf): Mesh {
    const m = new Mesh(name, this.scene), d = new VertexData();
    d.positions = new Float32Array(b.p);
    d.normals = new Float32Array(b.n);
    if (b.uv.length) d.uvs = new Float32Array(b.uv);
    d.indices = b.p.length > 196605 ? new Uint32Array(b.i) : new Uint16Array(b.i);
    d.applyToMesh(m);
    m.isPickable = false;
    m.freezeWorldMatrix();
    m.doNotSyncBoundingInfo = true;
    return m;
  }

  /** Unit left normal of the road at a point, averaged between adjoining segments for clean mitres. */
  private miter(r: Road, k: number): [number, number] {
    const p = r.p, n = r.n.length;
    let ax = 0, az = 0, bx = 0, bz = 0;
    if (k > 0) { const dx = p[k * 2] - p[k * 2 - 2], dz = p[k * 2 + 1] - p[k * 2 - 1], l = Math.hypot(dx, dz) || 1; ax = dz / l; az = -dx / l; }
    if (k + 1 < n) { const dx = p[k * 2 + 2] - p[k * 2], dz = p[k * 2 + 3] - p[k * 2 + 1], l = Math.hypot(dx, dz) || 1; bx = dz / l; bz = -dx / l; }
    let mx = ax + bx, mz = az + bz;
    const l = Math.hypot(mx, mz);
    if (l < 0.35) return [bx || ax, bz || az];
    mx /= l; mz /= l;
    const c = Math.max(0.6, mx * (bx || ax) + mz * (bz || az));
    return [mx / c, mz / c];
  }

  /** True when a point lies on the deck of another road at the same level. */
  private inOther(r: Road, x: number, z: number, e: number): boolean {
    let hit = false;
    this.net.forSegments(x, z, 16, (q, k) => {
      if (hit || q === r || q.tunnel) return;
      const ax = q.p[k * 2], az = q.p[k * 2 + 1], dx = q.p[k * 2 + 2] - ax, dz = q.p[k * 2 + 3] - az, t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1), 0, 1);
      if (Math.abs(this.net.elev(q, k, t) - e) < 1.3 && Math.hypot(x - ax - dx * t, z - az - dz * t) < (q.e ? Math.max(q.width / 2 + 0.9, SHOULDER) + 0.9 : q.width / 2 + 0.9)) hit = true;
    });
    return hit;
  }

  /** True when a pier would stand on a street passing below. */
  private under(r: Road, x: number, z: number, e: number): boolean {
    let hit = false;
    this.net.forSegments(x, z, 14, (q, k) => {
      if (hit || q === r || q.tunnel || q.cls > 5) return;
      const ax = q.p[k * 2], az = q.p[k * 2 + 1], dx = q.p[k * 2 + 2] - ax, dz = q.p[k * 2 + 3] - az, t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1), 0, 1);
      if (Math.hypot(x - ax - dx * t, z - az - dz * t) < q.width / 2 + 1.6 && this.net.elev(q, k, t) < e - 1.5) hit = true;
    });
    return hit;
  }

  /** Top edges of the parapets in the deck being built. */
  private tall: number[] = [];

  private segment(r: Road, k: number, J: [number, number][], S: Buf, K: Buf, D: Buf, lamps: LampPost[]) {
    const p = r.p, ax = p[k * 2], az = p[k * 2 + 1], bx = p[k * 2 + 2], bz = p[k * 2 + 3];
    const L = Math.hypot(bx - ax, bz - az);
    if (L < 0.05) return;
    if (this.skip?.(r, (ax + bx) / 2, (az + bz) / 2)) return;
    const hw = r.width / 2, n = Math.max(1, Math.ceil(L / 9));
    const [m0x, m0z] = this.miter(r, k), [m1x, m1z] = this.miter(r, k + 1);
    const rows = hw > 5 ? 3 : 2;
    const urban = this.kerbs && r.paved && r.cls <= 3 && !r.link && !r.roundabout;
    const base = S.p.length / 3;
    const fadeAt = (s: number) => { let f = 1; for (const [js, rad] of J) f = Math.min(f, smoothstep(rad + 1, rad + 9, Math.abs(s - js))); return f; };
    let prevK: { l: number; r: number } | null = null, prevE = 0;
    const deckBase: number[] = [], free: [boolean, boolean][] = [];
    for (let i = 0; i <= n; i++) {
      const t = i / n, x = ax + (bx - ax) * t, z = az + (bz - az) * t, s = r.s[k] + L * t;
      const nx = m0x + (m1x - m0x) * t, nz = m0z + (m1z - m0z) * t;
      const e = this.net.elev(r, k, t), f = fadeAt(s);
      const gc = this.height(x, z) + e;
      for (let j = 0; j < rows; j++) {
        // Side +1 is the right-hand edge.
        const c = rows === 2 ? (j ? 1 : -1) : j - 1, px = x + nx * hw * c, pz = z + nz * hw * c;
        S.p.push(px, (e > 0.15 ? gc : this.height(px, pz)) + 0.035, pz);
        S.n.push(0, 1, 0);
        S.a.push(c * hw, s, hw, r.lanes);
        S.b.push(f, r.paved ? 1 : 0, r.oneway ? 1 : 0, r.cls + (r.link ? 0.4 : 0));
      }
      if (i) for (let j = 0; j + 1 < rows; j++) { const a = base + (i - 1) * rows + j; S.i.push(a, a + 1, a + rows + 1, a, a + rows + 1, a + rows); }

      // Kerbs and pavements
      let curK: { l: number; r: number } | null = null;
      if (urban && f > 0.55 && e < 0.1) {
        curK = { l: -1, r: -1 };
        for (const c of r.oneway ? [1] : [-1, 1]) {
          const w = r.cls <= 1 ? 3 : 2, q = K.p.length / 3;
          const at = (o: number, h: number, ny: number, side: number, u: number) => { const px = x + nx * (hw + o) * c, pz = z + nz * (hw + o) * c; K.p.push(px, this.height(px, pz) + h, pz); K.n.push(side * -nx * c, ny, side * -nz * c); K.uv.push(u, s * 0.5); };
          at(0, -0.05, 0, 1, 0);
          at(0, 0.14, 0, 1, 0.1);
          at(0, 0.14, 1, 0, 0.1);
          at(w, 0.14, 1, 0, w * 0.5);
          at(w, -0.3, 0, -1, w * 0.5);
          if (c < 0) curK.l = q; else curK.r = q;
        }
        if (prevK) for (const c of ['l', 'r'] as const) {
          const a = prevK[c], b = curK[c];
          if (a < 0 || b < 0) continue;
          for (const o of [0, 2, 3]) { if (o === 3) { continue; } if (c === 'r') K.i.push(a + o, a + o + 1, b + o + 1, a + o, b + o + 1, b + o); else K.i.push(a + o, b + o + 1, a + o + 1, a + o, b + o, b + o + 1); }
        }
      }
      prevK = curK;

      // Overpass deck: slab, parapets, piers and embankment walls
      if (e > 0.12 || prevE > 0.12) {
        const q = D.p.length / 3, th = e > SOLID ? 1.1 : e + 0.9, w = Math.max(hw + 0.9, SHOULDER), o = w + 0.35;
        const v = (c: number, h: number, vx: number, vy: number, vz: number) => { D.p.push(x + nx * c, gc + h, z + nz * c); D.n.push(vx, vy, vz); D.a.push(s, e + h, h, Math.abs(c) === o && !vy ? (c < 0 ? 2 : 1) : 0); };
        // outer left wall, inner left, top left ... mirrored on the right
        v(-o, -th, -nx, 0, -nz); v(-o, 0.85, -nx, 0, -nz);
        v(-o, 0.85, 0, 1, 0); v(-w, 0.85, 0, 1, 0);
        v(-w, 0.85, nx, 0, nz); v(-w, -0.02, nx, 0, nz);
        v(-w, -0.02, 0, 1, 0); v(w, -0.02, 0, 1, 0);
        v(w, -0.02, -nx, 0, -nz); v(w, 0.85, -nx, 0, -nz);
        v(w, 0.85, 0, 1, 0); v(o, 0.85, 0, 1, 0);
        v(o, 0.85, nx, 0, nz); v(o, -th, nx, 0, nz);
        v(o, -th, 0, -1, 0); v(-o, -th, 0, -1, 0);
        for (const k of [1, 2, 3, 4, 9, 10, 11, 12]) this.tall.push(q + k);
        deckBase.push(q);
        free.push([this.inOther(r, x - nx * o, z - nz * o, e), this.inOther(r, x + nx * o, z + nz * o, e)]);
        if (deckBase.length > 1) {
          const a = deckBase[deckBase.length - 2], open = f < 0.5 && e < 5;
          for (let m = 0; m < 16; m += 2) {
            if (open && m !== 6) continue; // leave slip roads and side streets open
            // Where two decks merge, a parapet would stand in the middle of a lane
            const g = free[free.length - 1], h = free[free.length - 2];
            if ((m < 6 && (g[0] || h[0])) || (m > 6 && m < 14 && (g[1] || h[1]))) continue;
            D.i.push(a + m, a + m + 1, q + m + 1, a + m, q + m + 1, q + m);
          }
        }
        if (e > SOLID && Math.floor(s / 24) !== Math.floor((s - L / n) / 24)) {
          const feet = (hw > 6 ? [-hw * 0.55, hw * 0.55] : hw > 3.4 ? [-hw * 0.5, hw * 0.5] : [0]).filter((c) => !this.under(r, x + nx * c, z + nz * c, e));
          for (const c of feet) pier(D, x + nx * c, z + nz * c, this.height(x + nx * c, z + nz * c) - 0.5, gc - 1.7, 0.62);
          // Cross beam that carries the deck on its columns
          if (feet.length) beam(D, x, z, nx, nz, hw + 0.5, 0.75, gc - 1.8, gc - 1.05);
        }
      }
      prevE = e;
    }
    // Lamp posts line up with the light pools painted by the road shader.
    if (r.paved && r.cls <= 3 && !r.roundabout) {
      const s0 = r.s[k], s1 = s0 + L;
      for (let v = Math.ceil(s0 / LAMP_STEP) * LAMP_STEP; v < s1; v += LAMP_STEP) {
        if (fadeAt(v) < 0.4) continue;
        const t = clamp((v - s0) / L, 0, 1), nx = m0x + (m1x - m0x) * t, nz = m0z + (m1z - m0z) * t;
        const side = Math.round(v / LAMP_STEP) % 2 === 0 ? 1 : -1, x = ax + (bx - ax) * t + nx * (hw + 0.55) * side, z = az + (bz - az) * t + nz * (hw + 0.55) * side, e = this.net.elev(r, k, t);
        lamps.push({ x, y: e > 0.15 ? this.height(ax + (bx - ax) * t, az + (bz - az) * t) + e : this.height(x, z), z, heading: Math.atan2(-nx * side, -nz * side) });
      }
    }
  }

  dispose() {
    for (const c of this.chunks.values()) c?.meshes.forEach((m) => m.dispose());
    this.chunks.clear();
  }
}

function pier(D: Buf, x: number, z: number, y0: number, y1: number, r: number) {
  const q = D.p.length / 3, N = 10;
  for (let j = 0; j <= N; j++) {
    const a = (j / N) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
    D.p.push(x + c * r, y0, z + s * r, x + c * r, y1, z + s * r);
    D.a.push(a * r + x, 0, y0 - y1, 0, a * r + x, y1 - y0, 0, 0);
    D.n.push(c, 0, s, c, 0, s);
    if (j) { const a0 = q + j * 2 - 2; D.i.push(a0, a0 + 2, a0 + 3, a0, a0 + 3, a0 + 1); }
  }
}

/** Horizontal beam across the road: half width along the road's normal, half thickness along the road. */
function beam(D: Buf, x: number, z: number, nx: number, nz: number, w: number, t: number, y0: number, y1: number) {
  const tx = -nz, tz = nx, at = (a: number, b: number, y: number, vx: number, vy: number, vz: number) => { D.p.push(x + nx * a + tx * b, y, z + nz * a + tz * b); D.n.push(vx, vy, vz); D.a.push(a, 4, -1, 0); };
  const face = (P: [number, number, number][], vx: number, vy: number, vz: number) => { const q = D.p.length / 3; for (const [a, b, y] of P) at(a, b, y, vx, vy, vz); D.i.push(q, q + 1, q + 2, q, q + 2, q + 3, q, q + 2, q + 1, q, q + 3, q + 2); };
  face([[-w, t, y0], [w, t, y0], [w, t, y1], [-w, t, y1]], tx, 0, tz);
  face([[-w, -t, y0], [w, -t, y0], [w, -t, y1], [-w, -t, y1]], -tx, 0, -tz);
  face([[w, -t, y0], [w, t, y0], [w, t, y1], [w, -t, y1]], nx, 0, nz);
  face([[-w, -t, y0], [-w, t, y0], [-w, t, y1], [-w, -t, y1]], -nx, 0, -nz);
  face([[-w, -t, y0], [w, -t, y0], [w, t, y0], [-w, t, y0]], 0, -1, 0);
}
