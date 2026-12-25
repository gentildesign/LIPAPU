import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { VehicleDef } from '../catalog';
import type { ModelBuilder } from '../models/common';
import type { Dims } from '../models/shapes';
import type { Deck } from './core/controls';
import { Lokele72, TAN } from './atr72/Lokele72';
import { SideStickLiner, STICK_STYLES } from './airbus/SideStickLiner';
import { LikasiN800, YOKE_STYLES } from './n800/LikasiN800';
import { fitted } from './fit';
import { Moineau172 } from './light172/Moineau172';
import { FighterPit, type FighterFrame } from './fighter/FighterPit';

/** Interactive cockpits by aircraft: every aircraft has one. */
export type CockpitFactory = (b: ModelBuilder, D: Dims, home: TransformNode, def: VehicleDef) => Deck;
export const COCKPITS: Record<string, CockpitFactory> = {
  trainer: (b, D, home, def) => new Moineau172(b, D, home, def),
  twin: fitted('trainer', 1.04, (b, D, home, def) => new Moineau172(b, D, home, def)),
  utility: fitted('atr', 0.88, (b, D, home, def) => new Lokele72(b, D, home, def, TAN)),
  atr: (b, D, home, def) => new Lokele72(b, D, home, def),
  n800: (b, D, home, def) => new LikasiN800(b, D, home, def),
  narrow: (b, D, home, def) => new SideStickLiner(b, D, home, def),
  wide: (b, D, home, def) => new SideStickLiner(b, D, home, def),
  x900: (b, D, home, def) => new SideStickLiner(b, D, home, def, STICK_STYLES.x900),
  bizjet: fitted('narrow', 0.82, (b, D, home, def) => new SideStickLiner(b, D, home, def, STICK_STYLES.bizjet)),
  regional: fitted('n800', 0.92, (b, D, home, def) => new LikasiN800(b, D, home, def, YOKE_STYLES.regional)),
  d9: fitted('n800', 1.08, (b, D, home, def) => new LikasiN800(b, D, home, def, YOKE_STYLES.d9)),
  t300: fitted('n800', 1.1, (b, D, home, def) => new LikasiN800(b, D, home, def, YOKE_STYLES.t300)),
  cargo: fitted('n800', 1.1, (b, D, home, def) => new LikasiN800(b, D, home, def, YOKE_STYLES.cargo)),
};

/** Interactive cockpits of the demonstration jets: they take the canopy and the fuselage of the exterior model. */
export type FighterPitFactory = (b: ModelBuilder, home: TransformNode, def: VehicleDef, f: FighterFrame) => Deck;
export const FIGHTER_PITS: Record<string, FighterPitFactory> = {
  falcon: (b, home, def, f) => new FighterPit(b, home, def, f),
  raptor: (b, home, def, f) => new FighterPit(b, home, def, f),
  viper: (b, home, def, f) => new FighterPit(b, home, def, f),
};
