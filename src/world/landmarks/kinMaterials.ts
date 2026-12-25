import { settle, sheetScale } from '@/engine/canvas';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import type { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { hex, type Materials } from '@/engine/Materials';
import { atmo } from '@/weather/atmosphere';
import { posterTexture } from './posters';

/**
 * Surfaces of the Kinshasa landmarks taken from the KINSHASA 3D Blender add-on: façades with a grid of windows
 * that light up at night, perforated metal, the blue-grid paving of the Place de la Victoire and banded stone.
 * Textures are painted once on canvases; texture coordinates are in metres on the models.
 */

type C2 = CanvasRenderingContext2D;
const rnd = (seed: number) => () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;

function canvas(M: Materials, name: string, w: number, h: number) {
  const q = sheetScale(), t = new DynamicTexture(name, { width: w * q, height: h * q }, M.scene, true);
  t.wrapU = t.wrapV = 1;
  t.anisotropicFilteringLevel = 8;
  const c = t.getContext() as unknown as C2;
  c.scale(q, q);
  return { t, c };
}

/**
 * These surfaces belong to Kinshasa: their keys end with "@kinshasa", so the city frees them when it is left
 * (Materials.release), and their canvases and per-frame updates go with them.
 */
const TAG = '@kinshasa';
function own(M: Materials, m: PBRMaterial, tex: DynamicTexture[], tick?: () => void) {
  const o = tick ? M.scene.onBeforeRenderObservable.add(tick) : null;
  m.onDisposeObservable.addOnce(() => { for (const t of tex) t.dispose(); if (o) M.scene.onBeforeRenderObservable.remove(o); });
}

/** Grain: many faint lighter and darker specks. */
function grain(c: C2, w: number, h: number, r: () => number, n: number, a: number, size = 3) {
  for (let i = 0; i < n; i++) {
    c.fillStyle = r() < 0.5 ? `rgba(255,255,255,${a * r()})` : `rgba(0,0,0,${a * r()})`;
    c.fillRect(r() * w, r() * h, 1 + r() * size, 1 + r() * size);
  }
}

interface Facade {
  wall: string;
  dirt: string;
  glass: string;
  frame: string;
  /** Window width and height as fractions of a bay and of a storey; sill height as a fraction of a storey. */
  fu: number;
  fv: number;
  sill: number;
  /** Bay and storey in metres. */
  bay: number;
  floor: number;
  mullion?: boolean;
  /** Share of the openings lit at night, a third by default. */
  lit?: number;
  seed: number;
}

const BAYS = 4, FLOORS = 4, PX = 128;

/** Albedo, emission and roughness/metal maps of a façade tile of 4 bays by 4 storeys. */
function facade(M: Materials, key: string, o: Facade): PBRMaterial {
  return M.pbr(key + TAG, '#ffffff', 1, 1, (m) => {
    const W = BAYS * PX, H = FLOORS * PX, r = rnd(o.seed);
    const A = canvas(M, key + 'A', W, H), E = canvas(M, key + 'E', W, H), R = canvas(M, key + 'R', W, H);
    const a = A.c, e = E.c, q = R.c;
    a.fillStyle = o.wall;
    a.fillRect(0, 0, W, H);
    grain(a, W, H, r, 9000, 0.09);
    e.fillStyle = '#000';
    e.fillRect(0, 0, W, H);
    // green: roughness, blue: metal
    q.fillStyle = 'rgb(0,230,0)';
    q.fillRect(0, 0, W, H);
    for (let j = 0; j < FLOORS; j++)
      for (let i = 0; i < BAYS; i++) {
        const ww = o.fu * PX, wh = o.fv * PX, x = i * PX + (PX - ww) / 2, y = H - (j * PX + o.sill * PX + wh), f = Math.max(2, PX * 0.03);
        // rain streaks under the sill
        const g = a.createLinearGradient(0, y + wh, 0, y + wh + PX * 0.55);
        g.addColorStop(0, o.dirt + 'aa');
        g.addColorStop(1, o.dirt + '00');
        a.fillStyle = g;
        a.fillRect(x + ww * 0.1, y + wh, ww * 0.8, PX * 0.55);
        a.fillStyle = o.frame;
        a.fillRect(x - f, y - f, ww + 2 * f, wh + 2 * f);
        // glass reflects a lighter sky at the top
        const gl = a.createLinearGradient(0, y, 0, y + wh);
        gl.addColorStop(0, '#6f8796');
        gl.addColorStop(0.45, o.glass);
        gl.addColorStop(1, o.glass);
        a.fillStyle = gl;
        a.fillRect(x, y, ww, wh);
        // blinds or curtains in some rooms
        const blind = r();
        if (blind < 0.35) { a.fillStyle = blind < 0.15 ? 'rgba(214,204,180,0.85)' : 'rgba(150,140,120,0.7)'; a.fillRect(x, y, ww, wh * (0.25 + r() * 0.5)); }
        a.fillStyle = o.frame;
        if (o.mullion !== false && ww > PX * 0.3) a.fillRect(x + ww / 2 - f / 2, y, f, wh);
        a.fillRect(x, y + wh * 0.28, ww, f * 0.8);
        a.fillStyle = 'rgba(255,255,255,0.35)';
        a.fillRect(x - f * 1.5, y + wh + f, ww + 3 * f, f * 1.2);
        q.fillStyle = 'rgb(0,30,110)';
        q.fillRect(x, y, ww, wh);
        // about a third of the rooms are lit at night, some with cooler light
        const lit = r();
        if (lit < (o.lit ?? 0.36)) { e.fillStyle = lit < 0.08 ? '#bcd6ff' : lit < 0.2 ? '#ffd08c' : '#ffb867'; e.fillRect(x, y + (blind < 0.35 ? wh * 0.5 : 0), ww, blind < 0.35 ? wh * 0.5 : wh); }
      }
    for (const t of [A.t, E.t, R.t]) { t.uScale = 1 / (BAYS * o.bay); t.vScale = 1 / (FLOORS * o.floor); settle(t); }
    m.albedoTexture = A.t;
    m.emissiveTexture = E.t;
    m.emissiveColor = hex('#ffffff');
    m.metallicTexture = R.t;
    m.useRoughnessFromMetallicTextureGreen = true;
    m.useMetallnessFromMetallicTextureBlue = true;
    m.useRoughnessFromMetallicTextureAlpha = false;
    own(M, m, [A.t, E.t, R.t], () => { m.emissiveIntensity = atmo.night * 0.9; });
  });
}

/** Silver screen pierced with round holes in staggered rows (Kinshasa Mall). */
function perforated(M: Materials): PBRMaterial {
  return M.pbr('kPerf' + TAG, '#ffffff', 1, 1, (m) => {
    const S = 256, A = canvas(M, 'kPerfA', S, S), R = canvas(M, 'kPerfR', S, S), r = rnd(7);
    A.c.fillStyle = '#c9cdd0';
    A.c.fillRect(0, 0, S, S);
    grain(A.c, S, S, r, 1500, 0.05, 2);
    R.c.fillStyle = 'rgb(0,80,215)';
    R.c.fillRect(0, 0, S, S);
    const n = 8, p = S / n;
    for (let j = 0; j < n; j++)
      for (let i = 0; i <= n; i++) {
        const x = (i + (j % 2) * 0.5) * p, y = (j + 0.5) * p, rr = p * (0.22 + 0.08 * Math.sin(i * 0.9 + j * 0.5));
        for (const [c, col] of [[A.c, '#20262b'], [R.c, 'rgb(0,200,0)']] as const) { c.fillStyle = col; c.beginPath(); c.arc(x % S, y, rr, 0, Math.PI * 2); c.fill(); }
      }
    for (const t of [A.t, R.t]) { t.uScale = t.vScale = 1 / 2.4; settle(t); }
    m.albedoTexture = A.t;
    m.metallicTexture = R.t;
    m.useRoughnessFromMetallicTextureGreen = true;
    m.useMetallnessFromMetallicTextureBlue = true;
    m.useRoughnessFromMetallicTextureAlpha = false;
    own(M, m, [A.t, R.t]);
  });
}

/** Pale paving squares of 3 m edged with blue joints (Place de la Victoire). */
function blueGrid(M: Materials): PBRMaterial {
  return M.pbr('kGrid' + TAG, '#ffffff', 0.7, 0, (m) => {
    const S = 256, A = canvas(M, 'kGridA', S, S), r = rnd(11);
    A.c.fillStyle = '#d4cfc3';
    A.c.fillRect(0, 0, S, S);
    for (let i = 0; i < 24; i++) { A.c.fillStyle = `rgba(${r() < 0.5 ? '200,193,180' : '220,214,203'},0.5)`; A.c.fillRect(r() * S, r() * S, 30 + r() * 80, 30 + r() * 80); }
    grain(A.c, S, S, r, 4000, 0.08);
    A.c.strokeStyle = '#2e64b4';
    A.c.lineWidth = S * 0.06;
    A.c.strokeRect(0, 0, S, S);
    A.t.uScale = A.t.vScale = 1 / 3;
    settle(A.t);
    m.albedoTexture = A.t;
    own(M, m, [A.t]);
  });
}

/** Grey stone with a dark course every 2.2 m (the obelisk). */
function bandedStone(M: Materials): PBRMaterial {
  return M.pbr('kObel' + TAG, '#ffffff', 0.6, 0, (m) => {
    const S = 256, A = canvas(M, 'kObelA', S, S), r = rnd(5);
    A.c.fillStyle = '#9a978f';
    A.c.fillRect(0, 0, S, S);
    grain(A.c, S, S, r, 7000, 0.12, 4);
    A.c.fillStyle = '#4e4c49';
    A.c.fillRect(0, S * 0.82, S, S * 0.18);
    A.t.uScale = A.t.vScale = 1 / 2.2;
    settle(A.t);
    m.albedoTexture = A.t;
    own(M, m, [A.t]);
  });
}

/** Sheet-metal: vertical ribs every 20 cm, streaks of dust and a little rust near the edges. */
function ribbed(M: Materials, key: string, color: string): PBRMaterial {
  return M.pbr(key + TAG, '#ffffff', 0.55, 0.25, (m) => {
    const S = 256, A = canvas(M, key + 'A', S, S), r = rnd(key.length * 31 + color.charCodeAt(1));
    A.c.fillStyle = color;
    A.c.fillRect(0, 0, S, S);
    for (let i = 0; i < 10; i++) { const g = A.c.createLinearGradient((i * S) / 10, 0, ((i + 1) * S) / 10, 0); g.addColorStop(0, 'rgba(0,0,0,0.26)'); g.addColorStop(0.35, 'rgba(255,255,255,0.16)'); g.addColorStop(0.7, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,0.26)'); A.c.fillStyle = g; A.c.fillRect((i * S) / 10, 0, S / 10, S); }
    for (let i = 0; i < 26; i++) { A.c.fillStyle = `rgba(${r() < 0.4 ? '104,58,34' : '150,132,104'},${0.05 + r() * 0.13})`; A.c.fillRect(r() * S, r() * S, 4 + r() * 16, 30 + r() * 120); }
    grain(A.c, S, S, r, 1800, 0.1);
    A.t.uScale = A.t.vScale = 0.5;
    settle(A.t);
    m.albedoTexture = A.t;
    m.backFaceCulling = false;
    m.twoSidedLighting = true;
    own(M, m, [A.t]);
  });
}

/** Slabs, tiles, blocks or paving: a grid of `w` by `h` metres with dark joints and uneven tones. */
function panels(M: Materials, key: string, color: string, joint: string, w: number, h: number, rough = 0.85): PBRMaterial {
  return M.pbr(key + TAG, '#ffffff', rough, rough < 0.5 ? 0.4 : 0, (m) => {
    const S = 512, n = 6, A = canvas(M, key + 'A', S, S), r = rnd(key.length * 57 + 7), q = S / n;
    A.c.fillStyle = joint;
    A.c.fillRect(0, 0, S, S);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { A.c.fillStyle = color; A.c.fillRect(i * q + 2, j * q + 2, q - 4, q - 4); A.c.fillStyle = r() < 0.5 ? `rgba(0,0,0,${r() * 0.12})` : `rgba(255,255,255,${r() * 0.12})`; A.c.fillRect(i * q + 2, j * q + 2, q - 4, q - 4); }
    grain(A.c, S, S, r, 7000, 0.1);
    A.t.uScale = 1 / (n * w);
    A.t.vScale = 1 / (n * h);
    settle(A.t);
    m.albedoTexture = A.t;
    own(M, m, [A.t]);
  });
}

/** Beaten earth or wet concrete: soft dark stains over a base colour; `size` metres per repeat. */
function mottled(M: Materials, key: string, color: string, stain: string, rough: number, size: number): PBRMaterial {
  return M.pbr(key + TAG, '#ffffff', rough, 0, (m) => {
    const S = 512, A = canvas(M, key + 'A', S, S), r = rnd(key.length * 91 + 3);
    A.c.fillStyle = color;
    A.c.fillRect(0, 0, S, S);
    for (let i = 0; i < 44; i++) { const x = r() * S, y = r() * S, R = 20 + r() * 80; for (const [ox, oy] of [[0, 0], [S, 0], [-S, 0], [0, S], [0, -S]]) { const g = A.c.createRadialGradient(x + ox, y + oy, 1, x + ox, y + oy, R); g.addColorStop(0, stain + '55'); g.addColorStop(1, stain + '00'); A.c.fillStyle = g; A.c.fillRect(x + ox - R, y + oy - R, 2 * R, 2 * R); } }
    grain(A.c, S, S, r, 9000, 0.14, 4);
    A.t.uScale = A.t.vScale = 1 / size;
    settle(A.t);
    m.albedoTexture = A.t;
    own(M, m, [A.t]);
  });
}

/** Sheet of invented advertisements, lit at night. */
function posters(M: Materials): PBRMaterial {
  return M.pbr('kAffiches' + TAG, '#ffffff', 0.6, 0, (m) => {
    const t = posterTexture(M);
    m.albedoTexture = t;
    m.emissiveTexture = t;
    m.emissiveColor = hex('#ffffff');
    own(M, m, [t], () => { m.emissiveIntensity = 0.06 + atmo.night * 0.6; });
  });
}

/** Materials of the Kinshasa landmarks, or null for a name they do not define. */
export function kinMaterial(M: Materials, n: string): PBRMaterial | null {
  switch (n) {
    case 'facOcre': return facade(M, 'kFacOcre', { wall: '#c68d4e', dirt: '#8a6a48', glass: '#1d2a33', frame: '#a8773f', fu: 0.36, fv: 0.36, sill: 0.3, bay: 2.3, floor: 3.6, mullion: false, seed: 3 });
    case 'facBeige': return facade(M, 'kFacBeige', { wall: '#d8c7a4', dirt: '#8d7c5e', glass: '#2b3a44', frame: '#bfae8c', fu: 0.42, fv: 0.7, sill: 0.18, bay: 1.8, floor: 4, seed: 5 });
    case 'facTurq': return facade(M, 'kFacTurq', { wall: '#5fc3b4', dirt: '#5d7d72', glass: '#26343a', frame: '#f1f1ea', fu: 0.5, fv: 0.45, sill: 0.28, bay: 3, floor: 3.6, seed: 9 });
    case 'facVerre': return facade(M, 'kFacVerre', { wall: '#3c4349', dirt: '#2a2f33', glass: '#25323b', frame: '#59626a', fu: 0.9, fv: 0.84, sill: 0.08, bay: 1.15, floor: 3.4, mullion: false, seed: 17 });
    case 'facSocle': return facade(M, 'kFacSocle', { wall: '#c9c2b4', dirt: '#8c8476', glass: '#1c252c', frame: '#5d6166', fu: 0.86, fv: 0.62, sill: 0.08, bay: 4, floor: 4.15, seed: 13 });
    case 'ocre': return M.pbr('kOcre', '#bd8247', 0.85);
    case 'grisVert': return M.pbr('kGrisVert', '#4b5751', 0.8);
    case 'auvent': return M.pbr('kAuvent', '#c99355', 0.7, 0, (m) => { m.backFaceCulling = false; m.twoSidedLighting = true; });
    case 'ailettes': return M.pbr('kAilettes', '#e9e7e1', 0.55);
    case 'dalles': return M.pbr('kDalles', '#b9b7b0', 0.8);
    case 'couronne': return M.pbr('kCouronne', '#d9d8d3', 0.6);
    case 'sombreVerre': return M.pbr('kSombreVerre', '#3a3f44', 0.4, 0.3);
    case 'bronze': return M.pbr('kBronze', '#5a4630', 0.38, 0.85);
    case 'granit': return M.pbr('kGranit', '#1b1b1d', 0.25);
    case 'plateforme': return M.pbr('kPlateforme', '#3d3c3a', 0.8);
    case 'perfore': return perforated(M);
    case 'grille': return blueGrid(M);
    case 'obelisque': return bandedStone(M);
    case 'toleBrune': return M.pbr('kToleBrune' + TAG, '#8c4a32', 0.7, 0.2, (m) => { const t = M.texture('iron').clone(); t.uScale = t.vScale = 0.22; m.albedoTexture = t; m.onDisposeObservable.addOnce(() => t.dispose()); });
    case 'blancMat': return M.pbr('kBlancMat', '#e8e6e0', 0.75);
    case 'cfkAilettes': return M.pbr('kCfkAil', '#ece3cf', 0.55);
    case 'facOnatra': return facade(M, 'kFacOnatra', { wall: '#e0d0a6', dirt: '#8e7c58', glass: '#2c3a42', frame: '#cbb98e', fu: 0.44, fv: 0.56, sill: 0.24, bay: 2.4, floor: 3.6, mullion: false, seed: 21 });
    case 'facCulturel': return facade(M, 'kFacCulturel', { wall: '#b98f66', dirt: '#6e5236', glass: '#2a2622', frame: '#8d6845', fu: 0.7, fv: 0.8, sill: 0.06, bay: 4.2, floor: 4.6, seed: 23 });
    case 'facCrown': return facade(M, 'kFacCrown', { wall: '#a7a197', dirt: '#6f6a62', glass: '#26323a', frame: '#8b867d', fu: 0.94, fv: 0.6, sill: 0.22, bay: 1.6, floor: 3.65, mullion: false, seed: 27 });
    case 'facCrownBas': return facade(M, 'kFacCrownB', { wall: '#dccaa0', dirt: '#97845c', glass: '#24303a', frame: '#c3b088', fu: 0.5, fv: 0.62, sill: 0.16, bay: 3.2, floor: 4.5, seed: 29 });
    // Official buildings: long bands of windows, tall bays between pilasters, perforated screens against the sun
    case 'facMinistere': return facade(M, 'kFacMinistere', { wall: '#e6e1d3', dirt: '#8f8877', glass: '#2a3842', frame: '#a9aca8', fu: 0.86, fv: 0.5, sill: 0.3, bay: 3.2, floor: 3.4, seed: 41 });
    case 'facAdmin': return facade(M, 'kFacAdmin', { wall: '#d9c69c', dirt: '#8d7a53', glass: '#2b3438', frame: '#f1ead6', fu: 0.52, fv: 0.5, sill: 0.28, bay: 2.6, floor: 3.4, seed: 43 });
    case 'facGris': return facade(M, 'kFacGris', { wall: '#b7b3a8', dirt: '#6f6b61', glass: '#25313a', frame: '#7d8284', fu: 0.8, fv: 0.56, sill: 0.24, bay: 2.8, floor: 3.4, mullion: false, seed: 47 });
    case 'facBleu': return facade(M, 'kFacBleu', { wall: '#dfe3e2', dirt: '#8b908e', glass: '#1f4a68', frame: '#c3cacc', fu: 0.92, fv: 0.62, sill: 0.2, bay: 2.4, floor: 3.4, seed: 53 });
    case 'facPalais': return facade(M, 'kFacPalais', { wall: '#ece5d3', dirt: '#a79c84', glass: '#2d3437', frame: '#d5ccb8', fu: 0.66, fv: 0.84, sill: 0.07, bay: 3.4, floor: 6.4, seed: 59 });
    case 'facPalaisBas': return facade(M, 'kFacPalaisB', { wall: '#ddd4bf', dirt: '#9c917a', glass: '#23292c', frame: '#c9bfa9', fu: 0.7, fv: 0.7, sill: 0.08, bay: 3.4, floor: 4.2, seed: 61 });
    case 'facClaustra': return facade(M, 'kFacClaustra', { wall: '#cfc9ba', dirt: '#8d8778', glass: '#4a463e', frame: '#c4beae', fu: 0.56, fv: 0.56, sill: 0.22, bay: 0.62, floor: 0.62, mullion: false, lit: 0.05, seed: 67 });
    case 'facAjour': return facade(M, 'kFacAjour', { wall: '#a06a4c', dirt: '#7c4a33', glass: '#35211a', frame: '#935c40', fu: 0.5, fv: 0.52, sill: 0.24, bay: 0.72, floor: 0.72, mullion: false, lit: 0.07, seed: 71 });
    case 'facCaserne': return facade(M, 'kFacCaserne', { wall: '#d3c08d', dirt: '#8c7748', glass: '#2a2f2c', frame: '#4f6b4a', fu: 0.34, fv: 0.4, sill: 0.34, bay: 3, floor: 3.2, seed: 73 });
    case 'buis': return M.pbr('kBuis', '#34602c', 0.95);
    case 'marbreRose': return M.pbr('kMarbreRose', '#a98176', 0.55);
    case 'champignon': return M.pbr('kChampignon', '#b9b4a8', 0.9);
    case 'esplanade': return M.pbr('kEsplanade', '#aba498', 0.92);
    case 'bronzeClair': return M.pbr('kBronzeClair', '#6d6a63', 0.45, 0.55);
    case 'coupole': return M.pbr('kCoupole', '#aaa593', 0.7);
    case 'argile': return M.pbr('kArgile', '#93604a', 0.92);
    case 'briqueSol': return M.pbr('kBriqueSol', '#8a6156', 0.94);
    case 'facCreme': return facade(M, 'kFacCreme', { wall: '#e0c98f', dirt: '#a08a58', glass: '#2b343a', frame: '#f0e6c8', fu: 0.46, fv: 0.46, sill: 0.28, bay: 2.9, floor: 3.1, seed: 33 });
    case 'betonBrut': return M.pbr('kBetonBrut', '#a59c88', 0.92);
    case 'dalleSale': return mottled(M, 'kDalle', '#8d8779', '#4c483f', 0.95, 24);
    case 'toitSale': return mottled(M, 'kToitS', '#a7a297', '#6f6a5f', 0.95, 30);
    case 'paveClair': return panels(M, 'kPaveClair', '#b7ae9e', '#8f8676', 0.6, 0.6);
    case 'bitume': return mottled(M, 'kBitume', '#4a4845', '#2f2d2b', 0.95, 22);
    case 'terreBattue': return mottled(M, 'kTerreB', '#a9865c', '#8a6a46', 0.97, 18);
    case 'panneauBeton': return panels(M, 'kPanneau', '#cfc8b8', '#a79f8e', 5.2, 4.4);
    case 'carreaux': return panels(M, 'kCarreaux', '#a9acac', '#85898a', 1.8, 1.2);
    case 'parpaing': return panels(M, 'kParpaing', '#a8a196', '#87817a', 0.42, 0.21);
    case 'paveRose': return panels(M, 'kPaveRose', '#b98f7e', '#96705f', 0.5, 0.5);
    case 'paveMauve': return panels(M, 'kPaveMauve', '#8b7779', '#705e62', 0.4, 0.4);
    case 'solaire': return panels(M, 'kSolaire', '#1a2444', '#8e98ab', 1.05, 0.55, 0.25);
    case 'bacheBleue': return ribbed(M, 'kBacheB', '#1f4fb4');
    case 'bacheGrise': return ribbed(M, 'kBacheG', '#9aa1a6');
    case 'toleBleue': return ribbed(M, 'kToleB', '#2a72c4');
    case 'toleRouge': return ribbed(M, 'kToleR', '#b8463e');
    case 'toleVerte': return ribbed(M, 'kToleV', '#2f9a68');
    case 'toleOrange': return ribbed(M, 'kToleO', '#e07a24');
    case 'contO': return ribbed(M, 'kContO', '#c9541d');
    case 'contB': return ribbed(M, 'kContB', '#1f5296');
    case 'contV': return ribbed(M, 'kContV', '#2d7d54');
    case 'contR': return ribbed(M, 'kContR', '#96281f');
    case 'contG': return ribbed(M, 'kContG', '#7d8387');
    case 'orange': return M.pbr('kOrange', '#de7a20', 0.55);
    case 'orangeF': return M.pbr('kOrangeF', '#c4620f', 0.6);
    case 'ocreBrun': return M.pbr('kOcreBrun', '#8a5f3d', 0.8);
    case 'jauneOcre': return M.pbr('kJauneOcre', '#b98a1e', 0.6);
    case 'pierreG': return M.pbr('kPierreG', '#8f8d88', 0.8);
    case 'rouille': return M.pbr('kRouille', '#6b3a22', 0.9);
    case 'bois': return M.pbr('kBois', '#6e4d31', 0.9);
    case 'violet': return M.pbr('kViolet', '#6b2c8c', 0.5);
    case 'grueJaune': return M.pbr('kGrueJ', '#dba414', 0.5, 0.2);
    case 'grueRouge': return M.pbr('kGrueR', '#c22f26', 0.5, 0.2);
    case 'plastB': return M.pbr('kPlastB', '#1f66b8', 0.55);
    case 'plastR': return M.pbr('kPlastR', '#c5362c', 0.55);
    case 'plastJ': return M.pbr('kPlastJ', '#e3b21f', 0.55);
    case 'plastV': return M.pbr('kPlastV', '#2f8f4e', 0.55);
    case 'plastO': return M.pbr('kPlastO', '#dd6f22', 0.55);
    case 'parasolJ': return M.pbr('kParJ', '#e8c02a', 0.75);
    case 'parasolV': return M.pbr('kParV', '#2f9b57', 0.75);
    case 'parasolO': return M.pbr('kParO', '#e5762a', 0.75);
    case 'parasolRose': return M.pbr('kParP', '#d9578f', 0.75);
    case 'affiches': case 'enseigne': return posters(M);
    default: return null;
  }
}
