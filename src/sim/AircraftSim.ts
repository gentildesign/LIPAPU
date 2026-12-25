import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { T } from '@/core/i18n';
import { approach, clamp, clamp01, damp, lerp, noise2, smoothstep, wrapPi } from '@/core/math';
import type { AssistLevel, Telemetry } from '@/core/types';
import { atmo } from '@/weather/atmosphere';
import type { AircraftSpec } from '@/vehicles/catalog';
import { copyPose, headingQuat, mixPose, newPose, RAPIER, readPose, type Physics } from '@/physics/Physics';

export interface AircraftControls {
  pitch: number; roll: number; yaw: number;
  /** -1..1 lever movement. */
  throttleRate: number;
  brake: number;
}
export type CrashReason = 'terrain' | 'water' | 'building' | 'gear' | 'hard';
export interface AircraftEvents {
  touchdown: { vs: number; speed: number };
  liftoff: { speed: number };
  crash: { reason: CrashReason };
}
/** What the autopilot asks for: bank angle and flight-path angle, in radians. */
export interface FlightCommand {
  bank: number;
  gamma: number;
  /** Nose straightened along this heading just before touchdown, or null. */
  align: number | null;
}

const G = 9.81, RHO0 = 1.225;
/** Air density and speed of sound at an altitude above sea level. */
export const density = (h: number) => RHO0 * Math.exp(-Math.max(h, 0) / 9200);
export const soundSpeed = (h: number) => 340.3 - 0.0041 * clamp(h, 0, 11000);

/**
 * Six-degree-of-freedom flight model on a Rapier body. Lift, drag, side force and thrust act on the airframe; the
 * control laws turn stick inputs into angular accelerations that fade with dynamic pressure, so the aircraft becomes
 * sluggish when slow and stalls when the angle of attack is exceeded. Landing gear legs are spring-damper struts.
 * Nothing caps the speed: drag, engine power and altitude do.
 */
export class AircraftSim {
  readonly body: RAPIER.RigidBody;
  readonly collider: RAPIER.Collider;
  readonly pose = newPose();
  private prev = newPose();
  private cur = newPose();
  readonly c: AircraftControls = { pitch: 0, roll: 0, yaw: 0, throttleRate: 0, brake: 0 };
  assist: AssistLevel = 'realistic';
  /** Player setting: multiplies every control rate. */
  sensitivity = 1;
  /** Height above sea level of y = 0 in the current world. */
  level = 0;
  /** Autopilot demand; hand flying when null. */
  cmd: FlightCommand | null = null;

  throttle = 0;
  /** 0 idle .. 1 full reheat. */
  reheat = 0;
  reheatOn = false;
  n1: number[];
  running: boolean[];
  starting: number[];
  gearDown = true;
  gear = 1;
  flapIndex = 0;
  flaps = 0;
  spoilersOut = false;
  spoilers = 0;
  parkingBrake = true;
  reverse = 0;
  /** Fuel on board and consumption, kg and kg/s. */
  fuel: number;
  flow = 0;
  endless = false;

  speed = 0; ias = 0; tas = 0; mach = 0; alpha = 0; beta = 0; g = 1; vs = 0; agl = 0;
  heading = 0; pitchAng = 0; rollAng = 0;
  stalled = false;
  onGround = true;
  crashed = false;
  overspeed = false;
  readonly angVel = new Vector3();
  readonly vel = new Vector3();
  /** Strut compression 0..1: nose, left, right. */
  readonly strut = [0, 0, 0];
  steer = 0;
  onEvent: (<K extends keyof AircraftEvents>(k: K, e: AircraftEvents[K]) => void) | null = null;

  private readonly q = new Quaternion();
  private readonly F = new Vector3();
  private readonly U = new Vector3();
  private readonly R = new Vector3();
  private readonly inertia = new Vector3();
  private readonly wheels: [number, number, number][];
  private readonly probes: [number, number, number][];
  private t = 0;
  private gammaHold = 0;
  private airTime = 0;
  private noStick = 0;
  private lastSpeed = 0;
  private bodyMass = 0;
  private readonly fighter: boolean;
  private readonly light: boolean;

  constructor(private ph: Physics, readonly s: AircraftSpec, private ground: (x: number, z: number) => number, x: number, y: number | null, z: number, heading: number, speed = 0, fuel = Math.max(0, s.mass - s.zfw)) {
    const L = s.length, b = s.span;
    this.fighter = s.cls === 'fighter';
    this.light = s.cls === 'light';
    this.fuel = Math.min(fuel, s.tank);
    const gy = ground(x, z) + s.gearHeight - 0.02;
    const d = RAPIER.RigidBodyDesc.dynamic().setTranslation(x, y ?? gy, z).setRotation(headingQuat(heading)).setCanSleep(false).setCcdEnabled(true);
    if (speed) d.setLinvel(Math.sin(heading) * speed, 0, Math.cos(heading) * speed);
    this.body = ph.world.createRigidBody(d);
    this.weigh();
    const r = this.fighter ? 0.75 : L * 0.05;
    this.collider = ph.world.createCollider(RAPIER.ColliderDesc.capsule(L * 0.42, r).setRotation({ x: Math.SQRT1_2, y: 0, z: 0, w: Math.SQRT1_2 }).setDensity(0).setFriction(0.35).setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS).setContactForceEventThreshold(s.zfw * 4), this.body);
    ph.tag(this.collider, 'object');
    const h = -s.gearHeight;
    this.wheels = [[0, h, s.nose], [-s.mainX, h, s.mainZ], [s.mainX, h, s.mainZ]];
    this.probes = [[0, -r, L * 0.46], [0, -r * 0.2, -L * 0.48], [-b * 0.48, 0, -L * 0.08], [b * 0.48, 0, -L * 0.08], [0, r * 1.3 + L * 0.05, -L * 0.42]];
    this.n1 = Array(s.engines).fill(0);
    this.running = Array(s.engines).fill(false);
    this.starting = Array(s.engines).fill(0);
    if (y !== null) { this.onGround = false; this.parkingBrake = false; this.airTime = 10; if (!s.fixedGear) { this.gearDown = false; this.gear = 0; } this.enginesOn(); this.throttle = 0.6; this.n1.fill(0.75); }
    readPose(this.body, this.cur);
    copyPose(this.cur, this.prev);
    copyPose(this.cur, this.pose);
    this.readState();
  }

  get mass() {
    return this.s.zfw + this.fuel;
  }
  /** Reference speeds follow the weight of the day. */
  get weightK() {
    return Math.sqrt(this.mass / this.s.mass);
  }
  get vRotate() {
    return this.s.vRotate * this.weightK;
  }
  get vApproach() {
    return this.s.vApproach * this.weightK;
  }
  get altitude() {
    return this.body.translation().y + this.level - this.s.gearHeight;
  }
  private weigh() {
    const s = this.s, m = this.mass;
    if (Math.abs(m - this.bodyMass) < m * 0.002) return;
    this.bodyMass = m;
    // Slender-body estimates
    this.inertia.set((m * s.length ** 2) / 15, (m * (s.length ** 2 + s.span ** 2)) / 15, (m * s.span ** 2) / 22);
    this.body.setAdditionalMassProperties(m, { x: 0, y: 0, z: 0 }, { x: this.inertia.x, y: this.inertia.y, z: this.inertia.z }, { x: 0, y: 0, z: 0, w: 1 }, true);
  }

  /** Pitch trim: shifts the flight path held while the stick is free, small steps in radians (cockpit trim wheels). */
  trim(d: number) {
    this.gammaHold = clamp(this.gammaHold + d, -0.3, 0.3);
  }
  enginesOn() {
    this.running.fill(true);
    this.starting.fill(0);
    this.n1.fill(0.22);
  }
  toggleEngines() {
    if (this.running.every(Boolean)) { this.running.fill(false); this.starting.fill(0); }
    else if (this.fuel > 0) this.running.forEach((r, i) => { if (!r && !this.starting[i]) this.starting[i] = 0.001 + i * -1.2; });
  }
  /** Thrust asked from the engines: the lever, helped by the beginner protection when the aircraft gets too slow. */
  private get power() {
    if (this.assist !== 'beginner' || this.fighter || this.onGround || this.cmd) return this.throttle;
    const low = this.agl > 45 ? clamp01((this.vApproach * (1.02 + (1 - this.flaps) * 0.16) - this.ias) / 6) * 0.9 : 0;
    return Math.max(low, this.throttle);
  }
  get anyRunning() {
    return this.running.some(Boolean);
  }
  get thrustLevel() {
    return this.n1.reduce((a, b) => a + b, 0) / this.n1.length;
  }

  /** Full state change used for respawns and mission starts. */
  place(x: number, y: number | null, z: number, heading: number, speed: number, pitch = 0) {
    const yy = y ?? this.ground(x, z) + this.s.gearHeight;
    const q = Quaternion.RotationYawPitchRoll(heading, -pitch, 0);
    this.body.setTranslation({ x, y: yy, z }, true);
    this.body.setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }, true);
    this.body.setLinvel({ x: Math.sin(heading) * Math.cos(pitch) * speed, y: Math.sin(pitch) * speed, z: Math.cos(heading) * Math.cos(pitch) * speed }, true);
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.crashed = false;
    this.stalled = false;
    this.onGround = y === null;
    this.airTime = y === null ? 0 : 10;
    this.gammaHold = pitch;
    this.settle();
    this.lastSpeed = this.speed;
  }
  /** Moves the aircraft without touching its motion: change of map frame, or time running faster in cruise. */
  shift(dx: number, dy: number, dz: number, ground = this.ground) {
    const p = this.body.translation();
    this.ground = ground;
    this.body.setTranslation({ x: p.x + dx, y: p.y + dy, z: p.z + dz }, true);
    for (const o of [this.prev, this.cur, this.pose]) { o.x += dx; o.y += dy; o.z += dz; }
    this.readState();
  }
  /** Turns the whole aircraft and its velocity around the vertical (navigation while time runs faster). */
  slew(da: number) {
    const q = Quaternion.RotationAxis(Vector3.UpReadOnly, da), r = this.body.rotation(), o = q.multiply(new Quaternion(r.x, r.y, r.z, r.w)), v = this.body.linvel(), c = Math.cos(da), s = Math.sin(da);
    this.body.setRotation({ x: o.x, y: o.y, z: o.z, w: o.w }, true);
    this.body.setLinvel({ x: v.x * c + v.z * s, y: v.y, z: -v.x * s + v.z * c }, true);
    this.settle();
  }
  private settle() {
    readPose(this.body, this.cur);
    copyPose(this.cur, this.prev);
    copyPose(this.cur, this.pose);
    this.readState();
  }

  private readState() {
    const r = this.body.rotation(), v = this.body.linvel(), w = this.body.angvel(), p = this.body.translation();
    this.q.set(r.x, r.y, r.z, r.w);
    rot(this.q, 0, 0, 1, this.F);
    rot(this.q, 0, 1, 0, this.U);
    rot(this.q, 1, 0, 0, this.R);
    this.vel.set(v.x, v.y, v.z);
    this.angVel.set(w.x * this.R.x + w.y * this.R.y + w.z * this.R.z, w.x * this.U.x + w.y * this.U.y + w.z * this.U.z, w.x * this.F.x + w.y * this.F.y + w.z * this.F.z);
    this.heading = Math.atan2(this.F.x, this.F.z);
    this.pitchAng = Math.asin(clamp(this.F.y, -1, 1));
    // Positive roll = right wing down
    this.rollAng = Math.atan2(-this.R.y, this.U.y);
    this.vs = v.y;
    this.speed = Math.hypot(v.x, v.y, v.z);
    this.agl = p.y - this.ground(p.x, p.z) - this.s.gearHeight;
  }

  /** Burns fuel; `k` covers time running faster than the physics. */
  burn(dt: number) {
    if (this.endless) return;
    this.fuel = Math.max(0, this.fuel - this.flow * dt);
    if (this.fuel <= 0 && this.anyRunning) this.running.fill(false);
    this.weigh();
  }

  step(dt: number) {
    const { s, body, c, F, U, R } = this;
    this.t += dt;
    copyPose(this.cur, this.prev);
    this.readState();
    // The airframe never loses this much speed in one step without hitting something
    if (this.lastSpeed - this.speed > 9 && !this.crashed) this.crash('terrain');
    this.lastSpeed = this.speed;
    body.resetForces(false);
    body.resetTorques(false);
    const p = body.translation(), m = this.mass;

    // --- engines and systems
    if (Math.abs(c.throttleRate) > 0.02 && !this.crashed) this.throttle = clamp01(this.throttle + c.throttleRate * dt * 0.95);
    for (let i = 0; i < s.engines; i++) {
      if (this.starting[i]) {
        this.starting[i] += dt;
        if (this.starting[i] > 0) this.n1[i] = damp(this.n1[i], 0.23, 0.55, dt);
        if (this.starting[i] > (s.power === 'piston' ? 1.6 : 5.2)) { this.starting[i] = 0; this.running[i] = true; }
      } else {
        const want = this.running[i] && !this.crashed ? 0.22 + 0.78 * (this.reverse > 0.5 ? 0.75 : this.power) : 0;
        // Turbines are lazy near idle and quick once they turn fast
        const rate = (0.772 / s.spool) * (this.assist === 'advanced' ? 1 : 1.5) * (want > this.n1[i] ? 0.45 + this.n1[i] : 1.05);
        this.n1[i] = approach(this.n1[i], want, rate * dt * (this.running[i] ? 1 : 0.35));
      }
    }
    if (s.afterburner && this.throttle < 0.9) this.reheatOn = false;
    this.reheat = approach(this.reheat, this.reheatOn && this.anyRunning && this.throttle > 0.9 ? 1 : 0, dt * 1.6);
    if (s.fixedGear) { this.gearDown = true; this.gear = 1; }
    this.gear = approach(this.gear, this.gearDown ? 1 : 0, dt / (this.fighter ? 2.6 : this.light ? 3.2 : 5));
    this.flaps = approach(this.flaps, this.flapIndex / s.flapSteps, dt * (this.light ? 0.3 : 0.18));
    this.spoilers = approach(this.spoilers, this.spoilersOut ? 1 : 0, dt * 1.8);

    // --- air data
    const h = p.y + this.level, rho = density(h), windK = this.assist === 'beginner' ? 0.35 : this.assist === 'advanced' ? 1 : 0.8;
    const w = atmo.wind, turb = atmo.turbulence * (this.assist === 'beginner' ? 0.6 : 1) * (this.onGround ? 0.25 : smoothstep(5, 150, this.agl) * smoothstep(9000, 4000, h));
    const n = (a: number, f: number) => (noise2(this.t * f, a * 7.3, 5) - 0.5) * 2 * turb;
    const wk = smoothstep(0, 60, this.agl + 6) * windK * (1 + smoothstep(600, 9000, h) * 1.2);
    const ax = this.vel.x - w.x * wk - n(1, 0.9) * 5, ay = this.vel.y - n(2, 1.1) * 5.5, az = this.vel.z - w.z * wk - n(3, 0.8) * 5;
    const V = Math.max(Math.hypot(ax, ay, az), 0.1);
    const vz = ax * F.x + ay * F.y + az * F.z, vy = ax * U.x + ay * U.y + az * U.z, vx = ax * R.x + ay * R.y + az * R.z;
    const q = 0.5 * rho * V * V;
    this.tas = vz > 0 ? V : 0;
    this.ias = this.tas * Math.sqrt(rho / RHO0);
    this.mach = V / soundSpeed(h);
    this.alpha = V > 8 ? Math.atan2(-vy, Math.max(vz, 0.5)) : 0;
    this.beta = V > 8 ? Math.atan2(vx, Math.max(Math.abs(vz), 0.5)) : 0;
    this.overspeed = this.ias > s.vMax * 1.02 || this.mach > s.mmo + 0.015;

    // --- lift and drag
    const stall = (s.stallDeg - this.flaps * 1.2) * (Math.PI / 180), a = this.alpha;
    const clMax = s.clMax + s.flapLift * this.flaps, lin = s.cl0 + s.flapLift * 0.82 * this.flaps + s.clAlpha * a;
    const past = smoothstep(stall, stall + 0.12, Math.abs(a));
    this.stalled = Math.abs(a) > stall + 0.01 && !this.onGround && V > 15;
    let CL = clamp(lin, -clMax * 0.75, clMax);
    CL = lerp(CL, Math.sin(2 * a) * 0.85, past) * (1 - this.spoilers * (this.fighter ? 0.08 : 0.42));
    const ge = clamp((this.agl + 1) / (s.span * 0.8), 0.25, 1);
    // Compressibility: drag climbs steeply past the Mach limit, so airliners settle there by themselves
    const wave = this.fighter ? smoothstep(0.92, 1.08, this.mach) * 0.022 * (1 - 0.45 * smoothstep(1.06, 1.3, this.mach)) : smoothstep(s.mmo - 0.02, s.mmo + 0.13, this.mach) * 0.11;
    const CD = s.cd0 + wave + s.k * CL * CL * ge + (s.fixedGear ? 0 : this.gear * (this.fighter ? 0.02 : 0.017)) + this.flaps * this.flaps * 0.055 + this.spoilers * (this.fighter ? 0.09 : 0.055) + past * 0.5 * Math.abs(Math.sin(a)) + Math.abs(Math.sin(this.beta)) * 0.12;
    const L = q * s.area * CL, D = q * s.area * CD, Y = -q * s.area * 0.85 * Math.sin(this.beta);
    const ix = ax / V, iy = ay / V, iz = az / V, ud = U.x * ix + U.y * iy + U.z * iz;
    let lx = U.x - ix * ud, ly = U.y - iy * ud, lz = U.z - iz * ud;
    const ll = Math.hypot(lx, ly, lz) || 1;
    lx /= ll; ly /= ll; lz /= ll;

    // --- thrust
    const n1 = this.thrustLevel, sigma = rho / RHO0, M = this.mach;
    let thrust = 0, k01 = 0;
    if (s.power === 'jet') {
      k01 = Math.pow(clamp01((n1 - 0.16) / 0.84), 1.7);
      thrust = (s.thrust + (s.afterburner ? (s.afterburner - s.thrust) * this.reheat : 0)) * k01 * Math.pow(sigma, 0.72) * (this.fighter ? 1 - 0.2 * Math.min(M, 0.8) + this.reheat * 0.7 * Math.max(0, Math.min(M, 1.6) - 0.6) : Math.max(0.35, 1 - 0.45 * M + 0.1 * M * M));
    } else {
      // Propellers turn shaft power into thrust: strong when slow, fading with speed
      k01 = Math.pow(clamp01((n1 - 0.2) / 0.8), 1.25);
      const flat = s.flat ? Math.pow(Math.min(1, density(h) / density(s.flat)), 1.05) : sigma;
      thrust = Math.min(s.thrust * Math.pow(k01, 0.75) * Math.sqrt(sigma), (0.84 * s.shaft * k01 * flat) / Math.max(V, 12)) - (this.anyRunning ? (1 - k01) * q * s.area * 0.004 : q * s.area * 0.006);
    }
    this.flow = this.anyRunning ? (s.power === 'jet' ? Math.max(thrust, 0) * 1.6e-5 * (1 + this.reheat * 1.6) + s.thrust * 6e-7 : s.shaft * (0.09 + 0.91 * k01) * (0.3 / 3.6e6)) : 0;
    this.reverse = !this.light && !this.fighter && this.onGround && this.spoilersOut && this.throttle < 0.05 && this.speed > 25 ? 1 : approach(this.reverse, 0, dt * 2);
    const Tn = (this.reverse > 0.5 ? -0.42 : 1) * thrust;
    const fx = lx * L - ix * D + R.x * Y + F.x * Tn, fy = ly * L - iy * D + R.y * Y + F.y * Tn, fz = lz * L - iz * D + R.z * Y + F.z * Tn;
    body.addForce({ x: fx, y: fy, z: fz }, true);
    // Load factor felt by the pilot (gear reaction added below)
    let gForce = (fx * U.x + fy * U.y + fz * U.z) / (m * G);

    // --- control laws
    const beginner = this.assist === 'beginner', adv = this.assist === 'advanced', cmd = this.onGround ? null : this.cmd, sens = this.sensitivity;
    const qRef = 0.5 * RHO0 * (s.vRotate * 0.9) ** 2, auth = clamp(q / qRef, 0, 1.3);
    let pc = c.pitch, rc = c.roll, yc = c.yaw;
    if (this.crashed) pc = rc = yc = 0;
    if (cmd) pc = rc = 0;
    // By hand the aircraft answers quickly; the autopilot keeps its own gentle rates
    const nimble = cmd || this.onGround ? 1 : adv ? 1.1 : this.fighter ? 1.15 : 1.4;
    const maxPitch = Math.min(s.pitchRate * sens * nimble, (s.gLimit * G) / Math.max(V, 45)) * (pc < 0 ? 0.7 : 1);
    let wp = pc * maxPitch, wr = rc * s.rollRate * sens * nimble * clamp(0.4 + auth * 0.6, 0, 1), wy = yc * s.yawRate * sens;
    const cosR = Math.cos(this.rollAng), sinR = Math.sin(this.rollAng), upright = cosR > 0.1 && Math.abs(this.pitchAng) < 1.2;
    const gamma = Math.atan2(this.vel.y, Math.hypot(this.vel.x, this.vel.z));
    this.airTime = this.onGround ? 0 : this.airTime + dt;
    if (!this.onGround && (!adv || cmd) && upright) {
      // Coordinated turn: the nose is pulled round just enough to hold the flight path
      const turn = (G / Math.max(V, 25)) * (Math.abs(sinR) < 0.97 ? Math.tan(clamp(this.rollAng, -1.35, 1.35)) : 0);
      wp += Math.abs(turn * sinR) * (beginner || cmd ? 1 : 0.9);
      wy += turn * cosR;
      if (cmd) {
        wp += clamp((cmd.gamma - gamma) * 1.5, -0.07, 0.07) + clamp((cmd.gamma - gamma) * 0.2, -0.02, 0.02);
        wr = clamp((cmd.bank - this.rollAng) * 1.7, -Math.min(0.32, s.rollRate * 0.6), Math.min(0.32, s.rollRate * 0.6));
        if (cmd.align !== null) wy += clamp(wrapPi(cmd.align - this.heading) * 1.4, -0.14, 0.14);
        this.gammaHold = gamma;
      } else if (Math.abs(pc) < 0.04) {
        this.noStick += dt;
        if (this.noStick < 0.4 || this.airTime < 1.5) this.gammaHold = gamma;
        wp += clamp((this.gammaHold - gamma) * (beginner ? 1.2 : 0.8), -0.07, 0.07) * smoothstep(this.vRotate * 0.85, this.vRotate * 1.05, this.ias);
      } else this.noStick = 0;
      if (!cmd) {
        // Bank angle: held when released, levelled by the beginner law, limited well past what a flight needs
        const lim = this.fighter ? (beginner ? 1.45 : 9) : beginner ? 0.8 : this.light ? 1.35 : 1.17;
        if (Math.abs(rc) < 0.04) wr += beginner ? clamp(-this.rollAng * (this.fighter ? 0.5 : 0.85), -0.3, 0.3) * (this.fighter && Math.abs(this.rollAng) > 0.5 ? 0 : 1) : Math.abs(this.rollAng) < 0.06 ? -this.rollAng * 0.9 : 0;
        else if (Math.abs(this.rollAng) > lim * 0.86 && Math.sign(rc) === Math.sign(this.rollAng)) wr *= clamp01((lim - Math.abs(this.rollAng)) / (lim * 0.14));
        if (beginner && !this.fighter) { if (this.pitchAng > 0.4 && wp > 0) wp *= 0.1; if (this.pitchAng < -0.32 && wp < 0) wp *= 0.1; }
        // Beginners cannot trade all their speed for height: the nose is limited when the aircraft is slow
        if (beginner && this.agl > 25) { const lm = lerp(0.07, this.fighter ? 1.4 : 0.4, clamp01((this.ias - this.vRotate) / (this.vRotate * 0.4))); if (this.pitchAng > lm) wp = Math.min(wp, (lm - this.pitchAng) * 0.8); }
      }
    }
    // Assisted take-off: at rotation speed the nose comes up by itself unless the pilot decides otherwise
    if (beginner && !cmd && this.throttle > 0.75 && pc > -0.15 && this.ias > this.vRotate * 0.985 && (this.onGround || this.agl < 60) && this.pitchAng < 0.15) wp = Math.max(wp, Math.min(0.085, s.pitchRate * 0.5) * (this.pitchAng < 0.12 ? 1 : 0.3) + (this.onGround ? 0 : 0.01));
    // Landing help for beginners: the descent is rounded out just above the runway
    if (beginner && !cmd && !this.onGround && this.gear > 0.9 && this.agl < 20 && pc > -0.3 && upright) { const want = -(1 + this.agl * 0.27); if (this.vs < want) wp += clamp((want - this.vs) * 0.03, 0, this.fighter ? 0.16 : 0.1); }
    // Angle-of-attack protection; the advanced law leaves it to the pilot
    if (!this.onGround || this.pitchAng > 0.05) {
      const guard = adv && !cmd ? 0 : beginner ? 0.82 : 0.94;
      if (guard && a > stall * guard) wp = Math.min(wp, -(a - stall * guard) * 2.4);
      if (adv && !cmd) wp -= clamp(a - 0.05, -0.2, 0.4) * 0.16;
    }
    if (past > 0) { wp -= past * 0.5 * auth; wr += past * n(8, 2.5) * 3 + past * Math.sin(this.t * 1.7) * 0.25; }
    // Tail strike guard on the runway
    if (this.onGround && !this.fighter && this.pitchAng > 0.15 && wp > 0) wp = Math.min(wp, (0.19 - this.pitchAng) * 1.5);
    const k = s.response * (1 + (nimble - 1) * 1.1), av = this.angVel;
    // Weathervane stability keeps the nose on the airflow
    const bz = this.beta * clamp(auth, 0, 1.2) * (this.fighter ? 2.4 : 1.2), wob = turb * 0.35;
    let tp = (-wp - av.x) * k * auth, ty = (wy - av.y) * k * 0.9 * auth + bz, tr = (-wr - av.z) * k * auth;
    if (this.onGround) { ty *= smoothstep(20, 60, V); if (this.pitchAng < 0.01 && pc < 0.1 && wp <= 0) tp *= 0.25; tr *= 0.3; }
    tp += n(4, 1.6) * wob; tr += n(5, 1.9) * wob * 1.8; ty += n(6, 1.2) * wob * 0.6;
    // Deep stall: the tail plane pushes the nose back towards the airflow, whatever the pilot does
    if (!this.onGround) tp += (clamp(a - stall * 0.92, 0, 1.3) - clamp(-a - stall * 0.92, 0, 1.3)) * 1.5 * Math.max(auth, 0.35);
    const damping = 0.12;
    tp -= av.x * damping; ty -= av.y * damping; tr -= av.z * damping;
    const Tx = tp * this.inertia.x, Ty = ty * this.inertia.y, Tz = tr * this.inertia.z;
    body.addTorque({ x: R.x * Tx + U.x * Ty + F.x * Tz, y: R.y * Tx + U.y * Ty + F.y * Tz, z: R.z * Tx + U.z * Ty + F.z * Tz }, true);

    // --- landing gear
    const wasGround = this.onGround;
    let contact = 0;
    this.steer = damp(this.steer, c.yaw * lerp(1.1, 0.05, smoothstep(3, 42, this.speed)), 6, dt);
    if (this.gear > 0.6) {
      const mu = atmo.wetness > 0.5 ? 0.5 : 0.75, travel = s.gearHeight * 0.16, av3 = body.angvel();
      for (let i = 0; i < 3; i++) {
        const [wx, wyy, wz] = this.wheels[i];
        const px = p.x + R.x * wx + U.x * wyy + F.x * wz, py = p.y + R.y * wx + U.y * wyy + F.y * wz, pz = p.z + R.z * wx + U.z * wyy + F.z * wz;
        const pen = this.ground(px, pz) - py + travel * 0.5;
        this.strut[i] = clamp01(pen / travel);
        if (pen <= 0) continue;
        contact++;
        const rx = px - p.x, ry = py - p.y, rz = pz - p.z;
        const vxw = this.vel.x + av3.y * rz - av3.z * ry, vyw = this.vel.y + av3.z * rx - av3.x * rz, vzw = this.vel.z + av3.x * ry - av3.y * rx;
        const share = i === 0 ? (-s.mainZ) / (s.nose - s.mainZ) : (s.nose / (s.nose - s.mainZ)) / 2, load = m * G * share, me = m * share;
        const kSpring = load / (travel * 0.5), cDamp = 2 * 0.62 * Math.sqrt(kSpring * me);
        const N = Math.max(0, kSpring * pen * (1 + Math.max(0, pen / travel - 1) * 3) - cDamp * vyw);
        const st = i === 0 ? this.steer : 0, cs = Math.cos(st), ss = Math.sin(st);
        let fwx = F.x * cs + R.x * ss, fwz = F.z * cs + R.z * ss;
        const fl = Math.hypot(fwx, fwz) || 1;
        fwx /= fl; fwz /= fl;
        const vf = vxw * fwx + vzw * fwz, vl = vxw * fwz - vzw * fwx;
        const brake = i === 0 ? 0 : Math.max(this.parkingBrake ? 1 : 0, c.brake);
        const flat = clamp(-vl * me * 14, -mu * N, mu * N);
        const flong = (brake > 0.02 ? clamp(-vf * me * 12, -mu * 0.62 * N * brake, mu * 0.62 * N * brake) : 0) - Math.sign(vf) * Math.min(Math.abs(vf), 1) * N * 0.012;
        body.addForceAtPoint({ x: fwz * flat + fwx * flong, y: N, z: -fwx * flat + fwz * flong }, { x: px, y: py, z: pz }, true);
        gForce += (N * U.y) / (m * G);
      }
    } else this.strut.fill(0);
    this.onGround = contact > 0 || (wasGround && this.agl < 0.1);
    this.g = damp(this.g, clamp(gForce, -6, 14), 9, dt);
    if (!this.crashed) {
      if (contact > 0 && !wasGround && this.airTime > 0.8) {
        this.onEvent?.('touchdown', { vs: this.vel.y, speed: this.speed });
        const limit = (this.fighter ? 9 : this.light ? 6 : 7) * (beginner ? 1.35 : 1);
        if (this.vel.y < -limit) this.crash('hard');
      } else if (!contact && wasGround && this.speed > 14) this.onEvent?.('liftoff', { speed: this.speed });
      // Airframe against the ground
      if (this.agl < s.span + 40) for (let i = 0; i < this.probes.length; i++) {
        const [bx, by, bzz] = this.probes[i];
        const X = p.x + R.x * bx + U.x * by + F.x * bzz, YY = p.y + R.y * bx + U.y * by + F.y * bzz, Z = p.z + R.z * bx + U.z * by + F.z * bzz;
        const gy = this.ground(X, Z);
        if (YY < Math.max(gy, -0.2)) {
          if (gy < -0.2) this.crash('water');
          else if (this.speed > 18 && !(i === 1 && this.onGround && this.gear > 0.6)) this.crash(this.gear < 0.6 ? 'gear' : 'terrain');
          break;
        }
      }
      if (this.agl < -4) this.crash('terrain');
    }
  }

  crash(reason: CrashReason) {
    if (this.crashed) return;
    this.crashed = true;
    this.running.fill(false);
    this.cmd = null;
    this.onEvent?.('crash', { reason });
  }

  after() {
    readPose(this.body, this.cur);
  }
  interpolate(alpha: number) {
    mixPose(this.prev, this.cur, alpha, this.pose);
  }

  telemetry(t: Telemetry) {
    const p = this.pose, s = this.s, w = atmo.wind;
    t.cls = s.cls;
    t.x = p.x; t.y = p.y; t.z = p.z;
    t.heading = this.heading; t.pitch = this.pitchAng; t.roll = this.rollAng;
    t.speed = this.speed; t.ias = this.ias; t.tas = this.tas; t.mach = this.mach;
    t.altitude = p.y - s.gearHeight + this.level; t.agl = Math.max(0, this.agl); t.verticalSpeed = this.vs;
    t.throttle = this.throttle; t.brake = Math.max(this.c.brake, 0); t.g = this.g; t.aoa = this.alpha; t.slip = this.beta; t.stall = this.stalled;
    t.gear = this.gear; t.flaps = this.flapIndex; t.flapSteps = s.flapSteps; t.spoilers = this.spoilers;
    if (t.engines.length !== s.engines) t.engines = this.n1.map(() => ({ n1: 0, running: false, starting: false }));
    t.engines.forEach((e, i) => { e.n1 = this.n1[i]; e.running = this.running[i]; e.starting = this.starting[i] !== 0; });
    t.thrust = this.thrustLevel; t.prop = s.power !== 'jet';
    t.afterburner = this.reheat; t.parkingBrake = this.parkingBrake; t.onGround = this.onGround; t.assist = this.assist;
    t.fuel = this.fuel; t.fuelMax = s.tank; t.fuelFlow = this.flow * 3600; t.mass = this.mass;
    t.windDir = Math.atan2(-w.x, -w.z); t.windKt = Math.hypot(w.x, w.z) * 1.944 * (1 + smoothstep(600, 9000, t.altitude) * 1.2);
    t.oat = 15 - 0.0065 * Math.min(t.altitude, 11000) + 13;
    const cl = s.clMax + s.flapLift * this.flaps;
    t.vStall = Math.sqrt((2 * this.mass * G) / (RHO0 * s.area * cl)); t.vRotate = this.vRotate; t.vApproach = this.vApproach;
    t.vMax = Math.min(s.vMax, s.mmo * soundSpeed(t.altitude) * Math.sqrt(density(t.altitude) / RHO0));
    t.flightMode = this.crashed ? T('CRASH') : this.reverse > 0.5 ? T('REVERSE') : this.onGround ? (this.speed > 20 ? T('RUNWAY') : this.speed > 0.6 ? T('TAXI') : T('PARKED')) : this.stalled ? T('STALL') : this.overspeed ? T('OVERSPEED') : this.gear > 0.5 && !s.fixedGear && this.vs < -0.5 ? T('APPROACH') : this.vs > 2.5 ? T('CLIMB') : this.vs < -2.5 ? T('DESCENT') : T('CRUISE');
  }

  dispose() {
    this.ph.remove(this.collider);
    this.ph.world.removeRigidBody(this.body);
  }
}

/** Rotates (x,y,z) by a quaternion. */
export function rot(q: { x: number; y: number; z: number; w: number }, x: number, y: number, z: number, o: Vector3): Vector3 {
  const tx = 2 * (q.y * z - q.z * y), ty = 2 * (q.z * x - q.x * z), tz = 2 * (q.x * y - q.y * x);
  return o.set(x + q.w * tx + (q.y * tz - q.z * ty), y + q.w * ty + (q.z * tx - q.x * tz), z + q.w * tz + (q.x * ty - q.y * tx));
}
export { wrapPi };
