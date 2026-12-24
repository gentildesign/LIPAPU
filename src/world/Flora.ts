import type { Scene } from '@babylonjs/core/scene';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { Geo, type V3, add, mul, norm } from '@/engine/Geo';
import type { Materials } from '@/engine/Materials';
import { Rng } from '@/core/math';

function leafTexture(scene: Scene, kind: 'broad' | 'frond' | 'grass'): DynamicTexture {
  const N = 256, t = new DynamicTexture('leaf_' + kind, { width: N, height: N }, scene, true, Texture.TRILINEAR_SAMPLINGMODE);
  const c = t.getContext() as unknown as CanvasRenderingContext2D, r = new Rng(kind === 'broad' ? 5 : 9);
  c.clearRect(0, 0, N, N);
  if (kind === 'broad') {
    for (let i = 0; i < 230; i++) {
      const a = r.range(0, 6.283), d = Math.sqrt(r.next()) * 104, x = 128 + Math.cos(a) * d, y = 128 + Math.sin(a) * d, L = r.range(13, 25), l = r.range(26, 56);
      c.save();
      c.translate(x, y);
      c.rotate(r.range(0, 6.283));
      c.fillStyle = `hsl(${r.range(80, 112)} ${r.range(34, 56)}% ${l * 0.72}%)`;
      c.beginPath();
      c.ellipse(0, 0, L, L * 0.34, 0, 0, 6.283);
      c.fill();
      c.strokeStyle = `hsla(75 40% ${l}% / .55)`;
      c.lineWidth = 1.4;
      c.beginPath();
      c.moveTo(-L, 0);
      c.lineTo(L, 0);
      c.stroke();
      c.restore();
    }
  } else if (kind === 'frond') {
    for (let i = 0; i < 62; i++) {
      const y = 8 + (i / 62) * 240, w = Math.sin(Math.min(1, (i / 62) * 1.5 + 0.12) * Math.PI * 0.62) * 116 * (1 - i / 78);
      for (const s of [-1, 1]) {
        c.strokeStyle = `hsl(${r.range(78, 100)} ${r.range(36, 52)}% ${r.range(24, 42)}%)`;
        c.lineWidth = 3.4;
        c.beginPath();
        c.moveTo(128, y);
        c.quadraticCurveTo(128 + s * w * 0.6, y + 3, 128 + s * w, y + 26);
        c.stroke();
      }
    }
    c.strokeStyle = '#8a8a4a';
    c.lineWidth = 5;
    c.beginPath();
    c.moveTo(128, 0);
    c.lineTo(128, 252);
    c.stroke();
  } else {
    for (let i = 0; i < 90; i++) {
      const x = r.range(20, 236), h = r.range(90, 235), b = r.range(-40, 40);
      c.strokeStyle = `hsl(${r.range(55, 92)} ${r.range(30, 48)}% ${r.range(28, 48)}%)`;
      c.lineWidth = r.range(2, 4.4);
      c.beginPath();
      c.moveTo(x, 256);
      c.quadraticCurveTo(x, 256 - h * 0.6, x + b, 256 - h);
      c.stroke();
    }
  }
  t.update(kind !== 'grass' ? true : true);
  t.hasAlpha = true;
  t.wrapU = t.wrapV = 0;
  return t;
}

/** Leaf cards scattered over ellipsoid blobs, with normals pointing away from the crown so it shades like a volume. */
function crown(g: Geo, blobs: { c: V3; r: number; h: number }[], cards: number, size: number, rnd: Rng) {
  const mid = blobs.reduce<V3>((s, b) => add(s, mul(b.c, 1 / blobs.length)), [0, 0, 0]);
  for (const b of blobs) for (let i = 0; i < cards; i++) {
    const u = rnd.range(-0.55, 1), a = rnd.range(0, 6.283), k = Math.sqrt(Math.max(0, 1 - u * u)), dir: V3 = [Math.cos(a) * k, u, Math.sin(a) * k];
    const p: V3 = [b.c[0] + dir[0] * b.r * 0.86, b.c[1] + dir[1] * b.h * 0.86, b.c[2] + dir[2] * b.r * 0.86];
    const n = norm(add(norm([p[0] - mid[0], (p[1] - mid[1]) * 1.2 + 0.8, p[2] - mid[2]]), mul(dir, 0.6)));
    const t = norm([rnd.range(-1, 1), rnd.range(-0.35, 0.35), rnd.range(-1, 1)]);
    const bt = norm([t[1] * dir[2] - t[2] * dir[1] + rnd.range(-0.3, 0.3), t[2] * dir[0] - t[0] * dir[2] + 0.35, t[0] * dir[1] - t[1] * dir[0] + rnd.range(-0.3, 0.3)]);
    const s = size * rnd.range(0.75, 1.25);
    const q = (x: number, y: number): V3 => add(p, add(mul(t, x * s), mul(bt, y * s)));
    const i0 = g.vert(q(-1, -1), n, 0, 0), i1 = g.vert(q(1, -1), n, 1, 0), i2 = g.vert(q(1, 1), n, 1, 1), i3 = g.vert(q(-1, 1), n, 0, 1);
    g.tri(i0, i1, i2);
    g.tri(i0, i2, i3);
  }
}

export interface TreeKind {
  near: Mesh[];
  far: Mesh[];
}

/**
 * Tropical set: broad mango crowns, tall kapok-like shade trees, coconut palms. In the highlands the palm gives way to
 * slender eucalyptus and flat acacias; in Paris to lindens, plane trees and poplars.
 */
export function buildFlora(scene: Scene, mats: Materials, climate: 'tropical' | 'highland' | 'temperate' = 'tropical'): Record<'mango' | 'shade' | 'palm' | 'bush', TreeKind> {
  const broad = leafTexture(scene, 'broad'), frond = leafTexture(scene, 'frond');
  const bark = mats.pbr('bark', '#8a7a68', 0.95, 0, (m) => { m.albedoTexture = mats.texture('bark'); });
  const palmBark = mats.pbr('palmBark', '#8a8174', 0.95);
  const leaf = mats.foliage('leafMango', broad, '#cfe0b4'), leaf2 = mats.foliage('leafShade', broad, '#f4ffd8'), pal = mats.foliage('leafPalm', frond, '#eaf6c8');
  const tree = (name: string, H: number, trunkR: number, blobs: { c: V3; r: number; h: number }[], mat: typeof leaf, seed: number): TreeKind => {
    const rnd = new Rng(seed), T = new Geo();
    const fork = H * 0.42;
    T.tube([[0, -0.4, 0], [0.05, fork * 0.5, 0.03], [0.1, fork, -0.05]], [trunkR * 1.35, trunkR, trunkR * 0.86], 8, false);
    for (const b of blobs) T.tube([[0.08, fork * 0.92, -0.04], [b.c[0] * 0.45, (fork + b.c[1]) * 0.5, b.c[2] * 0.45], [b.c[0] * 0.9, b.c[1], b.c[2] * 0.9]], [trunkR * 0.6, trunkR * 0.4, trunkR * 0.16], 5, false);
    const C = new Geo(), F = new Geo(), FT = new Geo();
    crown(C, blobs, 34, H * 0.115, rnd);
    crown(F, blobs, 8, H * 0.215, rnd);
    FT.tube([[0, -0.4, 0], [0.1, fork * 1.2, 0]], [trunkR * 1.2, trunkR * 0.7], 4, false);
    return { near: [T.mesh(name + '_t', scene, bark), C.mesh(name + '_c', scene, mat)], far: [FT.mesh(name + '_ft', scene, bark), F.mesh(name + '_fc', scene, mat)] };
  };
  const mango = tree('mango', 9, 0.3, [{ c: [0, 6.4, 0], r: 3, h: 2.5 }, { c: [2.1, 5.4, 0.6], r: 2.3, h: 1.9 }, { c: [-1.5, 5.5, 1.6], r: 2.3, h: 2 }, { c: [-0.7, 5.3, -2], r: 2.4, h: 1.9 }], leaf, 11);
  const shade = tree('shade', 14, 0.38, [{ c: [0.4, 11.2, 0], r: 3.5, h: 2.2 }, { c: [3.2, 9.6, 1], r: 2.6, h: 1.6 }, { c: [-2.8, 9.9, 1.4], r: 2.8, h: 1.7 }, { c: [-0.6, 9.2, -3], r: 2.7, h: 1.6 }], leaf2, 23);

  const palmGeo = (fronds: number, segs: number, sides: number): [Geo, Geo] => {
    const T = new Geo(), L = new Geo(), rnd = new Rng(77);
    T.tube([[0, -0.4, 0], [0.12, 2.6, 0.05], [0.4, 5.6, 0.1], [0.72, 8.7, 0.14]], [0.26, 0.19, 0.16, 0.15], sides, false);
    for (let i = 0; i < fronds; i++) {
      const a = (i / fronds) * 6.283 + rnd.range(-0.16, 0.16), up = rnd.range(-0.25, 1), len = rnd.range(3, 3.8), pts: V3[] = [];
      let x = 0, y = 0, el = 0.25 + up * 0.85;
      for (let k = 0; k <= segs; k++) { pts.push([0.72 + Math.cos(a) * x, 8.7 + y, 0.14 + Math.sin(a) * x]); x += Math.cos(el) * (len / segs); y += Math.sin(el) * (len / segs); el -= (1.55 + (1 - up) * 0.3) / segs; }
      const s: V3 = [-Math.sin(a), 0, Math.cos(a)], w = 0.78;
      for (const f of [-1, 1]) {
        let p0 = -1, p1 = -1;
        for (let k = 0; k <= segs; k++) {
          const c = pts[k], o = add(c, add(mul(s, f * w), [0, -0.3, 0])), n = norm([Math.cos(a) * 0.35, 1, Math.sin(a) * 0.35]);
          const i0 = L.vert(c, n, 0.5, 1 - k / segs), i1 = L.vert(o, n, f < 0 ? 0 : 1, 1 - k / segs);
          if (k) { L.tri(p0, p1, i1); L.tri(p0, i1, i0); }
          p0 = i0; p1 = i1;
        }
      }
    }
    return [T, L];
  };
  if (climate !== 'tropical') {
    const hi = climate === 'highland', leaf3 = mats.foliage(hi ? 'leafEuca' : 'leafPoplar', broad, hi ? '#bcd0b4' : '#c2d69a');
    const tall = tree('tall', hi ? 19 : 17, hi ? 0.24 : 0.3, hi ? [{ c: [0.2, 13.5, 0], r: 1.9, h: 3.6 }, { c: [-0.4, 9.6, 0.5], r: 1.7, h: 2.2 }, { c: [0.5, 16.8, -0.2], r: 1.4, h: 2 }] : [{ c: [0, 11, 0], r: 1.7, h: 5.4 }, { c: [0.1, 5.8, 0.2], r: 1.5, h: 2.6 }], leaf3, 41);
    const crownA = hi ? tree('acacia', 9, 0.26, [{ c: [0, 7.2, 0], r: 3.6, h: 0.85 }, { c: [2.4, 6.7, 1.2], r: 2.4, h: 0.6 }, { c: [-2.2, 6.9, -0.9], r: 2.6, h: 0.65 }], leaf, 11) : mango;
    const B = new Geo(), B2 = new Geo();
    crown(B, [{ c: [0, 0.6, 0], r: 0.95, h: 0.75 }], 20, 0.42, new Rng(3));
    crown(B2, [{ c: [0, 0.6, 0], r: 0.9, h: 0.7 }], 6, 0.7, new Rng(4));
    if (hi) for (const m of [...mango.near, ...mango.far]) m.dispose();
    return { mango: crownA, shade, palm: tall, bush: { near: [B.mesh('bush', scene, leaf2)], far: [B2.mesh('bush_f', scene, leaf2)] } };
  }
  const [t1, l1] = palmGeo(17, 6, 7), [t2, l2] = palmGeo(10, 3, 4);
  const palm: TreeKind = { near: [t1.mesh('palm_t', scene, palmBark), l1.mesh('palm_l', scene, pal)], far: [t2.mesh('palm_ft', scene, palmBark), l2.mesh('palm_fl', scene, pal)] };
  const B = new Geo(), B2 = new Geo();
  crown(B, [{ c: [0, 0.6, 0], r: 0.95, h: 0.75 }], 20, 0.42, new Rng(3));
  crown(B2, [{ c: [0, 0.6, 0], r: 0.9, h: 0.7 }], 6, 0.7, new Rng(4));
  const bush: TreeKind = { near: [B.mesh('bush', scene, leaf2)], far: [B2.mesh('bush_f', scene, leaf2)] };
  return { mango, shade, palm, bush };
}
