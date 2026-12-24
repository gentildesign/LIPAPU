import type { Scene } from '@babylonjs/core/scene';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import type { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { clamp, fbm2, smoothstep } from '@/core/math';
import { NOISE, type Materials } from '@/engine/Materials';
import { SurfacePlugin } from '@/engine/SurfacePlugin';
import type { GeoFrame } from '@/nav/geo';
import { atmo } from '@/weather/atmosphere';
import { GLOBE, type Globe } from './Globe';

const N = 64, V = N + 1, LEVELS = 6, C0 = 1024, SPAN = 18, PX = 2048, HALF = 32768;

/** The square of detailed ground around a city: the backdrop leaves it free and meets its edge. */
export interface Patch {
  height(x: number, z: number): number;
  /** Average colour near the edge, linear. */
  tint(x: number, z: number): [number, number, number];
}

/**
 * The Earth beyond the cities: nested grids of real elevation centred on the aircraft, each twice as coarse as the one
 * inside it, coloured with satellite imagery and rounded with distance so that the horizon falls away as it should.
 */
export class Backdrop {
  private lv: { mesh: Mesh; cx: number; cz: number; p: Float32Array; n: Float32Array; c: Float32Array; uv: Float32Array; h: Float32Array }[] = [];
  private frame!: GeoFrame;
  private patch: Patch | null = null;
  private near: DynamicTexture;
  private far: Texture;
  private block: [number, number] = [-99, -99];
  private missing = false;
  private drawnAt = 0;
  private mat: PBRMaterial;
  private eye = { x: 0, y: 0, z: 0 };
  private span = { u0: 0, v0: 0, k: 1 };

  /** Metres above the sea anywhere on Earth. */
  elevation(lat: number, lon: number) {
    return this.globe.height(lat, lon);
  }
  constructor(private scene: Scene, mats: Materials, private globe: Globe) {
    this.near = new DynamicTexture('globeNear', { width: PX, height: PX }, scene, true, Texture.TRILINEAR_SAMPLINGMODE);
    this.near.wrapU = this.near.wrapV = 0;
    this.near.anisotropicFilteringLevel = 8;
    const w = new DynamicTexture('globeFar', { width: 768, height: 1024 }, scene, true, Texture.TRILINEAR_SAMPLINGMODE);
    w.getContext().drawImage(globe.world as unknown as CanvasImageSource, 0, 0, 768, 1024);
    w.update(true);
    w.wrapU = w.wrapV = 0;
    this.far = w;
    this.mat = this.material(mats);
    for (let l = 0; l < LEVELS; l++) {
      const m = new Mesh('earth_' + l, scene), n = V * V, L = { mesh: m, cx: 1e12, cz: 1e12, p: new Float32Array(n * 3), n: new Float32Array(n * 3), c: new Float32Array(n * 4), uv: new Float32Array(n * 2), h: new Float32Array((V + 2) * (V + 2)) };
      m.setVerticesData('position', L.p, true, 3);
      m.setVerticesData('normal', L.n, true, 3);
      m.setVerticesData('uv', L.uv, true, 2);
      m.setVerticesBuffer(new VertexBuffer(scene.getEngine(), L.c, 'aGlo', true, false, 4));
      m.setIndices([0, 1, 2], n, true);
      m.material = this.mat;
      m.alwaysSelectAsActiveMesh = true;
      m.isPickable = false;
      m.doNotSyncBoundingInfo = true;
      m.freezeWorldMatrix();
      this.lv.push(L);
    }
  }

  private material(mats: Materials): PBRMaterial {
    const m = mats.pbr('earthGround', '#ffffff', 0.95, 0, (mm) => { mm.specularIntensity = 0.35; mm.albedoTexture = this.far; });
    const rock = mats.texture('rock');
    new SurfacePlugin(m, {
      name: 'earth',
      attributes: { aGlo: 'vec4' },
      varyings: ['vec4 vGlo'],
      samplers: { gNear: () => this.near, dRock: () => rock },
      uniforms: ['gE', 'gS', 'gM'],
      bind: (set) => { set('gE', this.eye.x, this.eye.y, this.eye.z, 0); set('gS', this.span.u0, this.span.v0, this.span.k, 0); set('gM', atmo.wetness, atmo.time === 'night' ? 1 : 0, 0, 0); },
      vertexWorld: 'float gd = max(0., distance(worldPos.xz, gE.xz)-42000.); worldPos.y -= gd*gd/12742000.;',
      vertex: 'vGlo=aGlo;',
      functions: NOISE,
      surface: `{
        vec2 w = vPositionW.xz; float dist = length(vPositionW - vEyePosition.xyz);
        vec2 q = (vAlbedoUV - gS.xy)*vec2(gS.z*0.75, gS.z); float inn = smoothstep(0.,0.03,min(min(q.x,1.-q.x),min(q.y,1.-q.y)));
        vec3 c = mix(surfaceAlbedo, toLin(texture2D(gNear, q).rgb), inn);
        float sea = smoothstep(0.004, 0.03, c.b - max(c.r, c.g*0.92)) * (1.-vGlo.a);
        // Fields, groves and bare patches too small for the satellite picture
        float n1 = sn2(w*0.0016), n2 = sn2(w*0.0065+7.), n3 = sn2(w*0.031+3.), f = smoothstep(26000.,2500.,dist);
        float wood = smoothstep(0.50,0.68, n1*0.55+n2*0.45), bare = smoothstep(0.66,0.8, sn2(w*0.0042+31.)*0.6+n3*0.4);
        vec3 land = mix(c, vGlo.rgb, vGlo.a);
        land *= mix(1., 0.82+0.36*n3, f*0.6); land = mix(land, land*vec3(0.52,0.66,0.46), wood*0.62*mix(0.45,1.,f)); land = mix(land, land*vec3(1.45,1.28,1.05), bare*0.5*f);
        float slope = 1.-clamp(normalW.y,0.,1.), rk = smoothstep(0.16,0.42,slope+(n2-0.5)*0.1);
        land = mix(land, toLin(texture2D(dRock, vec2(w.x*0.8-w.y*0.6, vPositionW.y*1.7+w.x*0.21)*0.0023).rgb)*(0.5+0.4*n2), rk*0.7);
        surfaceAlbedo = mix(land*mix(1.,0.62,gM.x), vec3(0.012,0.034,0.052)*(0.8+0.4*n1), sea);
        gRough = mix(0.96, 0.24, sea);
      }`,
    });
    return m;
  }

  /** Changes the local axes: the whole surface is rebuilt around the aircraft at the next update. */
  setFrame(frame: GeoFrame, patch: Patch | null) {
    this.frame = frame;
    this.patch = patch;
    for (const l of this.lv) l.cx = l.cz = 1e12;
  }

  /** Height of the land outside the cities, metres in the current frame. */
  height(x: number, z: number): number {
    const F = this.frame, lat = F.latAt(z), lon = F.lonAt(x), g = this.globe.height(lat, lon);
    // Folds the coarse data cannot hold grow with the relief around
    const rough = clamp(Math.abs(this.globe.height(lat + 0.04, lon) - g) + Math.abs(this.globe.height(lat, lon + 0.04) - g), 0, 700), u = lon * 111, v = lat * 111;
    let h = g < 1 ? -F.level : g + (fbm2(u * 0.55, v * 0.55, 3, 11) - 0.5) * (rough * 0.75 + 14) - F.level;
    if (this.patch) {
      const d = Math.hypot(Math.max(0, Math.abs(x) - HALF), Math.max(0, Math.abs(z) - HALF));
      if (d < 11000) { const e = this.patch.height(clamp(x, -HALF, HALF), clamp(z, -HALF, HALF)); h = e + (h - e) * smoothstep(0, 11000, d); }
    }
    return h;
  }
  /** Same surface as the drawn one near the aircraft, for collisions. */
  ground(x: number, z: number): number {
    const c = C0, i = Math.floor(x / c), j = Math.floor(z / c), a = x / c - i, b = z / c - j, H = (p: number, q: number) => this.cached(p, q);
    return a + b < 1 ? H(i, j) + (H(i + 1, j) - H(i, j)) * a + (H(i, j + 1) - H(i, j)) * b : H(i + 1, j + 1) + (H(i, j + 1) - H(i + 1, j + 1)) * (1 - a) + (H(i + 1, j) - H(i + 1, j + 1)) * (1 - b);
  }
  private cache = new Map<number, number>();
  private cacheKey: GeoFrame | null = null;
  private cached(i: number, j: number) {
    if (this.cacheKey !== this.frame || this.cache.size > 6000) { this.cache.clear(); this.cacheKey = this.frame; }
    const k = (i + 4096) * 8192 + j + 4096;
    let h = this.cache.get(k);
    if (h === undefined) this.cache.set(k, (h = this.height(i * C0, j * C0)));
    return h;
  }

  update(x: number, y: number, z: number, all = false) {
    this.eye.x = x; this.eye.y = y; this.eye.z = z;
    this.picture(x, z);
    // One grid per frame at most, unless the map has just changed
    const fresh = all || this.lv[0].cx > 1e11;
    for (let l = 0; l < LEVELS; l++) {
      const c = C0 * 2 ** l, cx = Math.round(x / (2 * c)) * 2 * c, cz = Math.round(z / (2 * c)) * 2 * c;
      if (this.lv[l].cx === cx && this.lv[l].cz === cz) continue;
      this.build(l, cx, cz);
      // The next grid leaves a hole that fits this one
      if (l + 1 < LEVELS) this.lv[l + 1].cx = this.lv[l + 1].cx === 1e12 ? 1e12 : this.index(l + 1);
      if (!fresh) break;
    }
  }

  private build(l: number, cx: number, cz: number) {
    const L = this.lv[l], c = C0 * 2 ** l, F = this.frame, E = V + 2, x0 = cx - (N / 2) * c, z0 = cz - (N / 2) * c;
    for (let j = 0; j < E; j++) for (let i = 0; i < E; i++) L.h[j * E + i] = l ? this.height(x0 + (i - 1) * c, z0 + (j - 1) * c) : this.cached(Math.round(x0 / c) + i - 1, Math.round(z0 / c) + j - 1);
    // The outer edge follows the coarser neighbour, so that no gap opens between them
    if (l + 1 < LEVELS) for (let k = 2; k < V; k += 2) for (const [a, s] of [[E + k, 1], [V * E + k, 1], [k * E + 1, E], [k * E + V, E]]) L.h[a] = (L.h[a - s] + L.h[a + s]) / 2;
    const S = GLOBE, T = this.patch;
    let q = 0;
    for (let j = 0; j < V; j++) for (let i = 0; i < V; i++, q++) {
      const k = (j + 1) * E + i + 1, x = x0 + i * c, z = z0 + j * c, dx = (L.h[k + 1] - L.h[k - 1]) / (2 * c), dz = (L.h[k + E] - L.h[k - E]) / (2 * c), n = Math.hypot(dx, 1, dz);
      L.p[q * 3] = x; L.p[q * 3 + 1] = L.h[k]; L.p[q * 3 + 2] = z;
      L.n[q * 3] = -dx / n; L.n[q * 3 + 1] = 1 / n; L.n[q * 3 + 2] = -dz / n;
      L.uv[q * 2] = (F.lonAt(x) - S.lon0) / (S.lon1 - S.lon0); L.uv[q * 2 + 1] = (F.latAt(z) - S.lat0) / (S.lat1 - S.lat0);
      let a = 0;
      if (T) {
        const d = Math.hypot(Math.max(0, Math.abs(x) - HALF), Math.max(0, Math.abs(z) - HALF));
        a = 1 - smoothstep(1500, 26000, d);
        if (a > 0) { const t = T.tint(clamp(x, -HALF, HALF), clamp(z, -HALF, HALF)); L.c[q * 4] = t[0]; L.c[q * 4 + 1] = t[1]; L.c[q * 4 + 2] = t[2]; }
      }
      L.c[q * 4 + 3] = a;
    }
    L.cx = cx; L.cz = cz;
    const m = L.mesh;
    m.updateVerticesData('position', L.p);
    m.updateVerticesData('normal', L.n);
    m.updateVerticesData('uv', L.uv);
    m.updateVerticesData('aGlo', L.c);
    this.index(l);
  }

  /** Triangles of one grid, without the part covered by the finer grid or by the city. Returns its centre. */
  private index(l: number): number {
    const L = this.lv[l];
    if (L.cx > 1e11) return L.cx;
    const c = C0 * 2 ** l, x0 = L.cx - (N / 2) * c, z0 = L.cz - (N / 2) * c, I = l ? this.lv[l - 1] : null, r = (N / 4) * c, idx: number[] = [];
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const x = x0 + (i + 0.5) * c, z = z0 + (j + 0.5) * c;
      if (I && Math.abs(x - I.cx) < r && Math.abs(z - I.cz) < r) continue;
      if (this.patch && Math.abs(x) < HALF && Math.abs(z) < HALF) continue;
      const a = j * V + i, b = a + 1, d = a + V, e = d + 1;
      idx.push(a, b, d, b, e, d);
    }
    L.mesh.setIndices(idx.length ? idx : [0, 0, 0], V * V, true);
    return L.cx;
  }

  /** Keeps a 2,000 km wide satellite picture around the aircraft. */
  private picture(x: number, z: number) {
    const F = this.frame, S = GLOBE, c = clamp(Math.round((F.lonAt(x) - S.lon0) / S.tile) - 2, 0, S.cols - 4), r = clamp(Math.round((S.lat1 - F.latAt(z)) / S.tile) - 2, 0, S.rows - 4);
    if (this.missing && performance.now() - this.drawnAt < 500) return;
    if (this.block[0] === r && this.block[1] === c && !this.missing) return;
    // Do not redraw while hovering on the boundary between two blocks
    const u = (F.lonAt(x) - S.lon0) / S.tile - this.block[1], v = (S.lat1 - F.latAt(z)) / S.tile - this.block[0];
    if (!this.missing && u > 1.2 && u < 2.8 && v > 1.2 && v < 2.8) return;
    this.missing = false;
    this.drawnAt = performance.now();
    this.block = [r, c];
    const g = this.near.getContext() as unknown as CanvasRenderingContext2D, W = this.globe.world, s = PX / 4;
    for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) {
      const t = this.globe.tile(r + j, c + i, () => { this.missing = true; });
      if (t) g.drawImage(t, i * s, j * s, s, s);
      else g.drawImage(W, ((c + i) / S.cols) * W.width, ((r + j) / S.rows) * W.height, W.width / S.cols, W.height / S.rows, i * s, j * s, s, s);
    }
    this.near.update(true);
    this.span.k = (S.lat1 - S.lat0) / SPAN;
    this.span.u0 = (c * S.tile) / (S.lon1 - S.lon0);
    this.span.v0 = (S.lat1 - (r + 4) * S.tile - S.lat0) / (S.lat1 - S.lat0);
  }

  dispose() {
    for (const l of this.lv) l.mesh.dispose();
    this.near.dispose();
    this.far.dispose();
    void this.scene;
  }
}
