import { T } from '@/core/i18n';
import { live, tel } from '@/game/state';
import type { ActionId } from '@/input/bindings';
import { settings } from '@/settings/SettingsManager';

/** The one action the vehicle is waiting for right now, if any. Shown as a key and an icon, never as a sentence. */
export function need(): ActionId | null {
  const on = tel.engines.some((e) => e.running || e.starting);
  if (tel.onGround && !on) return 'engine';
  if (tel.onGround && tel.parkingBrake && tel.throttle > 0.25) return 'parkingBrake';
  if (live.warn.includes(T('GEAR'))) return 'gear';
  if (live.call && !settings.get().atcAuto) return 'radio';
  if (live.skip && tel.ap.on && live.phase === T('Cruise') && live.warp === 1) return 'skip';
  return null;
}
