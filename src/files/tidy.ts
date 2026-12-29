/** Which files are versions of one paper, and which small versions led to each of them. The file they go into is in attic.ts. */
import type { Node as PMNode } from 'prosemirror-model';
import JSZip from 'jszip';
import { readName, sameTitle, tidy } from './academic';
import type { Asset } from './assets';
import { Attic, type Small } from './attic';
import { excerpt, readBackup, type Point } from './backup';
import { toLatex } from '../latex/export';
import { heldAssets } from './storage';

export const HISTORY = 'texhistory';
export const isHistory = (n: string) => /\.texhistory$/i.test(n);
export const historyName = (title: string) => `${tidy(title)}-old versions.${HISTORY}`;
/** The name without its ending and without what a browser or a file manager puts after it. */
export const stem = (n: string) =>
  n
    .replace(/\.texpaper$/i, '')
    .replace(/( ?\(\d+\)| - Copy( \(\d+\))?)$/i, '')
    .trim();

export interface Found {
  name: string;
  size: number;
  time: number;
}
/** The versions of the paper `title`, oldest first. All files with the highest number stay as they are, and so does the open one. */
export function sort<F extends Found>(
  files: F[],
  title: string,
  open = '',
  highest = -1,
): { old: (F & { v: number })[]; stay: (F & { v: number })[] } {
  const all = files
      .flatMap((f) => {
        const k = /\.texpaper$/i.test(f.name) ? readName(f.name.replace(/\.texpaper$/i, '')) : null;
        return k && sameTitle(k.title, title) ? [{ ...f, v: k.v }] : [];
      })
      .sort((a, b) => a.v - b.v || a.time - b.time),
    top = Math.max(highest, ...all.map((f) => f.v)),
    stays = (f: { v: number; name: string }) => f.v === top || f.name === open;
  return { old: all.filter((f) => !stays(f)), stay: all.filter(stays) };
}

/** A version whose small versions are looked for: its file name and its LaTeX text. */
export interface Big {
  sha: string;
  name: string;
  time: number;
  tex: string;
}
export const texOf = async (d: Uint8Array): Promise<string> => {
  try {
    return (await (await JSZip.loadAsync(d)).file('main.tex')?.async('string')) ?? '';
  } catch {
    return '';
  }
};
/** One paper in the app: its record, and every picture it has held. */
export interface Source {
  log: string;
  pictures: () => Promise<Asset[]>;
}

/** For each version, the place in the record where it was saved. A version that was only opened there, and not changed, has none. */
export async function ends(points: Point[], bigs: Big[]): Promise<Map<string, { at: number; sure: boolean }>> {
  const out = new Map<string, { at: number; sure: boolean }>();
  for (const b of bigs) {
    const s = stem(b.name).toLowerCase(),
      i = points.findIndex((p) => stem(p.name).toLowerCase() === s);
    if (i < 0) continue;
    let j = i;
    while (j + 1 < points.length && stem(points[j + 1].name).toLowerCase() === s) j++;
    // Plain Save goes on writing the same file, so the last state that the file has is looked for: near the time of the file first, then from the end.
    let near = i;
    while (near < j && points[near + 1].t <= b.time) near++;
    const tries = new Set<number>();
    for (let k = Math.min(j, near + 4); k >= Math.max(i, near - 4); k--) tries.add(k);
    for (let k = j; k >= Math.max(i, j - 25); k--) tries.add(k);
    tries.add(i);
    let hit = -1;
    for (const k of tries)
      if (
        b.tex &&
        (await points[k].doc().then(
          (d) => toLatex(d).tex === b.tex,
          () => false,
        ))
      ) {
        hit = k;
        break;
      }
    const at = hit >= 0 ? hit : i;
    if (at > 0) out.set(b.sha, { at, sure: hit >= 0 });
  }
  return out;
}

/** The small versions of every version, from all papers in the app that belong to it. Each begins with the state in which the version before it ended. */
export async function smallOf(bigs: Big[], sources: Source[]): Promise<Map<string, Small>> {
  const best = new Map<string, { sure: boolean; from: number; at: number; points: Point[]; src: Source }>();
  for (const src of sources) {
    const points = readBackup(src.log).points,
      e = await ends(points, bigs),
      stops = [...e.values()].map((x) => x.at);
    for (const [sha, x] of e) {
      const from = Math.max(0, ...stops.filter((s) => s < x.at)),
        was = best.get(sha),
        now = { ...x, from, points, src };
      if (!was || (now.sure && !was.sure) || (now.sure === was.sure && now.at - from > was.at - was.from))
        best.set(sha, now);
    }
  }
  const out = new Map<string, Small>();
  for (const [sha, b] of best) {
    const some: Point[] = [],
      used = new Set<string>();
    let last: PMNode | null = null;
    for (const p of b.points.slice(b.from, b.at + 1))
      try {
        last = await p.doc();
        for (const n of heldAssets(last)) used.add(n);
        some.push(p);
      } catch {
        /* Damaged in the app's own record, so there is nothing to keep. */
      }
    if (some.length < 2 || !last) continue;
    const text = await excerpt(b.src.log, some),
      back = readBackup(text).points;
    let same = back.length === some.length;
    for (const p of back)
      same &&= await p.doc().then(
        (d) => p !== back.at(-1) || d.eq(last!),
        () => false,
      );
    if (!same) throw new Error('The small versions could not be copied.');
    out.set(sha, {
      text,
      count: some.length,
      assets: used.size ? (await b.src.pictures()).filter((a) => used.has(a.name)) : [],
    });
  }
  return out;
}

// ---------- putting them together ----------
export interface Item extends Found {
  read(): Promise<Uint8Array>;
}
/** Puts versions into a history, the one that is there or a new one. Gives the hash of each file. */
export async function gather(
  a: Attic,
  items: Item[],
  sources: Source[],
  small: boolean,
  step: (t: string) => void,
): Promise<Map<string, string>> {
  const shas = new Map<string, string>(),
    bigs: Big[] = [];
  for (const [i, f] of items.entries()) {
    step(`Reading ${f.name} (${i + 1} of ${items.length})…`);
    const d = await f.read(),
      sha = await a.add(f.name.replace(/\.texpaper$/i, ''), f.time, d);
    shas.set(f.name, sha);
    if (small) bigs.push({ sha, name: f.name, time: f.time, tex: await texOf(d) });
  }
  if (small && bigs.length) {
    step('Looking for the small versions…');
    for (const [sha, s] of await smallOf(bigs, sources)) await a.under(sha, s);
  }
  return shas;
}
/** Reads a finished history file as if for the first time, and restores every version in it. Says what is wrong, or nothing. `want` are the files that have to be in it. */
export async function proof(file: Blob, want: string[], step: (t: string) => void): Promise<string> {
  try {
    const a = await Attic.open(file),
      l = a.list(),
      bad: string[] = [];
    for (const [i, v] of l.entries()) {
      step(`Restoring ${v.name} as a test (${i + 1} of ${l.length})…`);
      try {
        await a.restore(v.sha);
        const s = await a.small(v.sha);
        if (s && readBackup(s.text).points.length !== s.count) throw new Error('small');
      } catch {
        bad.push(v.name);
      }
    }
    const miss = want.filter((s) => !a.has(s)).length;
    return miss
      ? `${miss} version${miss > 1 ? 's are' : ' is'} missing in it`
      : bad.length
        ? `it cannot give back ${bad.join(', ')}`
        : '';
  } catch (e) {
    return (e as Error).message;
  }
}
