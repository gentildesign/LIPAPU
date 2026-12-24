import type { Say } from '@/atc/speech';
import { lang } from '@/core/i18n';
import { settings } from '@/settings/SettingsManager';
import { blip, burst, NoiseLayer, type Synth } from './synth';

/**
 * Radio messages. The words are spoken by the voices installed on the player's own device (browser speech synthesis);
 * the game adds the push-to-talk click, the carrier hiss and the squelch tail. A browser gives no access to the sound of
 * its synthetic voice, so the voice itself cannot be band-filtered: that would need recorded clips.
 */
export class RadioVoice {
  private bed: NoiseLayer | null = null;
  private band: NoiseLayer | null = null;
  private voices: SpeechSynthesisVoice[] = [];
  private until = 0;
  private token = 0;
  private timer = 0;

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
  /** The device can speak the language of the game. */
  get available() {
    return this.choices().length > 0;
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
    this.synth?.cancel();
    this.bed?.stop();
    this.band?.stop();
    this.bed = this.band = null;
  }
  pause(on: boolean) {
    if (on) this.synth?.pause(); else this.synth?.resume();
  }
}
