import type { Scene } from '@babylonjs/core/scene';
import type { Camera } from '@babylonjs/core/Cameras/camera';
import { PostProcess } from '@babylonjs/core/PostProcesses/postProcess';
import { Effect } from '@babylonjs/core/Materials/effect';
import { Constants } from '@babylonjs/core/Engines/constants';
import { RawTexture3D } from '@babylonjs/core/Materials/Textures/rawTexture3D';
import { DefaultRenderingPipeline } from '@babylonjs/core/PostProcesses/RenderPipeline/Pipelines/defaultRenderingPipeline';
import '@babylonjs/core/PostProcesses/RenderPipeline/postProcessRenderPipelineManagerSceneComponent';
import { ImageProcessingConfiguration } from '@babylonjs/core/Materials/imageProcessingConfiguration';
import { ColorCurves } from '@babylonjs/core/Materials/colorCurves';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { atmo } from '@/weather/atmosphere';
import { overcast } from '@/weather/Sky';
import { settings, type QualityProfile } from '@/settings/SettingsManager';
import { FOG_GLSL } from './WorldFogPlugin';
import { buildCloudVolume } from '@/weather/cloudNoise';

const RAY = `
uniform vec3 cFwd; uniform vec3 cRight; uniform vec3 cUp; uniform vec3 eye; uniform vec4 dp;
float viewZ(float d){ return dp.x / (d * dp.y + dp.z); }
vec3 rayDir(vec2 uv){ return cFwd + (uv.x*2.-1.)*cRight + (uv.y*2.-1.)*cUp; }
float ign(vec2 p){ return fract(52.9829189*fract(dot(p,vec2(0.06711056,0.00583715)))); }
`;

Effect.ShadersStore['usimCloudFragmentShader'] = `
precision highp float; precision highp sampler3D;
varying vec2 vUV;
uniform sampler2D textureSampler; uniform highp sampler2D depthSampler; uniform sampler3D volume;
uniform vec4 layer; // base, top, coverage, density
uniform vec4 misc;  // time, steps, flash, night
uniform vec3 lightDir; uniform vec3 lightCol; uniform vec3 ambTop; uniform vec3 ambBot; uniform vec3 wind;
uniform vec4 wfSunDir; uniform vec4 wfSunCol; uniform vec4 wfSkyCol;
${RAY}
${FOG_GLSL}
float dens(vec3 p, bool fine){
  float h = (p.y-layer.x)/(layer.y-layer.x);
  if(h<=0.||h>=1.) return 0.;
  vec3 q = p + wind*misc.x;
  float cov = texture(volume, vec3(q.xz/29000., 0.37)).r*0.65 + texture(volume, vec3(q.xz/9500., 0.81)).r*0.35;
  float c = clamp((cov-(1.-layer.z)*0.92+0.10)*2.6,0.,1.);
  if(c<=0.01) return 0.;
  float prof = smoothstep(0.,0.10,h)*smoothstep(1.,0.18+0.62*c,h);
  float n = texture(volume, q/vec3(4300.,3300.,4300.)).g;
  float d = n*prof - (1.-c)*0.55 - 0.18;
  if(d<=0.) return 0.;
  if(fine){ float e = texture(volume, q/760.).b*0.7+texture(volume, q/270.).b*0.3; d -= e*0.20*(1.-d*0.8); }
  return clamp(d*2.6,0.,1.)*layer.w;
}
float bayer2(vec2 a){ a=floor(a); return fract(a.x*0.5+a.y*a.y*0.75); }
float hg(float c,float g){ float g2=g*g; return (1.-g2)/(12.566*pow(1.+g2-2.*g*c,1.5)); }
void main(){
  float depth = texture2D(depthSampler, vUV).r;
  vec3 rd0 = rayDir(vUV); float l0 = length(rd0); vec3 rd = rd0/l0;
  float maxT = depth<=0. ? 60000. : viewZ(depth)*l0;
  float tA, tB;
  if(abs(rd.y)<1e-4) rd.y = 1e-4;
  float t0=(layer.x-eye.y)/rd.y, t1=(layer.y-eye.y)/rd.y;
  tA=max(min(t0,t1),0.); tB=min(max(t0,t1),maxT);
  tB=min(tB, tA+22000.);
  gl_FragColor=vec4(0.,0.,0.,1.);
  if(tB<=tA||tA>46000.) return;
  float steps = misc.y;
  float T=1.; vec3 L=vec3(0.); float wsum=0., dsum=0.;
  float cosT=dot(rd,lightDir);
  float ph = mix(hg(cosT,0.62),hg(cosT,-0.18),0.45)*9.0+0.12;
  float jitter=bayer2(gl_FragCoord.xy*0.5)*0.25+bayer2(gl_FragCoord.xy)+0.03125;
  float span=tB-tA;
  float ds=max(span/steps, 28.);
  float t=tA+ds*jitter;
  for(int i=0;i<96;i++){
    if(float(i)>=steps||t>tB||T<0.02) break;
    vec3 p=eye+rd*t;
    float d=dens(p,t<14000.);
    if(d>0.003){
      float sd=0.; float sl=70.;
      for(int k=0;k<4;k++){ sd+=dens(p+lightDir*sl,false)*sl*0.9; sl*=2.1; }
      float beer=exp(-sd*0.0058), beer2=exp(-sd*0.0012)*0.28;
      float powder=1.-exp(-d*3.4);
      float h=clamp((p.y-layer.x)/(layer.y-layer.x),0.,1.);
      vec3 amb=mix(ambBot,ambTop,h);
      vec3 S=lightCol*(beer+beer2)*ph*mix(0.62,1.,powder)+amb*(0.55+0.45*h);
      S+=vec3(0.7,0.75,1.)*misc.z*(1.-h)*1.6;
      float ext=d*0.0125; float a=1.-exp(-ext*ds);
      L+=T*S*a; T*=1.-a; wsum+=a*T; dsum+=a*T*t;
    }
    t+=ds;
  }
  float mt = wsum>0.? dsum/wsum : tA;
  vec3 col = T<0.999 ? L/(1.-T) : vec3(0.);
  col = wfApply(col, eye+rd*mt, eye, wfSunDir, wfSunCol, wfSkyCol);
  float fade=smoothstep(46000.,24000.,tA);
  float a=(1.-T)*fade;
  gl_FragColor=vec4(col*a,1.-a);
}`;

Effect.ShadersStore['usimAoFragmentShader'] = `
precision highp float;
varying vec2 vUV;
uniform sampler2D textureSampler; uniform highp sampler2D depthSampler; uniform vec2 px; uniform float fscale;
${RAY}
float bayer2(vec2 a){ a=floor(a); return fract(a.x*0.5+a.y*a.y*0.75); }
vec3 posAt(vec2 uv){ float d=texture2D(depthSampler,uv).r; float z=d<=0.?60000.:viewZ(d); return rayDir(uv)*z; }
void main(){
  // Middle of a depth texel: at half size the coordinates fall between two of them, and rounding would draw stripes
  vec2 u0=(floor(vUV/px+0.25)+0.5)*px;
  float d0=texture2D(depthSampler,u0).r; float z=d0<=0.?60000.:viewZ(d0);
  if(z>1400.){ gl_FragColor=vec4(1.); return; }
  vec3 P=rayDir(u0)*z;
  vec3 dx=posAt(u0+vec2(px.x,0.))-P, dx2=P-posAt(u0-vec2(px.x,0.)); if(dot(dx2,dx2)<dot(dx,dx)) dx=dx2;
  vec3 dy=posAt(u0+vec2(0.,px.y))-P, dy2=P-posAt(u0-vec2(0.,px.y)); if(dot(dy2,dy2)<dot(dy,dy)) dy=dy2;
  vec3 N=normalize(cross(dy,dx)); if(dot(N,P)>0.) N=-N;
  float R=mix(0.9,3.2,smoothstep(5.,60.,z))+4.8*smoothstep(60.,420.,z); float rs=min(fscale*R/z,0.16);
  // Sixteen turns laid out on 4x4 texels, which the box filter of the composite averages away
  float a0=(bayer2(gl_FragCoord.xy*0.5)*0.25+bayer2(gl_FragCoord.xy))*6.2831; float ao=0.;
  for(int i=0;i<11;i++){ float f=(float(i)+0.5)/11.; float a=a0+f*6.2831*3.; vec2 o=vec2(cos(a),sin(a))*rs*f; o.x*=px.x/px.y; vec2 us=(floor((u0+o)/px)+0.5)*px; vec3 v=posAt(us)-P; float vv=dot(v,v); float vn=dot(v,N)-0.012*z*0.12-0.02; ao+=max(vn,0.)/(vv+0.05)*smoothstep(R*R*1.6,0.,vv)*R; }
  ao=clamp(1.-ao*2.1/11.,0.,1.);
  gl_FragColor=vec4(mix(ao,1.,smoothstep(700.,1400.,z)));
}`;

Effect.ShadersStore['usimComposeFragmentShader'] = `
precision highp float;
varying vec2 vUV;
uniform sampler2D textureSampler; uniform sampler2D sceneSampler; uniform highp sampler2D depthSampler;
#ifdef CLOUDS
uniform sampler2D cloudSampler; uniform vec2 cpx;
#endif
#ifdef AO
uniform sampler2D aoSampler; uniform vec2 apx;
#endif
uniform vec4 fx; // radial blur, sun visibility, wet lens, time
uniform vec3 sunUv; uniform vec3 sunCol;
#ifdef CLOUDS
uniform vec2 slab; // base and top of the cloud layer
${RAY}
#endif
void main(){
  vec2 uv=vUV;
  if(fx.z>0.01){ // rain running over the lens
    vec2 g=uv*vec2(22.,13.); vec2 id=floor(g); float r=fract(sin(dot(id,vec2(41.3,289.1)))*43758.5); vec2 f=fract(g+vec2(0.,fx.w*(0.25+r*0.8)))-0.5; float dr=smoothstep(0.17*r,0.,length(f*vec2(1.,0.62)+vec2(r-0.5,0.)*0.5)); if(r>0.72) uv-=f*dr*0.055*fx.z;
  }
  vec3 c;
  if(fx.x>0.002){ vec2 q=uv-0.5; float m=dot(q,q); vec2 st=-q*m*fx.x; vec3 s=vec3(0.); for(int i=0;i<7;i++) s+=texture2D(sceneSampler,uv+st*(float(i)/6.)).rgb; c=s/7.; }
  else c=texture2D(sceneSampler,uv).rgb;
#ifdef AO
  { float a=0.; for(int y=-1;y<=2;y++) for(int x=-1;x<=2;x++) a+=texture2D(aoSampler,uv+(vec2(float(x),float(y))-0.5)*apx).r; a/=16.; c*=mix(0.34,1.,a); }
#endif
#ifdef CLOUDS
  { // Exact 4x4 box filter in nine bilinear taps: it cancels the 4x4 ray-start pattern of the cloud pass
    vec2 s=uv/cpx-2., b=floor(s), f=s-b, p0=(b+1./(2.-f)+0.5)*cpx, p1=(b+3.)*cpx, p2=(b+4.5)*cpx, w0=2.-f; vec4 k=vec4(0.);
    k+=texture2D(cloudSampler,p0)*w0.x*w0.y+texture2D(cloudSampler,vec2(p1.x,p0.y))*2.*w0.y+texture2D(cloudSampler,vec2(p2.x,p0.y))*f.x*w0.y;
    k+=texture2D(cloudSampler,vec2(p0.x,p1.y))*w0.x*2.+texture2D(cloudSampler,p1)*4.+texture2D(cloudSampler,vec2(p2.x,p1.y))*f.x*2.;
    k+=texture2D(cloudSampler,vec2(p0.x,p2.y))*w0.x*f.y+texture2D(cloudSampler,vec2(p1.x,p2.y))*2.*f.y+texture2D(cloudSampler,p2)*f.x*f.y;
    k/=16.;
    // Solid things on the same clear side of the layer as the eye have no cloud in front: keeps ridges and aircraft crisp
    float d=texture2D(depthSampler,uv).r, on=1.;
    if(d>0.){ float y=eye.y+rayDir(uv).y*viewZ(d); on=eye.y<slab.x?smoothstep(slab.x-40.,slab.x+40.,y):eye.y>slab.y?1.-smoothstep(slab.y-40.,slab.y+40.,y):1.; }
    k=mix(vec4(0.,0.,0.,1.),k,on); c=c*k.a+k.rgb; }
#endif
  if(sunUv.z>0.){ // light shafts: march towards the sun through open sky
    vec2 s=(sunUv.xy-uv)*0.055; vec2 p=uv; float acc=0.; for(int i=0;i<14;i++){ p+=s; vec2 o=abs(p-0.5); acc+=max(o.x,o.y)>0.499?0.55:(texture2D(depthSampler,p).r<=0.?1.:0.); } float d=length((sunUv.xy-uv)*vec2(1.6,1.)); c+=sunCol*acc/14.*exp(-d*3.2)*sunUv.z; }
  gl_FragColor=vec4(min(c,vec3(60.)),1.);
}`;

/** Camera post chain: HDR scene with readable depth -> clouds -> AO -> composite -> bloom / tone map / FXAA. */
export class PostStack {
  readonly pipeline: DefaultRenderingPipeline;
  private first: PostProcess;
  private all: PostProcess[] = [];
  private volume: RawTexture3D | null = null;
  private time = 0;
  /** Radial speed blur, 0..1, set by the vehicle. */
  speedBlur = 0;
  lensRain = 0;
  sunVisible = 1;

  constructor(private scene: Scene, private camera: Camera, private q: QualityProfile) {
    const engine = scene.getEngine();
    const HALF = Constants.TEXTURETYPE_HALF_FLOAT, BIL = Constants.TEXTURE_BILINEAR_SAMPLINGMODE;
    const mk = (name: string, frag: string, uniforms: string[], samplers: string[], ratio: number, defines: string | null = null) => {
      const p = new PostProcess(name, frag, uniforms, samplers, ratio, camera, BIL, engine, false, defines, HALF);
      p.autoClear = false;
      this.all.push(p);
      return p;
    };
    const cam = ['cFwd', 'cRight', 'cUp', 'eye', 'dp'];
    const clouds = q.cloudSteps > 0;
    let cloudPP: PostProcess | null = null, aoPP: PostProcess | null = null;
    if (clouds) {
      this.volume = buildCloudVolume(scene);
      cloudPP = mk('clouds', 'usimCloud', [...cam, 'layer', 'misc', 'lightDir', 'lightCol', 'ambTop', 'ambBot', 'wind', 'wfSunDir', 'wfSunCol', 'wfSkyCol'], ['depthSampler', 'volume'], 1);
    }
    if (q.ao) aoPP = mk('ao', 'usimAo', [...cam, 'px', 'fscale'], ['depthSampler'], clouds ? q.cloudScale : 1);
    const defs = [clouds ? '#define CLOUDS' : '', aoPP ? '#define AO' : ''].filter(Boolean).join('\n');
    // A post-process renders into the *next* one's input, so the reduced ratio belongs to the following pass.
    const comp = mk('compose', 'usimCompose', ['fx', 'sunUv', 'sunCol', 'cpx', 'apx', 'slab', ...cam], ['sceneSampler', 'cloudSampler', 'aoSampler', 'depthSampler'], aoPP ? 0.5 : clouds ? q.cloudScale : 1, defs || null);
    this.first = this.all[0];
    this.first.autoClear = true;
    this.first.samples = q.msaa;
    this.first.onSizeChangedObservable.add(() => this.attachDepth());

    cloudPP?.onApplyObservable.add((e) => {
      this.bindCamera(e);
      e.setTexture('volume', this.volume!);
      const night = atmo.time === 'night';
      e.setFloat4('layer', atmo.cloudBase, atmo.cloudTop, atmo.cloudCoverage, atmo.cloudDensity);
      e.setFloat4('misc', this.time, q.cloudSteps, atmo.flash, night ? 1 : 0);
      const k = atmo.lightIntensity * 0.42 + overcast() * atmo.ambient.g * 0.4;
      e.setVector3('lightDir', atmo.lightDir);
      e.setFloat3('lightCol', atmo.lightColor.r * k, atmo.lightColor.g * k, atmo.lightColor.b * k);
      const o = 1 - overcast() * 0.35;
      e.setFloat3('ambTop', atmo.ambient.r * 0.95 * o, atmo.ambient.g * 0.98 * o, atmo.ambient.b * 1.02 * o);
      const w = atmo.weather === 'storm' ? 0.22 : atmo.weather === 'rain' ? 0.42 : 0.55;
      const glow = night ? 0.012 : 0;
      e.setFloat3('ambBot', atmo.ambient.r * w + glow, atmo.ambient.g * w + glow * 0.7, atmo.ambient.b * w * 1.05 + glow * 0.45);
      e.setVector3('wind', atmo.wind);
      e.setFloat4('wfSunDir', atmo.sunDir.x, atmo.sunDir.y, atmo.sunDir.z, atmo.fogDensity);
      e.setFloat4('wfSunCol', atmo.hazeSun.r, atmo.hazeSun.g, atmo.hazeSun.b, atmo.fogInvHeight);
      e.setFloat4('wfSkyCol', atmo.hazeSky.r, atmo.hazeSky.g, atmo.hazeSky.b, 1);
    });
    aoPP?.onApplyObservable.add((e) => {
      this.bindCamera(e);
      e.setFloat2('px', 1 / this.first.width, 1 / this.first.height);
      e.setFloat('fscale', 0.5 / Math.tan(camera.fov / 2));
    });
    const sunP = new Vector3();
    comp.onApplyObservable.add((e) => {
      e.setTextureFromPostProcess('sceneSampler', this.first);
      const rt = this.first.inputTexture;
      if (rt?._depthStencilTexture) e._bindTexture('depthSampler', rt._depthStencilTexture);
      if (cloudPP) {
        this.bindCamera(e);
        e.setFloat2('slab', atmo.cloudBase, atmo.cloudTop);
        const next = aoPP ?? comp;
        e.setTextureFromPostProcess('cloudSampler', next);
        e.setFloat2('cpx', 1 / next.width, 1 / next.height);
      }
      if (aoPP) {
        e.setTextureFromPostProcess('aoSampler', comp);
        e.setFloat2('apx', 1 / comp.width, 1 / comp.height);
      }
      const motion = settings.get().motionEffects ? 1 : 0;
      e.setFloat4('fx', this.speedBlur * motion, 0, this.lensRain * motion, this.time);
      const wm = camera.getWorldMatrix().m;
      const facing = wm[8] * atmo.lightDir.x + wm[9] * atmo.lightDir.y + wm[10] * atmo.lightDir.z;
      let str = 0;
      if (facing > 0.2 && atmo.time !== 'night') {
        sunP.copyFrom(camera.globalPosition).addInPlace(atmo.lightDir.scale(10000));
        const p = Vector3.TransformCoordinates(sunP, camera.getTransformationMatrix());
        const off = Math.max(Math.abs(p.x), Math.abs(p.y)) - 1;
        str = Math.min(1, Math.max(0, 1 - Math.max(0, off) * 1.4)) * Math.min(1, (facing - 0.2) * 2) * (1 - overcast()) * (atmo.sunDir.y < 0.25 ? 0.42 : 0.16) * this.sunVisible;
        e.setFloat3('sunUv', p.x * 0.5 + 0.5, p.y * 0.5 + 0.5, str);
      } else e.setFloat3('sunUv', 0.5, 0.5, 0);
      const li = 0.55;
      e.setFloat3('sunCol', atmo.lightColor.r * li, atmo.lightColor.g * li, atmo.lightColor.b * li);
    });

    const pl = new DefaultRenderingPipeline('main', true, scene, [camera]);
    pl.samples = 1;
    pl.bloomEnabled = q.bloom && settings.get().bloom;
    pl.bloomThreshold = 1.15;
    pl.bloomWeight = 0.28;
    pl.bloomKernel = q.level === 'ultra' ? 96 : 64;
    pl.bloomScale = 0.5;
    pl.fxaaEnabled = true;
    pl.sharpenEnabled = q.level !== 'low';
    if (pl.sharpenEnabled) { pl.sharpen.edgeAmount = 0.14; pl.sharpen.colorAmount = 1; }
    const ip = scene.imageProcessingConfiguration;
    ip.toneMappingEnabled = true;
    ip.toneMappingType = ImageProcessingConfiguration.TONEMAPPING_ACES;
    // Film-like grade: richer colours, warm lights against cool shadows
    const cc = new ColorCurves();
    cc.globalSaturation = 26;
    cc.highlightsHue = 38; cc.highlightsDensity = 16; cc.highlightsSaturation = 6;
    cc.shadowsHue = 218; cc.shadowsDensity = 22; cc.shadowsSaturation = 10;
    ip.colorCurvesEnabled = true;
    ip.colorCurves = cc;
    ip.vignetteEnabled = true;
    ip.vignetteWeight = 1.1;
    ip.vignetteStretch = 0.6;
    ip.vignetteColor.set(0, 0, 0, 0);
    this.pipeline = pl;
    this.applyExposure();
  }

  applyExposure() {
    const ip = this.scene.imageProcessingConfiguration;
    ip.exposure = atmo.exposure;
    ip.contrast = atmo.weather === 'fog' ? 1.08 : 1.3;
  }

  private attachDepth() {
    const rt = this.first.inputTexture;
    if (!rt || rt._depthStencilTexture) return;
    rt.createDepthStencilTexture(0, false, false, this.q.msaa, Constants.TEXTUREFORMAT_DEPTH32_FLOAT, 'sceneDepth');
    rt.resolveMSAADepth = true;
  }

  private bindCamera(e: Effect) {
    const cam = this.camera;
    const m = cam.getWorldMatrix().m;
    const th = Math.tan(cam.fov / 2), asp = this.scene.getEngine().getAspectRatio(cam);
    e.setFloat3('cFwd', m[8], m[9], m[10]);
    e.setFloat3('cRight', m[0] * th * asp, m[1] * th * asp, m[2] * th * asp);
    e.setFloat3('cUp', m[4] * th, m[5] * th, m[6] * th);
    e.setFloat3('eye', cam.globalPosition.x, cam.globalPosition.y, cam.globalPosition.z);
    const n = cam.minZ, f = cam.maxZ;
    // Reversed depth: d = (n f / (f - n)) / z - n / (f - n)
    e.setFloat4('dp', n * f, f - n, n, 0);
    const rt = this.first.inputTexture;
    if (rt?._depthStencilTexture) e._bindTexture('depthSampler', rt._depthStencilTexture);
  }

  update(dt: number) {
    this.time = (this.time + dt) % 3600;
    this.scene.imageProcessingConfiguration.exposure = atmo.exposure * (1 + atmo.flash * 0.25);
  }

  dispose() {
    this.pipeline.dispose();
    for (const p of this.all) p.dispose(this.camera);
    this.volume?.dispose();
  }
}
