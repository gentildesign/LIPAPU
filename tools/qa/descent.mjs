// Descent and landing on autopilot, aircraft by aircraft: node tools/qa/descent.mjs craft:FROM:TO[,craft:FROM:TO...] [assist]
// Starts in the air, jumps to the descent, prints speed against target every 20 s. V=1 for the full table; three browsers at a time.
import fs from 'node:fs';
import { open, sleep } from './browser.mjs';
const jobs = process.argv[2].split(','), assist = process.argv[3] ?? 'beginner', code = fs.readFileSync(new URL('./pilot.js', import.meta.url), 'utf8'), cap = +(process.env.CAP ?? 100);
let bad = 0;
const world = { FZAA: 'kinshasa', FZAB: 'kinshasa', FCBB: 'kinshasa', LFPG: 'paris', LFPO: 'paris', HAAB: 'addis', HRYR: 'kigali', HKJK: 'nairobi', HKNW: 'nairobi', FZQA: 'lubumbashi', FZNA: 'goma', FZWA: 'mbujimayi', FZAM: 'matadi' };
const one = async (job) => {
  const [craft, from, to] = job.split(':'), { browser, page, errors } = await open({ url: 'http://localhost:5173/#debug', width: 480, height: 270, settings: { quality: 'low', adaptive: false, assist, masterVolume: 0, radioVoice: false } });
  try {
    await page.waitForFunction(() => window.__SIM__?.ui.get().screen === 'menu', null, { timeout: 60000 });
    await page.evaluate(code);
    await page.evaluate(([vehicleId, from, to, world]) => void window.__SIM__.game.launch({ missionId: null, vehicleId, livery: 'nzadi', from, to, world, time: 'morning', weather: 'clear', start: 'air' }), [craft, from, to, world[from]]);
    await sleep(300);
    await page.waitForFunction(() => window.__SIM__.ui.get().screen === 'playing', null, { timeout: 90000 });
    await page.evaluate(() => {
      const P = window.__PILOT__, S = window.__SIM__, s = S.game.session; P.engage(); const run = s.update, L = (window.__ROWS__ = []); let last = -99, over = 0; window.__TOP__ = { over: 0, vmo: 0 };
      const upd = s.auto.update.bind(s.auto);
      s.auto.update = (dt) => { upd(dt); const a = s.auto, m = s.sim; if (a.on && a.vert !== 'FLARE') { over = Math.max(0, m.ias - a.speedNow()); window.__TOP__.over = Math.max(window.__TOP__.over, over); window.__TOP__.vmo = Math.max(window.__TOP__.vmo, m.ias / m.s.vMax); } if (P.t - last > 20) { last = P.t; L.push([P.t.toFixed(0) + 's', s.phase, S.live.left.toFixed(0) + 'km', Math.round(m.altitude) + 'm', Math.round(m.ias * 1.944) + '/' + Math.round(a.speedNow() * 1.944) + 'kt', 'thr' + m.throttle.toFixed(2), 'g' + (Math.atan2(m.vel.y, m.tas) * 57.3).toFixed(1), a.on ? a.lat + '/' + a.vert + '>' + Math.round(a.alt) : 'OFF', 'x' + s.warp, m.spoilersOut ? 'spoil' : '', 'flap' + m.flapIndex, m.gearDown ? 'gear' : '', S.game.world?.id ?? ''].join(' ')); } };
      const dis = s.auto.disengage.bind(s.auto); s.auto.disengage = (k) => { if (s.auto.on) window.__PILOT__.log.push(P.t.toFixed(0) + 's AUTOPILOT OFF pitch ' + s.sim.c.pitch.toFixed(2) + ' roll ' + s.sim.c.roll.toFixed(2) + ' agl ' + s.sim.agl.toFixed(0) + ' ground ' + s.sim.onGround + ' ' + new Error().stack.split('\n').slice(2, 6).map((l) => l.trim().replace(/\(http.*\/src\//, '(').replace(/\?t=\d+/, '')).join(' < ')); dis(k); };
      void run;
    });
    const t0 = Date.now(); let b;
    do { await sleep(400); b = await page.evaluate(() => { const s = window.__SIM__.game.session, S = s?.sim; return { ...window.__PILOT__.brief(), land: s?.landing ? { vs: +s.landing.vs?.toFixed?.(2), d: Math.round(s.landing.dist ?? 0), kt: Math.round((s.landing.speed ?? 0) * 1.944) } : null, crashed: S?.crashed }; }); } while (!b.land && !b.res && !b.crashed && (Date.now() - t0) / 1000 < cap && errors.length < 20);
    await sleep(1500);
    const [rows, top, log, after] = await page.evaluate(() => { const S = window.__SIM__.game.session?.sim; return [window.__ROWS__, window.__TOP__, window.__PILOT__.log, S ? `${Math.round(S.speed * 1.944)} kt, crashed ${S.crashed}` : '']; }), ok = !!b.land && !/true/.test(after);
    if (!ok) bad++;
    console.log(`\n${ok ? 'ok  ' : 'FAIL'} ${job} [${assist}] ${JSON.stringify(b.land)} ${b.res ? b.res.reason : ''} after: ${after}; above target up to ${Math.round(top.over * 1.944)} kt, ${Math.round(top.vmo * 100)}% of limit, ${b.t}s simulated in ${((Date.now() - t0) / 1000).toFixed(0)}s`);
    if (!ok || process.env.V) console.log('  ' + rows.join('\n  ') + '\n  ' + log.slice(-14).join('\n  '));
    if (errors.length) console.log('  errors', [...new Set(errors)].slice(0, 3).join(' | ').slice(0, 600));
  } catch (e) { bad++; console.log('FAILED', job, e.message.slice(0, 300)); }
  await browser.close();
};
await Promise.all([1, 2, 3].map(async () => { for (let j; (j = jobs.shift()); ) await one(j); }));
process.exit(bad ? 1 : 0);
