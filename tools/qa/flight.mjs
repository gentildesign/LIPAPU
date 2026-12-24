// Headless check of the flight model and autopilot, one line per aircraft. Usage: node tools/qa/flight.mjs [ids] [level m]
import { boot, flatWorld } from './node.mjs';
const { load, close } = await boot();
const P = await load('/src/physics/Physics.ts'), A = await load('/src/sim/AircraftSim.ts'), AP = await load('/src/sim/Autopilot.ts'), C = await load('/src/vehicles/catalog.ts'), W = await load('/src/weather/atmosphere.ts');
await P.initPhysics();
W.configureAtmosphere('afternoon', process.argv[4] ?? 'clear');
const dt = P.FIXED_DT, clamp = (v, a, b) => Math.max(a, Math.min(b, v)), kt = (x) => (x * 1.944).toFixed(0), level = +(process.argv[3] ?? 300);
let bad = 0;
for (const v of C.VEHICLES.filter((x) => !process.argv[2] || process.argv[2] === 'all' || process.argv[2].split(',').includes(x.id))) {
  const env = flatWorld(), ph = new P.Physics(env), s = new A.AircraftSim(ph, v.spec, () => 10, 0, null, -3500, 0), ap = new AP.Autopilot(s), out = [];
  const beam = { x: 0, y: 10, z: 0, heading: 0, length: 4000 };
  let td = null, crash = null;
  s.level = level;
  s.onEvent = (n, e) => { if (n === 'touchdown' && !td) td = e; if (n === 'crash') crash = e.reason; };
  ph.onStep = (d) => { s.step(d); if (((k++) & 1) === 0) ap.update(d * 2); s.burn(d); }; ph.onAfterStep = () => s.after();
  let k = 0;
  const run = (sec, f) => { for (let t = 0; t < sec; t += dt) { if (f?.(t) === 'stop') return t; ph.advance(dt); s.interpolate(0); } return sec; };
  s.assist = 'beginner';
  run(2);
  s.toggleEngines(); run(8);
  // Assisted take-off: only the throttle is touched
  s.parkingBrake = false; s.c.throttleRate = 1; s.flapIndex = 1; s.flaps = 1 / v.spec.flapSteps;
  const z0 = s.pose.z, t0 = run(90, () => (!s.onGround && s.agl > 8 ? 'stop' : undefined)), roll = s.pose.z - z0;
  out.push(`décollage ${t0.toFixed(0)} s ${roll.toFixed(0)} m à ${kt(s.ias)} kt`);
  s.c.throttleRate = 0; s.gearDown = false; run(8); s.flapIndex = 0;
  ap.alt = level + 1500; ap.spd = Math.min(v.spec.vMax * 0.8, 128); ap.hdg = 0;
  const eng = ap.engage('HDG'); ap.alt = level + 1500; ap.vert = 'FLCH';
  const tc = run(400, () => (ap.vert === 'ALT' && Math.abs(s.altitude - ap.alt) < 40 ? 'stop' : undefined));
  out.push(`AP ${eng} 1500 m en ${tc.toFixed(0)} s ${kt(s.ias)} kt`);
  run(40);
  // Hand flying in the realistic law: time to 30 degrees of bank, turn and return to level
  ap.disengage(); s.assist = 'realistic'; s.throttle = 0.8;
  s.c.roll = 1; const tb = run(6, () => (s.rollAng > 0.52 ? 'stop' : undefined)); s.c.roll = 0; run(1);
  const h0 = s.heading, a0 = s.altitude; run(10); const turned = (s.heading - h0) * 57.3;
  out.push(`30° en ${tb.toFixed(1)} s, vire ${(turned / 10).toFixed(1)}°/s Δalt ${(s.altitude - a0).toFixed(0)} m`);
  run(5, () => { s.c.roll = clamp(-s.rollAng * 3, -1, 1); }); s.c.roll = 0;
  s.c.pitch = 1; const p0 = s.pitchAng; run(1.5); const pr = ((s.pitchAng - p0) / 1.5) * 57.3; s.c.pitch = 0; run(3);
  out.push(`cabre ${pr.toFixed(1)}°/s`);
  // Top speed: full power, altitude held by the autopilot
  ap.alt = s.altitude; ap.engage('HDG'); ap.vert = 'ALT'; ap.at = false; s.throttle = 1; run(150); out.push(`vmax ${kt(s.ias)} kt M${s.mach.toFixed(2)}`);
  // Cruise altitude
  s.place(0, v.spec.cruiseAlt - level, 0, 0, v.spec.cruise * 0.95); ap.alt = v.spec.cruiseAlt; ap.spd = v.spec.cruise * Math.exp(-v.spec.cruiseAlt / 18400); ap.engage('HDG'); ap.vert = 'ALT'; ap.at = true; run(120);
  out.push(`croisière ${kt(s.tas)} kt M${s.mach.toFixed(2)} gaz ${(s.throttle * 100).toFixed(0)}% alt ${(s.altitude - v.spec.cruiseAlt).toFixed(0)} conso ${(s.flow * 3600).toFixed(0)} kg/h, ${((s.flow * 1000) / s.speed).toFixed(2)} vs ${C.burnPerKm(v.spec).toFixed(2)} kg/km`);
  // Stall without help
  ap.disengage(); s.place(0, 1800, 0, 0, s.vApproach * 1.4); s.assist = 'advanced'; s.throttle = 0; s.n1.fill(0.22); let st = null;
  run(60, () => { s.c.pitch = clamp(0.3 + s.alpha * 2, 0, 1); if (s.stalled) { st = kt(s.ias); return 'stop'; } }); s.c.pitch = 0;
  out.push(`décroche ${st} kt`);
  // Instrument approach and automatic landing, joined from the side
  s.assist = 'beginner'; s.place(3500, 700, -14000, -0.5, s.vApproach * 1.5); s.throttle = 0.5; s.n1.fill(0.5); td = null; crash = null;
  ap.beam = beam; ap.alt = 700 + level; ap.spd = s.vApproach * 1.45; ap.engage('HDG'); ap.vert = 'ALT'; ap.hdg = -0.5; ap.appr = true;
  let xt = 0;
  const tl = run(420, () => { const d = -s.pose.z; if (d < 9000) { s.flapIndex = Math.max(s.flapIndex, 1); ap.spd = Math.min(ap.spd, s.vApproach * 1.25); } if (d < 6500) { s.gearDown = true; s.flapIndex = v.spec.flapSteps; ap.spd = s.vApproach * 1.05; } if (td && !xt) xt = s.pose.x; if (crash || (td && s.speed < 1.4)) return 'stop'; });
  const ok = !!td && !crash && td.vs > -3.2 && Math.abs(xt) < 8 && s.pose.z < 3200;
  if (!ok) bad++;
  out.push(`${ok ? 'OK' : 'ÉCHEC'} atterrissage ${td ? `${(td.vs * 197).toFixed(0)} ft/min à ${kt(td.speed)} kt, écart ${xt.toFixed(1)} m, arrêt ${s.pose.z.toFixed(0)} m` : `aucun (z ${s.pose.z.toFixed(0)} x ${s.pose.x.toFixed(0)} agl ${s.agl.toFixed(0)} ${ap.lat}/${ap.vert})`} ${crash ?? ''} ${tl.toFixed(0)} s`);
  console.log(`${v.name.padEnd(15)} ${out.join(' | ')}`);
  ph.dispose();
}
console.log(bad ? `${bad} problème(s)` : 'Tous les appareils passent');
await close();
process.exit(0);
