// Development page: looks at one city, one aircraft or the crowd models without starting the game.
// ?life=1 adds traffic and people
// ?c=<city> &m=<aircraft id|crowd> &l=<livery> &t=<time> &w=<weather> &s=<stand index> &ab=<afterburner> &gear=0 &flaps=1
import { Quaternion } from '@babylonjs/core/Maths/math.vector';
import { createTelemetry, type CameraMode, type WorldId } from '@/core/types';
import { Crowd, peopleMaterial, trafficMaterial } from '@/engine/Baked';
import { createEngine } from '@/engine/RenderEngine';
import { Stage } from '@/engine/Stage';
import { Earth } from '@/game/Earth';
import { FRAMES } from '@/nav/airports';
import { buildActor, buildLite, buildPerson, type ActorKind } from '@/traffic/actors';
import { StreetLife } from '@/traffic/StreetLife';
import { isFighter, vehicleById } from '@/vehicles/catalog';
import { AirlinerModel } from '@/vehicles/models/airliner';
import { FighterModel } from '@/vehicles/models/fighter';

const canvas = document.getElementById('view') as HTMLCanvasElement;
canvas.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh';
const p = new URLSearchParams(location.search);
void (async () => {
  const { engine } = await createEngine(canvas, false);
  engine.resize();
  const city = (p.get('c') ?? 'kinshasa') as WorldId, f = FRAMES[city as keyof typeof FRAMES];
  const st = new Stage(engine, (p.get('t') ?? 'afternoon') as never, (p.get('w') ?? 'clear') as never, f ? { lat: f.lat, lon: f.lon } : undefined);
  const earth = await Earth.open({ scene: st.scene, mats: st.mats, q: st.q, progress: (a, l) => console.log('[load]', a, l) }, city), world = earth.world;
  const cam = { x: 1400, y: 60, z: -2950, h: 2.35, p: 0.05, fov: 0.8 };
  const A = world.airports[0], S = A?.stands[Math.min(+(p.get('s') ?? Math.floor((A?.stands.length ?? 0) * 0.55)), (A?.stands.length ?? 1) - 1)], O = { x: S?.x ?? 0, y: A?.def.y ?? earth.ground(0, 0), z: S?.z ?? 0, h: S?.heading ?? 0 };
  const show = p.get('m'), tel = createTelemetry();
  let model: AirlinerModel | FighterModel | null = null;
  if (show && show !== 'crowd') {
    const d = vehicleById(show), sp = d.spec;
    model = isFighter(d) ? new FighterModel(st.scene, st.mats, d) : new AirlinerModel(st.scene, st.mats, d, 'player', p.get('l') ?? 'nzadi');
    model.root.position.set(O.x, O.y + sp.gearHeight, O.z);
    model.root.rotationQuaternion = Quaternion.RotationYawPitchRoll(O.h, 0, 0);
    const n1 = +(p.get('n1') ?? 0.4);
    Object.assign(tel, { cls: sp.cls, prop: sp.power !== 'jet', gear: +(p.get('gear') ?? 1), flaps: +(p.get('flaps') ?? 0), flapSteps: sp.flapSteps, throttle: 0.6, lights: true, onGround: true, ias: 132, speed: 70, heading: O.h, altitude: 1250, agl: 800, verticalSpeed: 6, pitch: 0.06, roll: -0.12, afterburner: +(p.get('ab') ?? 0), fuel: sp.tank * 0.6, fuelMax: sp.tank });
    tel.engines = Array.from({ length: sp.engines }, () => ({ n1, running: true, starting: false }));
  }
  const crowds: Crowd[] = [];
  if (show === 'crowd') {
    const tm = trafficMaterial(st.mats), pm = peopleMaterial(st.mats), at = (r: number, q: number) => [O.x + Math.cos(O.h) * r + Math.sin(O.h) * q, O.z - Math.sin(O.h) * r + Math.cos(O.h) * q];
    ([...(['sedan', 'taxi', 'suv', 'minibus', 'truck', 'moto', 'bus', 'tuk', 'tanker', 'dumper'] as ActorKind[])]).flatMap((k) => [[k, 0], [k, 1]] as [ActorKind, number][]).forEach(([k, lite], j) => { const i = j / 2; const c = new Crowd((lite ? buildLite(k) : buildActor(k)).mesh('tr_' + k + lite, st.scene, tm), 4); c.begin(); const [x, z] = at(Math.floor(i) * 3.6 - 16, lite ? -14 : 0); const q = c.add(x, O.y, z, O.h + 0.5); c.a.set([0.6, 0.42, 0.02, 0.3], q * 4); c.b.set([0.02, 0.1, 0.4, 0], q * 4); c.c.set([1, 1, 0, 1], q * 4); c.end(); crowds.push(c); });
    for (const d of [false, true]) { const c = new Crowd(buildPerson(d, 0).mesh('pp_' + d, st.scene, pm), 12); c.begin(); for (let i = 0; i < 6; i++) { const [x, z] = at(i * 1.1 - 4 + (d ? 0.5 : 0), 6); const q = c.add(x, O.y, z, O.h + (i % 2 ? 0.3 : 1.2)); c.a.set([[0.5, 0.05, 0.04], [0.8, 0.8, 0.75], [0.04, 0.2, 0.5], [0.7, 0.4, 0.03], [0.05, 0.3, 0.15], [0.3, 0.08, 0.3]][i].concat(i / 5), q * 4); c.b.set([0.03, 0.04, 0.08, d ? 1 : 0], q * 4); c.c.set([i * 1.3, i < 4 ? 1 : 0, i === 5 ? 1 : 0, 0], q * 4); } c.end(); crowds.push(c); }
  }
  /** Outside view: distance, angle from the nose, camera height, target height. */
  const orbit = (d: number, az: number, y: number, ty: number) => { model?.setView('chase'); const a = O.h + az; cam.x = O.x + Math.sin(a) * d; cam.z = O.z + Math.cos(a) * d; cam.y = Math.max(O.y + y, earth.ground(cam.x, cam.z) + 1); cam.h = a + Math.PI; cam.p = Math.atan2(cam.y - O.y - ty, d); cam.fov = 0.8; };
  /** Inside views, in the axes of the aircraft. */
  const seat = (e: readonly number[], mode: CameraMode, h = 0, pit = 0, fov = 0.95) => { if (!model) return; const c = Math.cos(O.h), s = Math.sin(O.h); model.setView(mode); cam.x = O.x + e[0] * c + e[2] * s; cam.z = O.z - e[0] * s + e[2] * c; cam.y = model.root.position.y + e[1]; cam.h = O.h + h; cam.p = pit; cam.fov = fov; };
  const eye = (h = 0, pit = 0, fov = 0.95) => { if (model) seat(model.eye, 'cockpit', h, model.eyePitch + pit, fov); };
  const cabin = (along = 0.2, h = Math.PI, pit = 0.08) => { const q = model instanceof AirlinerModel ? model.cabin : null; if (q) seat([q.x, q.y, q.z0 + (q.z1 - q.z0) * along], 'cabin', h, pit, 1.02); };
  const look = (k: 'wing' | 'gear') => { if (!(model instanceof AirlinerModel)) return; const { p: a, to: b } = model[k], x = b[0] - a[0], y = b[1] - a[1], z = b[2] - a[2]; seat(a, k, Math.atan2(x, z), -Math.atan2(y, Math.hypot(x, z)), 0.95); };
  Object.assign(window, { __SIM__: { st, earth, world, cam, engine, orbit, eye, cabin, look, model, tel, O } });
  // ?life=1 runs the streets as in flight
  const life = p.get('life') ? new StreetLife(st, world) : null;
  const loop = () => {
    const dt = Math.min(0.1, engine.getDeltaTime() / 1000);
    model?.update(dt, tel, { pitch: 0, roll: 0, yaw: 0 });
    earth.draw(cam.x, cam.y, cam.z, 12);
    life?.update(dt, cam.x, cam.y, cam.z, 0, 0);
    st.camera.position.set(cam.x, cam.y, cam.z);
    st.camera.fov = cam.fov;
    Quaternion.RotationYawPitchRollToRef(cam.h, cam.p, 0, st.camera.rotationQuaternion!);
    st.update(dt);
    st.render();
  };
  st.scene.executeWhenReady(() => console.log('[ready]'));
  engine.runRenderLoop(loop);
})().catch((e) => console.error('[boot]', e));
