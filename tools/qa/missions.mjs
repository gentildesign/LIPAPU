// Flies whole missions with the test pilot: node tools/qa/missions.mjs id,id,...|all [maxRealSecondsPerMission]
// CRAFT=wide another aircraft; ASSIST=realistic; FULL=1 no jump to the descent; SHOT=1 pictures on the way; V=1 full timeline; RADIO=1 radio log; EVERY=5 state of the flight every 5 s; AUTO=1 the player leaves the speed of time to the game.
import fs from 'node:fs';
import { open, sleep } from './browser.mjs';
const src = fs.readFileSync('src/missions/catalog.ts', 'utf8'), all = [...src.matchAll(/\bid: '(\w+)', group/g)].map((m) => m[1]);
const ids = process.argv[2] === 'all' ? all : process.argv[2].split(','), cap = +(process.argv[3] ?? 90), E = process.env;
const { browser, page, errors, shot } = await open({ url: E.URL ?? 'http://localhost:5173/#debug', width: +(E.W ?? 640), height: Math.round(+(E.W ?? 640) * 0.5625), settings: { quality: E.Q ?? 'low', adaptive: false, assist: E.ASSIST ?? 'beginner', masterVolume: 0, language: E.LANG_ ?? 'fr', radioVoice: false } });
const code = fs.readFileSync(new URL('./pilot.js', import.meta.url), 'utf8');
let bad = 0;
try {
  await page.waitForFunction(() => window.__SIM__?.ui.get().screen === 'menu', null, { timeout: 40000 });
  await page.evaluate(code);
  for (const id of ids) {
    if (!all.includes(id)) { console.log(`\n## ${id} UNKNOWN MISSION`); bad++; continue; }
    const n = errors.length, craft = E.CRAFT ?? src.match(new RegExp(`id: '${id}', group[^\\n]*vehicle: '(\\w+)'`))[1], t1 = Date.now();
    await page.evaluate(([missionId, vehicleId]) => { void window.__SIM__.game.launch({ missionId, vehicleId, livery: 'nzadi', from: 'FZAA', to: null, world: 'kinshasa', time: 'morning', weather: 'clear', start: 'runway' }); }, [id, craft]);
    await sleep(300);
    await page.waitForFunction(() => ['playing', 'error'].includes(window.__SIM__.ui.get().screen), null, { timeout: 90000 });
    const load = ((Date.now() - t1) / 1000).toFixed(1), err = await page.evaluate(() => (window.__SIM__.ui.get().screen === 'error' ? window.__SIM__.ui.get().error : null));
    if (err) { console.log(`\n## ${id} LOAD ERROR ${err}`); bad++; continue; }
    await page.evaluate(([full, auto, every]) => { const P = window.__PILOT__; P.skip = !full && !auto; P.warp = !auto; P.every = every; P.engage(); }, [!!E.FULL, !!E.AUTO, +(E.EVERY ?? 0)]);
    if (E.TRACE) await page.evaluate((every) => { const S = window.__SIM__, P = window.__PILOT__, s = S.game.session, up = s.auto.update.bind(s.auto); let last = -999, off = 0; s.auto.update = (dt) => { up(dt); const m = s.sim, d = Math.atan2(Math.sin(S.live.course - Math.atan2(m.vel.x, m.vel.z)), Math.cos(S.live.course - Math.atan2(m.vel.x, m.vel.z))); if (P.t - last > every) { last = P.t; P.log.push(P.t.toFixed(0) + 's ' + s.phase + ' left ' + S.live.left.toFixed(1) + ' leg ' + S.live.leg + ' next ' + S.live.next + ' ' + (S.live.nextKm ?? 0).toFixed(1) + 'km turn ' + (d * 57.3).toFixed(0) + ' bank ' + (m.rollAng * 57.3).toFixed(0) + ' ' + Math.round(m.altitude) + 'm ' + Math.round(m.ias * 1.944) + 'kt x' + s.warp + ' ' + (s.auto.on ? s.auto.lat + '/' + s.auto.vert : 'OFF') + ' off ' + Math.round(s.bad.off)); } }; }, +E.TRACE);
    const t0 = Date.now();
    if (errors.length > n) console.log(errors.slice(n, n + 2).join('\n').slice(0, 900));
    let b, phase = '', shots = 0;
    do {
      await sleep(400);
      b = await page.evaluate(() => window.__PILOT__.brief());
      if (E.SHOT && b.phase !== phase) { phase = b.phase; await shot(`fly_${id}_${shots++}_${phase}`); }
    } while (!b.res && (b.stat.stuck ?? 0) < 2 && errors.length < n + 25 && (Date.now() - t0) / 1000 < cap);
    const real = ((Date.now() - t0) / 1000).toFixed(0), { log, calls } = await page.evaluate(() => ({ log: window.__PILOT__.log, calls: window.__PILOT__.calls }));
    if (!b.res?.ok) bad++;
    console.log(`\n## ${id} [${craft}] ${b.res ? (b.res.ok ? 'OK' : 'FAIL ' + b.res.reason) + ` ${b.res.total} pts ${b.res.stars}* in ${b.res.time}s` : 'UNFINISHED ' + JSON.stringify(b)} [load ${load}s, ${b.t}s simulated in ${real}s] ${JSON.stringify(b.stat)}`);
    if (b.res) console.log('   ' + b.res.lines.join(' | '));
    if (!b.res?.ok || E.V) console.log('   ' + log.slice(E.TRACE || E.EVERY ? -400 : -60).join('\n   '), '\n   at', JSON.stringify({ ...b, res: undefined, stat: undefined }));
    if (E.RADIO) for (const c of calls) console.log(`   ${c.mine ? '>' : '<'} ${c.who}: ${c.text}`);
    if (E.SHOT) { await sleep(500); await shot('fly_end_' + id); }
    if (errors.length > n) console.log('   errors', [...new Set(errors.slice(n))].slice(0, 4).join('\n').slice(0, 1800));
  }
} catch (e) { bad++; console.log('FAILED', e.message.slice(0, 700), errors.slice(0, 4).join('\n').slice(0, 1500)); }
await browser.close();
process.exit(bad ? 1 : 0);
