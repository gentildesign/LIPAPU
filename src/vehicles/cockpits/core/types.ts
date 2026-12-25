import type { Telemetry } from '@/core/types';
import type { V3 } from '@/engine/Geo';
import type { ActionId } from '@/input/bindings';
import type { AircraftSystems } from '@/sim/systems/Systems';
import type { Knob } from '../../models/deck';

/**
 * COCKPIT_CONTROLS: everything a cockpit may ask of the simulation. The flight session provides it; the test bench
 * provides a stand-in. Reading goes the other way through the telemetry (FLIGHT_DATA) and the systems.
 */
export interface CockpitBus {
  readonly sys: AircraftSystems;
  /** An action of the game, exactly as its key would (gear, autopilot, radio, map, lights...). */
  press(a: ActionId): void;
  /** Autopilot targets, one step at a time, as the knobs of the original panels. */
  knob(k: Knob, d: number): void;
  /** Thrust lever position 0..1 (all engines together: the flight model has one thrust setting). */
  throttle(v: number): void;
  /** Afterburner on (thrust lever at full) or off, for the aircraft that have one. */
  reheat(on: boolean): void;
  /** Flap step 0..flapSteps. */
  flaps(i: number): void;
  gear(down: boolean): void;
  speedBrake(out: boolean): void;
  parkingBrake(on: boolean): void;
  /** Pitch trim, small steps nose up (+) or down (-). */
  trim(d: number): void;
  ap: {
    /** Engages or disengages; engaging can start in a lateral mode chosen beforehand (flight director). */
    toggle(lat?: 'HDG' | 'NAV'): void;
    /** Moves a target (heading rad, altitude m, vertical speed m/s, speed m/s) without engaging anything. */
    bug(k: 'hdg' | 'alt' | 'vs' | 'spd', v: number): void;
    disconnect(): void;
    autothrust(): void;
    lateral(m: 'HDG' | 'NAV'): void;
    vertical(m: 'ALT' | 'VS' | 'FLCH'): void;
    approach(): void;
    /** Planned speed and altitude (and the route); or only the speed, or only the altitude. */
    managed(k?: 'spd' | 'alt'): void;
  };
  /** Flight plan: fly direct to a later fix of the route (index in the route); false when it cannot. */
  route: { direct(i: number): boolean };
  /** COM radio: the frequency the controllers are heard on; tuning one of their frequencies switches to them. */
  com: { tuned(): number; tune(mhz: number): boolean };
  /** Feedback sounds and short messages. */
  sound(name: 'switch' | 'tick' | 'click' | 'warn' | 'chime'): void;
  say(text: string, bad?: boolean): void;
}

export type CtlKind = 'toggle' | 'rocker' | 'push' | 'latch' | 'rotary' | 'knob' | 'encoder' | 'lever' | 'guard' | 'key' | 'pull' | 'cb' | 'wheel' | 'pad';

/** One interactive control. Every control does something: sets a system, moves a lever of the simulation, or changes a display. */
export interface Ctl {
  /** Unique id in the cockpit, e.g. 'ovh.elec.bat1'. */
  id: string;
  label: string;
  kind: CtlKind;
  /** Pick point (aircraft axes) and pick radius, metres. */
  p: V3;
  r: number;
  /** Positions of a switch or selector (2 for a simple switch); 0 for a continuous control 0..1. */
  stops: number;
  get(): number;
  set(v: number): void;
  /** Rotary encoders and keypads: steps instead of positions. */
  step?(d: number): void;
  /** Position the control returns to when released (spring-loaded). */
  spring?: number;
  /** State for the label under the mouse. */
  text?(v: number): string;
  /** Lever handle position for a value: dragging follows its path on the screen. */
  handle?(v: number): V3;
  /** Keypads: which key is under a point of the panel (local x, y metres), and its action. */
  key?(x: number, y: number): { label: string; press(): void } | null;
  local?(p: V3): [number, number];
  /** Spring-loaded positions: held only while the mouse button is down, then back to `spring`. */
  momentary?: number[];
  /** Outer ring of a dual knob: not picked within this radius (m) of its centre, where the inner knob is. */
  hole?: number;
  /** Push-and-turn knobs: a click pushes (1) or pulls (-1) instead of turning. */
  press?(d: number): void;
  /** Keypads: normal of their plane. */
  n?: V3;
}

export interface View {
  id: string;
  label: string;
  eye: V3;
  yaw: number;
  pitch: number;
  fov: number;
}

/** What the vehicle model and the session see of an interactive cockpit. */
export interface CockpitApi {
  readonly views: View[];
  view: number;
  /** Windshield wipers running: 0 off, 1 slow, 2 fast. */
  readonly wipers?: number;
  readonly controls: Ctl[];
  connect(bus: CockpitBus): void;
  update(dt: number, t: Telemetry, ctl: { pitch: number; roll: number; yaw: number }): void;
  setVisible(on: boolean): void;
  /** Mouse: grab a control (true when one is under the pointer), drag it, release it, turn it with the wheel. */
  down(x: number, y: number, button: number): boolean;
  move(dx: number, dy: number, x: number, y: number): void;
  up(x: number, y: number, click: boolean): void;
  wheel(x: number, y: number, d: number): boolean;
  hover(x: number, y: number): string;
  nextView(d?: number): View;
  dispose(): void;
}
