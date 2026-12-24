// Every camera, the map and the radio panel in one real flight: node tools/qa/cams.mjs <out> <aircraft> [from] [to] [start] [time] [weather]
import { open, sleep } from './browser.mjs';
import sharp from 'sharp';
const [out = 'cams', vehicleId = 'narrow', from = 'FZAA', to = 'FCBB', start = 'air', time = 'afternoon', weather = 'clear'] = process.argv.slice(2);
const { browser, page, errors } = await open({ url: process.env.URL ?? 'http://localhost:5173/#debug', width: 1280, height: 720, settings: { quality: process.env.Q ?? 'high', adaptive: false, assist: 'beginner', masterVolume: 0 } });
const shots = [], snap = async (n) => shots.push({ n, b: await page.screenshot({ type: 'jpeg', quality: 90 }) }), tap = async (k) => { await page.keyboard.down(k); await sleep(80); await page.keyboard.up(k); };
try {
  await page.waitForFunction(() => window.__SIM__?.ui.get().screen === 'menu', null, { timeout: 40000 });
  // A pilot with every aircraft unlocked
  await page.evaluate((o) => { window.__SIM__.save.set({ xp: 900000 }); void window.__SIM__.game.launch(o); }, { vehicleId, livery: null, from, to, world: 'kinshasa', time, weather, missionId: null, start });
  await page.waitForFunction(() => ['playing', 'error'].includes(window.__SIM__.ui.get().screen), null, { timeout: 60000 });
  await sleep(2500);
  for (let i = 1; i <= 7; i++) { await tap('Digit' + i); await sleep(1300); const m = await page.evaluate(() => window.__SIM__.game.session.rig.mode); await snap(i + ' ' + m); }
  await tap('Digit3'); await sleep(500);
  await tap('KeyK'); await sleep(900); await snap('radio'); await tap('KeyK'); await sleep(300);
  await tap('KeyM'); await sleep(1500); await snap('map'); await tap('KeyM');
  console.log(out, vehicleId, shots.map((s) => s.n).join(', '), await page.evaluate(() => { const t = window.__SIM__.tel; return `${Math.round(t.ias * 1.944)} kt, ${Math.round(t.agl * 3.28)} ft, fps ${Math.round(window.__SIM__.game.engine.getFps())}`; }));
} catch (e) { console.log('FAILED', out, e.message.slice(0, 400)); }
await browser.close();
if (shots.length) await sharp({ create: { width: 3 * 800, height: Math.ceil(shots.length / 3) * 450, channels: 3, background: '#000' } }).composite(await Promise.all(shots.map(async (s, i) => ({ input: await sharp(s.b).resize(800, 450).toBuffer(), left: (i % 3) * 800, top: Math.floor(i / 3) * 450 })))).jpeg({ quality: 88 }).toFile(`tools/qa/out/${out}.jpg`);
console.log([...new Set(errors.filter((e) => !e.includes('ERR_ABORTED')))].slice(0, 5).join('\n') || 'no error');
process.exit(0);
