// Contact sheet of the cities, three browsers at a time: node tools/qa/city.mjs <out name> paris,addis [time] [weather]
// Each city has its own list of views: landmark id (or x,z), distance, azimuth in degrees (camera seen from the target), camera height, height looked at.
import path from 'node:path';
import sharp from 'sharp';
import { open, OUT, sleep } from './browser.mjs';
export const VIEWS = {
  // Kintambo-Magasin, near and further away
  magasin: [['#-8007,1245', 75, 200, 30, 3], ['#-8007,1245', 220, 20, 80, 3]],
  // Streets seen from a low aircraft: avenues, jams, stops, squares
  trafic: [['@-4.34145,15.31400', 60, 150, 26, 2], ['@-4.36520,15.34180', 170, 60, 45, 3], ['@-4.30705,15.29530', 130, 120, 40, 2], ['@-4.30140,15.31750', 120, 200, 40, 6], ['@-4.36700,15.34550', 45, 150, 22, 2], ['@-4.32790,15.26690', 90, 160, 30, 2]],
  ronds: [['@-4.38985,15.31480', 90, 200, 34, 4], ['@-4.34807,15.30670', 90, 150, 28, 4], ['@-4.31859,15.33229', 80, 60, 26, 4], ['@-4.36724,15.32049', 70, 330, 24, 4], ['@-4.39560,15.38830', 90, 300, 14, 3], ['@-4.33370,15.25850', 150, 200, 45, 4]],
  ponts: [['@-4.31090,15.28853', 120, 150, 26, 4], ['@-4.35034,15.21195', 90, 60, 14, 3], ['@-4.38502,15.36050', 120, 200, 22, 4], ['@-4.32058,15.27468', 130, 30, 30, 4], ['@-4.39873,15.39654', 110, 340, 18, 4], ['@-4.39316,15.38186', 130, 100, 30, 4]],
  // Kinshasa district by district; "@lat,lon" instead of a landmark
  quartiers: [['@-4.3445,15.3045', 420, 160, 170, 5], ['@-4.3885,15.3400', 420, 200, 150, 5], ['@-4.3290,15.2720', 460, 220, 150, 10], ['@-4.3650,15.2480', 560, 200, 190, 10], ['@-4.4150,15.3900', 480, 160, 180, 5], ['@-4.3245,15.3190', 420, 210, 130, 10]],
  // At eye level or just above the roofs
  rues: [['@-4.3075,15.2990', 90, 200, 16, 8], ['@-4.3035,15.3085', 110, 120, 20, 14], ['@-4.3290,15.3080', 60, 200, 9, 3], ['@-4.3880,15.3400', 55, 150, 8, 3], ['@-4.3700,15.3440', 80, 40, 12, 4], ['@-4.3380,15.2750', 60, 100, 9, 3]],
  hautes: [['@-4.3080,15.2960', 190, 160, 60, 10], ['@-4.3330,15.3150', 170, 200, 70, 3], ['@-4.3480,15.3000', 170, 30, 70, 3], ['@-4.3260,15.3420', 260, 120, 90, 5], ['@-4.3230,15.2450', 220, 200, 80, 5], ['@-4.4150,15.3900', 170, 160, 70, 3]],
  fleuve: [['@-4.3030,15.3000', 1700, 20, 210, 40], ['@-4.3105,15.2930', 320, 250, 60, 25], ['@-4.3000,15.3200', 520, 340, 130, 10], ['echangeur', 900, 200, 230, 90], ['@-4.3700,15.3440', 600, 310, 150, 10], ['@-4.3075,15.2990', 150, 110, 14, 12]],
  pistes: [['@-4.3265,15.3275', 1500, 195, 420, 0], ['@-4.3245,15.3240', 420, 170, 80, 5], ['@-4.3857,15.4446', 2600, 330, 700, 0], ['@-4.3900,15.4470', 520, 330, 90, 8], ['@-4.3265,15.3275', 420, 80, 70, 5], ['@-4.3870,15.4410', 380, 20, 60, 8]],
  arbres: [['@-4.3290,15.3080', 28, 200, 4, 5], ['@-4.3880,15.3400', 40, 150, 12, 3], ['@-4.3445,15.3045', 120, 160, 45, 3]],
  paris: [['eiffel', 900, 150, 260, 130], ['triomphe', 420, 115, 150, 20], ['louvre', 600, 200, 190, 10], ['arche', 700, 285, 210, 70], ['notredame', 420, 160, 130, 25], ['sacrecoeur', 520, 175, 170, 40]],
  addis: [['cbe', 900, 200, 240, 100], ['au', 520, 210, 170, 40], ['adwa', 700, 150, 220, 10], ['cbe', 4200, 170, 700, 60]],
  kigali: [['kcc', 520, 160, 150, 20], ['kct', 620, 200, 230, 40], ['arena', 700, 120, 210, 10], ['kct', 3600, 120, 620, 60]],
  nairobi: [['kicc', 620, 130, 210, 60], ['britam', 700, 200, 230, 90], ['kicc', 3600, 170, 560, 60], ['gtc', 800, 20, 250, 90]],
  brazza: [['nabemba', 620, 150, 190, 60], ['sainteanne', 260, 230, 90, 24], ['jumelles', 700, 120, 190, 60], ['congres', 420, 60, 130, 12]],
  lubumbashi: [['terril', 900, 40, 220, 40], ['cathedrale', 280, 150, 90, 15], ['mazembe', 420, 40, 140, 8]],
  goma: [['chukudu', 260, 200, 70, 6], ['cathedrale', 1800, 180, 420, 200], ['unite', 700, 200, 230, 10]],
  mbujimayi: [['cathedrale', 260, 100, 90, 14], ['bonzola', 620, 200, 210, 6]],
  matadi: [['pont', 900, 80, 240, 60], ['port', 700, 330, 210, 10], ['cathedrale', 420, 330, 160, 15]],
  // Places known by every Kinois: squares, roundabouts, flyovers
  lieux1: [['@-4.34145,15.31400', 130, 200, 60, 3], ['@-4.33805,15.30512', 120, 170, 55, 3], ['@-4.33560,15.30340', 260, 200, 90, 8], ['@-4.32424,15.30600', 150, 190, 65, 2], ['@-4.30140,15.31800', 260, 240, 90, 5], ['@-4.38990,15.44590', 260, 215, 60, 8]],
  lieux3: [['shekinah', 210, 200, 90, 6], ['arena', 190, 150, 90, 8], ['crown', 130, 190, 60, 26], ['jumelles', 330, 200, 90, 50], ['kimpwanza', 120, 200, 45, 5], ['ndjiliville', 210, 140, 60, 6]],
  lieux2: [['@-4.31090,15.28850', 190, 200, 70, 4], ['@-4.32060,15.27480', 200, 160, 70, 4], ['@-4.32790,15.26690', 180, 200, 70, 4], ['@-4.38940,15.31480', 170, 200, 70, 3], ['@-4.34805,15.30671', 120, 200, 50, 3], ['@-4.38440,15.35970', 260, 200, 80, 4]],
  // Institutions, by local metres ("#x,z"): palaces, ministries, camps, courts, hospitals, universities
  // Official buildings one by one, closer
  etatA: [['#-5527,4716', 210, 10, 70, 6], ['#-5527,4700', 190, 195, 60, 6], ['#-5514,4545', 90, 185, 26, 7], ['#-5513,4560', 45, 200, 12, 7], ['#-5358,3938', 170, 200, 60, 8], ['#-5309,4413', 190, 20, 70, 6]],
  etatB: [['#-1941,3838', 230, 200, 110, 4], ['#-1960,3830', 90, 200, 30, 5], ['#-9547,1620', 120, 60, 40, 2], ['#-8913,1692', 90, 20, 45, 3], ['#-3392,1079', 140, 200, 50, 5], ['#-6632,3580', 220, 200, 80, 30]],
  etatC: [['#-2127,-8470', 110, 190, 30, 6], ['#-2764,-7655', 260, 200, 90, 5], ['#-3740,342', 200, 200, 70, 7], ['#-4330,520', 190, 20, 75, 2], ['#-10640,720', 190, 20, 75, 2], ['#735,-4985', 150, 20, 60, 2]],
  etatD: [['#-2392,4279', 130, 200, 50, 6], ['#-5233,3470', 190, 200, 70, 12], ['#-5839,2950', 170, 200, 60, 8], ['#-5422,3711', 190, 10, 60, 8], ['#-5088,4614', 90, 200, 35, 4], ['#-3287,1188', 170, 200, 60, 5]],
  etat1: [['#-5505,4712', 330, 20, 130, 8], ['#-5510,4538', 230, 0, 80, 6], ['#-5090,4614', 200, 200, 80, 8], ['#-5420,3850', 260, 160, 100, 10], ['#-5840,2960', 230, 200, 90, 14], ['#-5351,4408', 240, 160, 90, 10]],
  etat2: [['#-9561,1527', 480, 90, 200, 6], ['#-9080,1881', 260, 120, 90, 10], ['#-10381,1097', 900, 120, 330, 5], ['#-4719,912', 700, 200, 260, 5], ['#-4912,1606', 220, 200, 80, 8], ['#903,-4684', 700, 200, 260, 5]],
  etat3: [['#-2374,4280', 220, 200, 90, 8], ['#-4057,4342', 200, 200, 80, 8], ['#-3393,1075', 260, 200, 90, 8], ['#-2110,-8442', 900, 200, 330, 10], ['#-3737,365', 420, 200, 160, 8], ['#-2720,3867', 420, 200, 150, 8]],
  etat4: [['#-1940,3838', 380, 200, 150, 6], ['#2443,1905', 900, 200, 300, 6], ['#-6527,3389', 420, 200, 150, 8], ['#-7967,-6555', 520, 200, 190, 8], ['#-2571,3739', 420, 160, 160, 5], ['#-5449,4320', 700, 200, 260, 8]],
  rp1: [['#-7981,1250', 190, 200, 75, 3], ['#-1687,-4960', 170, 200, 70, 3], ['#-1808,464', 170, 200, 70, 3], ['#-6140,2700', 190, 200, 75, 4], ['#-4603,3770', 190, 200, 75, 4], ['#-5752,2412', 150, 200, 60, 3]],
  rp3: [['#-7990,1235', 60, 200, 32, 3], ['#-8176,-6800', 85, 200, 42, 3], ['#-12293,98', 80, 200, 40, 3]],
  rp2: [['#-560,-648', 130, 200, 55, 3], ['#-8206,-6701', 190, 200, 75, 3], ['#-13104,-591', 190, 200, 75, 4], ['#-12293,98', 190, 200, 75, 3], ['#-2282,618', 160, 200, 65, 3], ['#594,-3833', 160, 200, 65, 3]],
  // Landmarks carried over from the KINSHASA 3D Blender add-on
  kin3d: [['soldat', 45, 200, 14, 5], ['victoire', 75, 30, 22, 9], ['equity', 160, 20, 45, 35], ['sozacom', 230, 190, 70, 50], ['mall', 120, 230, 35, 9], ['cfk', 330, 200, 120, 25], ['aba', 260, 190, 110, 4]],
  kin3dnear: [['soldat', 16, 190, 5, 4], ['victoire', 30, 200, 12, 12], ['equity', 60, 15, 8, 20], ['sozacom', 70, 175, 10, 25], ['mall', 55, 250, 6, 9], ['cfk', 150, 120, 30, 25], ['aba', 70, 180, 12, 4]],
  bd30near: [['@-4.30640,15.29790', 30, 200, 4, 5]],
  bd30: [['@-4.30580,15.30140', 45, 150, 6, 3], ['@-4.30695,15.29583', 60, 300, 8, 3], ['@-4.30509,15.30437', 220, 200, 60, 3]],
  // Roofs of ordinary houses from a low circuit: waiting columns, satellite dishes, tanks
  toits: [['@-4.3220,15.2960', 30, 200, 22, 0], ['@-4.3075,15.2990', 40, 200, 30, 5], ['@-4.3160,15.3180', 25, 140, 16, 0]],
  gombe: [['pullman', 620, 40, 190, 40], ['poste', 520, 200, 160, 20], ['gare', 460, 230, 140, 15], ['palais', 620, 30, 190, 15], ['martyrs', 620, 140, 240, 10], ['cathedrale', 420, 200, 130, 15]],
};
if (process.argv[1]?.endsWith('city.mjs')) {
  const [name, list, time = 'afternoon', weather = 'clear'] = process.argv.slice(2), ids = list.split(','), W = +(process.env.W ?? 800), H = Math.round(W * 0.5625), cells = [], bad = [];
  const cols = 3, queue = ids.map((id) => id), done = {};
  const one = async (key) => {
    // "set:0,2" would clash with the list separator: "set:0-2" takes a range, so that sets can be split between browsers
    const [id, range] = key.split(':'), [from, to] = range ? range.split('-').map(Number) : [0, 99], c = ['magasin', 'etatA', 'etatB', 'etatC', 'etatD', 'etat1', 'etat2', 'etat3', 'etat4', 'rp1', 'rp2', 'rp3', 'ponts', 'ronds', 'brazza', 'gombe', 'kin3d', 'kin3dnear', 'bd30', 'bd30near', 'toits', 'rues', 'hautes', 'quartiers', 'fleuve', 'pistes', 'arbres', 'lieux1', 'lieux2', 'lieux3', 'trafic'].includes(id) ? 'kinshasa' : id, { browser, page, errors } = await open({ url: `http://localhost:5173/dev/showroom.html?c=${c}&t=${time}&w=${weather}&life=${process.env.LIFE ?? 1}`, width: W, height: H, settings: { quality: process.env.Q ?? 'high', adaptive: false } });
    done[key] = [];
    try {
      for (let k = 0; !(await page.evaluate(() => !!window.__SIM__?.world)); k++) { const e = bad.find((b) => b.startsWith(id + ': [boot]')); if (e || k > 150) throw new Error(e ? 'the city did not load' : 'no answer after 60 s'); await sleep(400); }
      for (const v of VIEWS[id].slice(from, (to ?? from) + 1)) {
        const ok = await page.evaluate((v) => { const S = window.__SIM__, at = v[0][0] === '@' ? v[0].slice(1).split(',').map(Number) : null, xz = v[0][0] === '#' ? v[0].slice(1).split(',').map(Number) : null, m = xz ? { x: xz[0], z: xz[1] } : at ? { x: (at[1] - 15.33) * 111319.5 * Math.cos((4.345 * Math.PI) / 180), z: (at[0] + 4.345) * 110574 } : S.world.landmarks.find((l) => l.id === v[0]) ?? (S.world[v[0]]?.x ? S.world[v[0]] : null); if (!m) return S.world.landmarks.map((l) => l.id).join(' '); const a = (v[2] * Math.PI) / 180, g = Math.max(0, S.earth.ground(m.x, m.z)), c = S.cam; c.x = m.x + Math.sin(a) * v[1]; c.z = m.z + Math.cos(a) * v[1]; c.y = Math.max(g + v[3], S.earth.ground(c.x, c.z) + 12); c.h = a + Math.PI; c.p = Math.atan2(c.y - g - v[4], v[1]); c.fov = 0.85; return ''; }, v);
        if (ok) { bad.push(`${id}: no ${v[0]} in ${ok}`); continue; }
        // Slow software rendering leaves the city little time to build itself: do it here, between two images
        await page.evaluate(async () => { const { world, cam } = window.__SIM__, c = cam.globalPosition ?? cam.position ?? cam; for (let t = performance.now(), calm = 0; performance.now() - t < 32000 && calm < 6; ) { world.update(c.x, c.z, c.y, 60); calm = world.settled() ? calm + 1 : 0; await new Promise((r) => setTimeout(r, 15)); } });
        await sleep(+(process.env.WAIT ?? 900));
        done[key].push(await page.screenshot({ type: 'jpeg', quality: 88, timeout: 60000 }));
      }
    } catch (e) { bad.push(id + ': ' + e.message.slice(0, 200)); }
    for (const e of new Set(errors)) if (!/ERR_ABORTED|404/.test(e)) bad.push(id + ': ' + e.slice(0, 300));
    await browser.close();
  };
  await Promise.all(Array.from({ length: Math.min(3, ids.length) }, async () => { for (let q; (q = queue.shift()); ) await one(q); }));
  let row = 0;
  for (const id of ids) { done[id].forEach((b, i) => cells.push({ input: b, left: (i % cols) * W, top: (row + Math.floor(i / cols)) * H })); row += Math.ceil(done[id].length / cols); }
  await sharp({ create: { width: cols * W, height: Math.max(1, row) * H, channels: 3, background: '#111' } }).composite(cells).jpeg({ quality: 84 }).toFile(path.join(OUT, name + '.jpg'));
  console.log(name, cells.length, 'images', bad.length ? '\n' + bad.join('\n') : 'no error');
  process.exit(0);
}
