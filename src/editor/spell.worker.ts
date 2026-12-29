import nspell from 'nspell';
import aff from '../../node_modules/dictionary-en/index.aff?raw';
import dic from '../../node_modules/dictionary-en/index.dic?raw';
import affGb from '../../node_modules/dictionary-en-gb/index.aff?raw';
import dicGb from '../../node_modules/dictionary-en-gb/index.dic?raw';
import { TERMS, TYPOS } from '../data/words';

export interface Ask {
  id: number;
  lang: 'us' | 'gb';
  check?: string[];
  suggest?: string;
}
const made: Partial<Record<Ask['lang'], ReturnType<typeof nspell>>> = {};
const get = (l: Ask['lang']) =>
  (made[l] ??= (() => {
    const s = l === 'gb' ? nspell(affGb, dicGb) : nspell(aff, dic);
    for (const w of TERMS) s.add(w);
    return s;
  })());
/** How many slips lie between two words; two letters in the wrong order count as one. */
function far(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)] as number[]);
  for (let j = 0; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + +(a[i - 1] !== b[j - 1]));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1])
        d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 0.8);
    }
  return d[a.length][b.length] + (a[0] === b[0] ? 0 : 0.5);
}
const PRE =
  /^(pre|post|over|under|non|multi|inter|intra|sub|super|micro|nano|uni|photo|electro|thermo|opto|magneto|ferro|piezo|semi|auto|anti|counter|bi|tri|quasi|ultra|hyper|co|de|un|re|self|cryo|hydro|aero)-?(?=.{4})/;
/** Technical words are often built from parts that no dictionary lists together: overmodulation, topologies, snubberless. */
function good(s: ReturnType<typeof nspell>, w0: string): boolean {
  if (s.correct(w0)) return true;
  const w = w0.toLowerCase();
  if (Object.hasOwn(TYPOS, w)) return false;
  const ok = (x: string) => x.length > 3 && (s.correct(x) || known.has(x));
  if (ok(w) && /^[A-Z]/.test(w0)) return true;
  const plural = (x: string) =>
    (/ies$/.test(x) && ok(x.slice(0, -3) + 'y')) ||
    (/(s|x|z|ch|sh)es$/.test(x) && ok(x.slice(0, -2))) ||
    (/[^su]s$/.test(x) && ok(x.slice(0, -1)));
  if (plural(w) || (/less$/.test(w) && ok(w.slice(0, -4)))) return true;
  const p = PRE.exec(w)?.[0];
  if (!p) return false;
  const rest = w.slice(p.length);
  return rest.length > (p.length < 3 ? 6 : 4) && (ok(rest) || plural(rest));
}
const known = new Set(TERMS);
const terms = new Set(TERMS.filter((w) => w.length > 4));
self.onmessage = (e: MessageEvent<Ask>) => {
  const { id, lang, check, suggest } = e.data,
    s = get(lang);
  let out: string[] = [];
  if (check) out = check.filter((w) => !good(s, w));
  if (suggest) {
    const w = suggest.toLowerCase(),
      cap = /^[A-Z]/.test(suggest);
    const set = new Set(s.suggest(suggest).map((x) => (cap ? x : x)));
    for (const t of terms) if (Math.abs(t.length - w.length) < 3 && far(w, t) <= 2) set.add(t);
    if (TYPOS[w]) set.add(TYPOS[w]);
    out = [...set]
      .sort(
        (a, b) =>
          +(b.toLowerCase() === TYPOS[w]) - +(a.toLowerCase() === TYPOS[w]) ||
          far(w, a.toLowerCase()) - far(w, b.toLowerCase()),
      )
      .slice(0, 6)
      .map((x) => (cap ? x[0].toUpperCase() + x.slice(1) : x));
  }
  postMessage({ id, out });
};
