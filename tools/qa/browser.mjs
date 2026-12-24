// Shared helper: drives the installed Chrome (real GPU) against a running dev or preview server.
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

export const OUT = path.resolve('tools/qa/out');
fs.mkdirSync(OUT, { recursive: true });

export async function open({ url = 'http://localhost:5173/', width = 1600, height = 900, channel = 'chrome', settings = null, headless = true, touch = !!process.env.TOUCH } = {}) {
  const browser = await chromium.launch({ channel, headless, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--force_high_performance_gpu', '--autoplay-policy=no-user-gesture-required', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--mute-audio'] });
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: touch ? 2 : 1, hasTouch: touch, isMobile: touch });
  if (settings) await ctx.addInitScript((s) => { if (!localStorage.getItem('usim.settings.v1')) localStorage.setItem('usim.settings.v1', JSON.stringify(s)); }, settings);
  // A controller plugged into this computer must not fly the tests
  await ctx.addInitScript(() => { navigator.getGamepads = () => []; });
  const page = await ctx.newPage();
  const logs = [], errors = [];
  page.on('console', (m) => { const t = `[${m.type()}] ${m.text()}`; logs.push(t); if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push('pageerror: ' + (e.stack || e.message)));
  page.on('requestfailed', (r) => errors.push('requestfailed: ' + r.url() + ' ' + r.failure()?.errorText));
  await page.goto(url, { waitUntil: 'load' });
  return { browser, ctx, page, logs, errors, shot: (n) => page.screenshot({ path: path.join(OUT, n + '.jpg'), type: 'jpeg', quality: 86 }) };
}
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
