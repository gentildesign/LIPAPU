// Photographs the land between the cities, in flight: node tools/qa/lands.mjs <out> <lat,lon,altitude m,heading°[,time[,pitch°]]> …   env: URL, Q, W, VEH, CAM
import { chromium } from 'playwright-core';
import { sleep } from './browser.mjs';
const [out, ...pts] = process.argv.slice(2), E = process.env, W = +(E.W ?? 1120), H = Math.round(W * 0.5625);
await Promise.all(pts.map(async (pt, i) => {
  const [lat, lon, alt, hd, time = 'afternoon', wait = '3'] = pt.split(',');
  const browser = await chromium.launch({ executablePath: E.CHROME_PATH, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--mute-audio'] });
  const ctx = await browser.newContext({ viewport: { width: W, height: H } }), page = await ctx.newPage(), errors = [];
  await ctx.addInitScript((s) => { localStorage.setItem('usim.settings.v1', JSON.stringify(s)); navigator.getGamepads = () => []; }, { quality: E.Q ?? 'low', adaptive: false, renderScale: +(E.RS ?? 0.8), language: E.LANG2 ?? 'fr' });
  page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  const S = (f, a) => page.evaluate(f, a);
  try {
    await page.goto(E.URL ?? 'http://localhost:5173/#debug', { waitUntil: 'load' });
    await page.waitForFunction(() => window.__SIM__?.game && window.__SIM__.ui.get().screen === 'menu', null, { timeout: 60000 });
    await S(([v, lat, lon, alt, hd, t]) => void window.__SIM__.game.launch({ ...window.__SIM__.ui.get().config, missionId: null, vehicleId: v, livery: 'house', from: 'FZAA', to: 'LFPG', world: 'kinshasa', start: 'air', time: t, weather: 'clear' }, { lat, lon, alt, heading: hd * Math.PI / 180, speed: 230, ground: false, fuel: 0 }), [E.VEH ?? 'wide', +lat, +lon, +alt, +hd, time]);
    await page.waitForFunction(() => ['playing', 'error'].includes(window.__SIM__.ui.get().screen), null, { timeout: 90000 });
    if (E.CAM) await S((m) => window.__SIM__.game.session.rig.setMode(m), E.CAM);
    if (E.JS) console.log(i, await S(E.JS));
    await sleep(+wait * 1000);
    const f = `tools/qa/out/${out}_${i}.jpg`;
    await page.screenshot({ path: f, type: 'jpeg', quality: 86, timeout: 60000 });
    console.log(i, f, await S(() => { const { live, tel, game } = window.__SIM__; return JSON.stringify({ err: window.__SIM__.ui.get().error, spot: live.spot && [live.spot.name, live.spot.sub], marks: live.marks.map((m) => m.s.name + ' ' + Math.round(m.d / 1000)), agl: Math.round(tel.agl), towns: game.session.earth.backdrop.towns.length, blocks: game.session.earth.backdrop.blocks.made.size }); }));
  } catch (e) { console.log(i, 'ÉCHEC', e.message.slice(0, 200)); }
  if (errors.length) console.log(i, 'erreurs', [...new Set(errors)].slice(0, 3).join(' | ').slice(0, 900));
  await browser.close();
}));
