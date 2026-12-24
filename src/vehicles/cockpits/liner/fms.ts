import { clamp } from '@/core/math';
import type { Telemetry } from '@/core/types';
import { live } from '@/game/state';
import { AIRPORTS } from '@/nav/airports';
import type { AircraftSystems } from '@/sim/systems/Systems';
import type { C2 } from '../core/Cockpit';
import type { CockpitBus } from '../core/types';
import { bearing, distNm } from '../light172/lx1000';
import { DEG, FT, KT, NM, p3, plannedAlt, type EfisSide, type Sty } from './efis';

/**
 * Flight management keyboard and display (MCDU of the Airbus family and of the turboprop, CDU of the N800).
 * Pages read the live route and the aircraft; typed entries really act: direct to a fix, cruise level, target speed,
 * minimums, VOR frequencies, flight number and cost index. Keys and their places are shared with the cockpits.
 */
type Page = 'MENU' | 'INIT' | 'RTE' | 'FPLN' | 'SEC' | 'DIR' | 'PROG' | 'PERF' | 'RAD' | 'DATA' | 'GPS' | 'STATUS' | 'WPTS' | 'RWYS' | 'FUEL' | 'ATC' | 'CFDS' | 'FIX' | 'N1' | 'HOLD' | 'ARR';
interface Row { ll?: string; ld?: string; lc?: string; rl?: string; rd?: string; rc?: string; cd?: string; cc?: string }
interface Out { title: string; tc?: string; pg?: string; rows: Row[]; lsk: Partial<Record<string, () => void>> }
export interface FmsCtx { bus: CockpitBus | null; t: Telemetry | null; efis: EfisSide; sys: AircraftSystems | null }

/** Key of a unit: code sent to the FMS, printed legend, place on the unit (metres, centre of the unit, y up). */
export interface CduKey { k: string; label: string; x: number; y: number; w: number; h: number; lsk?: boolean }
/** Size of the unit and its screen (centre y, width, height). */
export const CDU = { w: 0.146, h: 0.228, sy: 0.062, sw: 0.09, sh: 0.072 };

export function cduKeys(sty: Sty): CduKey[] {
  const K: CduKey[] = [], top = CDU.sy + CDU.sh / 2, row = CDU.sh / 14;
  for (let i = 1; i <= 6; i++) { const y = top - (2 * i + 0.5) * row; K.push({ k: 'L' + i, label: '', x: -0.0615, y, w: 0.011, h: 0.0068, lsk: true }, { k: 'R' + i, label: '', x: 0.0615, y, w: 0.011, h: 0.0068, lsk: true }); }
  const fx = (i: number) => -0.0555 + i * 0.0222, kw = 0.0192, kh = 0.0108;
  const rows: string[][] = sty === 'boeing'
    ? [['INIT REF', 'RTE', 'CLB', 'CRZ', 'DES', ''], ['MENU', 'LEGS', 'DEP ARR', 'HOLD', 'PROG', 'EXEC'], ['N1 LIMIT', 'FIX', 'NAV RAD', '', 'PREV PAGE', 'NEXT PAGE']]
    : sty === 'airbus'
      ? [['DIR', 'PROG', 'PERF', 'INIT', 'DATA', ''], ['F-PLN', 'RAD NAV', 'FUEL PRED', 'SEC F-PLN', 'ATC COMM', 'MCDU MENU'], ['AIRPORT', '', '\u2190', '\u2191', '\u2192', '\u2193']]
      : [['DIR', 'PROG', 'PERF', 'INIT', 'DATA', ''], ['F-PLN', 'RAD NAV', 'FUEL', 'MENU', '', ''], ['', '', '\u2190', '\u2191', '\u2192', '\u2193']];
  rows.forEach((r, j) => r.forEach((s, i) => { if (s) K.push({ k: s, label: s, x: fx(i), y: 0.0085 - j * 0.0155, w: kw, h: kh }); }));
  if (sty !== 'boeing') { K.push({ k: 'BRT', label: 'BRT', x: 0.0615, y: top - 13.6 * row, w: 0.011, h: 0.0068 }, { k: 'DIM', label: 'DIM', x: 0.0615, y: top - 13.6 * row - 0.011, w: 0.011, h: 0.0068 }); }
  const num = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', sty === 'boeing' ? '+/-' : '+/-'];
  num.forEach((s, i) => K.push({ k: s === '+/-' ? '-' : s, label: s, x: -0.051 + (i % 3) * 0.0168, y: -0.044 - Math.floor(i / 3) * 0.0162, w: 0.0128, h: 0.0128 }));
  const al = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').concat(sty === 'boeing' ? ['SP', 'DEL', '/', 'CLR'] : ['/', 'SP', 'OVFY', 'CLR']);
  al.forEach((s, i) => K.push({ k: s === 'OVFY' ? '\u0394' : s, label: s, x: -0.0045 + (i % 5) * 0.0148, y: -0.033 - Math.floor(i / 5) * 0.0138, w: 0.0122, h: 0.0115 }));
  return K;
}

const MONO = '"DejaVu Sans Mono", "Liberation Mono", Consolas, "Courier New", monospace';
const COLS = { airbus: { w: '#ffffff', g: '#3cf05e', c: '#45d6ff', a: '#ffa21a', m: '#ff4ff0', y: '#fff23a' }, atr: { w: '#ffffff', g: '#3cf05e', c: '#45d6ff', a: '#ffa21a', m: '#ff4ff0', y: '#fff23a' }, boeing: { w: '#ffffff', g: '#3cf05e', c: '#45d6ff', a: '#ffa21a', m: '#ff4ff0', y: '#ffffff' } };

export class Fms {
  page: Page = 'INIT';
  sub = 0;
  scratch = '';
  msg = '';
  flt = '';
  ci = -1;
  crz = 0;
  v: [number, number, number] = [0, 0, 0];
  flex = 0;
  spd = 0;
  nav: [number, number] = [0, 0];
  crs = 0;
  fix = '';
  dir = -1;
  bright = 0.85;
  /** Boeing: a modification waits for EXEC. */
  mod: (() => void) | null = null;
  private col: (typeof COLS)['airbus'];
  constructor(readonly sty: Sty, readonly ceiling: number) {
    this.col = COLS[sty];
    if (sty === 'airbus') this.page = 'MENU';
  }
  private say(s: string) { this.msg = s; }
  private bad() { this.say(this.sty === 'boeing' ? 'INVALID ENTRY' : 'FORMAT ERROR'); }
  private take(): string { const s = this.scratch; this.scratch = ''; return s; }
  private fixes() { return live.route?.fixes ?? []; }
  private leg() { const F = this.fixes(); return Math.min(Math.max(1, live.leg), Math.max(1, F.length - 1)); }

  /** One key of the keyboard. */
  key(k: string, x: FmsCtx) {
    if (this.msg && k !== 'CLR') this.msg = '';
    if (k.length === 1 && /[A-Z0-9./\u0394]/.test(k)) { if (this.scratch.length < 22) this.scratch += k === '\u0394' ? '\u0394' : k; return; }
    switch (k) {
      case 'SP': if (this.scratch.length < 22) this.scratch += ' '; return;
      case '-': this.scratch = this.scratch.endsWith('-') ? this.scratch.slice(0, -1) + '+' : this.scratch.endsWith('+') ? this.scratch.slice(0, -1) + '-' : this.scratch + '-'; return;
      case 'CLR': if (this.msg) this.msg = ''; else if (this.scratch) this.scratch = this.scratch.slice(0, -1); else this.scratch = 'CLR'; return;
      case 'DEL': this.scratch = 'DELETE'; return;
      case 'BRT': this.bright = clamp(this.bright + 0.15, 0.1, 1.2); return;
      case 'DIM': this.bright = clamp(this.bright - 0.15, 0.1, 1.2); return;
      case 'EXEC': if (this.mod) { this.mod(); this.mod = null; } return;
      case '\u2191': case 'PREV PAGE': this.sub = Math.max(0, this.sub - 1); return;
      case '\u2193': case 'NEXT PAGE': case '\u2192': this.sub++; return;
      case '\u2190': this.sub = Math.max(0, this.sub - 1); return;
    }
    const pages: Record<string, Page> = { DIR: 'DIR', PROG: 'PROG', PERF: 'PERF', INIT: 'INIT', DATA: 'DATA', 'F-PLN': 'FPLN', 'RAD NAV': 'RAD', 'FUEL PRED': 'FUEL', FUEL: 'FUEL', 'SEC F-PLN': 'SEC', 'ATC COMM': 'ATC', 'MCDU MENU': 'MENU', MENU: 'MENU', AIRPORT: 'FPLN',
      'INIT REF': 'INIT', RTE: 'RTE', CLB: 'PERF', CRZ: 'PERF', DES: 'PERF', LEGS: 'FPLN', 'DEP ARR': 'ARR', HOLD: 'HOLD', 'N1 LIMIT': 'N1', FIX: 'FIX', 'NAV RAD': 'RAD' };
    const p = pages[k];
    if (p) {
      this.page = p; this.sub = 0;
      if (k === 'AIRPORT') this.sub = 99;
      if (k === 'CLB') this.sub = 0; if (k === 'CRZ') this.sub = 1; if (k === 'DES') this.sub = 2;
      if (p === 'DIR') this.dir = -1;
      return;
    }
    const o = this.out(x), f = o.lsk[k];
    if (f) f();
    else if (this.scratch) this.say(this.sty === 'boeing' ? 'INVALID ENTRY' : 'NOT ALLOWED');
  }

  // ------------------------------------------------------------ entries
  private altEntry(s: string): number | null {
    const m = /^(FL)?(\d{1,5})$/.exec(s);
    if (!m) return null;
    const n = +m[2], ft = m[1] || n < 1000 ? n * 100 : n;
    return ft >= 100 && ft <= this.ceiling * FT + 1000 ? ft : null;
  }
  private setCrz(x: FmsCtx) {
    const s = this.take(), ft = this.altEntry(s);
    if (ft === null) { this.scratch = s; this.bad(); return; }
    const go = () => { this.crz = ft; x.bus?.ap.bug('alt', ft / FT); };
    if (this.sty === 'boeing') this.mod = go; else go();
  }
  private setSpd(x: FmsCtx) {
    const s = this.take(), n = +s;
    if (s === 'CLR' || s === 'DELETE') { this.spd = 0; x.bus?.ap.managed(); return; }
    if (!/^\d{2,3}$/.test(s) || n < 80 || n > 400) { this.scratch = s; this.bad(); return; }
    const go = () => { this.spd = n; x.bus?.ap.bug('spd', n / KT); };
    if (this.sty === 'boeing') this.mod = go; else go();
  }
  private direct(i: number, x: FmsCtx) {
    const ok = x.bus?.route.direct(i) ?? false;
    if (!ok) { this.say(this.sty === 'boeing' ? 'NOT IN DATA BASE' : 'NOT ALLOWED'); return; }
    this.page = 'FPLN'; this.sub = 0;
  }
  private findFix(id: string) {
    const F = this.fixes(), i = F.findIndex((f) => f.id === id);
    return i;
  }

  // ------------------------------------------------------------ pages
  private out(x: FmsCtx): Out {
    const t = x.t, C = this.col, F = this.fixes(), leg = this.leg(), B = this.sty === 'boeing';
    const box = (n: number) => '\u25af'.repeat(n);
    const fl = (ft: number) => (ft >= 10000 ? 'FL' + p3(Math.round(ft / 100)) : String(Math.round(ft)));
    const dep = F[0]?.id ?? '----', dest = F[F.length - 1]?.id ?? '----';
    switch (this.page) {
      case 'MENU':
        return { title: B ? 'MENU' : this.sty === 'atr' ? 'FMS MENU' : 'MCDU MENU', rows: [{ ld: B ? '<FMC' : '<FMGC', lc: C.g }, { ld: '<CFDS', lc: C.w }, {}, {}, {}, { rd: B ? '' : 'RETURN>', rc: C.w }],
          lsk: { L1: () => { this.page = 'INIT'; }, L2: () => { this.page = 'CFDS'; this.sub = 0; }, R6: () => { this.page = 'INIT'; } } };
      case 'CFDS': {
        const A = x.sys?.alerts ?? [];
        const rows: Row[] = [{ ll: B ? 'MAINT BITE INDEX' : 'LAST LEG REPORT', ld: A.length ? `${A.length} MESSAGE${A.length > 1 ? 'S' : ''}` : 'NO FAULTS', lc: A.length ? C.a : C.g }];
        A.slice(this.sub * 4, this.sub * 4 + 4).forEach((a) => rows.push({ ld: a.text.slice(0, 22), lc: a.level >= 3 ? '#ff3b2f' : a.level === 2 ? C.a : C.w }));
        while (rows.length < 5) rows.push({});
        rows.push({ ld: '<RETURN', lc: C.w });
        return { title: 'CFDS', rows, lsk: { L6: () => { this.page = 'MENU'; } } };
      }
      case 'INIT': {
        const crz = this.crz || (live.cruise ? Math.round((live.cruise * FT) / 100) * 100 : 0);
        if (B) return { title: 'POS INIT', pg: '1/2', rows: [
          { rl: 'LAST POS', rd: posTxt(), rc: C.w }, { ll: 'REF AIRPORT', ld: dep, lc: C.w }, { ll: 'GATE', ld: '-----', lc: C.w },
          { ll: 'UTC', ld: utc(), lc: C.w, rl: 'GPS POS', rd: posTxt(), rc: C.w }, { ll: 'FLT NO', ld: this.flt || box(8), lc: this.flt ? C.w : C.w, rl: 'CRZ ALT', rd: crz ? fl(crz) : box(5), rc: C.w },
          { ld: '<INDEX', lc: C.w, rd: 'ROUTE>', rc: C.w }],
          lsk: { L5: () => { const s = this.take(); if (/^[A-Z0-9]{2,8}$/.test(s)) this.flt = s; else { this.scratch = s; this.bad(); } }, R5: () => this.setCrz(x), L6: () => { this.page = 'MENU'; }, R6: () => { this.page = 'RTE'; } } };
        return { title: 'INIT', rows: [
          { ll: 'CO RTE', ld: box(10), lc: C.a, rl: 'FROM/TO', rd: `${dep}/${dest}`, rc: C.c },
          { ll: 'ALTN/CO RTE', ld: 'NONE', lc: C.c }, { ll: 'FLT NBR', ld: this.flt || box(8), lc: this.flt ? C.c : C.a },
          { ll: 'LAT', ld: latTxt(), lc: C.c, rl: 'LONG', rd: lonTxt(), rc: C.c },
          { ll: 'COST INDEX', ld: this.ci >= 0 ? String(this.ci) : box(3), lc: this.ci >= 0 ? C.c : C.a, rl: 'WIND/TEMP', rd: `${p3(Math.round(t?.windDir ?? 0) % 360)}/${Math.round(t?.windKt ?? 0)}`, rc: C.c },
          { ll: 'CRZ FL/TEMP', ld: crz ? `${fl(crz)}/${Math.round((t?.oat ?? 15) - (crz / 1000) * 2)}\u00b0` : box(5), lc: crz ? C.c : C.a, rl: 'GND TEMP', rd: `${Math.round(t?.oat ?? 15)}\u00b0`, rc: C.c }],
          lsk: { L3: () => { const s = this.take(); if (/^[A-Z0-9]{2,8}$/.test(s)) this.flt = s; else { this.scratch = s; this.bad(); } }, L5: () => { const s = this.take(); if (/^\d{1,3}$/.test(s)) this.ci = +s; else { this.scratch = s; this.bad(); } }, L6: () => this.setCrz(x) } };
      }
      case 'RTE':
        return { title: 'ACT RTE 1', pg: '1/1', rows: [{ ll: 'ORIGIN', ld: dep, lc: C.w, rl: 'DEST', rd: dest, rc: C.w }, { ll: 'CO ROUTE', ld: '----------', lc: C.w, rl: 'FLT NO', rd: this.flt || '--------', rc: C.w }, { ll: 'RUNWAY', ld: live.rwy ? 'RW' + live.rwy : '-----', lc: C.w }, { ll: 'VIA', ld: 'DIRECT', lc: C.w, rl: 'TO', rd: F[leg]?.id ?? '-----', rc: C.w }, {}, { ld: '<RTE 2', lc: C.w, rd: 'LEGS>', rc: C.w }],
          lsk: { R6: () => { this.page = 'FPLN'; } } };
      case 'FPLN': case 'SEC': {
        const from = Math.max(0, leg - 1), n = F.length, first = clamp(this.sub === 99 ? n - 5 : from + this.sub, 0, Math.max(0, n - 1));
        if (this.sub === 99) this.sub = Math.max(0, first - from);
        const rows: Row[] = [];
        for (let i = first; i < Math.min(n, first + 5); i++) {
          const f = F[i], next = i === leg, past = i < leg, km = i ? distNm(F[i - 1], f) : 0, crs = i ? bearing(F[i - 1], f) : 0, pa = plannedAlt(i);
          const alt = i === n - 1 ? 'DEST' : pa ? fl(pa) : '-----';
          if (B) rows.push({ ll: i ? `${p3(Math.round(((crs * DEG) % 360 + 360) % 360))}\u00b0  ${km.toFixed(0)}NM` : '', ld: f.id, lc: next ? C.m : C.w, rd: `${Math.round((t?.ap.spd ?? 0) * KT)}/${alt}`, rc: past ? C.w : C.c });
          else rows.push({ ll: i === from ? ' FROM' : i ? `C${p3(Math.round(((crs * DEG) % 360 + 360) % 360))}\u00b0  ${km.toFixed(0)}NM` : '', ld: f.id, lc: next ? C.w : C.g, cd: eta(i, t), cc: C.g, rd: `${this.spd || '---'}/${alt}`, rc: this.page === 'SEC' ? C.w : C.m });
        }
        while (rows.length < 5) rows.push({});
        rows.push(B ? { ld: '<RTE DATA', lc: C.w, rd: this.mod ? 'ERASE>' : 'ACTIVATE>', rc: C.w } : { ll: 'DEST   UTC   DIST  EFOB', ld: `${dest}   ${eta(n - 1, t)}  ${Math.round(live.left / NM)}`, lc: C.w });
        const lsk: Out['lsk'] = {};
        for (let r = 0; r < 5; r++) {
          const i = first + r;
          lsk['L' + (r + 1)] = () => {
            if (i >= n) return;
            // Boeing: a fix copied into 1L makes a direct-to; elsewhere it is copied to the scratch pad
            if (B) { if (r === 0 && this.scratch) { const j = this.findFix(this.take()); if (j > leg) this.mod = () => this.direct(j, x); else this.bad(); } else this.scratch = F[i].id; return; }
            if (i > leg) { this.page = 'DIR'; this.dir = i; }
          };
        }
        return { title: B ? 'ACT RTE 1 LEGS' : this.page === 'SEC' ? 'SEC F-PLN' : this.sty === 'atr' ? 'F-PLN' : ` FROM          ${this.flt}`, pg: `${Math.floor(first / 5) + 1}/${Math.max(1, Math.ceil(n / 5))}`, rows, lsk };
      }
      case 'DIR': {
        const rows: Row[] = [{ ll: 'DIR TO', ld: this.dir > 0 ? F[this.dir]?.id ?? box(5) : box(5), lc: this.dir > 0 ? C.y : C.a, rd: this.dir > 0 ? 'DIRECT TO*' : '', rc: C.y }];
        const list = F.map((f, i) => ({ f, i })).filter((q) => q.i > leg).slice(this.sub * 4, this.sub * 4 + 4);
        list.forEach((q) => rows.push({ ld: q.f.id, lc: C.c, rd: `${distNm({ lat: live.lat, lon: live.lon }, q.f).toFixed(0)}NM`, rc: C.g }));
        while (rows.length < 5) rows.push({});
        rows.push({ ld: this.dir > 0 ? '<ERASE' : '', lc: C.a, rd: this.dir > 0 ? 'INSERT*' : '', rc: C.a });
        const lsk: Out['lsk'] = {
          L1: () => { const s = this.take(); const j = this.findFix(s); if (j > leg) this.dir = j; else { this.scratch = s; this.say(this.sty === 'boeing' ? 'NOT IN DATA BASE' : 'NOT IN DATABASE'); } },
          R1: () => { if (this.dir > 0) this.direct(this.dir, x); }, R6: () => { if (this.dir > 0) this.direct(this.dir, x); }, L6: () => { this.dir = -1; },
        };
        list.forEach((q, r) => { lsk['L' + (r + 2)] = () => { this.dir = q.i; }; });
        return { title: 'DIR TO', rows, lsk };
      }
      case 'PROG': {
        const nx = F[leg], d = live.nextKm / NM, alt = (t?.altitude ?? 0) * FT, crz = this.crz || Math.round(((live.cruise || 0) * FT) / 100) * 100, max = Math.floor((this.ceiling * FT * 0.96) / 1000) * 10;
        const phase = t?.onGround ? 'PREFLIGHT' : Math.abs(alt - crz) < 300 ? 'CRZ' : alt < crz ? 'CLB' : 'DES';
        if (B) return { title: `${this.flt || ''} PROGRESS`, pg: '1/2', rows: [
          { ll: 'FROM', ld: F[leg - 1]?.id ?? '-----', lc: C.w, rl: 'ALT', rd: fl(alt), rc: C.w }, { ll: 'TO', ld: nx?.id ?? '-----', lc: C.m, rl: 'DTG', rd: d.toFixed(0), rc: C.w, cd: eta(leg, t), cc: C.w },
          { ll: 'DEST', ld: dest, lc: C.w, rl: 'DTG', rd: (live.left / NM).toFixed(0), rc: C.w, cd: eta(F.length - 1, t), cc: C.w },
          { ll: 'SEL SPD', ld: `${Math.round((t?.ap.spd ?? 0) * KT)}`, lc: C.w, rl: 'FUEL QTY', rd: ((t?.fuel ?? 0) / 1000).toFixed(1), rc: C.w },
          { ll: 'GS', ld: `${Math.round((t?.speed ?? 0) * KT)}`, lc: C.w, rl: 'FUEL USED', rd: (((t?.fuelMax ?? 0) - (t?.fuel ?? 0)) / 1000).toFixed(1), rc: C.w }, { ld: '<POS REF', lc: C.w, rd: 'NAV STATUS>', rc: C.w }],
          lsk: { R6: () => { this.page = 'GPS'; } } };
        return { title: `${phase} ${this.flt}`, tc: C.g, rows: [
          { ll: 'CRZ', ld: crz ? fl(crz) : '-----', lc: C.c, cd: 'OPT', cc: C.w, rl: 'REC MAX', rd: `FL${p3(max)}`, rc: C.m },
          { ld: '<REPORT', lc: C.w }, { ll: 'POSITION UPDATE AT', ld: box(10), lc: C.c },
          { ll: '  BRG /DIST', ld: nx ? `${p3(Math.round(((bearing({ lat: live.lat, lon: live.lon }, nx) * DEG) % 360 + 360) % 360))}\u00b0/${d.toFixed(1)} TO ${nx.id}` : '---\u00b0/----', lc: C.g },
          { ll: 'PREDICTIVE', ld: '<GPS', lc: C.w, rd: 'GPS PRIMARY', rc: C.g }, { ll: 'REQUIRED', ld: '2.0NM', lc: C.c, cd: 'HIGH', cc: C.g, rl: 'ESTIMATED', rd: '0.08NM', rc: C.g }],
          lsk: { L1: () => this.setCrz(x), L5: () => { this.page = 'GPS'; } } };
      }
      case 'PERF': {
        const ph = t?.onGround ? -1 : this.sub % 3, crz = this.crz || Math.round(((live.cruise || 0) * FT) / 100) * 100;
        if (ph < 0 && !B) {
          const vr = Math.round((t?.vRotate ?? 70) * KT), v1 = this.v[0] || Math.round(vr * 0.97), v2 = this.v[2] || Math.round(vr * 1.06);
          return { title: 'TAKE OFF', tc: C.w, rows: [
            { ll: 'V1', ld: String(v1), lc: this.v[0] ? C.c : C.g, cd: 'FLP RETR', cc: C.w, rl: 'RWY', rd: live.rwy || '---', rc: C.g },
            { ll: 'VR', ld: String(this.v[1] || vr), lc: this.v[1] ? C.c : C.g, cd: `F=${Math.round(vr * 1.25)}`, cc: C.g, rl: 'TO SHIFT', rd: '[M]---', rc: C.c },
            { ll: 'V2', ld: String(v2), lc: this.v[2] ? C.c : C.g, cd: `S=${Math.round(vr * 1.45)}`, cc: C.g, rl: 'FLAPS/THS', rd: '1/UP0.0', rc: C.c },
            { ll: 'TRANS ALT', ld: '4000', lc: C.c, rl: 'FLEX TO TEMP', rd: this.flex ? `${this.flex}\u00b0` : box(3), rc: this.flex ? C.c : C.a },
            { ll: 'THR RED/ACC', ld: '1500/1500', lc: C.c, rl: 'ENG OUT ACC', rd: '1500', rc: C.c }, { rd: 'NEXT PHASE>', rc: C.w }],
            lsk: {
              L1: () => this.vEntry(0), L2: () => this.vEntry(1), L3: () => this.vEntry(2),
              R4: () => { const s = this.take(); if (/^\d{1,2}$/.test(s)) this.flex = +s; else { this.scratch = s; this.bad(); } }, R6: () => { this.sub = 0; this.say('PHASE: CLB IN FLIGHT'); },
            } };
        }
        const names = B ? ['CLB', 'CRZ', 'DES'] : ['CLB', 'CRZ', 'DES'], p = Math.max(0, ph), act = !t?.onGround && (ph === p);
        const sel = this.spd ? String(this.spd) : B ? '' : '[ ]';
        if (B) return { title: `${act ? 'ACT ' : ''}ECON ${names[p]}`, pg: '1/1', rows: [
          { ll: 'CRZ ALT', ld: crz ? fl(crz) : box(5), lc: C.w, rl: p === 1 ? 'OPT    MAX' : 'AT', rd: p === 1 ? `FL${p3(Math.floor((this.ceiling * FT * 0.9) / 1000) * 10)}  FL${p3(Math.floor((this.ceiling * FT) / 1000) * 10)}` : F[leg]?.id ?? '', rc: C.w },
          { ll: 'ECON SPD', ld: this.spd ? String(this.spd) : `${Math.round((t?.ap.spd ?? 0) * KT)}/.${p === 1 ? '78' : '76'}`, lc: C.w, rl: 'ERR', rd: '', rc: C.w },
          { ll: 'SPD REST', ld: p === 2 ? '240/10000' : '250/10000', lc: C.w }, { ll: 'TRANS ALT', ld: '18000', lc: C.w }, {}, { ld: '<ECON', lc: C.w, rd: 'ENG OUT>', rc: C.w }],
          lsk: { L1: () => this.setCrz(x), L2: () => this.setSpd(x), L6: () => { this.spd = 0; x.bus?.ap.managed(); } } };
        if (p === 2 && !B) {
          const ef = x.efis;
          return { title: 'APPR', tc: C.w, rows: [
            { ll: 'QNH', ld: String(Math.round(ef.hpa)), lc: C.c, cd: 'FLP RETR', cc: C.w, rl: 'FINAL', rd: live.rwy ? 'ILS' + live.rwy : '------', rc: C.g },
            { ll: 'TEMP', ld: `${Math.round(t?.oat ?? 15)}\u00b0`, lc: C.c, rl: 'BARO', rd: ef.radioMins ? box(4) : String(ef.mins), rc: ef.radioMins ? C.c : C.c },
            { ll: 'MAG WIND', ld: `${p3(Math.round(t?.windDir ?? 0) % 360)}\u00b0/${Math.round(t?.windKt ?? 0)}`, lc: C.c, rl: 'RADIO', rd: ef.radioMins ? String(ef.mins) : box(3), rc: C.c },
            { ll: 'TRANS FL', ld: 'FL050', lc: C.c, rl: 'VAPP', rd: String(Math.round((t?.vApproach ?? 70) * KT)), rc: C.g },
            { ll: 'VLS', ld: String(Math.round((t?.vApproach ?? 70) * KT * 0.94)), lc: C.g, rl: 'LDG CONF', rd: 'CONF3*\nFULL', rc: C.c }, { ld: '<PREV PHASE', lc: C.w, rd: 'NEXT PHASE>', rc: C.w }],
            lsk: { R2: () => this.minsEntry(x, false), R3: () => this.minsEntry(x, true), L6: () => { this.sub = 1; }, R6: () => { this.sub = 0; } } };
        }
        return { title: names[p], tc: act ? C.g : C.w, rows: [
          { ll: 'ACT MODE', ld: this.spd ? 'SELECTED' : 'MANAGED', lc: C.g, cd: 'CI', cc: C.w, rd: this.ci >= 0 ? String(this.ci) : '---', rc: C.c },
          { ll: 'MANAGED', ld: `${Math.round((t?.ap.spd ?? 0) * KT)}/.${p === 1 ? '78' : '76'}`, lc: C.m },
          { ll: 'SELECTED', ld: sel, lc: C.c, rl: 'CRZ', rd: crz ? fl(crz) : '-----', rc: C.c }, {}, {}, { ld: '<PREV PHASE', lc: C.w, rd: 'NEXT PHASE>', rc: C.w }],
          lsk: { L3: () => this.setSpd(x), L2: () => { this.spd = 0; x.bus?.ap.managed(); }, R3: () => this.setCrz(x), L6: () => { this.sub = (p + 2) % 3; }, R6: () => { this.sub = (p + 1) % 3; } } };
      }
      case 'RAD': {
        const vors = F.filter((f) => f.kind === 'vor' && f.mhz), n1 = this.nav[0] || vors[0]?.mhz || 0, n2 = this.nav[1] || vors[1]?.mhz || 0, id = (m: number) => vors.find((v) => Math.abs((v.mhz ?? 0) - m) < 0.006)?.id ?? '';
        return { title: B ? 'NAV RADIO' : 'RADIO NAV', rows: [
          { ll: 'VOR1/FREQ', ld: n1 ? `${id(n1)}/${n1.toFixed(2)}` : box(6), lc: C.c, rl: 'FREQ/VOR2', rd: n2 ? `${n2.toFixed(2)}/${id(n2)}` : box(6), rc: C.c },
          { ll: 'CRS', ld: this.crs ? p3(this.crs) : '---', lc: C.c }, { ll: 'ILS /FREQ', ld: live.ils && live.rwy ? `ILS${live.rwy}` : '------', lc: C.m },
          { ll: 'CRS', ld: live.rwy ? p3(Math.round(+live.rwy.replace(/\D/g, '') * 10) || 360) : '---', lc: C.m }, { ll: 'ADF1/FREQ', ld: '------', lc: C.c, rl: 'FREQ/ADF2', rd: '------', rc: C.c }, {}],
          lsk: { L1: () => this.navEntry(0), R1: () => this.navEntry(1), L2: () => { const s = this.take(); if (/^\d{1,3}$/.test(s) && +s <= 360) this.crs = +s; else { this.scratch = s; this.bad(); } } } };
      }
      case 'DATA':
        return { title: 'DATA INDEX', pg: '1/1', rows: [{ ll: 'POSITION', ld: '<MONITOR', lc: C.w }, { ld: '<IRS MONITOR', lc: C.w }, { ld: '<GPS MONITOR', lc: C.w }, { ld: '<A/C STATUS', lc: C.w, rd: 'WAYPOINTS>', rc: C.w }, { rd: 'RUNWAYS>', rc: C.w }, {}],
          lsk: { L1: () => { this.page = 'GPS'; }, L2: () => { this.page = 'GPS'; }, L3: () => { this.page = 'GPS'; }, L4: () => { this.page = 'STATUS'; }, R4: () => { this.page = 'WPTS'; this.sub = 0; }, R5: () => { this.page = 'RWYS'; } } };
      case 'GPS':
        return { title: 'GPS MONITOR', rows: [{ ll: 'GPS1 POSITION', ld: posTxt(), lc: C.g }, { ll: 'TTRK', ld: `${p3(Math.round(((t?.heading ?? 0) * DEG + 360) % 360))}`, lc: C.g, cd: 'UTC', cc: C.w, rd: utc(), rc: C.g }, { ll: 'GS', ld: `${Math.round((t?.speed ?? 0) * KT)}`, lc: C.g, rl: 'MERIT', rd: '30M', rc: C.g }, { ll: 'GPS ALT', ld: String(Math.round((t?.altitude ?? 0) * FT)), lc: C.g, rl: 'MODE/SAT', rd: 'NAV/9', rc: C.g }, {}, { ld: '<RETURN', lc: C.w }],
          lsk: { L6: () => { this.page = 'DATA'; } } };
      case 'STATUS':
        return { title: 'A/C STATUS', rows: [{ ll: 'ENG', ld: this.sty === 'atr' ? 'PW127' : this.sty === 'boeing' ? 'CFM' : 'CFM/IAE', lc: C.g }, { ll: 'ACTIVE DATA BASE', ld: 'AB28012034', lc: C.c, rd: '26DEC-23JAN', rc: C.c }, { ll: 'SECOND DATA BASE', ld: 'AB28012035', lc: C.c }, {}, { ll: 'CHG CODE', ld: '[  ]', lc: C.c, rl: 'IDLE/PERF', rd: '+0.0/+0.0', rc: C.g }, { ld: '<RETURN', lc: C.w }],
          lsk: { L6: () => { this.page = 'DATA'; } } };
      case 'WPTS': {
        const rows: Row[] = F.slice(this.sub * 5, this.sub * 5 + 5).map((f) => ({ ll: f.name.slice(0, 22), ld: `${f.id}  ${(f.lat).toFixed(2)}/${(f.lon).toFixed(2)}`, lc: C.g }));
        while (rows.length < 5) rows.push({});
        rows.push({ ld: '<RETURN', lc: C.w });
        return { title: 'WAYPOINTS', pg: `${this.sub + 1}/${Math.max(1, Math.ceil(F.length / 5))}`, rows, lsk: { L6: () => { this.page = 'DATA'; } } };
      }
      case 'RWYS': case 'ARR': {
        const a = AIRPORTS.find((q) => q.icao === dest) ?? AIRPORTS.find((q) => q.icao === dep);
        const rows: Row[] = (a?.runways ?? []).slice(0, 4).map((r) => ({ ll: `${a?.icao ?? ''} RWY`, ld: `${r.n}  ${Math.round(r.len)}M`, lc: C.g }));
        while (rows.length < 5) rows.push({});
        rows.push({ ld: B ? '<INDEX' : '<RETURN', lc: C.w });
        return { title: B ? `${dest} ARRIVALS` : 'RUNWAYS', rows, lsk: { L6: () => { this.page = B ? 'INIT' : 'DATA'; } } };
      }
      case 'FUEL': {
        const ff = Math.max(1, t?.fuelFlow ?? 1), h = t && t.speed > 20 ? (live.left * 1000) / t.speed / 3600 : 0, efob = Math.max(0, (t?.fuel ?? 0) - ff * h);
        return { title: 'FUEL PRED', rows: [{ ll: 'AT', ld: dest, lc: C.g, cd: 'UTC', cc: C.w, rl: 'EFOB', rd: (efob / 1000).toFixed(1), rc: C.g }, { ll: 'ALTN', ld: 'NONE', lc: C.g }, {}, { ll: 'GW', ld: ((t?.mass ?? 0) / 1000).toFixed(1), lc: C.g, rl: 'FOB', rd: ((t?.fuel ?? 0) / 1000).toFixed(1), rc: C.g }, { ll: 'FF', ld: String(Math.round(ff)), lc: C.g, rl: 'MIN DEST FOB', rd: ((t?.fuelMax ?? 0) * 0.05 / 1000).toFixed(1), rc: C.c }, { ll: 'EXTRA/TIME', ld: `${((efob - (t?.fuelMax ?? 0) * 0.05) / 1000).toFixed(1)}/${hm(h)}`, lc: C.g }],
          lsk: {} };
      }
      case 'ATC':
        return { title: 'ATC MENU', rows: [{ ll: 'ACTIVE ATC', ld: live.station || '----', lc: C.g, rl: 'FREQ', rd: live.freq ? live.freq.toFixed(3) : '---.---', rc: C.g }, { ll: 'LAST MESSAGE', ld: (live.call || '').slice(0, 22), lc: C.w }, {}, {}, {}, { ld: '<RETURN', lc: C.w }], lsk: { L6: () => { this.page = 'MENU'; } } };
      case 'FIX': {
        const id = this.fix, f = F.find((q) => q.id === id) ?? AIRPORTS.find((q) => q.icao === id), me = { lat: live.lat, lon: live.lon };
        return { title: 'FIX INFO', pg: '1/1', rows: [{ ll: 'FIX', ld: id || box(5), lc: C.w, rl: 'RAD/DIS FR', rd: f ? `${p3(Math.round(((bearing(f, me) * DEG) % 360 + 360) % 360))}/${distNm(f, me).toFixed(1)}` : '', rc: C.g }, {}, {}, {}, {}, { ld: '<ERASE FIX', lc: C.w }],
          lsk: { L1: () => { const s = this.take(); if (F.some((q) => q.id === s) || AIRPORTS.some((q) => q.icao === s)) this.fix = s; else { this.scratch = s; this.say('NOT IN DATA BASE'); } }, L6: () => { this.fix = ''; } } };
      }
      case 'N1': {
        const oat = t?.oat ?? 15, n1 = (v: number) => (v - Math.max(0, oat - 30) * 0.3).toFixed(1);
        return { title: 'N1 LIMIT', pg: '1/1', rows: [{ ll: 'SEL/OAT', ld: `--/${Math.round(oat)}\u00b0C`, lc: C.w, rl: '26K N1', rd: `${n1(95.2)}/${n1(95.2)}`, rc: C.g }, { ld: '<TO', lc: C.w, rd: `${n1(93.4)}`, rc: C.g }, { ld: '<CLB', lc: C.w, rd: `${n1(92.1)}`, rc: C.g }, { ld: '<CRZ', lc: C.w, rd: `${n1(88.6)}`, rc: C.g }, { ld: '<CON', lc: C.w, rd: `${n1(94.0)}`, rc: C.g }, { ld: '<INDEX', lc: C.w, rd: 'TAKEOFF>', rc: C.w }],
          lsk: { L6: () => { this.page = 'INIT'; }, R6: () => { this.page = 'PERF'; } } };
      }
      case 'HOLD': {
        const nx = F[leg];
        return { title: 'ACT RTE 1 HOLD', pg: '1/1', rows: [{ ll: 'FIX', ld: nx?.id ?? box(5), lc: C.m, rl: 'SPD/TGT ALT', rd: `${Math.round((t?.ap.spd ?? 0) * KT)}/${Math.round(((t?.ap.alt ?? 0) * FT) / 100) * 100}`, rc: C.w }, { ll: 'QUAD/RADIAL', ld: '--/---\u00b0', lc: C.w }, { ll: 'INBD CRS/DIR', ld: `${p3(hdg(live.course))}\u00b0/R TURN`, lc: C.w }, { ll: 'LEG TIME', ld: '1.0 MIN', lc: C.w }, { ll: 'LEG DIST', ld: '-.- NM', lc: C.w }, { ld: '<NEXT HOLD', lc: C.w }],
          lsk: {} };
      }
    }
  }
  private vEntry(i: number) {
    const s = this.take();
    if (/^\d{2,3}$/.test(s)) this.v[i] = +s; else if (s === 'CLR') this.v[i] = 0; else { this.scratch = s; this.bad(); }
  }
  private navEntry(i: number) {
    const s = this.take(), n = +s;
    if (s === 'CLR') { this.nav[i] = 0; return; }
    if (!/^\d{3}(\.\d{1,2})?$/.test(s) || n < 108 || n > 117.95) { this.scratch = s; this.bad(); return; }
    this.nav[i] = n;
  }
  private minsEntry(x: FmsCtx, radio: boolean) {
    const s = this.take(), n = +s;
    if (!/^\d{1,4}$/.test(s) || n > (radio ? 1000 : 5000)) { this.scratch = s; this.bad(); return; }
    x.efis.mins = n; x.efis.radioMins = radio;
  }

  // ------------------------------------------------------------ display
  draw(c: C2, W: number, H: number, x: FmsCtx) {
    c.fillStyle = '#000'; c.fillRect(0, 0, W, H);
    const o = this.out(x), C = this.col, cw = W / 24.6, rh = H / 14, X = (i: number) => W * 0.02 + i * cw;
    const big = rh * 0.86, small = rh * 0.62;
    const put = (s: string | undefined, col: string | undefined, line: number, al: 'l' | 'r' | 'c', px: number) => {
      if (!s) return;
      c.font = `700 ${px}px ${MONO}`; c.textBaseline = 'middle'; c.fillStyle = col ?? C.w;
      c.textAlign = al === 'l' ? 'left' : al === 'r' ? 'right' : 'center';
      c.fillText(s, al === 'l' ? X(0) : al === 'r' ? W - W * 0.02 : W / 2, rh * (line + 0.55));
    };
    put(o.title, o.tc ?? C.w, 0, 'c', big);
    if (o.pg) put(o.pg, C.w, 0, 'r', small);
    o.rows.forEach((r, i) => {
      const l = 1 + i * 2;
      put(r.ll, C.w, l, 'l', small); put(r.rl, C.w, l, 'r', small);
      put(r.ld, r.lc, l + 1, 'l', big); put(r.rd?.split('\n')[0], r.rc, l + 1, 'r', big); put(r.cd, r.cc, l + 1, 'c', small);
    });
    // Scratch pad, or a message
    const s = this.msg || this.scratch;
    put(s, this.msg ? (this.sty === 'boeing' ? C.w : C.a) : C.w, 13, 'l', big);
    if (this.sty === 'boeing' && this.mod) { put('MOD', C.w, 0, 'l', small); c.fillStyle = '#ffffff'; }
    void X;
  }
}
function posTxt() { return `${latTxt()} ${lonTxt()}`; }
function latTxt() { const a = Math.abs(live.lat); return `${Math.floor(a)}\u00b0${((a % 1) * 60).toFixed(1)}${live.lat >= 0 ? 'N' : 'S'}`; }
function lonTxt() { const a = Math.abs(live.lon); return `${String(Math.floor(a)).padStart(3, '0')}\u00b0${((a % 1) * 60).toFixed(1)}${live.lon >= 0 ? 'E' : 'W'}`; }
function utc() { const h = live.clock % 24; return `${String(Math.floor(h)).padStart(2, '0')}${String(Math.floor((h % 1) * 60)).padStart(2, '0')}`; }
function hm(h: number) { return `${String(Math.floor(h)).padStart(2, '0')}${String(Math.floor((h % 1) * 60)).padStart(2, '0')}`; }
const hdg = (a: number) => Math.round((((a * DEG) % 360) + 360) % 360) || 360;
/** Time over a fix of the route at the present ground speed. */
function eta(i: number, t: Telemetry | null): string {
  const R = live.route;
  if (!R || !t || t.speed < 20) return '----';
  const leg = Math.min(Math.max(1, live.leg), R.fixes.length - 1);
  if (i < leg) return '----';
  const km = live.nextKm + (R.at[i] - R.at[leg]);
  return hm((live.clock + (km * 1000) / t.speed / 3600) % 24);
}
