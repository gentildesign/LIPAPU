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
import { Lands, type Town } from './Lands';
import { TownBlocks } from './TownBlocks';

const N = 64, V = N + 1, LEVELS = 6, C0 = 1024, SPAN = 18, PX = 2048, HALF = 32768, TOWNS = 8;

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
  /** Largest looking towns around: x, z, radius, seed. */
  private towns: [number, number, number, number][] = [];
  private townsAt = [1e12, 1e12];
  private blocks: TownBlocks;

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
    this.blocks = new TownBlocks(scene, mats, (x, z) => this.ground(x, z));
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
      uniforms: ['gE', 'gS', 'gM', ...Array.from({ length: TOWNS }, (_, i) => 'gT' + i)],
      bind: (set) => { set('gE', this.eye.x, this.eye.y, this.eye.z, this.frame.level); set('gS', this.span.u0, this.span.v0, this.span.k, 0); set('gM', atmo.wetness, atmo.time === 'night' ? 1 : 0, 0, 0); for (let i = 0; i < TOWNS; i++) { const t = this.towns[i]; set('gT' + i, t?.[0] ?? 0, t?.[1] ?? 0, t?.[2] ?? 0, t?.[3] ?? 0); } },
      vertexWorld: 'float gd = max(0., distance(worldPos.xz, gE.xz)-42000.); worldPos.y -= gd*gd/12742000.;',
      vertex: 'vGlo=aGlo;',
      functions: `${NOISE}
        // How built-up a point is, with the direction of the streets
        void town(vec4 t, vec2 w, inout float u, inout float a){ if (t.z < 1.) return; vec2 q = w-t.xy; float d = length(q)/t.z; if (d > 1.5) return; float b = 1.-smoothstep(0.42,1.12, d+(sn2(w*2.6/t.z+t.w)-0.5)*0.75+(sn2(w*9./t.z+t.w)-0.5)*0.3); if (b > u) { u = b; a = t.w; } }`,
      surface: `{
        vec2 w = vPositionW.xz; float dist = length(vPositionW - vEyePosition.xyz);
        vec2 q = (vAlbedoUV - gS.xy)*vec2(gS.z*0.75, gS.z); float inn = smoothstep(0.,0.03,min(min(q.x,1.-q.x),min(q.y,1.-q.y)));
        vec3 c = mix(surfaceAlbedo, toLin(texture2D(gNear, q).rgb), inn);
        float sea = smoothstep(0.004, 0.03, c.b - max(c.r, c.g*0.92)) * (1.-vGlo.a);
        // The satellite sees through a blue veil: give the land back its warmth, forests most of all
        float gd = max(0., distance(w, gE.xz)-42000.), elev = vPositionW.y+gE.w+gd*gd/12742000.;
        float lum = dot(c, vec3(0.3,0.59,0.11)); sea = max(sea, smoothstep(5.,1.,elev)*smoothstep(0.055,0.03,lum)*(1.-vGlo.a)); float dry = 1.-smoothstep(0.1,0.45,sea);
        float veg = smoothstep(0.0,0.02,c.g-c.r*0.97)*smoothstep(0.12,0.05,lum);
        c = mix(c*vec3(1.12,1.05,0.9), vec3(0.046,0.076,0.018)+c*vec3(1.4,1.6,0.6), veg*(1.-sea));
        // Fields, groves and bare patches too small for the satellite picture
        float n1 = sn2(w*0.0016), n2 = sn2(w*0.0065+7.), n3 = sn2(w*0.031+3.), f = smoothstep(60000.,3000.,dist), mid = smoothstep(150000.,30000.,dist);
        float wide = sn2(w*0.00021+11.)*0.6+sn2(w*0.0007+5.)*0.4;
        float wood = smoothstep(0.50,0.68, n1*0.55+n2*0.45), bare = smoothstep(0.66,0.8, sn2(w*0.0042+31.)*0.6+n3*0.4);
        vec3 land = c * mix(1., 0.72+0.56*wide, mid);
        // Clearings, savanna and gardens open in the forest, darker groves in the savanna
        float open = smoothstep(0.56,0.70, wide*0.55+n1*0.45)*mid; land = mix(land, mix(land*vec3(1.6,1.45,1.2)+vec3(0.018,0.016,0.004), land*vec3(1.12,1.05,0.95), 1.-veg), open*0.75);
        // Streams with their gallery forest, and earth roads: thin level lines of a slow noise
        float vr = sn2(w*0.000085+sn2(w*0.0006)*0.10+3.)-0.5, vd = sn2(w*0.00012+sn2(w*0.0004+2.)*0.05+21.)-0.5, mpp = max(length(dFdx(w)), 0.5)*0.5+max(length(dFdy(w)), 0.5)*0.5;
        // Distance to the line in pixels, so that it keeps a true width near and stays a hair line far away
        float pr = abs(vr)/max(fwidth(vr),1e-7), pd = abs(vd)/max(fwidth(vd),1e-7), wr = (8.+26.*n1)/mpp+0.35, wd = 4.5/mpp+0.3, green = smoothstep(0.10,0.55,veg+wood*0.3)*dry;
        land = mix(land, land*vec3(0.6,0.76,0.52), (1.-smoothstep(wr*2.,wr*4.+2.,pr))*green*0.7*mid);
        land = mix(land, vec3(0.062,0.062,0.044), (1.-smoothstep(wr,wr+1.,pr))*green*0.85*smoothstep(90000.,30000.,dist));
        land = mix(land, vec3(0.30,0.155,0.08), (1.-smoothstep(wd,wd+1.,pd))*dry*0.6*smoothstep(45000.,9000.,dist));
        land = mix(land, vGlo.rgb, vGlo.a);
        // Hamlets along the roads
        vec2 hc = floor(w/2600.); float hh = sh21(hc+17.); vec2 ho = (hc+vec2(0.3+0.4*sh21(hc+3.),0.3+0.4*sh21(hc+9.)))*2600.; float ham = dry*step(0.80,hh)*smoothstep(330.,120.,length(w-ho)+(n3-0.5)*160.)*(1.-vGlo.a)*smoothstep(45000.,12000.,dist);
        land = mix(land, mix(vec3(0.24,0.16,0.10), vec3(0.42,0.40,0.38), step(0.66,sh21(floor(w/22.)))), ham*0.8);
        gEmis += ham*gM.y*(1.-sea)*step(0.86,sh21(floor(w/40.)+5.))*vec3(1.5,0.9,0.4);
        land *= mix(1., 0.82+0.36*n3, f*0.6); land = mix(land, land*vec3(0.62,0.74,0.52), wood*0.5*mix(0.45,1.,f)); land = mix(land, land*vec3(1.45,1.28,1.05), bare*0.5*f);
        float slope = 1.-clamp(normalW.y,0.,1.), rk = smoothstep(0.16,0.42,slope+(n2-0.5)*0.1);
        land = mix(land, toLin(texture2D(dRock, vec2(w.x*0.8-w.y*0.6, vPositionW.y*1.7+w.x*0.21)*0.0023).rgb)*(0.5+0.4*n2), rk*0.7);
        float ub = 0., ua = 0.; town(gT0,w,ub,ua); town(gT1,w,ub,ua); town(gT2,w,ub,ua); town(gT3,w,ub,ua); town(gT4,w,ub,ua); town(gT5,w,ub,ua); town(gT6,w,ub,ua); town(gT7,w,ub,ua);
        if (ub > 0.01) {
          float ca = cos(ua), sa = sin(ua), fade = smoothstep(26000.,5000.,dist); vec2 s = vec2(w.x*ca+w.y*sa, w.y*ca-w.x*sa), bk = s/108., id = floor(bk), fr = fract(bk), ma = abs(fract(s/972.)-0.5)*972.;
          float h = sh21(id+ua), h2 = sh21(floor(s/27.)+ua);
          // Roofs, yards and trees of a block, then the streets between blocks and the avenues
          vec3 roof = h2<0.34?vec3(0.30,0.16,0.10):h2<0.55?vec3(0.40,0.38,0.35):h2<0.72?vec3(0.52,0.50,0.47):h2<0.86?vec3(0.07,0.12,0.04):vec3(0.26,0.19,0.12);
          vec3 mean = mix(vec3(0.27,0.225,0.18), vec3(0.17,0.17,0.10), step(0.8,h));
          vec3 cc = mix(mean*(0.8+0.4*n3), mix(mean, roof, 0.75), smoothstep(9000.,1500.,dist));
          float st = max(smoothstep(0.06,0.03,min(fr.x,1.-fr.x)), smoothstep(0.06,0.03,min(fr.y,1.-fr.y)))*smoothstep(12000.,3000.,dist), av = max(smoothstep(474.,480.,ma.x), smoothstep(474.,480.,ma.y))*smoothstep(40000.,12000.,dist);
          cc = mix(cc, vec3(0.30,0.24,0.18), st*0.7); cc = mix(cc, vec3(0.10,0.10,0.105), av*0.8);
          float dens = smoothstep(0.05,0.55,ub)*(0.72+0.28*step(sh21(id*1.7+ua), 0.35+ub)); land = mix(land, cc, dens*0.92);
          // Street lamps and windows after dark: dots nearby, a warm carpet from high up
          vec2 lp = fract(s/54.)-0.5; float dot1 = smoothstep(0.10,0.02,length(lp))*step(0.35,sh21(floor(s/54.)+3.))*smoothstep(9000.,2500.,dist);
          gEmis += ub*gM.y*(1.-sea)*(dot1*vec3(3.2,2.0,0.95)+(0.10+0.26*av+0.10*h*h)*vec3(1.0,0.60,0.26)*mix(0.35,1.,smoothstep(1500.,9000.,dist)));
        }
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
    this.townsAt = [1e12, 1e12];
    this.blocks.clear();
  }

  /** Picks the towns worth drawing, by how large they look from here. */
  private pick(x: number, y: number, z: number) {
    const L = Lands.now, F = this.frame;
    if (L && Math.hypot(x - this.townsAt[0], z - this.townsAt[1]) > 3000) {
      this.townsAt = [x, z];
      const own = (tx: number, tz: number, r: number) => !!this.patch && Math.abs(tx) < HALF + r * 0.4 && Math.abs(tz) < HALF + r * 0.4;
      const all = L.near(F.ll(x, z), 340).map(([t]) => ({ t, x: F.x(t.lon), z: F.z(t.lat) })).filter((q) => !own(q.x, q.z, q.t.r));
      const size = (q: { t: Town; x: number; z: number }) => q.t.r / (q.t.r + Math.hypot(q.x - x, q.z - z));
      all.sort((a, b) => size(b) - size(a));
      this.towns = all.slice(0, TOWNS).map((q) => [q.x, q.z, q.t.r, q.t.seed]);
      this.blocks.want(all.filter((q) => !q.t.play && Math.hypot(q.x - x, q.z - z) < q.t.r + 42000).slice(0, 3));
    }
    this.blocks.update(y);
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
    this.pick(x, y, z);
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
    this.blocks.clear();
    this.near.dispose();
    this.far.dispose();
    void this.scene;
  }
}
