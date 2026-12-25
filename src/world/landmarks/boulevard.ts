import { Kit, type V3 } from '@/engine/Geo';
import type { Road, RoadNetwork } from '../RoadNetwork';
import { lamp } from './kinshasa';
import { billboard } from './places';

/**
 * Boulevard du 30 Juin, after the photos used by the KINSHASA 3D add-on: a narrow central median with kerbs painted
 * red and white, double street lamps on it every 40 m and palm trees along the pavements. The roads themselves are
 * the game's; only these additions are built here, in world coordinates.
 */
export interface Boulevard {
  kit: Kit;
  lamps: V3[];
  /** x, z, scale */
  palms: [number, number, number][];
}

export function boulevard(roads: RoadNetwork, height: (x: number, z: number) => number, name = '30 Juin'): Boulevard {
  const kit = new Kit(), lamps: V3[] = [], palms: [number, number, number][] = [], o = { x: 0, z: 0, heading: 0, e: 0 };
  const mine = (r: Road) => !!r.name && r.name.includes(name);
  // A crossing street within this distance opens the median and keeps lamps and palms away
  const crossing = (x: number, z: number, d: number) => !!roads.nearest(x, z, d, (r) => !mine(r) && r.cls <= 6 && !r.tunnel);
  const top = kit.to('betonClair'), sides = [kit.to('rouge'), kit.to('blanc')];
  let seed = 30;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  for (const r of roads.roads) {
    if (!mine(r) || r.tunnel || r.bridge) continue;
    const w = r.width / 2;
    for (let s = 12; s < r.length - 12; s += 26) {
      roads.sample(r, s, o);
      const x = o.x + Math.cos(o.heading) * (w + 2.4), z = o.z - Math.sin(o.heading) * (w + 2.4);
      if (!crossing(x, z, 16) && !roads.nearest(x, z, w + 1, (q) => q !== r)) palms.push([x, z, 0.85 + rnd() * 0.25]);
    }
    // The median is laid once, along the carriageways heading east
    if (!r.oneway || r.p[r.p.length - 2] < r.p[0]) continue;
    const off = w + 0.35, step = 2;
    let prev: { l: V3; m: V3; rr: V3; open: boolean } | null = null, k = 0;
    for (let s = 0; s <= r.length + 1e-3; s += step) {
      roads.sample(r, Math.min(s, r.length), o);
      const c = Math.cos(o.heading), n = Math.sin(o.heading), mx = o.x - c * off, mz = o.z + n * off, y = height(mx, mz) + o.e;
      const cur = { l: [mx - c * 0.35, y, mz + n * 0.35] as V3, m: [mx, y, mz] as V3, rr: [mx + c * 0.35, y, mz - n * 0.35] as V3, open: crossing(mx, mz, 9) };
      if (prev && !prev.open && !cur.open) {
        const up = (p: V3, d: number): V3 => [p[0], p[1] + d, p[2]], g = sides[k++ % 2];
        g.quad(up(prev.l, -0.05), up(cur.l, -0.05), up(cur.l, 0.28), up(prev.l, 0.28), [-c, 0, n]);
        g.quad(up(prev.rr, -0.05), up(cur.rr, -0.05), up(cur.rr, 0.28), up(prev.rr, 0.28), [c, 0, -n]);
        top.quad(up(prev.l, 0.28), up(cur.l, 0.28), up(cur.rr, 0.28), up(prev.rr, 0.28), [0, 1, 0]);
      }
      prev = cur;
    }
    for (let s = 20; s < r.length - 10; s += 40) {
      roads.sample(r, s, o);
      const c = Math.cos(o.heading), n = Math.sin(o.heading), mx = o.x - c * off, mz = o.z + n * off;
      if (crossing(mx, mz, 14)) continue;
      const y = height(mx, mz) + o.e + 0.28, h = o.heading + Math.PI / 2;
      lamps.push(lamp(kit, mx, mz, h, y, 10), lamp(kit, mx, mz, h + Math.PI, y, 10));
    }
  }
  return { kit, lamps, palms };
}

/**
 * Boulevard Lumumba, after aerial photos: a tall red and white concrete barrier between the two carriageways, solar
 * street lamps on it and large billboards on both sides. Cut into squares so that far stretches are not drawn.
 */
export function lumumba(roads: RoadNetwork, height: (x: number, z: number) => number): { x: number; z: number; kit: Kit; lamps: V3[] }[] {
  const cells = new Map<string, { x: number; z: number; kit: Kit; lamps: V3[] }>(), o = { x: 0, z: 0, heading: 0, e: 0 };
  const mine = (r: Road) => !!r.name && r.name.includes('Lumumba') && r.cls <= 1, S = 1024;
  const cell = (x: number, z: number) => { const i = Math.floor(x / S), j = Math.floor(z / S), k = i + ',' + j; let c = cells.get(k); if (!c) cells.set(k, (c = { x: (i + 0.5) * S, z: (j + 0.5) * S, kit: new Kit(), lamps: [] })); return c; };
  const crossing = (x: number, z: number, d: number) => !!roads.nearest(x, z, d, (r) => !mine(r) && r.cls <= 6 && !r.tunnel);
  let ad = 0;
  for (const r of roads.roads) {
    if (!mine(r) || r.tunnel || r.bridge || !r.oneway) continue;
    const w = r.width / 2;
    for (let s = 60; s < r.length - 30; s += 210) {
      roads.sample(r, s, o);
      const c = Math.cos(o.heading), n = Math.sin(o.heading), x = o.x + c * (w + 9), z = o.z - n * (w + 9);
      if (o.e > 0.1 || roads.nearest(x, z, 9, () => true) || crossing(x, z, 14)) continue;
      const q = cell(x, z);
      billboard(q.kit, x - q.x, z - q.z, o.heading + Math.PI, ad++ * 3 + 1, height(x, z));
    }
    // Laid once, along the carriageways heading east, half way to the other one
    if (r.p[r.p.length - 2] < r.p[0]) continue;
    let prev: { x: number; z: number; y: number; open: boolean } | null = null, k = 0;
    for (let s = 0; s <= r.length + 1e-3; s += 2.5) {
      roads.sample(r, Math.min(s, r.length), o);
      const c = Math.cos(o.heading), n = Math.sin(o.heading), side = roads.nearest(o.x - c * (w + 8), o.z + n * (w + 8), 12, (q) => q !== r && mine(q));
      const gap = side ? Math.max(0.5, Math.min(6, (Math.hypot(side.x - o.x, side.z - o.z) - w - side.road.width / 2) / 2)) : 0.5, x = o.x - c * (w + gap), z = o.z + n * (w + gap), cur = { x, z, y: height(x, z) + o.e, open: o.e > 0.1 || crossing(x, z, 7) };
      if (prev && !prev.open && !cur.open) {
        const q = cell(x, z), g = q.kit.to(k++ % 2 ? 'rouge' : 'blanc'), A = (p: typeof cur, d: number, y: number): V3 => [p.x - q.x + c * d, p.y + y, p.z - q.z - n * d];
        // Jersey profile: broad foot, steep face, narrow top
        for (const d of [1, -1]) { g.quad(A(prev, 0.32 * d, -0.1), A(cur, 0.32 * d, -0.1), A(cur, 0.2 * d, 0.32), A(prev, 0.2 * d, 0.32), [c * d, 0.3, -n * d]); g.quad(A(prev, 0.2 * d, 0.32), A(cur, 0.2 * d, 0.32), A(cur, 0.1 * d, 0.95), A(prev, 0.1 * d, 0.95), [c * d, 0.1, -n * d]); }
        g.quad(A(prev, -0.1, 0.95), A(cur, -0.1, 0.95), A(cur, 0.1, 0.95), A(prev, 0.1, 0.95), [0, 1, 0]);
        if (Math.floor(s / 40) !== Math.floor((s - 2.5) / 40)) {
          const h = o.heading + Math.PI / 2, a = lamp(q.kit, x - q.x, z - q.z, h, cur.y + 0.9, 9), b = lamp(q.kit, x - q.x, z - q.z, h + Math.PI, cur.y + 0.9, 9);
          q.kit.to('solaire').box(x - q.x, cur.y + 10.1, z - q.z, 1.1, 0.08, 0.8, h);
          for (const l of [a, b]) q.lamps.push([l[0] + q.x, l[1], l[2] + q.z]);
        }
      }
      prev = cur;
    }
  }
  return [...cells.values()];
}
