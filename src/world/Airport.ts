import { settle, sheetScale } from '@/engine/canvas';
import type { Scene } from '@babylonjs/core/scene';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import type { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { Kit, type V3 } from '@/engine/Geo';
import { NOISE, type Materials } from '@/engine/Materials';
import { SurfacePlugin } from '@/engine/SurfacePlugin';
import { atmo } from '@/weather/atmosphere';
import { headingOf } from '@/core/math';
import { earclip } from './Buildings';
import { GlowBatch } from './GlowPoints';
import { RoadNetwork, type RoadSpec } from './RoadNetwork';

type P2 = [number, number];
export interface AirportDef {
  icao: string;
  name: string;
  y: number;
  runways: { n: string; a: P2; b: P2; width: number; dirt?: boolean }[];
  taxi: P2[][];
  aprons: P2[][];
  terminals: P2[][];
  hangars: P2[][];
  stands: P2[][];
  /** Painted on the terminal. */
  sign: string;
}

export interface Stand {
  x: number;
  z: number;
  heading: number;
  node: number;
}

export interface RunwayEnd {
  name: string;
  /** Landing threshold and direction of travel. */
  x: number;
  z: number;
  heading: number;
  length: number;
  width: number;
}

const area = (p: P2[]) => p.reduce((s, a, i) => { const b = p[(i + 1) % p.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0) / 2;
const open = (p: P2[]) => (p.length > 3 && p[0][0] === p[p.length - 1][0] && p[0][1] === p[p.length - 1][1] ? p.slice(0, -1) : p);
const ccw = (p: P2[]) => { const q = open(p); return area(q) < 0 ? [...q].reverse() : q; };
export const inPoly = (p: P2[], x: number, z: number) => { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) if (p[i][1] > z !== p[j][1] > z && x < ((p[j][0] - p[i][0]) * (z - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0]) c = !c; return c; };

/** Runways, taxiways, aprons, terminal, tower, hangars and lighting for one airport. */
export class Airport {
  readonly net: RoadNetwork;
  readonly stands: Stand[] = [];
  readonly ends: RunwayEnd[] = [];
  readonly solids: { x: number; z: number; w: number; d: number; h: number; ang: number; y: number }[] = [];
  readonly cx: number;
  readonly cz: number;
  readonly radius: number;
  private meshes: Mesh[] = [];
  private tex: DynamicTexture[] = [];

  constructor(private scene: Scene, private mats: Materials, readonly def: AirportDef) {
    const r0 = def.runways[0];
    this.cx = (r0.a[0] + r0.b[0]) / 2;
    this.cz = (r0.a[1] + r0.b[1]) / 2;
    this.radius = Math.hypot(r0.b[0] - r0.a[0], r0.b[1] - r0.a[1]) / 2 + 900;
    const spec = (p: P2[], w: number, cls: number): RoadSpec => ({ cls, width: w, lanes: 1, paved: true, oneway: false, name: '', p: p.flat() });
    this.net = new RoadNetwork([...def.taxi.map((p) => spec(p, 23, 3)), ...def.stands.map((p) => spec(p, 18, 4)), ...def.runways.map((r) => spec(runwayLine(def, r), r.width, 5))]);
    for (const r of def.runways) {
      const h = headingOf(r.b[0] - r.a[0], r.b[1] - r.a[1]), L = Math.hypot(r.b[0] - r.a[0], r.b[1] - r.a[1]), [n0, n1] = r.n.split('/');
      this.ends.push({ name: n0, x: r.a[0], z: r.a[1], heading: h, length: L, width: r.width }, { name: n1, x: r.b[0], z: r.b[1], heading: h + Math.PI, length: L, width: r.width });
    }
    for (const s of this.net.roads) {
      if (s.cls !== 4) continue;
      const m = s.n.length, d0 = this.net.degree(s.n[0]), d1 = this.net.degree(s.n[m - 1]);
      const rev = d0 < d1, e = rev ? 0 : m - 1, q = rev ? 1 : m - 2;
      const x = s.p[e * 2], z = s.p[e * 2 + 1];
      if (s.length < 25 || this.stands.some((o) => Math.hypot(o.x - x, o.z - z) < 34)) continue;
      this.stands.push({ x, z, heading: headingOf(x - s.p[q * 2], z - s.p[q * 2 + 1]), node: s.n[e] });
    }
    this.surfaces();
    this.structures();
    this.lights();
  }

  show(on: boolean) {
    for (const m of this.meshes) m.setEnabled(on);
  }

  /** Waypoints from a position to the holding point of a runway end. */
  taxiRoute(x: number, z: number, end: RunwayEnd): { x: number; z: number }[] {
    const from = this.net.nearestNode(x, z, 5, 900);
    let best = -1, bd = 1e9;
    for (const r of this.net.roads) if (r.cls === 5) for (const n of r.n) { const d = Math.hypot(this.net.nx[n] - end.x, this.net.nz[n] - end.z); if (this.net.degree(n) > 2 && d < bd) { bd = d; best = n; } }
    if (best < 0) best = this.net.nearestNode(end.x, end.z, 5, 900);
    const p = from >= 0 && best >= 0 ? this.net.route(from, best, 5) : null;
    const out = (p ?? []).map((n) => ({ x: this.net.nx[n], z: this.net.nz[n] }));
    return out.length ? out : [{ x: end.x, z: end.z }];
  }

  /** Ways from a runway to the stands: the next exit ahead is preferred, turning back costs a detour. */
  waysIn(x: number, z: number, heading: number): (st: Stand) => { x: number; z: number }[] | null {
    const N = this.net, sn = Math.sin(heading), cs = Math.cos(heading), out: [number, number][] = [], far: [number, number][] = [], seen = new Set<number>();
    for (const r of N.roads) if (r.cls === 5) for (const n of r.n) {
      if (seen.has(n) || N.degree(n) < 3) continue;
      seen.add(n);
      const dx = N.nx[n] - x, dz = N.nz[n] - z, ahead = dx * sn + dz * cs;
      (Math.abs(dx * cs - dz * sn) < 45 ? out : far).push([n, Math.hypot(dx, dz) + (ahead < 25 ? 900 : 0)]);
    }
    const way = N.tree(out.length ? out : far);
    return (st) => { const r = way(st.node); return r && r.length > 1 ? [{ x, z }, ...r.map((n) => ({ x: N.nx[n], z: N.nz[n] }))] : null; };
  }
  /** Room beside a taxi route, metres to the nearest wall; the last metres in front of a terminal are left out. */
  room(p: { x: number; z: number }[], skip = 40): number {
    let left = 0, best = 1e9;
    for (let i = 1; i < p.length; i++) left += Math.hypot(p[i].x - p[i - 1].x, p[i].z - p[i - 1].z);
    for (let i = 1; i < p.length; i++) {
      const a = p[i - 1], b = p[i], l = Math.hypot(b.x - a.x, b.z - a.z), n = Math.ceil(l / 9) || 1;
      for (let k = 0; k < n && left - (l * k) / n > skip; k++) {
        const x = a.x + ((b.x - a.x) * k) / n, z = a.z + ((b.z - a.z) * k) / n;
        for (const s of this.solids) {
          const dx = x - s.x, dz = z - s.z, lim = best + (s.w + s.d) / 2;
          if (dx * dx + dz * dz > lim * lim) continue;
          const c = Math.cos(s.ang), q = Math.sin(s.ang);
          best = Math.min(best, Math.hypot(Math.max(0, Math.abs(dx * c + dz * q) - s.w / 2), Math.max(0, Math.abs(dz * c - dx * q) - s.d / 2)));
        }
      }
      left -= l;
    }
    return best;
  }
  /** Best stand among those the taxiways really reach, with room for the wings, about a kilometre from a point. */
  bestStand(x: number, z: number, span: number, way: (s: Stand) => { x: number; z: number }[] | null): { stand: Stand; way: { x: number; z: number }[] } | null {
    let best: { stand: Stand; way: { x: number; z: number }[] } | null = null, room = -1;
    // On a small field the stands in front of the terminal come first
    const T = this.def.runways[0].width > 32 ? null : [...this.def.terminals].sort((a, b) => Math.abs(area(open(b))) - Math.abs(area(open(a))))[0], tx = T ? T.reduce((q, p) => q + p[0], 0) / T.length : 0, tz = T ? T.reduce((q, p) => q + p[1], 0) / T.length : 0;
    const near = (s: Stand) => (T ? Math.hypot(s.x - tx, s.z - tz) : Math.abs(Math.hypot(s.x - x, s.z - z) - 1100));
    for (const stand of [...this.stands].sort((p, q) => near(p) - near(q)).slice(0, 90)) {
      const w = way(stand);
      if (!w || w.length < 2) continue;
      const r = Math.min(this.room(w), span * 0.55 + 2);
      if (r > room + 0.5) { room = r; best = { stand, way: w }; }
      if (r >= span * 0.55 + 2) break;
    }
    return best;
  }

  contains(x: number, z: number) {
    return Math.hypot(x - this.cx, z - this.cz) < this.radius;
  }

  private surfaces() {
    const p: number[] = [], n: number[] = [], a: number[] = [], b: number[] = [], i: number[] = [], { def } = this;
    const strip = (line: P2[], hw: number, y: number, mode: number, id: number) => {
      const L: number[] = [0];
      for (let k = 1; k < line.length; k++) L.push(L[k - 1] + Math.hypot(line[k][0] - line[k - 1][0], line[k][1] - line[k - 1][1]));
      const total = L[L.length - 1];
      line.forEach((q, k) => {
        const u = line[Math.max(0, k - 1)], v = line[Math.min(line.length - 1, k + 1)], l = Math.hypot(v[0] - u[0], v[1] - u[1]) || 1, nx = (v[1] - u[1]) / l, nz = -(v[0] - u[0]) / l, q0 = p.length / 3;
        for (const s of [-1, 0, 1]) { p.push(q[0] + nx * hw * s, y, q[1] + nz * hw * s); n.push(0, 1, 0); a.push(s * hw, L[k], hw, total); b.push(mode, id, 0, 0); }
        if (k) for (const o of [0, 1]) i.push(q0 - 3 + o, q0 - 2 + o, q0 + 1 + o, q0 - 3 + o, q0 + 1 + o, q0 + o);
      });
    };
    const poly = (pl: P2[], y: number, mode: number) => {
      const c = ccw(pl), t = earclip(c.flat()), q0 = p.length / 3;
      for (const q of c) { p.push(q[0], y, q[1]); n.push(0, 1, 0); a.push(q[0], q[1], 0, 0); b.push(mode, 0, 0, 0); }
      for (const k of t) i.push(q0 + k);
    };
    for (const pl of def.aprons) poly(pl, def.y + 0.03, 2);
    for (const l of def.stands) strip(l, 0.6, def.y + 0.06, 3, 0);
    for (const l of def.taxi) strip(smooth(l), 11.5, def.y + 0.045, 1, 0);
    def.runways.forEach((r, k) => {
      const h = headingOf(r.b[0] - r.a[0], r.b[1] - r.a[1]), s = Math.sin(h), c = Math.cos(h);
      strip([[r.a[0] - s * 60, r.a[1] - c * 60], [r.b[0] + s * 60, r.b[1] + c * 60]], r.width / 2 + 7.5, def.y + 0.05, 4, k);
      strip([r.a, [(r.a[0] + r.b[0]) / 2, (r.a[1] + r.b[1]) / 2], r.b], r.width / 2, def.y + 0.07, r.dirt ? 5 : 0, k);
    });
    const m = new Mesh('airportSurface', this.scene), d = new VertexData(), e = this.scene.getEngine();
    d.positions = p; d.normals = n; d.indices = i;
    d.applyToMesh(m);
    m.setVerticesBuffer(new VertexBuffer(e, new Float32Array(a), 'aRoad', false, false, 4));
    m.setVerticesBuffer(new VertexBuffer(e, new Float32Array(b), 'aRoad2', false, false, 4));
    m.material = this.material();
    m.receiveShadows = true;
    m.isPickable = false;
    m.freezeWorldMatrix();
    this.meshes.push(m);
  }

  private material(): PBRMaterial {
    const q = sheetScale(), digits = new DynamicTexture('rwyDigits', { width: 2048 * q, height: 512 * q }, this.scene, true, Texture.TRILINEAR_SAMPLINGMODE);
    this.tex.push(digits);
    const c = digits.getContext() as unknown as CanvasRenderingContext2D;
    c.scale(q, q);
    c.fillStyle = '#000';
    c.fillRect(0, 0, 2048, 512);
    c.fillStyle = '#fff';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.font = '900 230px "Arial Narrow", Arial, sans-serif';
    this.def.runways.slice(0, 4).flatMap((r) => r.n.split('/')).forEach((t, k) => { const L = t.replace(/\d/g, ''), x = 256 + (k % 4) * 512, y = k < 4 ? 0 : 256; c.fillText(t.replace(/[LRC]/, ''), L ? x - 70 : x, y + 138, 230); if (L) c.fillText(L, x + 120, y + 138, 130); });
    settle(digits);
    const mat = this.mats.pbr('airport_' + this.def.icao + '@' + this.def.icao, '#ffffff', 0.9, 0, (m) => { m.specularIntensity = 0.5; m.backFaceCulling = false; });
    const asp = this.mats.texture('asphalt'), con = this.mats.texture('concrete');
    new SurfacePlugin(mat, {
      name: 'airport',
      attributes: { aRoad: 'vec4', aRoad2: 'vec4' },
      varyings: ['vec4 vRoad', 'vec4 vRoad2'],
      samplers: { rAsphalt: () => asp, rCon: () => con, rDigits: () => digits },
      uniforms: ['rP'],
      vertex: 'vRoad=aRoad; vRoad2=aRoad2;',
      functions: `${NOISE}
      float bar(float x,float a,float b,float e){ return smoothstep(a-e,a+e,x)*smoothstep(b+e,b-e,x); }`,
      bind: (set) => set('rP', atmo.wetness, atmo.night, 0, 0),
      surface: `{
        float dist=length(vPositionW-vEyePosition.xyz); vec2 w=vPositionW.xz; float mode=floor(vRoad2.x+0.5); float u=vRoad.x, v=vRoad.y, hw=vRoad.z, len=vRoad.w;
        float n1=sn2(w*0.09), n2=sn2(w*0.021+3.); float al=dot(toLin(texture2D(rAsphalt,w*0.2).rgb),vec3(0.33))/0.1; al=mix(1.,clamp(al,0.4,1.8),1.-smoothstep(50.,400.,dist));
        vec3 c=vec3(0.085,0.084,0.082)*mix(0.8,1.2,n2)*al; float white=0.; float yel=0.; vec2 e=max(vec2(fwidth(u),fwidth(v)),vec2(0.01))*0.7;
        if(mode<0.5){
          float d=min(v,len-v); float uu = v<len*0.5?u:-u; float rub=exp(-pow((d-420.)/260.,2.))*exp(-pow((abs(u)-4.)/5.,2.))*(0.6+0.4*sn2(vec2(u*2.,v*0.01))); c*=1.-0.62*rub; c*=mix(1.,0.86,bar(abs(fract(u/7.5)-0.5),0.49,0.51,0.01));
          float k=hw/30.;
          white=max(white, bar(abs(u),hw-1.6,hw-0.7,e.x));
          float inC=step(d,1e6)*step(75.,d); white=max(white, bar(abs(u),-1.,0.45,e.x)*bar(mod(v,50.),0.,30.,e.y)*inC);
          white=max(white, bar(d,6.,36.,e.y)*bar(mod(abs(u)-1.8,3.6),0.,1.8,e.x)*step(abs(u),hw-2.4)*step(1.7,abs(u)));
          white=max(white, bar(d,400.,455.,e.y)*bar(abs(u),9.*k,(9.+7.*k)*1.,e.x));
          for(int i=0;i<4;i++){ float q=float(i); float at=150.+q*150.+(q>1.5?150.:0.); float cnt=3.-min(q,2.); white=max(white, bar(d,at,at+22.5,e.y)*bar(abs(u),9.*k,9.*k+cnt*2.6,e.x)*bar(mod(abs(u)-9.*k,2.6),0.,1.8,e.x)); }
          float id=vRoad2.y*2.+(v<len*0.5?0.:1.); vec2 q=vec2(uu/32.+0.5,(d-44.)/18.); if(q.x>0.&&q.x<1.&&q.y>0.&&q.y<1.) white=max(white, smoothstep(0.3,0.6,texture2D(rDigits, vec2((mod(id,4.)+q.x)*0.25, (id>3.5?0.:0.5)+q.y*0.5)).r));
        } else if(mode<1.5){ yel=bar(abs(u),-1.,0.14,e.x); yel=max(yel, bar(abs(u),hw-1.1,hw-0.95,e.x)+bar(abs(u),hw-0.75,hw-0.6,e.x)); c*=1.05; }
        else if(mode<2.5){ vec3 t=toLin(texture2D(rCon,w*0.12).rgb); c=vec3(0.30,0.29,0.27)*clamp(dot(t,vec3(0.33))/0.27,0.6,1.4)*mix(0.86,1.05,n2*0.5+n1*0.5)*mix(0.94,1.04,sh21(floor(w/7.))); vec2 j=abs(fract(w/7.)-0.5); float jt=smoothstep(0.492,0.499,max(j.x,j.y))*(1.-smoothstep(80.,300.,dist)); c*=1.-0.45*jt; float oil=smoothstep(0.66,0.95,sn2(w*0.31)*0.6+sn2(w*1.3)*0.4); c*=1.-0.3*oil; }
        else if(mode<3.5){ yel=1.; if(abs(u)>0.12) discard; }
        else if(mode>4.5){ vec3 s=vec3(0.30,0.17,0.09)*mix(0.75,1.15,n2)*mix(0.85,1.1,n1); c=mix(s,s*0.72,exp(-pow((abs(u)-3.)/2.2,2.))*0.6); white=bar(abs(u),hw-1.2,hw-0.5,e.x)*step(0.5,fract(v/60.))*0.8; }
        else { c*=0.72; yel=bar(mod(v+u,30.),0.,2.2,max(e.x,e.y))*step(min(v,len-v),58.)*0.9; }
        float wear=mix(0.55,1.,smoothstep(0.2,0.6,sn2(w*0.7)*0.5+n1*0.5));
        c=mix(c,vec3(0.72),white*wear*0.92); c=mix(c,vec3(0.74,0.43,0.03),yel*wear*0.9);
        float pud=rP.x*smoothstep(0.5,0.68,n1*0.5+n2*0.5); c*=mix(1.,0.55,rP.x*0.8)*mix(1.,0.6,pud);
        surfaceAlbedo=c; gRough=mix(0.9,mix(0.38,0.05,pud),rP.x); gMetal=0.;
      }`,
    });
    return mat;
  }

  private structures() {
    const { def } = this, y = def.y, K = new Kit();
    const wall = (g: string, pl: P2[], y0: number, y1: number) => { const c = ccw(pl); c.forEach((a, k) => { const b = c[(k + 1) % c.length]; K.to(g).quad([a[0], y0, a[1]], [b[0], y0, b[1]], [b[0], y1, b[1]], [a[0], y1, a[1]], [b[1] - a[1], 0, a[0] - b[0]]); }); };
    const lid = (g: string, pl: P2[], yy: number) => { const c = ccw(pl), t = earclip(c.flat()); for (let k = 0; k < t.length; k += 3) K.to(g).triFlat([c[t[k]][0], yy, c[t[k]][1]], [c[t[k + 1]][0], yy, c[t[k + 1]][1]], [c[t[k + 2]][0], yy, c[t[k + 2]][1]], [0, 1, 0]); };
    const grow = (pl: P2[], o: number): P2[] => { const c = ccw(pl); return c.map((q, k) => { const a = c[(k + c.length - 1) % c.length], b = c[(k + 1) % c.length], l1 = Math.hypot(q[0] - a[0], q[1] - a[1]) || 1, l2 = Math.hypot(b[0] - q[0], b[1] - q[1]) || 1, nx = (q[1] - a[1]) / l1 + (b[1] - q[1]) / l2, nz = -(q[0] - a[0]) / l1 - (b[0] - q[0]) / l2, l = Math.hypot(nx, nz) || 1; return [q[0] + (nx / l) * o, q[1] + (nz / l) * o] as P2; }); };
    /** Rectangle around a hall, along its longest wall. */
    const frame = (pl: P2[]) => {
      const c = ccw(pl);
      let l = 0, ux = 1, uz = 0;
      c.forEach((a, k) => { const b = c[(k + 1) % c.length], q = Math.hypot(b[0] - a[0], b[1] - a[1]); if (q > l) { l = q; ux = (b[0] - a[0]) / q; uz = (b[1] - a[1]) / q; } });
      const U = c.map((q) => q[0] * ux + q[1] * uz), V = c.map((q) => -q[0] * uz + q[1] * ux), u0 = Math.min(...U), u1 = Math.max(...U), v0 = Math.min(...V), v1 = Math.max(...V), um = (u0 + u1) / 2, vm = (v0 + v1) / 2;
      return { hu: (u1 - u0) / 2, hv: (v1 - v0) / 2, rot: headingOf(ux, uz), fill: Math.abs(area(c)) / Math.max(1, (u1 - u0) * (v1 - v0)), at: (u: number, yy: number, v: number): V3 => [(um + u) * ux - (vm + v) * uz, yy, (um + u) * uz + (vm + v) * ux] };
    };
    const main = [...def.terminals].sort((a, b) => Math.abs(area(open(b))) - Math.abs(area(open(a))))[0];
    let mainH = 13;
    for (const t of def.terminals) {
      const big = t === main, h = big ? (Math.abs(area(open(t))) > 3000 ? 13 : 8) : 7;
      if (big) mainH = h;
      wall('white', t, y - 0.5, y + 1);
      wall('termGlass', grow(t, -0.15), y + 1, y + h - 1.4);
      wall('white', t, y + h - 1.4, y + h);
      lid('roofGrey', t, y + h - 0.6);
      const o = grow(t, big ? 3.2 : 1.4);
      wall('blue', o, y + h, y + h + 0.9);
      lid('roofGrey', o, y + h + 0.9);
      lid('white', o, y + h);
      // Plant and rooflights
      const F = frame(t), roofY = y + h + 0.9;
      if (F.hv > 5) for (let u = -F.hu + 7, k = 0; u < F.hu - 5; u += 7.5, k++) {
        const g = F.at(u, roofY, 0);
        if ([[-3.6, 0], [3.6, 0], [0, 2], [0, -2]].every(([a, b]) => { const q = F.at(u + a, 0, b); return inPoly(t, q[0], q[2]); })) { K.to('termGlass').box(g[0], roofY, g[2], Math.min(3.4, F.hv * 0.4), 0.75, 5.6, F.rot); K.to('white').box(g[0], roofY + 0.75, g[2], Math.min(3.8, F.hv * 0.45), 0.12, 6, F.rot); }
        if (k % 3 === 1) for (const s of [-1, 1]) { const q = F.at(u, roofY, s * F.hv * 0.58); if (inPoly(t, q[0], q[2])) { K.to('metal').box(q[0], roofY, q[2], 2.2, 1.5, 3.4, F.rot); K.to('white').cyl(q[0], roofY + 1.5, q[2], 0.8, 0.25, 12); } }
      }
      const c = ccw(t);
      c.forEach((a, k) => {
        const b = c[(k + 1) % c.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.floor(L / 3);
        for (let q = 0; q <= n; q++) { const f = n ? q / n : 0; K.to('white').box(a[0] + (b[0] - a[0]) * f, y, a[1] + (b[1] - a[1]) * f, 0.22, h, 0.22, 0, 15); }
        if (L > 6) { const e = headingOf(b[0] - a[0], b[1] - a[1]); this.solids.push({ x: (a[0] + b[0]) / 2, z: (a[1] + b[1]) / 2, w: L, d: 0.8, h, ang: Math.PI / 2 - e, y }); }
      });
    }
    for (const t of def.hangars) {
      const c = ccw(t), h = Math.min(16, 6 + Math.sqrt(Math.abs(area(c))) * 0.14);
      wall('hangar', c, y - 0.5, y + h);
      const F = frame(t);
      if (F.fill > 0.86) {
        // Barrel roof with translucent bays, closed at both ends
        const N = 10, rise = Math.min(6, F.hv * 0.26), bays = Math.max(1, Math.round(F.hu / 3)), P = (u: number, k: number): V3 => { const v = -1 + (2 * k) / N; return F.at(u, y + h - 0.1 + rise * (1 - v * v), v * (F.hv + 0.6)); };
        for (let b = 0; b < bays; b++) { const u0 = -F.hu - 0.6 + ((2 * F.hu + 1.2) * b) / bays, u1 = u0 + (2 * F.hu + 1.2) / bays; for (let k = 0; k < N; k++) { const v = -1 + (2 * k + 1) / N, up = Math.hypot(rise * 2 * v, F.hv), nv = (rise * 2 * v) / up, o = F.at(0, 0, 0), e = F.at(0, 0, 1); K.to(b % 4 === 2 && k > 0 && k < N - 1 ? 'sky' : b % 2 ? 'roofGrey' : 'roofB').quad(P(u0, k), P(u1, k), P(u1, k + 1), P(u0, k + 1), [(e[0] - o[0]) * nv, F.hv / up, (e[2] - o[2]) * nv]); } }
        for (const s of [-1, 1]) for (let k = 0; k < N; k++) { const a = P(s * F.hu, k), b = P(s * F.hu, k + 1), o = F.at(0, 0, 0), e = F.at(s, 0, 0), n: V3 = [e[0] - o[0], 0, e[2] - o[2]]; K.to('hangar').quad([a[0], y + h - 0.2, a[2]], [b[0], y + h - 0.2, b[2]], b, a, n); }
      } else lid('roofGrey', grow(c, 0.6), y + h);
      // Portal frames show through the cladding
      c.forEach((a, k) => { const b = c[(k + 1) % c.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.floor(l / 6); for (let q = 1; q < n; q++) K.to('metal').box(a[0] + ((b[0] - a[0]) * q) / n, y, a[1] + ((b[1] - a[1]) * q) / n, 0.34, h - 0.9, 0.34, headingOf(b[0] - a[0], b[1] - a[1])); });
      wall('blue', grow(c, 0.6), y + h - 0.9, y + h + 0.02);
      let L = 0, k0 = 0;
      c.forEach((a, k) => { const b = c[(k + 1) % c.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (l > L) { L = l; k0 = k; } if (l > 3) this.solids.push({ x: (a[0] + b[0]) / 2, z: (a[1] + b[1]) / 2, w: l, d: 0.8, h, ang: Math.atan2(b[1] - a[1], b[0] - a[0]), y }); });
      const a = c[k0], b = c[(k0 + 1) % c.length], nx = (b[1] - a[1]) / L, nz = -(b[0] - a[0]) / L;
      for (let q = 0; q < 6; q++) { const f = 0.14 + q * 0.12, g = f + 0.115; K.to('door').quad([a[0] + (b[0] - a[0]) * f + nx * 0.1, y, a[1] + (b[1] - a[1]) * f + nz * 0.1], [a[0] + (b[0] - a[0]) * g + nx * 0.1, y, a[1] + (b[1] - a[1]) * g + nz * 0.1], [a[0] + (b[0] - a[0]) * g + nx * 0.1, y + h * 0.78, a[1] + (b[1] - a[1]) * g + nz * 0.1], [a[0] + (b[0] - a[0]) * f + nx * 0.1, y + h * 0.78, a[1] + (b[1] - a[1]) * f + nz * 0.1], [nx, 0, nz]); }
    }
    // Control tower beside the terminal
    const r = def.runways[0], h0 = headingOf(r.b[0] - r.a[0], r.b[1] - r.a[1]);
    if (main) {
      const c = ccw(main), mx = c.reduce((s, q) => s + q[0], 0) / c.length, mz = c.reduce((s, q) => s + q[1], 0) / c.length;
      let ext = 0;
      for (const q of c) ext = Math.max(ext, Math.abs((q[0] - mx) * Math.sin(h0) + (q[1] - mz) * Math.cos(h0)));
      const x = mx + Math.sin(h0) * (ext + 38), z = mz + Math.cos(h0) * (ext + 38);
      const z0 = def.runways[0].width > 32 ? 0 : 16, Y = y - z0;
      K.to('white').lathe([[3.4, z0 - 0.5], [2.9, 30], [5.6, 34], [5.6, 34.6]], x, z, 20, Y);
      K.to('termGlass').lathe([[5.3, 34.6], [6.3, 38.4]], x, z, 12, Y);
      K.to('blue').lathe([[6.3, 38.4], [6.9, 38.5], [6.9, 39.3], [2, 40], [0, 40]], x, z, 20, Y);
      for (let k = 0; k < 12; k++) { const a = (k / 12) * 6.283; K.to('white').beam([x + 5.35 * Math.cos(a), Y + 34.6, z + 5.35 * Math.sin(a)], [x + 6.35 * Math.cos(a), Y + 38.4, z + 6.35 * Math.sin(a)], 0.16); }
      K.to('white').cyl(x, Y + 40, z, 0.12, 9, 6);
      this.solids.push({ x, z, w: 6.4, d: 6.4, h: 40 - z0, ang: 0, y });
      this.tower = { x, z, y: Y + 49 };
      // Name on the landside face
      const side = Math.sign((r.a[0] - mx) * Math.cos(h0) - (r.a[1] - mz) * Math.sin(h0)) || 1;
      let dep = 0;
      for (const q of c) dep = Math.max(dep, ((q[0] - mx) * Math.cos(h0) - (q[1] - mz) * Math.sin(h0)) * side);
      this.nameBoard(mx + Math.cos(h0) * side * (dep + 3.5), y + mainH + 2.4, mz - Math.sin(h0) * side * (dep + 3.5), h0, side);
    }
    // Floodlight masts, windsock and ground vehicles
    const G = new GlowBatch();
    for (const pl of def.aprons) {
      const c = ccw(pl);
      if (Math.abs(area(c)) < 6000) continue;
      let acc = 0;
      c.forEach((a, k) => {
        const b = c[(k + 1) % c.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
        for (; acc < L; acc += 110) {
          const f = acc / L, x = a[0] + (b[0] - a[0]) * f, z = a[1] + (b[1] - a[1]) * f, near = this.net.nearest(x, z, 24);
          if (near) continue;
          K.to('metal').cyl(x, y, z, 0.28, 22, 8, 0.16);
          K.to('metal').box(x, y + 21.6, z, 3.4, 0.5, 0.9);
          K.to('lampOn').box(x, y + 21.4, z, 3.1, 0.2, 0.7);
          for (const o of [-1, 0, 1]) G.add(x + o, y + 21.3, z, 1, 0.93, 0.8, 1.1);
          this.solids.push({ x, z, w: 0.7, d: 0.7, h: 22, ang: 0, y });
        }
        acc -= L;
      });
    }
    const s = Math.sin(h0), co = Math.cos(h0), wx = r.a[0] + s * 380 + co * (r.width / 2 + 60), wz = r.a[1] + co * 380 - s * (r.width / 2 + 60);
    K.to('metal').cyl(wx, y, wz, 0.08, 7, 8);
    const wd = Math.atan2(atmo.wind.x, atmo.wind.z);
    for (let k = 0; k < 5; k++) K.to(k % 2 ? 'white' : 'orange').drum([wx + Math.sin(wd) * k * 0.7, y + 6.9 - k * 0.06, wz + Math.cos(wd) * k * 0.7], [wx + Math.sin(wd) * (k + 1) * 0.7, y + 6.84 - k * 0.06, wz + Math.cos(wd) * (k + 1) * 0.7], [[0, 0.42 - k * 0.05], [1, 0.37 - k * 0.05]], 10);
    const M = this.mats;
    this.meshes.push(...K.build('airport', this.scene, (n) => (({
      white: () => M.pbr('apWhite', '#dfe2e2', 0.55), termGlass: () => M.pbr('apGlass', '#1b2a33', 0.06, 0.6, (m) => { m.emissiveColor.set(1, 0.78, 0.48); this.scene.onBeforeRenderObservable.add(() => { m.emissiveIntensity = atmo.night * 0.32; }); }),
      blue: () => M.pbr('apBlue', '#1f4f86', 0.5), roofGrey: () => M.pbr('apRoof', '#8d9294', 0.8), roofB: () => M.pbr('apRoofB', '#9aa1a4', 0.7, 0.15), sky: () => M.pbr('apSky', '#c9d6d8', 0.35), hangar: () => M.pbr('apHangar', '#a9b1b5', 0.6, 0.2), door: () => M.pbr('apDoor', '#5c6c7a', 0.5, 0.3),
      metal: () => M.pbr('apMetal', '#8e9297', 0.45, 0.7), orange: () => M.pbr('apOrange', '#e0581a', 0.8), lampOn: () => M.lamp('apLamp', '#fff0d0', () => 0.4 + atmo.night * 5),
    }) as Record<string, () => PBRMaterial>)[n]()));
    for (const m of this.meshes) { m.receiveShadows = true; m.freezeWorldMatrix(); }
    const g = G.build('apronGlow', this.scene);
    if (g) this.meshes.push(g);
  }
  tower: V3Obj | null = null;

  private nameBoard(x: number, y: number, z: number, h: number, side: number) {
    const W = Math.min(64, this.def.sign.length * 2.2), t = new DynamicTexture('apName', { width: 2048, height: 128 }, this.scene, true), c = t.getContext() as unknown as CanvasRenderingContext2D;
    this.tex.push(t);
    c.fillStyle = '#143a66';
    c.fillRect(0, 0, 2048, 128);
    c.fillStyle = '#fff';
    c.font = '800 88px Arial, sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(this.def.sign, 1024, 68, 1980);
    settle(t);
    const K = new Kit(), g = K.to('s'), ux = Math.sin(h) * side, uz = Math.cos(h) * side, nx = Math.cos(h) * side, nz = -Math.sin(h) * side;
    // Reads left to right for someone standing outside
    g.quad([x - ux * W / 2, y - 1.6, z - uz * W / 2], [x + ux * W / 2, y - 1.6, z + uz * W / 2], [x + ux * W / 2, y + 1.6, z + uz * W / 2], [x - ux * W / 2, y + 1.6, z - uz * W / 2], [nx, 0, nz]);
    g.quad([x + ux * W / 2 - nx * 0.1, y - 1.6, z + uz * W / 2 - nz * 0.1], [x - ux * W / 2 - nx * 0.1, y - 1.6, z - uz * W / 2 - nz * 0.1], [x - ux * W / 2 - nx * 0.1, y + 1.6, z - uz * W / 2 - nz * 0.1], [x + ux * W / 2 - nx * 0.1, y + 1.6, z + uz * W / 2 - nz * 0.1], [-nx, 0, -nz]);
    this.meshes.push(...K.build('apName', this.scene, () => this.mats.pbr('apName@' + this.def.icao, '#ffffff', 0.5, 0, (m) => { m.albedoTexture = t; m.emissiveTexture = t; m.emissiveColor.set(1, 1, 1); this.scene.onBeforeRenderObservable.add(() => { m.emissiveIntensity = atmo.night * 0.8; }); })));
  }

  private lights() {
    const G = new GlowBatch(), y = this.def.y;
    for (const r of this.def.runways) {
      const h = headingOf(r.b[0] - r.a[0], r.b[1] - r.a[1]), s = Math.sin(h), c = Math.cos(h), L = Math.hypot(r.b[0] - r.a[0], r.b[1] - r.a[1]), hw = r.width / 2;
      const at = (d: number, o: number): V3 => [r.a[0] + s * d + c * o, y + 0.45, r.a[1] + c * d - s * o];
      for (let d = 0; d <= L; d += 60) for (const o of [-hw - 1, hw + 1]) { const p = at(d, o), end = d < 600 || d > L - 600; G.add(p[0], p[1], p[2], 1, end ? 0.82 : 0.95, end ? 0.45 : 0.85, 0.34); }
      for (let d = 30; d < L; d += 30) { const p = at(d, 0); G.add(p[0], y + 0.15, p[2], 0.9, 0.95, 1, 0.16); }
      for (const dirn of [1, -1]) {
        const d0 = dirn > 0 ? 0 : L, f: V3 = [-s * dirn, 0.06, -c * dirn], b: V3 = [s * dirn, 0.05, c * dirn];
        for (let o = -hw; o <= hw + 0.1; o += hw / 9) { const p = at(d0 - 2 * dirn, o); G.add(p[0], p[1], p[2], 0.1, 1, 0.35, 0.42, f); G.add(p[0], p[1], p[2], 1, 0.06, 0.04, 0.42, b); }
        // Approach lights with crossbars and a running strobe
        for (let d = 60; d <= 840; d += 60) {
          const p = at(d0 - d * dirn, 0), yy = p[1] + 0.6;
          for (const o of d === 300 || d === 600 ? [-12, -9, -6, -3, -1, 1, 3, 6, 9, 12] : [-1.6, 0, 1.6]) { const q = at(d0 - d * dirn, o); G.add(q[0], yy, q[2], 1, 0.94, 0.8, 0.45, f); }
          G.add(p[0], yy, p[2], 1.8, 1.9, 2.2, 0.8, f, 0.05 + (d / 840) * 0.9);
        }
      }
    }
    for (const r of this.net.roads) if (r.cls === 3) for (let d = 20; d < r.length; d += 45) { const q = this.net.sample(r, d, { x: 0, z: 0, heading: 0, e: 0 }); for (const o of [-12.5, 12.5]) G.add(q.x + Math.cos(q.heading) * o, y + 0.35, q.z - Math.sin(q.heading) * o, 0.08, 0.2, 1, 0.26); }
    if (this.tower) G.add(this.tower.x, this.tower.y, this.tower.z, 1, 0.1, 0.05, 0.8, [0, 0, 0], -0.3);
    const m = G.build('runwayLights', this.scene);
    if (m) this.meshes.push(m);
  }

  /** PAPI slope lamps: number of white lights (0..4) seen from a point on approach to an end. */
  papi(e: RunwayEnd, x: number, y: number, z: number): number {
    const d = -((x - e.x) * Math.sin(e.heading) + (z - e.z) * Math.cos(e.heading)) + 300;
    const a = (Math.atan2(y - this.def.y, Math.max(d, 1)) * 180) / Math.PI;
    return a < 2.5 ? 0 : a < 2.83 ? 1 : a < 3.17 ? 2 : a < 3.5 ? 3 : 4;
  }

  dispose() {
    for (const m of this.meshes) m.dispose();
    this.mats.release(this.def.icao);
    for (const t of this.tex) t.dispose();
  }
}
type V3Obj = { x: number; y: number; z: number };

/** Rounds taxiway corners so that the painted line can be followed by a long aircraft. */
function smooth(l: P2[]): P2[] {
  if (l.length < 3) return l;
  const out: P2[] = [l[0]];
  for (let k = 1; k + 1 < l.length; k++) {
    const a = l[k - 1], b = l[k], c = l[k + 1], la = Math.hypot(b[0] - a[0], b[1] - a[1]), lc = Math.hypot(c[0] - b[0], c[1] - b[1]), r = Math.min(22, la * 0.45, lc * 0.45);
    const p: P2 = [b[0] + ((a[0] - b[0]) / la) * r, b[1] + ((a[1] - b[1]) / la) * r], q: P2 = [b[0] + ((c[0] - b[0]) / lc) * r, b[1] + ((c[1] - b[1]) / lc) * r];
    for (let i = 0; i <= 4; i++) { const t = i / 4, u = 1 - t; out.push([u * u * p[0] + 2 * u * t * b[0] + t * t * q[0], u * u * p[1] + 2 * u * t * b[1] + t * t * q[1]]); }
  }
  out.push(l[l.length - 1]);
  return out;
}

/** Runway centre line with every taxiway junction inserted, so routes can enter and leave it. */
function runwayLine(def: AirportDef, r: AirportDef['runways'][number]): P2[] {
  const dx = r.b[0] - r.a[0], dz = r.b[1] - r.a[1], L2 = dx * dx + dz * dz, pts: { t: number; p: P2 }[] = [{ t: 0, p: r.a }, { t: 1, p: r.b }];
  for (const l of def.taxi) for (const q of [l[0], l[l.length - 1]]) {
    const t = ((q[0] - r.a[0]) * dx + (q[1] - r.a[1]) * dz) / L2;
    if (t > 0.0005 && t < 0.9995 && Math.hypot(r.a[0] + dx * t - q[0], r.a[1] + dz * t - q[1]) < 6) pts.push({ t, p: q });
  }
  return pts.sort((a, b) => a.t - b.t).map((q) => q.p);
}
