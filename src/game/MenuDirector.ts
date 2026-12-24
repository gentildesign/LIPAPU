import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { clamp, damp, smoothstep } from '@/core/math';
import { createTelemetry } from '@/core/types';
import { Trail } from '@/effects/Effects';
import type { Stage } from '@/engine/Stage';
import { headlamp } from '@/engine/WorldFogPlugin';
import { StreetLife } from '@/traffic/StreetLife';
import { isFighter, vehicleById } from '@/vehicles/catalog';
import { AirlinerModel } from '@/vehicles/models/airliner';
import { FighterModel } from '@/vehicles/models/fighter';
import { atmo } from '@/weather/atmosphere';
import { Apron } from '@/world/Apron';
import type { Airport } from '@/world/Airport';
import type { World } from '@/world/World';
import type { Earth } from './Earth';

export type Shot =
  | { kind: 'city'; view: number }
  | { kind: 'airport'; icao: string }
  /** `orbit`: the camera is under the player's control (hangar). */
  | { kind: 'aircraft'; id: string; livery: string; orbit: boolean };
const same = (a: Shot, b: Shot) => a.kind === b.kind && (a.kind === 'city' ? a.view === (b as typeof a).view : a.kind === 'airport' ? a.icao === (b as typeof a).icao : a.id === (b as typeof a).id && a.livery === (b as typeof a).livery);

/** Slow flights over Kinshasa for the opening: from, look at, drift in metres per second. */
const AIR: { p: [number, number, number]; to: [number, number, number]; v: [number, number, number] }[] = [
  // Limete: the tower of the interchange above the avenue
  { p: [1130, 215, -4150], to: [1730, 105, -3230], v: [5, 0.8, -2.4] },
  // Gombe from the west: the Boulevard du 30 Juin, its towers and the river
  { p: [-5150, 235, 2650], to: [-3450, 60, 4050], v: [9, 0.4, 4] },
  // Lingwala: Palais du Peuple, the stadium, the river behind
  { p: [-1750, 330, 150], to: [-3050, 20, 2050], v: [-7, 0.6, 3.5] },
];
export const CITY_VIEWS = AIR.length;

/** The living 3D background of the launcher: Kinshasa from the air, an airport, or an aircraft to walk around. */
export class MenuDirector {
  private model: AirlinerModel | FighterModel | null = null;
  private shot: Shot | null = null;
  private want: Shot | null = null;
  /** 0 = visible, 1 = black. */
  fade = 1;
  private hold = 0;
  private t = 0;
  private clock = 0;
  private readonly tel = createTelemetry();
  private pos = new Vector3();
  private heading = 0;
  private bank = 0;
  private yaw = 0.7;
  private pit = 0.1;
  private zoom = 1;
  private spin = 0;
  /** Horizontal framing: negative moves the subject to the right, away from a menu on the left. */
  side = -0.2;
  private off = -0.2;
  private readonly at = new Vector3();
  private readonly look = new Vector3();
  private life: StreetLife;
  private aprons = new Map<string, Apron>();
  private trails: Trail[];
  private home: Airport;
  private stand: { x: number; z: number; heading: number };
  private standAt: number;
  private world: World;

  constructor(private stage: Stage, private earth: Earth) {
    this.world = earth.world;
    this.home = this.world.airports.find((a) => a.def.icao === 'FZAA') ?? this.world.airports[0];
    // A stand whose view opens towards the control tower
    this.standAt = Math.floor(this.home.stands.length * 0.55);
    this.stand = this.home.stands[this.standAt];
    this.trails = [1, -1].map(() => new Trail(stage.scene, 90, 1.8, 0.1, 0.8, [1, 0.95, 0.9, 0.5], 0.03));
    this.life = new StreetLife(stage, this.world);
  }

  show(s: Shot) {
    const c = this.want ?? this.shot;
    if (c && same(c, s)) {
      if (c.kind === 'aircraft' && s.kind === 'aircraft') { c.orbit = s.orbit; if (this.shot?.kind === 'aircraft' && same(this.shot, s)) this.shot.orbit = s.orbit; }
      return;
    }
    // New paint on the aircraft already in view needs no cut
    if (!this.want && this.shot?.kind === 'aircraft' && s.kind === 'aircraft' && this.shot.id === s.id && this.model instanceof AirlinerModel) { this.shot = { ...s }; this.build(s); this.place(); return; }
    this.want = { ...s };
  }
  /** Player drag and wheel in the hangar. */
  drag(dx: number, dy: number, wheel: number) {
    if (this.shot?.kind !== 'aircraft' || !this.shot.orbit) return;
    this.yaw -= dx * 0.006;
    this.pit = clamp(this.pit + dy * 0.004, -0.06, 0.95);
    this.zoom = clamp(this.zoom * (1 + wheel * 0.08), 0.4, 1.8);
    if (dx) this.spin = 0;
  }

  private build(s: Extract<Shot, { kind: 'aircraft' }>) {
    const d = vehicleById(s.id), { scene, mats } = this.stage, old = this.model;
    this.model = isFighter(d) ? new FighterModel(scene, mats, d) : new AirlinerModel(scene, mats, d, 'player', s.livery);
    old?.dispose();
  }
  private apron(a: Airport, keep: number | null) {
    if (this.aprons.has(a.def.icao)) return;
    this.aprons.set(a.def.icao, new Apron(this.stage.scene, this.stage.mats, a, this.stage.q.level === 'low' ? 2 : 6, keep));
  }

  private cutTo(s: Shot) {
    this.shot = s;
    this.t = 0;
    this.zoom = 1;
    this.spin = 1;
    this.bank = 0;
    for (const t of this.trails) t.clear();
    this.model?.dispose();
    this.model = null;
    if (s.kind === 'airport') { const a = this.world.airports.find((q) => q.def.icao === s.icao) ?? this.home; this.apron(a, a === this.home ? this.standAt : null); this.yaw = a.ends[0].heading + 0.5; }
    if (s.kind === 'aircraft') {
      this.build(s);
      const d = vehicleById(s.id), sp = d.spec, T = this.tel;
      this.pit = isFighter(d) ? 0.07 : 0.09;
      Object.assign(T, { cls: sp.cls, prop: sp.power !== 'jet', gear: 1, flaps: 0, flapSteps: sp.flapSteps, throttle: 0.3, lights: true, onGround: true, speed: 0, afterburner: 0, altitude: this.home.def.y + 266, fuel: sp.tank * 0.6, fuelMax: sp.tank });
      if (!isFighter(d)) {
        const k = sp.nose + 4;
        this.apron(this.home, this.standAt);
        this.heading = this.stand.heading;
        this.pos.set(this.stand.x - Math.sin(this.heading) * k, this.home.def.y + sp.gearHeight, this.stand.z - Math.cos(this.heading) * k);
        // Seen from the side the sun lights, nose towards the viewer
        { const a = Math.atan2(atmo.lightDir.x, atmo.lightDir.z) - this.heading; this.yaw = [0.62, -0.62].reduce((p, q) => (Math.cos(a - q) > Math.cos(a - p) ? q : p)); }
        T.engines = Array.from({ length: sp.engines }, () => ({ n1: 0.24, running: true, starting: false }));
      } else {
        this.heading = -1.25;
        this.pos.set(9500, Math.max(620, atmo.cloudBase - 420), 2600);
        this.yaw = 2.5;
        Object.assign(T, { gear: 0, onGround: false, speed: 170, throttle: 1, afterburner: 1 });
        T.engines = Array.from({ length: sp.engines }, () => ({ n1: 1, running: true, starting: false }));
      }
      this.place();
    }
    this.camera(0);
  }

  private place() {
    const m = this.model;
    if (!m) return;
    m.root.position.copyFrom(this.pos);
    Quaternion.RotationYawPitchRollToRef(this.heading, m instanceof FighterModel ? -0.03 : 0, this.bank, (m.root.rotationQuaternion ??= new Quaternion()));
  }

  update(dt: number) {
    this.t += dt;
    this.clock += dt;
    // Fade out, switch, wait for the surroundings, fade in
    if (this.want) {
      this.fade = Math.min(1, this.fade + dt * 3.2);
      if (this.fade >= 1) { this.cutTo(this.want); this.want = null; this.hold = 0; }
    } else if (this.fade > 0) {
      this.hold += dt;
      if (this.hold > 0.25 && (this.earth.settled() || this.hold > 5)) this.fade = Math.max(0, this.fade - dt * 1.5);
    }
    const m = this.model, T = this.tel;
    if (!this.shot) return;
    headlamp.level = 0;
    if (m instanceof FighterModel) {
      this.bank = -0.28 * Math.sin(this.clock * 0.23) - 0.1;
      this.heading += Math.sin(-this.bank) * 0.045 * dt;
      this.pos.x += Math.sin(this.heading) * 170 * dt;
      this.pos.z += Math.cos(this.heading) * 170 * dt;
      this.pos.y += Math.sin(this.clock * 0.4) * 5 * dt;
      T.afterburner = smoothstep(-0.4, 0.4, Math.sin(this.clock * 0.35) + 0.35);
      T.g = 1 + Math.abs(this.bank) * 3;
      // Turn back before leaving the city
      if (Math.abs(this.pos.x) > 16000 && !this.want) this.want = { ...this.shot };
      const w = m.wingTip, s = Math.sin(this.heading), c = Math.cos(this.heading), b = this.bank;
      this.trails.forEach((t, i) => { const k = i ? -1 : 1, x = w[0] * k * Math.cos(b), y = w[1] - w[0] * k * Math.sin(-b); t.update(dt, this.pos.x + c * x + s * w[2], this.pos.y + y, this.pos.z - s * x + c * w[2], 0.75); });
    }
    this.place();
    m?.setView('chase');
    m?.update(dt, T, { pitch: 0, roll: m instanceof FighterModel ? Math.sin(this.clock * 0.23 + 1) * 0.15 : 0, yaw: 0 });
    for (const a of this.aprons.values()) a.update(dt);
    this.camera(dt);
    if (this.shot.kind === 'city' && this.fade < 0.95) { const c = this.at; this.life.update(dt, c.x, c.y, c.z, this.look.x - c.x, this.look.z - c.z); }
  }

  private camera(dt: number) {
    const S = this.shot!, cam = this.stage.camera, e = cam.getEngine(), wide = clamp(e.getRenderWidth() / e.getRenderHeight() / 1.78, 0.45, 1.2), G = (x: number, z: number) => Math.max(0, this.earth.ground(x, z));
    let side = this.side, tilt = wide > 0.8 ? 0.015 : 0.12;
    cam.fov = 0.72;
    if (S.kind === 'city') {
      const a = AIR[S.view % AIR.length], t = this.t;
      this.at.set(a.p[0] + a.v[0] * t, a.p[1] + a.v[1] * t, a.p[2] + a.v[2] * t);
      this.look.set(a.to[0] + a.v[0] * t * 0.35, a.to[1], a.to[2] + a.v[2] * t * 0.35);
      cam.fov = 0.82;
      side *= 0.35;
      tilt = 0;
    } else if (S.kind === 'airport') {
      const a = this.world.airports.find((q) => q.def.icao === S.icao) ?? this.home, big = a.def.runways[0].width > 32, L = big ? 1500 : 900, stands = a.stands, c = stands[Math.floor(stands.length / 2)] ?? { x: a.cx, z: a.cz };
      this.yaw += dt * 0.022;
      this.look.set(c.x, a.def.y + 10, c.z);
      this.at.set(c.x + Math.sin(this.yaw) * L, a.def.y + (big ? 420 : 270), c.z + Math.cos(this.yaw) * L);
    } else {
      const m = this.model!, jet = m instanceof FighterModel, orbit = S.orbit;
      this.yaw += dt * (orbit ? 0.09 * this.spin : jet ? 0.035 : 0.018);
      if (orbit && this.spin < 1) this.spin = Math.min(1, this.spin + dt * 0.25);
      const L = (m.size * (jet ? 1.7 : orbit ? 2.4 : 2.05) * this.zoom) / Math.sqrt(wide) + 3, a = this.heading + this.yaw, p = this.pit + (orbit ? 0.03 : 0), h = jet ? 0.2 : m.size * 0.02;
      this.at.set(this.pos.x + Math.sin(a) * Math.cos(p) * L, this.pos.y + h + Math.sin(p) * L, this.pos.z + Math.cos(a) * Math.cos(p) * L);
      this.look.set(this.pos.x, this.pos.y + h, this.pos.z);
    }
    this.at.y = Math.max(this.at.y, G(this.at.x, this.at.z) + 1.1);
    const dx = this.look.x - this.at.x, dy = this.look.y - this.at.y, dz = this.look.z - this.at.z;
    cam.position.copyFrom(this.at);
    // The subject keeps clear of the menu columns
    this.off = dt ? damp(this.off, wide > 0.8 ? side : 0, 4, dt) : wide > 0.8 ? side : 0;
    Quaternion.RotationYawPitchRollToRef(Math.atan2(dx, dz) + this.off, -Math.atan2(dy, Math.hypot(dx, dz)) + tilt, 0, cam.rotationQuaternion!);
  }

  dispose() {
    this.model?.dispose();
    this.life.dispose();
    for (const a of this.aprons.values()) a.dispose();
    for (const t of this.trails) t.dispose();
    headlamp.level = 0;
  }
}
