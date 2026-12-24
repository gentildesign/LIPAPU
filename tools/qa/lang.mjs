// Every screen in one language: pictures, clipped texts and words of the other language. node tools/qa/lang.mjs fr|en d|m
import { open, sleep } from './browser.mjs';
const [lang = 'fr', dev = 'd'] = process.argv.slice(2), touch = dev === 'm';
const { browser, page, errors } = await open({ width: touch ? 844 : 1600, height: touch ? 390 : 900, touch, settings: { quality: 'low', adaptive: false, masterVolume: 0, language: lang } });
const set = (o) => page.evaluate((q) => window.__SIM__.ui.set(q), o), bad = lang === 'fr' ? /\b(the|and|with|your|you|of|speed|start|off|from|gear|stop|level|time|vehicle|gate|flight|runway|engine|left|right|settings|hold|press|key|button|is|are|to|day|weather|clear)\b/i : /[éèêàçœ]|\b(le|la|les|des|du|une|vous|votre|et|sur|avec|vitesse|réglages)\b/i;
const seen = new Set();
const audit = async (n, pic = true) => {
  await sleep(450);
  if (pic) await page.screenshot({ path: `tools/qa/out/${lang}${dev}_${n}.jpg`, type: 'jpeg', quality: 84 });
  const r = await page.evaluate(() => {
    const out = { t: [], c: [] };
    for (const e of document.querySelectorAll('#root *')) {
      const own = [...e.childNodes].filter((q) => q.nodeType === 3).map((q) => q.textContent.trim()).filter(Boolean).join(' '), a = e.getAttribute('aria-label') || e.getAttribute('title');
      if (own) out.t.push(own); if (a) out.t.push(a);
      if (own && e.clientWidth && getComputedStyle(e).display !== 'inline' && (e.scrollWidth > e.clientWidth + 2) && !e.classList.contains('sr')) out.c.push(own.slice(0, 60) + ` ${e.scrollWidth}>${e.clientWidth}`);
      const b = e.getBoundingClientRect(); if (own && b.width && (b.right > innerWidth + 1 || b.left < -1) && !e.closest('.tabs-bar')) out.c.push('OUT ' + own.slice(0, 60));
    }
    return out;
  });
  for (const t of r.t) if (bad.test(t) && !seen.has(t)) { seen.add(t); console.log(`${n} ? ${t.slice(0, 130)}`); }
  if (r.c.length) console.log(`${n} CLIP ${[...new Set(r.c)].join(' | ')}`);
};
try {
  await page.waitForFunction(() => window.__SIM__?.ui.get().screen === 'menu', null, { timeout: 40000 });
  if (touch) await page.touchscreen.tap(600, 370);
  for (const t of ['home', 'plan', 'airports', 'hangar', 'missions']) { await set({ tab: t }); await audit(t); }
  { const n = await page.locator('.item').count(); for (let i = 0; i < n; i++) { await page.locator('.item').nth(i).click(); await sleep(60); await audit('mis_' + i, false); } }
  await set({ tab: 'hangar' }); await sleep(400); for (const k of [1, 0]) { await page.locator('.switch button').nth(k).click(); await sleep(300); const n = await page.locator('.item').count(); for (let i = 0; i < n; i++) { await page.locator('.item').nth(i).click(); await sleep(60); await audit(`han_${k}_${i}`, i === 0); } }
  await set({ tab: 'plan' }); await sleep(400); await page.locator('.end.to').click(); await audit('pick'); await page.locator('.item:not(:disabled)').nth(4).click(); await audit('planned');
  await set({ tab: 'settings' }); await sleep(300);
  for (let i = 0; i < 5; i++) { await page.locator('.tiles button').nth(i).click(); await audit('set' + i); }
  await set({ tab: 'profile' }); await sleep(300);
  for (let i = 0; i < 5; i++) { await page.locator('.tiles button').nth(i).click(); await audit('pro' + i); }
  await page.evaluate(() => void window.__SIM__.game.launch({ vehicleId: 'atr', livery: 'nzadi', from: 'FZAA', to: 'FCBB', missionId: 'brazza', start: 'stand', world: 'kinshasa', time: 'morning', weather: 'clear' }));
  await audit('load');
  await page.waitForFunction(() => window.__SIM__.ui.get().screen === 'playing', null, { timeout: 60000 });
  await sleep(1200); await audit('play'); await page.evaluate(() => window.__SIM__.game.pause()); await audit('pause');
  await page.evaluate(() => window.__SIM__.game.resume()); await sleep(300);
  await page.evaluate(() => window.__SIM__.game.session.finish(true, 'x', 0.1));
  await page.waitForFunction(() => window.__SIM__.ui.get().screen === 'results', null, { timeout: 8000 }); await sleep(600); await audit('end');
} catch (e) { console.log('FAILED', e.message.slice(0, 300)); }
console.log(`${lang}${dev} errors ${errors.length}`, errors.slice(0, 3).join('\n').slice(0, 600));
await browser.close();