/** Shared domain types. Kept free of engine imports so UI code can use them cheaply. */

/** What an aircraft is; decides its cockpit, sounds, handling limits and where it may land. */
export type AircraftClass = 'light' | 'turboprop' | 'business' | 'regional' | 'narrow' | 'wide' | 'cargo' | 'fighter';
export type QualityLevel = 'low' | 'medium' | 'high' | 'ultra';
/** Cities built from map data. */
export type CityId = 'kinshasa' | 'paris' | 'addis' | 'kigali' | 'nairobi' | 'lubumbashi' | 'goma' | 'mbujimayi' | 'matadi';
/** Invented regions, kept from the first version as free-flight areas. */
export type FictionId = 'mountains' | 'coast' | 'desert' | 'opensky';
export type WorldId = CityId | FictionId | 'route';
export type TimeOfDay = 'sunrise' | 'morning' | 'afternoon' | 'sunset' | 'night';
export type WeatherKind = 'clear' | 'cloudy' | 'rain' | 'fog' | 'storm';
export type CameraMode = 'cockpit' | 'cabin' | 'chase' | 'wing' | 'gear' | 'cinematic' | 'free';
export type AssistLevel = 'beginner' | 'realistic' | 'advanced';

export const CITIES: CityId[] = ['kinshasa', 'paris', 'addis', 'kigali', 'nairobi', 'lubumbashi', 'goma', 'mbujimayi', 'matadi'];
export const FICTION: FictionId[] = ['mountains', 'coast', 'desert', 'opensky'];
export const TIMES: TimeOfDay[] = ['sunrise', 'morning', 'afternoon', 'sunset', 'night'];
export const WEATHERS: WeatherKind[] = ['clear', 'cloudy', 'rain', 'fog', 'storm'];
export const CAMERA_MODES: CameraMode[] = ['cockpit', 'cabin', 'chase', 'wing', 'gear', 'cinematic', 'free'];
export const ASSISTS: AssistLevel[] = ['beginner', 'realistic', 'advanced'];

export type StartKind = 'runway' | 'stand' | 'air' | 'final';
export interface LaunchConfig {
  vehicleId: string;
  livery: string;
  /** ICAO code of the departure airport, or '' in an invented region. */
  from: string;
  /** ICAO code of the destination; null = local flight around the departure airport. */
  to: string | null;
  world: WorldId;
  time: TimeOfDay;
  weather: WeatherKind;
  /** Mission id, or null for free flight. */
  missionId: string | null;
  start: StartKind;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/** Everything a HUD needs. Written by the simulation every frame, read by the UI in its own animation frame. */
export interface Telemetry {
  cls: AircraftClass | null;
  x: number; y: number; z: number;
  heading: number; pitch: number; roll: number;
  /** m/s along the velocity vector. */
  speed: number;
  /** Indicated and true airspeed, m/s. */
  ias: number;
  tas: number;
  mach: number;
  /** Metres above mean sea level. */
  altitude: number;
  /** Height above ground, metres. */
  agl: number;
  verticalSpeed: number;
  throttle: number;
  brake: number;
  g: number;
  aoa: number;
  slip: number;
  stall: boolean;
  gear: number;
  flaps: number;
  flapSteps: number;
  spoilers: number;
  engines: { n1: number; running: boolean; starting: boolean }[];
  /** Share of full thrust or power delivered now. */
  thrust: number;
  prop: boolean;
  afterburner: number;
  parkingBrake: boolean;
  onGround: boolean;
  assist: AssistLevel;
  flightMode: string;
  lights: boolean;
  /** Exterior lights one by one, when the aircraft has an interactive cockpit; otherwise `lights` drives them all. */
  lamps?: { nav: boolean; beacon: boolean; strobe: boolean; landing: boolean; taxi: boolean; logo: boolean; wing: boolean; turnoff: boolean };
  /** Fuel on board and capacity in kg, flow in kg/h. */
  fuel: number;
  fuelMax: number;
  fuelFlow: number;
  mass: number;
  windDir: number;
  windKt: number;
  /** Outside air temperature, °C. */
  oat: number;
  // speeds for the tapes, m/s
  vStall: number;
  vRotate: number;
  vApproach: number;
  vMax: number;
  ap: { on: boolean; at: boolean; lat: 'HDG' | 'NAV' | 'LOC' | 'ROLL'; vert: 'ALT' | 'VS' | 'FLCH' | 'GS' | 'FLARE' | 'PITCH'; hdg: number; alt: number; spd: number; vs: number; appr: boolean };
  district: string;
}

export function createTelemetry(): Telemetry {
  return {
    cls: null, x: 0, y: 0, z: 0, heading: 0, pitch: 0, roll: 0, speed: 0, ias: 0, tas: 0, mach: 0, altitude: 0, agl: 0,
    verticalSpeed: 0, throttle: 0, brake: 0, g: 1, aoa: 0, slip: 0, stall: false, gear: 1, flaps: 0, flapSteps: 4, spoilers: 0, engines: [], thrust: 0, prop: false,
    afterburner: 0, parkingBrake: false, onGround: true, assist: 'realistic', flightMode: 'MANUAL', lights: false,
    fuel: 0, fuelMax: 1, fuelFlow: 0, mass: 0, windDir: 0, windKt: 0, oat: 15, vStall: 50, vRotate: 70, vApproach: 70, vMax: 190,
    ap: { on: false, at: false, lat: 'HDG', vert: 'ALT', hdg: 0, alt: 0, spd: 0, vs: 0, appr: false }, district: '',
  };
}
