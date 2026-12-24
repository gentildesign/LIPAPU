// Photographs an airport in a real session, with its parked aircraft and vehicles: node tools/qa/ramp.mjs <out> <ICAO> <aircraft> [to] [time]
import { open, sleep } from './browser.mjs';
import sharp from 'sharp';
import fs from 'node:fs';
const [out = 'ramp', from = 'FZAA', vehicleId = 'narrow', to = 'FZAA', time = 'afternoon'] = process.argv.slice(2);
const { browser, page, errors } = await open({ url: 'http://localhost:5173/', width: 960, height: 540, settings: { quality: process.env.Q ?? 'high', adaptive: false, assist: 'beginner' } });
const shots = [];
try {
  await page.waitForFunction(() => window.__SIM__?.ui.get().screen === 'menu', null, { timeout: 25000 });
  await page.evaluate((o) => { void window.__SIM__.game.launch(o); }, { vehicleId, livery: null, from, to, world: 'kinshasa', time, weather: 'clear', missionId: null, start: 'stand' });
  await page.waitForFunction(() => ['playing', 'error'].includes(window.__SIM__.ui.get().screen), null, { timeout: 60000 });
  await sleep(1500);
  // [right, up, back, look right, look up] in the frame of the parked aircraft; the first one is the normal game view
  if (process.env.JS) console.log(await page.evaluate(process.env.JS));
  const views = process.env.VIEWS ? JSON.parse(process.env.VIEWS) : [null, [70, 26, 70, 0, 4], [-110, 45, 60, 20, 4], [0, 120, 190, 0, 0], [0, 60, -170, 0, 6], [220, 70, 40, 0, 0], [30, 5, -60, -60, 8], [-260, 110, 260, 0, 0], [0, 260, 420, 0, 0]];
  for (const v of views) {
    await page.evaluate((v) => {
      const S = window.__SIM__, st = S.game.stage.scene, c = st.activeCamera, t = S.tel;
      if (window.__cam) st.onBeforeCameraRenderObservable.remove(window.__cam);
      window.__cam = null;
      if (!v) return;
      const s = Math.sin(t.heading), k = Math.cos(t.heading), [r, u, b, lr, lu] = v, P = [t.x + k * r - s * b, t.y + u, t.z - s * r - k * b], L = [t.x + k * lr, t.y + lu, t.z - s * lr];
      const V = c.position.constructor;
      window.__cam = st.onBeforeRenderObservable.add(() => { c.position.set(...P); c.setTarget(new V(...L)); c.fov = 0.85; });
    }, v);
    await sleep(700);
    shots.push(await page.screenshot({ type: 'png' }));
  }
} catch (e) { console.log('FAILED', e.message.slice(0, 400)); }
await browser.close();
fs.mkdirSync('tools/qa/out', { recursive: true });
if (shots.length) await sharp({ create: { width: 3 * 800, height: Math.ceil(shots.length / 3) * 450, channels: 3, background: '#000' } }).composite(await Promise.all(shots.map(async (b, i) => ({ input: await sharp(b).resize(800, 450).toBuffer(), left: (i % 3) * 800, top: Math.floor(i / 3) * 450 })))).jpeg({ quality: 86 }).toFile(`tools/qa/out/${out}.jpg`);
console.log(out, shots.length, 'images', errors.length ? [...new Set(errors.filter((e) => !e.includes('ERR_ABORTED')))].slice(0, 5).join('\n') : 'no error');
process.exit(0);
