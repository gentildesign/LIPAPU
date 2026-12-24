import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { clamp01, lerp, smoothstep } from '@/core/math';
import type { TimeOfDay, WeatherKind } from '@/core/types';

/**
 * The single source of truth for light, haze and clouds. Sky, fog, clouds, water, materials and audio all read it,
 * so every surface agrees on what the air looks like.
 */
export interface AtmosphereState {
  time: TimeOfDay;
  weather: WeatherKind;
  /** Direction towards the key light (sun, or moon at night). */
  lightDir: Vector3;
  /** Direction towards the real sun, even below the horizon. */
  sunDir: Vector3;
  lightColor: Color3;
  lightIntensity: number;
  /** Haze colour looking towards / away from the sun. */
  hazeSun: Color3;
  hazeSky: Color3;
  zenith: Color3;
  ambient: Color3;
  fogDensity: number;
  fogInvHeight: number;
  /** 0 = day, 1 = night: drives windows, street lights and vehicle lamps. */
  night: number;
  wetness: number;
  rain: number;
  exposure: number;
  cloudCoverage: number;
  cloudBase: number;
  cloudTop: number;
  cloudDensity: number;
  cirrus: number;
  wind: Vector3;
  /** Short lightning pulse, 0..1. */
  flash: number;
  turbulence: number;
  /** Share of the sky hidden by a grey sheet of cloud. */
  veil: number;
  /** 0 = day, 1 = stars and moon. */
  stars: number;
}

export const atmo: AtmosphereState = {
  time: 'afternoon', weather: 'clear', lightDir: new Vector3(0.4, 0.8, 0.3).normalize(), sunDir: new Vector3(0.4, 0.8, 0.3).normalize(),
  lightColor: new Color3(1, 1, 1), lightIntensity: 3, hazeSun: new Color3(1, 1, 1), hazeSky: new Color3(0.6, 0.7, 0.85), zenith: new Color3(0.2, 0.4, 0.8),
  ambient: new Color3(0.4, 0.5, 0.6), fogDensity: 0.00003, fogInvHeight: 1 / 1500, night: 0, wetness: 0, rain: 0, exposure: 1, cloudCoverage: 0.3, cloudBase: 1300,
  cloudTop: 2700, cloudDensity: 1, cirrus: 0.4, wind: new Vector3(6, 0, 3), flash: 0, turbulence: 0, veil: 0, stars: 0,
};

const R0 = 6360e3, RA = 6440e3, HR = 8000, HM = 1250;
const BR = [5.802e-6, 13.558e-6, 33.1e-6];
const BO = [0.65e-6, 1.881e-6, 0.085e-6];

function raySphere(oy: number, dy: number, r: number): number {
  // origin (0, oy, 0), unit direction with vertical part dy
  const b = oy * dy, c = oy * oy - r * r, d = b * b - c;
  return d < 0 ? -1 : -b + Math.sqrt(d);
}

export class SkyModel {
  sun = new Vector3(0, 1, 0);
  mie = 4e-6;
  power = 22;
  private od = [0, 0, 0];

  /** Optical depth from height h along a ray with vertical cosine mu: Rayleigh, Mie, ozone path. */
  private depth(h: number, mu: number, steps: number) {
    const oy = R0 + h;
    const t = raySphere(oy, mu, RA);
    const ds = t / steps;
    let r = 0, m = 0, o = 0;
    for (let i = 0; i < steps; i++) {
      const s = (i + 0.5) * ds;
      const y = Math.sqrt(oy * oy + s * s + 2 * oy * s * mu) - R0;
      if (y < -500) return ((this.od[0] = 1e9), (this.od[1] = 1e9), (this.od[2] = 1e9)), this.od;
      r += Math.exp(-Math.max(y, 0) / HR) * ds;
      m += Math.exp(-Math.max(y, 0) / HM) * ds;
      o += Math.max(0, 1 - Math.abs(y - 25000) / 15000) * ds;
    }
    this.od[0] = r;
    this.od[1] = m;
    this.od[2] = o;
    return this.od;
  }

  transmittance(mu: number, out: Color3): Color3 {
    const [r, m, o] = this.depth(50, mu, 24);
    out.r = Math.exp(-(BR[0] * r + this.mie * 1.1 * m + BO[0] * o));
    out.g = Math.exp(-(BR[1] * r + this.mie * 1.1 * m + BO[1] * o));
    out.b = Math.exp(-(BR[2] * r + this.mie * 1.1 * m + BO[2] * o));
    return out;
  }

  /** Single scattering plus a cheap multiple-scattering term, looking along (dx,dy,dz) from the ground. */
  radiance(dx: number, dy: number, dz: number, out: Color3): Color3 {
    const h0 = 80;
    const mu = Math.max(dy, 0.0015);
    const oy = R0 + h0;
    const t = raySphere(oy, mu, RA);
    const N = 16;
    const cosT = dx * this.sun.x + dy * this.sun.y + dz * this.sun.z;
    const pr = 0.0596831 * (1 + cosT * cosT);
    const g = 0.78, g2 = g * g;
    const pm = 0.1193662 * (((1 - g2) * (1 + cosT * cosT)) / ((2 + g2) * Math.pow(1 + g2 - 2 * g * cosT, 1.5)));
    let r = 0, gg = 0, b = 0, or = 0, om = 0, oo = 0, prev = 0;
    for (let i = 0; i < N; i++) {
      // Quadratic spacing: more samples close to the eye where the air is dense.
      const f = (i + 1) / N;
      const s1 = t * f * f;
      const ds = s1 - prev;
      const s = (s1 + prev) / 2;
      prev = s1;
      const rr = Math.sqrt(oy * oy + s * s + 2 * oy * s * mu);
      const y = rr - R0;
      const dr = Math.exp(-y / HR) * ds, dm = Math.exp(-y / HM) * ds;
      or += dr;
      om += dm;
      oo += Math.max(0, 1 - Math.abs(y - 25000) / 15000) * ds;
      // Local sun zenith cosine at the sample point.
      const muS = (oy * this.sun.y + s * cosT) / rr;
      const l = this.depth(y, muS, 6);
      const lr = l[0], lm = l[1], lo = l[2];
      const ext = this.mie * 1.1 * (om + lm);
      const tr = Math.exp(-(BR[0] * (or + lr) + ext + BO[0] * (oo + lo)));
      const tg = Math.exp(-(BR[1] * (or + lr) + ext + BO[1] * (oo + lo)));
      const tb = Math.exp(-(BR[2] * (or + lr) + ext + BO[2] * (oo + lo)));
      const ms = 0.32 / (4 * Math.PI);
      r += tr * (dr * BR[0] * (pr + ms) + dm * this.mie * (pm + ms));
      gg += tg * (dr * BR[1] * (pr + ms) + dm * this.mie * (pm + ms));
      b += tb * (dr * BR[2] * (pr + ms) + dm * this.mie * (pm + ms));
    }
    out.r = r * this.power;
    out.g = gg * this.power;
    out.b = b * this.power;
    return out;
  }
}

/** Local solar hour of each named time of day. */
export const TIME_HOUR: Record<TimeOfDay, number> = { sunrise: 6.38, morning: 8.15, afternoon: 14.85, sunset: 17.68, night: 21.5 };
/** Azimuth (from north, clockwise) and elevation of the sun in degrees, on a day in mid-April. */
export function sunAt(hour: number, lat: number): [number, number] {
  const D = Math.PI / 180, d = 8 * D, p = lat * D, h = (hour - 12) * 15 * D, up = Math.sin(p) * Math.sin(d) + Math.cos(p) * Math.cos(d) * Math.cos(h);
  return [Math.atan2(-Math.cos(d) * Math.sin(h), Math.sin(d) * Math.cos(p) - Math.cos(d) * Math.cos(h) * Math.sin(p)) / D, Math.asin(up) / D];
}

interface WeatherDef {
  coverage: number; base: number; top: number; density: number; cirrus: number; fog: number; fogH: number; overcast: number; rain: number; wet: number; mie: number; wind: number; turb: number; veil: number; dark: number;
}
export const WEATHER_DEFS: Record<WeatherKind, WeatherDef> = {
  clear: { coverage: 0.3, base: 1500, top: 2700, density: 0.9, cirrus: 0.45, fog: 0.000032, fogH: 1500, overcast: 0, rain: 0, wet: 0, mie: 6e-6, wind: 4, turb: 0.1, veil: 0, dark: 0.62 },
  cloudy: { coverage: 0.58, base: 1300, top: 3100, density: 1, cirrus: 0.75, fog: 0.00005, fogH: 1500, overcast: 0.45, rain: 0, wet: 0, mie: 9e-6, wind: 8, turb: 0.3, veil: 0.3, dark: 0.62 },
  rain: { coverage: 0.8, base: 950, top: 3300, density: 1.25, cirrus: 1, fog: 0.00026, fogH: 1300, overcast: 0.86, rain: 0.65, wet: 1, mie: 14e-6, wind: 12, turb: 0.55, veil: 0.97, dark: 0.62 },
  fog: { coverage: 0.42, base: 1300, top: 2300, density: 0.8, cirrus: 0.8, fog: 0.0068, fogH: 240, overcast: 0.55, rain: 0, wet: 0.35, mie: 26e-6, wind: 1.5, turb: 0.05, veil: 0.7, dark: 0.62 },
  storm: { coverage: 0.93, base: 750, top: 4800, density: 1.6, cirrus: 1, fog: 0.0004, fogH: 1500, overcast: 0.97, rain: 1, wet: 1, mie: 18e-6, wind: 22, turb: 1, veil: 0.97, dark: 0.34 },
};

const dirFrom = (azDeg: number, elDeg: number) => {
  const a = (azDeg * Math.PI) / 180, e = (elDeg * Math.PI) / 180;
  return new Vector3(Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e));
};

export const skyModel = new SkyModel();

/** The weather of the moment: a definition, or a mix of two while it changes. */
let now: WeatherDef = { ...WEATHER_DEFS.clear };
/** Height of the surrounding land in the local axes: clouds and haze follow it. */
let lift = 0;

export function configureAtmosphere(time: TimeOfDay, weather: WeatherKind) {
  lift = 0;
  applyAtmosphere(TIME_HOUR[time], -4.3, weather, weather, 1);
}

/** Recomputes every derived quantity for a local hour, a latitude and a weather, or a mix of two weathers. */
export function applyAtmosphere(hour: number, lat: number, from: WeatherKind, to: WeatherKind, mix: number) {
  const A = WEATHER_DEFS[from], B = WEATHER_DEFS[to], w = (now = Object.fromEntries((Object.keys(A) as (keyof WeatherDef)[]).map((k) => [k, k === 'fog' || k === 'fogH' ? A[k] * Math.pow(B[k] / A[k], mix) : lerp(A[k], B[k], mix)])) as unknown as WeatherDef);
  const [az, el] = sunAt(hour, lat);
  atmo.time = el < -7 ? 'night' : el < 11 ? (hour < 12 ? 'sunrise' : 'sunset') : hour < 12 ? 'morning' : 'afternoon';
  atmo.weather = mix < 0.5 ? from : to;
  atmo.sunDir = dirFrom(az, el);
  skyModel.sun.copyFrom(atmo.sunDir);
  skyModel.mie = w.mie;
  atmo.stars = smoothstep(-5, -11, el);
  atmo.veil = w.veil;
  atmo.night = Math.max(smoothstep(4, -8, el), w.wet * (w.dark < 0.5 ? 0.45 : 0.22), 0.55 * smoothstep(12, 6, el));
  const trans = skyModel.transmittance(Math.max(atmo.sunDir.y, 0.03), new Color3()), over = w.overcast;
  if (el < -5.5) {
    atmo.lightDir = dirFrom(130, 46);
    atmo.lightColor.set(0.55, 0.68, 1);
    atmo.lightIntensity = 0.36 * (1 - over * 0.7) * smoothstep(-5.5, -11, el);
  } else {
    atmo.lightDir = atmo.sunDir.y > 0.02 ? atmo.sunDir.clone() : dirFrom(az, 1.2);
    const m = Math.max(trans.r, trans.g, trans.b, 1e-4);
    atmo.lightColor.set(lerp(trans.r / m, 1, over * 0.7), lerp(trans.g / m, 1, over * 0.7), lerp(trans.b / m, 1, over * 0.7));
    atmo.lightIntensity = 5.2 * Math.pow(m, 0.8) * (1 - over * 0.93) * smoothstep(-3, 1.5, el);
  }
  const hx = atmo.sunDir.x, hz = atmo.sunDir.z, hl = Math.hypot(hx, hz) || 1;
  const c = new Color3();
  const at = (kx: number, y: number, kz: number, out: Color3) => {
    const l = Math.hypot(kx, y, kz);
    skyColor(kx / l, y / l, kz / l, c);
    out.copyFrom(c);
  };
  // With a low sun the colours change quickly near the ground, so the haze is read closer to the horizon
  const eh = lerp(0.055, 0.03, smoothstep(14, 8, el) * smoothstep(-2, 1, el));
  at(hx / hl, eh, hz / hl, atmo.hazeSun);
  const side = new Color3(), back = new Color3();
  at(-hz / hl, eh, hx / hl, side);
  at(-hx / hl, eh, -hz / hl, back);
  atmo.hazeSky.set((side.r + back.r) / 2, (side.g + back.g) / 2, (side.b + back.b) / 2);
  at(0.01, 1, 0.01, atmo.zenith);
  atmo.ambient.set((atmo.zenith.r + atmo.hazeSky.r) / 2, (atmo.zenith.g + atmo.hazeSky.g) / 2, (atmo.zenith.b + atmo.hazeSky.b) / 2);
  if (hour < 12) w.fog *= 1 + 0.5 * smoothstep(20, 6, el);
  atmo.wetness = w.wet;
  atmo.rain = w.rain;
  atmo.cloudCoverage = w.coverage;
  atmo.cloudDensity = w.density;
  atmo.cirrus = w.cirrus;
  atmo.turbulence = w.turb;
  atmo.wind.set(w.wind * 0.86, 0, w.wind * 0.5);
  atmo.flash = 0;
  const lum = 0.3 * atmo.ambient.r + 0.55 * atmo.ambient.g + 0.15 * atmo.ambient.b;
  // Eye-like adaptation: dim scenes are lifted, but night still reads as night.
  atmo.exposure = lerp(clamp01(0.55 / (lum + 0.35)) * 0.9 + 0.55, 1.9, smoothstep(-3, -9, el));
  liftAir(lift);
}
/** Keeps clouds and haze at their height above the land when the ground rises or the local axes move. */
export function liftAir(y: number) {
  lift = y;
  atmo.fogInvHeight = 1 / now.fogH;
  atmo.fogDensity = now.fog * Math.exp(Math.min(y / now.fogH, 30));
  atmo.cloudBase = now.base + y;
  atmo.cloudTop = now.top + y;
}
export const airLift = () => lift;

const NIGHT = [0.0095, 0.0145, 0.0275];
/** Final sky colour in a direction (without clouds, sun disc or stars). */
export function skyColor(dx: number, dy: number, dz: number, out: Color3): Color3 {
  skyModel.radiance(dx, dy, dz, out);
  const w = now;
  const horizon = Math.pow(1 - clamp01(dy), 5);
  // Kinshasa's own glow near the horizon after dark.
  out.r += NIGHT[0] * (1 + horizon * 5);
  out.g += NIGHT[1] * (1 + horizon * 2.2);
  out.b += NIGHT[2] * (1 + horizon * 0.6);
  if (w.overcast > 0) {
    const l = (out.r * 0.3 + out.g * 0.55 + out.b * 0.15) * lerp(1, w.dark, w.overcast);
    const t = w.overcast * 0.85;
    out.r = lerp(out.r, l * 0.95, t);
    out.g = lerp(out.g, l * 1.0, t);
    out.b = lerp(out.b, l * 1.07, t);
  }
  return out;
}
