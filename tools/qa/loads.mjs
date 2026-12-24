// Loading time of every start: node tools/qa/loads.mjs <part 0-2> [quality]     (dev server)
import { open } from './browser.mjs';
const [part = '0', quality = 'medium'] = process.argv.slice(2);
const A = ['FZAA', 'FZAB', 'FCBB', 'LFPG', 'LFPO', 'HAAB', 'HRYR', 'HKJK', 'HKNW', 'FZQA', 'FZNA', 'FZWA', 'FZAM'], L = [];
for (const a of A) for (const start of ['runway', 'stand', 'air', 'final']) L.push([a, start]);
const { browser, page, errors } = await open({ url: 'http://localhost:5173/#debug', width: 960, height: 540, settings: { quality, adaptive: false, masterVolume: 0 } });
await page.waitForFunction(() => window.__SIM__?.ui.get().screen === 'menu', null, { timeout: 40000 });
let worst = 0; const slow = [];
for (const [from, start] of L.filter((_, i) => i % 3 === +part)) {
  const t = Date.now();
  await page.evaluate((c) => void window.__SIM__.game.launch({ vehicleId: 'twin', livery: null, to: null, world: 'kinshasa', time: 'afternoon', weather: 'clear', missionId: null, ...c }), { from, start });
  await page.waitForFunction(() => ['playing', 'error'].includes(window.__SIM__.ui.get().screen), null, { timeout: 60000 });
  const s = (Date.now() - t) / 1000, scr = await page.evaluate(() => window.__SIM__.ui.get().screen); worst = Math.max(worst, s); if (s > 15 || scr !== 'playing') slow.push(`${from} ${start} ${s.toFixed(1)} s ${scr}`);
}
console.log(`part ${part}: worst ${worst.toFixed(1)} s, slow: ${slow.join(', ') || 'none'}, errors ${errors.filter((e) => !e.includes('ERR_ABORTED')).slice(0, 3).join(' | ') || 0}`);
await browser.close(); process.exit(0);
