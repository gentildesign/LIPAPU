import type { Scene } from '@babylonjs/core/scene';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Effect } from '@babylonjs/core/Materials/effect';

Effect.ShadersStore['usimPlumeVertexShader'] = `
precision highp float; attribute vec3 position; attribute vec3 normal; attribute vec2 uv; uniform mat4 world; uniform mat4 viewProjection; uniform vec3 eye;
varying float vT; varying float vF;
void main(){ vec4 w=world*vec4(position,1.); vec3 n=normalize(mat3(world)*vec3(normal.xy,normal.z*0.2)); vF=abs(dot(n,normalize(eye-w.xyz))); vT=uv.y; gl_Position=viewProjection*w; }`;
Effect.ShadersStore['usimPlumeFragmentShader'] = `
precision highp float; varying float vT; varying float vF; uniform vec2 pl;
void main(){ float f=pow(vF,2.4)*pow(1.-vT,1.6); float d=0.65+0.55*pow(0.5+0.5*cos(vT*42.-0.6),3.)*(1.-vT); float fl=0.92+0.08*sin(pl.y*71.+vT*9.);
  vec3 c=mix(vec3(1.0,0.55,0.22),vec3(0.55,0.45,1.0),smoothstep(0.0,0.10,0.10-vT)*0.7); c=mix(c,vec3(1.0,0.28,0.07),smoothstep(0.25,0.95,vT)); gl_FragColor=vec4(c*f*d*fl*pl.x*3.0,1.); }`;

/** Additive reheat flame with shock diamonds that fades with distance from the nozzle and at grazing angles. */
export function plumeMaterial(scene: Scene, state: () => { level: number; time: number }): ShaderMaterial {
  const m = new ShaderMaterial('plume', scene, 'usimPlume', { attributes: ['position', 'normal', 'uv'], uniforms: ['world', 'viewProjection', 'eye', 'pl'], needAlphaBlending: true });
  m.alphaMode = 1;
  m.backFaceCulling = false;
  m.disableDepthWrite = true;
  m.onBindObservable.add(() => {
    const e = m.getEffect(), s = state();
    if (scene.activeCamera) e?.setVector3('eye', scene.activeCamera.globalPosition);
    e?.setFloat2('pl', s.level, s.time);
  });
  return m;
}