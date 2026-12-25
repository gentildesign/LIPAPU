import { settle } from '@/engine/canvas';
import type { Scene } from '@babylonjs/core/scene';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { Geo, type V3, add, mul, norm } from '@/engine/Geo';
import type { Materials } from '@/engine/Materials';
import { Rng } from '@/core/math';

type LeafKind = 'broad' | 'fine' | 'frond' | 'flower' | 'banana' | 'grass';

/** Leaf a little pointed at both ends, drawn around the origin along +x. */
function leafShape(c: CanvasRenderingContext2D, L: number, W: number) {
  c.beginPath();
  c.moveTo(-L, 0);
  c.bezierCurveTo(-L * 0.4, -W * 1.5, L * 0.5, -W * 1.2, L, 0);
  c.bezierCurveTo(L * 0.5, W * 1.2, -L * 0.4, W * 1.5, -L, 0);
}

function leafTexture(scene: Scene, kind: LeafKind): DynamicTexture {
  const N = kind === 'banana' ? 128 : 256, t = new DynamicTexture('leaf_' + kind, { width: N, height: N * (kind === 'banana' ? 4 : 1) }, scene, true, Texture.TRILINEAR_SAMPLINGMODE);
  const c = t.getContext() as unknown as CanvasRenderingContext2D, r = new Rng({ broad: 5, fine: 6, frond: 9, flower: 12, banana: 14, grass: 9 }[kind]);
  c.clearRect(0, 0, N, N * 4);
  if (kind === 'broad') {
    // Twigs first, then leaves clustered along them, so the card reads as a spray rather than a disc of confetti
    for (let s = 0; s < 9; s++) {
      const a = r.range(0, 6.283), x0 = 128 + Math.cos(a) * 20, y0 = 128 + Math.sin(a) * 20, l = r.range(70, 104), ex = 128 + Math.cos(a) * l, ey = 128 + Math.sin(a) * l;
      c.strokeStyle = '#4a3a26';
      c.lineWidth = 1.6;
      c.beginPath();
      c.moveTo(x0, y0);
      c.lineTo(ex, ey);
      c.stroke();
      for (let i = 0; i < 26; i++) {
        const k = r.range(0.15, 1), x = x0 + (ex - x0) * k + r.range(-14, 14), y = y0 + (ey - y0) * k + r.range(-14, 14), L = r.range(12, 22), li = r.range(24, 50);
        c.save();
        c.translate(x, y);
        c.rotate(a + r.range(-1.3, 1.3));
        const hue = r.range(82, 112), sat = r.range(32, 54);
        leafShape(c, L, L * 0.36);
        c.fillStyle = `hsl(${hue} ${sat}% ${li * 0.7}%)`;
        c.fill();
        // The upper half catches more light than the lower one
        c.save();
        c.clip();
        c.fillStyle = `hsla(${hue - 8} ${sat}% ${li}% / .55)`;
        c.fillRect(-L, -L, L * 2, L);
        c.restore();
        c.strokeStyle = `hsla(70 35% ${li * 1.15}% / .6)`;
        c.lineWidth = 1.1;
        c.beginPath();
        c.moveTo(-L * 0.9, 0);
        c.lineTo(L * 0.9, 0);
        c.stroke();
        c.restore();
      }
    }
  } else if (kind === 'fine') {
    // Twice-pinnate leaves of the flame tree and the jacaranda: lace rather than leaves
    for (let s = 0; s < 22; s++) {
      const a = r.range(0, 6.283), x0 = 128 + Math.cos(a) * r.range(0, 30), y0 = 128 + Math.sin(a) * r.range(0, 30), l = r.range(60, 96), dx = Math.cos(a), dy = Math.sin(a);
      c.strokeStyle = 'hsl(80 30% 30%)';
      c.lineWidth = 1;
      c.beginPath();
      c.moveTo(x0, y0);
      c.lineTo(x0 + dx * l, y0 + dy * l);
      c.stroke();
      for (let k = 6; k < l; k += 4.2) for (const sd of [-1, 1]) {
        const x = x0 + dx * k - dy * sd * 6, y = y0 + dy * k + dx * sd * 6;
        c.fillStyle = `hsl(${r.range(84, 108)} ${r.range(36, 56)}% ${r.range(22, 42)}%)`;
        c.beginPath();
        c.ellipse(x, y, 5.5, 1.9, a + sd * 0.9, 0, 6.283);
        c.fill();
      }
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
  } else if (kind === 'flower') {
    // Pale blossoms, coloured by the material: scarlet for the flame tree, violet for the jacaranda
    // Flowers come in loose heads at the ends of the twigs
    const heads = Array.from({ length: 9 }, () => { const a = r.range(0, 6.283), d = Math.sqrt(r.next()) * 86; return [128 + Math.cos(a) * d, 128 + Math.sin(a) * d]; });
    for (let i = 0; i < 120; i++) {
      const [hx, hy] = heads[i % heads.length], a = r.range(0, 6.283), d = Math.sqrt(r.next()) * 30, x = hx + Math.cos(a) * d, y = hy + Math.sin(a) * d, R = r.range(5, 9), li = r.range(68, 94);
      for (let p = 0; p < 5; p++) {
        const b = (p / 5) * 6.283 + a;
        c.fillStyle = `hsl(${r.range(-8, 12)} ${r.range(0, 22)}% ${li - (p === 0 ? 0 : r.range(4, 14))}%)`;
        c.beginPath();
        c.ellipse(x + Math.cos(b) * R * 0.75, y + Math.sin(b) * R * 0.75, R * 0.62, R * 0.42, b, 0, 6.283);
        c.fill();
      }
      c.fillStyle = 'hsl(40 60% 70%)';
      c.beginPath();
      c.arc(x, y, R * 0.22, 0, 6.283);
      c.fill();
    }
  } else if (kind === 'banana') {
    // One long blade, stalk at the top of the image, torn into strips by the wind
    const H = N * 4;
    for (let y = 4; y < H - 4; y++) {
      const k = y / H, w = Math.pow(Math.sin(Math.PI * Math.min(1, 0.04 + k * 1.02)), 0.55) * 60;
      const g = c.createLinearGradient(64 - w, 0, 64 + w, 0);
      g.addColorStop(0, 'hsl(92 40% 27%)');
      g.addColorStop(0.5, 'hsl(88 46% 36%)');
      g.addColorStop(1, 'hsl(95 42% 30%)');
      c.fillStyle = g;
      c.fillRect(64 - w, y, w * 2, 1);
    }
    // Veins run out from the midrib and slightly towards the tip
    c.strokeStyle = 'hsla(80 35% 46% / .35)';
    c.lineWidth = 1;
    for (let y = 10; y < H - 10; y += 5) for (const s of [-1, 1]) { c.beginPath(); c.moveTo(64, y); c.lineTo(64 + s * 62, y + 22); c.stroke(); }
    // Tears from the edge to the midrib, and dry brown edges
    for (let i = 0; i < 26; i++) {
      const y = r.range(40, H - 30), s = r.next() < 0.5 ? -1 : 1;
      c.clearRect(s < 0 ? 0 : 64 + 3, y, 61, r.range(1, 2.6));
    }
    c.fillStyle = 'hsla(32 45% 32% / .7)';
    for (let i = 0; i < 18; i++) { const y = r.range(H * 0.55, H - 6), s = r.next() < 0.5 ? -1 : 1, w = Math.pow(Math.sin(Math.PI * Math.min(1, 0.04 + (y / H) * 1.02)), 0.55) * 60; c.fillRect(s < 0 ? 64 - w : 64 + w - 5, y, 5, r.range(4, 14)); }
    c.fillStyle = 'hsl(70 40% 58%)';
    c.fillRect(62, 0, 4, H);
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
  settle(t);
  t.hasAlpha = true;
  t.wrapU = t.wrapV = 0;
  return t;
}

/**
 * Leaf cards scattered over ellipsoid blobs, with normals pointing away from the crown so it shades like a volume.
 * uMin limits the cards to the upper part of each blob (flowers sit on top of the crown).
 */
function crown(g: Geo, blobs: { c: V3; r: number; h: number }[], cards: number, size: number, rnd: Rng, uMin = -0.55) {
  const mid = blobs.reduce<V3>((s, b) => add(s, mul(b.c, 1 / blobs.length)), [0, 0, 0]);
  for (const b of blobs) for (let i = 0; i < cards; i++) {
    const u = rnd.range(uMin, 1), a = rnd.range(0, 6.283), k = Math.sqrt(Math.max(0, 1 - u * u)), dir: V3 = [Math.cos(a) * k, u, Math.sin(a) * k];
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

interface PalmSpec {
  fronds: number;
  segs: number;
  sides: number;
  trunk: V3[];
  radii: number[];
  /** Frond length range, leaflet half-width. */
  len: [number, number];
  w: number;
  /** How far the fronds arch over, and the lowest starting elevation (-1 = hanging). */
  droop: number;
  up: [number, number];
  seed: number;
}

/** Fronds as two strips either side of an arching rib; v runs from 1 at the stalk to 0 at the tip. */
function fronds(L: Geo, top: V3, n: number, segs: number, len: [number, number], w: number, droop: number, up: [number, number], rnd: Rng) {
  for (let i = 0; i < n; i++) {
    const a = (i / n) * 6.283 + rnd.range(-0.16, 0.16), u = rnd.range(up[0], up[1]), l = rnd.range(len[0], len[1]), pts: V3[] = [];
    let x = 0, y = 0, el = 0.25 + u * 0.85;
    for (let k = 0; k <= segs; k++) { pts.push([top[0] + Math.cos(a) * x, top[1] + y, top[2] + Math.sin(a) * x]); x += Math.cos(el) * (l / segs); y += Math.sin(el) * (l / segs); el -= (droop + (1 - u) * 0.3) / segs; }
    const s: V3 = [-Math.sin(a), 0, Math.cos(a)];
    for (const f of [-1, 1]) {
      let p0 = -1, p1 = -1;
      for (let k = 0; k <= segs; k++) {
        const c = pts[k], o = add(c, add(mul(s, f * w), [0, -0.3 * (w / 0.78), 0])), nn = norm([Math.cos(a) * 0.35, 1, Math.sin(a) * 0.35]);
        const i0 = L.vert(c, nn, 0.5, 1 - k / segs), i1 = L.vert(o, nn, f < 0 ? 0 : 1, 1 - k / segs);
        if (k) { L.tri(p0, p1, i1); L.tri(p0, i1, i0); }
        p0 = i0; p1 = i1;
      }
    }
  }
}

function palmGeo(o: PalmSpec): [Geo, Geo] {
  const T = new Geo(), L = new Geo(), rnd = new Rng(o.seed);
  T.tube(o.trunk, o.radii, o.sides, false);
  fronds(L, o.trunk[o.trunk.length - 1], o.fronds, o.segs, o.len, o.w, o.droop, o.up, rnd);
  return [T, L];
}

/** Clump of banana plants: one grown stem with its bunch, two suckers. Leaves are long torn blades on arching stalks. */
function bananaGeo(leavesPer: number[], segs: number, sides: number, fruit: boolean): [Geo, Geo] {
  const T = new Geo(), L = new Geo(), rnd = new Rng(31);
  const stems: [number, number, number, number][] = [[0, 0, 2.8, 0.17], [0.62, 0.35, 1.9, 0.12], [-0.42, 0.55, 1.2, 0.08]];
  stems.forEach(([x, z, h, r], si) => {
    T.tube([[x, -0.2, z], [x + 0.03, h * 0.5, z], [x + 0.05, h, z + 0.02]], [r, r * 0.86, r * 0.7], sides, false);
    const n = leavesPer[si] ?? 0;
    for (let i = 0; i < n; i++) {
      const a = i * 2.4 + rnd.range(-0.3, 0.3) + si, l = rnd.range(2.2, 2.9) * (h / 3.7 + 0.25), up = rnd.range(0.5, 1.0), hw = l * 0.15;
      const top: V3 = [x + 0.05, h - rnd.range(0, 0.35), z + 0.02], ca = Math.cos(a), sa = Math.sin(a), sd: V3 = [-sa, 0, ca];
      let px = 0, py = 0, el = up;
      const pts: V3[] = [];
      for (let k = 0; k <= segs; k++) { pts.push([top[0] + ca * px, top[1] + py, top[2] + sa * px]); px += Math.cos(el) * (l / segs); py += Math.sin(el) * (l / segs); el -= rnd.range(1.7, 2.5) / segs; }
      // Each half of the blade rises a little from the midrib, a shallow V
      for (const f of [-1, 1]) {
        let p0 = -1, p1 = -1;
        for (let k = 0; k <= segs; k++) {
          const w = hw * Math.pow(Math.sin(Math.PI * Math.min(1, 0.04 + (k / segs) * 1.02)), 0.55), c = pts[k], e = add(c, add(mul(sd, f * w), [0, w * 0.22, 0]));
          const nn = norm([-ca * 0.2 - f * sd[0] * 0.3, 1, -sa * 0.2 - f * sd[2] * 0.3]);
          const i0 = L.vert(c, nn, 0.5, 1 - k / segs), i1 = L.vert(e, nn, f < 0 ? 0 : 1, 1 - k / segs);
          if (k) { L.tri(p0, p1, i1); L.tri(p0, i1, i0); }
          p0 = i0; p1 = i1;
        }
      }
    }
  });
  if (fruit) {
    // A hanging bunch of green bananas under the crown of the grown stem
    for (let i = 0; i < 9; i++) { const a = i * 2.1, y = 1.85 + (i % 3) * 0.16; T.sphere([0.34 + Math.cos(a) * 0.1, y, Math.sin(a) * 0.1], 0.09, 5, 1.6); }
    T.tube([[0.1, 2.6, 0.02], [0.32, 2.35, 0], [0.35, 1.7, 0]], [0.035, 0.035, 0.03], 4, false);
  }
  return [T, L];
}

/** Tufts of grass: three crossed cards, only drawn near the camera. */
export function buildGrass(scene: Scene, mats: Materials): Mesh {
  const g = new Geo(), m = mats.foliage('grassTuft', leafTexture(scene, 'grass'), '#b8c48a', 3), up: V3 = [0, 1, 0];
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI + 0.3, c = Math.cos(a) * 0.48, s = Math.sin(a) * 0.48;
    // Normals point up, so a tuft is lit like the ground it grows from
    const i0 = g.vert([-c, 0, -s], up, 0, 0), i1 = g.vert([c, 0, s], up, 1, 0), i2 = g.vert([c, 0.62, s], up, 1, 1), i3 = g.vert([-c, 0.62, -s], up, 0, 1);
    g.tri(i0, i1, i2);
    g.tri(i0, i2, i3);
  }
  return g.mesh('grass_t', scene, m);
}

export interface TreeKind {
  near: Mesh[];
  far: Mesh[];
}

export type TreeName = 'mango' | 'shade' | 'palm' | 'bush' | 'flame' | 'banana' | 'oilpalm';
export type Climate = 'tropical' | 'highland' | 'temperate';

/**
 * Share of each kind among scattered trees. Flame trees also favour streets and bananas the yards next to houses; about
 * six flowering trees in ten are in bloom.
 */
export const TREE_MIX: Record<Climate, [TreeName, number][]> = {
  tropical: [['mango', 0.37], ['shade', 0.16], ['palm', 0.13], ['oilpalm', 0.08], ['flame', 0.08], ['banana', 0.11], ['bush', 0.07]],
  highland: [['mango', 0.33], ['shade', 0.21], ['palm', 0.18], ['flame', 0.11], ['banana', 0.09], ['bush', 0.08]],
  temperate: [['mango', 0.46], ['shade', 0.26], ['palm', 0.21], ['bush', 0.07]],
};

/**
 * Tropical set: broad mango crowns, tall kapok-like shade trees, coconut and oil palms, flame trees in flower, banana
 * clumps. In the highlands the palms give way to slender eucalyptus and flat acacias, and the flame tree to the
 * jacaranda; in Paris, lindens, plane trees and poplars.
 */
export function buildFlora(scene: Scene, mats: Materials, climate: Climate = 'tropical'): Record<'mango' | 'shade' | 'palm' | 'bush', TreeKind> & Partial<Record<TreeName, TreeKind>> {
  const broad = leafTexture(scene, 'broad'), frond = leafTexture(scene, 'frond');
  const bark = mats.bark('barkSway', '#8a7a68', 'bark');
  const palmBark = mats.bark('palmBark', '#8a8174', null);
  const leaf = mats.foliage('leafMango', broad, '#cfe0b4'), leaf2 = mats.foliage('leafShade', broad, '#f4ffd8'), pal = mats.foliage('leafPalm', frond, '#eaf6c8', 2);
  const tree = (name: string, H: number, trunkR: number, blobs: { c: V3; r: number; h: number }[], mat: PBRMaterial, seed: number): TreeKind => {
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
  const B = new Geo(), B2 = new Geo();
  crown(B, [{ c: [0, 0.6, 0], r: 0.95, h: 0.75 }], 20, 0.42, new Rng(3));
  crown(B2, [{ c: [0, 0.6, 0], r: 0.9, h: 0.7 }], 6, 0.7, new Rng(4));
  const bush: TreeKind = { near: [B.mesh('bush', scene, leaf2)], far: [B2.mesh('bush_f', scene, leaf2)] };

  /** Umbrella crown on low, wide-spreading limbs, flowers on top: the flame tree, or a taller jacaranda. */
  const flowering = (name: string, H: number, spread: number, flowerTint: string, seed: number): TreeKind => {
    const rnd = new Rng(seed), fine = leafTexture(scene, 'fine'), bloom = leafTexture(scene, 'flower');
    const lm = mats.foliage(name + 'Leaf', fine, '#e4f2c4'), fm = mats.foliage(name + 'Bloom', bloom, flowerTint, 1, 0.6);
    const T = new Geo(), C = new Geo(), Fl = new Geo(), FT = new Geo(), F = new Geo(), FF = new Geo(), fork = H * 0.3;
    const blobs: { c: V3; r: number; h: number }[] = [{ c: [0, H * 0.86, 0], r: spread * 0.5, h: H * 0.15 }];
    for (let i = 0; i < 5; i++) {
      const a = i * 1.2566 + rnd.range(-0.25, 0.25), d = spread * rnd.range(0.5, 0.64);
      blobs.push({ c: [Math.cos(a) * d, H * rnd.range(0.72, 0.8), Math.sin(a) * d], r: spread * rnd.range(0.36, 0.42), h: H * rnd.range(0.11, 0.14) });
    }
    T.tube([[0, -0.4, 0], [0.06, fork * 0.6, 0.02], [0.1, fork, -0.03]], [0.46, 0.34, 0.3], 8, false);
    for (const b of blobs.slice(1)) T.tube([[0.1, fork * 0.95, -0.03], [b.c[0] * 0.35, fork + H * 0.18, b.c[2] * 0.35], [b.c[0] * 0.8, b.c[1] - 0.6, b.c[2] * 0.8]], [0.22, 0.14, 0.06], 5, false);
    crown(C, blobs, 30, H * 0.12, rnd);
    crown(Fl, blobs, 22, H * 0.12, rnd, 0.1);
    FT.tube([[0, -0.4, 0], [0.1, fork * 1.1, 0]], [0.42, 0.3], 4, false);
    for (const b of blobs.slice(1)) FT.tube([[0.1, fork, 0], [b.c[0] * 0.7, b.c[1] - 0.6, b.c[2] * 0.7]], [0.2, 0.08], 3, false);
    crown(F, blobs, 7, H * 0.22, rnd);
    crown(FF, blobs, 5, H * 0.22, rnd, 0.25);
    return {
      near: [T.mesh(name + '_t', scene, bark), C.mesh(name + '_c', scene, lm), Fl.mesh(name + '_fl', scene, fm)],
      far: [FT.mesh(name + '_ft', scene, bark), F.mesh(name + '_fc', scene, lm), FF.mesh(name + '_ff', scene, fm)],
    };
  };

  const banana = (): TreeKind => {
    const tex = leafTexture(scene, 'banana'), lm = mats.foliage('leafBanana', tex, '#c9dca4', 2), sm = mats.bark('bananaStem', '#4f5a34', null);
    const [t1, l1] = bananaGeo([10, 6, 4], 5, 7, true), [t2, l2] = bananaGeo([6, 3, 0], 2, 4, false);
    return { near: [t1.mesh('banana_t', scene, sm), l1.mesh('banana_l', scene, lm)], far: [t2.mesh('banana_ft', scene, sm), l2.mesh('banana_fl', scene, lm)] };
  };

  if (climate !== 'tropical') {
    const hi = climate === 'highland', leaf3 = mats.foliage(hi ? 'leafEuca' : 'leafPoplar', broad, hi ? '#bcd0b4' : '#c2d69a');
    const tall = tree('tall', hi ? 19 : 17, hi ? 0.24 : 0.3, hi ? [{ c: [0.2, 13.5, 0], r: 1.9, h: 3.6 }, { c: [-0.4, 9.6, 0.5], r: 1.7, h: 2.2 }, { c: [0.5, 16.8, -0.2], r: 1.4, h: 2 }] : [{ c: [0, 11, 0], r: 1.7, h: 5.4 }, { c: [0.1, 5.8, 0.2], r: 1.5, h: 2.6 }], leaf3, 41);
    const crownA = hi ? tree('acacia', 9, 0.26, [{ c: [0, 7.2, 0], r: 3.6, h: 0.85 }, { c: [2.4, 6.7, 1.2], r: 2.4, h: 0.6 }, { c: [-2.2, 6.9, -0.9], r: 2.6, h: 0.65 }], leaf, 11) : mango;
    if (hi) for (const m of [...mango.near, ...mango.far]) m.dispose();
    if (!hi) return { mango: crownA, shade, palm: tall, bush };
    return { mango: crownA, shade, palm: tall, bush, flame: flowering('jacaranda', 11, 11, '#9a7ef0', 41), banana: banana() };
  }
  const coco: PalmSpec = { fronds: 17, segs: 6, sides: 7, trunk: [[0, -0.4, 0], [0.12, 2.6, 0.05], [0.4, 5.6, 0.1], [0.72, 8.7, 0.14]], radii: [0.26, 0.19, 0.16, 0.15], len: [3, 3.8], w: 0.78, droop: 1.55, up: [-0.25, 1], seed: 77 };
  const [t1, l1] = palmGeo(coco), [t2, l2] = palmGeo({ ...coco, fronds: 10, segs: 3, sides: 4 });
  // Coconuts under the crown
  for (let i = 0; i < 6; i++) { const a = i * 1.05; t1.sphere([0.72 + Math.cos(a) * 0.26, 8.45, 0.14 + Math.sin(a) * 0.26], 0.14, 6, 1.1); }
  const palm: TreeKind = { near: [t1.mesh('palm_t', scene, palmBark), l1.mesh('palm_l', scene, pal)], far: [t2.mesh('palm_ft', scene, palmBark), l2.mesh('palm_fl', scene, pal)] };

  // Oil palm: a thick trunk studded with old frond bases, a full round crown, dead fronds hanging below it
  const oilBark = mats.bark('oilBark', '#5e5444', null), dead = mats.foliage('leafDead', frond, '#76582f', 2);
  const oil: PalmSpec = { fronds: 30, segs: 6, sides: 8, trunk: [[0, -0.4, 0], [0.03, 3, 0.02], [0.05, 6, 0.03], [0.06, 7.8, 0.04]], radii: [0.42, 0.37, 0.36, 0.42], len: [4, 5], w: 0.95, droop: 1.25, up: [0, 1.25], seed: 79 };
  const [o1, ol1] = palmGeo(oil), [o2, ol2] = palmGeo({ ...oil, fronds: 12, segs: 3, sides: 5 });
  const rs = new Rng(83);
  for (let i = 0; i < 34; i++) {
    const y = rs.range(1.2, 7.4), a = i * 2.39, r = 0.36;
    o1.tube([[Math.cos(a) * r * 0.8, y, Math.sin(a) * r * 0.8], [Math.cos(a) * (r + 0.28), y + 0.22, Math.sin(a) * (r + 0.28)]], [0.08, 0.04], 3, false);
  }
  const D = new Geo();
  fronds(D, [0.06, 7.5, 0.04], 6, 4, [2.6, 3.4], 0.6, 0.35, [-1.5, -0.9], new Rng(85));
  const oilpalm: TreeKind = { near: [o1.mesh('oilpalm_t', scene, oilBark), ol1.mesh('oilpalm_l', scene, pal), D.mesh('oilpalm_d', scene, dead)], far: [o2.mesh('oilpalm_ft', scene, oilBark), ol2.mesh('oilpalm_fl', scene, pal)] };

  return { mango, shade, palm, bush, oilpalm, flame: flowering('flame', 8.5, 14, '#ff5a2c', 43), banana: banana() };
}
