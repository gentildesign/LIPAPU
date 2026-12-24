// Pictures of every menu screen: node tools/qa/tour.mjs [width] [height] [touch]
import path from 'node:path';
import sharp from 'sharp';
import { open, OUT, sleep } from './browser.mjs';
const [w = 1600, h = 900, touch] = process.argv.slice(2), W = +w, H = +h, tag = touch ? 'm' : 'd';
const { browser, page, errors } = await open({ width: W, height: H, touch: !!touch, settings: { quality: process.env.Q ?? 'medium', adaptive: false, masterVolume: 0 } }), cells = [];
const press = (l) => (touch ? l.tap() : l.click()), snap = async (n) => { cells.push({ n, b: await page.screenshot({ type: 'jpeg', quality: 88 }) }); };
try {
  await page.waitForFunction(() => window.__SIM__?.ui.get().screen === 'menu', null, { timeout: 40000 });
  await sleep(400); await snap('loading');
  const ok = await page.waitForFunction(() => window.__SIM__.ui.get().ready, null, { timeout: 40000 }).then(() => 1, () => 0);
  if (!ok) console.log('menu background never ready');
  await sleep(2600); await snap('home');
  const tab = async (t, ms = 1500) => { await page.evaluate((t) => window.__SIM__.ui.set({ tab: t }), t); await sleep(ms); };
  await page.evaluate(() => window.__SIM__.ui.set((s) => ({ tab: 'plan', config: { ...s.config, missionId: null, from: 'FZAA', to: 'LFPG', vehicleId: 'wide' } })));
  await sleep(2500); await snap('plan');
  await press(page.locator('.end.to')); await sleep(900); await snap('pick');
  await press(page.locator('.item').nth(2)); await sleep(1500); await snap('plan2');
  await tab('airports', 3000); await snap('airports');
  await page.evaluate(() => window.__SIM__.ui.set({ look: 'HKJK' })); await sleep(900); await snap('airport2');
  await tab('hangar', 3600); await snap('hangar');
  await press(page.locator('.switch button').nth(1)); await sleep(900); await snap('liveries');
  await tab('missions', 1800); await snap('missions');
  await tab('profile', 700); await snap('profile');
  await tab('settings', 700); await snap('settings');
} catch (e) { console.log('FAILED', e.message.slice(0, 400)); }
console.log([...new Set(errors)].slice(0, 8).join('\n').slice(0, 2500) || 'no error');
await browser.close();
const cw = Math.min(W, 960), ch = Math.round((cw * H) / W), cols = 2;
for (let p = 0; p * 4 < cells.length; p++) {
  const part = cells.slice(p * 4, p * 4 + 4);
  await sharp({ create: { width: cols * cw, height: Math.ceil(part.length / cols) * ch, channels: 3, background: '#111' } }).composite(await Promise.all(part.map(async (c, i) => ({ input: await sharp(c.b).resize(cw, ch).toBuffer(), left: (i % cols) * cw, top: Math.floor(i / cols) * ch })))).jpeg({ quality: 86 }).toFile(path.join(OUT, `tour_${tag}${p}.jpg`));
  console.log(`tour_${tag}${p}:`, part.map((c) => c.n).join(', '));
}
process.exit(0);
