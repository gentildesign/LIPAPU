/** Flags of the countries under the routes, drawn from a few stripes and an emblem. */
type C = CanvasRenderingContext2D;
/** Direction and stripes (a colour may be repeated to make it wider), then emblems. */
type Flag = [dir: 'h' | 'v', stripes: string, ...marks: string[]];
const y = '#fcd116', r = '#ce1126', w = '#ffffff', k = '#111111';
const F: Record<string, Flag> = {
  COD: ['h', '#1a86e8', 'band #f7d618 .34', 'band #ce1021 .2', 'star #f7d618 .2 .3 .19'], COG: ['h', y, 'corner #009543', 'corner2 #dc241f'],
  GAB: ['h', `#3a9b4b ${y} #3a75c4`], CMR: ['v', `#007a5e ${r} ${y}`, `star ${y} .5 .5 .17`], NGA: ['v', `#008751 ${w} #008751`], NER: ['h', `#e05206 ${w} #0db02b`, 'disc #e05206 .5 .5 .13'], TCD: ['v', `#002664 #fecb00 #c60c30`],
  CAF: ['h', `#003082 ${w} #289728 #ffce00`, 'bar #d21034 .44 .12', 'star #ffce00 .16 .13 .1'], DZA: ['v', `#006233 ${w}`, 'moon #d21034 .5 .5 .22', 'star #d21034 .57 .5 .1'], TUN: ['h', '#e70013', `disc ${w} .5 .5 .27`, 'moon #e70013 .5 .5 .17', 'star #e70013 .54 .5 .09'],
  LBY: ['h', `#e70013 ${k} ${k} #239e46`, `moon ${w} .47 .5 .14`, `star ${w} .56 .5 .07`], EGY: ['h', `${r} ${w} ${k}`, 'disc #c09300 .5 .5 .1'], SDN: ['h', `#d21034 ${w} ${k}`, 'tri #007229 .33'], SDS: ['h', `${k} ${w} #da121a #da121a ${w} #078930`, 'tri #0f47af .42', `star ${y} .14 .5 .11`],
  ETH: ['h', `#078930 ${y} #da121a`, 'disc #0f47af .5 .5 .25', `star ${y} .5 .5 .19`], ERI: ['h', '#12ad2b #4189dd', 'tri #ea0437 1'], DJI: ['h', '#6ab2e7 #12ad2b', `tri ${w} .5`, 'star #d7141a .16 .5 .1'], SOM: ['h', '#4189dd', `star ${w} .5 .5 .26`],
  KEN: ['h', `${k} ${k} ${k} ${w} #bb0000 #bb0000 #bb0000 ${w} #006600 #006600 #006600`, 'oval #bb0000 .5 .5 .3'], UGA: ['h', `${k} #fcdc04 #d90000 ${k} #fcdc04 #d90000`, `disc ${w} .5 .5 .18`], RWA: ['h', '#00a1de #00a1de #fad201 #20603d', 'disc #fad201 .8 .25 .11'], BDI: ['h', '#ce1126 #1eb53a', 'cross #ffffff', `disc ${w} .5 .5 .24`, 'star #ce1126 .5 .5 .1'],
  TZA: ['h', '#1eb53a', 'corner2 #00a3dd', 'band #fcd116 .36', `band ${k} .24`], ZMB: ['h', '#198a00', `bar #de2010 .76 .08`, `bar ${k} .84 .08`, 'bar #ef7d00 .92 .08'], MWI: ['h', `${k} #ce1126 #339e35`], AGO: ['h', `#cc092f ${k}`, 'star #ffec00 .5 .5 .15'], MOZ: ['h', `#009a44 #009a44 ${w} ${k} ${k} ${w} #ffd100 #ffd100`, 'tri #d21034 .4', 'star #ffd100 .13 .5 .12'], ZWE: ['h', `#006400 #ffd200 #d40000 ${k} #d40000 #ffd200 #006400`, `tri ${w} .4`, 'star #d40000 .13 .5 .12'], NAM: ['h', '#003580', 'corner2 #009543', `band ${w} .36`, 'band #d21034 .26'], BWA: ['h', `#75aadb #75aadb #75aadb ${w} ${k} ${k} ${w} #75aadb #75aadb #75aadb`],
  CIV: ['v', `#f77f00 ${w} #009e60`], GHA: ['h', `${r} ${y} #006b3f`, `star ${k} .5 .5 .18`], TGO: ['h', `#006a4e #ffce00 #006a4e #ffce00 #006a4e`, 'canton #d21034 .4 .6', `star ${w} .2 .3 .18`], BEN: ['h', `${y} #e8112d`, 'bar #008751 0 .4'], BFA: ['h', '#ef2b2d #009e49', `star ${y} .5 .5 .18`], MLI: ['v', `#14b53a ${y} #ce1126`], GIN: ['v', `#ce1126 ${y} #009460`], SEN: ['v', `#00853f #fdef42 #e31b23`, 'star #00853f .5 .5 .16'], LBR: ['h', `#bf0a30 ${w} #bf0a30 ${w} #bf0a30 ${w} #bf0a30`, 'canton #002868 .36 .55', `star ${w} .18 .28 .18`], SLE: ['h', `#1eb53a ${w} #0072c6`], MRT: ['h', '#d01c1f #00a95c #00a95c #00a95c #d01c1f', 'moon #ffd700 .5 .5 .18'], MAR: ['h', '#c1272d', 'star #006233 .5 .5 .24'],
  GNQ: ['h', `#3e9a00 ${w} #e32118`, 'tri #0073ce .25'], STP: ['h', `#12ad2b #ffce00 #12ad2b`, 'tri #d21034 .25', `star ${k} .45 .5 .12`, `star ${k} .7 .5 .12`],
  FRA: ['v', `#0055a4 ${w} #ef4135`], ITA: ['v', `#009246 ${w} #ce2b37`], BEL: ['v', `${k} #fae042 #ed2939`], ESP: ['h', '#aa151b #f1bf00 #f1bf00 #aa151b'], PRT: ['v', '#006600 #006600 #ff0000 #ff0000 #ff0000', 'disc #ffe900 .4 .5 .18'], CHE: ['h', '#d52b1e', 'plus #ffffff'], DEU: ['h', `${k} #dd0000 #ffce00`], AUT: ['h', `#ed2939 ${w} #ed2939`], LUX: ['h', `#ed2939 ${w} #00a1de`], NLD: ['h', `#ae1c28 ${w} #21468b`], IRL: ['v', `#169b62 ${w} #ff883e`],
  GBR: ['h', '#012169', 'cross #ffffff', 'plusw #ffffff', 'plusw2 #c8102e'], MCO: ['h', `#ce1126 ${w}`], MLT: ['v', `${w} #cf142b`], GRC: ['h', `#0d5eaf ${w} #0d5eaf ${w} #0d5eaf ${w} #0d5eaf ${w} #0d5eaf`, 'canton #0d5eaf .36 .55'], TUR: ['h', '#e30a17', `moon ${w} .4 .5 .22`, `star ${w} .55 .5 .1`], POL: ['h', `${w} #dc143c`], CZE: ['h', `${w} #d7141a`, 'tri #11457e .5'], HUN: ['h', `#cd2a3e ${w} #436f4d`], ROU: ['v', '#002b7f #fcd116 #ce1126'], BGR: ['h', `${w} #00966e #d62612`], UKR: ['h', '#005bbb #ffd500'], SAU: ['h', '#006c35', `barh ${w}`], YEM: ['h', `#ce1126 ${w} ${k}`], ISR: ['h', `${w} #0038b8 ${w} ${w} ${w} ${w} #0038b8 ${w}`], JOR: ['h', `${k} ${w} #007a3d`, 'tri #ce1126 .5'], LBN: ['h', `#ed1c24 ${w} ${w} #ed1c24`, 'disc #00a651 .5 .5 .17'], SYR: ['h', `#007a3d ${w} ${k}`, 'star #ce1126 .5 .5 .11'], IRQ: ['h', `#ce1126 ${w} ${k}`, 'barh2 #007a3d'],
};

export const hasFlag = (code: string) => code in F;
export function drawFlag(c: C, code: string, x: number, y0: number, W: number, H: number) {
  const f = F[code];
  if (!f) return false;
  const [dir, stripes, ...marks] = f, S = stripes.split(' '), n = S.length;
  c.save();
  c.shadowColor = 'transparent';
  c.beginPath(); c.rect(x, y0, W, H); c.clip();
  S.forEach((s, i) => { c.fillStyle = s; if (dir === 'h') c.fillRect(x, y0 + (i * H) / n, W, H / n + 0.6); else c.fillRect(x + (i * W) / n, y0, W / n + 0.6, H); });
  const star = (cx: number, cy: number, R: number) => { c.beginPath(); for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + (i * Math.PI) / 5, q = i % 2 ? R * 0.4 : R; c.lineTo(cx + Math.cos(a) * q, cy + Math.sin(a) * q); } c.fill(); };
  const disc = (cx: number, cy: number, R: number, e = 1) => { c.beginPath(); c.ellipse(cx, cy, R * e, R, 0, 0, 7); c.fill(); };
  const line = (x0: number, y1: number, x1: number, y2: number, t: number) => { c.lineWidth = t; c.beginPath(); c.moveTo(x0, y1); c.lineTo(x1, y2); c.stroke(); };
  for (const m of marks) {
    const [t, col, p0, p1, p2] = m.split(' '), a = +p0, d = +p1, e = +p2;
    c.fillStyle = c.strokeStyle = col;
    if (t === 'star') star(x + a * W, y0 + d * H, e * H);
    else if (t === 'disc') disc(x + a * W, y0 + d * H, e * H);
    else if (t === 'oval') disc(x + a * W, y0 + d * H, e * H, 0.5);
    else if (t === 'moon') { const R = e * H, cx = x + a * W, cy = y0 + d * H; c.beginPath(); c.arc(cx, cy, R, 0.6, Math.PI * 2 - 0.6); c.arc(cx + R * 0.28, cy, R * 0.8, Math.PI * 2 - 0.78, 0.78, true); c.closePath(); c.fill(); }
    else if (t === 'tri') { c.beginPath(); c.moveTo(x, y0); c.lineTo(x + a * W, y0 + H / 2); c.lineTo(x, y0 + H); c.fill(); }
    else if (t === 'band') line(x - W * 0.1, y0 + H * 1.1, x + W * 1.1, y0 - H * 0.1, a * H);
    else if (t === 'corner') { c.beginPath(); c.moveTo(x, y0); c.lineTo(x + W * 0.62, y0); c.lineTo(x, y0 + H * 0.93); c.fill(); }
    else if (t === 'corner2') { c.beginPath(); c.moveTo(x + W, y0 + H); c.lineTo(x + W * 0.38, y0 + H); c.lineTo(x + W, y0 + H * 0.07); c.fill(); }
    else if (t === 'bar') c.fillRect(x + a * W, y0, d * W, H);
    else if (t === 'canton') c.fillRect(x, y0, a * W, d * H);
    else if (t === 'cross') { line(x, y0, x + W, y0 + H, H * 0.16); line(x, y0 + H, x + W, y0, H * 0.16); }
    else if (t === 'plus') { c.fillRect(x + W * 0.44, y0 + H * 0.2, W * 0.12, H * 0.6); c.fillRect(x + W * 0.3, y0 + H * 0.41, W * 0.4, H * 0.18); }
    else if (t === 'plusw' || t === 'plusw2') { const q = t === 'plusw' ? 0.32 : 0.19; c.fillRect(x, y0 + (H * (1 - q)) / 2, W, H * q); c.fillRect(x + (W - H * q) / 2, y0, H * q, H); }
    else if (t === 'barh') c.fillRect(x + W * 0.25, y0 + H * 0.62, W * 0.5, H * 0.07);
    else if (t === 'barh2') c.fillRect(x + W * 0.3, y0 + H * 0.45, W * 0.4, H * 0.1);
  }
  c.strokeStyle = 'rgba(0,0,0,.35)'; c.lineWidth = 1.5; c.strokeRect(x, y0, W, H);
  c.restore();
  return true;
}
