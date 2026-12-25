import type { Scene } from '@babylonjs/core/scene';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { settle, sheetScale } from '@/engine/canvas';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';

export const SIGN_COLS = 4;
export const SIGN_ROWS = 16;

/** Painted shop fronts as seen along Kinshasa's avenues. All business names are invented. */
const NAMES: [string, string, string, string?][] = [
  ['ALIMENTATION LA GRÂCE', '#c8102e', '#ffffff', 'Boissons · Pain · Crédit'], ['PHARMACIE DE LA PAIX', '#0a7a3d', '#ffffff', 'Ouvert 24h/24'], ['CHEZ MAMAN NZINGA', '#f4c20d', '#5a1200', 'Malewa · Liboke · Pondu'], ['SALON LA BEAUTÉ', '#8e24aa', '#ffffff', 'Coiffure dames & messieurs'],
  ['QUINCAILLERIE BOPETO', '#0d47a1', '#ffd54f', 'Ciment · Tôles · Peinture'], ['CYBER LIBOTA', '#101820', '#4dd0e1', 'Photocopie · Internet'], ['NGANDA NA BISO', '#1b5e20', '#ffeb3b', 'Terrasse · Ambiance'], ['BOULANGERIE LUMIÈRE', '#fff3e0', '#bf360c', 'Pain chaud'],
  ['DÉPÔT MASANGA', '#b71c1c', '#fffde7', 'Gros et détail'], ['COUTURE ÉLÉGANCE', '#00695c', '#fff8e1', 'Pagnes · Costumes'], ['GARAGE MOKILI', '#263238', '#ff9800', 'Mécanique · Tôlerie'], ['LIBRAIRIE LISOLO', '#eceff1', '#0d47a1', 'Fournitures scolaires'],
  ['MONNAIE EXPRESS', '#ff6f00', '#ffffff', 'Envoi · Retrait'], ['STUDIO PHOTO KIN', '#212121', '#ffffff', 'Photos passeport'], ['BOUCHERIE MOTEMA', '#ffebee', '#b71c1c', 'Viande fraîche'], ['PRESSING ÉCLAIR', '#e3f2fd', '#01579b', 'Lavage · Repassage'],
  ['RESTAURANT LE FLEUVE', '#01579b', '#ffffff', 'Poisson braisé'], ['VULCANISATION PAPA JO', '#fdd835', '#212121', 'Pneus · Pression'], ['CLINIQUE BOLAMU', '#ffffff', '#c62828', 'Consultations'], ['ÉTS KISANGANI & FILS', '#3e2723', '#ffcc80', 'Import · Export'],
  ['ORANGERAIE FRUITS', '#ef6c00', '#ffffff', 'Jus naturels'], ['BAR LE RENDEZ-VOUS', '#4a148c', '#ffd740', 'Rumba tous les soirs'], ['MOULIN YA SIKA', '#fafafa', '#2e7d32', 'Maïs · Manioc'], ['ÉLECTRO MWINDA', '#004d40', '#fff176', 'Solaire · Batteries'],
  ['MAISON DES PAGNES', '#ad1457', '#fff59d', 'Wax · Super wax'], ['AGENCE NZELA', '#1565c0', '#ffffff', 'Voyages intérieurs'], ['BETON KIN', '#90a4ae', '#1a1a1a', 'Blocs · Pavés'], ['ÉCOLE BANA KIN', '#fff9c4', '#1a237e', 'Maternelle · Primaire'],
  ['SUPERETTE MALAMU', '#2e7d32', '#ffffff', 'Tout pour la maison'], ['OPTIQUE MISO', '#ffffff', '#283593', 'Lunettes · Examens'], ['DISCOTHÈQUE ÉTOILE', '#000000', '#ff4081', 'Musique · Vidéos'], ['MEUBLES LIKASI', '#5d4037', '#fff3e0', 'Salons · Lits'],
];

export function createSignTexture(scene: Scene): DynamicTexture {
  const W = 2048, H = 2048, cw = W / SIGN_COLS, ch = H / SIGN_ROWS;
  const q = sheetScale(), t = new DynamicTexture('signs', { width: W * q, height: H * q }, scene, true, Texture.TRILINEAR_SAMPLINGMODE);
  t.anisotropicFilteringLevel = 8;
  const c = t.getContext() as unknown as CanvasRenderingContext2D;
  c.scale(q, q);
  for (let k = 0; k < SIGN_COLS * SIGN_ROWS; k++) {
    const [name, bg, fg, sub] = NAMES[k % NAMES.length];
    const alt = k >= NAMES.length;
    const x = (k % SIGN_COLS) * cw, y = Math.floor(k / SIGN_COLS) * ch;
    c.fillStyle = alt ? fg : bg;
    c.fillRect(x, y, cw, ch);
    c.fillStyle = alt ? bg : fg;
    c.fillRect(x, y + ch - 7, cw, 7);
    if (k % 3 === 0) c.fillRect(x, y, cw, 5);
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    let fs = 50;
    c.font = `800 ${fs}px "Arial Narrow", Arial, sans-serif`;
    while (c.measureText(name).width > cw - 34 && fs > 20) c.font = `800 ${--fs}px "Arial Narrow", Arial, sans-serif`;
    c.fillText(name, x + cw / 2, y + ch * 0.42);
    if (sub) { c.font = `600 24px Arial, sans-serif`; c.fillText(sub, x + cw / 2, y + ch * 0.78); }
    // Sun-faded, dusty paint
    c.globalAlpha = 0.12;
    c.fillStyle = '#8a6a44';
    for (let i = 0; i < 26; i++) c.fillRect(x + ((k * 97 + i * 53) % cw), y + ((k * 31 + i * 71) % ch), 30 + ((i * 17) % 60), 2);
    c.globalAlpha = 1;
  }
  return settle(t);
}
