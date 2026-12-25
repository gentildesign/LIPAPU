import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { settle, sheetScale } from '@/engine/canvas';
import type { Materials } from '@/engine/Materials';

/**
 * Advertising seen along the boulevards of Kinshasa. Every brand, product and slogan here is invented for the game;
 * the last strip is the sign of the airport.
 */
interface Ad { bg: [string, string]; title: string; line: string; foot: string; ink: string; mark: string; art: 'bottle' | 'phone' | 'plane' | 'fruit' | 'soap' | 'radio' | 'house' | 'book' }
const ADS: Ad[] = [
  { bg: ['#0a3f9c', '#1fa4e8'], title: 'MBOTE COLA', line: 'Esengo na mpiko !', foot: 'Bien frais, partout à Kin', ink: '#ffffff', mark: '#e0202c', art: 'bottle' },
  { bg: ['#ffd21a', '#f4a800'], title: 'SOLOLA 5G', line: 'Appelez toute la famille', foot: 'Crédit dès 500 FC', ink: '#1b1b1b', mark: '#0f5fb8', art: 'phone' },
  { bg: ['#d9163a', '#7c0a2b'], title: 'JUS MANGA', line: '100 % fruits du Bandundu', foot: 'Sans sucre ajouté', ink: '#fff3d6', mark: '#ffb01f', art: 'fruit' },
  { bg: ['#f4f7fb', '#bfe3f7'], title: 'SAVON PEMBE', line: 'Le linge plus blanc', foot: 'Fabriqué à Limete', ink: '#0b3b7a', mark: '#2aa84a', art: 'soap' },
  { bg: ['#06245c', '#1a63c7'], title: 'KONGO AIRWAYS', line: 'Kinshasa – Paris sans escale', foot: 'Envolez-vous !', ink: '#ffffff', mark: '#f6cf2b', art: 'plane' },
  { bg: ['#0b7a3b', '#5fc04d'], title: 'BANQUE LIKUTA', line: 'Votre maison commence ici', foot: 'Agences dans 24 communes', ink: '#ffffff', mark: '#ffe04a', art: 'house' },
  { bg: ['#6a1b9a', '#d0338b'], title: 'LISOLO FM 99', line: 'La voix de la capitale', foot: 'Rumba · Infos · Sport', ink: '#ffffff', mark: '#ffd23f', art: 'radio' },
  { bg: ['#f26a1b', '#ffc23d'], title: 'RENTRÉE BOYEBI', line: 'Cahiers, sacs, uniformes', foot: 'Grand marché, stand 14', ink: '#2a1204', mark: '#103d8f', art: 'book' },
];
const S = 512, SIGN = 128;

export const POSTERS = {
  /** Texture rectangle of an advertisement: 0–3 upright, 4–7 wide. */
  cell(i: number): [number, number, number, number] { const c = ((i % 8) + 8) % 8, x = c % 4, y = Math.floor(c / 4), H = 2 * S + SIGN; return [x / 4 + 0.001, 1 - ((y + 1) * S - 1) / H, (x + 1) / 4 - 0.001, 1 - (y * S + 1) / H]; },
  wide: (i: number) => ((i % 8) + 8) % 8 > 3,
  next: (i: number) => { const c = ((i % 8) + 8) % 8; return c > 3 ? 4 + ((c + 1) % 4) : (c + 1) % 4; },
  sign: [0, 0.002, 1, SIGN / (2 * S + SIGN) - 0.002] as [number, number, number, number],
};

let sheet: DynamicTexture | null = null;
/** Paints the sheet once; every billboard and flyover shares it until the city frees it. */
export function posterTexture(M: Materials): DynamicTexture {
  if (sheet && sheet.getScene() === M.scene) return sheet;
  const q = sheetScale(), t = (sheet = new DynamicTexture('posters', { width: 4 * S * q, height: (2 * S + SIGN) * q }, M.scene, true)), c = t.getContext() as unknown as CanvasRenderingContext2D;
  t.onDisposeObservable.addOnce(() => { if (sheet === t) sheet = null; });
  c.scale(q, q);
  t.anisotropicFilteringLevel = 8;
  ADS.forEach((a, i) => {
    const wide = i > 3, w = wide ? 1200 : 384, h = 512;
    c.save();
    c.beginPath(); c.rect((i % 4) * S, Math.floor(i / 4) * S, S, S); c.clip();
    c.translate((i % 4) * S, Math.floor(i / 4) * S);
    c.scale(S / w, S / h);
    const g = c.createLinearGradient(0, 0, w, h);
    g.addColorStop(0, a.bg[0]); g.addColorStop(1, a.bg[1]);
    c.fillStyle = g; c.fillRect(0, 0, w, h);
    c.globalAlpha = 0.16; c.fillStyle = '#ffffff';
    for (let k = 0; k < 5; k++) { c.beginPath(); c.arc(w * (0.15 + k * 0.22), h * (0.9 - (k % 2) * 0.7), h * (0.18 + k * 0.05), 0, 7); c.fill(); }
    c.globalAlpha = 1;
    const ax = wide ? w * 0.83 : w / 2, ay = wide ? h * 0.52 : h * 0.55, k = wide ? 1.15 : 1;
    art(c, a, ax, ay, k);
    c.fillStyle = a.ink; c.textAlign = wide ? 'left' : 'center'; c.textBaseline = 'alphabetic';
    const fit = (s: string, size: number, x: number, y: number, max: number, font = '900') => { let z = size; do c.font = `${font} ${z}px Arial, sans-serif`; while (c.measureText(s).width > max && (z -= 2) > 10); c.fillText(s, x, y); };
    if (wide) { fit(a.title, 132, 50, 190, 760); fit(a.line, 66, 54, 300, 740, '700'); c.fillStyle = a.mark; c.fillRect(0, 400, w, 112); c.fillStyle = '#ffffff'; fit(a.foot, 58, 54, 476, 1000, '700'); }
    else { fit(a.title, 70, w / 2, 78, 350); fit(a.line, 34, w / 2, 124, 340, '700'); c.fillStyle = a.mark; c.fillRect(0, 448, w, 64); c.fillStyle = '#ffffff'; fit(a.foot, 30, w / 2, 490, 350, '700'); }
    c.restore();
  });
  c.fillStyle = '#e2781c'; c.fillRect(0, 2 * S, 4 * S, SIGN);
  c.fillStyle = '#ffffff'; c.font = '900 92px Arial, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
  c.fillText("AÉROPORT INTERNATIONAL DE N'DJILI", 2 * S, 2 * S + SIGN / 2 + 4, 4 * S - 60);
  return settle(t);
}

function art(c: CanvasRenderingContext2D, a: Ad, x: number, y: number, k: number) {
  c.save(); c.translate(x, y); c.scale(k, k);
  const rr = (x0: number, y0: number, w: number, h: number, r: number) => { c.beginPath(); c.roundRect(x0, y0, w, h, r); c.fill(); };
  switch (a.art) {
    case 'bottle': c.fillStyle = '#8f0f1c'; rr(-44, -60, 88, 200, 26); rr(-18, -120, 36, 80, 8); c.fillStyle = '#ffffff'; rr(-22, -136, 44, 24, 6); c.fillStyle = a.mark; rr(-46, 0, 92, 60, 4); c.fillStyle = '#fff'; c.font = '900 26px Arial'; c.textAlign = 'center'; c.fillText('MBOTE', 0, 40); c.globalAlpha = 0.35; rr(-32, -44, 14, 170, 7); break;
    case 'phone': c.fillStyle = '#16181c'; rr(-66, -110, 132, 240, 22); c.fillStyle = '#39b6ff'; rr(-56, -92, 112, 200, 8); c.fillStyle = '#ffffff'; c.beginPath(); c.arc(0, -10, 34, 0, 7); c.fill(); c.fillStyle = a.mark; c.font = '900 40px Arial'; c.textAlign = 'center'; c.fillText('5G', 0, 5); break;
    case 'fruit': for (const [px, py, r] of [[-46, 20, 62], [42, 30, 58], [0, -40, 60]]) { const g = c.createRadialGradient(px - 20, py - 24, 8, px, py, r); g.addColorStop(0, '#ffe27a'); g.addColorStop(0.7, '#ffa21f'); g.addColorStop(1, '#d8452a'); c.fillStyle = g; c.beginPath(); c.ellipse(px, py, r, r * 0.86, 0.5, 0, 7); c.fill(); } c.fillStyle = '#2f9e44'; c.beginPath(); c.ellipse(26, -104, 44, 15, -0.5, 0, 7); c.fill(); break;
    case 'soap': c.fillStyle = '#ffffff'; rr(-90, -30, 180, 100, 24); c.strokeStyle = a.mark; c.lineWidth = 8; c.strokeRect(-70, -8, 140, 56); c.fillStyle = '#ffffff'; for (let i = 0; i < 9; i++) { c.globalAlpha = 0.8; c.beginPath(); c.arc(-90 + i * 22, -70 - (i % 3) * 22, 12 + (i % 4) * 6, 0, 7); c.fill(); } break;
    case 'plane': c.rotate(-0.2); c.fillStyle = '#ffffff'; c.beginPath(); c.ellipse(0, 0, 170, 22, 0, 0, 7); c.fill(); c.beginPath(); c.moveTo(-20, 0); c.lineTo(-90, 96); c.lineTo(-56, 96); c.lineTo(50, 4); c.closePath(); c.fill(); c.fillStyle = a.mark; c.beginPath(); c.moveTo(-130, -6); c.lineTo(-184, -76); c.lineTo(-146, -76); c.lineTo(-92, -10); c.closePath(); c.fill(); c.fillStyle = '#0b2d66'; for (let i = 0; i < 12; i++) c.fillRect(-90 + i * 17, -8, 8, 9); break;
    case 'house': c.fillStyle = '#ffffff'; c.fillRect(-90, -10, 180, 120); c.fillStyle = a.mark; c.beginPath(); c.moveTo(-120, -6); c.lineTo(0, -106); c.lineTo(120, -6); c.closePath(); c.fill(); c.fillStyle = '#0b5a2c'; c.fillRect(-22, 40, 44, 70); c.fillRect(-72, 20, 36, 34); c.fillRect(36, 20, 36, 34); break;
    case 'radio': c.strokeStyle = '#ffffff'; c.lineWidth = 12; for (let i = 1; i < 5; i++) { c.globalAlpha = 1 - i * 0.18; c.beginPath(); c.arc(0, 10, 30 + i * 28, -0.9, 0.9); c.stroke(); c.beginPath(); c.arc(0, 10, 30 + i * 28, Math.PI - 0.9, Math.PI + 0.9); c.stroke(); } c.globalAlpha = 1; c.fillStyle = a.mark; c.beginPath(); c.arc(0, 10, 32, 0, 7); c.fill(); break;
    default: for (let i = 0; i < 4; i++) { c.fillStyle = ['#ffffff', a.mark, '#d5252c', '#1c8c46'][i]; c.save(); c.rotate((i - 1.5) * 0.16); c.fillRect(-60, -100, 120, 170); c.fillStyle = 'rgba(0,0,0,.18)'; c.fillRect(-60, -100, 14, 170); c.restore(); }
  }
  c.restore();
}
