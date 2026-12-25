import { SpotCaller, type Spot } from '@/world/spots';
import { Lands } from '@/world/Lands';
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { T } from '@/core/i18n';
import { audio, type Surroundings } from '@/audio/AudioManager';
import { CameraRig, type CameraTarget } from '@/camera/CameraRig';
import type { CameraMode, LaunchConfig } from '@/core/types';
import { Puffs, Rain } from '@/effects/Effects';
import type { Stage } from '@/engine/Stage';
import { headlamp } from '@/engine/WorldFogPlugin';
import { input } from '@/input/InputManager';
import type { ActionId } from '@/input/bindings';
import { missionById, type MissionDef } from '@/missions/catalog';
import { Physics } from '@/physics/Physics';
import { addStats, checkAchievements, isUnlocked, levelOf, save, type Snapshot } from '@/save/SaveManager';
import { settings } from '@/settings/SettingsManager';
import { VEHICLES, vehicleById, type VehicleDef } from '@/vehicles/catalog';
import { atmo } from '@/weather/atmosphere';
import type { World } from '@/world/World';
import type { Earth } from './Earth';
import { live, mission, radio, resetMissionHud, toast, ui, type Results, type ScoreLine } from './state';

/** One objective of a mission. */
export interface Step {
  text: string;
  hint?: string;
  keys?: ActionId[];
  target?: () => { x: number; y: number; z: number; label: string } | null;
  enter?: () => void;
  done: (dt: number) => boolean;
  leave?: () => void;
}

const V = new Vector3(), S2 = new Vector3();
const VIEWS: CameraMode[] = ['cockpit', 'chase', 'wing', 'gear', 'cinematic', 'free'];

/** What every playable session shares: physics clock, camera, weather effects, objectives, scoring and saving. */
export abstract class Session {
  readonly ph: Physics;
  readonly rig: CameraRig;
  readonly puffs: Puffs;
  readonly rain: Rain;
  readonly def: VehicleDef;
  readonly mission: MissionDef | null;
  steps: Step[] = [];
  protected stepIndex = -1;
  time = 0;
  ended = false;
  protected lines: ScoreLine[] = [];
  /** Delay before the results screen so that the last moment stays visible. */
  private endIn = -1;
  private endResult: { success: boolean; reason: string } | null = null;
  onEnd: ((r: Results) => void) | null = null;
  private saveT = 0;
  protected stat = { km: 0, time: 0 };
  readonly startedAt = performance.now();

  constructor(readonly stage: Stage, readonly earth: Earth, readonly cfg: LaunchConfig) {
    this.def = vehicleById(cfg.vehicleId);
    this.mission = cfg.missionId ? (missionById(cfg.missionId) ?? null) : null;
    this.ph = new Physics(earth.world);
    this.decks(earth.world);
    this.rig = new CameraRig(stage.camera, earth.ground);
    this.rig.onMode = (camera) => ui.set({ camera });
    this.puffs = new Puffs(stage.scene, stage.q.level === 'low' ? 160 : 420);
    this.rain = new Rain(stage.scene, stage.q.rain);
    resetMissionHud();
    Object.assign(live, { score: 0, time: 0, target: null, tOn: false, ils: false, papi: -1, rwy: '', warn: '', path: null, route: null, warp: 1, warpMax: 1, phase: '', skip: false, from: '', to: '', arrival: '', call: '', station: '', freq: 0, talking: false });
    radio.set({ lines: [], options: [] });
    ui.set({ camera: this.rig.mode });
    stage.onLightning = (d) => { const a = Math.random() * 6.283, c = stage.camera.position; setTimeout(() => audio.at('thunder', c.x + Math.sin(a) * Math.min(d, 800), c.y + 200, c.z + Math.cos(a) * Math.min(d, 800), Math.max(0.35, 1 - d / 5000)), d / 0.343); };
  }

  get world(): World {
    return this.earth.world;
  }
  /** Raised road decks become solid while they are near. */
  protected decks(w: World) {
    w.onDeck = (k, m) => this.ph.deck(k, m);
    w.roadField?.eachDeck((k, m) => this.ph.deck(k, m));
  }

  /** Called once everything around the vehicle is loaded. */
  begin() {
    if (this.steps.length) this.goto(0);
  }
  get ending() {
    return this.endIn >= 0;
  }
  protected goto(i: number) {
    this.steps[this.stepIndex]?.leave?.();
    this.stepIndex = i;
    const s = this.steps[i];
    if (!s) return;
    s.enter?.();
    mission.set({ title: this.mission?.title ?? T('Free flight'), step: i + 1, steps: this.steps.length, text: s.text, hint: s.hint ?? '', keys: s.keys ?? [] });
  }
  get step(): Step | null {
    return this.steps[this.stepIndex] ?? null;
  }
  /** Text of the last step's success. */
  protected success = T('Mission complete');
  protected runSteps(dt: number) {
    const s = this.step;
    if (!s || this.endIn >= 0) return;
    live.target = s.target?.() ?? null;
    if (s.done(dt)) {
      if (this.stepIndex + 1 < this.steps.length) { audio.play('confirm'); this.goto(this.stepIndex + 1); }
      else { s.leave?.(); this.finish(true, this.success); }
    }
  }

  addLine(label: string, detail: string, value: number, max: number) {
    const l = this.lines.find((q) => q.label === label), v = Math.round(Math.max(0, Math.min(max, value)));
    if (l) { l.detail = detail; l.value = v; l.max = max; } else this.lines.push({ label, detail, value: v, max });
    live.score = this.total();
  }
  protected total() {
    const m = this.lines.reduce((a, l) => a + l.max, 0);
    return m ? Math.round((1000 * this.lines.reduce((a, l) => a + l.value, 0)) / m) : 0;
  }
  /** Subclasses add their final score lines here. */
  protected scoreEnd(_success: boolean) {}

  finish(success: boolean, reason: string, delay = 2.4) {
    if (this.endIn >= 0) return;
    this.endIn = delay;
    this.endResult = { success, reason };
    audio.play(success ? 'success' : 'fail');
    toast(reason, success ? 'good' : 'bad');
  }

  private conclude() {
    this.ended = true;
    const { success, reason } = this.endResult!, M = this.mission;
    this.scoreEnd(success);
    this.flushStats();
    const total = success ? this.total() : 0, stars = !success ? 0 : total >= 880 ? 3 : total >= 700 ? 2 : 1, before = levelOf(save.get().xp);
    const adv = settings.get().assist === 'advanced' ? 1.15 : settings.get().assist === 'realistic' ? 1.07 : 1;
    const xp = Math.round((success ? (total * 0.45 + stars * 40) * (0.8 + (M?.difficulty ?? 1) * 0.2) : 25) * adv);
    const s = save.get(), old = M ? s.best[M.id] : undefined, best = !!M && success && (!old || total > old.score);
    if (M && success) {
      save.set({ xp: s.xp + xp, best: best ? { ...s.best, [M.id]: { score: total, stars: Math.max(stars, old?.stars ?? 0), time: this.time } } : s.best, board: [{ mission: M.id, score: total, stars, vehicle: this.def.id, time: this.time, date: Date.now() }, ...s.board].sort((a, b) => b.score - a.score).slice(0, 60) });
      addStats({ missions: 1 });
    } else save.set({ xp: s.xp + xp });
    const after = levelOf(save.get().xp), unlocked = VEHICLES.filter((v) => v.level > before && v.level <= after && isUnlocked(v.id)).map((v) => v.name), achievements = checkAchievements();
    const r: Results = { missionId: M?.id ?? null, title: M?.title ?? T('Free flight'), success, reason, lines: this.lines, total, stars, xp, time: this.time, best, unlocked, achievements };
    if (unlocked.length || achievements.length) setTimeout(() => audio.play('unlock'), 700);
    this.onEnd?.(r);
  }

  /** What the camera follows; a session may hold it still. */
  protected aim(t: CameraTarget): CameraTarget {
    return t;
  }
  /** One rendered frame of simulation. */
  update(dt: number) {
    if (this.ended) return;
    this.time += dt;
    this.stat.time += dt;
    live.time = this.time;
    if (input.pressed('camera')) { this.rig.next(); audio.play('switch'); }
    VIEWS.forEach((m, i) => { if (input.pressed(`view${i + 1}` as ActionId) && this.rig.modes.includes(m)) { if (m !== this.rig.mode || !this.seat()) this.rig.setMode(m); audio.play('switch'); } });
    if (input.pressed('hud')) ui.set((s) => ({ hud: !s.hud }));
    if (input.pressed('map')) ui.set((s) => ({ map: !s.map }));
    this.simulate(dt);
    this.runSteps(dt);
    const t = this.aim(this.target());
    this.rig.update(dt, t, input);
    this.puffs.update(dt);
    const c = this.stage.camera.position, v = this.rig.vel;
    this.rain.update(dt, c.x, c.y, c.z, v.x, v.y, v.z, false);
    this.project();
    this.name(dt);
    this.sound(dt, t);
    this.stage.post.lensRain = atmo.rain * (this.rig.mode === 'cockpit' ? (this.wipers ? 0.07 : 0.3) : 0.16);
    this.saveT += dt;
    if (this.saveT > 5) { this.saveT = 0; this.flushStats(); if (!this.mission) save.set({ spot: this.snapshot() }); for (const a of checkAchievements()) { toast(T('Achievement: {0}', a), 'unlock', 6000); audio.play('unlock'); } }
    if (this.endIn >= 0) { this.endIn -= dt; if (this.endIn < 0) { this.endIn = 0; this.conclude(); } }
  }

  /** Windshield wipers of the cockpit: they clear the rain from the pilot's view. */
  protected get wipers() { return 0; }
  /** The cockpit view key pressed again: next seat or instrument view, when the vehicle has several. */
  protected seat(): boolean {
    return false;
  }
  protected abstract simulate(dt: number): void;
  protected abstract target(): CameraTarget;
  protected abstract surroundings(): Surroundings;
  protected abstract sound(dt: number, t: CameraTarget): void;
  protected abstract flushStats(): void;
  abstract snapshot(): Snapshot | null;
  abstract focus(): { x: number; y: number; z: number };

  /** Screen position of the current target for the HUD. */
  private project() {
    const t = live.target, cam = this.stage.camera, sc = this.stage.scene;
    if (!t) { live.tOn = false; return; }
    const p = this.focus();
    live.tDist = Math.hypot(t.x - p.x, t.y - p.y, t.z - p.z);
    live.tBearing = Math.atan2(t.x - p.x, t.z - p.z);
    V.set(t.x, t.y, t.z);
    cam.getViewMatrix(true);
    Vector3.TransformCoordinatesToRef(V, cam.getViewMatrix(), S2);
    const behind = S2.z < 0.1;
    Vector3.TransformCoordinatesToRef(V, cam.getViewMatrix().multiply(cam.getProjectionMatrix(true)), S2);
    void Matrix; void sc;
    let x = S2.x, y = S2.y;
    if (behind) { x = -x; y = -y; const m = Math.max(Math.abs(x), Math.abs(y), 1e-3); x = (x / m) * 2; y = (y / m) * 2; }
    live.tOn = !behind && Math.abs(x) < 0.96 && Math.abs(y) < 0.92;
    if (!live.tOn) { const m = Math.max(Math.abs(x) / 0.94, Math.abs(y) / 0.86, 1e-3); x /= m; y /= m; }
    live.tx = x * 0.5 + 0.5;
    live.ty = 0.5 - y * 0.5;
  }

  /** Names the places below, and pins the best known ones that are in view. */
  private name(dt: number) {
    const list = this.world.spots;
    live.marks.length = 0;
    if (!settings.get().placeNames) { live.spot = null; return; }
    this.lands();
    if (!list?.length) return;
    this.caller ??= new SpotCaller(list);
    const p = this.focus(), agl = p.y - Math.max(0, this.world.height(p.x, p.z)), hit = this.caller.update(dt, p.x, p.z, agl);
    if (hit) { live.spot = hit; live.spotAt = performance.now(); }
    if (agl > 1700 || agl < 12) return;
    const cam = this.stage.camera, m = cam.getViewMatrix().multiply(cam.getProjectionMatrix()), far = 1500 + agl * 3;
    for (const s of list) {
      if (s.rank > 1) continue;
      const d = Math.hypot(s.x - p.x, s.z - p.z);
      if (d > far || d < s.r * 0.6) continue;
      V.set(s.x, Math.max(0, this.world.height(s.x, s.z)) + 45, s.z);
      Vector3.TransformCoordinatesToRef(V, cam.getViewMatrix(), S2);
      if (S2.z < 1) continue;
      Vector3.TransformCoordinatesToRef(V, m, S2);
      if (Math.abs(S2.x) < 0.95 && Math.abs(S2.y) < 0.9) live.marks.push({ s, x: S2.x * 0.5 + 0.5, y: 0.5 - S2.y * 0.5, d });
    }
    live.marks.sort((a, b) => a.d - b.d).splice(6);
  }
  private caller: SpotCaller | null = null;
  private country = '';
  private landsAt = 0;
  private told = new Map<string, number>();
  private around: { s: Spot; lat: number; lon: number }[] = [];
  /** Names the country and the large towns below, and pins the towns in view, on the way between two cities. */
  private lands() {
    const L = Lands.now;
    if (!L || !this.earth.real) return;
    const p = this.focus(), F = this.world.frame, now = performance.now(), agl = p.y - Math.max(-F.level, this.earth.ground(p.x, p.z)), out = Math.max(Math.abs(p.x), Math.abs(p.z)) > this.world.half * 0.55;
    if (now - this.landsAt > 700) {
      this.landsAt = now;
      const at = F.ll(p.x, p.z), c = L.at(at), fresh = (k: string, s: number) => now - (this.told.get(k) ?? -1e9) > s * 1000, free = now - live.spotAt > 5000;
      if (c && c.a !== this.country) {
        // The country of departure is known; the others are announced on crossing the border
        if (this.country && fresh(c.a, 150) && agl > 60) { live.spot = { name: c.name, x: p.x, z: p.z, r: 0, rank: 1, kind: 'country', flag: c.a, sub: c.capital ? T('Capital: {0}', c.capital) : '' }; live.spotAt = now; this.told.set(c.a, now); }
        this.country = c.a;
      }
      const reach = Math.min(420, 70 + agl * 0.028), near = out ? L.near(at, reach) : [];
      this.around = near.sort((a, b) => b[0].pop / (40 + b[1]) - a[0].pop / (40 + a[1])).slice(0, 14).map(([t]) => ({ lat: t.lat, lon: t.lon, s: { name: t.name, x: 0, z: 0, r: t.r, rank: 1, kind: 'town', reach: reach * 1000 } }));
      const over = out && free && near.find(([t, d]) => t.pop > 180 && d * 1000 < t.r + agl * 0.6 && fresh('t' + t.name, 600));
      if (over) { const t = over[0]; live.spot = { name: t.name, x: p.x, z: p.z, r: t.r, rank: 2, kind: 'town', sub: [t.capital ? T('Capital') : '', L.countries.find((q) => q.a === t.country)?.name ?? ''].filter(Boolean).join('  ·  ') }; live.spotAt = now; this.told.set('t' + t.name, now); }
    }
    if (!out || agl < 150) return;
    const cam = this.stage.camera, m = cam.getViewMatrix().multiply(cam.getProjectionMatrix());
    for (const q of this.around) {
      const x = F.x(q.lon), z = F.z(q.lat), d = Math.hypot(x - p.x, z - p.z), drop = Math.max(0, d - 42000);
      if (d < q.s.r * 0.5) continue;
      V.set(x, this.earth.ground(x, z) + 60 - (drop * drop) / 12742000, z);
      Vector3.TransformCoordinatesToRef(V, cam.getViewMatrix(), S2);
      if (S2.z < 1) continue;
      Vector3.TransformCoordinatesToRef(V, m, S2);
      if (Math.abs(S2.x) < 0.95 && Math.abs(S2.y) < 0.9) live.marks.push({ s: q.s, x: S2.x * 0.5 + 0.5, y: 0.5 - S2.y * 0.5, d });
    }
    live.marks.splice(6);
  }

  protected setHeadlamp(on: boolean, x: number, y: number, z: number, dx: number, dy: number, dz: number, spread: number, reach: number) {
    const l = Math.hypot(dx, dy, dz) || 1;
    Object.assign(headlamp, { level: on ? 0.15 + atmo.night * 0.85 : 0, x, y, z, dx: dx / l, dy: dy / l, dz: dz / l, spread, reach });
  }

  dispose() {
    this.flushStats();
    this.world.onDeck = null;
    headlamp.level = 0;
    this.puffs.dispose();
    this.rain.dispose();
    this.ph.dispose();
    audio.setVehicle(null);
    Object.assign(live, { target: null, tOn: false, path: null, route: null });
  }
}
