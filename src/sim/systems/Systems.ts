import { approach, clamp, clamp01, damp } from '@/core/math';
import type { AssistLevel } from '@/core/types';
import type { AircraftSpec } from '@/vehicles/catalog';

/**
 * Simplified aircraft systems behind the interactive cockpits: electrical buses, fuel feed, engine start one engine at a
 * time, auxiliary power, hydraulics, bleed air, anti-ice, separate exterior lights, signs and crew alerts.
 *
 * The flight model is left as it is: the systems only start or stop engines through the public state of the
 * simulation (running / starting), refuse some commands without power, and feed the displays and the lamps.
 * With the Beginner assistance, everything that could stop an engine by mistake in flight is protected.
 */
export type Family = 'piston' | 'atr' | 'airbus' | 'boeing' | 'fighter';

/** What the systems need from the flight simulation; AircraftSim fits it. */
export interface SimLink {
  readonly s: AircraftSpec;
  running: boolean[];
  starting: number[];
  n1: number[];
  readonly fuel: number;
  readonly onGround: boolean;
  readonly crashed: boolean;
  readonly assist: AssistLevel;
  throttle: number;
  spoilersOut: boolean;
  readonly speed: number;
  readonly ias: number;
  readonly altitude: number;
  readonly agl: number;
  readonly gear: number;
  readonly vs: number;
  parkingBrake: boolean;
}

/** One line of the crew alerting: 0 memo (green), 1 advisory (white / cyan), 2 caution (amber), 3 warning (red). */
export interface Alert {
  id: string;
  text: string;
  level: 0 | 1 | 2 | 3;
}
export interface Lamps {
  nav: boolean;
  beacon: boolean;
  strobe: boolean;
  landing: boolean;
  taxi: boolean;
  logo: boolean;
  wing: boolean;
  turnoff: boolean;
}
/** Engine readings worked out from the simulation and the start sequence. */
export interface EngineData {
  /** Fan / gas generator speed 0..1 (N1, NH), core speed (N2), exhaust or turbine temperature °C, fuel flow kg/h. */
  n1: number;
  n2: number;
  egt: number;
  ff: number;
  oilP: number;
  oilT: number;
  /** Propeller engines: torque 0..1, propeller speed 0..1; piston: rpm and manifold pressure (inHg). */
  tq: number;
  np: number;
  rpm: number;
  map: number;
  /** Starter turning, ignition on, fuel reaching the engine. */
  crank: boolean;
  ign: boolean;
  feed: boolean;
  fire: boolean;
}

export type SysState = 'cold' | 'ready' | 'running';
type Sw = Record<string, number>;

const LIGHTS = ['lt.nav', 'lt.beacon', 'lt.strobe', 'lt.landL', 'lt.landR', 'lt.land', 'lt.taxi', 'lt.logo', 'lt.wing', 'lt.turnoff', 'lt.navlogo', 'lt.nose'];

/** Switch positions of a ready aircraft (before engine start) and of a flying one, per family. */
const READY: Record<Family, Sw> = {
  piston: { bat: 1, alt: 1, stbyBat: 1, avn1: 1, avn2: 1, mag: 3, mix: 1, mag2: 3, mix2: 1, alt2: 1, prop1: 1, prop2: 1, fuelSel: 1, fuelShut: 0, fuelPump: 0, pitot: 0, 'lt.nav': 1, 'lt.beacon': 0, 'lt.strobe': 0, 'lt.land': 0, 'lt.taxi': 0, 'dim.panel': 0.6, 'dim.stby': 0.6, 'dim.ped': 0.5, 'dim.glare': 0.3, 'dim.avn': 1, 'lt.cabin': 0 },
  atr: { bat: 1, dcgen1: 1, dcgen2: 1, acwgen1: 1, acwgen2: 1, extpwr: 1, pump1: 1, pump2: 1, xfeed: 0, startSel: 0, cl1: 0, cl2: 0, hydBlue: 1, hydGreen: 1, hydAux: 0, hydXfeed: 0, bleed1: 1, bleed2: 1, pack1: 1, pack2: 1, xvalve: 0, probes1: 1, probes2: 1, wshL: 1, wshR: 1, deiceAF: 0, deiceEng1: 0, deiceEng2: 0, fireH1: 0, fireH2: 0, pwrMgt: 0, emerExit: 1, seatbelt: 1, nosmoke: 1, 'lt.nav': 1, 'lt.beacon': 0, 'lt.strobe': 0, 'lt.landL': 0, 'lt.landR': 0, 'lt.taxi': 0, 'lt.logo': 1, 'lt.wing': 0, 'lt.dome': 1, 'lt.storm': 0, 'dim.panel': 0.6, 'dim.flood': 0.3, ann: 1, park: 1 },
  airbus: { bat1: 1, bat2: 1, gen1: 1, gen2: 1, apuGen: 1, extPwr: 0, apuMaster: 1, apuStart: 1, apuBleed: 1, pumpL1: 1, pumpL2: 1, pumpC1: 1, pumpC2: 1, pumpR1: 1, pumpR2: 1, xfeed: 0, hydG: 1, hydY: 1, hydB: 1, ptu: 1, bleed1: 1, bleed2: 1, pack1: 1, pack2: 1, xbleed: 1, wingAI: 0, engAI1: 0, engAI2: 0, probeHeat: 0, seatbelt: 1, nosmoke: 1, emerExit: 1, master1: 0, master2: 0, engMode: 1, 'lt.strobe': 1, 'lt.beacon': 0, 'lt.wing': 0, 'lt.navlogo': 1, 'lt.turnoff': 0, 'lt.landL': 0, 'lt.landR': 0, 'lt.nose': 0, 'lt.dome': 1, ann: 1, 'dim.ovhd': 0.6, 'dim.mainInteg': 0.6, 'dim.mainFlood': 0.2, 'dim.pedFlood': 0.2, abrk: 0, park: 1 },
  boeing: { bat: 1, stbyPwr: 1, grdPwr: 0, gen1: 1, gen2: 1, apuGen1: 1, apuGen2: 1, apu: 1, apuBleed: 1, pumpFL: 1, pumpAL: 1, pumpFR: 1, pumpAR: 1, pumpCL: 0, pumpCR: 0, xfeed: 0, hydE1: 1, hydE2: 1, hydX1: 1, hydX2: 1, bleed1: 1, bleed2: 1, packL: 1, packR: 1, isol: 1, probeA: 0, probeB: 0, wheatL1: 1, wheatL2: 1, wheatR1: 1, wheatR2: 1, wingAI: 0, engAI1: 0, engAI2: 0, start1: 1, start2: 1, ignSel: 0, lever1: 0, lever2: 0, seatbelt: 2, nosmoke: 2, emerExit: 1, 'lt.landL': 0, 'lt.landR': 0, 'lt.turnoff': 0, 'lt.taxi': 0, 'lt.logo': 1, 'lt.nav': 1, 'lt.beacon': 0, 'lt.wing': 0, 'lt.dome': 1, 'dim.panel': 0.6, 'dim.flood': 0.2, abrk: 1, park: 1 },
  fighter: { bat: 1, gen: 1, jfs: 0, engMaster: 1, throttleOff: 1, ign: 1, fuelMaster: 1, 'lt.nav': 1, 'lt.beacon': 0, 'lt.strobe': 0, 'lt.land': 0, 'lt.taxi': 0, 'dim.panel': 0.6, 'dim.flood': 0.2, 'dim.hud': 0.9, park: 1, seatArm: 0, canopy: 0, hookUp: 0 },
};
/** What changes once the engines turn: generators, pumps, lights, start selectors back to normal. */
const RUNNING: Record<Family, Sw> = {
  piston: { 'lt.beacon': 1, 'lt.strobe': 1, fuelPump: 0, mag: 3, mix: 1, mag2: 3, mix2: 1, prop1: 1, prop2: 1 },
  atr: { extpwr: 0, cl1: 2, cl2: 2, startSel: 0, 'lt.beacon': 1, 'lt.strobe': 1, park: 0 },
  airbus: { master1: 1, master2: 1, engMode: 1, apuBleed: 0, extPwr: 0, 'lt.beacon': 1, 'lt.strobe': 2, 'lt.nose': 1, abrk: 3, park: 0 },
  boeing: { lever1: 1, lever2: 1, start1: 1, start2: 1, apuBleed: 0, 'lt.beacon': 1, 'lt.taxi': 1, pumpCL: 1, pumpCR: 1, park: 0 },
  fighter: { jfs: 0, engMaster: 1, throttleOff: 0, 'lt.beacon': 1, 'lt.strobe': 1, park: 0, seatArm: 1, canopy: 0 },
};
const COLD: Record<Family, Sw> = {
  piston: { bat: 0, alt: 0, stbyBat: 0, avn1: 0, avn2: 0, mag: 0, mix: 0, mag2: 0, mix2: 0, alt2: 0, 'lt.nav': 0 },
  atr: { bat: 0, extpwr: 0, pump1: 0, pump2: 0, 'lt.nav': 0, 'lt.logo': 0, 'lt.dome': 0 },
  airbus: { bat1: 0, bat2: 0, apuMaster: 0, apuStart: 0, apuBleed: 0, extPwr: 0, 'lt.navlogo': 0, 'lt.dome': 0 },
  boeing: { bat: 0, apu: 0, apuBleed: 0, 'lt.nav': 0, 'lt.logo': 0, 'lt.dome': 0 },
  fighter: { bat: 0, gen: 0, engMaster: 0, throttleOff: 1, 'lt.nav': 0 },
};

/** Family of the interactive cockpit by aircraft; the others keep the systems of the base game. */
export const FAMILY: Record<string, Family> = { trainer: 'piston', twin: 'piston', atr: 'atr', utility: 'atr', narrow: 'airbus', wide: 'airbus', x900: 'airbus', bizjet: 'airbus', n800: 'boeing', regional: 'boeing', d9: 'boeing', t300: 'boeing', cargo: 'boeing', falcon: 'fighter', raptor: 'fighter', viper: 'fighter' };

export class AircraftSystems {
  /** Positions of every switch, knob and lever, by name ('bat', 'lt.nav', 'master1'...). */
  readonly sw: Sw = {};
  readonly n: number;
  readonly eng: EngineData[];
  readonly lamps: Lamps = { nav: false, beacon: false, strobe: false, landing: false, taxi: false, logo: false, wing: false, turnoff: false };
  alerts: Alert[] = [];
  /** Bus voltages: battery, main DC; AC available; avionics powered. */
  batV = 24;
  dcV = 0;
  ac = false;
  avionics = false;
  /** Power that needs no engine: ground power or auxiliary unit. */
  ext = false;
  /** Auxiliary power unit speed 0..1, available; bleed air for starting; hydraulic pressure per system 0..1. */
  apuN = 0;
  apuAvail = false;
  bleedAir = false;
  hyd: number[] = [0, 0, 0];
  /** Fuel of each wing tank, kg (light aircraft: what the selector draws from). */
  tank = [0, 0];
  /** Master caution / warning: lit until the crew presses them. */
  masterCaution = false;
  masterWarning = false;
  /** Annunciator test in progress. */
  annTest = false;
  /** Standby battery of the light aircraft (charge 0..1): it keeps the primary display alive when the main bus fails. */
  stby = 1;
  stbyOn = false;
  /** Brakes asked by the autobrake, 0..1. */
  autoBrake = 0;
  spoilerArm = false;
  /** Message for the pilot when a command was refused (read and cleared by the session). */
  notice = '';
  private charge = 1;
  private known = new Set<string>();
  private starve: number[];
  private crankT: number[];
  private lastFuel = -1;
  private wasGround = true;
  private time = 0;

  constructor(readonly family: Family, readonly spec: AircraftSpec) {
    this.n = spec.engines;
    this.eng = Array.from({ length: this.n }, () => ({ n1: 0, n2: 0, egt: 20, ff: 0, oilP: 0, oilT: 20, tq: 0, np: 0, rpm: 0, map: 29.9, crank: false, ign: false, feed: false, fire: false }));
    this.starve = new Array(this.n).fill(0);
    this.crankT = new Array(this.n).fill(0);
    this.prepare('ready');
  }

  get(id: string) {
    return this.sw[id] ?? 0;
  }
  /** Side of an engine: 1 left, 2 right. The controls of a four-engine aircraft each command the two engines of a wing. */
  side(i: number): 1 | 2 {
    return i < this.n / 2 || this.n === 1 ? 1 : 2;
  }
  /** Any engine of a side running (a single engine drives both sides). */
  sideRun(run: boolean[], side: 1 | 2) {
    return this.n === 1 ? run[0] : run.some((r, i) => r && this.side(i) === side);
  }
  set(id: string, v: number) {
    this.sw[id] = v;
  }
  flip(id: string) {
    this.sw[id] = this.get(id) ? 0 : 1;
  }
  /** Sets every switch for a cold aircraft, one ready for start or one in flight. */
  prepare(state: SysState) {
    Object.assign(this.sw, READY[this.family]);
    if (state === 'cold') Object.assign(this.sw, COLD[this.family]);
    if (state === 'running') Object.assign(this.sw, RUNNING[this.family]);
    if (state === 'running' && this.family === 'airbus') { this.sw.apuMaster = this.sw.apuStart = 0; this.apuN = 0; }
    if (state === 'running' && this.family === 'boeing') { this.sw.apu = 0; this.apuN = 0; }
    if (state !== 'cold' && (this.family === 'airbus' || this.family === 'boeing') && state === 'ready') this.apuN = 1;
  }
  /** The engine key of the game: everything needed is switched on, then the engines start (or stop, on the ground). */
  keyStart(sim: SimLink, stop: boolean) {
    if (stop) { this.shutdown(); return; }
    Object.assign(this.sw, READY[this.family], RUNNING[this.family]);
    if (this.family === 'airbus' || this.family === 'boeing') { this.apuN = Math.max(this.apuN, 0.95); }
    void sim;
  }
  /** Engines stopped by the key of the game: fuel shut and starters off, so that nothing restarts them. */
  shutdown() {
    const f = this.family, s = this.sw;
    if (f === 'piston') { s.mix = s.mix2 = 0; s.mag = s.mag2 = 0; }
    if (f === 'atr') { s.cl1 = s.cl2 = 0; }
    if (f === 'airbus') { s.master1 = s.master2 = 0; }
    if (f === 'boeing') { s.lever1 = s.lever2 = 0; }
    if (f === 'fighter') { s.throttleOff = 1; }
    s['lt.beacon'] = 0;
  }
  /** All exterior lights together (the lights key of the game). */
  allLights(on: boolean) {
    for (const k of LIGHTS) if (k in this.sw) this.sw[k] = on ? (k === 'lt.strobe' && this.family === 'airbus' ? 2 : k === 'lt.nose' ? 2 : k === 'lt.landL' || k === 'lt.landR' ? (this.family === 'airbus' ? 2 : 1) : 1) : 0;
  }
  get anyLight() {
    return Object.values(this.lamps).some(Boolean);
  }
  /** A load is powered (screens, radios, flaps motor). */
  powered(load: 'ess' | 'avionics' | 'ac' | 'flaps' | 'pfd' | 'mfd' | 'stby' | 'ap') {
    if (this.get('cb.' + load) > 0) return false;
    if (load === 'stby') return this.batV > 18 && (this.family !== 'piston' || this.get('bat') > 0 || this.dcV > 20);
    if (load === 'pfd') return this.dcV > 18 || this.stbyOn;
    if (load === 'ess' || load === 'flaps') return this.dcV > 18;
    // Light aircraft: avionics bus 1 feeds the multi-function display, bus 2 the autopilot
    if (this.family === 'piston' && (load === 'mfd' || load === 'ap')) return this.dcV > 18 && this.get(load === 'mfd' ? 'avn1' : 'avn2') > 0;
    if (load === 'ac') return this.ac;
    return this.avionics;
  }
  /** Flaps can move: electric flaps need power, hydraulic flaps need pressure (only refused in Realistic and Advanced). */
  canFlaps(sim: SimLink) {
    if (sim.assist === 'beginner') return true;
    if (this.family === 'piston') return this.powered('flaps');
    if (this.family === 'atr' || this.family === 'airbus' || this.family === 'boeing') return this.hyd.some((h) => h > 0.5) || sim.onGround === false;
    return true;
  }

  // ------------------------------------------------------------ simulation
  update(dt: number, sim: SimLink) {
    this.time += dt;
    const f = this.family, s = this.sw, beg = sim.assist === 'beginner', run = sim.running;
    // --- fuel: the simulation burns one figure; the systems share it between the tanks
    if (this.lastFuel < 0 || sim.fuel > this.lastFuel + 1) { this.tank[0] = this.tank[1] = sim.fuel / 2; this.lastFuel = sim.fuel; }
    const burnt = Math.max(0, this.lastFuel - sim.fuel);
    this.lastFuel = sim.fuel;
    if (burnt > 0) {
      const sel = f === 'piston' ? this.get('fuelSel') : 1, share = sel === 0 ? [1, 0] : sel === 2 ? [0, 1] : [0.5, 0.5];
      for (const i of [0, 1]) this.tank[i] = Math.max(0, this.tank[i] - burnt * share[i]);
      const sum = this.tank[0] + this.tank[1];
      if (sum > 0) { const k = sim.fuel / sum; this.tank[0] *= k; this.tank[1] *= k; }
    }

    // --- electrical
    const anyRun = run.some(Boolean);
    if (f === 'piston') {
      const altOn = s.bat > 0 && this.get('cb.altfld') === 0 && run.some((r, i) => r && (i ? s.alt2 : s.alt) > 0 && this.eng[i].rpm > 900);
      this.charge = clamp01(this.charge + dt * (altOn ? 0.004 : s.bat > 0 ? -0.0004 : 0));
      this.batV = 22.5 + this.charge * 2.3;
      this.dcV = s.bat > 0 ? (altOn ? 28.2 : this.batV) : 0;
      this.ac = false;
      this.avionics = this.dcV > 18 && (s.avn1 > 0 || s.avn2 > 0);
      // Standby battery armed: it takes over the essential bus when the main bus is dead, and drains
      this.stbyOn = (s.stbyBat === 1 && this.dcV < 18 && this.stby > 0.02) || s.stbyBat === 2;
      this.stby = clamp01(this.stby + dt * (this.stbyOn ? -1 / 2400 : this.dcV > 26 && s.stbyBat === 1 ? 1 / 3000 : 0));
      this.ext = false;
    } else {
      // Generators run with the engines; ground power only on the ground; the auxiliary unit needs its own start
      const gens = f === 'airbus' ? [s.gen1, s.gen2] : f === 'boeing' ? [s.gen1, s.gen2] : f === 'atr' ? [s.dcgen1, s.dcgen2] : [s.gen ?? 0, s.gen ?? 0];
      const engGen = gens.some((g, i) => g > 0 && this.sideRun(run, i ? 2 : 1));
      this.ext = sim.onGround && ((f === 'airbus' && s.extPwr > 0) || (f === 'boeing' && s.grdPwr > 0) || (f === 'atr' && s.extpwr > 0));
      this.apuStep(dt, sim);
      const apuGen = this.apuAvail && ((f === 'airbus' && s.apuGen > 0) || (f === 'boeing' && (s.apuGen1 > 0 || s.apuGen2 > 0)));
      const bat = f === 'airbus' ? s.bat1 > 0 || s.bat2 > 0 : s.bat > 0;
      const src = engGen || this.ext || apuGen;
      this.charge = clamp01(this.charge + dt * (src && bat ? 0.004 : bat ? -0.0006 : 0));
      this.batV = 23 + this.charge * 2.5;
      this.dcV = src ? 28 : bat ? this.batV : 0;
      this.ac = src;
      this.avionics = this.ac || (this.dcV > 22 && f === 'fighter');
    }

    // --- bleed air for starting and hydraulic pressure
    this.bleedAir = this.apuAvail && (f === 'airbus' ? s.apuBleed > 0 : f === 'boeing' ? s.apuBleed > 0 : false);
    if (f === 'airbus' || f === 'boeing') this.bleedAir ||= run.some((r, i) => r && (this.side(i) === 2 ? s.bleed2 : s.bleed1) > 0) && (f === 'boeing' ? s.isol > 0 : s.xbleed > 0);
    this.hydraulics(dt, sim);

    // --- engines
    for (let i = 0; i < this.n; i++) this.engine(i, dt, sim, beg);

    // --- autobrake, ground spoilers
    this.brakes(sim);

    // --- exterior lights
    const L = this.lamps, on = (k: string) => this.get(k) > 0 && this.dcV > 18 && this.get('cb.' + k) === 0;
    L.nav = on('lt.nav') || on('lt.navlogo');
    L.beacon = on('lt.beacon');
    L.strobe = f === 'airbus' ? (s['lt.strobe'] === 2 || (s['lt.strobe'] === 1 && !sim.onGround)) && this.dcV > 18 : on('lt.strobe') || (f === 'boeing' && on('lt.nav') && this.get('lt.nav') > 1);
    L.landing = (f === 'airbus' ? s['lt.landL'] === 2 || s['lt.landR'] === 2 : on('lt.landL') || on('lt.landR') || on('lt.land')) && this.dcV > 18;
    L.taxi = (f === 'airbus' ? this.get('lt.nose') > 0 : on('lt.taxi')) && this.dcV > 18;
    L.logo = on('lt.logo') || on('lt.navlogo');
    L.wing = on('lt.wing');
    L.turnoff = on('lt.turnoff');

    this.alerting(sim);
    if (sim.onGround !== this.wasGround) this.wasGround = sim.onGround;
  }

  private apuStep(dt: number, sim: SimLink) {
    const f = this.family, s = this.sw;
    if (f !== 'airbus' && f !== 'boeing') { this.apuN = 0; this.apuAvail = false; return; }
    const master = f === 'airbus' ? s.apuMaster > 0 : s.apu > 0, starting = f === 'airbus' ? s.apuStart > 0 : s.apu > 0;
    if (f === 'boeing' && s.apu === 2) s.apu = 1; // START is spring-loaded back to ON
    const fuel = sim.fuel > 0 && this.batV > 20;
    if (!master || !fuel) this.apuN = approach(this.apuN, 0, dt * 0.08);
    else if (starting || this.apuN > 0.1) this.apuN = approach(this.apuN, 1, dt * (this.apuN < 0.5 ? 0.05 : 0.1));
    this.apuAvail = this.apuN > 0.95;
    if (f === 'airbus' && this.apuAvail) s.apuStart = 0;
  }

  private hydraulics(dt: number, sim: SimLink) {
    const f = this.family, s = this.sw, run = sim.running, want = [0, 0, 0];
    if (f === 'airbus') {
      want[0] = this.sideRun(run, 1) && s.hydG > 0 ? 1 : 0;
      want[2] = this.sideRun(run, 2) && s.hydY > 0 ? 1 : 0;
      want[1] = s.hydB > 0 && this.ac && run.some(Boolean) ? 1 : 0;
      // Power transfer unit: one side helps the other
      if (s.ptu > 0 && (want[0] || want[2])) { want[0] = Math.max(want[0], want[2] * 0.95); want[2] = Math.max(want[2], want[0] * 0.95); }
    } else if (f === 'boeing') {
      want[0] = (this.sideRun(run, 1) && s.hydE1 > 0) || (s.hydX2 > 0 && this.ac) ? 1 : 0;
      want[1] = (this.sideRun(run, 2) && s.hydE2 > 0) || (s.hydX1 > 0 && this.ac) ? 1 : 0;
      want[2] = want[0] || want[1] ? 1 : 0;
    } else if (f === 'atr') {
      // Main pumps are driven by the propeller alternators; the auxiliary pump runs on DC
      const acw = run.some(Boolean);
      want[0] = acw && s.hydBlue > 0 ? 1 : 0;
      want[1] = (acw && s.hydGreen > 0) || (s.hydAux > 0 && this.dcV > 22) ? 1 : 0;
      // Cross feed valve open: the two systems share the pressure of either one
      if (s.hydXfeed > 0) want[0] = want[1] = Math.max(want[0], want[1]);
      want[2] = Math.max(want[0], want[1]);
    } else want[0] = want[1] = want[2] = run.some(Boolean) ? 1 : 0;
    for (let i = 0; i < 3; i++) this.hyd[i] = damp(this.hyd[i], want[i], want[i] > this.hyd[i] ? 1.5 : 0.25, dt);
  }

  /** Start sequence, fuel feed and shut-down of one engine. */
  private engine(i: number, dt: number, sim: SimLink, beg: boolean) {
    const f = this.family, s = this.sw, E = this.eng[i], k = this.side(i), prop = this.spec.power !== 'jet';
    const running = sim.running[i], starting = sim.starting[i] !== 0, dc = this.dcV > 20;
    let crank = false, fuelOn = true, ign = true, cut = false;
    if (f === 'piston') {
      const mag = i ? s.mag2 : s.mag, mix = i ? s.mix2 : s.mix;
      ign = mag > 0;
      fuelOn = mix > 0.08 && s.fuelShut === 0 && this.tank[s.fuelSel === 0 ? 0 : s.fuelSel === 2 ? 1 : 0] + (s.fuelSel === 1 ? this.tank[1] : 0) > 0.05;
      crank = mag === 4 && dc;
      cut = mag === 0 || mix < 0.08;
    } else if (f === 'atr') {
      const cl = k === 1 ? s.cl1 : s.cl2, fire = this.get('fireH' + k) > 0;
      fuelOn = !fire && (cl > 0 && (this.n === 1 ? s.pump1 + s.pump2 : k === 1 ? s.pump1 : s.pump2) + s.xfeed > 0 || (cl > 0 && sim.altitude < 4500));
      const pb = this.get('start' + k) > 0, sel = s.startSel;
      crank = pb && sel > 0 && dc;
      ign = sel > 0 && sel < 4;
      cut = cl === 0 || fire;
      if (running || cl === 0 && !crank) this.sw['start' + k] = 0;
    } else if (f === 'airbus') {
      const master = k === 1 ? s.master1 : s.master2;
      crank = s.engMode !== 1 && this.bleedAir && dc && (s.engMode === 0 || master > 0 || this.crankT[i] > 0);
      ign = s.engMode === 2 || running;
      fuelOn = master > 0;
      cut = master === 0;
    } else if (f === 'boeing') {
      const st = k === 1 ? s.start1 : s.start2, lever = k === 1 ? s.lever1 : s.lever2;
      crank = st === 0 && this.bleedAir && dc;
      ign = st !== 1 || crank;
      fuelOn = lever > 0;
      cut = lever === 0;
      // The start switch holds in GROUND until the engine runs, then springs back to OFF
      if (st === 0 && running && this.eng.every((q, j) => this.side(j) !== k || (q.n2 > 0.55 && sim.running[j]))) (k === 1 ? (s.start1 = 1) : (s.start2 = 1));
    } else {
      crank = s.jfs > 0 && this.dcV > 20;
      fuelOn = s.throttleOff === 0 && s.fuelMaster > 0 && s.engMaster > 0;
      ign = s.ign > 0;
      cut = !fuelOn;
      if (running && s.jfs > 0 && this.eng[i].n2 > 0.6) s.jfs = 0;
    }
    if (sim.fuel <= 0) fuelOn = false;
    E.crank = crank;
    E.ign = ign;
    E.feed = fuelOn;
    // Starter: the core spins up on its own before fuel is let in
    this.crankT[i] = crank ? this.crankT[i] + dt : 0;
    if (!running && !starting && crank && fuelOn && ign && this.crankT[i] > (f === 'piston' ? 0.6 : 2.5) && !sim.crashed) sim.starting[i] = 0.001;
    // Fuel shut or ignition off: the engine stops (never by mistake in flight with the Beginner assistance)
    const protect = beg && !sim.onGround;
    if ((running || starting) && cut) {
      if (protect) { this.restore(i); this.notice = 'protect'; }
      else { sim.running[i] = false; sim.starting[i] = 0; }
    }
    // Starvation: an empty or closed tank stops the engine after the fuel in the lines is gone
    this.starve[i] = running && !fuelOn && !cut ? this.starve[i] + dt : 0;
    if (this.starve[i] > (prop ? 8 : 5)) { if (protect || beg) { this.restore(i); this.starve[i] = 0; } else { sim.running[i] = false; this.starve[i] = 0; } }

    // --- readings
    const n1 = sim.n1[i] ?? 0, on = running || starting, idleN2 = 0.6;
    const n2Want = on ? Math.max(idleN2 * clamp01(n1 / 0.22), idleN2 + (n1 - 0.22) * 0.5) : crank ? (f === 'piston' ? 0.12 : 0.24) : 0;
    E.n2 = approach(E.n2, n2Want, dt * (crank && !on ? 0.05 : on ? 0.12 : 0.04));
    E.n1 = n1;
    const lit = running || (starting && E.n2 > 0.2);
    const egtWant = lit ? (prop ? 520 + n1 * 230 : 380 + n1 * 520) + (starting ? 180 : 0) : 25 + E.egt * 0.0;
    // Piston: the mixture sets the exhaust temperature (hottest a little rich of half travel), the fuel flow and, very lean, the speed
    const mx = f === 'piston' ? clamp01(i ? s.mix2 : s.mix) : 1, mag = i ? s.mag2 : s.mag, peak = f === 'piston' && lit ? 95 * (1 - Math.abs(mx - 0.42) / 0.58) - 45 : 0;
    E.egt = damp(E.egt, egtWant + peak, lit ? 0.9 : 0.08, dt);
    E.ff = lit ? (this.spec.power === 'piston' ? 12 + n1 * 38 : this.spec.power === 'turboprop' ? 90 + n1 * 520 : 300 + n1 * n1 * 3400 * Math.max(0.4, this.spec.thrust / 120000)) * (1 - clamp01((sim.altitude - 3000) / 30000) * 0.35) : 0;
    E.oilP = damp(E.oilP, on ? 0.55 + n1 * 0.35 : 0, 1.2, dt);
    E.oilT = damp(E.oilT, on ? 75 + n1 * 30 : 20, 0.02, dt);
    E.tq = prop && lit ? clamp01((n1 - 0.22) / 0.78) : 0;
    E.np = prop && on ? (f === 'atr' ? (this.get('cl' + k) >= 3 ? 1 : this.get('cl' + k) === 1 ? 0.1 : 0.82 + E.tq * 0.18) : 0.7 + E.tq * 0.3) * clamp01(n1 / 0.22) : 0;
    const mags = f === 'piston' ? (mag === 1 || mag === 2 ? 75 : 0) : 0;
    // Piston: the starter turns the engine at about 180 rpm until it fires; the reading never drops at that moment
    const rpmRun = on ? Math.max(0, 650 + clamp01((n1 - 0.22) / 0.78) * 2050 - mags - Math.max(0, 0.22 - mx) * 1800) * clamp01(n1 / 0.2) : 0;
    E.rpm = f === 'piston' ? (crank || (starting && E.rpm > rpmRun) ? Math.max(rpmRun, crank ? 180 : approach(E.rpm, rpmRun, dt * 400)) : rpmRun) : 0;
    if (f === 'piston') E.ff *= 0.5 + 0.5 * mx;
    // Twin: the propeller lever sets the speed the governor holds; fully back, the blades feather and the engine drags
    if (f === 'piston' && this.n > 1 && on) { const pl = clamp01(i ? s.prop2 : s.prop1); E.rpm = Math.min(E.rpm, pl < 0.06 ? 700 : 1900 + pl * 800); E.ff *= 0.86 + 0.14 * pl; if (pl < 0.06) E.np *= 0.1; }
    E.map = f === 'piston' ? (on ? 12 + clamp01((n1 - 0.22) / 0.78) * 16 : 29.9) - sim.altitude * 0.0011 : 0;
    E.fire = false;
  }
  /** Puts back the switches that keep an engine alive. */
  private restore(i: number) {
    const s = this.sw, k = this.side(i), f = this.family;
    if (f === 'piston') { const mag = i ? 'mag2' : 'mag', mix = i ? 'mix2' : 'mix'; if (s[mag] === 0) s[mag] = 3; if (s[mix] < 0.08) s[mix] = 1; s.fuelShut = 0; if (this.tank[0] <= 0.05 && s.fuelSel === 0) s.fuelSel = 1; if (this.tank[1] <= 0.05 && s.fuelSel === 2) s.fuelSel = 1; }
    if (f === 'atr') { if (!s['cl' + k]) s['cl' + k] = 2; s['pump' + k] = 1; s['fireH' + k] = 0; }
    if (f === 'airbus') s['master' + k] = 1;
    if (f === 'boeing') s['lever' + k] = 1;
    if (f === 'fighter') { s.throttleOff = 0; s.fuelMaster = 1; s.engMaster = 1; }
  }

  private brakes(sim: SimLink) {
    const f = this.family, s = this.sw;
    // Ground spoilers deploy at touch-down when armed (airliners)
    if (this.spoilerArm && sim.onGround && sim.speed > 20 && sim.throttle < 0.08) { sim.spoilersOut = true; this.spoilerArm = false; }
    const level = f === 'airbus' ? [0, 0.3, 0.55, 1][s.abrk ?? 0] ?? 0 : f === 'boeing' ? [0.9, 0, 0.25, 0.4, 0.6, 1][s.abrk ?? 1] ?? 0 : 0;
    const rto = f === 'boeing' && s.abrk === 0;
    // On the runway with the thrust closed and the spoilers out: the autobrake holds the chosen deceleration
    this.autoBrake = level > 0 && sim.onGround && sim.speed > 4 && sim.throttle < 0.08 && (sim.spoilersOut || rto) ? level * clamp01((sim.speed - 3) / 12) : 0;
  }

  private alerting(sim: SimLink) {
    const f = this.family, s = this.sw, A: Alert[] = [], run = sim.running, air = !sim.onGround;
    const add = (id: string, text: string, level: Alert['level'], when: boolean) => { if (when) A.push({ id, text, level }); };
    const powered = this.dcV > 18;
    if (f === 'piston') {
      add('oil', 'OIL PRESSURE', 3, powered && this.eng.some((e) => e.oilP < 0.2));
      add('volts', 'LOW VOLTS', 2, powered && this.dcV < 24.5);
      add('fuelL', 'LOW FUEL L', 2, powered && this.tank[0] < this.spec.tank * 0.08);
      add('fuelR', 'LOW FUEL R', 2, powered && this.tank[1] < this.spec.tank * 0.08);
      add('pitot', 'PITOT HT OFF', 1, powered && (s.pitot === 0 || this.get('cb.pitot') > 0) && air);
      add('pump', 'FUEL PUMP ON', 1, powered && s.fuelPump > 0 && this.get('cb.fuelPump') === 0);
      add('stby', 'STBY BATT', 2, this.stbyOn && s.stbyBat === 1);
    } else if (f === 'atr') {
      for (let i = 1; i <= this.n; i++) {
        add('oil' + i, `ENG ${i} OIL`, 3, powered && !run[i - 1] && this.get('cl' + i) > 0);
        add('pump' + i, `FUEL PUMP ${i} OFF`, 2, powered && this.get('pump' + i) === 0);
        add('dc' + i, `DC GEN ${i}`, 2, powered && (!run[i - 1] || this.get('dcgen' + i) === 0));
        add('bleed' + i, `BLEED ${i} OFF`, 1, powered && this.get('bleed' + i) === 0);
        add('probe' + i, `PROBES HTG ${i}`, 2, powered && this.get('probes' + i) === 0);
      }
      for (let i = 1; i <= this.n; i++) {
        add('acw' + i, `ACW GEN ${i}`, 2, powered && run[i - 1] && this.get('acwgen' + i) === 0);
        add('pack' + i, `PACK ${i} OFF`, 1, powered && this.get('pack' + i) === 0);
        add('fire' + i, `ENG ${i} FIRE HANDLE PULLED`, 2, powered && this.get('fireH' + i) > 0);
        add('edi' + i, `ENG ${i} DE ICING`, 0, powered && this.get('deiceEng' + i) > 0);
      }
      add('hyd', 'HYD LO PR', 2, powered && air && this.hyd[0] < 0.5 && this.hyd[1] < 0.5);
      add('park', 'PARKING BRAKE', 1, powered && sim.parkingBrake);
      add('wsh', 'WINDSHIELD HTG OFF', 1, powered && s.wshL + s.wshR < 2);
      add('aai', 'AIRFRAME DE ICING', 0, powered && s.deiceAF > 0);
      add('xv', 'X VALVE OPEN', 0, powered && s.xvalve > 0);
      add('xf', 'FUEL X FEED', 0, powered && s.xfeed > 0);
      add('aux', 'AUX HYD PUMP', 0, powered && s.hydAux > 0);
      add('hx', 'HYD X FEED', 0, powered && s.hydXfeed > 0);
      add('emer', 'EMER EXIT LT OFF', 1, powered && s.emerExit === 0);
    } else if (f === 'airbus') {
      for (let i = 1; i <= this.n; i++) {
        add('gen' + i, `ELEC GEN ${i} FAULT`, 2, powered && air && (!run[i - 1] || this.get('gen' + i) === 0));
        add('eng' + i, `ENG ${i} SHUT DOWN`, 2, powered && air && !run[i - 1]);
      }
      add('fuel', 'FUEL L+R TK PUMPS LO PR', 2, powered && s.pumpL1 + s.pumpL2 + s.pumpR1 + s.pumpR2 === 0 && run.some(Boolean));
      add('hyd', 'HYD G+Y SYS LO PR', 3, powered && air && this.hyd[0] < 0.4 && this.hyd[2] < 0.4);
      add('bat', 'ELEC BAT OFF', 2, powered && s.bat1 + s.bat2 < 2);
      add('park', 'PARK BRK', 0, powered && sim.parkingBrake);
      add('apu', 'APU AVAIL', 0, powered && this.apuAvail);
      add('apuBleed', 'APU BLEED', 0, powered && this.apuAvail && s.apuBleed > 0);
      add('belts', 'SEAT BELTS', 0, powered && s.seatbelt > 0);
      add('smoke', 'NO SMOKING', 0, powered && s.nosmoke > 0);
      add('ldg', 'LDG LT', 0, powered && (s['lt.landL'] === 2 || s['lt.landR'] === 2));
      add('spd', 'SPEED BRK', 0, powered && air && sim.spoilersOut);
      add('gnd', 'GND SPLRS ARMED', 0, powered && this.spoilerArm);
      add('strobe', 'STROBE LT OFF', 0, powered && air && s['lt.strobe'] === 0);
      add('wai', 'WING A.ICE', 0, powered && s.wingAI > 0);
      add('eai', 'ENG A.ICE', 0, powered && s.engAI1 + s.engAI2 > 0);
      add('ign', 'IGNITION', 0, powered && s.engMode === 2);
      add('abrk', 'AUTO BRK ' + ['', 'LO', 'MED', 'MAX'][s.abrk ?? 0], 0, powered && (s.abrk ?? 0) > 0);
    } else if (f === 'boeing') {
      for (let i = 1; i <= this.n; i++) {
        add('ovht' + i, `ENG ${i} SHUTDOWN`, 2, powered && air && !run[i - 1]);
      }
      for (const i of [1, 2] as const) {
        add('gen' + i, `GEN ${i} OFF BUS`, 1, powered && !(this.sideRun(run, i) && this.get('gen' + i) > 0));
        add('start' + i, `START VALVE ${i} OPEN`, 1, powered && this.get('start' + i) === 0);
        add('lowp' + i, `FUEL PUMP LOW PRESS ${i}`, 2, powered && this.get('pumpF' + (i === 1 ? 'L' : 'R')) + this.get('pumpA' + (i === 1 ? 'L' : 'R')) === 0);
      }
      add('apu', 'APU RUNNING', 1, powered && this.apuAvail);
      add('park', 'PARKING BRAKE SET', 1, powered && sim.parkingBrake);
      add('spd', 'SPEEDBRAKE EXTENDED', 2, powered && air && sim.spoilersOut && sim.agl < 300);
      add('hyd', 'HYD PRESS LOW', 3, powered && air && this.hyd[0] < 0.4 && this.hyd[1] < 0.4);
      add('wheat', 'WINDOW HEAT', 1, powered && s.wheatL1 + s.wheatL2 + s.wheatR1 + s.wheatR2 < 4);
      add('probe', 'PROBE HEAT', 2, powered && air && s.probeA + s.probeB < 2);
    } else {
      add('gen', 'GEN', 2, powered && (!run[0] || s.gen === 0));
      add('fuel', 'FUEL LOW', 2, powered && sim.fuel < this.spec.tank * 0.12);
      add('seat', 'SEAT NOT ARMED', 2, powered && !sim.onGround && s.seatArm === 0);
      add('canopy', 'CANOPY', 3, powered && s.canopy > 0 && (!sim.onGround || sim.speed > 15));
      add('jfs', 'JFS RUN', 1, powered && s.jfs > 0);
    }
    // New cautions and warnings light the master lights until the crew presses them
    for (const a of A) if (!this.known.has(a.id) && a.level >= 2) { if (a.level === 3) this.masterWarning = true; else this.masterCaution = true; }
    this.known = new Set(A.map((a) => a.id));
    if (!A.some((a) => a.level === 3)) this.masterWarning = false;
    if (!A.some((a) => a.level === 2)) this.masterCaution = false;
    this.alerts = A.sort((a, b) => b.level - a.level);
    this.annTest = (f === 'airbus' && s.ann === 2) || this.get('annTest') > 0;
  }
}
