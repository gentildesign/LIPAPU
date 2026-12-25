import type { Palette } from '../core/Cockpit';

/** Colours and equipment that tell apart the aircraft sharing a family of flight deck. */
export interface LinerStyle {
  pal: Palette;
  /** Glareshield panels, overhead, pedestal and the units set in it. */
  glare: string;
  ovh: string;
  ped: string;
  unit: string;
  /** Large displays side by side, without a gap between them. */
  big?: boolean;
}
