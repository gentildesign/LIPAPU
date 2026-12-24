import type { Scene } from '@babylonjs/core/scene';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Effect } from '@babylonjs/core/Materials/effect';
import { Geo, type V3 } from '@/engine/Geo';
import { atmo } from '@/weather/atmosphere';
import { bindFog } from './Effects';

const LIT = 'uniform vec4 gc; uniform vec4 gt;';
Effect.ShadersStore['usimGuideVertexShader'] = `
precision highp float; attribute vec3 position; attribute vec3 normal; attribute vec2 uv; uniform mat4 world; uniform mat4 viewProjection; uniform vec3 eye; uniform vec4 fogP; ${LIT} varying vec2 vUv; varying float vF; varying float vD; varying float vR;
void main(){ vec4 w=world*vec4(position,1.); vec3 d=w.xyz-eye; float dist=length(d); float tau=fogP.x*dist*exp(-max(eye.y,0.)*fogP.y)*0.55; vF=exp(-tau); vUv=uv; vD=dist; vR=1.-abs(dot(normalize(mat3(world)*normal),d/max(dist,0.1))); gl_Position=viewProjection*w; if(gt.y>0.5) gl_Position.z*=1.0+0.006; }`;
Effect.ShadersStore['usimGuideFragmentShader'] = `
precision highp float; varying vec2 vUv; varying float vF; varying float vD; varying float vR; ${LIT}
void main(){ float a=gc.a*vF; vec3 c=gc.rgb;
  if(gt.y<0.5){ a*=0.55+0.45*sin(vUv.x*62.8-gt.x*5.); c*=0.8+1.2*pow(vR,2.); }           // ring
  else if(gt.y<1.5){ float x=abs(vUv.x*2.-1.); float ch=smoothstep(0.42,0.5,abs(fract(vUv.y-gt.x*0.55+x*0.42)-0.5)*2.*0.5+0.0); float e=smoothstep(0.86,0.94,x); a*=(0.10+0.75*ch*(1.-e)+0.55*e)*smoothstep(1.,0.86,x+0.02*0.)*smoothstep(gt.w,gt.w*0.55,vD)*smoothstep(3.,9.,vD); }
  else { a*=pow(1.-vUv.y,1.6)*(0.35+0.65*vR)*(0.8+0.2*sin(gt.x*3.))*smoothstep(5.,18.,vD)*(gt.z*1.43-0.43); }  // beam: fades when the camera is close, dimmer at night
  gl_FragColor=vec4(c*(0.55+${'gt.z'}*1.1),a); }`;

const guideMat = (scene: Scene, kind: number, col: readonly [number, number, number, number], range = 200) => {
  const m = new ShaderMaterial('guide', scene, 'usimGuide', { attributes: ['position', 'normal', 'uv'], uniforms: ['world', 'viewProjection', 'eye', 'fogP', 'gc', 'gt'], needAlphaBlending: true });
  m.backFaceCulling = false;
  m.disableDepthWrite = true;
  bindFog(scene, m);
  const t0 = performance.now();
  m.onBindObservable.add(() => { const e = m.getEffect(); e?.setFloat4('gc', col[0], col[1], col[2], col[3]); e?.setFloat4('gt', ((performance.now() - t0) / 1000) % 1000, kind, 1 - atmo.night * 0.35, range); });
  return m;
};

/** Animated chevrons painted on the road or taxiway ahead of the vehicle. */
export class PathRibbon {
  private mesh: Mesh;
  private mat: ShaderMaterial;
  private p: Float32Array;
  private u: Float32Array;
  constructor(scene: Scene, private n: number, private hw: number, color: readonly [number, number, number, number], range: number) {
    this.p = new Float32Array(n * 6);
    this.u = new Float32Array(n * 4);
    const nn = new Float32Array(n * 6), idx: number[] = [];
    for (let i = 0; i < n * 2; i++) nn[i * 3 + 1] = 1;
    for (let i = 0; i + 1 < n; i++) { const q = i * 2; idx.push(q, q + 2, q + 3, q, q + 3, q + 1); }
    const m = (this.mesh = new Mesh('pathRibbon', scene)), d = new VertexData();
    d.positions = this.p; d.normals = nn; d.uvs = this.u; d.indices = idx;
    d.applyToMesh(m, true);
    m.material = this.mat = guideMat(scene, 1, color, range);
    m.alwaysSelectAsActiveMesh = true;
    m.isPickable = false;
    m.alphaIndex = 3000;
    m.setEnabled(false);
  }
  /** `at(i)` returns the centre point i steps ahead, or null past the end. */
  update(step: number, s0: number, at: (i: number) => { x: number; y: number; z: number; heading: number } | null) {
    let last: { x: number; y: number; z: number; heading: number } | null = null, any = false;
    for (let i = 0; i < this.n; i++) {
      const q: { x: number; y: number; z: number; heading: number } | null = at(i) ?? last;
      if (!q) { this.mesh.setEnabled(false); return; }
      if (q !== last) any = true;
      last = q;
      const cx = Math.cos(q.heading) * this.hw, cz = -Math.sin(q.heading) * this.hw;
      this.p.set([q.x - cx, q.y, q.z - cz, q.x + cx, q.y, q.z + cz], i * 6);
      const v = (s0 + i * step) / 5;
      this.u.set([0, v, 1, v], i * 4);
    }
    this.mesh.setEnabled(any);
    this.mesh.updateVerticesData(VertexBuffer.PositionKind, this.p);
    this.mesh.updateVerticesData(VertexBuffer.UVKind, this.u);
  }
  hide() {
    this.mesh.setEnabled(false);
  }
  dispose() {
    this.mesh.dispose();
    this.mat.dispose();
  }
}

/** Column of light standing on a target such as a bus stop or parking position. */
export class Beacon {
  private mesh: Mesh;
  private mat: ShaderMaterial;
  constructor(scene: Scene, r: number, h: number, color: readonly [number, number, number, number]) {
    const g = new Geo();
    const ring = (y: number): V3[] => Array.from({ length: 24 }, (_, i): V3 => { const a = (i / 24) * 6.28318; return [Math.cos(a) * r, y, Math.sin(a) * r]; });
    g.loft([ring(0), ring(h)], { uv: (q, _j) => [0, q] });
    this.mat = guideMat(scene, 2, color);
    this.mesh = g.mesh('beacon', scene, this.mat);
    this.mesh.isPickable = false;
    this.mesh.alphaIndex = 4400;
    this.mesh.setEnabled(false);
  }
  set(p: { x: number; y: number; z: number } | null) {
    this.mesh.setEnabled(!!p);
    if (p) this.mesh.position.set(p.x, p.y, p.z);
  }
  dispose() {
    this.mesh.dispose();
    this.mat.dispose();
  }
}
