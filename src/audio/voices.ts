import { clamp, clamp01, lerp, smoothstep } from '@/core/math';
import type { Telemetry } from '@/core/types';
import type { VehicleDef } from '@/vehicles/catalog';
import { SHAPES } from '@/vehicles/models/shapes';
import { blip, burst, glide, NoiseLayer, Tone, type Synth } from './synth';

export interface VoiceExtra {
  stall: boolean;
  overspeed: boolean;
  gearWarn: boolean;
  /** Thrust reversers open. */
  reverse: boolean;
  load: number;
}
export interface VoiceCtx extends VoiceExtra {
  /** Flight deck, passenger cabin or outside. */
  place: 'deck' | 'cabin' | 'out';
  /** Pitch change from the closing speed between aircraft and camera. */
  dop: number;
  dist: number;
  att: number;
  /** 1 = heard from behind, -1 = from the front. */
  back: number;
  muffle: number;
}
export interface EngineVoice {
  update(dt: number, t: Telemetry, x: VoiceCtx): void;
  stop(): void;
}

/** Shared output stage: overall level, an "outside / behind a wall" low-pass, wind, wheels and warnings. */
abstract class Voice implements EngineVoice {
  protected out: GainNode;
  protected lp: BiquadFilterNode;
  protected parts: { stop(): void }[] = [];
  private wind: NoiseLayer;
  private flow: NoiseLayer;
  private roll: NoiseLayer;
  private horn: Tone;
  private clack: Tone;
  private on: boolean[] = [];
  constructor(protected s: Synth, bus: AudioNode) {
    this.lp = s.ctx.createBiquadFilter();
    this.lp.type = 'lowpass';
    this.lp.frequency.value = 12000;
    this.out = s.ctx.createGain();
    this.out.connect(this.lp).connect(bus);
    this.wind = this.n(s.white, 'bandpass', 700, 0.45);
    this.flow = this.n(s.brown, 'bandpass', 240, 0.6);
    this.roll = this.n(s.brown, 'lowpass', 130);
    this.horn = this.o('square', 420);
    this.clack = this.o('square', 9);
  }
  protected n(buf: AudioBuffer, type: BiquadFilterType, f: number, q = 0.7, to: AudioNode = this.out) { const l = new NoiseLayer(this.s, to, buf, type, f, q); this.parts.push(l); return l; }
  protected o(w: OscillatorType | number[], f = 100, to: AudioNode = this.out) { const l = new Tone(this.s, to, w, f); this.parts.push(l); return l; }
  protected stage(level: number, cut: number) { glide(this.out.gain, level, this.s.ctx); glide(this.lp.frequency, clamp(cut, 90, 18000), this.s.ctx); }
  /** Air over the airframe: speed, then the rush added by gear, flaps and air brakes. `ref` = cruise indicated speed. */
  protected air(t: Telemetry, x: VoiceCtx, ref: number, k = 1) {
    const inn = x.place !== 'out', q = clamp(t.ias / ref, 0, 1.6), fl = t.flaps / Math.max(1, t.flapSteps);
    this.wind.set((x.place === 'deck' ? 0.34 : x.place === 'cabin' ? 0.2 : 0.1) * k * q * q, 380 + 700 * q);
    this.flow.set((inn ? 0.9 : 0.35) * k * q * q * (t.gear * 0.55 + t.spoilers * 0.8 + fl * 0.35), 150 + 220 * q + t.spoilers * 60);
    this.roll.set(t.onGround ? clamp(t.speed / 60, 0, 1.2) * (inn ? 1 : 0.4) : 0, 90 + t.speed * 1.4);
    // Stick-shaker style stall warning, gear horn and overspeed clacker
    const near = x.place === 'deck' ? 1 : 0;
    this.horn.set(near * (x.stall ? 0.035 : x.gearWarn ? 0.02 : 0), x.stall ? 330 + Math.sin(this.s.ctx.currentTime * 40) * 60 : 480);
    this.clack.set(near * (x.overspeed ? 0.05 : 0), 9);
  }
  /** Starter and light-off: a rumble when an engine comes to life, a sigh when it is cut. */
  protected starts(t: Telemetry, x: VoiceCtx, big: number) {
    t.engines.forEach((e, i) => {
      if (this.on[i] === undefined) this.on[i] = e.running;
      if (this.on[i] === e.running) return;
      this.on[i] = e.running;
      const g = x.place === 'out' ? 1 : 0.5;
      if (e.running) { burst(this.s, this.out, { f0: 90, f1: 340 / big, type: 'lowpass', g: 0.7 * g, dur: 1.8, attack: 0.35, buf: this.s.brown }); } else burst(this.s, this.out, { f0: 900, f1: 120, type: 'lowpass', g: 0.3 * g, dur: 2.6, attack: 0.1 });
    });
  }
  abstract update(dt: number, t: Telemetry, x: VoiceCtx): void;
  stop() {
    for (const p of this.parts) p.stop();
    this.lp.disconnect();
  }
}
const mean = (t: Telemetry) => (t.engines.length ? t.engines.reduce((a, e) => a + e.n1, 0) / t.engines.length : 0);

/** Turbofans: fan whine, buzz-saw at high power, broadband exhaust, reversers. Size, bypass and place follow the aircraft. */
export class FanVoice extends Voice {
  private roar = this.n(this.s.brown, 'lowpass', 300);
  private hiss = this.n(this.s.white, 'bandpass', 2400, 0.5);
  private whine = this.o('sine', 900);
  private whine2 = this.o('sine', 1350);
  private beat = this.o('sine', 905);
  private buzz = this.o([1, 0.8, 0.6, 0.7, 0.45, 0.5, 0.3, 0.3, 0.2], 90);
  private rev = this.n(this.s.white, 'bandpass', 620, 0.5);
  private starter = this.o('sawtooth', 200);
  /** Pitch of the engine: large fans turn slowly and sound deep. */
  private readonly pitch: number;
  private readonly rear: number;
  private readonly bypass: number;
  constructor(s: Synth, bus: AudioNode, private def: VehicleDef) {
    super(s, bus);
    const S = SHAPES[def.id] ?? SHAPES.narrow;
    this.pitch = Math.pow(1.12 / S.engineR, 0.55) * (def.spec.engines > 2 ? 1.12 : 1);
    this.rear = S.engine === 'rear' ? 1 : 0;
    this.bypass = clamp01((S.engineR - 0.5) / 1.5);
  }
  update(_dt: number, t: Telemetry, x: VoiceCtx) {
    const n = mean(t), k = clamp01((n - 0.1) / 0.9), f = this.pitch * x.dop, inn = x.place !== 'out', cab = x.place === 'cabin', by = this.bypass;
    // Rear engines are barely heard from the cockpit and very present at the back of the cabin
    const seat = x.place === 'deck' ? 1 - this.rear * 0.6 : 1.25;
    this.roar.set((0.16 * k + 1.5 * k ** 2.4) * (inn ? 0.42 * seat : (0.7 + 0.5 * Math.max(0, x.back)) * (1.2 - by * 0.3)), lerp(130, inn ? 420 : 1200 - by * 350, k) * f);
    this.hiss.set((0.02 + 0.2 * k * k) * (inn ? 0.12 * seat : 1) * (n > 0.03 ? 1 : 0), lerp(900, 3400, k) * f);
    const front = 0.5 + 0.5 * Math.max(0, -x.back), w = clamp01(n * 5);
    this.whine.set(w * (inn ? 0.012 * seat : 0.055) * front, (320 + 2500 * n) * f);
    this.beat.set(w * (inn ? 0.007 * seat : 0.022) * front * (this.def.spec.engines > 1 ? 1 : 0), (320 + 2500 * n) * f * 1.0045);
    this.whine2.set(w * (inn ? 0.006 * seat : 0.028) * (1.25 - by * 0.5), (470 + 3720 * n) * f);
    this.buzz.set(smoothstep(0.7, 0.98, n) * (inn ? (cab ? 0.075 : 0.045) : 0.06) * by * (0.4 + 0.6 * Math.max(0, inn ? 0.6 : -x.back)), (44 + 60 * n) * f);
    this.rev.set(x.reverse ? (0.2 + k) * (inn ? 0.55 : 0.8) : 0, (420 + 500 * k) * f);
    const st = t.engines.find((e) => e.starting && !e.running);
    this.starter.set(st ? (inn ? 0.012 : 0.03) : 0, 120 + (st?.n1 ?? 0) * 1500);
    this.starts(t, x, 1 + by);
    this.air(t, x, 130);
    this.stage(inn ? 0.9 : x.att * 1.5, x.place === 'deck' ? 2600 : cab ? 1700 : 14000 * x.muffle);
  }
}

/** Propellers: blade-passing beat, engine firing or turbine whistle, two engines slightly out of step. */
export class PropVoice extends Voice {
  private blade: Tone;
  private blade2: Tone;
  private fire: Tone;
  private slap = this.n(this.s.white, 'bandpass', 900, 0.7);
  private exhaust = this.n(this.s.brown, 'lowpass', 260);
  private turbine = this.o('sine', 3000);
  private starter = this.o('sawtooth', 60);
  private readonly piston: boolean;
  private readonly blades: number;
  private readonly rpm: number;
  constructor(s: Synth, bus: AudioNode, private def: VehicleDef) {
    super(s, bus);
    const S = SHAPES[def.id] ?? SHAPES.trainer;
    this.piston = def.spec.power === 'piston';
    this.blades = S.blades ?? 2;
    this.rpm = this.piston ? 2550 : def.id === 'atr' ? 1200 : 1700;
    const h = this.piston ? [1, 0.75, 0.6, 0.45, 0.35, 0.28, 0.2, 0.14, 0.1] : [1, 0.5, 0.32, 0.2, 0.12, 0.08];
    this.blade = this.o(h, 80);
    this.blade2 = this.o(h, 81);
    this.fire = this.o([0.5, 1, 0.45, 0.7, 0.3, 0.4, 0.2, 0.25, 0.12], 40);
  }
  update(_dt: number, t: Telemetry, x: VoiceCtx) {
    const n = mean(t), inn = x.place !== 'out', p = this.piston, run = clamp01(n * 6), two = this.def.spec.engines > 1;
    // Pistons change speed with power; turboprops hold theirs and only change pitch and torque
    const rpm = p ? this.rpm * (0.26 + 0.74 * clamp01((n - 0.05) / 0.95)) : this.rpm * smoothstep(0, 0.5, n) * (0.82 + 0.18 * n), f = ((rpm * this.blades) / 60) * x.dop, load = clamp01((n - 0.2) / 0.8);
    const side = inn ? 1 : 0.6 + 0.4 * Math.sqrt(1 - Math.min(1, x.back * x.back));
    this.blade.set(run * (0.035 + 0.12 * load) * (inn ? 0.85 : 1.15) * side, f, 0.05);
    this.blade2.set(two ? run * (0.025 + 0.09 * load) * (inn ? 0.85 : 1.1) * side : 0, f * 1.012, 0.05);
    this.fire.set(p ? run * (0.05 + 0.1 * load) * (inn ? 0.8 : 1) : 0, ((rpm / 60) * (two ? 3 : 2) * x.dop) / 2, 0.05);
    this.slap.set(run * (0.012 + 0.09 * load) * (inn ? 0.25 : 1), (700 + 1100 * load) * x.dop);
    this.exhaust.set(run * (0.12 + 0.55 * load) * (inn ? 0.6 : 0.9), 130 + 380 * load);
    this.turbine.set(p ? 0 : run * (inn ? 0.008 : 0.035) * (0.5 + 0.5 * Math.max(0, inn ? 0.4 : -x.back)), (1500 + 3100 * n) * x.dop);
    const st = t.engines.find((e) => e.starting && !e.running);
    this.starter.set(st ? (inn ? 0.05 : 0.04) : 0, p ? 26 + Math.sin(this.s.ctx.currentTime * 24) * 7 : 200 + (st?.n1 ?? 0) * 1800);
    this.starts(t, x, 0.8);
    this.air(t, x, p ? 62 : 105, p ? 1.25 : 1);
    this.stage(inn ? (p ? 1.05 : 0.95) : x.att * 1.5, x.place === 'deck' ? (p ? 3600 : 2400) : x.place === 'cabin' ? 1700 : 12000 * x.muffle);
  }
}

/** Afterburning jet: crackling exhaust, hard compressor whine and a low roar that shakes with reheat. */
export class JetVoice extends Voice {
  private shape: WaveShaperNode;
  private roar: NoiseLayer;
  private crack: NoiseLayer;
  private mid = this.n(this.s.white, 'bandpass', 900, 0.6);
  private low = this.n(this.s.brown, 'lowpass', 90);
  private whine = this.o('sine', 1800);
  private whine2 = this.o('triangle', 2650);
  private size: number;
  private lastM = 0;
  constructor(s: Synth, bus: AudioNode, def: VehicleDef) {
    super(s, bus);
    this.size = def.id === 'raptor' ? 0.84 : def.id === 'viper' ? 1.16 : 1;
    this.shape = s.ctx.createWaveShaper();
    this.shape.curve = Float32Array.from({ length: 257 }, (_, i) => Math.tanh(((i - 128) / 128) * 2.6));
    this.shape.connect(this.out);
    this.roar = this.n(s.brown, 'lowpass', 500, 0.7, this.shape);
    this.crack = this.n(s.crackle, 'highpass', 300, 0.5, this.shape);
  }
  update(_dt: number, t: Telemetry, x: VoiceCtx) {
    const n = mean(t), k = clamp01((n - 0.12) / 0.88), ab = t.afterburner, f = this.size * x.dop, inn = x.place !== 'out', be = 0.55 + 0.75 * Math.max(0, x.back);
    this.roar.set((0.1 * k + 0.95 * k ** 2.2 + ab * 0.55) * (inn ? 0.42 : be), lerp(160, 900, k) * f * (1 + ab * 0.35));
    this.crack.set((k ** 5 * 0.45 + ab * 1.0) * (inn ? 0.1 : be), 260 * f, f);
    this.mid.set((0.03 + 0.26 * k * k + ab * 0.2) * (inn ? 0.25 : 1) * (n > 0.03 ? 1 : 0), lerp(500, 1500, k) * f);
    this.low.set((ab * 1.7 + k ** 3 * 0.5) * (inn ? 0.9 : be), 75 + ab * 30);
    this.whine.set(clamp01(n * 5) * (inn ? 0.03 : 0.07) * (0.35 + 0.65 * Math.max(0, -x.back)), (700 + 3300 * n) * f);
    this.whine2.set(clamp01(n * 5) * (inn ? 0.014 : 0.03), (1040 + 5100 * n) * f);
    this.starts(t, x, 1);
    this.air(t, x, 230, 1 + Math.max(0, t.g - 2) * 0.13);
    // A listener outside the Mach cone hears almost nothing until the jet has passed
    const cone = !inn && t.mach > 1 && x.back < -0.2 ? 0.06 : 1;
    if (!inn && t.mach > 1 && this.lastM <= -0.2 && x.back > -0.2 && x.dist < 900) { blip(this.s, this.out, { f: 62, f1: 24, g: 1.6, dur: 1.2 }); blip(this.s, this.out, { f: 66, f1: 26, g: 1.4, dur: 1.2, at: 0.1 }); }
    this.lastM = x.back;
    this.stage((inn ? 0.7 : x.att * 1.55) * cone, inn ? 3600 : 16000 * x.muffle);
  }
}
export const voiceFor = (s: Synth, bus: AudioNode, d: VehicleDef): EngineVoice => (d.spec.cls === 'fighter' ? new JetVoice(s, bus, d) : d.spec.power === 'jet' ? new FanVoice(s, bus, d) : new PropVoice(s, bus, d));
