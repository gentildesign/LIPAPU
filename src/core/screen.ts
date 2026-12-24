/**
 * Phones and tablets always play sideways. Where the browser can lock the screen (Android), the game does it at the first touch.
 * Where it cannot (iPhone) and the device is held upright, styles.css turns the whole page by a quarter:
 * turned() is then true, and finger positions must be read along the axes of the page, not of the glass.
 */
const upright = matchMedia('(pointer: coarse) and (orientation: portrait)');
export const turned = () => upright.matches;
export const onTurn = (f: (on: boolean) => void) => { const g = () => f(upright.matches); upright.addEventListener('change', g); return () => upright.removeEventListener('change', g); };

const across = () => document.documentElement.clientWidth;
/** Position of a finger or of the mouse on the page. */
export const point = (e: { clientX: number; clientY: number }) => (turned() ? { x: e.clientY, y: across() - e.clientX } : { x: e.clientX, y: e.clientY });
/** Movement of a finger or of the mouse on the page. */
export const shift = (dx: number, dy: number): [number, number] => (turned() ? [dy, -dx] : [dx, dy]);
/** Place of an element on the page. */
export function box(el: Element) {
  const r = el.getBoundingClientRect(), w = across();
  return turned() ? { left: r.top, right: r.bottom, top: w - r.right, bottom: w - r.left, width: r.height, height: r.width } : { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height };
}

export const isPhone = () => matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 600;

/** Whole screen, locked sideways, when the browser allows it. Must be called from a touch. */
export async function takeScreen() {
  const el = document.documentElement, o = screen.orientation as (ScreenOrientation & { lock?: (o: string) => Promise<void> }) | undefined;
  try {
    if (!document.fullscreenElement) await el.requestFullscreen?.({ navigationUI: 'hide' });
    await o?.lock?.('landscape');
  } catch { /* the page turns by itself instead */ }
}
