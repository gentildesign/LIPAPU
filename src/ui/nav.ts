import { audio } from '@/audio/AudioManager';
import { ui } from '@/game/state';
import { input } from '@/input/InputManager';

const SEL = 'button:not(:disabled), input:not(:disabled), a[href]';

function visible(): HTMLElement[] {
  const root = document.querySelector('#root [data-modal]') ?? document.getElementById('root');
  return root ? [...root.querySelectorAll<HTMLElement>(SEL)].filter((e) => e.offsetParent !== null) : [];
}

/** Moves focus to the nearest control in a direction, for the D-pad, the left stick and the arrow keys. */
export function move(dx: number, dy: number) {
  const all = visible(), cur = document.activeElement as HTMLElement | null;
  if (!all.length) return;
  if (!cur || !all.includes(cur)) { (document.querySelector<HTMLElement>('#root [data-focus]') ?? all[0]).focus(); return; }
  // Rows with a choice of values change it with left and right
  if (cur.dataset.step !== undefined && dx) { cur.dispatchEvent(new CustomEvent('step', { detail: dx })); return; }
  if (cur instanceof HTMLInputElement && cur.type === 'range' && dx) {
    const step = (+cur.max - +cur.min) / 20, v = Math.min(+cur.max, Math.max(+cur.min, +cur.value + dx * step));
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(cur, String(v));
    cur.dispatchEvent(new Event('input', { bubbles: true }));
    return;
  }
  const a = cur.getBoundingClientRect();
  let best: HTMLElement | null = null, bs = 1e9;
  for (const e of all) {
    if (e === cur) continue;
    const b = e.getBoundingClientRect();
    // Distance between facing edges first, sideways offset second
    const ax = dx > 0 ? b.left - a.right : dx < 0 ? a.left - b.right : dy > 0 ? b.top - a.bottom : a.top - b.bottom;
    if (ax < -6) continue;
    const off = dx ? Math.max(0, b.top - a.bottom, a.top - b.bottom) + Math.abs((b.top + b.bottom - a.top - a.bottom) / 2) * 0.35 : Math.max(0, b.left - a.right, a.left - b.right) + Math.abs(b.left - a.left) * 0.12;
    const s = Math.max(0, ax) + off * 2.2;
    if (s < bs) { bs = s; best = e; }
  }
  if (best) { best.focus(); best.scrollIntoView({ block: 'nearest', inline: 'nearest' }); audio.play('hover'); }
}

let held = 0;
let next = 0;
/** Called every frame outside gameplay. */
export function menuFrame(dt: number) {
  const p = input.pads;
  if (!p.activeId) return;
  const dirs: [number, number, string, string][] = [[0, -1, 'b12', 'a1-'], [0, 1, 'b13', 'a1+'], [-1, 0, 'b14', 'a0-'], [1, 0, 'b15', 'a0+']];
  const d = dirs.find((q) => p.value(q[2]) > 0.5 || p.value(q[3]) > 0.55);
  if (d) {
    if (held === 0 || held > next) { move(d[0], d[1]); next = held === 0 ? 0.38 : held + 0.11; input.ui.set({ lastDevice: 'gamepad' }); }
    held += dt;
  } else held = 0;
  if (p.pressed('b0')) { const e = document.activeElement as HTMLElement | null; if (e && e !== document.body) e.click(); else move(0, 1); }
  if (p.pressed('b1')) window.dispatchEvent(new Event('ui-back'));
  if (p.pressed('b4')) window.dispatchEvent(new CustomEvent('ui-tab', { detail: -1 }));
  if (p.pressed('b5')) window.dispatchEvent(new CustomEvent('ui-tab', { detail: 1 }));
}

window.addEventListener('keydown', (e) => {
  if (ui.get().screen === 'playing') return;
  const t = e.target as HTMLElement;
  if ((e.code === 'KeyQ' || e.code === 'KeyE') && !e.repeat && !e.ctrlKey && !e.metaKey && !(t instanceof HTMLInputElement && t.type === 'text')) window.dispatchEvent(new CustomEvent('ui-tab', { detail: e.code === 'KeyQ' ? -1 : 1 }));
  const d = ({ ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] } as Record<string, [number, number]>)[e.key];
  if (!d || (t instanceof HTMLInputElement && (t.type === 'text' || (t.type === 'range' && d[0])))) return;
  e.preventDefault();
  move(d[0], d[1]);
});
