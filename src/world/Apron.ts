import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import { Crowd, trafficMaterial } from '@/engine/Baked';
import { hex, type Materials } from '@/engine/Materials';
import { hash1, noise2 } from '@/core/math';
import { airportBy, runwayProblem } from '@/nav/airports';
import { buildActor, type ActorKind } from '@/traffic/actors';
import { AirlinerModel } from '@/vehicles/models/airliner';
import { SHAPES } from '@/vehicles/models/shapes';
import { liveriesFor, vehicleById } from '@/vehicles/catalog';
import { atmo } from '@/weather/atmosphere';
import type { Airport } from './Airport';
import { inPoly } from './Airport';
import { BELT, buildRamp, STAIRS, type RampKind } from './ramp';
import type { Solid, World } from './World';

/** Aircraft and paint seen on the big aprons, then on the small ones. The names of airlines have one letter changed. */
const BIG: [string, string][] = [['narrow', 'nzadi'], ['n800', 'lola'], ['atr', 'nzadi'], ['wide', 'hexagone'], ['narrow', 'lola'], ['d9', 'abyssinia'], ['cargo', 'fret'], ['regional', 'savanna']];
const SMALL: [string, string][] = [['atr', 'rdc'], ['utility', 'house'], ['twin', 'prive'], ['trainer', 'ecole'], ['utility', 'rdc'], ['bizjet', 'prive']];
/** Home carriers come first at their own airport. */
const HOME: Record<string, [string, string][]> = {
  FZAA: [['narrow', 'nzadi'], ['atr', 'flykaa'], ['n800', 'azky'], ['wide', 'turkich'], ['narrow', 'flykaa'], ['n800', 'lola']],
  LFPG: [['narrow', 'hexagone'], ['x900', 'hexagone'], ['t300', 'hexagone'], ['wide', 'nzadi']], LFPO: [['narrow', 'hexagone'], ['n800', 'hexagone']],
  HAAB: [['d9', 'abyssinia'], ['x900', 'abyssinia'], ['n800', 'abyssinia'], ['atr', 'abyssinia']], HRYR: [['n800', 'collines'], ['wide', 'collines'], ['regional', 'collines']],
  HKJK: [['d9', 'savanna'], ['n800', 'savanna'], ['regional', 'savanna']],
};

type Kind = ActorKind | RampKind;
const baked = (k: Kind) => (k === 'stairs' || k === 'fuel' || k === 'tug' || k === 'belt' ? buildRamp(k) : buildActor(k));

/** Parked aircraft and service vehicles that bring an airport apron to life. */
export class Apron {
  readonly solids: Solid[] = [];
  /** Stands taken by parked aircraft. */
  readonly taken = new Set<number>();
  private models = new Map<string, AirlinerModel>();
  private copies: TransformNode[] = [];
  private crowds = new Map<Kind, Crowd>();
  /** Cars left in front of the terminal; laid out once the buildings around are known. */
  private lot: Crowd[] = [];
  private lotIn = 0.5;
  private cars: { kind: Kind; sy?: number; x: number; z: number; h: number; c: [number, number, number]; path: { x: number; z: number }[] | null; s: number; v: number }[] = [];

  constructor(private scene: Scene, private mats: Materials, private ap: Airport, private max: number, keep: number | null, way: { x: number; z: number }[] = [], half = 0, private w: World | null = null) {
    const st = ap.stands, y = ap.def.y, info = airportBy(ap.def.icao), big = ap.def.runways[0].width > 32;
    const list = (big ? [...(HOME[ap.def.icao] ?? []), ...BIG] : SMALL).filter(([id, l]) => (!info || !runwayProblem(vehicleById(id).spec, info)) && liveriesFor(vehicleById(id)).some((q) => q.id === l));
    let n = 0;
    // The stands closest to the one in use fill first: they are the ones the player sees
    const at = keep !== null ? st[keep] : { x: ap.cx, z: ap.cz }, order = st.map((_, i) => i).sort((a, b) => Math.hypot(st[a].x - at.x, st[a].z - at.z) - Math.hypot(st[b].x - at.x, st[b].z - at.z));
    if (list.length) for (const i of order) {
      const s = st[i];
      if (i === keep || n >= max || hash1(i * 7 + 3) < 0.18) continue;
      const [id, liv] = list[n % list.length], def = vehicleById(id), sp = def.spec;
      // Neighbouring wings must not touch
      if ([...this.taken].some((k) => Math.hypot(st[k].x - s.x, st[k].z - s.z) < 20 + sp.span * 0.85) || (keep !== null && Math.hypot(st[keep].x - s.x, st[keep].z - s.z) < 34 + sp.span * 0.8)) continue;
      const key = id + liv, had = this.models.get(key), X = s.x - Math.sin(s.heading) * (sp.nose + 4), Z = s.z - Math.cos(s.heading) * (sp.nose + 4);
      // Nobody parks across the player's taxi route
      if (way.some((b, k) => { const a = way[k - 1]; if (!a) return false; const ux = b.x - a.x, uz = b.z - a.z, q = Math.max(0, Math.min(1, ((X - a.x) * ux + (Z - a.z) * uz) / (ux * ux + uz * uz || 1))); return Math.hypot(a.x + ux * q - X, a.z + uz * q - Z) < half + sp.length * 0.5 + 3; })) continue;
      let root: TransformNode;
      if (had) { root = had.twin('park' + i); this.copies.push(root); }
      else { const m = new AirlinerModel(scene, mats, def, 'parked', liv); this.models.set(key, m); root = m.root; }
      n++;
      this.taken.add(i);
      root.position.set(X, y + sp.gearHeight, Z);
      root.rotation.y = s.heading;
      this.solids.push({ x: X, y, z: Z, w: sp.length * 0.09, d: sp.length * 0.94, h: sp.length * 0.17, ang: -s.heading }, { x: X, y: y + sp.gearHeight * 0.7, z: Z, w: sp.span * 0.8, d: 5, h: 1.2, ang: -s.heading });
      const side = (o: number, f: number, h: number, kind: Kind, c: string, sy = 1) => this.park(kind, X + Math.cos(s.heading) * o + Math.sin(s.heading) * f, Z - Math.sin(s.heading) * o + Math.cos(s.heading) * f, s.heading + h, c, sy);
      if (sp.length < 18) { if (hash1(i * 3 + 1) > 0.5) side(sp.span * 0.35, -sp.length * 0.4, 0.3, 'suv', '#e8e6df'); continue; }
      // Stairs at the front left door, belt and baggage train at the forward hold, fuel under the right wing
      const S = SHAPES[id] ?? SHAPES.narrow, zN = sp.length * S.front, r = S.r;
      if (sp.length > 30 && S.windows !== 'none') side(-(r + STAIRS.reach + 0.05), zN - r * 3 - 0.2, Math.PI / 2, 'stairs', '#1f5fa8', (sp.gearHeight - r * 0.3) / STAIRS.top);
      if (sp.length > 24) { side(r * 0.8 + BELT.reach, zN * 0.52, -Math.PI / 2, 'belt', '#e9b91c'); side(r + BELT.reach * 2 + 2.6, zN * 0.52 + 3, 0.12, 'tug', '#e9b91c'); }
      if (hash1(i * 3 + 1) > 0.35) side(sp.span * 0.34, -sp.length * 0.17, 0.05, 'fuel', '#e8e9e6');
      if (hash1(i * 5 + 2) > 0.5) side(-(r + 10), zN * 0.3, 0.4, 'minibus', '#f2b81f');
    }
    // Two vehicles that loop between the stands
    if (st.length > 2) {
      const a = st[0], b = st[st.length - 1], f = (s: typeof a, k: number) => ({ x: s.x + Math.sin(s.heading) * k, z: s.z + Math.cos(s.heading) * k });
      const loop = [f(a, 14), f(b, 14), f(b, 20), f(a, 20)];
      if (Math.hypot(a.x - b.x, a.z - b.z) < 900) for (const [k, kind, c] of [[0, 'minibus', '#1f6fb5'], [1, 'suv', '#e8c21a']] as const) this.cars.push({ kind, x: loop[k * 2].x, z: loop[k * 2].z, h: 0, c: rgb(c), path: loop, s: k * 2, v: 6 });
    }
    const mat = trafficMaterial(mats);
    for (const kind of new Set(this.cars.map((c) => c.kind))) this.crowds.set(kind, new Crowd(baked(kind).mesh('apron_' + kind, scene, mat), this.cars.filter((c) => c.kind === kind).length));
    this.draw(0);
  }
  private park(kind: Kind, x: number, z: number, h: number, c: string, sy = 1) {
    this.cars.push({ kind, sy, x, z, h, c: rgb(c), path: null, s: 0, v: 0 });
  }

  private draw(dt: number) {
    const y = this.ap.def.y + 0.04;
    for (const c of this.crowds.values()) c.begin();
    for (const q of this.cars) {
      if (q.path) {
        const t = q.path[(q.s + 1) % 4], d = Math.hypot(t.x - q.x, t.z - q.z);
        if (d < 1) q.s = (q.s + 1) % 4;
        else { const h = Math.atan2(t.x - q.x, t.z - q.z); q.h += Math.atan2(Math.sin(h - q.h), Math.cos(h - q.h)) * Math.min(1, dt * 2.4); q.x += ((t.x - q.x) / d) * q.v * dt; q.z += ((t.z - q.z) / d) * q.v * dt; }
      }
      const C = this.crowds.get(q.kind)!, i = C.add(q.x, y, q.z, q.h, 0, 0, 1, q.sy ?? 1);
      if (i < 0) continue;
      C.a.set([q.c[0], q.c[1], q.c[2], 0], i * 4);
      C.b.set([q.kind === 'fuel' ? 0.75 : 0.12, q.kind === 'fuel' ? 0.16 : 0.13, q.kind === 'fuel' ? 0.05 : 0.15, q.path ? performance.now() * 0.012 : 0], i * 4);
      C.c.set([0, 0, 0, atmo.night > 0.4 && q.path ? 1 : 0], i * 4);
    }
    for (const c of this.crowds.values()) c.end();
  }
  update(dt: number) {
    this.draw(dt);
    if (this.lotIn > 0 && this.w && (this.lotIn -= dt) <= 0 && !this.fillLot(this.w)) this.lotIn = 1.5;
  }

  /** Cars parked along the lanes of the car park. Returns false while the houses around are not loaded yet. */
  private fillLot(w: World): boolean {
    const D = this.ap.def, roads = w.roads, B = w.buildings, room = this.max > 4 ? 120 : this.max > 2 ? 45 : 0;
    if (!roads || !B || !D.terminals.length || !room) return true;
    let A = 0, cx = 0, cz = 0, seen = 0;
    for (const p of D.terminals) { let a = 0, x = 0, z = 0; p.forEach((q, i) => { const o = p[(i + 1) % p.length]; a += q[0] * o[1] - o[0] * q[1]; x += q[0] / p.length; z += q[1] / p.length; }); if (Math.abs(a) > A) { A = Math.abs(a); cx = x; cz = z; } }
    B.forNear(cx, cz, 500, () => { seen++; });
    if (!seen || !w.settled()) return false;
    const list: { x: number; z: number; h: number }[] = [];
    roads.forSegments(cx, cz, 300, (r, k) => {
      if (r.cls !== 6 || r.tunnel || r.e || r.length < 24) return;
      const ax = r.p[k * 2], az = r.p[k * 2 + 1], bx = r.p[k * 2 + 2], bz = r.p[k * 2 + 3], L = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / L, uz = (bz - az) / L, off = r.width / 2 + 2.6;
      for (let v = 2; v < L - 2; v += 2.75) for (const s of [-1, 1]) {
        const x = ax + ux * v + uz * off * s, z = az + uz * v - ux * off * s;
        if (hash1(Math.round(x * 3) + Math.round(z * 7) * 31) > 0.2 + noise2(x * 0.03, z * 0.03, 9) * 0.8 || Math.hypot(x - cx, z - cz) > 300) continue;
        if (roads.nearest(x, z, 2.4) || this.ap.net.nearest(x, z, 45) || D.aprons.some((p) => inPoly(p, x, z)) || this.ap.solids.some((o) => Math.hypot(o.x - x, o.z - z) < 7 + Math.max(o.w, o.d) / 2) || list.some((q) => Math.hypot(q.x - x, q.z - z) < 2.5)) continue;
        let ok = true;
        B.forNear(x, z, 60, (b) => { const c = Math.cos(b.ang), n = Math.sin(b.ang), dx = x - b.x, dz = z - b.z; if (Math.abs(dx * c + dz * n) < b.w / 2 + 2.8 && Math.abs(dz * c - dx * n) < b.d / 2 + 2.8) ok = false; });
        if (ok) list.push({ x, z, h: Math.atan2(uz * s, -ux * s) + (hash1(list.length * 3 + 5) > 0.75 ? Math.PI : 0) });
      }
    });
    // The closest to the terminal fill first
    list.sort((a, b) => Math.hypot(a.x - cx, a.z - cz) - Math.hypot(b.x - cx, b.z - cz));
    const mat = trafficMaterial(this.mats), kinds = ['suv', 'sedan', 'suv', 'taxi', 'sedan', 'minibus'] as const, paint = ['#e9eaea', '#e9eaea', '#b9bdc0', '#24272a', '#6d7276', '#7a1f1c', '#1d3557', '#d8d2c0'];
    for (const kind of new Set(kinds)) {
      const own = list.slice(0, room).filter((_, i) => kinds[Math.floor(hash1(i * 7 + 1) * 6)] === kind);
      if (!own.length) continue;
      const C = new Crowd(buildActor(kind).mesh('lot_' + kind, this.scene, mat), own.length);
      C.begin();
      own.forEach((q, i) => {
        const n = C.add(q.x, w.height(q.x, q.z) + 0.03, q.z, q.h), c = rgb(kind === 'taxi' ? '#e8b91c' : paint[Math.floor(hash1(i * 11 + q.x) * paint.length)]);
        C.a.set([...c, 0], n * 4); C.b.set([0.05, 0.05, 0.06, 0], n * 4); C.c.set([0, 0, 0, 0], n * 4);
      });
      C.end();
      this.lot.push(C);
    }
    return true;
  }
  dispose() {
    for (const c of this.copies) c.dispose(false, false);
    for (const m of this.models.values()) m.dispose();
    for (const c of [...this.crowds.values(), ...this.lot]) c.mesh.dispose();
  }
}
const rgb = (h: string): [number, number, number] => { const c = hex(h); return [c.r, c.g, c.b]; };
