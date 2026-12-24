import { lang, T } from '@/core/i18n';
/**
 * Every control in the game is an abstract action. Gameplay code asks for actions, never for keys or buttons.
 * Pad inputs are written "b7" (button 7, analog value) or "a1+" / "a1-" (half axis).
 */
export type InputContext = 'aircraft' | 'common';

export interface AxisBinding {
  kind: 'axis';
  neg: string[];
  pos: string[];
  padNeg: string | null;
  padPos: string | null;
}
export interface ButtonBinding {
  kind: 'button';
  keys: string[];
  pad: string | null;
}
export type Binding = AxisBinding | ButtonBinding;

export interface ActionDef {
  id: string;
  label: string;
  context: InputContext;
  negLabel?: string;
  posLabel?: string;
  def: Binding;
}

const axis = (neg: string, pos: string, padNeg: string | null, padPos: string | null): AxisBinding => ({
  kind: 'axis', neg: neg ? neg.split(' ') : [], pos: pos ? pos.split(' ') : [], padNeg, padPos,
});
const btn = (keys: string, pad: string | null): ButtonBinding => ({ kind: 'button', keys: keys ? keys.split(' ') : [], pad });

export const ACTIONS = [
  // Flying
  { id: 'pitch', label: T('Pitch'), context: 'aircraft', negLabel: T('Nose down'), posLabel: T('Nose up'), def: axis('KeyW ArrowUp', 'KeyS ArrowDown', 'a1-', 'a1+') },
  { id: 'roll', label: T('Roll'), context: 'aircraft', negLabel: T('Roll left'), posLabel: T('Roll right'), def: axis('KeyA ArrowLeft', 'KeyD ArrowRight', 'a0-', 'a0+') },
  { id: 'yaw', label: T('Rudder / nose wheel'), context: 'aircraft', negLabel: T('Rudder left'), posLabel: T('Rudder right'), def: axis('KeyQ', 'KeyE', 'b4', 'b5') },
  { id: 'throttle', label: T('Throttle'), context: 'aircraft', negLabel: T('Throttle down'), posLabel: T('Throttle up'), def: axis('ControlLeft PageDown', 'ShiftLeft PageUp', 'b6', 'b7') },
  { id: 'wheelBrake', label: T('Wheel brakes (hold)'), context: 'aircraft', def: btn('Space', 'b13') },
  { id: 'gear', label: T('Landing gear'), context: 'aircraft', def: btn('KeyG', 'b2') },
  { id: 'flapsDown', label: T('Flaps extend'), context: 'aircraft', def: btn('KeyF', 'b0') },
  { id: 'flapsUp', label: T('Flaps retract'), context: 'aircraft', def: btn('KeyV', 'b1') },
  { id: 'spoilers', label: T('Spoilers / air brake'), context: 'aircraft', def: btn('KeyB', 'b15') },
  { id: 'afterburner', label: T('Take-off thrust'), context: 'aircraft', def: btn('Tab', 'b11') },
  { id: 'parkingBrake', label: T('Parking brake'), context: 'aircraft', def: btn('KeyP', 'b10') },
  { id: 'engine', label: T('Engine start / shutdown'), context: 'aircraft', def: btn('KeyI', 'b8') },
  { id: 'lights', label: T('Lights'), context: 'aircraft', def: btn('KeyL', null) },
  { id: 'assist', label: T('Flight assistance level'), context: 'aircraft', def: btn('KeyY', null) },
  // Autopilot, radio and time
  { id: 'autopilot', label: T('Autopilot'), context: 'aircraft', def: btn('KeyZ', 'b14') },
  { id: 'approach', label: T('Approach mode (automatic landing)'), context: 'aircraft', def: btn('KeyX', null) },
  { id: 'radio', label: T('Talk to air traffic control'), context: 'aircraft', def: btn('KeyT', 'b12') },
  { id: 'comms', label: T('Radio panel'), context: 'aircraft', def: btn('KeyK', null) },
  { id: 'warpUp', label: T('Time faster (cruise)'), context: 'aircraft', def: btn('Period', null) },
  { id: 'warpDown', label: T('Time slower'), context: 'aircraft', def: btn('Comma', null) },
  { id: 'skip', label: T('Skip to the descent'), context: 'aircraft', def: btn('KeyJ', null) },
  // Views and interface
  { id: 'camera', label: T('Next camera'), context: 'common', def: btn('KeyC', 'b3') },
  { id: 'view1', label: T('View: cockpit'), context: 'common', def: btn('Digit1', null) },
  { id: 'view2', label: T('View: passenger cabin'), context: 'common', def: btn('Digit2', null) },
  { id: 'view3', label: T('View: behind the aircraft'), context: 'common', def: btn('Digit3', null) },
  { id: 'view4', label: T('View: wing'), context: 'common', def: btn('Digit4', null) },
  { id: 'view5', label: T('View: landing gear'), context: 'common', def: btn('Digit5', null) },
  { id: 'view6', label: T('View: cinematic'), context: 'common', def: btn('Digit6', null) },
  { id: 'view7', label: T('View: free camera'), context: 'common', def: btn('Digit7', null) },
  { id: 'camX', label: T('Camera horizontal'), context: 'common', negLabel: T('Camera left'), posLabel: T('Camera right'), def: axis('Numpad4', 'Numpad6', 'a2-', 'a2+') },
  { id: 'camY', label: T('Camera vertical'), context: 'common', negLabel: T('Camera up'), posLabel: T('Camera down'), def: axis('Numpad8', 'Numpad2', 'a3-', 'a3+') },
  { id: 'lookBack', label: T('Look back (hold)'), context: 'common', def: btn('KeyN', null) },
  { id: 'recover', label: T('Back to the runway'), context: 'common', def: btn('KeyR', null) },
  { id: 'map', label: T('Navigation map'), context: 'common', def: btn('KeyM', null) },
  { id: 'hud', label: T('Toggle HUD'), context: 'common', def: btn('KeyU', null) },
  { id: 'perf', label: T('Performance panel'), context: 'common', def: btn('F3', null) },
  { id: 'pause', label: T('Pause'), context: 'common', def: btn('Escape', 'b9') },
] as const satisfies readonly ActionDef[];

export type ActionId = (typeof ACTIONS)[number]['id'];
export const ACTION_MAP = new Map<string, ActionDef>(ACTIONS.map((a) => [a.id, a]));

export type BindingOverrides = Record<string, Partial<{ neg: string[]; pos: string[]; keys: string[]; padNeg: string | null; padPos: string | null; pad: string | null }>>;

export function resolveBinding(id: string, ov: BindingOverrides): Binding {
  const d = ACTION_MAP.get(id)!.def;
  const o = ov[id];
  return o ? ({ ...d, ...o } as Binding) : d;
}

const XBOX = ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'View', 'Menu', 'L3', 'R3', T('D-pad up'), T('D-pad down'), T('D-pad left'), T('D-pad right'), 'Guide'];
const PS = [T('Cross'), T('Circle'), T('Square'), T('Triangle'), 'L1', 'R1', 'L2', 'R2', T('Share'), T('Options'), 'L3', 'R3', T('D-pad up'), T('D-pad down'), T('D-pad left'), T('D-pad right'), 'PS'];
const AXES: Record<string, string> = {
  'a0-': T('Left stick left'), 'a0+': T('Left stick right'), 'a1-': T('Left stick up'), 'a1+': T('Left stick down'),
  'a2-': T('Right stick left'), 'a2+': T('Right stick right'), 'a3-': T('Right stick up'), 'a3+': T('Right stick down'),
};
export type PadFamily = 'xbox' | 'playstation' | 'generic';
export function padFamily(id: string): PadFamily {
  // Xbox pads first: several are also called "Wireless Controller"
  if (/045e|xbox|xinput/i.test(id)) return 'xbox';
  if (/054c|dualsense|dualshock|playstation|wireless controller/i.test(id)) return 'playstation';
  return 'generic';
}
export function padInputLabel(code: string | null, fam: PadFamily): string {
  if (!code) return '—';
  if (code[0] === 'a') return AXES[code] ?? T('Axis {0}', code.slice(1));
  const i = +code.slice(1);
  return (fam === 'playstation' ? PS[i] : fam === 'xbox' ? XBOX[i] : XBOX[i]) ?? T('Button {0}', i);
}

let layout: { get(k: string): string | undefined } | null = null;
(navigator as Navigator & { keyboard?: { getLayoutMap?: () => Promise<typeof layout> } }).keyboard
  ?.getLayoutMap?.()
  .then((m) => (layout = m))
  .catch(() => undefined);

const NAMES: Record<string, string> = {
  Space: 'Space', ShiftLeft: 'Shift', ShiftRight: 'R-Shift', ControlLeft: 'Ctrl', ControlRight: 'R-Ctrl', Escape: 'Esc', ArrowUp: '↑', ArrowDown: '↓',
  ArrowLeft: '←', ArrowRight: '→', PageUp: 'PgUp', PageDown: 'PgDn', AltLeft: 'Alt', Enter: 'Enter', Tab: 'Tab',
};
if (lang === 'fr') Object.assign(NAMES, { Space: 'Espace', ShiftLeft: 'Maj', ShiftRight: 'Maj D', ControlRight: 'Ctrl D', Escape: 'Échap', PageUp: 'Pg préc', PageDown: 'Pg suiv', Enter: 'Entrée' });
/** Key label in the user's own layout (an AZERTY keyboard shows Z where a QWERTY one shows W). */
export function keyLabel(code: string | undefined): string {
  if (!code) return '—';
  if (NAMES[code]) return NAMES[code];
  const l = layout?.get(code);
  if (l) return l.toUpperCase();
  return code.replace(/^Key|^Digit/, '').replace('Numpad', 'Num ');
}
