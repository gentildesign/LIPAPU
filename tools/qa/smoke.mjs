// End-to-end check of the production build, through the real buttons and keys.
// npm run build && npm run test:smoke          node tools/qa/smoke.mjs [chrome|msedge] [menus,first,plan,jet,cycle]
// URL=https://... tests a deployed site instead of the local build.
import { open, sleep } from './browser.mjs';
const [channel = 'chrome', only = 'menus,first,plan,jet,cycle'] = process.argv.slice(2);
let server = null, base = process.env.URL;
if (!base) { const { preview } = await import('vite'); server = await preview({ logLevel: 'error', preview: { port: +(process.env.PORT ?? 4173), strictPort: true } }); base = server.resolvedUrls.local[0]; }
let failed = 0;

async function part(name, run, hash = '#debug') {
  const out = [], check = (label, good, note = '') => { if (!good) failed++; out.push(`  ${good ? 'ok  ' : 'FAIL'} ${label}${note === '' ? '' : ' : ' + note}`); };
  const { browser, page, errors } = await open({ url: 'about:blank', channel, width: 1280, height: 720, settings: null });
  const origins = new Set(), broken = [];
  page.on('request', (r) => { if (/^https?:/.test(r.url())) origins.add(new URL(r.url()).origin); });
  page.on('response', (r) => { if (r.status() >= 400) broken.push(r.status() + ' ' + r.url()); });
  const until = (f, ms = 60000) => page.waitForFunction(f, null, { timeout: ms }).then(() => true, () => false);
  const tel = () => page.evaluate(() => { const { tel: t, ui } = window.__SIM__; return { screen: ui.get().screen, kmh: t.speed * 3.6, agl: t.agl, x: t.x, z: t.z }; });
  const press = async (k, s) => { await page.keyboard.down(k); await sleep(s * 1000); await page.keyboard.up(k); };
  const button = (t) => page.getByRole('button', { name: t, exact: true }).first();
  try {
    await page.goto(base + hash, { waitUntil: 'load' });
    check('menu appears', await page.locator('.big-menu button').first().waitFor({ timeout: 30000 }).then(() => true, () => false));
    await run({ errors, page, check, until, tel, press, button });
  } catch (e) { check('script', false, e.message.slice(0, 300)); }
  check('no missing file', !broken.length, broken.slice(0, 3).join(', '));
  check('no outside server contacted', [...origins].every((o) => o === new URL(base).origin), [...origins].join(', '));
  check('no error in the console', !errors.length, [...new Set(errors)].slice(0, 3).join(' | ').slice(0, 500));
  await browser.close();
  console.log(`${channel} ${name}\n${out.join('\n')}`);
}
const playing = () => window.__SIM__.ui.get().screen === 'playing';

const parts = {
  // Without the debug handle: exactly what a visitor gets
  menus: () => part('menus', async ({ page, check }) => {
    check('page is in French', (await page.evaluate(() => document.documentElement.lang)) === 'fr');
    check('no debug handle for visitors', await page.evaluate(() => !('__SIM__' in window)));
    const n = await page.locator('.tabs-bar button').count(); check('seven sections', n === 7, String(n));
    for (let i = 0; i < n; i++) {
      const b = page.locator('.tabs-bar button').nth(i), label = (await b.textContent()).trim(); await b.click(); await sleep(1200);
      const r = await page.evaluate(() => ({ cur: document.querySelector('.tabs-bar [aria-current]')?.textContent.trim(), text: document.querySelector('main')?.innerText.length ?? 0, img: [...document.images].filter((q) => q.complete && !q.naturalWidth).length }));
      check(`section ${label}`, r.cur === label && r.text > 20 && !r.img, `${r.text} characters, ${r.img} broken pictures`);
    }
  }, ''),
  // The first mission is one press away: no training, no lock
  first: () => part('first mission', async ({ errors, page, check, until, tel, press, button }) => {
    const t0 = Date.now(); await button('Première mission').click(); check('mission starts at once', await until(playing), ((Date.now() - t0) / 1000).toFixed(1) + ' s');
    check('it is a flight to Brazzaville', await page.evaluate(() => { const s = window.__SIM__; return s.ui.get().config.missionId === 'brazza'; }));
    await sleep(1500); await page.keyboard.press('KeyC'); await sleep(700); await page.keyboard.press('Digit2'); await sleep(900); check('view behind the aircraft', await page.evaluate(() => window.__SIM__.ui.get().camera === 'chase'));
    await page.keyboard.press('KeyM'); await sleep(700); check('navigation map', await page.evaluate(() => window.__SIM__.ui.get().map)); await page.keyboard.press('KeyM'); await sleep(400);
    await page.keyboard.press('Escape'); await sleep(500); check('pause', (await tel()).screen === 'paused');
    await button('Reprendre').click(); await sleep(500); check('resume', (await tel()).screen === 'playing');
    const before = errors.length; await page.reload(); await page.locator('.big-menu button').first().waitFor({ timeout: 30000 });
    // The browser cancels the downloads of the page it leaves: not a fault
    errors.splice(before, errors.length, ...errors.slice(before).filter((e) => !e.includes('ERR_ABORTED')));
    check('Continuer offered after a refresh', await button('Continuer').isVisible());
  }),
  // Free flight prepared with the mouse, then flown by hand on the keyboard
  plan: () => part('free flight', async ({ page, check, until, tel, press }) => {
    await page.locator('.tabs-bar button').nth(1).click(); await page.locator('.end.to').click(); await page.locator('input[type=text], input[type=search]').first().fill('Kigali'); await sleep(400); await page.locator('.item:not(:disabled)').first().click(); await sleep(600);
    check('destination chosen by search', await page.evaluate(() => window.__SIM__.ui.get().config.to === 'HRYR'));
    await page.locator('aside.card button').last().click(); check('flight starts', await until(playing));
    await sleep(1000); await press('KeyP', 0.1); await press('ShiftLeft', 4); let t; for (let i = 0; i < 50 && (t = await tel()).kmh < 262 && t.agl < 5; i++) await sleep(1000);
    check('takeoff speed', t.kmh > 200, `${t.kmh.toFixed(0)} km/h`); await press('KeyS', 6); await sleep(2500); t = await tel(); check('airborne', t.agl > 15, `${t.agl.toFixed(0)} m`);
  }),
  jet: () => part('unlocked jet', async ({ page, check, until, tel, press }) => {
    await page.evaluate(() => void window.__SIM__.game.launch({ ...window.__SIM__.ui.get().config, missionId: null, vehicleId: 'falcon', livery: 'house', from: 'FZAA', to: null, world: 'kinshasa', start: 'runway' })); check('flight starts', await until(playing));
    await sleep(1000); await press('KeyP', 0.1); await press('ShiftLeft', 4); let t; for (let i = 0; i < 30 && (t = await tel()).kmh < 290 && t.agl < 5; i++) await sleep(700);
    check('takeoff speed', t.kmh > 230, `${t.kmh.toFixed(0)} km/h`); await press('KeyS', 4); await sleep(2500); t = await tel(); check('airborne', t.agl > 25, `${t.agl.toFixed(0)} m`);
  }),
  // Start, leave, start again: graphics objects must not pile up
  cycle: () => part('cycle', async ({ page, check, until }) => {
    const count = () => page.evaluate(() => { const s = window.__SIM__.game.stage.scene, e = s.getEngine(); return { textures: e.getLoadedTexturesCache().length, meshes: s.meshes.length, scenes: e.scenes.length }; });
    const say = (q) => `${q.textures} textures, ${q.meshes} objects, ${q.scenes} scene`;
    const n = []; let before;
    // The menu flies over the city, whose ground pictures come and go: count once it has settled
    const calm = async () => { await sleep(6000); await until(() => window.__SIM__.game.world?.settled?.() ?? true).catch(() => 0); };
    for (let i = 0; i < 4; i++) {
      await page.evaluate((k) => void window.__SIM__.game.launch({ vehicleId: k % 2 ? 'narrow' : 'trainer', livery: 'nzadi', from: k % 2 ? 'FZWA' : 'FZAM', to: null, world: k % 2 ? 'mbujimayi' : 'matadi', start: 'runway', time: 'morning', weather: 'clear', missionId: null }), i);
      await until(playing); await sleep(1500); n.push(await count());
      await page.evaluate(() => void window.__SIM__.game.quit()); await until(() => window.__SIM__.ui.get().screen === 'menu'); await sleep(800);
      if (i === 1) { await calm(); before = await count(); }
    }
    await calm(); const after = await count();
    check('sessions do not grow', n[2].meshes <= n[0].meshes * 1.12 && n[3].meshes <= n[1].meshes * 1.12, n.map((q) => q.meshes).join(', '));
    check('memory is given back in the menu', after.textures <= before.textures + 6 && after.scenes === before.scenes && after.meshes <= before.meshes * 1.05, `${say(before)} -> ${say(after)}`);
  }),
};
await Promise.all(only.split(',').map((p) => parts[p]()));
console.log(failed ? `${failed} FAILED` : 'ALL OK');
await server?.close();
process.exit(failed ? 1 : 0);
