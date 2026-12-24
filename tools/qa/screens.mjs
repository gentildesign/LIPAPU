// Pictures of the loading, results and small-window screens, plus menu use by keyboard alone: node tools/qa/screens.mjs
import { open, sleep } from './browser.mjs';
const S = () => window.__SIM__;
const run = async (name, w, h, touch) => {
  const { browser, page, errors } = await open({ width: w, height: h, touch, settings: { quality: 'medium', adaptive: false, masterVolume: 0 } });
  const shot = (n) => page.screenshot({ path: `tools/qa/out/${name}_${n}.jpg`, type: 'jpeg', quality: 86 });
  await page.waitForFunction(() => window.__SIM__?.ui.get().screen === 'menu', null, { timeout: 40000 });
  if (touch) await page.touchscreen.tap(w * 0.7, h * 0.5);
  await page.evaluate(() => void window.__SIM__.game.launch({ category: 'fighter', vehicleId: 'falcon', missionId: 'jet-first', world: 'kinshasa', time: 'morning', weather: 'clear', start: 'ground' }));
  await sleep(700); await shot('load');
  await page.waitForFunction(() => window.__SIM__.ui.get().screen === 'playing', null, { timeout: 60000 });
  await sleep(1500); await shot('play');
  await page.evaluate(() => window.__SIM__.game.session.finish(true, 'Mission complete', 0.1));
  await page.waitForFunction(() => window.__SIM__.ui.get().screen === 'results', null, { timeout: 8000 });
  await sleep(900); await shot('end');
  await browser.close();
  return `${name}: errors ${errors.length} ${errors.slice(0, 2).join(' ').slice(0, 300)}`;
};
const keys = async () => {
  const { browser, page, errors } = await open({ width: 1366, height: 768, settings: { quality: 'low', adaptive: false, masterVolume: 0 } }), L = [];
  await page.waitForFunction(() => window.__SIM__?.ui.get().screen === 'menu', null, { timeout: 40000 });
  await sleep(500);
  const st = () => page.evaluate(() => { const a = document.activeElement, u = window.__SIM__.ui.get(); return `${u.screen}/${u.tab ?? u.page ?? ''} focus="${(a?.innerText || a?.getAttribute?.('aria-label') || a?.tagName || '').replace(/\s+/g, ' ').slice(0, 44)}" cfg=${u.config.vehicleId},${u.config.time},${u.config.weather}`; });
  const press = async (k, n = 1) => { for (let i = 0; i < n; i++) { await page.keyboard.press(k); await sleep(110); } L.push(`${k}x${n}: ${await st()}`); };
  L.push('start: ' + await st());
  await press('ArrowDown'); await press('Enter'); await press('ArrowDown', 2); await press('ArrowDown', 3); await press('ArrowRight'); await press('ArrowDown'); await press('ArrowRight', 2); await press('KeyE'); await press('KeyE', 5); await press('ArrowDown', 2); await press('ArrowRight'); await press('Escape'); await press('KeyE'); 
  await browser.close();
  return L.join('\n') + `\nkeys: errors ${errors.length}`;
};
void S;
for (const r of await Promise.allSettled([run('d', 1600, 900, false), run('m', 844, 390, true), keys()])) console.log(r.status === 'fulfilled' ? r.value : 'FAILED ' + r.reason.message.slice(0, 400));
process.exit(0);
