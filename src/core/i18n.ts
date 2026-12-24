import { FR } from './fr';
import { readJson } from './storage';

export type Lang = 'fr' | 'en';

/**
 * The language is fixed for the life of the page, because names painted in the world and mission data are
 * built with it. Changing it in the settings reloads the menu.
 */
export const lang: Lang = (readJson('usim.settings.v1') as { language?: unknown } | null)?.language === 'en' ? 'en' : 'fr';

const seen = new Map<string, string>();
/** French sets a no-break space before : ; ? ! % and inside guillemets and large numbers. */
const french = (s: string) => {
  let r = seen.get(s);
  if (r === undefined) seen.set(s, (r = (FR[s] ?? s).replace(/ ([:;?!%»])/g, '\u00a0$1').replace(/« /g, '«\u00a0').replace(/(\d) (\d{3})/g, '$1\u00a0$2')));
  return r;
};

/** Text in the player's language. {0}, {1}… stand for the values given after it. */
export function T(text: string, ...values: (string | number)[]): string {
  const s = lang === 'fr' ? french(text) : text;
  return values.length ? s.replace(/\{(\d)\}/g, (_, i) => String(values[+i] ?? '')) : s;
}

/** Decimal separators of a ready-made figure such as '35.8 m'. */
export const figure = (s: string) => (lang === 'fr' ? s.replace(/(\d)\.(\d)/g, '$1,$2') : s);
/** Decimal number written the way the language does. */
export const dec = (v: number, digits: number) => (lang === 'fr' ? v.toFixed(digits).replace('.', ',') : v.toFixed(digits));
