import type { AbstractEngine } from '@babylonjs/core/Engines/abstractEngine';
import { Scene } from '@babylonjs/core/scene';
import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { Vector3, Quaternion } from '@babylonjs/core/Maths/math.vector';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { CascadedShadowGenerator } from '@babylonjs/core/Lights/Shadows/cascadedShadowGenerator';
import '@babylonjs/core/Lights/Shadows/shadowGeneratorSceneComponent';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { Color4 } from '@babylonjs/core/Maths/math.color';
import { profile, settings, type QualityProfile } from '@/settings/SettingsManager';
import { applyAtmosphere, atmo, liftAir, TIME_HOUR } from '@/weather/atmosphere';
import { Sky } from '@/weather/Sky';
import type { TimeOfDay, WeatherKind } from '@/core/types';
import { clamp } from '@/core/math';
import { Materials } from './Materials';
import { PostStack } from './PostStack';

const casters = new WeakSet<AbstractMesh>();
/** Marks meshes that should cast sun shadows. */
export const castShadow = (...m: AbstractMesh[]) => m.forEach((x) => casters.add(x));
const CAST = /^(cell_|mango_|shade_|palm_|flame_|jacaranda_|banana_|oilpalm_|tall_|acacia_|stall_|umb_|lampN_|lm_|echangeur_|airport_|deck_|kerb_)/;

/** Pixels drawn at least, as far as the screen has them. */
const SHARP = { low: 0.62e6, medium: 1.15e6, high: 2.1e6, ultra: 2.6e6 };
/** One rendered scene: camera, sun, sky, shadows, post-processing and adaptive resolution. */
export class Stage {
  readonly scene: Scene;
  readonly camera: FreeCamera;
  readonly mats: Materials;
  readonly sky: Sky;
  readonly post: PostStack;
  readonly sun: DirectionalLight;
  readonly q: QualityProfile;
  private csm: CascadedShadowGenerator | null = null;
  /** Height of the viewer above the ground: shadows reach further from the air. */
  agl = 0;
  private reach = 0;
  private scale = 1;
  private fps = 60;
  private hold = 0;
  private lightning = 8;
  private castList: AbstractMesh[] = [];
  private castT = 0;
  private castN = 0;
  /** Called with the distance in metres when lightning strikes. */
  onLightning: ((distance: number) => void) | null = null;

  /** Hours of universal time; the local hour follows the longitude. */
  utc: number;
  private lat: number;
  private lon: number;
  private wx: { a: WeatherKind; b: WeatherKind; t: number; rate: number };
  private shown = { hour: 0, lat: 0, t: 1 };

  constructor(readonly engine: AbstractEngine, time: TimeOfDay, weather: WeatherKind, at = { lat: -4.33, lon: 15.31 }) {
    this.q = profile();
    this.lat = at.lat;
    this.lon = at.lon;
    this.utc = TIME_HOUR[time] - at.lon / 15;
    this.wx = { a: weather, b: weather, t: 1, rate: 0 };
    this.shown = { hour: this.hour, lat: at.lat, t: 1 };
    liftAir(0);
    applyAtmosphere(this.hour, at.lat, weather, weather, 1);
    const s = (this.scene = new Scene(engine));
    // The game reads its own keyboard, mouse and pads: Babylon's listeners would only cost time
    s.detachControl();
    s.skipPointerMovePicking = true;
    s.autoClear = false;
    s.clearColor = new Color4(0, 0, 0, 1);
    s.ambientColor.set(0, 0, 0);
    s.fogEnabled = false;
    s.imageProcessingConfiguration.applyByPostProcess = true;
    this.camera = new FreeCamera('main', new Vector3(0, 100, 0), s);
    this.camera.minZ = 0.12;
    this.camera.maxZ = 700000;
    this.camera.fov = 1;
    this.camera.rotationQuaternion = new Quaternion();
    this.camera.inputs.clear();
    this.mats = new Materials(s);
    this.sun = new DirectionalLight('sun', atmo.lightDir.scale(-1), s);
    this.sun.diffuse.copyFrom(atmo.lightColor);
    this.sun.specular.copyFrom(atmo.lightColor);
    this.sun.intensity = atmo.lightIntensity;
    this.sky = new Sky(s);
    this.sky.flatClouds = this.q.cloudSteps ? 0 : atmo.cloudCoverage;
    this.sky.rebuild();
    this.post = new PostStack(s, this.camera, this.q);
    {
      const g = new CascadedShadowGenerator(this.q.shadowSize, this.sun);
      g.numCascades = this.q.cascades;
      g.shadowMaxZ = this.q.shadowDistance;
      g.lambda = 0.82;
      g.cascadeBlendPercentage = 0.08;
      g.stabilizeCascades = true;
      g.depthClamp = true;
      g.autoCalcDepthBounds = false;
      g.usePercentageCloserFiltering = true;
      g.filteringQuality = this.q.level === 'low' ? 2 : this.q.level === 'medium' ? 1 : 0;
      g.bias = 0.0045;
      g.normalBias = 0.02;
      g.darkness = 0;
      g.transparencyShadow = false;
      g.enableSoftTransparentShadow = false;
      const map = g.getShadowMap()!, ready = new WeakSet<AbstractMesh>(), per: AbstractMesh[][] = Array.from({ length: this.q.cascades }, () => []);
      // A list that never goes through zero: Babylon would otherwise re-evaluate every material each frame
      map.renderList = this.castList;
      map.customIsReadyFunction = (m, r) => { if (ready.has(m)) return true; const ok = m.isReady(r === 0); if (ok) ready.add(m); return ok; };
      // Each cascade only draws what falls inside its own rectangle, seen from the sun
      map.getCustomRenderList = (layer, list, n) => {
        const M = g.getCascadeTransformMatrix(layer)?.m, o = per[layer];
        if (!M || !o) return null;
        o.length = 0;
        const sx = Math.hypot(M[0], M[4], M[8]), sy = Math.hypot(M[1], M[5], M[9]);
        for (let i = 0; i < n; i++) {
          const m = list![i];
          if (!m.alwaysSelectAsActiveMesh) { const s = m.getBoundingInfo().boundingSphere, p = s.centerWorld, r = s.radiusWorld; if (Math.abs(p.x * M[0] + p.y * M[4] + p.z * M[8] + M[12]) > 1 + r * sx || Math.abs(p.x * M[1] + p.y * M[5] + p.z * M[9] + M[13]) > 1 + r * sy) continue; }
          o.push(m);
        }
        return o;
      };
      this.csm = g;
      this.reach = this.q.shadowDistance;
    }
    this.applyScale();
  }

  /** Local solar hour under the viewer. */
  get hour() {
    return (((this.utc + this.lon / 15) % 24) + 24) % 24;
  }
  /** Lets the weather change over a number of seconds of game time. */
  changeWeather(to: WeatherKind, seconds: number) {
    const w = this.wx;
    if (w.b === to) return;
    this.wx = { a: w.t < 0.5 ? w.a : w.b, b: to, t: 0, rate: 1 / Math.max(1, seconds) };
    this.shown.t = 0;
  }
  get weather(): WeatherKind {
    return this.wx.b;
  }
  /** Moves the clock and the place: the sun travels across the sky, and the weather settles. */
  passTime(dt: number, lat: number, lon: number) {
    this.utc += dt / 3600;
    this.lat = lat;
    this.lon = lon;
    const w = this.wx;
    w.t = Math.min(1, w.t + w.rate * dt);
    if (this.sky.busy) return;
    const h = this.hour, s = this.shown, dh = Math.abs(((h - s.hour + 36) % 24) - 12), low = atmo.sunDir.y < 0.3 && atmo.sunDir.y > -0.25;
    if (dh < (low ? 0.035 : 0.09) && Math.abs(lat - s.lat) < 3 && Math.abs(w.t - s.t) < 0.07 && !(w.t === 1 && s.t < 1)) return;
    this.shown = { hour: h, lat, t: w.t };
    applyAtmosphere(h, lat, w.a, w.b, w.t);
    atmo.lightDir.scaleToRef(-1, this.sun.direction);
    this.sun.diffuse.copyFrom(atmo.lightColor);
    this.sun.specular.copyFrom(atmo.lightColor);
    this.sun.intensity = atmo.lightIntensity;
    this.sky.flatClouds = this.q.cloudSteps ? 0 : atmo.cloudCoverage;
    this.sky.begin();
  }

  get deltaFps() {
    return this.fps;
  }
  get renderScale() {
    return this.scale;
  }

  /** Called again when the window changes size. */
  private fine = false;
  /** Inside a cockpit there is small lettering to read, and far less to draw: the picture gets finer on small screens. */
  set reading(on: boolean) {
    if (on === this.fine) return;
    this.fine = on;
    this.applyScale();
  }
  applyScale() {
    const real = window.devicePixelRatio || 1, c = this.engine.getRenderingCanvas(), area = (c?.clientWidth || 1280) * (c?.clientHeight || 720);
    // A phone packs three pixels into one point of the page: counting points alone would leave a blurred picture on a small, sharp screen
    const least = Math.min(real, Math.sqrt((SHARP[this.q.level] * (this.fine ? 1.6 : 1)) / area));
    const px = Math.max(Math.min(real, this.q.level === 'low' ? 1 : 1.5) * this.q.scale, least);
    this.engine.setHardwareScalingLevel(1 / (px * settings.get().renderScale * this.scale));
  }

  /** Lowers internal resolution when the GPU cannot keep up, and restores it when there is headroom. */
  private adapt(dt: number) {
    this.fps += ((dt > 0 ? 1 / dt : 60) - this.fps) * 0.05;
    if (!settings.get().adaptive) {
      if (this.scale !== 1) { this.scale = 1; this.applyScale(); }
      return;
    }
    this.hold -= dt;
    if (this.hold > 0) return;
    if (this.fps < 48 && this.scale > 0.55) { this.scale = clamp(this.scale - 0.1, 0.55, 1); this.hold = 2.5; this.applyScale(); }
    else if (this.fps > 58 && this.scale < 1) { this.scale = clamp(this.scale + 0.05, 0.55, 1); this.hold = 6; this.applyScale(); }
  }

  /** From an aircraft the whole view lies further away: the shadow map follows, coarser but complete. */
  private stretch() {
    const q = this.q, want = clamp(q.shadowDistance + Math.max(0, this.agl - 12) * 3.4, q.shadowDistance, q.shadowFar);
    if (!this.csm || Math.abs(want - this.reach) < this.reach * 0.07) return;
    this.reach = want;
    this.csm.shadowMaxZ = want;
  }

  /** Shadow casters near the camera, refreshed a few times per second. */
  private refreshCasters(dt: number) {
    this.castT -= dt;
    const n = this.scene.meshes.length;
    if (!this.csm || (this.castT > 0 && n === this.castN)) return;
    this.castT = 0.3;
    this.castN = n;
    const L = this.castList, c = this.camera.position, R = this.reach * 1.2 + 40, was = L.length;
    // Written in place without the observed array methods
    let k = 0;
    for (const m of this.scene.meshes) {
      if (!(casters.has(m) || CAST.test(m.name)) || !m.isEnabled()) continue;
      if (!m.alwaysSelectAsActiveMesh) { const s = m.getBoundingInfo().boundingSphere, p = s.centerWorld; if (Math.hypot(p.x - c.x, p.y - c.y, p.z - c.z) - s.radiusWorld > R) continue; }
      L[k++] = m;
    }
    L.length = k;
    if (!was !== !k) this.scene.markAllMaterialsAsDirty(2);
  }

  update(dt: number) {
    this.adapt(dt);
    this.stretch();
    this.refreshCasters(dt);
    this.sky.update(dt);
    if (atmo.weather === 'storm') {
      this.lightning -= dt;
      if (this.lightning <= 0) { atmo.flash = 1; this.lightning = 5 + Math.random() * 11; this.onLightning?.(400 + Math.random() * 3500); }
      atmo.flash = Math.max(0, atmo.flash - dt * (2.2 + Math.random() * 5));
    }
    this.post.update(dt);
  }

  render() {
    this.scene.render();
  }

  dispose() {
    this.csm?.dispose();
    this.post.dispose();
    this.sky.dispose();
    this.mats.dispose();
    // Babylon finishes this lookup texture in the background: when the scene goes first, it comes back with no owner
    const lut = this.scene.environmentBRDFTexture?.getInternalTexture(), engine = this.scene.getEngine();
    this.scene.dispose();
    if (lut) setTimeout(() => { if (!engine.isDisposed && lut._references <= 0 && engine.getLoadedTexturesCache().includes(lut)) engine._releaseTexture(lut); }, 4000);
  }
}
