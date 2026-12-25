import type { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { clamp, damp, dampAngle, lerp, noise2, smoothstep, wrapPi } from '@/core/math';
import { CAMERA_MODES, type CameraMode } from '@/core/types';
import type { Pose } from '@/physics/Physics';
import { rot } from '@/sim/AircraftSim';
import { settings } from '@/settings/SettingsManager';
import type { InputManager } from '@/input/InputManager';

export interface CameraTarget {
  jet: boolean;
  pose: Pose;
  heading: number;
  pitch: number;
  roll: number;
  speed: number;
  vx: number;
  vy: number;
  vz: number;
  size: number;
  /** Height of the vehicle centre above its wheels and overall height. */
  height: number;
  eye: readonly [number, number, number];
  eyePitch: number;
  /** Cockpit view chosen in the aircraft: extra yaw and field of view factor. */
  eyeYaw?: number;
  eyeFov?: number;
  /** Cabin: eye height, first and last row; null when the aircraft has no cabin to visit. */
  cabin: { x: number; y: number; z0: number; z1: number } | null;
  /** Wing and landing gear cameras: position and point looked at, local. */
  wing: { p: readonly [number, number, number]; to: readonly [number, number, number] };
  gear: { p: readonly [number, number, number]; to: readonly [number, number, number] };
  onGround: boolean;
}

/** Cockpit, cabin, chase, wing, gear, cinematic and free views, with mouse and stick orbit, collision with the ground and buildings, and shake. */
export class CameraRig {
  mode: CameraMode = 'chase';
  private yaw = 0;
  private pit = 0;
  private zoom = 1;
  private idle = 0;
  private h = 0;
  private p = 0;
  private dist = 0;
  private bank = 0;
  private readonly pos = new Vector3();
  private readonly look = new Vector3();
  private fovK = 1;
  private shakeT = 0;
  private trauma = 0;
  private snap = true;
  private cineT = 0;
  private cine = new Vector3();
  private readonly tmp = new Vector3();
  private readonly q = new Quaternion();
  private readonly pq = new Quaternion();
  /** Continuous vibration, 0..1 (engine, rough ground, buffet). */
  rumble = 0;
  /** Camera velocity for audio Doppler and rain streaks. */
  readonly vel = new Vector3();
  private last = new Vector3();
  onMode: ((m: CameraMode) => void) | null = null;
  /** Views this aircraft offers. */
  modes: CameraMode[] = CAMERA_MODES;
  /** Place in the cabin, 0 = front row. */
  private aisle = 0.35;
  private free = new Vector3();

  constructor(private cam: FreeCamera, private ground: (x: number, z: number) => number) {}

  setMode(m: CameraMode) {
    if (m === this.mode || !this.modes.includes(m)) return;
    this.mode = m;
    this.yaw = this.pit = 0;
    this.zoom = 1;
    this.snap = true;
    this.cineT = 0;
    this.onMode?.(m);
  }
  /** Back to the straight-ahead look of the present seat. */
  look0() {
    this.yaw = this.pit = 0;
    this.zoom = 1;
  }
  next(dir = 1) {
    const M = this.modes;
    this.setMode(M[(M.indexOf(this.mode) + dir + M.length) % M.length]);
  }
  /** Jump to the target without easing (after a respawn). */
  cut() {
    this.snap = true;
    this.cineT = 0;
  }
  /** The map moved under the aircraft: keep every stored point in place relative to it. */
  shift(dx: number, dy: number, dz: number) {
    for (const p of [this.pos, this.look, this.cine, this.last]) p.addInPlaceFromFloats(dx, dy, dz);
  }
  shake(amount: number) {
    this.trauma = Math.min(1, this.trauma + amount);
  }

  update(dt: number, t: CameraTarget, input: InputManager) {
    const s = settings.get(), k = s.cameraSensitivity, m = input.consumeMouse();
    const sx = input.axis('camX'), sy = input.axis('camY') * (s.invertCameraY ? -1 : 1), my = m.dy * (s.invertCameraY ? -1 : 1);
    const cock = this.mode === 'cockpit', cabin = this.mode === 'cabin', fixed = this.mode === 'wing' || this.mode === 'gear', inside = cock || cabin || fixed;
    this.yaw += m.dx * 0.0042 * k + sx * dt * 2.3 * k;
    this.pit = clamp(this.pit + my * 0.0036 * k + sy * dt * 1.7 * k, inside ? -1.1 : -0.55, inside ? 0.95 : 1.2);
    if (cock) this.yaw = clamp(this.yaw, -2.5, 2.5);
    if (fixed) this.yaw = clamp(this.yaw, -1.5, 1.5);
    if (cabin) this.aisle = clamp(this.aisle + m.wheel * 0.035, 0, 1);
    else this.zoom = clamp(this.zoom * (1 + m.wheel * 0.09), 0.4, 4);
    const touching = input.isDragging || Math.abs(sx) + Math.abs(sy) > 0.02 || m.dx !== 0;
    this.idle = touching ? 0 : this.idle + dt;
    // The view swings back behind the aircraft a moment after the player lets go
    if (this.mode !== 'free' && !cabin && this.idle > (inside ? 2.2 : 2.6) && t.speed > 2) { this.yaw = dampAngle(this.yaw, 0, 2.6, dt); this.pit = damp(this.pit, 0, 2.6, dt); }
    const back = input.down('lookBack') ? Math.PI : 0, P = t.pose, cam = this.cam, jet = t.jet;
    this.pq.set(P.qx, P.qy, P.qz, P.qw);
    const fast = smoothstep(60, 320, t.speed);
    let fov = s.fov * (Math.PI / 180);

    if (inside) {
      let e: readonly [number, number, number] = t.eye, yaw = this.yaw + back, pit = this.pit;
      if (cock) { pit += t.eyePitch; yaw += t.eyeYaw ?? 0; }
      else if (cabin && t.cabin) { const c = t.cabin; e = [c.x, c.y, lerp(c.z0, c.z1, this.aisle)]; }
      else { const w = this.mode === 'wing' ? t.wing : t.gear, dx = w.to[0] - w.p[0], dy = w.to[1] - w.p[1], dz = w.to[2] - w.p[2]; e = w.p; yaw += Math.atan2(dx, dz); pit -= Math.atan2(dy, Math.hypot(dx, dz)); }
      rot(this.pq, e[0], e[1], e[2], this.pos);
      this.pos.addInPlaceFromFloats(P.x, P.y, P.z);
      Quaternion.RotationYawPitchRollToRef(yaw, pit, 0, this.q);
      this.pq.multiplyToRef(this.q, cam.rotationQuaternion!);
      // The wheel zooms in the cockpit to read the instruments
      fov *= cock ? 1.08 * (t.eyeFov ?? 1) * clamp(this.zoom, 0.42, 1.3) : cabin ? 1.16 : 1;
    } else if (this.mode === 'free') {
      // Free camera: circles the aircraft at any distance, up or down, and keeps its own direction
      const d = (t.size * 1.7 + 5) * this.zoom, h = this.yaw + back, p = clamp(0.22 + this.pit, -1.2, 1.45), c = Math.cos(p);
      this.free.set(P.x - Math.sin(h) * c * d, P.y + t.height * 0.4 + Math.sin(p) * d, P.z - Math.cos(h) * c * d);
      this.free.y = Math.max(this.free.y, Math.max(this.ground(this.free.x, this.free.z), 0) + 0.9);
      this.pos.copyFrom(this.free);
      this.look.set(P.x, P.y + t.height * 0.3, P.z);
      this.aim(cam, 0);
    } else {
      const tx = P.x, tz = P.z, moving = Math.hypot(t.vx, t.vz) > 6;
      let ty = P.y + t.height * 0.35;
      if (this.mode === 'cinematic') {
        this.cineT -= dt;
        const d = Math.hypot(this.cine.x - P.x, this.cine.y - P.y, this.cine.z - P.z);
        if (this.cineT <= 0 || d > Math.max(420, t.size * 14 + t.speed * 5)) {
          this.cineT = 9;
          const lead = clamp(t.speed * 3.2, t.size * 0.9, 620), side = (Math.random() < 0.5 ? -1 : 1) * (t.size * (0.7 + Math.random() * 0.9) + 3), up = !t.onGround ? (Math.random() - 0.35) * t.size * 1.6 : 1 + Math.random() * 3;
          const hh = moving ? Math.atan2(t.vx, t.vz) : t.heading;
          this.cine.set(P.x + Math.sin(hh) * lead + Math.cos(hh) * side, P.y + up + (t.onGround ? 0 : t.vy * 3), P.z + Math.cos(hh) * lead - Math.sin(hh) * side);
          this.cine.y = Math.max(this.cine.y, this.ground(this.cine.x, this.cine.z) + 1.7);
        }
        this.pos.copyFrom(this.cine);
        const dd = Math.max(4, Math.hypot(tx - this.pos.x, ty - this.pos.y, tz - this.pos.z));
        fov = clamp(2 * Math.atan((t.size * 1.15) / dd), 0.09, 1.15);
        this.look.set(tx, ty, tz);
        this.aim(cam, 0);
      } else {
        const vh = moving ? Math.atan2(t.vx, t.vz) : t.heading;
        const want = t.heading + wrapPi(vh - t.heading) * 0.5 + this.yaw + back, wp = 0.13 - (t.onGround ? 0 : t.pitch * 0.72) + this.pit, bank = t.onGround ? 0 : t.roll * (jet ? 0.34 : 0.14), dist = (t.size * (jet ? 1.35 : 1.5) + (jet ? 3 : 4)) * this.zoom;
        if (this.snap) { this.h = want; this.p = wp; this.dist = dist; this.bank = bank; }
        this.h = dampAngle(this.h, want, touching ? 14 : jet ? 5.5 : 3.8, dt);
        this.p = damp(this.p, wp, touching ? 14 : 3.4, dt);
        this.dist = damp(this.dist, dist * (jet ? 1 + fast * 0.28 : 1), 6, dt);
        this.bank = damp(this.bank, bank, 3, dt);
        const cp = Math.cos(this.p);
        ty += t.height * 0.55;
        this.pos.set(tx - Math.sin(this.h) * cp * this.dist, ty + Math.sin(this.p) * this.dist, tz - Math.cos(this.h) * cp * this.dist);
        const gy = Math.max(this.ground(this.pos.x, this.pos.z), 0) + 0.9;
        if (this.pos.y < gy) this.pos.y = gy;
        this.look.set(tx + Math.sin(this.h) * t.size * 0.35, ty, tz + Math.cos(this.h) * t.size * 0.35);
        this.aim(cam, this.bank);
        if (s.motionEffects) fov *= 1 + fast * (jet ? 0.2 : 0.07);
      }
    }    // Shake: a short decaying trauma plus steady vibration
    const sh = s.cameraShake;
    if (sh > 0) {
      this.shakeT += dt;
      this.trauma = Math.max(0, this.trauma - dt * 1.5);
      const a = (this.trauma * this.trauma * 0.055 + this.rumble * 0.0042) * sh * (inside ? 1 : 0.7), f = this.shakeT * 17;
      if (a > 1e-5) { Quaternion.RotationYawPitchRollToRef((noise2(f, 1, 3) - 0.5) * a * 2, (noise2(f, 7, 3) - 0.5) * a * 2, (noise2(f, 13, 3) - 0.5) * a * 1.6, this.q); cam.rotationQuaternion!.multiplyInPlace(this.q); }
    }
    this.fovK = this.snap || this.mode === 'cinematic' ? fov : damp(this.fovK, fov, 4, dt);
    cam.fov = this.fovK;
    cam.position.copyFrom(this.pos);
    if (this.snap || dt <= 0) this.vel.set(0, 0, 0);
    else { this.pos.subtractToRef(this.last, this.tmp); this.tmp.scaleInPlace(1 / dt); if (this.tmp.length() < 900) Vector3.LerpToRef(this.vel, this.tmp, 0.35, this.vel); }
    this.last.copyFrom(this.pos);
    this.snap = false;
  }

  private aim(cam: FreeCamera, bank: number) {
    const dx = this.look.x - this.pos.x, dy = this.look.y - this.pos.y, dz = this.look.z - this.pos.z;
    Quaternion.RotationYawPitchRollToRef(Math.atan2(dx, dz), -Math.atan2(dy, Math.hypot(dx, dz)), -bank, cam.rotationQuaternion!);
  }
}
