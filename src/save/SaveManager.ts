import { T } from '@/core/i18n';
import { createStore } from '@/core/store';
import { readJson, removeKey, writeJson } from '@/core/storage';
import type { AircraftClass, LaunchConfig } from '@/core/types';
import { FICTION, TIMES, WEATHERS } from '@/core/types';
import { AIRPORTS, airportBy } from '@/nav/airports';
import { isFighter, liveriesFor, VEHICLES, vehicleById } from '@/vehicles/catalog';

export interface Stats {
  playTime: number;
  flightTime: number;
  jetTime: number;
  airKm: number;
  passengers: number;
  flights: number;
  landings: number;
  /** Softest touchdown in m/s (positive number, 0 = none yet). */
  softest: number;
  topKt: number;
  topMach: number;
  maxG: number;
  /** Longest completed flight in km. */
  longest: number;
  night: number;
  storm: number;
  missions: number;
  incidents: number;
}
/** Where a flight stands, in geographic terms so that it survives changes of the local map. */
export interface Snapshot {
  lat: number;
  lon: number;
  /** Metres above the sea. */
  alt: number;
  heading: number;
  speed: number;
  ground: boolean;
  fuel: number;
}
export interface SaveData {
  version: 1;
  name: string;
  xp: number;
  stats: Stats;
  best: Record<string, { score: number; stars: number; time: number }>;
  board: { mission: string; score: number; stars: number; vehicle: string; time: number; date: number }[];
  achievements: Record<string, number>;
  last: LaunchConfig | null;
  /** Position in a free flight, restored by Continue. */
  spot: Snapshot | null;
  /** Livery chosen for each aircraft. */
  livery: Record<string, string>;
  /** Landings by airport code and hours by aircraft class. */
  visited: Record<string, number>;
  classes: Record<string, number>;
}

const STATS: Stats = { playTime: 0, flightTime: 0, jetTime: 0, airKm: 0, passengers: 0, flights: 0, landings: 0, softest: 0, topKt: 0, topMach: 0, maxG: 0, longest: 0, night: 0, storm: 0, missions: 0, incidents: 0 };
const fresh = (): SaveData => ({ version: 1, name: T('Pilot'), xp: 0, stats: { ...STATS }, best: {}, board: [], achievements: {}, last: null, spot: null, livery: {}, visited: {}, classes: {} });
const KEY = 'usim.save.v1', BACKUP = 'usim.save.bak';

const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : d);
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const counts = (v: unknown) => Object.fromEntries(Object.entries(obj(v)).filter(([, n]) => typeof n === 'number' && Number.isFinite(n) && n >= 0)) as Record<string, number>;

export function validConfig(v: unknown): LaunchConfig | null {
  const o = obj(v), def = VEHICLES.find((d) => d.id === o.vehicleId), fiction = FICTION.includes(o.world as never);
  if (!def) return null;
  const from = airportBy(o.from as string) ?? (fiction ? null : airportBy('FZAA'))!, to = airportBy(o.to as string);
  return {
    vehicleId: def.id, livery: liveriesFor(def).some((l) => l.id === o.livery) ? (o.livery as string) : 'house', from: from?.icao ?? '', to: from && to && to !== from ? to.icao : null, world: from ? from.world : (o.world as LaunchConfig['world']),
    time: TIMES.includes(o.time as never) ? (o.time as LaunchConfig['time']) : 'afternoon', weather: WEATHERS.includes(o.weather as never) ? (o.weather as LaunchConfig['weather']) : 'clear',
    missionId: typeof o.missionId === 'string' ? o.missionId : null, start: ['runway', 'stand', 'air', 'final'].includes(o.start as string) ? (o.start as LaunchConfig['start']) : 'runway',
  };
}
/** Rebuilds a save from untrusted storage; a damaged field falls back alone instead of losing everything. */
export function sanitizeSave(raw: unknown): SaveData | null {
  const r = obj(raw);
  if (r.version !== 1) return null;
  const s = fresh(), st = obj(r.stats);
  s.name = typeof r.name === 'string' && r.name.trim() ? r.name.slice(0, 24) : s.name;
  s.xp = num(r.xp, 0);
  for (const k of Object.keys(STATS) as (keyof Stats)[]) s.stats[k] = num(st[k], 0);
  for (const [k, v] of Object.entries(obj(r.best))) { const o = obj(v); s.best[k] = { score: num(o.score, 0), stars: Math.min(3, num(o.stars, 0)), time: num(o.time, 0) }; }
  for (const [k, v] of Object.entries(obj(r.achievements))) if (typeof v === 'number') s.achievements[k] = v;
  if (Array.isArray(r.board)) s.board = r.board.map(obj).filter((b) => typeof b.mission === 'string').slice(0, 60).map((b) => ({ mission: b.mission as string, score: num(b.score, 0), stars: num(b.stars, 0), vehicle: String(b.vehicle ?? ''), time: num(b.time, 0), date: num(b.date, 0) }));
  s.last = validConfig(r.last);
  const p = obj(r.spot);
  if (['lat', 'lon', 'alt', 'heading', 'speed'].every((k) => Number.isFinite(p[k]))) s.spot = { lat: p.lat as number, lon: p.lon as number, alt: p.alt as number, heading: p.heading as number, speed: p.speed as number, ground: !!p.ground, fuel: num(p.fuel, 0) };
  for (const [k, v] of Object.entries(obj(r.livery))) if (typeof v === 'string') s.livery[k] = v;
  s.visited = counts(r.visited);
  s.classes = counts(r.classes);
  return s;
}

export const save = createStore<SaveData>(sanitizeSave(readJson(KEY)) ?? sanitizeSave(readJson(BACKUP)) ?? fresh());

let timer = 0;
export const flushSave = () => { clearTimeout(timer); timer = 0; writeJson(KEY, save.get()); };
save.subscribe(() => { if (!timer) timer = window.setTimeout(flushSave, 400); });
window.addEventListener('pagehide', flushSave);
// A second copy from the start of the visit survives an interrupted write
if (save.get().xp > 0) writeJson(BACKUP, save.get());

export const resetSave = () => { removeKey(BACKUP); save.set(fresh()); flushSave(); };

/** XP needed to reach a level: 300, 900, 1800, 3000, 4500, 6300... */
export const xpFor = (level: number) => 150 * level * (level + 1);
export const levelOf = (xp: number) => { let l = 0; while (xp >= xpFor(l + 1)) l++; return l; };
export const isUnlocked = (vehicleId: string) => levelOf(save.get().xp) >= (VEHICLES.find((v) => v.id === vehicleId)?.level ?? 0);

export interface Achievement {
  id: string;
  title: string;
  text: string;
  test: (s: SaveData) => boolean;
}
const places = (s: SaveData) => AIRPORTS.filter((a) => s.visited[a.icao] > 0);
export const ACHIEVEMENTS: Achievement[] = [
  { id: 'first', title: T('Wheels in motion'), text: T('Complete your first mission'), test: (s) => s.stats.missions >= 1 },
  { id: 'land', title: T('Back on earth'), text: T('Land an aircraft'), test: (s) => s.stats.landings >= 1 },
  { id: 'butter', title: T('Feather touch'), text: T('Touch down softer than 0.8 m/s'), test: (s) => s.stats.softest > 0 && s.stats.softest < 0.8 },
  { id: 'river', title: T('Two capitals'), text: T('Land in Kinshasa and in Brazzaville'), test: (s) => s.visited.FCBB > 0 && (s.visited.FZAA > 0 || s.visited.FZAB > 0) },
  { id: 'rdc', title: T('Across the Congo'), text: T('Land at five airports of the DRC'), test: (s) => places(s).filter((a) => a.icao.startsWith('FZ')).length >= 5 },
  { id: 'nations', title: T('Continental'), text: T('Land in four countries'), test: (s) => new Set(places(s).map((a) => a.country)).size >= 4 },
  { id: 'paris', title: T('Night flight to Paris'), text: T('Land in Paris'), test: (s) => s.visited.LFPG > 0 || s.visited.LFPO > 0 },
  { id: 'pax1000', title: T('Full cabins'), text: T('Carry 1,000 passengers'), test: (s) => s.stats.passengers >= 1000 },
  { id: 'air10k', title: T('Frequent flyer'), text: T('Fly 10,000 km'), test: (s) => s.stats.airKm >= 10000 },
  { id: 'fleet', title: T('Type rated'), text: T('Land aircraft of five different classes'), test: (s) => Object.keys(s.classes).length >= 5 },
  { id: 'storm', title: T('Through the storm'), text: T('Land in a storm'), test: (s) => s.stats.storm >= 1 },
  { id: 'night', title: T('Runway lights'), text: T('Land at night'), test: (s) => s.stats.night >= 1 },
  { id: 'mach', title: T('Through the wall'), text: T('Fly faster than Mach 1'), test: (s) => s.stats.topMach >= 1 },
  { id: 'gold5', title: T('Gold standard'), text: T('Earn three stars on 5 missions'), test: (s) => Object.values(s.best).filter((b) => b.stars >= 3).length >= 5 },
  { id: 'lvl5', title: T('Veteran'), text: T('Reach level 5'), test: (s) => levelOf(s.xp) >= 5 },
];
/** Marks newly met achievements and returns their titles. */
export function checkAchievements(): string[] {
  const s = save.get(), got = ACHIEVEMENTS.filter((a) => !s.achievements[a.id] && a.test(s));
  if (got.length) save.set({ achievements: { ...s.achievements, ...Object.fromEntries(got.map((a) => [a.id, Date.now()])) } });
  return got.map((a) => a.title);
}

export function addStats(patch: Partial<Stats>) {
  const st = { ...save.get().stats };
  for (const k of Object.keys(patch) as (keyof Stats)[]) {
    const v = patch[k]!;
    if (k === 'topKt' || k === 'topMach' || k === 'maxG' || k === 'longest') st[k] = Math.max(st[k], v);
    else if (k === 'softest') st[k] = st[k] ? Math.min(st[k], v) : v;
    else st[k] += v;
  }
  save.set({ stats: st });
}
/** Records a completed landing for the logbook. */
export function logLanding(icao: string | null, cls: AircraftClass) {
  const s = save.get();
  save.set({ visited: icao ? { ...s.visited, [icao]: (s.visited[icao] ?? 0) + 1 } : s.visited, classes: { ...s.classes, [cls]: (s.classes[cls] ?? 0) + 1 } });
}
export const liveryFor = (vehicleId: string) => { const d = vehicleById(vehicleId), l = save.get().livery[vehicleId]; return liveriesFor(d).some((q) => q.id === l) ? l : isFighter(d) ? 'house' : (liveriesFor(d).find((q) => q.id === 'nzadi')?.id ?? 'house'); };