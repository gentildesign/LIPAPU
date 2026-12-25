import { CITIES, FICTION, type CityId, type FictionId, type WorldId } from '@/core/types';
import { AIRPORTS, FRAMES } from '@/nav/airports';
import { gcKm, GeoFrame, type LatLon } from '@/nav/geo';
import { airLift, liftAir } from '@/weather/atmosphere';
import type { Backdrop } from '@/world/Backdrop';
import type { CityWorld } from '@/world/CityWorld';
import { loadProgram } from '@/world/data';
import { Lands } from '@/world/Lands';
import type { World, WorldContext } from '@/world/World';

/** Distances from a city centre, km: getting it ready, moving into its map, leaving it. */
const READY = 175, ENTER = 92, LEAVE = 105;
/** The city of arrival is asked for much earlier: time runs fast up there, and a slow connection needs a real minute. */
const AHEAD = 2600;

/** The land between two cities: real relief and satellite colours, no streets. */
class RouteWorld implements World {
  readonly id = 'route' as const;
  readonly label = '';
  readonly half = 0;
  readonly grid = null;
  readonly airports = [];
  readonly roads = null;
  readonly roadField = null;
  readonly buildings = null;
  readonly attribution = 'NASA Blue Marble, Terrain Tiles';
  readonly landmarks = [];
  readonly signals = [];
  readonly solids = [];
  readonly extent = Infinity;
  readonly density = 0;
  readonly map = null;
  onDeck = null;
  constructor(readonly frame: GeoFrame, private back: Backdrop) {}
  height(x: number, z: number) {
    return this.back.ground(x, z);
  }
  isWater(x: number, z: number) {
    return this.height(x, z) < 0.5;
  }
  district() {
    return '';
  }
  update() {}
  settled() {
    return true;
  }
  dispose() {}
}

/**
 * The whole playable Earth. One detailed city is in memory at a time, on its own flat map; between cities the aircraft
 * flies over a map that follows it. Moving from one map to the next only changes the axes: position, motion and
 * horizon stay the same, so the player never sees a loading screen in the air.
 */
export class Earth {
  world: World;
  /** The axes moved: add these to every stored position. */
  onMove: ((dx: number, dy: number, dz: number) => void) | null = null;
  onWorld: ((w: World) => void) | null = null;
  /** City that gets loaded first when several are within reach. */
  destination: CityId | null = null;
  private next: { id: CityId; w: CityWorld | null; dead: boolean } | null = null;
  private far = new Map<CityId, number>();
  private checkT = 0;
  private liftT = 0;
  private want = 0;
  private fresh = true;

  private constructor(private ctx: WorldContext, first: World, readonly backdrop: Backdrop | null) {
    this.world = first;
    backdrop?.setFrame(first.frame, (first as CityWorld).patch ?? null);
  }

  /** Ground above the sea anywhere, for planning. */
  elevation(lat: number, lon: number) {
    return this.backdrop?.elevation(lat, lon) ?? 0;
  }

  static async open(ctx: WorldContext, id: WorldId): Promise<Earth> {
    if (FICTION.includes(id as FictionId)) {
      const [{ ProceduralWorld }, { RECIPES }] = await loadProgram(() => Promise.all([import('@/world/ProceduralWorld'), import('@/world/recipes')]));
      return new Earth(ctx, await ProceduralWorld.load(RECIPES[id as FictionId], ctx), null);
    }
    const [{ CityWorld }, { Backdrop }, { Globe }] = await loadProgram(() => Promise.all([import('@/world/CityWorld'), import('@/world/Backdrop'), import('@/world/Globe')]));
    const [globe, first] = await Promise.all([Globe.load(), id === 'route' ? null : CityWorld.load(ctx, id as CityId), Lands.load()]);
    const back = new Backdrop(ctx.scene, ctx.mats, globe);
    if (first) return new Earth(ctx, first, back);
    const f = new GeoFrame(0, 15, 0);
    back.setFrame(f, null);
    return new Earth(ctx, new RouteWorld(f, back), back);
  }
  /** Starts over open land, for a flight resumed far from any city. */
  static async openAt(ctx: WorldContext, p: LatLon): Promise<Earth> {
    const near = CITIES.map((c) => [c, gcKm(p, FRAMES[c])] as const).sort((a, b) => a[1] - b[1])[0];
    if (near[1] < ENTER) return Earth.open(ctx, near[0]);
    const e = await Earth.open(ctx, 'route');
    e.enter(new RouteWorld(new GeoFrame(p.lat, p.lon, 0), e.backdrop!), 0, 0);
    return e;
  }

  /** Ground under a point, metres in the current axes; below zero over the sea and rivers. */
  readonly ground = (x: number, z: number): number => {
    const w = this.world;
    if (!this.backdrop || (Math.abs(x) < w.half && Math.abs(z) < w.half)) return w.height(x, z);
    const h = this.backdrop.ground(x, z);
    return h < 0.5 - w.frame.level ? h - 6 : h;
  };
  get frame() {
    return this.world.frame;
  }
  get real() {
    return !!this.backdrop;
  }
  /** Something is being prepared in the background. */
  get busy() {
    return !!this.next && !this.next.w;
  }
  /** The city of arrival is on the ground below, or waiting to be shown. */
  get ready() {
    return !this.destination || this.world.id === this.destination || (this.next?.id === this.destination && !!this.next.w);
  }

  /** Follows the aircraft and changes map when needed. Call between physics steps. */
  follow(x: number, z: number, dt: number) {
    if (!this.backdrop) return;
    this.air(x, z, dt);
    this.checkT -= dt;
    if (this.checkT > 0) return;
    this.checkT = 0.4;
    const p = this.frame.ll(x, z), here = CITIES.includes(this.world.id as CityId) ? (this.world.id as CityId) : null, D = (c: CityId) => gcKm(p, FRAMES[c]);
    let best: CityId | null = null, bd = READY;
    const reach = (c: CityId) => (c === this.destination && !here ? AHEAD : READY);
    for (const c of CITIES) {
      const d = D(c), f = Math.max(this.far.get(c) ?? 0, d);
      this.far.set(c, f);
      // Only a city the aircraft is getting closer to is worth loading
      if (c !== here && d < (c === this.destination ? reach(c) : bd) && f - d > 4 && (c === this.destination || !best || best !== this.destination)) { best = c; bd = c === this.destination ? 0 : d; }
    }
    if (this.next && (D(this.next.id) > reach(this.next.id) + 40 || (best && best !== this.next.id && best === this.destination))) this.drop();
    if (best && !this.next) this.prepare(best);
    const n = this.next, dn = n ? D(n.id) : 1e9, dh = here ? D(here) : 1e9;
    if (n?.w && dn < ENTER && dn < dh) {
      this.next = null;
      this.enter(n.w, x, z);
      n.w.show(true);
      this.far.clear();
    } else if (here && dh > LEAVE) {
      this.enter(new RouteWorld(new GeoFrame(p.lat, p.lon, 0), this.backdrop), x, z);
      this.far.set(here, dh);
    } else if (!here && Math.max(Math.abs(x), Math.abs(z)) > 70000) this.enter(new RouteWorld(new GeoFrame(p.lat, p.lon, 0), this.backdrop), x, z);
  }

  private prepare(id: CityId) {
    const n: { id: CityId; w: CityWorld | null; dead: boolean } = (this.next = { id, w: null, dead: false });
    void loadProgram(() => import('@/world/CityWorld')).then(({ CityWorld }) => CityWorld.load({ ...this.ctx, progress: () => undefined }, id, true)).then((w) => { if (n.dead) w.dispose(); else n.w = w; })
      .catch((e) => { console.warn('[earth]', id, e); if (this.next === n) this.next = null; this.far.set(id, 0); });
  }
  private drop() {
    if (!this.next) return;
    this.next.dead = true;
    this.next.w?.dispose();
    this.next = null;
  }

  /** Changes the local axes. The aircraft keeps its place on Earth. */
  private enter(w: World, x: number, z: number) {
    const old = this.world, a = old.frame, b = w.frame, dx = b.x(a.lonAt(x)) - x, dz = b.z(a.latAt(z)) - z, dy = a.level - b.level;
    this.world = w;
    this.backdrop!.setFrame(b, (w as CityWorld).patch ?? null);
    liftAir(airLift() + dy);
    this.want += dy;
    this.fresh = true;
    if (old !== w && old.half) old.dispose();
    this.onMove?.(dx, dy, dz);
    this.onWorld?.(w);
  }

  /** Clouds and haze follow the height of the region. */
  private air(x: number, z: number, dt: number) {
    this.liftT -= dt;
    if (this.liftT <= 0) {
      this.liftT = 2;
      let s = 0;
      for (const [i, j] of [[0, 0], [9000, 0], [-9000, 0], [0, 9000], [0, -9000]]) s += Math.max(this.ground(x + i, z + j), -this.frame.level) / 5;
      this.want = Math.max(-this.frame.level, s - 40);
    }
    const l = airLift(), k = Math.min(1, dt * 0.05);
    liftAir(this.fresh && l === 0 ? this.want : l + (this.want - l) * k);
  }

  /** Draws what surrounds the camera. */
  draw(x: number, y: number, z: number, budget: number) {
    this.world.update(x, z, y, budget);
    this.backdrop?.update(x, y, z, this.fresh);
    this.fresh = false;
  }
  settled() {
    return this.world.settled();
  }
  /** Airports within reach, on this map or not, nearest first. */
  airportsNear(p: LatLon, km: number) {
    return AIRPORTS.map((a) => ({ a, km: gcKm(p, a) })).filter((q) => q.km < km).sort((a, b) => a.km - b.km);
  }
  dispose() {
    this.drop();
    this.world.dispose();
    this.backdrop?.dispose();
  }
}
