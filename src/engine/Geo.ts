import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Material } from '@babylonjs/core/Materials/material';
import type { Scene } from '@babylonjs/core/scene';

export type V3 = readonly [number, number, number];
export const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const mul = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
export const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const len = (a: V3) => Math.hypot(a[0], a[1], a[2]);
export const norm = (a: V3): V3 => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
export const mix3 = (a: V3, b: V3, t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/**
 * Procedural mesh builder. Triangles are wound automatically from their outward normal, so shapes can be written
 * in any vertex order. One Geo = one draw call (one material).
 */
export class Geo {
  p: number[] = [];
  n: number[] = [];
  uv: number[] = [];
  i: number[] = [];
  /** Optional transform applied to everything added: [cos, sin, tx, ty, tz] around Y. */
  private rot = 0;
  private c = 1;
  private s = 0;
  private t: V3 = [0, 0, 0];

  at(x: number, y: number, z: number, rotY = 0): this {
    this.t = [x, y, z];
    this.rot = rotY;
    this.c = Math.cos(rotY);
    this.s = Math.sin(rotY);
    return this;
  }
  get empty() {
    return this.i.length === 0;
  }

  vert(p: V3, n: V3, u = 0, v = 0): number {
    const { c, s, t } = this;
    this.p.push(p[0] * c + p[2] * s + t[0], p[1] + t[1], -p[0] * s + p[2] * c + t[2]);
    this.n.push(n[0] * c + n[2] * s, n[1], -n[0] * s + n[2] * c);
    this.uv.push(u, v);
    return this.p.length / 3 - 1;
  }
  /** Adds a triangle by index, oriented so that its front face agrees with the vertex normals. */
  tri(a: number, b: number, c: number) {
    const P = this.p, N = this.n;
    const ax = P[a * 3] - P[b * 3], ay = P[a * 3 + 1] - P[b * 3 + 1], az = P[a * 3 + 2] - P[b * 3 + 2];
    const cx = P[c * 3] - P[b * 3], cy = P[c * 3 + 1] - P[b * 3 + 1], cz = P[c * 3 + 2] - P[b * 3 + 2];
    const nx = ay * cz - az * cy, ny = az * cx - ax * cz, nz = ax * cy - ay * cx;
    const d = nx * (N[a * 3] + N[b * 3] + N[c * 3]) + ny * (N[a * 3 + 1] + N[b * 3 + 1] + N[c * 3 + 1]) + nz * (N[a * 3 + 2] + N[b * 3 + 2] + N[c * 3 + 2]);
    if (d >= 0) this.i.push(a, b, c);
    else this.i.push(a, c, b);
  }
  /** Flat quad with corners in order; `out` hints the outward side. */
  quad(a: V3, b: V3, c: V3, d: V3, out?: V3, uv: [number, number, number, number] = [0, 0, 1, 1]) {
    let n = norm(cross(sub(b, a), sub(d, a)));
    if (len(cross(sub(b, a), sub(d, a))) < 1e-9) n = norm(cross(sub(c, a), sub(d, a)));
    if (out && dot(n, out) < 0) n = mul(n, -1);
    const i0 = this.vert(a, n, uv[0], uv[1]), i1 = this.vert(b, n, uv[2], uv[1]), i2 = this.vert(c, n, uv[2], uv[3]), i3 = this.vert(d, n, uv[0], uv[3]);
    this.tri(i0, i1, i2);
    this.tri(i0, i2, i3);
  }
  triFlat(a: V3, b: V3, c: V3, out?: V3) {
    let n = norm(cross(sub(b, a), sub(c, a)));
    if (out && dot(n, out) < 0) n = mul(n, -1);
    this.tri(this.vert(a, n, 0, 0), this.vert(b, n, 1, 0), this.vert(c, n, 0.5, 1));
  }
  /** Convex polygon fan. */
  poly(pts: V3[], n: V3, uvScale = 0) {
    const c = pts.reduce<V3>((s, q) => add(s, mul(q, 1 / pts.length)), [0, 0, 0]);
    const ci = this.vert(c, n, 0.5, 0.5);
    const id = pts.map((q) => this.vert(q, n, uvScale ? q[0] * uvScale : 0, uvScale ? q[2] * uvScale : 0));
    for (let k = 0; k < id.length; k++) this.tri(ci, id[k], id[(k + 1) % id.length]);
  }

  /** Box centred on x/z, sitting between y0 and y1, optionally rotated and bevelled. */
  box(cx: number, y0: number, cz: number, w: number, h: number, d: number, rotY = 0, faces = 63) {
    const c = Math.cos(rotY), s = Math.sin(rotY), hw = w / 2, hd = d / 2, y1 = y0 + h;
    const P = (x: number, y: number, z: number): V3 => [cx + x * c + z * s, y, cz - x * s + z * c];
    const D = (x: number, y: number, z: number): V3 => [x * c + z * s, y, -x * s + z * c];
    if (faces & 1) this.quad(P(hw, y0, -hd), P(hw, y0, hd), P(hw, y1, hd), P(hw, y1, -hd), D(1, 0, 0), [0, 0, d, h]);
    if (faces & 2) this.quad(P(-hw, y0, -hd), P(-hw, y0, hd), P(-hw, y1, hd), P(-hw, y1, -hd), D(-1, 0, 0), [0, 0, d, h]);
    if (faces & 4) this.quad(P(-hw, y0, hd), P(hw, y0, hd), P(hw, y1, hd), P(-hw, y1, hd), D(0, 0, 1), [0, 0, w, h]);
    if (faces & 8) this.quad(P(-hw, y0, -hd), P(hw, y0, -hd), P(hw, y1, -hd), P(-hw, y1, -hd), D(0, 0, -1), [0, 0, w, h]);
    if (faces & 16) this.quad(P(-hw, y1, -hd), P(hw, y1, -hd), P(hw, y1, hd), P(-hw, y1, hd), [0, 1, 0], [0, 0, w, d]);
    if (faces & 32) this.quad(P(-hw, y0, -hd), P(hw, y0, -hd), P(hw, y0, hd), P(-hw, y0, hd), [0, -1, 0], [0, 0, w, d]);
  }

  /** Beam between two points with a rectangular section. */
  beam(a: V3, b: V3, w: number, h = w) {
    const d = norm(sub(b, a));
    const up: V3 = Math.abs(d[1]) > 0.95 ? [1, 0, 0] : [0, 1, 0];
    const s = norm(cross(d, up)), u = cross(s, d);
    const o = (p: V3, i: number, j: number): V3 => add(p, add(mul(s, (i * w) / 2), mul(u, (j * h) / 2)));
    const A = [o(a, -1, -1), o(a, 1, -1), o(a, 1, 1), o(a, -1, 1)], B = [o(b, -1, -1), o(b, 1, -1), o(b, 1, 1), o(b, -1, 1)];
    const N: V3[] = [mul(u, -1), s, u, mul(s, -1)];
    for (let k = 0; k < 4; k++) this.quad(A[k], A[(k + 1) % 4], B[(k + 1) % 4], B[k], N[k]);
    this.quad(A[0], A[1], A[2], A[3], mul(d, -1));
    this.quad(B[0], B[1], B[2], B[3], d);
  }

  /** Upright or leaning board (seat backs, tables): `w` is always the width across, `t` the thickness. */
  slab(a: V3, b: V3, w: number, t: number) {
    const d = norm(sub(b, a)), s: V3 = [1, 0, 0], u = norm(cross(s, d)), o = (p: V3, i: number, j: number): V3 => add(p, add(mul(s, (i * w) / 2), mul(u, (j * t) / 2)));
    const A = [o(a, -1, -1), o(a, 1, -1), o(a, 1, 1), o(a, -1, 1)], B = [o(b, -1, -1), o(b, 1, -1), o(b, 1, 1), o(b, -1, 1)], N: V3[] = [mul(u, -1), s, u, mul(s, -1)];
    for (let k = 0; k < 4; k++) this.quad(A[k], A[(k + 1) % 4], B[(k + 1) % 4], B[k], N[k]);
    this.quad(A[0], A[1], A[2], A[3], mul(d, -1));
    this.quad(B[0], B[1], B[2], B[3], d);
  }

  /** Round tube along a polyline. */
  tube(pts: V3[], r: number | number[], seg = 8, caps = true) {
    const rings: V3[][] = [];
    for (let k = 0; k < pts.length; k++) {
      const d = norm(sub(pts[Math.min(k + 1, pts.length - 1)], pts[Math.max(k - 1, 0)]));
      const up: V3 = Math.abs(d[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
      const s = norm(cross(d, up)), u = cross(s, d), rr = typeof r === 'number' ? r : r[k];
      const ring: V3[] = [];
      for (let j = 0; j < seg; j++) { const a = (j / seg) * Math.PI * 2; ring.push(add(pts[k], add(mul(s, Math.cos(a) * rr), mul(u, Math.sin(a) * rr)))); }
      rings.push(ring);
    }
    this.loft(rings, { closed: true, capStart: caps, capEnd: caps });
  }

  /**
   * Skins a list of cross-sections. Normals are smooth unless `flat`. `centre` gives the inside point per ring used to
   * orient normals (defaults to the ring average).
   */
  loft(rings: V3[][], o: { closed?: boolean; capStart?: boolean; capEnd?: boolean; flat?: boolean; crease?: number; uv?: (r: number, j: number, p: V3) => [number, number] } = {}) {
    const R = rings.length, M = rings[0].length, closed = o.closed ?? true, W = closed ? M : M - 1;
    const cen = rings.map((r) => r.reduce<V3>((s, q) => add(s, mul(q, 1 / r.length)), [0, 0, 0]));
    if (o.flat) {
      for (let r = 0; r + 1 < R; r++) for (let j = 0; j < W; j++) {
        const j2 = (j + 1) % M, a = rings[r][j], b = rings[r][j2], c = rings[r + 1][j2], d = rings[r + 1][j];
        const m = mul(add(add(a, b), add(c, d)), 0.25);
        this.quad(a, b, c, d, sub(m, mul(add(cen[r], cen[r + 1]), 0.5)));
      }
    } else {
      const nrm: V3[][] = rings.map((ring, r) => ring.map((q, j) => {
        const prev = closed ? ring[(j - 1 + M) % M] : ring[Math.max(j - 1, 0)], next = closed ? ring[(j + 1) % M] : ring[Math.min(j + 1, M - 1)];
        const up = rings[Math.min(r + 1, R - 1)][j], dn = rings[Math.max(r - 1, 0)][j];
        let tu = sub(next, prev), tv = sub(up, dn);
        if (len(tu) < 1e-6) { const rr = rings[r === 0 ? 1 : R - 2]; tu = sub(rr[(j + 1) % M], rr[(j - 1 + M) % M]); }
        if (len(tv) < 1e-6) tv = sub(cen[Math.min(r + 1, R - 1)], cen[Math.max(r - 1, 0)]);
        let n = norm(cross(tu, tv));
        const outw = sub(q, cen[r]);
        const ref: V3 = len(outw) < 1e-5 ? sub(cen[r], cen[r === 0 ? 1 : R - 2]) : outw;
        if (dot(n, ref) < 0) n = mul(n, -1);
        return n;
      }));
      const id = rings.map((ring, r) => { const row = ring.map((q, j) => { const [u, v] = o.uv ? o.uv(r, j, q) : [j / W, r / (R - 1)]; return this.vert(q, nrm[r][j], u, v); }); if (closed) { const [u, v] = o.uv ? o.uv(r, M, ring[0]) : [1, r / (R - 1)]; row.push(this.vert(ring[0], nrm[r][0], u, v)); } return row; });
      for (let r = 0; r + 1 < R; r++) for (let j = 0; j < W; j++) { this.tri(id[r][j], id[r][j + 1], id[r + 1][j + 1]); this.tri(id[r][j], id[r + 1][j + 1], id[r + 1][j]); }
    }
    if (o.capStart) this.poly(rings[0], norm(sub(cen[0], cen[1])));
    if (o.capEnd) this.poly(rings[R - 1], norm(sub(cen[R - 1], cen[R - 2])));
  }

  /** Revolve a profile [radius, height] around the vertical axis at (cx, cz). Sharp corners get split normals. */
  lathe(prof: [number, number][], cx = 0, cz = 0, seg = 24, y = 0, sharp = 0.8) {
    const dir = (a: [number, number], b: [number, number]) => { const dr = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dr, dy) || 1; return [dr / l, dy / l] as const; };
    const n = prof.length;
    for (let k = 0; k + 1 < n; k++) {
      if (Math.abs(prof[k][0] - prof[k + 1][0]) < 1e-9 && Math.abs(prof[k][1] - prof[k + 1][1]) < 1e-9) continue;
      const d = dir(prof[k], prof[k + 1]);
      const smoothN = (i: number, other: readonly [number, number] | null) => { let nr = d[1], ny = -d[0]; if (other && other[0] * d[0] + other[1] * d[1] > sharp) { nr += other[1]; ny -= other[0]; const l = Math.hypot(nr, ny) || 1; nr /= l; ny /= l; } void i; return [nr, ny] as const; };
      const n0 = smoothN(k, k > 0 ? dir(prof[k - 1], prof[k]) : null), n1 = smoothN(k + 1, k + 2 < n ? dir(prof[k + 1], prof[k + 2]) : null);
      let pa = -1, pb = -1;
      for (let j = 0; j <= seg; j++) {
        const a = (j / seg) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
        const A = this.vert([cx + prof[k][0] * c, y + prof[k][1], cz + prof[k][0] * s], [n0[0] * c, n0[1], n0[0] * s], j / seg, prof[k][1]);
        const B = this.vert([cx + prof[k + 1][0] * c, y + prof[k + 1][1], cz + prof[k + 1][0] * s], [n1[0] * c, n1[1], n1[0] * s], j / seg, prof[k + 1][1]);
        if (j > 0) {
          if (prof[k][0] > 1e-6) this.tri(pa, A, B);
          if (prof[k + 1][0] > 1e-6) this.tri(pa, B, pb);
        }
        pa = A;
        pb = B;
      }
    }
  }

  cyl(cx: number, y0: number, cz: number, r: number, h: number, seg = 16, r2 = r) {
    this.lathe([[0, 0], [r, 0], [r2, h], [0, h]], cx, cz, seg, y0);
  }
  /** Cylinder along an arbitrary axis: wheels, engine parts, struts. */
  drum(a: V3, b: V3, prof: [number, number][], seg = 20) {
    // prof: [t along axis 0..1, radius]
    const d = sub(b, a), dn = norm(d);
    const up: V3 = Math.abs(dn[1]) > 0.9 ? [0, 0, 1] : [0, 1, 0];
    const s = norm(cross(dn, up)), u = cross(s, dn);
    for (let k = 0; k + 1 < prof.length; k++) {
      const [t0, r0] = prof[k], [t1, r1] = prof[k + 1];
      const L = len(d), ax = (t1 - t0) * L, dr = r1 - r0, l = Math.hypot(ax, dr) || 1;
      const nr = ax / l, na = -dr / l;
      let pa = -1, pb = -1;
      for (let j = 0; j <= seg; j++) {
        const g = (j / seg) * Math.PI * 2, rad = add(mul(s, Math.cos(g)), mul(u, Math.sin(g)));
        const nn = add(mul(rad, nr), mul(dn, na));
        const A = this.vert(add(add(a, mul(d, t0)), mul(rad, r0)), nn, j / seg, t0), B = this.vert(add(add(a, mul(d, t1)), mul(rad, r1)), nn, j / seg, t1);
        if (j > 0) { if (r0 > 1e-6) this.tri(pa, A, B); if (r1 > 1e-6) this.tri(pa, B, pb); }
        pa = A;
        pb = B;
      }
    }
  }
  sphere(c: V3, r: number, seg = 12, squash = 1) {
    const pr: [number, number][] = [];
    const m = Math.max(4, seg >> 1);
    for (let k = 0; k <= m; k++) { const a = -Math.PI / 2 + (k / m) * Math.PI; pr.push([Math.max(0, Math.cos(a)) * r, Math.sin(a) * r * squash]); }
    this.lathe(pr, c[0], c[2], seg, c[1], -1);
  }

  vertexData(): VertexData {
    const v = new VertexData();
    v.positions = new Float32Array(this.p);
    v.normals = new Float32Array(this.n);
    v.uvs = new Float32Array(this.uv);
    v.indices = this.p.length / 3 > 65535 ? new Uint32Array(this.i) : new Uint16Array(this.i);
    return v;
  }
  mesh(name: string, scene: Scene, mat: Material | null, parent: Mesh | null = null): Mesh {
    const m = new Mesh(name, scene);
    if (!this.empty) this.vertexData().applyToMesh(m);
    m.material = mat;
    if (parent) m.parent = parent;
    m.isPickable = false;
    return m;
  }
}

/** A set of Geo buckets keyed by material name; `build` turns them into meshes under one root. */
export class Kit {
  private g = new Map<string, Geo>();
  to(mat: string): Geo {
    let x = this.g.get(mat);
    if (!x) this.g.set(mat, (x = new Geo()));
    return x;
  }
  parts(): [string, Geo][] {
    return [...this.g].filter(([, g]) => !g.empty);
  }
  atAll(x: number, y: number, z: number, r = 0) {
    for (const g of this.g.values()) g.at(x, y, z, r);
  }
  build(name: string, scene: Scene, mats: (name: string) => Material, parent: Mesh | null = null): Mesh[] {
    const out: Mesh[] = [];
    for (const [k, g] of this.g) if (!g.empty) out.push(g.mesh(`${name}_${k}`, scene, mats(k), parent));
    return out;
  }
}
