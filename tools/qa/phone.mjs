// The game on several phones, held upright and sideways: node tools/qa/phone.mjs [out name] [view: chase|cockpit|cabin] [aircraft] [only size]
// Checks that the page always lies sideways, that no control covers another, and that the stick follows the thumb.
import path from 'node:path';
import sharp from 'sharp';
import { open, OUT, sleep } from './browser.mjs';
const [name = 'phone', view = 'chase', craft = 'atr', only] = process.argv.slice(2);
// Sizes of the page inside the browser, its bars deducted
const SIZES = [['iphone upright', 390, 664], ['iphone sideways', 844, 340], ['android upright', 360, 728], ['android full', 800, 360], ['small full', 568, 320], ['tablet upright', 768, 954]].filter((s) => !only || s[0].includes(only));
const cells = [], out = [];
const one = async ([label, w, h]) => {
  const up = h > w, W = Math.max(w, h), H = Math.min(w, h), { browser, page, errors } = await open({ width: w, height: h, touch: true, settings: { quality: 'low', adaptive: false, masterVolume: 0 } }), say = [];
  const shot = async (n) => { let b = await page.screenshot({ type: 'jpeg', quality: 88 }); if (up) b = await sharp(b).rotate(-90).toBuffer(); cells.push({ label, n, b: await sharp(b).resize(1100).jpeg({ quality: 88 }).toBuffer(), r: H / W }); };
  // Touch at a point of the page, wherever the page lies
  const glass = (x, y) => (up ? [w - y, x] : [x, y]), cdp = await page.context().newCDPSession(page);
  const touch = (type, p) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: p ? [{ x: p[0], y: p[1], id: 1 }] : [] });
  try {
    await page.waitForFunction(() => window.__SIM__?.ui.get().ready, null, { timeout: 60000 });
    await sleep(4200); await shot('menu');
    const size = await page.evaluate(() => ({ w: document.body.clientWidth, h: document.body.clientHeight, cw: document.querySelector('#view').width, ch: document.querySelector('#view').height }));
    if (size.w < size.h || size.cw < size.ch) say.push('NOT SIDEWAYS ' + JSON.stringify(size));
    await page.evaluate((c) => { const S = window.__SIM__; S.save.set({ xp: 1e6 }); S.input.ui.set({ lastDevice: 'touch' }); S.game.launch({ ...S.ui.get().config, missionId: null, from: 'FZAB', to: 'HRYR', vehicleId: c, start: 'air', time: 'afternoon', weather: 'clear' }); }, craft);
    await page.waitForFunction(() => window.__SIM__.ui.get().screen === 'playing', null, { timeout: 70000 });
    if (view !== 'chase') await page.evaluate((v) => window.__SIM__.input.press(v), { cockpit: 'view1', cabin: 'view2' }[view]);
    await sleep(2500); await shot('flight');
    const R = await page.evaluate(() => {
      const w = document.documentElement.clientWidth, t = matchMedia('(pointer: coarse) and (orientation: portrait)').matches;
      return [...document.querySelectorAll('.touch .round, .touch .lever, .touch .flaps, .touch .stick, .map-tap')].map((e) => { const r = e.getBoundingClientRect(); return { n: e.getAttribute('aria-label'), k: e.className, x0: t ? r.top : r.left, x1: t ? r.bottom : r.right, y0: t ? w - r.right : r.top, y1: t ? w - r.left : r.bottom }; });
    });
    for (const a of R) { if (a.x0 < 0 || a.y0 < 0 || a.x1 > W || a.y1 > H) say.push('outside: ' + a.n); if (Math.min(a.x1 - a.x0, a.y1 - a.y0) < 36) say.push('small: ' + a.n); for (const b of R) if (a.n < b.n && a.x0 < b.x1 - 1 && b.x0 < a.x1 - 1 && a.y0 < b.y1 - 1 && b.y0 < a.y1 - 1) say.push(`overlap: ${a.n} / ${b.n}`); }
    const s = R.find((r) => r.k === 'stick'), c = [(s.x0 + s.x1) / 2, (s.y0 + s.y1) / 2], tel = () => page.evaluate(() => ({ r: window.__SIM__.tel.roll, p: window.__SIM__.tel.pitch, t: window.__SIM__.tel.throttle })), a = await tel();
    // The nose first: a fighter that has rolled over no longer goes up
    await touch('touchStart', glass(...c)); await touch('touchMove', glass(c[0], c[1] + 45)); await sleep(700); const d = await tel(); await touch('touchEnd'); await sleep(900);
    if (d.p - a.p < 0.01) say.push(`thumb down does not raise the nose: ${a.p.toFixed(3)} > ${d.p.toFixed(3)}`);
    const a2 = await tel(); await touch('touchStart', glass(...c)); await touch('touchMove', glass(c[0] + 45, c[1])); await sleep(500); const b = await tel(); await shot('right'); await touch('touchEnd'); await sleep(200);
    if (b.r - a2.r < 0.02) say.push(`thumb right does not bank right: ${a2.r.toFixed(2)} > ${b.r.toFixed(2)}`);
    const l = R.find((r) => r.k.startsWith('lever')); await touch('touchStart', glass((l.x0 + l.x1) / 2, l.y0 + 6)); await sleep(1200); const e = await tel(); await touch('touchEnd');
    if (e.t < 0.95) say.push('lever up does not give full thrust: ' + e.t.toFixed(2));
    const m = R.filter((r) => r.k.startsWith('round')).slice(-0, 4)[2], at = glass((m.x0 + m.x1) / 2, (m.y0 + m.y1) / 2); await page.touchscreen.tap(...at); await sleep(500); await shot('more');
  } catch (e) { say.push('FAILED ' + e.message.slice(0, 260)); }
  const bad = [...new Set(errors)].filter((e) => !/favicon/.test(e)); if (bad.length) say.push('errors: ' + bad.slice(0, 3).join(' | ').slice(0, 400));
  out.push(`${label.padEnd(16)} ${w}x${h}  ${say.length ? say.join('\n    ') : 'ok'}`);
  await browser.close();
};
const queue = [...SIZES]; await Promise.all([0, 1, 2].map(async () => { while (queue.length) await one(queue.shift()); }));
console.log(out.join('\n'));
for (const n of ['menu', 'flight', 'right', 'more']) {
  const part = SIZES.map((s) => cells.find((c) => c.label === s[0] && c.n === n)).filter(Boolean), cw = 1100; if (!part.length) continue;
  const cols = part.length > 1 ? 2 : 1, col = Array(cols).fill(0), put = part.map((c, i) => { const k = i % cols, o = { input: c.b, left: k * (cw + 8), top: col[k] }; col[k] += Math.round(cw * c.r) + 8; return o; });
  await sharp({ create: { width: cols * (cw + 8), height: Math.max(...col), channels: 3, background: '#a03030' } }).composite(put).jpeg({ quality: 86 }).toFile(path.join(OUT, `${name}_${n}.jpg`));
}
process.exit(0);
