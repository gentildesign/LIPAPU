import { routeKm } from './route';
import { lang, T } from '@/core/i18n';
import type { CityId } from '@/core/types';
import { tripFuel, type AircraftSpec } from '@/vehicles/catalog';
import data from './airports.json';
import { gcCourse, gcKm, GeoFrame, type LatLon } from './geo';

export interface RunwayInfo {
  n: string;
  /** Threshold positions [lat, lon] of the first and second name. */
  a: number[];
  b: number[];
  /** Metres. */
  len: number;
  width: number;
  surface: string;
}
/** An airport that can be flown from and to: real position, runways and elevation. */
export interface AirportInfo extends LatLon {
  icao: string;
  iata: string;
  name: string;
  city: string;
  country: string;
  /** Metres above the sea. */
  elev: number;
  sign: string;
  world: CityId;
  runways: RunwayInfo[];
  stands: boolean;
}

/** The list is written in French; these are the names that differ in English. */
const EN: Record<string, string> = { 'Éthiopie': 'Ethiopia', 'RD Congo': 'DR Congo', 'Addis-Abeba': 'Addis Ababa' };
export const AIRPORTS = (data.airports as AirportInfo[]).map((a) => (lang === 'en' ? { ...a, city: EN[a.city] ?? a.city, country: EN[a.country] ?? a.country } : a));
export const airportBy = (icao: string | null | undefined) => AIRPORTS.find((a) => a.icao === icao) ?? null;
export const FRAMES = Object.fromEntries(Object.entries(data.frames).map(([k, f]) => [k, new GeoFrame(f.lat, f.lon, f.level)])) as Record<CityId, GeoFrame>;
export const airportsOf = (w: string) => AIRPORTS.filter((a) => a.world === w);
export const kmBetween = (a: AirportInfo, b: AirportInfo) => gcKm(a, b);

/** Both landing directions of a runway, with the threshold and the true heading. */
export function endsOf(r: RunwayInfo): { name: string; lat: number; lon: number; heading: number }[] {
  const [n0, n1] = r.n.split('/'), a = { lat: r.a[0], lon: r.a[1] }, b = { lat: r.b[0], lon: r.b[1] };
  return [{ name: n0, ...a, heading: gcCourse(a, b) }, { name: n1, ...b, heading: gcCourse(b, a) }];
}

/** Runway an aircraft needs at an elevation: thinner air means a longer take-off run. */
export const runwayNeeded = (s: AircraftSpec, elev: number) => s.runway * (1 + 0.12 * (elev / 1000));

/** Why an aircraft cannot use an airport, or null when it can. */
export function runwayProblem(s: AircraftSpec, a: AirportInfo): string | null {
  const need = runwayNeeded(s, a.elev), hard = a.runways.filter((r) => r.surface !== 'dirt' || s.rough);
  if (!hard.length) return T('Unpaved runway');
  const long = hard.filter((r) => r.len >= need);
  if (!long.length) return T('Runway too short: {0} m for {1} m needed', Math.max(...hard.map((r) => r.len)), Math.round(need / 10) * 10);
  if (!long.some((r) => r.width >= s.width - 8)) return T('Runway too narrow: {0} m wide', Math.max(...long.map((r) => r.width)));
  return null;
}
/** Everything that prevents a flight, or null. */
export function flightProblem(s: AircraftSpec, from: AirportInfo | null, to: AirportInfo | null): string | null {
  if (from) { const p = runwayProblem(s, from); if (p) return `${from.name} : ${p}`; }
  if (to && to !== from) { const p = runwayProblem(s, to); if (p) return `${to.name} : ${p}`; }
  if (from && to) {
    const km = routeKm(from, to, s.range), f = tripFuel(s, km);
    if (km > s.range || f.trip + f.reserve * 0.6 > s.tank) return T('Out of range: {0} km for {1} km possible', Math.round(km), Math.round(s.range));
  }
  return null;
}
/** Runways an aircraft may actually use, best first. */
export function usableRunways(s: AircraftSpec, a: AirportInfo): RunwayInfo[] {
  const need = runwayNeeded(s, a.elev), ok = a.runways.filter((r) => (r.surface !== 'dirt' || s.rough) && r.len >= need && r.width >= s.width - 8);
  return ok.length ? ok : [...a.runways].sort((p, q) => q.len - p.len).slice(0, 1);
}
