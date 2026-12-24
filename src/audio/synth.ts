/** Building blocks for the synthesised soundscape: noise beds, tones and one-shots. No audio files are used. */
export class Synth {
  readonly white: AudioBuffer;
  readonly brown: AudioBuffer;
  readonly crackle: AudioBuffer;
  constructor(readonly ctx: BaseAudioContext) {
    const n = ctx.sampleRate * 4, make = (fn: (d: Float32Array) => void) => { const b = ctx.createBuffer(1, n, ctx.sampleRate); fn(b.getChannelData(0)); return b; };
    this.white = make((d) => { for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1; seam(d); });
    this.brown = make((d) => { let l = 0; for (let i = 0; i < n; i++) { l = (l + 0.02 * (Math.random() * 2 - 1)) / 1.02; d[i] = l * 3.5; } seam(d); });
    // Sparse asymmetric pulses: the tearing quality of a jet exhaust
    this.crackle = make((d) => { let e = 0; for (let i = 0; i < n; i++) { if (Math.random() < 0.0022) e = 0.5 + Math.random() * 0.5; d[i] = (Math.random() * 1.2 - 0.25) * e; e *= 0.985; } seam(d); });
  }
}
function seam(d: Float32Array) {
  const k = 2000, n = d.length;
  for (let i = 0; i < k; i++) { const t = i / k; d[n - k + i] = d[n - k + i] * (1 - t) + d[i] * t; }
}

const now = (c: BaseAudioContext) => c.currentTime;
export const glide = (p: AudioParam, v: number, c: BaseAudioContext, tc = 0.06) => { if (Number.isFinite(v)) p.setTargetAtTime(v, now(c), tc); };

/** Looping noise through a filter with its own level. */
export class NoiseLayer {
  readonly gain: GainNode;
  readonly filter: BiquadFilterNode;
  private src: AudioBufferSourceNode;
  constructor(private s: Synth, out: AudioNode, buf: AudioBuffer, type: BiquadFilterType, freq: number, q = 0.7) {
    const c = s.ctx;
    this.src = c.createBufferSource();
    this.src.buffer = buf;
    this.src.loop = true;
    this.filter = c.createBiquadFilter();
    this.filter.type = type;
    this.filter.frequency.value = freq;
    this.filter.Q.value = q;
    this.gain = c.createGain();
    this.gain.gain.value = 0;
    this.src.connect(this.filter).connect(this.gain).connect(out);
    this.src.start(0, Math.random() * 3);
  }
  set(g: number, f?: number, rate?: number) {
    glide(this.gain.gain, g, this.s.ctx);
    if (f !== undefined) glide(this.filter.frequency, Math.min(18000, Math.max(20, f)), this.s.ctx);
    if (rate !== undefined) glide(this.src.playbackRate, rate, this.s.ctx);
  }
  stop() {
    try { this.src.stop(); } catch { /* already stopped */ }
    this.gain.disconnect();
  }
}

/** Oscillator with level control and optional custom harmonics. */
export class Tone {
  readonly gain: GainNode;
  readonly osc: OscillatorNode;
  constructor(private s: Synth, out: AudioNode, wave: OscillatorType | number[], freq = 100) {
    const c = s.ctx;
    this.osc = c.createOscillator();
    if (typeof wave === 'string') this.osc.type = wave;
    else { const im = new Float32Array(wave.length + 1), re = new Float32Array(wave.length + 1); wave.forEach((a, i) => { const ph = (i * 2.4) % 6.28; im[i + 1] = a * Math.cos(ph); re[i + 1] = a * Math.sin(ph); }); this.osc.setPeriodicWave(c.createPeriodicWave(re, im)); }
    this.osc.frequency.value = freq;
    this.gain = c.createGain();
    this.gain.gain.value = 0;
    this.osc.connect(this.gain).connect(out);
    this.osc.start();
  }
  set(g: number, f?: number, tc = 0.05) {
    glide(this.gain.gain, g, this.s.ctx, tc);
    if (f !== undefined) glide(this.osc.frequency, Math.max(1, f), this.s.ctx, tc);
  }
  stop() {
    try { this.osc.stop(); } catch { /* already stopped */ }
    this.gain.disconnect();
  }
}

/** Short filtered noise burst. */
export function burst(s: Synth, out: AudioNode, o: { f0: number; f1?: number; q?: number; type?: BiquadFilterType; g: number; attack?: number; dur: number; at?: number; buf?: AudioBuffer }) {
  const c = s.ctx, t = now(c) + (o.at ?? 0), src = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
  src.buffer = o.buf ?? s.white;
  src.loop = true;
  f.type = o.type ?? 'bandpass';
  f.Q.value = o.q ?? 0.8;
  f.frequency.setValueAtTime(o.f0, t);
  if (o.f1) f.frequency.exponentialRampToValueAtTime(o.f1, t + o.dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(o.g, t + (o.attack ?? 0.005));
  g.gain.exponentialRampToValueAtTime(0.0001, t + o.dur);
  src.connect(f).connect(g).connect(out);
  src.start(t, Math.random() * 3);
  src.stop(t + o.dur + 0.05);
}

/** Short pitched blip. */
export function blip(s: Synth, out: AudioNode, o: { f: number; f1?: number; type?: OscillatorType; g: number; dur: number; at?: number; attack?: number }) {
  const c = s.ctx, t = now(c) + (o.at ?? 0), osc = c.createOscillator(), g = c.createGain();
  osc.type = o.type ?? 'sine';
  osc.frequency.setValueAtTime(o.f, t);
  if (o.f1) osc.frequency.exponentialRampToValueAtTime(o.f1, t + o.dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(o.g, t + (o.attack ?? 0.004));
  g.gain.exponentialRampToValueAtTime(0.0001, t + o.dur);
  osc.connect(g).connect(out);
  osc.start(t);
  osc.stop(t + o.dur + 0.05);
}

/** Plucked string rendered once per note (Karplus-Strong), used by the menu music. */
export function pluckBuffer(c: BaseAudioContext, freq: number, dur = 1.8, bright = 0.5): AudioBuffer {
  const sr = c.sampleRate, n = Math.floor(sr * dur), b = c.createBuffer(1, n, sr), d = b.getChannelData(0), p = Math.max(2, Math.round(sr / freq)), l = new Float32Array(p);
  let last = 0;
  for (let i = 0; i < p; i++) { const w = Math.random() * 2 - 1; last = last * (1 - bright) + w * bright; l[i] = last; }
  for (let i = 0, k = 0; i < n; i++) { const a = l[k], q = l[(k + 1) % p]; d[i] = a * Math.min(1, (n - i) / (sr * 0.1)); l[k] = (a + q) * 0.4975; k = (k + 1) % p; }
  return b;
}
