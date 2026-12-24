import type { Scene } from '@babylonjs/core/scene';
import { Baked, Crowd, trafficMaterial, type Style } from '@/engine/Baked';
import type { Materials } from '@/engine/Materials';
import { wrapPi } from '@/core/math';
import type { RoadNetwork } from '@/world/RoadNetwork';

export type SignalColor = 'green' | 'amber' | 'red';
interface Junction {
  id: number;
  x: number;
  z: number;
  /** Heading of the main axis. */
  axis: number;
  offset: number;
  nodes: Set<number>;
  /** Approaches: where vehicles stop, their travel heading and the pole position. */
  arms: { x: number; z: number; h: number; px: number; pz: number; group: 0 | 1 }[];
}
const GREEN = 15, AMBER = 3, ALLRED = 2, HALF = GREEN + AMBER + ALLRED;

/** Two-phase traffic lights at mapped signals and at crossings of main streets. */
export class Signals {
  readonly junctions: Junction[] = [];
  private byNode = new Map<number, Junction>();
  private poles: Crowd;
  time = 0;

  constructor(scene: Scene, mats: Materials, private net: RoadNetwork, mapped: [number, number][], private height: (x: number, z: number) => number) {
    const spots: { n: number; x: number; z: number }[] = [];
    const add = (n: number) => { const x = net.nx[n], z = net.nz[n]; if (!spots.some((s) => Math.hypot(s.x - x, s.z - z) < 70)) spots.push({ n, x, z }); };
    for (const [x, z] of mapped) { const n = net.nearestNode(x, z, 3, 60); if (n >= 0) add(n); }
    // Crossings of two main streets without a roundabout
    for (let n = 0; n < net.nx.length; n++) {
      const a = net.at[n];
      if (a.length < 4) continue;
      let main = 0, names = new Set<string>(), bad = false;
      for (let i = 0; i < a.length; i += 2) { const r = net.roads[a[i]]; if (r.roundabout || r.tunnel || (r.e && r.e[a[i + 1]] > 0.3) || r.cls === 0) bad = true; if (r.cls <= 2 && !r.link) { main += a[i + 1] > 0 && a[i + 1] < r.n.length - 1 ? 2 : 1; names.add(r.name || String(r.id)); } }
      if (!bad && main >= 4 && names.size >= 2) add(n);
    }
    spots.forEach((s, id) => {
      const j: Junction = { id, x: s.x, z: s.z, axis: 0, offset: (id * 7.3) % (HALF * 2), nodes: new Set([s.n]), arms: [] };
      let bestW = 0;
      const seen = new Set<string>();
      net.forSegments(s.x, s.z, 34, (r, k) => {
        if (r.tunnel || r.cls > 4) return;
        for (const q of [k, k + 1]) if (Math.hypot(r.p[q * 2] - s.x, r.p[q * 2 + 1] - s.z) < 26 && net.degree(r.n[q]) > 2) j.nodes.add(r.n[q]);
        const w = r.width * (r.cls <= 2 ? 1 : 0.4);
        if (w > bestW) { bestW = w; j.axis = Math.atan2(r.p[k * 2 + 2] - r.p[k * 2], r.p[k * 2 + 3] - r.p[k * 2 + 1]); }
      });
      // One pole per approach, on the near right-hand corner
      net.forSegments(s.x, s.z, 40, (r, k) => {
        if (r.tunnel || r.cls > 4) return;
        for (const d of r.oneway ? [1] : [1, -1]) {
          const a = d > 0 ? k : k + 1, b = d > 0 ? k + 1 : k, ax = r.p[a * 2], az = r.p[a * 2 + 1], bx = r.p[b * 2], bz = r.p[b * 2 + 1];
          if (Math.hypot(bx - s.x, bz - s.z) > 26 || Math.hypot(ax - s.x, az - s.z) < Math.hypot(bx - s.x, bz - s.z)) continue;
          const h = Math.atan2(bx - ax, bz - az), key = String(Math.round(((h + 7) * 180) / Math.PI / 50));
          if (seen.has(key)) continue;
          seen.add(key);
          const L = Math.hypot(bx - ax, bz - az), back = Math.min(L * 0.9, 13), hw = r.width / 2, x = bx - Math.sin(h) * back, z = bz - Math.cos(h) * back;
          j.arms.push({ x, z, h, px: x + Math.cos(h) * (hw + 0.9), pz: z - Math.sin(h) * (hw + 0.9), group: this.groupOf(j, h) });
        }
      });
      if (j.arms.length < 3) return;
      this.junctions.push(j);
      for (const n of j.nodes) this.byNode.set(n, j);
    });
    const b = new Baked(), D: Style = { c: '#23272a', r: 0.7 }, P: Style = { c: '#5b6165', r: 0.5, m: 0.6 };
    b.to(P).cyl(0, 0, 0, 0.075, 3.6, 10);
    b.to(P).tube([[0, 3.4, 0], [0, 5.4, 0], [-0.5, 5.75, 0], [-3.4, 5.8, 0]], 0.06, 8);
    for (const [x, y] of [[0, 2.55], [-3.3, 4.75]]) {
      b.to(D).box(x, y, 0, 0.34, 0.98, 0.24);
      for (const [k, id, c] of [[2, 2, '#3a0d0a'], [1, 3, '#3d2706'], [0, 4, '#06351c']] as const) { b.to({ c, r: 0.3, id: id === 2 ? 7 : id === 3 ? 8 : 9 }).drum([x, y + 0.18 + k * 0.31, -0.12], [x, y + 0.18 + k * 0.31, -0.135], [[0, 0.105], [1, 0.105], [1, 0]], 16); b.to(D).box(x, y + 0.29 + k * 0.31, -0.2, 0.25, 0.02, 0.17); }
    }
    this.poles = new Crowd(b.mesh('signalPole', scene, trafficMaterial(mats)), 48);
  }

  private groupOf(j: Junction, h: number): 0 | 1 {
    return Math.abs(Math.cos(wrapPi(h - j.axis))) > 0.7071 ? 0 : 1;
  }
  junctionAt(node: number) {
    return this.byNode.get(node) ?? null;
  }
  color(j: Junction, heading: number): SignalColor {
    const g = this.groupOf(j, heading), t = (this.time + j.offset + g * HALF) % (HALF * 2);
    return t < GREEN ? 'green' : t < GREEN + AMBER ? 'amber' : 'red';
  }
  /** Signal facing a driver: nearest approach ahead within `range`. */
  ahead(x: number, z: number, h: number, range: number): { color: SignalColor; dist: number; id: number } | null {
    let best: { color: SignalColor; dist: number; id: number } | null = null;
    for (const j of this.junctions) {
      if (Math.abs(j.x - x) > range + 40 || Math.abs(j.z - z) > range + 40) continue;
      for (const a of j.arms) {
        if (Math.cos(wrapPi(a.h - h)) < 0.8) continue;
        const f = (a.x - x) * Math.sin(h) + (a.z - z) * Math.cos(h), l = Math.abs((a.x - x) * Math.cos(h) - (a.z - z) * Math.sin(h));
        if (f > -6 && f < range && l < 9 && (!best || f < best.dist)) best = { color: this.color(j, a.h), dist: f, id: j.id };
      }
    }
    return best;
  }

  update(dt: number, x: number, z: number) {
    this.time += dt;
    const P = this.poles;
    P.begin();
    for (const j of this.junctions) {
      if (Math.abs(j.x - x) > 420 || Math.abs(j.z - z) > 420) continue;
      for (const a of j.arms) {
        const c = this.color(j, a.h), q = P.add(a.px, this.height(a.px, a.pz) + 0.1, a.pz, a.h);
        if (q < 0) break;
        P.a.set([0.3, 0.3, 0.3, 0], q * 4);
        P.b.set([0.3, 0.3, 0.3, 0], q * 4);
        P.c.set([c === 'red' ? 1 : 0, c === 'amber' ? 1 : 0, c === 'green' ? 1 : 0, 0], q * 4);
      }
    }
    P.end();
  }
  dispose() {
    this.poles.mesh.dispose();
  }
}
