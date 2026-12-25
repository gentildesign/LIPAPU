import { Kit, type V3 } from '@/engine/Geo';
import type { Road, RoadNetwork } from '../RoadNetwork';
import { annulus, disc, kerb, lamp, P, TAU } from './kinshasa';
import { canopy, steppedObelisk } from './places';

/** Middle of a roundabout: painted kerb, lawn, flower beds and a monument on the larger ones. */
export interface Island {
  x: number;
  z: number;
  /** Radius of the island itself. */
  r: number;
  kit: Kit;
  lamps: V3[];
  /** Solid middle: radius and height. */
  solid: [number, number];
  /** Small trees, local. */
  trees: ['palm' | 'broad', number, number, number][];
}

/** Every closed ring of roundabout pieces, with its middle and its inner radius. */
export function rings(net: RoadNetwork): { x: number; z: number; r: number; name: string; cls: number }[] {
  const L = net.roads.filter((r) => r.roundabout), up = new Map<number, number>(), root = (a: number): number => { while (up.get(a) !== a) a = up.get(a)!; return a; };
  for (const r of L) for (const n of r.n) if (!up.has(n)) up.set(n, n);
  for (const r of L) for (const n of r.n) up.set(root(n), root(r.n[0]));
  const G = new Map<number, Road[]>();
  for (const r of L) { const k = root(r.n[0]); (G.get(k) ?? G.set(k, []).get(k)!).push(r); }
  return [...G.values()].map((g) => {
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9, w = 0;
    for (const r of g) { w = Math.max(w, r.width); for (let i = 0; i < r.p.length; i += 2) { x0 = Math.min(x0, r.p[i]); x1 = Math.max(x1, r.p[i]); z0 = Math.min(z0, r.p[i + 1]); z1 = Math.max(z1, r.p[i + 1]); } }
    return { x: (x0 + x1) / 2, z: (z0 + z1) / 2, r: Math.min(x1 - x0, z1 - z0) / 2 - w / 2 - 0.4, name: g.map((r) => r.name).find(Boolean) ?? '', cls: Math.min(...g.map((r) => r.cls)) };
  });
}

/** `taken` leaves out the roundabouts that already have a model of their own. */
export function islands(net: RoadNetwork, taken: (x: number, z: number, r: number) => boolean): Island[] {
  const out: Island[] = [];
  for (const q of rings(net)) {
    if (q.r < 3.2 || taken(q.x, q.z, q.r)) continue;
    const kit = new Kit(), R = q.r, n = Math.max(16, Math.round((R * TAU) / 1.6) & ~1), seed = Math.abs(Math.round(q.x * 7 + q.z * 13)), lamps: V3[] = [], trees: Island['trees'] = [];
    kerb(kit, R, 0.35, 0.3, n);
    if (/Ngaba/i.test(q.name)) {
      // A filling station stands in the middle of this one, as on the open map
      kit.to('dalleSale').poly(disc(R - 0.35, 0.26, 48), P(0, 1, 0), 0.4);
      canopy(kit, -6, 8, 22, 11, 0.1, 'rouge');
      canopy(kit, 6, -12, 18, 9, 0.1, 'rouge');
      const w = kit.to('blanc'); w.box(12, 0.26, 10, 9, 3.4, 6); kit.to('rouge').box(12, 3.66, 10, 9.6, 0.5, 6.6); kit.to('verre').box(12, 0.7, 6.95, 7, 2.2, 0.12);
      for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU + 0.4; lamps.push(lamp(kit, Math.cos(a) * (R - 1.4), Math.sin(a) * (R - 1.4), Math.atan2(-Math.cos(a), -Math.sin(a)), 0.26)); }
      out.push({ x: q.x, z: q.z, r: R, kit, lamps, solid: [0, 0], trees });
      continue;
    }
    // Paved ring, lawn, then a flower bed around the monument
    const pave = Math.min(1.6, R * 0.16), bed = Math.min(5.5, R * 0.36);
    annulus(kit.to('paveClair'), R - 0.35 - pave, R - 0.35, 0.28, n, 0.5);
    kit.to('pelouse').poly(disc(R - 0.35 - pave, 0.3, 48), P(0, 1, 0), 0.18);
    const col = ['parasolR', 'parasolJ', 'parasolRose', 'parasolO'];
    if (R > 6) for (let i = 0; i < Math.round(bed * 9); i++) { const a = (i / Math.round(bed * 9)) * TAU, r = bed + 0.5 + (i % 3) * 0.35; kit.to('pelouse').sphere(P(Math.cos(a) * r, 0.4, Math.sin(a) * r), 0.3, 6, 0.8); if (i % 2) kit.to(col[(seed + (i >> 2)) % 4]).sphere(P(Math.cos(a) * r, 0.66, Math.sin(a) * r), 0.13, 5, 0.8); }
    const pick = seed % 4, big = R > 12;
    let solid: [number, number] = [1.2, 6];
    if (R < 6) { kit.to('blanc').cyl(0, 0.3, 0, R * 0.22, 1.1, 14); kit.to('rouge').cyl(0, 1.4, 0, R * 0.22, 0.25, 14); solid = [R * 0.25, 1.6]; }
    else if (pick === 0) { steppedObelisk(kit, 0, 0, 0.3, big ? 13 : 8); solid = [2.2, big ? 13 : 8]; }
    else if (pick === 1) {
      // Bowl fountain
      const b = kit.to('betonClair'), w = kit.to('verre'), s = big ? 1.5 : 1;
      b.lathe([[4 * s, 0.3], [4 * s, 1], [3.7 * s, 1], [3.7 * s, 0.6], [0.5 * s, 0.6], [0.4 * s, 2.4], [1.9 * s, 3], [1.9 * s, 3.2], [0.35 * s, 3.1], [0.3 * s, 4.2], [0.9 * s, 4.5], [0.9 * s, 4.7], [0, 4.7]], 0, 0, 32);
      w.poly(disc(3.7 * s, 0.86, 32), P(0, 1, 0)); w.poly(disc(1.85 * s, 3.16, 24), P(0, 1, 0));
      solid = [4 * s, 3];
    } else if (pick === 2) {
      // Three flag poles on a stone base: blue flag, red band edged with yellow, yellow star left out at this size
      const b = kit.to('granit'), H = big ? 14 : 10;
      b.box(0, 0.3, 0, 7, 0.5, 3.2); b.box(0, 0.8, 0, 6, 0.4, 2.4);
      for (const x of [-2.2, 0, 2.2]) {
        const h = x ? H - 1.5 : H; kit.to('metal').cyl(x, 1.2, 0, 0.09, h, 8, 0.05);
        const y = h - 1.2, f = (g: string, a: number, c: number, dz: number) => { const m = kit.to(g); for (const d of [1, -1]) m.quad(P(x + 0.1, y + a, dz * d), P(x + 3.1, y + c, dz * d + 0.35), P(x + 3.1, y + c + 0.55, dz * d + 0.35), P(x + 0.1, y + a + 0.55, dz * d), P(0, 0, d)); };
        const bl = kit.to('toleBleue'); for (const d of [1, -1]) bl.quad(P(x + 0.1, y, 0.01 * d), P(x + 3.1, y - 0.1, 0.35 + 0.01 * d), P(x + 3.1, y + 1.9, 0.35 + 0.01 * d), P(x + 0.1, y + 2, 0.01 * d), P(0, 0, d));
        f('jauneOcre', 0.1, 1.05, 0.03); f('rouge', 0.22, 1.17, 0.045);
      }
      solid = [2, 6];
    } else {
      // Globe carried by four arms, on a plinth
      const b = kit.to('betonClair'), s = big ? 1.4 : 1, y = 4.4 * s;
      b.lathe([[2.6 * s, 0.3], [2.6 * s, 0.8], [2 * s, 0.8], [1.5 * s, 1.7], [0, 1.7]], 0, 0, 8);
      for (let i = 0; i < 4; i++) { const a = (i / 4) * TAU + 0.6; kit.to('bronze').tube([P(Math.cos(a) * 0.5, 1.6, Math.sin(a) * 0.5), P(Math.cos(a) * 1.9 * s, 2.8 * s, Math.sin(a) * 1.9 * s), P(Math.cos(a) * 1.55 * s, y, Math.sin(a) * 1.55 * s)], 0.12 * s, 6); }
      kit.to('toleBleue').sphere(P(0, y, 0), 1.4 * s, 20);
      for (const [a, e, r] of [[0.4, 0.2, 0.6], [1.6, -0.1, 0.75], [3, 0.5, 0.5], [4.4, 0.1, 0.8], [5.4, -0.5, 0.5]]) kit.to('toleVerte').sphere(P(Math.cos(a) * Math.cos(e) * 1 * s, y + Math.sin(e) * s, Math.sin(a) * Math.cos(e) * s), r * s * 0.72, 10);
      solid = [2.4 * s, y + 1.5 * s];
    }
    if (big) for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU + 0.5, r = R * 0.74; trees.push(['palm', Math.cos(a) * r, Math.sin(a) * r, 0.8 + (i % 3) * 0.1]); }
    if (R > 9) for (let i = 0, m = big ? 6 : 4; i < m; i++) { const a = (i / m) * TAU, r = R - 0.8 - pave / 2; lamps.push(lamp(kit, Math.cos(a) * r, Math.sin(a) * r, Math.atan2(Math.cos(a), Math.sin(a)), 0.28)); }
    out.push({ x: q.x, z: q.z, r: R, kit, lamps, solid, trees });
  }
  return out;
}
