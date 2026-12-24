// Drives part of a bus line and reports what the bus touches: node tools/qa/probe.mjs mission fromS toS [mission fromS toS ...]
import fs from 'node:fs';
import { open, sleep } from './browser.mjs';
const code = fs.readFileSync(new URL('./pilot.js', import.meta.url), 'utf8'), A = process.argv.slice(2), jobs = [];
for (let i = 0; i < A.length; i += 3) jobs.push([A[i], +A[i + 1], +A[i + 2]]);
const run = async ([id, s0, s1]) => {
  const { browser, page, errors, shot } = await open({ url: 'http://localhost:5173/#debug', width: 960, height: 540, settings: { quality: 'low', adaptive: false, assist: 'beginner', masterVolume: 0 } }), out = [`## ${id} ${s0}-${s1}`];
  await page.waitForFunction(() => window.__SIM__?.ui.get().screen === 'menu', null, { timeout: 40000 });
  await page.evaluate(code);
  await page.evaluate((missionId) => { void window.__SIM__.game.launch({ missionId, category: 'bus', vehicleId: 'auto', world: 'kinshasa', time: 'morning', weather: 'clear' }); }, id);
  await page.waitForFunction(() => window.__SIM__.ui.get().screen === 'playing', null, { timeout: 60000 });
  await page.evaluate((s0) => {
    const s = window.__SIM__.game.session, R = s.route, a = R.at(s0);
    for (const [i, st] of R.stops.entries()) if (st.s < s0) { s.stops.states[i].served = true; s.next = i + 1; }
    s.s = s0; s.sim.parkingBrake = false; s.sim.place(a.x, a.z, a.heading, window.__SIM__.game.world.height(a.x, a.z) + a.e + 0.1);
  }, s0);
  await sleep(2500);
  await page.evaluate((s0) => { const s = window.__SIM__.game.session, a = s.route.at(s0); s.s = s0; s.sim.place(a.x, a.z, a.heading, window.__SIM__.game.world.height(a.x, a.z) + a.e + 0.1); window.__PILOT__.engage(); }, s0);
  const t0 = Date.now(); let last = '', still = 0;
  while ((Date.now() - t0) / 1000 < 42) {
    await sleep(+(process.env.EVERY ?? 300));
    const b = await page.evaluate(() => {
      const g = window.__SIM__.game, s = g.session, S = s.sim, ph = s.ph ?? s.physics, w = ph.world, hit = [];
      w.contactPairsWith(S.collider, (o) => { w.contactPair(S.collider, o, (m, flip) => { for (let i = 0; i < m.numContacts(); i++) { const c = flip ? m.localContactPoint2(i) : m.localContactPoint1(i); if (c && m.contactDist(i) < 0.02) { const T = o.translation(), E = o.halfExtents?.() ?? {}; hit.push(`[${T.x.toFixed(1)},${(T.y - S.pose.y).toFixed(1)},${T.z.toFixed(1)} size ${[E.x, E.y, E.z].map((v) => v && (v * 2).toFixed(1))}] `.replace(/$/, '') + `${ph.kindOf(o.handle)}@${[c.x, c.y, c.z].map((v) => v.toFixed(1))}`); } } }); });
      const q = s.route.project(S.pose.x, S.pose.z, s.s), a = s.route.at(s.s);
      return { t: +window.__PILOT__.t.toFixed(0), s: +s.s.toFixed(0), x: +S.pose.x.toFixed(1), z: +S.pose.z.toFixed(1), up: +(S.pose.y - g.world.height(S.pose.x, S.pose.z)).toFixed(2), e: +a.e.toFixed(2), lat: +q.lat.toFixed(2), v: +S.fwd.toFixed(1), why: window.__PILOT__.why, th: +S.c.throttle.toFixed(2), st: +S.c.steer.toFixed(2), wheels: S.wheels.filter((k) => k.contact).length, hit: [...new Set(hit)].slice(0, 4), inc: s.incidents, sig: window.__SIM__.live.signal ? window.__SIM__.live.signal.color[0] + window.__SIM__.live.signal.dist.toFixed(0) : '', ds: +(s.route.stops[s.next]?.s - s.s).toFixed(1), near: window.__SIM__.live.stop.near };
    });
    if (process.env.NEAR && b.v < 0.2 && !out.some((x) => x.startsWith('near'))) out.push('near ' + await page.evaluate(() => { const g = window.__SIM__.game, s = g.session, p = s.sim.pose, L = []; const sp = Math.sin(s.sim.heading), c = Math.cos(s.sim.heading); s.ph.world.forEachCollider((o) => { const t = o.translation(), d = Math.hypot(t.x - p.x, t.z - p.z); if (d < 14 && o.handle !== s.sim.collider.handle) L.push(` f r up`); }); return L.slice(0, 12).join(' | '); }).catch((e) => e.message));
    const l = JSON.stringify(b); if (l !== last) out.push(l); last = l;
    still = Math.abs(b.v) < 0.2 && !['doors', 'signal', 'stop'].includes(b.why) ? still + 1 : 0;
    if (b.s > s1) break;
    if (still > 14) { out.push('STUCK'); await shot(`probe_${id}_${s0}`); break; }
  }
  await browser.close();
  return out.join('\n') + `\nerrors ${errors.length} ${errors.slice(0, 1).join('').slice(0, 300)}`;
};
for (const r of await Promise.allSettled(jobs.map(run))) console.log(r.status === 'fulfilled' ? r.value : 'FAILED ' + r.reason.message.slice(0, 500));
process.exit(0);
