// Pictures for the README: node tools/qa/captures.mjs
import sharp from 'sharp';
import { open, sleep } from './browser.mjs';
const go = async (name, cfg, keys, wait = 2500) => {
  const { browser, page, errors } = await open({ url: 'http://localhost:5173/#debug', width: 1600, height: 900, settings: { quality: 'ultra', adaptive: false, assist: 'beginner', masterVolume: 0 } });
  await page.waitForFunction(() => window.__SIM__?.ui.get().screen === 'menu', null, { timeout: 40000 });
  if (cfg) { await page.evaluate((c) => void window.__SIM__.game.launch({ livery: null, to: null, world: 'kinshasa', time: 'afternoon', weather: 'clear', missionId: null, ...c }), cfg); await page.waitForFunction(() => window.__SIM__.ui.get().screen === 'playing', null, { timeout: 60000 }); }
  await sleep(wait);
  for (const [k, w, n] of keys) { if (k) await page.keyboard.press(k, { delay: 80 }); await sleep(w); if (n) await sharp(await page.screenshot({ type: 'png' })).jpeg({ quality: 82 }).toFile(`tools/qa/out/cap_${n}.jpg`); }
  console.log(name, errors.length ? errors.slice(0, 2).join(' | ') : 'ok'); await browser.close();
};
await Promise.all([
  go('city', { vehicleId: 'atr', livery: 'nzadi', from: 'FZAB', start: 'final' }, [['Digit7', 1500, 'free1'], ['Digit3', 2500, 'chase1'], ['Digit6', 2500, 'cine1']], 1500),
  go('deck', { vehicleId: 'x900', livery: 'nzadi', from: 'FZAB', to: 'FCBB', start: 'air', time: 'sunset' }, [['Digit1', 2500, 'deck'], ['Digit7', 1500, 'free2'], ['Digit4', 1500, 'wing']]),
  go('menu', null, [[null, 6000, 'menu']], 4000),
]);
process.exit(0);
