// Saving and refresh, WebGL context loss, sound: node tools/qa/resilience.mjs save|context|audio|network
import { open, sleep } from './browser.mjs';
const mode = process.argv[2], { browser, page, errors, shot } = await open({ url: process.env.URL ?? 'http://localhost:5173/#debug', width: 1280, height: 720, settings: { quality: 'medium', adaptive: false, masterVolume: mode === 'audio' ? 0.8 : 0 } });
const S = (f, a) => page.evaluate(f, a); let bad = 0; const ok = (n, c, x = '') => { if (!c) bad++; console.log(c ? 'ok  ' : 'FAIL', n, x); };
const until = async (f, ms = 60000) => { try { await page.waitForFunction(f, null, { timeout: ms }); return true; } catch { return false; } };
const go = async (c) => { await S((c) => { void window.__SIM__.game.launch({ livery: 'nzadi', to: null, missionId: null, start: 'runway', ...c }); }, c); return until(() => window.__SIM__.ui.get().screen === 'playing'); };
await until(() => window.__SIM__?.ui.get().screen === 'menu');
if (mode === 'save') {
  await S(() => window.__SIM__.settings.set({ quality: 'low', units: 'metric' }));
  await go({ vehicleId: 'trainer', from: 'FZAB', world: 'kinshasa', time: 'sunset', weather: 'cloudy', start: 'air' }); await sleep(500);
  await sleep(16000);
  const a = await S(() => { const p = window.__SIM__.game.session.sim.pose; return { x: p.x, z: p.z, stats: JSON.stringify(window.__SIM__.save.get()).length }; });
  await page.reload(); await until(() => window.__SIM__?.ui.get().screen === 'menu'); await sleep(1500);
  const k = await S(() => ({ keys: Object.keys(localStorage), q: window.__SIM__.settings.get().quality, btn: [...document.querySelectorAll('button')].map((b) => b.textContent.trim()).filter((t) => /continue/i.test(t)) }));
  ok('settings survive a refresh', k.q === 'low', k.q); ok('Continue is offered', k.btn.length > 0, JSON.stringify(k.btn)); await shot('save_menu');
  await page.locator('button', { hasText: /continue/i }).first().click(); await until(() => window.__SIM__.ui.get().screen === 'playing');
  const b = await S(() => { const s = window.__SIM__.game.session, p = s.sim.pose; return { x: p.x, z: p.z, w: s.world.id, v: s.def.id, stats: JSON.stringify(window.__SIM__.save.get()).length }; }), d = Math.hypot(a.x - b.x, a.z - b.z);
  ok('Continue resumes at the same place', b.w === 'kinshasa' && b.v === 'trainer' && d < 1200, `${b.w}/${b.v}, ${d.toFixed(0)} m from the last position`); await shot('save_resume');
  await S(() => { for (const k of Object.keys(localStorage)) localStorage.setItem(k, '{broken'); }); await page.reload(); ok('corrupted saves do not block the game', await until(() => window.__SIM__?.ui.get().screen === 'menu', 30000));
}
if (mode === 'network') {
  // One download in three is cut the first time it is asked for; later the connection disappears completely
  const seen = new Set(); let cut = 0, dead = false;
  await page.route(/\/(data|textures)\//, (r) => { const u = r.request().url().split('?')[0]; if (dead) return r.abort('internetdisconnected'); if (!seen.has(u)) { seen.add(u); if (seen.size % 3 === 1) { cut++; return r.abort('connectionreset'); } } return r.continue(); });
  ok('starts on a bad connection', await go({ vehicleId: 'narrow', from: 'FZAA', world: 'kinshasa', time: 'morning', weather: 'clear' })); await sleep(9000);
  const m = await S(() => { const s = window.__SIM__.game.stage.scene; return { all: s.textures.length, missing: s.textures.filter((t) => t.url && !t.isReady()).map((t) => t.url) }; });
  ok('every picture arrived in the end', !m.missing.length, `${cut} downloads cut, ${m.all} textures, missing: ${m.missing.join(' ') || 'none'}`); await shot('net_bad');
  dead = true; await S(() => { void window.__SIM__.game.launch({ livery: 'nzadi', to: null, missionId: null, start: 'runway', vehicleId: 'narrow', from: 'LFPG', world: 'paris', time: 'sunset', weather: 'clear' }); });
  ok('no connection: the error screen appears', await until(() => window.__SIM__.ui.get().screen === 'error', 60000), await S(() => document.body.innerText.replace(/\n+/g, ' / ').slice(0, 160))); await shot('net_dead');
dead = false; await page.locator('button').first().click(); ok('trying again works', await until(() => window.__SIM__.ui.get().screen === 'playing', 60000));
  // A part of the program is missing (production build only): the button reloads the page
  if (process.env.URL) {
    let hide = true; await page.route(/assets\/ProceduralWorld/, (r) => (hide ? r.abort('connectionreset') : r.continue()));
    await S(() => { void window.__SIM__.game.launch({ livery: 'house', to: null, missionId: null, start: 'air', from: 'FZAA', vehicleId: 'trainer', world: 'coast', time: 'morning', weather: 'clear' }); });
    ok('missing program part: the error screen appears', await until(() => window.__SIM__.ui.get().screen === 'error', 30000), await S(() => document.body.innerText.replace(/\n+/g, ' / ').slice(0, 160)));
    hide = false; await Promise.all([page.waitForEvent('load', { timeout: 20000 }), page.locator('button').first().click()]); ok('the button reloads the game', await until(() => window.__SIM__?.ui.get().screen === 'menu', 40000));
    ok('that world starts after the reload', await go({ vehicleId: 'trainer', from: 'FZAA', world: 'coast', start: 'air', time: 'morning', weather: 'clear' }));
    await page.route(/assets\/babylon/, (r) => (hide ? r.abort('connectionreset') : r.continue())); hide = true; await page.goto('about:blank'); await page.goto(process.env.URL); await sleep(1500);
    const t = await S(() => document.body.innerText.replace(/\n+/g, ' / ')); ok('program not downloaded: explained on the page', /interrompu/.test(t), t.slice(0, 160)); await shot('net_boot');
    hide = false; await page.locator('button').first().click(); ok('its button starts the game', await until(() => window.__SIM__?.ui.get().screen === 'menu', 40000));
  }
}
if (mode === 'context') {
  await go({ vehicleId: 'narrow', from: 'FZAA', world: 'kinshasa', time: 'afternoon', weather: 'clear', start: 'air' }); await sleep(1500); await shot('ctx_before');
  await S(() => { const c = document.querySelector('canvas'), g = c.getContext('webgl2'); window.__ext = g.getExtension('WEBGL_lose_context'); window.__ext.loseContext(); }); await sleep(1200);
  const m = await S(() => ({ s: window.__SIM__.ui.get().screen, t: document.body.innerText.slice(0, 200) })); await shot('ctx_lost'); console.log('while lost:', JSON.stringify(m));
  await S(() => window.__ext.restoreContext()); await sleep(1500); const r = await until(() => ['playing', 'paused'].includes(window.__SIM__.ui.get().screen), 60000); await sleep(2500);
  const u = await S(() => ({ s: window.__SIM__.ui.get().screen, agl: window.__SIM__.game.session?.sim.agl })); ok('session is back after a graphics reset', r && u.agl > 20, JSON.stringify(u)); await shot('ctx_after');
}
if (mode === 'audio') {
  await page.mouse.click(700, 60); await sleep(400);
  const probe = () => S(async () => { const { audio } = window.__SIM__; const c = audio.ctx; if (!c) return { state: 'none' }; const out = { state: c.state }; for (const [n, b] of [['master', audio.out], ...Object.entries(audio.bus)]) { const an = c.createAnalyser(); an.fftSize = 8192; b.connect(an); await new Promise((r) => setTimeout(r, 260)); const d = new Float32Array(8192), f = new Float32Array(4096); an.getFloatTimeDomainData(d); an.getFloatFrequencyData(f); let s = 0, pk = 0, cen = 0, en = 0; for (const v of d) { s += v * v; pk = Math.max(pk, Math.abs(v)); } f.forEach((v, i) => { const e = 10 ** (v / 10); en += e; cen += e * i; }); out[n] = { rms: +Math.sqrt(s / 8192).toFixed(4), peak: +pk.toFixed(2), hz: Math.round(((cen / en) * c.sampleRate) / 8192) }; b.disconnect(an); } return out; });
  console.log('menu   ', JSON.stringify(await probe()));
  for (const [c, id, k] of [['airliner', 'narrow', 'ShiftLeft'], ['turboprop', 'atr', 'ShiftLeft'], ['light', 'trainer', 'ShiftLeft'], ['wide', 't300', 'ShiftLeft'], ['jet', 'falcon', 'ShiftLeft']]) {
    await go({ vehicleId: id, from: 'FZAA', world: 'kinshasa', time: 'morning', weather: 'clear' }); await sleep(2500); const i = await probe(); await page.keyboard.down(k); await sleep(6000); const f = await probe(); await page.keyboard.up(k);
    console.log(c, 'idle ', JSON.stringify(i)); console.log(c, 'power', JSON.stringify(f)); const e = Object.keys(i).find((x) => /engine|vehicle/.test(x)); ok(`${c}: sound runs and follows the engine`, f.state === 'running' && f[e]?.rms > i[e]?.rms * 1.1 && f.master.peak < 1.02, `${i[e]?.rms} > ${f[e]?.rms}, peak ${f.master.peak}`);
  }
}
console.log(bad ? `${bad} FAILED` : 'ALL OK', 'errors', errors.length, [...new Set(errors)].slice(0, 4).join(' | ').slice(0, 900)); await browser.close();
