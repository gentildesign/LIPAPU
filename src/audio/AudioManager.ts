import { clamp, smoothstep } from '@/core/math';
import type { Say } from '@/atc/speech';
import type { CameraMode, Telemetry } from '@/core/types';
import { settings } from '@/settings/SettingsManager';
import { atmo } from '@/weather/atmosphere';
import type { VehicleDef } from '@/vehicles/catalog';
import { RadioVoice } from './radio';
import { blip, burst, glide, NoiseLayer, pluckBuffer, Synth, Tone } from './synth';
import { voiceFor, type EngineVoice, type VoiceExtra } from './voices';

export interface Listener {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  /** Camera forward and up. */
  fx: number; fy: number; fz: number;
  ux: number; uy: number; uz: number;
}
export interface Surroundings {
  /** 0..1 closeness of a busy city, countryside, sea or river, airport. */
  city: number;
  nature: number;
  water: number;
  agl: number;
  airport: number;
}
type Bus = 'engine' | 'env' | 'ui' | 'music' | 'radio';
const C = 343;

/** All sound in the game. Created on the first user gesture; every voice is synthesised. */
export class AudioManager {
  private ctx: AudioContext | null = null;
  private syn!: Synth;
  private master!: GainNode;
  /** Last node before the speakers, read by the sound test. */
  out!: AudioNode;
  private bus = {} as Record<Bus, GainNode>;
  private voice: EngineVoice | null = null;
  private pending: VehicleDef | null = null;
  private readonly rt = new RadioVoice();
  private env: Ambience | null = null;
  private music: Music | null = null;
  private wantMusic = false;
  private duck = 1;
  private lis: Listener = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, fx: 0, fy: 0, fz: 1, ux: 0, uy: 1, uz: 0 };
  /** Last failure, shown in the settings screen instead of breaking the game. */
  error: string | null = null;

  constructor() {
    const go = () => { this.unlock(); };
    window.addEventListener('pointerdown', go, { passive: true });
    window.addEventListener('keydown', go);
    settings.subscribe(() => this.applyVolumes());
    document.addEventListener('visibilitychange', () => { if (!this.ctx) return; if (document.hidden) void this.ctx.suspend(); else void this.ctx.resume(); });
  }
  get ready() {
    return !!this.ctx && this.ctx.state === 'running';
  }

  /** Browsers only allow sound after a gesture; safe to call repeatedly. */
  unlock() {
    if (this.ctx) { if (this.ctx.state === 'suspended' && !document.hidden) void this.ctx.resume(); return; }
    try {
      const c = (this.ctx = new AudioContext({ latencyHint: 'interactive' }));
      this.syn = new Synth(c);
      const comp = c.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.ratio.value = 5;
      comp.attack.value = 0.004;
      comp.release.value = 0.18;
      this.master = c.createGain();
      // Safety at the very end: straight up to 0.7, then a soft bend that never passes 0.98
    const half = c.createGain(), soft = c.createWaveShaper();
    half.gain.value = 0.5;
    soft.curve = Float32Array.from({ length: 1025 }, (_, i) => { const x = (i - 512) / 256, a = Math.abs(x); return a < 0.7 ? x : Math.sign(x) * (0.7 + 0.28 * Math.tanh((a - 0.7) / 0.28)); });
    this.master.connect(comp).connect(half).connect(soft).connect(c.destination);
    this.out = soft;
      for (const b of ['engine', 'env', 'ui', 'music', 'radio'] as Bus[]) { this.bus[b] = c.createGain(); this.bus[b].connect(this.master); }
      this.applyVolumes();
      if (this.pending) this.setVehicle(this.pending);
      if (this.wantMusic) this.setMusic(true);
    } catch (e) {
      this.error = e instanceof Error ? e.message : '?';
      this.ctx = null;
    }
  }

  private applyVolumes() {
    if (!this.ctx) return;
    const s = settings.get(), sq = (v: number) => v * v;
    glide(this.master.gain, s.muted ? 0 : sq(s.masterVolume) * 1.1, this.ctx, 0.03);
    glide(this.bus.engine.gain, sq(s.engineVolume) * this.duck, this.ctx, 0.05);
    glide(this.bus.env.gain, sq(s.environmentVolume) * this.duck, this.ctx, 0.05);
    glide(this.bus.ui.gain, sq(s.uiVolume), this.ctx, 0.03);
    glide(this.bus.radio.gain, sq(s.radioVolume) * this.duck, this.ctx, 0.03);
    glide(this.bus.music.gain, sq(s.musicVolume) * 0.9, this.ctx, 0.3);
  }
  /** Lowers the world while the pause menu is open. */
  setPaused(on: boolean) {
    this.duck = on ? 0 : 1;
    this.rt.pause(on);
    this.applyVolumes();
  }

  setVehicle(def: VehicleDef | null) {
    this.voice?.stop();
    this.voice = null;
    this.env?.stop();
    this.env = null;
    this.pending = def;
    if (!def) this.hush();
    if (!this.ctx || !def) return;
    this.voice = voiceFor(this.syn, this.bus.engine, def);
    this.env = new Ambience(this.syn, this.bus.env, def.spec.seats > 1);
  }

  /** Speaks a radio message; returns about how long it lasts, in seconds. */
  radio(say: Say, who: 'atc' | 'pilot', kind: string, inCockpit: boolean): number {
    return this.rt.say(this.ctx ? this.syn : null, this.ctx ? this.bus.radio : null, say, who, kind, inCockpit);
  }
  get radioBusy() {
    return this.rt.busy;
  }
  /** The device has a voice for the language of the game. */
  get hasVoice() {
    return this.rt.available;
  }
  hush() {
    this.rt.hush();
  }

  update(dt: number, l: Listener, t: Telemetry, cam: CameraMode, sur: Surroundings, src: { x: number; y: number; z: number; vx: number; vy: number; vz: number }, extra: VoiceExtra) {
    const c = this.ctx;
    if (!c || c.state !== 'running') return;
    this.lis = l;
    const L = c.listener, place = cam === 'cockpit' ? 'deck' : cam === 'cabin' ? 'cabin' : 'out', inside = place !== 'out';
    if (L.positionX) {
      const at = (p: AudioParam, v: number) => p.setTargetAtTime(v, c.currentTime, 0.02);
      at(L.positionX, l.x); at(L.positionY, l.y); at(L.positionZ, -l.z);
      at(L.forwardX, l.fx); at(L.forwardY, l.fy); at(L.forwardZ, -l.fz);
      at(L.upX, l.ux); at(L.upY, l.uy); at(L.upZ, -l.uz);
    } else { L.setPosition(l.x, l.y, -l.z); L.setOrientation(l.fx, l.fy, -l.fz, l.ux, l.uy, -l.uz); }
    const dx = l.x - src.x, dy = l.y - src.y, dz = l.z - src.z, d = Math.max(1, Math.hypot(dx, dy, dz));
    // Doppler from the closing speed between aircraft and camera
    const vr = ((src.vx - l.vx) * dx + (src.vy - l.vy) * dy + (src.vz - l.vz) * dz) / d, dop = inside ? 1 : clamp(C / (C - clamp(vr, -300, 300)), 0.55, 1.9);
    // Exhaust side is louder than the intake side
    const back = -(dx * Math.sin(t.heading) + dz * Math.cos(t.heading)) / d;
    this.voice?.update(dt, t, { ...extra, place, dop, dist: d, att: inside ? 1 : clamp(26 / (d + 10), 0.02, 1.15), back, muffle: inside ? 1 : 1 - smoothstep(200, 3000, d) * 0.8 });
    this.env?.update(dt, sur, place, t, l);
  }

  private pan(x: number, y: number, z: number, ref = 12, bus: Bus = 'env'): AudioNode | null {
    const c = this.ctx;
    if (!c || c.state !== 'running' || Math.hypot(x - this.lis.x, y - this.lis.y, z - this.lis.z) > 900) return null;
    const p = c.createPanner();
    p.panningModel = 'equalpower';
    p.distanceModel = 'inverse';
    p.refDistance = ref;
    p.rolloffFactor = 1.1;
    p.positionX.value = x; p.positionY.value = y; p.positionZ.value = -z;
    p.connect(this.bus[bus]);
    setTimeout(() => p.disconnect(), 6000);
    return p;
  }

  /** World one-shots. */
  at(name: 'horn' | 'bighorn' | 'crash' | 'thud' | 'squeal' | 'thunder' | 'splash' | 'boom', x: number, y: number, z: number, g = 1) {
    const o = this.pan(x, y, z, name === 'thunder' || name === 'boom' ? 400 : 12);
    if (!o) return;
    const s = this.syn;
    switch (name) {
      case 'horn': for (const f of [420, 528]) blip(s, o, { f, type: 'square', g: 0.12 * g, dur: 0.35 + Math.random() * 0.3, attack: 0.015 }); break;
      case 'bighorn': for (const f of [185, 233, 277]) blip(s, o, { f, type: 'sawtooth', g: 0.13 * g, dur: 0.8, attack: 0.03 }); break;
      case 'crash': burst(s, o, { f0: 1800, f1: 160, type: 'lowpass', g: 1.1 * g, dur: 0.9 }); burst(s, o, { f0: 4200, f1: 1500, g: 0.5 * g, dur: 0.6, at: 0.03 }); blip(s, o, { f: 90, f1: 32, g: 0.9 * g, dur: 0.6 }); break;
      case 'thud': blip(s, o, { f: 85, f1: 38, g: 0.8 * g, dur: 0.28 }); burst(s, o, { f0: 500, f1: 120, type: 'lowpass', g: 0.5 * g, dur: 0.25 }); break;
      case 'squeal': burst(s, o, { f0: 1500, f1: 1100, q: 7, g: 0.55 * g, dur: 0.55, attack: 0.03 }); break;
      case 'splash': burst(s, o, { f0: 900, f1: 260, type: 'lowpass', g: 1.1 * g, dur: 2.2, attack: 0.05 }); break;
      case 'boom': blip(s, o, { f: 60, f1: 22, g: 1.3 * g, dur: 1.4 }); blip(s, o, { f: 64, f1: 24, g: 1.1 * g, dur: 1.4, at: 0.12 }); break;
      case 'thunder': burst(s, o, { f0: 700, f1: 60, type: 'lowpass', g: 1.5 * g, dur: 4.5, attack: 0.04, buf: s.brown }); burst(s, o, { f0: 240, f1: 45, type: 'lowpass', g: 1.8 * g, dur: 6, attack: 0.5, at: 0.3, buf: s.brown }); break;
    }
  }

  /** Cabin and interface sounds, not positional. */
  play(name: 'hover' | 'click' | 'back' | 'confirm' | 'start' | 'success' | 'fail' | 'chime' | 'switch' | 'gearUp' | 'gearDown' | 'flaps' | 'tick' | 'tock' | 'touch' | 'warn' | 'unlock') {
    const c = this.ctx;
    if (!c || c.state !== 'running') return;
    const s = this.syn, u = this.bus.ui, e = this.bus.engine;
    switch (name) {
      case 'hover': blip(s, u, { f: 1900, g: 0.05, dur: 0.04 }); break;
      case 'click': blip(s, u, { f: 950, f1: 1450, g: 0.13, dur: 0.07 }); burst(s, u, { f0: 5200, g: 0.05, dur: 0.02 }); break;
      case 'back': blip(s, u, { f: 900, f1: 520, g: 0.12, dur: 0.1 }); break;
      case 'confirm': [660, 990].forEach((f, i) => blip(s, u, { f, g: 0.14, dur: 0.22, at: i * 0.07 })); break;
      case 'start': [330, 495, 660, 990].forEach((f, i) => blip(s, u, { f, type: 'triangle', g: 0.16, dur: 0.6, at: i * 0.08 })); burst(s, u, { f0: 300, f1: 4000, g: 0.09, dur: 0.7, attack: 0.35 }); break;
      case 'success': [523, 659, 784, 1047].forEach((f, i) => blip(s, u, { f, type: 'triangle', g: 0.18, dur: 0.9, at: i * 0.11 })); break;
      case 'fail': [392, 330, 262].forEach((f, i) => blip(s, u, { f, type: 'triangle', g: 0.17, dur: 0.6, at: i * 0.16 })); break;
      case 'unlock': [784, 988, 1175, 1568].forEach((f, i) => blip(s, u, { f, g: 0.13, dur: 0.7, at: i * 0.07 })); break;
      case 'chime': blip(s, u, { f: 784, g: 0.17, dur: 0.9 }); blip(s, u, { f: 622, g: 0.17, dur: 1.2, at: 0.32 }); break;
      case 'switch': burst(s, u, { f0: 2600, g: 0.13, dur: 0.03 }); blip(s, u, { f: 210, g: 0.09, dur: 0.05 }); break;
      case 'gearUp': case 'gearDown': burst(s, e, { f0: 260, f1: 420, q: 2, g: 0.5, dur: 1.8, attack: 0.25, buf: s.brown }); blip(s, e, { f: 180, f1: 230, type: 'sawtooth', g: 0.05, dur: 1.7, attack: 0.2 }); blip(s, e, { f: 95, f1: 46, g: 0.5, dur: 0.22, at: name === 'gearUp' ? 2.1 : 1.9 }); break;
      case 'flaps': blip(s, e, { f: 310, f1: 345, type: 'triangle', g: 0.09, dur: 1.3, attack: 0.12 }); break;
      case 'tick': blip(s, u, { f: 1500, type: 'triangle', g: 0.05, dur: 0.02 }); break;
      case 'tock': blip(s, u, { f: 1100, type: 'triangle', g: 0.05, dur: 0.02 }); break;
      case 'touch': burst(s, e, { f0: 1900, f1: 900, q: 3, g: 0.5, dur: 0.35 }); blip(s, e, { f: 80, f1: 36, g: 0.7, dur: 0.35 }); break;
      case 'warn': [0, 0.16].forEach((a) => blip(s, u, { f: 1650, type: 'square', g: 0.05, dur: 0.1, at: a })); break;
    }
  }

  setMusic(on: boolean) {
    this.wantMusic = on;
    if (!this.ctx) return;
    if (on && !this.music) this.music = new Music(this.syn, this.bus.music);
    else if (!on && this.music) { this.music.stop(); this.music = null; }
  }
}

/** Environment beds and random events around the listener: town, nature, rain, airport, passenger cabin. */
class Ambience {
  private hum: NoiseLayer;
  private crowd: NoiseLayer;
  private wind: NoiseLayer;
  private rain: NoiseLayer;
  private roof: NoiseLayer;
  private water: NoiseLayer;
  private cricket: Tone;
  private packs: NoiseLayer;
  private talk: NoiseLayer;
  private talk2: NoiseLayer;
  private apu: NoiseLayer;
  private apuTone: Tone;
  private bell = 0;
  private gear = 1;
  private flaps = 0;
  private t = 0;
  private next = 2;
  constructor(private s: Synth, private out: AudioNode, private people: boolean) {
    const n = (b: AudioBuffer, t: BiquadFilterType, f: number, q = 0.7) => new NoiseLayer(s, out, b, t, f, q);
    this.hum = n(s.brown, 'lowpass', 220);
    this.crowd = n(s.white, 'bandpass', 720, 2.2);
    this.wind = n(s.white, 'bandpass', 420, 0.6);
    this.rain = n(s.white, 'highpass', 1700, 0.4);
    this.roof = n(s.white, 'bandpass', 900, 0.5);
    this.water = n(s.brown, 'bandpass', 420, 0.5);
    this.cricket = new Tone(s, out, 'sine', 4300);
    this.packs = n(s.white, 'lowpass', 520);
    this.talk = n(s.white, 'bandpass', 480, 3);
    this.talk2 = n(s.white, 'bandpass', 1500, 4);
    this.apu = n(s.white, 'bandpass', 1700, 0.8);
    this.apuTone = new Tone(s, out, 'sine', 640);
  }
  update(dt: number, e: Surroundings, place: 'deck' | 'cabin' | 'out', t: Telemetry, l: Listener) {
    this.t += dt;
    const inside = place !== 'out', cabin = place === 'cabin', awake = t.engines.some((q) => q.running);
    // Air conditioning, murmur of the passengers, seat-belt chime when gear or flaps move
    this.packs.set(cabin ? 0.1 : place === 'deck' ? 0.045 : 0, cabin ? 640 : 520);
    const hum = cabin && this.people ? 0.03 : 0, S = this.t;
    this.talk.set(hum * (0.55 + 0.45 * Math.sin(S * 5.3) * Math.sin(S * 2.1)), 430 + 130 * Math.sin(S * 1.7));
    this.talk2.set(hum * 0.5 * (0.5 + 0.5 * Math.sin(S * 6.1 + 1) * Math.sin(S * 1.3)), 1450 + 350 * Math.sin(S * 2.3));
    this.bell -= dt;
    if (cabin && this.bell <= 0 && (Math.abs(t.gear - this.gear) > 0.3 || t.flaps !== this.flaps)) { this.bell = 9; blip(this.s, this.out, { f: 784, g: 0.13, dur: 0.9 }); blip(this.s, this.out, { f: 622, g: 0.13, dur: 1.2, at: 0.32 }); }
    if (this.bell <= 0) { this.gear = t.gear; this.flaps = t.flaps; }
    // Ground power units and auxiliary turbines around the stands
    const field = e.airport * (1 - smoothstep(20, 160, e.agl)) * (inside ? 0.22 : 1) * (awake && inside ? 0.4 : 1);
    this.apu.set(field * 0.05, 1500 + 120 * Math.sin(S * 0.21));
    this.apuTone.set(field * 0.006, 640);
    const low = 1 - smoothstep(60, 700, e.agl), k = inside ? 0.35 : 1, T = this.t;
    this.hum.set(e.city * 0.42 * (0.35 + 0.65 * low) * k * (1 - atmo.night * 0.35));
    // Overlapping voices: slow random amplitude on a formant band
    this.crowd.set(e.city * low * 0.05 * k * (0.6 + 0.4 * Math.sin(T * 3.1) * Math.sin(T * 1.37)) * (1 - atmo.night * 0.4), 640 + 160 * Math.sin(T * 0.9));
    this.wind.set((0.03 + Math.hypot(atmo.wind.x, atmo.wind.z) * 0.006 + smoothstep(100, 3000, e.agl) * 0.04) * (0.7 + 0.3 * Math.sin(T * 0.6) + 0.2 * Math.sin(T * 1.9)) * k, 340 + 130 * Math.sin(T * 0.43));
    this.rain.set(atmo.rain * (inside ? 0.05 : 0.2));
    this.roof.set(inside ? atmo.rain * 0.17 : 0);
    this.water.set(e.water * low * 0.3 * k * (0.75 + 0.25 * Math.sin(T * 0.8)));
    const night = atmo.night > 0.5 && atmo.rain < 0.2;
    this.cricket.set(night && !inside ? e.nature * low * 0.014 * (Math.sin(T * 34) > 0 && T % 1.3 < 0.8 ? 1 : 0) : 0, 4300, 0.008);
    this.next -= dt;
    if (this.next <= 0 && low > 0.2) {
      this.next = 1.2 + Math.random() * 5;
      const p = this.s.ctx.createPanner(), a = Math.random() * 6.283, d = 25 + Math.random() * 70;
      p.panningModel = 'equalpower'; p.refDistance = 10; p.rolloffFactor = 1;
      p.positionX.value = l.x + Math.sin(a) * d; p.positionY.value = l.y; p.positionZ.value = -(l.z + Math.cos(a) * d);
      p.connect(this.out);
      setTimeout(() => p.disconnect(), 3000);
      const g = (inside ? 0.4 : 1) * low, r = Math.random();
      if (r < e.city * 0.75) { if (Math.random() < 0.72) { const f = 380 + Math.random() * 130, u = Math.random() < 0.4 ? [0, 0.22] : [0]; for (const w of u) { blip(this.s, p, { f, type: 'square', g: 0.1 * g, dur: 0.16 + Math.random() * 0.2, at: w }); blip(this.s, p, { f: f * 1.26, type: 'square', g: 0.08 * g, dur: 0.16, at: w }); } } else blip(this.s, p, { f: 1900, f1: 2500, g: 0.07 * g, dur: 0.18 }); }
      else if (atmo.night < 0.4 && atmo.rain < 0.3) for (let i = 0; i < 3 + Math.random() * 4; i++) blip(this.s, p, { f: 2600 + Math.random() * 1400, f1: 3300 + Math.random() * 1200, g: 0.06 * g * e.nature, dur: 0.09, at: i * (0.11 + Math.random() * 0.05) });
    }
  }
  stop() {
    for (const l of [this.hum, this.crowd, this.wind, this.rain, this.roof, this.water, this.cricket, this.packs, this.talk, this.talk2, this.apu, this.apuTone]) l.stop();
  }
}

/** Original menu theme: plucked guitar figures over a slow bass and pads, generated note by note. */
class Music {
  private timer = 0;
  private next: number;
  private step = 0;
  private bufs = new Map<number, AudioBuffer>();
  private out: GainNode;
  private wet: GainNode;
  constructor(private s: Synth, bus: AudioNode) {
    const c = s.ctx;
    this.out = c.createGain();
    this.out.gain.setValueAtTime(0.0001, c.currentTime);
    this.out.gain.exponentialRampToValueAtTime(1, c.currentTime + 3);
    this.out.connect(bus);
    this.wet = c.createGain();
    this.wet.gain.value = 0.34;
    const d = c.createDelay(1), fb = c.createGain(), lp = c.createBiquadFilter();
    d.delayTime.value = 0.36;
    fb.gain.value = 0.42;
    lp.type = 'lowpass';
    lp.frequency.value = 2200;
    this.wet.connect(d).connect(lp).connect(fb).connect(d);
    lp.connect(this.out);
    this.next = c.currentTime + 0.1;
    this.timer = window.setInterval(() => this.run(), 90);
  }
  private note(m: number, at: number, g: number, bright: number) {
    const c = this.s.ctx;
    let b = this.bufs.get(m);
    if (!b) this.bufs.set(m, (b = pluckBuffer(c, 440 * 2 ** ((m - 69) / 12), m < 50 ? 2.2 : 1.6, bright)));
    const src = c.createBufferSource(), gn = c.createGain();
    src.buffer = b;
    gn.gain.value = g;
    src.connect(gn);
    gn.connect(this.out);
    gn.connect(this.wet);
    src.start(at);
  }
  private run() {
    const c = this.s.ctx, S = 60 / 104 / 2;
    while (this.next < c.currentTime + 0.4) {
      const i = this.step % 16, bar = Math.floor(this.step / 16) % 8, root = [45, 50, 52, 50, 45, 50, 52, 45][bar], at = this.next + (i % 2 ? 0.012 : 0);
      const chord = [0, 4, 7, 12, 16, 19, 24], fig = [3, 5, 4, 6, 5, 4, 3, 4, 2, 4, 3, 5, 4, 3, 2, 3], fig2 = [0, -1, 4, 5, -1, 4, 6, -1, 5, 4, -1, 3, 4, -1, 5, -1];
      const sec = Math.floor(this.step / 128) % 3;
      if (i % 8 === 0) this.note(root - 12 + (i === 8 ? 7 : 0), at, 0.5, 0.25);
      if (i === 6) this.note(root - 12 + 4, at, 0.26, 0.25);
      this.note(root + 12 + chord[fig[(i + bar) % 16]], at, 0.17 + (i % 4 === 0 ? 0.06 : 0), 0.62);
      if (sec > 0 && fig2[i] >= 0) this.note(root + 12 + chord[fig2[i]] + (sec === 2 ? 12 : 0), at + 0.02, 0.1, 0.75);
      if (i === 0) for (const k of [0, 7, 16]) blip(this.s, this.out, { f: 440 * 2 ** ((root + k - 69) / 12), type: 'triangle', g: 0.035, dur: S * 17, at: at - c.currentTime, attack: S * 5 });
      if (i % 2 === 1) burst(this.s, this.out, { f0: 7200, q: 1.2, g: i % 4 === 3 ? 0.045 : 0.022, dur: 0.05, at: Math.max(0, at - c.currentTime) });
      this.step++;
      this.next += S;
    }
  }
  stop() {
    clearInterval(this.timer);
    glide(this.out.gain, 0, this.s.ctx, 0.5);
    setTimeout(() => this.out.disconnect(), 2500);
  }
}

export const audio = new AudioManager();
