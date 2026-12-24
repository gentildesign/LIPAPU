// CC0 surface textures from Poly Haven, recompressed to WebP in public/textures.
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { fileURLToPath } from 'node:url';

const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'textures');
fs.mkdirSync(OUT, { recursive: true });
// local name -> [poly haven asset, diffuse size, normal size (0 = none)]
const LIST = {
  asphalt: ['asphalt_02', 1024, 512], tarmac: ['clean_asphalt', 512, 0], grass: ['leafy_grass', 1024, 512], drygrass: ['sparse_grass', 1024, 0],
  laterite: ['red_laterite_soil_stones', 1024, 512], sand: ['aerial_sand', 1024, 0], rock: ['rock_face_03', 1024, 512],
  iron: ['worn_corrugated_iron', 1024, 512], rust: ['rusty_corrugated_iron', 1024, 0], tiles: ['clay_roof_tiles_02', 1024, 512],
  plaster: ['beige_wall_001', 1024, 512], concrete: ['concrete_wall_008', 1024, 512], pavement: ['concrete_pavement_02', 1024, 512],
  block: ['concrete_block_wall', 1024, 0], bark: ['palm_bark', 512, 0],
};
const jobs = Object.entries(LIST);
const H = { 'User-Agent': 'sim-texture-fetch/1.0' };
await Promise.all([...Array(4)].map(async () => {
  while (jobs.length) {
    const [name, [id, ds, ns]] = jobs.shift();
    try {
      if (fs.existsSync(path.join(OUT, name + '.webp')) && (!ns || fs.existsSync(path.join(OUT, name + '_n.webp')))) continue;
      const files = await (await fetch(`https://api.polyhaven.com/files/${id}`, { headers: H, signal: AbortSignal.timeout(20000) })).json();
      const get = async (k) => Buffer.from(await (await fetch(files[k]['1k'].jpg.url, { headers: H, signal: AbortSignal.timeout(60000) })).arrayBuffer());
      const dk = files.Diffuse ? 'Diffuse' : Object.keys(files).find((k) => /diff|col/i.test(k));
      const a = await sharp(await get(dk)).resize(ds, ds).webp({ quality: 80 }).toFile(path.join(OUT, name + '.webp'));
      let b = { size: 0 };
      if (ns) b = await sharp(await get('nor_gl')).resize(ns, ns).webp({ quality: 88 }).toFile(path.join(OUT, name + '_n.webp'));
      console.log(name, id, (a.size / 1024) | 0, 'KB +', (b.size / 1024) | 0, 'KB');
    } catch (e) { console.log('retry', name, e.message); jobs.push([name, [id, ds, ns]]); await new Promise((r) => setTimeout(r, 1000)); }
  }
}));
console.log('TEXTURES DONE');
