/**
 * Radio language. A sentence is a template with slots; every fixed piece and every slot value is one short sound clip,
 * so that a few hundred recordings can say any clearance. The same pieces give the subtitle, so both always agree.
 * a recorded voice set reads this file to know what has to be recorded: keep it free of imports from the game.
 */
export type RadioLang = 'fr' | 'en';
/** Text on screen and the clips that say it. */
export interface Say {
  t: string;
  k: string[];
}

export const TEMPLATES = {
  fr: {
    taxiAsk: '{st}, {cs}, au parking, demandons roulage', taxiAns: '{cs}, roulez point d’arrêt piste {rwy}, QNH {qnh}', taxiBack: 'Roulons point d’arrêt piste {rwy}, QNH {qnh}, {cs}',
    toAsk: '{st}, {cs}, piste {rwy}, prêts au départ', toAns: '{cs}, vent {wind}, piste {rwy}, autorisé décollage', toBack: 'Autorisé décollage piste {rwy}, {cs}',
    depHand: '{cs}, contactez {st2}, {freq}, bon vol', depHandBack: '{freq}, au revoir, {cs}',
    depAsk: '{st}, bonjour, {cs}, au décollage de {city}', depAns: '{cs}, identifié radar, montez {alt}, poursuivez votre route', depBack: 'Montons {alt}, {cs}',
    depShort: '{cs}, identifié radar, montez {alt}, prévoyez l’approche piste {arw}', depShortBack: 'Montons {alt}, approche piste {arw}, {cs}',
    ctrAsk: '{st}, bonjour, {cs}, {alt}', ctrAns: '{cs}, bonjour, maintenez {alt}, rappelez prêt à descendre', ctrBack: 'Maintenons {alt}, {cs}',
    wxAns: '{cs}, météo à {city}, {wx}, vent {wind}', wxBack: 'Reçu, merci, {cs}',
    descAsk: '{st}, {cs}, demandons la descente', descAns: '{cs}, descendez {alt}, QNH {qnh}, contactez {st2}, {freq}', descBack: 'Descendons {alt}, {freq}, {cs}',
    appAsk: '{st}, bonjour, {cs}, {alt}', appAns: '{cs}, {down}autorisé approche piste {arw}, rappelez établi en finale', appBack: '{going}autorisé approche piste {arw}, {cs}',
    twrHand: '{cs}, contactez {st2}, {freq}', twrHandBack: '{freq}, {cs}',
    ldgAsk: '{st}, {cs}, en finale piste {arw}', ldgAns: '{cs}, vent {wind}, piste {arw}, autorisé atterrissage', ldgBack: 'Autorisé atterrissage piste {arw}, {cs}',
    gndAsk: '{st}, {cs}, au sol, demandons le parking', gndAns: '{cs}, bienvenue à {city}, roulez au parking', gndBack: 'Roulons au parking, merci, {cs}',
    lateTo: '{cs}, vous avez décollé sans autorisation', lateLdg: '{cs}, vous avez atterri sans autorisation', again: '{cs}, collationnez', goAround: '{cs}, remise des gaz, montez {alt}, reprenez l’approche', goBack: 'Remise des gaz, montons {alt}, {cs}',
  },
  en: {
    taxiAsk: '{st}, {cs}, at the stand, request taxi', taxiAns: '{cs}, taxi to holding point runway {rwy}, QNH {qnh}', taxiBack: 'Taxi to holding point runway {rwy}, QNH {qnh}, {cs}',
    toAsk: '{st}, {cs}, runway {rwy}, ready for departure', toAns: '{cs}, wind {wind}, runway {rwy}, cleared for take-off', toBack: 'Cleared for take-off runway {rwy}, {cs}',
    depHand: '{cs}, contact {st2}, {freq}, good flight', depHandBack: '{freq}, goodbye, {cs}',
    depAsk: '{st}, good day, {cs}, airborne from {city}', depAns: '{cs}, radar contact, climb {alt}, proceed on course', depBack: 'Climbing {alt}, {cs}',
    depShort: '{cs}, radar contact, climb {alt}, expect the approach runway {arw}', depShortBack: 'Climbing {alt}, approach runway {arw}, {cs}',
    ctrAsk: '{st}, good day, {cs}, {alt}', ctrAns: '{cs}, good day, maintain {alt}, report ready for descent', ctrBack: 'Maintaining {alt}, {cs}',
    wxAns: '{cs}, weather at {city}, {wx}, wind {wind}', wxBack: 'Copied, thank you, {cs}',
    descAsk: '{st}, {cs}, request descent', descAns: '{cs}, descend {alt}, QNH {qnh}, contact {st2}, {freq}', descBack: 'Descending {alt}, {freq}, {cs}',
    appAsk: '{st}, good day, {cs}, {alt}', appAns: '{cs}, {down}cleared approach runway {arw}, report established on final', appBack: '{going}cleared approach runway {arw}, {cs}',
    twrHand: '{cs}, contact {st2}, {freq}', twrHandBack: '{freq}, {cs}',
    ldgAsk: '{st}, {cs}, on final runway {arw}', ldgAns: '{cs}, wind {wind}, runway {arw}, cleared to land', ldgBack: 'Cleared to land runway {arw}, {cs}',
    gndAsk: '{st}, {cs}, on the ground, request parking', gndAns: '{cs}, welcome to {city}, taxi to the stand', gndBack: 'Taxi to the stand, thank you, {cs}',
    lateTo: '{cs}, you took off without a clearance', lateLdg: '{cs}, you landed without a clearance', again: '{cs}, read back', goAround: '{cs}, going around, climb {alt}, rejoin the approach', goBack: 'Going around, climbing {alt}, {cs}',
  },
} as const;
export type PhraseId = keyof (typeof TEMPLATES)['fr'];

/** Words that fill the slots. */
export const WORDS = {
  fr: {
    digits: ['zéro', 'un', 'deux', 'trois', 'quatre', 'cinq', 'six', 'sept', 'huit', 'neuf'], L: 'gauche', C: 'centre', R: 'droite', decimal: 'décimale', level: 'niveau', thousand: 'mille', hundred: 'cents', feet: 'pieds', degrees: 'degrés', knots: 'nœuds', calm: 'calme',
    gnd: 'Sol', twr: 'Tour', dep: 'Départ', app: 'Approche', down: 'descendez', going: 'descendons', ctr: 'Contrôle', info: 'Information',
    wx: { clear: 'ciel dégagé', cloudy: 'nuages épars', rain: 'pluie', fog: 'brouillard', storm: 'orages' },
  },
  en: {
    digits: ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'niner'], L: 'left', C: 'centre', R: 'right', decimal: 'decimal', level: 'flight level', thousand: 'thousand', hundred: 'hundred', feet: 'feet', degrees: 'degrees', knots: 'knots', calm: 'calm',
    gnd: 'Ground', twr: 'Tower', dep: 'Departure', app: 'Approach', down: 'descend', going: 'descending', ctr: 'Control', info: 'Information',
    wx: { clear: 'clear sky', cloudy: 'scattered clouds', rain: 'rain', fog: 'fog', storm: 'thunderstorms' },
  },
} as const;
/** Names said on the radio, the same in both languages. Airline names are fictional. */
export const PLACES: Record<string, string> = { FZAA: 'Kinshasa', FZAB: 'Ndolo', FCBB: 'Brazzaville', LFPG: 'De Gaulle', LFPO: 'Orly', HAAB: 'Addis-Abeba', HRYR: 'Kigali', HKJK: 'Nairobi', HKNW: 'Wilson', FZQA: 'Lubumbashi', FZNA: 'Goma', FZWA: 'Mbuji-Mayi', FZAM: 'Matadi' };
/** En-route centres and cities whose name differs from the one of the airport. */
const AREA: Record<string, string> = { FZAB: 'Kinshasa', LFPG: 'Paris', LFPO: 'Paris', HKNW: 'Nairobi' };
export const CALLS = ['Motion', 'Kongo Airways', 'Air Kongo', 'Léopard', 'Air Franse', 'Ethiopean', 'Kenia', 'RwandAyr', 'Kargolux', 'FlyKAA', 'Azky', 'Turkich', 'Mbote', 'Ndolo École'];

const clean = (s: string) => s.replace(/^[\s,.:]+|[\s,.:]+$/g, '');
/** Fills a template. Unknown slots are left out. */
export function compose(lang: RadioLang, id: PhraseId, slots: Record<string, Say | undefined>): Say {
  const k: string[] = [];
  const t = TEMPLATES[lang][id].split(/(\{\w+\})/).map((p) => {
    const m = /^\{(\w+)\}$/.exec(p);
    if (m) { const s = slots[m[1]]; if (s) k.push(...s.k, ','); return s?.t ?? ''; }
    // Commas inside a fixed piece become short pauses between two clips
    for (const q of p.split(',')) { const c = clean(q); if (c) k.push(c); }
    if (/,\s*$/.test(p)) k.push(',');
    return p;
  }).join('');
  return { t: t[0].toUpperCase() + t.slice(1), k };
}

export const digits = (lang: RadioLang, s: string): string[] => [...s].map((c) => (c >= '0' && c <= '9' ? WORDS[lang].digits[+c] : c === '.' || c === ',' ? WORDS[lang].decimal : '')).filter(Boolean);
export const sayRunway = (lang: RadioLang, n: string): Say => { const side = n.match(/[LCR]$/)?.[0] as 'L' | 'C' | 'R' | undefined; return { t: n, k: [...digits(lang, n.replace(/\D/g, '')), ...(side ? [WORDS[lang][side]] : [])] }; };
export const sayFreq = (lang: RadioLang, f: number): Say => { const s = f.toFixed(3).replace(/0+$/, '').replace(/\.$/, '.0'); return { t: lang === 'fr' ? s.replace('.', ',') : s, k: digits(lang, s) }; };
export const sayQnh = (lang: RadioLang, q: number): Say => ({ t: String(q), k: digits(lang, String(q)) });
export function sayAltitude(lang: RadioLang, ft: number): Say {
  const W = WORDS[lang], f = Math.round(ft / 100) * 100;
  if (f >= 10000) { const l = String(Math.round(f / 100)); return { t: `${W.level} ${l}`, k: [W.level, ...digits(lang, l)] }; }
  const th = Math.floor(f / 1000), h = (f % 1000) / 100;
  return { t: `${lang === 'fr' ? String(f).replace(/\B(?=(\d{3})+$)/g, '\u202f') : f.toLocaleString('en-US')} ${W.feet}`, k: [...(th ? [...(th === 1 && lang === 'fr' ? [] : digits(lang, String(th))), W.thousand] : []), ...(h ? [...digits(lang, String(h)), W.hundred] : []), W.feet] };
}
export function sayWind(lang: RadioLang, dir: number, kt: number): Say {
  const W = WORDS[lang];
  if (kt < 2) return { t: W.calm, k: [W.calm] };
  const d = String((Math.round(dir / 10) * 10) % 360 || 360).padStart(3, '0'), k = String(Math.round(kt));
  return { t: `${d}° ${k} ${W.knots}`, k: [...digits(lang, d), W.degrees, ...digits(lang, k), W.knots] };
}
export const sayName = (n: string): Say => ({ t: n, k: [n] });
export const sayCall = (lang: RadioLang, name: string, num: string): Say => ({ t: `${name} ${num}`, k: [name, ...digits(lang, num)] });
export const sayStation = (lang: RadioLang, icao: string, kind: 'gnd' | 'twr' | 'dep' | 'app' | 'ctr' | 'info'): Say => { const n = (kind === 'ctr' ? AREA[icao] : null) ?? PLACES[icao] ?? icao; return { t: `${n} ${WORDS[lang][kind]}`, k: [n, WORDS[lang][kind]] }; };
export const sayCity = (icao: string): Say => sayName(AREA[icao] ?? PLACES[icao] ?? icao);
/** "Descend 2 600 feet, " in front of another clearance. */
export const sayDown = (lang: RadioLang, ft: number, own: boolean): Say => { const a = sayAltitude(lang, ft), w = WORDS[lang][own ? 'going' : 'down']; return { t: `${w} ${a.t}, `, k: [w, ...a.k] }; };

/** Every clip needed in a language. */
export function vocabulary(lang: RadioLang): string[] {
  const W = WORDS[lang], v = new Set<string>([...W.digits, W.L, W.C, W.R, W.decimal, W.level, W.thousand, W.hundred, W.feet, W.degrees, W.knots, W.calm, W.gnd, W.twr, W.dep, W.app, W.ctr, W.info, W.down, W.going, ...Object.values(W.wx), ...Object.values(PLACES), ...Object.values(AREA), ...CALLS]);
  for (const t of Object.values(TEMPLATES[lang])) for (const p of t.split(/\{\w+\}/)) for (const q of p.split(',')) { const c = clean(q); if (c) v.add(c); }
  return [...v];
}

/** What one side of the radio has to be able to say: the pilot asks and reads back, the controller does the rest. */
export function roleVocabulary(lang: RadioLang, role: 'atc' | 'pilot'): string[] {
  const W = WORDS[lang], v = new Map<string, string>(), add = (s: string) => { const k = s.toLowerCase(); if (s && !v.has(k)) v.set(k, s); }, pilot = role === 'pilot';
  for (const [id, t] of Object.entries(TEMPLATES[lang])) if (/(Ask|Back)$/.test(id) === pilot && !(id === 'depShortBack' && !pilot)) for (const p of t.split(/\{\w+\}/)) for (const q of p.split(',')) add(clean(q));
  for (const w of [pilot ? W.going : W.down, W.gnd, W.twr, W.dep, W.app, W.ctr, W.info, ...Object.values(PLACES), ...Object.values(AREA), ...CALLS]) add(w);
  for (const w of [...W.digits, W.decimal, W.L, W.C, W.R, W.level, W.thousand, W.hundred, W.feet]) add(w);
  if (!pilot) for (const w of [W.degrees, W.knots, W.calm, ...Object.values(W.wx)]) add(w);
  return [...v.values()];
}
