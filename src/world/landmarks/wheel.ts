import type { Material } from '@babylonjs/core/Materials/material';
import { BoundingInfo } from '@babylonjs/core/Culling/boundingInfo';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import '@babylonjs/core/Meshes/thinInstanceMesh';
import type { Scene } from '@babylonjs/core/scene';
import { Kit, type V3 } from '@/engine/Geo';

const TAU = Math.PI * 2, PAINT = ['plastR', 'plastJ', 'plastB', 'plastV', 'plastO', 'parasolRose'];

/** Ferris wheel turning about its axle (local z) with cabins that stay upright. */
export function ferrisWheel(scene: Scene, mats: (n: string) => Material, x: number, y: number, z: number, r: number, head: number, cabins: number): Mesh[] {
  const root = new Mesh('wheel', scene), rim = new Mesh('wheelRim', scene, root), k = new Kit(), w = k.to('blanc'), out: Mesh[] = [root, rim];
  root.position.set(x, y, z);
  root.rotation.y = head;
  const at = (i: number, q: number, u: number): V3 => { const a = (i / cabins) * TAU; return [Math.cos(a) * q, Math.sin(a) * q, u]; };
  for (let i = 0; i < cabins; i++) {
    for (const u of [-1.1, 1.1]) {
      w.beam(at(i, r, u), at(i + 1, r, u), 0.24);
      w.beam(at(i, r - 2.4, u), at(i + 1, r - 2.4, u), 0.14);
      w.beam(at(i, r - 2.4, u), at(i + 1, r, u), 0.1);
      w.beam(at(i, 0.6, u * 1.5), at(i, r, u), 0.12);
    }
    w.beam(at(i, r, -1.1), at(i, r, 1.1), 0.16);
  }
  w.tube([[0, 0, -1.9], [0, 0, 1.9]], 1.1, 16);
  out.push(...k.build('wheel', scene, mats, rim));
  // Cabins are thin instances: one draw per colour, one for all the glass, one for all the hangers
  const pods: { m: Mesh; ids: number[]; buf: Float32Array }[] = [];
  const pod = (name: string, ids: number[], draw: (p: Kit) => void) => {
    const p = new Kit();
    draw(p);
    for (const m of p.build(name, scene, mats, root)) {
      const buf = new Float32Array(ids.length * 16);
      ids.forEach((_, q) => { buf[q * 16] = buf[q * 16 + 5] = buf[q * 16 + 10] = buf[q * 16 + 15] = 1; });
      m.thinInstanceSetBuffer('matrix', buf, 16, false);
      m.setBoundingInfo(new BoundingInfo(new Vector3(-r - 3, -r - 3, -3), new Vector3(r + 3, r + 3, 3)));
      m.doNotSyncBoundingInfo = true;
      pods.push({ m, ids, buf });
      out.push(m);
    }
  };
  const all = Array.from({ length: cabins }, (_, i) => i);
  PAINT.forEach((c, i) => pod('pod' + i, all.filter((q) => q % PAINT.length === i), (p) => { p.to(c).box(0, -2.5, 0, 1.7, 1, 1.5); p.to(c).box(0, -0.62, 0, 1.9, 0.18, 1.7); }));
  pod('podGlass', all, (p) => p.to('verre').box(0, -1.5, 0, 1.5, 0.9, 1.3));
  pod('podBar', all, (p) => p.to('blanc').box(0, -0.5, 0, 0.12, 0.6, 0.12));
  for (const m of out) { m.isPickable = false; if (m.getTotalVertices()) m.addLODLevel(3600, null); }
  let last = -1;
  const turn = () => {
    const now = performance.now() / 1000;
    if (last >= 0 && now - last < 0.03) return;
    last = now;
    const t = now * 0.055;
    rim.rotation.z = t;
    for (const p of pods) {
      p.ids.forEach((i, q) => { const a = (i / cabins) * TAU + t; p.buf[q * 16 + 12] = Math.cos(a) * r; p.buf[q * 16 + 13] = Math.sin(a) * r; });
      p.m.thinInstanceBufferUpdated('matrix');
    }
  };
  turn();
  const o = scene.onBeforeRenderObservable.add(() => { if (root.isEnabled()) turn(); });
  root.onDisposeObservable.addOnce(() => scene.onBeforeRenderObservable.remove(o));
  return out;
}
