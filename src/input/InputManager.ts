import { createStore } from '@/core/store';
import { point } from '@/core/screen';
import { approach, clamp, clamp01 } from '@/core/math';
import { settings } from '@/settings/SettingsManager';
import { ACTIONS, ACTION_MAP, resolveBinding, type ActionId, type Binding, type InputContext } from './bindings';
import { GamepadManager } from './GamepadManager';

export interface InputUiState {
  lastDevice: 'keyboard' | 'gamepad' | 'touch';
}

/**
 * Central input layer. Merges keyboard, mouse and gamepad into named actions.
 * Listeners are attached once for the lifetime of the page; scenes never attach their own.
 */
export class InputManager {
  readonly pads = new GamepadManager();
  readonly ui = createStore<InputUiState>({ lastDevice: matchMedia('(pointer: coarse)').matches ? 'touch' : 'keyboard' });
  /** False while a menu is open: all gameplay actions then read as neutral. */
  private gameplay = false;
  private context: InputContext = 'aircraft';
  private keys = new Set<string>();
  private pressedKeys = new Set<string>();
  private keyAxis = new Map<string, number>();
  private values = new Map<string, number>();
  private edges = new Set<string>();
  private virtual = new Map<string, number>();
  private virtualEdges = new Set<string>();
  private bindings = new Map<string, Binding>();
  private capture: ((code: string) => void) | null = null;
  /** Accumulated pointer movement for the camera, consumed once per frame. */
  mouseDX = 0;
  mouseDY = 0;
  wheel = 0;
  private dragging = false;
  private dragId = -1;
  private dragX = 0;
  private dragY = 0;
  /** Mouse used as a yoke: position of the pointer from the middle of the screen, -1..1. */
  readonly yoke = { x: 0, y: 0 };
  /** Mouse position over the game, in page pixels. */
  readonly pointer = { x: 0, y: 0, on: false };
  /** Throttle position set by the on-screen lever, or null when keys and sticks are in charge. */
  lever: number | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private dragDist = 0;
  onCanvasClick: ((x: number, y: number) => void) | null = null;
  /** Interactive cockpit: a control under the pointer takes the drag and the wheel instead of the camera. */
  grab: { down(x: number, y: number, button: number): boolean; move(dx: number, dy: number, x: number, y: number): void; up(x: number, y: number, click: boolean): void; wheel(x: number, y: number, d: number): boolean } | null = null;
  private grabbing = false;

  constructor() {
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.releaseAll);
    // Ctrl (throttle down) with W (nose down) is also the browser's 'close tab', which a page cannot cancel: ask first
    window.addEventListener('beforeunload', (e) => { if (this.gameplay && (this.keys.has('ControlLeft') || this.keys.has('ControlRight'))) e.preventDefault(); });
    // The on-screen controls appear with the first touch and leave with the first key, click or pad input
    window.addEventListener('pointerdown', (e) => this.ui.set({ lastDevice: e.pointerType === 'touch' ? 'touch' : this.ui.get().lastDevice === 'touch' ? 'keyboard' : this.ui.get().lastDevice }), { capture: true, passive: true });
    document.addEventListener('visibilitychange', () => document.hidden && this.releaseAll());
    window.addEventListener('pointermove', (e) => {
      if (!this.gameplay || this.dragging || e.pointerType !== 'mouse' || !settings.get().mouseYoke) return;
      const r = Math.min(window.innerWidth, window.innerHeight) * 0.42;
      this.yoke.x = clamp((e.clientX - window.innerWidth / 2) / r, -1, 1);
      this.yoke.y = clamp((e.clientY - window.innerHeight / 2) / r, -1, 1);
    }, { passive: true });
    this.rebuild();
    settings.subscribe(() => this.rebuild());
    // The menus drop their key hints on a touch screen
    const mark = () => document.documentElement.classList.toggle('touch-ui', this.ui.get().lastDevice === 'touch');
    mark();
    this.ui.subscribe(mark);
  }

  attachCanvas(c: HTMLCanvasElement) {
    if (this.canvas === c) return;
    this.canvas = c;
    c.addEventListener('pointerdown', (e) => {
      if (!this.gameplay || this.dragging) return;
      this.dragging = true;
      this.dragId = e.pointerId; ({ x: this.dragX, y: this.dragY } = point(e));
      this.dragDist = 0;
      this.grabbing = !!this.grab?.down(e.offsetX, e.offsetY, e.button);
      c.setPointerCapture(e.pointerId);
    });
    c.addEventListener('pointerleave', () => { this.pointer.on = false; });
    c.addEventListener('pointermove', (e) => {
      this.pointer.x = e.offsetX; this.pointer.y = e.offsetY; this.pointer.on = e.pointerType === 'mouse';
      if (!this.dragging || e.pointerId !== this.dragId) return;
      // Differences of positions: some mobile browsers report no movement for touches
      const p = point(e), dx = p.x - this.dragX, dy = p.y - this.dragY;
      this.dragX = p.x; this.dragY = p.y;
      if (this.grabbing) this.grab?.move(dx, dy, e.offsetX, e.offsetY);
      else { this.mouseDX += dx; this.mouseDY += dy; }
      this.dragDist += Math.abs(dx) + Math.abs(dy);
    });
    const end = (e: PointerEvent) => {
      if (e.pointerId !== this.dragId) return;
      if (this.grabbing) { this.grabbing = false; this.grab?.up(e.offsetX, e.offsetY, this.dragging && this.dragDist < 6 && e.type === 'pointerup'); }
      else if (this.dragging && this.dragDist < 6 && e.type === 'pointerup' && e.button === 0) this.onCanvasClick?.(e.offsetX, e.offsetY);
      this.dragging = false;
    };
    c.addEventListener('pointerup', end);
    c.addEventListener('pointercancel', end);
    c.addEventListener('contextmenu', (e) => e.preventDefault());
    c.addEventListener('wheel', (e) => { if (this.gameplay) { const d = Math.sign(e.deltaY); if (!this.grab?.wheel(e.offsetX, e.offsetY, d)) this.wheel += d; e.preventDefault(); } }, { passive: false });
  }

  get isDragging() {
    return this.dragging;
  }

  setContext(ctx: InputContext) {
    this.context = ctx;
    this.keyAxis.clear();
  }
  setGameplayEnabled(on: boolean) {
    this.gameplay = on;
    if (!on) this.releaseAll();
  }
  get gameplayEnabled() {
    return this.gameplay;
  }

  /** Next key press is delivered to the callback instead of the game (used by the remapping screen). */
  captureKey(cb: ((code: string) => void) | null) {
    this.capture = cb;
  }

  private rebuild() {
    const s = settings.get();
    const padOv = this.pads.activeId ? s.padProfiles[this.pads.activeId] : undefined;
    for (const a of ACTIONS) {
      const base = resolveBinding(a.id, s.bindings);
      this.bindings.set(a.id, padOv?.[a.id] ? ({ ...base, ...padOv[a.id] } as Binding) : base);
    }
  }
  refreshBindings() {
    this.rebuild();
  }

  private isTyping(e: KeyboardEvent) {
    const t = e.target as HTMLElement | null;
    return !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable) && (t as HTMLInputElement).type !== 'range' && (t as HTMLInputElement).type !== 'checkbox';
  }

  private onKeyDown = (e: KeyboardEvent) => {
    if (this.capture) {
      e.preventDefault();
      e.stopImmediatePropagation();
      const cb = this.capture;
      this.capture = null;
      cb(e.code);
      return;
    }
    if (this.isTyping(e)) return;
    if (e.code === 'F3' || (this.gameplay && !e.metaKey && !/^F(5|11|12)$/.test(e.code))) e.preventDefault();
    if (e.repeat) return;
    this.keys.add(e.code);
    this.pressedKeys.add(e.code);
    this.ui.set({ lastDevice: 'keyboard' });
  };
  private onKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.code);
  };
  private releaseAll = () => {
    this.keys.clear();
    this.pressedKeys.clear();
    this.keyAxis.clear();
    this.virtual.clear();
    this.lever = null;
    this.yoke.x = this.yoke.y = 0;
    this.dragging = false;
    this.mouseDX = this.mouseDY = this.wheel = 0;
  };

  /** On-screen buttons, cockpit switches and tests feed the same actions as real devices. */
  press(id: ActionId) {
    this.virtualEdges.add(id);
  }
  hold(id: ActionId, value: number) {
    if (value === 0) this.virtual.delete(id);
    else this.virtual.set(id, value);
  }

  private allowed(id: string): boolean {
    const ctx = ACTION_MAP.get(id)!.context;
    if (id === 'perf' || id === 'pause') return true;
    if (!this.gameplay) return false;
    return ctx === 'common' || ctx === this.context;
  }

  /** Samples all devices. Call exactly once per rendered frame. */
  update(dt: number) {
    const s = settings.get();
    const padBefore = this.pads.activeId;
    this.pads.poll(s.padDeadzone, s.padCurve, s.padSensitivity);
    if (this.pads.activeId !== padBefore) this.rebuild();
    this.edges.clear();
    let padUsed = false;
    const soft = (v: number) => Math.sign(v) * Math.pow(Math.max(0, Math.abs(v) - 0.05) / 0.95, s.padCurve), yoke = s.mouseYoke && this.gameplay;
    for (const a of ACTIONS) {
      const b = this.bindings.get(a.id)!;
      if (!this.allowed(a.id)) {
        this.values.set(a.id, 0);
        continue;
      }
      let v = 0;
      if (b.kind === 'axis') {
        const target = (b.pos.some((k) => this.keys.has(k)) ? 1 : 0) - (b.neg.some((k) => this.keys.has(k)) ? 1 : 0);
        // Digital keys ramp like a stick, at the speed chosen in the settings
        const prev = this.keyAxis.get(a.id) ?? 0;
        const rate = s.keySpeed * (target === 0 ? 1.35 : Math.sign(target) !== Math.sign(prev) && prev !== 0 ? 1.9 : 1);
        const k = a.id === 'throttle' || a.context === 'common' ? target : approach(prev, target, rate * dt);
        this.keyAxis.set(a.id, k);
        const p = this.pads.value(b.padPos) - this.pads.value(b.padNeg);
        if (Math.abs(p) > 0.25) padUsed = true;
        const m = !yoke ? 0 : a.id === 'roll' ? soft(this.yoke.x) : a.id === 'pitch' ? soft(this.yoke.y) : 0;
        v = clamp(k + p + m + (this.virtual.get(a.id) ?? 0), -1, 1);
      } else {
        const kd = b.keys.some((k) => this.keys.has(k)) ? 1 : 0;
        const p = this.pads.value(b.pad);
        if (p > 0.25) padUsed = true;
        v = clamp01(Math.max(kd, p, this.virtual.get(a.id) ?? 0));
        if (b.keys.some((k) => this.pressedKeys.has(k)) || this.pads.pressed(b.pad)) this.edges.add(a.id);
      }
      if (this.virtualEdges.has(a.id)) this.edges.add(a.id);
      this.values.set(a.id, v);
    }
    if (padUsed) this.ui.set({ lastDevice: 'gamepad' });
    this.pressedKeys.clear();
    this.virtualEdges.clear();
  }

  axis(id: ActionId): number {
    return this.values.get(id) ?? 0;
  }
  down(id: ActionId): boolean {
    return (this.values.get(id) ?? 0) > 0.35;
  }
  pressed(id: ActionId): boolean {
    return this.edges.has(id);
  }
  consumeMouse() {
    const r = { dx: this.mouseDX, dy: this.mouseDY, wheel: this.wheel };
    this.mouseDX = this.mouseDY = this.wheel = 0;
    return r;
  }
}

export const input = new InputManager();
