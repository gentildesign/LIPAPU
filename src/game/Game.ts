import { LoadError } from '@/world/data';
import { isPhone, shift, takeScreen } from '@/core/screen';
import type { AbstractEngine } from '@babylonjs/core/Engines/abstractEngine';
import { SceneInstrumentation } from '@babylonjs/core/Instrumentation/sceneInstrumentation';
import { T } from '@/core/i18n';
import { audio } from '@/audio/AudioManager';
import { detectCapabilities } from '@/core/capabilities';
import { FICTION, type FictionId, type LaunchConfig, type QualityLevel } from '@/core/types';
import { createEngine } from '@/engine/RenderEngine';
import { Stage } from '@/engine/Stage';
import { input } from '@/input/InputManager';
import { missionById } from '@/missions/catalog';
import { AIRPORTS, airportBy, FRAMES } from '@/nav/airports';
import { gcKm } from '@/nav/geo';
import { loadNav } from '@/nav/route';
import { initPhysics } from '@/physics/Physics';
import { flushSave, isUnlocked, liveryFor, save, type Snapshot } from '@/save/SaveManager';
import { QUALITY_LABEL, resolvedQuality, settings } from '@/settings/SettingsManager';
import { liveriesFor, vehicleById } from '@/vehicles/catalog';
import type { WorldContext } from '@/world/World';
import { AircraftSession } from './AircraftSession';
import { Earth } from './Earth';
import { CITY_VIEWS, MenuDirector } from './MenuDirector';
import { live, toast, ui, type MenuTab } from './state';

const frames = (n = 1) => new Promise<void>((res) => { const f = () => (n-- <= 0 ? res() : requestAnimationFrame(f)); f(); });
class Cancelled extends Error {}

/** Owns the engine and the current scene, and moves the game between launcher, loading, play, pause and results. */
export class Game {
  private canvas!: HTMLCanvasElement;
  engine: AbstractEngine | null = null;
  stage: Stage | null = null;
  earth: Earth | null = null;
  session: AircraftSession | null = null;
  menu: MenuDirector | null = null;
  private inst: SceneInstrumentation | null = null;
  /** Scene work is serialised: a new request waits for the running one to stop. */
  private chain: Promise<void> = Promise.resolve();
  private ticket = 0;
  private last = 0;
  private perfT = 0;
  private slowT = 0;
  private menuT = 0;
  private menuShot = 0;
  private fadeEl: HTMLElement | null = null;
  /** Runs once per frame outside gameplay: gamepad navigation of the interface. */
  onMenuFrame: ((dt: number) => void) | null = null;
  private lost: { cfg: LaunchConfig | null; spot: Snapshot | null } | null = null;

  /** Detailed map around the aircraft; it changes during a long flight. */
  get world() {
    return this.earth?.world ?? null;
  }

  async boot(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.fadeEl = document.getElementById('fade');
    const last = save.get().last;
    if (last) ui.set({ config: last });
    if (!detectCapabilities().webgl2) {
      ui.set({ screen: 'error', error: T('This browser or graphics driver does not provide WebGL 2. Update Chrome, Edge or Firefox, or enable hardware acceleration in the browser settings.') });
      return;
    }
    input.attachCanvas(canvas);
    this.listen();
    try {
      await this.openEngine();
    } catch (e) {
      this.fail(e);
      return;
    }
    ui.set({ screen: 'menu' });
    void this.toMenu();
  }

  private async openEngine() {
    const h = await createEngine(this.canvas, settings.get().webgpu);
    this.engine = h.engine;
    ui.set({ backend: h.backend === 'webgpu' ? 'WebGPU' : 'WebGL 2' });
    h.engine.resize();
    this.last = performance.now();
    h.engine.runRenderLoop(() => this.safeFrame());
  }

  private listen() {
    const c = this.canvas;
    window.addEventListener('resize', () => { this.engine?.resize(); this.stage?.applyScale(); });
    // Browsers only allow sound after a gesture
    const wake = () => { audio.unlock(); if (ui.get().screen === 'menu') audio.setMusic(true); };
    for (const e of ['pointerdown', 'keydown', 'touchend'] as const) window.addEventListener(e, wake, { passive: true });
    // On a phone the first touch takes the whole screen, sideways
    if (isPhone()) window.addEventListener('pointerup', (e) => { if (e.pointerType === 'touch') void takeScreen(); }, { once: true });
    let drag = false;
    c.addEventListener('pointerdown', () => { drag = ui.get().screen === 'menu'; });
    window.addEventListener('pointerup', () => { drag = false; });
    window.addEventListener('pointermove', (e) => { if (drag) this.menu?.drag(...shift(e.movementX, e.movementY), 0); });
    c.addEventListener('wheel', (e) => { if (ui.get().screen === 'menu') this.menu?.drag(0, 0, Math.sign(e.deltaY)); }, { passive: true });
    document.addEventListener('visibilitychange', () => { if (document.hidden) { if (ui.get().screen === 'playing') this.pause(); flushSave(); } });
    input.pads.onDisconnect = (n) => { toast(T('Controller disconnected: {0}', n), 'bad'); if (ui.get().screen === 'playing') this.pause(); };
    input.pads.onConnect = (n) => {
      // Every prompt on screen changes to the buttons of this pad
      input.ui.set({ lastDevice: 'gamepad' });
      const f = input.pads.state.get().active?.family;
      toast(f === 'xbox' ? T('Xbox controller connected') : f === 'playstation' ? T('PlayStation controller connected') : T('Controller connected: {0}', n), 'good');
    };
    c.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.contextLost(); });
    c.addEventListener('webglcontextrestored', () => void this.contextRestored());
    window.addEventListener('offline', () => { if (ui.get().screen === 'loading') toast(T('You are offline: loading may stop'), 'bad'); });
  }

  // ------------------------------------------------------------ screens
  private run(job: (alive: () => void) => Promise<void>): Promise<void> {
    const t = ++this.ticket, alive = () => { if (t !== this.ticket) throw new Cancelled(); };
    this.chain = this.chain.then(async () => {
      try {
        alive();
        await job(alive);
      } catch (e) {
        if (!(e instanceof Cancelled)) this.fail(e);
      }
    });
    return this.chain;
  }
  private fail(e: unknown) {
    console.error('[game]', e);
    this.clear();
    const m = e instanceof Error ? e.message : String(e);
    this.stale = e instanceof LoadError && e.program;
    ui.set({ screen: 'error', error: e instanceof LoadError || /fetch|network|load|HTTP/i.test(m) ? T('Some game data could not be loaded. Check your connection and try again. ({0})', m) : m });
  }

  /** Set when a part of the program itself is missing: browsers remember that failure, so only a reload helps. */
  private stale = false;
  private inMenu = true;
  retry() {
    if (this.stale) location.reload();
    else if (this.inMenu) void this.toMenu();
    else this.restart();
  }

  toMenu(tab?: MenuTab) {
    this.inMenu = true;
    input.setGameplayEnabled(false);
    audio.setPaused(false);
    ui.set({ screen: 'menu', results: null, settingsOpen: false, map: false, comms: false, ...(this.menu ? {} : { ready: false }), ...(tab ? { tab } : {}) });
    if (audio.ready) audio.setMusic(true);
    return this.run(async (alive) => {
      if (this.menu) return;
      this.fade(1);
      this.clear();
      if (!this.engine) await this.openEngine();
      await frames(2);
      alive();
      const stage = (this.stage = new Stage(this.engine!, 'sunset', 'clear'));
      const earth = await Earth.open(this.context(stage, () => undefined), 'kinshasa');
      if (this.stage !== stage) { earth.dispose(); return; }
      this.earth = earth;
      alive();
      this.menu = new MenuDirector(stage, earth);
      this.menuT = 0;
      this.menuShot = 0;
      this.director(0);
    });
  }
  private context(stage: Stage, progress: (f: number, l: string) => void): WorldContext {
    return { scene: stage.scene, mats: stage.mats, q: stage.q, progress };
  }

  /** Makes a launch request consistent: mission rules, unlocked aircraft, matching city. */
  private settle(c: LaunchConfig): LaunchConfig {
    const m = c.missionId ? missionById(c.missionId) : null;
    let cfg = { ...c, missionId: m ? m.id : null };
    if (m) cfg = { ...cfg, from: m.from, to: m.to, time: m.time, weather: m.weather, start: m.start === 'stand' && settings.get().shortFlights ? 'runway' : m.start };
    if (!isUnlocked(cfg.vehicleId)) cfg.vehicleId = m ? m.vehicle : 'narrow';
    if (!liveriesFor(vehicleById(cfg.vehicleId)).some((l) => l.id === cfg.livery)) cfg.livery = liveryFor(cfg.vehicleId);
    if (FICTION.includes(cfg.world as FictionId)) return { ...cfg, from: '', to: null };
    const from = airportBy(cfg.from) ?? airportBy('FZAA')!, to = airportBy(cfg.to);
    return { ...cfg, from: from.icao, to: to && to !== from ? to.icao : null, world: (cfg.start === 'final' && to ? to : from).world };
  }

  launch(request: LaunchConfig, spot: Snapshot | null = null) {
    if (input.ui.get().lastDevice === 'touch') void takeScreen();
    const cfg = this.settle(request), real = !FICTION.includes(cfg.world as FictionId), base = spot ?? airportBy(cfg.from) ?? (real ? FRAMES.kinshasa : { lat: 12, lon: 20 });
    this.inMenu = false;
    ui.set({ screen: 'loading', config: cfg, progress: 0, progressLabel: T('Preparing'), results: null, settingsOpen: false, map: false, comms: false, error: null });
    save.set({ last: cfg, spot, livery: { ...save.get().livery, [cfg.vehicleId]: cfg.livery } });
    input.setGameplayEnabled(false);
    audio.setMusic(false);
    audio.setPaused(false);
    const step = (f: number, l: string) => ui.set({ progress: f, progressLabel: l });
    return this.run(async (alive) => {
      this.fade(1);
      this.clear();
      await frames(2);
      if (!this.engine) await this.openEngine();
      await Promise.all([initPhysics(), real ? loadNav() : null]);
      alive();
      const stage = (this.stage = new Stage(this.engine!, cfg.time, cfg.weather, { lat: base.lat, lon: base.lon })), ctx = this.context(stage, (f, l) => step(0.04 + f * 0.56, l));
      const earth = await (spot && real ? Earth.openAt(ctx, spot) : Earth.open(ctx, cfg.world));
      if (this.stage !== stage) { earth.dispose(); return; }
      this.earth = earth;
      alive();
      step(0.62, T('Preparing your aircraft'));
      await frames(2);
      const s = (this.session = new AircraftSession(stage, earth, cfg, spot));
      s.onEnd = (results) => { input.setGameplayEnabled(false); ui.set({ screen: 'results', results, map: false, comms: false }); };
      s.update(1 / 60);
      await frames(1);
      // Everything around the start is streamed and compiled before the player takes over
      const t0 = performance.now();
      let calm = 0;
      while (performance.now() - t0 < 22000) {
        alive();
        const c = stage.camera.position;
        earth.draw(c.x, c.y, c.z, 26);
        calm = earth.settled() ? calm + 1 : 0;
        step(0.66 + 0.26 * Math.min(1, (performance.now() - t0) / 9000), T('Building the surroundings'));
        if (calm > 6) break;
        await frames(1);
      }
      step(0.94, T('Compiling shaders'));
      await Promise.race([stage.scene.whenReadyAsync(), new Promise((r) => setTimeout(r, 9000))]);
      await frames(6);
      alive();
      step(1, T('Ready'));
      s.begin();
      this.slowT = 0;
      input.setGameplayEnabled(true);
      ui.set({ screen: 'playing' });
      audio.play('start');
    });
  }

  restart() {
    void this.launch(ui.get().config);
  }
  /** Continues the last session: a mission starts over, a free flight resumes where it stopped. */
  resumeLast() {
    const { last, spot } = save.get();
    if (!last) return;
    if (last.missionId || !spot) return void this.launch(last);
    if (!spot.ground) return void this.launch(last, spot);
    // Landed somewhere: the next flight leaves from there, and goes back when that was the destination
    const here = AIRPORTS.map((a) => ({ a, km: gcKm(a, spot) })).sort((p, q) => p.km - q.km)[0];
    void this.launch(here.km > 6 || here.a.icao === last.from ? last : { ...last, from: here.a.icao, to: last.to === here.a.icao ? last.from : last.to, start: 'stand' });
  }
  pause() {
    if (ui.get().screen !== 'playing' || !this.session) return;
    if (!this.session.mission) save.set({ spot: this.session.snapshot() });
    flushSave();
    input.setGameplayEnabled(false);
    audio.setPaused(true);
    ui.set({ screen: 'paused' });
  }
  resume() {
    if (ui.get().screen !== 'paused') return;
    audio.setPaused(false);
    ui.set({ screen: 'playing', settingsOpen: false });
    input.setGameplayEnabled(true);
  }
  quit(tab: MenuTab = 'home') {
    if (this.session && !this.session.mission) save.set({ spot: this.session.snapshot() });
    flushSave();
    void this.toMenu(tab);
  }

  private clear() {
    this.session?.dispose();
    this.session = null;
    this.menu?.dispose();
    this.menu = null;
    this.inst?.dispose();
    this.inst = null;
    this.earth?.dispose();
    this.earth = null;
    this.stage?.dispose();
    this.stage = null;
    live.fade = 0;
  }
  /** After a fault the parts may already be broken: forget them. */
  private forget() {
    try { this.clear(); } catch (e) { console.warn('[game] cleanup', e); }
    this.session = null; this.menu = null; this.earth = null; this.stage = null; this.inst = null;
  }

  // ------------------------------------------------------------ graphics loss
  private contextLost() {
    const s = this.session, scr = ui.get().screen;
    this.lost = { cfg: s && scr !== 'results' ? ui.get().config : null, spot: s && !s.mission ? s.snapshot() : null };
    if (scr === 'playing') this.pause();
    flushSave();
    ui.set({ contextLost: true });
    this.engine?.stopRenderLoop();
  }
  private async contextRestored() {
    const L = this.lost;
    this.lost = null;
    this.forget();
    try { this.engine?.dispose(); } catch { /* the context is already gone */ }
    this.engine = null;
    ui.set({ contextLost: false });
    if (L?.cfg) await this.launch(L.cfg, L.spot && !L.spot.ground ? L.spot : null);
    else await this.toMenu();
    toast(T('Graphics restored'), 'good');
  }

  // ------------------------------------------------------------ frame
  private fade(v: number) {
    if (this.fadeEl) this.fadeEl.style.opacity = String(v);
  }

  /** Chooses what the launcher background shows for each tab. */
  private director(dt: number) {
    const m = this.menu!, { tab, config, look } = ui.get(), craft = (orbit: boolean) => m.show({ kind: 'aircraft', id: config.vehicleId, livery: config.livery, orbit });
    m.side = tab === 'home' ? -0.2 : -0.035;
    if (tab === 'hangar') craft(true);
    else if (tab === 'missions') craft(false);
    else if (tab === 'airports') m.show({ kind: 'airport', icao: airportBy(look)?.world === 'kinshasa' ? look : 'FZAA' });
    else {
      // The city from the air first, then the aircraft of the player, and round again
      this.menuT -= dt;
      if (this.menuT <= 0) {
        const n = this.menuShot++;
        this.menuT = 26;
        if (n % 2 === 0) m.show({ kind: 'city', view: (n / 2) % CITY_VIEWS });
        else craft(false);
      }
    }
  }

  /** A fault in one frame must not freeze the page: it is logged, and a persistent one opens the error screen. */
  private safeFrame() {
    try {
      this.frame();
      this.faults = 0;
    } catch (e) {
      if (this.faults++ === 0) console.error('[game] frame', e);
      if (this.faults > 90) { this.faults = 0; this.forget(); input.setGameplayEnabled(false); ui.set({ screen: 'error', error: T('The simulation stopped: {0}', (e as Error).message) }); }
    }
  }
  private faults = 0;

  private frame() {
    const now = performance.now(), raw = (now - this.last) / 1000, dt = Math.min(0.1, raw), stage = this.stage, scr = ui.get().screen;
    this.last = now;
    input.update(dt);
    if (input.pressed('pause')) { if (scr === 'playing') { this.pause(); audio.play('back'); } else if (scr === 'paused') { if (ui.get().settingsOpen) ui.set({ settingsOpen: false }); else this.resume(); } }
    if (input.pressed('perf')) settings.set({ showPerf: !settings.get().showPerf });
    if (scr !== 'playing') this.onMenuFrame?.(dt);
    if (!stage || !this.earth || ui.get().contextLost) return;
    const t0 = performance.now(), cam = stage.camera.position;
    if (this.menu && scr === 'menu') {
      this.director(dt);
      this.menu.update(dt);
      this.fade(this.menu.fade);
      if (!ui.get().ready && this.menu.fade < 0.6) ui.set({ ready: true });
      this.earth.draw(cam.x, cam.y, cam.z, this.menu.fade > 0.9 ? 30 : 5);
      stage.update(dt);
      // The planning map covers the whole screen
      if (ui.get().tab === 'plan' && this.menu.fade < 0.01) return;
    } else if (this.session) {
      if (scr === 'playing') {
        this.session.update(dt);
        this.fade(live.fade);
        this.earth.draw(cam.x, cam.y, cam.z, live.fade > 0.5 ? 22 : 4);
        stage.update(dt);
        this.watch(raw);
      } else if (scr === 'loading') stage.update(0.016);
    } else return;
    stage.render();
    const cpu = performance.now() - t0;
    this.perfT -= dt;
    live.frame += (cpu - live.frame) * 0.1;
    if (settings.get().showPerf && this.perfT <= 0) {
      this.perfT = 0.3;
      this.inst ??= new SceneInstrumentation(stage.scene);
      live.fps = stage.deltaFps;
      live.draws = this.inst.drawCallsCounter.current;
      live.tris = stage.scene.getActiveIndices() / 3;
      live.meshes = stage.scene.getActiveMeshes().length;
      live.scale = stage.renderScale;
    }
  }

  /** On AUTO, a machine that stays slow at the lowest resolution gets a lighter preset for the next start. */
  private watch(dt: number) {
    const s = settings.get(), q = resolvedQuality();
    if (s.quality !== 'auto' || q === 'low' || !this.stage || document.hidden) return;
    this.slowT = this.stage.renderScale <= 0.56 && 1 / dt < 34 ? this.slowT + dt : Math.max(0, this.slowT - dt * 0.5);
    if (this.slowT > 8) {
      const L: QualityLevel[] = ['low', 'medium', 'high', 'ultra'], quality = L[L.indexOf(q) - 1];
      this.slowT = 0;
      settings.set({ quality });
      toast(T('Graphics set to {0} for smoother play from the next start', QUALITY_LABEL[quality].toLowerCase()), 'info', 7000);
    }
  }
}

export const game = new Game();
