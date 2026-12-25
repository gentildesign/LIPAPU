import { netTexture } from '@/engine/netTexture';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import type { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { T } from '@/core/i18n';
import type { CityId } from '@/core/types';
import { Geo, Kit } from '@/engine/Geo';
import { atmo } from '@/weather/atmosphere';
import { AIRPORTS, airportBy, FRAMES } from '@/nav/airports';
import type { GeoFrame } from '@/nav/geo';
import { profile } from '@/settings/SettingsManager';
import { loadJson, loadPacked, dataUrl } from './data';
import { decodeHeights, gridHeight, TerrainMesh, type HeightGrid } from './Terrain';
import { RoadNetwork } from './RoadNetwork';
import { RoadField } from './RoadField';
import { BuildingField, packedSource, type BuildingRec } from './Buildings';
import { quarterOf, type Quarter } from './cityStyles';
import { createSignTexture } from './signs';
import { Scatter } from './Scatter';
import { createWater } from './Water';
import { Airport, inPoly, type AirportDef } from './Airport';
import { airfieldMask, clearApproaches, flatten, flattenAirfield } from './grading';
import { GlowBatch } from './GlowPoints';
import { buildEchangeur, PARK_A, PARK_B, parkTrees } from './landmarks/echangeur';
import { MONUMENTS } from './landmarks/monuments';
import { landmarkMaterial } from './landmarks/materials';
import { SITES, type Site } from './landmarks/sites';
import { GROUNDS } from './landmarks/institutionsData';
import { boulevard, lumumba } from './landmarks/boulevard';
import { islands, rings, type Island } from './landmarks/islands';
import { citySpots, type Spot, called } from './spots';
import { ferrisWheel } from './landmarks/wheel';
import { MatrixList } from './InstancePool';
import type { Patch } from './Backdrop';
import type { MapImage, Scenes, Solid, World, WorldContext } from './World';

type P2 = [number, number];
interface AptMeta { icao: string; x: number; z: number; y: number; runways: { n: string; a: P2; b: P2; width: number; surface?: string }[]; taxi: P2[][]; aprons: P2[][]; terminals: P2[][]; hangars: P2[][]; stands: P2[][] }
interface Mark { id: string; name: string; x: number; z: number; w: number; d: number; ang: number }
interface Meta {
  attribution: string;
  hscale?: number;
  water?: boolean;
  height: { x0: number; z0: number; cell: number; w: number; h: number };
  names: string[];
  districts: { name: string; p: P2[] }[];
  landmarks?: Mark[];
  /** Bus stops with their names. */
  stops?: { n: string; x: number; z: number }[];
  signals?: P2[];
  places: { n: string; x: number; z: number }[];
  airports: (AptMeta & { name?: string; ax: number; az: number; bx: number; bz: number })[];
  aero?: { k: string; n: string; p: P2[] }[];
  rails: P2[][];
  tiles: Record<string, number>;
  images?: string[];
}

const HALF = 32768, LABEL: Record<CityId, string> = { kinshasa: 'Kinshasa', paris: 'Paris', addis: 'Addis-Abeba', kigali: 'Kigali', nairobi: 'Nairobi', lubumbashi: 'Lubumbashi', goma: 'Goma', mbujimayi: 'Mbuji-Mayi', matadi: 'Matadi' };
const WATER: Partial<Record<CityId, string>> = { kinshasa: '#4d4a2c', paris: '#3d4a3c', goma: '#1d4450', matadi: '#5a4b2c' };

/**
 * A real city built from open map data: relief, water, every mapped street and building, airports and landmarks. All
 * cities share this code; colours, densities and landmarks come from data.
 */
export class CityWorld implements World {
  readonly label: string;
  readonly extent = Infinity;
  readonly half = HALF;
  readonly frame: GeoFrame;
  readonly solids: Solid[] = [];
  readonly airports: Airport[] = [];
  readonly signals: World['signals'];
  readonly attribution: string;
  readonly landmarks: World['landmarks'];
  readonly spots: Spot[];
  private isles: Island[] = [];
  readonly scenes: Scenes;
  readonly density = 1;
  readonly map: MapImage;
  readonly patch: Patch;
  onDeck: World['onDeck'] = null;
  roadField!: RoadField;
  buildings!: BuildingField;
  private terrain!: TerrainMesh;
  private scatter!: Scatter;
  private extra: Mesh[] = [];
  private tex = new Set<Texture>();
  private tiles: { m: PBRMaterial; tile: Texture | null; cx: number; cz: number; key: string }[] = [];
  private over!: Texture;
  private lastImg = 0;
  private defs: AirportDef[] = [];
  private sites: (Site & { x: number; z: number })[] = [];
  private tint: Float32Array = new Float32Array(64 * 64 * 3);
  private tower: { x: number; y: number; z: number } | null = null;
  private on = true;

  /** `live` spreads the work over many frames, for a city that gets ready while the player is still flying. */
  static async load(ctx: WorldContext, id: CityId, live = false): Promise<CityWorld> {
    const name = LABEL[id];
    let t0 = performance.now();
    const breathe = () => (performance.now() - t0 < (live ? 5 : 40) ? null : new Promise<void>((r) => { const go = () => { t0 = performance.now(); r(); }; if (live) requestAnimationFrame(go); else setTimeout(go, 0); }));
    ctx.progress(0.02, T('Reading the map of {0}', name));
    const [meta, hb, rb, tint] = await Promise.all([loadJson<Meta>(`${id}/meta.json`), loadPacked(`${id}/height.dat`), loadPacked(`${id}/roads.dat`), edgeColours(id)]);
    ctx.progress(0.24, T('Shaping hills and rivers'));
    await breathe();
    const grid: HeightGrid = { ...meta.height, data: decodeHeights(hb, meta.height.w, meta.height.h, meta.hscale ?? 20) };
    await breathe();
    ctx.progress(0.32, T('Laying out the streets'));
    const net = RoadNetwork.fromBinary(rb, meta.names);
    await breathe();
    const w = new CityWorld(ctx, id, meta, grid, net);
    w.tint = tint;
    w.on = !live;
    ctx.progress(0.4, T('Raising landmarks'));
    await w.build(ctx, breathe);
    ctx.progress(0.55, T('Preparing streets and buildings'));
    if (live) w.show(false);
    return w;
  }

  private constructor(ctx: WorldContext, readonly id: CityId, private meta: Meta, readonly grid: HeightGrid, readonly roads: RoadNetwork) {
    this.scene = ctx.scene;
    this.mats = ctx.mats;
    this.label = LABEL[id];
    this.frame = FRAMES[id];
    this.attribution = meta.attribution;
    this.signals = meta.signals ?? [];
    this.map = { src: dataUrl(`${id}/overview.webp`), x0: -HALF, z0: -HALF, size: HALF * 2 };
    this.sites = (SITES[id] ?? []).map((s) => ({ ...s, x: this.frame.x(s.lon), z: this.frame.z(s.lat) }));
    this.landmarks = [...(meta.landmarks ?? []).filter((l) => l.id !== 'market' && l.id !== 'stadium' && l.name).map((l) => ({ id: l.id, name: called(l.name), x: l.x, z: l.z })), ...this.sites.filter((s) => s.name).map((s) => ({ id: s.id, name: s.name, x: s.x, z: s.z }))];
    this.spots = citySpots(id, { landmarks: this.landmarks, marks: (meta.landmarks ?? []).filter((l) => l.id === 'market' || l.id === 'stadium'), stops: meta.stops, places: meta.places });
    // Parked vehicles and gatherings of the landmarks, in world coordinates, then the bus stops of the map
    const place = (s: Site & { x: number; z: number }, x: number, z: number): [number, number] => { const c = Math.cos(s.ang ?? 0), n = Math.sin(s.ang ?? 0); return [s.x + x * c + z * n, s.z - x * n + z * c]; };
    this.scenes = { cars: this.sites.flatMap((s) => (s.cars ?? []).map(([k, x, z, h]): Scenes['cars'][number] => [k, ...place(s, x, z), h + (s.ang ?? 0)])), crowds: this.sites.flatMap((s) => (s.crowd ?? []).map(([x, z, r, n]): Scenes['crowds'][number] => [...place(s, x, z), r, n])), stops: (meta.stops ?? []).map((p) => [p.x, p.z]) };
    this.patch = { height: (x, z) => gridHeight(this.grid, x, z), tint: (x, z) => { const i = Math.min(63, Math.max(0, Math.floor((x + HALF) / 1024))), j = Math.min(63, Math.max(0, Math.floor((z + HALF) / 1024))), k = (j * 64 + i) * 3, t = this.tint; return [t[k], t[k + 1], t[k + 2]]; } };
  }
  private scene: WorldContext['scene'];
  private mats: WorldContext['mats'];

  private async build(ctx: WorldContext, breathe: () => Promise<void> | null) {
    const { scene, mats, q } = ctx, { meta, grid, id, roads } = this, marks = (meta.landmarks ?? []) as Mark[];
    if (id === 'kinshasa') {
      // The Limete tower stands in a level park
      this.tower = { x: 1717, y: Math.round(gridHeight(grid, 1717, -3248.7) * 10) / 10, z: -3248.7 };
      flatten(grid, 1717, -3248.7, 205, 330, this.tower.y);
      for (const l of marks) if (l.id in MONUMENTS && l.id !== 'market') flatten(grid, l.x, l.z, Math.max(l.w, l.d) * 0.62, Math.max(l.w, l.d) * 0.62 + 110, gridHeight(grid, l.x, l.z));
    }
    for (const s of this.sites) if (s.flat) flatten(grid, s.x, s.z, s.flat, s.flat + 90, Math.max(1, gridHeight(grid, s.x, s.z)));
    // Large roundabouts lie flat
    if (id === 'kinshasa') for (const r of rings(roads)) if (r.r > 9) flatten(grid, r.x, r.z, r.r + 40, r.r + 130, Math.max(1, gridHeight(grid, r.x, r.z)));
    this.defs = this.airportDefs();
    for (const d of this.defs) { if (d.runways.some((r) => Math.hypot(r.b[0] - r.a[0], r.b[1] - r.a[1]) > 1200)) clearApproaches(grid, d, 5000); flattenAirfield(grid, d); await breathe(); }
    const paved = this.defs.map((d) => airfieldMask(d, 6)), open = this.defs.map((d) => airfieldMask(d, 34)), onField = (x: number, z: number) => paved.some((p) => p(x, z));
    await breathe();
    // Strong devices get the wide picture of Kinshasa twice as sharp
    this.over = this.image(`${id}/${id === 'kinshasa' && q.groundTiles > 1 ? 'far' : 'overview'}.webp`);
    const imgs = new Set(meta.images ?? kinImages());
    this.terrain = await TerrainMesh.create(scene, grid, 64, (i, j) => {
      const key = `${i}_${j}`;
      if (!imgs.has(key)) return mats.terrain('terrainFar@' + id, this.over);
      const m = mats.terrain(`terrain_${key}@${id}`, this.over);
      this.tiles.push({ m, tile: null, cx: -HALF + (i + 0.5) * 4096, cz: -HALF + (j + 0.5) * 4096, key });
      return m;
    }, () => ({ x0: -HALF, z0: -HALF, size: HALF * 2 }), [5200, 12500], breathe);
    if (id === 'kinshasa' || meta.water) this.extra.push(createWater(scene, mats, HALF, WATER[id] ?? '#3d4a3c', id === 'goma' ? 1.3 : id === 'kinshasa' ? 0.42 : id === 'paris' ? 0.35 : 0.6, id === 'goma' ? [0.5, 0.4] : [1.1, 0.35], id));
    this.curtain(ctx);
    await breathe();

    // Streets and car parks in front of the terminals are surfaced
    for (const d of this.defs) { const T = [...d.terminals].sort((a, b) => size(b) - size(a))[0]; if (T) for (const r of roads.roads) if (!r.paved && r.cls >= 4 && r.cls <= 6 && Math.hypot(r.p[0] - T[0][0], r.p[1] - T[0][1]) < 420) r.paved = true; }
    const height = (x: number, z: number) => this.height(x, z);
    this.roadField = new RoadField(scene, mats, roads, height, q.roadDistance);
    this.roadField.posters = id === 'kinshasa';
    this.roadField.skip = (r, x, z) => (r.cls >= 3 && this.inPark(x, z, -4) && !r.e) || (r.cls >= 4 && onField(x, z));
    this.scatter = new Scatter(scene, mats, q.treeDistance, roads, height, id === 'paris' ? 'temperate' : id === 'addis' || id === 'nairobi' ? 'highland' : 'tropical');
    this.scatter.density = (x, z) => (this.inPark(x, z, 4) || this.airports.some((a) => a.contains(x, z) && nearRunway(a, x, z)) ? 0 : this.quarter(x, z).green);
    // Footprints of the hand-made models, wings included
    const inSite = (s: (typeof this.sites)[number], x: number, z: number, m: number) => !!s.solids && Math.abs(s.x - x) < 420 && Math.abs(s.z - z) < 420 && s.solids.some(([w, d, , ox = 0, oz = 0, rot = 0]) => { const c = Math.cos(s.ang ?? 0), n = Math.sin(s.ang ?? 0), dx = x - s.x, dz = z - s.z, lx = dx * c - dz * n - ox, lz = dx * n + dz * c - oz, cr = Math.cos(rot), nr = Math.sin(rot); return Math.abs(lx * cr - lz * nr) < w / 2 + m && Math.abs(lx * nr + lz * cr) < d / 2 + m; });
    const kept = (s: Site & { x: number; z: number }, x: number, z: number) => !!s.keep && s.keep.some(([kx, kz, kr]) => (s.x + kx - x) ** 2 + (s.z + kz - z) ** 2 < kr * kr);
    this.isles = id === 'kinshasa' ? islands(roads, (x, z, r) => this.sites.some((s) => Math.hypot(s.x - x, s.z - z) < r + 25)) : [];
    const inIsle = (x: number, z: number, m: number) => this.isles.some((i) => Math.abs(i.x - x) < 60 && Math.abs(i.z - z) < 60 && Math.hypot(i.x - x, i.z - z) < i.r + m);
    this.scatter.avoid = (x, z) => inIsle(x, z, 1) || open.some((p) => p(x, z)) || marks.some((l) => l.id in MONUMENTS && inRect(l, x, z, 1.12)) || this.sites.some((s) => Math.hypot(s.x - x, s.z - z) < (s.flat ?? s.clear) || inSite(s, x, z, 5) || kept(s, x, z));
    this.scatter.markets = marks.filter((l) => l.id === 'market').map((l) => ({ x: l.x, z: l.z, r: Math.max(l.w, l.d) / 2 }));
    this.roadField.onChunk = (k, c) => { this.scatter.roadChunk(k, c); this.onDeck?.(k, c?.deck ?? null); };
    await breathe();

    const signs = createSignTexture(scene);
    const signMat = mats.pbr('signs', '#ffffff', 0.7, 0, (m) => { m.albedoTexture = signs; m.emissiveTexture = signs; m.emissiveColor.set(1, 1, 1); scene.onBeforeRenderObservable.add(() => { m.emissiveIntensity = atmo.night * 0.55; }); });
    const kin = id === 'kinshasa', src = kin ? packedSource(id, -16384, -16384, 32, 28, meta.tiles) : packedSource(id, -HALF, -HALF, 64, 64, meta.tiles), load = src.load;
    // Mapped footprints replaced by dedicated models are left out
    const replaced = marks.filter((l) => l.id in MONUMENTS || l.id === 'rtnc'), zones = this.defs.flatMap((d) => [...d.terminals, ...d.hangars]);
    // Houseboats and quays that the relief leaves under water
    const afloat = (b: { x: number; z: number; w: number; d: number; ang: number }) => { if (!this.isWater(b.x, b.z)) return false; const c = Math.cos(b.ang), n = Math.sin(b.ang); let wet = 0; for (const [u, v] of [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]]) if (this.isWater(b.x + u * b.w * c - v * b.d * n, b.z + u * b.w * n + v * b.d * c)) wet++; return wet > 2; };
    // Parks, camps and campuses: the empty ground on the map is really empty there
    const closed = (kin ? GROUNDS : []).map((g) => { const p = Array.from({ length: g.length / 2 }, (_, i): [number, number] => [g[2 * i], g[2 * i + 1]]), xs = p.map((q) => q[0]), zs = p.map((q) => q[1]); return { p, x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) }; });
    src.load = async (i, j) => {
      // Only what touches this square kilometre is worth testing against each of its buildings
      const cx = src.x0 + (i + 0.5) * src.size, cz = src.z0 + (j + 0.5) * src.size, touches = (x: number, z: number, r: number) => Math.abs(x - cx) < src.size / 2 + r + 60 && Math.abs(z - cz) < src.size / 2 + r + 60;
      const near = replaced.filter((l) => touches(l.x, l.z, Math.hypot(l.w, l.d) / 2)), halls = zones.filter((p) => p.some(([x, z]) => touches(x, z, 400))), shut = closed.filter((g) => touches((g.x0 + g.x1) / 2, (g.z0 + g.z1) / 2, Math.max(g.x1 - g.x0, g.z1 - g.z0) / 2)), park = !!this.tower && touches(this.tower.x, this.tower.z, Math.max(PARK_A, PARK_B)), sites = this.sites.filter((s) => touches(s.x, s.z, s.clear + (s.solids ? 320 : 0)));
      const list = (await load(i, j)).filter((b) => !inIsle(b.x, b.z, 2) && !(b.fictional && (open.some((p) => p(b.x, b.z)) || shut.some((g) => b.x > g.x0 && b.x < g.x1 && b.z > g.z0 && b.z < g.z1 && inPoly(g.p, b.x, b.z)) || near.some((l) => inRect(l, b.x, b.z, 1.3)) || sites.some((s) => Math.hypot(s.x - b.x, s.z - b.z) < s.clear + 7 || inSite(s, b.x, b.z, 8) || kept(s, b.x, b.z)))) && !(park && this.inPark(b.x, b.z, 6)) && !near.some((l) => inRect(l, b.x, b.z, l.id === 'market' ? 0.94 : 1.04)) && !sites.some((s) => Math.hypot(s.x - b.x, s.z - b.z) < s.clear || inSite(s, b.x, b.z, 0)) && !halls.some((p) => inPoly(p, b.x, b.z)) && !onField(b.x, b.z) && !afloat(b));
      // Largest first: that is what stays when distant squares are thinned out
      big.set(j * src.nx + i, list.filter((b) => Math.hypot(b.w, b.d) > 34));
      return list.sort((a, b) => b.w * b.d * (1 + b.lv * 0.3) - a.w * a.d * (1 + a.lv * 0.3));
    };
    // Large halls reach into the next squares: no tree may grow through them there either
    const big = new Map<number, BuildingRec[]>(), reach = (t: number, c: number, list: BuildingRec[]) => {
      const x = src.x0 + ((t % src.nx) * 4 + (c % 4) + 0.5) * 256, z = src.z0 + (Math.floor(t / src.nx) * 4 + Math.floor(c / 4) + 0.5) * 256, o = [...list];
      for (let v = -1; v <= 1; v++) for (let u = -1; u <= 1; u++) for (const b of big.get(t + v * src.nx + u) ?? []) {
        const dx = Math.abs(b.x - x), dz = Math.abs(b.z - z), r = Math.hypot(b.w, b.d) / 2 + 128;
        if ((dx > 128 || dz > 128) && dx < r && dz < r) o.push(b);
      }
      return o;
    };
    this.buildings = new BuildingField(scene, mats, src, height, roads, () => signMat, q.nearBuildings, q.farBuildings, (x, z) => this.quarter(x, z), q.level === 'low' ? 0.7 : q.level === 'medium' ? 0.85 : 1);
    this.buildings.onCell = (key, meshes, _x, _z, list) => { const t = Math.floor(key / 64), c = key % 64; this.scatter.cell(src.x0 / 256 + (t % src.nx) * 4 + (c % 4), src.z0 / 256 + Math.floor(t / src.nx) * 4 + Math.floor(c / 4), meshes ? reach(t, c, list) : null); };

    for (const def of this.defs) { const ap = new Airport(scene, mats, def); this.airports.push(ap); this.solids.push(...ap.solids); await breathe(); }
    await this.buildLandmarks(ctx, breathe);
    await this.buildRails(ctx, breathe);
    if (atmo.night > 0.4) await this.cityLights(ctx, breathe);
  }

  /** Shows or hides everything at once: a city prepared in advance stays invisible until the aircraft gets there. */
  show(on: boolean) {
    this.on = on;
    for (const t of this.terrain.tiles) t.mesh.setEnabled(on);
    for (const m of this.extra) m.setEnabled(on);
    for (const a of this.airports) a.show(on);
  }

  private inPark(x: number, z: number, m: number) {
    const t = this.tower;
    return !!t && ((x - t.x) / (PARK_A + m)) ** 2 + ((z - t.z) / (PARK_B + m)) ** 2 < 1;
  }

  /** Vertical skirt around the square, so that no gap shows where it meets the coarser land outside. */
  private curtain({ scene, mats }: WorldContext) {
    const g = new Geo(), n = 256, s = (HALF * 2) / n, uv = (x: number, z: number): [number, number] => [(x + HALF) / (HALF * 2), (z + HALF) / (HALF * 2)];
    for (const [ax, az, dx, dz, ox, oz] of [[-HALF, -HALF, 1, 0, 0, -1], [-HALF, HALF, 1, 0, 0, 1], [-HALF, -HALF, 0, 1, -1, 0], [HALF, -HALF, 0, 1, 1, 0]] as const) for (let k = 0; k < n; k++) {
      const x0 = ax + dx * k * s, z0 = az + dz * k * s, x1 = x0 + dx * s, z1 = z0 + dz * s, a = this.height(x0, z0), b = this.height(x1, z1), [u0, v0] = uv(x0, z0), [u1, v1] = uv(x1, z1);
      g.quad([x0, a - 500, z0], [x1, b - 500, z1], [x1, b, z1], [x0, a, z0], [ox, 0, oz], [u0, v0, u1, v1]);
    }
    const m = g.mesh('curtain', scene, mats.terrain('terrainFar@' + this.id, this.over));
    m.freezeWorldMatrix();
    this.extra.push(m);
  }

  private image(path: string) {
    const t = netTexture(dataUrl(path), this.scene, { noMipmap: false, invertY: true, samplingMode: Texture.TRILINEAR_SAMPLINGMODE });
    t.wrapU = t.wrapV = 0;
    t.anisotropicFilteringLevel = profile().anisotropy;
    this.tex.add(t);
    return t;
  }

  /** Swaps detailed ground pictures in near the viewer and out again far away. */
  private streamImagery(x: number, z: number) {
    const now = performance.now();
    if (now - this.lastImg < 400) return;
    this.lastImg = now;
    const R = profile().groundTiles > 1 ? 11000 : 6500, off = this.id === 'kinshasa' ? 4 : 0;
    let started = 0;
    for (const c of [...this.tiles].sort((a, b) => Math.hypot(a.cx - x, a.cz - z) - Math.hypot(b.cx - x, b.cz - z))) {
      const d = Math.hypot(c.cx - x, c.cz - z);
      if (d < R && !c.tile && started < 2) {
        started++;
        const [i, j] = c.key.split('_').map(Number), t = this.image(`${this.id}/g/${i - off}_${j - off}.webp`);
        c.tile = t;
        // The texture transform maps the shared world uv onto this 4 km tile
        t.uScale = t.vScale = 16;
        t.uOffset = -i;
        t.vOffset = -j;
        t.uRotationCenter = t.vRotationCenter = t.wRotationCenter = 0;
        t.onLoadObservable.addOnce(() => { if (c.tile === t) c.m.albedoTexture = t; });
      } else if (d > R * 1.5 && c.tile) {
        c.m.albedoTexture = this.over;
        c.tile.dispose();
        this.tex.delete(c.tile);
        c.tile = null;
      }
    }
  }

  private airportDefs(): AirportDef[] {
    const { meta, id, grid } = this, out: AirportDef[] = [];
    if (id !== 'kinshasa') for (const a of meta.airports) { const i = airportBy(a.icao)!; out.push(withStands({ icao: a.icao, name: i.name, sign: i.sign, y: a.y, runways: a.runways.map((r) => ({ n: r.n, a: r.a, b: r.b, width: r.width, dirt: i.runways.find((q) => q.n === r.n)?.surface === 'dirt' })), taxi: a.taxi, aprons: a.aprons, terminals: a.terminals, hangars: a.hangars, stands: a.stands })); }
    else for (const i of AIRPORTS.filter((a) => a.world === 'kinshasa')) {
      const F = this.frame, r = i.runways[0], a: P2 = [F.x(r.a[1]), F.z(r.a[0])], b: P2 = [F.x(r.b[1]), F.z(r.b[0])], cx = (a[0] + b[0]) / 2, cz = (a[1] + b[1]) / 2, R = Math.hypot(b[0] - a[0], b[1] - a[1]) / 2 + 900;
      const near = (k: string) => meta.aero!.filter((o) => o.k === k && o.p.length > 1 && Math.hypot(o.p[0][0] - cx, o.p[0][1] - cz) < R).map((o) => o.p);
      const old = meta.airports.find((o) => Math.hypot((o.ax + o.bx) / 2 - cx, (o.az + o.bz) / 2 - cz) < 900);
      let y = old?.y ?? 0;
      if (!old) { for (let k = 0; k <= 10; k++) y += gridHeight(grid, a[0] + ((b[0] - a[0]) * k) / 10, a[1] + ((b[1] - a[1]) * k) / 10) / 11; }
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]), ux = (b[0] - a[0]) / L, uz = (b[1] - a[1]) / L, at = (v: number, u: number): P2 => [a[0] + ux * v - uz * u, a[1] + uz * v + ux * u];
      // The open map has no passenger building at Ndolo: one is set, approximately, along the main apron
      const halls = near('terminal');
      if (i.icao === 'FZAB' && !halls.length) halls.push([at(862, 252), at(954, 252), at(954, 270), at(862, 270)]);
      out.push(withStands({ icao: i.icao, name: i.name, sign: i.sign, y, runways: [{ n: r.n, a, b, width: r.width }], taxi: near('taxiway'), aprons: near('apron'), terminals: halls, hangars: near('hangar'), stands: near('parking_position') }));
    }
    return out;
  }

  private async buildLandmarks({ scene, mats }: WorldContext, breathe: () => Promise<void> | null) {
    const M = (n: string) => landmarkMaterial(mats, n), G = new GlowBatch(), t = this.tower;
    const put = (name: string, kit: Kit, x: number, y: number, z: number, rot: number, cull = 0) => { for (const m of kit.build(name, scene, M)) { if (cull) m.addLODLevel(cull, null); m.position.set(x, y, z); m.rotation.y = rot; m.receiveShadows = true; m.freezeWorldMatrix(); this.extra.push(m); } };
    if (t) {
      const k = new Kit(), { x, y, z } = t;
      buildEchangeur(k);
      put('echangeur', k, x, y, z, 0);
      const lawn = new Kit();
      lawn.to('pelouse').poly(Array.from({ length: 96 }, (_, i) => [PARK_A * Math.cos((i / 96) * 6.2832), 0.05, PARK_B * Math.sin((i / 96) * 6.2832)]), [0, 1, 0], 0.18);
      put('echLawn', lawn, x, y, z, 0);
      this.solids.push({ x, y, z, w: 62, d: 62, h: 7, ang: 0 }, { x, y, z, w: 21, d: 21, h: 208, ang: 0 });
      const T: Record<string, MatrixList> = { shade: new MatrixList(), mango: new MatrixList(), palm: new MatrixList(), bush: new MatrixList() };
      for (const [kind, tx, tz, s] of parkTrees()) T[kind].add(x + tx, y, z + tz, tx * 7, s);
      for (const n in T) this.scatter.pools[n as 'palm'].set(-1, x, z, T[n].done());
      for (const [ox, oz, h] of [[0, 0, 211], [3.55, 0, 171.8], [-3.55, 0, 171.8], [0, 3.55, 171.8], [0, -3.55, 171.8]]) G.add(x + ox, y + h, z + oz, 1.4, 0.08, 0.04, 1.3, [0, 0, 0], -0.2);
    }
    for (const l of (this.meta.landmarks ?? []) as Mark[]) {
      const fn = MONUMENTS[l.id];
      if (!fn || Math.min(l.w, l.d) < 18 || (l.id === 'market' && (l.x > 16000 || this.sites.some((s) => s.id === 'zando' && Math.hypot(s.x - l.x, s.z - l.z) < 120)))) continue;
      if (l.id === 'stadium' && Math.hypot(l.x + 2179, l.z - 1628) < 40) continue;
      const kit = new Kit(), gy = this.height(l.x, l.z);
      fn(kit, l.w, l.d);
      // Face the nearest main road
      const fx = -Math.sin(l.ang), fz = Math.cos(l.ang), o = l.d / 2 + 25;
      const near = (s: number) => this.roads.nearest(l.x + fx * o * s, l.z + fz * o * s, 260, (r) => r.cls <= 3)?.dist ?? 999;
      const back = l.id === 'palais' ? fx * 802 + fz * 198 < 0 : near(-1) < near(1); // the parliament faces the Stade des Martyrs
      put('lm_' + l.id, kit, l.x, gy, l.z, -l.ang + (back ? Math.PI : 0));
      if (l.id !== 'market' && l.id !== 'stadium' && l.id !== 'martyrs') this.solids.push({ x: l.x, y: gy, z: l.z, w: l.w * 0.9, d: l.d * 0.55, h: l.id === 'rtnc' ? 74 : 20, ang: l.ang });
      if (l.id === 'rtnc') G.add(l.x, gy + 120, l.z, 1.4, 0.08, 0.04, 1.2, [0, 0, 0], -0.7);
      await breathe();
    }
    for (const s of this.sites) {
      const kit = new Kit(), gy = Math.max(s.over ? 0 : -1e9, this.height(s.x, s.z));
      const sc = Math.cos(s.ang ?? 0), sn = Math.sin(s.ang ?? 0);
      s.build(kit, (x, z) => this.height(s.x + x * sc + z * sn, s.z - x * sn + z * sc) - gy, (x, z) => { const q = this.roads.nearest(s.x + x * sc + z * sn, s.z - x * sn + z * sc, 14, (r) => !r.tunnel && !r.e); return !q || q.dist > q.road.width / 2 + 1.5; });
      put('lm_' + s.id, kit, s.x, gy, s.z, s.ang ?? 0, s.cull);
      if (s.wheel) { const w = s.wheel; this.extra.push(...ferrisWheel(scene, M, s.x + w.x * sc + w.z * sn, gy + w.y, s.z - w.x * sn + w.z * sc, w.r, (s.ang ?? 0) + w.head, w.cabins)); }
      for (const [w, d, h, ox = 0, oz = 0, rot = 0] of s.solids ?? []) this.solids.push({ x: s.x + ox * sc + oz * sn, y: gy, z: s.z - ox * sn + oz * sc, w, d, h, ang: -((s.ang ?? 0) + rot) });
      if (s.trees) {
        const T: Record<string, MatrixList> = {};
        for (const [kind, tx, tz, k] of s.trees) { const x = s.x + tx * sc + tz * sn, z = s.z - tx * sn + tz * sc; (T[kind] ??= new MatrixList()).add(x, this.height(x, z), z, tx * 7, k); }
        for (const n in T) this.scatter.pools[n as 'palm'].set(-2 - this.sites.indexOf(s), s.x, s.z, T[n].done());
      }
      for (const [x, y, z] of s.beacons ?? []) { const c = Math.cos(s.ang ?? 0), n = Math.sin(s.ang ?? 0); G.add(s.x + x * c + z * n, gy + y, s.z - x * n + z * c, 1.4, 0.08, 0.04, 1.3, [0, 0, 0], -0.3); }
      for (const [x, y, z, r, g, b, k] of (atmo.night > 0.4 ? s.lamps?.() : null) ?? []) { const c = Math.cos(s.ang ?? 0), n = Math.sin(s.ang ?? 0); G.add(s.x + x * c + z * n, gy + y, s.z - x * n + z * c, r, g, b, k); }
      await breathe();
    }
    if (this.id === 'kinshasa') {
      for (const i of this.isles) {
        const y = this.height(i.x, i.z);
        put('isle', i.kit, i.x, y, i.z, 0, 2600);
        if (i.solid[0]) this.solids.push({ x: i.x, y, z: i.z, w: i.solid[0] * 2, d: i.solid[0] * 2, h: i.solid[1], ang: 0 });
        if (atmo.night > 0.4) for (const [x, h, z] of i.lamps) G.add(i.x + x, y + h, i.z + z, 1.3, 0.9, 0.55, 1.1);
        if (i.trees.length) { const m = new MatrixList(); for (const [, x, z, k] of i.trees) m.add(i.x + x, y, i.z + z, x * 7, k); this.scatter.pools.palm.set(-1000 - this.isles.indexOf(i), i.x, i.z, m.done()); }
      }
      await breathe();
      for (const c of lumumba(this.roads, (x, z) => this.height(x, z))) { put('lumumba', c.kit, c.x, 0, c.z, 0, 4200); if (atmo.night > 0.4) for (const [x, y, z] of c.lamps) G.add(x, y, z, 1.3, 0.9, 0.55, 1.1); }
      await breathe();
      // Median, double lamps and palms of the Boulevard du 30 Juin
      const bd = boulevard(this.roads, (x, z) => this.height(x, z));
      put('bd30', bd.kit, 0, 0, 0, 0);
      if (atmo.night > 0.4) for (const [x, y, z] of bd.lamps) G.add(x, y, z, 1.3, 0.9, 0.55, 1.1);
      const cells = new Map<string, { x: number; z: number; m: MatrixList }>();
      for (const [x, z, k] of bd.palms) { const i = Math.floor(x / 256), j = Math.floor(z / 256), key = i + ',' + j; let c = cells.get(key); if (!c) cells.set(key, (c = { x: (i + 0.5) * 256, z: (j + 0.5) * 256, m: new MatrixList() })); c.m.add(x, this.height(x, z), z, x * 7, k); }
      let i = 0;
      for (const c of cells.values()) this.scatter.pools.palm.set(-100 - i++, c.x, c.z, c.m.done());
      await breathe();
    }
    const g = G.build('beacons', scene);
    if (g) { g.alwaysSelectAsActiveMesh = true; this.extra.push(g); }
  }

  private async buildRails({ scene, mats }: WorldContext, breathe: () => Promise<void> | null) {
    // A rail is 7 cm wide: only the cells around the viewer draw theirs, the ballast alone shows from afar
    const cells = new Map<string, Geo>(), b = new Geo(), fine = this.id !== 'paris';
    for (const l of this.meta.rails) {
      for (let i = 0; i + 1 < l.length; i++) {
        const [ax, az] = l[i], [bx, bz] = l[i + 1], L = Math.hypot(bx - ax, bz - az);
        if (L < 1) continue;
        const n = Math.ceil(L / (fine ? 32 : 64)), nx = (bz - az) / L, nz = -(bx - ax) / L;
        for (let k = 0; k < n; k++) {
          const x0 = ax + ((bx - ax) * k) / n, z0 = az + ((bz - az) * k) / n, x1 = ax + ((bx - ax) * (k + 1)) / n, z1 = az + ((bz - az) * (k + 1)) / n, h0 = this.height(x0, z0) + 0.12, h1 = this.height(x1, z1) + 0.12;
          if (h0 < 0.2 || h1 < 0.2) continue;
          b.quad([x0 - nx * 1.6, h0, z0 - nz * 1.6], [x0 + nx * 1.6, h0, z0 + nz * 1.6], [x1 + nx * 1.6, h1, z1 + nz * 1.6], [x1 - nx * 1.6, h1, z1 - nz * 1.6], [0, 1, 0]);
          if (!fine) continue;
          const key = Math.floor(x0 / 512) + '_' + Math.floor(z0 / 512), g = cells.get(key) ?? cells.set(key, new Geo()).get(key)!;
          for (const s of [-0.53, 0.53]) g.beam([x0 + nx * s, h0 + 0.08, z0 + nz * s], [x1 + nx * s, h1 + 0.08, z1 + nz * s], 0.07, 0.14);
        }
      }
      await breathe();
    }
    for (const g of cells.values()) { const m = g.mesh('rails', scene, mats.pbr('rail', '#6e6259', 0.45, 0.8)); m.addLODLevel(900, null); this.extra.push(m); }
    if (!b.empty) this.extra.push(b.mesh('ballast', scene, mats.pbr('ballast', '#5f564c', 0.95)));
  }

  /** Street lighting of the whole city, seen from the air. */
  private async cityLights({ scene }: WorldContext, breathe: () => Promise<void> | null) {
    const cells = new Map<number, GlowBatch>(), o = { x: 0, z: 0, heading: 0, e: 0 };
    for (const r of this.roads.roads) {
      if (r.cls > 4 || r.tunnel || (r.cls === 4 && r.id % 3)) continue;
      const step = r.cls <= 2 ? 45 : 80;
      for (let s = (r.id % 7) * 5; s < r.length; s += step) {
        this.roads.sample(r, s, o);
        const key = Math.floor(o.x / 4096) * 64 + Math.floor(o.z / 4096);
        let b = cells.get(key);
        if (!b) cells.set(key, (b = new GlowBatch()));
        const side = Math.round(s / step) % 2 ? 1 : -1, w = r.width / 2;
        b.add(o.x + Math.cos(o.heading) * side * w, this.height(o.x, o.z) + o.e + 8.2, o.z - Math.sin(o.heading) * side * w, 0.6, 0.4, 0.18, 0.5);
      }
      await breathe();
    }
    for (const [k, b] of cells) { const m = b.build('cityLights_' + k, scene); if (m) { m.freezeWorldMatrix(); this.extra.push(m); } }
  }

  height(x: number, z: number): number {
    return gridHeight(this.grid, x, z);
  }
  isWater(x: number, z: number) {
    return (this.id === 'kinshasa' || !!this.meta.water) && this.height(x, z) < 0;
  }
  private dcx = 1e9;
  private dcz = 1e9;
  private dc = '';
  district(x: number, z: number): string {
    if (Math.abs(x - this.dcx) < 24 && Math.abs(z - this.dcz) < 24) return this.dc;
    this.dcx = x;
    this.dcz = z;
    this.dc = '';
    for (const d of this.meta.districts) if (inPoly(d.p, x, z)) { this.dc = d.name; break; }
    if (!this.dc && this.id === 'kinshasa' && this.height(x, z) < 0) this.dc = 'Fleuve Congo';
    if (!this.dc) { let bd = 2600; for (const p of this.meta.places) { const d = Math.hypot(p.x - x, p.z - z); if (d < bd) { bd = d; this.dc = p.n; } } }
    return this.dc;
  }

  /** Look of the district, by 32 m squares: thousands of houses ask for it while flying. */
  private quarters = new Map<number, Quarter>();
  quarter(x: number, z: number): Quarter {
    const i = Math.round(x / 32), j = Math.round(z / 32), k = (i + 16384) * 32768 + j + 16384;
    let q = this.quarters.get(k);
    if (!q) this.quarters.set(k, (q = quarterOf(this.id, this.district(i * 32, j * 32))));
    return q;
  }

  /** Too high for street detail, which is then not streamed at all. */
  private high = false;
  update(x: number, z: number, y: number, budget: number) {
    if (!this.on) return;
    this.streamImagery(x, z);
    const out = Math.max(Math.abs(x), Math.abs(z)) > HALF + 9000, agl = y - this.height(x, z);
    this.high = agl >= 900 || out;
    // Roads, houses then plants share the time of the frame; each still moves on a little when the others are busy
    const t0 = performance.now(), left = () => budget - (performance.now() - t0);
    if (!this.high) this.roadField.update(x, z, budget * 0.5);
    this.buildings.update(x, z, Math.max(budget * 0.25, left()));
    const off = this.id === 'kinshasa' ? 16 : 32;
    if (agl < 900 && !out) this.scatter.fillEmpty(x, z, (ci, cj) => !(`${Math.floor(ci / 4) + off}_${Math.floor(cj / 4) + off}` in this.meta.tiles) && Math.abs(ci) < 126 && Math.abs(cj) < 126);
    this.scatter.work(x, z, agl, Math.max(budget * 0.1, left()));
    this.scatter.update(x, z, agl);
  }
  settled() {
    return (this.high || this.roadField.ready) && this.buildings.loadedOnce && this.scatter.idle;
  }

  dispose() {
    this.terrain.dispose();
    this.roadField.dispose();
    this.buildings.dispose();
    this.scatter.dispose();
    for (const a of this.airports) a.dispose();
    for (const m of this.extra) m.dispose();
    for (const t of this.tex) t.dispose();
    this.mats.release(this.id);
  }
}

/** Ground pictures of Kinshasa, baked before the other cities with their own numbering. */
const kinImages = () => Array.from({ length: 56 }, (_, k) => `${4 + (k >> 3 >= 0 ? Math.floor(k / 7) : 0)}_${4 + (k % 7)}`);

const nearRunway = (a: Airport, x: number, z: number) => a.def.runways.some((R) => {
  const dx = R.b[0] - R.a[0], dz = R.b[1] - R.a[1], L = Math.hypot(dx, dz), s = dx / L, c = dz / L, px = x - R.a[0], pz = z - R.a[1], v = px * s + pz * c, u = Math.abs(px * c - pz * s);
  return v > -900 && v < L + 900 && u < (R.width > 40 ? 380 : 130);
});

const inRect = (l: { x: number; z: number; w: number; d: number; ang: number }, x: number, z: number, k: number) => {
  const c = Math.cos(l.ang), s = Math.sin(l.ang), dx = x - l.x, dz = z - l.z;
  return Math.abs(dx * c + dz * s) < (l.w / 2) * k && Math.abs(-dx * s + dz * c) < (l.d / 2) * k;
};

const size = (p: P2[]) => Math.abs(p.reduce((s, a, i) => { const b = p[(i + 1) % p.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0)) / 2;
/** Where the map shows an apron but no parking position, a few are laid out from the nearest taxiway. */
function withStands(d: AirportDef): AirportDef {
  return joined(moreStands(d));
}
function moreStands(d: AirportDef): AirportDef {
  if (d.stands.length >= 3 || !d.taxi.length) return d;
  const extra: P2[][] = [], small = d.runways.every((r) => r.width <= 32), G = small ? 46 : 58, most = small ? 10 : 6, m = small ? 19 : 22;
  for (const p of [...d.aprons].sort((a, b) => size(b) - size(a))) {
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (const q of p) { x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); z0 = Math.min(z0, q[1]); z1 = Math.max(z1, q[1]); }
    for (let x = x0 + 30; x < x1 - 20 && extra.length < most; x += G) for (let z = z0 + 30; z < z1 - 20 && extra.length < most; z += G) {
      if (![[0, 0], [m, 0], [-m, 0], [0, m], [0, -m]].every(([a, b]) => inPoly(p, x + a, z + b)) || extra.some((e) => Math.hypot(e[1][0] - x, e[1][1] - z) < G - 2)) continue;
      let best: P2 | null = null, bd = 420;
      for (const l of d.taxi) for (const q of l) { const D = Math.hypot(q[0] - x, q[1] - z); if (D < bd && D > 28) { bd = D; best = q; } }
      if (best) extra.push([best, [x, z]]);
    }
  }
  return { ...d, stands: [...d.stands, ...extra] };
}

/** On the map some guide lines stop at the edge of the apron. They are joined across the concrete, so that every stand can be reached. */
function joined(d: AirportDef): AirportDef {
  const key = (q: P2) => Math.round(q[0] * 10) + ',' + Math.round(q[1] * 10), up = new Map<string, string>(), at = new Map<string, P2>();
  const top = (k: string): string => { let r = k; while (up.get(r) !== r) r = up.get(r)!; up.set(k, r); return r; }, add = (q: P2) => { const k = key(q); if (!up.has(k)) { up.set(k, k); at.set(k, q); } return k; };
  for (const l of [...d.taxi, ...d.stands]) l.forEach((q, i) => { const k = add(q); if (i) up.set(top(k), top(key(l[i - 1]))); });
  up.set('runway', 'runway');
  for (const r of d.runways) {
    const dx = r.b[0] - r.a[0], dz = r.b[1] - r.a[1], L2 = dx * dx + dz * dz;
    for (const l of d.taxi) for (const q of [l[0], l[l.length - 1]]) { const t = ((q[0] - r.a[0]) * dx + (q[1] - r.a[1]) * dz) / L2; if (t > 0 && t < 1 && Math.hypot(r.a[0] + dx * t - q[0], r.a[1] + dz * t - q[1]) < 6) up.set(top(key(q)), top('runway')); }
  }
  // Shortest gaps first; for every two loose pieces only the few best gaps are worth testing against the walls
  const pts = [...at].map(([k, q]) => ({ q, c: top(k) })), gaps = new Map<string, { a: P2; b: P2; D: number }[]>(), GAP = 210, cells = new Map<number, typeof pts>(), cell = (x: number, z: number) => Math.floor(x / GAP) * 4096 + Math.floor(z / GAP);
  for (const p of pts) { const k = cell(p.q[0], p.q[1]); (cells.get(k) ?? cells.set(k, []).get(k)!).push(p); }
  const root = top('runway'), extra: P2[][] = [], walls = [...d.terminals, ...d.hangars].map((w) => ({ w, x0: Math.min(...w.map((q) => q[0])), x1: Math.max(...w.map((q) => q[0])), z0: Math.min(...w.map((q) => q[1])), z1: Math.max(...w.map((q) => q[1])) }));
  for (const p of pts) if (p.c !== root) for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const o of cells.get(cell(p.q[0] + i * GAP, p.q[1] + j * GAP)) ?? []) {
    if (o.c === p.c) continue;
    const D = Math.hypot(p.q[0] - o.q[0], p.q[1] - o.q[1]), id = p.c < o.c ? p.c + '|' + o.c : o.c + '|' + p.c, l = gaps.get(id) ?? gaps.set(id, []).get(id)!;
    if (D >= GAP || (l.length > 5 && D >= l[5].D)) continue;
    l.push({ a: p.q, b: o.q, D });
    l.sort((u, v) => u.D - v.D);
    l.length = Math.min(l.length, 6);
  }
  for (const { a, b, D } of [...gaps.values()].flat().sort((u, v) => u.D - v.D)) {
    if (top(key(a)) === top(key(b))) continue;
    let ok = true;
    for (let i = 1; i < D / 6 && ok; i++) { const x = a[0] + ((b[0] - a[0]) * i * 6) / D, z = a[1] + ((b[1] - a[1]) * i * 6) / D; ok = !walls.some((w) => x > w.x0 && x < w.x1 && z > w.z0 && z < w.z1 && inPoly(w.w, x, z)); }
    if (!ok) continue;
    extra.push([a, b]);
    up.set(top(key(a)), top(key(b)));
  }
  return extra.length ? { ...d, taxi: [...d.taxi, ...extra] } : d;
}

/** Average ground colours of the overview, 64 x 64, linear: the land outside the city blends into them. */
async function edgeColours(id: CityId): Promise<Float32Array> {
  const out = new Float32Array(64 * 64 * 3).fill(0.12);
  try {
    const im = new Image();
    im.src = dataUrl(`${id}/overview.webp`);
    await im.decode();
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d', { willReadFrequently: true })!;
    g.imageSmoothingQuality = 'high';
    g.drawImage(im, 0, 0, 64, 64);
    const d = g.getImageData(0, 0, 64, 64).data;
    for (let j = 0; j < 64; j++) for (let i = 0; i < 64; i++) for (let k = 0; k < 3; k++) out[((63 - j) * 64 + i) * 3 + k] = Math.pow(d[(j * 64 + i) * 4 + k] / 255, 2.2);
  } catch { /* the plain colour stays */ }
  return out;
}
