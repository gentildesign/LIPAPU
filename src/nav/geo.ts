import { clamp } from '@/core/math';

/** A place on Earth in degrees. */
export interface LatLon {
  lat: number;
  lon: number;
}
const R = 6371.0088, D = Math.PI / 180;

/** Great-circle distance in kilometres. */
export function gcKm(a: LatLon, b: LatLon): number {
  const s1 = Math.sin(((b.lat - a.lat) * D) / 2), s2 = Math.sin(((b.lon - a.lon) * D) / 2), h = s1 * s1 + Math.cos(a.lat * D) * Math.cos(b.lat * D) * s2 * s2;
  return 2 * R * Math.asin(Math.sqrt(clamp(h, 0, 1)));
}
/** True course at `a` towards `b`, radians clockwise from north. */
export function gcCourse(a: LatLon, b: LatLon): number {
  const d = (b.lon - a.lon) * D, p = a.lat * D, q = b.lat * D;
  return Math.atan2(Math.sin(d) * Math.cos(q), Math.cos(p) * Math.sin(q) - Math.sin(p) * Math.cos(q) * Math.cos(d));
}
/** Point at a fraction 0..1 of the great circle between two places. */
export function gcAt(a: LatLon, b: LatLon, t: number): LatLon {
  const d = gcKm(a, b) / R;
  if (d < 1e-6) return { lat: a.lat, lon: a.lon };
  const A = Math.sin((1 - t) * d) / Math.sin(d), B = Math.sin(t * d) / Math.sin(d), pa = a.lat * D, pb = b.lat * D, la = a.lon * D, lb = b.lon * D;
  const x = A * Math.cos(pa) * Math.cos(la) + B * Math.cos(pb) * Math.cos(lb), y = A * Math.cos(pa) * Math.sin(la) + B * Math.cos(pb) * Math.sin(lb), z = A * Math.sin(pa) + B * Math.sin(pb);
  return { lat: Math.atan2(z, Math.hypot(x, y)) / D, lon: Math.atan2(y, x) / D };
}
/** Point reached from `a` on a course after a distance. */
export function gcFrom(a: LatLon, course: number, km: number): LatLon {
  const d = km / R, p = a.lat * D, q = Math.asin(Math.sin(p) * Math.cos(d) + Math.cos(p) * Math.sin(d) * Math.cos(course));
  return { lat: q / D, lon: a.lon + Math.atan2(Math.sin(course) * Math.sin(d) * Math.cos(p), Math.cos(d) - Math.sin(p) * Math.sin(q)) / D };
}

/**
 * Local flat map used by the simulation: x east, z north, in metres around an origin; y = 0 stands at `level` metres
 * above the sea. Same projection as the baked cities, so map data, terrain and navigation agree to the metre.
 */
export class GeoFrame {
  readonly mx: number;
  static readonly MZ = 110574;
  constructor(readonly lat: number, readonly lon: number, readonly level: number) {
    this.mx = 111319.5 * Math.cos(lat * D);
  }
  x(lon: number) {
    return (lon - this.lon) * this.mx;
  }
  z(lat: number) {
    return (lat - this.lat) * GeoFrame.MZ;
  }
  lonAt(x: number) {
    return this.lon + x / this.mx;
  }
  latAt(z: number) {
    return this.lat + z / GeoFrame.MZ;
  }
  ll(x: number, z: number): LatLon {
    return { lat: this.latAt(z), lon: this.lonAt(x) };
  }
}

/** Coordinates as pilots write them: S04°23.1' E015°26.7' */
export function formatLatLon(p: LatLon): string {
  const f = (v: number, pos: string, neg: string, w: number) => { const a = Math.abs(v), d = Math.floor(a); return `${v < 0 ? neg : pos}${String(d).padStart(w, '0')}°${((a - d) * 60).toFixed(1).padStart(4, '0')}'`; };
  return `${f(p.lat, 'N', 'S', 2)} ${f(p.lon, 'E', 'W', 3)}`;
}
