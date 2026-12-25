import type { CityId } from '@/core/types';
import { hash1 } from '@/core/math';
import { hex } from '@/engine/Materials';
import type { BuildingRec } from './Buildings';

export interface Rgb { r: number; g: number; b: number }
/** Colours and habits of the buildings in one part of a city. */
export interface Quarter {
  walls: Rgb[];
  roofs: Rgb[];
  /** Flat roofs and concrete frames. */
  slabs: Rgb[];
  towers: Rgb[];
  /** Roof pitch multiplier, share of single-slope sheet roofs, share of hipped roofs. */
  pitch: number;
  shed: number;
  hip: number;
  /** Share of plots with a wall and a gate on the street, and height of plot walls. */
  fence: number;
  /** Share of roofs with a water tank, solar heater or cooling units. */
  tanks: number;
  /** Houses with a lean-to shelter or a second small roof in the yard. */
  lean: number;
  /** Share of low flat roofs with the columns and waiting bars of a floor still to come. */
  rebar: number;
  /** Share of flat roofs with a satellite dish. */
  dishes: number;
  /** Trees, 1 = normal. */
  green: number;
  /** How far streets without mapped houses are filled in, 0 to 1 (used by tools/fill-kinshasa.mjs). */
  pack: number;
  /** Share of the added buildings that have two floors or more. */
  rise: number;
}
const C = (...h: string[]) => h.map(hex);
/** Repeats a colour according to its share, so that a plain random pick respects the proportions seen from the air. */
const W = (...p: [string, number][]) => p.flatMap(([h, n]) => Array.from({ length: n }, () => hex(h)));

const concrete = C('#bdb7ab', '#a8a399', '#cfcabd', '#b0a796', '#d8d2c4', '#9fa6a8'), glass = C('#9fb4c0', '#c3cdd2', '#8aa0ab', '#d6d2c6', '#b9a88c', '#7f97a8');
const plaster = C('#ece8df', '#e6dcc4', '#e9d9a8', '#d7c5a4', '#c9d6dc', '#d9b48c', '#cfd8c0', '#e4c9b0', '#b9c7cf', '#dcd2c2', '#c98f6a', '#8fb0a8');
const base: Quarter = { walls: plaster, roofs: C('#8a5a45', '#9a6248', '#8c8f93', '#a9adb1'), slabs: concrete, towers: glass, pitch: 1, shed: 0.26, hip: 0.4, fence: 0.7, tanks: 0.15, lean: 0, green: 0.8, rebar: 0.12, dishes: 0.12, pack: 0, rise: 0.05 };
const q = (p: Partial<Quarter>): Quarter => ({ ...base, ...p });

// --- Kinshasa, after the notes in docs/REFERENCE-KINSHASA.md
/** Working-class grid: low rusty sheet roofs pressed together, many small extensions. */
const grid = q({ pack: 0.94, rise: 0.12, rebar: 0.35, dishes: 0.22, roofs: W(['#5c3f33', 6], ['#6e4939', 6], ['#7a5443', 4], ['#4d3a32', 3], ['#75716b', 5], ['#8d8a84', 5], ['#c9c8c2', 3], ['#b04433', 3], ['#c98577', 2], ['#5f9f8d', 2], ['#3f8a58', 2], ['#2459c2', 4], ['#4a5866', 2], ['#6f8596', 1]), pitch: 0.5, shed: 0.46, hip: 0.12, fence: 0.82, tanks: 0.05, lean: 0.62, green: 0.6 });
const east = q({ pack: 0.5, rebar: 0.4, dishes: 0.18, roofs: W(['#6d4334', 6], ['#7d4d3b', 7], ['#93604a', 4], ['#748593', 4], ['#8e979e', 3], ['#cfcec8', 3], ['#2f62b8', 2], ['#4f7f5a', 1]), pitch: 0.58, shed: 0.38, hip: 0.2, fence: 0.7, tanks: 0.04, lean: 0.4, green: 0.8 });
const hills = q({ pack: 0.22, rebar: 0.3, dishes: 0.15, roofs: W(['#77716a', 6], ['#8b8780', 5], ['#6a4a3c', 5], ['#9a9b99', 3], ['#2f62b8', 2], ['#6d7f8c', 2], ['#7c4334', 1]), pitch: 0.6, shed: 0.42, hip: 0.12, fence: 0.35, tanks: 0.03, lean: 0.35, green: 1.35 });
/** Gombe, Binza: large leafy plots, tile or flat roofs, light façades, plant rooms on top. */
const villas = q({ pack: 0.12, rebar: 0.04, dishes: 0.3, walls: C('#f1efe9', '#ebe3d0', '#e5dcc6', '#f4f2ee', '#dfe3e2', '#e9d8bd', '#d8d4c8'), roofs: W(['#a5442f', 6], ['#8e3b2a', 4], ['#b45a40', 3], ['#5a5f63', 2], ['#7d8185', 2], ['#3f6a4c', 1]), slabs: C('#d6d2c8', '#c7c4bb', '#e2dfd6', '#b9b6ae'), pitch: 1, shed: 0.06, hip: 0.85, fence: 0.92, tanks: 0.55, green: 1.45 });
const limete = q({ pack: 0.4, rebar: 0.25, dishes: 0.25, roofs: W(['#d3d4d1', 6], ['#b9bcbb', 4], ['#7a8488', 3], ['#4c7a55', 2], ['#9a4334', 2], ['#6e4a3b', 4]), pitch: 0.55, shed: 0.3, hip: 0.25, fence: 0.85, tanks: 0.12, lean: 0.25, green: 0.85 });
const brazza = q({ pack: 0.45, rebar: 0.3, dishes: 0.2, roofs: W(['#7a7a77', 5], ['#9b9c99', 5], ['#6a4637', 5], ['#8a5a45', 3], ['#c7c7c2', 2], ['#a2452f', 2], ['#2f62b8', 1]), pitch: 0.7, shed: 0.32, hip: 0.35, fence: 0.75, tanks: 0.1, lean: 0.3, green: 1 });
/** Old communes next to the centre: three and four floors rise everywhere among the sheet roofs. */
const core = q({ ...grid, rise: 0.3, walls: [...plaster, ...C('#e8e4da', '#dedacf', '#cfc9bc')], slabs: C('#b3aea3', '#9c978d', '#c6c1b5', '#a59f92', '#8f9596') });
const KIN: Record<string, Quarter> = {
  Gombe: villas, Ngaliema: q({ ...villas, roofs: [...villas.roofs, ...hills.roofs.slice(0, 9)], fence: 0.8, tanks: 0.3 }), 'Mont Ngafula': hills, Selembao: hills, Kisenso: hills, Limete: limete, Lemba: limete, Matete: grid, Kintambo: core, Bandalungwa: core,
  Lingwala: core, Barumbu: core, Kinshasa: core, 'Kasa-Vubu': core, 'Ngiri-Ngiri': grid, Kalamu: core, Bumbu: grid, Makala: grid, Ngaba: grid, Masina: east, Ndjili: east, "N'Djili": east, Kimbanseke: east, Nsele: east, Maluku: east,
};

const CITY: Record<CityId, Quarter> = {
  kinshasa: brazza,
  paris: q({ rebar: 0, dishes: 0.04, walls: C('#e3d7bd', '#ddd0b4', '#e8dfca', '#d5c8ab', '#efe8d8', '#cfc3aa', '#e0d5c3'), roofs: W(['#8f4f3a', 5], ['#7c4434', 4], ['#9a5b45', 3], ['#5e646a', 3], ['#72777b', 2]), slabs: C('#c8c3b8', '#b7b3aa', '#9fa3a5', '#d8d4ca'), towers: C('#a9bac4', '#8da3b0', '#c5d0d6', '#7c93a2', '#d9dcdc'), pitch: 1.55, shed: 0.04, hip: 0.3, fence: 0.2, tanks: 0.1, green: 1.05 }),
  addis: q({ walls: C('#d8d2c4', '#c9c0ae', '#e0d8c6', '#bfb39c', '#d9c7a6', '#a9b4b8', '#c8ac88'), roofs: W(['#8f9396', 6], ['#a7a9a9', 5], ['#73695f', 5], ['#8a5b45', 4], ['#6d4a3b', 3], ['#c3c4c1', 2], ['#4d7a58', 1], ['#3c69a6', 1]), towers: C('#8fb0c4', '#6f95ad', '#b8c9d0', '#5e8296', '#cfd6d6', '#b39a7a'), pitch: 0.75, shed: 0.32, hip: 0.3, fence: 0.75, tanks: 0.35, lean: 0.2, green: 0.8 }),
  kigali: q({ walls: C('#e9dcc4', '#e3c9a6', '#f0eadc', '#d9b08a', '#dfe2dd', '#c99c78'), roofs: W(['#a4543c', 7], ['#b56a4e', 5], ['#8f4633', 4], ['#8c8f90', 3], ['#b3b5b3', 3], ['#5b6d78', 1]), towers: C('#8db4c9', '#b9cdd6', '#6f9ab2', '#d8dcda'), pitch: 0.9, shed: 0.12, hip: 0.55, fence: 0.6, tanks: 0.25, green: 1.35 }),
  nairobi: q({ walls: C('#e0d8c8', '#d3c7b0', '#cfa984', '#e8e2d6', '#b9bdb9', '#c4936c', '#d8cdbb'), roofs: W(['#9a4f3a', 4], ['#8a4433', 3], ['#8f9294', 6], ['#b0b2b0', 5], ['#74685c', 4], ['#4e7a57', 1], ['#3d66a0', 1]), pitch: 0.85, shed: 0.28, hip: 0.35, fence: 0.7, tanks: 0.5, green: 1.1 }),
  lubumbashi: q({ walls: C('#c98d66', '#b97a55', '#e4d6bb', '#d9b48c', '#ded8ca', '#a96a49'), roofs: W(['#8c8f90', 6], ['#a9abaa', 5], ['#6e4a3b', 5], ['#8b5842', 3], ['#a4503e', 2], ['#4f7f5a', 1], ['#2f62b8', 1]), pitch: 0.7, shed: 0.3, hip: 0.3, fence: 0.7, tanks: 0.12, lean: 0.2, green: 0.85 }),
  goma: q({ walls: C('#d9cdb8', '#b8b1a6', '#cda57c', '#e4dccb', '#8f8b86', '#a7bcc4'), roofs: W(['#8f9395', 7], ['#aeb0b0', 6], ['#6b6e70', 4], ['#7b5443', 3], ['#2f62b8', 2], ['#4f7f5a', 2], ['#a4503e', 1]), pitch: 0.7, shed: 0.34, hip: 0.18, fence: 0.6, tanks: 0.12, lean: 0.35, green: 0.8 }),
  mbujimayi: q({ walls: C('#c78a61', '#d9b48c', '#e4d6bb', '#b5744f', '#ddd5c5'), roofs: W(['#8c8f90', 7], ['#a7a9a8', 6], ['#6e4a3b', 5], ['#8b5842', 3], ['#2f62b8', 1]), pitch: 0.7, shed: 0.36, hip: 0.18, fence: 0.5, tanks: 0.03, lean: 0.25, green: 0.7 }),
  matadi: q({ walls: C('#e6dcc4', '#d9b48c', '#c9d6dc', '#ece8df', '#cfd8c0', '#c98f6a'), roofs: W(['#7a7a77', 5], ['#8d5a45', 5], ['#6a4637', 5], ['#a9abaa', 4], ['#a4503e', 2], ['#2f62b8', 1]), pitch: 0.7, shed: 0.34, hip: 0.25, fence: 0.45, tanks: 0.06, lean: 0.3, green: 1.2 }),
};

/** Look of a building from the city and the district it stands in. */
export function quarterOf(city: CityId, district: string): Quarter {
  return (city === 'kinshasa' ? KIN[district] : null) ?? CITY[city];
}
export const DEFAULT_QUARTER = grid;
export const pick = (a: Rgb[], r: number) => a[Math.min(a.length - 1, (r * a.length) | 0)];

export interface Paint { wall: Rgb; roof: Rgb; q: Quarter }
const STONE = C('#e4d8be', '#ddd0b3', '#e9e0cc', '#d6c9ad', '#efe9da'), ZINC = C('#7f8b95', '#8a959e', '#74808a', '#929ca3', '#687480');
/** Wall and roof colours, always the same for a given building. */
export function paintOf(b: BuildingRec, quarter: Quarter): Paint {
  const r1 = hash1(b.seed * 1e6), r2 = hash1(b.seed * 3e6 + 7), r3 = hash1(b.seed * 7e6 + 3), t = b.type;
  if (t === 8) return { wall: pick(STONE, r1), roof: pick(ZINC, r3), q: quarter };
  const wall = t === 3 || t === 4 ? pick(quarter.towers, r1) : t === 5 ? pick(quarter.slabs, r1) : t === 1 && r2 > 0.45 ? pick(quarter.slabs, r1) : pick(quarter.walls, r1);
  return { wall, roof: t === 0 || t >= 5 ? pick(quarter.roofs, r3) : pick(quarter.slabs, r3), q: quarter };
}
