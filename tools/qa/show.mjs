// Model review: node tools/qa/show.mjs <aircraft id|crowd> "query" view ...
// view = name:dist,az,camY,targetY | name:eye,yaw,pitch,fov | name:cabin,along,yaw,pitch | name:wing | name:gear
import { open, sleep } from './browser.mjs';
const [m, query, ...views] = process.argv.slice(2);
const { browser, page, errors, shot } = await open({ url: `http://localhost:5173/dev/showroom.html?m=${m}&${query}`, settings: { quality: process.env.Q ?? 'high', adaptive: false } });
try {
  await page.waitForFunction(() => window.__SIM__?.world, null, { timeout: 60000 });
  await page.evaluate(() => window.__SIM__.orbit(40, 0.6, 6, 2));
  await page.waitForFunction(() => window.__SIM__.world.settled(), null, { timeout: 14000 }).catch(() => 0);
  for (const v of views) {
    const [name, c] = v.split(':'), a = c.split(',');
    await page.evaluate((q) => { const S = window.__SIM__, n = q.slice(1).map(Number); if (q[0] === 'eye') S.eye(...n); else if (q[0] === 'cabin') S.cabin(...n); else if (q[0] === 'wing' || q[0] === 'gear') S.look(q[0]); else S.orbit(...q.map(Number)); }, a);
    await sleep(+(process.env.WAIT ?? 1100));
    await shot(`${m}_${name}`);
  }
  console.log(m, await page.evaluate(() => { const s = window.__SIM__; return JSON.stringify({ fps: +s.engine.getFps().toFixed(0), tris: Math.round(s.st.scene.getActiveIndices() / 3000) + 'k', model: s.model ? Math.round(s.model.root.getChildMeshes().reduce((q, x) => q + x.getTotalIndices() / 3, 0)) : 0, parts: s.model?.root.getChildMeshes().length }); }));
} catch (e) { console.log('FAILED', m, e.message); }
console.log('errors', [...new Set(errors.filter((e) => !e.includes('ERR_ABORTED')))].slice(0, 6).join('\n').slice(0, 3000));
await browser.close();
