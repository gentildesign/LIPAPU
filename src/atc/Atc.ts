import { lang, T } from '@/core/i18n';
import { MS_TO_KT } from '@/core/math';
import type { WeatherKind } from '@/core/types';
import type { AirportInfo } from '@/nav/airports';
import { FT } from '@/nav/plan';
import { navData } from '@/nav/route';
import { atmo } from '@/weather/atmosphere';
import { compose, sayAltitude, sayCall, sayCity, sayDown, sayFreq, sayName, sayQnh, sayRunway, sayStation, sayWind, WORDS, type PhraseId, type Say } from './speech';

export type Phase = 'stand' | 'taxi' | 'hold' | 'takeoff' | 'climb' | 'cruise' | 'descent' | 'approach' | 'rollout' | 'taxiin' | 'parked';
type Kind = 'gnd' | 'twr' | 'dep' | 'app' | 'ctr';
export interface Station {
  icao: string;
  kind: Kind;
  name: string;
  mhz: number;
}
/** What the controllers can see of the flight. */
export interface FlightView {
  phase: Phase;
  onGround: boolean;
  agl: number;
  /** Metres above the sea. */
  altitude: number;
  speed: number;
  /** Kilometres to the destination, and to the start of the descent (negative once past it). */
  left: number;
  toDescent: number;
  engines: boolean;
  /** Lined up on the final approach within range. */
  established: boolean;
  landed: boolean;
}
export interface AtcSetup {
  from: AirportInfo | null;
  to: AirportInfo;
  km: number;
  call: { name: string; num: string };
  start: 'stand' | 'runway' | 'air' | 'final';
  runway: () => string;
  arrival: () => string;
  /** Metres above the sea. */
  cruise: number;
  approachAlt: () => number;
  weather: () => WeatherKind;
  /** The co-pilot talks. */
  auto: () => boolean;
  /** Frequencies are tuned by the radio itself. */
  tune: () => boolean;
  speak: (s: Say, who: 'atc' | 'pilot', kind: Kind) => number;
  /** The voice of the last message is still heard. */
  talking?: () => boolean;
  show: (who: string, text: string, mine: boolean) => void;
  cleared: (id: string) => void;
  fault: (text: string) => void;
}
interface Talk {
  id: string;
  st: Station;
  /** Button text; empty when the controller speaks first. */
  label: string;
  when: (v: FlightView) => boolean;
  /** No longer makes sense: dropped, with a remark when a clearance was needed. */
  skip?: (v: FlightView) => boolean;
  miss?: { say: PhraseId; fault: string };
  ask?: PhraseId;
  answer: PhraseId;
  back?: PhraseId;
  slots?: () => Record<string, Say | undefined>;
}

/** Frequencies come from published airport data; where none is published the game uses its own and says so. */
function station(a: AirportInfo, kind: Kind): Station {
  const f = navData()?.freq[a.icao] ?? [], pick = (...n: string[]) => { for (const k of n) { const q = f.find((x) => x[0] === k && x[2] > 100 && x[2] < 137.5); if (q) return q[2]; } return 0; };
  const mhz = kind === 'gnd' ? pick('GND', 'RMP', 'TWR') : kind === 'twr' ? pick('TWR', 'GND') : kind === 'dep' ? pick('DEP', 'APP', 'TWR') : kind === 'app' ? pick('APP', 'TWR') : pick('ACC', 'A/G', 'East', 'West', 'APP', 'TWR');
  return { icao: a.icao, kind, name: sayStation(lang, a.icao, mhz ? kind : 'info').t, mhz: mhz || 122.8 };
}
const PRESSURE: Record<WeatherKind, number> = { clear: 1016, cloudy: 1013, rain: 1010, fog: 1018, storm: 1006 };

/**
 * Air traffic control for one flight: a fixed order of exchanges, each offered when the flight reaches the right moment.
 * Runways, altitudes and wind are always read from the flight itself, so instructions cannot contradict each other.
 */
export class Atc {
  private i = 0;
  private readonly steps: Talk[];
  private queue: { say: Say; mine: boolean; st: Station; after?: () => void }[] = [];
  private busy = 0;
  private over = 0;
  private gap = 0;
  /** Waiting for the pilot to repeat a clearance. */
  private back: Talk | null = null;
  private waitBack = 0;
  private wait = 0;
  private view!: FlightView;
  tuned: Station;
  /** Last altitude given by a controller, metres above the sea. */
  said = 0;
  readonly stations: Station[] = [];
  readonly given = new Set<string>();
  /** For the score: exchanges done and mistakes. */
  done = 0;
  faults = 0;

  constructor(private s: AtcSetup) {
    const { from, to } = s, far = s.km > 280, plain = far || !s.arrival(), D = from ? { gnd: station(from, 'gnd'), twr: station(from, 'twr'), dep: station(from, 'dep'), ctr: station(from, 'ctr') } : null, A = { ctr: station(to, 'ctr'), app: station(to, 'app'), twr: station(to, 'twr'), gnd: station(to, 'gnd') };
    const alt = (m: number) => sayAltitude(lang, m * FT), air = (v: FlightView) => !v.onGround && v.agl > 25, S: Talk[] = [];
    // An altitude keeps the value it had when it was first spoken: the read-back always matches the clearance
    const fixed: Record<string, number> = {}, keep = (k: string, m: () => number) => (fixed[k] ??= this.said = m()), low = () => { const was = (fixed.before ??= this.said || s.cruise), m = keep('approach', s.approachAlt); return was - m > 40 ? m : null; };
    if (D && s.start === 'stand') S.push({ id: 'taxi', st: D.gnd, label: T('Request taxi'), when: (v) => v.engines && v.onGround, skip: air, ask: 'taxiAsk', answer: 'taxiAns', back: 'taxiBack' });
    if (D && (s.start === 'stand' || s.start === 'runway')) {
      S.push({ id: 'takeoff', st: D.twr, label: T('Request take-off'), when: (v) => v.phase === 'hold' && v.engines, skip: air, miss: { say: 'lateTo', fault: T('Take-off without clearance') }, ask: 'toAsk', answer: 'toAns', back: 'toBack' });
      if (D.dep.mhz !== D.twr.mhz) S.push({ id: 'dephand', st: D.twr, label: '', when: (v) => air(v) && v.agl > 150, skip: (v) => v.established || v.landed, answer: 'depHand', back: 'depHandBack', slots: () => ({ st2: sayStation(lang, D.dep.icao, D.dep.kind), freq: sayFreq(lang, D.dep.mhz) }) });
      S.push({ id: 'climb', st: D.dep, label: T('Report airborne'), when: (v) => air(v) && v.agl > 190, skip: (v) => v.landed || v.established, ask: 'depAsk', answer: plain ? 'depAns' : 'depShort', back: plain ? 'depBack' : 'depShortBack', slots: () => ({ alt: alt(keep('climb', () => s.cruise)), city: sayCity(from!.icao) }) });
    }
    if (far && D && s.start !== 'final') {
      S.push({ id: 'enroute', st: D.ctr, label: T('Call en-route control'), when: (v) => air(v) && (v.phase === 'cruise' || v.altitude > s.cruise * 0.85), skip: (v) => v.toDescent < 0, ask: 'ctrAsk', answer: 'ctrAns', back: 'ctrBack', slots: () => ({ alt: alt(s.cruise) }) });
      S.push({ id: 'weather', st: A.ctr, label: '', when: (v) => v.toDescent < 160, answer: 'wxAns', back: 'wxBack', slots: () => ({ wx: sayName(WORDS[lang].wx[s.weather()]), city: sayCity(to.icao) }) });
      S.push({ id: 'descent', st: A.ctr, label: T('Request descent'), when: (v) => v.toDescent < 25, skip: (v) => v.landed, ask: 'descAsk', answer: 'descAns', back: 'descBack', slots: () => ({ alt: alt(keep('descent', s.approachAlt)), st2: sayStation(lang, A.app.icao, A.app.kind), freq: sayFreq(lang, A.app.mhz) }) });
    }
    if (s.start !== 'final') S.push({ id: 'approach', st: A.app, label: T('Request approach'), when: (v) => air(v) && !!s.arrival() && (far ? v.left < 95 : v.toDescent < 4 || v.left < 18), skip: (v) => v.landed || v.established, ask: 'appAsk', answer: 'appAns', back: 'appBack', slots: () => { const m = low(); return { alt: alt(fixed.before), down: m === null ? undefined : sayDown(lang, m * FT, false), going: m === null ? undefined : sayDown(lang, m * FT, true) }; } });
    if (A.app.mhz !== A.twr.mhz && s.start !== 'final') S.push({ id: 'twrhand', st: A.app, label: '', when: (v) => v.established, skip: (v) => v.landed, answer: 'twrHand', back: 'twrHandBack', slots: () => ({ st2: sayStation(lang, A.twr.icao, A.twr.kind), freq: sayFreq(lang, A.twr.mhz) }) });
    S.push({ id: 'landing', st: A.twr, label: T('Request landing'), when: (v) => air(v) && v.established, skip: (v) => v.landed && v.onGround, miss: { say: 'lateLdg', fault: T('Landing without clearance') }, ask: 'ldgAsk', answer: 'ldgAns', back: 'ldgBack' });
    S.push({ id: 'parking', st: A.gnd, label: T('Request parking'), when: (v) => v.landed && v.onGround && v.speed < 17, ask: 'gndAsk', answer: 'gndAns', back: 'gndBack', slots: () => ({ city: sayCity(to.icao) }) });
    this.steps = S;
    for (const q of S) if (!this.stations.some((x) => x.mhz === q.st.mhz && x.icao === q.st.icao)) this.stations.push(q.st);
    this.tuned = S[0].st;
  }

  get current(): Talk | null {
    return this.steps[this.i] ?? null;
  }
  /** What the pilot can say now. */
  options(): { id: string; label: string }[] {
    if (this.busy > 0 || this.queue.length || !this.view) return [];
    if (this.back) return [{ id: 'back', label: T('Read back') }];
    const c = this.current;
    return c && c.label && c.when(this.view) ? [{ id: c.id, label: c.label }] : [];
  }
  get waiting() {
    return this.options().length > 0;
  }
  get speaking() {
    return this.busy > 0;
  }
  private slots(t: Talk): Record<string, Say | undefined> {
    const s = this.s, w = atmo.wind, kt = Math.hypot(w.x, w.z) * MS_TO_KT, dir = (Math.atan2(-w.x, -w.z) * 57.2958 + 360) % 360;
    return { cs: sayCall(lang, s.call.name, s.call.num), st: sayStation(lang, t.st.icao, t.st.mhz === 122.8 ? 'info' : t.st.kind), rwy: sayRunway(lang, s.runway()), arw: sayRunway(lang, s.arrival()), qnh: sayQnh(lang, PRESSURE[s.weather()]), wind: sayWind(lang, dir, kt), ...t.slots?.() };
  }
  private push(t: Talk, id: PhraseId, mine: boolean, after?: () => void) {
    this.queue.push({ say: compose(lang, id, this.slots(t)), mine, st: t.st, after });
  }

  /** The pilot speaks: sends the request or repeats the clearance that is waiting. */
  talk(): boolean {
    const o = this.options()[0];
    if (!o) return false;
    const c = this.current!;
    if (!this.s.tune() && this.tuned.mhz !== c.st.mhz) { this.s.show(T('No answer'), T('Nobody answers on {0}. Select {1} on {2}.', this.tuned.mhz.toFixed(2), c.st.name, c.st.mhz.toFixed(2)), false); return false; }
    this.tuned = c.st;
    if (this.back) { const b = this.back; this.back = null; this.push(b, b.back!, true, () => this.complete(b)); }
    else { this.push(c, c.ask!, true); this.reply(c); }
    return true;
  }
  private reply(c: Talk) {
    this.push(c, c.answer, false, () => {
      this.given.add(c.id);
      this.s.cleared(c.id);
      if (!c.back) this.complete(c);
      else if (this.s.auto()) this.push(c, c.back, true, () => this.complete(c));
      else { this.back = c; this.waitBack = 14; }
    });
  }
  private complete(c: Talk) {
    if (this.current !== c) return;
    this.done++;
    this.i++;
    this.wait = 0;
    this.gap = 1.2;
    if (this.s.tune() && this.current) this.tuned = this.current.st;
  }
  tuneTo(st: Station) {
    this.tuned = st;
  }
  /** Climbing away from an approach that did not work out: the landing clearance is asked again. */
  goAround(alt: number) {
    const k = this.steps.findIndex((q) => q.id === 'landing');
    if (k < 0 || this.i < k) return;
    this.queue.length = 0;
    this.back = null;
    this.i = k;
    this.given.delete('landing');
    const t = this.steps[k], a = sayAltitude(lang, alt * FT), S = this.slots(t);
    this.queue.push({ say: compose(lang, 'goBack', { ...S, alt: a }), mine: true, st: t.st }, { say: compose(lang, 'goAround', { ...S, alt: a }), mine: false, st: t.st });
  }

  update(dt: number, v: FlightView) {
    this.view = v;
    if (this.busy > 0) { this.busy -= dt; this.over += dt; if (this.busy > 0) return; if (this.s.talking?.() && this.over < 16) { this.busy = 0.15; return; } this.over = 0; this.gap = 0.45; this.after?.(); this.after = undefined; }
    if (this.gap > 0) { this.gap -= dt; return; }
    const u = this.queue.shift();
    if (u) {
      this.busy = Math.max(0.6, this.s.speak(u.say, u.mine ? 'pilot' : 'atc', u.st.kind));
      this.s.show(u.mine ? T('You') : u.st.name, u.say.t, u.mine);
      this.after = u.after;
      return;
    }
    if (this.back) {
      this.waitBack -= dt;
      if (this.waitBack < 0) { const b = this.back; this.back = null; this.faults++; this.s.fault(T('Clearance not read back')); this.push(b, 'again', false, () => this.complete(b)); }
      return;
    }
    const c = this.current;
    if (!c) return;
    if (c.skip?.(v) && !this.given.has(c.id)) {
      if (c.miss) { this.faults++; this.s.fault(c.miss.fault); this.push(c, c.miss.say, false); }
      this.i++;
      return;
    }
    if (!c.when(v)) { this.wait = 0; return; }
    if (!c.ask) { this.tuned = c.st; this.reply(c); return; }
    this.wait += dt;
    if (this.s.auto() && this.wait > 1.4) this.talk();
  }
  private after: (() => void) | undefined;
}
