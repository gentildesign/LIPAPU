// Flies an airliner into a building near NDjili and captures the explosion, the collapse and the fire, at fixed game times.
// Dev server running: node tools/qa/crash.mjs <name>   env: VEH, LV0, LV1, AREA (target), BACK (-1 = aim at the building, n = metres back), LAST, W, T
import { open, sleep } from './browser.mjs';
const W = +(process.env.W ?? 960), veh = process.env.VEH ?? 'narrow', name = process.argv[2] ?? 'crash';
const { browser, page, shot, errors } = await open({ url: process.env.URL ?? 'http://localhost:5173/', width: W, height: Math.round(W * 0.5625), settings: { quality: process.env.Q ?? 'medium', adaptive: false } });
await page.waitForFunction(() => window.__SIM__?.game, null, { timeout: 60000 });
await page.evaluate(([v, t]) => void window.__SIM__.game.launch({ ...window.__SIM__.ui.get().config, missionId: null, vehicleId: v, livery: 'house', from: 'FZAA', to: null, world: 'kinshasa', start: 'runway', time: t }), [veh, process.env.T ?? 'afternoon']);
await page.waitForFunction(() => window.__SIM__.ui.get().screen === 'playing', null, { timeout: 120000 });
await sleep(4000);
const info = await page.evaluate(async ([lv0, lv1, minA]) => {
  const g = window.__SIM__.game, s = g.session, S = s.sim, p = S.pose, B = s.world.buildings, G = s.earth.ground;
  let best = null;
  B.forNear(p.x, p.z, 2500, (b) => { const d = Math.hypot(b.x - p.x, b.z - p.z); if (b.lv >= lv0 && b.lv <= lv1 && b.w * b.d > minA && d > 700 && (!best || d < best.d)) best = { b, d }; });
  if (!best) return null;
  const b = best.b, gy = G(b.x, b.z), h = (b.lv * 3.1) * 0.5 + gy, dirx = (b.x - p.x) / best.d, dirz = (b.z - p.z) / best.d, D = +(window.__D__ ?? 120);
  window.__TARGET__ = b;
  S.place(b.x - dirx * D, h + 5, b.z - dirz * D, Math.atan2(dirx, dirz), 80, 0);
  Object.assign(S, { throttle: 0.6, gearDown: false, gear: 0 });
  s.rig.setMode('chase');
  return { lv: b.lv, w: b.w.toFixed(1), d: b.d.toFixed(1), type: b.type };
}, [+(process.env.LV0 ?? 1), +(process.env.LV1 ?? 4), +(process.env.AREA ?? 150)]);
console.log('cible', JSON.stringify(info));
const t0 = Date.now();
const crashed = await page.waitForFunction(() => window.__SIM__.game.session.sim.crashed, null, { timeout: 90000 }).then(() => true, () => false);
console.log('crash', crashed, ((Date.now() - t0) / 1000).toFixed(1), 's');
console.log('diag', await page.evaluate(() => { const s = window.__SIM__.game.session, p = s.blast, B = s.world.buildings, G = s.earth.ground, t = window.__TARGET__, out = [];
  B.forNear(p.x, p.z, 60, (b) => { const c = Math.cos(b.ang), n = Math.sin(b.ang), dx = p.x - b.x, dz = p.z - b.z; out.push([+(Math.abs(dx * c + dz * n) - b.w / 2).toFixed(1), +(Math.abs(dz * c - dx * n) - b.d / 2).toFixed(1), b.lv, +(p.y - G(b.x, b.z)).toFixed(1)]); });
  out.sort((a, b) => Math.max(a[0], a[1]) - Math.max(b[0], b[1]));
  return JSON.stringify({ exploded: s.exploded, agl: +(p.y - G(p.x, p.z)).toFixed(1), dTarget: +Math.hypot(p.x - t.x, p.z - t.z).toFixed(1), near: out.slice(0, 4) }); }));
// Hold the camera on the crash site while the session would put the aircraft back
await page.evaluate((back) => { const s = window.__SIM__.game.session, b = window.__TARGET__, B = s.blast; s.crashT = 1e9;
  if (back < 0) { B.x = b.x; B.z = b.z; B.y = s.earth.ground(b.x, b.z) + b.lv * 1.6; }
  else if (back) { const dx = b.x - B.x, dz = b.z - B.z, l = Math.hypot(dx, dz) || 1; B.x = b.x - dx / l * back; B.z = b.z - dz / l * back; B.y += back * 0.25; } }, +(process.env.BACK ?? 0));
const fr = async () => page.evaluate(() => new Promise((r) => { const e = window.__SIM__.game.stage.scene.getEngine(); let n = 0; const t = performance.now(); const f = () => { if (++n >= 10) r(((performance.now() - t) / 10).toFixed(0)); else requestAnimationFrame(f); }; requestAnimationFrame(f); }));
const simT = () => page.evaluate(() => window.__SIM__.game.session.time);
const c0 = await simT();
for (const [i, at] of [[1, 0.15], [2, 0.8], [3, 1.6], [4, 2.6], [5, +(process.env.LAST ?? 4.5)]]) {
  while ((await simT()) - c0 < at) await sleep(400);
  await shot(`${name}_${i}`);
}
console.log('état', await page.evaluate(() => { const w = window.__SIM__.game.session.wreck; return JSON.stringify({ fires: w.fires.length, pieces: w.pieces.length, falls: w.falls.length, keep: w.keep.length }); }));
if (process.env.DUMP) console.log('vent', await page.evaluate(() => { const st = window.__SIM__.game.stage, s = st.scene, out = [], c = st.camera.globalPosition; for (const m of s.materials) { const u = m._uniformBuffer, p = u?._uniformLocations?.fW; if (p === undefined || /^terrain/.test(m.name)) continue; const d = u._uniformData ?? u._bufferData; out.push(m.name + ' ' + (d ? Array.from(d).slice(p, p + 4).map((v) => +v.toFixed(2)).join(',') : '-')); }
  let near = []; for (const k of s.meshes) { const M = k.thinInstanceCount && k.isVisible && /leaf|flame|bark/i.test(k.material?.name ?? '') && k._thinInstanceDataStorage?.matrixData; if (!M) continue; for (let i = 0; i < k.thinInstanceCount; i++) { const o = i * 16, r = Math.hypot(M[o + 12] - c.x, M[o + 14] - c.z); if (r < 45) near.push([k.name, k.material.name, r | 0, +Math.hypot(M[o], M[o + 1], M[o + 2]).toFixed(2), +M[o + 5].toFixed(2), +(M[o + 13] - c.y).toFixed(1)].join(' ')); } }
  return out.join('\n') + '\n' + near.slice(0, 30).join('\n'); }));
console.log('ms par image', await fr());
const gone = await page.evaluate(() => { const B = window.__SIM__.game.session.world.buildings, b = window.__TARGET__; let still = false; B.forNear(b.x, b.z, 5, (r) => { if (r === b) still = true; }); return !still; });
console.log('bâtiment retiré', gone, 'erreurs', errors.length, errors.slice(0, 3).join(' | ').slice(0, 400));
await browser.close();
process.exit(0);
