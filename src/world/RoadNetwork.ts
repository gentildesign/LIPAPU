import { clamp } from '@/core/math';

export interface Road {
  id: number;
  /** 0 motorway/trunk, 1 primary, 2 secondary, 3 tertiary, 4 unclassified, 5 residential, 6 service, 7 track */
  cls: number;
  link: boolean;
  paved: boolean;
  oneway: boolean;
  roundabout: boolean;
  bridge: boolean;
  tunnel: boolean;
  width: number;
  lanes: number;
  layer: number;
  name: string;
  /** x0,z0,x1,z1... */
  p: Float32Array;
  /** Graph node of each point. */
  n: Int32Array;
  /** Cumulative length. */
  s: Float32Array;
  length: number;
  /** Extra height of each point above the terrain (overpasses), or null at grade. */
  e: Float32Array | null;
  /** Final height profile, evenly spaced along the road. */
  h: Float32Array | null;
}

export interface RoadSpec {
  cls: number;
  width: number;
  lanes: number;
  paved: boolean;
  oneway: boolean;
  name: string;
  p: number[];
  link?: boolean;
  roundabout?: boolean;
  bridge?: boolean;
  tunnel?: boolean;
  layer?: number;
}

export interface Nearest {
  road: Road;
  seg: number;
  t: number;
  dist: number;
  /** Signed lateral offset, positive to the right of the digitised direction. */
  side: number;
  x: number;
  z: number;
  /** Heading of the digitised direction. */
  heading: number;
}

const CELL = 64;
const RAMP = 0.055;
const PROFILE = 2;

export class RoadNetwork {
  roads: Road[] = [];
  nx: number[] = [];
  nz: number[] = [];
  /** For each node: flattened [roadId, pointIndex] pairs. */
  at: number[][] = [];
  private grid = new Map<number, number[]>();
  signals = new Set<number>();

  static fromBinary(buf: ArrayBuffer, names: string[]): RoadNetwork {
    const dv = new DataView(buf);
    const n = dv.getUint32(0, true), nd = dv.getUint32(4, true) / 2;
    const h = new Uint8Array(buf, 12, n * 9);
    const first = new Int32Array(buf.slice(12 + n * 9, 12 + n * 9 + n * 8));
    const pl = new Uint8Array(buf, 12 + n * 17, nd * 4);
    const specs: RoadSpec[] = [];
    let q = 0;
    const s16 = (a: number, b: number) => ((a | (b << 8)) << 16) >> 16;
    for (let i = 0; i < n; i++) {
      const f = h[n + i], cnt = h[7 * n + i] | (h[8 * n + i] << 8);
      let x = first[i * 2], z = first[i * 2 + 1];
      const p = [x / 10, z / 10];
      for (let k = 1; k < cnt; k++, q++) {
        x += s16(pl[q], pl[nd + q]);
        z += s16(pl[2 * nd + q], pl[3 * nd + q]);
        p.push(x / 10, z / 10);
      }
      const w = h[2 * n + i] / 8, cls = h[i], one = !!(f & 4);
      let lanes = h[3 * n + i];
      if (!lanes) lanes = one ? Math.max(1, Math.floor((w - 0.8) / 3.2)) : cls <= 5 ? Math.max(2, 2 * Math.floor((w - 0.8) / 6.4)) : 1;
      if (!one && lanes % 2 && lanes > 1) lanes--;
      specs.push({ cls, link: !!(f & 1), paved: !!(f & 2), oneway: one, roundabout: !!(f & 8), bridge: !!(f & 16), tunnel: !!(f & 32), width: w, lanes, layer: h[4 * n + i] - 8, name: names[h[5 * n + i] | (h[6 * n + i] << 8)] ?? '', p });
    }
    return new RoadNetwork(specs);
  }

  constructor(specs: RoadSpec[]) {
    const ids = new Map<number, number>();
    for (const sp of specs) {
      const m = sp.p.length / 2;
      const r: Road = {
        id: this.roads.length, cls: sp.cls, link: !!sp.link, paved: sp.paved, oneway: sp.oneway, roundabout: !!sp.roundabout, bridge: !!sp.bridge, tunnel: !!sp.tunnel, width: sp.width,
        lanes: Math.max(1, sp.lanes), layer: sp.layer ?? 0, name: sp.name, p: new Float32Array(sp.p), n: new Int32Array(m), s: new Float32Array(m), length: 0, e: null, h: null,
      };
      for (let k = 0; k < m; k++) {
        const x = sp.p[k * 2], z = sp.p[k * 2 + 1];
        const key = Math.round(x * 10 + 400000) * 1048576 + Math.round(z * 10 + 400000);
        let id = ids.get(key);
        if (id === undefined) {
          id = this.nx.length;
          ids.set(key, id);
          this.nx.push(x);
          this.nz.push(z);
          this.at.push([]);
        }
        r.n[k] = id;
        this.at[id].push(r.id, k);
        if (k) r.s[k] = r.s[k - 1] + Math.hypot(x - sp.p[k * 2 - 2], z - sp.p[k * 2 - 1]);
      }
      r.length = r.s[m - 1];
      this.roads.push(r);
      for (let k = 0; k + 1 < m; k++) this.index(r, k);
    }
    this.elevate();
  }

  private key(i: number, j: number) {
    return (i + 4096) * 8192 + (j + 4096);
  }
  private index(r: Road, k: number) {
    const ax = r.p[k * 2], az = r.p[k * 2 + 1], bx = r.p[k * 2 + 2], bz = r.p[k * 2 + 3];
    const i0 = Math.floor(Math.min(ax, bx) / CELL), i1 = Math.floor(Math.max(ax, bx) / CELL), j0 = Math.floor(Math.min(az, bz) / CELL), j1 = Math.floor(Math.max(az, bz) / CELL);
    const L = Math.hypot(bx - ax, bz - az) || 1, nx = -(bz - az) / L, nz = (bx - ax) / L;
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const d = Math.abs(((i + 0.5) * CELL - ax) * nx + ((j + 0.5) * CELL - az) * nz);
      if (d > CELL * 0.75) continue;
      const q = this.key(i, j);
      let a = this.grid.get(q);
      if (!a) this.grid.set(q, (a = []));
      a.push(r.id, k);
    }
  }

  /** Number of road branches meeting at a node (2 = simple continuation). */
  degree(node: number): number {
    const a = this.at[node];
    let d = 0;
    for (let i = 0; i < a.length; i += 2) {
      const r = this.roads[a[i]];
      d += a[i + 1] > 0 && a[i + 1] < r.n.length - 1 ? 2 : 1;
    }
    return d;
  }

  /** Raises real overpasses (bridges that cross another street) and builds ramps on their approaches. */
  private elevate() {
    const height = new Map<number, number>();
    for (const r of this.roads) {
      if (!r.bridge) continue;
      let over = false;
      for (let k = 0; k + 1 < r.n.length && !over; k++) {
        const ax = r.p[k * 2], az = r.p[k * 2 + 1], bx = r.p[k * 2 + 2], bz = r.p[k * 2 + 3];
        this.forSegments((ax + bx) / 2, (az + bz) / 2, Math.hypot(bx - ax, bz - az) / 2 + 10, (o, j) => {
          if (over || o === r || (o.bridge && o.layer >= r.layer) || o.cls > 5) return;
          const cx = o.p[j * 2], cz = o.p[j * 2 + 1], dx = o.p[j * 2 + 2], dz = o.p[j * 2 + 3];
          const den = (bx - ax) * (dz - cz) - (bz - az) * (dx - cx);
          if (Math.abs(den) < 1e-6) return;
          const t = ((cx - ax) * (dz - cz) - (cz - az) * (dx - cx)) / den, u = ((cx - ax) * (bz - az) - (cz - az) * (bx - ax)) / den;
          if (t > 0.001 && t < 0.999 && u > 0.001 && u < 0.999) over = true;
        });
      }
      if (over) for (const n of r.n) height.set(n, Math.max(height.get(n) ?? 0, 6.2 * Math.max(1, r.layer)));
    }
    const queue = [...height.keys()];
    while (queue.length) {
      const n = queue.pop()!, h = height.get(n)!;
      const a = this.at[n];
      for (let i = 0; i < a.length; i += 2) {
        const r = this.roads[a[i]], k = a[i + 1];
        if (r.cls > 5) continue;
        for (const j of [k - 1, k + 1]) {
          if (j < 0 || j >= r.n.length) continue;
          const h2 = h - Math.abs(r.s[j] - r.s[k]) * RAMP;
          if (h2 > 0.05 && h2 > (height.get(r.n[j]) ?? 0) + 0.01) {
            height.set(r.n[j], h2);
            queue.push(r.n[j]);
          }
        }
      }
    }
    for (const n of height.keys()) {
      const a = this.at[n];
      for (let i = 0; i < a.length; i += 2) {
        const r = this.roads[a[i]];
        r.e ??= new Float32Array(r.n.length);
        r.e[a[i + 1]] = height.get(n)!;
      }
    }
    this.level();
  }

  /**
   * Where a slip road leaves or joins another deck, both must be at the same height until they have separated:
   * the lesser road follows the greater one, then eases back to its own grade.
   */
  private level() {
    const up = this.roads.filter((r) => r.e).sort((a, b) => a.cls + (a.link ? 0.5 : 0) - b.cls - (b.link ? 0.5 : 0) || b.width - a.width || a.id - b.id), rank = new Map(up.map((r, i) => [r.id, i]));
    for (const r of up) {
      const n = Math.max(1, Math.ceil(r.length / PROFILE)), h = new Float32Array(n + 1);
      let k = 0;
      for (let i = 0; i <= n; i++) {
        const s = (r.length * i) / n;
        while (k + 2 < r.s.length && r.s[k + 1] < s) k++;
        h[i] = this.grade(r, k, clamp((s - r.s[k]) / (r.s[k + 1] - r.s[k] || 1), 0, 1));
      }
      r.h = h;
    }
    const at = { x: 0, z: 0, heading: 0, e: 0 };
    for (const r of up) {
      const me = rank.get(r.id)!, kin = new Set<number>(), add = (node: number, deep: boolean) => {
        for (let i = 0, a = this.at[node]; i < a.length; i += 2) {
          const q = this.roads[a[i]];
          if (q !== r && q.h && rank.get(q.id)! < me) kin.add(q.id);
          if (deep && q !== r && q.length < 130) { add(q.n[0], false); add(q.n[q.n.length - 1], false); }
        }
      };
      for (const node of r.n) if (this.at[node].length > 2) add(node, true);
      if (!kin.size) continue;
      const h = r.h!, n = h.length - 1, step = r.length / n, tied = new Float32Array(n + 1).fill(-1);
      let any = false;
      for (let i = 0; i <= n; i++) {
        this.sample(r, step * i, at);
        let bd = 0;
        for (const id of kin) {
          const q = this.roads[id], o = this.project(q, at.x, at.z), gap = o.dist - (r.width + q.width) / 2 - 1;
          if (gap > bd || Math.abs(Math.sin(o.heading - at.heading)) > 0.6 || Math.abs(o.e - h[i]) > 4) continue;
          bd = gap;
          tied[i] = o.e;
          any = true;
        }
      }
      if (!any) continue;
      const lo = new Float32Array(n + 1).fill(-1e9), hi = new Float32Array(n + 1).fill(1e9), d = step * 0.08;
      for (let i = 0; i <= n; i++) { if (i) { lo[i] = lo[i - 1] - d; hi[i] = hi[i - 1] + d; } if (tied[i] >= 0) lo[i] = hi[i] = tied[i]; }
      for (let i = n - 1; i >= 0; i--) if (tied[i] < 0) { lo[i] = Math.max(lo[i], lo[i + 1] - d); hi[i] = Math.min(hi[i], hi[i + 1] + d); } 
      for (let i = 0; i <= n; i++) h[i] = Math.max(0, lo[i] > hi[i] ? (lo[i] + hi[i]) / 2 : clamp(h[i], lo[i], hi[i]));
    }
  }

  /** Closest point of a road: distance, heading and height there. */
  private project(q: Road, x: number, z: number) {
    let dist = 1e9, heading = 0, e = 0;
    for (let k = 0; k + 1 < q.n.length; k++) {
      const ax = q.p[k * 2], az = q.p[k * 2 + 1], dx = q.p[k * 2 + 2] - ax, dz = q.p[k * 2 + 3] - az, t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1), 0, 1), d = Math.hypot(x - ax - dx * t, z - az - dz * t);
      if (d < dist) { dist = d; heading = Math.atan2(dx, dz); e = this.elev(q, k, t); }
    }
    return { dist, heading, e };
  }

  /** Height of a road above the terrain at a point of a segment. */
  elev(r: Road, k: number, t: number): number {
    if (!r.h) return 0;
    const n = r.h.length - 1, u = clamp(((r.s[k] + (r.s[k + 1] - r.s[k]) * t) / (r.length || 1)) * n, 0, n), i = Math.min(n - 1, Math.floor(u));
    return r.h[i] + (r.h[i + 1] - r.h[i]) * (u - i);
  }

  /** The grade set by the ends of a segment, following the ramp slope rather than a straight chord. */
  private grade(r: Road, k: number, t: number): number {
    if (!r.e) return 0;
    const L = r.s[k + 1] - r.s[k], a = r.e[k], b = r.e[k + 1];
    if (Math.abs(a - b) / Math.max(L, 0.1) > RAMP * 0.98 || (a > 5 && b > 5)) return a + (b - a) * t;
    return Math.max(a - t * L * RAMP, b - (1 - t) * L * RAMP, 0);
  }

  forSegments(x: number, z: number, rad: number, fn: (r: Road, seg: number) => void) {
    const i0 = Math.floor((x - rad) / CELL), i1 = Math.floor((x + rad) / CELL), j0 = Math.floor((z - rad) / CELL), j1 = Math.floor((z + rad) / CELL);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const a = this.grid.get(this.key(i, j));
      if (a) for (let q = 0; q < a.length; q += 2) fn(this.roads[a[q]], a[q + 1]);
    }
  }

  nearest(x: number, z: number, rad: number, filter?: (r: Road) => boolean): Nearest | null {
    let best: Nearest | null = null, bd = rad;
    this.forSegments(x, z, rad, (r, k) => {
      if (filter && !filter(r)) return;
      const ax = r.p[k * 2], az = r.p[k * 2 + 1], dx = r.p[k * 2 + 2] - ax, dz = r.p[k * 2 + 3] - az;
      const L2 = dx * dx + dz * dz || 1e-9;
      const t = clamp(((x - ax) * dx + (z - az) * dz) / L2, 0, 1);
      const px = ax + dx * t, pz = az + dz * t, d = Math.hypot(x - px, z - pz);
      if (d < bd) {
        bd = d;
        const L = Math.sqrt(L2);
        best = { road: r, seg: k, t, dist: d, side: ((x - ax) * dz - (z - az) * dx) / L, x: px, z: pz, heading: Math.atan2(dx, dz) };
      }
    });
    return best;
  }

  /** Point at distance s along a road. */
  sample(r: Road, s: number, out: { x: number; z: number; heading: number; e: number }) {
    let a = 0, b = r.s.length - 1;
    s = clamp(s, 0, r.length);
    while (b - a > 1) { const m = (a + b) >> 1; if (r.s[m] <= s) a = m; else b = m; }
    const L = r.s[a + 1] - r.s[a] || 1e-6, t = (s - r.s[a]) / L;
    const ax = r.p[a * 2], az = r.p[a * 2 + 1], dx = r.p[a * 2 + 2] - ax, dz = r.p[a * 2 + 3] - az;
    out.x = ax + dx * t;
    out.z = az + dz * t;
    out.heading = Math.atan2(dx, dz);
    out.e = this.elev(r, a, t);
    return out;
  }

  /** Shortest drivable path between two nodes (A*), preferring big paved streets. Returns node ids. */
  route(from: number, to: number, maxClass = 5): number[] | null {
    const g = new Map<number, number>([[from, 0]]), prev = new Map<number, number>(), done = new Set<number>();
    const heap: [number, number][] = [[0, from]];
    const tx = this.nx[to], tz = this.nz[to];
    const push = (f: number, n: number) => { heap.push([f, n]); let i = heap.length - 1; while (i) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
    const pop = () => { const top = heap[0], l = heap.pop()!; if (heap.length) { heap[0] = l; let i = 0; for (;;) { let m = i; const a = 2 * i + 1, b = a + 1; if (a < heap.length && heap[a][0] < heap[m][0]) m = a; if (b < heap.length && heap[b][0] < heap[m][0]) m = b; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return top; };
    const COST = [1, 1, 1.05, 1.2, 1.7, 2.1, 3.5, 6];
    while (heap.length) {
      const n = pop()[1];
      if (done.has(n)) continue;
      done.add(n);
      if (n === to) {
        const out = [to];
        let c = to;
        while (c !== from) { c = prev.get(c)!; out.push(c); }
        return out.reverse();
      }
      if (done.size > 220000) return null;
      const a = this.at[n], gn = g.get(n)!;
      for (let i = 0; i < a.length; i += 2) {
        const r = this.roads[a[i]], k = a[i + 1];
        if (r.cls > maxClass || r.tunnel) continue;
        for (const j of r.oneway ? [k + 1] : [k - 1, k + 1]) {
          if (j < 0 || j >= r.n.length) continue;
          const m = r.n[j];
          if (done.has(m)) continue;
          const c = gn + Math.abs(r.s[j] - r.s[k]) * COST[r.cls] * (r.paved ? 1 : 1.6);
          if (c < (g.get(m) ?? Infinity)) { g.set(m, c); prev.set(m, n); push(c + Math.hypot(this.nx[m] - tx, this.nz[m] - tz), m); }
        }
      }
    }
    return null;
  }

  /** Shortest ways from several starting nodes at once, each with its own head start. Meant for small networks. */
  tree(from: [number, number][], maxClass = 5): (to: number) => number[] | null {
    const g = new Map<number, number>(), prev = new Map<number, number>(), open = new Set<number>(), COST = [1, 1, 1.05, 1.2, 1.7, 2.1, 3.5, 6];
    for (const [n, c] of from) if (c < (g.get(n) ?? Infinity)) { g.set(n, c); open.add(n); }
    while (open.size) {
      let n = -1, b = Infinity;
      for (const k of open) if (g.get(k)! < b) { b = g.get(k)!; n = k; }
      open.delete(n);
      for (let i = 0, a = this.at[n]; i < a.length; i += 2) {
        const r = this.roads[a[i]], k = a[i + 1];
        if (r.cls > maxClass) continue;
        for (const j of [k - 1, k + 1]) {
          if (j < 0 || j >= r.n.length) continue;
          const m = r.n[j], c = b + Math.abs(r.s[j] - r.s[k]) * COST[r.cls];
          if (c < (g.get(m) ?? Infinity) - 1e-6) { g.set(m, c); prev.set(m, n); open.add(m); }
        }
      }
    }
    return (to) => { if (!g.has(to)) return null; const o = [to]; for (let c = prev.get(to); c !== undefined; c = prev.get(c)) o.push(c); return o.reverse(); };
  }

  nearestNode(x: number, z: number, maxClass: number, rad = 600): number {
    const q = this.nearest(x, z, rad, (r) => r.cls <= maxClass && !r.tunnel);
    if (!q) return -1;
    return q.road.n[q.t > 0.5 ? q.seg + 1 : q.seg];
  }
}
