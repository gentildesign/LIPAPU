import { useEffect, useState, type ReactNode } from 'react';
import { T } from '@/core/i18n';
import { useStore } from '@/core/store';
import { ACTIONS, padInputLabel, resolveBinding, type ActionDef, type ActionId, type Binding, type PadFamily } from '@/input/bindings';
import { input } from '@/input/InputManager';
import { settings } from '@/settings/SettingsManager';

/** Letters of an Xbox pad in their usual colours; pads of unknown make carry the same letters. */
const FACE: [string, string][] = [['A', '#7ac74f'], ['B', '#f0564a'], ['X', '#4da3f0'], ['Y', '#f7c033']];
const PS_COLOR = ['#8fb2f5', '#f47d84', '#e79bd0', '#54cdb2'];
/** Cross, circle, square and triangle, drawn around the origin. */
const psShape = (i: number, r: number, w: number) => {
  const p = { fill: 'none', stroke: PS_COLOR[i], strokeWidth: w, strokeLinejoin: 'round' as const, strokeLinecap: 'round' as const };
  if (i === 0) return <path d={`M${-r} ${-r}L${r} ${r}M${r} ${-r}L${-r} ${r}`} {...p} />;
  if (i === 1) return <circle r={r * 1.12} {...p} />;
  if (i === 2) return <rect x={-r} y={-r} width={r * 2} height={r * 2} {...p} />;
  return <path d={`M0 ${-r * 1.2}L${r * 1.18} ${r * 0.85}L${-r * 1.18} ${r * 0.85}Z`} {...p} />;
};
const letter = (s: string, size: number, fill = '#f4f6f7', y = 0) => <text x={0} y={y} fill={fill} fontSize={size} fontWeight={800} textAnchor="middle" dominantBaseline="central" fontFamily="Arial, sans-serif">{s}</text>;
const DARK = '#1b2127', RIM = '#8d99a4';
/** The arrows of a stick: one direction, or both of its axis when `sign` is left out. */
const arrows = (axis: number, sign?: string) => {
  const one = (a: number) => <path key={a} d="M0 -14.6L3.6 -10.4H-3.6Z" fill="#f4f6f7" transform={`rotate(${a})`} />;
  const A = axis % 2 ? [['-', 0], ['+', 180]] : [['-', 270], ['+', 90]];
  return A.filter(([s]) => !sign || s === sign).map(([, a]) => one(a as number));
};

/** One input drawn as it looks on the pad in the hands of the player, around the origin, about 32 units wide. */
export function padShape(code: string, fam: PadFamily): ReactNode {
  const ps = fam === 'playstation', stick = (s: string, extra?: ReactNode) => <><circle r={15.4} fill={DARK} stroke={RIM} strokeWidth={1.2} /><circle r={7.6} fill="#39434d" />{letter(s, 9.5)}{extra}</>;
  if (code[0] === 'a') { const n = parseInt(code.slice(1), 10); return n < 4 ? stick(n < 2 ? (ps ? 'L' : 'L') : 'R', arrows(n, /[+-]$/.exec(code)?.[0])) : letter(code, 12); }
  const i = +code.slice(1);
  if (i < 4) return <><circle r={15} fill={DARK} stroke={ps ? RIM : FACE[i][1]} strokeWidth={ps ? 1.2 : 1.8} />{ps ? psShape(i, 6.4, 2.5) : letter(FACE[i][0], 18, FACE[i][1])}</>;
  if (i < 6) return <><path d={i === 4 ? 'M-17 8V-1Q-17 -9 -8 -9H17V8Z' : 'M17 8V-1Q17 -9 8 -9H-17V8Z'} fill={DARK} stroke={RIM} strokeWidth={1.2} />{letter((i === 4 ? 'L' : 'R') + (ps ? '1' : 'B'), 12)}</>;
  if (i < 8) return <><path d={i === 6 ? 'M-13 14V-3Q-12 -14 1 -14H13V14Z' : 'M13 14V-3Q12 -14 -1 -14H-13V14Z'} fill={DARK} stroke={RIM} strokeWidth={1.2} />{letter((i === 6 ? 'L' : 'R') + (ps ? '2' : 'T'), 12, undefined, 2)}</>;
  if (i === 8) return ps ? <><rect x={-6} y={-12} width={12} height={24} rx={6} fill={DARK} stroke={RIM} strokeWidth={1.2} /><path d="M-2.4 -5.5V-1M0 -6.5V-1M2.4 -5.5V-1" stroke="#f4f6f7" strokeWidth={1.5} strokeLinecap="round" /></>
    : <><circle r={13.5} fill={DARK} stroke={RIM} strokeWidth={1.2} /><path d="M-6 -5.5H2V1.5H-6ZM-2 1.5V5.5H6V-1.5H2" fill="none" stroke="#f4f6f7" strokeWidth={1.7} strokeLinejoin="round" /></>;
  if (i === 9) return <>{ps ? <rect x={-7} y={-12} width={14} height={24} rx={7} fill={DARK} stroke={RIM} strokeWidth={1.2} /> : <circle r={13.5} fill={DARK} stroke={RIM} strokeWidth={1.2} />}<path d={ps ? 'M-3 -4H3M-3 0H3M-3 4H3' : 'M-5.5 -4.5H5.5M-5.5 0H5.5M-5.5 4.5H5.5'} stroke="#f4f6f7" strokeWidth={1.8} strokeLinecap="round" /></>;
  if (i < 12) return stick(i === 10 ? 'L' : 'R', <path d="M0 9.2V13.8M-3 11.6L0 14.6L3 11.6" fill="none" stroke="#ffad2f" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" />);
  if (i < 16) return <><path d="M-5 -14H5V-5H14V5H5V14H-5V5H-14V-5H-5Z" fill={DARK} stroke={RIM} strokeWidth={1.2} strokeLinejoin="round" /><path d="M-3.8 -12.8H3.8V-5L0 -1.2L-3.8 -5Z" fill="#f4f6f7" transform={`rotate(${[0, 180, 270, 90][i - 12]})`} /></>;
  return <><circle r={14} fill={DARK} stroke={RIM} strokeWidth={1.2} />{letter(ps ? 'PS' : '◎', 11)}</>;
}
export function PadKey({ code, fam, size = 26 }: { code: string | null; fam: PadFamily; size?: number }) {
  if (!code) return <kbd className="keycap">—</kbd>;
  // "a0" stands for a whole axis
  const l = /^a\d$/.test(code) ? (+code[1] < 2 ? T('Left stick') : T('Right stick')) : padInputLabel(code, fam);
  return <svg className="padkey" width={size} height={size} viewBox="-18 -18 36 36" role="img" aria-label={l}><title>{l}</title>{padShape(code, fam)}</svg>;
}

/** The inputs of an action for a pad; both halves of a stick are one drawing. */
export function padCodes(b: Binding): string[] {
  if (b.kind === 'button') return b.pad ? [b.pad] : [];
  const n = b.padNeg, p = b.padPos;
  if (n && p && n[0] === 'a' && n.slice(0, -1) === p.slice(0, -1)) return [n.slice(0, -1)];
  return [n, p].filter((q): q is string => !!q);
}

/** What each control does, in plain words, most useful first. */
const PLAIN: [ActionId, string, string?][] = [
  ['roll', T('Turn left or right')], ['pitch', T('Pull to climb, push to go down')], ['throttle', T('Less engine power'), T('More engine power')],
  ['yaw', T('Steer on the ground, left'), T('Steer on the ground, right')], ['gear', T('Wheels up or down')], ['flapsDown', T('Flaps out: slow flight, take-off, landing')], ['flapsUp', T('Flaps in')],
  ['camera', T('Change the view')], ['autopilot', T('Autopilot: the aircraft flies by itself')], ['radio', T('Talk to the tower')], ['wheelBrake', T('Brake on the ground')], ['spoilers', T('Air brakes')],
  ['afterburner', T('Full power at once')], ['parkingBrake', T('Parking brake')], ['engine', T('Start or stop the engines')], ['camX', T('Look around')], ['pause', T('Pause and menu')],
];
/** Places of the inputs on the drawing: [x, y, scale]. */
const AT: Record<'xbox' | 'playstation', Record<string, [number, number, number]>> = {
  xbox: { b0: [470, 168, 1], b1: [502, 137, 1], b2: [438, 137, 1], b3: [470, 106, 1], b4: [176, 48, 1.5], b5: [464, 48, 1.5], b6: [150, 6, 1.15], b7: [490, 6, 1.15], b8: [290, 137, 0.8], b9: [350, 137, 0.8], a0: [170, 137, 1.7], a2: [398, 222, 1.7], dpad: [242, 222, 1.8] },
  playstation: { b0: [482, 172, 1], b1: [514, 140, 1], b2: [450, 140, 1], b3: [482, 108, 1], b4: [158, 48, 1.5], b5: [482, 48, 1.5], b6: [140, 6, 1.15], b7: [500, 6, 1.15], b8: [212, 88, 0.8], b9: [428, 88, 0.8], a0: [240, 226, 1.7], a2: [400, 226, 1.7], dpad: [158, 140, 1.8] },
};
const BODY = {
  xbox: 'M170 62C215 52 260 66 320 66C380 66 425 52 470 62C540 72 566 150 588 250C602 318 588 352 552 352C514 352 486 292 446 280C410 270 230 270 194 280C154 292 126 352 88 352C52 352 38 318 52 250C74 150 100 72 170 62Z',
  playstation: 'M150 64C190 56 230 62 250 62H390C410 62 450 56 490 64C548 74 578 158 596 256C608 326 594 356 562 356C526 356 508 296 470 278C440 268 200 268 170 278C132 296 114 356 78 356C46 356 32 326 44 256C62 158 92 74 150 64Z',
};

/** Picture of the pad in use with the meaning of every button; what is pressed lights up and is explained. */
export function PadGuide() {
  const P = useStore(input.pads.state, (s) => s.active), prof = useStore(settings, (s) => s.padProfiles), keys = useStore(settings, (s) => s.bindings), [hot, setHot] = useState('');
  useEffect(() => {
    let id = 0, last = '';
    const f = () => {
      id = requestAnimationFrame(f);
      const on: string[] = [];
      for (let i = 0; i < 16; i++) if (input.pads.value('b' + i) > 0.25) on.push('b' + i);
      for (let a = 0; a < 4; a++) if (input.pads.value(`a${a}+`) > 0.35 || input.pads.value(`a${a}-`) > 0.35) on.push('a' + a);
      const k = on.join(' ');
      if (k !== last) { last = k; setHot(k); }
    };
    f();
    return () => cancelAnimationFrame(id);
  }, []);
  if (!P) return null;
  const fam: PadFamily = P.family, look = fam === 'playstation' ? 'playstation' : 'xbox', at = AT[look], lit = new Set(hot.split(' ').filter(Boolean)), mine = prof[P.id] ?? {};
  const rows = PLAIN.flatMap(([id, one, two]) => {
    const b = { ...resolveBinding(id, keys), ...mine[id] } as Binding, c = padCodes(b);
    return two && c.length === 2 ? [{ id: id + 0, code: c[0], text: one }, { id: id + 1, code: c[1], text: two }] : c.slice(0, 1).map((code) => ({ id, code, text: one }));
  });
  const ring = (k: string, r: number) => lit.has(k) && <circle r={r} fill="none" stroke="#ffad2f" strokeWidth={3.5} />;
  const press = rows.filter((r) => lit.has(r.code)), other = (ACTIONS as readonly ActionDef[]).filter((a) => !press.length && padCodes({ ...resolveBinding(a.id, keys), ...mine[a.id] } as Binding).some((c) => lit.has(c)));
  return (
    <div className="padguide">
      <svg viewBox="30 -18 580 384" role="img" aria-label={T('Drawing of the gamepad')}>
        <path d={BODY[look]} fill="#2a323a" stroke="#5a6671" strokeWidth={2} />
        {look === 'playstation' && <rect x={236} y={76} width={168} height={92} rx={12} fill="#343e48" stroke="#5a6671" strokeWidth={1.5} />}
        {Object.entries(at).map(([k, [x, y, s]]) => (
          <g key={k} transform={`translate(${x} ${y}) scale(${s})`}>
            {k === 'dpad' ? <>{padShape('b12', fam)}{[12, 13, 14, 15].map((i) => <g key={i}>{lit.has('b' + i) && <path d="M-3.8 -12.8H3.8V-5L0 -1.2L-3.8 -5Z" fill="#ffad2f" transform={`rotate(${[0, 180, 270, 90][i - 12]})`} />}</g>)}</>
              : k[0] === 'a' ? <><circle r={15.4} fill={DARK} stroke={RIM} strokeWidth={1.2} /><circle r={9.4} fill="#39434d" />{letter(k === 'a0' ? 'L' : 'R', 10)}{arrows(0)}{arrows(1)}{ring(k, 17)}{ring('a' + (+k[1] + 1), 17)}{ring(k === 'a0' ? 'b10' : 'b11', 17)}</>
                : <>{padShape(k, fam)}{ring(k, 17)}</>}
          </g>
        ))}
      </svg>
      <p className="padsay" aria-live="polite">{press.length ? press.map((r) => r.text).join(', ') : other.length ? other.map((a) => a.label).join(', ') : T('Press a button to see what it does')}</p>
      <ul>{rows.map((r) => <li key={r.id} className={lit.has(r.code) ? 'on' : ''}><PadKey code={r.code} fam={fam} size={30} /><span>{r.text}</span></li>)}</ul>
    </div>
  );
}
