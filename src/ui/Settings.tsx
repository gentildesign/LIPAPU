import { useEffect, useRef, useState, type ReactNode } from 'react';
import { dec, lang, T } from '@/core/i18n';
import { audio } from '@/audio/AudioManager';
import { detectCapabilities } from '@/core/capabilities';
import { useStore } from '@/core/store';
import { ui } from '@/game/state';
import { ACTIONS, keyLabel, resolveBinding, type ActionDef, type Binding, type BindingOverrides } from '@/input/bindings';
import { input } from '@/input/InputManager';
import { DEFAULT_SETTINGS, QUALITY_LABEL, resolvedQuality, settings, type Settings } from '@/settings/SettingsManager';
import { Go, info, Step, Tiles, useTick } from './bits';
import { PadGuide, PadKey } from './pad';

export type SettingsTab = 'graphics' | 'sound' | 'keyboard' | 'gamepad' | 'gameplay';
const TABS: { id: SettingsTab; label: string }[] = [{ id: 'gameplay', label: T('Gameplay') }, { id: 'graphics', label: T('Graphics') }, { id: 'sound', label: T('Audio') }, { id: 'keyboard', label: T('Mouse and keyboard') }, { id: 'gamepad', label: T('Controller') }];
const set = (p: Partial<Settings>) => settings.set(p);
type NumKey = { [P in keyof Settings]: Settings[P] extends number ? P : never }[keyof Settings];
type BoolKey = { [P in keyof Settings]: Settings[P] extends boolean ? P : never }[keyof Settings];

function Slide({ k, label, note, fmt, min = 0, max = 1, step = 0.01 }: { k: NumKey; label: string; note?: string; fmt?: (v: number) => string; min?: number; max?: number; step?: number }) {
  const v = useStore(settings, (s) => s[k]) as number, say = () => info.set({ title: label, text: note ?? '' });
  return (
    <label className="opt slide" onPointerEnter={say}>
      <span className="k">{label}</span><span className="v num">{fmt ? fmt(v) : Math.round(v * 100)}</span>
      <input type="range" aria-label={label} min={min} max={max} step={step} value={v} style={{ ['--p' as string]: `${((v - min) / (max - min)) * 100}%` }} onFocus={say} onChange={(e) => set({ [k]: +e.target.value })} />
    </label>
  );
}
const ONOFF = [{ id: 'on', label: T('On') }, { id: 'off', label: T('Off') }] as const;
function Check({ k, label, note }: { k: BoolKey; label: string; note?: string }) {
  const v = useStore(settings, (s) => s[k]) as boolean;
  return <Step label={label} value={v ? 'on' : 'off'} options={ONOFF} text={note} onChange={(q) => set({ [k]: q === 'on' })} />;
}

export function SettingsPanel({ start = 'graphics' }: { start?: SettingsTab }) {
  const [tab, setTab] = useState<SettingsTab>(start), title = TABS.find((t) => t.id === tab)!.label;
  useEffect(() => { info.set({ title, text: '' }); }, [title]);
  const reset = () => {
    const D = DEFAULT_SETTINGS, take = (...k: (keyof Settings)[]) => set(Object.fromEntries(k.map((q) => [q, D[q]])) as Partial<Settings>);
    if (tab === 'graphics') take('quality', 'adaptive', 'renderScale', 'bloom', 'motionEffects', 'webgpu', 'showPerf');
    else if (tab === 'sound') take('muted', 'masterVolume', 'engineVolume', 'environmentVolume', 'radioVolume', 'uiVolume', 'musicVolume', 'atcVoice', 'subtitles');
    else if (tab === 'gameplay') take('assist', 'shortFlights', 'atcAuto', 'units', 'showHints', 'placeNames', 'fov', 'cameraSensitivity', 'cameraShake', 'invertCameraY', 'invertPitch');
    else if (tab === 'keyboard') take('bindings', 'sensitivity', 'keySpeed', 'mouseYoke');
    else { const id = input.pads.activeId, { [id ?? '']: _drop, ...rest } = settings.get().padProfiles; take('padDeadzone', 'padSensitivity', 'padCurve', 'sensitivity', 'vibration'); set({ padProfiles: rest }); input.refreshBindings(); }
  };
  return (
    <main className="stage three">
      <Tiles label={T('Settings')} value={tab} options={TABS} onChange={setTab} />
      <section className="col">
        <h1>{title}</h1>
        <div className="scroll" key={tab}>
          {tab === 'graphics' && <Graphics />}
          {tab === 'sound' && <Sound />}
          {tab === 'keyboard' && <Keys />}
          {tab === 'gamepad' && <Pad />}
          {tab === 'gameplay' && <Gameplay />}
        </div>
      </section>
      <aside className="card">
        <Info />
        <hr />
        <Go label={T('Reset this page')} tag={T('Restore')} onClick={reset} text={T('Puts every value of this page back to its default.')} />
        {tab === 'graphics' && <Machine />}
        {tab === 'gamepad' && <Live />}
      </aside>
    </main>
  );
}
function Info() {
  const t = useStore(info, (s) => s);
  return <div className="about" aria-live="polite"><h2>{t.title}</h2><p>{t.text}</p></div>;
}
/** What the game is running on, with the current rendering resolution. */
function Machine() {
  useTick(500);
  const cap = detectCapabilities(), cv = document.getElementById('view') as HTMLCanvasElement | null, backend = useStore(ui, (s) => s.backend), q = resolvedQuality();
  return (
    <dl className="facts machine">
      <div><dt>{T('Graphics card')}</dt><dd>{cap.gpu}</dd></div>
      <div><dt>{T('Renderer')}</dt><dd>{backend || 'WebGL 2'}</dd></div>
      <div><dt>{T('Resolution')}</dt><dd className="num">{cv ? `${cv.width} × ${cv.height}` : ''}</dd></div>
      <div><dt>{T('Preset in use')}</dt><dd>{QUALITY_LABEL[q]}</dd></div>
    </dl>
  );
}

function Graphics() {
  const q = useStore(settings, (s) => s.quality), cap = detectCapabilities();
  return (
    <>
      <Step focus label={T('Quality')} value={q} options={(['auto', 'low', 'medium', 'high', 'ultra'] as const).map((id) => ({ id, label: QUALITY_LABEL[id] }))} onChange={(quality) => set({ quality })} text={T('Auto picks {0} for this computer. A change applies when the next scene loads.', QUALITY_LABEL[cap.suggested].toLowerCase())} />
      <Slide k="renderScale" label={T('Render scale')} min={0.5} max={1.5} step={0.05} note={T('Internal resolution. Lower values are faster, higher values are sharper.')} />
      <Check k="adaptive" label={T('Dynamic resolution')} note={T('Lowers the internal resolution when frames take too long.')} />
      <hr />
      <Check k="bloom" label={T('Bloom')} note={T('Glow around bright lights.')} />
      <Check k="motionEffects" label={T('Speed effects')} note={T('Motion blur and field of view changes at speed.')} />
      <hr />
      <Check k="webgpu" label={T('WebGPU (experimental)')} note={cap.webgpu ? T('Applies after a page reload. WebGL 2 is used if it fails.') : T('This browser does not offer WebGPU.')} />
      <Check k="showPerf" label={T('Performance panel')} note={T('Frame rate, frame time, draw calls. F3 also toggles it.')} />
    </>
  );
}
function Sound() {
  const err = audio.error;
  return (
    <>
      <Slide k="masterVolume" label={T('Master volume')} />
      <hr />
      <Slide k="engineVolume" label={T('Engines')} />
      <Slide k="environmentVolume" label={T('Environment and traffic')} />
      <Slide k="radioVolume" label={T('Radio')} note={T('Voices of the controllers and of the crew.')} />
      <Slide k="uiVolume" label={T('Interface and alerts')} />
      <Slide k="musicVolume" label={T('Music')} note={T('Heard in the menus only.')} />
      <hr />
      <Check k="atcVoice" label={T('Spoken radio')} note={audio.hasVoice ? T('Controllers and crew speak with recorded voices; without a connection, a voice of your device reads the messages.') : T('This computer has no voice for the chosen language: messages stay written.')} />
      <Check k="subtitles" label={T('Radio subtitles')} note={T('Shows what is said on the radio at the bottom of the screen.')} />
      <hr />
      <Check k="muted" label={T('Mute everything')} />
      {err && <p className="empty" style={{ color: 'var(--red)' }}>{T('Sound is unavailable: {0}', err)}</p>}
    </>
  );
}
function Gameplay() {
  const s = useStore(settings, (q) => q), menu = useStore(ui, (q) => q.screen) === 'menu';
  return (
    <>
      {menu && <Step label={T('Language')} value={lang} options={[{ id: 'fr', label: 'Français' }, { id: 'en', label: 'English' }] as const} onChange={(language) => { set({ language }); location.reload(); }} text={T('The menu reloads in the chosen language.')} />}
      <Step focus label={T('Pilot profile')} value={s.assist} options={PROFILES} onChange={(assist) => set({ assist })} text={PROFILE_TEXT[s.assist]} />
      <Step label={T('Length of flights')} value={s.shortFlights ? 'short' : 'real'} options={[{ id: 'short', label: T('Short') }, { id: 'real', label: T('Real') }] as const} onChange={(q) => set({ shortFlights: q === 'short' })} text={T('Short: about 2 minutes to Brazzaville and 10 to Paris. With the autopilot on, time runs faster by itself.')} />
      <Step label={T('Air traffic control')} value={s.atcAuto ? 'auto' : 'manual'} options={[{ id: 'auto', label: T('Co-pilot') }, { id: 'manual', label: T('You') }] as const} onChange={(q) => set({ atcAuto: q === 'auto' })} text={T('Who speaks on the radio. The co-pilot sends every request on time; on your own, press the radio key when you want to speak.')} />
      <Check k="showHints" label={T('Guidance')} note={T('Amber line on the taxiways and key prompts.')} />
      <Check k="placeNames" label={T('Names of places')} note={T('Mandela, Victoire, Magasin: the name appears when you fly over.')} />
      <Step label={T('Aircraft units')} value={s.units} options={[{ id: 'aviation', label: T('Knots and feet') }, { id: 'metric', label: T('km/h and metres') }] as const} onChange={(units) => set({ units })} />
      <hr />
      <Slide k="fov" label={T('Field of view')} min={45} max={95} step={1} fmt={(v) => `${Math.round(v)}`} note={T('Wider shows more of the scene, narrower brings it closer.')} />
      <Slide k="cameraSensitivity" label={T('Camera sensitivity')} min={0.2} max={3} step={0.05} fmt={(v) => dec(v, 1)} />
      <Slide k="cameraShake" label={T('Camera shake')} />
      <Check k="invertCameraY" label={T('Invert vertical camera')} />
      <Check k="invertPitch" label={T('Invert pitch')} note={T('Pull becomes push, on stick and keys.')} />
    </>
  );
}
const PROFILES = [{ id: 'beginner', label: T('Beginner') }, { id: 'realistic', label: T('Realistic') }, { id: 'advanced', label: T('Advanced') }] as const;
const PROFILE_TEXT = {
  beginner: T('The aircraft stays stable by itself, lifts off at the right speed and cannot stall. With the autopilot on, gear and flaps are handled for you.'),
  realistic: T('You fly by hand with light damping. Gear, flaps and speeds are yours.'),
  advanced: T('No help at all: raw handling, manual radio tuning, and 15% more experience.'),
};
const CTX: [ActionDef['context'], string][] = [['aircraft', T('Aircraft')], ['common', T('Everywhere')]];

function Keys() {
  const ov = useStore(settings, (s) => s.bindings), [wait, setWait] = useState<string | null>(null);
  useEffect(() => () => input.captureKey(null), []);
  const bind = (a: ActionDef, slot: 'neg' | 'pos' | 'keys') => {
    setWait(a.id + slot);
    input.captureKey((code) => {
      setWait(null);
      if (code === 'Escape' && a.id !== 'pause') return;
      const next: BindingOverrides = structuredClone(settings.get().bindings);
      // A key serves one action per context: taking it frees it elsewhere
      for (const o of ACTIONS as readonly ActionDef[]) {
        if (o.context !== a.context && o.context !== 'common' && a.context !== 'common') continue;
        const b = resolveBinding(o.id, next);
        if (b.kind === 'axis') { for (const k of ['neg', 'pos'] as const) if (b[k].includes(code)) next[o.id] = { ...next[o.id], [k]: b[k].filter((c) => c !== code) }; } else if (b.keys.includes(code)) next[o.id] = { ...next[o.id], keys: b.keys.filter((c) => c !== code) };
      }
      const cur = resolveBinding(a.id, next), old = cur.kind === 'axis' ? cur[slot as 'neg' | 'pos'] : cur.keys;
      next[a.id] = { ...next[a.id], [slot]: [code, ...old.slice(1)] };
      settings.set({ bindings: next });
      audio.play('confirm');
    });
  };
  const cap = (a: ActionDef, slot: 'neg' | 'pos' | 'keys', codes: string[]) => <button type="button" className={'bind ' + (wait === a.id + slot ? 'wait' : '')} aria-label={T('Change key for {0}{1}', a.label, slot === 'neg' ? ' ' + a.negLabel : slot === 'pos' ? ' ' + a.posLabel : '')} onClick={() => bind(a, slot)}>{wait === a.id + slot ? T('Press a key') : codes.length ? codes.map(keyLabel).join(T(' or ')) : T('Not set')}</button>;
  return (
    <>
      <Handling />
      <Slide k="keySpeed" label={T('Key response')} min={2} max={14} step={0.5} fmt={(v) => dec(v, 1)} note={T('How fast a held key moves the stick to its stop. Lower is gentler.')} />
      <Check k="mouseYoke" label={T('Fly with the mouse')} note={T('The mouse is the stick: move it away from the middle of the screen. Hold a button to look around.')} />
      <hr />
      <p className="empty">{T('Select a key, then press the new one. Esc cancels.')}</p>
      <Bindings render={(a) => { const b = resolveBinding(a.id, ov); return b.kind === 'axis' ? <>{cap(a, 'neg', b.neg)} {cap(a, 'pos', b.pos)}</> : cap(a, 'keys', b.keys); }} />
    </>
  );
}

function Bindings({ render }: { render: (a: ActionDef) => ReactNode }) {
  return (
    <>
      {CTX.map(([c, l]) => (
        <div key={c}>
          <h2 className="part">{l}</h2>
          {(ACTIONS as readonly ActionDef[]).filter((a) => a.context === c).map((a) => <div className="opt still" key={a.id} onPointerEnter={() => info.set({ title: a.label, text: a.negLabel ? `${a.negLabel}, ${a.posLabel?.toLowerCase()}.` : '' })}><span className="k">{a.label}</span><span className="binds">{render(a)}</span></div>)}
        </div>
      ))}
    </>
  );
}

function Pad() {
  const st = useStore(input.pads.state, (s) => s), prof = useStore(settings, (s) => s.padProfiles), keys = useStore(settings, (s) => s.bindings), [wait, setWait] = useState<string | null>(null), P = st.active;
  useEffect(() => () => input.pads.captureInput(null), []);
  if (!P) return <><p className="empty">{T('No gamepad detected. Connect one by USB or Bluetooth, then press any button on it. Xbox, PlayStation and most standard gamepads work without a driver, menus included.')}</p><PadTuning /></>;
  const mine = prof[P.id] ?? {}, bind = (a: ActionDef, slot: 'padNeg' | 'padPos' | 'pad') => {
    setWait(a.id + slot);
    // The press that opened this capture must be released first
    setTimeout(() => input.pads.captureInput((code) => { setWait(null); const all = settings.get().padProfiles; settings.set({ padProfiles: { ...all, [P.id]: { ...all[P.id], [a.id]: { ...all[P.id]?.[a.id], [slot]: code } } } }); input.refreshBindings(); audio.play('confirm'); }), 250);
  };
  const cap = (a: ActionDef, slot: 'padNeg' | 'padPos' | 'pad', code: string | null) => <button type="button" className={'bind ' + (wait === a.id + slot ? 'wait' : '')} aria-label={T('Change button for {0}', a.label)} onClick={() => bind(a, slot)}>{wait === a.id + slot ? T('Press a button') : code ? <PadKey code={code} fam={P.family} size={28} /> : T('Not set')}</button>;
  return (
    <>
      {st.connected.length > 1 && <Step label={T('Active gamepad')} value={String(P.index)} options={st.connected.map((c) => ({ id: String(c.index), label: c.name }))} onChange={(i) => input.pads.selectPad(+i)} />}
      <div className="opt still"><span className="k">{P.name}</span><span className="v">{T('Connected')}</span></div>
      <div className="opt still"><span className="k">{T('Battery')}</span><span className="v">{P.battery ? `${Math.round(P.battery.level * 100)}%${P.battery.charging ? T(', charging') : ''}` : T('Not reported')}</span></div>
      <div className="opt still"><span className="k">{T('Mapping')}</span><span className="v">{Object.keys(mine).length ? T('Custom') : P.standard ? T('Standard') : T('Non-standard: check the buttons below')}</span></div>
      <PadGuide />
      <hr />
      <Go label={T('Test vibration')} tag={T('Test')} onClick={() => input.pads.rumble(0.7, 0.7, 350)} />
      <hr />
      <PadTuning />
      <Bindings render={(a) => { const b = { ...resolveBinding(a.id, keys), ...mine[a.id] } as Binding; return b.kind === 'axis' ? <>{cap(a, 'padNeg', b.padNeg)}{cap(a, 'padPos', b.padPos)}</> : cap(a, 'pad', b.pad); }} />
    </>
  );
}
/** How quickly the aircraft answers, whatever the device. */
const Handling = () => <Slide k="sensitivity" label={T('Aircraft response')} min={0.5} max={2} step={0.05} fmt={(v) => `${Math.round(v * 100)}%`} note={T('Multiplies roll, pitch and yaw rates. 100% is the natural handling of each aircraft.')} />;
function PadTuning() {
  return (
    <>
      <Handling />
      <Slide k="padDeadzone" label={T('Dead zone')} max={0.5} note={T('Small stick movements below this value are ignored.')} />
      <Slide k="padSensitivity" label={T('Sensitivity')} min={0.3} max={2} step={0.05} fmt={(v) => dec(v, 2)} />
      <Slide k="padCurve" label={T('Response curve')} note={T('Higher is softer around the centre.')} min={1} max={3} step={0.1} fmt={(v) => dec(v, 1)} />
      <Check k="vibration" label={T('Vibration')} />
    </>
  );
}
/** Live view of sticks and triggers after dead zone and curve. */
function Live() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let id = 0;
    const f = () => {
      id = requestAnimationFrame(f);
      const c = ref.current?.getContext('2d'), v = (k: string) => input.pads.value(k);
      if (!c) return;
      c.clearRect(0, 0, 420, 170);
      const stick = (x: number, a: number) => { c.strokeStyle = '#56626d'; c.lineWidth = 2; c.beginPath(); c.arc(x, 78, 58, 0, 7); c.stroke(); c.fillStyle = '#66b3ef'; c.beginPath(); c.arc(x + (v(`a${a}+`) - v(`a${a}-`)) * 46, 78 + (v(`a${a + 1}+`) - v(`a${a + 1}-`)) * 46, 13, 0, 7); c.fill(); };
      stick(70, 0);
      stick(210, 2);
      [6, 7].forEach((b, i) => { c.fillStyle = '#323c45'; c.fillRect(300 + i * 46, 20, 30, 116); const h = 116 * v('b' + b); c.fillStyle = '#ffad2f'; c.fillRect(300 + i * 46, 136 - h, 30, h); });
    };
    f();
    return () => cancelAnimationFrame(id);
  }, []);
  return <canvas ref={ref} width={420} height={170} style={{ width: '100%', maxWidth: 420 }} aria-label={T('Live stick and trigger positions')} />;
}
