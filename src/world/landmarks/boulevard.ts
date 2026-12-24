import { Kit, type V3 } from '@/engine/Geo';
import type { Road, RoadNetwork } from '../RoadNetwork';
import { lamp } from './kinshasa';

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
