import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { T } from '@/core/i18n';
import { clamp, clamp01 } from '@/core/math';
import { useStore } from '@/core/store';
import { game } from '@/game/Game';
import { live, mission, tel, ui } from '@/game/state';
import { ACTION_MAP, type ActionId } from '@/input/bindings';
import { input } from '@/input/InputManager';
import { useTick } from './bits';
import { ACTION_ICON, Icon, type IconName } from './icons';
import { settings } from '@/settings/SettingsManager';
import { need } from './need';

/** Phone and tablet controls. Every control is an icon; its name exists only for screen readers. */
export function Touch() {
  const [more, setMore] = useState(false);
  useTick(140);
  const t = tel, jet = t.cls === 'fighter', now = need(), keys = useStore(mission, (s) => s.keys), run = t.engines.length > 0 && t.engines.every((e) => e.running), talk = !!live.call && !settings.get().atcAuto;
  // An action the player must take now gets its own button when the usual ones do not include it; the brake goes before the thrust
  const seen: ActionId[] = ['camera', 'gear', 'flapsUp', 'flapsDown', 'spoilers', 'throttle', 'pitch', 'roll', 'yaw', 'wheelBrake', 'autopilot', 'radio', ...(jet ? (['afterburner'] as const) : [])], extra = [now, ...(t.parkingBrake ? keys.filter((k) => k === 'parkingBrake') : []), ...keys].find((k) => k && !seen.includes(k) && ACTION_ICON[k] && !(k === 'engine' && run) && !(k === 'afterburner' && t.throttle > 0.9) && !(k === 'warpUp' && live.warpMax < 2)) ?? null;
  const b = (id: ActionId, on?: boolean, hold?: boolean, icon?: IconName) => <Round key={id} id={id} on={on} hold={hold} icon={icon} call={now === id || (id !== 'throttle' && keys.length < 3 && keys[0] === id)} />;
  return (
    <div className="touch">
      <div className="t-top">
        {talk && b('radio')}
        {b('autopilot', t.ap.on)}
        <Round id="camera" />
        <button type="button" className={'round' + (more ? ' on' : '')} aria-label={T('More controls')} aria-expanded={more} onClick={() => setMore(!more)}><Icon name="more" /></button>
        <button type="button" className="round" aria-label={T('Pause')} onClick={() => game.pause()}><Icon name="pause" /></button>
      </div>
      {more && <div className="t-more">{b('engine', run)}{b('parkingBrake', t.parkingBrake)}{b('afterburner', t.throttle > 0.97)}{b('lights', t.lights)}{b('approach', t.ap.appr)}{b('comms', ui.get().comms)}{b('warpDown')}{b('warpUp', live.warp > 1)}{b('skip')}{b('assist', t.assist !== 'advanced')}{b('recover')}{b('hud')}</div>}
      <div className="t-left"><Stick /></div>
      <div className="t-right">
        <div className="t-grid">
          {jet ? b('afterburner', t.afterburner > 0.1, false, 'afterburner') : b('flapsUp')}
          {b('gear', t.gear > 0.98)}
          {jet ? b('flapsUp') : b('spoilers', t.spoilers > 0.05)}
          {b('flapsDown', t.flaps > 0)}
          {jet ? b('spoilers', t.spoilers > 0.05) : <span />}
          {t.onGround ? b('wheelBrake', t.brake > 0.05, true) : <span />}
        </div>
        <Lever />
      </div>
      {extra && !more && <div className="t-need">{b(extra)}</div>}
      <TurnPhone />
    </div>
  );
}

function Round({ id, on, hold, call, icon }: { id: ActionId; on?: boolean; hold?: boolean; call?: boolean; icon?: IconName }) {
  const [held, setHeld] = useState(false), off = () => { setHeld(false); if (hold) input.hold(id, 0); };
  return (
    <button type="button" className={`round${on ? ' on' : ''}${held ? ' held' : ''}${call && !on ? ' call' : ''}`} aria-label={ACTION_MAP.get(id)!.label} aria-pressed={on}
      onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); setHeld(true); if (hold) input.hold(id, 1); else input.press(id); navigator.vibrate?.(8); }} onPointerUp={off} onPointerCancel={off}>
      <Icon name={icon ?? ACTION_ICON[id]} />
    </button>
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
  return <Pad className="stick" label={T('Control stick')} move={(e) => { const r = e.currentTarget.getBoundingClientRect(); let x = (e.clientX - r.left - r.width / 2) / (r.width * 0.34), y = (e.clientY - r.top - r.height / 2) / (r.height * 0.34); const l = Math.max(1, Math.hypot(x, y)); x /= l; y /= l; set(x, y); }} end={() => set(0, 0)}><i ref={el} /></Pad>;
}

function Lever() {
  const v = tel.throttle;
  return <Pad className="lever" label={T('Throttle')} move={(e) => { const r = e.currentTarget.getBoundingClientRect(); input.lever = clamp01(1.06 - ((e.clientY - r.top) / r.height) * 1.12); }} end={() => undefined}><i style={{ height: `${v * 100}%` }} /><s style={{ bottom: `calc(12px + ${v} * (100% - 24px))` }} /></Pad>;
}

/** A phone held upright is asked, without words, to be turned. */
function TurnPhone() {
  const [tall, set] = useState(false), on = useStore(ui, (s) => s.screen) === 'playing';
  useEffect(() => { const q = matchMedia('(orientation: portrait) and (max-width: 760px)'), f = () => set(q.matches); f(); q.addEventListener('change', f); return () => q.removeEventListener('change', f); }, []);
  return tall && on ? <div className="turn-phone" role="img" aria-label={T('Turn your phone sideways')}><Icon name="tablet" size={96} /></div> : null;
}
