import type { Scene } from '@babylonjs/core/scene';
import { Crowd, trafficMaterial } from '@/engine/Baked';
import { hex, type Materials } from '@/engine/Materials';
import { approach, clamp, damp, Rng, wrapPi } from '@/core/math';
import { atmo } from '@/weather/atmosphere';
import { headingQuat, RAPIER, type Physics } from '@/physics/Physics';
import type { Road, RoadNetwork } from '@/world/RoadNetwork';
import { ACTORS, buildActor, type ActorKind } from './actors';
import type { Signals } from './Signals';

export const LIMITS = [19.4, 16.7, 13.9, 13.9, 11.1, 9.7, 5.6, 5.6];
/** Posted limits in km/h by road class. */
export const POSTED = [80, 60, 60, 50, 40, 40, 30, 30];

export interface Obstacle {
  x: number;
  z: number;
  h: number;
  v: number;
  len: number;
  wid: number;
}
interface Guide {
  r: Road;
  d: 1 | -1;
  s: number;
}
interface Car {
  id: number;
  kind: ActorKind;
  g: Guide;
  lane: number;
  x: number; y: number; z: number; h: number; pitch: number;
  v: number;
  steer: number;
  spin: number;
  ind: number;
  brake: number;
  want: number;
  cr: number; cg: number; cb: number; br: number; bg: number; bb: number;
  /** Seconds spent blocked, to break deadlocks. */
  wait: number;
  e: number;
  patience: number;
  body: RAPIER.RigidBody | null;
  col: RAPIER.Collider | null;
  /** After a collision the car is a free dynamic body for a while. */
  hit: number;
  honk: number;
  path: { node: number; dist: number } | null;
}

const PAINTS = ['#dfe2e4', '#c9ccce', '#1d2023', '#6d7479', '#8f1d1a', '#1f3f66', '#3d4f3f', '#a79a7d', '#7e8a94', '#f0f0ec'].map(hex);
const YELLOW = hex('#e2a712'), BLUE = hex('#174f9a'), TARPS = ['#e08a1a', '#2f8f4e', '#2563b5', '#d9b21f', '#c8432b'].map(hex), TANKS = ['#e6e7e4', '#b9bec2', '#d9731f', '#2d5f9e'].map(hex), TIPS = ['#d9791e', '#c9a022', '#8f9498', '#b0402c'].map(hex);
/** Paint and second colour of a vehicle, from a random function; yellow is the colour of public transport in Kinshasa. */
export function coats(kind: ActorKind, kin: boolean, r: () => number) {
  const one = <T>(a: T[]) => a[Math.min(a.length - 1, Math.floor(r() * a.length))];
  if (kin && (kind === 'taxi' || kind === 'minibus' || kind === 'bus')) return [kind === 'bus' && r() < 0.4 ? one(PAINTS) : YELLOW, BLUE];
  if (kind === 'tuk') return [r() < 0.75 ? YELLOW : one(TARPS), one(TARPS)];
  if (kind === 'tanker') return [one(PAINTS), one(TANKS)];
  if (kind === 'dumper') return [one(TIPS), one(TIPS)];
  return [one(PAINTS), kind === 'moto' || kind === 'truck' ? one(PAINTS) : BLUE];
}
/** Kind of vehicle met on a street, by class. */
export function kindFor(main: boolean, wide: boolean, kin: boolean, u: number): ActorKind {
  let kind: ActorKind = 'sedan', w = u;
  for (const k of Object.keys(ACTORS) as ActorKind[]) { w -= main ? ACTORS[k].main : ACTORS[k].side; if (w <= 0) { kind = k; break; } }
  if (!wide && ['truck', 'minibus', 'bus', 'tanker', 'dumper'].includes(kind)) kind = 'moto';
  if (!kin) kind = kind === 'taxi' ? 'sedan' : kind === 'tuk' ? 'suv' : kind;
  return kind;
}

const BIG = new Set<ActorKind>(['truck', 'bus', 'tanker', 'dumper']);

/** Offset from the road axis to the lane centre, positive right of the travel direction. */
export function laneOffset(r: Road, lane: number, hand: number) {
  const lw = (r.width - 0.4) / Math.max(1, r.lanes);
  if (r.oneway) return hand * (r.lanes <= 1 ? 0 : -r.width / 2 + 0.2 + (lane + 0.5) * lw);
  const n = Math.max(1, Math.floor(r.lanes / 2));
  return hand * (r.lanes <= 1 ? r.width * 0.23 : (Math.min(lane, n - 1) + 0.5) * lw);
}

/** Breaks a gridlock: of two stopped cars that block each other across a junction, the older one goes first. */
const yields = (c: Car, n: Car) => c.id < n.id && n.v < 0.3 && n.wait > 5 && Math.cos(n.h - c.h) < (c.wait > 20 ? 0.95 : 0.6);

/** Lane-following traffic with car-following, traffic lights, junction priority and avoidance of the player. */
export class Traffic {
  readonly cars: Car[] = [];
  private pools = new Map<ActorKind, Crowd>();
  private rng = new Rng(0x51a7);
  private next = 1;
  private owner = new Map<number, { id: number; until: number }>();
  private t = 0;
  private grid = new Map<number, Car[]>();
  private tmp = { x: 0, z: 0, heading: 0, e: 0 };
  obstacles: Obstacle[] = [];
  /** People currently on the carriageway. */
  walkers: { x: number; z: number }[] = [];
  onHonk: ((x: number, y: number, z: number, big: boolean) => void) | null = null;

  constructor(scene: Scene, mats: Materials, private net: RoadNetwork, private height: (x: number, z: number) => number, private signals: Signals | null, private ph: Physics | null, private target: number, private radius = 430) {
    const mat = trafficMaterial(mats);
    for (const k of Object.keys(ACTORS) as ActorKind[]) this.pools.set(k, new Crowd(buildActor(k).mesh('traffic_' + k, scene, mat), Math.max(4, Math.ceil(target * (k === 'moto' ? 0.7 : 0.6)))));
  }

  private kin = true;
  private hand = 1;
  /** Yellow and blue taxis belong to the Congo; Kenya drives on the left. */
  style(kin: boolean, left: boolean) {
    this.kin = kin;
    this.hand = left ? -1 : 1;
  }

  private laneOffset(r: Road, lane: number) {
    return laneOffset(r, lane, this.hand);
  }
  private lanesOf(r: Road) {
    return r.oneway ? r.lanes : Math.max(1, Math.floor(r.lanes / 2));
  }

  private spawn(px: number, pz: number, near: number) {
    const { rng, net } = this, a = rng.next() * 6.283, d = near + rng.next() * (this.radius - near), X = px + Math.sin(a) * d, Z = pz + Math.cos(a) * d;
    // The boulevards carry most of the traffic: six tries out of seven look for one before settling for a small street
    const ok = (r: Road) => r.cls <= 5 && !r.tunnel && r.length > 25, q = (rng.next() < 0.86 ? net.nearest(X, Z, this.radius * 0.5, (r) => r.cls <= 2 && ok(r)) : null) ?? net.nearest(X, Z, 60, ok);
    if (!q) return;
    const r = q.road, main = r.cls <= 3;
    if (!main && rng.next() < 0.62) return;
    const kind = kindFor(main, r.width >= 5.2, this.kin, rng.next()), big = BIG.has(kind);
    const D = r.oneway || rng.next() < 0.5 ? 1 : -1, s = clamp(r.s[q.seg] + (r.s[q.seg + 1] - r.s[q.seg]) * q.t, 4, r.length - 4), n = this.lanesOf(r);
    const lane = big || kind === 'moto' || kind === 'tuk' ? n - 1 : rng.int(n);
    net.sample(r, s, this.tmp);
    const h = this.tmp.heading + (D < 0 ? Math.PI : 0), o = this.laneOffset(r, lane), x = this.tmp.x + Math.cos(h) * o, z = this.tmp.z - Math.sin(h) * o;
    if (Math.hypot(x - px, z - pz) < near * 0.8 || this.cars.some((c) => Math.hypot(c.x - x, c.z - z) < 11) || this.obstacles.some((c) => Math.hypot(c.x - x, c.z - z) < c.len)) return;
    const [pc, sc] = coats(kind, this.kin, () => rng.next());
    this.cars.push({ id: this.next++, kind, g: { r, d: D, s }, lane, x, y: 0, z, h, pitch: 0, v: LIMITS[r.cls] * 0.5, steer: 0, spin: rng.next() * 6, ind: 0, brake: 0, want: 0.82 + rng.next() * 0.3, cr: pc.r, cg: pc.g, cb: pc.b, br: sc.r, bg: sc.g, bb: sc.b, wait: 0, e: this.tmp.e, patience: 5 + rng.next() * 6, body: null, col: null, hit: 0, honk: 0, path: null });
  }

  private drop(c: Car) {
    if (c.body && this.ph) { if (c.col) this.ph.remove(c.col); this.ph.world.removeRigidBody(c.body); }
    c.body = null;
    c.col = null;
  }

  /** Moves the guide point forward, choosing a way at each junction. Returns false at a dead end. */
  private advance(c: Car, dist: number): boolean {
    const g = c.g;
    for (let it = 0; dist > 0 && it < 12; it++) {
      const r = g.r;
      // Next junction node in the travel direction
      let k = -1, sk = g.d > 0 ? r.length : 0;
      if (g.d > 0) { for (let i = 1; i < r.n.length; i++) if (r.s[i] > g.s + 1e-3 && (i === r.n.length - 1 || this.net.degree(r.n[i]) > 2)) { k = i; sk = r.s[i]; break; } }
      else for (let i = r.n.length - 2; i >= 0; i--) if (r.s[i] < g.s - 1e-3 && (i === 0 || this.net.degree(r.n[i]) > 2)) { k = i; sk = r.s[i]; break; }
      if (k < 0) return false;
      const rem = Math.abs(sk - g.s);
      if (rem > dist) { g.s += g.d * dist; return true; }
      dist -= rem;
      g.s = sk;
      const node = r.n[k], h0 = this.headingAt(r, k, g.d, true), a = this.net.at[node];
      let best: Guide | null = null, bw = 0;
      for (let i = 0; i < a.length; i += 2) {
        const o = this.net.roads[a[i]], q = a[i + 1];
        if (o.tunnel || o.cls > 5 || (o.cls > 3 && o.width < 5.2 && BIG.has(c.kind))) continue;
        for (const d of o.oneway ? [1] : [1, -1]) {
          if (d > 0 ? q >= o.n.length - 1 : q <= 0) continue;
          if (o === r && d !== g.d) continue;
          const turn = Math.abs(wrapPi(this.headingAt(o, q, d as 1 | -1, false) - h0));
          if (turn > 2.4) continue;
          const w = (o === r ? 5 : 1) * Math.exp(-turn * 1.1) * (o.cls <= r.cls ? 1.4 : 0.35 / (o.cls - r.cls)) * (0.25 + this.rng.next());
          if (w > bw) { bw = w; best = { r: o, d: d as 1 | -1, s: o.s[q] }; }
        }
      }
      if (!best) return false;
      if (best.r !== r) {
        const t = wrapPi(this.headingAt(best.r, best.r.s.indexOf(best.s), best.d, false) - h0);
        c.ind = Math.abs(t) > 0.5 ? Math.sign(t) : 0;
        const n = this.lanesOf(best.r);
        c.lane = t > 0.5 ? n - 1 : t < -0.5 ? 0 : Math.min(c.lane, n - 1);
        c.path = { node, dist: 0 };
      }
      g.r = best.r; g.d = best.d; g.s = best.s;
    }
    return true;
  }
  private headingAt(r: Road, k: number, d: 1 | -1, incoming: boolean) {
    const a = incoming ? k - d : k, b = incoming ? k : k + d, i = clamp(a, 0, r.n.length - 1), j = clamp(b, 0, r.n.length - 1);
    return Math.atan2(r.p[j * 2] - r.p[i * 2], r.p[j * 2 + 1] - r.p[i * 2 + 1]);
  }

  private key(x: number, z: number) {
    return (Math.floor(x / 32) + 4096) * 8192 + Math.floor(z / 32) + 4096;
  }

  update(dt: number, px: number, pz: number, active = true) {
    this.t += dt;
    const { cars } = this;
    // Population
    for (let i = cars.length - 1; i >= 0; i--) {
      const c = cars[i], d = Math.hypot(c.x - px, c.z - pz);
      if (d > this.radius * 1.2 || !active || (c.wait > 28 && d > 90) || (c.hit > 14 && d > 45) || c.hit > 45) { this.drop(c); cars[i] = cars[cars.length - 1]; cars.pop(); }
    }
    if (active) for (let i = 0; i < 4 && cars.length < this.target; i++) this.spawn(px, pz, this.t < 2 ? 26 : Math.min(170, this.radius * 0.72));
    this.grid.clear();
    for (const c of cars) { const k = this.key(c.x, c.z); const a = this.grid.get(k); if (a) a.push(c); else this.grid.set(k, [c]); }

    for (const c of cars) this.drive(c, Math.min(dt, 0.05), px, pz);

    for (const p of this.pools.values()) p.begin();
    const lamps = atmo.night > 0.3 || atmo.weather === 'fog' || atmo.rain > 0.3 ? 1 : 0;
    for (const c of cars) {
      const p = this.pools.get(c.kind)!, q = c.hit && c.body ? this.addBody(p, c) : p.add(c.x, c.y, c.z, c.h, c.pitch, c.kind === 'moto' ? clamp(c.steer * c.v * 0.06, -0.4, 0.4) : 0);
      if (q < 0) continue;
      const bl = this.t % 0.8 < 0.42 ? 1 : 0, hz = c.hit ? bl : 0;
      p.a[q * 4] = c.cr; p.a[q * 4 + 1] = c.cg; p.a[q * 4 + 2] = c.cb; p.a[q * 4 + 3] = c.steer;
      p.b[q * 4] = c.br; p.b[q * 4 + 1] = c.bg; p.b[q * 4 + 2] = c.bb; p.b[q * 4 + 3] = c.spin;
      p.c[q * 4] = c.brake; p.c[q * 4 + 1] = hz || (c.ind < 0 ? bl : 0); p.c[q * 4 + 2] = hz || (c.ind > 0 ? bl : 0); p.c[q * 4 + 3] = lamps;
    }
    for (const p of this.pools.values()) p.end();
  }

  private m = new Float32Array(16);
  private addBody(p: Crowd, c: Car) {
    const t = c.body!.translation(), r = c.body!.rotation(), D = ACTORS[c.kind], m = this.m, { x, y, z, w } = r;
    c.x = t.x; c.y = t.y; c.z = t.z;
    m[0] = 1 - 2 * (y * y + z * z); m[1] = 2 * (x * y + z * w); m[2] = 2 * (x * z - y * w); m[4] = 2 * (x * y - z * w); m[5] = 1 - 2 * (x * x + z * z); m[6] = 2 * (y * z + x * w); m[8] = 2 * (x * z + y * w); m[9] = 2 * (y * z - x * w); m[10] = 1 - 2 * (x * x + y * y);
    const h = D.hgt / 2;
    m[12] = t.x - m[4] * h; m[13] = t.y - m[5] * h; m[14] = t.z - m[6] * h; m[15] = 1;
    return p.addMatrix(m);
  }

  private drive(c: Car, dt: number, px: number, pz: number) {
    const D = ACTORS[c.kind], g = c.g;
    if (c.hit) { c.hit += dt; return; }
    const ld = clamp(c.v * 0.85 + D.len * 0.55 + 2.5, 5, 19), target = this.net.sample(g.r, g.s, this.tmp), th = target.heading + (g.d < 0 ? Math.PI : 0), o = this.laneOffset(g.r, c.lane);
    let gx = target.x + Math.cos(th) * o, gz = target.z - Math.sin(th) * o;
    const gd = Math.hypot(gx - c.x, gz - c.z);
    if (gd < ld) {
      if (!this.advance(c, Math.min(ld - gd + 0.05, c.v * dt * 3 + 0.6))) { c.wait = 99; }
      this.net.sample(c.g.r, c.g.s, this.tmp);
      const h2 = this.tmp.heading + (c.g.d < 0 ? Math.PI : 0), o2 = this.laneOffset(c.g.r, c.lane);
      gx = this.tmp.x + Math.cos(h2) * o2;
      gz = this.tmp.z - Math.sin(h2) * o2;
    }
    const dx = gx - c.x, dz = gz - c.z, al = wrapPi(Math.atan2(dx, dz) - c.h), dist = Math.hypot(dx, dz) || 1, wb = D.len * 0.6;
    c.steer = damp(c.steer, clamp(Math.atan2(2 * wb * Math.sin(al), dist), -0.68, 0.68), 9, dt);
    // Desired speed: limit, curvature ahead, wet road
    const lim = LIMITS[c.g.r.cls] * c.want * (c.g.r.paved ? 1 : 0.62) * (atmo.rain > 0.3 ? 0.82 : 1) * (atmo.weather === 'fog' ? 0.75 : 1), curve = Math.sqrt(2.1 * wb / Math.max(Math.tan(Math.abs(c.steer) + Math.abs(al) * 0.5), 0.02));
    const v0 = Math.min(lim, D.top, Math.max(2.4, curve));
    // Leader search along the line to the guide point
    let gap = 1e3, dv = 0;
    const ux = Math.sin(c.h + al * 0.5), uz = Math.cos(c.h + al * 0.5), look = 9 + c.v * 2.6, cx = Math.floor(c.x / 32), cz = Math.floor(c.z / 32);
    const test = (x: number, z: number, h: number, v: number, len: number, wid: number, margin: number) => {
      const f = (x - c.x) * ux + (z - c.z) * uz;
      if (f <= 0 || f > look + len) return;
      const lat = Math.abs((x - c.x) * uz - (z - c.z) * ux), rel = Math.cos(h - c.h), ext = (Math.abs(rel) * len + Math.sqrt(1 - rel * rel) * wid) / 2, side = (Math.abs(rel) * wid + Math.sqrt(1 - rel * rel) * len) / 2;
      if (lat > side + D.wid / 2 + margin) return;
      const q = f - ext - D.len / 2;
      if (q < gap) { gap = q; dv = c.v - v * rel; }
    };
    for (let i = cx - 2; i <= cx + 2; i++) for (let j = cz - 2; j <= cz + 2; j++) { const a = this.grid.get((i + 4096) * 8192 + j + 4096); if (a) for (const n of a) if (n !== c && !(c.wait > 6 && yields(c, n))) test(n.x, n.z, n.h, n.v, ACTORS[n.kind].len, ACTORS[n.kind].wid, 0.25); }
    let player = false;
    for (const b of this.obstacles) { const before = gap; test(b.x, b.z, b.h, b.v, b.len, b.wid, 0.45); if (gap < before && gap < 6) player = true;
      // Never cut in on the player: stay in line and drop back until the vehicle has passed
      const X = b.x - c.x, Z = b.z - c.z, F = X * Math.sin(c.h) + Z * Math.cos(c.h), R = X * Math.cos(c.h) - Z * Math.sin(c.h);
      if (Math.cos(b.h - c.h) > 0.8 && Math.abs(F) < (b.len + D.len) / 2 + 1.5 && Math.abs(R) < (b.wid + D.wid) / 2 + 1.3 && R * al > 0.004) { c.steer = clamp(wrapPi(b.h - c.h), -0.2, 0.2); if (F > -b.len * 0.3 && gap > 2.4) { gap = 2.4; dv = 0; } }
    }
    for (const w of this.walkers) test(w.x, w.z, c.h, 0, 1, 1.1, 0.4);
    // Junction ahead: lights first, otherwise first come first served
    const nd = this.nodeAhead(c, 34 + c.v);
    if (nd) {
      const j = this.signals?.junctionAt(nd.node);
      const stop = nd.dist - nd.half - 3.2 - D.len / 2;
      if (j) {
        const col = this.signals!.color(j, nd.h);
        if (stop > -1.5 && (col === 'red' || (col === 'amber' && stop > (c.v * c.v) / 6))) { if (stop < gap) { gap = Math.max(stop, 0.05); dv = c.v; } }
      } else if (nd.deg > 2 && stop < 16) {
        // The player's vehicle keeps priority when it is about to cross the junction
        for (const b of this.obstacles) {
          if (b.v < 1.5 || stop < -1 || Math.abs(Math.sin(b.h - c.h)) < 0.35 || c.wait > 14) continue;
          const jx = this.net.nx[nd.node] - b.x, jz = this.net.nz[nd.node] - b.z, f = jx * Math.sin(b.h) + jz * Math.cos(b.h);
          if (f > -4 && f < b.v * 3.6 + b.len / 2 && Math.abs(jx * Math.cos(b.h) - jz * Math.sin(b.h)) < 9 && stop < gap) { gap = Math.max(stop, 0.05); dv = c.v; }
        }
        const ow = this.owner.get(nd.node);
        if (!ow || ow.until < this.t || ow.id === c.id || c.wait > c.patience) this.owner.set(nd.node, { id: c.id, until: this.t + 1.1 });
        else if (nd.minor && stop > -1 && stop < gap) { gap = Math.max(stop, 0.05); dv = c.v; }
      }
    }
    // Intelligent driver model
    const s0 = c.kind === 'moto' ? 1.1 : 1.9, sStar = s0 + Math.max(0, c.v * 1.15 + (c.v * dv) / (2 * Math.sqrt(D.accel * 2.6)));
    let a = D.accel * (1 - Math.pow(c.v / Math.max(v0, 0.5), 4) - Math.pow(sStar / Math.max(gap, 0.12), 2));
    a = clamp(a, -7.5, D.accel);
    c.v = Math.max(0, c.v + a * dt);
    if (gap < 0.35) c.v = 0;
    c.brake = approach(c.brake, a < -0.7 || c.v < 0.25 ? 1 : 0, dt * 7);
    c.wait = c.v < 0.35 ? c.wait + dt : Math.max(0, c.wait - dt * 3);
    c.honk -= dt;
    if (player && c.wait > 3.5 && c.honk <= 0) { c.honk = 5 + this.rng.next() * 7; this.onHonk?.(c.x, c.y + 1, c.z, BIG.has(c.kind)); }
    // Kinematic bicycle
    c.h = wrapPi(c.h + ((c.v * Math.tan(c.steer)) / wb) * dt);
    c.x += Math.sin(c.h) * c.v * dt;
    c.z += Math.cos(c.h) * c.v * dt;
    c.spin = (c.spin + (c.v / D.wheel) * dt) % 6.28318;
    if (c.ind && Math.abs(al) < 0.04 && Math.abs(c.steer) < 0.03) c.ind = 0;
    // Height: road deck or ground at both axles
    const near = c.g.r.e || (c.path && this.t % 1 < 0.02) ? this.net.nearest(c.x, c.z, 9, (r) => !!r.e && r.cls <= 5 && (r === c.g.r || Math.abs(this.net.elev(r, 0, 0) - c.e) < 9)) : null;
    const e = near ? this.net.elev(near.road, near.seg, near.t) : 0;
    c.e = Math.abs(e - c.e) > 3 ? damp(c.e, e, 1.5, dt) : damp(c.e, e, 8, dt);
    const hs = D.len * 0.32, sx = Math.sin(c.h) * hs, sz = Math.cos(c.h) * hs, y1 = this.height(c.x + sx, c.z + sz), y0 = this.height(c.x - sx, c.z - sz);
    c.y = (y0 + y1) / 2 + c.e + 0.04;
    c.pitch = Math.atan2(y1 - y0, hs * 2);
    this.syncBody(c, px, pz);
  }

  /** First junction node between the car and a distance ahead. */
  private nodeAhead(c: Car, range: number): { node: number; dist: number; half: number; h: number; deg: number; minor: boolean } | null {
    const { r, d } = c.g, q = c.path && Math.hypot(this.net.nx[c.path.node] - c.x, this.net.nz[c.path.node] - c.z) < 40 ? c.path : null;
    const info = (node: number, h: number, cls: number, own: Road | null) => {
      const x = this.net.nx[node], z = this.net.nz[node], f = (x - c.x) * Math.sin(c.h) + (z - c.z) * Math.cos(c.h);
      if (f < 1 || f > range) return null;
      let half = 0, top = 9;
      const a = this.net.at[node];
      for (let i = 0; i < a.length; i += 2) { const o = this.net.roads[a[i]]; if (o === own || o.cls > 5) continue; half = Math.max(half, o.width / 2); top = Math.min(top, o.cls); }
      return { node, dist: f, half, h, deg: this.net.degree(node), minor: top <= cls };
    };
    if (q) { const i = info(q.node, c.h, r.cls + 1, null); if (i) return i; c.path = null; }
    let k = 0;
    while (k < r.s.length - 1 && r.s[k + 1] <= c.g.s) k++;
    for (let i = d > 0 ? k + 1 : k, n = 0; i >= 0 && i < r.n.length && n < 4; i += d, n++) {
      const deg = this.net.degree(r.n[i]);
      if (deg > 2) return info(r.n[i], this.headingAt(r, i, d, true), r.cls, r);
      if (Math.abs(r.s[i] - c.g.s) > range) break;
    }
    return null;
  }

  private syncBody(c: Car, px: number, pz: number) {
    if (!this.ph) return;
    const d = Math.hypot(c.x - px, c.z - pz), D = ACTORS[c.kind];
    if (d > 85) { if (c.body && d > 110) this.drop(c); return; }
    const q = { x: c.x, y: c.y + D.hgt / 2, z: c.z };
    if (!c.body) {
      c.body = this.ph.world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(q.x, q.y, q.z).setRotation(headingQuat(c.h)));
      const mass = BIG.has(c.kind) ? 9000 : c.kind === 'moto' ? 260 : c.kind === 'tuk' ? 420 : c.kind === 'minibus' ? 2300 : 1300;
      c.col = this.ph.tag(this.ph.world.createCollider(RAPIER.ColliderDesc.cuboid(D.wid / 2, D.hgt / 2 - 0.09, D.len / 2).setTranslation(0, 0.09, 0).setMass(mass).setFriction(0.35), c.body), 'traffic');
    }
    c.body.setNextKinematicTranslation(q);
    c.body.setNextKinematicRotation(headingQuat(c.h));
  }

  /** Turns a struck car into a free body. */
  impact(handle: number): boolean {
    const c = this.cars.find((q) => q.col?.handle === handle);
    if (!c || !c.body) return false;
    if (c.hit) return true;
    c.hit = 0.01;
    c.brake = 1;
    c.body.setBodyType(RAPIER.RigidBodyType.Dynamic, true);
    c.body.setLinvel({ x: Math.sin(c.h) * c.v, y: 0, z: Math.cos(c.h) * c.v }, true);
    c.body.setLinearDamping(0.6);
    c.body.setAngularDamping(1.2);
    return true;
  }

  /** Bearing hazards for the driver-assistance display. */
  nearestAhead(x: number, z: number, h: number, range: number): number {
    let best = range;
    for (const c of this.cars) { const f = (c.x - x) * Math.sin(h) + (c.z - z) * Math.cos(h), l = Math.abs((c.x - x) * Math.cos(h) - (c.z - z) * Math.sin(h)); if (f > 0 && f < best && l < 2) best = f; }
    return best;
  }
  clear() {
    for (const c of this.cars) this.drop(c);
    this.cars.length = 0;
    this.t = 0;
  }
  dispose() {
    this.clear();
    for (const p of this.pools.values()) p.mesh.dispose();
  }
}
