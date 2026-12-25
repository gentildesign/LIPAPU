import { clamp, wrapPi } from '@/core/math';
import type { AircraftSpec } from '@/vehicles/catalog';
import type { AirportInfo } from './airports';
import { gcAt, gcKm } from './geo';

export const FT = 3.28084;
/** Rounds metres to a whole number of `step` feet, as altitudes are given on the radio. */
export const roundFt = (m: number, step = 500) => (Math.round((m * FT) / step) * step) / FT;

/** Cruise altitude for a distance, metres above the sea: short hops stay low, long flights use the full ceiling. */
export function cruiseAltitude(s: AircraftSpec, a: AirportInfo, b: AirportInfo | null, height?: (lat: number, lon: number) => number): number {
  const km = b ? gcKm(a, b) : 40, base = Math.max(a.elev, b?.elev ?? 0);
  let hills = base;
  if (height && b) for (let i = 1; i < 40; i++) { const p = gcAt(a, b, i / 40); hills = Math.max(hills, height(p.lat, p.lon)); }
  const above = km < 45 ? 850 : 850 + (km - 45) * 25;
  return roundFt(Math.min(Math.max(Math.min(s.cruiseAlt, base + above), hills + 500), s.ceiling * 0.96), km > 400 ? 1000 : 500);
}
/** Kilometres before the runway where a three-degree descent has to begin. */
export const descentKm = (cruise: number, elev: number, s: AircraftSpec) => Math.max(0, cruise - elev) / (s.power === 'jet' ? 48 : 46) + (s.power === 'jet' ? 17 : 8);

/** One landing direction in local metres, with what the pilot needs to join it. */
export interface Approach {
  name: string;
  x: number;
  z: number;
  y: number;
  heading: number;
  length: number;
  width: number;
  /** Height of the level segment before the glide path, in local y, and its distance from the threshold. */
  alt: number;
  dist: number;
  /** Lowest clearance above the terrain along the final approach. */
  clear: number;
}

/** Works out how to join a runway: how high the terrain forces the approach, and how long the final gets. */
export function planApproach(e: { name: string; x: number; z: number; heading: number; length: number; width: number }, y: number, s: AircraftSpec, ground: (x: number, z: number) => number): Approach {
  const jet = s.power === 'jet', min = jet ? 13500 : s.cls === 'light' ? 5200 : 9000, sn = Math.sin(e.heading), cs = Math.cos(e.heading);
  let clear = 1e9, top = -1e9;
  for (let d = 1200; d <= min + 6000; d += 400) {
    const g = Math.max(ground(e.x - sn * d, e.z - cs * d), 0);
    if (d < min) clear = Math.min(clear, y + (d + 300) * 0.0524 - g);
    for (const o of [-2500, 0, 2500]) top = Math.max(top, ground(e.x - sn * d + cs * o, e.z - cs * d - sn * o));
  }
  const alt = Math.max(y + (min + 300) * 0.0524 * 0.94, top + 250);
  return { ...e, y, alt, dist: Math.max(min, (alt - y) / 0.0524 + 2600), clear };
}

/** Approaches of an airport, best first: into the wind, clear of hills, long enough. */
export function rankApproaches(list: Approach[], wind: { x: number; z: number }, need: number, wide: number): Approach[] {
  const cost = (a: Approach) => (Math.sin(a.heading) * wind.x + Math.cos(a.heading) * wind.z) * 6 + (a.clear < 90 ? 300 + (90 - a.clear) * 2 : 0) + (a.length < need ? 200 + (need - a.length) * 0.2 : 0) + (a.width < wide - 8 ? 150 : 0) - a.length * 0.004;
  return [...list].sort((p, q) => cost(p) - cost(q));
}

/**
 * Course that brings an aircraft onto the final approach from any side: straight in when it already comes from far
 * enough out, otherwise past the airport on the downwind side, then a base turn.
 */
export function joinCourse(a: Approach, x: number, z: number, v: number, heading?: number): { course: number; left: number } {
  const sn = Math.sin(a.heading), cs = Math.cos(a.heading), dx = x - a.x, dz = z - a.z, along = dx * sn + dz * cs, lat = dx * cs - dz * sn, turn = clamp((v * v) / 4.2, 900, 6500), out = -along;
  const to = (al: number, la: number) => { const tx = a.x + sn * al + cs * la, tz = a.z + cs * al - sn * la; return { course: Math.atan2(tx - x, tz - z), d: Math.hypot(tx - x, tz - z) }; };
  const side = lat < 0 ? -1 : 1, off = Math.abs(lat);
  // Already on the final approach: straight to the threshold
  if (heading !== undefined && angleTo(heading, a.heading) < 0.6 && out < a.dist * 0.8 && off < 250 + Math.max(0, out) * 0.2) { const q = to(-Math.max(0, out - Math.max(off * 3, 900)), 0); return { course: out > 1200 ? q.course : a.heading, left: Math.max(0, out) }; }
  // Far enough out and within a wide funnel: aim at a point on the centre line ahead
  if (out > a.dist * 0.62 && off < (out - a.dist * 0.45) * 1.25) { const q = to(-Math.max(a.dist * 0.78, Math.min(out - Math.max(off * 0.9, 1500), a.dist * 1.6)), 0); return { course: q.course, left: q.d + a.dist * 0.78 }; }
  // Abeam on the wrong end: fly outbound parallel to the runway, wide enough for the turn back
  const wide = Math.max(turn * 2.1, 2600);
  if (off < wide * 0.75 && out < a.dist * 0.5) { const q = to(along - Math.max(3500, turn), side * wide * 1.05); return { course: q.course, left: q.d + Math.max(0, a.dist - out) + wide + a.dist }; }
  const q = to(-a.dist - turn * 0.6, side * Math.min(off, wide * 1.3));
  return { course: q.course, left: q.d + wide + a.dist };
}
export const angleTo = (a: number, b: number) => Math.abs(wrapPi(a - b));

/** Fictional radio name and flight number of a livery. */
export const CALLSIGNS: Record<string, string> = { house: 'Motion', nzadi: 'Kongo Airways', lola: 'Air Kongo', rdc: 'Léopard', hexagone: 'Air Franse', abyssinia: 'Ethiopean', savanna: 'Kenia', collines: 'RwandAyr', fret: 'Kargolux', flykaa: 'FlyKAA', azky: 'Azky', turkich: 'Turkich', prive: 'Mbote', ecole: 'Ndolo École' };
export function flightNumber(from: string, to: string | null, vehicle: string): string {
  let h = 7;
  for (const c of from + (to ?? '') + vehicle) h = (h * 31 + c.charCodeAt(0)) % 9000;
  return String(100 + (h % 900));
}
