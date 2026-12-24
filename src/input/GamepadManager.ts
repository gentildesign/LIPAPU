import { T } from '@/core/i18n';
import { createStore } from '@/core/store';
import { clamp } from '@/core/math';
import { padFamily, type PadFamily } from './bindings';

export interface PadInfo {
  index: number;
  id: string;
  name: string;
  family: PadFamily;
  standard: boolean;
  battery: { level: number; charging: boolean } | null;
}
export interface PadState {
  connected: PadInfo[];
  active: PadInfo | null;
  /** Set for a few seconds after a disconnection so the UI can offer to pause. */
  lost: string | null;
}

/** Wraps the browser Gamepad API: detection, reconnection, dead zones, response curves and rumble. */
export class GamepadManager {
  readonly state = createStore<PadState>({ connected: [], active: null, lost: null });
  onDisconnect: ((name: string) => void) | null = null;
  onConnect: ((name: string) => void) | null = null;
  private axes: number[] = [];
  private buttons: number[] = [];
  private prev: number[] = [];
  private prevAxes: number[] = [];
  private activeIndex = -1;
  private capture: ((code: string) => void) | null = null;
  private captureBase: { a: number[]; b: number[] } | null = null;
  /** Lets automated tests inject a virtual controller through the same code path. */
  source: () => (Gamepad | null)[] = () => (navigator.getGamepads ? [...navigator.getGamepads()] : []);

  constructor() {
    window.addEventListener('gamepadconnected', () => this.refresh());
    window.addEventListener('gamepaddisconnected', () => this.refresh());
  }

  get activeId(): string | null {
    return this.state.get().active?.id ?? null;
  }

  private describe(g: Gamepad): PadInfo {
    const b = (g as Gamepad & { battery?: { level: number; charging: boolean } }).battery;
    const name = g.id.replace(/\s*\((?:STANDARD GAMEPAD\s*)?(?:Vendor.*)?\)\s*$/i, '').replace(/^[0-9a-f]{4}-[0-9a-f]{4}-/i, '').trim() || T('Controller');
    return { index: g.index, id: g.id, name, family: padFamily(g.id), standard: g.mapping === 'standard', battery: b ? { level: b.level, charging: b.charging } : null };
  }

  private refresh() {
    let pads: (Gamepad | null)[] = [];
    try {
      pads = this.source();
    } catch {
      pads = []; // blocked by a permissions policy
    }
    const list = pads.filter((p): p is Gamepad => !!p && p.connected).map((p) => this.describe(p));
    const before = this.state.get();
    const key = (l: PadInfo[]) => l.map((p) => p.index + p.id).join('|');
    if (key(list) === key(before.connected)) return list;
    const lostPad = before.active && !list.some((p) => p.id === before.active!.id) ? before.active : null;
    let active: PadInfo | null = list.find((p) => p.index === this.activeIndex && p.id === before.active?.id) ?? list.find((p) => p.id === before.active?.id) ?? list[0] ?? null;
    this.activeIndex = active ? active.index : -1;
    const isNew = active && !before.connected.some((p) => p.id === active!.id);
    this.state.set({ connected: list, active, lost: lostPad ? lostPad.name : active ? null : before.lost });
    if (lostPad) this.onDisconnect?.(lostPad.name);
    else if (isNew) this.onConnect?.(active!.name);
    return list;
  }

  selectPad(index: number) {
    const p = this.state.get().connected.find((c) => c.index === index);
    if (p) {
      this.activeIndex = index;
      this.state.set({ active: p });
    }
  }

  captureInput(cb: ((code: string) => void) | null) {
    this.capture = cb;
    this.captureBase = null;
  }

  poll(deadzone: number, curve: number, sens: number) {
    this.refresh();
    this.prev = this.buttons;
    this.prevAxes = this.axes;
    let g: Gamepad | null = null;
    try {
      g = this.activeIndex >= 0 ? (this.source().find((p) => p?.index === this.activeIndex) ?? null) : null;
    } catch {
      g = null;
    }
    if (!g) {
      this.axes = [];
      this.buttons = [];
      return;
    }
    // Triggers report "pressed" long before the end of their travel: the analog value comes first
    this.buttons = g.buttons.map((b) => (typeof b === 'number' ? b : b.value > 0 ? b.value : b.pressed ? 1 : 0));
    const raw = g.axes as readonly number[];
    const out: number[] = [];
    // Radial dead zone per stick pair, then a power curve for fine control near the centre.
    for (let i = 0; i < raw.length; i += 2) {
      const x = raw[i] ?? 0, y = raw[i + 1] ?? 0;
      const m = Math.hypot(x, y);
      if (m <= deadzone) {
        out[i] = 0;
        out[i + 1] = 0;
        continue;
      }
      const n = clamp((m - deadzone) / (1 - deadzone), 0, 1);
      const k = (Math.pow(n, curve) * sens) / m;
      out[i] = clamp(x * k, -1, 1);
      out[i + 1] = clamp(y * k, -1, 1);
    }
    this.axes = out;
    if (this.capture) this.tryCapture(raw);
  }

  private tryCapture(raw: readonly number[]) {
    if (!this.captureBase) {
      this.captureBase = { a: [...raw], b: [...this.buttons] };
      return;
    }
    let code = '';
    this.buttons.forEach((b, i) => { if (b > 0.6 && (this.captureBase!.b[i] ?? 0) < 0.3) code = 'b' + i; });
    if (!code) raw.forEach((a, i) => { if (Math.abs(a - (this.captureBase!.a[i] ?? 0)) > 0.6) code = `a${i}${a > (this.captureBase!.a[i] ?? 0) ? '+' : '-'}`; });
    if (code) {
      const cb = this.capture!;
      this.capture = null;
      cb(code);
    }
  }

  private read(code: string, axes: number[], buttons: number[]): number {
    if (code[0] === 'b') {
      const v = buttons[+code.slice(1)] ?? 0;
      return v < 0.04 ? 0 : v;
    }
    const v = axes[parseInt(code.slice(1), 10)] ?? 0;
    return code.endsWith('-') ? Math.max(0, -v) : Math.max(0, v);
  }
  value(code: string | null): number {
    return code ? this.read(code, this.axes, this.buttons) : 0;
  }
  pressed(code: string | null): boolean {
    return !!code && this.read(code, this.axes, this.buttons) > 0.5 && this.read(code, this.prevAxes, this.prev) <= 0.5;
  }

  rumble(strong: number, weak: number, ms: number) {
    try {
      const g = this.source().find((p) => p?.index === this.activeIndex) as (Gamepad & { vibrationActuator?: { playEffect(t: string, p: object): Promise<unknown> } }) | undefined;
      g?.vibrationActuator?.playEffect('dual-rumble', { duration: ms, strongMagnitude: clamp(strong, 0, 1), weakMagnitude: clamp(weak, 0, 1) })?.catch(() => undefined);
    } catch {
      /* rumble is optional */
    }
  }
}
