import { T } from '@/core/i18n';
import { clamp, clamp01 } from '@/core/math';
import type { Telemetry } from '@/core/types';
import { live, radio } from '@/game/state';
import { AIRPORTS, type AirportInfo } from '@/nav/airports';
import type { AircraftSystems } from '@/sim/systems/Systems';
import { drawGround, prepareChart, project } from '@/ui/hud/chart';
import type { C2 } from '../core/Cockpit';
import type { CockpitBus } from '../core/types';

/**
 * Integrated glass cockpit of the light single-engine aircraft (LX 1000 suite): primary flight display, multi-function
 * display with the engine strip, their keys and knobs, and the stand-by dials. Everything shown is read from the
 * simulation; every key changes what is shown or what the aircraft does.
 */
const KT = 1.943844, FT = 3.28084, DEG = 180 / Math.PI, RAD = Math.PI / 180, NM = 1.852, KG_GAL = 2.72;
export const COL = { MAG: '#ff3cff', GRN: '#21f53b', CYN: '#2de4ff', WHT: '#ffffff', YEL: '#ffe600', RED: '#ff2b1c', AMB: '#ffb000', GRY: '#8e979e', BG: '#000000' };
const FNT = '"Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
const RANGES = [1, 2, 3, 5, 7.5, 10, 15, 20, 25, 30, 40, 50, 75, 100, 150, 200];

// ------------------------------------------------------------ small helpers
function tx(c: C2, s: string, x: number, y: number, px: number, col: string, al: CanvasTextAlign = 'left', w = 600) {
  c.font = `${w} ${px}px ${FNT}`; c.fillStyle = col; c.textAlign = al; c.textBaseline = 'middle'; c.fillText(s, x, y);
}
function frame(c: C2, x: number, y: number, w: number, h: number, fill = 'rgba(0,0,0,0.82)', stroke = '#c9ced2', lw = 2) {
  c.fillStyle = fill; c.fillRect(x, y, w, h);
  if (stroke) { c.strokeStyle = stroke; c.lineWidth = lw; c.strokeRect(x + lw / 2, y + lw / 2, w - lw, h - lw); }
}
const hdg360 = (a: number) => { const d = Math.round(((a * DEG) % 360 + 360) % 360); return d === 0 ? 360 : d; };
const p3 = (n: number) => String(n).padStart(3, '0');
const kx = (lat: number) => 111.32 * Math.cos(lat * RAD);
export function distNm(a: { lat: number; lon: number }, b: { lat: number; lon: number }) {
  return Math.hypot((b.lon - a.lon) * kx((a.lat + b.lat) / 2), (b.lat - a.lat) * 110.57) / NM;
}
/** True bearing from a to b, radians. */
export function bearing(a: { lat: number; lon: number }, b: { lat: number; lon: number }) {
  return Math.atan2((b.lon - a.lon) * kx((a.lat + b.lat) / 2), (b.lat - a.lat) * 110.57);
}
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const hhmm = (s: number) => { s = Math.max(0, Math.round(s)); return `${String(Math.floor(s / 3600)).padStart(2, '0')}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}`; };
const hms = (s: number) => { s = Math.max(0, Math.floor(s)); return `${String(Math.floor(s / 3600)).padStart(2, '0')}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; };
const me = () => ({ lat: live.lat, lon: live.lon });

/** Radio pair: active and stand-by frequency. */
export interface Radio { act: number; sby: number }
export type Cdi = 'GPS' | 'VOR1' | 'VOR2';
type PfdKeys = 'top' | 'pfd' | 'xpdr' | 'code';
type MfdKeys = 'top' | 'engine' | 'map' | 'chk';
export type MfdPage = 'MAP' | 'WPT' | 'TRIP' | 'STATUS' | 'NRST' | 'FPL' | 'PROC' | 'CHK';
const GROUPS: MfdPage[][] = [['MAP'], ['WPT'], ['TRIP', 'STATUS'], ['NRST']];
const GROUP_NAMES = ['MAP', 'WPT', 'AUX', 'NRST'];

/** One item of the check-list: text, expected action, and how to check it on the aircraft when it can be checked. */
interface Item { t: string; a: string; ok?: (s: AircraftSystems, t: Telemetry) => boolean }
/** Lowest and highest position of a control that a twin has once per engine. */
const low = (s: AircraftSystems, k: string) => (s.n > 1 ? Math.min(s.get(k), s.get(k + '2')) : s.get(k));
const high = (s: AircraftSystems, k: string) => (s.n > 1 ? Math.max(s.get(k), s.get(k + '2')) : s.get(k));
const turning = (t: Telemetry) => t.engines.every((e) => e.running);
export const CHECKLISTS: { name: string; items: Item[] }[] = [
  { name: 'BEFORE STARTING ENGINE', items: [
    { t: 'Parking brake', a: 'SET', ok: (_s, t) => t.parkingBrake },
    { t: 'Avionics switch (BUS 1 and BUS 2)', a: 'OFF', ok: (s) => !s.get('avn1') && !s.get('avn2') },
    { t: 'Fuel selector valve', a: 'BOTH', ok: (s) => s.get('fuelSel') === 1 },
    { t: 'Fuel shutoff valve', a: 'ON (push full in)', ok: (s) => !s.get('fuelShut') },
    { t: 'Circuit breakers', a: 'CHECK IN', ok: (s) => !Object.keys(s.sw).some((k) => k.startsWith('cb.') && s.sw[k] > 0) },
    { t: 'Standby battery switch', a: 'ARM', ok: (s) => s.get('stbyBat') === 1 },
  ] },
  { name: 'STARTING ENGINE', items: [
    { t: 'Throttle', a: 'OPEN 1/4 INCH', ok: (_s, t) => t.throttle > 0.05 && t.throttle < 0.3 },
    { t: 'Mixture', a: 'IDLE CUTOFF', ok: (s, t) => high(s, 'mix') < 0.08 || turning(t) },
    { t: 'Master switch (ALT and BAT)', a: 'ON', ok: (s) => s.get('alt') > 0 && s.get('bat') > 0 },
    { t: 'Beacon light', a: 'ON', ok: (s) => s.get('lt.beacon') > 0 },
    { t: 'Fuel pump', a: 'ON (prime), then OFF', ok: (_s, t) => turning(t) },
    { t: 'Magnetos', a: 'START (release when the engine starts)', ok: (_s, t) => turning(t) },
    { t: 'Mixture', a: 'ADVANCE SMOOTHLY TO RICH', ok: (s) => low(s, 'mix') > 0.85 },
    { t: 'Oil pressure', a: 'CHECK', ok: (s) => s.eng.every((e) => e.oilP > 0.3) },
    { t: 'Avionics switch (BUS 1 and BUS 2)', a: 'ON', ok: (s) => s.get('avn1') > 0 && s.get('avn2') > 0 },
    { t: 'NAV lights', a: 'ON', ok: (s) => s.get('lt.nav') > 0 },
  ] },
  { name: 'BEFORE TAKEOFF', items: [
    { t: 'Parking brake', a: 'SET', ok: (_s, t) => t.parkingBrake },
    { t: 'Flight controls', a: 'FREE AND CORRECT' },
    { t: 'Flight instruments (PFD)', a: 'CHECK', ok: (s) => s.powered('pfd') },
    { t: 'Altimeter', a: 'SET' },
    { t: 'Fuel quantity', a: 'CHECK', ok: (_s, t) => t.fuel > t.fuelMax * 0.2 },
    { t: 'Mixture', a: 'RICH', ok: (s) => low(s, 'mix') > 0.85 },
    { t: 'Fuel selector valve', a: 'BOTH', ok: (s) => s.get('fuelSel') === 1 },
    { t: 'Elevator trim', a: 'SET FOR TAKEOFF' },
    { t: 'Magnetos (1800 RPM)', a: 'CHECK, then BOTH', ok: (s) => low(s, 'mag') === 3 && high(s, 'mag') === 3 },
    { t: 'Flaps', a: 'UP or 10°', ok: (_s, t) => t.flaps <= 1 },
    { t: 'Strobe and landing lights', a: 'ON', ok: (s) => s.get('lt.strobe') > 0 && s.get('lt.land') > 0 },
    { t: 'Pitot heat', a: 'AS REQUIRED' },
    { t: 'Parking brake', a: 'RELEASE', ok: (_s, t) => !t.parkingBrake },
  ] },
  { name: 'CRUISE', items: [
    { t: 'Power', a: '2100-2700 RPM', ok: (s) => s.eng.every((e) => e.rpm >= 2100 && e.rpm <= 2700) },
    { t: 'Elevator trim', a: 'ADJUST' },
    { t: 'Mixture', a: 'LEAN (EGT page)', ok: (s) => high(s, 'mix') < 0.85 },
    { t: 'Fuel pump', a: 'OFF', ok: (s) => !s.get('fuelPump') },
  ] },
  { name: 'BEFORE LANDING', items: [
    { t: 'Pilot and passenger seats', a: 'ADJUSTED, LOCKED' },
    { t: 'Fuel selector valve', a: 'BOTH', ok: (s) => s.get('fuelSel') === 1 },
    { t: 'Mixture', a: 'RICH', ok: (s) => low(s, 'mix') > 0.85 },
    { t: 'Landing gear', a: 'DOWN', ok: (_s, t) => t.gear > 0.98 },
    { t: 'Landing light', a: 'ON', ok: (s) => s.get('lt.land') > 0 },
    { t: 'Autopilot', a: 'OFF', ok: (_s, t) => !t.ap.on },
    { t: 'Flaps (below 110 KIAS)', a: 'AS DESIRED', ok: (_s, t) => t.flaps >= 1 },
  ] },
];

/** State of the two displays, the audio panel and the transponder; the keys and knobs act on it. */
export class Lx1000 {
  nav: Radio[] = [{ act: 113.9, sby: 110.5 }, { act: 116.7, sby: 108.1 }];
  com: Radio[] = [{ act: 118.1, sby: 121.5 }, { act: 124.7, sby: 121.9 }];
  navBox = 0;
  comBox = 0;
  /** Audio panel: transmitter, receivers, navigation identification audio. */
  mic = 0;
  rx = [true, false];
  navAud = [false, false];
  navVol = [0.6, 0.6];
  /** Pop-up of a volume knob: text and seconds left. */
  pop = { s: '', t: 0, unit: 'pfd' as 'pfd' | 'mfd' };
  baro = 1013;
  stbyBaro = 1013;
  hpa = true;
  crs = 0;
  cdi: Cdi = 'GPS';
  obs = false;
  fd = false;
  fdLat: 'ROL' | 'HDG' | 'NAV' | 'APR' = 'ROL';
  fdVert: 'PIT' | 'ALT' | 'VS' | 'FLC' = 'PIT';
  altStatic = false;
  // --- primary display
  pfdKeys: PfdKeys = 'top';
  inset = false;
  insetRange = 5;
  win: '' | 'tmr' | 'nrst' | 'alerts' | 'dme' = '';
  wind = true;
  brg: (0 | 1 | 2)[] = [0, 0];
  arc = false;
  meters = false;
  xpdr = { code: '2000', mode: 'ALT' as 'STBY' | 'ON' | 'ALT', ident: 0, entry: '' };
  timer = { on: false, t: 0 };
  // --- multi-function display
  mfdKeys: MfdKeys = 'top';
  page: MfdPage = 'MAP';
  group = 0;
  eis: 'ENGINE' | 'LEAN' | 'SYSTEM' = 'ENGINE';
  range = 7;
  north = false;
  topo = true;
  dcltr = 0;
  menu = false;
  direct = false;
  cursor = 0;
  chk = { list: 0, item: 0, done: new Set<string>() };
  reversion = false;
  /** Engine hours, from the Hobbs meter. */
  hobbs = 1287.4;
  /** Seconds since each display was switched on; -1 before the first powered frame. */
  boot = [-1, -1];
  /** The multi-function display waits for ENT after the database page. */
  dbOk = true;
  time = 0;
  lastIas = 0;
  trend = 0;
  hdgRate = 0;
  lastHdg = 0;
  /** Last frequency tuned by the controllers, followed by COM1 when the radio tunes by itself. */
  private heard = 0;

  // ------------------------------------------------------------ every frame
  tick(dt: number, t: Telemetry, sys: AircraftSystems | null, bus: CockpitBus | null) {
    this.time += dt;
    if (this.pop.t > 0) this.pop.t -= dt;
    if (this.xpdr.ident > 0) this.xpdr.ident -= dt;
    if (this.timer.on) this.timer.t += dt;
    if (t.engines[0]?.running) this.hobbs += dt / 3600;
    // Trends: speed in 6 s, heading rate
    const ias = t.ias * KT;
    if (dt > 0) { this.trend += ((ias - this.lastIas) / dt * 6 - this.trend) * Math.min(1, dt * 1.5); this.hdgRate += (wrap(t.heading - this.lastHdg) / dt - this.hdgRate) * Math.min(1, dt * 2); }
    this.lastIas = ias; this.lastHdg = t.heading;
    // Displays: a few seconds of start-up after power comes back
    for (const i of [0, 1]) {
      const on = !!sys && sys.powered(i === 0 ? 'pfd' : 'mfd');
      if (!on) { if (this.boot[i] !== -1) this.boot[i] = -2; continue; }
      if (this.boot[i] === -1) this.boot[i] = 99;
      else if (this.boot[i] === -2) { this.boot[i] = 0; if (i === 1) this.dbOk = false; }
      else this.boot[i] += dt;
    }
    if (!sys?.powered('pfd') && !sys?.powered('mfd')) this.reversion = false;
    // COM1 follows the controllers when the radio tunes by itself
    const heard = bus?.com.tuned() ?? 0;
    if (heard && heard !== this.heard) { this.heard = heard; if (Math.abs(this.com[this.mic].act - heard) > 0.003) this.com[this.mic].act = heard; }
    // Flight director: it rests in roll and pitch modes when the autopilot has no lateral target
    if (t.ap.on) this.fd = true;
  }
  comOn(sys: AircraftSystems | null) {
    return !!sys && sys.avionics && sys.get('cb.com1') === 0;
  }
  /** The transmitter was changed or retuned: the controllers answer on their frequency only. */
  tuneCom(bus: CockpitBus | null, i: number) {
    if (i !== this.mic || !bus) return;
    const f = this.com[i].act;
    if (bus.com.tune(f)) this.heard = f;
  }
  showPop(s: string, unit: 'pfd' | 'mfd') {
    this.pop = { s, t: 1.6, unit };
  }

  // ------------------------------------------------------------ knobs
  navTune(d: number, big: boolean) {
    const r = this.nav[this.navBox], mhz = Math.floor(r.sby), khz = Math.round((r.sby - mhz) * 100);
    r.sby = big ? (((mhz - 108 + d) % 10 + 10) % 10) + 108 + khz / 100 : mhz + (((khz + d * 5) % 100 + 100) % 100) / 100;
  }
  comTune(d: number, big: boolean) {
    const r = this.com[this.comBox], mhz = Math.floor(r.sby + 1e-6), khz = Math.round((r.sby - mhz) * 1000);
    if (big) r.sby = (((mhz - 118 + d) % 19 + 19) % 19) + 118 + khz / 1000;
    else { const steps = [0, 25, 50, 75], i = steps.indexOf(khz % 100), base = khz - (khz % 100); let k = base + steps[(Math.max(0, i) + d + 4) % 4]; if (d > 0 && i === 3) k = (base + 100) % 1000; if (d < 0 && i === 0) k = (base + 900 + 75) % 1000; r.sby = mhz + k / 1000; }
  }
  /** Course pointer for the selected source; push centres it on the station or waypoint. */
  crsStep(d: number) {
    this.crs = ((Math.round(this.crs * DEG) + d) % 360 + 360) % 360 * RAD;
  }
  crsCentre() {
    const tgt = this.cdiTarget();
    if (tgt) this.crs = (bearing(me(), tgt) + Math.PI * 2) % (Math.PI * 2);
  }
  baroStep(d: number) {
    this.baro = clamp(this.baro + d, 940, 1060);
  }
  rangeStep(unit: 'pfd' | 'mfd', d: number) {
    if (unit === 'pfd') this.insetRange = clamp(this.insetRange + d, 2, RANGES.length - 3);
    else this.range = clamp(this.range + d, 0, RANGES.length - 1);
  }
  fmsOuter(d: number) {
    if (this.page === 'CHK') { this.chk.list = (this.chk.list + d + CHECKLISTS.length) % CHECKLISTS.length; this.chk.item = 0; return; }
    if (this.menu || this.direct) return;
    this.group = (this.group + d + GROUPS.length) % GROUPS.length;
    this.page = GROUPS[this.group][0];
    this.cursor = 0;
  }
  fmsInner(d: number) {
    if (this.page === 'CHK') { this.chk.item = clamp(this.chk.item + d, 0, CHECKLISTS[this.chk.list].items.length - 1); return; }
    if (this.page === 'FPL' || this.page === 'NRST') { this.cursor = Math.max(0, this.cursor + d); return; }
    const g = GROUPS[this.group], i = g.indexOf(this.page);
    if (i >= 0) this.page = g[(i + d + g.length) % g.length];
  }

  // ------------------------------------------------------------ keys
  /** Soft key `i` (0..11) of a display. */
  soft(unit: 'pfd' | 'mfd', i: number, bus: CockpitBus | null) {
    const L = this.labels(unit)[i];
    if (!L) return false;
    if (unit === 'pfd') {
      switch (L) {
        case 'INSET': this.inset = !this.inset; break;
        case 'PFD': this.pfdKeys = 'pfd'; break;
        case 'OBS': this.obs = !this.obs; break;
        case 'CDI': this.cdi = this.cdi === 'GPS' ? 'VOR1' : this.cdi === 'VOR1' ? 'VOR2' : 'GPS'; if (this.cdi !== 'GPS') this.crsCentre(); break;
        case 'DME': this.win = this.win === 'dme' ? '' : 'dme'; break;
        case 'XPDR': this.pfdKeys = 'xpdr'; break;
        case 'IDENT': if (this.xpdr.mode !== 'STBY') this.xpdr.ident = 18; this.pfdKeys = this.pfdKeys === 'code' ? 'top' : this.pfdKeys; break;
        case 'TMR/REF': if (this.win === 'tmr') { this.timer.on = !this.timer.on; } else this.win = 'tmr'; break;
        case 'NRST': this.win = this.win === 'nrst' ? '' : 'nrst'; break;
        case 'ALERTS': this.win = this.win === 'alerts' ? '' : 'alerts'; break;
        case 'WIND': this.wind = !this.wind; break;
        case 'DFLTS': this.wind = true; this.brg = [0, 0]; this.arc = false; this.meters = false; this.inset = false; break;
        case 'BRG1': this.brg[0] = ((this.brg[0] + 1) % 3) as 0 | 1 | 2; break;
        case 'BRG2': this.brg[1] = ((this.brg[1] + 1) % 3) as 0 | 1 | 2; break;
        case 'HSI FRMT': this.arc = !this.arc; break;
        case 'ALT UNIT': this.meters = !this.meters; break;
        case 'STD BARO': this.baro = 1013; break;
        case 'BACK': this.pfdKeys = this.pfdKeys === 'code' ? 'xpdr' : 'top'; break;
        case 'STBY': case 'ON': case 'ALT': this.xpdr.mode = L; break;
        case 'VFR': this.xpdr.code = '7000'; break;
        case 'CODE': this.pfdKeys = 'code'; this.xpdr.entry = ''; break;
        case 'BKSP': this.xpdr.entry = this.xpdr.entry.slice(0, -1); break;
        default:
          if (/^[0-7]$/.test(L)) { this.xpdr.entry += L; if (this.xpdr.entry.length === 4) { this.xpdr.code = this.xpdr.entry; this.xpdr.entry = ''; this.pfdKeys = 'xpdr'; } }
      }
      return true;
    }
    switch (L) {
      case 'ENGINE': if (this.mfdKeys === 'top') this.mfdKeys = 'engine'; else if (this.mfdKeys === 'chk') { this.page = 'MAP'; this.mfdKeys = 'engine'; } else this.eis = 'ENGINE'; break;
      case 'LEAN': this.eis = 'LEAN'; break;
      case 'SYSTEM': this.eis = 'SYSTEM'; break;
      case 'MAP': this.mfdKeys = 'map'; this.page = 'MAP'; this.group = 0; break;
      case 'NORTH UP': case 'TRK UP': this.north = !this.north; break;
      case 'TOPO': this.topo = !this.topo; break;
      case 'DCLTR': this.dcltr = (this.dcltr + 1) % 4; break;
      case 'CHKLIST': this.page = 'CHK'; this.mfdKeys = 'chk'; break;
      case 'EXIT': this.page = 'MAP'; this.group = 0; this.mfdKeys = 'top'; break;
      case 'CHECK': this.check(bus); break;
      case 'BACK': this.mfdKeys = 'top'; break;
    }
    return true;
  }
  /** Soft key labels of the present level. */
  labels(unit: 'pfd' | 'mfd'): string[] {
    if (unit === 'pfd') {
      switch (this.pfdKeys) {
        case 'pfd': return ['', 'WIND', 'DFLTS', 'BRG1', 'HSI FRMT', 'BRG2', '', 'ALT UNIT', 'STD BARO', '', 'BACK', 'ALERTS'];
        case 'xpdr': return ['', '', 'STBY', 'ON', 'ALT', '', 'VFR', 'CODE', 'IDENT', '', 'BACK', 'ALERTS'];
        case 'code': return ['0', '1', '2', '3', '4', '5', '6', '7', 'IDENT', 'BKSP', 'BACK', 'ALERTS'];
        default: return ['', 'INSET', '', 'PFD', 'OBS', 'CDI', 'DME', 'XPDR', 'IDENT', 'TMR/REF', 'NRST', 'ALERTS'];
      }
    }
    switch (this.mfdKeys) {
      case 'engine': return ['ENGINE', 'LEAN', 'SYSTEM', '', '', '', '', '', '', '', 'BACK', ''];
      case 'map': return ['', this.north ? 'TRK UP' : 'NORTH UP', 'TOPO', '', '', '', '', '', '', '', 'BACK', ''];
      case 'chk': return ['ENGINE', '', '', '', '', '', '', '', '', 'CHECK', 'EXIT', ''];
      default: return ['ENGINE', '', 'MAP', '', '', '', '', '', '', 'DCLTR', '', 'CHKLIST'];
    }
  }
  /** Soft key shown pressed (mode on). */
  lit(unit: 'pfd' | 'mfd', L: string) {
    if (unit === 'pfd') return (L === 'INSET' && this.inset) || (L === 'OBS' && this.obs) || (L === 'DME' && this.win === 'dme') || (L === 'TMR/REF' && this.win === 'tmr') || (L === 'NRST' && this.win === 'nrst') || (L === 'ALERTS' && this.win === 'alerts') || (L === 'WIND' && this.wind) || (L === 'ALT UNIT' && this.meters) || (L === 'HSI FRMT' && this.arc) || (L === this.xpdr.mode && this.pfdKeys === 'xpdr') || (L === 'BRG1' && this.brg[0] > 0) || (L === 'BRG2' && this.brg[1] > 0);
    return (L === this.eis && this.mfdKeys === 'engine') || (L === 'TOPO' && this.topo) || (L === 'DCLTR' && this.dcltr > 0);
  }
  /** Hard keys on the right side of a display. */
  key(k: 'DIRECT' | 'MENU' | 'FPL' | 'PROC' | 'CLR' | 'ENT', bus: CockpitBus | null) {
    if (!this.dbOk) { if (k === 'ENT') this.dbOk = true; return; }
    switch (k) {
      case 'DIRECT': this.direct = !this.direct; this.menu = false; break;
      case 'MENU': this.menu = !this.menu; this.direct = false; break;
      case 'FPL': this.page = this.page === 'FPL' ? 'MAP' : 'FPL'; this.cursor = 0; break;
      case 'PROC': this.page = this.page === 'PROC' ? 'MAP' : 'PROC'; break;
      case 'CLR':
        if (this.direct || this.menu) { this.direct = this.menu = false; break; }
        if (this.page === 'CHK') { this.chk.done.delete(`${this.chk.list}.${this.chk.item}`); break; }
        if (this.page !== 'MAP') { this.page = 'MAP'; this.group = 0; } else this.dcltr = (this.dcltr + 1) % 4;
        break;
      case 'ENT':
        if (this.direct) { this.direct = false; if (live.route) { bus?.ap.managed(); this.cdi = 'GPS'; bus?.say('Direct to the next waypoint: the autopilot follows the route in NAV mode'); } else bus?.say('No flight plan: nothing to fly direct to', true); break; }
        if (this.menu) { this.north = !this.north; this.menu = false; break; }
        if (this.page === 'CHK') { this.check(bus); break; }
        break;
    }
  }
  private check(bus: CockpitBus | null) {
    const L = CHECKLISTS[this.chk.list];
    this.chk.done.add(`${this.chk.list}.${this.chk.item}`);
    if (this.chk.item < L.items.length - 1) this.chk.item++;
    else { bus?.sound('chime'); if (this.chk.list < CHECKLISTS.length - 1) { this.chk.list++; this.chk.item = 0; } }
  }

  // ------------------------------------------------------------ navigation
  /** Station or waypoint the course needle points at. */
  cdiTarget(): { lat: number; lon: number; id: string } | null {
    if (this.cdi === 'GPS') { const F = live.route?.fixes, f = F?.[Math.min(live.leg, (F?.length ?? 1) - 1)]; return f ? { lat: f.lat, lon: f.lon, id: f.id } : null; }
    return this.station(this.cdi === 'VOR1' ? 0 : 1);
  }
  /** Radio beacon of the route on the active frequency of a navigation receiver. */
  station(i: number) {
    const f = this.nav[i].act, F = live.route?.fixes ?? [];
    const s = F.find((q) => q.mhz && Math.abs(q.mhz - f) < 0.006);
    return s ? { lat: s.lat, lon: s.lon, id: s.id } : null;
  }
  /** Deviation of the course needle, -1..1 of full scale, and the to/from flag; null when there is nothing to follow. */
  deviation(): { dev: number; to: boolean; scale: string } | null {
    if (this.cdi === 'GPS') {
      const F = live.route?.fixes;
      if (!F || F.length < 2) return null;
      const i = Math.min(Math.max(1, live.leg), F.length - 1), a = F[i - 1], b = F[i], p = me();
      const leg = bearing(a, b), xt = Math.sin(bearing(a, p) - leg) * distNm(a, p), full = distNm(p, b) < 2 && i === F.length - 1 ? 0.3 : live.toDescent < 0 ? 1 : 2;
      if (!this.obs) this.crs = (leg + Math.PI * 2) % (Math.PI * 2);
      return { dev: clamp(-xt / full, -1.2, 1.2), to: true, scale: full === 0.3 ? 'APR' : full === 1 ? 'TERM' : 'ENR' };
    }
    if (live.ils && this.cdi === 'VOR1') return { dev: clamp(live.loc / 2, -1.2, 1.2), to: true, scale: 'LOC' };
    const s = this.station(this.cdi === 'VOR1' ? 0 : 1);
    if (!s) return null;
    // Outbound (FROM) the needle shows the course on the other side of the offset; inbound (TO) on the same side
    const radial = bearing(s, me()), off = wrap(radial - this.crs), from = Math.abs(off) < Math.PI / 2;
    const dev = from ? -off : wrap(radial - this.crs - Math.PI);
    return { dev: clamp((dev * DEG) / 10, -1.2, 1.2), to: !from, scale: '' };
  }
  /** Command bars of the flight director: bank and pitch asked, radians. */
  command(t: Telemetry): [number, number] {
    const a = t.ap, lat = a.on ? a.lat : this.fdLat, vert = a.on ? a.vert : this.fdVert;
    let want = t.heading;
    if (lat === 'HDG') want = a.hdg;
    else if (lat === 'NAV' || lat === 'LOC' || lat === 'APR') want = live.route ? live.course : t.heading;
    const bank = lat === 'ROL' || lat === 'ROLL' ? 0 : clamp(wrap(want - t.heading) * 2.2, -0.36, 0.36);
    const err = (a.alt - t.altitude) * FT;
    const pitch = vert === 'ALT' ? clamp(err / 1200, -0.06, 0.06) + 0.035 : vert === 'VS' ? clamp(a.vs / Math.max(t.tas, 20), -0.15, 0.15) + 0.03 : vert === 'FLCH' || vert === 'FLC' ? clamp(err / 2000, -0.08, 0.12) : t.pitch;
    return [bank, pitch];
  }
}

// ============================================================ primary flight display
export function drawPfd(c: C2, W: number, H: number, g: Lx1000, t: Telemetry, sys: AircraftSystems | null) {
  if (g.boot[0] >= 0 && g.boot[0] < 3) return splash(c, W, H, g.boot[0]);
  if (g.reversion) { drawEis(c, 0, 0, 210, H, g, t, sys); c.save(); c.beginPath(); c.rect(210, 0, W - 210, H); c.clip(); c.translate(210, 0); c.scale((W - 210) / W, 1); }
  const cx = W * 0.5, cy = H * 0.355, ias = t.ias * KT + (g.altStatic ? 2 : 0), alt = t.altitude * FT + (g.baro - 1013.25) * 27.3 + (g.altStatic ? 40 : 0);
  // --- attitude: the horizon fills the whole screen
  c.fillStyle = '#000'; c.fillRect(0, 0, W, H);
  c.save();
  c.translate(cx, cy); c.rotate(-t.roll);
  const ppd = 9.6, y0 = t.pitch * DEG * ppd;
  const sky = c.createLinearGradient(0, y0 - 600, 0, y0); sky.addColorStop(0, '#0b4fa8'); sky.addColorStop(1, '#3a95e6');
  c.fillStyle = sky; c.fillRect(-1400, y0 - 1400, 2800, 1400);
  const gnd = c.createLinearGradient(0, y0, 0, y0 + 600); gnd.addColorStop(0, '#8c5a26'); gnd.addColorStop(1, '#5c3a15');
  c.fillStyle = gnd; c.fillRect(-1400, y0, 2800, 1400);
  c.fillStyle = '#fff'; c.fillRect(-1400, y0 - 1.5, 2800, 3);
  // Pitch ladder, inside a central window
  c.save();
  c.beginPath(); c.rect(-150, -170, 300, 300); c.clip();
  c.strokeStyle = '#fff'; c.lineWidth = 2.5;
  for (let d = -80; d <= 80; d += 2.5) {
    if (!d) continue;
    const y = y0 - d * ppd, w = d % 10 === 0 ? 70 : d % 5 === 0 ? 38 : 18;
    c.beginPath(); c.moveTo(-w, y); c.lineTo(w, y); c.stroke();
    if (d % 10 === 0) { tx(c, String(Math.abs(d)), -w - 22, y, 20, '#fff', 'center', 700); tx(c, String(Math.abs(d)), w + 22, y, 20, '#fff', 'center', 700); }
  }
  c.restore();
  c.restore();
  // Roll scale and pointer
  c.save();
  c.translate(cx, cy);
  const R = 205;
  c.strokeStyle = '#fff'; c.lineWidth = 3;
  c.beginPath(); c.arc(0, 0, R, -Math.PI / 2 - 60 * RAD, -Math.PI / 2 + 60 * RAD); c.stroke();
  for (const d of [-60, -45, -30, -20, -10, 10, 20, 30, 45, 60]) { const a = d * RAD, l = Math.abs(d) % 30 === 0 ? 22 : 12; c.beginPath(); c.moveTo(Math.sin(a) * R, -Math.cos(a) * R); c.lineTo(Math.sin(a) * (R + l), -Math.cos(a) * (R + l)); c.stroke(); }
  c.fillStyle = '#fff'; c.beginPath(); c.moveTo(0, -R - 2); c.lineTo(-11, -R - 22); c.lineTo(11, -R - 22); c.fill();
  c.rotate(-t.roll);
  c.fillStyle = Math.abs(t.roll) > 65 * RAD ? COL.RED : '#fff';
  c.beginPath(); c.moveTo(0, -R + 2); c.lineTo(-12, -R + 22); c.lineTo(12, -R + 22); c.fill();
  const sl = clamp(t.slip * 60, -22, 22);
  c.fillRect(-12 + sl, -R + 26, 24, 7);
  c.restore();
  // Flight director (single cue) and the aircraft symbol
  if (g.fd || t.ap.on) {
    const [cb, cp] = g.command(t);
    c.save(); c.translate(cx, cy + (t.pitch - cp) * DEG * ppd); c.rotate(cb - t.roll);
    c.fillStyle = COL.MAG; c.strokeStyle = '#000'; c.lineWidth = 1.5;
    c.beginPath(); c.moveTo(0, 0); c.lineTo(-150, 46); c.lineTo(-150, 58); c.lineTo(0, 18); c.lineTo(150, 58); c.lineTo(150, 46); c.closePath(); c.fill(); c.stroke();
    c.restore();
  }
  c.fillStyle = COL.YEL; c.strokeStyle = '#000'; c.lineWidth = 2;
  c.beginPath(); c.moveTo(cx, cy); c.lineTo(cx - 130, cy + 50); c.lineTo(cx - 80, cy + 50); c.lineTo(cx, cy + 20); c.lineTo(cx + 80, cy + 50); c.lineTo(cx + 130, cy + 50); c.closePath(); c.fill(); c.stroke();
  // --- airspeed tape
  speedTape(c, 120, cy, ias, t, g);
  // --- altitude tape and vertical speed
  altTape(c, W - 300, cy, alt, t, g);
  // --- top bars
  navBox(c, g, sys, t, true);
  comBox(c, W, g, sys);
  afcs(c, W, g, t);
  navStatus(c, W, g, t);
  // --- horizontal situation
  hsi(c, cx, H * 0.79, 150, g, t);
  // Bottom boxes: outside temperature, transponder and time
  frame(c, 8, H - 62, 150, 28, 'rgba(0,0,0,0.85)', '');
  tx(c, `OAT ${Math.round(t.oat)}°C`, 16, H - 48, 21, '#fff');
  const xp = sys?.avionics && sys.get('cb.xpdr') === 0;
  frame(c, W - 330, H - 62, 322, 28, 'rgba(0,0,0,0.85)', '');
  tx(c, 'XPDR', W - 320, H - 48, 20, '#fff');
  tx(c, xp ? (g.pfdKeys === 'code' && g.xpdr.entry ? g.xpdr.entry.padEnd(4, '_') : g.xpdr.code) : '----', W - 258, H - 48, 21, xp ? (g.xpdr.mode === 'ALT' ? COL.GRN : '#fff') : COL.AMB, 'left', 700);
  tx(c, xp ? (g.xpdr.ident > 0 ? 'IDNT' : g.xpdr.mode) : 'FAIL', W - 196, H - 48, 21, xp ? (g.xpdr.ident > 0 || g.xpdr.mode === 'ALT' ? COL.GRN : '#fff') : COL.AMB, 'left', 700);
  const clock = ((live.clock % 24) + 24) % 24;
  tx(c, `LCL ${hms(clock * 3600)}`, W - 16, H - 48, 21, '#fff', 'right');
  // Wind, windows, inset map, alerts
  if (g.wind && t.tas > 15) windBox(c, 175, H - 205, t);
  if (g.inset) { c.save(); c.beginPath(); c.rect(8, H - 245, 260, 180); c.clip(); drawMap(c, 8, H - 245, 260, 180, g, t, RANGES[g.insetRange], false); c.restore(); frame(c, 8, H - 245, 260, 180, 'rgba(0,0,0,0)', '#c9ced2'); }
  if (g.win) pfdWindow(c, W, H, g, t, sys);
  cas(c, W, cy, sys);
  if (g.pop.t > 0 && g.pop.unit === 'pfd') { frame(c, W / 2 - 110, 64, 220, 34, '#000', COL.CYN); tx(c, g.pop.s, W / 2, 81, 22, COL.CYN, 'center', 700); }
  if (g.reversion) c.restore();
  softkeys(c, W, H, g, 'pfd', sys);
}

function speedTape(c: C2, x: number, cy: number, ias: number, t: Telemetry, g: Lx1000) {
  const w = 92, top = cy - 215, bot = cy + 195, k = 4.6;
  c.save();
  c.fillStyle = 'rgba(40,44,48,0.62)'; c.fillRect(x, top, w, bot - top);
  c.beginPath(); c.rect(x, top, w + 14, bot - top); c.clip();
  // Colour bands of the limit speeds
  const vso = t.vStall * KT * 0.92, vs1 = t.vStall * KT, vfe = t.vApproach * KT * 1.32, vno = t.vMax * KT * 0.79, vne = t.vMax * KT, Y = (v: number) => cy - (v - ias) * k;
  const band = (a: number, b: number, col: string, off: number, wd: number) => { c.fillStyle = col; c.fillRect(x + w - off, Y(b), wd, Y(a) - Y(b)); };
  band(vso, vfe, '#fff', 12, 6);
  band(vs1, vno, COL.GRN, 6, 6);
  band(vno, vne, COL.YEL, 6, 6);
  for (let v = vne; v < vne + 60; v += 6) band(v, v + 3, COL.RED, 6, 6);
  for (let v = vne; v < vne + 60; v += 6) band(v + 3, v + 6, '#fff', 6, 6);
  c.strokeStyle = '#fff'; c.lineWidth = 2.5;
  for (let v = Math.max(20, Math.floor((ias - 50) / 5) * 5); v <= ias + 50; v += 5) {
    const y = Y(v); c.beginPath(); c.moveTo(x + w - 16 - (v % 10 ? 0 : 10), y); c.lineTo(x + w - 14, y); c.stroke();
    if (v % 10 === 0) tx(c, String(v), x + w - 32, y, 24, '#fff', 'right', 600);
  }
  // Speed trend vector
  if (Math.abs(g.trend) > 1) { c.fillStyle = COL.MAG; c.fillRect(x + w - 4, Math.min(cy, cy - g.trend * k), 5, Math.abs(g.trend * k)); }
  c.restore();
  // Read-out with its pointer
  c.fillStyle = '#000'; c.strokeStyle = '#fff'; c.lineWidth = 2;
  c.beginPath(); c.moveTo(x + 6, cy - 24); c.lineTo(x + w - 10, cy - 24); c.lineTo(x + w - 10, cy - 10); c.lineTo(x + w + 4, cy); c.lineTo(x + w - 10, cy + 10); c.lineTo(x + w - 10, cy + 24); c.lineTo(x + 6, cy + 24); c.closePath(); c.fill(); c.stroke();
  tx(c, ias < 20 ? '---' : String(Math.round(ias)), x + w - 16, cy + 1, 34, ias > vne ? COL.RED : '#fff', 'right', 700);
  frame(c, x, bot, w, 30, '#000', '#9aa0a5');
  tx(c, `TAS ${Math.round(t.tas * KT)}KT`, x + w / 2, bot + 15, 18, '#fff', 'center');
}

function altTape(c: C2, x: number, cy: number, alt: number, t: Telemetry, g: Lx1000) {
  const w = 100, top = cy - 215, bot = cy + 195, k = 0.5, Y = (a: number) => cy - (a - alt) * k;
  c.save();
  c.fillStyle = 'rgba(40,44,48,0.62)'; c.fillRect(x, top, w, bot - top);
  c.beginPath(); c.rect(x, top, w, bot - top); c.clip();
  c.strokeStyle = '#fff'; c.lineWidth = 2.5;
  for (let a = Math.floor((alt - 450) / 20) * 20; a <= alt + 450; a += 20) {
    const y = Y(a); c.beginPath(); c.moveTo(x, y); c.lineTo(x + (a % 100 ? 9 : 18), y); c.stroke();
    if (a % 100 === 0) tx(c, String(a), x + 24, y, 22, '#fff', 'left', 600);
  }
  // Selected altitude bug
  const sel = t.ap.alt * FT, ys = clamp(Y(sel), top + 6, bot - 6);
  c.fillStyle = COL.CYN; c.fillRect(x, ys - 14, 9, 28); c.fillStyle = 'rgba(0,0,0,0.9)'; c.fillRect(x + 3, ys - 5, 6, 10);
  // Ground under the tape (shown below 2500 ft above it)
  if (t.agl * FT < 2500) { const yg = Y(alt - t.agl * FT); c.fillStyle = 'rgba(140,80,30,0.85)'; c.fillRect(x, yg, w, bot - yg); c.strokeStyle = '#fff'; for (let i = -10; i < 30; i++) { c.beginPath(); c.moveTo(x + i * 10, yg); c.lineTo(x + i * 10 + 30, yg + 30); c.stroke(); } }
  c.restore();
  // Read-out
  c.fillStyle = '#000'; c.strokeStyle = '#fff'; c.lineWidth = 2;
  c.beginPath(); c.moveTo(x - 12, cy); c.lineTo(x + 2, cy - 12); c.lineTo(x + 2, cy - 26); c.lineTo(x + w - 4, cy - 26); c.lineTo(x + w - 4, cy + 26); c.lineTo(x + 2, cy + 26); c.lineTo(x + 2, cy + 12); c.closePath(); c.fill(); c.stroke();
  const r = Math.round(alt / 20) * 20, hi = Math.floor(Math.abs(r) / 100), lo = Math.abs(r) % 100;
  tx(c, `${r < 0 ? '-' : ''}${hi}`, x + 58, cy + 1, 32, '#fff', 'right', 700);
  tx(c, String(lo).padStart(2, '0'), x + 60, cy + 1, 24, '#fff', 'left', 700);
  // Selected altitude and baro setting
  frame(c, x, top - 34, w, 32, '#000', '#9aa0a5');
  tx(c, String(Math.round(sel / 10) * 10), x + w / 2, top - 18, 24, COL.CYN, 'center', 700);
  frame(c, x, bot, w, 30, '#000', '#9aa0a5');
  tx(c, g.hpa ? `${Math.round(g.baro)}HPA` : `${(g.baro * 0.02953).toFixed(2)}IN`, x + w / 2, bot + 15, 19, COL.CYN, 'center', 700);
  if (g.meters) { frame(c, x, cy + 30, w, 28, '#000', '#9aa0a5'); tx(c, `${Math.round(alt / FT)}M`, x + w - 8, cy + 44, 20, '#fff', 'right'); }
  // Vertical speed
  const vx = x + w + 4, vs = t.verticalSpeed * FT * 60, Yv = (v: number) => cy - Math.sign(v) * Math.min(Math.abs(v), 2000) * 0.085;
  c.fillStyle = 'rgba(40,44,48,0.62)'; c.beginPath(); c.moveTo(vx, top + 30); c.lineTo(vx + 44, top + 50); c.lineTo(vx + 44, bot - 50); c.lineTo(vx, bot - 30); c.fill();
  c.strokeStyle = '#fff'; c.lineWidth = 2;
  for (const v of [-2000, -1500, -1000, -500, 500, 1000, 1500, 2000]) { const y = Yv(v); c.beginPath(); c.moveTo(vx, y); c.lineTo(vx + (v % 1000 ? 7 : 14), y); c.stroke(); if (v % 1000 === 0) tx(c, String(Math.abs(v / 1000)), vx + 18, y, 17, '#fff', 'left'); }
  if (t.ap.on && t.ap.vert === 'VS') { const y = Yv(t.ap.vs * FT * 60); c.fillStyle = COL.CYN; c.fillRect(vx, y - 9, 8, 18); }
  const yv = Yv(vs);
  c.fillStyle = '#000'; c.strokeStyle = '#fff';
  c.beginPath(); c.moveTo(vx + 2, yv); c.lineTo(vx + 16, yv - 13); c.lineTo(vx + 62, yv - 13); c.lineTo(vx + 62, yv + 13); c.lineTo(vx + 16, yv + 13); c.closePath(); c.fill(); c.stroke();
  if (Math.abs(vs) >= 100) tx(c, String(Math.round(vs / 50) * 50), vx + 60, yv + 1, 17, '#fff', 'right', 700);
}

function navBox(c: C2, g: Lx1000, sys: AircraftSystems | null, t: Telemetry, pfd: boolean) {
  void t; void pfd;
  frame(c, 0, 0, 300, 58, '#000', '');
  const on = !!sys?.avionics;
  for (const i of [0, 1]) {
    const y = 15 + i * 28, r = g.nav[i], act = (g.cdi === 'VOR1' && i === 0) || (g.cdi === 'VOR2' && i === 1);
    tx(c, `NAV${i + 1}`, 6, y, 19, '#fff');
    if (!on) { tx(c, '---.--', 70, y, 22, COL.AMB, 'left', 700); continue; }
    if (g.navBox === i) { c.strokeStyle = COL.CYN; c.lineWidth = 2; c.strokeRect(64, y - 12, 78, 24); }
    tx(c, r.sby.toFixed(2), 70, y, 22, g.navBox === i ? COL.CYN : '#fff', 'left', 600);
    tx(c, '↔', 160, y, 20, '#fff', 'center');
    tx(c, r.act.toFixed(2), 180, y, 22, act ? COL.GRN : '#fff', 'left', 700);
    if (g.navAud[i]) tx(c, 'ID', 270, y, 16, COL.GRN, 'left', 700);
    const st = g.station(i);
    if (st && act) tx(c, st.id, 270, y, 15, COL.GRN, 'left', 700);
  }
}
function comBox(c: C2, W: number, g: Lx1000, sys: AircraftSystems | null) {
  frame(c, W - 320, 0, 320, 58, '#000', '');
  const on = g.comOn(sys);
  for (const i of [0, 1]) {
    const y = 15 + i * 28, r = g.com[i], x = W - 312;
    tx(c, `COM${i + 1}`, W - 6, y, 19, '#fff', 'right');
    if (!on) { tx(c, '---.---', x, y, 22, COL.AMB, 'left', 700); continue; }
    tx(c, r.act.toFixed(3), x, y, 22, g.mic === i ? COL.GRN : '#fff', 'left', 700);
    tx(c, '↔', x + 106, y, 20, '#fff', 'center');
    if (g.comBox === i) { c.strokeStyle = COL.CYN; c.lineWidth = 2; c.strokeRect(x + 120, y - 12, 92, 24); }
    tx(c, r.sby.toFixed(3), x + 126, y, 22, g.comBox === i ? COL.CYN : '#fff', 'left', 600);
  }
}
function afcs(c: C2, W: number, g: Lx1000, t: Telemetry) {
  const x = 300, w = W - 620, y = 30, a = t.ap;
  frame(c, x, y, w, 28, '#000', '#3c4247', 1);
  if (!a.on && !g.fd) return;
  const lat = a.on ? (a.lat === 'LOC' ? 'LOC' : a.lat === 'ROLL' ? 'ROL' : a.lat === 'NAV' ? 'GPS' : a.lat) : g.fdLat === 'NAV' ? 'GPS' : g.fdLat;
  const vert = a.on ? ({ ALT: 'ALT', VS: 'VS', FLCH: 'FLC', GS: 'GS', FLARE: 'GS', PITCH: 'PIT' } as const)[a.vert] : g.fdVert;
  tx(c, lat, x + 12, y + 14, 22, COL.GRN, 'left', 700);
  if (a.appr && a.lat !== 'LOC') tx(c, 'LOC', x + 92, y + 14, 20, '#fff', 'left', 600);
  if (a.on) tx(c, 'AP', x + w / 2, y + 14, 22, COL.GRN, 'center', 700);
  const ref = vert === 'ALT' ? `${Math.round((a.alt * FT) / 10) * 10}FT` : vert === 'VS' ? `${Math.round((a.vs * FT * 60) / 50) * 50}FPM` : vert === 'FLC' ? `${Math.round(a.spd * KT)}KT` : '';
  tx(c, vert, x + w - 170, y + 14, 22, COL.GRN, 'left', 700);
  tx(c, ref, x + w - 10, y + 14, 20, COL.GRN, 'right', 700);
  if (a.appr && a.vert !== 'GS') tx(c, 'GS', x + w - 220, y + 14, 20, '#fff', 'left', 600);
}
function navStatus(c: C2, W: number, g: Lx1000, t: Telemetry) {
  const x = 300, w = W - 620;
  frame(c, x, 0, w, 30, '#000', '#3c4247', 1);
  const F = live.route?.fixes;
  if (g.cdi !== 'GPS') { const s = g.station(g.cdi === 'VOR1' ? 0 : 1); tx(c, s ? `${g.cdi}  ${s.id}  ${distNm(me(), s).toFixed(1)}NM` : `${g.cdi}  ${T('NO SIGNAL')}`, x + w / 2, 15, 19, s ? COL.GRN : COL.AMB, 'center', 600); return; }
  if (!F || F.length < 2) { tx(c, T('NO FLIGHT PLAN'), x + w / 2, 15, 19, '#fff', 'center'); return; }
  const n = F[Math.min(live.leg, F.length - 1)], p = F[Math.max(0, Math.min(live.leg, F.length - 1) - 1)];
  tx(c, `${p.id} ▸ ${n.id}`, x + 10, 15, 19, COL.MAG, 'left', 700);
  tx(c, `DIS ${(live.nextKm / NM).toFixed(1)}NM  DTK ${p3(hdg360(live.course))}°  TRK ${p3(hdg360(t.heading))}°`, x + w - 8, 15, 17, '#fff', 'right');
}

function hsi(c: C2, cx: number, cy: number, R: number, g: Lx1000, t: Telemetry) {
  const hd = t.heading;
  c.save();
  c.translate(cx, cy);
  c.fillStyle = 'rgba(20,24,28,0.78)'; c.beginPath(); c.arc(0, 0, R + 4, 0, Math.PI * 2); c.fill();
  // Rose
  c.save(); c.rotate(-hd);
  c.strokeStyle = '#fff'; c.lineWidth = 2.5;
  for (let d = 0; d < 360; d += 5) { const a = d * RAD, l = d % 10 ? 10 : 18; c.beginPath(); c.moveTo(Math.sin(a) * R, -Math.cos(a) * R); c.lineTo(Math.sin(a) * (R - l), -Math.cos(a) * (R - l)); c.stroke(); }
  for (let d = 0; d < 360; d += 30) { c.save(); c.rotate(d * RAD); tx(c, ({ 0: 'N', 90: 'E', 180: 'S', 270: 'W' } as Record<number, string>)[d] ?? String(d / 10), 0, -R + 34, 24, '#fff', 'center', 700); c.restore(); }
  // Heading bug
  c.save(); c.rotate(t.ap.hdg); c.fillStyle = COL.CYN; c.fillRect(-12, -R - 2, 24, 10); c.fillStyle = 'rgba(20,24,28,1)'; c.beginPath(); c.moveTo(-5, -R - 2); c.lineTo(0, -R + 6); c.lineTo(5, -R - 2); c.fill(); c.restore();
  // Bearing pointers
  for (const i of [0, 1]) {
    const src = g.brg[i];
    if (!src) continue;
    const tg = src === 1 ? g.station(i) : g.cdiTarget();
    if (!tg) continue;
    c.save(); c.rotate(bearing(me(), tg)); c.strokeStyle = COL.CYN; c.lineWidth = i ? 2 : 3;
    c.beginPath(); c.moveTo(0, -R + 4); c.lineTo(0, -R * 0.55); c.moveTo(-8, -R + 16); c.lineTo(0, -R + 4); c.lineTo(8, -R + 16); c.moveTo(0, R * 0.55); c.lineTo(0, R - 4); c.stroke(); c.restore();
  }
  // Course pointer and deviation bar
  const dv = g.deviation(), col = g.cdi === 'GPS' ? COL.MAG : COL.GRN;
  c.save(); c.rotate(g.crs);
  c.strokeStyle = col; c.fillStyle = col; c.lineWidth = 5;
  c.beginPath(); c.moveTo(0, -R + 22); c.lineTo(0, -R * 0.42); c.stroke();
  c.beginPath(); c.moveTo(0, -R + 10); c.lineTo(-11, -R + 30); c.lineTo(11, -R + 30); c.fill();
  c.beginPath(); c.moveTo(0, R * 0.42); c.lineTo(0, R - 22); c.stroke();
  c.strokeStyle = '#fff'; c.lineWidth = 2;
  for (const s of [-2, -1, 1, 2]) { c.beginPath(); c.arc(s * R * 0.2, 0, 5, 0, Math.PI * 2); c.stroke(); }
  if (dv) {
    const x = clamp(dv.dev, -1.15, 1.15) * R * 0.4;
    c.strokeStyle = col; c.lineWidth = 5; c.beginPath(); c.moveTo(x, -R * 0.38); c.lineTo(x, R * 0.38); c.stroke();
    c.fillStyle = col; c.beginPath(); if (dv.to) { c.moveTo(R * 0.25, -R * 0.18); c.lineTo(R * 0.17, -R * 0.06); c.lineTo(R * 0.33, -R * 0.06); } else { c.moveTo(R * 0.25, R * 0.18); c.lineTo(R * 0.17, R * 0.06); c.lineTo(R * 0.33, R * 0.06); } c.fill();
  } else tx(c, '✕', 0, -R * 0.2, 30, COL.RED, 'center', 700);
  c.restore();
  // End of the rose frame: what follows is drawn heading-up
  c.restore();
  // Aircraft symbol, rate of turn, heading box
  c.fillStyle = '#fff';
  c.beginPath(); c.moveTo(0, -18); c.lineTo(4, -6); c.lineTo(22, 2); c.lineTo(22, 7); c.lineTo(4, 3); c.lineTo(3, 15); c.lineTo(9, 20); c.lineTo(-9, 20); c.lineTo(-3, 15); c.lineTo(-4, 3); c.lineTo(-22, 7); c.lineTo(-22, 2); c.lineTo(-4, -6); c.closePath(); c.fill();
  if (Math.abs(g.hdgRate) > 0.002) { c.strokeStyle = COL.MAG; c.lineWidth = 5; c.beginPath(); c.arc(0, 0, R + 10, -Math.PI / 2, -Math.PI / 2 + clamp(g.hdgRate * 6, -0.5, 0.5), g.hdgRate < 0); c.stroke(); }
  c.fillStyle = '#000'; c.strokeStyle = '#fff'; c.lineWidth = 2;
  c.beginPath(); c.moveTo(-34, -R - 44); c.lineTo(34, -R - 44); c.lineTo(34, -R - 14); c.lineTo(6, -R - 14); c.lineTo(0, -R - 4); c.lineTo(-6, -R - 14); c.lineTo(-34, -R - 14); c.closePath(); c.fill(); c.stroke();
  tx(c, `${p3(hdg360(t.heading))}°`, 0, -R - 29, 24, '#fff', 'center', 700);
  c.restore();
  // Boxes beside the rose: heading and course selected, source of the needle
  frame(c, cx - R - 150, cy - R - 40, 140, 32, '#000', '');
  tx(c, 'HDG', cx - R - 142, cy - R - 24, 20, '#fff'); tx(c, `${p3(hdg360(t.ap.hdg))}°`, cx - R - 18, cy - R - 24, 24, COL.CYN, 'right', 700);
  frame(c, cx + R + 10, cy - R - 40, 140, 32, '#000', '');
  tx(c, 'CRS', cx + R + 18, cy - R - 24, 20, '#fff'); tx(c, `${p3(hdg360(g.crs))}°`, cx + R + 142, cy - R - 24, 24, g.cdi === 'GPS' ? COL.MAG : COL.GRN, 'right', 700);
  const src = g.cdi === 'GPS' ? 'GPS' : dv?.scale === 'LOC' ? 'LOC1' : g.cdi;
  tx(c, src, cx - 62, cy - R * 0.55, 20, g.cdi === 'GPS' ? COL.MAG : COL.GRN, 'center', 700);
  if (dv?.scale) tx(c, dv.scale === 'LOC' ? '' : dv.scale, cx + 62, cy - R * 0.55, 18, g.cdi === 'GPS' ? COL.MAG : COL.GRN, 'center', 700);
  if (g.obs) tx(c, 'OBS', cx + 62, cy + R * 0.55, 18, COL.MAG, 'center', 700);
}
function windBox(c: C2, x: number, y: number, t: Telemetry) {
  frame(c, x, y, 112, 60, 'rgba(0,0,0,0.85)', '#6c747a', 1);
  c.save(); c.translate(x + 26, y + 30); c.rotate(t.windDir + Math.PI - t.heading);
  c.strokeStyle = '#fff'; c.fillStyle = '#fff'; c.lineWidth = 3; c.beginPath(); c.moveTo(0, -16); c.lineTo(0, 16); c.stroke(); c.beginPath(); c.moveTo(0, 20); c.lineTo(-7, 8); c.lineTo(7, 8); c.fill(); c.restore();
  tx(c, `${p3(hdg360(t.windDir))}°`, x + 52, y + 18, 18, '#fff');
  tx(c, `${Math.round(t.windKt)}KT`, x + 52, y + 42, 18, '#fff');
}
/** Crew alerting: red warnings, amber cautions, white advisories, right of the altitude tape. */
function cas(c: C2, W: number, cy: number, sys: AircraftSystems | null) {
  const A = sys?.alerts.filter((a) => a.level >= 2) ?? [];
  if (!A.length) return;
  const x = W - 128, y0 = cy - 140;
  frame(c, x, y0, 122, 8 + A.length * 26, 'rgba(0,0,0,0.88)', '#6c747a', 1);
  A.slice(0, 8).forEach((a, i) => tx(c, a.text, x + 61, y0 + 17 + i * 26, 16, a.level === 3 ? COL.RED : COL.AMB, 'center', 700));
}
function pfdWindow(c: C2, W: number, H: number, g: Lx1000, t: Telemetry, sys: AircraftSystems | null) {
  const x = W - 330, y = H - 260, w = 322, h = 190;
  if (g.win === 'dme') { frame(c, 8, H - 120, 160, 52, '#000', '#9aa0a5'); const s = g.station(0); tx(c, 'DME NAV1', 16, H - 106, 16, '#fff'); tx(c, s ? `${distNm(me(), s).toFixed(1)}NM` : '---.-NM', 160, H - 84, 20, s ? COL.GRN : COL.AMB, 'right', 700); return; }
  frame(c, x, y, w, h, 'rgba(0,0,0,0.92)', '#9aa0a5');
  if (g.win === 'tmr') {
    tx(c, T('TIMER'), x + 12, y + 20, 18, '#fff'); tx(c, hms(g.timer.t), x + w - 12, y + 20, 22, g.timer.on ? COL.GRN : '#fff', 'right', 700);
    tx(c, g.timer.on ? 'UP ▸ TMR/REF = STOP' : 'TMR/REF = START', x + w - 12, y + 46, 15, COL.CYN, 'right');
    const vs = [['Vr', t.vRotate], ['Vx', t.vRotate * 1.12], ['Vy', t.vRotate * 1.34], ['Vapp', t.vApproach], ['Vglide', t.vRotate * 1.24]] as [string, number][];
    vs.forEach(([n, v], i) => { tx(c, n, x + 16 + (i % 2) * 160, y + 82 + Math.floor(i / 2) * 30, 18, '#fff'); tx(c, `${Math.round(v * KT)}KT`, x + 140 + (i % 2) * 160, y + 82 + Math.floor(i / 2) * 30, 18, COL.CYN, 'right', 700); });
  } else if (g.win === 'nrst') {
    tx(c, T('NEAREST AIRPORTS'), x + 12, y + 18, 17, COL.CYN, 'left', 700);
    nearest(6).forEach((a, i) => { tx(c, a.icao, x + 14, y + 46 + i * 24, 18, '#fff', 'left', 700); tx(c, `${p3(hdg360(bearing(me(), a)))}°`, x + 150, y + 46 + i * 24, 18, '#fff', 'right'); tx(c, `${distNm(me(), a).toFixed(1)}NM`, x + w - 12, y + 46 + i * 24, 18, '#fff', 'right'); });
  } else if (g.win === 'alerts') {
    tx(c, 'ALERTS', x + 12, y + 18, 17, COL.CYN, 'left', 700);
    const A = sys?.alerts ?? [];
    if (!A.length) tx(c, T('NO ALERTS'), x + w / 2, y + h / 2, 18, '#fff', 'center');
    A.slice(0, 7).forEach((a, i) => tx(c, a.text, x + 14, y + 46 + i * 22, 17, a.level === 3 ? COL.RED : a.level === 2 ? COL.AMB : '#fff', 'left', 700));
  }
}
function nearest(n: number): AirportInfo[] {
  const p = me();
  return [...AIRPORTS].sort((a, b) => distNm(p, a) - distNm(p, b)).slice(0, n);
}

function softkeys(c: C2, W: number, H: number, g: Lx1000, unit: 'pfd' | 'mfd', sys: AircraftSystems | null) {
  const L = g.labels(unit), w = W / 12, y = H - 28;
  c.fillStyle = '#000'; c.fillRect(0, y, W, 28);
  const flash = unit === 'pfd' && (sys?.alerts.some((a) => a.level >= 2) ?? false) && Math.floor(g.time * 2) % 2 === 0;
  L.forEach((s, i) => {
    if (!s) return;
    const on = g.lit(unit, s) || (s === 'ALERTS' && flash);
    if (on) { c.fillStyle = s === 'ALERTS' && flash ? COL.AMB : '#d9dee2'; c.fillRect(i * w + 3, y + 2, w - 6, 24); }
    tx(c, s, i * w + w / 2, y + 14, s.length > 6 ? 15 : 17, on ? '#000' : '#fff', 'center', 600);
  });
  c.strokeStyle = '#3c4247'; c.lineWidth = 1;
  for (let i = 1; i < 12; i++) { c.beginPath(); c.moveTo(i * w, y + 4); c.lineTo(i * w, H - 2); c.stroke(); }
}
function splash(c: C2, W: number, H: number, s: number) {
  c.fillStyle = '#000'; c.fillRect(0, 0, W, H);
  if (s < 0.6) return;
  tx(c, 'LUALABA', W / 2, H * 0.42, 86, '#e8edf0', 'center', 800);
  tx(c, 'LX 1000', W / 2, H * 0.55, 34, '#8fb8d8', 'center', 600);
  c.fillStyle = '#2c3a46'; c.fillRect(W * 0.3, H * 0.66, W * 0.4, 10); c.fillStyle = '#7fb4e0'; c.fillRect(W * 0.3, H * 0.66, W * 0.4 * clamp01((s - 0.6) / 2.3), 10);
}

// ============================================================ moving map
/** Moving map of a part of a display: ground, water, airports, route and the aircraft. */
export function drawMap(c: C2, x: number, y: number, w: number, h: number, g: Lx1000, t: Telemetry, rangeNm: number, big: boolean) {
  prepareChart();
  const cx = x + w / 2, cy = y + (g.north || !big ? h / 2 : h * 0.62), km = (rangeNm * NM * 2 * Math.max(w, h)) / Math.min(w, h), rot = g.north ? 0 : t.heading;
  c.save();
  c.beginPath(); c.rect(x, y, w, h); c.clip();
  c.translate(cx, cy); c.rotate(-rot); c.translate(-cx, -cy);
  const S = Math.hypot(w, h) * 1.05, ox = cx - S / 2, oy = cy - S / 2, v = { lat: live.lat, lon: live.lon, km: (km * S) / Math.max(w, h) };
  c.translate(ox, oy);
  const P = project(v, S, S);
  drawGround(c, P, v, S, S, g.topo ? 0.62 : 0);
  if (!g.topo) { c.fillStyle = 'rgba(10,14,18,0.82)'; c.fillRect(0, 0, S, S); }
  // Airports
  if (g.dcltr < 3) for (const a of AIRPORTS) {
    const X = P.X(a.lon), Y = P.Y(a.lat);
    if (X < -40 || Y < -40 || X > S + 40 || Y > S + 40) continue;
    if (rangeNm <= 10) for (const r of a.runways) { c.strokeStyle = '#d8dde0'; c.lineWidth = Math.max(3, (r.width / 1000) * P.k); c.beginPath(); c.moveTo(P.X(r.a[1]), P.Y(r.a[0])); c.lineTo(P.X(r.b[1]), P.Y(r.b[0])); c.stroke(); }
    c.strokeStyle = COL.CYN; c.lineWidth = 2.5; c.beginPath(); c.arc(X, Y, 8, 0, Math.PI * 2); c.stroke();
    for (let i = 0; i < 4; i++) { const q = (i * Math.PI) / 2 + Math.PI / 4; c.beginPath(); c.moveTo(X + Math.cos(q) * 8, Y + Math.sin(q) * 8); c.lineTo(X + Math.cos(q) * 13, Y + Math.sin(q) * 13); c.stroke(); }
    if (g.dcltr < 2) { c.save(); c.translate(X, Y); c.rotate(rot); tx(c, a.icao, 14, -12, big ? 17 : 14, '#fff', 'left', 600); c.restore(); }
  }
  // Route: flown legs grey, active magenta, the rest white
  const F = live.route?.fixes;
  if (F && g.dcltr < 3) {
    for (let i = 1; i < F.length; i++) {
      c.strokeStyle = i < live.leg ? '#9aa0a5' : i === live.leg ? COL.MAG : '#fff'; c.lineWidth = i === live.leg ? 5 : 3;
      c.beginPath(); c.moveTo(P.X(F[i - 1].lon), P.Y(F[i - 1].lat)); c.lineTo(P.X(F[i].lon), P.Y(F[i].lat)); c.stroke();
    }
    if (g.dcltr < 2) F.forEach((f, i) => { if (f.kind === 'dep' || f.kind === 'dest') return; const X = P.X(f.lon), Y = P.Y(f.lat); c.fillStyle = i === live.leg ? COL.MAG : '#fff'; if (f.kind === 'vor') { c.strokeStyle = c.fillStyle; c.lineWidth = 2; c.beginPath(); for (let q = 0; q < 6; q++) c.lineTo(X + Math.cos(q * Math.PI / 3) * 9, Y + Math.sin(q * Math.PI / 3) * 9); c.closePath(); c.stroke(); } else { c.beginPath(); c.moveTo(X, Y - 7); c.lineTo(X + 7, Y); c.lineTo(X, Y + 7); c.lineTo(X - 7, Y); c.fill(); } c.save(); c.translate(X, Y); c.rotate(rot); tx(c, f.id, 12, 12, big ? 16 : 13, i === live.leg ? COL.MAG : '#fff', 'left', 600); c.restore(); });
  }
  c.restore();
  // Range ring, aircraft, labels
  c.save(); c.beginPath(); c.rect(x, y, w, h); c.clip();
  const pr = (Math.min(w, h) / 2) * 0.5;
  c.strokeStyle = 'rgba(255,255,255,0.55)'; c.lineWidth = 1.5; c.setLineDash([6, 6]); c.beginPath(); c.arc(cx, cy, pr, 0, Math.PI * 2); c.stroke(); c.setLineDash([]);
  tx(c, `${rangeNm / 2}`, cx + pr * 0.72, cy - pr * 0.72, big ? 15 : 12, '#fff', 'center');
  c.save(); c.translate(cx, cy); c.rotate(g.north ? t.heading : 0);
  c.fillStyle = '#fff'; c.strokeStyle = '#000'; c.lineWidth = 1.5; const s = big ? 1.2 : 0.85;
  c.beginPath(); c.moveTo(0, -16 * s); c.lineTo(3 * s, -5 * s); c.lineTo(16 * s, 2 * s); c.lineTo(16 * s, 6 * s); c.lineTo(3 * s, 3 * s); c.lineTo(2 * s, 11 * s); c.lineTo(7 * s, 15 * s); c.lineTo(-7 * s, 15 * s); c.lineTo(-2 * s, 11 * s); c.lineTo(-3 * s, 3 * s); c.lineTo(-16 * s, 6 * s); c.lineTo(-16 * s, 2 * s); c.lineTo(-3 * s, -5 * s); c.closePath(); c.fill(); c.stroke();
  c.restore();
  if (big) { frame(c, x + 6, y + h - 32, 96, 26, 'rgba(0,0,0,0.75)', ''); tx(c, `${rangeNm}NM`, x + 54, y + h - 19, 17, '#fff', 'center', 700); tx(c, g.north ? 'NORTH UP' : 'TRACK UP', x + w - 10, y + 16, 15, '#fff', 'right', 600); }
  c.restore();
}

// ============================================================ multi-function display
export function drawMfd(c: C2, W: number, H: number, g: Lx1000, t: Telemetry, sys: AircraftSystems | null) {
  if (g.boot[1] >= 0 && g.boot[1] < 3) return splash(c, W, H, g.boot[1]);
  c.fillStyle = '#000'; c.fillRect(0, 0, W, H);
  if (g.reversion) return drawPfd(c, W, H, g, t, sys);
  if (!g.dbOk) {
    tx(c, 'LUALABA  LX 1000', W / 2, H * 0.2, 44, '#e8edf0', 'center', 800);
    const rows = [['NAVIGATION', 'AFRICA'], ['TERRAIN', 'AFRICA'], ['OBSTACLE', 'AFRICA'], ['SAFETAXI', 'AFRICA']];
    rows.forEach(([a, b], i) => { tx(c, a, W * 0.25, H * 0.36 + i * 40, 24, '#fff'); tx(c, b, W * 0.62, H * 0.36 + i * 40, 24, COL.CYN); tx(c, 'CURRENT', W * 0.8, H * 0.36 + i * 40, 22, COL.GRN); });
    if (Math.floor(g.time * 1.6) % 2) tx(c, T('PRESS ENT TO CONTINUE'), W / 2, H * 0.78, 30, COL.CYN, 'center', 700);
    return;
  }
  drawEis(c, 0, 0, 210, H, g, t, sys);
  navBox(c, g, sys, t, false);
  comBox(c, W, g, sys);
  // Data bar and page title
  const x = 300, w = W - 620;
  frame(c, x, 0, w, 30, '#000', '#3c4247', 1);
  const ete = live.route && live.eta > 0 ? hhmm(live.eta) : '__:__';
  tx(c, `GS ${Math.round(t.speed * KT)}KT  DTK ${live.route ? p3(hdg360(live.course)) : '___'}°  TRK ${p3(hdg360(t.heading))}°  ETE ${ete}`, x + w / 2, 15, 17, '#fff', 'center');
  frame(c, x, 30, w, 28, '#000', '#3c4247', 1);
  const titles: Record<MfdPage, string> = { MAP: 'MAP - NAVIGATION MAP', WPT: 'WPT - AIRPORT INFORMATION', TRIP: 'AUX - TRIP PLANNING', STATUS: 'AUX - SYSTEM STATUS', NRST: 'NRST - NEAREST AIRPORTS', FPL: 'FPL - ACTIVE FLIGHT PLAN', PROC: 'PROC - PROCEDURES', CHK: 'CHECKLIST' };
  tx(c, titles[g.page], x + w / 2, 44, 19, '#fff', 'center', 700);
  const X0 = 212, Y0 = 60, PW = W - X0, PH = H - 28 - Y0;
  if (g.page === 'MAP') drawMap(c, X0, Y0, PW, PH, g, t, RANGES[g.range], true);
  else { c.fillStyle = '#05080b'; c.fillRect(X0, Y0, PW, PH); mfdPage(c, X0, Y0, PW, PH, g, t, sys); }
  // Page group indicator
  if (g.page !== 'CHK') {
    const gx = W - 330, gy = H - 64;
    frame(c, gx, gy, 320, 30, 'rgba(0,0,0,0.85)', '#6c747a', 1);
    GROUP_NAMES.forEach((n, i) => { const on = i === g.group && GROUPS[g.group].includes(g.page); tx(c, n, gx + 40 + i * 80, gy + 12, 16, on ? COL.CYN : '#9aa0a5', 'center', on ? 700 : 500); const k = GROUPS[i].length; for (let j = 0; j < k; j++) { c.fillStyle = on && GROUPS[i][j] === g.page ? COL.CYN : '#5a6066'; c.fillRect(gx + 40 + i * 80 - k * 6 + j * 12, gy + 23, 9, 4); } });
  }
  if (g.direct) { const F = live.route?.fixes, n = F?.[Math.min(live.leg, (F?.length ?? 1) - 1)]; frame(c, W / 2 - 170, H / 2 - 80, 340, 160, '#0b1014', COL.CYN); tx(c, 'DIRECT TO', W / 2, H / 2 - 56, 22, COL.CYN, 'center', 700); tx(c, n ? n.id : '_____', W / 2, H / 2 - 12, 30, '#fff', 'center', 700); tx(c, n ? `${p3(hdg360(bearing(me(), n)))}°  ${distNm(me(), n).toFixed(1)}NM` : '', W / 2, H / 2 + 26, 20, '#fff', 'center'); tx(c, T('ENT: ACTIVATE   CLR: CANCEL'), W / 2, H / 2 + 58, 16, COL.CYN, 'center'); }
  if (g.menu) { frame(c, W / 2 - 170, H / 2 - 70, 340, 140, '#0b1014', COL.CYN); tx(c, 'PAGE MENU', W / 2, H / 2 - 46, 20, COL.CYN, 'center', 700); tx(c, `${T('Map orientation')}: ${g.north ? 'NORTH UP' : 'TRACK UP'}`, W / 2, H / 2 - 6, 19, '#fff', 'center'); tx(c, T('ENT: CHANGE   CLR: CLOSE'), W / 2, H / 2 + 36, 16, COL.CYN, 'center'); }
  if (g.pop.t > 0 && g.pop.unit === 'mfd') { frame(c, W / 2 - 110, 64, 220, 34, '#000', COL.CYN); tx(c, g.pop.s, W / 2, 81, 22, COL.CYN, 'center', 700); }
  softkeys(c, W, H, g, 'mfd', sys);
}

function mfdPage(c: C2, x: number, y: number, w: number, h: number, g: Lx1000, t: Telemetry, sys: AircraftSystems | null) {
  const row = (i: number) => y + 40 + i * 32, F = live.route?.fixes ?? [];
  const dest = F.length ? AIRPORTS.find((a) => a.icao === F[F.length - 1].id) ?? null : null;
  switch (g.page) {
    case 'WPT': {
      const a = dest ?? nearest(1)[0];
      if (!a) break;
      tx(c, a.icao, x + 24, row(0), 30, COL.CYN, 'left', 800); tx(c, a.name, x + 150, row(0), 20, '#fff');
      tx(c, `${a.city} — ${a.country}`, x + 24, row(1), 19, '#fff');
      tx(c, `ELEV ${Math.round(a.elev * FT)}FT   ${a.lat.toFixed(4)}°  ${a.lon.toFixed(4)}°`, x + 24, row(2), 19, '#fff');
      tx(c, `${p3(hdg360(bearing(me(), a)))}°   ${distNm(me(), a).toFixed(1)}NM`, x + 24, row(3), 20, COL.GRN, 'left', 700);
      tx(c, T('RUNWAYS'), x + 24, row(5), 18, COL.CYN, 'left', 700);
      a.runways.slice(0, 6).forEach((r, i) => tx(c, `${r.n}   ${Math.round(r.len * FT)} x ${Math.round(r.width * FT)}FT   ${r.surface.toUpperCase()}`, x + 24, row(6 + i), 19, '#fff'));
      break;
    }
    case 'TRIP': {
      const gs = Math.max(t.speed * KT, 1), left = live.left / NM, fuelGal = t.fuel / KG_GAL, ff = Math.max(sys?.eng.reduce((a, e) => a + e.ff, 0) ?? 0, 0.1) / KG_GAL;
      const L: [string, string][] = [['FROM', F[0]?.id ?? '----'], ['TO', F[F.length - 1]?.id ?? '----'], ['DIS', `${left.toFixed(1)}NM`], ['GS', `${Math.round(gs)}KT`], ['ETE', live.route ? hhmm((left / gs) * 3600) : '__:__'], ['FUEL ON BOARD', `${fuelGal.toFixed(1)}GAL`], ['FUEL FLOW', `${ff.toFixed(1)}GPH`], ['ENDURANCE', hhmm((fuelGal / ff) * 3600)], ['FUEL AT DEST', live.route ? `${(live.fuelAt / KG_GAL).toFixed(1)}GAL` : '----'], ['RANGE', `${Math.round((fuelGal / ff) * gs)}NM`]];
      L.forEach(([a, b], i) => { tx(c, a, x + 30, row(i), 19, '#fff'); tx(c, b, x + w * 0.62, row(i), 21, i >= 5 && fuelGal / ff < 0.75 ? COL.AMB : COL.CYN, 'right', 700); });
      break;
    }
    case 'STATUS': {
      const L: [string, string, boolean][] = [['GDU 1040 PFD', sys?.powered('pfd') ? 'OK' : 'OFF', !!sys?.powered('pfd')], ['GDU 1040 MFD', 'OK', true], ['GIA 63 #1 (NAV/COM)', g.comOn(sys) ? 'OK' : 'OFF', g.comOn(sys)], ['GFC 700 AUTOPILOT', sys?.powered('ap') ? 'OK' : 'OFF', !!sys?.powered('ap')], ['GTX 33 TRANSPONDER', sys?.avionics && !sys.get('cb.xpdr') ? 'OK' : 'OFF', !!sys?.avionics && !sys.get('cb.xpdr')], ['MAIN BUS', `${(sys?.dcV ?? 0).toFixed(1)}V`, (sys?.dcV ?? 0) > 24.5], ['STBY BATTERY', `${Math.round((sys?.stby ?? 0) * 100)}%`, (sys?.stby ?? 0) > 0.5], ['ENGINE HOURS', g.hobbs.toFixed(1), true]];
      L.forEach(([a, b, ok], i) => { tx(c, a, x + 30, row(i), 19, '#fff'); tx(c, b, x + w * 0.66, row(i), 20, ok ? COL.GRN : COL.AMB, 'right', 700); });
      tx(c, 'NAVIGATION DATABASE  AFRICA  CURRENT', x + 30, row(9), 17, COL.CYN);
      break;
    }
    case 'NRST': {
      nearest(12).forEach((a, i) => { const sel = i === Math.min(g.cursor, 11); if (sel) { c.fillStyle = '#16384a'; c.fillRect(x + 12, row(i) - 14, w - 24, 28); } tx(c, a.icao, x + 26, row(i), 20, sel ? COL.CYN : '#fff', 'left', 700); tx(c, a.name.slice(0, 30), x + 120, row(i), 17, '#fff'); tx(c, `${p3(hdg360(bearing(me(), a)))}°`, x + w - 170, row(i), 19, '#fff', 'right'); tx(c, `${distNm(me(), a).toFixed(1)}NM`, x + w - 24, row(i), 19, '#fff', 'right'); });
      break;
    }
    case 'FPL': {
      if (F.length < 2) { tx(c, T('NO FLIGHT PLAN'), x + w / 2, y + h / 2, 22, '#fff', 'center'); break; }
      tx(c, 'WAYPOINT', x + 30, row(0), 16, COL.CYN); tx(c, 'DTK', x + w * 0.5, row(0), 16, COL.CYN, 'right'); tx(c, 'DIS', x + w * 0.7, row(0), 16, COL.CYN, 'right'); tx(c, 'CUM', x + w * 0.9, row(0), 16, COL.CYN, 'right');
      let cum = 0;
      const first = clamp(Math.min(g.cursor, F.length - 1) - 8, 0, Math.max(0, F.length - 15));
      F.forEach((f, i) => {
        if (i > 0) cum += distNm(F[i - 1], f);
        const r = i - first + 1;
        if (r < 1 || r > 15) return;
        const act = i === live.leg, sel = i === Math.min(g.cursor, F.length - 1);
        if (sel) { c.fillStyle = '#16384a'; c.fillRect(x + 12, row(r) - 14, w - 24, 28); }
        tx(c, `${act ? '▸ ' : '  '}${f.id}`, x + 22, row(r), 20, act ? COL.MAG : '#fff', 'left', 700);
        if (i > 0) { tx(c, `${p3(hdg360(bearing(F[i - 1], f)))}°`, x + w * 0.5, row(r), 19, act ? COL.MAG : '#fff', 'right'); tx(c, `${distNm(F[i - 1], f).toFixed(1)}`, x + w * 0.7, row(r), 19, '#fff', 'right'); tx(c, `${cum.toFixed(0)}`, x + w * 0.9, row(r), 19, '#fff', 'right'); }
      });
      break;
    }
    case 'PROC': {
      const a = dest;
      tx(c, a ? `${a.icao}  ${a.name}` : T('NO DESTINATION'), x + 24, row(0), 22, COL.CYN, 'left', 700);
      tx(c, T('ARRIVAL RUNWAY'), x + 24, row(2), 18, '#fff'); tx(c, live.rwy || live.arrival || '---', x + w * 0.62, row(2), 22, COL.CYN, 'right', 700);
      tx(c, T('APPROACH'), x + 24, row(3), 18, '#fff'); tx(c, live.ils ? 'ILS  ▸ LOC/GS' : live.arrival ? `RNAV ${live.arrival}` : '---', x + w * 0.62, row(3), 20, live.ils ? COL.GRN : '#fff', 'right', 700);
      tx(c, T('TOP OF DESCENT'), x + 24, row(4), 18, '#fff'); tx(c, live.toDescent > 0 ? `${(live.toDescent / NM).toFixed(1)}NM` : T('DESCENDING'), x + w * 0.62, row(4), 20, '#fff', 'right');
      tx(c, T('APR key on the autopilot: arm the approach'), x + 24, row(6), 17, COL.CYN);
      break;
    }
    case 'CHK': {
      const L = CHECKLISTS[g.chk.list];
      tx(c, `${g.chk.list + 1}/${CHECKLISTS.length}  ${L.name}`, x + 24, row(0) - 8, 21, COL.CYN, 'left', 700);
      L.items.forEach((it, i) => {
        const done = g.chk.done.has(`${g.chk.list}.${i}`), ok = sys ? it.ok?.(sys, t) : undefined, sel = i === g.chk.item;
        if (sel) { c.fillStyle = '#16384a'; c.fillRect(x + 12, row(i + 1) - 14, w - 24, 28); }
        const col = done ? COL.GRN : '#fff';
        c.strokeStyle = col; c.lineWidth = 2; c.strokeRect(x + 22, row(i + 1) - 8, 16, 16);
        if (done) { c.beginPath(); c.moveTo(x + 25, row(i + 1)); c.lineTo(x + 30, row(i + 1) + 5); c.lineTo(x + 36, row(i + 1) - 6); c.stroke(); }
        tx(c, it.t, x + 50, row(i + 1), 18, col, 'left', 600);
        tx(c, it.a, x + w - 60, row(i + 1), 18, col, 'right', 700);
        if (ok !== undefined) tx(c, ok ? '●' : '○', x + w - 30, row(i + 1), 16, ok ? COL.GRN : COL.AMB, 'center');
      });
      tx(c, T('FMS knob: line / list   ENT or CHECK: done   CLR: undo   ● state seen on the aircraft'), x + w / 2, y + h - 52, 15, COL.CYN, 'center');
      break;
    }
  }
}

/** Engine strip: engine page, leaning page, system page. */
export function drawEis(c: C2, x: number, y: number, w: number, h: number, g: Lx1000, t: Telemetry, sys: AircraftSystems | null) {
  c.fillStyle = '#0a0d10'; c.fillRect(x, y, w, h);
  c.strokeStyle = '#3c4247'; c.lineWidth = 2; c.strokeRect(x + 1, y + 1, w - 2, h - 2);
  const E = sys?.eng[0], rpm = E?.rpm ?? 0, cx = x + w / 2, E2 = sys && sys.n > 1 ? sys.eng[1] : null;
  tx(c, g.eis, cx, y + 16, 17, '#fff', 'center', 700);
  // RPM arc
  const R = 64, cy = y + 112, a0 = Math.PI * 0.8, a1 = Math.PI * 2.2, A = (v: number) => a0 + (clamp(v, 0, 3000) / 3000) * (a1 - a0);
  c.lineWidth = 10;
  const arc = (v0: number, v1: number, col: string) => { c.strokeStyle = col; c.beginPath(); c.arc(cx, cy, R, A(v0), A(v1)); c.stroke(); };
  arc(0, 2100, '#2c3338'); arc(2100, 2700, COL.GRN); arc(2700, 3000, '#2c3338');
  c.strokeStyle = COL.RED; c.lineWidth = 4; c.beginPath(); c.moveTo(cx + Math.cos(A(2700)) * (R - 10), cy + Math.sin(A(2700)) * (R - 10)); c.lineTo(cx + Math.cos(A(2700)) * (R + 10), cy + Math.sin(A(2700)) * (R + 10)); c.stroke();
  c.fillStyle = '#fff'; c.save(); c.translate(cx, cy); c.rotate(A(rpm)); c.beginPath(); c.moveTo(R + 6, 0); c.lineTo(R - 16, -7); c.lineTo(R - 16, 7); c.fill(); c.restore();
  if (E2) {
    c.fillStyle = COL.CYN; c.save(); c.translate(cx, cy); c.rotate(A(E2.rpm)); c.beginPath(); c.moveTo(R + 6, 0); c.lineTo(R - 16, -7); c.lineTo(R - 16, 7); c.fill(); c.restore();
    tx(c, `L ${Math.round(rpm / 10) * 10}`, cx, cy - 12, 22, '#fff', 'center', 700); tx(c, `R ${Math.round(E2.rpm / 10) * 10}`, cx, cy + 14, 22, COL.CYN, 'center', 700);
  } else tx(c, String(Math.round(rpm / 10) * 10), cx, cy + 8, 30, rpm > 2700 ? COL.RED : '#fff', 'center', 700);
  tx(c, 'RPM', cx, cy + 36, 15, '#fff', 'center');
  const bar = (label: string, yy: number, v: number, lo: number, hi: number, green: [number, number], txt: string, red?: [number, number], v2?: number) => {
    tx(c, label, x + 10, yy, 15, '#fff'); tx(c, txt, x + w - 10, yy, 17, v < green[0] || v > green[1] ? (red && (v < red[0] || v > red[1]) ? COL.RED : COL.AMB) : '#fff', 'right', 700);
    const bx = x + 12, bw = w - 24, by = yy + 14, P = (q: number) => bx + (clamp(q, lo, hi) - lo) / (hi - lo) * bw;
    c.fillStyle = '#2c3338'; c.fillRect(bx, by, bw, 6);
    c.fillStyle = COL.GRN; c.fillRect(P(green[0]), by, P(green[1]) - P(green[0]), 6);
    if (red) { c.fillStyle = COL.RED; c.fillRect(P(red[1]), by - 2, 3, 10); }
    c.fillStyle = '#fff'; c.beginPath(); c.moveTo(P(v), by - 2); c.lineTo(P(v) - 6, by - 10); c.lineTo(P(v) + 6, by - 10); c.fill();
    if (v2 !== undefined) { c.fillStyle = COL.CYN; c.beginPath(); c.moveTo(P(v2), by + 8); c.lineTo(P(v2) - 6, by + 16); c.lineTo(P(v2) + 6, by + 16); c.fill(); }
  };
  const pair = (f: (q: NonNullable<typeof E>) => number, d = 0): [string, number | undefined] => (E && E2 ? [`${f(E).toFixed(d)} | ${f(E2).toFixed(d)}`, f(E2)] : [f(E ?? ({ ff: 0, oilP: 0, oilT: 20, egt: 20 } as never)).toFixed(d), undefined]);
  const pf = pair((q) => q.ff / KG_GAL, 1), pp = pair((q) => q.oilP * 100), pt = pair((q) => q.oilT * 1.8 + 32), pe = pair((q) => q.egt * 1.8 + 32);
  const ffg = (E?.ff ?? 0) / KG_GAL, oilP = (E?.oilP ?? 0) * 100, oilT = (E?.oilT ?? 20) * 1.8 + 32, egt = (E?.egt ?? 20) * 1.8 + 32, vac = E && (t.engines[0]?.running) ? 5.0 + clamp01(rpm / 2700) * 0.4 : 0;
  if (g.eis === 'LEAN') {
    // Exhaust temperature of each cylinder; the hottest one shows how far from peak the mixture is
    const peak = 1450, cyl = [0, 18, -12, 9].map((o) => egt + o);
    tx(c, 'EGT °F', cx, y + 196, 15, '#fff', 'center');
    cyl.forEach((v, i) => { const bh = clamp((v - 1000) / 600, 0, 1) * 150, bx = x + 22 + i * 44; c.fillStyle = '#2c3338'; c.fillRect(bx, y + 360 - 150, 28, 150); c.fillStyle = i === 1 ? COL.CYN : '#fff'; c.fillRect(bx, y + 360 - bh, 28, bh); tx(c, String(i + 1), bx + 14, y + 376, 15, '#fff', 'center'); });
    tx(c, `ΔPEAK ${Math.round(Math.max(...cyl) - peak)}°F`, cx, y + 410, 17, COL.CYN, 'center', 700);
    bar('FFLOW GPH', y + 450, ffg, 0, 20, [0, 14], pf[0], undefined, pf[1]);
  } else {
    bar('FFLOW GPH', y + 180, ffg, 0, 20, [0, 14], pf[0], undefined, pf[1]);
    bar('OIL PRES', y + 226, oilP, 0, 115, [50, 90], pp[0], [20, 115], pp[1]);
    bar('OIL TEMP', y + 272, oilT, 75, 250, [100, 245], pt[0], [0, 245], pt[1]);
    bar('EGT', y + 318, egt, 1000, 1700, [1000, 1650], pe[0], undefined, pe[1]);
    bar('VAC', y + 364, vac, 3, 7, [4.5, 5.5], vac.toFixed(1));
  }
  // Fuel quantity, each tank (gallons)
  const ty = y + 470, gl = (sys?.tank[0] ?? t.fuel / 2) / KG_GAL, gr = (sys?.tank[1] ?? t.fuel / 2) / KG_GAL, full = (t.fuelMax / 2) / KG_GAL;
  tx(c, 'FUEL QTY GAL', cx, ty, 15, '#fff', 'center');
  const fx = x + 14, fw = w - 28, F = (v: number) => fx + clamp01(v / full) * fw;
  c.fillStyle = '#2c3338'; c.fillRect(fx, ty + 22, fw, 8); c.fillStyle = COL.GRN; c.fillRect(F(full * 0.2), ty + 22, F(full) - F(full * 0.2), 8); c.fillStyle = COL.AMB; c.fillRect(fx, ty + 22, F(full * 0.2) - fx, 8);
  for (const [v, s, up] of [[gl, 'L', true], [gr, 'R', false]] as [number, string, boolean][]) { c.fillStyle = '#fff'; c.beginPath(); if (up) { c.moveTo(F(v), ty + 22); c.lineTo(F(v) - 8, ty + 8); c.lineTo(F(v) + 8, ty + 8); } else { c.moveTo(F(v), ty + 30); c.lineTo(F(v) - 8, ty + 44); c.lineTo(F(v) + 8, ty + 44); } c.fill(); tx(c, s, F(v), up ? ty + 14 : ty + 38, 11, '#000', 'center', 800); }
  tx(c, gl.toFixed(1), x + 12, ty + 60, 17, gl < full * 0.2 ? COL.AMB : '#fff', 'left', 700); tx(c, gr.toFixed(1), x + w - 12, ty + 60, 17, gr < full * 0.2 ? COL.AMB : '#fff', 'right', 700);
  // Engine hours and the electrical system
  const ey = y + 560;
  tx(c, 'ENG HRS', x + 10, ey, 15, '#fff'); tx(c, g.hobbs.toFixed(1), x + w - 10, ey, 17, '#fff', 'right', 700);
  tx(c, 'ELECTRICAL', cx, ey + 30, 15, '#fff', 'center');
  const mv = sys?.dcV ?? 0, ev = sys ? (sys.dcV > 18 ? sys.dcV : sys.stbyOn ? 24.6 * (0.9 + sys.stby * 0.1) : 0) : 0, amps = sys && sys.dcV > 27 ? 3 + (sys.get('lt.land') ? 9 : 0) : sys && sys.get('bat') ? -6 : 0;
  tx(c, 'M BUS E', cx, ey + 56, 15, '#fff', 'center'); tx(c, mv.toFixed(1), x + 12, ey + 56, 17, mv < 24.5 ? COL.AMB : '#fff', 'left', 700); tx(c, ev.toFixed(1), x + w - 12, ey + 56, 17, ev < 24.5 ? COL.AMB : '#fff', 'right', 700);
  tx(c, 'M BATT S', cx, ey + 82, 15, '#fff', 'center'); tx(c, (amps >= 0 ? '+' : '') + amps.toFixed(0), x + 12, ey + 82, 17, amps < 0 ? COL.AMB : '#fff', 'left', 700); tx(c, sys?.stbyOn ? '-2' : '+0', x + w - 12, ey + 82, 17, sys?.stbyOn ? COL.AMB : '#fff', 'right', 700);
  if (g.eis === 'SYSTEM') { tx(c, `MAP ${(E?.map ?? 29.9).toFixed(1)}IN`, cx, ey + 112, 16, '#fff', 'center'); tx(c, `CHT ${Math.round(egt * 0.27)}°F`, cx, ey + 136, 16, '#fff', 'center'); }
}

// ============================================================ stand-by dials
function dialFace(c: C2, S: number) {
  c.fillStyle = '#121314'; c.fillRect(0, 0, S, S);
  const g = c.createRadialGradient(S / 2, S / 2, S * 0.3, S / 2, S / 2, S * 0.5); g.addColorStop(0, '#1b1c1d'); g.addColorStop(1, '#0a0a0a');
  c.fillStyle = g; c.beginPath(); c.arc(S / 2, S / 2, S * 0.49, 0, Math.PI * 2); c.fill();
}
function glass(c: C2, S: number) {
  const g = c.createLinearGradient(0, 0, S, S); g.addColorStop(0, 'rgba(255,255,255,0.10)'); g.addColorStop(0.45, 'rgba(255,255,255,0)'); g.addColorStop(1, 'rgba(255,255,255,0.03)');
  c.fillStyle = g; c.beginPath(); c.arc(S / 2, S / 2, S * 0.48, 0, Math.PI * 2); c.fill();
}
/** Airspeed indicator, knots. */
export function drawAsi(c: C2, S: number, kt: number, vs: number, vfe: number, vno: number, vne: number) {
  dialFace(c, S);
  const cx = S / 2, R = S * 0.44, A = (v: number) => -Math.PI / 2 + (clamp(v, 40, 200) - 40) / 160 * Math.PI * 1.75 + 0.15;
  c.lineWidth = S * 0.03;
  const arc = (a: number, b: number, col: string, r: number) => { c.strokeStyle = col; c.beginPath(); c.arc(cx, cx, r, A(a), A(b)); c.stroke(); };
  arc(vs * 0.92, vfe, '#f4f4f4', R * 0.82); arc(vs, vno, '#1fc43a', R * 0.88); arc(vno, vne, '#f2d21a', R * 0.88);
  c.strokeStyle = '#e02418'; c.lineWidth = S * 0.02; c.beginPath(); c.moveTo(cx + Math.cos(A(vne)) * R * 0.78, cx + Math.sin(A(vne)) * R * 0.78); c.lineTo(cx + Math.cos(A(vne)) * R * 0.96, cx + Math.sin(A(vne)) * R * 0.96); c.stroke();
  c.strokeStyle = '#eee';
  for (let v = 40; v <= 200; v += 10) { const a = A(v), l = v % 20 ? 0.07 : 0.12; c.lineWidth = S * (v % 20 ? 0.008 : 0.013); c.beginPath(); c.moveTo(cx + Math.cos(a) * R, cx + Math.sin(a) * R); c.lineTo(cx + Math.cos(a) * R * (1 - l), cx + Math.sin(a) * R * (1 - l)); c.stroke(); if (v % 20 === 0) tx(c, String(v), cx + Math.cos(a) * R * 0.7, cx + Math.sin(a) * R * 0.7, S * 0.085, '#eee', 'center', 600); }
  tx(c, 'AIRSPEED', cx, cx - S * 0.12, S * 0.05, '#ddd', 'center'); tx(c, 'KNOTS', cx, cx + S * 0.13, S * 0.05, '#ddd', 'center');
  needle(c, cx, A(kt), R * 0.92, S);
  glass(c, S);
}
function needle(c: C2, cx: number, a: number, L: number, S: number, w = 0.025) {
  c.save(); c.translate(cx, cx); c.rotate(a);
  c.fillStyle = '#f2f2f0'; c.beginPath(); c.moveTo(-L * 0.18, -S * w); c.lineTo(L, 0); c.lineTo(-L * 0.18, S * w); c.closePath(); c.fill();
  c.restore();
  c.fillStyle = '#2a2a2a'; c.beginPath(); c.arc(cx, cx, S * 0.045, 0, Math.PI * 2); c.fill();
}
/** Stand-by attitude: the sphere spins down and shows its flag without power. */
export function drawAtt(c: C2, S: number, pitch: number, roll: number, powered: boolean) {
  const cx = S / 2, R = S * 0.46;
  c.fillStyle = '#121314'; c.fillRect(0, 0, S, S);
  c.save(); c.beginPath(); c.arc(cx, cx, R, 0, Math.PI * 2); c.clip();
  c.translate(cx, cx); c.rotate(-roll);
  const y0 = pitch * DEG * S * 0.012;
  c.fillStyle = '#2f7fcf'; c.fillRect(-S, y0 - S * 2, S * 2, S * 2);
  c.fillStyle = '#6a4220'; c.fillRect(-S, y0, S * 2, S * 2);
  c.fillStyle = '#fff'; c.fillRect(-S, y0 - S * 0.006, S * 2, S * 0.012);
  c.strokeStyle = '#fff'; c.lineWidth = S * 0.008;
  for (const d of [-20, -10, 10, 20]) { const y = y0 - d * S * 0.012; c.beginPath(); c.moveTo(-S * (Math.abs(d) === 10 ? 0.1 : 0.16), y); c.lineTo(S * (Math.abs(d) === 10 ? 0.1 : 0.16), y); c.stroke(); }
  c.restore();
  // Bank marks fixed to the case, aircraft symbol
  c.save(); c.translate(cx, cx);
  c.strokeStyle = '#fff'; c.lineWidth = S * 0.012;
  for (const d of [-60, -30, -20, -10, 10, 20, 30, 60]) { const a = d * RAD; c.beginPath(); c.moveTo(Math.sin(a) * R * 0.86, -Math.cos(a) * R * 0.86); c.lineTo(Math.sin(a) * R, -Math.cos(a) * R); c.stroke(); }
  c.rotate(-roll); c.fillStyle = '#fff'; c.beginPath(); c.moveTo(0, -R * 0.84); c.lineTo(-S * 0.03, -R * 0.72); c.lineTo(S * 0.03, -R * 0.72); c.fill();
  c.restore();
  c.fillStyle = '#f08a1c'; c.fillRect(cx - S * 0.26, cx - S * 0.012, S * 0.18, S * 0.024); c.fillRect(cx + S * 0.08, cx - S * 0.012, S * 0.18, S * 0.024); c.beginPath(); c.arc(cx, cx, S * 0.025, 0, Math.PI * 2); c.fill();
  if (!powered) { c.save(); c.translate(cx + S * 0.18, cx + S * 0.2); c.rotate(-0.3); c.fillStyle = '#d8231a'; c.fillRect(-S * 0.13, -S * 0.05, S * 0.26, S * 0.1); tx(c, 'GYRO', 0, 0, S * 0.06, '#fff', 'center', 800); c.restore(); }
  glass(c, S);
}
/** Stand-by altimeter: three pointers and the pressure window, hectopascals. */
export function drawAlt(c: C2, S: number, ft: number, hpa: number) {
  dialFace(c, S);
  const cx = S / 2, R = S * 0.44;
  for (let i = 0; i < 50; i++) { const a = (i / 50) * Math.PI * 2 - Math.PI / 2, l = i % 5 ? 0.06 : 0.12; c.strokeStyle = '#eee'; c.lineWidth = S * (i % 5 ? 0.008 : 0.014); c.beginPath(); c.moveTo(cx + Math.cos(a) * R, cx + Math.sin(a) * R); c.lineTo(cx + Math.cos(a) * R * (1 - l), cx + Math.sin(a) * R * (1 - l)); c.stroke(); }
  for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2 - Math.PI / 2; tx(c, String(i), cx + Math.cos(a) * R * 0.72, cx + Math.sin(a) * R * 0.72, S * 0.1, '#eee', 'center', 700); }
  // Pressure window
  c.fillStyle = '#000'; c.fillRect(cx + S * 0.12, cx - S * 0.045, S * 0.24, S * 0.09);
  tx(c, String(Math.round(hpa)), cx + S * 0.24, cx + S * 0.002, S * 0.065, '#eee', 'center', 700);
  tx(c, 'ALT', cx, cx - S * 0.2, S * 0.05, '#ddd', 'center');
  const f = Math.max(0, ft);
  needle(c, cx, (f / 100000) * Math.PI * 2 - Math.PI / 2, R * 0.95, S, 0.008);
  needle(c, cx, ((f % 10000) / 10000) * Math.PI * 2 - Math.PI / 2, R * 0.55, S, 0.04);
  needle(c, cx, ((f % 1000) / 1000) * Math.PI * 2 - Math.PI / 2, R * 0.9, S, 0.022);
  glass(c, S);
}
/** Magnetic compass seen through its window: the card turns as the aircraft turns. */
export function drawCompass(c: C2, W: number, H: number, hdg: number) {
  c.fillStyle = '#0c0c0b'; c.fillRect(0, 0, W, H);
  const pxDeg = W / 60, h = ((hdg * DEG) % 360 + 360) % 360;
  for (let d = Math.floor(h - 34); d <= h + 34; d++) {
    const x = W / 2 + (d - h) * pxDeg, k = ((d % 360) + 360) % 360, shade = 1 - Math.pow((x - W / 2) / (W / 2), 2) * 0.6;
    c.strokeStyle = `rgba(240,238,228,${shade})`; c.lineWidth = k % 10 ? 1.5 : 3;
    if (k % 5 === 0) { c.beginPath(); c.moveTo(x, H * 0.62); c.lineTo(x, H * (k % 10 ? 0.75 : 0.85)); c.stroke(); }
    if (k % 30 === 0) tx(c, ({ 0: 'N', 90: 'E', 180: 'S', 270: 'W' } as Record<number, string>)[k] ?? String(k / 10), x, H * 0.36, H * 0.4, `rgba(240,238,228,${shade})`, 'center', 700);
  }
  c.strokeStyle = '#e8231c'; c.lineWidth = 3; c.beginPath(); c.moveTo(W / 2, 0); c.lineTo(W / 2, H); c.stroke();
  const g = c.createLinearGradient(0, 0, W, 0); g.addColorStop(0, 'rgba(0,0,0,0.8)'); g.addColorStop(0.25, 'rgba(0,0,0,0)'); g.addColorStop(0.75, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,0.8)');
  c.fillStyle = g; c.fillRect(0, 0, W, H);
}
/** Engine hour meter. */
export function drawHobbs(c: C2, W: number, H: number, h: number) {
  c.fillStyle = '#151515'; c.fillRect(0, 0, W, H);
  const s = h.toFixed(1).padStart(7, '0').replace('.', ''), n = s.length, cw = (W * 0.86) / n;
  for (let i = 0; i < n; i++) { const x = W * 0.07 + i * cw; c.fillStyle = i === n - 1 ? '#e8e8e0' : '#050505'; c.fillRect(x + 2, H * 0.2, cw - 4, H * 0.6); tx(c, s[i], x + cw / 2, H * 0.51, H * 0.46, i === n - 1 ? '#050505' : '#e8e8e0', 'center', 700); }
}
/** Last radio message, for the PLAY key of the audio panel. */
export function lastRadio(): string {
  const L = radio.get().lines;
  return L.length ? `${L[L.length - 1].who} : ${L[L.length - 1].text}` : '';
}
