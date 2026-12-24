import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { VehicleDef } from '../catalog';
import type { ModelBuilder } from '../models/common';
import type { Dims } from '../models/shapes';
import type { Deck } from './core/controls';
import { Lokele72 } from './atr72/Lokele72';
import { SideStickLiner } from './airbus/SideStickLiner';
import { LikasiN800 } from './n800/LikasiN800';
import { Moineau172 } from './light172/Moineau172';

/** Interactive cockpits by aircraft; the others keep the deck of the base game. */
export type CockpitFactory = (b: ModelBuilder, D: Dims, home: TransformNode, def: VehicleDef) => Deck;
export const COCKPITS: Record<string, CockpitFactory> = {
  trainer: (b, D, home, def) => new Moineau172(b, D, home, def),
  atr: (b, D, home, def) => new Lokele72(b, D, home, def),
  n800: (b, D, home, def) => new LikasiN800(b, D, home, def),
  narrow: (b, D, home, def) => new SideStickLiner(b, D, home, def),
  wide: (b, D, home, def) => new SideStickLiner(b, D, home, def),
};
