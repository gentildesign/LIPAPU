import { useEffect, useRef, useState, type ReactNode } from 'react';
import { T } from '@/core/i18n';
import { audio } from '@/audio/AudioManager';
import { createStore, useStore } from '@/core/store';
import { FICTION, type FictionId, type LaunchConfig, type TimeOfDay, type WeatherKind } from '@/core/types';
import { ui } from '@/game/state';
import { ACTION_MAP, keyLabel, padInputLabel, resolveBinding, type ActionId, type Binding } from '@/input/bindings';
import { input } from '@/input/InputManager';
import { fleetFor, missionById } from '@/missions/catalog';
import { airportBy } from '@/nav/airports';
import { isUnlocked, liveryFor, save } from '@/save/SaveManager';
import { settings } from '@/settings/SettingsManager';
import { isFighter, liveriesFor, vehicleById } from '@/vehicles/catalog';
import { FICTION_INFO } from '@/world/recipes';
import { ACTION_ICON, Icon } from './icons';
import { padCodes, PadKey } from './pad';

export const TIME_LABEL: Record<TimeOfDay, string> = { sunrise: T('Sunrise'), morning: T('Morning'), afternoon: T('Afternoon'), sunset: T('Sunset'), night: T('Night') };
export const WEATHER_LABEL: Record<WeatherKind, string> = { clear: T('Clear'), cloudy: T('Cloudy'), rain: T('Rain'), fog: T('Fog'), storm: T('Storm') };

export function Btn(p: { children: ReactNode; onClick: () => void; kind?: 'go' | 'warn' | ''; disabled?: boolean; sound?: 'click' | 'back' | 'confirm'; focus?: boolean; title?: string }) {
  return (
    <button type="button" className={'btn ' + (p.kind ?? '')} disabled={p.disabled} title={p.title} data-focus={p.focus || undefined} onPointerEnter={() => audio.play('hover')} onClick={() => { audio.play(p.sound ?? 'click'); p.onClick(); }}>
      {p.children}
    </button>
  );
}

/** Explains the highlighted row in the panel on the right, so that the rows themselves stay short. */
export const info = createStore<{ title: string; text: string }>({ title: '', text: '' });
const tell = (title: string, text = '') => () => info.set({ title, text });

/** Row whose value changes with its arrows, a click, or left and right on the keyboard and the pad. */
export function Step<T extends string>(p: { label: string; value: T; options: readonly { id: T; label: string }[]; onChange: (v: T) => void; text?: string; onFocus?: () => void; focus?: boolean }) {
  const ref = useRef<HTMLButtonElement>(null), i = p.options.findIndex((o) => o.id === p.value), cur = p.options[i];
  const turn = (d: number) => { const n = p.options.length, q = p.options[(Math.max(0, i) + d + n) % n]; if (q && q.id !== p.value) { audio.play('click'); p.onChange(q.id); } };
  const act = useRef(turn);
  act.current = turn;
  useEffect(() => { const e = ref.current!, f = (ev: Event) => act.current((ev as CustomEvent<number>).detail); e.addEventListener('step', f); return () => e.removeEventListener('step', f); }, []);
  const say = () => { tell(p.label, p.text)(); p.onFocus?.(); };
  return (
    <button ref={ref} type="button" className="opt" data-step data-focus={p.focus || undefined} aria-label={`${p.label}: ${cur?.label ?? ''}`} onPointerEnter={say} onFocus={say} onClick={(e) => turn((e.target as Element).closest('[data-prev]') ? -1 : 1)}>
      <span className="k">{p.label}</span><span className="v">{cur?.label}</span>
      <span className="turn"><i data-prev><Icon name="prev" size={15} /></i><i><Icon name="next" size={15} /></i></span>
    </button>
  );
}
/** Row that opens or does something. */
export function Go(p: { label: string; value?: ReactNode; tag?: string; text?: string; onClick: () => void; sound?: 'click' | 'back' | 'confirm'; focus?: boolean; disabled?: boolean }) {
  return (
    <button type="button" className="opt" disabled={p.disabled} data-focus={p.focus || undefined} onPointerEnter={tell(p.label, p.text)} onFocus={tell(p.label, p.text)} onClick={() => { audio.play(p.sound ?? 'click'); p.onClick(); }}>
      <span className="k">{p.label}</span>{p.value !== undefined && <span className="v">{p.value}</span>}{p.tag && <span className="tag">{p.tag}</span>}
    </button>
  );
}
/** Vertical category tiles, as in the left column of the settings. */
export function Tiles<T extends string>(p: { value: T; options: readonly { id: T; label: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="tiles" role="tablist" aria-label={p.label}>
      {p.options.map((o) => <button key={o.id} type="button" role="tab" aria-selected={o.id === p.value} data-focus={o.id === p.value || undefined} onClick={() => { audio.play('click'); p.onChange(o.id); }}>{o.label}</button>)}
    </div>
  );
}

/** Big amber launch button of every screen. */
export function Cta(p: { label: string; onClick: () => void; disabled?: string | false; focus?: boolean }) {
  return (
    <button type="button" className="cta" disabled={!!p.disabled} data-focus={p.focus || undefined} onPointerEnter={() => audio.play('hover')} onClick={() => { audio.play('confirm'); p.onClick(); }}>
      {p.disabled ? <><Icon name="lock" size={20} />{p.disabled}</> : p.label}
    </button>
  );
}

/** Key or pad button with its meaning, for the bar at the bottom of the screen. */
export function Glyph({ k, pad, children }: { k: string; pad: string; children?: ReactNode }) {
  const dev = useStore(input.ui, (s) => s.lastDevice), P = useStore(input.pads.state, (s) => s.active);
  if (dev === 'touch') return null;
  return <span className="glyph">{dev === 'gamepad' && P ? <PadKey code={pad} fam={P.family} size={28} /> : <kbd className="keycap">{keyLabel(k)}</kbd>}{children}</span>;
}

// The number changes with the pictures, so that returning players do not see the ones kept by their browser
export const picture = (id: string) => `./ui/${id}.webp?v=3`;
export const isFiction = (w: string): w is FictionId => FICTION.includes(w as FictionId);
/** Main and secondary line that name what is about to start. */
export function launchText(c: LaunchConfig): [string, string] {
  const m = c.missionId ? missionById(c.missionId) : null, v = vehicleById(c.vehicleId).name, a = airportBy(c.from), b = airportBy(c.to), sky = `${TIME_LABEL[c.time].toLowerCase()}, ${WEATHER_LABEL[c.weather].toLowerCase()}`;
  if (m) return [m.title, `${v}, ${TIME_LABEL[m.time].toLowerCase()}, ${WEATHER_LABEL[m.weather].toLowerCase()}`];
  if (isFiction(c.world)) return [FICTION_INFO[c.world].label, `${v}, ${sky}`];
  return [b ? T('{0} to {1}', a?.city === b.city ? a.name : a?.city ?? '', a?.city === b.city ? b.name : b.city) : T('Local flight, {0}', a?.name ?? ''), `${v}, ${sky}`];
}
export function Stars({ n }: { n: number }) {
  return <span className="stars" role="img" aria-label={T('{0} of 3 stars', n)}>{'★'.repeat(n)}<s>{'★'.repeat(3 - n)}</s></span>;
}

const isAxis = (b: Binding): b is Extract<Binding, { kind: 'axis' }> => b.kind === 'axis';
const bound = (id: ActionId): Binding => { const s = settings.get(), P = input.pads.state.get().active, base = resolveBinding(id, s.bindings); return P && s.padProfiles[P.id]?.[id] ? ({ ...base, ...s.padProfiles[P.id][id] } as Binding) : base; };
/** Labels of the inputs bound to an action for the device in use. */
export function inputLabels(id: ActionId, pad: boolean): string[] {
  const P = input.pads.state.get().active, b = bound(id);
  if (pad && P) return isAxis(b) ? [padInputLabel(b.padNeg, P.family), padInputLabel(b.padPos, P.family)] : [padInputLabel(b.pad, P.family)];
  return isAxis(b) ? [keyLabel(b.neg[0]), keyLabel(b.pos[0])] : [keyLabel(b.keys[0])];
}
/** Key or button of an action with its icon; the name is added only outside the game view. */
export function Prompt({ id, name }: { id: ActionId; name?: boolean }) {
  const pad = useStore(input.ui, (s) => s.lastDevice) === 'gamepad', a = ACTION_MAP.get(id)!, L = inputLabels(id, pad), P = useStore(input.pads.state, (s) => s.active);
  useStore(settings, (s) => s.bindings);
  return <span className="prompt" aria-label={a.label}>{pad && P ? padCodes(bound(id)).map((c) => <PadKey key={c} code={c} fam={P.family} size={name ? 28 : 34} />) : L.map((l) => <kbd key={l} className="keycap">{l}</kbd>)}{ACTION_ICON[id] && <Icon name={ACTION_ICON[id]} size={name ? 20 : 26} />}{name && <span>{a.label}</span>}</span>;
}

/** Re-renders a small panel a few times per second from the live simulation values. */
export function useTick(ms: number) {
  const [, set] = useState(0);
  useEffect(() => { const t = setInterval(() => set((n) => (n + 1) & 0xffff), ms); return () => clearInterval(t); }, [ms]);
}

/** Changes the launch configuration and keeps it valid. Choosing a mission brings its airports, hour and weather. */
export function configure(p: Partial<LaunchConfig>) {
  const c: LaunchConfig = { ...ui.get().config, ...p }, trip = (['from', 'to', 'world', 'time', 'weather', 'start'] as const).some((k) => k in p), m = missionById('missionId' in p ? p.missionId : trip ? null : c.missionId);
  c.missionId = m?.id ?? null;
  if (m) {
    Object.assign(c, { from: m.from, to: m.to, time: m.time, weather: m.weather, start: m.start });
    if (!p.vehicleId && (p.missionId || !fleetFor(m).some((v) => v.id === c.vehicleId))) c.vehicleId = m.vehicle;
  } else if (p.world && isFiction(p.world)) Object.assign(c, { from: '', to: null });
  else if (p.from !== undefined || !airportBy(c.from)) { if (!isFiction(c.world) || p.from) c.from = airportBy(c.from)?.icao ?? 'FZAA'; }
  const a = airportBy(c.from);
  if (a) { c.world = a.world; if (c.to === c.from) c.to = null; if (!m && c.start === 'final') c.start = 'runway'; if (!a.stands && c.start === 'stand') c.start = 'runway'; }
  if (!isUnlocked(c.vehicleId)) c.vehicleId = m?.vehicle ?? 'narrow';
  const d = vehicleById(c.vehicleId);
  if (m && isFighter(d)) c.vehicleId = m.vehicle;
  if (p.livery) save.set({ livery: { ...save.get().livery, [c.vehicleId]: p.livery } });
  else if (p.vehicleId || p.missionId || !liveriesFor(d).some((l) => l.id === c.livery)) c.livery = liveryFor(c.vehicleId);
  ui.set({ config: c });
}

/** Moves focus to the main action of a screen so keyboard and gamepad work at once. */
export function useAutoFocus(key: unknown) {
  useEffect(() => { const t = setTimeout(() => document.querySelector<HTMLElement>('#root [data-focus]')?.focus({ preventScroll: true }), 60); return () => clearTimeout(t); }, [key]);
}
/** Escape or the B / Circle button. */
export function useBack(fn: (() => void) | null) {
  useEffect(() => {
    if (!fn) return;
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') fn(); }, b = () => fn();
    window.addEventListener('keydown', k);
    window.addEventListener('ui-back', b);
    return () => { window.removeEventListener('keydown', k); window.removeEventListener('ui-back', b); };
  }, [fn]);
}
export const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
