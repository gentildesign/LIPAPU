import { approach, clamp, clamp01, wrapPi } from '@/core/math';
import type { Telemetry } from '@/core/types';
import type { AircraftSim } from './AircraftSim';

/** Runway beam the approach mode follows, in the axes of the current world. */
export interface Beam {
  x: number;
  z: number;
  /** Threshold height and landing direction. */
  y: number;
  heading: number;
  length: number;
}
type Lateral = Telemetry['ap']['lat'];
type Vertical = Telemetry['ap']['vert'];

/**
 * Airliner-style autopilot and autothrust. It only asks the flight model for a bank and a climb angle, so every
 * aircraft flies it with its own weight and power. The same code flies the automatic tests.
 */
export class Autopilot {
  on = false;
  /** Autothrust. */
  at = false;
  lat: Lateral = 'HDG';
  vert: Vertical = 'ALT';
  /** Targets: heading (rad), altitude above sea level (m), indicated speed (m/s), vertical speed (m/s). */
  hdg = 0;
  alt = 1000;
  spd = 120;
  vs = 0;
  /** Approach armed: captures the runway beam when it gets close. */
  appr = false;
  /** Lands by itself instead of handing back at the end. */
  autoland = true;
  /** Direction of the route, given every frame by the navigation; null when there is none. */
  track: number | null = null;
  beam: Beam | null = null;
  private cap = 0;
  private bank = 0;
  private gamma = 0;
  private trim = 0.5;
  private lastV = 0;
  private aroll = 0;

  constructor(private sim: AircraftSim) {}

  /** Takes over from the present attitude, aiming for what the aircraft is doing now. */
  engage(lat: Lateral = this.track !== null ? 'NAV' : 'HDG') {
    const s = this.sim;
    if (s.onGround || s.crashed) return false;
    this.on = this.at = true;
    this.hdg = s.heading;
    this.lat = lat;
    this.vert = 'FLCH';
    if (Math.abs(s.altitude - this.alt) < 60) this.vert = 'ALT';
    this.bank = s.rollAng;
    this.gamma = Math.atan2(s.vel.y, Math.hypot(s.vel.x, s.vel.z));
    this.trim = s.throttle;
    this.lastV = s.ias;
    if (this.spd < s.vApproach) this.spd = Math.max(s.ias, s.vApproach * 1.15);
    return true;
  }
  disengage(keepThrust = false) {
    this.on = false;
    if (!keepThrust) this.at = false;
    this.appr = false;
    this.sim.cmd = null;
  }
  setAltitude(m: number) {
    this.alt = clamp(m, 0, this.sim.s.ceiling);
    if (this.vert === 'ALT' || this.vert === 'FLCH') this.vert = Math.abs(this.sim.altitude - this.alt) < 30 ? 'ALT' : 'FLCH';
  }
  setVs(v: number) {
    this.vs = clamp(v, -20, 25);
    this.vert = 'VS';
  }
  get landing() {
    return this.on && (this.vert === 'GS' || this.vert === 'FLARE');
  }

  update(dt: number) {
    const S = this.sim, s = S.s;
    if (S.crashed) { if (this.on) this.disengage(); return; }
    if (this.on && S.onGround) {
      // Automatic roll-out: thrust closed, spoilers, brakes, nose kept on the centre line
      if (this.vert === 'FLARE' || this.vert === 'GS') { S.throttle = 0; S.spoilersOut = !['light'].includes(s.cls); S.c.brake = Math.max(S.c.brake, clamp01((S.speed - 2) / 25) * 0.6 + 0.12); S.c.yaw = this.rollout(dt); if (S.speed < 1.5) { S.c.brake = 1; this.disengage(); } }
      else this.disengage();
      S.cmd = null;
      return;
    }
    const V = Math.max(S.tas, 30), B = this.beam, p = S.pose;
    let along = -1e9, lat = 0, up = 0;
    if (B) { const sn = Math.sin(B.heading), cs = Math.cos(B.heading), dx = p.x - B.x, dz = p.z - B.z; along = dx * sn + dz * cs; lat = dx * cs - dz * sn; up = p.y - s.gearHeight - B.y; }
    const glide = 0.0524, slope = up - (300 - along) * glide;
    if (this.on) {
      // Capture of the runway beam, sideways first, then down
      if (this.appr && B && along < 0) {
        const off = Math.atan2(lat, 900 - along), close = Math.abs(wrapPi(S.heading - B.heading)) < 1.9;
        if (this.lat !== 'LOC' && close && along > -40000 && along < -V * 33 && slope < 60 - along * 0.035 && Math.abs(lat) < Math.max(500, V * 17 * Math.abs(Math.sin(wrapPi(S.heading - B.heading))) + 150)) this.lat = 'LOC';
        if (this.lat === 'LOC' && this.vert !== 'GS' && this.vert !== 'FLARE' && Math.abs(off) < 0.06 && slope > -25) this.vert = 'GS';
      }
      // Flown past the threshold without coming down: the beam is given up and the circuit starts again
      if (this.lat === 'LOC' && along > 150 && this.vert !== 'GS' && this.vert !== 'FLARE') this.lat = 'NAV';
      if (this.vert === 'GS' && S.agl < s.gearHeight * 2.2 + V * 0.12 && along > -900) { if (this.autoland) this.vert = 'FLARE'; else if (S.agl < 25) { this.disengage(true); return; } }

      // --- sideways
      let want = this.hdg;
      if (this.lat === 'NAV') { if (this.track === null) this.lat = 'HDG'; else { want = this.track; this.hdg = this.track; } }
      let turn = wrapPi(want - (this.lat === 'NAV' ? Math.atan2(S.vel.x, S.vel.z) : S.heading));
      if (this.lat === 'LOC' && B) {
        // Track towards the centre line, less steeply as it gets close
        const L = clamp(V * 13, 500, 2600), trk = B.heading - Math.atan(clamp(lat / L, -1.1, 1.1)) * 0.95;
        turn = wrapPi(trk - Math.atan2(S.vel.x, S.vel.z));
        this.hdg = B.heading;
      }
      const lim = this.vert === 'FLARE' ? 0.06 : S.altitude > 9000 ? 0.38 : 0.49;
      const bank = clamp(turn * (this.lat === 'LOC' ? 1.8 : 1.5) * clamp(V / 100, 0.7, 1.7), -lim, lim);
      this.bank = approach(this.bank, bank, dt * (s.rollRate > 0.8 ? 0.35 : 0.22));

      // --- up and down
      const slow = clamp01((S.ias - S.vApproach * 1.06) / 8), fast = this.at || S.throttle > 0.1;
      let g = this.gamma;
      const err = this.alt - S.altitude;
      if (this.vert === 'FLCH') {
        // Climb and descent angles come from the power the aircraft has to spare
        const up1 = clamp(this.excess() * 0.86, 0.004, s.cls === 'fighter' ? 0.6 : 0.2), dn = -clamp((s.power === 'jet' ? 0.052 : 0.06) * (S.altitude > 3000 ? 1.05 : 0.9), 0.03, 0.08);
        // Too fast on the way down: a shallower path until the speed comes back
        g = err > 0 ? up1 : dn * clamp(1 - (S.ias - this.speedNow() - 4) / 20, 0.2, 1);
        if (Math.abs(err) < Math.max(40, Math.abs(S.vs) * 11)) this.vert = 'ALT';
      }
      if (this.vert === 'ALT') g = clamp(err * 0.085, -11, 13) / V;
      if (this.vert === 'VS') { g = this.vs / V; if (Math.sign(err) === Math.sign(this.vs) && Math.abs(err) < Math.max(40, Math.abs(S.vs) * 11)) this.vert = 'ALT'; }
      if (this.vert === 'GS') g = -glide * clamp(S.speed / V, 0.7, 1.3) - clamp(slope * 0.0022, -0.035, 0.045);
      if (this.vert === 'FLARE') g = Math.max(-0.045, -(0.55 + S.agl * 0.17) / V);
      if (g > 0 && fast && slow < 1 && this.vert !== 'FLARE') g = Math.min(g, slow * 0.1);
      this.gamma = approach(this.gamma, g, dt * (this.vert === 'FLARE' ? 0.05 : this.vert === 'GS' ? 0.03 : 0.022));
      S.cmd = { bank: this.bank, gamma: this.gamma, align: this.vert === 'FLARE' && B && S.agl < 12 ? B.heading : null };
    }
    if (this.at) this.thrust(dt);
  }

  /** Climb angle that the present thrust would sustain. */
  private excess() {
    const S = this.sim, s = S.s, V = Math.max(S.tas, 30), q = 0.61 * S.ias * S.ias, cl = (S.mass * 9.81) / Math.max(q * s.area, 1), drag = q * s.area * (s.cd0 + s.k * cl * cl + (s.fixedGear ? 0 : S.gear * 0.017) + S.flaps ** 2 * 0.055);
    const sig = Math.exp(-S.altitude / 9200), full = s.power === 'jet' ? s.thrust * Math.pow(sig, 0.72) * Math.max(0.35, 1 - 0.45 * S.mach + 0.1 * S.mach ** 2) * 0.86 : Math.min(s.thrust * Math.sqrt(sig), (0.84 * s.shaft * Math.min(1, Math.exp(-(S.altitude - s.flat) / 9200)) * 0.9) / V);
    return (full - drag) / (S.mass * 9.81) + clamp((S.ias - this.speedNow()) * 0.004, -0.05, 0.03);
  }
  /** The selected speed, kept under the Mach limit when high. */
  speedNow() {
    const S = this.sim, s = S.s, lim = Math.min(s.vMax * 0.97, (s.mmo - 0.03) * (340.3 - 0.0041 * clamp(S.altitude, 0, 11000)) * Math.exp(-S.altitude / 18400));
    return Math.min(this.spd, lim);
  }
  private thrust(dt: number) {
    const S = this.sim, v = S.ias, acc = (v - this.lastV) / Math.max(dt, 1e-3);
    this.lastV = v;
    this.aroll += (acc - this.aroll) * Math.min(1, dt * 1.5);
    if (this.vert === 'FLARE' && this.on) { S.throttle = approach(S.throttle, S.agl < 9 ? 0 : S.throttle, dt * 0.35); return; }
    const e = this.speedNow() - v;
    if (this.on && this.vert === 'FLCH') { S.throttle = approach(S.throttle, this.alt > S.altitude ? 0.93 : clamp01(0.02 + e * 0.02), dt * 0.35); this.trim = S.throttle; return; }
    this.trim = clamp01(this.trim + (e * 0.012 - this.aroll * 0.075) * dt);
    S.throttle = approach(S.throttle, clamp01(this.trim + e * 0.035 - this.aroll * 0.16), dt * 0.6);
  }
  private rollout(dt: number) {
    const B = this.beam, S = this.sim;
    if (!B) return 0;
    const lat = (S.pose.x - B.x) * Math.cos(B.heading) - (S.pose.z - B.z) * Math.sin(B.heading), want = B.heading - clamp(lat * 0.012, -0.12, 0.12);
    void dt;
    return clamp(wrapPi(want - S.heading) * 5 - S.angVel.y * 2, -1, 1);
  }

  telemetry(t: Telemetry) {
    const a = t.ap;
    a.on = this.on; a.at = this.at; a.lat = this.on ? this.lat : 'ROLL'; a.vert = this.on ? this.vert : 'PITCH';
    a.hdg = this.hdg; a.alt = this.alt; a.spd = this.speedNow(); a.vs = this.vs; a.appr = this.appr;
  }
}
