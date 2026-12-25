import { netTexture } from '@/engine/netTexture';
import type { Scene } from '@babylonjs/core/scene';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { RegisterMaterialPlugin } from '@babylonjs/core/Materials/materialPluginManager';
import '@babylonjs/core/Materials/materialPluginManager.pure';
import { WorldFogPlugin } from './WorldFogPlugin';
import { SurfacePlugin } from './SurfacePlugin';
import { atmo } from '@/weather/atmosphere';
import { profile } from '@/settings/SettingsManager';

let registered = false;
export function registerGlobalPlugins() {
  if (registered) return;
  registered = true;
  RegisterMaterialPlugin('WorldFog', (m) => (m.getClassName() === 'PBRMaterial' || m.getClassName() === 'StandardMaterial' ? new WorldFogPlugin(m) : null));
}

export const hex = (h: string) => Color3.FromHexString(h).toLinearSpace();

/** Pulls ground decals slightly towards the camera (reversed depth) so they never fight with the terrain. */
export const CLIP_BIAS = 'gl_Position.z *= 1.0 + 0.004 + 0.22/max(gl_Position.w,0.5);';

export const NOISE = `
float sh21(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
float sn2(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(sh21(i),sh21(i+vec2(1.,0.)),f.x),mix(sh21(i+vec2(0.,1.)),sh21(i+vec2(1.,1.)),f.x),f.y); }
vec3 toLin(vec3 c){ return pow(c, vec3(2.2)); }
`;

/**
 * Wind in plants. The whole plant leans downwind and sways at its own pace, branches bob, leaf cards flutter, fronds and
 * big leaves flap from the tip, grass ripples. Gust fronts sweep downwind across the land, so neighbours move together.
 * kind: 0 bark, 1 leaf cards, 2 fronds and big leaves (tip 0 at the base, 1 at the tip), 3 grass. lp in metres.
 */
const SWAY = `
float swH(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
vec3 sway(vec3 lp, vec3 o, float kind, float tip){
  float t = fW.x; vec2 w = fW.yz; float ws = length(w);
  vec2 d = ws > 0.05 ? w / ws : vec2(0.8, 0.6), q = vec2(-d.y, d.x), p = o.xz + lp.xz;
  float ph = swH(floor(o.xz * 3.0)) * 6.283, fr = 0.85 + 0.4 * swH(floor(o.zx * 3.0) + 7.0), hy = max(lp.y, 0.);
  float g = 0.55 + 0.45 * sin(dot(p, d) * 0.04 - t * (0.5 + ws * 0.09)) * (0.7 + 0.3 * sin(dot(p, q) * 0.019 + t * 0.13));
  vec3 off = vec3(0.);
  if (kind > 2.5) {
    float r = 0.5 + 0.5 * sin(dot(p, d) * 0.55 - t * (1.6 + ws * 0.3) + sin(dot(p, q) * 0.3) * 1.5);
    off.xz = (d * (0.05 + 0.03 * ws) * (0.3 + r * g) + q * 0.04 * sin(t * 3.1 + ph + lp.x * 2.0)) * hy * hy * 2.0;
    off.y = -dot(off.xz, off.xz) * 0.5 / max(hy, 0.05);
    return off;
  }
  float b = hy * hy * 0.01, S = (0.06 + 0.02 * ws) * g, A = min(0.0035 * ws * ws, 0.8) * g;
  off.xz = d * b * (A + S * sin(t * fr * 1.6 + ph)) + q * b * S * 0.5 * sin(t * fr * 1.2 + ph * 1.7);
  float r = length(lp.xz);
  off.y = sin(t * 2.2 * fr + ph + r * 0.7 + lp.y * 0.3) * r * 0.012 * (0.4 + ws * 0.09) * g;
  if (kind > 0.5) { float fl = sin(t * (7.0 + ws * 0.5) + dot(lp, vec3(3.1, 2.3, 4.1)) + ph) * (0.02 + ws * 0.006) * g; off += vec3(fl, fl * 1.4, -fl * 0.8) * smoothstep(0.8, 2.5, hy); }
  if (kind > 1.5) { float k = tip * tip; off.xz += d * k * (0.2 + 0.05 * ws) * g * (0.65 + 0.35 * sin(t * (2.4 + ws * 0.15) + ph + tip * 2.0)); off.y += k * (0.1 + 0.03 * ws) * sin(t * (3.2 + ws * 0.25) + ph * 1.3 + tip * 2.6) * g; }
  off.y -= dot(off.xz, off.xz) * 0.5 / max(hy, 1.);
  return off;
}`;
const swayAt = (kind: number, tip: string) => `{ vec3 sS = vec3(length(finalWorld[0].xyz), length(finalWorld[1].xyz), length(finalWorld[2].xyz)); worldPos.xyz += sway(positionUpdated * sS, finalWorld[3].xyz, ${kind.toFixed(1)}, ${tip}); vPositionW = worldPos.xyz; }`;
/** Wind near the ground: two thirds of the wind aloft. */
const bindWind = (set: (n: string, x: number, y: number, z: number, w: number) => void) => set('fW', performance.now() / 1000, atmo.wind.x * 0.68, atmo.wind.z * 0.68, 0);

/** Per-scene library of shared materials and textures. Everything is disposed with the scene. */
export class Materials {
  private tex = new Map<string, Texture>();
  private cache = new Map<string, PBRMaterial>();

  constructor(readonly scene: Scene) {
    registerGlobalPlugins();
  }

  texture(name: string, srgb = true): Texture {
    let t = this.tex.get(name);
    if (!t) {
      t = netTexture(`${import.meta.env.BASE_URL}textures/${name}.webp`, this.scene, { noMipmap: false, invertY: true, samplingMode: Texture.TRILINEAR_SAMPLINGMODE });
      t.anisotropicFilteringLevel = profile().anisotropy;
      t.gammaSpace = srgb;
      this.tex.set(name, t);
    }
    return t;
  }

  /** Forgets and frees the surfaces that belong to one place, when it is left behind. */
  release(tag: string) {
    for (const [k, m] of this.cache) if (k.endsWith('@' + tag)) { m.dispose(true, false); this.cache.delete(k); }
  }

  /** Plain PBR surface, cached by key. */
  pbr(key: string, color: Color3 | string, roughness: number, metallic = 0, tweak?: (m: PBRMaterial) => void): PBRMaterial {
    let m = this.cache.get(key);
    if (!m) {
      m = new PBRMaterial(key, this.scene);
      m.albedoColor = typeof color === 'string' ? hex(color) : color.clone();
      m.roughness = roughness;
      m.metallic = metallic;
      m.maxSimultaneousLights = 4;
      tweak?.(m);
      this.cache.set(key, m);
    }
    return m;
  }

  /** Interior trim: a soft flood light comes on inside the vehicle after dark, so that panels never turn black. */
  cabin(key: string, color: string, roughness: number, k = 1, tweak?: (m: PBRMaterial) => void): PBRMaterial {
    return this.pbr(key, color, roughness, 0, (m) => {
      m.emissiveColor = m.albedoColor.scale(0.5).add(new Color3(0.006, 0.006, 0.005));
      this.scene.onBeforeRenderObservable.add(() => { m.emissiveIntensity = k * (0.02 + atmo.night * 0.15); });
      tweak?.(m);
    });
  }

  glass(key = 'glass', tint = '#0d1418', alpha = 0.42): PBRMaterial {
    return this.pbr(key, tint, 0.04, 0.05, (m) => {
      m.alpha = alpha;
      m.backFaceCulling = false;
      m.environmentIntensity = 1.15;
      m.separateCullingPass = false;
    });
  }
  chrome() {
    return this.pbr('chrome', '#d9dde0', 0.16, 1);
  }

  /** Lamp surface whose glow follows a function (0..n). */
  lamp(key: string, color: string, level: () => number): PBRMaterial {
    return this.pbr(key, '#222222', 0.35, 0, (m) => {
      m.emissiveColor = hex(color);
      m.emissiveIntensity = 0;
      this.scene.onBeforeRenderObservable.add(() => { m.emissiveIntensity = level(); });
    });
  }

  terrain(key: string, base: Texture, kind: 'city' | 'natural' = 'city'): PBRMaterial {
    const m = this.pbr(key, '#ffffff', 0.96, 0, (mm) => {
      mm.albedoTexture = base;
      mm.specularIntensity = 0.35;
    });
    if (!m.metadata) {
      m.metadata = true;
      const grass = this.texture('grass'), soil = this.texture(kind === 'city' ? 'laterite' : 'sand'), rock = this.texture('rock');
      new SurfacePlugin(m, {
        name: 'terrain',
        samplers: { dGrass: () => grass, dSoil: () => soil, dRock: () => rock },
        uniforms: ['tP', 'fW'],
        functions: NOISE,
        bind: (set) => { set('tP', atmo.wetness, kind === 'city' ? 1 : 0, atmo.time === 'night' ? 1 : 0, kind === 'city' && !key.includes('@paris') ? 1 : 0); bindWind(set); },
        surface: `{
          float dist = length(vPositionW - vEyePosition.xyz);
          vec2 w = vPositionW.xz;
          // The ground pictures hold painted trees and shadows, right for the far city; close by the real trees stand there, so the dark spots give way to the average of the 32 m around
          #ifdef ALBEDO
          if (tP.w > 0.5 && dist < 1700.0) {
            float span = length(fwidth(w))/max(length(fwidth(vAlbedoUV)), 1e-9), lod = log2(max(float(textureSize(albedoSampler,0).x)*32.0/span, 1.0));
            vec3 avg = toLin(textureLod(albedoSampler, vAlbedoUV, lod).rgb); float la = dot(avg,vec3(0.3,0.55,0.15)), lp = dot(surfaceAlbedo,vec3(0.3,0.55,0.15));
            surfaceAlbedo = mix(surfaceAlbedo, avg, smoothstep(0.0,0.30,(la-lp)/max(la,0.002))*(1.0-smoothstep(500.0,1700.0,dist))*0.9);
          }
          #endif
          float green = clamp((surfaceAlbedo.g - surfaceAlbedo.r*0.94)*16.0+0.35, 0.0, 1.0);
          float k = 1.0 - smoothstep(60.0, 420.0, dist);
          float k2 = 1.0 - smoothstep(400.0, 2600.0, dist);
          vec3 g1 = texture2D(dGrass, w*0.21).rgb, s1 = texture2D(dSoil, w*0.16).rgb;
          vec3 g2 = texture2D(dGrass, w*0.027).rgb, s2 = texture2D(dSoil, w*0.021).rgb;
          float sn = mix(0.25, 0.082, tP.y); float lg = dot(toLin(g1),vec3(0.33))/0.165, ls = dot(toLin(s1),vec3(0.33))/sn;
          float lg2 = dot(toLin(g2),vec3(0.33))/0.165, ls2 = dot(toLin(s2),vec3(0.33))/sn;
          float near = mix(ls, lg, green), mid = mix(ls2, lg2, green);
          float d = mix(1.0, clamp(near,0.25,2.4), k*0.8) * mix(1.0, clamp(mid,0.4,1.9), k2*0.45);
          float slope = 1.0 - clamp(normalW.y, 0.0, 1.0);
          float rk = smoothstep(0.24, 0.5, slope + (sn2(w*0.03)-0.5)*0.12) * (1.0-tP.y*0.85);
          vec3 rc = toLin(texture2D(dRock, vec2(w.x+w.y, vPositionW.y)*0.022).rgb);
          vec3 rf = toLin(texture2D(dRock, vec2(w.x*0.8-w.y*0.6, vPositionW.y*1.7+w.x*0.21)*0.0023).rgb)*(0.72+0.56*sn2(w*0.0046));
          rc = mix(rc, rf, smoothstep(250.0, 1700.0, dist))*1.15; // larger strata far away, so that no tiling shows
          surfaceAlbedo = mix(vec3(dot(surfaceAlbedo,vec3(0.3,0.55,0.15))), surfaceAlbedo, mix(1.0,0.82,green));
          // The satellite smears white slabs and dark shade over the plots around the houses: close by, the ground returns to an even earth tone
          { float L = max(dot(surfaceAlbedo,vec3(0.3,0.55,0.15)), 0.004), pale = smoothstep(0.16,0.42,L); float e = k2*tP.w*0.9;
            surfaceAlbedo *= mix(1.0, pow(L/0.125, -0.66), e); surfaceAlbedo = mix(surfaceAlbedo, vec3(dot(surfaceAlbedo,vec3(0.3,0.55,0.15)))*vec3(1.22,0.99,0.70), smoothstep(1.7,3.2,surfaceAlbedo.r/max(surfaceAlbedo.g,0.004))*e*0.7); surfaceAlbedo = mix(surfaceAlbedo, vec3(0.30,0.245,0.175)*(0.72+0.56*sn2(w*0.09+5.0)), pale*e*0.7); }
          // Painted sheet roofs seen from afar: the same faded colours as the houses that replace them close by
          { float hi = max(surfaceAlbedo.r, max(surfaceAlbedo.g, surfaceAlbedo.b)), L = dot(surfaceAlbedo,vec3(0.3,0.59,0.11));
            float loud = smoothstep(1.05,1.7,surfaceAlbedo.b/max(surfaceAlbedo.g,0.004)) + smoothstep(1.75,3.0,surfaceAlbedo.r/max(surfaceAlbedo.g,0.004))*(1.0-smoothstep(0.75,1.3,surfaceAlbedo.b/max(surfaceAlbedo.g,0.004)));
            surfaceAlbedo = mix(surfaceAlbedo, vec3(L*0.8+hi*0.12)*vec3(1.12,1.0,0.86), min(loud,1.0)*0.66*tP.w); }
          surfaceAlbedo *= d;
          // Gusts running over grass: bent blades show their paler side in bands that travel downwind
          { float ws = length(fW.yz); vec2 dd = ws > 0.05 ? fW.yz/ws : vec2(0.8,0.6);
            float band = 0.5+0.5*sin(dot(w, dd)*0.075 - fW.x*(0.9+ws*0.16) + sn2(w*0.013)*5.0), gust = sn2(w*0.0045 - dd*fW.x*(0.02+ws*0.004));
            surfaceAlbedo *= 1.0 + green*k2*(band*gust - 0.3)*0.16*clamp(ws/5.0, 0.25, 1.2); }
          // Bare town ground is never one colour: red laterite shows through the sand, and grass takes the corners nobody walks on
          float bare = (1.0-green)*tP.w*mix(0.22,1.0,k2); float m0 = sn2(w*0.0065+11.0), m1 = sn2(w*0.031+3.0), m2 = mix(0.5, sn2(w*0.17), k2);
          surfaceAlbedo = mix(surfaceAlbedo, surfaceAlbedo*vec3(1.06,0.80,0.58), bare*smoothstep(0.34,0.78,m0*0.55+m1*0.3+m2*0.15)*0.8);
          // Grass keeps the brightness of the place, or open parks look like camouflage
          surfaceAlbedo = mix(surfaceAlbedo, mix(vec3(0.085,0.112,0.036)*d, surfaceAlbedo*vec3(0.76,1.0,0.50), 0.65), bare*smoothstep(0.46,0.84,sn2(w*0.012+31.0)*0.40+m1*0.25+m2*0.35)*0.62);
          surfaceAlbedo = mix(surfaceAlbedo, rc, rk);
          surfaceAlbedo *= mix(1.0, 0.62, tP.x);
          gEmis = surfaceAlbedo*vec3(1.0,0.70,0.42)*tP.y*tP.z*0.05;
          gRough = mix(0.96, 0.66, tP.x*(1.0-green*0.6));
        }`,
      });
    }
    return m;
  }

  /** Paved and dirt streets. uv = (metres from centre, metres along), uv2 = (half width, lanes), color = (marking fade, paved, one-way, class). */
  road(): PBRMaterial {
    const m = this.pbr('road', '#ffffff', 0.9, 0, (mm) => {
      mm.alphaMode = 2;
      mm.transparencyMode = 2;
      mm.disableDepthWrite = true;
      mm.specularIntensity = 0.6;
      mm.useRadianceOverAlpha = false;
      mm.useSpecularOverAlpha = false;
    });
    if (!m.metadata) {
      m.metadata = true;
      const asphalt = this.texture('asphalt'), soil = this.texture('laterite');
      new SurfacePlugin(m, {
        name: 'road',
        attributes: { aRoad: 'vec4', aRoad2: 'vec4' },
        varyings: ['vec4 vRoad', 'vec4 vRoad2'],
        samplers: { rAsphalt: () => asphalt, rSoil: () => soil },
        uniforms: ['rP'],
        vertex: 'vRoad=aRoad; vRoad2=aRoad2;' + CLIP_BIAS,
        functions: NOISE,
        bind: (set) => set('rP', atmo.wetness, atmo.rain, atmo.night, 0),
        surface: `{
          float dist = length(vPositionW - vEyePosition.xyz);
          vec2 w = vPositionW.xz; float u = vRoad.x, v = vRoad.y, hw = vRoad.z, lanes = vRoad.w;
          float fade = vRoad2.x, paved = vRoad2.y, one = vRoad2.z, cls = vRoad2.w;
          float n1 = sn2(w*0.11), n2 = sn2(w*0.6), n3 = sn2(w*0.031+7.);
          vec3 a = toLin(texture2D(rAsphalt, w*0.19).rgb); float al = dot(a,vec3(0.33));
          vec3 asp = vec3(0.066,0.065,0.064)*mix(0.72,1.32,n3)*mix(1.0, clamp(al/0.10,0.45,1.8), 1.0-smoothstep(40.,320.,dist));
          float track = smoothstep(0.55,0.0,abs(abs(fract((u+hw)/max(2.*hw/max(lanes,1.),2.4))-0.5)-0.26)*3.4); asp *= 1.0 - 0.10*track;
          float patchy = smoothstep(0.70,0.74,sn2(w*0.17+3.))*step(1.5,cls); asp = mix(asp, asp*0.72, patchy);
          vec3 s = toLin(texture2D(rSoil, w*0.13).rgb); s = mix(vec3(dot(s,vec3(0.4,0.4,0.2)))*vec3(1.30,1.0,0.70), s, 0.30)*2.0;
          float edge = abs(u)/hw;
          float dusty = smoothstep(0.74, 1.0, edge + (n2-0.5)*0.22) * mix(0.55,0.95,step(2.5,cls));
          vec3 col = mix(s, mix(asp, s*0.8, dusty*0.75), paved);
          float al2 = paved>0.5 ? smoothstep(1.02, 0.955, edge + (n2-0.5)*0.05) : smoothstep(1.05, 0.52, edge + (n1-0.5)*0.45)*0.93;
          float mk = 0.0;
          if (paved > 0.5 && lanes > 1.5) {
            float lw = 2.0*hw/lanes; float p = (u+hw)/lw; float nb = floor(p+0.5); float dl = abs(p-nb)*lw; float aa = max(fwidth(u),0.012);
            float inner = step(0.5,nb)*step(nb,lanes-0.5);
            float centre = (one<0.5 && abs(nb-lanes*0.5)<0.25) ? 1.0 : 0.0;
            float dash = mix(step(fract(v/9.0),0.42), 1.0, centre*step(cls,1.5)*step(3.5,lanes));
            mk = inner*dash*smoothstep(0.075+aa,0.075-aa*0.4,dl)*clamp(0.15/aa,0.,1.);
            float de = abs(hw-0.32-abs(u)); mk = max(mk, step(cls,2.5)*smoothstep(0.07+aa,0.07-aa*0.4,de)*0.85*clamp(0.14/aa,0.,1.));
            mk *= fade*mix(0.35,1.0,smoothstep(0.25,0.6,n2*0.6+n1*0.5))*(1.0-smoothstep(260.,700.,dist));
          }
          col = mix(col, vec3(0.62,0.61,0.57), mk*0.9);
          float puddle = rP.x*smoothstep(0.50,0.66,n1*0.55+n3*0.5)*mix(0.7,1.0,paved);
          col *= mix(1.0,0.52,rP.x*0.8); col = mix(col, col*0.55, puddle);
          surfaceAlbedo = col; alpha = al2;
          if (rP.z > 0.5 && cls < 3.5 && paved > 0.5) { float lv = mod(v+19.,38.)-19.; float sd = mod(floor((v+19.)/38.),2.)<0.5 ? 1. : -1.; vec2 lq = vec2(u-sd*(hw-1.2), lv); float pool = exp(-dot(lq,lq)/95.); gEmis += col*vec3(1.0,0.66,0.32)*pool*3.4*smoothstep(0.5,0.9,rP.z)*alpha; }
          gRough = mix(mix(0.95,0.84,paved), mix(0.42,0.05,puddle), rP.x); gMetal = 0.0;
        }`,
      });
    }
    return m;
  }

  /** Buildings. aFac = (metres along wall, metres up, style, seed), aTint = wall or roof tint + lit fraction. */
  building(far: boolean): PBRMaterial {
    const m = this.pbr(far ? 'bldFar' : 'bldNear', '#ffffff', 0.85, 0, (mm) => {
      mm.specularIntensity = 0.7;
      if (far) mm.backFaceCulling = true;
    });
    if (!m.metadata) {
      m.metadata = true;
      const iron = this.texture('iron'), wall = this.texture('concrete');
      new SurfacePlugin(m, {
        name: far ? 'bfar' : 'bnear',
        attributes: { aFac: 'vec4', aTint: 'vec4' },
        varyings: ['vec4 vFac', 'vec4 vTint'],
        samplers: { bIron: () => iron, bWall: () => wall },
        uniforms: ['bP'],
        // Distant buildings are unit boxes: metres are recovered from the instance scale.
        vertex: far
          ? `{ vec3 sc = vec3(length(finalWorld[0].xyz), length(finalWorld[1].xyz), length(finalWorld[2].xyz)); vTint=aTint; float along = abs(normal.x)>0.5 ? sc.z : sc.x; float uu = abs(normal.x)>0.5 ? position.z : position.x; bool roof = normal.y>0.5; float st = floor(aFac.z); vFac = roof ? vec4(position.x*sc.x, position.z*sc.z, 20.+st, aFac.w) : vec4((uu+0.5)*along, position.y*sc.y, st, aFac.w); if(!roof && st<0.5) vTint.rgb = mix(vec3(0.62,0.56,0.45), vec3(0.75,0.72,0.66), fract(aFac.w*7.)); if(!roof && st>7.5) vTint.rgb = mix(vec3(0.70,0.62,0.46), vec3(0.80,0.74,0.60), fract(aFac.w*7.)); }`
          : 'vFac=aFac; vTint=aTint;',
        functions: `${NOISE}
          float bx(float x,float a,float b,float e){ return smoothstep(a-e,a+e,x)*smoothstep(b+e,b-e,x); }
          // Window with a frame and a mullion: x = glass, y = frame
          vec2 wd(vec2 p,vec4 r,vec2 e){ float o=bx(p.x,r.x,r.y,e.x)*bx(p.y,r.z,r.w,e.y); float g=bx(p.x,r.x+0.07,r.y-0.07,e.x)*bx(p.y,r.z+0.07,r.w-0.07,e.y)*(1.-bx(p.x,(r.x+r.y)*0.5-0.035,(r.x+r.y)*0.5+0.035,e.x)); return vec2(g,max(o-g,0.)); }
          vec3 paintc(float k){ return k<0.2?vec3(0.36,0.13,0.07):k<0.4?vec3(0.10,0.20,0.22):k<0.6?vec3(0.42,0.27,0.09):k<0.8?vec3(0.12,0.17,0.10):vec3(0.20,0.19,0.18); }`,
        bind: (set) => set('bP', atmo.night, atmo.wetness, atmo.time === 'night' ? 1 : 0, 0),
        surface: `{
          float dist = length(vPositionW - vEyePosition.xyz);
          float st = floor(vFac.z+0.5), seed = floor(vFac.w*2048.+0.5)/2048.; vec2 q = vFac.xy; vec3 tint = vTint.rgb;
          vec2 fw = max(fwidth(q), vec2(0.002));
          float lod = smoothstep(1.4, 0.35, max(fw.x,fw.y));
          if (st >= 19.5) { // ---- roofs
            float r = st-20.;
            // Sun and dust take the colour out of sheet and tiles, in patches: no roof keeps its paint
            { float tl = dot(tint,vec3(0.3,0.59,0.11)), wear = 0.34+0.34*smoothstep(0.3,0.75,sn2(q*0.23+seed*61.)*0.6+sn2(q*0.9+seed*23.)*0.4)*(0.6+0.8*fract(seed*29.7));
              tint = mix(tint, (vec3(tl)*0.75+0.035)*vec3(1.12,1.0,0.86), wear); }
            if (r < 0.5 || abs(r-5.)<0.5 || abs(r-7.)<0.5 || abs(r-6.)<0.5) {
              vec3 t = toLin(texture2D(bIron, q*0.22).rgb); float l = dot(t,vec3(0.33))/0.16;
              float big = step(4.5,r)*step(r,5.5); vec2 sh = floor(vec2(q.x/0.9,q.y/2.7)+seed*37.); float age = sh21(sh); float rust = smoothstep(0.44,0.80, sn2(vec2(q.x*0.75,q.y*0.11)+seed*91.)*0.5+sn2(vec2(q.x*2.9,q.y*0.4)+seed*13.)*0.2+age*0.3)*(1.-0.6*big);
              vec3 c = tint*mix(1.0,clamp(l,0.4,1.7),0.6)*mix(1.,0.84+0.3*age,lod); c *= 1.-0.28*lod*smoothstep(0.05,0.015,abs(fract(q.y/2.7+seed*37.)-0.5)*2.7-1.31); c = mix(c, vec3(0.20,0.085,0.045)*clamp(l,0.5,1.5), rust*0.62*step(0.18,fract(seed*17.3)));
              float cor = sin(q.x*41.)*0.5+0.5; c *= mix(1.0, 0.80+0.32*cor, lod*smoothstep(0.09,0.03,fw.x));
              surfaceAlbedo = c; gRough = mix(0.62,0.35,bP.y); gMetal = 0.18;
            } else if (r > 7.5) { // zinc: standing seams, dormer windows on the steep part
              float n = sn2(q*0.7+seed*30.); float seam = lod*smoothstep(0.06,0.02,abs(fract(q.x*1.6)-0.5)*0.62); surfaceAlbedo = tint*mix(0.8,1.12,n)*(1.-0.3*seam); gRough = mix(0.48,0.25,bP.y); gMetal = 0.35;
              float bi = floor(q.x/2.4), bp = q.x-bi*2.4; float dw = bx(bp,0.62,1.78,fw.x*0.7)*bx(q.y,0.35,2.55,fw.y*0.7)*step(q.y,5.)*step(sh21(vec2(bi,seed*41.)),0.72); float gl = dw*bx(bp,0.82,1.58,fw.x*0.7)*bx(q.y,0.6,2.25,fw.y*0.7);
              surfaceAlbedo = mix(surfaceAlbedo, vec3(0.62,0.56,0.44), dw-gl); surfaceAlbedo = mix(surfaceAlbedo, vec3(0.05,0.06,0.07), gl); gEmis = gl*step(1.-vTint.a*0.44, sh21(vec2(bi*1.7,seed*13.)))*bP.x*vec3(1.0,0.66,0.34)*0.45;
            } else {
              float n = sn2(q*0.35+seed*40.)*0.55+sn2(q*2.1)*0.3+sn2(q*9.)*0.15; surfaceAlbedo = tint*mix(0.56,0.88,n); gRough = mix(0.92,0.35,bP.y*smoothstep(0.5,0.7,n)); gMetal=0.;
            }
          } else { // ---- walls
            vec3 wtex = toLin(texture2D(bWall, q*0.17).rgb); float wl = clamp(dot(wtex,vec3(0.33))/0.27,0.6,1.4);
            float grime = smoothstep(0.9,0.0,q.y)*0.45 + smoothstep(0.55,0.9,sn2(vec2(q.x*0.9+seed*50.,q.y*0.16)))*0.22;
            vec3 c = tint*mix(1.,wl,0.7); c = mix(c, vec3(0.20,0.135,0.085), grime*0.62);
            float rgh = 0.88, met = 0.; vec3 em = vec3(0.);
            float fh = 3.1, fl = floor(q.y/fh), fy = q.y-fl*fh; float nightOn = bP.x;
            float bay = st<0.5?3.3: st<1.5?3.0: st<2.5?3.4: st<3.5?1.5: st<4.5?2.6: st<5.5?6.0: st<6.5?4.0: 2.4;
            float bi = floor(q.x/bay), bxp = q.x-bi*bay; float h = sh21(vec2(bi+seed*71.3, fl+seed*19.7)); float h2 = sh21(vec2(bi*1.7+seed*7.3, fl*2.3+3.1));
            vec2 e = fw*0.7; float bv = fract(vTint.a*37.71+0.13), bv2 = fract(vTint.a*113.3); vec3 trim = bv2<0.55 ? vec3(0.46,0.46,0.44) : bv2<0.8 ? vec3(0.075,0.05,0.035) : tint*1.25;
            if (st < 2.5) c = mix(c, mix(paintc(bv2)*1.6, tint*0.5, 0.35)*mix(1.,wl,0.7), bx(q.y,-2.,0.78,e.y)*step(0.42,bv)*0.85);
            float win = 0.; float shutter = 0.;
            if (st < 0.5) { // family house: small barred windows, one metal door
              float door = step(h,0.24)*step(fl,0.5); float wd = step(0.24,h)*step(h,0.78)*step(fl,1.5);
              float d1 = door*bx(bxp,1.0,2.0,e.x)*bx(fy,-1.,2.15,e.y); float w1 = wd*bx(bxp,1.0,2.15,e.x)*bx(fy,0.95,2.05,e.y);
              float bars = lod*smoothstep(0.03,0.02,abs(fract(bxp*7.)-0.5)*0.16)*0.6; c = mix(c, mix(vec3(0.05,0.09,0.13),vec3(0.13,0.06,0.03),step(0.5,h2)), d1);
              win = w1; c = mix(c, tint*1.12, bx(bxp,0.86,2.29,e.x)*bx(fy,0.81,2.19,e.y)*wd*(1.-w1)*0.8); c = mix(c, vec3(0.04,0.045,0.05)+bars*0.12, w1);
            } else if (st < 1.5) { // walk-up block with balcony slabs
              float sill = 0.35+0.6*step(0.45,h2);
              float log = step(bv,0.4)*step(abs(mod(bi+floor(bv2*3.),3.)-1.),0.1)*step(0.5,fl); // open loggia every third bay
              c = mix(c, paintc(bv2)*1.5, step(0.72,bv)*bx(fy,0.24,sill-0.05,e.y)*bx(bxp,0.4,2.5,e.x)*0.8);
              float hole = log*bx(bxp,0.12,2.88,e.x)*bx(fy,0.24,2.75,e.y); c = mix(c, tint*mix(0.10,0.30,smoothstep(0.3,2.7,fy)), hole);
              vec2 w1 = wd(vec2(bxp,fy),vec4(mix(0.55,0.75,log),mix(2.35,2.25,log),sill,2.35),e); win = w1.x; c = mix(c, vec3(0.035,0.045,0.055), win); c = mix(c, trim*mix(1.,0.4,log), w1.y);
              c = mix(c, tint*1.18, bx(bxp,0.45,2.45,e.x)*bx(fy,sill-0.12,sill,e.y)*(1.-log)); c *= 1.-0.42*bx(fy,2.35,2.62,e.y)*bx(bxp,0.4,2.5,e.x)*(1.-log)*lod;
              float rail = log*bx(bxp,0.12,2.88,e.x)*bx(fy,0.24,1.22,e.y); c = mix(c, mix(tint*0.92, trim, step(0.5,bv2)), rail*mix(0.7, bv2<0.5 ? 1. : max(step(0.72,fract(bxp*8.)),bx(fy,1.12,1.22,e.y)), lod)); win *= 1.-rail;
              float ac = step(0.76,h)*step(0.45,h2)*(1.-log)*bx(bxp,0.95,1.85,e.x)*bx(fy,0.3,0.82,e.y); c = mix(c, vec3(0.5,0.5,0.48)*(1.-0.6*lod*smoothstep(0.23,0.2,length(vec2(bxp-1.25,fy-0.56)))), ac);
              float slab = bx(fy,-0.1,0.24,e.y); c = mix(c, tint*0.76, slab);
            } else if (st < 2.5) { // shop front below, rooms above
              if (fl < 0.5) { shutter = bx(bxp,0.35,3.05,e.x)*bx(fy,0.02,2.35,e.y); vec3 sc = 0.5+0.5*cos(6.283*(sh21(vec2(bi,seed*31.))+vec3(0.,0.33,0.62))); sc = mix(vec3(dot(sc,vec3(0.33))),sc,0.75)*0.42; float ribs = 0.82+0.18*sin(fy*50.)*lod; float op = step(0.45,h2); c = mix(c, mix(sc*ribs, vec3(0.03,0.028,0.026), op*bx(bxp,0.5,2.9,e.x)), shutter); em += op*shutter*nightOn*vec3(1.0,0.72,0.38)*0.55; }
              else { vec2 w1 = wd(vec2(bxp,fy),vec4(0.8,2.6,0.85,2.3),e); win = w1.x; c = mix(c, vec3(0.035,0.045,0.055), win); c = mix(c, trim, w1.y); c = mix(c, tint*1.15, bx(bxp,0.7,2.7,e.x)*bx(fy,0.73,0.85,e.y)); c = mix(c, tint*0.78, bx(fy,-0.1,0.2,e.y)); float ac = step(0.7,h)*bx(bxp,1.2,2.1,e.x)*bx(fy,0.22,0.68,e.y); c = mix(c, vec3(0.48), ac); }
            } else if (st < 3.5) { // curtain wall
              float fr = 1.-bx(bxp,0.05,1.45,e.x)*bx(fy,0.08,3.02,e.y);
              if (bv < 0.46) { // light concrete bands, strips of windows between them
                vec3 band = mix(tint, vec3(0.60,0.57,0.50), 0.55)*mix(1.,wl,0.6)*mix(1.,0.86,grime); float up = 1.02+0.25*step(0.23,bv); float str = bx(fy,up,2.72,e.y); float mu = bx(bxp,0.06,1.44,e.x); float pier = bv<0.2 ? bx(mod(q.x,4.5),0.,0.55,e.x) : 0.; win = str*mu*(1.-pier);
                c = mix(band, vec3(0.04,0.055,0.065), win); c = mix(c, trim*0.8, str*(1.-mu)*(1.-pier)); c *= 1.-0.35*bx(fy,2.4,2.72,e.y)*win; c = mix(c, band*0.72, bx(fy,2.72,2.84,e.y)); rgh = 0.85; met = 0.;
              } else {
                float sp = bx(fy,-1.,0.62,e.y); vec3 kind = bv<0.62 ? vec3(0.13,0.20,0.25) : bv<0.76 ? vec3(0.12,0.21,0.19) : bv<0.88 ? vec3(0.21,0.16,0.10) : vec3(0.19,0.21,0.22);
                win = (1.-fr)*(1.-sp); vec3 gl = kind*mix(0.72,1.22,h)*mix(vec3(1.),tint*1.7,0.35); c = mix(gl, mix(tint,vec3(0.55),0.4)*0.75, fr*lod); c = mix(c, mix(gl*0.65, tint*0.45, step(0.8,bv2)), sp*0.75); rgh = mix(0.14,0.45,fr*lod); met = 0.68; }
            } else if (st < 4.5) { // concrete office grid with recessed windows
              vec2 w1 = wd(vec2(bxp,fy),vec4(0.35,2.25,0.75,2.65),e); win = w1.x; float shd = bx(bxp,0.35,2.25,e.x)*bx(fy,2.35,2.65,e.y); c = mix(c, vec3(0.035,0.05,0.062), win); c = mix(c, trim*0.8, w1.y); c *= 1.-0.5*shd; float fin = bx(bxp,-0.15,0.18,e.x); c = mix(c, tint*1.12, fin*0.6);
              if (bv > 0.55) { float bl = bx(mod(q.x,0.65),0.,0.16,e.x); float zone = bx(fy,0.3,2.85,e.y); c = mix(c, tint*mix(0.75,1.1,bl), zone*mix(0.35,bl,lod)); win *= 1.-zone*mix(0.35,bl,lod); c = mix(c, tint*0.95, 1.-zone); } // sun-breaker blades
            } else if (st < 5.5) { // warehouse sheet metal
              float cor = sin(q.x*22.)*0.5+0.5; vec3 mt = mix(vec3(0.34,0.36,0.37), tint, 0.45)*mix(1.,0.8+0.3*cor,lod*smoothstep(0.16,0.05,fw.x)); float base = bx(q.y,-1.,1.3,e.y); c = mix(mt, c*0.9, base); float dr = step(h,0.3)*step(q.y,4.4)*bx(bxp,1.,5.,e.x); c = mix(c, vec3(0.07,0.13,0.2)*(0.8+0.2*cor), dr); rgh=0.55; met=0.25*(1.-base); c = mix(c, vec3(0.20,0.10,0.055), 0.4*smoothstep(0.5,0.8,sn2(vec2(q.x*0.5,q.y*0.2)+seed*9.)));
            } else if (st < 6.5) { // church
              win = bx(bxp,1.4,2.6,e.x)*bx(q.y,1.4,4.6,e.y); vec3 stain = 0.5+0.5*cos(6.283*(sn2(q*2.)+vec3(0.,0.33,0.67))); c = mix(c, stain*0.12, win); em += win*stain*nightOn*0.35; win=0.;
            } else if (st > 8.5) { // plot walls and steel gates
              if (st > 9.5) { c = tint*(0.8+0.2*step(0.5,fract(q.x*2.2)))*mix(1.,0.75,bx(q.y,0.9,1.0,e.y)); rgh=0.5; met=0.3; } else { c = mix(c, tint*0.7, bx(q.y,1.98,2.6,e.y)); }
            } else if (st > 7.5) { // Parisian stone: tall windows, shutters, iron balconies on the second and fifth floors
              float bandl = lod*(1.-smoothstep(0.02,0.05,abs(fract(q.y/0.62)-0.5)*0.62))*step(fl,0.5); c = mix(c, c*0.8, bandl*0.5);
              if (fl < 0.5 && sh21(vec2(floor(q.x/9.6),seed*17.)) > 0.35) { float sx = q.x-floor(q.x/4.8)*4.8; float sf = bx(sx,0.35,4.45,e.x)*bx(fy,0.35,2.55,e.y); vec3 sc = 0.5+0.5*cos(6.283*(sh21(vec2(floor(q.x/9.6),seed*5.))+vec3(0.,0.33,0.62))); c = mix(c, sc*0.16+0.02, bx(sx,0.15,4.65,e.x)*bx(fy,0.,2.95,e.y)); c = mix(c, vec3(0.03), sf); em += sf*nightOn*vec3(1.0,0.76,0.44)*0.5; }
              else { win = bx(bxp,0.66,1.74,e.x)*bx(fy,0.32,2.62,e.y); c = mix(c, tint*1.12, bx(bxp,0.5,1.9,e.x)*bx(fy,0.2,2.8,e.y)*(1.-win)); c = mix(c, vec3(0.035,0.045,0.055), win); float shu = (bx(bxp,0.1,0.6,e.x)+bx(bxp,1.8,2.3,e.x))*bx(fy,0.32,2.62,e.y)*step(0.62,fract(seed*23.)); c = mix(c, vec3(0.42,0.45,0.46), shu*0.9);
                float rail = bx(fy,0.05,1.0,e.y)*max(step(abs(fl-2.),0.4),step(abs(fl-5.),0.4)); c = mix(c, vec3(0.02), rail*mix(0.45, step(0.55,fract(q.x*7.)), lod)); c = mix(c, tint*0.78, bx(fy,-0.1,0.12,e.y)); }
            } else { // school: claustra bands
              win = bx(fy,1.1,2.4,e.y)*(1.-bx(bxp,-0.2,0.25,e.x)); float cl = step(0.5,fract(q.x*3.))*step(0.5,fract(q.y*3.)); c = mix(c, mix(vec3(0.05),tint*0.8,cl*lod), win); c = mix(c, vec3(0.05,0.12,0.24), bx(q.y,-1.,1.0,e.y)*0.75); win*=0.4;
            }
            // Lit rooms differ in lamp colour and strength, and are brighter under the ceiling; dark panes mirror the sky
            float lit = win*step(1.-vTint.a*0.44, h2)*nightOn; vec3 lc = mix(mix(vec3(1.0,0.56,0.24), vec3(1.0,0.74,0.46), fract(h*7.3)), vec3(0.72,0.86,1.0), step(0.84,h));
            em += lc*lit*mix(0.14,0.62,fract(h*3.7+h2))*(0.45+0.75*smoothstep(0.3,2.6,fy));
            float pane = win*(1.-lit*0.9)*step(0.5,st)*(1.-step(2.5,st)*step(st,3.5));
            c = mix(c, vec3(0.19,0.235,0.27)*mix(0.45,1.2,h2), pane*0.85);
            rgh = mix(rgh, 0.1, win*step(0.5,st)*0.9); met = mix(met, 0.7, pane);
            // Street lamps reach the lower floors
            em += c*vec3(1.0,0.68,0.36)*bP.z*exp(-max(q.y,0.)*0.13)*0.085*(1.-pane); if(bP.y>0.) c*=0.8;
            surfaceAlbedo = c; gRough = rgh; gMetal = met; gEmis = em;
          }
        }`,
      });
    }
    return m;
  }

  /** Tree crowns: alpha-tested cards lit as a soft volume, swaying with the wind. */
  /**
   * Leaves, fronds and grass on alpha-tested cards. Each plant gets its own shade of green from its position, and leaves
   * light up when the sun shines through them.
   */
  foliage(key: string, tex: Texture | DynamicTexture, tint: string, kind: 1 | 2 | 3 = 1, bloom = 1): PBRMaterial {
    const m = this.pbr(key, '#ffffff', 0.92, 0, (mm) => {
      mm.albedoTexture = tex;
      mm.albedoColor = hex(tint);
      mm.transparencyMode = 1;
      mm.alphaCutOff = 0.42;
      mm.backFaceCulling = false;
      mm.twoSidedLighting = false;
      mm.specularIntensity = 0.25;
    });
    if (!m.metadata) {
      m.metadata = true;
      new SurfacePlugin(m, {
        // One name per variant: Babylon keys compiled shaders by their defines, so two variants under one name would share the first one built
        name: `foliage${kind}${bloom < 1 ? '_b' + Math.round(bloom * 100) : ''}`,
        uniforms: ['fW', 'fS'],
        varyings: ['vec3 vOrg'],
        bind: (set) => { bindWind(set); set('fS', atmo.sunDir.x, atmo.sunDir.y, atmo.sunDir.z, (1 - atmo.night) * (1 - atmo.veil * 0.7)); },
        vertexFunctions: SWAY,
        vertexWorld: swayAt(kind, kind === 2 ? '1.0 - uvUpdated.y' : '0.0'),
        vertex: 'vOrg = finalWorld[3].xyz;',
        functions: 'float fH(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }',
        surface: `${bloom < 1 ? `if (fH(floor(vOrg.xz*3.)+17.) > ${bloom.toFixed(2)}) discard;` : ''} gRough=0.9; gMetal=0.; float up = 0.70+0.42*clamp(normalW.y*0.5+0.5,0.,1.);
          float h1 = fH(floor(vOrg.xz*3.)+3.), h2 = fH(floor(vOrg.zx*3.)+9.);
          vec3 tint = mix(vec3(1.08,1.0,0.78), vec3(0.86,1.0,1.08), h1) * (0.84 + 0.3*h2);
          tint = mix(tint, vec3(1.3,1.02,0.5), step(0.94, h1) * ${kind === 3 ? '0.0' : '0.5'});
          surfaceAlbedo = mix(vec3(dot(surfaceAlbedo,vec3(0.3,0.55,0.15))), surfaceAlbedo, 0.72)*up*2.1*vec3(1.08,1.0,0.9)*tint;
          float bl = pow(max(dot(normalize(vPositionW - vEyePosition.xyz), fS.xyz), 0.), 6.) * fS.w;
          gEmis = surfaceAlbedo * vec3(0.9, 1.15, 0.4) * bl * 0.35;${kind === 3 ? ' surfaceAlbedo *= mix(0.45, 1.0, smoothstep(0.0, 0.7, vMainUV1.y));' : ''}`,
      });
    }
    return m;
  }

  /** Trunks, branches and stems that bend with the leaves they carry. */
  bark(key: string, color: string, tex: string | null): PBRMaterial {
    const m = this.pbr(key, color, 0.95, 0, (mm) => { if (tex) mm.albedoTexture = this.texture(tex); });
    if (!m.metadata) {
      m.metadata = true;
      new SurfacePlugin(m, { name: 'bark', uniforms: ['fW'], bind: bindWind, vertexFunctions: SWAY, vertexWorld: swayAt(0, '0.0') });
    }
    return m;
  }

  dispose() {
    for (const m of this.cache.values()) m.dispose(true, false);
    for (const t of this.tex.values()) t.dispose();
    this.cache.clear();
    this.tex.clear();
  }
}
