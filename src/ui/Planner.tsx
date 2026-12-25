import { useEffect, useMemo, useRef, useState } from 'react';
import { audio } from '@/audio/AudioManager';
import { figure, lang, T } from '@/core/i18n';
import { clamp } from '@/core/math';
import { createStore, useStore } from '@/core/store';
import { FICTION, TIMES, WEATHERS } from '@/core/types';
import { game } from '@/game/Game';
import { ui } from '@/game/state';
import { AIRPORTS, airportBy, flightProblem, runwayProblem, type AirportInfo } from '@/nav/airports';
import { formatLatLon, gcKm } from '@/nav/geo';
import { cruiseAltitude, FT } from '@/nav/plan';
import { buildRoute, loadNav, navData, type Route } from '@/nav/route';
import { isUnlocked, save } from '@/save/SaveManager';
import { settings } from '@/settings/SettingsManager';
import { isFighter, liveriesFor, playTime, tripFuel, tripTime, vehicleById, VEHICLES } from '@/vehicles/catalog';
import { FICTION_INFO } from '@/world/recipes';
import { configure, Cta, Go, isFiction, picture, Step, TIME_LABEL, useBack, WEATHER_LABEL } from './bits';
import { drawAirports, drawGround, drawLabels, drawTowns, drawRoute, drawScale, frameRoute, limitView, prepareChart, project, type ChartView } from './hud/chart';
import { duration } from './hud/cluster';
import { cityOnChart } from './hud/map';
import { Icon } from './icons';

export type End = 'from' | 'to';
/** Which end of the flight is being chosen; the home screen opens the list of destinations directly. */
export const picking = createStore<{ end: End | null }>({ end: null });

const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const n0 = (v: number) => Math.round(v).toLocaleString(lang).replace(/\s/g, '\u202f');
export const height = (m: number) => (settings.get().units === 'metric' ? `${n0(Math.round(m / 10) * 10)} m` : `${n0(Math.round((m * FT) / 100) * 100)} ft`);

/** Beacons and coast lines, loaded the first time a map is needed. */
export function useNav() {
  const [ok, set] = useState(!!navData());
  useEffect(() => { prepareChart(); if (!ok) void loadNav().then(() => set(true)).catch(() => undefined); }, [ok]);
  return ok;
}
export function useRoute(a: AirportInfo | null, b: AirportInfo | null, reach?: number): Route | null {
  const ok = useNav();
  return useMemo(() => (ok && a && b && a !== b ? buildRoute(a, b, undefined, reach) : null), [ok, a, b, reach]);
}

/** The planning chart: drag to move, wheel or two fingers to zoom, a click on an airport chooses it. */
export function Chart({ from, to, route, barred, onPick }: { from: AirportInfo | null; to: AirportInfo | null; route: Route | null; barred: (a: AirportInfo) => boolean; onPick: (a: AirportInfo) => void }) {
  const ref = useRef<HTMLCanvasElement>(null), S = useRef({ v: { lat: 14, lon: 18, km: 9000 } as ChartView, goal: null as ChartView | null, hover: null as AirportInfo | null, wake: 0 }), P = useRef({ from, to, route, barred, onPick });
  P.current = { from, to, route, barred, onPick };
  useEffect(() => { S.current.wake = performance.now() + 900; }, [from, to, route, barred]);
  useEffect(() => { const el = ref.current!; S.current.goal = frameRoute(from ?? { lat: 14, lon: 18 }, to, el.clientWidth || 1600, el.clientHeight || 900, el.clientWidth > 1000 ? 0.42 : 0.86); }, [from, to]);
  useEffect(() => {
    let id = 0, last = 0;
    const el = ref.current!, s = S.current, pts = new Map<number, { x: number; y: number }>();
    let moved = 0;
    const size = () => [el.clientWidth, el.clientHeight] as const;
    const at = (x: number, y: number) => { const [w, h] = size(), q = project(s.v, w, h); return AIRPORTS.map((a) => ({ a, d: Math.hypot(q.X(a.lon) - x, q.Y(a.lat) - y) })).filter((o) => o.d < 24).sort((o, p) => o.d - p.d); };
    const f = (now: number) => {
      id = requestAnimationFrame(f);
      const [w, h] = size(), g = s.goal;
      if (!w || !h || now - last < (g || now < s.wake ? 15 : 260)) return;
      const dt = Math.min(0.25, (now - last) / 1000), dpr = Math.min(2, window.devicePixelRatio || 1);
      last = now;
      if (g) {
        // Flies to the new route instead of jumping
        const k = 1 - Math.exp(-dt * 5);
        s.v.lat += (g.lat - s.v.lat) * k; s.v.lon += (g.lon - s.v.lon) * k; s.v.km *= (g.km / s.v.km) ** k;
        if (Math.abs(g.km / s.v.km - 1) < 0.004 && Math.abs(g.lat - s.v.lat) < g.km * 2e-5) s.goal = null;
      }
      if (el.width !== Math.round(w * dpr) || el.height !== Math.round(h * dpr)) { el.width = Math.round(w * dpr); el.height = Math.round(h * dpr); }
      const c = el.getContext('2d')!, p = P.current, q = project(s.v, w, h);
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawGround(c, q, s.v, w, h, 0.62);
      cityOnChart(c, q, s.v);
      drawTowns(c, q, s.v, w, h);
      drawLabels(c, q, s.v, w, h);
      if (p.route) drawRoute(c, q, p.route, { names: s.v.km < 6500 });
      drawAirports(c, q, s.v, w, h, { from: p.from, to: p.to, hover: s.hover, barred: p.barred, others: true });
      drawScale(c, q, w > 1000 ? 470 : 16, h - 14);
    };
    id = requestAnimationFrame(f);
    const wake = () => { s.wake = performance.now() + 700; };
    const zoom = (k: number, x: number, y: number) => {
      // The point under the pointer stays where it is
      const [w, h] = size(), a = project(s.v, w, h).ll(x, y);
      s.goal = null;
      s.v.km *= k;
      limitView(s.v, 12, 9500);
      const b = project(s.v, w, h).ll(x, y);
      s.v.lat += a.lat - b.lat; s.v.lon += a.lon - b.lon;
      limitView(s.v, 12, 9500);
      wake();
    };
    const wheel = (e: WheelEvent) => { e.preventDefault(); zoom(1 + Math.sign(e.deltaY) * 0.17, e.offsetX, e.offsetY); };
    const down = (e: PointerEvent) => { el.setPointerCapture(e.pointerId); pts.set(e.pointerId, { x: e.offsetX, y: e.offsetY }); moved = 0; };
    const move = (e: PointerEvent) => {
      const p = pts.get(e.pointerId);
      if (!p) { const h = at(e.offsetX, e.offsetY)[0]?.a ?? null; if (h !== s.hover) { s.hover = h; el.style.cursor = h ? 'pointer' : 'grab'; if (h) audio.play('hover'); wake(); } return; }
      const o = [...pts.entries()].find(([k]) => k !== e.pointerId)?.[1], [w, h] = size(), q = project(s.v, w, h), dx = (e.offsetX - p.x) / pts.size, dy = (e.offsetY - p.y) / pts.size;
      if (o) zoom(clamp(Math.hypot(p.x - o.x, p.y - o.y) / Math.max(20, Math.hypot(e.offsetX - o.x, e.offsetY - o.y)), 0.8, 1.25), (e.offsetX + o.x) / 2, (e.offsetY + o.y) / 2);
      const m = q.ll(w / 2 - dx, h / 2 - dy);
      s.v.lat = m.lat; s.v.lon = m.lon;
      limitView(s.v, 12, 9500);
      moved += Math.abs(dx) + Math.abs(dy);
      if (moved > 5) s.goal = null;
      p.x = e.offsetX; p.y = e.offsetY;
      wake();
    };
    const up = (e: PointerEvent) => {
      if (!pts.delete(e.pointerId) || moved > 6 || e.type === 'pointercancel') return;
      const L = at(e.offsetX, e.offsetY);
      if (!L.length) return;
      // Airports that lie on top of each other: come closer first
      if (L.length > 1 && L[1].d < 16 && s.v.km > 260) { s.goal = { lat: L[0].a.lat, lon: L[0].a.lon, km: 110 }; audio.play('click'); return; }
      audio.play('click');
      P.current.onPick(L[0].a);
    };
    el.addEventListener('wheel', wheel, { passive: false });
    el.addEventListener('pointerdown', down); el.addEventListener('pointermove', move); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
    return () => { cancelAnimationFrame(id); el.removeEventListener('wheel', wheel); };
  }, []);
  return <canvas ref={ref} className="chart" aria-label={T('Map of the airports. Use the lists to choose with the keyboard.')} />;
}

/** Airports that match a search, by country or by distance from the other end of the flight. */
export function useAirports(q: string, near: AirportInfo | null) {
  return useMemo(() => {
    const w = plain(q).split(' ').filter(Boolean), L = AIRPORTS.filter((a) => { const s = plain(`${a.name} ${a.city} ${a.country} ${a.icao} ${a.iata}`); return w.every((x) => s.includes(x)); });
    return near ? [...L].sort((a, b) => gcKm(near, a) - gcKm(near, b)) : L;
  }, [q, near]);
}

export function Planner() {
  const c = useStore(ui, (s) => s.config), end = useStore(picking, (s) => s.end), from = airportBy(c.from), to = airportBy(c.to), def = vehicleById(c.vehicleId), route = useRoute(from, to, def.spec.range), sp = def.spec, xp = useStore(save, (s) => s.xp), [step, setStep] = useState(0);
  const fleet = useMemo(() => VEHICLES.filter((v) => isUnlocked(v.id)), [xp]);
  useEffect(() => { if (isFiction(ui.get().config.world)) configure({ from: 'FZAA' }); return () => picking.set({ end: null }); }, []);
  const barred = useMemo(() => (a: AirportInfo) => !!runwayProblem(sp, a), [sp]);
  const choose = (a: AirportInfo | null) => {
    const k = picking.get().end ?? 'to';
    if (k === 'from') configure({ from: a!.icao, ...(a!.icao === c.to ? { to: null } : {}) });
    else configure({ to: a && a.icao !== c.from ? a.icao : null });
    picking.set({ end: null });
    setStep((n) => n + 1);
  };
  const close = useMemo(() => (end ? () => { audio.play('back'); picking.set({ end: null }); } : null), [end]);
  useBack(close);
  const bad = flightProblem(sp, from, to), km = route?.km ?? (from && to ? gcKm(from, to) : 0), fuel = tripFuel(sp, km * 1.03), via = route?.fixes.slice(1, -1) ?? [];
  const suit = bad ? [...fleet].filter((v) => !isFighter(v) && !flightProblem(v.spec, from, to)).sort((a, b) => Math.abs(a.spec.range / 2.4 - km) - Math.abs(b.spec.range / 2.4 - km))[0] : null;
  const swap = () => { if (to) { audio.play('click'); configure({ from: to.icao, to: c.from }); } };
  const row = (k: End, a: AirportInfo | null, label: string) => (
    <button type="button" className={'end ' + k} aria-pressed={end === k} data-focus={(k === 'to' && !end) || undefined} onClick={() => { audio.play('click'); picking.set({ end: end === k ? null : k }); }}>
      <i /><span>{label}</span><b>{a ? a.city : T('Local flight')}<small>{a ? `${a.name}, ${a.icao}` : T('Around the departure airport')}</small></b><Icon name="next" size={16} />
    </button>
  );
  return (
    <main className="stage plan">
      <Chart from={from} to={to} route={route} barred={barred} onPick={choose} />
      <section className="col">
        <h1>{end === 'from' ? T('Departure') : end === 'to' ? T('Destination') : T('Free flight')}</h1>
        {end ? <AirportList end={end} from={from} to={to} onPick={choose} />
          : (
            <div className="scroll" key={step}>
              <div className="ends">{row('from', from, T('From'))}{row('to', to, T('To'))}<button type="button" className="swap" disabled={!to} aria-label={T('Swap departure and destination')} title={T('Swap departure and destination')} onClick={swap}><Icon name="swap" size={18} /></button></div>
              <hr />
              <Step label={T('Aircraft')} value={c.vehicleId} options={fleet.map((v) => ({ id: v.id, label: v.name }))} onChange={(vehicleId) => configure({ vehicleId })} />
              <Step label={T('Livery')} value={c.livery} options={liveriesFor(def).map((l) => ({ id: l.id, label: l.airline }))} onChange={(livery) => configure({ livery })} />
              <hr />
              <Step label={T('Departure time')} value={c.time} options={TIMES.map((t) => ({ id: t, label: TIME_LABEL[t] }))} onChange={(time) => configure({ time })} />
              <Step label={T('Weather')} value={c.weather} options={WEATHERS.map((q) => ({ id: q, label: WEATHER_LABEL[q] }))} onChange={(weather) => configure({ weather })} />
              <Step label={T('Start')} value={c.start === 'final' ? 'runway' : c.start} options={[...(from?.stands ? [{ id: 'stand' as const, label: T('At the terminal') }] : []), { id: 'runway' as const, label: T('On the runway') }, { id: 'air' as const, label: T('In flight') }]} onChange={(start) => configure({ start })} />
            </div>
          )}
      </section>
      <aside className="card">
        <img src={picture(def.id)} alt="" />
        <h2>{to && from ? `${from.city === to.city ? from.name : from.city} – ${from.city === to.city ? to.name : to.city}` : T('Around {0}', from?.name ?? '')}</h2>
        <p className="sub">{def.name}, {def.tagline}</p>
        {to && (
          <dl className="facts">
            <div><dt>{T('Distance')}</dt><dd className="num">{n0(km)} km, {n0(km / 1.852)} nm</dd></div>
            <div><dt>{T('Estimated time')}</dt><dd className="num">{duration(settings.get().shortFlights ? playTime(sp, km) : tripTime(sp, km))}</dd></div>
            <div><dt>{T('Cruise altitude')}</dt><dd className="num">{height(cruiseAltitude(sp, from!, to))}</dd></div>
            <div><dt>{T('Fuel')}</dt><dd className="num">{figure((Math.min(fuel.total, sp.tank) / 1000).toFixed(1))} t</dd></div>
            <div><dt>{T('Way points')}</dt><dd title={via.map((f) => f.name).join(', ')}>{via.length ? via.slice(0, 6).map((f) => f.id).join('  ') + (via.length > 6 ? '…' : '') : T('Direct')}</dd></div>
          </dl>
        )}
        {bad ? <><p className="won">{bad}</p>{suit && <Go label={T('Take the {0}', suit.name)} tag={T('Change')} onClick={() => configure({ vehicleId: suit.id })} />}</> : !to && <p>{T('Take off, look around and come back when you like. Choose a destination to fly a route.')}</p>}
        <Cta label={T('Start flight')} disabled={!!bad && T('Unsuitable aircraft')} onClick={() => void game.launch(c)} />
      </aside>
    </main>
  );
}

function AirportList({ end, from, to, onPick }: { end: End; from: AirportInfo | null; to: AirportInfo | null; onPick: (a: AirportInfo | null) => void }) {
  const [q, set] = useState(''), other = end === 'from' ? to : from, L = useAirports(q, other), sp = vehicleById(useStore(ui, (s) => s.config.vehicleId)).spec, cur = end === 'from' ? from : to;
  return (
    <>
      <Search value={q} onChange={set} onEnter={() => L[0] && onPick(L[0])} />
      <div className="scroll list" role="group" aria-label={T('Airports')}>
        {end === 'to' && !q && <button type="button" className="item text" aria-pressed={!to} onClick={() => { audio.play('click'); onPick(null); }}><b>{T('Local flight')}<small>{T('Around the departure airport')}</small></b></button>}
        {L.map((a) => {
          const bad = runwayProblem(sp, a);
          return (
            <button key={a.icao} type="button" className={'item text' + (bad ? ' dim' : '')} aria-pressed={a === cur} disabled={end === 'to' && a === from} onClick={() => { audio.play('click'); onPick(a); }}>
              <b>{a.city === a.name ? a.name : `${a.city}, ${a.name}`}<small>{bad ?? `${a.country}, ${a.icao}`}</small></b>{other && other !== a && <span className="lock num">{n0(gcKm(other, a))} km</span>}
            </button>
          );
        })}
        {!L.length && <p className="empty">{T('No airport matches. Try a city, a country or a code such as FZAA.')}</p>}
      </div>
    </>
  );
}
export function Search({ value, onChange, onEnter }: { value: string; onChange: (v: string) => void; onEnter?: () => void }) {
  return <label className="search"><Icon name="search" size={17} /><input type="text" autoFocus={!matchMedia('(pointer: coarse)').matches} spellCheck={false} placeholder={T('City, country or code')} aria-label={T('Search an airport')} value={value} onChange={(e) => onChange(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') onEnter?.(); }} /></label>;
}

/** Every airport that can be flown to, with its real figures, then the invented regions, named as such. */
export function Airports({ fly }: { fly: () => void }) {
  const look = useStore(ui, (s) => s.look), [q, set] = useState(''), [zone, setZone] = useState<string | null>(null), L = useAirports(q, null), a = airportBy(look) ?? AIRPORTS[0], seen = useStore(save, (s) => s.visited), groups = [...new Set(L.map((x) => x.country))], F = zone && isFiction(zone) ? zone : null, c = useStore(ui, (s) => s.config), sp = vehicleById(c.vehicleId).spec;
  const view = (icao: string) => { audio.play('click'); setZone(null); ui.set({ look: icao }); };
  const bad = runwayProblem(sp, a), fict = FICTION.filter((f) => plain(FICTION_INFO[f].label).includes(plain(q)));
  return (
    <main className="stage">
      {(F || a.world !== 'kinshasa') && <img className="bleed" key={F ?? a.world} src={picture(F ?? a.world)} alt="" />}
      <section className="col">
        <h1>{T('Airports')}</h1>
        <Search value={q} onChange={set} onEnter={() => L[0] && view(L[0].icao)} />
        <div className="scroll list" role="group" aria-label={T('Airports')}>
          {groups.map((g) => <div key={g}><h2 className="part">{g}</h2>{L.filter((x) => x.country === g).map((x) => <button key={x.icao} type="button" className="item text" aria-pressed={!F && x === a} data-focus={(!F && x === a) || undefined} onClick={() => view(x.icao)}><b>{x.city === x.name ? x.name : `${x.city}, ${x.name}`}<small>{x.icao}{seen[x.icao] ? `, ${T('{0} landings', seen[x.icao])}` : ''}</small></b><span className="lock num">{n0(Math.max(...x.runways.map((r) => r.len)))} m</span></button>)}</div>)}
          {fict.length > 0 && <div><h2 className="part">{T('Fictional regions')}</h2>{fict.map((f) => <button key={f} type="button" className="item text" aria-pressed={F === f} onClick={() => { audio.play('click'); setZone(f); }}><b>{FICTION_INFO[f].label}<small>{T('Invented place, free flight only')}</small></b></button>)}</div>}
        </div>
      </section>
      {F ? (
        <aside className="card">
          <h2>{FICTION_INFO[F].label}</h2>
          <p className="sub">{T('Fictional region')}</p>
          <p>{FICTION_INFO[F].text}</p>
          <Cta label={T('Fly here')} onClick={() => { configure({ world: F, missionId: null, start: 'runway' }); void game.launch(ui.get().config); }} />
        </aside>
      ) : (
        <aside className="card">
          <h2>{a.name}</h2>
          <p className="sub">{a.city}, {a.country}</p>
          <dl className="facts">
            <div><dt>{T('Codes')}</dt><dd>{a.icao}{a.iata ? `, ${a.iata}` : ''}</dd></div>
            <div><dt>{T('Elevation')}</dt><dd className="num">{height(a.elev)}</dd></div>
            {a.runways.map((r) => <div key={r.n}><dt>{T('Runway {0}', r.n)}</dt><dd className="num">{n0(r.len)} × {r.width} m{r.surface === 'dirt' ? `, ${T('unpaved')}` : ''}</dd></div>)}
            <div><dt>{T('Position')}</dt><dd className="num">{formatLatLon(a)}</dd></div>
          </dl>
          <Go label={T('Set as destination')} tag={T('Plan')} onClick={() => { configure({ missionId: null, to: a.icao, ...(c.from === a.icao ? { from: a.icao === 'FZAA' ? 'FCBB' : 'FZAA' } : {}) }); fly(); }} />
          <Go label={T('Visit from the air')} tag={T('Fly')} text={bad ?? ''} onClick={() => { const v = bad ? VEHICLES.find((x) => isUnlocked(x.id) && !runwayProblem(x.spec, a))! : null; configure({ missionId: null, from: a.icao, to: null, start: 'air', ...(v ? { vehicleId: v.id } : {}) }); void game.launch(ui.get().config); }} />
          <Cta label={T('Depart from here')} onClick={() => { configure({ missionId: null, from: a.icao }); fly(); }} />
        </aside>
      )}
    </main>
  );
}
