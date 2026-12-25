import type { Scene } from '@babylonjs/core/scene';
import { Crowd, trafficMaterial } from '@/engine/Baked';
import type { Materials } from '@/engine/Materials';
import { hash1, hash2 } from '@/core/math';
import { atmo } from '@/weather/atmosphere';
import type { Road } from '@/world/RoadNetwork';
import type { Scenes, World } from '@/world/World';
import { ACTORS, buildActor, buildDot, buildLite, type ActorKind } from './actors';
import { lookOf, type Look, type PeopleRenderer } from './People';
import { coats, kindFor, laneOffset } from './Traffic';

/**
 * The bustle of a whole city seen from an aircraft. Vehicles slide along the lanes of the avenues on fixed timetables
 * (no decisions, so thousands cost little), with free-flowing roads and crawling jams; people line the pavements, wait
 * at the bus stops and fill the squares. The careful traffic of Traffic.ts takes over right around a low viewer.
 */
interface Lane {
  r: Road;
  d: 1 | -1;
  off: number;
  /** Cruising speed; 0 for a row of parked cars. */
  v: number;
  /** Depth and length of the stop-and-go wave of a jam, metres. */
  wave: number;
  L: number;
  n: number;
  at: Float32Array;
  side: Float32Array;
  kind: Uint8Array;
  paint: Float32Array;
}
interface Parked { x: number; y: number; z: number; h: number; kind: number; paint: Float32Array }
interface Walk { r: Road; side: 1 | -1; n: number; at: Float32Array; off: Float32Array; v: Float32Array; look: Look[] }
interface Group { x: number; z: number; r: number; p: { x: number; y: number; z: number; h: number; pace: number; look: Look }[] }

const KINDS = Object.keys(ACTORS) as ActorKind[], DIM = KINDS.map((k) => ACTORS[k]), FULL = 95, LITE = 820, FOLK = 340;
/** Vehicles per kilometre of lane, free and jammed, and free speed, by road class; Kinshasa. */
const RATE: [number, number, number][] = [[30, 105, 13], [32, 110, 10], [26, 95, 8.5], [17, 70, 7.5], [7, 7, 6], [0, 0, 5]];
const VEST: Look = { dress: false, skin: 0.3, top: [0.35, 0.75, 0.06], bottom: [0.03, 0.05, 0.16], print: 0, size: 1 };

export class Flow {
  private lite: Crowd[] = [];
  private full: (Crowd | null)[];
  private dots: Crowd;
  private lanes: Lane[] = [];
  private walks: Walk[] = [];
  private laneOf = new Map<string, Lane | null>();
  private walkOf = new Map<string, Walk>();
  private cars: Parked[] = [];
  private groups: Group[] = [];
  private t = 0;
  private dotT = 0;
  private cx = 1e9;
  private cz = 1e9;
  private o = { x: 0, z: 0, heading: 0, e: 0 };
  private mat;
  private sceneReady = false;
  private kin: boolean;

  /** `max`: vehicles drawn at once; `reach`: how far; `folk`: people drawn at once. */
  constructor(private scene: Scene, mats: Materials, private world: World, private max: number, private reach: number, private folk: number, private hand = 1) {
    this.mat = trafficMaterial(mats);
    this.kin = world.id === 'kinshasa' || world.id === 'mbujimayi' || world.id === 'matadi';
    this.lite = KINDS.map((k) => new Crowd(buildLite(k).mesh('flow_' + k, scene, this.mat), Math.ceil(max * (k === 'moto' || k === 'minibus' || k === 'taxi' ? 0.5 : 0.3)), false));
    this.full = KINDS.map(() => null);
    this.dots = new Crowd(buildDot().mesh('flow_dot', scene, this.mat), max, false);
  }

  private paintOf(kind: ActorKind, seed: number): Float32Array {
    let k = 0;
    const [a, b] = coats(kind, this.kin, () => hash1(seed * 7919 + ++k * 31.7));
    return new Float32Array([a.r, a.g, a.b, b.r, b.g, b.b]);
  }

  private lane(r: Road, d: 1 | -1, i: number, parked: boolean): Lane | null {
    const key = `${r.id}_${d}_${i}_${parked ? 1 : 0}`, hit = this.laneOf.get(key);
    if (hit !== undefined) return hit;
    const seed = hash2(r.id, d * 7 + i, 91), [free, tight, v0] = RATE[Math.min(5, r.cls)], busy = this.kin ? 1 : 0.55;
    // A whole avenue jams in one direction at a time
    const jam = !parked && this.kin && r.cls <= 3 && hash1(hash2(r.name ? r.name.length * 131 + r.name.charCodeAt(0) * 7 + r.name.charCodeAt(r.name.length - 1) : r.id, d, 5) * 1e4) < (r.cls <= 2 ? 0.42 : 0.3);
    const gap = parked ? 1.1 + 9 * hash1(seed * 77) : 1000 / ((jam ? tight : free) * busy), at: number[] = [], kinds: number[] = [], side: number[] = [];
    const lanes = r.oneway ? r.lanes : Math.max(1, Math.floor(r.lanes / 2)), outer = i === lanes - 1;
    if (!parked && r.cls > 4) { this.laneOf.set(key, null); return null; }
    for (let s = hash1(seed * 9e4) * gap, n = 0; s < r.length - 2 && n < 400; n++) {
      const u = hash1(seed * 5e4 + n * 3.7);
      let k = parked ? (u < 0.5 ? 'suv' : u < 0.85 ? 'sedan' : 'taxi') as ActorKind : kindFor(r.cls <= 3, r.width >= 5.2, this.kin, u);
      if (!outer && (k === 'tuk' || k === 'truck' || k === 'tanker' || k === 'dumper')) k = 'suv';
      const D = ACTORS[k], len = D.len;
      at.push(s + len / 2);
      kinds.push(KINDS.indexOf(k));
      side.push(parked ? (hash1(seed * 3e4 + n) - 0.5) * 0.3 : k === 'moto' ? (hash1(seed * 3e4 + n) < 0.5 ? 1 : -1) * (0.7 + hash1(seed * 2e4 + n) * 0.6) : (hash1(seed * 3e4 + n) - 0.5) * 0.5);
      s += len + (jam ? 1.3 + hash1(seed * 1e4 + n * 1.3) * 2.6 : Math.max(2, (gap - 4) * (0.35 + hash1(seed * 1e4 + n * 1.3) * 1.3)));
      if (parked && hash1(seed * 6e4 + n) < 0.3) s += 12;
    }
    if (!at.length) { this.laneOf.set(key, null); return null; }
    const n = at.length, paint = new Float32Array(n * 6);
    for (let q = 0; q < n; q++) paint.set(this.paintOf(KINDS[kinds[q]], seed + q * 0.0137), q * 6);
    const L: Lane = { r, d, off: parked ? this.hand * (r.width / 2 + 0.95) : laneOffset(r, i, this.hand), v: parked ? 0 : jam ? 0.9 + hash1(seed * 8e4) * 1.1 : v0 * (0.75 + hash1(seed * 8e4) * 0.35), wave: jam ? 3.2 : 0, L: r.length, n, at: Float32Array.from(at), side: Float32Array.from(side), kind: Uint8Array.from(kinds), paint };
    this.laneOf.set(key, L);
    return L;
  }

  private walk(r: Road, side: 1 | -1): Walk {
    const key = r.id + '_' + side, hit = this.walkOf.get(key);
    if (hit) return hit;
    const seed = hash2(r.id, side, 17), n = Math.min(260, Math.floor((r.length / (r.cls <= 2 ? 3.4 : r.cls === 3 ? 4.6 : 13)) * (this.kin ? 1 : 0.45))), w: Walk = { r, side, n, at: new Float32Array(n), off: new Float32Array(n), v: new Float32Array(n), look: [] };
    for (let i = 0; i < n; i++) {
      const a = hash1(seed * 1e4 + i * 1.7), b = hash1(seed * 2e4 + i * 2.3), c = hash1(seed * 3e4 + i * 3.1);
      // Little knots of people rather than an even spread
      w.at[i] = ((i - (i % 4) + a * 2.2) / n) * r.length + b * 1.6;
      w.off[i] = r.width / 2 + 1 + c * (r.cls <= 3 ? 3.2 : 1.2);
      w.v[i] = i % 4 === 1 && a < 0.5 ? 0 : (b < 0.5 ? -1 : 1) * (0.85 + c * 0.6);
      w.look.push(lookOf(Math.floor(a * 1e6) + i));
    }
    this.walkOf.set(key, w);
    return w;
  }

  /** Bus stops, squares and car parks: worked out once, when first needed. */
  private setScenes(S: Scenes) {
    const w = this.world, H = (x: number, z: number) => w.height(x, z);
    const park = (kind: ActorKind, x: number, z: number, h: number, seed: number) => { this.cars.push({ x, y: H(x, z) + 0.06, z, h, kind: KINDS.indexOf(kind), paint: this.paintOf(kind, seed) }); };
    const gather = (x: number, z: number, r: number, n: number, seed: number) => {
      const g: Group = { x, z, r, p: [] };
      for (let i = 0; i < n; i++) { const a = hash1(seed * 1e4 + i * 1.3) * 6.283, d = Math.sqrt(hash1(seed * 2e4 + i * 2.1)) * r, px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d, u = hash1(seed * 3e4 + i); g.p.push({ x: px, y: H(px, pz) + 0.05, z: pz, h: hash1(seed * 4e4 + i) * 6.283, pace: u < 0.38 ? 1 + u * 6 : 0, look: lookOf(Math.floor(u * 1e6) + i * 7) }); }
      this.groups.push(g);
    };
    S.cars.forEach(([k, x, z, h], i) => park(k, x, z, h, hash2(i, 3, 5)));
    S.crowds.forEach(([x, z, r, n], i) => gather(x, z, r, n, hash2(i, 9, 2)));
    S.stops.forEach(([x, z], i) => {
      const q = w.roads!.nearest(x, z, 70, (r) => r.cls <= 3 && !r.tunnel && !r.e), seed = hash2(i, 4, 8);
      if (!q) { gather(x, z, 7, 10, seed); return; }
      const r = q.road, s0 = r.s[q.seg] + (r.s[q.seg + 1] - r.s[q.seg]) * q.t, o = this.o;
      for (const side of [-1, 1]) {
        const main = side < 0 ? 1 : 0.6, n = Math.round((this.kin ? 5 : 2) * main);
        for (let k = 0; k < n; k++) {
          const s = s0 + (k - n / 2) * 6.4 + hash1(seed * 50 + k) * 1.4;
          if (s < 4 || s > r.length - 4) continue;
          w.roads!.sample(r, s, o);
          const off = side * (r.width / 2 + 1.25 + hash1(seed * 60 + k) * 0.5), u = hash1(seed * 70 + k + side);
          park(this.kin ? (u < 0.7 ? 'minibus' : u < 0.88 ? 'taxi' : 'bus') : 'minibus', o.x + Math.cos(o.heading) * off, o.z - Math.sin(o.heading) * off, o.heading + (side < 0 ? Math.PI : 0) + (hash1(seed * 80 + k) - 0.5) * 0.24, seed + k * 0.01 + side);
        }
        w.roads!.sample(r, Math.min(r.length, Math.max(0, s0)), o);
        const c = Math.cos(o.heading), sn = Math.sin(o.heading), off = side * (r.width / 2 + 5.2);
        gather(o.x + c * off, o.z - sn * off, 6.5, Math.round((this.kin ? 24 : 9) * main), seed + side);
        // Motorcycle taxis waiting side by side
        if (this.kin) for (let k = 0; k < 5; k++) { const u = 14 + k * 0.95, m = off * 0.96; park('moto', o.x + c * m + sn * u, o.z - sn * m + c * u, o.heading + (side * Math.PI) / 2 + 0.2, seed + k * 0.03 + 9); }
      }
    });
    // Traffic agents in high-visibility vests at the lights
    if (this.kin) w.signals.forEach(([x, z], i) => this.groups.push({ x, z, r: 4, p: [-1, 1].map((s) => ({ x: x + s * (3 + (i % 3)), y: H(x, z) + 0.05, z: z + s * 2.4, h: i + s, pace: 0, look: VEST })) }));
  }

  private gather(x: number, z: number) {
    const net = this.world.roads!, seen = new Set<number>(), list: [number, Road][] = [], R = this.reach;
    net.forSegments(x, z, R, (r) => {
      if (seen.has(r.id) || r.tunnel || r.cls > 5 || r.length < 12) return;
      seen.add(r.id);
      // Distance to the nearest of a few points along the road
      let d = 1e9;
      for (let i = 0; i <= 4; i++) { const k = Math.round((i / 4) * (r.p.length / 2 - 1)); d = Math.min(d, Math.hypot(r.p[k * 2] - x, r.p[k * 2 + 1] - z)); }
      if (d < R * (r.cls <= 2 ? 1 : r.cls === 3 ? 0.75 : 0.3)) list.push([d, r]);
    });
    list.sort((a, b) => a[0] - b[0]);
    this.lanes.length = this.walks.length = 0;
    let n = 0, p = 0;
    for (const [d, r] of list) {
      if (n < this.max && r.cls <= 4) for (const dir of r.oneway ? [1] : [1, -1]) for (let i = 0; i < (r.oneway ? r.lanes : Math.max(1, Math.floor(r.lanes / 2))); i++) { const l = this.lane(r, dir as 1 | -1, i, false); if (l) { this.lanes.push(l); n += l.n; } }
      if (n < this.max && d < 700 && r.cls >= 4 && !r.e && r.paved && r.width >= 5 && hash1(r.id * 1.7) < 0.5) for (const dir of [1, -1]) { const l = this.lane(r, dir as 1 | -1, 0, true); if (l) { this.lanes.push(l); n += l.n; } }
      if (d < FOLK + 60 && !r.e && r.cls > 0 && p < this.folk * 2) for (const s of [1, -1]) { const w = this.walk(r, s as 1 | -1); this.walks.push(w); p += w.n; }
    }
    if (this.laneOf.size > 6000) this.laneOf.clear();
    if (this.walkOf.size > 1500) this.walkOf.clear();
  }

  private put(kind: number, x: number, y: number, z: number, h: number, pitch: number, paint: Float32Array, o: number, d2: number, v: number, lamp: number, spin: number) {
    const D = DIM[kind];
    let c: Crowd, q: number;
    if (d2 < FULL * FULL) {
      c = this.full[kind] ??= new Crowd(buildActor(KINDS[kind]).mesh('flowN_' + KINDS[kind], this.scene, this.mat), 90);
      q = c.add(x, y, z, h, pitch);
      if (q < 0) { c = this.lite[kind]; q = c.add(x, y, z, h, pitch); }
    } else if (d2 < LITE * LITE) { c = this.lite[kind]; q = c.add(x, y, z, h, pitch); } else {
      if (!this.dotting) return;
      c = this.dots;
      q = c.add(x, y, z, h, pitch);
      if (q >= 0) { const m = c.matrix, k = q * 16; for (let i = 0; i < 3; i++) { m[k + i] *= D.wid; m[k + 4 + i] *= D.hgt; m[k + 8 + i] *= D.len; } }
    }
    if (q < 0) return;
    q *= 4;
    c.a[q] = paint[o]; c.a[q + 1] = paint[o + 1]; c.a[q + 2] = paint[o + 2]; c.a[q + 3] = 0;
    c.b[q] = paint[o + 3]; c.b[q + 1] = paint[o + 4]; c.b[q + 2] = paint[o + 5]; c.b[q + 3] = spin;
    c.c[q] = v < 0.5 && v >= 0 ? 0.6 * (v > 0 ? 1 : 0) : 0; c.c[q + 1] = c.c[q + 2] = 0; c.c[q + 3] = lamp;
  }
  private dotting = false;

  /**
   * `x`, `y`, `z`: viewer; `agl`: height above the ground; `hole`: circle left to the careful traffic, radius 0 for none.
   */
  update(dt: number, x: number, z: number, agl: number, hole: { x: number; z: number; r: number }, people: PeopleRenderer | null, walkersNear: number) {
    this.t += dt;
    const w = this.world, S = w.scenes;
    if (!this.sceneReady && S) { this.sceneReady = true; this.setScenes(S); }
    if (Math.hypot(x - this.cx, z - this.cz) > 160) { this.cx = x; this.cz = z; this.gather(x, z); this.dotT = 0; }
    this.dotT -= dt;
    this.dotting = this.dotT <= 0;
    if (this.dotting) this.dotT = 0.09;
    for (const c of this.lite) c.begin();
    for (const c of this.full) c?.begin();
    if (this.dotting) this.dots.begin();
    const o = this.o, net = w.roads!, night = atmo.night, lamp = night > 0.3 || atmo.weather === 'fog' || atmo.rain > 0.3 ? 1 : 0, thin = night > 0.6 ? 0.55 : 1, hr2 = hole.r * hole.r, a2 = agl * agl, R2 = this.reach * this.reach;
    for (const l of this.lanes) {
      const { r, L, n } = l;
      for (let i = 0; i < n; i++) {
        if (thin < 1 && ((i * 7) % 20) / 20 >= thin) continue;
        let s = l.at[i], v = l.v;
        if (v) {
          s = (s + l.v * this.t) % L;
          if (l.wave) { const ph = s * 0.085 - this.t * 0.35; s += Math.sin(ph) * l.wave; v = Math.max(0, l.v * (1 + Math.cos(ph) * 1.1)); }
          if (s < 0 || s > L) continue;
        }
        net.sample(r, l.d > 0 ? s : L - s, o);
        const h = o.heading + (l.d < 0 ? Math.PI : 0), off = l.off + l.side[i], px = o.x + Math.cos(h) * off, pz = o.z - Math.sin(h) * off, dx = px - x, dz = pz - z, d2 = dx * dx + dz * dz;
        if (d2 > R2 || (v && hr2 && (px - hole.x) ** 2 + (pz - hole.z) ** 2 < hr2) || (!this.dotting && d2 + a2 > LITE * LITE)) continue;
        this.put(l.kind[i], px, w.height(px, pz) + o.e + 0.03, pz, h, 0, l.paint, i * 6, d2 + a2, l.v ? Math.max(0.01, v) : -1, l.v ? lamp : 0, this.t * l.v * 3);
      }
    }
    for (const c of this.cars) { const dx = c.x - x, dz = c.z - z, d2 = dx * dx + dz * dz; if (d2 < 1.6e6) this.put(c.kind, c.x, c.y, c.z, c.h, 0, c.paint, 0, d2 + a2, -1, 0, 0); }
    for (const c of this.lite) c.end();
    for (const c of this.full) c?.end();
    if (this.dotting) this.dots.end();

    if (!people || agl > FOLK || atmo.rain > 0.8) return;
    let left = this.folk;
    const F2 = (FOLK * FOLK), out2 = walkersNear * walkersNear;
    for (const g of this.groups) {
      if (left <= 0) break;
      const dx = g.x - x, dz = g.z - z;
      if (dx * dx + dz * dz > (FOLK * 1.6 + g.r) ** 2) continue;
      for (const p of g.p) {
        if (left-- <= 0) break;
        if (!p.pace) { people.add(p.look, p.x, p.y, p.z, p.h + Math.sin(this.t * 0.21 + p.x) * 0.5, 0, 0); continue; }
        const f = this.t * 0.16 + p.pace * 5, sw = Math.sin(f), dir = Math.cos(f) >= 0 ? 0 : Math.PI;
        people.add(p.look, p.x + Math.sin(p.h) * sw * 5, p.y, p.z + Math.cos(p.h) * sw * 5, p.h + dir, this.t * 4.2 + p.pace, Math.min(1, Math.abs(Math.cos(f)) * 1.6));
      }
    }
    for (const k of this.walks) {
      if (left <= 0) break;
      const L = k.r.length;
      for (let i = 0; i < k.n; i++) {
        const v = k.v[i];
        let s = k.at[i] + v * this.t;
        s = ((s % L) + L) % L;
        net.sample(k.r, s, o);
        const px = o.x + Math.cos(o.heading) * k.off[i] * k.side, pz = o.z - Math.sin(o.heading) * k.off[i] * k.side, d2 = (px - x) ** 2 + (pz - z) ** 2;
        if (d2 > F2 || d2 < out2) continue;
        if (left-- <= 0) break;
        people.add(k.look[i], px, w.height(px, pz) + 0.05, pz, v ? o.heading + (v < 0 ? Math.PI : 0) : k.at[i], this.t * 4.4 * Math.abs(v) + i, v ? 1 : 0);
      }
    }
  }

  dispose() {
    for (const c of [...this.lite, ...this.full, this.dots]) c?.mesh.dispose();
  }
}
