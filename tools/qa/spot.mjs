// Looks straight at one point of a city and lists what is solid around it: node tools/qa/spot.mjs <city> <x> <z> [radius] [height] [out name]
import { open, sleep } from './browser.mjs';
const [city, X, Z, R = 60, H = 190, name = 'spot'] = process.argv.slice(2);
const { browser, page, shot } = await open({ url: `http://localhost:5173/dev/showroom.html?c=${city}&t=afternoon`, width: 1280, height: 720, settings: { quality: 'medium', adaptive: false } });
await page.waitForFunction(() => window.__SIM__?.world, null, { timeout: 60000 });
await page.evaluate(([x, z, h]) => { const S = window.__SIM__, c = S.cam; c.x = x; c.z = z - h * 0.84; c.y = S.earth.ground(x, z) + h; c.h = 0; c.p = 0.87; c.fov = 0.8; }, [+X, +Z, +H]);
await sleep(800);
await page.waitForFunction(() => window.__SIM__.world.settled(), null, { timeout: 15000 }).catch(() => 0);
await sleep(1200);
await shot(name);
console.log(await page.evaluate(([x, z, r]) => {
  const w = window.__SIM__.world, out = [], q = (v) => Math.round(v);
  for (const s of w.solids ?? []) if (Math.hypot(s.x - x, s.z - z) < r + Math.max(s.w, s.d) / 2) out.push(`solid  dx ${q(s.x - x)} dz ${q(s.z - z)}  ${q(s.w)} x ${q(s.d)} x ${q(s.h)} m`);
  for (const k of Object.keys(w)) if (w[k]?.forNear) w[k].forNear(x, z, r, (b) => out.push(`building dx ${q(b.x - x)} dz ${q(b.z - z)}  ${q(b.w)} x ${q(b.d)} m, ${b.lv} floors`));
  return out.slice(0, 40).join('\n') || 'nothing solid';
}, [+X, +Z, +R]));
await browser.close();
process.exit(0);
