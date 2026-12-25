import type { Spot } from './spots';
import type { Scene } from '@babylonjs/core/scene';
import type { Materials } from '@/engine/Materials';
import type { QualityProfile } from '@/settings/SettingsManager';
import type { WorldId } from '@/core/types';
import type { GeoFrame } from '@/nav/geo';
import type { HeightGrid } from './Terrain';
import type { RoadNetwork } from './RoadNetwork';
import type { RoadField } from './RoadField';
import type { BuildingField } from './Buildings';
import type { Airport } from './Airport';
import type { ActorKind } from '@/traffic/actors';

export interface Solid {
  x: number;
  y: number;
  z: number;
  w: number;
  d: number;
  h: number;
  /** Width axis = (cos ang, sin ang) in x,z. */
  ang: number;
}
export interface WorldContext {
  scene: Scene;
  mats: Materials;
  q: QualityProfile;
  progress: (f: number, label: string) => void;
}
/** North-up picture of the whole environment for the map screen. */
export interface MapImage {
  src: string | HTMLCanvasElement;
  x0: number;
  z0: number;
  size: number;
}

/** Fixed street scenes of a city. */
export interface Scenes {
  cars: [ActorKind, number, number, number][];
  crowds: [number, number, number, number][];
  stops: [number, number][];
}

/** What gameplay needs from any environment. */
export interface World {
  readonly id: WorldId;
  readonly label: string;
  /** Ties local metres to latitude and longitude; y = 0 stands at frame.level metres above the sea. */
  readonly frame: GeoFrame;
  /** Half side of the square with real ground colliders, metres. */
  readonly half: number;
  readonly grid: HeightGrid | null;
  readonly airports: Airport[];
  readonly roads: RoadNetwork | null;
  readonly roadField: RoadField | null;
  readonly buildings: BuildingField | null;
  readonly attribution: string;
  readonly landmarks: { id: string; name: string; x: number; z: number }[];
  /** Every named place, best known first, for the titles in flight and the maps. */
  readonly spots?: Spot[];
  /** Traffic light positions from the map. */
  readonly signals: [number, number][];
  /** Fixed street scenes: parked vehicles (kind, x, z, heading), gatherings (x, z, radius, people) and bus stops. */
  readonly scenes?: Scenes;
  /** Extra solid volumes (landmarks, hangars). */
  readonly solids: Solid[];
  /** Playable radius around the origin; Infinity where the Earth goes on. */
  readonly extent: number;
  /** Traffic and pedestrian multiplier. */
  readonly density: number;
  readonly map: MapImage | null;
  /** Called when a chunk of raised road deck appears or disappears, for physics. */
  onDeck: ((key: number, mesh: { p: Float32Array; i: Uint32Array } | null) => void) | null;
  height(x: number, z: number): number;
  isWater(x: number, z: number): boolean;
  district(x: number, z: number): string;
  /** Streams content around the viewer; budget is main-thread milliseconds. */
  update(x: number, z: number, y: number, budgetMs: number): void;
  /** True when everything near the viewer is in place. */
  settled(): boolean;
  dispose(): void;
}
