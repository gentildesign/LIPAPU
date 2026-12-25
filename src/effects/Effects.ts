import type { Scene } from '@babylonjs/core/scene';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Effect } from '@babylonjs/core/Materials/effect';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { atmo } from '@/weather/atmosphere';
import { hash1 } from '@/core/math';

const FOG = 'float tau=fogP.x*dist*exp(-max(eye.y,0.)*fogP.y)*0.8;';
Effect.ShadersStore['usimPuffVertexShader'] = `
precision highp float; attribute vec3 position; attribute vec2 uv; attribute vec4 color; attribute vec2 aSize;
uniform mat4 view; uniform mat4 projection; uniform vec3 eye; uniform vec4 fogP; varying vec2 vUv; varying vec4 vCol; varying float vSeed;
void main(){ vec4 v=view*vec4(position,1.); float c=cos(aSize.y), s=sin(aSize.y); v.xy+=mat2(c,s,-s,c)*uv*aSize.x; float dist=length(v.xyz); ${FOG} vUv=uv; vCol=vec4(color.rgb,color.a*exp(-tau)); vSeed=aSize.y; gl_Position=projection*v; }`;
Effect.ShadersStore['usimPuffFragmentShader'] = `
precision highp float; varying vec2 vUv; varying vec4 vCol; varying float vSeed;
float h(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y); }
void main(){ float d=dot(vUv,vUv); if(d>1.) discard; float k=n(vUv*2.3+vSeed*7.)*0.65+n(vUv*5.1-vSeed*3.)*0.35; float a=smoothstep(1.,0.15,d+(k-0.5)*0.9)*vCol.a; gl_FragColor=vec4(vCol.rgb*(0.75+0.5*k),a); }`;

// Flames and fireballs: added to the image, a hotter core, flickering noise
Effect.ShadersStore['usimFireFragmentShader'] = `
precision highp float; varying vec2 vUv; varying vec4 vCol; varying float vSeed;
float h(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y); }
void main(){ float d=dot(vUv,vUv); if(d>1.) discard; float k=n(vUv*2.6+vSeed*7.)*0.6+n(vUv*6.3-vSeed*3.)*0.4; float a=smoothstep(1.,0.,d+(k-0.5)*1.1)*vCol.a;
  vec3 c=vCol.rgb*(0.6+0.9*k)*(1.0+1.4*smoothstep(0.45,0.,d)); gl_FragColor=vec4(c*a*1.5,1.); }`;

/** Soft smoke, dust, spray and spark sprites in one draw call; with `glow`, flames added to the image. */
export class Puffs {
  private mesh: Mesh;
  private mat: ShaderMaterial;
  private p: Float32Array;
  private c: Float32Array;
  private s: Float32Array;
  private live: { x: number; y: number; z: number; vx: number; vy: number; vz: number; r: number; g: number; b: number; a: number; s0: number; s1: number; t: number; life: number; rot: number; grav: number }[] = [];

  constructor(private scene: Scene, private max = 420, private glow = false) {
    const e = scene.getEngine(), uv: number[] = [], idx: number[] = [];
    this.p = new Float32Array(max * 12);
    this.c = new Float32Array(max * 16);
    this.s = new Float32Array(max * 8);
    for (let i = 0; i < max; i++) { uv.push(-1, -1, 1, -1, 1, 1, -1, 1); const q = i * 4; idx.push(q, q + 1, q + 2, q, q + 2, q + 3); }
    const m = (this.mesh = new Mesh('puffs', scene)), d = new VertexData();
    d.positions = this.p; d.uvs = uv; d.indices = idx;
    d.applyToMesh(m, true);
    m.setVerticesBuffer(new VertexBuffer(e, this.c, VertexBuffer.ColorKind, true, false, 4));
    m.setVerticesBuffer(new VertexBuffer(e, this.s, 'aSize', true, false, 2));
    const mat = (this.mat = new ShaderMaterial(glow ? 'fire' : 'puff', scene, { vertex: 'usimPuff', fragment: glow ? 'usimFire' : 'usimPuff' }, { attributes: ['position', 'uv', 'color', 'aSize'], uniforms: ['view', 'projection', 'eye', 'fogP'], needAlphaBlending: true }));
    if (glow) mat.alphaMode = 1;
    mat.backFaceCulling = false;
    mat.disableDepthWrite = true;
    bindFog(scene, mat);
    m.material = mat;
    m.hasVertexAlpha = true;
    m.alwaysSelectAsActiveMesh = true;
    m.isPickable = false;
    m.alphaIndex = glow ? 4001 : 4000;
    m.setEnabled(false);
  }
  add(x: number, y: number, z: number, o: { vx?: number; vy?: number; vz?: number; spread?: number; col?: readonly [number, number, number]; a?: number; s0?: number; s1?: number; life?: number; grav?: number }) {
    if (this.live.length >= this.max) this.live.shift();
    const r = () => (Math.random() - 0.5) * 2 * (o.spread ?? 0.5), c = o.col ?? [0.6, 0.6, 0.6], l = this.glow ? 1 : 0.15 + (1 - atmo.night) * 0.85;
    this.live.push({ x, y, z, vx: (o.vx ?? 0) + r(), vy: (o.vy ?? 0) + r() * 0.6, vz: (o.vz ?? 0) + r(), r: c[0] * l, g: c[1] * l, b: c[2] * l, a: o.a ?? 0.4, s0: o.s0 ?? 0.4, s1: o.s1 ?? 2.4, t: 0, life: (o.life ?? 1.4) * (0.8 + Math.random() * 0.4), rot: Math.random() * 6.28, grav: o.grav ?? 0 });
  }
  clear() {
    this.live.length = 0;
  }
  update(dt: number) {
    const L = this.live;
    if (!L.length) { if (this.mesh.isEnabled()) this.mesh.setEnabled(false); return; }
    let n = 0;
    for (let i = 0; i < L.length; i++) {
      const q = L[i];
      q.t += dt;
      if (q.t >= q.life) continue;
      const k = q.t / q.life, dr = Math.exp(-dt * 1.4);
      q.vx = (q.vx - atmo.wind.x * 0.3) * dr + atmo.wind.x * 0.3; q.vz = (q.vz - atmo.wind.z * 0.3) * dr + atmo.wind.z * 0.3; q.vy = q.vy * dr - q.grav * dt;
      q.x += q.vx * dt; q.y += q.vy * dt; q.z += q.vz * dt;
      const a = q.a * Math.min(1, k * 8) * (1 - k) * (1 - k * 0.3), s = q.s0 + (q.s1 - q.s0) * Math.sqrt(k);
      for (let v = 0; v < 4; v++) {
        const o = n * 4 + v;
        this.p[o * 3] = q.x; this.p[o * 3 + 1] = q.y; this.p[o * 3 + 2] = q.z;
        this.c[o * 4] = q.r; this.c[o * 4 + 1] = q.g; this.c[o * 4 + 2] = q.b; this.c[o * 4 + 3] = a;
        this.s[o * 2] = s; this.s[o * 2 + 1] = q.rot + k * 0.6;
      }
      L[n++] = q;
    }
    L.length = n;
    for (let o = n * 8; o < this.s.length; o++) this.s[o] = 0;
    this.mesh.setEnabled(n > 0);
    this.mesh.updateVerticesData(VertexBuffer.PositionKind, this.p);
    this.mesh.updateVerticesData(VertexBuffer.ColorKind, this.c);
    this.mesh.updateVerticesData('aSize', this.s);
  }
  dispose() {
    this.mesh.dispose();
    this.mat.dispose();
  }
}

Effect.ShadersStore['usimTrailVertexShader'] = `
precision highp float; attribute vec3 position; attribute vec3 normal; attribute vec2 uv; uniform mat4 viewProjection; uniform vec3 eye; uniform vec4 fogP; varying vec2 vUv; varying float vF;
void main(){ vec3 d=position-eye; float dist=length(d); vec3 s=normalize(cross(normal,d)); float w=max(abs(uv.x),dist*0.0011); vec3 p=position+s*sign(uv.x)*w; ${FOG} vF=exp(-tau)*min(1.,abs(uv.x)/w+0.25); vUv=vec2(sign(uv.x),uv.y); gl_Position=viewProjection*vec4(p,1.); }`;
Effect.ShadersStore['usimTrailFragmentShader'] = `
precision highp float; varying vec2 vUv; varying float vF; uniform vec4 tc;
void main(){ float a=(1.-vUv.x*vUv.x)*vUv.y*vF*tc.a; gl_FragColor=vec4(tc.rgb,a); }`;

/** Camera-facing ribbon behind a moving point: contrails, wing-tip vortices and show smoke. */
export class Trail {
  private mesh: Mesh;
  private mat: ShaderMaterial;
  private pts: { x: number; y: number; z: number; a: number; t: number }[] = [];
  private p: Float32Array;
  private n: Float32Array;
  private u: Float32Array;
  private acc = 0;
  constructor(scene: Scene, private max: number, private life: number, private w0: number, private w1: number, color: readonly [number, number, number, number], private every = 0.05) {
    this.p = new Float32Array(max * 6);
    this.n = new Float32Array(max * 6);
    this.u = new Float32Array(max * 4);
    const idx: number[] = [];
    for (let i = 0; i + 1 < max; i++) { const q = i * 2; idx.push(q, q + 1, q + 3, q, q + 3, q + 2); }
    const m = (this.mesh = new Mesh('trail', scene)), d = new VertexData();
    d.positions = this.p; d.normals = this.n; d.uvs = this.u; d.indices = idx;
    d.applyToMesh(m, true);
    const mat = (this.mat = new ShaderMaterial('trail', scene, 'usimTrail', { attributes: ['position', 'normal', 'uv'], uniforms: ['viewProjection', 'eye', 'fogP', 'tc'], needAlphaBlending: true }));
    mat.backFaceCulling = false;
    mat.disableDepthWrite = true;
    const l = 0.12 + (1 - atmo.night) * 0.88;
    mat.setVector4('tc', { x: color[0] * l, y: color[1] * l, z: color[2] * l, w: color[3] } as never);
    bindFog(scene, mat);
    m.material = mat;
    m.alwaysSelectAsActiveMesh = true;
    m.isPickable = false;
    m.hasVertexAlpha = true;
    m.alphaIndex = 3900;
  }
  update(dt: number, x: number, y: number, z: number, strength: number) {
    const L = this.pts;
    for (const q of L) q.t += dt;
    while (L.length && L[0].t > this.life) L.shift();
    this.acc += dt;
    if (this.acc > this.every || !L.length) { this.acc = 0; if (strength > 0.01 || (L.length && L[L.length - 1].a > 0.01)) L.push({ x, y, z, a: strength, t: 0 }); if (L.length > this.max) L.shift(); } else { const e = L[L.length - 1]; e.x = x; e.y = y; e.z = z; e.a = strength; }
    this.mesh.setEnabled(L.length > 1);
    if (L.length < 2) return;
    for (let i = 0; i < this.max; i++) {
      const j = Math.min(i, L.length - 1), q = L[j], a = L[Math.max(0, j - 1)], b = L[Math.min(L.length - 1, j + 1)], k = q.t / this.life, w = this.w0 + (this.w1 - this.w0) * Math.sqrt(k), al = q.a * (1 - k) * Math.min(1, j / 3) * (i < L.length ? 1 : 0);
      const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, l = Math.hypot(dx, dy, dz) || 1;
      for (const s of [0, 1]) { const o = i * 2 + s; this.p[o * 3] = q.x; this.p[o * 3 + 1] = q.y; this.p[o * 3 + 2] = q.z; this.n[o * 3] = dx / l; this.n[o * 3 + 1] = dy / l; this.n[o * 3 + 2] = dz / l; this.u[o * 2] = s ? w : -w; this.u[o * 2 + 1] = al; }
    }
    this.mesh.updateVerticesData(VertexBuffer.PositionKind, this.p);
    this.mesh.updateVerticesData(VertexBuffer.NormalKind, this.n);
    this.mesh.updateVerticesData(VertexBuffer.UVKind, this.u);
  }
  clear() {
    this.pts.length = 0;
  }
  dispose() {
    this.mesh.dispose();
    this.mat.dispose();
  }
}

Effect.ShadersStore['usimRainVertexShader'] = `
precision highp float; attribute vec3 position; attribute vec2 uv; uniform mat4 viewProjection; uniform vec3 eye; uniform vec3 off; uniform vec3 rv; uniform vec4 rp; varying float vA; varying float vX;
void main(){ vec3 box=vec3(36.,24.,36.); vec3 c=mod(position*box-off,box)-box*0.5; vec3 v=normalize(rv); float len=clamp(length(rv)*0.022,0.25,2.2); vec3 p=eye+c+v*uv.y*len; vec3 s=normalize(cross(v,c)); float d=length(c); p+=s*uv.x*(0.0045+d*0.00055); vA=smoothstep(18.,10.,d)*smoothstep(0.6,2.0,d)*rp.x; vX=uv.x; gl_Position=viewProjection*vec4(p,1.); }`;
Effect.ShadersStore['usimRainFragmentShader'] = `precision highp float; varying float vA; varying float vX; uniform vec4 rp; void main(){ gl_FragColor=vec4(vec3(rp.y,rp.z,rp.w),vA*(1.-vX*vX)); }`;

/** Rain streaks in a box that wraps around the camera; streak direction follows the relative wind. */
export class Rain {
  private mesh: Mesh | null = null;
  private mat: ShaderMaterial | null = null;
  private off = new Vector3();
  private rv = new Vector3();
  constructor(scene: Scene, count: number) {
    if (atmo.rain <= 0 || !count) return;
    const p = new Float32Array(count * 12), u = new Float32Array(count * 8), idx = new Uint32Array(count * 6);
    for (let i = 0; i < count; i++) {
      const x = hash1(i * 3.1 + 1), y = hash1(i * 7.7 + 2), z = hash1(i * 5.3 + 3);
      for (let v = 0; v < 4; v++) { p.set([x, y, z], (i * 4 + v) * 3); u.set([v === 0 || v === 3 ? -1 : 1, v < 2 ? 0 : 1], (i * 4 + v) * 2); }
      idx.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3], i * 6);
    }
    const m = (this.mesh = new Mesh('rain', scene)), d = new VertexData();
    d.positions = p; d.uvs = u; d.indices = idx;
    d.applyToMesh(m);
    const mat = (this.mat = new ShaderMaterial('rain', scene, 'usimRain', { attributes: ['position', 'uv'], uniforms: ['viewProjection', 'eye', 'off', 'rv', 'rp'], needAlphaBlending: true }));
    mat.backFaceCulling = false;
    mat.disableDepthWrite = true;
    m.material = mat;
    m.alwaysSelectAsActiveMesh = true;
    m.isPickable = false;
    m.hasVertexAlpha = true;
    m.alphaIndex = 5200;
    mat.onBindObservable.add(() => { if (scene.activeCamera) mat.getEffect()?.setVector3('eye', scene.activeCamera.globalPosition); });
  }
  update(dt: number, cx: number, cy: number, cz: number, vx: number, vy: number, vz: number, covered: boolean) {
    if (!this.mesh || !this.mat) return;
    this.mesh.setEnabled(!covered);
    const fx = atmo.wind.x * 0.5, fy = -11, fz = atmo.wind.z * 0.5;
    // off = camera position minus the distance fallen, wrapped to the box
    this.off.x = (this.off.x - fx * dt) % 36; this.off.y = (this.off.y - fy * dt) % 24; this.off.z = (this.off.z - fz * dt) % 36;
    this.mat.setVector3('off', new Vector3(((this.off.x + cx) % 36 + 36) % 36, ((this.off.y + cy) % 24 + 24) % 24, ((this.off.z + cz) % 36 + 36) % 36));
    this.rv.set(fx - vx, fy - vy, fz - vz);
    this.mat.setVector3('rv', this.rv);
    const l = 0.1 + (1 - atmo.night) * 0.5 + atmo.flash * 0.5;
    this.mat.setVector4('rp', { x: 0.24 + atmo.rain * 0.24, y: l * 0.9, z: l * 0.97, w: l * 1.05 } as never);
  }
  dispose() {
    this.mesh?.dispose();
    this.mat?.dispose();
  }
}

export function bindFog(scene: Scene, mat: ShaderMaterial) {
  const f = { x: 0, y: 0, z: 0, w: 0 };
  mat.onBindObservable.add(() => {
    const e = mat.getEffect();
    if (scene.activeCamera) e?.setVector3('eye', scene.activeCamera.globalPosition);
    f.x = atmo.fogDensity; f.y = atmo.fogInvHeight;
    e?.setFloat4('fogP', f.x, f.y, 0, 0);
  });
}
