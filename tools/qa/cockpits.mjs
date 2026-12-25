// Cockpit test bench. For each interactive cockpit: control list (unique ids, labels, French texts), one picture per
// view with its draw calls, then every control the views can reach is clicked (left, then right to put it back) and
// the bench notes whether it answered. Writes tools/qa/out/cockpits/report.md and the pictures beside it.
//   npm run dev          then   node tools/qa/cockpits.mjs [trainer,atr,n800,narrow,wide] [chrome|msedge|bundled]
// 'bundled' runs the Playwright browser in software rendering (servers without a graphics card): slow, and its
// frame rates mean nothing, but the draw calls and the clicks are the same. CHROME_PATH names its executable if needed.
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

const [ids = 'trainer,atr,n800,narrow,wide', channel = 'chrome'] = process.argv.slice(2);
const base = process.env.URL ?? 'http://localhost:5173/';
const OUT = path.resolve('tools/qa/out/cockpits');
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const W = 1280, H = 720;

// French texts: every literal given to T() in the cockpit sources must have a translation
const FR = fs.readFileSync('src/core/fr.ts', 'utf8');
const known = new Set([...FR.matchAll(/'((?:\\'|[^'])*)'\s*:/g)].map((m) => m[1].replace(/\\'/g, "'")));
const missing = new Set();
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
for (const f of walk('src/vehicles/cockpits').filter((f) => f.endsWith('.ts')))
  for (const m of fs.readFileSync(f, 'utf8').matchAll(/\bT\(\s*'((?:\\'|[^'])*)'/g)) { const k = m[1].replace(/\\'/g, "'"); if (!known.has(k)) missing.add(`${path.basename(f)}: ${k}`); }

const args = channel === 'bundled' ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--mute-audio'] : ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'];
const browser = await chromium.launch(channel === 'bundled' ? { args, executablePath: process.env.CHROME_PATH } : { channel, args });
const report = [`# Banc d'essai des cockpits`, '', `${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC, navigateur ${channel}.`, ''];
report.push(`## Textes français`, '', missing.size ? `${missing.size} texte(s) sans traduction :\n\n${[...missing].map((m) => `- ${m}`).join('\n')}` : 'Tous les textes des cockpits ont leur traduction.', '');
let failures = missing.size;

for (const id of ids.split(',')) {
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  await ctx.addInitScript(() => { navigator.getGamepads = () => []; localStorage.setItem('usim.settings.v1', JSON.stringify({ quality: 'low', adaptive: false, assist: 'realistic', masterVolume: 0, showHints: false, showPerf: true, language: 'fr' })); });
  const page = await ctx.newPage(), errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  const S = (fn, a) => page.evaluate(fn, a);
  const lines = [`## ${id}`, ''];
  try {
    await page.goto(base + '#debug', { waitUntil: 'load' });
    await page.waitForFunction(() => window.__SIM__?.ui.get().screen === 'menu', null, { timeout: 300000 });
    await S((o) => { window.__SIM__.save.set({ xp: 900000 }); void window.__SIM__.game.launch(o); }, { vehicleId: id, livery: null, from: 'FZAA', to: 'FZIC', world: 'kinshasa', time: 'afternoon', weather: 'clear', missionId: null, start: 'stand' });
    await page.waitForFunction(() => ['playing', 'error'].includes(window.__SIM__.ui.get().screen), null, { timeout: 240000 });
    await sleep(1500);
    await page.keyboard.press('Digit1'); await sleep(2500);
    await page.keyboard.press('KeyU'); await sleep(500);
    const info = await S(() => {
      const c = window.__SIM__.game.session.cockpit;
      if (!c) return null;
      const seen = new Set(), dup = [];
      for (const k of c.controls) { if (seen.has(k.id)) dup.push(k.id); seen.add(k.id); }
      // Messages and sounds the cockpit sends to the simulation are counted, to see a push answer
      const bus = c.bus, say = bus.say.bind(bus);
      window.__CK__ = { said: [] };
      bus.say = (t, bad) => { window.__CK__.said.push(t); say(t, bad); };
      return { n: c.controls.length, dup, unnamed: c.controls.filter((k) => !k.label).map((k) => k.id), views: c.views.map((v) => v.id) };
    });
    if (!info) { lines.push('Pas de cockpit interactif.', ''); failures++; report.push(...lines); await ctx.close(); continue; }
    lines.push(`${info.n} commandes, ${info.views.length} vues (${info.views.join(', ')}).`, '');
    if (info.dup.length) { failures++; lines.push(`Identifiants en double : ${info.dup.join(', ')}`, ''); }
    if (info.unnamed.length) { failures++; lines.push(`Commandes sans libellé : ${info.unnamed.join(', ')}`, ''); }

    const goView = async (v) => {
      for (let i = 0; i < 12; i++) {
        if ((await S(() => { const c = window.__SIM__.game.session.cockpit; return c.views[c.view].id; })) === v) return true;
        await page.keyboard.press('Digit1'); await sleep(300);
      }
      return false;
    };
    // Pictures, draw calls, and which controls each view shows under the mouse
    const reach = new Map();
    lines.push('| Vue | Appels de dessin (scène entière) | Maillages actifs | dont cockpit | Triangles | Images/s | Commandes cliquables |', '|---|---|---|---|---|---|---|');
    for (const v of info.views) {
      await goView(v); await sleep(2500);
      await page.screenshot({ path: path.join(OUT, `${id}-${v}.jpg`), type: 'jpeg', quality: 84, timeout: 150000 });
      const r = await S(([W, H]) => {
        const { game, live } = window.__SIM__, c = game.session.cockpit, out = [];
        for (const k of c.controls) {
          const p = c.project(k.p);
          if (!p || p[0] < 8 || p[1] < 8 || p[0] > W - 8 || p[1] > H - 8) continue;
          if (c.pickCtl(p[0], p[1]) === k) out.push([k.id, p[0], p[1]]);
        }
        const am = game.session.stage.scene.getActiveMeshes();
        let own = 0;
        for (let i = 0; i < am.length; i++) if (am.data[i].name.includes('deckCk') || am.data[i].name.includes('_ck_')) own++;
        return { draws: live.draws, meshes: live.meshes, own, tris: Math.round(live.tris), fps: Math.round(live.fps), out };
      }, [W, H]);
      let n = 0;
      for (const [cid, x, y] of r.out) if (!reach.has(cid)) { reach.set(cid, { v, x, y }); n++; }
      lines.push(`| ${v} | ${r.draws} | ${r.meshes} | ${r.own} | ${r.tris} | ${channel === 'bundled' ? '—' : r.fps} | ${r.out.length} (${n} nouvelles) |`);
    }
    lines.push('');
    const all = await S(() => window.__SIM__.game.session.cockpit.controls.map((k) => k.id));
    const unreached = all.filter((cid) => !reach.has(cid));
    if (unreached.length) lines.push(`Pas sous la souris au centre d'une vue préréglée (${unreached.length}) : ${unreached.join(', ')}. Les claviers (MCDU, radios) ne se prennent qu'à l'endroit d'une touche ; les boutons des manches se cliquent en baissant le regard (glisser la souris).`, '');

    // Clicks, one view at a time
    const silent = [], thrown = [], missed = [];
    let answered = 0;
    for (const v of info.views) {
      const here = [...reach].filter(([, q]) => q.v === v);
      if (!here.length) continue;
      await goView(v); await sleep(2500);
      for (const [cid] of here) {
        // Aimed again at click time: the view may still be settling
        const aim = () => S((cid) => { const c = window.__SIM__.game.session.cockpit, k = c.controls.find((q) => q.id === cid), p = c.project(k.p); return p && c.pickCtl(p[0], p[1]) === k ? [p[0], p[1]] : null; }, cid);
        let q = await aim();
        if (!q) { await sleep(1500); q = await aim(); }
        if (!q) { missed.push(cid); continue; }
        // A message on the screen (toast) counts as an answer, as one from the cockpit
        const look = (cid) => S((cid) => { const k = window.__SIM__.game.session.cockpit.controls.find((c) => c.id === cid), ts = window.__SIM__.ui.get().toasts; return [k.get(), k.text?.(k.get()) ?? '', window.__CK__.said.length + (ts.length ? ts[ts.length - 1].id : 0)]; }, cid);
        await S(() => { window.__CK__.said.length = 0; });
        const before = await look(cid), n0 = errors.length;
        await page.mouse.click(q[0], q[1]); await sleep(260);
        const mid = await look(cid);
        await page.mouse.click(q[0], q[1], { button: 'right' }); await sleep(260);
        const after = await look(cid);
        if (errors.length > n0) thrown.push(`${cid} (${errors[n0].slice(0, 120)})`);
        const moved = mid[0] !== before[0] || after[0] !== mid[0] || mid[1] !== before[1] || after[1] !== mid[1] || after[2] !== before[2];
        if (moved) answered++; else silent.push(cid);
      }
    }
    lines.push(`Clics : ${answered} commandes sur ${reach.size - missed.length} ont répondu (valeur, affichage ou message).`, '');
    if (missed.length) lines.push(`Non visées au moment du clic : ${missed.join(', ')}`, '');
    if (silent.length) lines.push(`Sans réponse visible dans cet état (avion au parking, moteurs arrêtés) : ${silent.join(', ')}`, '');
    if (thrown.length) { failures += thrown.length; lines.push(`Erreurs pendant les clics : ${thrown.join('; ')}`, ''); }
  } catch (e) { failures++; lines.push(`Échec du banc : ${e.message.slice(0, 300)}`, ''); }
  if (errors.length) { failures++; lines.push(`Erreurs de la page : ${[...new Set(errors)].slice(0, 5).join(' | ').slice(0, 600)}`, ''); }
  report.push(...lines);
  console.log(lines.join('\n'));
  await ctx.close();
}
await browser.close();
fs.writeFileSync(path.join(OUT, 'report.md'), report.join('\n') + '\n');
console.log(`\nRapport : ${path.join(OUT, 'report.md')} (${failures ? failures + ' problème(s)' : 'aucun problème'})`);
process.exit(failures ? 1 : 0);
