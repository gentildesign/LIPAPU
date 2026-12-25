import type { Say } from '@/atc/speech';
import { lang } from '@/core/i18n';
import { settings } from '@/settings/SettingsManager';
import { blip, burst, NoiseLayer, type Synth } from './synth';

type Role = 'atc' | 'pilot';
/** One recorded voice: a single sound file and, for each piece of sentence, where it starts and how long it lasts. */
interface Reel {
  clips: Record<string, [number, number]>;
  buf: AudioBuffer;
}
const POSTS = ['gnd', 'twr', 'dep', 'app', 'ctr'];
/** The same speaker at another pitch passes for another controller. */
const PITCH = [1.05, 0.95, 1.1, 1, 0.91];

/**
 * Radio messages. Recorded voices (tools/record-voices.mjs, already filtered like a VHF set) are put together piece by
 * piece; when they are missing, or not loaded yet, the voices installed on the player's device read the sentence
 * instead. The game adds the push-to-talk click, the carrier hiss and the squelch tail.
 */
export class RadioVoice {
  private bed: NoiseLayer | null = null;
  private band: NoiseLayer | null = null;
  private voices: SpeechSynthesisVoice[] = [];
  private until = 0;
  private token = 0;
  private timer = 0;
  private reels = new Map<string, Reel>();
  private asked = new Set<string>();
  private playing: AudioBufferSourceNode[] = [];

  /** Loads the recorded voices of the language of the game, once. */
  async prepare(ctx: BaseAudioContext) {
    const l = lang;
    if (this.asked.has(l)) return;
    this.asked.add(l);
    try {
      const base = `${import.meta.env.BASE_URL}voices/`, index = (await (await fetch(base + 'index.json')).json()) as Record<string, { lang: string; role: Role; clips: Reel['clips'] }>;
      await Promise.all(Object.entries(index).filter(([, v]) => v.lang === l).map(async ([id, v]) => {
        const r = await fetch(`${base}${id}.mp3`);
        if (!r.ok) throw new Error('HTTP ' + r.status);
        this.reels.set(id, { clips: v.clips, buf: await ctx.decodeAudioData(await r.arrayBuffer()) });
      }));
    } catch (e) {
      // No connection: the voice of the device is used, and the next message tries again
      console.warn('[radio]', e);
      setTimeout(() => this.asked.delete(l), 20000);
    }
  }
  private reel(who: Role, kind: string): Reel | null {
    const L = [...this.reels].filter(([id]) => id.startsWith(`${lang}-${who}`)).sort(([a], [b]) => (a < b ? -1 : 1));
    return L.length ? L[Math.max(0, POSTS.indexOf(kind)) % L.length][1] : null;
  }
  /** Plays the pieces one after the other; returns the length, or 0 when most of the sentence is not recorded. */
  private play(s: Synth, out: AudioNode, m: Say, who: Role, kind: string, level: number, end: () => void): number {
    const r = this.reel(who, kind), words = m.k.filter((k) => k !== ',');
    if (!r || words.some((k) => !r.clips[k.toLowerCase()])) return 0;
    const g = s.ctx.createGain(), rate = who === 'pilot' ? 1.03 : PITCH[Math.max(0, POSTS.indexOf(kind))], t0 = s.ctx.currentTime + 0.09;
    g.gain.value = level;
    g.connect(out);
    let t = t0, last: AudioBufferSourceNode | null = null;
    for (const k of m.k) {
      if (k === ',') { t += 0.1; continue; }
      const [at, dur] = r.clips[k.toLowerCase()], n = s.ctx.createBufferSource();
      n.buffer = r.buf;
      n.playbackRate.value = rate;
      n.connect(g);
      n.start(t, at, dur);
      this.playing.push((last = n));
      // Said in one breath: the tail of a word runs into the next one
      t += dur / rate - 0.045;
    }
    if (last) last.onended = () => { this.playing.length = 0; g.disconnect(); end(); };
    return t - t0 + 0.12;
  }
  private cut() {
    for (const n of this.playing) { n.onended = null; try { n.stop(); } catch { /* not started yet */ } }
    this.playing.length = 0;
  }

  constructor() {
    const S = this.synth;
    if (!S) return;
    const load = () => { this.voices = S.getVoices(); };
    load();
    S.addEventListener?.('voiceschanged', load);
  }
  private get synth(): SpeechSynthesis | null {
    return typeof speechSynthesis === 'undefined' ? null : speechSynthesis;
  }
  /** Voices of the game language, those of the device first. */
  private choices(): SpeechSynthesisVoice[] {
    if (!this.voices.length) this.voices = this.synth?.getVoices() ?? [];
    return this.voices.filter((v) => v.lang.toLowerCase().startsWith(lang)).sort((a, b) => Number(b.localService) - Number(a.localService) || Number(/fr-FR|en-GB|en-US/.test(b.lang)) - Number(/fr-FR|en-GB|en-US/.test(a.lang)));
  }
  /** Something can read the messages in the language of the game. */
  get available() {
    return this.recorded || this.choices().length > 0;
  }
  get recorded() {
    return !!this.reel('atc', 'twr');
  }
  get busy() {
    return performance.now() < this.until;
  }

  say(s: Synth | null, out: AudioNode | null, m: Say, who: 'atc' | 'pilot', kind: string, inCockpit: boolean): number {
    const st = settings.get(), id = ++this.token, L = this.choices(), words = m.k.join(' ').replace(/ ,/g, ','), guess = 0.7 + words.length * 0.062, vol = Math.min(1, st.radioVolume * Math.sqrt(st.masterVolume) * (inCockpit ? 1 : 0.8));
    const quiet = st.muted || vol < 0.01;
    this.until = performance.now() + guess * 1000 + 400;
    clearTimeout(this.timer);
    const live = s && out && s.ctx.state === 'running' && !quiet;
    if (live) {
      // Key click, then the hiss of the carrier under the voice
      burst(s, out, { f0: 2400, q: 1.2, g: 0.32, dur: 0.045 });
      blip(s, out, { f: 170, g: 0.16, dur: 0.05 });
      this.bed ??= new NoiseLayer(s, out, s.white, 'bandpass', 1650, 0.9);
      this.band ??= new NoiseLayer(s, out, s.crackle, 'bandpass', 1100, 1.4);
      this.bed.set(who === 'atc' ? 0.03 : 0.012, 1650);
      this.band.set(who === 'atc' ? 0.05 : 0.0);
    }
    let over = false;
    const end = () => {
      if (over || id !== this.token) return;
      over = true;
      clearTimeout(this.timer);
      this.until = 0;
      this.bed?.set(0);
      this.band?.set(0);
      if (live) burst(s, out, { f0: 1900, f1: 2600, q: 0.7, g: 0.2, dur: 0.13, attack: 0.004 });
    };
    this.cut();
    if (s) void this.prepare(s.ctx);
    if (live && st.atcVoice) {
      const d = this.play(s, out, m, who, kind, inCockpit ? 1 : 0.8, end);
      if (d) { this.synth?.cancel(); this.until = performance.now() + (d + 0.6) * 1000; this.timer = window.setTimeout(end, (d + 1.5) * 1000); return d; }
    }
    if (!st.atcVoice || quiet || !L.length || !this.synth) { this.timer = window.setTimeout(end, guess * 1000); return guess; }
    const u = new SpeechSynthesisUtterance(words), local = L.filter((v) => v.localService), pool = local.length ? local : L;
    // One voice per position, so that a change of frequency brings a new controller
    u.voice = pool[who === 'pilot' ? 0 : ['gnd', 'twr', 'dep', 'app', 'ctr'].indexOf(kind) % pool.length] ?? pool[0];
    if (who === 'atc' && pool.length > 1 && u.voice === pool[0]) u.voice = pool[1];
    u.lang = u.voice.lang;
    u.rate = who === 'atc' ? 1.22 : 1.12;
    u.pitch = who === 'atc' ? [0.95, 0.8, 1.05, 0.88, 1][Math.max(0, ['gnd', 'twr', 'dep', 'app', 'ctr'].indexOf(kind))] : 0.9;
    u.volume = vol;
    u.onend = u.onerror = end;
    this.synth.cancel();
    this.synth.speak(u);
    this.until = performance.now() + guess * 2600;
    this.timer = window.setTimeout(end, guess * 2600);
    return guess * 0.7;
  }
  hush() {
    this.token++;
    clearTimeout(this.timer);
    this.until = 0;
    this.cut();
    this.synth?.cancel();
    this.bed?.stop();
    this.band?.stop();
    this.bed = this.band = null;
  }
  pause(on: boolean) {
    // Recorded pieces stop with the sound of the whole game
    if (on) this.synth?.pause(); else this.synth?.resume();
  }
}
