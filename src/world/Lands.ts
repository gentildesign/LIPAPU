import { lang } from '@/core/i18n';
import { gcKm, type LatLon } from '@/nav/geo';
import { loadJson } from './data';

export interface Country {
  /** ISO code, for the flag. */
  a: string;
  name: string;
  capital: string;
  box: [number, number, number, number];
  rings: number[][];
}
export interface Town extends LatLon {
  name: string;
  /** Thousands of people. */
  pop: number;
  country: string;
  capital: boolean;
  /** Has its own detailed map. */
  play: boolean;
  /** Built-up radius, metres. */
  r: number;
  seed: number;
}
interface Raw {
  countries: { a: string; f: string; e: string; r: number[][] }[];
  towns: [string, number, number, number, string, 0 | 1, 0 | 1, string | 0][];
}

const within = (r: number[], x: number, y: number) => { let c = false; for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) if (r[i + 1] > y !== r[j + 1] > y && x < ((r[j] - r[i]) * (y - r[i + 1])) / (r[j + 1] - r[i + 1]) + r[i]) c = !c; return c; };

/** Countries and towns under the routes (Natural Earth). */
export class Lands {
  private static one: Promise<Lands> | null = null;
  static now: Lands | null = null;
  readonly countries: Country[];
  readonly towns: Town[];
  private constructor(d: Raw) {
    this.towns = d.towns.map(([n, lat, lon, pop, country, cap, play, en], i) => ({ name: lang === 'en' && en ? en : n, lat, lon, pop, country, capital: !!cap, play: !!play, r: Math.max(1700, 220 * Math.sqrt(pop)), seed: ((i * 0.61803) % 1) * 40 }));
    this.countries = d.countries.map((c) => {
      const x = c.r.flatMap((r) => r.filter((_, i) => !(i & 1))), y = c.r.flatMap((r) => r.filter((_, i) => i & 1));
      return { a: c.a, name: lang === 'fr' ? c.f : c.e, capital: this.towns.find((t) => t.country === c.a && t.capital)?.name ?? '', box: [x.reduce((a, b) => Math.min(a, b)), y.reduce((a, b) => Math.min(a, b)), x.reduce((a, b) => Math.max(a, b)), y.reduce((a, b) => Math.max(a, b))], rings: c.r };
    });
  }
  /** Never fails: without the file the flight simply goes on without names. */
  static load(): Promise<Lands | null> {
    return (Lands.one ??= loadJson<Raw>('globe/lands.json').then((d) => (Lands.now = new Lands(d)))).catch(() => { Lands.one = null; return null; });
  }
  at(p: LatLon): Country | null {
    for (const c of this.countries) if (p.lon >= c.box[0] && p.lon <= c.box[2] && p.lat >= c.box[1] && p.lat <= c.box[3] && c.rings.some((r) => within(r, p.lon, p.lat))) return c;
    return null;
  }
  /** Towns within `km`, with their distance. */
  near(p: LatLon, km: number): [Town, number][] {
    const dy = km / 111, dx = dy / Math.max(0.3, Math.cos((p.lat * Math.PI) / 180)), out: [Town, number][] = [];
    for (const t of this.towns) if (Math.abs(t.lat - p.lat) < dy && Math.abs(t.lon - p.lon) < dx) { const d = gcKm(p, t); if (d < km) out.push([t, d]); }
    return out;
  }
}
