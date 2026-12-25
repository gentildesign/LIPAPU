import { useEffect, useRef, useState } from 'react';
import { dec, figure, T } from '@/core/i18n';
import { audio } from '@/audio/AudioManager';
import { useStore } from '@/core/store';
import { game } from '@/game/Game';
import { ui, type MenuTab } from '@/game/state';
import { fleetFor, GROUP_LABEL, missionById, MISSIONS, type MissionDef, type MissionGroup } from '@/missions/catalog';
import { AIRPORTS, airportBy } from '@/nav/airports';
import { gcKm } from '@/nav/geo';
import { ACHIEVEMENTS, isUnlocked, levelOf, resetSave, save, xpFor } from '@/save/SaveManager';
import { settings } from '@/settings/SettingsManager';
import { CLASS_LABEL, CLASS_ORDER, isFighter, liveriesFor, liveryOf, NAME_MAX, playTime, stockName, tripTime, VEHICLES, vehicleById, type VehicleDef } from '@/vehicles/catalog';
import { clock, configure, Cta, Glyph, Go, isFiction, launchText, picture, Stars, Step, Tiles, TIME_LABEL, useAutoFocus, useBack, WEATHER_LABEL } from './bits';
import { duration } from './hud/cluster';
import { Icon } from './icons';
import { Airports, picking, Planner } from './Planner';
import { SettingsPanel } from './Settings';

const TABS: { id: MenuTab; label: string }[] = [
  { id: 'home', label: T('Home') }, { id: 'plan', label: T('Free flight') }, { id: 'airports', label: T('Airports') }, { id: 'hangar', label: T('Hangar') },
  { id: 'missions', label: T('Missions') }, { id: 'profile', label: T('Profile') }, { id: 'settings', label: T('Settings') },
];
const go = (tab: MenuTab) => {
  audio.play('click');
  if (tab === 'plan') configure({ missionId: null });
  ui.set({ tab });
};
const goBack = () => { if (ui.get().tab !== 'home' && !picking.get().end) { audio.play('back'); ui.set({ tab: 'home' }); } };
const turn = (d: number) => { const i = TABS.findIndex((t) => t.id === ui.get().tab); go(TABS[(i + d + TABS.length) % TABS.length].id); };

export function Launcher() {
  const tab = useStore(ui, (s) => s.tab), ready = useStore(ui, (s) => s.ready), nav = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const f = (e: Event) => turn((e as CustomEvent<number>).detail);
    window.addEventListener('ui-tab', f);
    return () => window.removeEventListener('ui-tab', f);
  }, []);
  useEffect(() => { nav.current?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'center' }); }, [tab]);
  useBack(goBack);
  useAutoFocus(tab);
  return (
    <div className={'launcher at-' + tab}>
      <nav className="top" aria-label={T('Main')}>
        <Mark />
        <div className="tabs-bar" ref={nav}>
          <Glyph k="KeyQ" pad="b4" />
          {TABS.map((t) => <button key={t.id} type="button" aria-current={t.id === tab ? 'page' : undefined} onClick={() => go(t.id)}>{t.label}</button>)}
          <Glyph k="KeyE" pad="b5" />
        </div>
        <Rank />
      </nav>
      {tab === 'home' && <Home />}
      {tab === 'plan' && <Planner />}
      {tab === 'airports' && <Airports fly={() => ui.set({ tab: 'plan' })} />}
      {tab === 'hangar' && <Hangar />}
      {tab === 'missions' && <Missions />}
      {tab === 'profile' && <Profile />}
      {tab === 'settings' && <SettingsPanel start="gameplay" />}
      <footer className="hints">
        <Glyph k="Enter" pad="b0">{T('Select')}</Glyph>
        {tab !== 'home' && <Glyph k="Escape" pad="b1">{T('Back')}</Glyph>}
        {tab === 'hangar' && <span className="glyph drag">{T('Drag to rotate, wheel to zoom')}</span>}
        {tab === 'plan' && <span className="glyph drag">{T('Drag the map, wheel to zoom, click an airport')}</span>}
        <small>{tab === 'plan' ? T('Natural Earth, NASA Blue Marble, OurAirports. Not for real navigation.') : T('Map data © OpenStreetMap contributors. Radio voices: elevenlabs.io. Aircraft, airlines and liveries are fictional.')}</small>
      </footer>
      {!ready && tab !== 'plan' && <div className="pill" role="status">{T('Kinshasa is waking up…')}</div>}
    </div>
  );
}

/** Woven lozenge, after the geometry of Kuba raffia cloth. */
function Mark() {
  return <div className="mark"><svg viewBox="0 0 40 40" aria-hidden="true"><path d="M20 4l16 16-16 16L4 20zM20 12l8 8-8 8-8-8z" fill="none" stroke="currentColor" strokeWidth="3.600" /><path d="M20 17.500l2.500 2.500-2.500 2.500-2.500-2.500z" fill="currentColor" /></svg><span className="sr">Ultimate Simulator</span></div>;
}
function Rank() {
  const xp = useStore(save, (s) => s.xp), l = levelOf(xp), a = xpFor(l), b = xpFor(l + 1);
  return <button type="button" className="rank" onClick={() => go('profile')} aria-label={T('Level {0}, {1} experience points', l, xp)}><b>{l}</b><i><s style={{ width: `${((xp - a) / (b - a)) * 100}%` }} /></i></button>;
}

function Home() {
  const last = useStore(save, (s) => s.last), best = useStore(save, (s) => s.best), stars = Object.values(best).filter((q) => q.stars).length, next = MISSIONS.find((m) => !best[m.id]?.stars) ?? MISSIONS[0], cfg = useStore(ui, (s) => s.config);
  const [a, b] = last ? launchText(last) : ['', ''], startMission = () => { configure({ missionId: next.id }); void game.launch(ui.get().config); };
  const items: { label: string; title: string; text: string; img: string; run: () => void }[] = [
    { label: stars ? T('Next mission') : T('First mission'), title: next.title, text: next.brief, img: picture(airportBy(next.to)!.world), run: startMission },
    ...(last ? [{ label: T('Continue'), title: a, text: b, img: picture(isFiction(last.world) ? last.world : airportBy(last.to ?? last.from)?.world ?? 'kinshasa'), run: () => game.resumeLast() }] : []),
    { label: T('Free flight'), title: T('Free flight'), text: T('Choose where you leave from and where you land, the aircraft, the hour and the weather. The route draws itself on the map.'), img: picture('paris'), run: () => go('plan') },
    { label: T('Destinations'), title: T('Destinations'), text: T('{0} airports in {1} countries, from Matadi to Paris.', AIRPORTS.length, new Set(AIRPORTS.map((q) => q.country)).size), img: picture('nairobi'), run: () => { go('plan'); picking.set({ end: 'to' }); } },
    { label: T('Airports'), title: T('Airports'), text: T("N'Djili and Ndolo in Kinshasa, Maya-Maya across the river, and every other runway of the network."), img: picture('kinshasa'), run: () => go('airports') },
    { label: T('Hangar'), title: vehicleById(cfg.vehicleId).name, text: T('{0} aircraft to look at from every side, with their liveries.', VEHICLES.length), img: picture(cfg.vehicleId), run: () => go('hangar') },
    { label: T('Missions'), title: T('Missions'), text: T('{0} of {1} completed.', stars, MISSIONS.length), img: picture('kigali'), run: () => go('missions') },
    { label: T('Settings'), title: T('Settings'), text: T('Pilot profile, controls, sound and graphics.'), img: '', run: () => go('settings') },
  ];
  const [at, setAt] = useState(0), sel = items[at] ?? items[0];
  return (
    <main className="stage home">
      <section className="col">
        <h1>Ultimate Simulator<small>World in Motion</small></h1>
        <div className="big-menu">
          {items.map((q, i) => <button key={q.label} type="button" data-focus={i === 0 || undefined} aria-pressed={i === at} onPointerEnter={() => { if (i !== at) audio.play('hover'); setAt(i); }} onFocus={() => setAt(i)} onClick={() => { audio.play('confirm'); q.run(); }}>{q.label}</button>)}
        </div>
      </section>
      <aside className="card" aria-live="polite">
        {sel.img && <img src={sel.img} alt="" />}
        <h2>{sel.title}</h2>
        <p>{sel.text}</p>
      </aside>
    </main>
  );
}

function StatBar({ label, value }: { label: string; value: number }) {
  return <><span>{label}</span><span className="pips" role="img" aria-label={T('{0} of 10', value)}>{Array.from({ length: 10 }, (_, i) => <i key={i} className={i < value ? 'on' : ''} />)}</span></>;
}
/** Three stripes that stand for a paint scheme. */
const Swatch = ({ d, id }: { d: VehicleDef; id: string }) => { const l = liveryOf(d, id); return <span className="swatch" aria-hidden="true"><i style={{ background: l.body }} /><i style={{ background: l.accent }} /><i style={{ background: l.second }} />{l.third && <i style={{ background: l.third }} />}</span>; };

/** The name of an aircraft, which the player can change; an empty name brings the first one back. */
function Rename({ d }: { d: VehicleDef }) {
  const own = useStore(settings, (s) => s.aircraftNames[d.id]), [edit, setEdit] = useState<string | null>(null);
  const keep = (v: string) => { const { [d.id]: _drop, ...rest } = settings.get().aircraftNames, n = v.trim(); audio.play('click'); settings.set({ aircraftNames: n && n !== stockName(d.id) ? { ...rest, [d.id]: n } : rest }); setEdit(null); };
  return (
    <>
      <h2>{own || stockName(d.id)}</h2>
      {edit === null
        ? <button type="button" className="opt" onClick={() => { audio.play('click'); setEdit(own ?? stockName(d.id)); }}><span className="k">{T('Name of the aircraft')}</span><span className="v">{T('Change')}</span></button>
        : <form className="rename" onSubmit={(e) => { e.preventDefault(); keep(edit); }}>
            <input type="text" autoFocus maxLength={NAME_MAX} spellCheck={false} value={edit} aria-label={T('Name of the aircraft')} onFocus={(e) => e.target.select()} onChange={(e) => setEdit(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setEdit(null); } }} />
            <button type="submit">{T('Save')}</button>
            {own ? <button type="button" onClick={() => keep('')}>{T('First name')}</button> : <button type="button" onClick={() => { audio.play('back'); setEdit(null); }}>{T('Cancel')}</button>}
          </form>}
    </>
  );
}

function Hangar() {
  useStore(settings, (s) => s.aircraftNames);
  const c = useStore(ui, (s) => s.config), level = levelOf(useStore(save, (s) => s.xp)), v = vehicleById(c.vehicleId), ok = v.level <= level, L = liveriesFor(v), liv = liveryOf(v, c.livery), [part, setPart] = useState<'craft' | 'paint'>('craft');
  // The background shows the aircraft being looked at, even when it is still locked
  const view = (id: string) => { const d = vehicleById(id), q = save.get().livery[id]; audio.play('click'); ui.set((s) => ({ config: { ...s.config, vehicleId: id, livery: liveriesFor(d).some((x) => x.id === q) ? q : isFighter(d) ? 'house' : liveriesFor(d).find((x) => x.id === 'nzadi')?.id ?? 'house', missionId: null } })); };
  useEffect(() => () => { const k = ui.get().config; if (!isUnlocked(k.vehicleId)) configure({ vehicleId: 'narrow' }); }, []);
  return (
    <main className="stage">
      <section className="col">
        <h1>{T('Hangar')}</h1>
        <div className="switch" role="tablist">{([['craft', T('Aircraft')], ['paint', T('Liveries')]] as const).map(([id, l]) => <button key={id} type="button" role="tab" aria-selected={part === id} onClick={() => { audio.play('click'); setPart(id); }}>{l}</button>)}</div>
        <div className="scroll list" role="group" aria-label={part === 'craft' ? T('Aircraft') : T('Liveries')} key={part}>
          {part === 'craft' ? CLASS_ORDER.map((k) => (
            <div key={k}>
              <h2 className="part">{CLASS_LABEL[k]}</h2>
              {VEHICLES.filter((q) => q.spec.cls === k).map((q) => {
                const free = q.level <= level;
                return <button key={q.id} type="button" className="item" aria-pressed={q.id === v.id} data-focus={q.id === v.id || undefined} aria-label={`${q.name}, ${q.tagline}${free ? '' : T(', unlocks at level {0}', q.level)}`} onClick={() => view(q.id)}><img src={picture(q.id)} alt="" loading="lazy" /><b>{q.name}<small>{q.tagline}</small></b>{!free && <span className="lock"><Icon name="lock" size={15} />{q.level}</span>}</button>;
              })}
            </div>
          )) : L.map((l) => <button key={l.id} type="button" className="item text" aria-pressed={l.id === c.livery} data-focus={l.id === c.livery || undefined} onClick={() => { audio.play('click'); if (ok) configure({ livery: l.id }); else ui.set((s) => ({ config: { ...s.config, livery: l.id } })); }}><Swatch d={v} id={l.id} /><b>{l.airline}<small>{l.note}</small></b></button>)}
        </div>
      </section>
      <aside className="card">
        <Rename key={v.id} d={v} />
        <p className="sub">{v.tagline}</p>
        <p>{v.description}</p>
        <div className="stats">{v.stats.map((s) => <StatBar key={s.label} label={s.label} value={s.value} />)}</div>
        <dl className="facts">{v.facts.map(([a, b]) => <div key={a}><dt>{a}</dt><dd>{figure(b)}</dd></div>)}</dl>
        {part === 'craft' && L.length > 1 && <button type="button" className="opt" onClick={() => { audio.play('click'); setPart('paint'); }}><span className="k">{T('Livery')}</span><Swatch d={v} id={c.livery} /><span className="v">{liv.airline}</span></button>}
        <Cta label={T('Fly it')} disabled={!ok && T('Reach level {0}', v.level)} onClick={() => { configure({ vehicleId: v.id, livery: c.livery, missionId: null }); go('plan'); }} />
      </aside>
    </main>
  );
}

const GROUPS: MissionGroup[] = ['river', 'domestic', 'africa', 'long', 'craft'];
const km = (m: MissionDef) => gcKm(airportBy(m.from)!, airportBy(m.to)!);

function Missions() {
  const c = useStore(ui, (s) => s.config), best = useStore(save, (s) => s.best), m = missionById(c.missionId) ?? MISSIONS.find((q) => !best[q.id]?.stars) ?? MISSIONS[0];
  useEffect(() => { if (c.missionId !== m.id) configure({ missionId: m.id }); }, [m.id, c.missionId]);
  const fleet = fleetFor(m), b = best[m.id], from = airportBy(m.from)!, to = airportBy(m.to)!, v = vehicleById(fleet.some((q) => q.id === c.vehicleId) ? c.vehicleId : m.vehicle), D = km(m);
  return (
    <main className="stage">
      <section className="col">
        <h1>{T('Missions')}</h1>
        <div className="scroll list" role="group" aria-label={T('Missions')}>
          {GROUPS.map((g) => (
            <div key={g}>
              <h2 className="part">{GROUP_LABEL[g]}</h2>
              {MISSIONS.filter((q) => q.group === g).map((q) => <button key={q.id} type="button" className="item text" aria-pressed={q.id === m.id} data-focus={q.id === m.id || undefined} onClick={() => { audio.play('click'); configure({ missionId: q.id }); }}><b>{q.title}<small>{Math.round(km(q)).toLocaleString()} km, {TIME_LABEL[q.time].toLowerCase()}</small></b><Stars n={best[q.id]?.stars ?? 0} /></button>)}
            </div>
          ))}
        </div>
      </section>
      <aside className="card">
        <img src={picture(to.world)} alt="" />
        <h2>{m.title}</h2>
        <p>{m.brief}</p>
        <ul className="goals">{m.goals.map((g) => <li key={g}>{g}</li>)}</ul>
        <dl className="facts">
          <div><dt>{T('Departure')}</dt><dd>{from.name}, {TIME_LABEL[m.time].toLowerCase()}, {WEATHER_LABEL[m.weather].toLowerCase()}</dd></div>
          <div><dt>{T('Arrival')}</dt><dd>{to.name}{m.arrival ? `, ${WEATHER_LABEL[m.arrival].toLowerCase()}` : ''}</dd></div>
          {m.start !== 'final' && <div><dt>{T('Flight')}</dt><dd className="num">{Math.round(D).toLocaleString()} km, {duration(settings.get().shortFlights ? playTime(v.spec, D) : tripTime(v.spec, D))}</dd></div>}
          {b && <div><dt>{T('Best')}</dt><dd className="num">{T('{0} in {1}', b.score, clock(b.time))}</dd></div>}
        </dl>
        <div className="stats"><span>{T('Difficulty')}</span><span className="pips five" role="img" aria-label={T('{0} of 5', m.difficulty)}>{[1, 2, 3, 4, 5].map((i) => <i key={i} className={i <= m.difficulty ? 'on' : ''} />)}</span></div>
        {fleet.length > 1 && <Step label={T('Aircraft')} value={v.id} options={fleet.map((q) => ({ id: q.id, label: q.name }))} onChange={(id) => configure({ missionId: m.id, vehicleId: id })} />}
        <Cta label={T('Start mission')} onClick={() => void game.launch(ui.get().config)} />
      </aside>
    </main>
  );
}

function Profile() {
  const s = useStore(save, (q) => q), l = levelOf(s.xp), b = xpFor(l + 1), [part, setPart] = useState<'stats' | 'book' | 'board' | 'ach' | 'data'>('stats'), [sure, setSure] = useState(false), st = s.stats, hm = (t: number) => (t < 3600 ? `${Math.round(t / 60)} min` : `${dec(t / 3600, 1)} h`);
  const rows: [string, string][] = [
    [T('Time played'), hm(st.playTime)], [T('Airliner time'), hm(st.flightTime)], [T('Fighter time'), hm(st.jetTime)], [T('Flown'), `${Math.round(st.airKm).toLocaleString()} km`], [T('Longest flight'), st.longest ? `${Math.round(st.longest).toLocaleString()} km` : T('None yet')],
    [T('Flights completed'), `${st.flights}`], [T('Passengers carried'), `${Math.round(st.passengers).toLocaleString()}`], [T('Landings'), `${st.landings}`], [T('Night landings'), `${st.night}`], [T('Softest landing'), st.softest ? T('{0} ft/min', Math.round(st.softest * 196.85)) : T('None yet')], [T('Top speed'), `${Math.round(st.topKt)} kt, Mach ${dec(st.topMach, 2)}`],
    [T('Highest load'), st.maxG ? `${dec(st.maxG, 1)} g` : T('None yet')], [T('Missions completed'), `${st.missions}`], [T('Incidents'), `${st.incidents}`],
  ];
  const next = VEHICLES.filter((v) => v.level > l).sort((p, q) => p.level - q.level)[0], got = ACHIEVEMENTS.filter((q) => s.achievements[q.id]).length, seen = AIRPORTS.filter((a) => s.visited[a.icao]), names = { stats: T('Statistics'), book: T('Logbook'), board: T('Scoreboard'), ach: T('Achievements'), data: T('Player') };
  return (
    <main className="stage three">
      <Tiles label={T('Profile')} value={part} onChange={setPart} options={(Object.keys(names) as (keyof typeof names)[]).map((id) => ({ id, label: names[id] }))} />
      <section className="col">
        <h1>{names[part]}</h1>
        <div className="scroll">
          {part === 'stats' && rows.map(([k, v]) => <div className="opt still" key={k}><span className="k">{k}</span><span className="v num">{v}</span></div>)}
          {part === 'book' && (seen.length ? seen.map((a) => <div className="opt still" key={a.icao}><span className="k">{a.city}<small>{a.name}, {a.icao}</small></span><span className="v num">{T('{0} landings', s.visited[a.icao])}</span></div>) : <p className="empty">{T('Every airport where you land is written here.')}</p>)}
          {part === 'board' && (s.board.length ? s.board.slice(0, 30).map((r) => <div className="opt still" key={r.date + r.mission}><span className="k">{missionById(r.mission)?.title ?? r.mission}<small>{vehicleById(r.vehicle).name}, {clock(r.time)}</small></span><Stars n={r.stars} /><span className="v num">{r.score}</span></div>) : <p className="empty">{T('Complete a mission to put your first score here.')}</p>)}
          {part === 'ach' && ACHIEVEMENTS.map((q) => <div className={'opt still' + (s.achievements[q.id] ? ' got' : ' off')} key={q.id}><span className="k">{q.title}<small>{q.text}</small></span><Icon name={s.achievements[q.id] ? 'assist' : 'lock'} size={18} /></div>)}
          {part === 'data' && (
            <>
              <label className="opt"><span className="k">{T('Name')}</span><input type="text" maxLength={24} value={s.name} onChange={(e) => save.set({ name: e.target.value })} /></label>
              {sure ? <><Go label={T('Erase progress')} tag={T('Erase')} onClick={() => { resetSave(); setSure(false); }} /><Go label={T('Keep it')} tag={T('Cancel')} sound="back" onClick={() => setSure(false)} /><p className="empty">{T('This erases your level, scores and achievements on this device.')}</p></> : <Go label={T('Reset progress')} tag={T('Reset')} onClick={() => setSure(true)} />}
            </>
          )}
        </div>
      </section>
      <aside className="card">
        <h2>{s.name}</h2>
        <p className="sub">{T('Level {0}', l)}</p>
        <div className="meter"><i style={{ width: `${((s.xp - xpFor(l)) / (b - xpFor(l))) * 100}%` }} /></div>
        <p>{T('{0} points to level {1}.', b - s.xp, l + 1)}</p>
        <dl className="facts"><div><dt>{T('Achievements')}</dt><dd className="num">{got} / {ACHIEVEMENTS.length}</dd></div><div><dt>{T('Airports visited')}</dt><dd className="num">{seen.length} / {AIRPORTS.length}</dd></div></dl>
        {next && <><hr /><img src={picture(next.id)} alt="" /><p>{T('{0} unlocks at level {1}.', next.name, next.level)}</p></>}
      </aside>
    </main>
  );
}
