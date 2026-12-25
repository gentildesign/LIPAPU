import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { vehicleById, type VehicleDef } from '../catalog';
import type { ModelBuilder } from '../models/common';
import { pilotEye } from '../models/deck';
import { dimsOf, type Dims } from '../models/shapes';
import type { Deck } from './core/controls';

/**
 * Carries a cockpit laid out for one aircraft into another of the same family: same shell, closed on every side, moved
 * so that the pilot's eyes land on the eye point of the new aircraft, and resized to the room there is in its nose.
 * The hull of the outside model is hidden from the inside, so the shell never has to meet it.
 */
export function fitted(from: string, size: number, make: (b: ModelBuilder, D: Dims, home: TransformNode, def: VehicleDef) => Deck) {
  return (b: ModelBuilder, D: Dims, home: TransformNode, def: VehicleDef): Deck => {
    const node = new TransformNode('cockpitFit', b.scene), deck = make(b, dimsOf(from, vehicleById(from).spec), node, def);
    const to = pilotEye(D), at = deck.views[0].eye, y = to[1] - at[1] * size, z = to[2] - at[2] * size;
    node.parent = home;
    node.scaling.setAll(size);
    node.position.set(0, y, z);
    for (const v of deck.views) v.eye = [v.eye[0] * size, v.eye[1] * size + y, v.eye[2] * size + z];
    return deck;
  };
}
