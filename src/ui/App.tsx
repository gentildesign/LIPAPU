import { useCallback, useEffect, useState } from 'react';
import { T } from '@/core/i18n';
import { onTurn, turned } from '@/core/screen';
import { useStore } from '@/core/store';
import type { AircraftClass } from '@/core/types';
import { game } from '@/game/Game';
import { mission, ui } from '@/game/state';
import type { ActionId } from '@/input/bindings';
import { input } from '@/input/InputManager';
import { missionById, MISSIONS } from '@/missions/catalog';
import { airportBy } from '@/nav/airports';
import { save } from '@/save/SaveManager';
import { audio } from '@/audio/AudioManager';
import { vehicleById } from '@/vehicles/catalog';
import { Btn, clock, configure, Cta, Glyph, Go, isFiction, launchText, picture, Prompt, Stars, useAutoFocus, useBack } from './bits';
import { Hud } from './Hud';
import { Icon } from './icons';
import { Launcher } from './Launcher';
import { SettingsPanel, type SettingsTab } from './Settings';

export function App() {
  const s = useStore(ui, (q) => q.screen), lost = useStore(ui, (q) => q.contextLost);
  return (
    <>
      {s === 'menu' && <Launcher />}
      {s === 'boot' && <div className="veil solid loading"><h1>Ultimate Simulator</h1></div>}
      {s === 'loading' && <Loading />}
      {s === 'playing' && <Hud />}
      {s === 'paused' && <Paused />}
      {s === 'results' && <ResultsScreen />}
      {s === 'error' && <ErrorScreen />}
      {lost && <div className="veil solid" data-modal><h1>{T('Graphics interrupted')}</h1><p>{T('The graphics driver restarted. Your progress is saved, and the scene will come back by itself in a moment.')}</p><div className="stack"><Btn kind="go" focus onClick={() => location.reload()}>{T('Reload the page')}</Btn></div></div>}
      <Toasts play={s === 'playing'} />
      <TurnPhone />
    </>
  );
}

const COMMON = [
  T('On final approach, two white and two red lamps beside the runway mean you are on the right slope.'),
  T('The autopilot follows the amber line of the map. The approach mode lands the aircraft by itself.'),
  T('In cruise, let time run faster, or skip straight to the descent.'),
  T('The radio needs one key only: the message always fits the moment of the flight.'),
];
const TIPS: Partial<Record<AircraftClass, string[]>> = {
  light: [T('A light aircraft flies at a third of the speed of an airliner: short hops, low and slow.'), T('With fixed gear and long wings, a gentle hand is enough. Let the aircraft fly itself.')],
  turboprop: [T('Propellers brake as soon as you close the throttle. Start slowing down later than in a jet.'), T('The turboprop is the workhorse of the Congolese provinces: short runways do not worry it.')],
  fighter: [T('The afterburner only works at full throttle, and it is the way through Mach 1.'), T('Bank first, then pull: a jet turns with its elevators, not with its rudder.'), T('Hard turns cost speed. Unload the stick to win it back.')],
};
const JETS = [T('Close the throttle over the threshold, raise the nose a little and let the aircraft settle.'), T('With the throttle closed after landing, the spoilers also open the thrust reversers.'), T('A jet needs distance to slow down: five kilometres for each thousand feet is a good descent.'), T('Flaps let you fly slower. Retract them once you have speed, one step at a time.')];

/** Controls shown while loading, so that the game view can stay free of them. */
const KEYS: ActionId[] = ['throttle', 'afterburner', 'pitch', 'roll', 'yaw', 'gear', 'flapsDown', 'flapsUp', 'spoilers', 'wheelBrake', 'parkingBrake', 'autopilot', 'approach', 'radio', 'camera', 'map'];

function Loading() {
  const p = useStore(ui, (s) => s.progress), l = useStore(ui, (s) => s.progressLabel), c = useStore(ui, (s) => s.config), touch = useStore(input.ui, (s) => s.lastDevice) === 'touch', [a, b] = launchText(c), cls = vehicleById(c.vehicleId).spec.cls, tips = [...(TIPS[cls] ?? JETS), ...COMMON], [i, set] = useState(() => Math.floor(Math.random() * 9));
  useEffect(() => { const t = setInterval(() => set((n) => n + 1), 6000); return () => clearInterval(t); }, []);
  const m = missionById(c.missionId);
  return (
    <div className="veil solid loading" role="status">
      <img className="backdrop" src={picture(isFiction(c.world) ? c.world : airportBy(c.from)?.world ?? 'kinshasa')} alt="" />
      <div className="load-row">
        <div className="load-text">
          <h1>{a}</h1>
          <p className="sub">{b}</p>
          <p className="tip">{m && i % 2 === 0 ? m.brief : tips[i % tips.length]}</p>
        </div>
        {!touch && <div className="load-keys">{KEYS.map((k) => <Prompt key={k} id={k} name />)}</div>}
      </div>
      <div className="weave" role="progressbar" aria-valuenow={Math.round(p * 100)} aria-valuemin={0} aria-valuemax={100} aria-label={T('Loading')}><i style={{ width: `${p * 100}%` }} /></div>
      <small className="muted">{l}</small>
    </div>
  );
}

function Paused() {
  const open = useStore(ui, (s) => s.settingsOpen), c = useStore(ui, (s) => s.config), m = useStore(mission, (s) => s), dev = useStore(input.ui, (s) => s.lastDevice), [start, setStart] = useState<SettingsTab>('graphics'), back = useCallback(() => (ui.get().settingsOpen ? ui.set({ settingsOpen: false }) : game.resume()), []);
  useAutoFocus(open);
  // Escape is handled by the input layer; this covers the gamepad's back button
  useEffect(() => { window.addEventListener('ui-back', back); return () => window.removeEventListener('ui-back', back); }, [back]);
  const [a, b] = launchText(c), show = (t: SettingsTab) => { setStart(t); ui.set({ settingsOpen: true }); }, mi = missionById(c.missionId);
  if (open) return (
    <div className="veil framed" data-modal>
      <SettingsPanel start={start} />
      <footer className="hints"><button type="button" className="glyph" onClick={() => { audio.play('back'); ui.set({ settingsOpen: false }); }}><Glyph k="Escape" pad="b1" />{T('Back to pause')}</button></footer>
    </div>
  );
  const items: [string, () => void][] = [
    [T('Resume'), () => game.resume()],
    [c.missionId ? T('Restart mission') : T('Start again'), () => game.restart()],
    [T('Recover the aircraft'), () => { game.resume(); game.session?.recover(); }],
    [T('Pilot profile'), () => show('gameplay')],
    ...(dev === 'touch' ? [] : [[T('Controls'), () => show(dev === 'gamepad' ? 'gamepad' : 'keyboard')] as [string, () => void]]),
    [T('Settings'), () => show('graphics')],
    [T('Main menu'), () => game.quit()],
  ];
  return (
    <div className="veil framed" data-modal>
      <main className="stage home">
        <section className="col">
          <h1>{T('Paused')}</h1>
          <div className="big-menu">{items.map(([l, f], i) => <button key={l} type="button" data-focus={!i || undefined} onPointerEnter={() => audio.play('hover')} onClick={() => { audio.play(i === items.length - 1 ? 'back' : 'confirm'); f(); }}>{l}</button>)}</div>
        </section>
        <aside className="card">
          <h2>{a}</h2>
          <p className="sub">{b}</p>
          {m.text && <><hr /><p className="now">{m.text}</p>{m.hint && <p>{m.hint}</p>}{dev !== 'touch' && <div className="prompts">{m.keys.map((k) => <Prompt key={k} id={k} name />)}</div>}</>}
          {mi && <><hr /><ul className="goals">{mi.goals.map((g) => <li key={g}>{g}</li>)}</ul></>}
        </aside>
      </main>
    </div>
  );
}

function ResultsScreen() {
  const r = useStore(ui, (s) => s.results);
  useAutoFocus(r);
  const menu = useCallback(() => void game.quit('missions'), []);
  useBack(menu);
  if (!r) return null;
  const best = save.get().best, i = MISSIONS.findIndex((m) => m.id === r.missionId), next = r.success ? [...MISSIONS.slice(i + 1), ...MISSIONS.slice(0, Math.max(i, 0))].find((m) => !best[m.id]?.stars) : undefined;
  return (
    <div className="veil framed" data-modal>
      <main className="stage home">
        <section className="col">
          <h1>{r.success ? r.reason : T('Flight interrupted')}<small>{r.success ? r.title : r.reason}</small></h1>
          <div className="scroll">
            {r.lines.map((l) => <div className="opt still" key={l.label}><span className="k">{l.label}<small>{l.detail}</small></span>{l.max ? <><span className="meter"><i style={{ width: `${(l.value / l.max) * 100}%` }} /></span><span className="v num">{l.value}</span></> : null}</div>)}
            {!r.lines.length && <p className="empty">{T('No score this time.')}</p>}
          </div>
        </section>
        <aside className="card">
          <div className="score num">{r.total}</div>
          <div className="big-stars"><Stars n={r.stars} /></div>
          <p>{T('{0} on the clock, {1} experience points', clock(r.time), r.xp)}{r.best ? T('. New best score!') : '.'}</p>
          {r.unlocked.map((u) => <p key={u} className="won">{T('New vehicle: {0}', u)}</p>)}
          {r.achievements.map((u) => <p key={u} className="won">{T('Achievement: {0}', u)}</p>)}
          <hr />
          <Go label={r.success ? T('Play again') : T('Missions')} onClick={r.success ? () => game.restart() : menu} />
          {r.success && <Go label={T('Missions')} sound="back" onClick={menu} />}
          {next && <p>{T('Next: {0}', next.title)}</p>}
          {next ? <Cta focus label={T('Next mission')} onClick={() => { configure({ missionId: next.id }); void game.launch(ui.get().config); }} /> : <Cta focus label={r.success ? T('Continue') : T('Try again')} onClick={r.success ? menu : () => game.restart()} />}
        </aside>
      </main>
    </div>
  );
}

function ErrorScreen() {
  const e = useStore(ui, (s) => s.error), gl = e?.includes('WebGL') ?? false;
  useAutoFocus(e);
  return (
    <div className="veil solid" data-modal>
      <h1>{gl ? T('3D graphics are not available') : T('Loading stopped')}</h1>
      <p style={{ maxWidth: '70ch' }}>{e}</p>
      <div className="stack">
        {!gl && <Btn kind="go" focus onClick={() => game.retry()}>{T('Try again')}</Btn>}
        {!gl && <Btn onClick={() => void game.toMenu('home')}>{T('Main menu')}</Btn>}
        {gl && <Btn kind="go" focus onClick={() => location.reload()}>{T('Reload the page')}</Btn>}
      </div>
    </div>
  );
}

/** The page lies down by itself on a phone held upright; a drawing shows for a moment which way to turn it. */
function TurnPhone() {
  const [on, set] = useState(turned);
  useEffect(() => onTurn(set), []);
  return on ? <div className="turn-phone" role="img" aria-label={T('Turn your phone sideways')}><Icon name="tablet" size={58} /></div> : null;
}

function Toasts({ play }: { play: boolean }) {
  const t = useStore(ui, (s) => s.toasts);
  // The results screen already lists everything a message could say
  if (useStore(ui, (s) => s.screen) === 'results') return null;
  return <div className={'toasts' + (play ? ' play' : '')} role="status" aria-live="polite">{(play ? t.slice(-1) : t).map((q) => <div key={q.id} className={'toast ' + q.kind}>{q.text}</div>)}</div>;
}
