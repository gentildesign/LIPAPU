import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import type { Material } from '@babylonjs/core/Materials/material';
import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';
import type { Nullable } from '@babylonjs/core/types';
import { ShaderLanguage } from '@babylonjs/core/Materials/shaderLanguage';
import { atmo } from '@/weather/atmosphere';

/** GLSL shared by the fog plugin and the custom shaders so haze matches everywhere. */
export const FOG_GLSL = `
vec3 wfApply(vec3 col, vec3 wpos, vec3 eye, vec4 sunDir, vec4 sunCol, vec4 skyCol) {
  vec3 v = wpos - eye;
  float d = length(v);
  vec3 dir = v / max(d, 0.001);
  float dh = v.y * sunCol.w;
  float integ = abs(dh) > 0.001 ? (1.0 - exp(-dh)) / dh : 1.0;
  float tau = sunDir.w * d * exp(-max(eye.y, 0.0) * sunCol.w) * integ;
  vec3 T = exp(-tau * vec3(0.82, 0.98, 1.2));
  float s = pow(clamp(dot(dir, sunDir.xyz) * 0.5 + 0.5, 0.0, 1.0), 6.0);
  vec3 fc = mix(skyCol.rgb, sunCol.rgb, s);
  return col * T + fc * (1.0 - T);
}
`;

/** The player's own headlamps or landing lights, evaluated in every lit material (one pair, no extra scene light). */
export const headlamp = { level: 0, x: 0, y: 0, z: 0, dx: 0, dy: 0, dz: 1, spread: 0.86, reach: 1 };

/** Height-based aerial perspective applied to every lit material in the game. */
export class WorldFogPlugin extends MaterialPluginBase {
  constructor(material: Material) {
    super(material, 'WorldFog', 190, { WORLDFOG: false }, true, true);
  }
  override isCompatible(l: ShaderLanguage) {
    return l === ShaderLanguage.GLSL;
  }
  override getClassName() {
    return 'WorldFogPlugin';
  }
  override prepareDefines(defines: Record<string, unknown>) {
    defines.WORLDFOG = true;
  }
  override getUniforms() {
    return {
      ubo: [
        { name: 'wfSunDir', size: 4, type: 'vec4' },
        { name: 'wfSunCol', size: 4, type: 'vec4' },
        { name: 'wfSkyCol', size: 4, type: 'vec4' },
        { name: 'hlPos', size: 4, type: 'vec4' },
        { name: 'hlDir', size: 4, type: 'vec4' },
        { name: 'hlMisc', size: 4, type: 'vec4' },
      ],
      fragment: 'uniform vec4 wfSunDir; uniform vec4 wfSunCol; uniform vec4 wfSkyCol; uniform vec4 hlPos; uniform vec4 hlDir; uniform vec4 hlMisc;',
    };
  }
  override bindForSubMesh(ubo: UniformBuffer) {
    ubo.updateFloat4('wfSunDir', atmo.sunDir.x, atmo.sunDir.y, atmo.sunDir.z, atmo.fogDensity);
    ubo.updateFloat4('wfSunCol', atmo.hazeSun.r + atmo.flash * 0.5, atmo.hazeSun.g + atmo.flash * 0.55, atmo.hazeSun.b + atmo.flash * 0.7, atmo.fogInvHeight);
    ubo.updateFloat4('wfSkyCol', atmo.hazeSky.r + atmo.flash * 0.5, atmo.hazeSky.g + atmo.flash * 0.55, atmo.hazeSky.b + atmo.flash * 0.7, 1);
    const h = headlamp;
    ubo.updateFloat4('hlPos', h.x, h.y, h.z, h.level);
    ubo.updateFloat4('hlDir', h.dx, h.dy, h.dz, h.spread);
    ubo.updateFloat4('hlMisc', h.reach, 0, 0, 0);
  }
  override getCustomCode(shaderType: string): Nullable<Record<string, string>> {
    if (shaderType !== 'fragment') return null;
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: `#ifdef WORLDFOG\n${FOG_GLSL}\n#endif`,
      CUSTOM_FRAGMENT_BEFORE_FRAGCOLOR: `#ifdef WORLDFOG
        #ifdef PBR
          if(hlPos.w>0.001){ vec3 hv=vPositionW-hlPos.xyz; float hd=length(hv); vec3 hn=hv/max(hd,0.1); float ca=dot(hn,hlDir.xyz); float cone=smoothstep(hlDir.w,0.5+hlDir.w*0.5,ca); float nl=max(dot(normalW,-hn),0.)*0.8+0.2*step(0.,dot(normalW,-hn)+0.4); float rr=hd/hlMisc.x; finalColor.rgb += surfaceAlbedo*vec3(1.,0.92,0.78)*cone*nl*hlPos.w*9.0/(1.+rr*rr*0.0075)*smoothstep(1.2,4.5,hd); }
          finalColor.rgb = wfApply(finalColor.rgb, vPositionW, vEyePosition.xyz, wfSunDir, wfSunCol, wfSkyCol);
        #else
          color.rgb = wfApply(color.rgb, vPositionW, vEyePosition.xyz, wfSunDir, wfSunCol, wfSkyCol);
        #endif
      #endif`,
    };
  }
}
