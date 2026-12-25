import type { V3 } from '@/engine/Geo';
import type { Dims } from './shapes';

/** Values the knobs of the autopilot panel turn. */
export type Knob = 'hdg' | 'alt' | 'spd' | 'vs';

/** Eye point of the pilot, from the shape of the nose. */
export function pilotEye(D: Dims): V3 {
  const { S, L, zN, nose } = D;
  if (S.windows === 'light') return S.engine === 'nose' ? [-0.27, 0.55, zN - L * 0.31] : [-0.31, 0.53, zN - L * 0.315];
  if (S.body) return [-0.4, 0.69, zN - L * 0.255];
  const z = zN - nose * 0.47, a = D.at(z);
  return [-Math.min(0.53, a.w * 0.34), a.y + a.h * 0.38, z];
}
