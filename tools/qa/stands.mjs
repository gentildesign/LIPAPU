// Checks the parking of every airport: node tools/qa/stands.mjs [city,city]. For three wingspans and every runway end:
// is there a stand the taxiways reach, how much room do the wings have on the way, how far is it.
import { open, sleep } from './browser.mjs';
const list = (process.argv[2] ?? 'kinshasa,paris,addis,kigali,nairobi,lubumbashi,goma,mbujimayi,matadi').split(',');
let bad = 0;
const one = async (city) => {
  const { browser, page, errors } = await open({ url: `http://localhost:5173/dev/showroom.html?c=${city}&t=noon`, width: 320, height: 180, settings: { quality: 'low', adaptive: false } });
  try {
    await page.waitForFunction(() => window.__SIM__?.world, null, { timeout: 70000 });
    await sleep(300);
    const rows = await page.evaluate(() => window.__SIM__.world.airports.flatMap((a) => {
      const t0 = performance.now(), out = [];
      for (const span of [11, 36, 60]) for (const e of a.ends) {
        if (span > 40 && a.def.runways[0].width < 40) continue;
        const s = Math.sin(e.heading), c = Math.cos(e.heading), i = a.bestStand(e.x, e.z, span, a.waysIn(e.x + s * Math.min(1300, e.length * 0.7), e.z + c * Math.min(1300, e.length * 0.7), e.heading)), o = a.bestStand(e.x + s * 45, e.z + c * 45, span, (q) => a.taxiRoute(q.x - Math.sin(q.heading) * 60, q.z - Math.cos(q.heading) * 60, e));
        const txt = (b) => (b ? `${Math.round(a.room(b.way))} m room, ${(b.way.reduce((l, p, k) => l + (k ? Math.hypot(p.x - b.way[k - 1].x, p.z - b.way[k - 1].z) : 0), 0) / 1000).toFixed(1)} km` : 'NONE'), ok = !!i && !!o && a.room(i.way) > span * 0.5 && a.room(o.way) > span * 0.5;
        out.push([ok, `${a.def.icao} span ${span} runway ${e.name}: in ${txt(i)}; out ${txt(o)}`]);
      }
      out.push([true, `${a.def.icao}: ${a.stands.length} stands, checked in ${Math.round(performance.now() - t0)} ms`]);
      return out;
    }));
    for (const [ok, t] of rows) { if (!ok) bad++; if (!ok || /stands/.test(t)) console.log(ok ? '    ' : 'TIGHT', t); }
    if (errors.length) console.log(city, 'errors', [...new Set(errors)].slice(0, 3).join(' | ').slice(0, 500));
  } catch (e) { bad++; console.log('FAILED', city, e.message.slice(0, 300)); }
  await browser.close();
};
await Promise.all([1, 2, 3].map(async () => { for (let c; (c = list.shift()); ) await one(c); }));
console.log(bad ? `${bad} to look at` : 'every runway end has a clear way in and out');
process.exit(0);
