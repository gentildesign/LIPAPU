import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Atc, type Phase, type Station } from '@/atc/Atc';
import { audio, type Surroundings } from '@/audio/AudioManager';
import type { CameraTarget } from '@/camera/CameraRig';
import { dec, T } from '@/core/i18n';
import { approach, clamp, clamp01, MS_TO_KT, smoothstep, wrapPi } from '@/core/math';
import type { AssistLevel, LaunchConfig } from '@/core/types';
import { Trail } from '@/effects/Effects';
import { CrashFx } from '@/effects/Crash';
import { Beacon, PathRibbon } from '@/effects/Guides';
import type { Stage } from '@/engine/Stage';
import { input } from '@/input/InputManager';
import { airportBy, usableRunways, type AirportInfo } from '@/nav/airports';
import { gcKm, type LatLon } from '@/nav/geo';
import { angleTo, CALLSIGNS, cruiseAltitude, descentKm, flightNumber, FT, joinCourse, planApproach, rankApproaches, roundFt, type Approach } from '@/nav/plan';
import { buildRoute, RouteTracker, type Route } from '@/nav/route';
import { addStats, logLanding, type Snapshot } from '@/save/SaveManager';
import { settings } from '@/settings/SettingsManager';
import { AircraftSim, rot } from '@/sim/AircraftSim';
import { Autopilot } from '@/sim/Autopilot';
import { AircraftSystems, FAMILY } from '@/sim/systems/Systems';
import type { CockpitApi, CockpitBus } from '@/vehicles/cockpits/core/types';
import { burnPerKm, cruiseWait, isFighter, tripFuel, type AircraftSpec } from '@/vehicles/catalog';
import { StreetLife } from '@/traffic/StreetLife';
import { AirlinerModel } from '@/vehicles/models/airliner';
import { FighterModel } from '@/vehicles/models/fighter';
import { atmo } from '@/weather/atmosphere';
import type { Airport, RunwayEnd, Stand } from '@/world/Airport';
import { Apron } from '@/world/Apron';
import { buildingHeight, type BuildingRec } from '@/world/Buildings';
import type { World } from '@/world/World';
import { FWD, UP } from './axes';
import type { Earth } from './Earth';
import { Session, type Step } from './Session';
import { live, mission, radio, tel, toast, ui } from './state';

const v = new Vector3();
const CRASH_TEXT = { terrain: T('You hit the ground'), water: T('You hit the water'), building: T('You hit a building'), gear: T('Landing without gear'), hard: T('The landing was too hard') };
const PHASE_TEXT: Record<Phase, string> = { stand: T('At the stand'), taxi: T('Taxi'), hold: T('Holding point'), takeoff: T('Take-off'), climb: T('Climb'), cruise: T('Cruise'), descent: T('Descent'), approach: T('Approach'), rollout: T('Landing roll'), taxiin: T('Taxi to stand'), parked: T('Parked') };
const WARPS = [1, 2, 4, 8, 16, 32, 64, 128, 256];
/** Physics runs up to this many times faster; beyond it the aircraft is carried along its track. */
const REAL = 8;
const short = () => settings.get().shortFlights;
const kts = (m: number) => Math.round((m * MS_TO_KT) / 5) * 5;
const feet = (m: number) => { const s = String(Math.round((m * FT) / 100) * 100); return s.replace(/\B(?=(\d{3})+$)/g, '\u202f'); };

/** One civil flight, from the stand to the stand, or a free flight in any aircraft. */
export class AircraftSession extends Session {
  readonly sim: AircraftSim;
  /** Simplified aircraft systems and interactive cockpit, for the aircraft that have one. */
  readonly sys: AircraftSystems | null = null;
  readonly cockpit: CockpitApi | null = null;
  readonly auto: Autopilot;
  readonly model: AirlinerModel | FighterModel;
  readonly spec: AircraftSpec;
  readonly from: AirportInfo | null;
  /** Destination; null for a local flight. */
  readonly to: AirportInfo | null;
  readonly route: Route | null = null;
  readonly track: RouteTracker | null = null;
  readonly atc: Atc | null = null;
  readonly jet: boolean;
  /** Departure runway end. */
  end: RunwayEnd | null = null;
  private dep: Airport | null = null;
  /** Arrival runway, known once the destination is on the map. */
  land: Approach | null = null;
  arrival: Airport | null = null;
  phase: Phase = 'stand';
  readonly cruise: number;
  private aprons: Apron[] = [];
  private life: StreetLife | null = null;
  private trails: Trail[] = [];
  private smoke: Trail | null = null;
  smokeOn = false;
  private ribbon: PathRibbon;
  private beacon: Beacon;
  taxi: { x: number; z: number; s: number }[] = [];
  private taxiS = 0;
  private stand: Stand | null = null;
  lights = true;
  private crashT = 0;
  /** Fire, smoke, debris and fallen buildings left by a crash. */
  private wreck: CrashFx;
  /** Velocity on the last frame before a crash: the impact itself has already slowed the aircraft down. */
  private preVel = new Vector3();
  private exploded = false;
  /** Where the aircraft blew up: the camera stays on it while the fire burns. */
  private blast = { x: 0, y: 0, z: 0, qx: 0, qy: 0, qz: 0, qw: 1 };
  private tick = 0;
  warp = 1;
  /** Values chosen by the pilot on the autopilot panel; null = managed by the flight computer. */
  private spdSel: number | null = null;
  private altSel: number | null = null;
  private stick = 0;
  private hoverT = 0;
  private terrainT = 0;
  private terrainMin = 0;
  private wx = false;
  private low = false;
  // Flight record for the score
  landing: { vs: number; lat: number; dist: number; onRunway: boolean; at: Airport | null } | null = null;
  private landT = 0;
  private bad = { overspeed: 0, stall: 0, bank: 0, g: 0, taxi: 0, off: 0 };
  private maxMach = 0;
  private maxG = 1;
  private maxKt = 0;
  private dist = 0;
  private flown = 0;
  private hold = 0;
  private adviceT = 0;
  private boom = false;
  private airborne = false;
  private counted = false;
  private left = 0;
  private toDescent = 999;
  /** Short flights: the game sets the speed of time by itself, until the pilot takes it over for the current phase. */
  private paceT = 0;
  private paceHand: Phase | null = null;
  private cruiseK = 0;
  private paced = false;
  private readonly fuel0: number;
  private readonly qt = new Quaternion();

  constructor(stage: Stage, earth: Earth, cfg: LaunchConfig, spot: Snapshot | null) {
    super(stage, earth, cfg);
    const { scene } = stage, W = earth.world, G = earth.ground, s = (this.spec = this.def.spec), F = W.frame;
    this.jet = isFighter(this.def);
    this.from = airportBy(cfg.from);
    const to = airportBy(cfg.to);
    this.to = this.from && to !== this.from ? to : null;
    if (this.to) {
      this.route = buildRoute(this.from!, this.to, undefined, s.range);
      this.track = new RouteTracker(this.route);
      if (spot) this.track.locate(spot);
      earth.destination = this.to.world;
    }
    this.cruise = this.to ? cruiseAltitude(s, this.from!, this.to, (a, b) => earth.elevation(a, b)) : roundFt((this.from?.elev ?? F.level) + (this.jet ? 1500 : 900));
    this.dep = W.airports.find((a) => a.def.icao === cfg.from) ?? (this.from ? null : (W.airports[0] ?? null));
    if (this.dep) this.end = this.pickDeparture(this.dep);
    this.arrive(W);

    // --- starting position
    const e = this.end, start = spot && !spot.ground ? 'air' : cfg.start === 'final' && this.land ? 'final' : e ? cfg.start : 'air';
    let x = 0, z = 0, h = 0, y: number | null = null, sp = 0, keep: number | null = null, gamma = 0;
    if (e) { x = e.x + Math.sin(e.heading) * 45; z = e.z + Math.cos(e.heading) * 45; h = e.heading; }
    if (start === 'stand' && this.dep && e) {
      const D = this.dep, st = D.bestStand(x, z, s.span, (q) => D.taxiRoute(q.x - Math.sin(q.heading) * 60, q.z - Math.cos(q.heading) * 60, e))?.stand;
      if (st) {
        keep = this.dep.stands.indexOf(st);
        // Pushback is done: the nose already points along the taxiway
        const r = this.path(this.dep.taxiRoute(st.x - Math.sin(st.heading) * 60, st.z - Math.cos(st.heading) * 60, e)), a = r[0], b = r[Math.min(1, r.length - 1)];
        x = a.x; z = a.z; h = r.length > 1 ? Math.atan2(b.x - a.x, b.z - a.z) : h;
        this.taxi = r;
      }
    } else if (start === 'final' && this.land) {
      const L = this.land, d = s.cls === 'light' ? 6500 : 13000;
      this.phase = 'approach';
      if (this.track) this.track.leg = this.route!.fixes.length - 1;
      x = L.x - Math.sin(L.heading) * d; z = L.z - Math.cos(L.heading) * d; h = L.heading; sp = s.vApproach * 1.4; gamma = -0.052;
      y = Math.max(L.y + (d + 300) * 0.0524, Math.max(G(x, z), 0) + 150) + s.gearHeight;
    } else if (start === 'air' || start === 'final') {
      if (spot) { x = F.x(spot.lon); z = F.z(spot.lat); h = spot.heading; sp = Math.max(spot.speed, s.vRotate * 1.5); y = Math.max(spot.alt - F.level, G(x, z) + 250) + s.gearHeight; }
      else { x += Math.sin(h) * -6000; z += Math.cos(h) * -6000; sp = this.jet ? 190 : Math.min(130, s.cruise * 0.8); y = Math.max(G(x, z), 0) + (this.jet ? 1300 : 900); }
      this.phase = 'climb';
    }
    const need = this.to ? tripFuel(s, start === 'final' ? 60 : this.route!.km * 1.03) : null;
    this.sim = new AircraftSim(this.ph, s, G, x, y, z, h, sp, spot?.fuel ? spot.fuel : need ? need.total : s.tank * (this.jet ? 0.8 : 0.4));
    const S = this.sim;
    this.fuel0 = S.fuel;
    S.level = F.level;
    S.assist = settings.get().assist;
    this.auto = new Autopilot(S);
    this.auto.alt = this.cruise;
    if (y === null) {
      if (start === 'runway' || spot) { S.enginesOn(); S.flapIndex = 1; S.flaps = 1 / s.flapSteps; this.phase = 'hold'; }
    } else { S.place(x, y, z, h, sp, gamma); S.throttle = start === 'final' ? 0.35 : 0.62; S.n1.fill(0.22 + 0.78 * S.throttle); this.airborne = true; }
    this.beamSet();

    // --- radio
    if (this.from && !this.jet && (!spot || spot.ground)) {
      const liv = cfg.livery in CALLSIGNS ? cfg.livery : 'house', dst = this.to ?? this.from;
      (this as { atc: Atc | null }).atc = new Atc({
        from: this.from, to: dst, km: this.route?.km ?? 0, call: { name: CALLSIGNS[liv], num: flightNumber(cfg.from, cfg.to, cfg.vehicleId) }, start,
        runway: () => this.end?.name ?? '', arrival: () => this.land?.name ?? '', cruise: this.cruise, approachAlt: () => this.approachAlt(), weather: () => stage.weather,
        auto: () => settings.get().atcAuto, tune: () => settings.get().atcAuto || S.assist !== 'advanced',
        speak: (say, who, kind) => audio.radio(say, who, kind, this.rig.mode === 'cockpit'), talking: () => audio.radioBusy,
        show: (who, text, mine) => radio.set((r) => ({ lines: [...r.lines.slice(-11), { id: Date.now() + Math.random(), who, text, mine }] })),
        cleared: () => undefined, fault: (t) => toast(t, 'bad'),
      });
    }

    // --- what is seen
    this.model = this.jet ? new FighterModel(scene, stage.mats, this.def) : new AirlinerModel(scene, stage.mats, this.def, 'player', cfg.livery);
    this.rig.modes = this.model.modes;
    if (!this.rig.modes.includes(this.rig.mode)) this.rig.setMode('chase');
    // --- interactive cockpit and its simplified systems
    const fam = FAMILY[this.def.id], ck = this.model.interactive ?? null;
    if (fam && ck) {
      this.cockpit = ck;
      this.sys = new AircraftSystems(fam, s);
      this.sys.prepare(S.anyRunning ? 'running' : 'ready');
      ck.connect(this.bus());
    }
    this.dress(W, keep);
    this.trails = [1, -1].map(() => new Trail(scene, 90, 1.6, this.jet ? 0.1 : 0.12, this.jet ? 0.7 : 0.9, [0.95, 0.96, 1, this.jet ? 0.55 : 0.4], 0.03));
    if (this.jet) this.smoke = new Trail(scene, 260, 14, 0.7, 5, [1, 0.72, 0.42, 0.75], 0.07);
    this.ribbon = new PathRibbon(scene, 46, 1.5, [1, 0.66, 0.14, 0.75], 420);
    this.beacon = new Beacon(scene, 9, 60, [1, 0.66, 0.14, 0.4]);
    this.wreck = new CrashFx(scene, stage.mats, earth.ground, stage.q.level === 'low');

    S.onEvent = (k, ev) => this.event(k, ev);
    this.ph.onStep = (dt) => { S.step(dt); if ((this.tick++ & 1) === 0) this.auto.update(dt * 2); S.burn(dt); };
    this.ph.onAfterStep = () => S.after();
    this.ph.onImpact = (i) => { if (!S.crashed && i.kind !== 'terrain' && S.speed > 6 && i.force > S.mass * 12) S.crash('building'); };
    earth.onMove = (dx, dy, dz) => { S.shift(dx, dy, dz, G); this.rig.shift(dx, dy, dz); this.puffs.clear(); this.wreck.shift(dx, dy, dz); this.blast.x += dx; this.blast.y += dy; this.blast.z += dz; for (const t of this.trails) t.clear(); this.smoke?.clear(); this.land = null; this.arrival = null; this.stand = null; live.target = null; };
    earth.onWorld = (w) => { this.wreck.reset(); this.ph.setWorld(w); this.decks(w); S.level = w.frame.level; this.dep = null; this.arrive(w); this.beamSet(); this.dress(w, null); };
    input.setContext('aircraft');
    input.grab = this.cockpit ? { down: (x, y, b) => this.rig.mode === 'cockpit' && this.cockpit!.down(x, y, b), move: (dx, dy, x, y) => this.cockpit!.move(dx, dy, x, y), up: (x, y, c) => this.cockpit!.up(x, y, c), wheel: (x, y, d) => this.rig.mode === 'cockpit' && this.cockpit!.wheel(x, y, d) } : null;
    input.onCanvasClick = null;
    audio.setVehicle(this.def);
    Object.assign(live, { route: this.route, from: this.from?.city ?? '', to: this.to?.city ?? '', cruise: this.cruise });
    this.steps = this.objectives();
    S.interpolate(1);
    this.navigate(0);
    this.pose();
    if (!this.steps.length) mission.set({ title: T('Free flight'), text: '', hint: '' });
  }

  // ------------------------------------------------------------ airports
  /** Take-off into the wind, away from high ground, from a runway long enough. */
  private pickDeparture(a: Airport): RunwayEnd {
    const G = this.earth.ground, w = atmo.wind, ok = this.from ? usableRunways(this.spec, this.from).flatMap((r) => r.n.split('/')) : [], L = a.ends.filter((e) => ok.includes(e.name));
    const cost = (e: RunwayEnd) => {
      let hit = 0;
      for (let d = 1500; d < 9000; d += 500) hit = Math.max(hit, G(e.x + Math.sin(e.heading) * (e.length + d), e.z + Math.cos(e.heading) * (e.length + d)) - a.def.y - 40 - d * 0.045);
      return (Math.sin(e.heading) * w.x + Math.cos(e.heading) * w.z) * 6 + hit * 2 - e.length * 0.004;
    };
    return [...(L.length ? L : a.ends)].sort((p, q) => cost(p) - cost(q))[0];
  }
  /** Chooses the landing runway as soon as the destination is on the map. */
  private arrive(w: World) {
    const info = this.to ?? this.from, a = w.airports.find((q) => q.def.icao === info?.icao) ?? (info ? null : (w.airports[0] ?? null));
    this.arrival = a;
    this.land = null;
    if (!a) return;
    const ok = info ? usableRunways(this.spec, info).flatMap((r) => r.n.split('/')) : [], E = a.ends.filter((e) => ok.includes(e.name)), list = (E.length ? E : a.ends).map((e) => planApproach(e, a.def.y, this.spec, this.earth.ground));
    this.land = rankApproaches(list, atmo.wind, this.spec.runway * 0.8, this.spec.width)[0];
    live.arrival = this.land.name;
  }
  private beamSet() {
    const L = this.land;
    this.auto.beam = L ? { x: L.x, z: L.z, y: L.y, heading: L.heading, length: L.length } : null;
  }
  /** Parked aircraft and vehicles around the airports of the present map. */
  private dress(w: World, keep: number | null) {
    for (const a of this.aprons) a.dispose();
    this.aprons = [];
    this.life?.dispose();
    this.life = w.roads ? new StreetLife(this.stage, w) : null;
    if (this.sim.agl < 900) this.life?.prepare();
    const q = this.stage.q.level, max = q === 'low' ? 2 : q === 'medium' ? 4 : 6;
    for (const a of w.airports) {
      let k = a === this.dep ? keep : null, way: { x: number; z: number }[] = a === this.dep ? this.taxi : [];
      if (a === this.arrival && k === null) {
        const L = this.land ?? a.ends[0], h = L.heading, b = a.bestStand(L.x, L.z, this.spec.span, a.waysIn(L.x + Math.sin(h) * 1300, L.z + Math.cos(h) * 1300, h));
        this.stand = b?.stand ?? null;
        way = b?.way ?? [];
        if (this.stand) k = a.stands.indexOf(this.stand);
      }
      const p = new Apron(this.stage.scene, this.stage.mats, a, max, k, way, this.spec.span / 2, w);
      this.aprons.push(p);
      for (const o of p.solids) this.ph.box(o.x, o.y, o.z, o.w, o.h, o.d, o.ang, 'building');
    }
  }
  /** Rounded corners so that long aircraft can follow the line. */
  private path(p: { x: number; z: number }[]) {
    const o: { x: number; z: number; s: number }[] = [], push = (x: number, z: number) => { const l = o[o.length - 1]; if (!l || Math.hypot(l.x - x, l.z - z) > 0.5) o.push({ x, z, s: l ? l.s + Math.hypot(l.x - x, l.z - z) : 0 }); };
    p.forEach((q, i) => {
      const a = p[i - 1], b = p[i + 1];
      if (!a || !b) return push(q.x, q.z);
      const la = Math.hypot(a.x - q.x, a.z - q.z), lb = Math.hypot(b.x - q.x, b.z - q.z), r = Math.min(30, la * 0.45, lb * 0.45);
      if (r < 0.5) return push(q.x, q.z);
      const ax = q.x + ((a.x - q.x) / la) * r, az = q.z + ((a.z - q.z) / la) * r, bx = q.x + ((b.x - q.x) / lb) * r, bz = q.z + ((b.z - q.z) / lb) * r;
      for (let k = 0; k <= 5; k++) { const t = k / 5, u = 1 - t; push(u * u * ax + 2 * u * t * q.x + t * t * bx, u * u * az + 2 * u * t * q.z + t * t * bz); }
    });
    return o;
  }
  private pathAt(s: number) {
    const R = this.taxi;
    let i = 0;
    while (i + 2 < R.length && R[i + 1].s < s) i++;
    const a = R[i], b = R[i + 1] ?? a, t = clamp01((s - a.s) / (b.s - a.s || 1));
    return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, heading: Math.atan2(b.x - a.x, b.z - a.z) };
  }
  private showPath() {
    this.taxiS = 0;
    const a = new Float32Array(this.taxi.length * 2);
    this.taxi.forEach((q, i) => { a[i * 2] = q.x; a[i * 2 + 1] = q.z; });
    live.path = a;
  }
  private hidePath() {
    live.path = null;
    this.ribbon.hide();
  }
  /** From the runway to the stand: leaves by the next exit ahead. */
  private pathToStand() {
    const A = this.arrival, st = this.stand, S = this.sim, p = S.pose;
    if (!A || !st) return;
    this.taxi = this.path(A.waysIn(p.x, p.z, S.heading)(st) ?? [{ x: p.x, z: p.z }, { x: st.x, z: st.z }]);
    this.showPath();
  }
  private along(e: { x: number; z: number; heading: number }) {
    const p = this.sim.pose, s = Math.sin(e.heading), c = Math.cos(e.heading), dx = p.x - e.x, dz = p.z - e.z;
    return { v: dx * s + dz * c, lat: dx * c - dz * s };
  }
  /** Metres above the sea at which the approach is joined. */
  private approachAlt() {
    return this.land ? roundFt(this.land.alt + this.sim.level, 100) : roundFt((this.to ?? this.from)!.elev + 1500, 500);
  }

  // ------------------------------------------------------------ objectives
  private objectives(): Step[] {
    const S = this.sim, s = this.spec, out: Step[] = [], up = () => S.agl > 40, given = (id: string) => !this.atc || settings.get().atcAuto || this.atc.given.has(id);
    if (!this.to) return out;
    const dst = this.to;
    if (this.phase !== 'approach' && !this.airborne) {
      if (!S.anyRunning) out.push({ text: s.engines > 1 ? T('Start the engines') : T('Start the engine'), hint: s.power === 'jet' ? T('The turbines take a few seconds to spool up.') : '', keys: ['engine'], done: () => S.running.every(Boolean) || up() });
      if (this.taxi.length > 1) {
        out.push({ text: T('Ask for taxi clearance'), hint: T('One key is enough: the radio is already on the right frequency.'), keys: ['radio'], done: () => given('taxi') || S.speed > 4 || up() });
        out.push({ text: T('Taxi to runway {0}', this.end!.name), hint: T('Release the parking brake, add a little thrust and steer along the arrows, below 30 kt.'), keys: ['parkingBrake', 'throttle', 'yaw', 'wheelBrake'], enter: () => this.showPath(), target: () => { const q = this.taxi[this.taxi.length - 1]; return q ? { x: q.x, y: this.dep!.def.y + 6, z: q.z, label: T('Runway {0}', this.end!.name) } : null; }, done: () => { const q = this.taxi[this.taxi.length - 1]; return !q || Math.hypot(S.pose.x - q.x, S.pose.z - q.z) < 42 || up(); }, leave: () => this.hidePath() });
      }
      out.push({ text: T('Line up on runway {0}', this.end!.name), hint: T('Wait for the take-off clearance, then align with the white dashes.'), keys: ['radio', 'yaw'], done: (dt) => { const a = this.along(this.end!); this.hold = Math.abs(a.lat) < 11 && angleTo(S.heading, this.end!.heading) < 0.16 && given('takeoff') ? this.hold + dt : 0; return this.hold > 0.5 || up(); } });
      out.push({ text: T('Full thrust'), hint: T('Keep straight with the rudder.'), keys: ['afterburner', 'parkingBrake', 'yaw'], done: () => (S.throttle > 0.85 && S.speed > 12 && !S.parkingBrake) || up() });
      out.push({ text: T('Rotate at {0} kt', kts(S.vRotate)), hint: T('Pull gently and hold about 10 degrees nose up.'), keys: ['pitch'], done: () => up() });
      if (!s.fixedGear) out.push({ text: T('Raise the landing gear'), keys: ['gear'], done: () => !S.gearDown || S.agl > 900 });
      out.push({ text: T('Retract the flaps'), hint: T('Above {0} kt, step by step.', kts(S.vRotate * 1.25)), keys: ['flapsUp'], done: () => S.flapIndex === 0 || this.phase === 'approach' });
      const long = this.route!.km > 280;
      out.push({ text: T('Follow the route to {0}', dst.city), hint: short() ? T('Autopilot on: the flight then goes fast by itself.') : long ? T('Autopilot on, then let time run faster in cruise.') : T('The autopilot can follow the line on the map.'), keys: long ? ['autopilot', 'warpUp'] : ['autopilot', 'pitch', 'roll'], done: () => this.toDescent < 0 || this.phase === 'approach' || !!this.landing });
    } else if (this.phase !== 'approach') out.push({ text: T('Follow the route to {0}', dst.city), hint: short() ? T('Autopilot on: the flight then goes fast by itself.') : T('Autopilot on, then let time run faster in cruise.'), keys: ['autopilot', 'warpUp'], done: () => this.toDescent < 0 || this.phase === 'approach' || !!this.landing });
    if (this.phase !== 'approach') {
      out.push({ text: T('Descend towards {0}', dst.city), hint: T('Reduce thrust and let the nose drop by three degrees.'), keys: ['throttle', 'pitch'], done: () => this.phase === 'approach' || !!this.landing });
      out.push({ text: T('Line up with the runway'), hint: T('Join the extended centre line. The approach mode does it for you.'), keys: ['approach', 'roll'], target: () => { const L = this.land; if (!L) return null; const d = L.dist * 0.8; return { x: L.x - Math.sin(L.heading) * d, y: Math.min(L.alt, L.y + (d + 300) * 0.0524), z: L.z - Math.cos(L.heading) * d, label: T('Final {0}', L.name) }; }, done: () => this.established || !!this.landing });
    }
    const line = () => { const L = this.land; return L ? { x: L.x + Math.sin(L.heading) * 300, y: L.y + 12, z: L.z + Math.cos(L.heading) * 300, label: T('Runway {0}', L.name) } : null; };
    out.push({ text: s.fixedGear ? T('Flaps down') : T('Gear and flaps down'), hint: T('Slow down towards {0} kt.', kts(S.vApproach * 1.08)), keys: s.fixedGear ? ['flapsDown', 'throttle'] : ['gear', 'flapsDown', 'throttle'], target: line, done: () => (S.gear > 0.95 && S.flapIndex >= Math.min(2, s.flapSteps)) || !!this.landing });
    out.push({ text: T('Land'), hint: T('Two white and two red lamps. Close the throttle over the threshold and raise the nose slightly.'), keys: ['pitch', 'throttle'], target: line, done: () => {
      const l = this.landing;
      if (!S.onGround || !l || this.landT < 0.6 || S.crashed) return false;
      if (l.onRunway && l.at?.def.icao === dst.icao) return true;
      if (this.mission) this.finish(false, l.onRunway ? T('Wrong airport: {0} was expected', dst.name) : T('Landed off the runway'));
      return false;
    } });
    out.push({ text: T('Slow down'), hint: this.jet || s.cls === 'light' ? '' : T('Spoilers with the throttle closed also open the thrust reversers.'), keys: ['spoilers', 'wheelBrake'], done: () => S.speed < 11 });
    this.success = T('Welcome to {0}', dst.city);
    // Short flights end on the runway, once the aircraft is slow
    if (short() && this.cfg.start !== 'stand') return out;
    out.push({ text: T('Taxi to the stand'), hint: T('Leave the runway and follow the arrows.'), keys: ['throttle', 'yaw', 'wheelBrake'], enter: () => { S.spoilersOut = false; this.pathToStand(); }, target: () => (this.stand ? { x: this.stand.x, y: this.arrival!.def.y + 5, z: this.stand.z, label: T('Stand') } : null), done: () => S.speed < 0.8 && (!this.stand || Math.hypot(S.pose.x - this.stand.x, S.pose.z - this.stand.z) < 40), leave: () => this.hidePath() });
    out.push({ text: T('Shut down the engines'), hint: T('Set the parking brake, then stop the engines.'), keys: ['parkingBrake', 'engine'], done: () => !S.anyRunning });
    return out;
  }

  // ------------------------------------------------------------ events
  private event(k: string, ev: unknown) {
    const p = this.sim.pose, S = this.sim;
    if (k === 'liftoff') this.airborne = true;
    if (k === 'touchdown') {
      const { vs } = ev as { vs: number };
      const hit = this.world.airports.flatMap((a) => a.ends.map((e) => ({ at: a, e, a: this.along(e) }))).filter((q) => q.a.v > -20 && q.a.v < q.e.length && Math.abs(q.a.lat) < q.e.width / 2 + 6 && angleTo(S.heading, q.e.heading) < 0.8)[0];
      // A light skip during the take-off run is not a landing
      if (this.flown < 20 && S.throttle > 0.5 && this.cfg.start !== 'final' && this.cfg.start !== 'air') { audio.play('touch'); this.airborne = this.flown > 6; return; }
      this.landing = { vs: Math.max(-vs, this.landing && this.landT < 4 ? this.landing.vs : 0), lat: hit ? Math.abs(hit.a.lat) : 99, dist: hit?.a.v ?? 9999, onRunway: !!hit, at: hit?.at ?? null };
      this.landT = 0;
      audio.play('touch');
      this.rig.shake(clamp(-vs / 6, 0.08, 1));
      if (settings.get().vibration) input.pads.rumble(clamp(-vs / 5, 0.15, 1), 0.4, 220);
      for (const w of [-1, 1]) { rot(this.qt, this.spec.mainX * w, -this.spec.gearHeight + 0.2, this.spec.mainZ, v); for (let i = 0; i < 9; i++) this.puffs.add(p.x + v.x, p.y + v.y, p.z + v.z, { vx: S.vel.x * 0.25, vy: 0.6, vz: S.vel.z * 0.25, spread: 1.4, col: [0.75, 0.75, 0.76], a: 0.42, s0: 0.5, s1: 3.6, life: 1.6 }); }
    }
    if (k === 'crash') {
      const r = (ev as { reason: keyof typeof CRASH_TEXT }).reason, wet = r === 'water';
      this.auto.disengage();
      this.setWarp(1);
      audio.at(wet ? 'splash' : 'crash', p.x, p.y, p.z, 1.6);
      if (!wet) audio.at('boom', p.x, p.y, p.z, 1);
      this.rig.shake(1);
      if (this.rig.mode !== 'cinematic') this.rig.setMode('chase');
      if (settings.get().vibration) input.pads.rumble(1, 1, 600);
      // Dust or spray; then fire, debris and whatever building was hit. Nobody is ever shown hurt.
      for (let i = 0; i < 90; i++) this.puffs.add(p.x, Math.max(p.y, 0), p.z, { vx: S.vel.x * 0.12, vy: 5 + Math.random() * 7, vz: S.vel.z * 0.12, spread: 14, col: wet ? [0.8, 0.86, 0.9] : [0.5, 0.42, 0.33], a: 0.5, s0: 1.5, s1: 13, life: 3.2, grav: wet ? 5 : 0.4 });
      addStats({ incidents: 1 });
      if (!wet) this.wreckage(r);
      this.crashT = this.exploded ? 6 : 3.2;
      if (this.mission) this.finish(false, CRASH_TEXT[r], 3);
      else toast(CRASH_TEXT[r], 'bad');
    }
  }

  /**
   * A fast impact, or any impact with the ground or a building, makes the aircraft explode; a slow one (gear up, too
   * hard a landing) leaves it smoking. A building that was hit comes down if the impact carried enough energy for its
   * size; towers of more than twelve floors and monuments only burn.
   */
  /** After an explosion the camera stays on the fire, not on the hidden wreck still sliding away. */
  protected aim(t: CameraTarget): CameraTarget {
    return this.exploded ? { ...t, pose: this.blast, pitch: 0, roll: 0, speed: 0, vx: 0, vy: 0, vz: 0 } : t;
  }
  private wreckage(reason: string) {
    const S = this.sim, p = S.pose, v = this.preVel, sp = v.length(), G = this.earth.ground;
    if (reason === 'building' || reason === 'terrain' || sp > 25) {
      this.wreck.explode(p.x, p.y, p.z, v.x, v.y, v.z, this.spec.length);
      this.model.root.setEnabled(false);
      this.exploded = true;
      Object.assign(this.blast, p);
    } else this.wreck.burn(p.x, G(p.x, p.z), p.z, 1.2, 0.45, 25);
    const B = this.world.buildings;
    // The nearest footprint within reach of the wing tips
    let hit: BuildingRec | null = null, best = this.spec.span / 2 + 4;
    B?.forNear(p.x, p.z, 80, (b) => {
      const c = Math.cos(b.ang), n = Math.sin(b.ang), dx = p.x - b.x, dz = p.z - b.z, e = Math.max(Math.abs(dx * c + dz * n) - b.w / 2, Math.abs(dz * c - dx * n) - b.d / 2, 0);
      if (e < best && p.y < G(b.x, b.z) + buildingHeight(b) + 5) { best = e; hit = b; }
    });
    const b = hit as BuildingRec | null;
    if (!b) { if (reason === 'building' && p.y > G(p.x, p.z) + 4) this.wreck.burn(p.x, p.y, p.z, 2.5, 0.9, 50); return; }
    const energy = 0.5 * S.mass * sp * sp, needed = 0.25e6 * ((b.w * b.d) / 50) * Math.pow(b.lv, 1.6);
    if (b.lv > 12 || energy < needed) { this.wreck.burn(p.x, Math.max(p.y, G(p.x, p.z)), p.z, 2.5, 0.9, 50); return; }
    const m = B!.destroy(b);
    this.ph.drop(b);
    if (m) this.wreck.collapse(m, b, v.x, v.z);
  }

  /** Puts the aircraft back: on the departure runway, on final approach, or in the air where it was. */
  recover() {
    const S = this.sim, s = this.spec, L = this.land, D = this.dep, p = S.pose, near = L ? Math.hypot(p.x - L.x, p.z - L.z) : 1e9;
    this.model.root.setEnabled(true);
    this.exploded = false;
    this.auto.disengage();
    this.setWarp(1);
    if (D && this.end && (this.flown < 90 || !this.to) && Math.hypot(p.x - D.cx, p.z - D.cz) < 40000) {
      const e = this.end;
      S.place(e.x + Math.sin(e.heading) * 45, null, e.z + Math.cos(e.heading) * 45, e.heading, 0);
      Object.assign(S, { throttle: 0, gearDown: true, gear: 1, flapIndex: 1, flaps: 1 / s.flapSteps, parkingBrake: true, spoilersOut: false });
      this.airborne = false;
    } else if (L && near < 60000) {
      const d = s.cls === 'light' ? 5500 : 11000;
      S.place(L.x - Math.sin(L.heading) * d, L.y + (d + 300) * 0.0524 + s.gearHeight, L.z - Math.cos(L.heading) * d, L.heading, S.vApproach * 1.35, -0.045);
      Object.assign(S, { throttle: 0.4, parkingBrake: false, spoilersOut: false });
    } else {
      S.place(p.x, Math.max(p.y, Math.max(this.earth.ground(p.x, p.z), -S.level) + 1500), p.z, this.track ? this.track.course(this.where()) : S.heading, Math.min(s.cruise * 0.8, 180));
      Object.assign(S, { throttle: 0.7, gearDown: !!s.fixedGear, gear: s.fixedGear ? 1 : 0, flapIndex: 0, flaps: 0, parkingBrake: false, spoilersOut: false });
    }
    S.fuel = Math.max(S.fuel, this.fuel0 * 0.25);
    S.enginesOn();
    if (S.throttle > 0) S.n1.fill(0.22 + 0.78 * S.throttle);
    S.reheatOn = false;
    this.landing = null;
    this.rig.cut();
    for (const t of this.trails) t.clear();
  }

  // ------------------------------------------------------------ navigation
  where(): LatLon {
    return this.earth.frame.ll(this.sim.pose.x, this.sim.pose.z);
  }
  get established() {
    const L = this.land, S = this.sim;
    if (!L || S.onGround) return false;
    const a = this.along(L);
    return a.v < 0 && a.v > -L.dist * 1.25 && Math.abs(Math.atan2(a.lat, 900 - a.v)) < 0.11 && angleTo(S.heading, L.heading) < 0.4;
  }

  private navigate(dt: number) {
    const S = this.sim, A = this.auto, p = S.pose, w = this.where(), L = this.land, gs = Math.max(Math.hypot(S.vel.x, S.vel.z), 1), dst = this.to ?? this.from;
    live.lat = w.lat; live.lon = w.lon; live.level = S.level;
    if (this.track && this.route) { this.track.update(w, gs / 1000); this.left = this.track.left(w); live.leg = this.track.leg; live.next = this.track.next.id; live.nextKm = gcKm(w, this.track.next); }
    else this.left = dst ? gcKm(w, dst) : 0;
    const desc = dst ? descentKm(Math.max(S.altitude, this.approachAlt()), dst.elev, this.spec) : 0;
    this.toDescent = this.to ? this.left - desc : 999;

    // --- where the flight stands
    const e = this.end, lined = !!e && !!this.dep && Math.abs(this.along(e).lat) < e.width / 2 + 4 && this.along(e).v > -80 && this.along(e).v < e.length && angleTo(S.heading, e.heading) < 0.6, last = this.taxi[this.taxi.length - 1], est = this.established;
    let ph: Phase = this.phase;
    if (S.onGround) {
      if (this.landing || (this.airborne && this.flown > 25)) ph = S.speed > (this.phase === 'taxiin' ? 22 : 12) ? 'rollout' : S.anyRunning ? 'taxiin' : 'parked';
      else ph = lined && S.speed > 14 && S.throttle > 0.6 ? 'takeoff' : lined || (last && Math.hypot(last.x - p.x, last.z - p.z) < 130) ? 'hold' : S.speed > 0.6 || this.phase === 'taxi' ? 'taxi' : 'stand';
    } else if (S.agl < 120 && !est && this.flown < 60) ph = 'takeoff';
    else if (this.to) {
      const near = this.left < ((L ? L.dist / 1000 : 14) * 1.35 + 8) * (this.phase === 'approach' ? 1.7 : 1);
      ph = est || (near && !!L && (this.toDescent < 4 || this.phase === 'approach')) ? 'approach' : this.toDescent < 0 || (this.phase === 'descent' && (this.toDescent < 12 || S.vs < 2)) ? 'descent' : S.altitude > this.cruise - 120 ? 'cruise' : 'climb';
    } else ph = est || A.appr ? 'approach' : S.altitude > A.alt - 120 ? 'cruise' : 'climb';
    this.phase = ph;
    live.phase = PHASE_TEXT[ph];

    // --- course: along the route, then onto the runway
    const join = L && (ph === 'approach' || A.appr) ? joinCourse(L, p.x, p.z, S.tas, S.heading) : null;
    A.track = S.onGround ? null : join ? join.course : this.track ? this.track.course(w) : null;
    live.course = A.track ?? S.heading;
    if (join) this.left = this.landing || est ? join.left / 1000 : Math.max(this.left * 0.2, join.left / 1000);
    live.left = this.left;
    live.done = this.route ? clamp01(1 - this.left / this.route.km) : 0;
    live.eta = S.onGround && !this.landing ? 0 : this.left / Math.max(gs / 1000, 0.02);
    live.wait = S.onGround ? 0 : this.wait();
    live.toDescent = this.toDescent;
    live.fuelAt = S.fuel - (S.flow > 0 && gs > 40 ? S.flow * live.eta : burnPerKm(this.spec) * this.left);
    live.clock = this.stage.hour;
    if (A.on) this.manage(dt, w);
    // Weather waiting at the other end
    if (this.mission?.arrival && !this.wx && this.route && this.airborne && this.left < Math.max(300, this.route.km * 0.3)) { this.wx = true; this.stage.changeWeather(this.mission.arrival, 60); }

    // --- radio
    const R = this.atc;
    if (R && dt > 0) {
      const home = !this.to && !est && !A.appr, k = this.to && !L ? Math.max(this.left, 96) : this.left;
      R.update(dt, { phase: ph, onGround: S.onGround, agl: S.agl, altitude: S.altitude, speed: S.speed, left: home ? 999 : k, toDescent: home ? 999 : this.to ? this.toDescent : 0, engines: S.running.every(Boolean), established: est, landed: !!this.landing });
      const o = R.options();
      live.call = o[0]?.label ?? '';
      live.freq = R.tuned.mhz; live.station = R.tuned.name; live.talking = R.speaking;
      if (radio.get().options.length !== o.length || radio.get().options[0]?.id !== o[0]?.id) radio.set({ options: o });
      // An approach that did not end on the ground starts again
      if (L && R.given.has('landing') && !S.onGround) { const a = this.along(L); if (S.agl < 90) this.low = true; if (this.low && a.v > 200 && S.agl > 120 && S.vs > 1) { this.low = false; this.landing = null; A.appr = false; R.goAround(this.approachAlt()); } }
    }
  }
  tuneTo(s: Station) {
    this.atc?.tuneTo(s);
  }

  /** Flight computer: altitude, speed and configuration while the autopilot flies. */
  private manage(dt: number, w: LatLon) {
    const S = this.sim, s = this.spec, A = this.auto, L = this.land, cleared = !this.atc || this.atc.given.has('descent') || this.atc.given.has('approach') || this.toDescent < -12 || !this.to, easy = S.assist === 'beginner';
    const down = this.to ? (this.phase === 'descent' && cleared) || this.phase === 'approach' : A.appr;
    // Lowest safe altitude over the ground ahead
    this.terrainT -= dt;
    if (this.terrainT <= 0) {
      this.terrainT = 1.5;
      let top = -1e4;
      for (let d = 0; d <= 16000; d += 1000) { const c = Math.atan2(S.vel.x, S.vel.z); top = Math.max(top, this.earth.ground(S.pose.x + Math.sin(c) * d, S.pose.z + Math.cos(c) * d)); }
      this.terrainMin = top + S.level + (this.phase === 'approach' ? 220 : 500);
    }
    if (this.altSel === null) { const held = this.atc && this.phase === 'descent' && this.toDescent > -12 && !this.atc.given.has('approach') ? this.atc.said : 0, t = Math.max(down ? Math.max(this.approachAlt(), held) : this.cruise, A.vert === 'GS' || A.vert === 'FLARE' ? 0 : this.terrainMin); if (Math.abs(t - A.alt) > 25) A.setAltitude(t); }
    // Speed for each part of the flight
    const u = s.cls === 'light' ? 0.42 : s.power === 'jet' ? 1 : 0.75, D = this.phase === 'approach' ? Math.min(this.left, live.left) : 999, va = S.vApproach;
    let sp = Math.min(s.vMax * 0.86, s.cruise * Math.exp(-s.cruiseAlt / 18400) * (s.power === 'jet' ? 1 : 1.04));
    if (D < 60 * u) sp = Math.min(sp, va * 1.75);
    if (D < 24 * u) sp = Math.min(sp, va * 1.45);
    if (S.flapIndex > 0) sp = Math.min(sp, va * (this.phase === 'climb' || this.phase === 'takeoff' ? 1.45 : 1.34));
    if (this.established && S.flapIndex >= 2 && D < 15 * u) sp = va * (S.gear > 0.9 && S.flapIndex === s.flapSteps ? 1.05 : 1.16);
    A.spd = this.spdSel ?? sp;
    if (!easy) return;
    // The co-pilot of the assisted profile also handles gear and flaps
    if (this.phase === 'climb' || this.phase === 'cruise') { if (S.gearDown && !s.fixedGear && S.agl > 40) { S.gearDown = false; audio.play('gearUp'); } if (S.flapIndex && S.ias > S.vRotate * 1.28) { S.flapIndex = 0; audio.play('flaps'); } }
    if (this.phase === 'approach' && L) {
      if (!A.appr && (!this.atc || this.atc.given.has('approach'))) { A.appr = true; toast(T('Approach mode armed')); }
      const flap = (n: number) => { if (S.flapIndex < n) { S.flapIndex = n; audio.play('flaps'); } };
      if (D < 26 * u && S.ias < va * 1.62) flap(1);
      if (this.established && D < 14 * u) { if (!S.gearDown) { S.gearDown = true; audio.play('gearDown'); } if (S.ias < va * 1.45) flap(2); }
      if (this.established && D < 11 * u && S.ias < va * 1.32) flap(s.flapSteps);
      if (S.speed > 40 && S.vs < 3 && S.altitude > A.alt + 500 && s.power === 'jet' && !this.established) S.spoilersOut = true; else if (S.spoilersOut && !S.onGround) S.spoilersOut = false;
    }
    // Air brakes in a long descent when the aircraft runs ahead of its speed
    if (this.phase === 'descent' && s.power === 'jet' && !this.jet) { const over = S.ias - A.speedNow(); if (over > 6 && S.vs < -4) S.spoilersOut = true; else if (over < 1.5 || S.vs > -2) S.spoilersOut = false; }
    void w;
  }

  // ------------------------------------------------------------ autopilot panel and time
  engage() {
    const S = this.sim, A = this.auto;
    if (A.on) { A.disengage(true); A.at = false; audio.play('warn'); toast(T('Autopilot off: you have control')); return; }
    if (S.onGround || S.crashed) return toast(T('The autopilot is available after take-off'), 'bad');
    this.altSel = this.to ? null : Math.max(roundFt(S.altitude, 100), S.altitude - S.agl + 150);
    this.spdSel = this.to ? null : Math.max(S.ias, S.vApproach * 1.3);
    if (this.altSel !== null) A.setAltitude(this.altSel);
    if (A.engage()) { audio.play('confirm'); toast(this.to ? T('Autopilot on: it follows the route') : T('Autopilot on: heading and altitude held'), 'good'); }
  }
  arm() {
    const S = this.sim, A = this.auto;
    if (A.appr) { A.appr = false; if (A.lat === 'LOC') A.lat = 'NAV'; if (A.vert === 'GS') A.vert = 'ALT'; return toast(T('Approach mode off')); }
    if (!this.land || S.onGround) return toast(T('Approach mode: come closer to the destination first'), 'bad');
    if (!A.on) this.engage();
    if (!A.on) return;
    A.appr = true;
    A.lat = 'NAV';
    this.altSel = this.spdSel = null;
    toast(T('Approach mode armed: automatic landing on runway {0}', this.land.name), 'good');
  }
  /** Turns a knob of the autopilot panel. */
  knob(k: 'hdg' | 'alt' | 'spd' | 'vs', d: number) {
    const A = this.auto, S = this.sim;
    if (!A.on) { this.engage(); if (!A.on) return; }
    if (k === 'hdg') { if (A.lat !== 'HDG') A.hdg = S.heading; A.lat = 'HDG'; A.hdg = (((Math.round((A.hdg * 180) / Math.PI / 5) * 5 + d * 5) * Math.PI) / 180 + Math.PI * 2) % (Math.PI * 2); }
    else if (k === 'alt') { this.altSel = clamp(roundFt((this.altSel ?? A.alt) + (d * 500) / FT, 500), 0, this.spec.ceiling); A.setAltitude(this.altSel); }
    else if (k === 'spd') { this.spdSel = clamp((Math.round(((this.spdSel ?? A.spd) * MS_TO_KT) / 5) * 5 + d * 5) / MS_TO_KT, S.vApproach, this.spec.vMax * 0.97); A.spd = this.spdSel; }
    else A.setVs((A.vert === 'VS' ? A.vs : S.vs) + d);
  }
  /** Back to the route, the planned altitude and the planned speed; or only the speed, or only the altitude. */
  managed(k?: 'spd' | 'alt') {
    if (k !== 'alt') this.spdSel = null;
    if (k !== 'spd') this.altSel = null;
    if (!k && this.auto.on && this.auto.track !== null) this.auto.lat = 'NAV';
  }
  private warpLimit() {
    const S = this.sim, A = this.auto;
    if (S.crashed || S.onGround || this.ending) return 1;
    if (!A.on) return S.agl > 300 ? 4 : 1;
    if (this.established) return A.landing || A.appr ? (S.agl > 170 ? 6 : S.agl > 80 ? 3 : 1) : 1;
    if (S.agl < 450) return S.vs > 1 && S.agl > 120 ? 4 : 2;
    if (this.phase === 'approach') return 10;
    if (!this.earth.real) return 4;
    // The city of arrival is still on its way: no point in being there first
    if (!this.earth.ready && this.to) { const k = this.left < 45 ? 1 : this.left < 90 ? 2 : this.left < 160 ? 5 : this.left < 320 ? 16 : 256; if (k < 256) return k; }
    return A.vert === 'ALT' && this.toDescent > 25 ? 256 : S.agl > 1500 ? 24 : 8;
  }
  /** Speed of time that keeps a flight short: quick in the empty hours, slower where the ground comes close. */
  private paceWant() {
    const S = this.sim, km = this.route?.km ?? 0, hop = km < 140;
    if (this.phase === 'cruise') {
      if (!this.cruiseK) this.cruiseK = clamp((this.toDescent * 1000) / Math.max(S.speed, 40) / cruiseWait(km), 4, 256);
      return this.toDescent < 25 ? Math.min(24, this.cruiseK) : this.cruiseK;
    }
    return this.phase === 'approach' ? 10 : hop || S.agl < 1500 ? 8 : 24;
  }
  private pace(dt: number) {
    if (!short() || !this.to) return;
    if (this.paceHand) { if (this.paceHand === this.phase) return; this.paceHand = null; }
    const want = this.auto.on ? Math.min(this.warpLimit(), this.paceWant()) : 1;
    if (want < this.warp) { this.setWarp(want); return; }
    this.paceT -= dt;
    if (this.paceT > 0 || want <= this.warp) return;
    this.paceT = 0.45;
    this.setWarp(Math.min(want, this.warp * 2));
    if (!this.paced) { this.paced = true; toast(T('Short flight: time runs faster by itself, and slows down for the landing'), 'good'); }
  }
  /** Seconds the player still has to wait before the landing, at the present speed of time. */
  private wait() {
    if (!short() || !this.auto.on) return live.eta / Math.max(1, this.warp);
    const v = Math.max(this.sim.speed, 40), s = this.spec, hop = (this.route?.km ?? 0) < 140, near = Math.min(this.left, s.power === 'jet' ? 30 : 14), desc = Math.max(0, this.left - Math.max(this.toDescent, 0) - near), far = Math.max(0, this.toDescent), k = hop ? 8 : 24;
    return (far * 1000) / v / (this.cruiseK || clamp((far * 1000) / v / cruiseWait(this.route?.km ?? 0), 4, 256)) + (desc * 1000) / v / k + (near * 1000) / (s.vApproach * 1.25) / 4;
  }
  setWarp(k: number) {
    const m = this.warpLimit();
    this.warp = Math.max(1, Math.min(m, k));
    live.warp = this.warp;
  }
  stepWarp(d: number) {
    const w = this.warp, n = d > 0 ? (WARPS.find((q) => q > w + 0.01) ?? 256) : ([...WARPS].reverse().find((q) => q < w - 0.01) ?? 1), m = this.warpLimit();
    this.paceHand = this.phase;
    if (n > m) toast(this.auto.on ? T('Time cannot run faster here') : T('Switch the autopilot on to speed up time'), 'bad');
    else audio.play('tick');
    this.setWarp(n);
  }
  get canSkip() {
    const S = this.sim;
    return !!this.to && this.earth.real && !S.onGround && !S.crashed && S.agl > 900 && S.anyRunning && this.toDescent > 60 && !this.ending;
  }
  /** Jumps to a point shortly before the descent: fuel, clock and logbook follow. */
  skip() {
    if (!this.canSkip || !this.track) return;
    const S = this.sim, s = this.spec, before = this.left, desc = descentKm(this.cruise, this.to!.elev, s), km = this.route!.km - desc - 22, q = this.track.at(km), F = this.earth.frame;
    live.fade = 1;
    this.setWarp(1);
    const lvl = S.level, alt = this.cruise, x = F.x(q.lon), z = F.z(q.lat);
    S.place(x, alt - lvl + s.gearHeight, z, S.heading, s.cruise);
    Object.assign(S, { gearDown: !!s.fixedGear, gear: s.fixedGear ? 1 : 0, flapIndex: 0, flaps: 0, spoilersOut: false });
    this.track.leg = 1;
    this.track.locate(q);
    this.earth.follow(x, z, 1);
    S.slew(wrapPi(this.track.course(this.where()) - S.heading));
    this.left = this.track.left(this.where());
    const flown = Math.max(0, before - this.left), sec = (flown * 1000) / s.cruise;
    S.fuel = Math.max(s.tank * 0.02, S.fuel - burnPerKm(s, S.mass) * flown);
    this.stage.passTime(sec, q.lat, q.lon);
    this.dist += flown * 1000;
    this.flown += sec;
    this.altSel = this.spdSel = null;
    this.auto.alt = this.cruise;
    S.throttle = 0.7;
    S.n1.fill(0.8);
    if (!this.auto.on) this.auto.engage('NAV'); else { this.auto.lat = 'NAV'; }
    this.auto.vert = 'ALT';
    this.rig.cut();
    for (const t of this.trails) t.clear();
    toast(T('{0} km flown. The descent begins soon', Math.round(flown)), 'good');
  }

  // ------------------------------------------------------------ frame
  protected simulate(dt: number) {
    const S = this.sim, I = input, c = S.c, st = settings.get(), A = this.auto, inv = st.invertPitch ? -1 : 1;
    c.pitch = I.axis('pitch') * inv; c.roll = I.axis('roll'); c.yaw = I.axis('yaw'); c.throttleRate = I.axis('throttle'); c.brake = I.axis('wheelBrake');
    S.sensitivity = st.sensitivity;
    if (Math.abs(c.throttleRate) > 0.05) { I.lever = null; if (A.at && !A.landing) this.spdSel = clamp((this.spdSel ?? A.spd) + c.throttleRate * dt * 9, S.vApproach, this.spec.vMax * 0.97); }
    if (A.at) c.throttleRate = 0;
    else if (I.lever !== null && !S.crashed) S.throttle = approach(S.throttle, I.lever, dt * 2.2);
    if (!S.crashed) this.buttons();
    if (this.sys) {
      this.sys.update(dt, S);
      c.brake = Math.max(c.brake, this.sys.autoBrake);
      if (this.sys.notice === 'protect') toast(T('Beginner assistance: the engines stay on in flight'), 'bad');
      this.sys.notice = '';
    }
    // A firm push on the stick takes the aircraft back from the autopilot
    this.stick = A.on && !S.onGround && Math.max(Math.abs(c.pitch), Math.abs(c.roll)) > 0.6 ? this.stick + dt : 0;
    if (this.stick > 0.3) { this.stick = 0; this.engage(); }
    this.pace(dt);
    if (this.warp > this.warpLimit()) this.setWarp(this.warp);
    live.warpMax = this.warpLimit();

    const k = this.warp, pk = Math.min(k, REAL), far = k - pk;
    this.ph.advance(dt * pk, 0.1 * pk);
    if (far > 0) {
      const V = dt * far, turn = wrapPi(live.course - Math.atan2(S.vel.x, S.vel.z));
      if (A.lat === 'NAV' && Math.abs(turn) < 1.2) S.slew(turn * Math.min(1, V * 0.6));
      // A steady climb or descent goes on at the same rate, never past the altitude held by the autopilot
      const up = A.vert === 'ALT' || A.vert === 'GS' || S.agl < 900 ? 0 : S.vel.y * V, gap = A.alt - S.altitude, dy = up * gap > 0 ? Math.sign(up) * Math.min(Math.abs(up), Math.max(0, Math.abs(gap) - 90)) : 0;
      S.shift(S.vel.x * V, dy, S.vel.z * V);
      S.burn(V);
      this.dist += S.speed * V;
      this.flown += V;
      for (const t of this.trails) t.clear();
      this.rig.shift(S.vel.x * V, dy, S.vel.z * V);
    }
    S.interpolate(this.ph.alpha);
    this.earth.follow(S.pose.x, S.pose.z, dt);
    this.pose();
    const p = S.pose, w = this.where();
    this.stage.passTime(dt * k, w.lat, w.lon);
    this.navigate(dt * Math.min(k, 4));
    if (S.agl < 260) this.ph.stream(p.x, p.z, 230);
    if (this.crashT > 0 && !this.mission) { this.crashT -= dt; if (this.crashT <= 0) this.recover(); }
    live.fade = Math.max(0, live.fade - dt * 0.7);
    live.skip = this.canSkip;

    // --- flight record
    const kt = S.ias * MS_TO_KT, D = dt * pk;
    this.landT += D;
    // A bounce belongs to the same landing; a real climb-out ends it
    if (this.landing && !S.onGround && S.agl > 12) this.landing = null;
    this.dist += S.speed * D;
    if (!S.onGround) this.flown += D;
    this.maxKt = Math.max(this.maxKt, kt);
    this.maxMach = Math.max(this.maxMach, S.mach);
    if (!S.onGround && !S.crashed) this.maxG = Math.max(this.maxG, S.g);
    if (!S.crashed) {
      const b = this.bad;
      if (S.overspeed) b.overspeed += D;
      if (S.stalled) b.stall += D;
      if (!this.jet && Math.abs(S.rollAng) > 0.7) b.bank += D;
      if (!this.jet && (S.g > 1.9 || S.g < 0.2) && !S.onGround) b.g += D;
      if (S.onGround && live.path && S.speed > 16.5) b.taxi += D;
      if (this.track && (this.phase === 'climb' || this.phase === 'cruise') && S.agl > 1200 && Math.abs(wrapPi(live.course - Math.atan2(S.vel.x, S.vel.z))) > 0.5) b.off += D;
    }
    if (S.mach > 1 && !this.boom) { this.boom = true; this.rig.shake(0.35); audio.play('success'); } else if (S.mach < 0.94) this.boom = false;

    // --- effects
    if (!S.crashed) this.preVel.set(S.vel.x, S.vel.y, S.vel.z);
    this.wreck.update(dt);
    const vap = S.crashed ? 0 : this.jet ? smoothstep(3, 6.5, S.g) * 0.9 : smoothstep(1.25, 1.8, S.g) * 0.4 + (atmo.wetness > 0.5 && !S.onGround && S.agl < 900 && S.ias > 60 ? 0.35 : 0), high = smoothstep(7600, 9200, S.altitude) * 0.8 * (S.anyRunning && this.spec.power === 'jet' ? 1 : 0), tip = this.model.wingTip;
    this.trails.forEach((t, i) => { const q = high > vap && !this.jet ? 0.32 : 1; rot(this.qt, tip[0] * (i ? -1 : 1) * q, tip[1], tip[2] - (q < 1 ? 4 : 0), v); t.update(dt, p.x + v.x, p.y + v.y, p.z + v.z, far > 0 ? 0 : Math.max(vap, high)); });
    if (this.smoke) { rot(this.qt, 0, 0, -this.spec.length * 0.52, v); this.smoke.update(dt, p.x + v.x, p.y + v.y, p.z + v.z, this.smokeOn && !S.crashed && S.speed > 30 ? 1 : 0); }
    if (S.onGround && atmo.wetness > 0.5 && S.speed > 12) for (let i = 0; i < 2; i++) if (Math.random() < dt * S.speed * 0.8) this.puffs.add(p.x + (Math.random() - 0.5) * 8, p.y - this.spec.gearHeight + 0.3, p.z + (Math.random() - 0.5) * 8, { vx: -S.vel.x * 0.1, vy: 1.6, vz: -S.vel.z * 0.1, spread: 1.6, col: [0.75, 0.79, 0.83], a: 0.25, s0: 0.5, s1: 3, life: 0.9 });
    this.stage.post.speedBlur = this.jet && this.rig.mode !== 'cockpit' ? smoothstep(170, 340, S.speed) * smoothstep(900, 60, S.agl) * 0.9 : 0;
    this.rig.rumble = (S.onGround ? clamp(S.speed / 70, 0, 1) * 0.75 : 0) + S.reheat * 0.6 + S.spoilers * clamp(S.ias / 200, 0, 1) * 0.35 + (S.stalled ? 1.2 : 0) + (S.overspeed ? 0.7 : 0) + atmo.turbulence * (S.onGround ? 0 : 0.25) + smoothstep(0.93, 1, S.mach) * smoothstep(1.08, 1.01, S.mach) * 1.2;
    if (st.vibration && (S.stalled || S.reheat > 0.9) && I.ui.get().lastDevice === 'gamepad' && Math.random() < dt * 4) input.pads.rumble(S.stalled ? 0.6 : 0.15, S.stalled ? 0.4 : 0.1, 120);

    // --- telemetry, model, lights
    S.telemetry(tel);
    A.telemetry(tel);
    tel.lights = this.lights;
    tel.lamps = this.sys?.lamps;
    if (this.sys) tel.lights = this.lights = this.sys.anyLight;
    tel.district = this.world.district(p.x, p.z);
    rot(this.qt, 0, -0.5, this.spec.length * 0.45, v);
    const lx = p.x + v.x, ly = p.y + v.y, lz = p.z + v.z;
    rot(this.qt, 0, -0.1, 1, v);
    this.setHeadlamp((this.sys ? this.sys.lamps.landing || this.sys.lamps.taxi : this.lights) && S.anyRunning && S.agl < 320, lx, ly, lz, v.x, v.y, v.z, 0.9, this.jet ? 2.4 : 3);
    this.model.update(dt, tel, { pitch: c.pitch, roll: c.roll, yaw: c.yaw });
    this.model.setView(this.rig.mode);
    this.stage.reading = this.rig.mode === 'cockpit';
    // Name of the cockpit control under the mouse
    this.hoverT -= dt;
    if (this.hoverT <= 0) { this.hoverT = 0.08; live.hover = this.rig.mode === 'cockpit' && I.pointer.on && !I.isDragging ? (this.model.pick(I.pointer.x, I.pointer.y) ?? '') : ''; }
    for (const a of this.aprons) a.update(dt);
    { const c = this.stage.camera.position; this.life?.update(Math.min(dt, 0.05), c.x, c.y, c.z, S.vel.x, S.vel.z); }
    this.guidance();
    this.ils();
    if (!this.to) this.advice(dt);
    live.warn = S.crashed ? '' : S.stalled ? T('STALL') : S.overspeed ? T('OVERSPEED') : !S.onGround && S.vs < -18 && S.agl < 400 && S.agl / -S.vs < 12 ? T('PULL UP') : !S.gearDown && !this.jet && S.agl < 210 && S.vs < -1 && S.throttle < 0.6 ? T('TOO LOW - GEAR') : !S.gearDown && this.jet && S.agl < 90 && S.ias < this.spec.vApproach * 1.25 ? T('GEAR') : S.fuel < burnPerKm(this.spec) * 60 && !S.endless ? T('LOW FUEL') : '';
    const E = this.world.extent, r = Math.max(Math.abs(p.x), Math.abs(p.z));
    if (r > E) { live.warn = T('TURN BACK'); if (r > E * 1.07 && !S.crashed) { S.place(p.x * 0.97, Math.max(p.y, 500), p.z * 0.97, Math.atan2(-p.x, -p.z), Math.max(S.speed, this.spec.vRotate * 1.4)); this.rig.cut(); toast(T('Edge of the map: heading reversed')); } }
  }

  private buttons() {
    const S = this.sim, I = input;
    if (I.pressed('gear') && !this.spec.fixedGear) {
      if (S.onGround) toast(T('Gear is locked on the ground'), 'bad');
      else { S.gearDown = !S.gearDown; audio.play(S.gearDown ? 'gearDown' : 'gearUp'); if (S.gearDown && S.ias > this.spec.vMax * 0.75) toast(T('Too fast for the gear: slow down'), 'bad'); }
    }
    const flapsOk = !this.sys || this.sys.canFlaps(S);
    if ((I.pressed('flapsDown') || I.pressed('flapsUp')) && !flapsOk) toast(T('Flaps: no electrical or hydraulic power'), 'bad');
    else {
      if (I.pressed('flapsDown') && S.flapIndex < this.spec.flapSteps) { S.flapIndex++; audio.play('flaps'); }
      if (I.pressed('flapsUp') && S.flapIndex > 0) { S.flapIndex--; audio.play('flaps'); }
    }
    if (I.pressed('spoilers')) { S.spoilersOut = !S.spoilersOut; audio.play('switch'); }
    if (I.pressed('afterburner')) {
      if (this.spec.afterburner) { S.reheatOn = !S.reheatOn; if (S.reheatOn) { S.throttle = 1; if (S.anyRunning) this.rig.shake(0.22); } }
      else { S.throttle = S.throttle < 0.98 ? 1 : 0.65; I.lever = null; if (S.throttle === 1 && S.onGround && S.assist === 'beginner') S.parkingBrake = false; }
      audio.play('switch');
    }
    if (I.pressed('parkingBrake')) { S.parkingBrake = !S.parkingBrake; audio.play('switch'); }
    if (I.pressed('engine')) { if (S.onGround || !S.anyRunning) { this.sys?.keyStart(S, S.running.every(Boolean)); S.toggleEngines(); if (S.assist === 'beginner' && !this.airborne && S.flapIndex === 0) S.flapIndex = 1; } else toast(T('Engines cannot be shut down in flight'), 'bad'); audio.play('switch'); }
    if (I.pressed('lights')) { this.lights = !this.lights; this.sys?.allLights(this.lights); audio.play('switch'); }
    if (I.pressed('assist')) { const L: AssistLevel[] = ['beginner', 'realistic', 'advanced']; S.assist = L[(L.indexOf(S.assist) + 1) % 3]; settings.set({ assist: S.assist }); toast(T('Flight assistance: {0}', T(S.assist[0].toUpperCase() + S.assist.slice(1)))); }
    if (I.pressed('autopilot')) this.engage();
    if (I.pressed('approach')) this.arm();
    if (I.pressed('radio')) { if (this.atc && !this.atc.talk() && !this.atc.waiting && !this.atc.speaking) toast(T('Nothing to ask for now')); }
    if (I.pressed('comms')) ui.set((s) => ({ comms: !s.comms }));
    if (I.pressed('warpUp')) this.stepWarp(1);
    if (I.pressed('warpDown')) this.stepWarp(-1);
    if (I.pressed('skip')) this.skip();
    if (I.pressed('recover')) this.recover();
    if (I.pressed('lookBack') && this.smoke) this.smokeOn = !this.smokeOn;
  }

  private guidance() {
    const p = this.sim.pose;
    if (live.path && this.taxi.length > 1 && settings.get().showHints) {
      const y = (this.landing ? this.arrival : this.dep)?.def.y ?? 0;
      // Closest point ahead of the last known position
      let bs = this.taxiS, bd = 1e9;
      for (let s = Math.max(0, this.taxiS - 25); s < this.taxiS + 90; s += 3) { const q = this.pathAt(s), d = Math.hypot(q.x - p.x, q.z - p.z); if (d < bd) { bd = d; bs = s; } }
      this.taxiS = bs;
      const l = this.taxi[this.taxi.length - 1], s0 = Math.floor((bs + this.spec.nose + 3) / 4) * 4;
      this.ribbon.update(4, s0, (i) => { const s = s0 + i * 4; if (s > l.s) return null; const q = this.pathAt(s); return { x: q.x, y: y + 0.25, z: q.z, heading: q.heading }; });
      this.beacon.set(Math.hypot(l.x - p.x, l.z - p.z) > 30 ? { x: l.x, y, z: l.z } : null);
    } else this.beacon.set(null);
  }

  private ils() {
    const p = this.sim.pose, H = this.sim.heading;
    live.ils = false;
    live.papi = -1;
    live.rwy = '';
    if (this.sim.onGround || (this.jet && !this.sim.gearDown)) return;
    let best = 1e9;
    for (const a of this.world.airports) for (const e of a.ends) {
      const q = this.along(e), d = -q.v, mine = a === this.arrival && e.name === this.land?.name;
      if (d < -300 || d > 24000 || angleTo(H, e.heading) > 1.2 || Math.abs(q.lat) > 400 + d * 0.5 || (d + Math.abs(q.lat)) * (mine ? 0.5 : 1) > best) continue;
      best = (d + Math.abs(q.lat)) * (mine ? 0.5 : 1);
      const r = Math.max(d + 300, 60), h = p.y - this.spec.gearHeight - a.def.y;
      live.ils = true;
      live.rwy = e.name;
      live.loc = clamp(((Math.atan2(q.lat, d + 900) * 180) / Math.PI) / 1.1, -2.4, 2.4);
      live.gs = clamp(((Math.atan2(h, r) * 180) / Math.PI - 3) / 0.36, -2.4, 2.4);
      live.papi = d > 60 ? a.papi(e, p.x, p.y - this.spec.gearHeight * 0.5, p.z) : -1;
    }
  }

  /** Gentle prompts in a local flight for players who keep hints on. */
  private advice(dt: number) {
    this.adviceT -= dt;
    if (this.adviceT > 0) return;
    this.adviceT = 0.5;
    const S = this.sim, tip = (text: string, keys: string[] = []) => { const m = mission.get(); if (m.text !== text) mission.set({ title: T('Free flight'), step: 0, steps: 0, text, hint: '', keys: keys as never[] }); };
    if (!settings.get().showHints || S.crashed) return tip('');
    if (!S.anyRunning && !S.starting.some(Boolean)) return tip(T('Start the engines'), ['engine']);
    if (S.onGround && S.speed < 25) return tip(this.landing ? T('Welcome back. Taxi, or line up for another flight') : T('Full thrust to take off'), ['parkingBrake', 'afterburner', 'yaw']);
    if (S.onGround && !this.landing) return tip(T('Pull up at {0} kt', kts(S.vRotate)), ['pitch']);
    if (S.onGround) return tip(T('Brake'), ['spoilers', 'wheelBrake']);
    if (S.gearDown && !this.spec.fixedGear && S.agl > 40 && S.vs > 1) return tip(T('Gear up'), ['gear']);
    if (S.flapIndex && S.vs > 1 && S.ias > S.vRotate * 1.25) return tip(T('Retract the flaps'), ['flapsUp']);
    if (live.ils && S.agl < 700 && S.vs < -0.5 && !S.gearDown) return tip(T('Gear and flaps down for landing'), ['gear', 'flapsDown']);
    tip('');
  }

  protected scoreEnd(success: boolean) {
    const L = this.landing, S = this.sim, b = this.bad, s = this.spec;
    if (L && success) {
      this.addLine(T('Touchdown'), T('{0} ft/min', Math.round(L.vs * 196.85)), 200 * clamp01(1 - (L.vs - 1) / (this.jet ? 5 : 3.6)), 200);
      this.addLine(T('Centre line'), L.onRunway ? T('{0} m off', dec(L.lat, 1)) : T('Off the runway'), L.onRunway ? 150 * clamp01(1 - (L.lat - 1.5) / 15) : 0, 150);
      this.addLine(T('Touchdown zone'), L.onRunway ? T('{0} m from the threshold', Math.round(L.dist)) : '-', L.onRunway ? 150 * clamp01(1 - (Math.abs(L.dist - 400) - 250) / 900) : 0, 150);
    } else this.addLine(T('Landing'), T('Not completed'), 0, 500);
    const pen = b.overspeed * 12 + b.stall * 20 + b.bank * 14 + b.g * 20;
    this.addLine(T('Passenger comfort'), pen < 2 ? T('Smooth') : [b.overspeed > 1 && T('overspeed'), b.stall > 0.3 && T('stall'), b.bank > 1 && T('steep bank'), b.g > 0.5 && T('hard manoeuvres')].filter(Boolean).join(', ') || T('Good'), 220 - pen, 220);
    if (this.taxi.length > 1) this.addLine(T('Taxi discipline'), b.taxi > 1 ? T('{0} s above 30 kt', Math.round(b.taxi)) : T('Within the limit'), 100 - b.taxi * 8, 100);
    if (this.track && this.airborne && this.phase !== 'stand' && this.cfg.start !== 'final') this.addLine(T('Route'), b.off < 20 ? T('Held') : T('{0} off course', fmt(b.off)), 120 - b.off * 0.5, 120);
    if (this.atc) this.addLine(T('Radio'), this.atc.faults ? T('Missed calls: {0}', this.atc.faults) : T('All clearances respected'), 100 - this.atc.faults * 45, 100);
    if (this.mission?.fuel) { const r = tripFuel(s, 100).reserve; this.addLine(T('Fuel reserve'), T('{0} t left', dec(S.fuel / 1000, 1)), 140 * clamp01(S.fuel / (r * 0.8)), 140); }
    if (success && this.to) addStats({ flights: 1, passengers: Math.round(s.seats * 0.82), longest: this.route!.km });
  }

  private pose() {
    const p = this.sim.pose, r = this.model.root;
    r.position.set(p.x, p.y, p.z);
    (r.rotationQuaternion ??= new Quaternion()).set(p.qx, p.qy, p.qz, p.qw);
    this.qt.set(p.qx, p.qy, p.qz, p.qw);
  }
  protected target(): CameraTarget {
    const s = this.sim, m = this.model;
    return { jet: this.jet, pose: s.pose, heading: s.heading, pitch: s.pitchAng, roll: s.rollAng, speed: s.speed, vx: s.vel.x, vy: s.vel.y, vz: s.vel.z, size: m.size, height: this.spec.gearHeight * 1.5, eye: m.eye, eyePitch: m.eyePitch, eyeYaw: m.eyeYaw, eyeFov: m.eyeFov, wing: m.wing, gear: m.gear, onGround: s.onGround };
  }
  protected get wipers() { return this.cockpit?.wipers ?? 0; }
  /** Next seat or instrument view of the interactive cockpit. */
  protected seat(): boolean {
    const c = this.cockpit;
    if (this.rig.mode !== 'cockpit' || !c || c.views.length < 2) return false;
    const v = c.nextView();
    this.rig.look0();
    toast(T(v.label));
    return true;
  }
  /** COCKPIT_CONTROLS: what the cockpit may ask of the aircraft, through the same paths as the keys. */
  private bus(): CockpitBus {
    const S = this.sim, A = this.auto, sys = this.sys!;
    return {
      sys,
      press: (a) => input.press(a),
      knob: (k, d) => this.knob(k, d),
      throttle: (v) => { if (A.at) { A.at = false; toast(T('Autothrust off: manual thrust')); } input.lever = clamp01(v); },
      reheat: (on) => { if (!this.spec.afterburner || on === S.reheatOn) return; if (on) { input.lever = 1; S.throttle = 1; if (S.anyRunning) this.rig.shake(0.22); } S.reheatOn = on; audio.play('switch'); },
      flaps: (i) => {
        const n = clamp(Math.round(i), 0, this.spec.flapSteps);
        if (n === S.flapIndex) return;
        if (!sys.canFlaps(S)) { toast(T('Flaps: no electrical or hydraulic power'), 'bad'); return; }
        S.flapIndex = n; audio.play('flaps');
      },
      gear: (down) => { if (down !== S.gearDown) input.press('gear'); },
      speedBrake: (out) => { S.spoilersOut = out; },
      parkingBrake: (on) => { S.parkingBrake = on; },
      trim: (d) => S.trim(d),
      ap: {
        toggle: (lat) => { const h = A.hdg, was = A.on; this.engage(); if (A.on && !was) { if (lat) A.lat = lat === 'NAV' && A.track === null ? 'HDG' : lat; if (lat === 'HDG') A.hdg = h; } },
        bug: (k, v) => {
          if (k === 'hdg') A.hdg = ((v % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
          else if (k === 'alt') { this.altSel = clamp(v, 0, this.spec.ceiling); if (A.on) A.setAltitude(this.altSel); else A.alt = this.altSel; }
          else if (k === 'vs') A.vs = clamp(v, -20, 25);
          else { this.spdSel = clamp(v, S.vApproach, this.spec.vMax * 0.97); A.spd = this.spdSel; }
        },
        disconnect: () => { if (A.on) this.engage(); },
        autothrust: () => { A.at = !A.at; audio.play(A.at ? 'confirm' : 'warn'); },
        // The heading mode flies to the bug as it stands: the cockpit moves the bug itself
        lateral: (m) => { const h = A.hdg; if (!A.on) this.engage(); if (!A.on) return; A.lat = m === 'NAV' && A.track === null ? 'HDG' : m; if (A.lat === 'HDG') A.hdg = h; },
        vertical: (m) => { if (!A.on) this.engage(); if (!A.on) return; if (m === 'ALT') { this.altSel = roundFt(S.altitude, 100); A.setAltitude(this.altSel); A.vert = 'ALT'; } else if (m === 'VS') A.setVs(S.vs); else A.vert = 'FLCH'; },
        approach: () => this.arm(),
        managed: (k) => this.managed(k),
      },
      // Direct to a later fix: the tracker only ever moves forwards, as when a fix is passed
      route: { direct: (i) => { const tr = this.track, F = this.route?.fixes; if (!tr || !F || i <= tr.leg || i >= F.length) return false; tr.leg = i; return true; } },
      com: {
        tuned: () => this.atc?.tuned.mhz ?? 0,
        tune: (mhz) => { const st = this.atc?.stations.find((q) => Math.abs(q.mhz - mhz) < 0.003); if (st) this.tuneTo(st); return !!st; },
      },
      sound: (n) => audio.play(n),
      say: (text, bad) => toast(T(text), bad ? 'bad' : 'info'),
    };
  }
  protected surroundings(): Surroundings {
    const p = this.sim.pose, W = this.world, air = W.airports.some((q) => q.contains(p.x, p.z)), city = !air && W.density > 0.2 ? clamp01(W.density * 0.8) * (W.buildings ? 1 : 0.3) : 0.1;
    return { city, nature: 1 - city, water: this.sim.agl < 1500 && W.isWater(p.x, p.z) ? 1 : 0, agl: this.sim.agl, airport: air ? 1 : 0 };
  }
  protected sound(dt: number, t: CameraTarget) {
    const c = this.stage.camera, f = c.getDirection(FWD), u = c.getDirection(UP), k = this.rig.vel, S = this.sim, p = S.pose;
    audio.update(dt, { x: c.position.x, y: c.position.y, z: c.position.z, vx: k.x, vy: k.y, vz: k.z, fx: f.x, fy: f.y, fz: f.z, ux: u.x, uy: u.y, uz: u.z }, tel, this.rig.mode, this.surroundings(), { x: p.x, y: p.y, z: p.z, vx: t.vx, vy: t.vy, vz: t.vz }, { stall: S.stalled && !S.crashed, overspeed: S.overspeed && !S.crashed, gearWarn: live.warn.includes(T('GEAR')), reverse: S.reverse > 0.5, load: S.throttle });
  }
  protected flushStats() {
    const land = this.landing && this.landT > 1.5 && !this.counted && !this.sim.crashed && this.flown > 20;
    if (land) { this.counted = true; logLanding(this.landing!.at && airportBy(this.landing!.at.def.icao) ? this.landing!.at.def.icao : null, this.spec.cls); }
    if (!this.landing) this.counted = false;
    addStats({ [this.jet ? 'jetTime' : 'flightTime']: this.stat.time, playTime: this.stat.time, airKm: this.dist / 1000, topKt: this.maxKt, topMach: this.maxMach, maxG: this.maxG, ...(land ? { landings: 1, softest: Math.max(0.05, this.landing!.vs), night: atmo.night > 0.5 ? 1 : 0, storm: this.stage.weather === 'storm' ? 1 : 0 } : {}) });
    this.dist = 0;
    this.stat.time = 0;
  }
  snapshot(): Snapshot | null {
    const S = this.sim, w = this.where();
    return S.crashed || !this.earth.real ? null : { lat: w.lat, lon: w.lon, alt: S.altitude, heading: S.heading, speed: S.speed, ground: S.onGround, fuel: S.fuel };
  }
  focus() {
    return this.sim.pose;
  }
  dispose() {
    this.stage.reading = false;
    this.earth.onMove = null;
    this.earth.onWorld = null;
    input.onCanvasClick = null;
    input.grab = null;
    audio.hush();
    for (const a of this.aprons) a.dispose();
    this.life?.dispose();
    for (const t of this.trails) t.dispose();
    this.smoke?.dispose();
    this.wreck.dispose();
    this.ribbon.dispose();
    this.beacon.dispose();
    this.model.dispose();
    this.sim.dispose();
    this.stage.post.speedBlur = 0;
    super.dispose();
  }
}
export const fmt = (s: number) => (s >= 3600 ? `${Math.floor(s / 3600)} h ${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}` : `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`);
