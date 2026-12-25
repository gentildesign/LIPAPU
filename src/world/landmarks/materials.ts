import { settle } from '@/engine/canvas';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import type { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { hex, type Materials } from '@/engine/Materials';
import { atmo } from '@/weather/atmosphere';
import { kinMaterial } from './kinMaterials';

export function landmarkMaterial(M: Materials, n: string): PBRMaterial {
  const tex = (key: string, color: string, t: string, rough: number, scale = 0.2) => M.pbr(key, color, rough, 0, (m) => { const x = M.texture(t).clone(); x.uScale = x.vScale = scale; m.albedoTexture = x; });
  switch (n) {
    case 'beton': return M.pbr('lBeton', '#a19885', 0.86);
    case 'betonClair': return M.pbr('lBetonClair', '#d3cdc1', 0.82);
    case 'sombre': return M.pbr('lSombre', '#59554f', 0.88);
    case 'fleche': return M.pbr('lFleche', '#ab9a7b', 0.86);
    case 'jaune': return M.pbr('lJaune', '#d6a23c', 0.72);
    case 'verre': return M.pbr('lVerre', '#141a1f', 0.08, 0.35, (m) => { m.emissiveColor = hex('#ffcf8a'); const s = M.scene; s.onBeforeRenderObservable.add(() => { m.emissiveIntensity = atmo.night * 0.16; }); });
    case 'metal': return M.pbr('lMetal', '#8e9297', 0.4, 0.85);
    case 'blanc': return M.pbr('lBlanc', '#e3e3e0', 0.45, 0.1);
    case 'dallage': return M.pbr('lDallage', '#c8c1b3', 0.85);
    case 'toit': return M.pbr('lToit', '#7d7872', 0.88);
    case 'mural': return M.pbr('lMural', '#2e8b3a', 0.6);
    case 'balise': return M.lamp('lBalise', '#ff2010', () => 2 + atmo.night * 4);
    case 'pelouse': return tex('lPelouse', '#b8d88a', 'grass', 0.95, 1);
    case 'eau': return M.pbr('lEau', '#173a40', 0.05);
    case 'fer': return M.pbr('lFer', '#1e2022', 0.5, 0.6);
    case 'tissu': return M.pbr('lTissu', '#efefef', 0.8, 0, (m) => { m.backFaceCulling = false; m.twoSidedLighting = true; });
    case 'flag': return M.pbr('lFlag', '#ffffff', 0.8, 0, (m) => { m.backFaceCulling = false; m.twoSidedLighting = true; m.albedoTexture = flagTexture(M); });
    case 'parasolB': return M.pbr('lParB', '#1e5cc0', 0.75);
    case 'parasolR': return M.pbr('lParR', '#c4302b', 0.75);
    case 'lampe': return M.lamp('lLampe', '#fff1d0', () => 0.1 + atmo.night * 6);
    case 'gradins': return M.pbr('lGradins', '#b4aea3', 0.9);
    case 'piste': return M.pbr('lPiste', '#a34a34', 0.9);
    case 'creme': return M.pbr('lCreme', '#e4d9bd', 0.8);
    case 'brique': return M.pbr('lBrique', '#b9826a', 0.9);
    case 'tuile': return M.pbr('lTuile', '#8d4632', 0.85);
    case 'tole': return M.pbr('lTole', '#9b9fa0', 0.5, 0.35);
    case 'pierre': return M.pbr('lPierre', '#d8cbb0', 0.86);
    case 'pierreS': return M.pbr('lPierreS', '#a99c84', 0.9);
    case 'ardoise': return M.pbr('lArdoise', '#565e68', 0.6, 0.15);
    case 'ferEiffel': return M.pbr('lFerEiffel', '#6e5440', 0.6, 0.25, (m) => { m.backFaceCulling = false; m.twoSidedLighting = true; m.emissiveColor = hex('#ffb04a'); M.scene.onBeforeRenderObservable.add(() => { m.emissiveIntensity = atmo.night * 0.34; }); });
    case 'verreBleu': return M.pbr('lVerreBleu', '#23404f', 0.08, 0.6, (m) => { m.emissiveColor = hex('#ffd9a0'); M.scene.onBeforeRenderObservable.add(() => { m.emissiveIntensity = atmo.night * 0.12; }); });
    case 'verreClair': return M.pbr('lVerreClair', '#5d7f8e', 0.1, 0.55, (m) => { m.emissiveColor = hex('#ffe2b4'); M.scene.onBeforeRenderObservable.add(() => { m.emissiveIntensity = atmo.night * 0.14; }); });
    case 'or': return M.pbr('lOr', '#d8a838', 0.28, 0.9);
    case 'vertCuivre': return M.pbr('lVertCuivre', '#3f7f66', 0.55, 0.1);
    case 'tuileVerte': return M.pbr('lTuileVerte', '#2f7d6d', 0.35, 0.05);
    case 'terre': return M.pbr('lTerre', '#a4593c', 0.85);
    case 'dome': return M.lamp('lDome', '#8fd0ff', () => 0.05 + atmo.night * 0.9);
    case 'domeV': return M.pbr('lDomeV', '#c8d4d8', 0.25, 0.2, (m) => { m.emissiveColor = hex('#9adcff'); M.scene.onBeforeRenderObservable.add(() => { m.emissiveIntensity = atmo.night * 0.7; }); });
    case 'facTour': return M.pbr('lFacTour', '#1d2a34', 0.2, 0.4, (m) => { m.emissiveColor = hex('#ffdca0'); M.scene.onBeforeRenderObservable.add(() => { m.emissiveIntensity = atmo.night * 0.2; }); });
    case 'rouge': return M.pbr('lRouge', '#a8241c', 0.55);
    case 'vert': return M.pbr('lVert', '#2f7a3d', 0.7);
    case 'lave': return M.pbr('lLave', '#2c2825', 0.95);
    case 'magma': return M.lamp('lMagma', '#ff4a10', () => 1.2 + atmo.night * 3);
    default: return kinMaterial(M, n) ?? M.pbr('lDef', '#999999', 0.8);
  }
}

/** Flag of the Democratic Republic of the Congo: sky blue, red diagonal edged in yellow, yellow star. */
export function flagTexture(M: Materials): DynamicTexture {
  const t = new DynamicTexture('flagRDC', { width: 384, height: 256 }, M.scene, true), c = t.getContext() as unknown as CanvasRenderingContext2D;
  c.fillStyle = '#007fff';
  c.fillRect(0, 0, 384, 256);
  for (const [w, col] of [[86, '#f7d618'], [56, '#ce1021']] as const) { c.strokeStyle = col; c.lineWidth = w; c.beginPath(); c.moveTo(-40, 283); c.lineTo(424, -27); c.stroke(); }
  c.fillStyle = '#f7d618';
  c.beginPath();
  for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + (i * Math.PI) / 5, r = i % 2 ? 17 : 44; c.lineTo(62 + r * Math.cos(a), 62 + r * Math.sin(a)); }
  c.fill();
  return settle(t);
}
