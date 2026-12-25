import type { Stage } from '@/engine/Stage';
import { atmo } from '@/weather/atmosphere';
import type { World } from '@/world/World';
import { ACTORS } from './actors';
import { Flow } from './Flow';
import { Pedestrians, PeopleRenderer } from './People';
import { Signals } from './Signals';
import { Traffic } from './Traffic';

/** Metres above the ground where the streets, the careful traffic, then the walkers stop being worth drawing. */
const CARS = 1100, SMART = 140, WALK = 95, R = 300;

/** Cars, motorcycles, traffic lights and people that bring the streets below a low aircraft to life. */
export class StreetLife {
  private signals: Signals | null = null;
  private traffic: Traffic | null = null;
  private flow: Flow | null = null;
  private peds: Pedestrians | null = null;
  private people: PeopleRenderer | null = null;
  private on = false;

  constructor(private stage: Stage, private world: World) {}

  /** Builds everything ahead of time, while a loading screen hides the work. */
  prepare() {
    const { scene, mats, q } = this.stage, w = this.world, net = w.roads;
    if (!net || this.traffic) return;
    const H = (x: number, z: number) => w.height(x, z), left = w.id === 'nairobi';
    if (w.id === 'kinshasa') this.signals = new Signals(scene, mats, net, w.signals, H);
    this.traffic = new Traffic(scene, mats, net, H, this.signals, null, Math.round(q.traffic * 1.5), R);
    this.traffic.style(w.id === 'kinshasa' || w.id === 'mbujimayi' || w.id === 'matadi', left);
    this.flow = new Flow(scene, mats, w, q.flow, q.flowReach, q.folk, left ? -1 : 1);
    this.peds = new Pedestrians(net, H, q.pedestrians, 150);
    this.people = new PeopleRenderer(scene, mats, q.pedestrians + 8, q.folk);
  }

  /** `vx`, `vz`: speed of the viewer, so that streets ahead are populated first. */
  update(dt: number, x: number, y: number, z: number, vx: number, vz: number) {
    const w = this.world;
    const h = (this.stage.agl = y - Math.max(0, w.height(x, z)));
    if (!w.roads) return;
    const go = h < CARS && Math.max(Math.abs(x), Math.abs(z)) < w.half, smart = go && h < SMART;
    if (!go && !this.on) return;
    if (go) this.prepare();
    this.on = go;
    const v = Math.hypot(vx, vz) || 1, lead = Math.min(R * 0.55, v * 4), px = x + (vx / v) * lead, pz = z + (vz / v) * lead, T = this.traffic!;
    this.signals?.update(dt, px, pz);
    T.walkers = this.peds!.onRoad;
    T.update(dt, px, pz, smart);
    this.people!.begin(x, z, h);
    this.peds!.update(dt, px, pz, h < WALK ? T.cars.map((o) => ({ x: o.x, z: o.z, h: o.h, v: o.v, len: ACTORS[o.kind].len, wid: ACTORS[o.kind].wid, player: false })) : [], this.people!, go && h < WALK && atmo.rain < 0.8);
    this.flow!.update(dt, x, z, h, { x: px, z: pz, r: smart ? R * 0.92 : 0 }, this.people, h < WALK ? 45 : 0);
    this.people!.end();
  }
  dispose() {
    this.traffic?.dispose();
    this.flow?.dispose();
    this.signals?.dispose();
    this.people?.dispose();
    this.traffic = this.signals = this.people = this.peds = this.flow = null;
  }
}
