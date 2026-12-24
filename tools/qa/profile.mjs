// CPU profile of a running session: node tools/qa/profile.mjs '<json config>|@mission' [KeyToHold] [seconds]
import { open, sleep } from './browser.mjs';
const [cfg, hold = '', secs = '4'] = process.argv.slice(2);
const { browser, ctx, page, errors } = await open({ url: process.env.URL ?? 'http://localhost:5173/', width: +(process.env.W ?? 1600), height: +(process.env.H ?? 900), settings: { quality: process.env.Q ?? 'high', adaptive: false } });
await page.waitForFunction(() => window.__SIM__?.ui.get().screen === 'menu', null, { timeout: 20000 });
const c = cfg[0] === '@' ? { missionId: cfg.slice(1), category: 'bus', vehicleId: 'auto' } : JSON.parse(cfg);
await page.evaluate((o) => { void window.__SIM__.game.launch(o); }, { time: 'afternoon', weather: 'clear', world: 'kinshasa', missionId: null, ...c });
await page.waitForFunction(() => window.__SIM__.ui.get().screen === 'playing', null, { timeout: 60000 });
if (hold) await page.keyboard.down(hold);
await sleep(+(process.env.WARM ?? 3.5) * 1000);
const s = await ctx.newCDPSession(page);
await s.send('Profiler.enable');
await s.send('Profiler.setSamplingInterval', { interval: 200 });
await s.send('Profiler.start');
const f0 = await page.evaluate(() => window.__SIM__.game.stage.scene.getFrameId());
await sleep(+secs * 1000);
const f1 = await page.evaluate(() => window.__SIM__.game.stage.scene.getFrameId());
const { profile } = await s.send('Profiler.stop');
const by = new Map(profile.nodes.map((n) => [n.id, n])), self = new Map();
profile.samples.forEach((id, i) => self.set(id, (self.get(id) ?? 0) + profile.timeDeltas[i] / 1000));
const own = new Map(), inc = new Map(), parent = new Map();
for (const n of profile.nodes) for (const k of n.children ?? []) parent.set(k, n.id);
const name = (n) => `${n.callFrame.functionName || '(anon)'} ${n.callFrame.url.split('/').pop().split('?')[0]}:${n.callFrame.lineNumber + 1}`;
for (const [id, t] of self) {
  own.set(name(by.get(id)), (own.get(name(by.get(id))) ?? 0) + t);
  const seen = new Set();
  for (let k = id; k; k = parent.get(k)) { const nm = name(by.get(k)); if (!seen.has(nm)) { seen.add(nm); inc.set(nm, (inc.get(nm) ?? 0) + t); } }
}
const fr = f1 - f0, top = (m, n) => [...m].sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, t]) => `${(t / fr).toFixed(2)} ms  ${k}`).join('\n');
console.log(`frames ${fr} in ${secs}s = ${(fr / +secs).toFixed(0)} fps`);
console.log(await page.evaluate(() => { const { game, live } = window.__SIM__, st = game.stage; return JSON.stringify({ cpu: live.frame.toFixed(1), active: st.scene.getActiveMeshes().length, total: st.scene.meshes.length, tris: Math.round(st.scene.getActiveIndices() / 3), mats: st.scene.materials.length }); }));
console.log('--- self per frame\n' + top(own, 22));
console.log('--- inclusive per frame\n' + top(inc, 60));
console.log('errors', errors.filter((e) => !e.includes('ERR_ABORTED')).slice(0, 3).join('\n'));
await browser.close();
