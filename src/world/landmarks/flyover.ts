import type { Material } from '@babylonjs/core/Materials/material';
import type { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture';
import type { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { NOISE, type Materials } from '@/engine/Materials';
import { SurfacePlugin } from '@/engine/SurfacePlugin';
import { atmo } from '@/weather/atmosphere';
import { posterTexture } from './posters';

/**
 * Concrete of the flyovers: cast panels with joints, rain streaks under the parapet, splashed mud at the foot and, on
 * the solid ramps of Kinshasa, rows of posters. aDeck = (metres along, height above the ground, height above the road
 * surface, 1 on the outer walls).
 */
export function flyoverMaterial(M: Materials, posters: boolean): Material {
  const m = M.pbr(posters ? 'deckKin' : 'deckPlain', '#aaa598', 0.9) as PBRMaterial;
  if (m.metadata) return m;
  m.metadata = true;
  let sheet: BaseTexture | null = null;
  new SurfacePlugin(m, {
    name: posters ? 'flyoverkin' : 'flyover',
    attributes: { aDeck: 'vec4' },
    varyings: ['vec4 vDeck'],
    vertex: 'vDeck=aDeck;',
    samplers: posters ? { kAds: () => (sheet ??= posterTexture(M)) } : {},
    uniforms: ['kP'],
    functions: NOISE,
    bind: (set) => set('kP', atmo.wetness, atmo.night, 0, 0),
    surface: `{
      float dist = length(vPositionW - vEyePosition.xyz), s = vDeck.x, hg = vDeck.y, hd = vDeck.z, e = hg - hd;
      float near = 1.0 - smoothstep(180., 700., dist);
      surfaceAlbedo *= mix(0.86, 1.12, sn2(vec2(s*0.21, hg*0.33))) * mix(1.0, mix(0.93,1.07,sn2(vec2(s*2.3, hg*2.9))), near);
      if (vDeck.w > 0.5) {
        // Joints between cast panels, 3 m apart, and one line under the parapet
        float js = abs(fract(s/3.0)-0.5)*3.0, jh = abs(hd+0.12), aa = max(fwidth(s), 0.01);
        float joint = (1.0 - smoothstep(0.02, 0.02+aa*1.5, 1.5-js))*0.55 + (1.0 - smoothstep(0.03, 0.03+aa*1.5, jh))*0.6;
        surfaceAlbedo *= 1.0 - joint*near;
        // Rain streaks below the edge, red mud thrown up by the traffic at the foot
        float st = sn2(vec2(s*1.7, 3.0)); st = smoothstep(0.52, 0.9, st)*smoothstep(-3.6, -0.1, hd)*step(hd, 0.0);
        surfaceAlbedo *= 1.0 - 0.42*st;
        float mud = smoothstep(1.3, 0.0, hg + (sn2(vec2(s*0.7, 9.0))-0.5)*0.9);
        surfaceAlbedo = mix(surfaceAlbedo, vec3(0.20,0.115,0.062), mud*0.62);
        ${posters ? `if (e > 2.5 && e < 5.0) {
          float id = floor(s/5.6), h1 = sh21(vec2(id, 7.0)), h2 = sh21(vec2(id, 23.0)); float dir = vDeck.w > 1.5 ? -1.0 : 1.0; vec2 q = vec2((fract(s/5.6)-0.5)*5.6/4.4*dir+0.5, (hg-0.45)/1.88);
          if (h1 < 0.72 && q.x > 0.0 && q.x < 1.0 && q.y > 0.0 && q.y < 1.0) {
            float col = floor(h2*4.0); vec2 uv = vec2((col + 0.004 + 0.992*q.x)*0.25, 1.0 - (512.0 + 511.0*(1.0-q.y))/1152.0);
            vec3 ad = pow(texture2D(kAds, uv).rgb, vec3(2.2)); float worn = smoothstep(0.62,0.8,sn2(vec2(s*1.3,hg*1.9)));
            surfaceAlbedo = mix(surfaceAlbedo, mix(ad*0.8, surfaceAlbedo, worn*0.7), 0.94);
          }
        }` : ''}
      }
      surfaceAlbedo *= mix(1.0, 0.66, kP.x);
      gRough = mix(0.92, 0.6, kP.x);
    }`,
  });
  return m;
}
