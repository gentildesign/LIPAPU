// Renders the pictures used by the menus from the game itself, two at a time: node tools/ui-images.mjs vehicles [id,id] | cities [id,id]
// Needs the dev server (npm run dev). Output: public/ui/<id>.webp
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { open, sleep } from './qa/browser.mjs';

const OUT = path.resolve('public/ui');
fs.mkdirSync(OUT, { recursive: true });
const [kind, list] = process.argv.slice(2);
// Livery, stand, distance in aircraft sizes, azimuth, camera height in sizes
const V = { trainer: ['ecole'], twin: ['prive'], utility: ['rdc'], atr: ['nzadi'], bizjet: ['prive'], regional: ['collines'], narrow: ['nzadi'], n800: ['savanna'], wide: ['lola'], x900: ['hexagone'], d9: ['abyssinia'], t300: ['hexagone'], cargo: ['fret'], falcon: ['house'], raptor: ['house'], viper: ['house'] };
// Hour, landmark, distance, azimuth in degrees, camera height, height looked at
const C = {
  kinshasa: ['afternoon', 'echangeur', 430, 128, 150, 95], paris: ['afternoon', 'eiffel', 800, 150, 190, 130], addis: ['morning', 'cbe', 760, 200, 190, 90], kigali: ['afternoon', 'kcc', 330, 160, 80, 24],
  nairobi: ['afternoon', 'kicc', 520, 130, 170, 62], lubumbashi: ['afternoon', 'terril', 760, 40, 150, 55], goma: ['morning', 'cathedrale', 1500, 180, 300, 260], mbujimayi: ['afternoon', 'cathedrale', 210, 100, 62, 14], matadi: ['afternoon', 'pont', 620, 80, 120, 60],
};
const ids = list ? list.split(',') : Object.keys(kind === 'vehicles' ? V : C), queue = [...ids];
const put = async (page, id, w, h) => {
  const b = await page.screenshot({ type: 'png', timeout: 120000 }), f = path.join(OUT, id + '.webp');
  await sharp(b).resize(w, h, { fit: 'cover' }).modulate({ brightness: 1.04 }).webp({ quality: 80 }).toFile(f);
  console.log(id, Math.round(fs.statSync(f).size / 1024) + ' KB');
};
const one = async (id) => {
  const car = kind === 'vehicles', c = C[id], q = car ? `m=${id}&l=${V[id][0]}&t=afternoon&n1=0.3` : `c=${id}&t=${c[0]}&life=1`;
  const { browser, page } = await open({ url: `http://localhost:5173/dev/showroom.html?${q}`, width: 1280, height: 640, settings: { quality: 'high', adaptive: false } });
  try {
    await page.waitForFunction(() => window.__SIM__?.world, null, { timeout: 60000 });
    await page.evaluate(([car, c]) => {
      const S = window.__SIM__, m = car ? null : S.world.landmarks.find((l) => l.id === c[1]) ?? { ...S.world[c[1]] };
      if (car) { const z = S.model.size; S.orbit(z * 1.55 + 2, 0.72, z * 0.16 + 1, z * 0.03); S.cam.fov = 0.62; return; }
      const a = (c[3] * Math.PI) / 180, g = Math.max(0, S.earth.ground(m.x, m.z)), k = S.cam;
      k.x = m.x + Math.sin(a) * c[2]; k.z = m.z + Math.cos(a) * c[2]; k.y = Math.max(g + c[4], S.earth.ground(k.x, k.z) + 12); k.h = a + Math.PI; k.p = Math.atan2(k.y - g - c[5], c[2]); k.fov = 0.72;
    }, [car, c]);
    await sleep(500);
    // The town is built a little at each frame: without a graphics card that takes minutes, so it is all built here at once
    if (!car) await page.evaluate(async () => { const { world: w, cam: c } = window.__SIM__; for (let t = performance.now(), calm = 0; performance.now() - t < 120000 && calm < 6; ) { for (const b = performance.now(); performance.now() - b < 500; ) { w.update(c.x, c.z, c.y, 60); if (w.settled()) { calm++; break; } calm = 0; } await new Promise((r) => setTimeout(r, 5)); } });
    await page.waitForFunction(() => window.__SIM__.world.settled(), null, { timeout: 15000 }).catch(() => 0);
    await sleep(car ? 1200 : 20000);
    await put(page, id, car ? 640 : 1280, car ? 320 : 640);
  } catch (e) { console.log('FAILED', id, e.message.slice(0, 200)); }
  await browser.close();
};
await Promise.all([1, 2].map(async () => { for (let id; (id = queue.shift()); ) await one(id); }));
process.exit(0);
