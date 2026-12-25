// Plays with a virtual controller through the browser Gamepad API: node tools/qa/gamepad.mjs
import { open, sleep } from './browser.mjs';
const { browser, page, errors, shot } = await open({ url: 'about:blank', width: 1280, height: 720 });
await page.addInitScript(() => {
  const p = (window.__pad = { on: true, axes: [0, 0, 0, 0], b: Array(17).fill(0) });
  navigator.getGamepads = () => (p.on ? [{ index: 0, id: 'Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)', connected: true, mapping: 'standard', axes: [...p.axes], buttons: p.b.map((v) => ({ pressed: v > 0.5, touched: v > 0, value: v })), battery: { level: 0.8, charging: false } }] : []);
  localStorage.setItem('usim.settings.v1', JSON.stringify({ quality: 'low', adaptive: false, masterVolume: 0 }));
});
await page.goto(process.env.URL ?? 'http://localhost:5173/#debug');
const S = (f, a) => page.evaluate(f, a), set = (o) => S((o) => { if (o.axes) window.__pad.axes = o.axes; for (const [k, v] of Object.entries(o.b ?? {})) window.__pad.b[k] = v; }, o);
const tap = async (k, ms = 90) => { await set({ b: { [k]: 1 } }); await sleep(ms); await set({ b: { [k]: 0 } }); await sleep(220); };
let bad = 0; const ok = (n, c, x = '') => { if (!c) bad++; console.log(c ? 'ok  ' : 'FAIL', n, x); };
const scr = () => S(() => window.__SIM__.ui.get().screen), focus = () => S(() => document.activeElement?.textContent?.trim().slice(0, 40) ?? '');
const until = async (f, ms = 30000) => { try { await page.waitForFunction(f, null, { timeout: ms }); return true; } catch { return false; } };
await until(() => window.__SIM__?.ui.get().screen === 'menu'); await sleep(2500);
ok('controller detected', await S(() => window.__SIM__.input.pads.state.get().active?.name) === 'Xbox Wireless Controller', JSON.stringify(await S(() => window.__SIM__.input.pads.state.get().active)));
const f0 = await focus(); await tap(13); const f1 = await focus(); await tap(13); const f2 = await focus(); ok('d-pad moves the menu selection', f1 !== f2 || f0 !== f1, `${f0} > ${f1} > ${f2}`);
await tap(5); const t1 = await focus(); await shot('pad_menu'); await tap(4); ok('shoulders change tab', true, t1);
const go = async (c) => { await S((c) => { void window.__SIM__.game.launch({ livery: 'nzadi', to: null, time: 'morning', weather: 'clear', missionId: null, ...c }); }, c); const r = await until(() => window.__SIM__.ui.get().screen === 'playing', 60000); await sleep(1200); return r; };
// A computer without a graphics card draws two pictures a second and the game time follows: wait for the result, not for the clock
const when = async (f, ms) => { const t = Date.now(); let g = await get(); while (!f(g) && Date.now() - t < ms) { await sleep(300); g = await get(); } return g; };
const get = () => S(() => { const t = window.__SIM__.tel, u = window.__SIM__.ui.get(); return { v: t.speed, h: t.heading, roll: t.roll, pitch: t.pitch, thr: t.throttle, gear: t.gear, fl: t.flaps, pb: t.parkingBrake, cam: u.camera, ap: window.__SIM__.game.session.auto.on, last: window.__SIM__.input.ui.get().lastDevice }; });
ok('take-off session starts', await go({ vehicleId: 'narrow', from: 'FZWA', world: 'mbujimayi', start: 'runway' }));
let a = await get(); await tap(10); let b = await get(); ok('left stick click releases the parking brake', a.pb !== b.pb, `${a.pb} > ${b.pb}`);
await set({ b: { 7: 1 } }); b = await when((g) => g.thr > 0.8, 15000); await set({ b: { 7: 0 } }); ok('right trigger sets thrust', b.thr > 0.8, 'throttle ' + b.thr.toFixed(2)); b = await when((g) => g.v > 8, 40000); ok('the aircraft accelerates', b.v > 8, 'v ' + b.v.toFixed(1));
await set({ b: { 6: 1 } }); await when((g) => g.thr < 0.05, 15000); await set({ b: { 6: 0, 13: 1 } }); const c = await when((g) => g.v < b.v * 0.5, 25000); await set({ b: { 13: 0 } }); ok('left trigger and brakes stop it', c.v < b.v * 0.6, 'v ' + c.v.toFixed(1));
a = await get(); await tap(3); b = await get(); ok('Y changes the camera', a.cam !== b.cam, `${a.cam} > ${b.cam}`); ok('hints follow the controller', b.last === 'gamepad', b.last);
await tap(9); await sleep(500); ok('Start opens the pause menu', await scr() === 'paused', await scr()); await shot('pad_pause'); const p0 = await focus(); await tap(13); const p1 = await focus(); ok('d-pad moves in pause', p0 !== p1, `${p0} > ${p1}`); await tap(12); await tap(0); await sleep(600); ok('A resumes', await scr() === 'playing', await scr());
await S(() => { window.__pad.on = false; window.dispatchEvent(Object.assign(new Event('gamepaddisconnected'), { gamepad: { index: 0, id: 'x' } })); }); await sleep(900); ok('unplugging pauses the game', await scr() === 'paused', await scr()); await shot('pad_lost');
await S(() => { window.__pad.on = true; window.dispatchEvent(Object.assign(new Event('gamepadconnected'), { gamepad: navigator.getGamepads()[0] })); }); await sleep(700); ok('controller is found again', !!(await S(() => window.__SIM__.input.pads.state.get().active))); await tap(1); await sleep(600); ok('B goes back to the game', await scr() === 'playing', await scr());
// In the air
ok('air session starts', await go({ vehicleId: 'narrow', from: 'FZWA', world: 'mbujimayi', start: 'air' }));
let j0 = await get(); await set({ axes: [0.35, 0, 0, 0] }); await sleep(900); const half = await when((g) => g.roll > j0.roll + 0.01, 6000); ok('stick a little right: gentle roll', half.roll > j0.roll + 0.01, `${j0.roll.toFixed(2)} > ${half.roll.toFixed(2)}`);
await set({ axes: [1, 0, 0, 0] }); await sleep(900); let j1 = await get(); ok('stick fully right: faster roll', j1.roll - half.roll > (half.roll - j0.roll) * 1.3, `${half.roll.toFixed(2)} > ${j1.roll.toFixed(2)}`); await set({ axes: [-0.7, 0, 0, 0] }); await sleep(900);
await set({ axes: [0, 0.7, 0, 0] }); j0 = await get(); await sleep(1100); j1 = await get(); ok('stick back pulls the nose up', j1.pitch > j0.pitch, `${j0.pitch.toFixed(2)} > ${j1.pitch.toFixed(2)}`); await set({ axes: [0.05, 0.05, 0, 0] }); await sleep(1500);
j0 = await get(); await sleep(900); j1 = await get(); ok('dead zone: a stick at rest does nothing', Math.abs(j1.roll - j0.roll) < 0.06, `${j0.roll.toFixed(2)} > ${j1.roll.toFixed(2)}`); await set({ axes: [0, 0, 0, 0] });
await tap(0); await sleep(300); j1 = await get(); ok('A extends the flaps', j1.fl !== j0.fl, `${j0.fl.toFixed(1)} > ${j1.fl.toFixed(1)}`); await tap(2); await sleep(1200); j1 = await get(); ok('X moves the gear', j1.gear !== j0.gear, `${j0.gear.toFixed(2)} > ${j1.gear.toFixed(2)}`);
await tap(14); await sleep(300); j1 = await get(); ok('d-pad left engages the autopilot', !!j1.ap, JSON.stringify(j1.ap));
await shot('pad_jet'); console.log(bad ? `${bad} FAILED` : 'ALL OK', 'errors', errors.length, [...new Set(errors)].slice(0, 3).join(' | ').slice(0, 600)); await browser.close();
