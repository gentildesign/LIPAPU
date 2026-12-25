import type { WorldId } from '@/core/types';

/**
 * Names of the places one flies over: monuments, flyovers, roundabouts, bus stops and quarters. Rank 1 is what everyone
 * in town knows, 2 is a well-known crossing or market, 3 a bus stop or a small quarter.
 */
export type SpotKind = 'place' | 'flyover' | 'roundabout' | 'stop' | 'quarter' | 'market' | 'bridge';
export interface Spot {
  name: string;
  x: number;
  z: number;
  /** Distance, in metres, within which one is over the place. */
  r: number;
  rank: 1 | 2 | 3;
  kind: SpotKind;
}

type Row = [string, number, number, SpotKind, 1 | 2 | 3, number?];
/** Crossings and stops that the map leaves without a name, or names in another way than people do. Local metres. */
const KNOWN: Partial<Record<WorldId, Row[]>> = {
  kinshasa: [
    ['Mandela', -4603, 3770, 'flyover', 1, 260], ['Socimat', -6140, 2700, 'flyover', 1, 260], ['Pompage', -13104, -591, 'flyover', 1, 260],
    ['Débonhomme', 3385, -4425, 'flyover', 1, 280], ['Marché de la Liberté', 5757, -5325, 'flyover', 1, 280], ['Pascal', 7386, -5941, 'flyover', 1, 280],
    ['Kintambo-Magasin', -7981, 1250, 'roundabout', 1, 280], ['Ngaba', -1680, -4955, 'roundabout', 1, 240], ['Safricas', -5752, 2413, 'roundabout', 2, 160],
    ['Moulaert', -4237, -333, 'roundabout', 2, 200], ['Super Lemba', 594, -3833, 'roundabout', 2, 200], ['Place du 17 Mai', -2586, -339, 'roundabout', 2, 180],
    ['Rond-point Ezo', -1055, -2459, 'roundabout', 2, 160], ['Afrique Centrale', -1835, 4359, 'roundabout', 2, 150], ['Sentiment', -2022, -8170, 'roundabout', 2, 160],
    ['Mont Amba', -1813, -7877, 'roundabout', 2, 160], ['Zinnias', 577, -1295, 'roundabout', 3, 130],
    ['Pont Matete', 2285, -3925, 'bridge', 2, 240], ['Pont N’Djili', 4050, -4685, 'bridge', 2, 220],
    ['UPN', -8206, -6701, 'stop', 1, 260], ['Royal', -5209, 3397, 'stop', 2, 170], ['Batetela', -5670, 3090, 'stop', 2, 170], ['Zando', -2319, 4165, 'market', 2, 180],
    ['Campus', -2035, -8161, 'stop', 2, 200], ['Delvaux', -7767, -3922, 'quarter', 2, 260], ['Kinsuka Pompe', -11391, 1269, 'stop', 2, 220],
    ['Rond-point Huilerie', -2650, 2309, 'roundabout', 2, 170],
  ],
};
/** Bays of the Kintambo-Magasin bus station carry the name of where the buses go, not of where they stand. */
const bay = (x: number, z: number) => Math.hypot(x + 7990, z - 1215) < 130;

const LOWER = new Set(['de', 'du', 'la', 'le', 'les', 'des', 'et']);
/** "ARRET LA POLICE" → "La Police", "Arrêt 5eme Rue" → "5ᵉ Rue", "arrets socimate" → "Socimat". */
export function tidy(raw: string): string {
  let s = raw.split(',')[0].replace(/\s+/g, ' ').trim().replace(/^(arr[eê]ts?|entr?ée)\s+(de bus\s+)?/i, (m) => (/^ent/i.test(m) ? 'Entrée ' : ''));
  s = s.replace(/^socimate$/i, 'Socimat').replace(/huill?eri?e?s?/i, 'Huilerie').replace(/^sonance$/i, 'Sonas').replace(/(\d+)\s*[eèęê]?[rm]e?(?:me)?\s+(rue|virage)/i, (_, n, w) => `${n}${n === '1' ? (/rue/i.test(w) ? 'ʳᵉ' : 'ᵉʳ') : 'ᵉ'} ${w[0].toUpperCase()}${w.slice(1).toLowerCase()}`);
  if (s === s.toUpperCase() && s.length > 4 && !/\d/.test(s)) s = s.toLowerCase();
  return s.split(' ').map((w, i) => (i && LOWER.has(w.toLowerCase()) ? w.toLowerCase() : w.charAt(0).toUpperCase() + w.slice(1))).join(' ').trim();
}
const plain = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/^(rond-?point|place|marche|avenue)( de| du| des)?( la| le)? /, '').replace(/[^a-z0-9]/g, '');

interface Source {
  landmarks: { id: string; name: string; x: number; z: number }[];
  marks?: { id: string; name: string; x: number; z: number }[];
  stops?: { n: string; x: number; z: number }[];
  places?: { n: string; x: number; z: number }[];
}
/** All named places of a city, best known first, each name once per neighbourhood. */
export function citySpots(id: WorldId, src: Source): Spot[] {
  const out: Spot[] = [], add = (s: Spot, apart: number) => {
    const k = plain(s.name);
    if (k.length < 2 || /^(rondpoint|cantines.*|taxibus|depot|station|agence|cabine)$/.test(k) || out.some((o) => { const d = Math.hypot(o.x - s.x, o.z - s.z); return d < apart || (d < 1500 && plain(o.name) === k); })) return;
    out.push(s);
  };
  for (const [name, x, z, kind, rank, r] of KNOWN[id] ?? []) if (rank === 1) add({ name, x, z, kind, rank, r: r ?? 200 }, 0);
  for (const l of src.landmarks) add({ name: l.name, x: l.x, z: l.z, kind: 'place', rank: 1, r: 230 }, 40);
  for (const [name, x, z, kind, rank, r] of KNOWN[id] ?? []) if (rank > 1) add({ name, x, z, kind, rank, r: r ?? 200 }, 60);
  for (const l of src.marks ?? []) if (l.name && l.name.length > 6) add({ name: l.name, x: l.x, z: l.z, kind: l.id === 'market' ? 'market' : 'place', rank: 2, r: 170 }, 110);
  if (id === 'kinshasa') for (const p of src.stops ?? []) if (!bay(p.x, p.z)) add({ name: tidy(p.n), x: p.x, z: p.z, kind: 'stop', rank: 3, r: 130 }, 150);
  for (const p of src.places ?? []) add({ name: p.n, x: p.x, z: p.z, kind: 'quarter', rank: 3, r: 300 }, 200);
  return out;
}

/** Announces the places as they pass below: one at a time, the best known first, never the same one twice in a row. */
export class SpotCaller {
  private seen = new Map<Spot, number>();
  private t = 0;
  private last = -1e9;
  constructor(private spots: Spot[]) {}
  /** Returns the place just reached, if it is time to name one. */
  update(dt: number, x: number, z: number, agl: number): Spot | null {
    this.t += dt;
    if (agl > 1500 || agl < 12) return null;
    let best: Spot | null = null, bd = 1e9;
    for (const s of this.spots) {
      // Small stops are only named low over the streets; from higher up only the great places stand out
      if ((s.rank === 3 && agl > 420) || (s.rank === 2 && agl > 900) || this.t - (this.seen.get(s) ?? -1e9) < 100) continue;
      const d = Math.hypot(s.x - x, s.z - z) / (s.r + agl * 0.35);
      if (d > 1 || this.t - this.last < (s.rank === 1 ? 2.2 : s.rank === 2 ? 3.6 : 5)) continue;
      const v = d + s.rank * 1.5;
      if (v < bd) { bd = v; best = s; }
    }
    if (best) { this.seen.set(best, this.t); this.last = this.t; }
    return best;
  }
}
