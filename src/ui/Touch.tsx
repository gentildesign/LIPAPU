import { useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { T } from '@/core/i18n';
import { clamp01 } from '@/core/math';
import { box, point } from '@/core/screen';
import { useStore } from '@/core/store';
import { game } from '@/game/Game';
import { live, mission, tel, ui } from '@/game/state';
import { ACTION_MAP, type ActionId } from '@/input/bindings';
import { input } from '@/input/InputManager';
import { useTick } from './bits';
import { ACTION_ICON, Icon, ICONS, type IconName } from './icons';
import { need } from './need';

/** What the second panel offers, with a short name: it is opened rarely, so its icons are not learnt by heart. */
const MORE: [ActionId, string][] = [['engine', T('Engines')], ['parkingBrake', T('Parking brake')], ['lights', T('Lights')], ['comms', T('Radio')], ['afterburner', T('Full thrust')], ['approach', T('Auto landing')], ['warpDown', T('Slow time')], ['warpUp', T('Speed up time')], ['skip', T('To the descent')], ['assist', T('Flight help')], ['recover', T('Back to the runway')], ['hud', T('Hide display')]];
/** These change the view or the flight at once: the panel gets out of the way. */
const CLOSES: ActionId[] = ['comms', 'approach', 'skip', 'recover', 'hud'];

/**
 * Phone and tablet controls, laid out for two thumbs: the stick on the left; thrust, then flaps, gear and brakes on the right.
 * Every control is an icon. Green means set and safe, amber working or to watch, a solid amber disc is what to do now.
 */
export function Touch() {
  const [more, setMore] = useState(false);
  useTick(140);
  const t = tel, spec = game.session?.spec, jet = t.cls === 'fighter', now = need(), keys = useStore(mission, (s) => s.keys), run = t.engines.length > 0 && t.engines.every((e) => e.running);
  // An action the player must take now gets its own button when the usual ones do not include it; the brake goes before the thrust
  const seen: ActionId[] = ['camera', 'gear', 'flapsUp', 'flapsDown', 'spoilers', 'throttle', 'pitch', 'roll', 'yaw', 'wheelBrake', 'autopilot', ...(jet ? (['afterburner'] as const) : [])], extra = [now, ...(t.parkingBrake ? keys.filter((k) => k === 'parkingBrake') : []), ...keys].find((k) => k && !seen.includes(k) && ACTION_ICON[k] && !(k === 'radio' && !live.call) && !(k === 'warpUp' && (!t.ap.on || live.warpMax < 2 || live.warp > 1)) && !(k === 'engine' && run) && !(k === 'afterburner' && t.throttle > 0.9)) ?? null;
  const asked = (id: ActionId) => now === id || (keys.length < 3 && keys[0] === id);
  const b = (id: ActionId, on?: string | false, hold?: boolean, icon?: IconName) => <Round key={id} id={id} on={on || ''} hold={hold} icon={icon} call={asked(id)} />;
  const lit: Partial<Record<ActionId, string | false>> = { engine: run && 'good', parkingBrake: t.parkingBrake && 'on', afterburner: t.throttle > 0.97 && 'on', lights: t.lights && 'good', approach: t.ap.appr && 'good', comms: ui.get().comms && 'on', warpUp: live.warp > 1 && 'on', assist: t.assist !== 'advanced' && 'good' };
  return (
    <div className="touch">
      <div className="t-top">
        {b('autopilot', t.ap.on && 'good')}
        <Round id="camera" />
        <button type="button" className={'round' + (more ? ' on' : '')} aria-label={T('More controls')} aria-expanded={more} onClick={() => setMore(!more)}><Icon name={more ? 'close' : 'more'} /></button>
        <button type="button" className="round" aria-label={T('Pause')} onClick={() => game.pause()}><Icon name="pause" /></button>
      </div>
      {more && <div className="t-more" onClick={(e) => { const id = (e.target as Element).closest<HTMLElement>('[data-id]')?.dataset.id; if (CLOSES.includes(id as ActionId)) setMore(false); }}>{MORE.map(([id, name]) => <span key={id} data-id={id}><Round id={id} on={lit[id] || ''} call={asked(id)} />{name}</span>)}</div>}
      <div className="t-left"><Stick /></div>
      <div className="t-right">
        <div className="t-col">
          {jet && b('afterburner', t.afterburner > 0.1 && 'on', false, 'afterburner')}
          <Flaps steps={spec?.flapSteps ?? 4} />
        </div>
        <div className="t-col">
          {!spec?.fixedGear && b('gear', t.gear > 0.98 ? 'good' : t.gear > 0.02 && 'on')}
          {b('spoilers', t.spoilers > 0.05 && 'on')}
          {t.onGround && b('wheelBrake', t.brake > 0.05 && 'on', true)}
        </div>
        <Lever />
      </div>
      {extra && !more && <div className="t-need">{b(extra)}</div>}
    </div>
  );
}

const tap = (id: ActionId) => { input.press(id); navigator.vibrate?.(8); };

function Round({ id, on = '', hold, call, icon }: { id: ActionId; on?: string; hold?: boolean; call?: boolean; icon?: IconName }) {
  const [held, setHeld] = useState(false), off = () => { setHeld(false); if (hold) input.hold(id, 0); };
  return (
    <button type="button" className={`round ${on}${held ? ' held' : ''}${call && !on ? ' call' : ''}`} aria-label={ACTION_MAP.get(id)!.label} aria-pressed={!!on}
      onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); setHeld(true); if (hold) { input.hold(id, 1); navigator.vibrate?.(8); } else tap(id); }} onPointerUp={off} onPointerCancel={off}>
      <Icon name={icon ?? ACTION_ICON[id]} />
    </button>
  );
}

/** Flap lever: up retracts, down extends, and the wing between the two shows where the flaps stand. */
function Flaps({ steps }: { steps: number }) {
  const n = tel.flaps, a = (n / Math.max(1, steps)) * 46;
  return (
    <div className={'flaps' + (n ? ' out' : '')} role="group" aria-label={T('Flaps at notch {0}', n)}>
      <button type="button" aria-label={ACTION_MAP.get('flapsUp')!.label} disabled={!n} onPointerDown={() => tap('flapsUp')}><Icon name="up" /></button>
      <button type="button" aria-label={ACTION_MAP.get('flapsDown')!.label} disabled={n >= steps} onPointerDown={() => tap('flapsDown')}><Icon name="down" /></button>
      <span aria-hidden="true"><svg viewBox="0 7 24 13" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"><path d={ICONS.wing} /><path d="M17.500 13.600h5" transform={`rotate(${a} 17.500 13.600)`} /></svg>{n}</span>
    </div>
  );
}

function Pad({ className, move, end, children, label }: { className: string; move: (e: PointerEvent<HTMLDivElement>, first: boolean) => void; end: () => void; children: ReactNode; label: string }) {
  const id = useRef(-1), stop = (e: PointerEvent) => { if (e.pointerId === id.current) { id.current = -1; end(); } };
  return <div data-pad className={className} role="group" aria-label={label} onPointerDown={(e) => { if (id.current !== -1) return; id.current = e.pointerId; e.currentTarget.setPointerCapture(e.pointerId); move(e, true); }} onPointerMove={(e) => { if (e.pointerId === id.current) move(e, false); }} onPointerUp={stop} onPointerCancel={stop}>{children}</div>;
}

function Stick() {
  const el = useRef<HTMLElement>(null), set = (x: number, y: number) => {
    const s = (v: number) => Math.sign(v) * Math.abs(v) ** 1.5;
    if (el.current) el.current.style.transform = `translate(${x * 72}%, ${y * 72}%)`;
    input.hold('roll', s(x)); input.hold('pitch', s(y));
    // On the ground the same thumb steers the nose wheel
    input.hold('yaw', tel.onGround ? s(x) : 0);
  };
  return <Pad className="stick" label={T('Control stick')} move={(e) => { const r = box(e.currentTarget), p = point(e); let x = (p.x - r.left - r.width / 2) / (r.width * 0.34), y = (p.y - r.top - r.height / 2) / (r.height * 0.34); const l = Math.max(1, Math.hypot(x, y)); x /= l; y /= l; set(x, y); }} end={() => set(0, 0)}><i ref={el} /></Pad>;
}

/** Thrust lever: the grip carries the percentage and stays under the thumb. */
function Lever() {
  const v = tel.throttle, at = `calc(4px + ${v} * (100% - 40px))`;
  return <Pad className={'lever' + (tel.afterburner > 0.05 ? ' burn' : '')} label={T('Throttle')} move={(e) => { const r = box(e.currentTarget); input.lever = clamp01((r.bottom - point(e).y - 20) / (r.height - 40)); }} end={() => undefined}><i style={{ height: `calc(20px + ${v} * (100% - 40px))` }} /><b style={{ bottom: at }}>{Math.round(v * 100)}</b></Pad>;
}
