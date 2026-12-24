// Drives the touch controls with real touch events on a phone-sized page: node tools/qa/touch.mjs
import { open, sleep } from './browser.mjs';
const launch = async (cfg) => {
  const o = await open({ width: 844, height: 390, touch: true, settings: { quality: 'low', adaptive: false, masterVolume: 0, language: 'en' } });
  await o.page.waitForFunction(() => window.__SIM__?.ui.get().screen === 'menu', null, { timeout: 40000 });
  await o.page.touchscreen.tap(600, 200);
  await o.page.evaluate((c) => void window.__SIM__.game.launch(c), cfg);
  await o.page.waitForFunction(() => window.__SIM__.ui.get().screen === 'playing', null, { timeout: 60000 });
  await sleep(700);
  const cdp = await o.page.context().newCDPSession(o.page), pts = new Map();
  const send = (type) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: [...pts.values()] });
  const box = async (sel) => { const b = await o.page.locator(sel).first().boundingBox({ timeout: 1500 }); if (!b) throw new Error('no ' + sel); return b; };
  const F = {
    ...o,
    down: async (id, sel, fx = 0.5, fy = 0.5) => { const b = await box(sel); pts.set(id, { x: b.x + b.width * fx, y: b.y + b.height * fy, id }); await send('touchStart'); },
    move: async (id, dx, dy) => { const p = pts.get(id); p.x += dx; p.y += dy; await send('touchMove'); },
    up: async (id) => { pts.delete(id); await send('touchEnd'); },
    tap: async (label) => { const b = await box(`[aria-label="${label}"]`); pts.set(9, { x: b.x + b.width / 2, y: b.y + b.height / 2, id: 9 }); await send('touchStart'); await sleep(70); pts.delete(9); await send('touchEnd'); await sleep(250); },
    t: () => o.page.evaluate(() => { const s = window.__SIM__, t = s.tel; return { kmh: +(t.speed * 3.6).toFixed(1), h: +(t.heading * 57.3).toFixed(1), thr: +t.throttle.toFixed(2), pitch: +(t.pitch * 57.3).toFixed(1), roll: +(t.roll * 57.3).toFixed(1), gear: t.gear, flaps: t.flaps, pb: t.parkingBrake, ap: s.game.session?.auto.on, lights: t.lights, cam: s.ui.get().camera, map: s.ui.get().map, dev: s.input.ui.get().lastDevice }; }),
    shot: (n) => o.page.screenshot({ path: `tools/qa/out/${n}.jpg`, type: 'jpeg', quality: 86 }),
  };
  return F;
};
const ground = async () => {
  const p = await launch({ vehicleId: 'narrow', livery: 'nzadi', from: 'FZAA', to: 'FCBB', world: 'kinshasa', time: 'afternoon', weather: 'clear', missionId: null, start: 'runway' });
  const L = [['start', await p.t()]];
  await p.shot('t_ground');
  try { await p.tap('Parking brake'); } catch (e) { L.push(['MISSING', 'Parking brake ' + e.message.slice(0, 120)]); }
  await p.down(2, '.lever', 0.5, 0.8); await p.move(2, 0, -190); await sleep(5000); await p.up(2); L.push(['full power 5 s', await p.t()]);
  for (const b of ['Next camera']) { try { await p.tap(b); } catch (e) { L.push(['MISSING', b + ' ' + e.message.slice(0, 160)]); } }
  L.push(['buttons', await p.t()]);
  await p.tap('More controls'); await p.shot('t_more'); const l0 = (await p.t()).lights; await p.tap('Lights'); L.push(['lights', l0 + ' > ' + (await p.t()).lights]); await p.tap('More controls');
  await p.tap('Open the map'); await sleep(600); L.push(['map', await p.t()]); await p.shot('t_map'); await p.tap('Close the map');
  await p.tap('Pause'); await sleep(300); L.push(['pause', await p.page.evaluate(() => window.__SIM__.ui.get().screen)]);
  return { L, labels: await p.page.evaluate(() => [...document.querySelectorAll('.touch [aria-label]')].map((e) => e.getAttribute('aria-label'))), errors: p.errors, close: () => p.browser.close() };
};
const air = async () => {
  const p = await launch({ vehicleId: 'narrow', livery: 'nzadi', from: 'FZAA', to: 'FCBB', world: 'kinshasa', time: 'afternoon', weather: 'clear', missionId: null, start: 'air' });
  const L = [['start', await p.t()]];
  await p.down(1, '.stick'); await p.move(1, 34, 0); await sleep(900); L.push(['stick right', await p.t()]); await p.shot('t_air');
  await p.move(1, -34, 30); await sleep(900); L.push(['stick back', await p.t()]); await p.up(1);
  await p.down(2, '.lever', 0.5, 0.5); await p.move(2, 0, 90); await sleep(900); L.push(['lever low', await p.t()]);
  await p.move(2, 0, -190); await sleep(900); L.push(['lever high', await p.t()]); await p.up(2);
  for (const b of ['Landing gear', 'Flaps extend', 'Autopilot']) { try { await p.tap(b); } catch (e) { L.push(['MISSING', b + ' ' + e.message.slice(0, 160)]); } }
  await sleep(500); L.push(['buttons', await p.t()]);
  return { L, labels: await p.page.evaluate(() => [...document.querySelectorAll('.touch [aria-label]')].map((e) => e.getAttribute('aria-label'))), errors: p.errors, close: () => p.browser.close() };
};
for (const r of await Promise.allSettled([ground(), air()])) { if (r.status === 'rejected') { console.log('FAILED', r.reason.message); continue; } for (const l of r.value.L) console.log(l[0].padEnd(20), JSON.stringify(l[1])); console.log(r.value.labels.join(' | ')); console.log('errors', r.value.errors?.length ?? '?', [...new Set(r.value.errors ?? [])].slice(0, 3).join(' | ').slice(0, 500)); await r.value.close(); }
process.exit(0);
