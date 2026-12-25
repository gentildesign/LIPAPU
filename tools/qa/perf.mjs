// Frames per second of the production build, one session after the other: node tools/qa/perf.mjs quality:config [quality:config ...]
// Run it alone: anything else using the graphics card falsifies the figures.
import { open, sleep } from './browser.mjs';
const CFG = {
  // On the runway of N'Djili, in the air over Gombe, over Paris, in the rain at night, cockpit of the largest aircraft
  runway: { vehicleId: 'narrow', from: 'FZAA', world: 'kinshasa', time: 'afternoon', weather: 'clear', hold: 'ShiftLeft' },
  gombe: { vehicleId: 'trainer', from: 'FZAB', world: 'kinshasa', time: 'afternoon', weather: 'cloudy', start: 'air' },
  paris: { vehicleId: 'narrow', from: 'LFPO', world: 'paris', time: 'sunset', weather: 'cloudy', start: 'air' },
  rain: { vehicleId: 'atr', from: 'FZAB', world: 'kinshasa', time: 'night', weather: 'rain', start: 'stand' },
  liner: { vehicleId: 't300', from: 'FZAA', world: 'kinshasa', time: 'afternoon', weather: 'clear', start: 'stand', view: 'Digit1' },
};
const { preview } = await import('vite'), server = await preview({ logLevel: 'error', preview: { port: 4187 } });
for (const a of process.argv.slice(2)) {
  const [quality, name] = a.split(':'), { hold, view, ...cfg } = CFG[name];
  const { browser, page, errors } = await open({ url: server.resolvedUrls.local[0] + '#debug', width: 1920, height: 1080, settings: { quality, adaptive: false, masterVolume: 0 } });
  await page.waitForFunction(() => window.__SIM__?.ui.get().screen === 'menu', null, { timeout: 30000 });
  const t0 = Date.now(); await page.evaluate((c) => void window.__SIM__.game.launch({ missionId: null, livery: 'nzadi', to: null, start: 'runway', ...c }), cfg);
  await page.waitForFunction(() => window.__SIM__.ui.get().screen === 'playing', null, { timeout: 60000 }); const load = (Date.now() - t0) / 1000;
  if (hold) await page.keyboard.down(hold); if (view) await page.keyboard.press(view); await sleep(+(process.env.WARM ?? 2.5) * 1000);
  const r = await page.evaluate(() => new Promise((done) => { const d = []; let p = performance.now(); const e = p + 5000, f = (t) => { d.push(t - p); p = t; if (t < e) requestAnimationFrame(f); else { d.sort((x, y) => x - y); const E = window.__SIM__.game.stage.scene.getEngine(); done({ gpu: 0, fps: 1000 / (d.reduce((x, y) => x + y, 0) / d.length), low: 1000 / d[Math.floor(d.length * 0.99)] }); } }; requestAnimationFrame(f); }));
  console.log(`${quality.padEnd(7)}${name.padEnd(9)}${r.fps.toFixed(0).padStart(4)} fps   1% slowest ${r.low.toFixed(0).padStart(4)} fps   load ${load.toFixed(1)} s   errors ${errors.length}`);
  await browser.close();
}
await server.close(); process.exit(0);
