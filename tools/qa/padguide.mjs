// Pictures of the gamepad page for an Xbox and a PlayStation pad, and of the renaming of an aircraft: node tools/qa/padguide.mjs
import { open, sleep } from './browser.mjs';
const { browser, page, errors, shot } = await open({ url: 'about:blank', width: 1280, height: 720 });
await page.addInitScript(() => {
  const p = (window.__pad = { id: sessionStorage.getItem('pad') ?? 'Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)', axes: [0, 0, 0, 0], b: Array(17).fill(0) });
  navigator.getGamepads = () => [{ index: 0, id: p.id, connected: true, mapping: 'standard', axes: [...p.axes], buttons: p.b.map((v) => ({ pressed: v > 0.5, touched: v > 0, value: v })), timestamp: performance.now() }, null, null, null];
  if (!localStorage.getItem('usim.settings.v1')) localStorage.setItem('usim.settings.v1', JSON.stringify({ quality: 'low', adaptive: false, masterVolume: 0 }));
});
const url = process.env.URL ?? 'http://localhost:5173/#debug';
for (const [n, id] of [['xbox', null], ['ps', 'DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)']]) {
  if (id) await page.evaluate((v) => sessionStorage.setItem('pad', v), id);
  await page.goto('about:blank'); await page.goto(url);
  if (id) { await page.evaluate((v) => sessionStorage.setItem('pad', v), id); await page.reload(); }
  await page.waitForFunction(() => window.__SIM__?.ui.get().screen === 'menu', null, { timeout: 40000 }); await sleep(1500);
  await page.evaluate(() => window.__SIM__.ui.set({ tab: 'settings' })); await sleep(500);
  await page.getByRole('tab', { name: /manette|gamepad/i }).first().click(); await sleep(500);
  await page.evaluate(() => { window.__pad.b[2] = 1; window.__pad.axes = [0.8, 0, 0, 0]; }); await sleep(400);
  await shot('padguide_' + n);
}
await page.evaluate(() => { window.__pad.b[2] = 0; window.__pad.axes = [0, 0, 0, 0]; window.__SIM__.ui.set({ tab: 'hangar' }); }); await sleep(900);
await page.locator('.card .opt').first().click(); await sleep(200);
await page.locator('.rename input').fill('Mama Leki'); await shot('rename1'); await page.keyboard.press('Enter'); await sleep(500); await shot('rename2');
console.log('name', await page.evaluate(() => JSON.stringify(window.__SIM__.settings.get().aircraftNames)), 'errors', errors.length, [...new Set(errors)].slice(0, 3).join(' | ').slice(0, 500));
await browser.close();
