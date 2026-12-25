/**
 * Records the radio voices once, offline, with ElevenLabs text to speech: `node tools/record-voices.mjs [voice ids…]`.
 * Every voice reads the word list of src/atc/speech.ts in a few takes; the timings returned with the sound cut it into
 * clips. Result: public/voices/<voice>.mp3 (one file per voice, already filtered like a VHF radio) and
 * public/voices/index.json (where each piece starts and how long it lasts).
 *
 * The key is never stored here: it comes from ELEVENLABS_API_KEY, or is added by the network of the cloud session.
 * `--dry` only counts characters, `--keep` reuses the takes already recorded in the work folder (WORK).
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { boot } from './qa/node.mjs';

const ROOT = path.resolve(import.meta.dirname, '..'), OUT = path.join(ROOT, 'public/voices'), WORK = process.env.WORK ?? path.join(ROOT, 'node_modules/.voices');
/** Voice, accent asked for, and what it plays. */
export const CAST = [
  { id: 'fr-atc1', lang: 'fr', role: 'atc', voice: 'onwK4e9ZLuTAKqWW03F9', tag: '[thick Congolese accent from Kinshasa] [calm]', stability: 0.5 },
  { id: 'fr-atc2', lang: 'fr', role: 'atc', voice: 'EXAVITQu4vr4xnSDxMaL', tag: '[strong Congolese accent] [calm]', stability: 0.5 },
  { id: 'fr-atc3', lang: 'fr', role: 'atc', voice: 'nPczCjzI2devNBz1zQrb', tag: '[strong West African French accent] [calm]', stability: 0.5 },
  { id: 'fr-pilot', lang: 'fr', role: 'pilot', voice: 'JBFqnCBsd6RMkjVDRZzb', tag: '[strong Congolese accent] [calm]', stability: 0.5 },
  { id: 'en-atc1', lang: 'en', role: 'atc', voice: 'onwK4e9ZLuTAKqWW03F9', tag: '[strong Congolese accent] [calm]', stability: 0.5 },
  { id: 'en-atc2', lang: 'en', role: 'atc', voice: 'EXAVITQu4vr4xnSDxMaL', tag: '[strong Kenyan accent] [calm]', stability: 0.5 },
  { id: 'en-pilot', lang: 'en', role: 'pilot', voice: 'JBFqnCBsd6RMkjVDRZzb', tag: '[strong Congolese accent] [calm]', stability: 0.5 },
];
/** How a name is written for the reader when its spelling would mislead. */
const SPOKEN = { fr: { QNH: 'Q N H', FlyKAA: 'Fly Ka', RwandAyr: 'Rwandair', Turkich: 'Turkish', Kargolux: 'Cargolux', Kenia: 'Kénia', Ethiopean: 'Ethiopian', Azky: 'Aski', 'Air Franse': 'Air France', 'Kongo Airways': 'Congo Airways', 'Air Kongo': 'Air Congo', 'Mbuji-Mayi': 'Mbouji-Mayi' }, en: { QNH: 'Q N H', FlyKAA: 'Fly Kah', RwandAyr: 'Rwandair', Turkich: 'Turkish', Kargolux: 'Cargolux', Kenia: 'Kenya', Ethiopean: 'Ethiopian', Azky: 'Asky', 'Air Franse': 'Air France', 'Kongo Airways': 'Congo Airways', 'Air Kongo': 'Air Congo' } };
const args = process.argv.slice(2), dry = args.includes('--dry'), keep = args.includes('--keep'), only = args.filter((a) => !a.startsWith('--')), TEMPO = 1.24;

process.chdir(ROOT);
const b = await boot(), { roleVocabulary } = await b.load('/src/atc/speech.ts');
fs.mkdirSync(WORK, { recursive: true });
fs.mkdirSync(OUT, { recursive: true });
const indexFile = path.join(OUT, 'index.json'), index = fs.existsSync(indexFile) ? JSON.parse(fs.readFileSync(indexFile)) : {};

async function take(c, n, words) {
  const file = path.join(WORK, `${c.id}_${n}.json`);
  if (keep && fs.existsSync(file)) { const d = JSON.parse(fs.readFileSync(file)); if (d.words.join('|') === words.join('|')) return d; }
  const said = words.map((w) => SPOKEN[c.lang][w] ?? w), text = `${c.tag} ${said.map((w) => w + '.').join(' ')}`;
  const key = process.env.ELEVENLABS_API_KEY, body = JSON.stringify({ text, model_id: 'eleven_v3', voice_settings: { stability: c.stability } });
  const out = execFileSync('curl', ['-s', '--fail-with-body', '--max-time', '180', '-X', 'POST', '-H', 'Content-Type: application/json', ...(key ? ['-H', `xi-api-key: ${key}`] : []), '-d', '@-', `https://api.elevenlabs.io/v1/text-to-speech/${c.voice}/with-timestamps?output_format=mp3_44100_128`], { input: body, maxBuffer: 1 << 28 });
  const d = { words, said, text, ...JSON.parse(out) };
  fs.writeFileSync(file, JSON.stringify(d));
  return d;
}
const samples = (mp3, filter) => { const raw = execFileSync('ffmpeg', ['-v', 'error', '-i', mp3, '-af', filter, '-ac', '1', '-ar', '22050', '-f', 's16le', '-'], { maxBuffer: 1 << 28 }); return new Int16Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + (raw.byteLength & ~1))); };

let total = 0;
for (const c of CAST) {
  if (only.length && !only.includes(c.id)) continue;
  const words = roleVocabulary(c.lang, c.role), chunks = [[]];
  for (const w of words) { const k = chunks[chunks.length - 1]; if (k.join('. ').length + w.length > 430) chunks.push([w]); else k.push(w); }
  const chars = chunks.reduce((s, k) => s + c.tag.length + 1 + k.reduce((q, w) => q + (SPOKEN[c.lang][w] ?? w).length + 2, 0), 0);
  total += chars;
  console.log(c.id, words.length, 'clips', chunks.length, 'takes', chars, 'characters');
  if (dry) continue;
  const parts = [], clips = {}, SR = 22050, gap = new Int16Array(SR * 0.06);
  let at = 0;
  for (let n = 0; n < chunks.length; n++) {
    const d = await take(c, n, chunks[n]), mp3 = path.join(WORK, `${c.id}_${n}.mp3`), A = d.alignment, all = A.characters.join('');
    fs.writeFileSync(mp3, Buffer.from(d.audio_base64, 'base64'));
    const pcm = samples(mp3, 'highpass=f=60'), env = (t) => { let m = 0; for (let i = Math.max(0, Math.round((t - 0.01) * SR)); i < Math.min(pcm.length, (t + 0.01) * SR); i++) m = Math.max(m, Math.abs(pcm[i])); return m; };
    let from = c.tag.length;
    const spans = d.said.map((w) => { const i = all.indexOf(w, from); from = i + w.length; return i < 0 ? null : [A.character_start_times_seconds[i], A.character_end_times_seconds[i + w.length - 1]]; });
    spans.forEach((s, i) => {
      if (!s) { console.warn('  not found', d.words[i]); return; }
      // Widen to the silence around the word, without touching its neighbours
      const lo = i ? (spans[i - 1]?.[1] ?? 0) : 0, hi = spans[i + 1]?.[0] ?? pcm.length / SR, loud = 420;
      let a = Math.max(lo, s[0] - 0.16), z = Math.min(hi, s[1] + 0.45);
      while (a < s[1] && env(a) < loud) a += 0.01;
      // The word ends where the sound stays low for a while
      let end = s[0]; for (let t = a; t < z; t += 0.01) if (env(t) > loud) end = t;
      a = Math.max(0, a - 0.025); z = Math.min(z, end + 0.05);
      const cut = pcm.slice(Math.round(a * SR), Math.round(z * SR)), f = Math.min(cut.length >> 1, 180);
      let peak = 1; for (const v of cut) peak = Math.max(peak, Math.abs(v));
      const g = Math.min(5, 23000 / peak);
      for (let q = 0; q < cut.length; q++) cut[q] = cut[q] * g * Math.min(1, q / f, (cut.length - q) / f);
      if (z - a < 0.12) console.warn('  very short', d.words[i], (z - a).toFixed(2));
      clips[d.words[i].toLowerCase()] = [at / SR, cut.length / SR];
      parts.push(cut, gap);
      at += cut.length + gap.length;
    });
  }
  const pcmFile = path.join(WORK, c.id + '.raw'), len = parts.reduce((s, p) => s + p.length, 0), whole = new Int16Array(len);
  let o = 0; for (const p of parts) { whole.set(p, o); o += p.length; }
  fs.writeFileSync(pcmFile, Buffer.from(whole.buffer));
  // Narrow band, hard compression and a little saturation: a VHF receiver
  const vhf = `atempo=${TEMPO},highpass=f=340:p=2,lowpass=f=3300:p=2,acompressor=threshold=0.08:ratio=8:attack=3:release=60:makeup=3,volume=1.7,asoftclip=type=tanh:threshold=0.75,equalizer=f=1700:t=q:w=1:g=3`;
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 's16le', '-ar', String(SR), '-ac', '1', '-i', pcmFile, '-af', vhf, '-ar', '22050', '-b:a', '40k', path.join(OUT, c.id + '.mp3')]);
  index[c.id] = { lang: c.lang, role: c.role, clips: Object.fromEntries(Object.entries(clips).map(([w, [s, l]]) => [w, [+(s / TEMPO).toFixed(3), +(l / TEMPO).toFixed(3)]])) };
  console.log('  ', Object.keys(clips).length, 'clips', (len / SR / TEMPO).toFixed(0) + ' s', (fs.statSync(path.join(OUT, c.id + '.mp3')).size / 1024).toFixed(0) + ' KB');
  fs.writeFileSync(indexFile, JSON.stringify(index));
}
console.log('total characters', total);
await b.close();
