/** Academic Save: files named as research groups do by hand, `261229-PMSM loss model-v3-ZWT`. It only makes the name of a file.
 * The short title and the version go with the paper; the initials stay on this computer. */
export interface Known {
  title: string;
  v: number;
}
const RE = /^(?:20)?\d{6}-(.+)-v(\d{1,4})(?![\d.]*\w).*$/i;
/** Reads a name of this kind, also one with “(1)” or “- Copy” after it. */
export const readName = (s: string): Known | null => {
  const m = RE.exec(s.trim()),
    title = m && tidy(m[1]);
  return title ? { title, v: Number(m![2]) } : null;
};
/** What a file name can hold, on every system. */
export const tidy = (s: string) =>
  s
    .replace(/[\\/:*?"<>|\0-\x1f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s.-]+|[\s.-]+$/g, '')
    .slice(0, 80)
    .trim();
/** Initials end the name, so they hold no dash of their own. */
export const tidyInitials = (s: string) =>
  tidy(s)
    .replace(/[\s-]+/g, '')
    .slice(0, 12);
const two = (n: number) => String(n).padStart(2, '0');
export const day = (d: Date) => two(d.getFullYear() % 100) + two(d.getMonth() + 1) + two(d.getDate());
export const makeName = (d: Date, title: string, v: number, who = '') =>
  `${day(d)}-${title}-v${v}${who ? `-${who}` : ''}`;
export const sameTitle = (a: string, b: string) => tidy(a).toLowerCase() === tidy(b).toLowerCase();
/** What is known of this paper: from its file name, which people also change by hand, and from the paper itself, which keeps it when the file is called something else in between. */
export function known(name: string, kept: string): Known | null {
  const a = readName(name),
    b = readName(kept);
  return a && b && sameTitle(a.title, b.title) ? { title: a.title, v: Math.max(a.v, b.v) } : (a ?? b);
}
/** One more for the same paper. Another short title is another paper, and starts at zero. */
export const nextVersion = (last: Known | null, title: string) =>
  last && sameTitle(last.title, title) ? last.v + 1 : 0;
