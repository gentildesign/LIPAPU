import { useEffect, useRef, useState } from 'react';
import { audio } from '@/audio/AudioManager';
import { dec, T } from '@/core/i18n';
import { clamp } from '@/core/math';
import { point } from '@/core/screen';
import { useStore } from '@/core/store';
import { game } from '@/game/Game';
import { live, mission, radio, tel, ui } from '@/game/state';
import type { ActionId } from '@/input/bindings';
import { input } from '@/input/InputManager';
import { settings } from '@/settings/SettingsManager';
import { isFighter, vehicleById } from '@/vehicles/catalog';
import { Prompt, useTick } from './bits';
import { limitView, project, type ChartView } from './hud/chart';
import * as D from './hud/cluster';
import { fullMap, minimap } from './hud/map';
import { Icon } from './icons';
import { need } from './need';
import { Touch } from './Touch';

/** The game view stays empty: map, numbers, and one line of text when the objective changes. */
export function Hud() {
  const on = useStore(ui, (s) => s.hud), map = useStore(ui, (s) => s.map), comms = useStore(ui, (s) => s.comms), perf = useStore(settings, (s) => s.showPerf), jet = isFighter(vehicleById(useStore(ui, (s) => s.config.vehicleId))), touch = useStore(input.ui, (s) => s.lastDevice) === 'touch', inside = useStore(ui, (s) => s.camera) === 'cockpit';
  useIdleCursor();
  return (
    <div className={`hud${inside ? ' inside' : ''}${inside && jet ? ' jet' : ''}${touch ? ' thumbs' : ''}`}>
      {on && <><Instruments touch={touch} /><Say touch={touch} />{!touch && <Need />}</>}
      <Subtitles />
      {touch && !map && <Touch />}
      {map && <FullMap />}
      {comms && <Comms />}
      {perf && <Perf />}
    </div>
  );
}

/** Hides the pointer after a moment without mouse movement. */
function useIdleCursor() {
  useEffect(() => {
    let t = 0;
    const b = document.body.classList, wake = () => { b.remove('idle'); clearTimeout(t); t = window.setTimeout(() => b.add('idle'), 2200); };
    wake();
    window.addEventListener('pointermove', wake, { passive: true });
    return () => { window.removeEventListener('pointermove', wake); clearTimeout(t); b.remove('idle'); };
  }, []);
}

function Instruments({ touch }: { touch: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let id = 0, last = performance.now(), W0 = 0, sl = 0, st = 0;
    const f = (now: number) => {
      id = requestAnimationFrame(f);
      const el = ref.current, c = el?.getContext('2d'), dt = Math.min(0.1, (now - last) / 1000), ses = game.session;
      last = now;
      if (!el || !c || !ses) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1), w = el.clientWidth, h = el.clientHeight;
      if (el.width !== Math.round(w * dpr) || el.height !== Math.round(h * dpr)) { el.width = Math.round(w * dpr); el.height = Math.round(h * dpr); }
      if (W0 !== w) { W0 = w; const s = getComputedStyle(document.documentElement); sl = parseFloat(s.getPropertyValue('--l')) || 0; st = parseFloat(s.getPropertyValue('--t')) || 0; }
      // The layout is drawn on a virtual screen so that it keeps its proportions
      const k = touch ? clamp(Math.min(w / 1000, h / 470), 0.62, 1.25) : clamp(Math.min(w / 1500, h / 860), 0.62, 1.5), W = w / k, H = h / k, S = settings.get(), metric = S.units === 'metric', cam = ui.get().camera, inside = cam === 'cockpit' && !touch, quiet = inside || cam === 'cabin';
      c.setTransform(dpr * k, 0, 0, dpr * k, 0, 0);
      c.clearRect(0, 0, W, H);
      const r = touch ? 56 : 84, m = r + 6, mx = (touch ? 16 + sl / k : clamp(W * 0.026, 24, 46)) + m, my = touch ? 14 + st / k + m : H - m - 34, bx = W - mx + m - 304, by = H - 206;
      if (touch) D.scrim(c, W, 170); else D.corners(c, [[mx + 60, my, 340], ...(quiet ? [] : [[W, H, 440] as [number, number, number]])]);
      D.target(c, W, H, metric);
      if (inside && ses.jet) D.glass(c, W, H, metric, game.stage!.camera.fov);
      minimap(c, mx, my, r, dt);
      D.progress(c, mx, my, r + 7);
      D.place(c, touch ? 16 + sl / k + 4 : mx + m + 18, touch ? my + m + 24 : my + 6, metric, touch);
      if (touch) { if (!quiet) D.strip(c, W / 2, 10 + st / k, ses.spec, metric); } else if (!quiet) {
        // In the cockpit the real instruments do the job
        c.save();
        c.translate(bx, by);
        D.flight(c, ses.spec, metric);
        c.restore();
      }
      if (!live.warn) { D.pins(c, W, H, metric, [[mx - m, my - m - 10, mx + m + 230, my + m + 40], ...(quiet || inside ? [] : [[bx - 20, by - 20, W, H] as [number, number, number, number]]), [W * 0.32, 0, W * 0.68, H * (touch ? 0.36 : 0.24)]]); D.spot(c, W / 2, touch ? H * 0.36 : H * 0.17, touch); }
      D.warning(c, W, H * (touch ? 0.42 : 0.27));
      if (live.hover && inside) label(c, live.hover, input.pointer.x / k + 16, input.pointer.y / k - 14, W);
      if (S.mouseYoke && !touch && !inside) yoke(c, W / 2, H / 2);
    };
    id = requestAnimationFrame(f);
    return () => cancelAnimationFrame(id);
  }, [touch]);
  return (
    <>
      <canvas ref={ref} className="main" aria-hidden="true" />
      {touch && <button type="button" className="map-tap" aria-label={T('Open the map')} onClick={() => input.press('map')} />}
    </>
  );
}
/** Name of the cockpit control under the mouse. */
function label(c: CanvasRenderingContext2D, s: string, x: number, y: number, W: number) {
  c.font = D.font(13);
  const w = c.measureText(s).width + 18, x0 = Math.min(x, W - w - 8);
  c.fillStyle = 'rgba(8,11,14,.82)';
  c.beginPath(); c.roundRect(x0, y - 17, w, 25, 12.5); c.fill();
  D.text(c, s, x0 + 9, y, D.font(13));
}
/** Where the stick stands when the mouse flies. */
function yoke(c: CanvasRenderingContext2D, x: number, y: number) {
  c.strokeStyle = 'rgba(244,246,247,.4)'; c.lineWidth = 1.2;
  c.beginPath(); c.arc(x, y, 34, 0, 7); c.stroke();
  c.fillStyle = D.COL.white; c.beginPath(); c.arc(x + input.yoke.x * 34, y + input.yoke.y * 34, 4, 0, 7); c.fill();
}

/** The objective, once, as a subtitle. The pause menu keeps it with its explanation. */
function Say({ touch }: { touch: boolean }) {
  const m = useStore(mission, (s) => s), hints = useStore(settings, (s) => s.showHints), easy = useStore(settings, (s) => s.assist) === 'beginner', [n, again] = useState(0);
  // Beginners see the current step again from time to time
  useEffect(() => { if (!easy || !hints || !m.steps) return; const t = setInterval(() => again((q) => q + 1), 32000); return () => clearInterval(t); }, [m.text, m.steps, easy, hints]);
  return (
    <div aria-live="polite">
      <span className="sr">{m.text}. {m.hint}</span>
      {m.text && <div className="say" key={m.step + m.text + n} aria-hidden="true"><b>{m.text}</b>{hints && !touch && m.keys.length > 0 && <span className="prompts">{m.keys.map((k: ActionId) => <Prompt key={k} id={k} />)}</span>}</div>}
    </div>
  );
}

/** Key and icon of the action the aircraft or the controller is waiting for. */
function Need() {
  const [id, set] = useState<ActionId | null>(null), [call, setCall] = useState(''), hints = useStore(settings, (s) => s.showHints);
  useEffect(() => { let step = '', at = 0;
    const t = setInterval(() => {
      const n = need(), m = mission.get();
      if (m.text !== step) { step = m.text; at = performance.now(); }
      // The subtitle already shows this key while it is on screen
      set(n && m.keys.includes(n) && performance.now() - at < 6600 ? null : n);
      setCall(n === 'radio' ? live.call : '');
    }, 150); return () => clearInterval(t); }, []);
  return id && (hints || id === 'radio') ? <div className="need"><Prompt id={id} />{call && <span>{call}</span>}</div> : null;
}

/** Last words on the radio, in a small pill at the bottom of the screen. */
function Subtitles() {
  const on = useStore(settings, (s) => s.subtitles), L = useStore(radio, (s) => s.lines), l = L[L.length - 1], [gone, set] = useState(0);
  useEffect(() => { if (!l) return; const t = setTimeout(() => set(l.id), 3200 + l.text.length * 62); return () => clearTimeout(t); }, [l]);
  return on && l && l.id !== gone ? <div className={'subs' + (l.mine ? ' mine' : '')} key={l.id} role="status"><b>{l.who}</b>{l.text}</div> : null;
}

/** Radio panel: frequencies, what can be said now, the last messages and the volume. */
function Comms() {
  useTick(250);
  const s = useStore(radio, (q) => q), auto = useStore(settings, (q) => q.atcAuto), vol = useStore(settings, (q) => q.radioVolume), A = game.session?.atc;
  return (
    <aside className="comms" aria-label={T('Radio')}>
      <header><Icon name="radio" size={20} /><b>{T('Radio')}</b>{live.freq > 0 && <span className="num">{live.freq.toFixed(3)}</span>}<button type="button" aria-label={T('Close the radio')} onClick={() => ui.set({ comms: false })}><Icon name="close" size={18} /></button></header>
      {!A ? <p>{T('No controller on this flight.')}</p> : (
        <>
          <div className="freqs">{A.stations.map((q) => <button key={q.icao + q.mhz} type="button" aria-pressed={q.mhz === live.freq && q.icao === A.tuned.icao} onClick={() => { audio.play('switch'); game.session?.tuneTo(q); }}><span>{q.name}</span><span className="num">{q.mhz.toFixed(3)}</span></button>)}</div>
          <div className="log">{s.lines.slice(-4).map((q) => <p key={q.id} className={q.mine ? 'mine' : ''}><b>{q.who}</b>{q.text}</p>)}</div>
          {s.options.map((o) => <button key={o.id} type="button" className="ptt" onClick={() => input.press('radio')}><Prompt id="radio" />{o.label}</button>)}
          <button type="button" className="opt" onClick={() => { audio.play('click'); settings.set({ atcAuto: !auto }); }}><span className="k">{T('Who speaks')}</span><span className="v">{auto ? T('Co-pilot') : T('You')}</span></button>
          <label className="opt slide"><span className="k">{T('Volume')}</span><input type="range" min={0} max={1} step={0.01} value={vol} aria-label={T('Radio volume')} style={{ ['--p' as string]: `${vol * 100}%` }} onChange={(e) => settings.set({ radioVolume: +e.target.value })} /></label>
        </>
      )}
    </aside>
  );
}

function FullMap() {
  const ref = useRef<HTMLCanvasElement>(null), view = useRef<ChartView & { follow: boolean }>({ lat: live.lat, lon: live.lon, km: tel.onGround ? 7 : clamp(Math.max(live.nextKm, 60) * 2.6, 40, 2600), follow: true }), touch = useStore(input.ui, (s) => s.lastDevice) === 'touch';
  useEffect(() => {
    let id = 0;
    const el = ref.current!, v = view.current, P = new Map<number, { x: number; y: number }>();
    const f = () => {
      id = requestAnimationFrame(f);
      const c = el.getContext('2d')!, dpr = Math.min(2, window.devicePixelRatio || 1), w = el.clientWidth, h = el.clientHeight;
      if (el.width !== Math.round(w * dpr) || el.height !== Math.round(h * dpr)) { el.width = Math.round(w * dpr); el.height = Math.round(h * dpr); }
      if (v.follow) { v.lat = live.lat; v.lon = live.lon; }
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      fullMap(c, w, h, v);
    };
    f();
    const zoom = (k: number) => { v.km *= k; limitView(v, 0.8, 9000); }, wheel = (e: WheelEvent) => { e.preventDefault(); zoom(1 + Math.sign(e.deltaY) * 0.18); };
    const down = (e: globalThis.PointerEvent) => { el.setPointerCapture(e.pointerId); P.set(e.pointerId, point(e)); };
    const move = (e: globalThis.PointerEvent) => {
      const p = P.get(e.pointerId);
      if (!p) return;
      const q = point(e), o = [...P.entries()].find(([k]) => k !== e.pointerId)?.[1], w = el.clientWidth, h = el.clientHeight;
      if (o) zoom(clamp(Math.hypot(p.x - o.x, p.y - o.y) / Math.max(20, Math.hypot(q.x - o.x, q.y - o.y)), 0.8, 1.25));
      const m = project(v, w, h).ll(w / 2 - (q.x - p.x) / P.size, h / 2 - (q.y - p.y) / P.size);
      v.follow = false; v.lat = m.lat; v.lon = m.lon;
      limitView(v, 0.8, 9000);
      P.set(e.pointerId, q);
    };
    const up = (e: globalThis.PointerEvent) => { P.delete(e.pointerId); };
    el.addEventListener('wheel', wheel, { passive: false });
    el.addEventListener('pointerdown', down); el.addEventListener('pointermove', move); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
    return () => { cancelAnimationFrame(id); el.removeEventListener('wheel', wheel); };
  }, []);
  return (
    <div className="mapview">
      <canvas ref={ref} aria-label={T('Map')} onDoubleClick={() => { view.current.follow = true; }} />
      <Legs />
      <button type="button" className="round" aria-label={T('Close the map')} onClick={() => input.press('map')}><Icon name="close" /></button>
      <footer className="hints">{!touch && <><span className="glyph">{T('Drag to move')}</span><span className="glyph">{T('Wheel to zoom')}</span><span className="glyph">{T('Double-click to follow')}</span></>}<small>{T('Not for real navigation.')} {game.world?.attribution}</small></footer>
    </div>
  );
}
/** Way points of the active route with the distance left to each. */
function Legs() {
  useTick(500);
  const r = live.route;
  if (!r) return null;
  const i0 = clamp(live.leg - 1, 0, Math.max(0, r.fixes.length - 8)), metric = settings.get().units === 'metric';
  return (
    <ol className="legs">
      {r.fixes.slice(i0, i0 + 8).map((f, k) => { const i = i0 + k, km = i < live.leg ? 0 : Math.max(0, live.left - (r.km - r.at[i])); return <li key={f.id + i} className={i < live.leg ? 'past' : i === live.leg ? 'next' : ''}><b>{f.id}</b><span>{f.kind === 'fix' ? '' : f.name}</span><span className="num">{i < live.leg ? '' : metric ? `${Math.round(km)} km` : `${Math.round(km / 1.852)} nm`}</span></li>; })}
      {live.eta > 45 && <li className="sum"><b>{T('Arrival in')}</b><span /><span className="num">{D.duration(live.eta)}</span></li>}
    </ol>
  );
}
function Perf() {
  useTick(300);
  const m = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory;
  const R: [string, string][] = [[T('Frame rate'), T('{0} fps', live.fps.toFixed(0))], [T('Frame time'), `${dec(1000 / Math.max(1, live.fps), 1)} ms`], [T('Script time'), `${dec(live.frame, 1)} ms`], [T('Draw calls'), `${live.draws}`], [T('Triangles'), `${dec(live.tris / 1e6, 2)} M`], [T('Active meshes'), `${live.meshes}`], [T('Memory'), m ? T('{0} MB', (m.usedJSHeapSize / 1048576).toFixed(0)) : 'n/a'], [T('Resolution'), `${Math.round(live.scale * 100)}%`], [T('Renderer'), ui.get().backend]];
  return <dl className="perf num">{R.map(([a, b]) => [<dt key={a} className="muted">{a}</dt>, <dd key={a + 'v'}>{b}</dd>])}</dl>;
}
