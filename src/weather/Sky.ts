import type { Scene } from '@babylonjs/core/scene';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Effect } from '@babylonjs/core/Materials/effect';
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture';
import { RawCubeTexture } from '@babylonjs/core/Materials/Textures/rawCubeTexture';
import { Constants } from '@babylonjs/core/Engines/constants';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3, Vector4 } from '@babylonjs/core/Maths/math.vector';
import { ToHalfFloat } from '@babylonjs/core/Misc/textureTools';
import { HDRFiltering } from '@babylonjs/core/Materials/Textures/Filtering/hdrFiltering';
import { CubeMapToSphericalPolynomialTools } from '@babylonjs/core/Misc/HighDynamicRange/cubemapToSphericalPolynomial';
import type { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture';
import { clamp01, smoothstep } from '@/core/math';
import { atmo, skyColor } from './atmosphere';

Effect.ShadersStore['usimSkyVertexShader'] = `
precision highp float;
attribute vec3 position;
uniform mat4 viewProjection;
uniform vec3 eye;
varying vec3 vDir;
void main(){ vDir = position; vec4 p = viewProjection * vec4(position * 1000.0 + eye, 1.0); gl_Position = p; }`;
Effect.ShadersStore['usimSkyFragmentShader'] = `
precision highp float;
varying vec3 vDir;
uniform sampler2D lut; uniform sampler2D noiseMap;
uniform vec3 sunDir; uniform vec3 lightDir; uniform vec3 lightColor; uniform vec4 params; uniform vec4 cloudP; uniform vec3 ambient; uniform vec2 wind; uniform vec4 fogP; uniform vec3 hazeSun;
// params: night, cirrus, time, flash ; cloudP: coverage2D, exposure, overcast, _
float h21(vec2 p){ p = fract(p*vec2(234.34,435.345)); p += dot(p,p+34.23); return fract(p.x*p.y); }
void main(){
  vec3 d = normalize(vDir);
  vec2 sh = normalize(sunDir.xz + vec2(1e-5));
  vec2 dh = normalize(d.xz + vec2(1e-5));
  float az = acos(clamp(dot(sh,dh),-1.,1.))/3.14159265;
  float el = max(d.y,0.0);
  vec3 col = texture2D(lut, vec2(az*0.984+0.008, sqrt(el)*0.984+0.008)).rgb;
  float cs = dot(d, lightDir);
  // The lowest band takes the colour of the haze over the ground, so land and sky meet without a line
  float hs = pow(clamp(dot(d, sunDir)*0.5+0.5, 0., 1.), 6.);
  col = mix(col, mix(fogP.rgb, hazeSun, hs), exp(-max(d.y,0.)*34.)*0.92);
  if(d.y<0.0) col *= mix(1., 0.8, smoothstep(0.0,-0.25,d.y));
  float overc = cloudP.z;
  if (params.x > 0.95) {
    float disc = smoothstep(0.99988,0.99993,cs);
    col += vec3(0.95,0.93,0.86)*disc*(1.4-0.5*h21(floor(d.xz*300.)))*(1.-overc) + vec3(0.10,0.13,0.2)*pow(max(cs,0.),240.)*(1.-overc);
  } else {
    float disc = smoothstep(0.999955,0.99998,cs);
    col += lightColor*(disc*60.0 + pow(max(cs,0.),1800.)*3.0 + pow(max(cs,0.),90.)*0.16)*(1.-overc*0.98);
  }
  float up = smoothstep(0.02,0.25,d.y);
  if (params.x > 0.6) {
    vec3 q = d*190.0; vec3 c = floor(q); float r = h21(c.xy + c.z*17.13);
    if (r > 0.986) { vec3 f = fract(q)-0.5; float s = smoothstep(0.22,0.0,length(f)); float tw = 0.7+0.3*sin(params.z*3.+r*900.); col += vec3(0.75,0.85,1.)*s*tw*(r-0.986)*60.*up*(params.x-0.6)*2.2*(1.-overc); }
    float mw = texture2D(noiseMap, d.xz*0.7+d.y*0.3).r; float band = exp(-pow(dot(d,normalize(vec3(0.5,0.35,-0.6)))*3.2,2.)); col += vec3(0.05,0.06,0.09)*band*mw*mw*up*(params.x-0.6)*1.6*(1.-overc);
  }
  if (d.y > 0.01) {
    vec2 uv = d.xz/(d.y+0.12);
    // High cirrus
    float n = texture2D(noiseMap, uv*vec2(0.055,0.13)+wind*0.00004+0.2).r*0.6 + texture2D(noiseMap, uv*vec2(0.17,0.4)+0.7).r*0.4;
    float ci = smoothstep(1.02-params.y*0.62, 1.25-params.y*0.35, n+0.25)*params.y*smoothstep(0.01,0.22,d.y);
    vec3 cc = lightColor*(0.42+0.9*pow(max(cs,0.),8.)) *(params.x>0.95?0.05:0.55) + ambient*0.55;
    col = mix(col, cc, ci*0.62*(1.-overc*0.6));
    if (cloudP.x > 0.0) { // 2D cumulus layer for the LOW preset and very distant cover
      float m = texture2D(noiseMap, uv*0.075+wind*0.00009).r*0.62+texture2D(noiseMap, uv*0.31+wind*0.0002).r*0.27+texture2D(noiseMap, uv*1.1).r*0.11;
      float a = smoothstep(0.78-cloudP.x*0.55, 0.92-cloudP.x*0.45, m)*smoothstep(0.015,0.14,d.y);
      float sh2 = texture2D(noiseMap, (uv+lightDir.xz*0.35)*0.075+wind*0.00009).r;
      vec3 c2 = ambient*1.0 + lightColor*(params.x>0.95?0.04:0.9)*clamp(1.35-sh2*1.15,0.12,1.)*(1.-overc*0.85);
      col = mix(col, c2*(1.-0.35*overc), a);
    }
  }
  // Ground fog hides the sky too: fogP = haze colour, optical depth straight up from the eye
  col = mix(col, fogP.rgb, 1.-exp(-fogP.w/max(d.y,0.004)));
  col += params.w*vec3(0.5,0.55,0.8);
  gl_FragColor = vec4(col, 1.0);
}`;

const LUT = 64;

/** Sky dome, scattering lookup, image-based lighting. Rebuilt when time or weather changes. */
export class Sky {
  readonly dome: Mesh;
  private mat: ShaderMaterial;
  private lut: RawTexture;
  private noise: RawTexture;
  private env: BaseTexture | null = null;
  private time = 0;
  private haze = new Vector4();
  /** 0 disables the flat cloud layer (volumetric clouds take over). */
  flatClouds = 0;

  constructor(private scene: Scene) {
    this.dome = new Mesh('sky', scene);
    const s = 1.0;
    const vd = new VertexData();
    vd.positions = [-s, -s, -s, s, -s, -s, s, s, -s, -s, s, -s, -s, -s, s, s, -s, s, s, s, s, -s, s, s];
    vd.indices = [0, 1, 2, 0, 2, 3, 5, 4, 7, 5, 7, 6, 4, 0, 3, 4, 3, 7, 1, 5, 6, 1, 6, 2, 3, 2, 6, 3, 6, 7, 4, 5, 1, 4, 1, 0];
    vd.applyToMesh(this.dome);
    this.mat = new ShaderMaterial('skyMat', scene, 'usimSky', {
      attributes: ['position'],
      uniforms: ['viewProjection', 'eye', 'sunDir', 'lightDir', 'lightColor', 'params', 'cloudP', 'ambient', 'wind', 'fogP', 'hazeSun'],
      samplers: ['lut', 'noiseMap'],
    });
    this.mat.backFaceCulling = false;
    this.mat.disableDepthWrite = true;
    this.dome.material = this.mat;
    this.dome.infiniteDistance = false;
    this.dome.alwaysSelectAsActiveMesh = true;
    this.dome.isPickable = false;
    this.dome.renderingGroupId = 0;
    this.dome.applyFog = false;
    this.lut = new RawTexture(new Uint16Array(LUT * LUT * 4), LUT, LUT, Constants.TEXTUREFORMAT_RGBA, scene, false, false, Constants.TEXTURE_BILINEAR_SAMPLINGMODE, Constants.TEXTURETYPE_HALF_FLOAT);
    this.lut.wrapU = this.lut.wrapV = 0;
    this.noise = makeCloudNoise2D(scene);
    this.mat.setTexture('lut', this.lut);
    this.mat.setTexture('noiseMap', this.noise);
    this.dome.onBeforeRenderObservable.add(() => {
      const e = this.mat;
      const cam = scene.activeCamera!;
      e.setVector3('eye', cam.globalPosition);
      e.setColor3('hazeSun', atmo.hazeSun);
      const tau = atmo.fogInvHeight > 1 / 900 ? smoothstep(1 / 900, 1 / 400, atmo.fogInvHeight) * (atmo.fogDensity / atmo.fogInvHeight) * Math.exp(-Math.max(cam.globalPosition.y, 0) * atmo.fogInvHeight) : 0;
      e.setVector4('fogP', this.haze.set(atmo.hazeSky.r, atmo.hazeSky.g, atmo.hazeSky.b, tau));
    });
  }

  private job: { row: number; data: Uint16Array; lut: Float32Array } | null = null;
  /** A new sky is being computed, a few rows per frame. */
  get busy() {
    return !!this.job;
  }
  /** Computes the whole sky at once. */
  rebuild() {
    this.begin();
    this.rows(LUT);
  }
  /** Starts a new sky that gets ready over the next frames, without a visible pause. */
  begin() {
    this.job = { row: 0, data: new Uint16Array(LUT * LUT * 4), lut: new Float32Array(LUT * LUT * 3) };
  }
  private rows(n: number) {
    const J = this.job!, { data, lut } = J, c = new Color3();
    const sx = atmo.sunDir.x, sz = atmo.sunDir.z, sl = Math.hypot(sx, sz) || 1;
    for (const end = Math.min(LUT, J.row + n); J.row < end; J.row++) {
      const j = J.row, el = Math.pow(j / (LUT - 1), 2);
      const ch = Math.sqrt(1 - el * el);
      for (let i = 0; i < LUT; i++) {
        const az = (i / (LUT - 1)) * Math.PI;
        const ca = Math.cos(az), sa = Math.sin(az);
        const hx = (sx / sl) * ca - (sz / sl) * sa, hz = (sx / sl) * sa + (sz / sl) * ca;
        skyColor(hx * ch, el, hz * ch, c);
        const k = (j * LUT + i) * 4;
        data[k] = ToHalfFloat(c.r);
        data[k + 1] = ToHalfFloat(c.g);
        data[k + 2] = ToHalfFloat(c.b);
        data[k + 3] = 15360;
        lut.set([c.r, c.g, c.b], (j * LUT + i) * 3);
      }
    }
    if (J.row < LUT) return;
    this.job = null;
    this.lut.update(data);
    this.buildEnvironment(lut);
  }

  /** Reflections and ambient light come from the same sky, with a neutral ground below the horizon. */
  private buildEnvironment(lut: Float32Array) {
    const N = 64;
    const faces: Uint16Array[] = [];
    const floats: Float32Array[] = [];
    const sx = atmo.sunDir.x, sz = atmo.sunDir.z, sl = Math.hypot(sx, sz) || 1;
    const cov = atmo.cloudCoverage;
    const cloud = [atmo.ambient.r * 0.75 + atmo.lightColor.r * atmo.lightIntensity * 0.13, atmo.ambient.g * 0.75 + atmo.lightColor.g * atmo.lightIntensity * 0.13, atmo.ambient.b * 0.75 + atmo.lightColor.b * atmo.lightIntensity * 0.13];
    const g = clamp01(atmo.lightDir.y) * atmo.lightIntensity * 0.22;
    const ground = [atmo.ambient.r * 0.28 + g * atmo.lightColor.r * 0.62, atmo.ambient.g * 0.27 + g * atmo.lightColor.g * 0.55, atmo.ambient.b * 0.23 + g * atmo.lightColor.b * 0.42];
    for (let f = 0; f < 6; f++) {
      const h = new Uint16Array(N * N * 4), fl = new Float32Array(N * N * 4);
      for (let j = 0; j < N; j++)
        for (let i = 0; i < N; i++) {
          const u = ((i + 0.5) / N) * 2 - 1, v = 1 - ((j + 0.5) / N) * 2;
          let x = 0, y = 0, z = 0;
          if (f === 0) [x, y, z] = [1, v, -u];
          else if (f === 1) [x, y, z] = [-1, v, u];
          else if (f === 2) [x, y, z] = [u, 1, -v];
          else if (f === 3) [x, y, z] = [u, -1, v];
          else if (f === 4) [x, y, z] = [u, v, 1];
          else [x, y, z] = [-u, v, -1];
          const l = Math.hypot(x, y, z);
          x /= l; y /= l; z /= l;
          const dl = Math.hypot(x, z) || 1e-6;
          const az = Math.acos(Math.max(-1, Math.min(1, (x * sx + z * sz) / (dl * sl)))) / Math.PI;
          const jj = Math.min(LUT - 1, Math.round(Math.sqrt(Math.max(y, 0)) * (LUT - 1))), ii = Math.min(LUT - 1, Math.round(az * (LUT - 1)));
          const k = (jj * LUT + ii) * 3, o = (j * N + i) * 4;
          const t = clamp01(y * 14 + 0.5);
          const cl = cov * 0.55 * clamp01(y * 6);
          for (let c = 0; c < 3; c++) {
            const s = lut[k + c] * (1 - cl) + cloud[c] * cl;
            const val = ground[c] * (1 - t) + s * t;
            fl[o + c] = val;
            h[o + c] = ToHalfFloat(val);
          }
          fl[o + 3] = 1;
          h[o + 3] = 15360;
        }
      faces.push(h);
      floats.push(fl);
    }
    const old = this.env;
    const tex = new RawCubeTexture(this.scene, faces, N, Constants.TEXTUREFORMAT_RGBA, Constants.TEXTURETYPE_HALF_FLOAT, true, false, Constants.TEXTURE_TRILINEAR_SAMPLINGMODE);
    tex.gammaSpace = false;
    tex.sphericalPolynomial = CubeMapToSphericalPolynomialTools.ConvertCubeMapToSphericalPolynomial({
      size: N, right: floats[0], left: floats[1], up: floats[2], down: floats[3], front: floats[4], back: floats[5], format: Constants.TEXTUREFORMAT_RGBA, type: Constants.TEXTURETYPE_FLOAT, gammaSpace: false,
    });
    this.env = tex;
    this.scene.environmentTexture = tex;
    this.scene.environmentIntensity = 1;
    try {
      const filter = new HDRFiltering(this.scene.getEngine(), { hdrScale: 1 });
      const sp = tex.sphericalPolynomial;
      void Promise.resolve(filter.prefilter(tex)).then(() => { if (this.env === tex) tex.sphericalPolynomial = sp; }).catch(() => undefined);
    } catch (e) {
      console.warn('[sky] reflection prefilter skipped', e);
    }
    if (old) setTimeout(() => old.dispose(), 100);
  }

  update(dt: number) {
    this.time += dt;
    if (this.job) this.rows(3);
    const m = this.mat;
    m.setVector3('sunDir', atmo.sunDir);
    m.setVector3('lightDir', atmo.lightDir);
    m.setColor3('lightColor', atmo.lightColor);
    m.setColor3('ambient', atmo.ambient);
    m.setVector4('params', { x: atmo.stars, y: atmo.cirrus, z: this.time, w: atmo.flash * 0.35 } as never);
    m.setVector4('cloudP', { x: this.flatClouds, y: atmo.exposure, z: overcast(), w: 0 } as never);
    m.setVector2('wind', { x: atmo.wind.x * this.time, y: atmo.wind.z * this.time } as never);
  }

  dispose() {
    this.dome.dispose(false, true);
    this.lut.dispose();
    this.noise.dispose();
    this.env?.dispose();
  }
}

export const overcast = () => atmo.veil;

function makeCloudNoise2D(scene: Scene): RawTexture {
  // Tileable value-noise fbm, 256 px.
  const N = 256, d = new Uint8Array(N * N * 4);
  const lat = (P: number, seed: number) => {
    const g = new Float32Array(P * P);
    let s = seed;
    for (let i = 0; i < g.length; i++) { s = (Math.imul(s, 1103515245) + 12345) >>> 0; g[i] = ((s >>> 8) & 0xffff) / 65535; }
    return g;
  };
  const oct = [4, 8, 16, 32, 64].map((p, i) => [p, lat(p, 977 + i * 131)] as const);
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      let v = 0, a = 0.5, n = 0;
      for (const [P, g] of oct) {
        const fx = (x / N) * P, fy = (y / N) * P, xi = Math.floor(fx), yi = Math.floor(fy);
        const u = fx - xi, w = fy - yi, su = u * u * (3 - 2 * u), sw = w * w * (3 - 2 * w), x1 = (xi + 1) % P, y1 = (yi + 1) % P;
        v += a * ((g[yi * P + xi] * (1 - su) + g[yi * P + x1] * su) * (1 - sw) + (g[y1 * P + xi] * (1 - su) + g[y1 * P + x1] * su) * sw);
        n += a;
        a *= 0.55;
      }
      const k = (y * N + x) * 4, q = Math.round((v / n) * 255);
      d[k] = d[k + 1] = d[k + 2] = q;
      d[k + 3] = 255;
    }
  const t = new RawTexture(d, N, N, Constants.TEXTUREFORMAT_RGBA, scene, true, false, Constants.TEXTURE_TRILINEAR_SAMPLINGMODE);
  t.wrapU = t.wrapV = 1;
  return t;
}
export const skyUp = Vector3.Up();
