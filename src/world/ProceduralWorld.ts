import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { T } from '@/core/i18n';
import { Geo } from '@/engine/Geo';
import { atmo } from '@/weather/atmosphere';
import { clamp, hash2, lerp, smoothstep } from '@/core/math';
import type { WorldId } from '@/core/types';
import { GeoFrame } from '@/nav/geo';
import { Airport, type AirportDef } from './Airport';
import { BuildingField, type BuildingRec, type BuildingSource } from './Buildings';
import { GlowBatch } from './GlowPoints';
import { airfieldDistance, airfieldMask, clearApproaches, flattenAirfield } from './grading';
import { makeAirport, type Recipe } from './recipes';
import { RoadField } from './RoadField';
import { RoadNetwork, type RoadSpec } from './RoadNetwork';
import { Scatter } from './Scatter';
import { createSignTexture } from './signs';
import { gridHeight, TerrainMesh, type HeightGrid } from './Terrain';
import { createWater } from './Water';
import type { MapImage, Solid, World, WorldContext } from './World';

const tick = () => new Promise<void>((r) => setTimeout(r, 0));
const N = 1025, TILE = 1024, NT = 34;

/** Environment generated from a recipe: relief, roads, airport, buildings and vegetation, all sharing the same rules. */
export class ProceduralWorld implements World {
  readonly id: WorldId;
  readonly label: string;
  readonly extent: number;
  readonly half: number;
  /** Invented regions sit at latitude and longitude zero, far from any real place of the game. */
  readonly frame = new GeoFrame(0, 0, 0);
  readonly solids: Solid[] = [];
  readonly airports: Airport[] = [];
  readonly landmarks: World['landmarks'];
  readonly signals: World['signals'];
  readonly attribution = T('Procedurally generated fictional environment');
  readonly roadField: RoadField;
  readonly buildings: BuildingField;
  readonly density: number;
  readonly map: MapImage;
  onDeck: World['onDeck'] = null;
  private terrain!: TerrainMesh;
  private scatter: Scatter;
  private extra: Mesh[] = [];
  private base: DynamicTexture;
  private lots: Map<number, BuildingRec[]>;

  static async load(R: Recipe, ctx: WorldContext): Promise<ProceduralWorld> {
    const half = ((N - 1) * R.cell) / 2, data = new Float32Array(N * N), grid: HeightGrid = { x0: -half, z0: -half, cell: R.cell, w: N, h: N, data };
    ctx.progress(0.05, T('Raising the land'));
    let t = performance.now();
    for (let j = 0; j < N; j++) {
      const z = -half + j * R.cell;
      for (let i = 0; i < N; i++) {
        const x = -half + i * R.cell, e = smoothstep(0.87, 0.985, Math.max(Math.abs(x), Math.abs(z)) / half);
        data[j * N + i] = lerp(R.height(x, z), R.edge, e);
      }
      if (performance.now() - t > 40) { ctx.progress(0.05 + (0.3 * j) / N, T('Raising the land')); await tick(); t = performance.now(); }
    }
    const specs = R.roads();
    gradeRoads(grid, specs);
    const defs = R.airports.map((a) => makeAirport(a, Math.max(5, Math.round(gridHeight(grid, a.x, a.z)))));
    for (const d of defs) { clearApproaches(grid, d); flattenAirfield(grid, d); }
    ctx.progress(0.38, T('Painting the ground'));
    await tick();
    const base = await paint(R, grid, ctx);
    ctx.progress(0.5, T('Building roads and towns'));
    await tick();
    const w = new ProceduralWorld(R, ctx, grid, defs, new RoadNetwork(specs), base), mat = ctx.mats.terrain('terrainN', base, 'natural'), k = R.cell / 64;
    w.terrain = await TerrainMesh.create(ctx.scene, grid, 64, () => mat, () => ({ x0: grid.x0, z0: grid.z0, size: half * 2 }), [5200 * k * 1.3, 12500 * k * 1.3]);
    return w;
  }

  private constructor(private R: Recipe, ctx: WorldContext, readonly grid: HeightGrid, defs: AirportDef[], readonly roads: RoadNetwork, base: DynamicTexture) {
    const { scene, mats, q } = ctx, half = -grid.x0;
    this.id = R.id;
    this.label = R.label;
    this.half = half;
    this.extent = half * 0.92;
    this.signals = R.signals;
    this.density = R.density;
    this.landmarks = R.places.map((p, i) => ({ id: 'p' + i, name: p.n, x: p.x, z: p.z }));
    this.base = base;
    this.map = { src: base.getContext().canvas as HTMLCanvasElement, x0: grid.x0, z0: grid.z0, size: half * 2 };
    this.extra.push(createWater(scene, mats, R.edge < 0 ? 90000 : half, R.water.color, R.water.wave, R.water.flow));
    if (R.edge > 0) {
      const far = new Geo(), W = 120000, y = R.edge - 1;
      for (const [x, z, w, d] of [[-(half + W) / 2 - half / 2, 0, W, half * 2 + W * 2], [(half + W) / 2 + half / 2, 0, W, half * 2 + W * 2], [0, -(half + W) / 2 - half / 2, half * 2, W], [0, (half + W) / 2 + half / 2, half * 2, W]]) far.quad([x - w / 2, y, z - d / 2], [x + w / 2, y, z - d / 2], [x + w / 2, y, z + d / 2], [x - w / 2, y, z + d / 2], [0, 1, 0]);
      this.extra.push(far.mesh('farLand', scene, mats.pbr('farLand', R.farColor, 0.95)));
    }
    const height = (x: number, z: number) => this.height(x, z), paved = defs.map((d) => airfieldMask(d, 8)), onField = (x: number, z: number) => paved.some((p) => p(x, z));
    this.roadField = new RoadField(scene, mats, roads, height, q.roadDistance);
    this.roadField.skip = (_r, x, z) => onField(x, z);
    this.scatter = new Scatter(scene, mats, q.treeDistance, roads, height);
    this.scatter.density = (x, z) => { const y = this.height(x, z); return y < 1 || this.airports.some((a) => a.contains(x, z) && clearZone(a, x, z)) ? 0 : R.trees(x, z, y); };
    this.scatter.avoid = onField;
    this.roadField.onChunk = (key, c) => { this.scatter.roadChunk(key, c); this.onDeck?.(key, c?.deck ?? null); };
    this.lots = this.placeLots(R, defs, onField);
    const signs = createSignTexture(scene), signMat = mats.pbr('signs', '#ffffff', 0.7, 0, (m) => { m.albedoTexture = signs; m.emissiveTexture = signs; m.emissiveColor.set(1, 1, 1); scene.onBeforeRenderObservable.add(() => { m.emissiveIntensity = atmo.night * 0.55; }); });
    const x0 = -(NT / 2) * TILE, src: BuildingSource = { x0, z0: x0, size: TILE, nx: NT, nz: NT, has: (i, j) => this.lots.has(j * NT + i), load: async (i, j) => this.lots.get(j * NT + i) ?? [] };
    this.buildings = new BuildingField(scene, mats, src, height, roads, () => signMat, q.nearBuildings, q.farBuildings);
    this.buildings.onCell = (key, meshes, _x, _z, list) => {
      const t = Math.floor(key / 64), c = key % 64, ti = t % NT, tj = Math.floor(t / NT);
      this.scatter.cell(-(NT / 2) * 4 + ti * 4 + (c % 4), -(NT / 2) * 4 + tj * 4 + Math.floor(c / 4), meshes ? list : null);
    };
    for (const d of defs) { const a = new Airport(scene, mats, d); this.airports.push(a); this.solids.push(...a.solids); }
    if (atmo.night > 0.4) this.streetGlow(ctx);
  }

  /** Plots along both sides of every street, kept clear of other streets, water and each other. */
  private placeLots(R: Recipe, defs: AirportDef[], onField: (x: number, z: number) => boolean) {
    const out = new Map<number, BuildingRec[]>(), hash = new Map<number, BuildingRec[]>(), C = 40, o = { x: 0, z: 0, heading: 0, e: 0 };
    const key = (x: number, z: number) => Math.floor(x / C + 5000) * 10000 + Math.floor(z / C + 5000);
    for (const r of this.roads.roads) for (const side of [1, -1]) {
      for (let s = 14; s < r.length - 10;) {
        const a = hash2(r.id * 31 + side, Math.round(s), 1), b = hash2(r.id * 17 + side, Math.round(s), 2);
        this.roads.sample(r, s, o);
        const probe = r.width / 2 + 9, l = R.lot(r, o.x + Math.cos(o.heading) * side * probe, o.z - Math.sin(o.heading) * side * probe, a, b);
        if (!l) { s += 24; continue; }
        s += l.w / 2;
        this.roads.sample(r, s, o);
        const off = r.width / 2 + l.set + l.d / 2, x = o.x + Math.cos(o.heading) * side * off, z = o.z - Math.sin(o.heading) * side * off, rad = Math.hypot(l.w, l.d) / 2;
        s += l.w / 2 + l.gap;
        const y = this.height(x, z);
        if (y < 2 || onField(x, z) || defs.some((d) => airfieldDistance(d, x, z, 95) < 90)) continue;
        // Reject plots that touch another street or a neighbour
        const near = this.roads.nearest(x, z, rad + 12, (q) => q !== r);
        if (near && near.dist < near.road.width / 2 + Math.min(l.w, l.d) / 2 + 2.5) continue;
        let clash = false;
        for (let i = -1; i <= 1 && !clash; i++) for (let j = -1; j <= 1 && !clash; j++) for (const p of hash.get(key(x + i * C, z + j * C)) ?? []) if (Math.hypot(p.x - x, p.z - z) < (Math.min(p.w, p.d) + Math.min(l.w, l.d)) * 0.5 + 1.5) { clash = true; break; }
        if (clash) continue;
        const rec: BuildingRec = { x, z, w: l.w, d: l.d, ang: Math.PI / 2 - o.heading, lv: l.lv, type: l.type, seed: hash2(Math.round(x * 3), Math.round(z * 3), 5), fictional: true, poly: null };
        const ti = Math.floor(x / TILE) + NT / 2, tj = Math.floor(z / TILE) + NT / 2, t = tj * NT + ti;
        if (ti < 0 || tj < 0 || ti >= NT || tj >= NT) continue;
        let L = out.get(t);
        if (!L) out.set(t, (L = []));
        L.push(rec);
        const hk = key(x, z);
        let H = hash.get(hk);
        if (!H) hash.set(hk, (H = []));
        H.push(rec);
      }
    }
    // Largest first: distant levels of detail keep the head of the list
    for (const L of out.values()) L.sort((a, b) => b.w * b.d * b.lv - a.w * a.d * a.lv);
    return out;
  }

  private streetGlow({ scene }: WorldContext) {
    const g = new GlowBatch(), o = { x: 0, z: 0, heading: 0, e: 0 };
    for (const r of this.roads.roads) for (let s = 8; s < r.length; s += r.cls <= 2 ? 45 : 80) { this.roads.sample(r, s, o); const w = (r.width / 2) * (Math.round(s) % 2 ? 1 : -1); g.add(o.x + Math.cos(o.heading) * w, this.height(o.x, o.z) + 8.2, o.z - Math.sin(o.heading) * w, 0.6, 0.42, 0.2, 0.5); }
    const m = g.build('cityLights', scene);
    if (m) { m.alwaysSelectAsActiveMesh = true; this.extra.push(m); }
  }

  height(x: number, z: number) {
    return gridHeight(this.grid, x, z);
  }
  isWater(x: number, z: number) {
    return this.height(x, z) < 0;
  }
  district(x: number, z: number) {
    return this.R.district(x, z);
  }
  /** Too high for street detail, which is then not streamed at all. */
  private high = false;
  update(x: number, z: number, y: number, budget: number) {
    const agl = y - this.height(x, z);
    this.high = agl >= 900;
    if (!this.high) this.roadField.update(x, z, budget * 0.5);
    this.buildings.update(x, z, budget);
    if (agl < 1500) for (let k = 0; k < 2; k++) this.scatter.fillEmpty(x, z, (ci, cj) => !this.lots.has((Math.floor(cj / 4) + NT / 2) * NT + Math.floor(ci / 4) + NT / 2) && Math.abs(ci) < 62 && Math.abs(cj) < 62);
    this.scatter.work(x, z, agl, budget * 0.6);
    this.scatter.update(x, z, agl);
  }
  settled() {
    return (this.high || this.roadField.ready) && this.buildings.loadedOnce;
  }
  dispose() {
    this.terrain.dispose();
    this.roadField.dispose();
    this.buildings.dispose();
    this.scatter.dispose();
    for (const a of this.airports) a.dispose();
    for (const m of this.extra) m.dispose();
    this.base.dispose();
  }
}

/** Obstacle-free strip along the runway and its approaches. */
export const clearZone = (a: Airport, x: number, z: number) => {
  const r = a.ends[0], dx = x - r.x, dz = z - r.z, s = Math.sin(r.heading), c = Math.cos(r.heading), v = dx * s + dz * c, u = Math.abs(dx * c - dz * s);
  return v > -900 && v < r.length + 900 && u < 330;
};

/** Cuts a smooth road bed: the profile is averaged along the road, then nearby terrain is pulled to it. */
function gradeRoads(g: HeightGrid, specs: RoadSpec[]) {
  const D = new Float32Array(g.w * g.h).fill(1e9), T = new Float32Array(g.w * g.h), touched: number[] = [];
  for (const r of specs) {
    const P: [number, number][] = [];
    for (let k = 0; k + 2 < r.p.length; k += 2) { const L = Math.hypot(r.p[k + 2] - r.p[k], r.p[k + 3] - r.p[k + 1]), n = Math.max(1, Math.round(L / 18)); for (let q = 0; q < n; q++) P.push([r.p[k] + ((r.p[k + 2] - r.p[k]) * q) / n, r.p[k + 1] + ((r.p[k + 3] - r.p[k + 1]) * q) / n]); }
    P.push([r.p[r.p.length - 2], r.p[r.p.length - 1]]);
    let y = P.map(([x, z]) => Math.max(2.2, gridHeight(g, x, z)));
    for (let it = 0; it < 6; it++) y = y.map((v, i) => (y[Math.max(0, i - 2)] + y[Math.max(0, i - 1)] + v + y[Math.min(y.length - 1, i + 1)] + y[Math.min(y.length - 1, i + 2)]) / 5);
    const R1 = r.width / 2 + 95;
    P.forEach(([x, z], i) => {
      const i0 = Math.max(0, Math.floor((x - R1 - g.x0) / g.cell)), i1 = Math.min(g.w - 1, Math.ceil((x + R1 - g.x0) / g.cell)), j0 = Math.max(0, Math.floor((z - R1 - g.z0) / g.cell)), j1 = Math.min(g.h - 1, Math.ceil((z + R1 - g.z0) / g.cell));
      for (let b = j0; b <= j1; b++) for (let a = i0; a <= i1; a++) { const d = Math.hypot(g.x0 + a * g.cell - x, g.z0 + b * g.cell - z) - r.width / 2, k = b * g.w + a; if (d < D[k] && d < 95) { if (D[k] === 1e9) touched.push(k); D[k] = d; T[k] = y[i]; } }
    });
  }
  for (const k of touched) g.data[k] = lerp(T[k], g.data[k], smoothstep(38, 92, D[k]));
}

/** Colour of the ground seen from the air, shaded slightly by slope. */
async function paint(R: Recipe, g: HeightGrid, ctx: WorldContext): Promise<DynamicTexture> {
  const S = ctx.q.level === 'low' ? 512 : 1024, size = (g.w - 1) * g.cell, px = size / S, t = new DynamicTexture('ground', { width: S, height: S }, ctx.scene, true, Texture.TRILINEAR_SAMPLINGMODE), c = t.getContext() as unknown as CanvasRenderingContext2D, im = c.createImageData(S, S);
  let t0 = performance.now();
  for (let j = 0; j < S; j++) {
    const z = g.z0 + size - (j + 0.5) * px;
    for (let i = 0; i < S; i++) {
      const x = g.x0 + (i + 0.5) * px, h = gridHeight(g, x, z), dx = (gridHeight(g, x + px, z) - h) / px, dz = (gridHeight(g, x, z + px) - h) / px, q = R.tint(x, z, h, Math.hypot(dx, dz)), k = (j * S + i) * 4, n = 0.93 + hash2(i, j, 9) * 0.14;
      im.data[k] = clamp(q[0] * n, 0, 255); im.data[k + 1] = clamp(q[1] * n, 0, 255); im.data[k + 2] = clamp(q[2] * n, 0, 255); im.data[k + 3] = 255;
    }
    if (performance.now() - t0 > 40) { ctx.progress(0.38 + (0.1 * j) / S, T('Painting the ground')); await tick(); t0 = performance.now(); }
  }
  c.putImageData(im, 0, 0);
  t.update(true);
  t.wrapU = t.wrapV = 0;
  t.anisotropicFilteringLevel = ctx.q.anisotropy;
  return t;
}
