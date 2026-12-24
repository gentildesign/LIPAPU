// Starts a session through the real game and runs a small script: node tools/qa/play.mjs '<json config | menu | @missionId>' step ...
// steps: wait:3  key:KeyW:4  tap:KeyC  shot:name  tel  js:<expression>
import { open, sleep } from './browser.mjs';
const [cfg, ...steps] = process.argv.slice(2);
const { browser, page, logs, errors, shot } = await open({ url: process.env.URL ?? 'http://localhost:5173/', width: +(process.env.W ?? 1600), height: +(process.env.H ?? 900), settings: { quality: process.env.Q ?? 'high', adaptive: false, assist: process.env.ASSIST ?? 'beginner' } });
const state = () => page.evaluate(() => {
  const { tel, live, ui, mission, game } = window.__SIM__, r = (x) => +(+x).toFixed(1), st = game.stage;
  return JSON.stringify({ scr: ui.get().screen, err: ui.get().error, x: r(tel.x), y: r(tel.y), z: r(tel.z), h: r(tel.heading * 57.3), kt: r(tel.ias * 1.944), kmh: r(tel.speed * 3.6), agl: r(tel.agl), vs: r(tel.verticalSpeed), thr: r(tel.throttle), gear: tel.gearName, pax: tel.passengers, road: tel.roadName, dist: tel.district, step: mission.get().step + '/' + mission.get().steps + ' ' + mission.get().text, warn: live.warn, score: live.score, cars: live.traffic.length, fps: game.engine ? r(game.engine.getFps()) : 0, meshes: st?.scene.getActiveMeshes().length, cpu: r(live.frame) });
});
try {
  await page.waitForFunction(() => window.__SIM__?.ui.get().screen === 'menu', null, { timeout: 20000 });
  if (cfg !== 'menu') {
    const t0 = Date.now(), c = cfg[0] === '@' ? { missionId: cfg.slice(1), category: 'bus', vehicleId: process.env.V ?? 'auto' } : JSON.parse(cfg);
    await page.evaluate((o) => { void window.__SIM__.game.launch(o); }, { time: 'afternoon', weather: 'clear', world: 'kinshasa', missionId: null, ...c });
    await page.waitForFunction(() => ['playing', 'error'].includes(window.__SIM__.ui.get().screen), null, { timeout: 60000 });
    console.log('load', ((Date.now() - t0) / 1000).toFixed(1) + 's', await state());
  }
  for (const s of steps) {
    const [k, a, b] = s.split(':');
    if (k === 'wait') await sleep(+a * 1000);
    else if (k === 'key') { await page.keyboard.down(a); await sleep(+b * 1000); await page.keyboard.up(a); }
    else if (k === 'down') await page.keyboard.down(a);
    else if (k === 'up') await page.keyboard.up(a);
    else if (k === 'tap') { await page.keyboard.down(a); await sleep(70); await page.keyboard.up(a); await sleep(70); }
    else if (k === 'shot') await shot(a);
    else if (k === 'click') { await page.getByRole('button', { name: a, exact: true }).or(page.getByRole('tab', { name: a, exact: true })).first().click({ timeout: 4000 }); await sleep(120); }
    else if (k === 'mode') { await page.evaluate((m) => window.__SIM__.game.session.rig.setMode(m), a); await sleep(700); }
    else if (k === 'tel') console.log(await state());
    else if (k === 'js') console.log(await page.evaluate(s.slice(3)));
  }
} catch (e) { console.log('FAILED', e.message.slice(0, 600), await state().catch(() => '')); }
console.log('errors', errors.length, [...new Set(errors.filter((e) => !e.includes('ERR_ABORTED')))].slice(0, 6).join('\n').slice(0, 3500));
if (process.env.LOGS) console.log(logs.slice(0, 40).join('\n').slice(0, 6000));
await browser.close();
