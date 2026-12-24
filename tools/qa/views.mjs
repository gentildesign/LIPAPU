// Static views of the world for visual review: node tools/qa/views.mjs "t=afternoon&w=clear" name:x,y,z,heading,pitch ...
import { open, sleep } from './browser.mjs';
const [query = '', ...views] = process.argv.slice(2);
const { browser, page, logs, errors, shot } = await open({ url: `http://localhost:5173/dev/viewer.html?${query}`, settings: { quality: process.env.Q ?? 'high', adaptive: false } });
try {
  await page.waitForFunction(() => window.__SIM__?.world, null, { timeout: 25000 });
  for (const v of views) {
    const [name, c] = v.split(':'), [x, y, z, h, p] = c.split(',').map(Number);
    await page.evaluate((o) => Object.assign(window.__SIM__.cam, o), { x, y, z, h, p });
    await page.waitForFunction(() => window.__SIM__.world.settled(), null, { timeout: 14000 }).catch(() => errors.push('not settled: ' + name));
    await sleep(1300);
    await shot(name);
    console.log(name, await page.evaluate(() => { const { st, engine, world } = window.__SIM__; return JSON.stringify({ fps: +engine.getFps().toFixed(0), meshes: st.scene.getActiveMeshes().length, tris: Math.round(st.scene.getActiveIndices() / 3000) + 'k', bld: world.buildings.buildingsLoaded, ground: +world.height(st.camera.position.x, st.camera.position.z).toFixed(1), gpu: engine.getGlInfo?.().renderer }); }));
  }
} catch (e) { console.log('FAILED', e.message); }
console.log('errors', errors.length, [...new Set(errors.filter((e) => !e.includes('ERR_ABORTED')))].slice(0, 8).join('\n').slice(0, 4000));
if (process.env.LOGS) console.log(logs.slice(0, 40).join('\n').slice(0, 6000));
await browser.close();
