import type { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { profile } from '@/settings/SettingsManager';

/**
 * Sends a picture painted once to the graphics card and lets go of its canvas, which would otherwise keep a second copy
 * in memory for as long as the texture lives. The game rebuilds everything when the graphics context is lost, so the
 * canvas is never needed again.
 */
export function settle<T extends DynamicTexture>(t: T, invertY = true): T {
  t.update(invertY);
  release(t);
  return t;
}
export function release(t: DynamicTexture) {
  const c = (t.getContext() as unknown as CanvasRenderingContext2D).canvas;
  c.width = c.height = 1;
}
/** Large painted sheets are drawn at half size on the devices that use the low quality level. */
export const sheetScale = () => (profile().level === 'low' ? 0.5 : 1);
