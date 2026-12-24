// Loading time for a computer that has never seen the game: every shader is made unique, so that no cache can help.
// node tools/qa/cold.mjs [secondsInMenu] [quality]   (needs npm run build)
import { open, sleep } from './browser.mjs';
const [wait = '0', quality = 'high'] = process.argv.slice(2);
const { preview } = await import('vite'), server = await preview({ logLevel: 'error', preview: { port: +(process.env.PORT ?? 4189) } });
const { browser, ctx, page, errors } = await open({ url: 'about:blank', width: 1600, height: 900, settings: { quality, adaptive: false, masterVolume: 0 } });
await ctx.addInitScript((seed) => {
  const P = WebGL2RenderingContext.prototype, f = P.shaderSource, F = P.linkProgram; window.__n = 0; window.__long = [];
  P.shaderSource = function (s, t) { return f.call(this, s, this.getShaderParameter(s, this.SHADER_TYPE) === this.FRAGMENT_SHADER ? t.replace(/void main\s*\((void)?\)\s*\{/, (m) => m + ` if (gl_FragCoord.x < -${seed}.5) discard; `) : t); };
  P.linkProgram = function (p) { window.__n++; return F.call(this, p); };
  new PerformanceObserver((l) => { for (const e of l.getEntries()) if (e.duration > 120) window.__long.push([Math.round(e.startTime / 100) / 10, Math.round(e.duration)]); }).observe({ type: 'longtask', buffered: true });
}, 1000 + Math.floor(Math.random() * 1e6));
const t = Date.now(), s = () => ((Date.now() - t) / 1000).toFixed(1);
await page.goto(server.resolvedUrls.local[0] + '#debug'); await page.locator('.big-menu button').first().waitFor(); console.log('buttons usable', s());
await page.waitForFunction(() => window.__SIM__?.ui.get().screen === 'menu'); await sleep(+wait * 1000); console.log('programs in the menu', await page.evaluate(() => window.__n));
const c = Date.now(); await page.getByRole('button', { name: 'Première mission', exact: true }).click();
let last = ''; while (true) { const q = await page.evaluate(() => { const u = window.__SIM__.ui.get(); return [u.screen, u.progressLabel, window.__n]; }); if (q[1] !== last) { last = q[1]; console.log('  ', ((Date.now() - c) / 1000).toFixed(1), q.join(' ')); } if (q[0] === 'playing' || Date.now() - c > 90000) break; await sleep(100); }
console.log(`first mission after ${wait} s in the menu: ${((Date.now() - c) / 1000).toFixed(1)} s`); await sleep(6000);
console.log('programs', await page.evaluate(() => window.__n), 'fps', await page.evaluate(() => Math.round(window.__SIM__.game.engine.getFps())), 'long tasks', JSON.stringify(await page.evaluate(() => window.__long.slice(-14))), errors.length ? errors.slice(0, 2).join(' | ') : 'no error');
await page.screenshot({ path: 'tools/qa/out/cold.jpg', type: 'jpeg', quality: 80 });
await browser.close(); await server.close(); process.exit(0);
