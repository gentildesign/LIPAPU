import { clamp } from '@/core/math';
import { dec, T } from '@/core/i18n';
import type { AircraftClass } from '@/core/types';

/**
 * Aircraft and airlines recall real ones with one letter changed; no real logo or paint scheme is copied. The player can
 * give any aircraft another name. Dimensions, weights and speeds are typical of the class and come from published
 * general figures; they are not the data of a real product.
 */
export interface AircraftSpec {
  cls: AircraftClass;
  power: 'piston' | 'turboprop' | 'jet';
  deck: 'light' | 'prop' | 'business' | 'side' | 'yoke' | 'glass' | 'wheel' | 'fighter';
  /** Weight at which the reference speeds below are true, empty weight with payload, and tank capacity (kg). */
  mass: number;
  zfw: number;
  tank: number;
  /** Wing area, span and mean chord in metres. */
  area: number;
  span: number;
  chord: number;
  length: number;
  cd0: number;
  /** Induced drag factor. */
  k: number;
  clAlpha: number;
  cl0: number;
  clMax: number;
  stallDeg: number;
  /** Extra lift coefficient with full flaps. */
  flapLift: number;
  flapSteps: number;
  engines: number;
  /** Total static thrust in newtons, dry and with afterburner. */
  thrust: number;
  afterburner: number;
  /** Total shaft power in watts for propellers, held up to `flat` metres. */
  shaft: number;
  flat: number;
  /** Seconds from idle to full thrust. */
  spool: number;
  /** Peak angular rates in rad/s and how quickly they build up. */
  rollRate: number;
  pitchRate: number;
  yawRate: number;
  response: number;
  gLimit: number;
  /** Centre of mass height above ground when parked, and gear geometry relative to it. */
  gearHeight: number;
  nose: number;
  mainZ: number;
  mainX: number;
  vRotate: number;
  vApproach: number;
  /** Highest indicated speed (m/s) and Mach number before the warning. */
  vMax: number;
  mmo: number;
  /** Service ceiling and usual cruise: altitude in metres, true airspeed in m/s. */
  ceiling: number;
  cruiseAlt: number;
  cruise: number;
  /** Practical range in km, seats, runway needed at sea level (m) and its width. */
  range: number;
  seats: number;
  runway: number;
  width: number;
  /** Can use an unpaved runway. */
  rough: boolean;
  fixedGear?: boolean;
}

export interface VehicleDef {
  id: string;
  name: string;
  tagline: string;
  description: string;
  /** Pilot level required; every civil aircraft is open from the start. */
  level: number;
  spec: AircraftSpec;
  colors: { body: string; accent: string; second: string };
  /** 0..10 figures for the hangar bars. */
  stats: { label: string; value: number }[];
  facts: [string, string][];
}

type Raw = Omit<AircraftSpec, 'afterburner' | 'shaft' | 'flat' | 'thrust' | 'gLimit' | 'rough' | 'yawRate' | 'chord'> & Partial<AircraftSpec>;
const KT = 1.943844;
const num = (v: number) => Math.round(v).toString().replace(/\B(?=(\d{3})+$)/g, '\u202f');

function make(id: string, name: string, tagline: string, description: string, colors: VehicleDef['colors'], engine: string, stats: [number, number, number, number], raw: Raw, level = 0): VehicleDef {
  const spec: AircraftSpec = { afterburner: 0, shaft: 0, flat: 0, thrust: 0, gLimit: 2.5, rough: false, yawRate: 0.12, chord: raw.area / raw.span, ...raw };
  const cargo = spec.cls === 'cargo', jet = spec.cls === 'fighter';
  return {
    id, name, tagline, description, level, spec, colors,
    stats: [[T('Speed'), stats[0]], [T('Agility'), stats[1]], [T('Range'), stats[2]], [T('Short runways'), stats[3]]].map(([label, value]) => ({ label: label as string, value: value as number })),
    facts: [
      cargo ? [T('Payload'), `${Math.round((spec.zfw * 0.42) / 1000)} t`] : [T('Seats'), String(spec.seats)],
      [T('Engines'), engine], [T('Wingspan'), `${dec(spec.span, 1)} m`],
      jet ? [T('Max load'), `${dec(spec.gLimit, 1)} g`] : [T('Range'), `${num(spec.range)} km`],
      [T('Cruise'), `${Math.round(spec.cruise * 3.6 / 5) * 5} km/h`], [T('Rotation speed'), `${Math.round((spec.vRotate * KT) / 5) * 5} kt`],
    ],
  };
}

export const VEHICLES: VehicleDef[] = [
  make('trainer', 'Sessna 172', T('Single-engine trainer'), T('Four seats, a high wing and fixed gear. It forgives everything and turns on a coin.'), { body: '#f5f4ef', accent: '#1c5fa8', second: '#e8a51c' }, T('1 piston engine'), [2, 10, 2, 10], {
    cls: 'light', power: 'piston', deck: 'light', mass: 1050, zfw: 930, tank: 150, area: 16.2, span: 11, length: 8.3, cd0: 0.029, k: 0.053, clAlpha: 5, cl0: 0.32, clMax: 1.5, stallDeg: 16, flapLift: 0.7, flapSteps: 3, engines: 1, thrust: 3300, shaft: 138000, flat: 600, spool: 0.7,
    rollRate: 1.35, pitchRate: 0.5, yawRate: 0.35, response: 6, gLimit: 3.8, gearHeight: 1.22, nose: 1.55, mainZ: -0.45, mainX: 1.3, vRotate: 28, vApproach: 33, vMax: 82, mmo: 0.3, ceiling: 4200, cruiseAlt: 2100, cruise: 62, range: 1100, seats: 4, runway: 450, width: 12, rough: true, fixedGear: true }),
  make('twin', 'Beechkraft Baron', T('Light twin'), T('Two piston engines, a low wing and retractable gear. A nimble tourer for short hops.'), { body: '#f4f5f6', accent: '#8a1f2d', second: '#2b3640' }, T('2 piston engines'), [3, 9, 3, 9], {
    cls: 'light', power: 'piston', deck: 'light', mass: 1900, zfw: 1600, tank: 390, area: 17.2, span: 12.2, length: 9.2, cd0: 0.026, k: 0.044, clAlpha: 5, cl0: 0.28, clMax: 1.5, stallDeg: 16, flapLift: 0.8, flapSteps: 3, engines: 2, thrust: 6600, shaft: 270000, flat: 1500, spool: 0.7,
    rollRate: 1.2, pitchRate: 0.44, yawRate: 0.3, response: 5.5, gLimit: 3.8, gearHeight: 1.3, nose: 2.35, mainZ: -0.6, mainX: 1.65, vRotate: 37, vApproach: 42, vMax: 105, mmo: 0.4, ceiling: 5500, cruiseAlt: 3000, cruise: 82, range: 1700, seats: 4, runway: 600, width: 15, rough: true }),
  make('utility', 'Pilatos PC-12', T('Single-engine turboprop'), T('A tough private aircraft for nine passengers. Fast for its size and happy on dirt strips.'), { body: '#f3f1ea', accent: '#2f6b4a', second: '#d8a13a' }, T('1 turboprop'), [4, 8, 4, 9], {
    cls: 'light', power: 'turboprop', deck: 'prop', mass: 4400, zfw: 3500, tank: 1220, area: 25.8, span: 16.3, length: 14.4, cd0: 0.0245, k: 0.04, clAlpha: 5.2, cl0: 0.3, clMax: 1.6, stallDeg: 16, flapLift: 1.0, flapSteps: 3, engines: 1, thrust: 13500, shaft: 940000, flat: 5600, spool: 1.3,
    rollRate: 1.05, pitchRate: 0.38, yawRate: 0.26, response: 5, gLimit: 3.4, gearHeight: 1.72, nose: 3.5, mainZ: -0.75, mainX: 2.25, vRotate: 42, vApproach: 45, vMax: 122, mmo: 0.49, ceiling: 9100, cruiseAlt: 7300, cruise: 138, range: 2800, seats: 9, runway: 800, width: 15, rough: true }),
  make('atr', 'ATK 72', T('Regional turboprop'), T('High wing, two six-blade propellers, 70 seats. The natural choice for the Congolese provinces.'), { body: '#f4f5f2', accent: '#0f6e8c', second: '#f0b429' }, T('2 turboprops'), [4, 6, 3, 8], {
    cls: 'turboprop', power: 'turboprop', deck: 'prop', mass: 21500, zfw: 19300, tank: 5000, area: 61, span: 27.1, length: 27.2, cd0: 0.0255, k: 0.034, clAlpha: 5.5, cl0: 0.32, clMax: 1.7, stallDeg: 16, flapLift: 1.15, flapSteps: 3, engines: 2, thrust: 78000, shaft: 3900000, flat: 4200, spool: 1.7,
    rollRate: 0.64, pitchRate: 0.29, yawRate: 0.17, response: 4.2, gearHeight: 2.35, nose: 8.7, mainZ: -1.15, mainX: 2.05, vRotate: 56, vApproach: 57, vMax: 134, mmo: 0.55, ceiling: 7600, cruiseAlt: 5500, cruise: 141, range: 1700, seats: 70, runway: 1250, width: 28, rough: true }),
  make('bizjet', 'Embrair Praetor', T('Business jet'), T('A sharp little jet for nine guests. Climbs like a rocket and cruises above the weather.'), { body: '#f6f6f4', accent: '#1b2733', second: '#b08a3e' }, T('2 rear turbofans'), [8, 9, 7, 8], {
    cls: 'business', power: 'jet', deck: 'business', mass: 14000, zfw: 10800, tank: 6600, area: 49, span: 20.4, length: 20.8, cd0: 0.0205, k: 0.046, clAlpha: 5.2, cl0: 0.26, clMax: 1.5, stallDeg: 16, flapLift: 1.0, flapSteps: 3, engines: 2, thrust: 64000, spool: 2,
    rollRate: 1.05, pitchRate: 0.36, yawRate: 0.18, response: 5, gLimit: 3, gearHeight: 1.98, nose: 7.7, mainZ: -1.05, mainX: 1.55, vRotate: 60, vApproach: 59, vMax: 185, mmo: 0.84, ceiling: 13700, cruiseAlt: 12500, cruise: 236, range: 6400, seats: 9, runway: 1350, width: 28 }),
  make('regional', 'Bonbardier CRJ900', T('Regional jet'), T('Light regional jet with rear-mounted engines and a high tail. Short take-offs, quick climb.'), { body: '#f2f3f1', accent: '#17806d', second: '#f0b429' }, T('2 rear turbofans'), [7, 7, 4, 6], {
    cls: 'regional', power: 'jet', deck: 'glass', mass: 35000, zfw: 30500, tank: 8800, area: 77, span: 24.9, length: 34.5, cd0: 0.0215, k: 0.046, clAlpha: 5.3, cl0: 0.27, clMax: 1.5, stallDeg: 15, flapLift: 1.05, flapSteps: 4, engines: 2, thrust: 132000, spool: 2.4,
    rollRate: 0.76, pitchRate: 0.27, yawRate: 0.14, response: 4.2, gearHeight: 2.65, nose: 14.4, mainZ: -1.6, mainX: 2.1, vRotate: 67, vApproach: 65, vMax: 180, mmo: 0.82, ceiling: 12000, cruiseAlt: 10700, cruise: 230, range: 2900, seats: 90, runway: 1700, width: 30 }),
  make('narrow', 'Airbuz A320', T('Narrow-body with side sticks'), T('Twin-engine single-aisle airliner. Balanced, forgiving and at home on every main runway.'), { body: '#eef1f3', accent: '#1f5fa8', second: '#e8a51c' }, T('2 turbofans'), [7, 6, 6, 5], {
    cls: 'narrow', power: 'jet', deck: 'side', mass: 62000, zfw: 55500, tank: 18700, area: 124, span: 35.8, length: 38.5, cd0: 0.0205, k: 0.041, clAlpha: 5.5, cl0: 0.28, clMax: 1.55, stallDeg: 15, flapLift: 1.15, flapSteps: 4, engines: 2, thrust: 240000, spool: 2.8,
    rollRate: 0.64, pitchRate: 0.23, response: 3.8, gearHeight: 3.55, nose: 15.2, mainZ: -1.5, mainX: 3.8, vRotate: 72, vApproach: 70, vMax: 188, mmo: 0.83, ceiling: 12100, cruiseAlt: 10900, cruise: 231, range: 5700, seats: 178, runway: 1900, width: 40 }),
  make('n800', 'Boeyng 737-800', T('Narrow-body with control wheels'), T('The other great single-aisle: yokes instead of sidesticks, a low stance and a lively climb.'), { body: '#f4f4f1', accent: '#b5432a', second: '#26415c' }, T('2 turbofans'), [7, 6, 6, 5], {
    cls: 'narrow', power: 'jet', deck: 'yoke', mass: 66000, zfw: 58500, tank: 20900, area: 125, span: 35.8, length: 39.5, cd0: 0.0205, k: 0.041, clAlpha: 5.5, cl0: 0.28, clMax: 1.6, stallDeg: 15, flapLift: 1.2, flapSteps: 5, engines: 2, thrust: 246000, spool: 2.8,
    rollRate: 0.6, pitchRate: 0.23, response: 3.8, gearHeight: 3.2, nose: 15.4, mainZ: -1.55, mainX: 2.95, vRotate: 74, vApproach: 72, vMax: 186, mmo: 0.83, ceiling: 12500, cruiseAlt: 11300, cruise: 231, range: 5600, seats: 186, runway: 2000, width: 40 }),
  make('wide', 'Airbuz A330', T('Long-haul wide-body'), T('Long-haul twin-aisle. Powerful and smooth, and lighter on the controls than it looks.'), { body: '#f4f4f2', accent: '#8c1c2e', second: '#d9a441' }, T('2 large turbofans'), [8, 4, 9, 3], {
    cls: 'wide', power: 'jet', deck: 'side', mass: 200000, zfw: 162000, tank: 109000, area: 362, span: 60.3, length: 63.7, cd0: 0.0185, k: 0.038, clAlpha: 5.6, cl0: 0.28, clMax: 1.6, stallDeg: 14.5, flapLift: 1.2, flapSteps: 4, engines: 2, thrust: 640000, spool: 3.4,
    rollRate: 0.44, pitchRate: 0.18, yawRate: 0.08, response: 3, gearHeight: 5.35, nose: 25.5, mainZ: -2.6, mainX: 5.3, vRotate: 76, vApproach: 72, vMax: 183, mmo: 0.86, ceiling: 12600, cruiseAlt: 11600, cruise: 242, range: 11700, seats: 290, runway: 2450, width: 45 }),
  make('x900', 'Airbuz A350', T('Carbon wide-body'), T('A long carbon-winged liner with curved wing tips. Quiet, efficient, made for a whole night aloft.'), { body: '#f7f7f5', accent: '#123b6d', second: '#4aa3d8' }, T('2 large turbofans'), [9, 5, 10, 3], {
    cls: 'wide', power: 'jet', deck: 'glass', mass: 220000, zfw: 178000, tank: 111000, area: 443, span: 64.7, length: 66.8, cd0: 0.0172, k: 0.036, clAlpha: 5.7, cl0: 0.28, clMax: 1.6, stallDeg: 14.5, flapLift: 1.2, flapSteps: 4, engines: 2, thrust: 750000, spool: 3.4,
    rollRate: 0.46, pitchRate: 0.18, yawRate: 0.08, response: 3, gearHeight: 5.5, nose: 26.6, mainZ: -2.7, mainX: 5.3, vRotate: 74, vApproach: 71, vMax: 183, mmo: 0.89, ceiling: 13100, cruiseAlt: 12200, cruise: 251, range: 15000, seats: 325, runway: 2450, width: 45 }),
  make('d9', 'Boeyng 787-9', T('Wide-body with slender wings'), T('Slender flexing wings, large windows and a gentle ride. The long-haul favourite.'), { body: '#f5f6f4', accent: '#1f7a4d', second: '#f1c232' }, T('2 large turbofans'), [9, 5, 10, 3], {
    cls: 'wide', power: 'jet', deck: 'wheel', mass: 205000, zfw: 166000, tank: 101000, area: 377, span: 60.1, length: 62.8, cd0: 0.0175, k: 0.037, clAlpha: 5.7, cl0: 0.28, clMax: 1.6, stallDeg: 14.5, flapLift: 1.2, flapSteps: 5, engines: 2, thrust: 650000, spool: 3.4,
    rollRate: 0.46, pitchRate: 0.18, yawRate: 0.08, response: 3, gearHeight: 5.3, nose: 25.8, mainZ: -2.6, mainX: 4.9, vRotate: 76, vApproach: 73, vMax: 183, mmo: 0.89, ceiling: 13100, cruiseAlt: 12200, cruise: 251, range: 14000, seats: 296, runway: 2450, width: 45 }),
  make('t300', 'Boeyng 777-300', T('Giant twin-engine wide-body'), T('The biggest twin of the fleet: six-wheel bogies and two immense engines.'), { body: '#f3f4f5', accent: '#20426b', second: '#c9302c' }, T('2 giant turbofans'), [8, 3, 10, 2], {
    cls: 'wide', power: 'jet', deck: 'yoke', mass: 270000, zfw: 220000, tank: 145000, area: 437, span: 64.8, length: 73.9, cd0: 0.0178, k: 0.038, clAlpha: 5.6, cl0: 0.28, clMax: 1.65, stallDeg: 14.5, flapLift: 1.25, flapSteps: 5, engines: 2, thrust: 1026000, spool: 3.7,
    rollRate: 0.4, pitchRate: 0.165, yawRate: 0.07, response: 2.8, gearHeight: 5.6, nose: 29.8, mainZ: -2.9, mainX: 5.5, vRotate: 80, vApproach: 75, vMax: 182, mmo: 0.89, ceiling: 13100, cruiseAlt: 11300, cruise: 251, range: 13600, seats: 380, runway: 2800, width: 45 }),
  make('cargo', 'Boeyng 747-400F', T('Four-engine freighter'), T('Windowless heavy freighter with four engines. Enormous thrust and a very firm landing gear.'), { body: '#d9dde0', accent: '#e06a1b', second: '#26313b' }, T('4 turbofans'), [7, 3, 8, 2], {
    cls: 'cargo', power: 'jet', deck: 'yoke', mass: 232000, zfw: 190000, tank: 150000, area: 432, span: 61.5, length: 62, cd0: 0.0205, k: 0.04, clAlpha: 5.4, cl0: 0.29, clMax: 1.6, stallDeg: 14.5, flapLift: 1.25, flapSteps: 5, engines: 4, thrust: 850000, spool: 3.2,
    rollRate: 0.4, pitchRate: 0.165, yawRate: 0.07, response: 2.8, gearHeight: 5.45, nose: 24.5, mainZ: -2.8, mainX: 5.5, vRotate: 78, vApproach: 75, vMax: 184, mmo: 0.86, ceiling: 13000, cruiseAlt: 11000, cruise: 245, range: 9200, seats: 0, runway: 2750, width: 45 }),
  // Three demonstration jets, without weapons: they are won with experience and fly in free flight only
  make('falcon', 'Griben JAS 39', T('Fighter jet, delta wing'), T('Compact cranked-delta jet with canards, flown unarmed. Quick to roll and easy to trust.'), { body: '#7d8a94', accent: '#e8a51c', second: '#39444d' }, T('{0}, afterburning', 1), [10, 10, 3, 7], {
    cls: 'fighter', power: 'jet', deck: 'fighter', mass: 9800, zfw: 7600, tank: 3200, area: 38, span: 9.6, chord: 4.4, length: 15.4, cd0: 0.0195, k: 0.12, clAlpha: 3.5, cl0: 0.06, clMax: 1.6, stallDeg: 26, flapLift: 0.35, flapSteps: 2, engines: 1, thrust: 68000, afterburner: 108000, spool: 1.4,
    rollRate: 4.2, pitchRate: 0.95, yawRate: 0.34, response: 6, gLimit: 9, gearHeight: 1.92, nose: 4.6, mainZ: -1.1, mainX: 1.35, vRotate: 72, vApproach: 72, vMax: 400, mmo: 1.95, ceiling: 15000, cruiseAlt: 10000, cruise: 265, range: 2200, seats: 1, runway: 1500, width: 28 }, 2),
  make('raptor', 'Raptar F-22', T('Fighter jet, twin tail'), T('Large twin-engine jet with canted fins, flown unarmed. Tremendous acceleration and a very stable nose.'), { body: '#5f6b75', accent: '#2d9cdb', second: '#2b333a' }, T('{0}, afterburning', 2), [10, 9, 4, 6], {
    cls: 'fighter', power: 'jet', deck: 'fighter', mass: 19500, zfw: 15000, tank: 7000, area: 66, span: 13.4, chord: 5.4, length: 19.2, cd0: 0.0205, k: 0.105, clAlpha: 3.8, cl0: 0.05, clMax: 1.7, stallDeg: 27, flapLift: 0.4, flapSteps: 2, engines: 2, thrust: 158000, afterburner: 262000, spool: 1.5,
    rollRate: 3.4, pitchRate: 0.85, yawRate: 0.3, response: 5, gLimit: 9, gearHeight: 2.15, nose: 5.9, mainZ: -1.3, mainX: 1.75, vRotate: 74, vApproach: 74, vMax: 420, mmo: 2.1, ceiling: 16000, cruiseAlt: 11000, cruise: 270, range: 2800, seats: 1, runway: 1600, width: 30 }, 4),
  make('viper', 'Grumnan X-29', T('Fighter jet, forward-swept wing'), T('Forward-swept wings and razor-sharp controls, flown unarmed. Breathtaking, and demanding when slow.'), { body: '#a23b2a', accent: '#f4f1e6', second: '#2c2a2a' }, T('{0}, afterburning', 1), [10, 10, 3, 7], {
    cls: 'fighter', power: 'jet', deck: 'fighter', mass: 12200, zfw: 9500, tank: 3900, area: 44, span: 11.8, chord: 4.1, length: 16.9, cd0: 0.0205, k: 0.1, clAlpha: 4, cl0: 0.05, clMax: 1.85, stallDeg: 30, flapLift: 0.35, flapSteps: 2, engines: 1, thrust: 92000, afterburner: 146000, spool: 1.3,
    rollRate: 5, pitchRate: 1.15, yawRate: 0.42, response: 7, gLimit: 9.5, gearHeight: 1.98, nose: 5, mainZ: -1.15, mainX: 1.45, vRotate: 70, vApproach: 70, vMax: 400, mmo: 1.9, ceiling: 15000, cruiseAlt: 10000, cruise: 265, range: 2000, seats: 1, runway: 1500, width: 28 }, 6),
];

export const vehicleById = (id: string) => VEHICLES.find((v) => v.id === id) ?? VEHICLES.find((v) => v.id === 'narrow')!;
export const isFighter = (d: VehicleDef) => d.spec.cls === 'fighter';
export const CLASS_LABEL: Record<AircraftClass, string> = {
  light: T('Light aircraft'), turboprop: T('Regional turboprop'), business: T('Business jet'), regional: T('Regional jet'), narrow: T('Narrow-body airliner'), wide: T('Wide-body airliner'), cargo: T('Freighter'), fighter: T('Fighter jet, to unlock'),
};
export const CLASS_ORDER: AircraftClass[] = ['light', 'turboprop', 'business', 'regional', 'narrow', 'wide', 'cargo', 'fighter'];

/** Fuel burnt per kilometre in cruise, from the drag of the aircraft at its cruise altitude (see AircraftSim.flow). */
export function burnPerKm(s: AircraftSpec, mass = s.mass): number {
  const rho = 1.225 * Math.exp(-s.cruiseAlt / 9200), q = 0.5 * rho * s.cruise ** 2, cl = (mass * 9.81) / (q * s.area), drag = q * s.area * (s.cd0 + 0.0012 + s.k * cl * cl);
  if (s.power === 'jet') return (drag * 1.6e-5 * 1000) / s.cruise;
  return ((s.shaft * 0.09 + (0.91 * drag * s.cruise) / 0.84) * (0.3 / 3.6e6) * 1000) / s.cruise;
}
/** Fuel for a trip: cruise, climb allowance, 45 minutes of reserve. */
export function tripFuel(s: AircraftSpec, km: number) {
  const b = burnPerKm(s), trip = b * km * 1.05 + b * (Math.min(km, 260) * 0.8 + Math.min(Math.max(0, km - 260), 700) * 0.35), reserve = b * s.cruise * 2.7;
  return { trip, reserve, total: Math.min(s.tank, Math.max(s.tank * 0.12, trip + reserve)) };
}
/** Seconds of play the cruise lasts on a short flight, whatever the distance. */
export const cruiseWait = (km: number) => clamp(12 + 175 * Math.sqrt(Math.max(0, km - 60) / 6000), 12, 200);
/** Seconds of play of a short flight, from the runway to the runway. */
export function playTime(s: AircraftSpec, km: number) {
  const jet = s.power === 'jet', ends = Math.min(km, jet ? 320 : 90), hop = km < 140;
  return 40 + (ends * 1000) / (s.cruise * 0.6) / (hop ? 6 : 15) + (km > ends ? cruiseWait(km) : 0) + (jet ? 65 : 50);
}
/** Block time in seconds: cruise at the usual speed, with climb, descent and approach. */
export function tripTime(s: AircraftSpec, km: number) {
  const slow = Math.min(km, s.power === 'jet' ? 320 : 90);
  return ((km - slow) * 1000) / s.cruise + (slow * 1000) / (s.cruise * 0.66) + 420;
}

/** Paint schemes, all original: the name of an airline has one letter changed, its colours only recall a country. */
export interface Livery {
  id: string;
  airline: string;
  /** Shown under the name: where the colours come from. */
  note: string;
  body: string;
  accent: string;
  second: string;
  third?: string;
  tail: 'plain' | 'waves' | 'star' | 'bands' | 'rays' | 'river' | 'hills';
  side: 'sweep' | 'line' | 'belly' | 'bare' | 'flag' | 'crest';
  /** Engine nacelles take the accent colour. */
  engines?: boolean;
  for: AircraftClass[];
}
const AIR: AircraftClass[] = ['turboprop', 'regional', 'narrow', 'wide'], ALL: AircraftClass[] = ['light', 'turboprop', 'business', 'regional', 'narrow', 'wide', 'cargo'];
export const LIVERIES: Livery[] = [
  { id: 'house', airline: 'World in Motion', note: T('Factory colours of the aircraft'), body: '', accent: '', second: '', tail: 'plain', side: 'sweep', for: [...ALL, 'fighter'] },
  { id: 'nzadi', airline: 'Kongo Airways', note: T('Original colours for the national carrier: white, with red, yellow and blue bands'), body: '#fafbfb', accent: '#1d35b0', second: '#ffd21e', third: '#e0301e', tail: 'river', side: 'crest', for: AIR },
  { id: 'lola', airline: 'Air Kongo', note: T('Original colours for the new national airline: deep blue, red and yellow'), body: '#f8f8f6', accent: '#0b2f6b', second: '#d8232a', third: '#f6c51b', tail: 'bands', side: 'belly', engines: true, for: AIR },
  { id: 'rdc', airline: 'Drapeau RDC', note: T('National colours of the DRC: sky blue, red diagonal edged in yellow, star'), body: '#f6f9fb', accent: '#0a86e8', second: '#ce1021', third: '#f7d618', tail: 'star', side: 'flag', engines: true, for: ALL },
  { id: 'hexagone', airline: 'Air Franse', note: T('Original colours that recall France: white with blue and red stripes'), body: '#fafafa', accent: '#0d2456', second: '#d6202e', third: '#ffffff', tail: 'bands', side: 'bare', for: AIR },
  { id: 'abyssinia', airline: 'Ethiopean Airlines', note: T('Original colours that recall Ethiopia: green, yellow and red wings'), body: '#f7f6f1', accent: '#16803c', second: '#f4c51d', third: '#c9252b', tail: 'waves', side: 'line', for: [...AIR, 'cargo'] },
  { id: 'savanna', airline: 'Kenia Airways', note: T('Original colours that recall Kenya: black, red and green'), body: '#f8f7f3', accent: '#a8182a', second: '#151515', third: '#1f7a3f', tail: 'rays', side: 'belly', for: AIR },
  { id: 'collines', airline: 'RwandAyr', note: T('Original colours that recall Rwanda: blue, yellow and green hills'), body: '#f4f8fb', accent: '#1187c9', second: '#f3cf2d', third: '#1f7f43', tail: 'hills', side: 'sweep', for: AIR },
  { id: 'fret', airline: 'Kargolux', note: T('Original colours for a freight airline: grey and red'), body: '#e9ebec', accent: '#c7371f', second: '#22303c', tail: 'plain', side: 'belly', for: ['cargo', 'turboprop', 'narrow'] },
  { id: 'flykaa', airline: 'FlyKAA', note: T('Original colours for a Congolese domestic network: green, gold and white'), body: '#f7f8f5', accent: '#0f7a4a', second: '#f2b51f', third: '#0c3d5e', tail: 'rays', side: 'sweep', for: [...AIR, 'cargo'] },
  { id: 'azky', airline: 'Azky Airlines', note: T('Original colours for a West African network: violet, turquoise and orange'), body: '#f8f8f8', accent: '#5a2a82', second: '#17a7a0', third: '#f08a24', tail: 'waves', side: 'line', for: AIR },
  { id: 'turkich', airline: 'Turkich Airlines', note: T('Original colours for a carrier between continents: white and deep red'), body: '#fbfbfb', accent: '#b3122a', second: '#3b4550', third: '#e8e9ea', tail: 'plain', side: 'bare', for: ['narrow', 'wide', 'cargo'] },
  { id: 'prive', airline: 'Mbote Privé', note: T('Fictional private owner: pearl white, black and copper'), body: '#f3f0ea', accent: '#1d2227', second: '#a9743c', tail: 'plain', side: 'line', for: ['light', 'business'] },
  { id: 'ecole', airline: 'École Ndolo', note: T('Fictional flying school: bright orange for visibility'), body: '#fbfaf6', accent: '#e4611b', second: '#1d3f66', tail: 'plain', side: 'sweep', for: ['light'] },
];
/** Names given by the player, by aircraft; everything on screen and on the placards of the cockpit follows. */
const STOCK = Object.fromEntries(VEHICLES.map((v) => [v.id, v.name]));
export const NAME_MAX = 20;
export const stockName = (id: string) => STOCK[id] ?? '';
export function applyNames(names: Record<string, string>) {
  for (const v of VEHICLES) v.name = names[v.id]?.trim().slice(0, NAME_MAX) || STOCK[v.id];
}
export const liveriesFor = (d: VehicleDef) => LIVERIES.filter((l) => l.for.includes(d.spec.cls));
/** The paint of an aircraft; the factory scheme takes the colours of the aircraft itself. */
export function liveryOf(d: VehicleDef, id: string): Livery {
  const l = liveriesFor(d).find((q) => q.id === id) ?? LIVERIES[0];
  return l.id === 'house' ? { ...l, body: d.colors.body, accent: d.colors.accent, second: d.colors.second } : l;
}
