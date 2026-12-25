import type { Spot } from '@/world/spots';
import { T } from '@/core/i18n';
import { createStore } from '@/core/store';
import { createTelemetry, type CameraMode, type LaunchConfig } from '@/core/types';
import type { ActionId } from '@/input/bindings';
import type { Route } from '@/nav/route';

export type Screen = 'boot' | 'menu' | 'loading' | 'playing' | 'paused' | 'results' | 'error';
export type MenuTab = 'home' | 'plan' | 'airports' | 'hangar' | 'missions' | 'profile' | 'settings';

export interface Toast {
  id: number;
  text: string;
  kind: 'info' | 'good' | 'bad' | 'unlock';
}
export interface ScoreLine {
  label: string;
  detail: string;
  value: number;
  max: number;
}
export interface Results {
  missionId: string | null;
  title: string;
  success: boolean;
  reason: string;
  lines: ScoreLine[];
  total: number;
  stars: number;
  xp: number;
  time: number;
  best: boolean;
  unlocked: string[];
  achievements: string[];
}

export interface GameUi {
  screen: Screen;
  tab: MenuTab;
  config: LaunchConfig;
  progress: number;
  progressLabel: string;
  error: string | null;
  toasts: Toast[];
  hud: boolean;
  map: boolean;
  camera: CameraMode;
  backend: string;
  contextLost: boolean;
  results: Results | null;
  settingsOpen: boolean;
  /** Radio panel open. */
  comms: boolean;
  /** The 3D background of the menu is in place. */
  ready: boolean;
  /** Airport shown behind the airport list. */
  look: string;
}

export const DEFAULT_CONFIG: LaunchConfig = { vehicleId: 'narrow', livery: 'nzadi', from: 'FZAA', to: 'FCBB', world: 'kinshasa', time: 'afternoon', weather: 'clear', missionId: null, start: 'runway' };

export const ui = createStore<GameUi>({
  screen: 'boot', tab: 'home', config: DEFAULT_CONFIG, progress: 0, progressLabel: T('Starting'), error: null, toasts: [], hud: true, map: false, camera: 'chase', backend: '', contextLost: false,
  results: null, settingsOpen: false, comms: false, ready: false, look: 'FZAA',
});

/** Mission panel text; changes only when a step changes. */
export interface MissionHud {
  title: string;
  step: number;
  steps: number;
  text: string;
  hint: string;
  /** Actions shown as key prompts next to the hint. */
  keys: ActionId[];
}
const EMPTY: MissionHud = { title: '', step: 0, steps: 0, text: '', hint: '', keys: [] };
export const mission = createStore<MissionHud>({ ...EMPTY });
export const resetMissionHud = () => mission.set({ ...EMPTY });

/** Fast-changing values, written by the simulation and read by the HUD in its own animation frame. */
export const tel = createTelemetry();
export const live = {
  score: 0,
  time: 0,
  /** Current target in world space and projected to the screen (0..1). */
  target: null as { x: number; y: number; z: number; label: string } | null,
  tx: 0, ty: 0, tOn: false, tDist: 0, tBearing: 0,
  /** ILS deviation in dots, valid on approach. */
  loc: 0, gs: 0, ils: false, papi: -1, rwy: '',
  warn: '' as string,
  fps: 0, frame: 0, draws: 0, tris: 0, scale: 1, meshes: 0,
  /** Taxi path in local metres, for the airport map. */
  path: null as Float32Array | null,
  // --- navigation
  lat: 0, lon: 0, level: 0,
  route: null as Route | null,
  leg: 1,
  /** Kilometres left, seconds left at the present speed, share of the route flown. */
  left: 0, eta: 0, wait: 0, done: 0,
  next: '', nextKm: 0, course: 0,
  /** Real seconds pass this many times faster. */
  warp: 1, warpMax: 1,
  phase: '' as string,
  /** Kilometres to the start of the descent, negative once it has begun. */
  toDescent: 0,
  /** The flight can jump to the start of the descent. */
  skip: false,
  from: '', to: '', arrival: '', cruise: 0,
  /** Fuel left on arrival at the present rate, kg. */
  fuelAt: 0,
  /** Time of day in the game, hours. */
  clock: 12,
  // --- radio
  freq: 0, station: '',
  /** The controller is waiting for the pilot to speak. */
  call: '',
  talking: false,
  /** Place just reached, with the time it appeared, and the marks over the city: name, screen position, distance. */
  spot: null as Spot | null, spotAt: 0,
  marks: [] as { s: Spot; x: number; y: number; d: number }[],
  /** Black veil over the picture, 1 = full, and name of the cockpit control under the mouse. */
  fade: 0,
  hover: '' as string,
};
/** What was said on the radio, newest last. */
export interface RadioLine {
  id: number;
  who: string;
  text: string;
  mine: boolean;
}
export const radio = createStore<{ lines: RadioLine[]; options: { id: string; label: string }[] }>({ lines: [], options: [] });

let toastId = 1;
export function toast(text: string, kind: Toast['kind'] = 'info', ms = 4200) {
  const id = toastId++;
  ui.set((s) => ({ toasts: [...s.toasts.filter((t) => t.text !== text).slice(-3), { id, text, kind }] }));
  setTimeout(() => ui.set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })), ms);
}
