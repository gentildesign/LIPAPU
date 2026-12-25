import type { Scene } from '@babylonjs/core/scene';
import { Crowd, peopleMaterial } from '@/engine/Baked';
import { hex, type Materials } from '@/engine/Materials';
import { clamp, damp, dampAngle, hash1, Rng, wrapPi } from '@/core/math';
import type { Road, RoadNetwork } from '@/world/RoadNetwork';
import { buildFigure, buildPerson } from './actors';

export interface Look {
  dress: boolean;
  skin: number;
  top: [number, number, number];
  bottom: [number, number, number];
  print: number;
  size: number;
}
const TOPS = ['#e9e6dc', '#2f5d8c', '#b33a2b', '#e0a81e', '#2f7d4f', '#7a3f8c', '#d9622b', '#3a3f46', '#8fb7d6', '#c94f6d', '#f3f3f0', '#1f6e78'].map(hex), BOTS = ['#1e2430', '#3a3226', '#2b2b2b', '#4b5560', '#6b5a40', '#20364f'].map(hex);
/** Repeatable appearance from a seed: everyday clothes, shirts, and wax-print dresses. */
export function lookOf(seed: number): Look {
  const r = (k: number) => hash1(seed * 31 + k * 977), t = TOPS[(r(1) * TOPS.length) | 0], b = BOTS[(r(2) * BOTS.length) | 0], dress = r(3) < 0.46;
  return { dress, skin: r(4), top: [t.r * 0.85, t.g * 0.85, t.b * 0.85], bottom: [b.r, b.g, b.b], print: dress ? (r(5) < 0.72 ? 1 : 0) : r(5) < 0.16 ? 1 : 0, size: 0.93 + r(6) * 0.12 };
}

/** Draws people: two body shapes, three levels of detail. */
export class PeopleRenderer {
  private near: Crowd[];
  private far: Crowd[];
  private tiny: Crowd[];
  private cx = 0;
  private cy = 0;
  private cz = 0;
  /** `mob`: figures of a few boxes, for the crowds seen from an aircraft. */
  constructor(scene: Scene, mats: Materials, max: number, mob = max) {
    const m = peopleMaterial(mats);
    this.near = [false, true].map((d, i) => new Crowd(buildPerson(d, 0).mesh('people_n' + i, scene, m), max));
    this.far = [false, true].map((d, i) => new Crowd(buildPerson(d, 1).mesh('people_f' + i, scene, m), max, false));
    this.tiny = [false, true].map((d, i) => new Crowd(buildFigure(d).mesh('people_t' + i, scene, m), mob, false));
  }
  private get all() {
    return [...this.near, ...this.far, ...this.tiny];
  }
  begin(cx: number, cz: number, agl = 0) {
    this.cx = cx;
    this.cy = agl;
    this.cz = cz;
    for (const c of this.all) c.begin();
  }
  add(l: Look, x: number, y: number, z: number, h: number, phase: number, stride: number, sit = 0) {
    const d = Math.hypot(x - this.cx, z - this.cz, this.cy), k = l.dress ? 1 : 0;
    for (const set of d < 34 ? [this.near, this.far, this.tiny] : d < 85 ? [this.far, this.tiny] : [this.tiny]) {
      const q = set[k].add(x, y, z, h, 0, 0, l.size);
      if (q >= 0) { this.style(set[k], q, l, phase, stride, sit); return; }
    }
  }
  addMatrix(l: Look, m: ArrayLike<number>, sit: number) {
    const c = this.near[l.dress ? 1 : 0], q = c.addMatrix(m);
    if (q >= 0) this.style(c, q, l, 0, 0, sit);
  }
  private style(c: Crowd, q: number, l: Look, phase: number, stride: number, sit: number) {
    const o = q * 4;
    c.a[o] = l.top[0]; c.a[o + 1] = l.top[1]; c.a[o + 2] = l.top[2]; c.a[o + 3] = l.skin;
    c.b[o] = l.bottom[0]; c.b[o + 1] = l.bottom[1]; c.b[o + 2] = l.bottom[2]; c.b[o + 3] = l.print;
    c.c[o] = phase; c.c[o + 1] = stride; c.c[o + 2] = sit; c.c[o + 3] = 0;
  }
  end() {
    for (const c of this.all) c.end();
  }
  dispose() {
    for (const c of this.all) c.mesh.dispose();
  }
}

interface Walker {
  look: Look;
  x: number; z: number; h: number;
  r: Road;
  s: number;
  d: 1 | -1;
  side: 1 | -1;
  off: number;
  v: number;
  cur: number;
  phase: number;
  /** 0 walking, 1 standing, 2 crossing. */
  mode: 0 | 1 | 2;
  timer: number;
  scare: number;
}

/** Pedestrians on pavements: they stroll, chat, cross when it is clear and step away from vehicles. */
export class Pedestrians {
  readonly list: Walker[] = [];
  private rng = new Rng(0x7ed5);
  private tmp = { x: 0, z: 0, heading: 0, e: 0 };
  private t = 0;
  /** Carriageway positions for traffic to yield to. */
  readonly onRoad: { x: number; z: number }[] = [];
  /** Set when the player came dangerously close at speed. */
  onScare: (() => void) | null = null;

  constructor(private net: RoadNetwork, private height: (x: number, z: number) => number, private target: number, private radius = 150) {}

  private spawn(px: number, pz: number, near: number) {
    const { rng } = this, a = rng.next() * 6.283, d = near + rng.next() * (this.radius - near), q = this.net.nearest(px + Math.sin(a) * d, pz + Math.cos(a) * d, 40, (r) => r.cls <= 5 && !r.tunnel && !r.e && r.cls > 0);
    if (!q || (q.road.cls > 3 && rng.next() < 0.45)) return;
    const group = rng.next() < 0.22 ? 2 + rng.int(3) : 1, side = rng.next() < 0.5 ? 1 : -1, s0 = q.road.s[q.seg] + (q.road.s[q.seg + 1] - q.road.s[q.seg]) * q.t;
    for (let i = 0; i < group && this.list.length < this.target; i++) {
      const s = clamp(s0 + i * 0.8, 1, q.road.length - 1), off = q.road.width / 2 + 0.9 + rng.next() * 1.3;
      this.net.sample(q.road, s, this.tmp);
      const x = this.tmp.x + Math.cos(this.tmp.heading) * off * side, z = this.tmp.z - Math.sin(this.tmp.heading) * off * side;
      this.list.push({ look: lookOf(rng.int(1e6)), x, z, h: group > 1 ? rng.next() * 6.28 : this.tmp.heading, r: q.road, s, d: rng.next() < 0.5 ? 1 : -1, side: side as 1 | -1, off, v: 1.05 + rng.next() * 0.55, cur: 0, phase: rng.next() * 6, mode: group > 1 || rng.next() < 0.12 ? 1 : 0, timer: 10 + rng.next() * 40, scare: 0 });
    }
  }

  update(dt: number, px: number, pz: number, hazards: { x: number; z: number; h: number; v: number; len: number; wid: number; player: boolean }[], R: PeopleRenderer, active = true) {
    this.t += dt;
    const L = this.list, { rng } = this;
    for (let i = L.length - 1; i >= 0; i--) if (!active || Math.hypot(L[i].x - px, L[i].z - pz) > this.radius * 1.25) { L[i] = L[L.length - 1]; L.pop(); }
    if (active) for (let i = 0; i < 3 && L.length < this.target; i++) this.spawn(px, pz, this.t < 2 ? 5 : 70);
    this.onRoad.length = 0;
    for (const w of L) {
      w.timer -= dt;
      const hw = w.r.width / 2;
      let danger = 0, dx = 0, dz = 0;
      for (const c of hazards) {
        const rx = w.x - c.x, rz = w.z - c.z;
        if (Math.abs(rx) > 26 || Math.abs(rz) > 26) continue;
        const f = rx * Math.sin(c.h) + rz * Math.cos(c.h), l = rx * Math.cos(c.h) - rz * Math.sin(c.h), reach = c.len / 2 + 0.6 + Math.abs(c.v) * 1.1;
        if (f > -c.len / 2 - 0.6 && f < reach && Math.abs(l) < c.wid / 2 + 0.95) {
          danger = 1;
          const s = Math.sign(l) || 1;
          dx = Math.cos(c.h) * s;
          dz = -Math.sin(c.h) * s;
          if (c.player && Math.abs(c.v) > 3.5 && w.scare <= 0 && f < c.len / 2 + Math.abs(c.v) * 0.45) this.onScare?.();
        }
      }
      w.scare = danger ? 1.2 : Math.max(0, w.scare - dt);
      let tx = 0, tz = 0, speed = 0;
      if (danger) { tx = w.x + dx * 3; tz = w.z + dz * 3; speed = 4.2; }
      else if (w.mode === 1) {
        if (w.timer <= 0) { w.mode = 0; w.timer = 20 + rng.next() * 50; }
      } else {
        const want = w.side * w.off;
        this.net.sample(w.r, clamp(w.s + w.d * 2.2, 0, w.r.length), this.tmp);
        if (w.mode === 2) {
          const back = this.net.sample(w.r, w.s, { x: 0, z: 0, heading: 0, e: 0 });
          tx = back.x + Math.cos(back.heading) * want; tz = back.z - Math.sin(back.heading) * want;
          if (Math.hypot(tx - w.x, tz - w.z) < 0.7) { w.mode = 0; w.timer = 25 + rng.next() * 40; }
          speed = w.v * 1.25;
        } else {
          tx = this.tmp.x + Math.cos(this.tmp.heading) * want; tz = this.tmp.z - Math.sin(this.tmp.heading) * want;
          speed = w.v;
          w.s += w.d * w.cur * dt;
          if (w.s < 0.5 || w.s > w.r.length - 0.5) this.turn(w);
          else if (w.timer <= 0) {
            w.timer = 8 + rng.next() * 30;
            const busy = hazards.some((c) => Math.hypot(c.x - w.x, c.z - w.z) < 12 + Math.abs(c.v) * 3.2 && Math.abs(c.v) > 0.5);
            if (!busy && rng.next() < 0.45) { w.side = -w.side as 1 | -1; w.mode = 2; } else if (rng.next() < 0.3) { w.mode = 1; w.timer = 4 + rng.next() * 14; }
          }
        }
      }
      w.cur = damp(w.cur, speed, 5, dt);
      if (speed > 0) { const want = Math.atan2(tx - w.x, tz - w.z); w.h = dampAngle(w.h, want, danger ? 14 : 5, dt); if (Math.abs(wrapPi(want - w.h)) < 1.9) { w.x += Math.sin(w.h) * w.cur * dt; w.z += Math.cos(w.h) * w.cur * dt; } }
      w.phase += w.cur * dt * 4.4;
      if (w.mode === 2 || danger) this.onRoad.push({ x: w.x, z: w.z });
      const q = w.mode === 2 ? null : hw;
      R.add(w.look, w.x, this.height(w.x, w.z) + (q && w.r.cls <= 3 && w.r.paved && w.off > hw ? 0.13 : 0.03), w.z, w.h, w.phase, clamp(w.cur / 1.35, 0, 1.25));
    }
  }

  private turn(w: Walker) {
    const node = w.s < 1 ? w.r.n[0] : w.r.n[w.r.n.length - 1], a = this.net.at[node], opt: [Road, number][] = [];
    for (let i = 0; i < a.length; i += 2) { const r = this.net.roads[a[i]]; if (r !== w.r && r.cls <= 5 && r.cls > 0 && !r.tunnel && !r.e) opt.push([r, a[i + 1]]); }
    if (!opt.length) { w.d = -w.d as 1 | -1; w.s = clamp(w.s, 1, w.r.length - 1); return; }
    const [r, k] = this.rng.pick(opt);
    w.r = r;
    w.d = k === 0 ? 1 : k === r.n.length - 1 ? -1 : this.rng.next() < 0.5 ? 1 : -1;
    w.s = clamp(r.s[k] + w.d * 1.5, 0.6, r.length - 0.6);
    w.off = r.width / 2 + 0.9 + this.rng.next() * 1.3;
    // Keep to whichever pavement is closer
    this.net.sample(r, w.s, this.tmp);
    const l = (w.x - this.tmp.x) * Math.cos(this.tmp.heading) - (w.z - this.tmp.z) * Math.sin(this.tmp.heading);
    w.side = l >= 0 ? 1 : -1;
  }
}
