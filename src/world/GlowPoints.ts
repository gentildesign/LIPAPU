import type { Scene } from '@babylonjs/core/scene';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Effect } from '@babylonjs/core/Materials/effect';
import { atmo } from '@/weather/atmosphere';

Effect.ShadersStore['usimGlowVertexShader'] = `
precision highp float;
attribute vec3 position; attribute vec2 uv; attribute vec4 color; attribute vec4 aDir;
uniform mat4 world; uniform mat4 viewProjection; uniform vec4 gp; uniform vec3 eye; uniform vec4 fogP;
varying vec2 vUv; varying vec3 vCol;
void main(){
  vec4 w = world*vec4(position,1.); vec4 c = viewProjection*w; vec3 d = w.xyz-eye; float dist = max(length(d),0.1);
  float r = max(color.a, dist*gp.y*1.15); // never smaller than about a pixel
  float dim = min(1., pow(color.a/r,1.1)*1.6+0.05);
  float vis = 1.;
  if(dot(aDir.xyz,aDir.xyz)>0.1){ float k = dot(normalize(aDir.xyz), -d/dist); vis = smoothstep(-0.02,0.35,k); }
  if(aDir.w>0.) vis *= step(0.86, fract(gp.x*0.9+aDir.w))*1.6; else if(aDir.w<0.) vis *= 0.5+0.5*sin(gp.x*2.6-aDir.w*9.);
  float tau = fogP.x*dist*exp(-max(eye.y,0.)*fogP.y)*0.8;
  vCol = color.rgb*dim*vis*exp(-tau)*gp.w; vUv = uv;
  c.xy += uv*r*vec2(gp.z,1.)*fogP.z; c.z *= 1.0+0.35/max(c.w,1.);
  gl_Position = vis<=0.001 ? vec4(2.,2.,2.,1.) : c;
}`;
Effect.ShadersStore['usimGlowFragmentShader'] = `
precision highp float; varying vec2 vUv; varying vec3 vCol;
void main(){ float d = dot(vUv,vUv); if(d>1.) discard; float g = exp(-d*7.)*1.6+exp(-d*2.6)*0.22*(1.-d); gl_FragColor = vec4(vCol*g, 1.); }`;

const mats = new WeakMap<Scene, { day: ShaderMaterial; t: number }>();
function material(scene: Scene): ShaderMaterial {
  let m = mats.get(scene);
  if (!m) {
    const s = new ShaderMaterial('glow', scene, 'usimGlow', { attributes: ['position', 'uv', 'color', 'aDir'], uniforms: ['world', 'viewProjection', 'gp', 'eye', 'fogP'], needAlphaBlending: true });
    s.alphaMode = 1;
    s.backFaceCulling = false;
    s.disableDepthWrite = true;
    const rec = { day: s, t: 0 };
    mats.set(scene, (m = rec));
    scene.onBeforeRenderObservable.add(() => {
      const cam = scene.activeCamera, e = scene.getEngine();
      if (!cam) return;
      rec.t = (rec.t + e.getDeltaTime() / 1000) % 1000;
      const th = Math.tan(cam.fov / 2);
      s.setVector4('gp', { x: rec.t, y: (2 * th) / e.getRenderHeight(), z: 1 / e.getAspectRatio(cam), w: 0.2 + atmo.night * 5 } as never);
      s.setVector3('eye', cam.globalPosition);
      s.setVector4('fogP', { x: atmo.fogDensity, y: atmo.fogInvHeight, z: 1 / th, w: 0 } as never);
    });
  }
  return m.day;
}

/** Batches of small light sources drawn as additive sprites that stay visible from kilometres away. */
export class GlowBatch {
  private p: number[] = [];
  private u: number[] = [];
  private c: number[] = [];
  private d: number[] = [];
  private i: number[] = [];
  /** dir: visible side (zero = all round). blink > 0 strobe phase, < 0 slow pulse. */
  add(x: number, y: number, z: number, r: number, g: number, b: number, size: number, dir: readonly [number, number, number] = [0, 0, 0], blink = 0) {
    const q = this.p.length / 3;
    for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      this.p.push(x, y, z);
      this.u.push(u, v);
      this.c.push(r, g, b, size);
      this.d.push(dir[0], dir[1], dir[2], blink);
    }
    this.i.push(q, q + 1, q + 2, q, q + 2, q + 3);
  }
  get size() {
    return this.i.length / 6;
  }
  build(name: string, scene: Scene): Mesh | null {
    if (!this.i.length) return null;
    const m = new Mesh(name, scene), d = new VertexData(), e = scene.getEngine();
    d.positions = new Float32Array(this.p);
    d.uvs = new Float32Array(this.u);
    d.indices = new Uint32Array(this.i);
    d.applyToMesh(m);
    m.setVerticesBuffer(new VertexBuffer(e, new Float32Array(this.c), VertexBuffer.ColorKind, false, false, 4));
    m.setVerticesBuffer(new VertexBuffer(e, new Float32Array(this.d), 'aDir', false, false, 4));
    m.useVertexColors = false;
    m.hasVertexAlpha = true;
    m.material = material(scene);
    m.alphaIndex = 5000;
    m.isPickable = false;
    m.applyFog = false;
    return m;
  }
}
