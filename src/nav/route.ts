import { clamp } from '@/core/math';
import { loadJson } from '@/world/data';
import type { AirportInfo } from './airports';
import { gcAt, gcCourse, gcKm, type LatLon } from './geo';

export interface Fix extends LatLon {
  id: string;
  name: string;
  kind: 'dep' | 'vor' | 'fix' | 'dest';
  /** Frequency of a radio beacon, MHz. */
  mhz?: number;
}
export interface Route {
  fixes: Fix[];
  /** Kilometres from the start to each fix. */
  at: number[];
  km: number;
}
/** Beacons, other airports, frequencies and coast lines for the planning map. */
export interface NavData {
  nav: [string, string, number, number, number][];
  airports: [string, string, number, number, number][];
  freq: Record<string, [string, string, number][]>;
  lands: number[][];
  lakes: number[][];
  rivers: number[][];
  labels: Record<string, [number, number, number]>;
}
let nav: Promise<NavData> | null = null;
let ready: NavData | null = null;
export const loadNav = () => (nav ??= loadJson<NavData>('globe/nav.json').then((d) => (ready = d)).catch((e) => { nav = null; throw e; }));
export const navData = () => ready;

const title = (s: string) => s.toLowerCase().replace(/(^|[\s\-/'(])\S/g, (c) => c.toUpperCase());
const fixName = (p: LatLon) => `${String(Math.round(Math.abs(p.lat))).padStart(2, '0')}${p.lat < 0 ? 'S' : 'N'}${String(Math.round(Math.abs(p.lon))).padStart(3, '0')}`;

/**
 * Points the long flights are led over, so that they show more of Africa: Gabon and Cameroon on the way to Paris,
 * Côte d'Ivoire and the Gulf of Guinea on the way back. The detour is 3 % one way and 20 % the other.
 */
const VIA: Record<string, LatLon[]> = {
  'FZ>LF': [{ lat: 0.6, lon: 9.6 }, { lat: 4.1, lon: 9.8 }],
  'LF>FZ': [{ lat: 5.4, lon: -4 }, { lat: 0.6, lon: 9.6 }],
};
const WEST = ['FZAA', 'FZAB', 'FCBB'], area = (i: string) => (WEST.includes(i) ? 'FZ' : i.slice(0, 2));
const length = (l: LatLon[]) => l.reduce((s, q, i) => (i ? s + gcKm(l[i - 1], q) : 0), 0) * 1.015;
/** An aircraft that cannot go the long way round (`reach` km) takes the direct line. */
function stopsOf(a: AirportInfo, b: AirportInfo, reach: number): LatLon[] {
  const via = VIA[`${area(a.icao)}>${area(b.icao)}`], l = [a, ...(via ?? []), b];
  return via && length(l) > reach ? [a, b] : l;
}
/** Distance really flown between two airports, detours included. */
export const routeKm = (a: AirportInfo, b: AirportInfo, reach = Infinity) => length(stopsOf(a, b, reach));

/**
 * Route between two airports: the great circle, bent slightly so that it passes over real radio beacons, as airways do.
 * Where no beacon stands within reach, a coordinate fix keeps the line on the great circle.
 */
export function buildRoute(a: AirportInfo, b: AirportInfo, d = ready, reach = Infinity): Route {
  const stops = stopsOf(a, b, reach), fixes: Fix[] = [{ id: a.icao, name: a.name, kind: 'dep', lat: a.lat, lon: a.lon }];
  const km = stops.slice(1).reduce((s, q, i) => s + gcKm(stops[i], q), 0), step = clamp(km / 4, 170, 620);
  let last: LatLon = a;
  for (let l = 1; l < stops.length; l++) {
    const A = stops[l - 1], B = stops[l], leg = gcKm(A, B), end = l === stops.length - 1, n = leg < 260 ? 0 : Math.min(11, Math.round(leg / step) - 1);
    for (let i = 1; i <= n + (end ? 0 : 1); i++) {
      const p = gcAt(A, B, i / (n + 1)), reach = Math.min(step * 0.3, 95);
      let best: NavData['nav'][number] | null = null, bd = reach;
      for (const v of d?.nav ?? []) {
        if (Math.abs(v[2] - p.lat) > 2 || Math.abs(v[3] - p.lon) > 3) continue;
        const q = gcKm(p, { lat: v[2], lon: v[3] });
        if (q < bd) { bd = q; best = v; }
      }
      const f: Fix = best ? { id: best[0], name: title(best[1]), kind: 'vor', lat: best[2], lon: best[3], mhz: best[4] } : { id: fixName(p), name: fixName(p), kind: 'fix', ...p };
      // Never turn back for a beacon
      if (gcKm(f, last) < step * 0.4 || gcKm(f, b) < 60) continue;
      fixes.push(f);
      last = f;
    }
  }
  fixes.push({ id: b.icao, name: b.name, kind: 'dest', lat: b.lat, lon: b.lon });
  const at = [0];
  for (let i = 1; i < fixes.length; i++) at.push(at[i - 1] + gcKm(fixes[i - 1], fixes[i]));
  return { fixes, at, km: at[at.length - 1] };
}

/** Points along the whole route for drawing, about one every `step` km. */
export function traceRoute(r: Route, step = 60): LatLon[] {
  const o: LatLon[] = [];
  for (let i = 0; i + 1 < r.fixes.length; i++) { const n = Math.max(1, Math.ceil((r.at[i + 1] - r.at[i]) / step)); for (let k = 0; k < n; k++) o.push(gcAt(r.fixes[i], r.fixes[i + 1], k / n)); }
  o.push(r.fixes[r.fixes.length - 1]);
  return o;
}

/** Follows a route: which fix is next, how far is left and which course to fly. */
export class RouteTracker {
  leg = 1;
  constructor(readonly route: Route) {}
  get next(): Fix {
    return this.route.fixes[Math.min(this.leg, this.route.fixes.length - 1)];
  }
  /** Kilometres left along the route from a position. */
  left(p: LatLon) {
    return gcKm(p, this.next) + (this.route.km - this.route.at[Math.min(this.leg, this.route.fixes.length - 1)]);
  }
  get progress() {
    return this.route.at[Math.max(0, this.leg - 1)] / Math.max(1, this.route.km);
  }
  /** Finds the leg a position belongs to, for a flight that resumes on the way. */
  locate(p: LatLon) {
    const F = this.route.fixes;
    let best = 1e9;
    for (let i = 1; i < F.length; i++) { const d = gcKm(F[i - 1], p) + gcKm(p, F[i]) - (this.route.at[i] - this.route.at[i - 1]); if (d < best - 0.01) { best = d; this.leg = i; } }
  }
  /** Place at a distance from the start. */
  at(km: number): LatLon {
    const { at, fixes } = this.route;
    let i = 1;
    while (i < fixes.length - 1 && at[i] < km) i++;
    return gcAt(fixes[i - 1], fixes[i], clamp((km - at[i - 1]) / Math.max(at[i] - at[i - 1], 0.01), 0, 1));
  }
  update(p: LatLon, kmps: number) {
    const F = this.route.fixes;
    while (this.leg < F.length - 1) {
      const f = F[this.leg], d = gcKm(p, f), out = gcCourse(f, F[this.leg + 1]), brg = gcCourse(f, p);
      // Turns early enough to roll out on the next leg; also passes a fix that is already abeam
      if (d < clamp(kmps * 22, 1.5, 9) || (d < 60 && Math.cos(brg - out) > 0.35)) this.leg++;
      else break;
    }
  }
  /** Course that brings the aircraft back onto the current leg. */
  course(p: LatLon): number {
    const F = this.route.fixes, a = F[this.leg - 1] ?? F[0], b = this.next, c = gcCourse(p, b), d = gcKm(p, b);
    if (d < 12) return c;
    const leg = gcCourse(a, b), dap = gcKm(a, p), xt = Math.asin(clamp(Math.sin(dap / 6371) * Math.sin(gcCourse(a, p) - leg), -1, 1)) * 6371;
    return c - Math.atan(clamp(xt / 14, -1.2, 1.2)) * clamp((d - 12) / 40, 0, 1) * 0.6;
  }
}
