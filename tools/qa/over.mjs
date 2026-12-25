// Puts an aircraft in the air over a point of Kinshasa and photographs the screen with its instruments and maps.
// Dev server running: node tools/qa/over.mjs <name> <x,z,heading°,agl> [step ...]   env: VEH, TO, W, DPR, Q, CAM, TOUCH, T, SPEED
// steps: wait:<game seconds>  shot:<suffix>  tap:<key>  js:<expression>  cam:<mode>  fill:<longest real seconds>
import { chromium } from 'playwright-core';
import { sleep } from './browser.mjs';
const [name, at, ...steps] = process.argv.slice(2), [x, z, h, agl] = at.split(',').map(Number), E = process.env, W = +(E.W ?? 1280), H = Math.round(W * 0.5625), touch = !!E.TOUCH;
const browser = await chromium.launch({ executablePath: E.CHROME_PATH, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--mute-audio'] });
const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: +(E.DPR ?? 1), hasTouch: touch, isMobile: touch });
await ctx.addInitScript((s) => { localStorage.setItem('usim.settings.v1', JSON.stringify(s)); navigator.getGamepads = () => []; }, { quality: E.Q ?? 'medium', adaptive: false, renderScale: +(E.RS ?? 0.8), language: 'fr' });
const page = await ctx.newPage(), errors = [];
page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
const S = (f, a) => page.evaluate(f, a), t0 = Date.now(), say = (...a) => console.log(((Date.now() - t0) / 1000).toFixed(0) + 's', ...a);
try {
  await page.goto(E.URL ?? 'http://localhost:5173/', { waitUntil: 'load' });
  await page.waitForFunction(() => window.__SIM__?.game && window.__SIM__.ui.get().screen === 'menu', null, { timeout: 60000 });
  await S(([v, to, t]) => void window.__SIM__.game.launch({ ...window.__SIM__.ui.get().config, missionId: null, vehicleId: v, livery: 'house', from: 'FZAA', to, world: 'kinshasa', start: 'runway', time: t }), [E.VEH ?? 'trainer', E.TO ?? 'FCBB', E.T ?? 'afternoon']);
  await page.waitForFunction(() => ['playing', 'error'].includes(window.__SIM__.ui.get().screen), null, { timeout: 200000 });
  say('en jeu', await S(() => window.__SIM__.ui.get().error ?? ''));
  await S(([x, z, h, agl, cam, sp]) => { const s = window.__SIM__.game.session, S = s.sim, G = s.earth.ground; S.place(x, Math.max(0, G(x, z)) + agl, z, h * Math.PI / 180, sp, 0); Object.assign(S, { throttle: 0.7, gearDown: false, gear: 0 }); s.rig.setMode(cam); s.rig.cut?.(); }, [x, z, h, agl, E.CAM ?? 'chase', +(E.SPEED ?? 60)]);
  const T = () => S(() => window.__SIM__.game.session.time);
  for (const st of steps) {
    const [k, ...r] = st.split(':'), a = r.join(':');
    if (k === 'wait') { const c = await T(); for (let i = 0; i < 120 && (await T()) - c < +a; i++) await sleep(300); }
    // Builds the town around the camera at once: without a graphics card the game would need minutes of its own time
    else if (k === 'fill') { await S(async (ms) => { const w = window.__SIM__.game.world, c = window.__SIM__.game.stage.camera, e = window.__SIM__.game.engine, loops = [...e.activeRenderLoops]; e.stopRenderLoop(); for (let t = performance.now(), calm = 0; performance.now() - t < ms && calm < 4; ) { for (const b = performance.now(); performance.now() - b < 40; ) { const p = c.globalPosition; w.update(p.x, p.z, p.y, 60); if (w.settled?.()) { calm++; break; } calm = 0; } await new Promise((r) => setTimeout(r, 4)); } for (const l of loops) e.runRenderLoop(l); }, +(a || 40) * 1000); say('ville remplie'); }
    else if (k === 'shot') { await page.screenshot({ path: `tools/qa/out/${name}_${a}.jpg`, type: 'jpeg', quality: 84, timeout: 150000 }); say('photo', a); }
    else if (k === 'tap') { await page.keyboard.down(a); await sleep(250); await page.keyboard.up(a); await sleep(250); }
    else if (k === 'cam') await S((m) => window.__SIM__.game.session.rig.setMode(m), a);
    else if (k === 'js') say(await S(a));
  }
  say(await S(() => { const { live, tel } = window.__SIM__; return JSON.stringify({ lieu: live.spot?.name, marques: live.marks.map((m) => m.s.name), agl: Math.round(tel.agl), images: +(live.fps ?? 0).toFixed(1), dessins: live.draws, tris: live.tris }); }));
} catch (e) { say('ÉCHEC', e.message.slice(0, 300)); }
say('erreurs', errors.length, [...new Set(errors)].slice(0, 4).join(' | ').slice(0, 500));
await browser.close();
