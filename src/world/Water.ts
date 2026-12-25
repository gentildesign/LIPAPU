import type { Scene } from '@babylonjs/core/scene';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { Geo } from '@/engine/Geo';
import type { Materials } from '@/engine/Materials';
import { SurfacePlugin } from '@/engine/SurfacePlugin';
import { atmo } from '@/weather/atmosphere';

/** River or sea surface: one plane with animated normals, foam near rapids and sky reflections. */
export function createWater(scene: Scene, mats: Materials, half: number, color: string, wave: number, flow: [number, number], tag = ''): Mesh {
  const g = new Geo(), N = 16, s = (half * 2) / N;
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
    const x = -half + i * s, z = -half + j * s;
    g.quad([x, 0, z], [x + s, 0, z], [x + s, 0, z + s], [x, 0, z + s], [0, 1, 0]);
  }
  const mat = mats.pbr(tag ? 'water@' + tag : 'water', color, 0.08, 0, (m) => { m.environmentIntensity = 1; });
  const t0 = performance.now();
  if (!mat.metadata) {
    mat.metadata = true;
    new SurfacePlugin(mat, {
      name: 'water',
      uniforms: ['wP', 'wQ'],
      bind: (set) => {
        set('wP', ((performance.now() - t0) / 1000) % 4000, wave * (1 + Math.min(2, atmo.wind.length() / 9)), atmo.rain, atmo.night);
        set('wQ', flow[0], flow[1], tag === 'kinshasa' ? 1 : 0, 0);
      },
      functions: `
float wh(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
vec3 wn(vec2 p){ vec2 i=floor(p), f=fract(p); vec2 u=f*f*(3.-2.*f), du=6.*f*(1.-f); float a=wh(i),b=wh(i+vec2(1,0)),c=wh(i+vec2(0,1)),d=wh(i+vec2(1,1)); return vec3(mix(mix(a,b,u.x),mix(c,d,u.x),u.y), du.x*mix(b-a,d-c,u.y), du.y*mix(c-a,d-b,u.x)); }`,
      surface: `{
        vec2 w = vPositionW.xz; float dist = length(vPositionW - vEyePosition.xyz); float t = wP.x; vec2 fl = wQ.xy*t;
        vec2 g = vec2(0.); float amp = wP.y;
        vec3 a = wn((w-fl)*0.045); g += a.yz*0.045*1.3*smoothstep(5000.,500.,dist);
        a = wn(mat2(0.8,-0.6,0.6,0.8)*(w-fl*1.2)*0.13+t*0.11); g += a.yz*0.13*0.55*smoothstep(1800.,200.,dist);
        a = wn(mat2(0.6,0.8,-0.8,0.6)*(w-fl*1.1)*0.47-t*0.33); g += a.yz*0.47*0.16*smoothstep(700.,40.,dist);
        a = wn((w-fl)*1.9+t*0.9); g += a.yz*1.9*0.022*smoothstep(120.,8.,dist)*(1.+wP.z*3.);
        normalW = normalize(vec3(-g.x*amp, 1., -g.y*amp));
        float big = wn(w*0.0021+4.).x*0.6 + wn((w-fl*0.4)*0.009).x*0.4;
        surfaceAlbedo *= mix(0.72,1.25,big);
        float foam = smoothstep(0.74,0.9,wn((w-fl*1.4)*0.06).x*0.6+wn((w-fl*1.3)*0.31).x*0.4)*smoothstep(1.2,2.6,amp); surfaceAlbedo = mix(surfaceAlbedo, vec3(0.6), foam*0.5);
        // Water hyacinths drift down the Congo in green rafts, between streaks of smoother current
        if (wQ.z > 0.5) {
          float cur = wn(mat2(0.95,0.31,-0.31,0.95)*(w-fl*0.6)*vec2(0.0016,0.011)).x; normalW = normalize(mix(normalW, vec3(0.,1.,0.), smoothstep(0.45,0.8,cur)*0.65)); surfaceAlbedo *= mix(0.86,1.12,cur);
          float raft = smoothstep(4200.,1500.,dist)*smoothstep(0.752,0.775,wn((w-fl*0.8)*0.0125).x*0.55+wn((w-fl*0.8)*0.07).x*0.33+wn((w-fl*0.8)*0.45).x*0.12); surfaceAlbedo = mix(surfaceAlbedo, vec3(0.045,0.095,0.022)*(0.7+0.7*wn(w*1.3).x), raft); normalW = normalize(mix(normalW, vec3(0.,1.,0.), raft)); foam = mix(foam, 1.8, raft);
        }
        gRough = mix(0.10,0.42,smoothstep(150.,5000.,dist)) + 0.4*foam + wP.z*0.08; gMetal = 0.;
      }`,
    });
  }
  const m = g.mesh('water', scene, mat);
  m.freezeWorldMatrix();
  m.alwaysSelectAsActiveMesh = true;
  return m;
}
