// Contact sheet of several aircraft, three browsers at a time: node tools/qa/sheet.mjs <out name> id,id,... "query" view view ...
// Views as in show.mjs; "auto" distances: name:orbit,<azimuth>,<height share> uses the size of the aircraft.
import path from 'node:path';
import sharp from 'sharp';
import { open, OUT, sleep } from './browser.mjs';
const [name, list, query, ...views] = process.argv.slice(2), ids = list.split(','), W = +(process.env.W ?? 800), H = Math.round(W * 0.5625), wait = +(process.env.WAIT ?? 700), cells = [], bad = [];
const one = async (id, row) => {
  const { browser, page, errors } = await open({ url: `http://localhost:5173/dev/showroom.html?m=${id}&${query}`, width: W, height: H, settings: { quality: process.env.Q ?? 'medium', adaptive: false } });
  try {
    await page.waitForFunction(() => window.__SIM__?.world, null, { timeout: 60000 });
    for (const [col, v] of views.entries()) {
      const a = v.split(':')[1].split(',');
      await page.evaluate((q) => { const S = window.__SIM__, n = q.slice(1).map(Number); if (q[0] === 'eye') S.eye(...n); else if (q[0] === 'cabin') S.cabin(...n); else if (q[0] === 'wing' || q[0] === 'gear') S.look(q[0]); else if (q[0] === 'orbit') { const z = S.model.size; S.orbit(z * (n[2] || 2.0) + 2, n[0], z * n[1] + 0.8, z * 0.02); } else S.orbit(...q.map(Number)); }, a);
      if (!col) await page.waitForFunction(() => window.__SIM__.world.settled(), null, { timeout: 9000 }).catch(() => 0);
      await sleep(wait);
      cells.push({ input: await page.screenshot({ type: 'jpeg', quality: 88 }), left: col * W, top: row * H });
    }
  } catch (e) { bad.push(id + ': ' + e.message.slice(0, 200)); }
  for (const e of new Set(errors)) if (!/ERR_ABORTED|404/.test(e)) bad.push(id + ': ' + e.slice(0, 300));
  await browser.close();
};
const queue = ids.map((id, i) => [id, i]);
await Promise.all(Array.from({ length: Math.min(3, ids.length) }, async () => { for (let q; (q = queue.shift()); ) await one(...q); }));
await sharp({ create: { width: views.length * W, height: ids.length * H, channels: 3, background: '#111' } }).composite(cells).jpeg({ quality: 86 }).toFile(path.join(OUT, name + '.jpg'));
console.log(name, cells.length, 'images', bad.length ? '\n' + bad.join('\n') : 'no error');
