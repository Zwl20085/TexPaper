import JSZip from 'jszip';
import type { Node as PMNode } from 'prosemirror-model';
import { Assets, guessMime, plainStem, type Asset } from './assets';
import { toLatex } from '../latex/export';
import { parseLatex } from '../latex/parse';
import { formatEntry, parseBibtex } from '../import/bibtex';
import { schema } from '../model/schema';
import { notesOf, readNotes, soundMime, VOICE_FILE, voiceAssets } from '../editor/voice';

/** Pictures live in their own store, so saving text never rewrites them. `rev` spots a second window on the same paper. */
export interface Paper {
  id: string;
  name: string;
  time: number;
  rev?: string;
  doc: unknown;
  names?: string[];
  /** Before version 2. */ assets?: Asset[];
}
const open = () =>
  new Promise<IDBDatabase>((ok, no) => {
    const r = indexedDB.open('ieee-paper-editor', 3);
    r.onupgradeneeded = () => {
      for (const n of ['papers', 'files', 'history', 'settings'])
        if (!r.result.objectStoreNames.contains(n))
          r.result.createObjectStore(n, n === 'papers' ? { keyPath: 'id' } : undefined);
    };
    r.onsuccess = () => {
      const gone = () => {
        db = null;
      };
      r.result.onclose = gone;
      r.result.onversionchange = () => {
        r.result.close();
        gone();
      };
      ok(r.result);
    };
    r.onerror = () => no(r.error);
    r.onblocked = () => no(new Error('Close other windows of this app'));
  });
let db: Promise<IDBDatabase> | null = null;
async function tx<T>(
  mode: IDBTransactionMode,
  store: 'papers' | 'files' | 'history' | 'settings',
  f: (s: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const d = await (db ??= open().catch((e) => {
    db = null;
    throw e;
  }));
  return new Promise((ok, no) => {
    const t = d.transaction(store, mode, { durability: 'strict' });
    const r = f(t.objectStore(store));
    t.oncomplete = () => ok(r.result);
    t.onerror = () => no(t.error);
    t.onabort = () => no(t.error);
  });
}
const written = new Map<string, Uint8Array>();
const key = (id: string, n: string) => `${id}/${n}`;
const range = (id: string) => IDBKeyRange.bound(`${id}/`, `${id}/\uffff`);
/** Browsers refuse a record of more than about 130 MB, so a large picture is stored in pieces beside its record. */
interface Piece {
  piece: string;
  part: 'data' | 'preview' | 'orig';
  i: number;
  data: Uint8Array;
}
const PIECE = 32e6,
  pieceKey = (id: string, n: string, part: string, i: number) =>
    `${key(id, n)}\u0001${part}${String(i).padStart(4, '0')}`;
async function putAsset(id: string, a: Asset) {
  if (a.data.length + (a.preview?.length ?? 0) + (a.orig?.data.length ?? 0) < 6e7)
    return void (await tx('readwrite', 'files', (s) => s.put(a, key(id, a.name))));
  const none = new Uint8Array(0);
  for (const [part, d] of [
    ['data', a.data],
    ['preview', a.preview],
    ['orig', a.orig?.data],
  ] as const)
    if (d)
      for (let i = 0; i * PIECE < d.length; i++)
        await tx('readwrite', 'files', (s) =>
          s.put(
            { piece: a.name, part, i, data: d.slice(i * PIECE, (i + 1) * PIECE) } satisfies Piece,
            pieceKey(id, a.name, part, i),
          ),
        );
  await tx('readwrite', 'files', (s) =>
    s.put({ ...a, data: none, preview: a.preview && none, orig: a.orig && { ...a.orig, data: none } }, key(id, a.name)),
  );
}
/** Pictures as they were, from records and pieces in the order of their keys. */
function whole(list: (Asset | Piece)[]): Asset[] {
  const parts = new Map<string, Uint8Array[]>(),
    out: Asset[] = [];
  for (const x of list)
    if ('piece' in x) {
      const k = `${x.part}/${x.piece}`;
      parts.set(k, [...(parts.get(k) ?? []), x.data]);
    } else out.push(x);
  if (!parts.size) return out;
  const join = (k: string) => {
    const l = parts.get(k);
    if (!l) return null;
    const o = new Uint8Array(l.reduce((n, d) => n + d.length, 0));
    let p = 0;
    for (const d of l) {
      o.set(d, p);
      p += d.length;
    }
    return o;
  };
  return out.map((a) => {
    const data = join(`data/${a.name}`),
      preview = join(`preview/${a.name}`),
      orig = join(`orig/${a.name}`);
    return data || preview || orig
      ? {
          ...a,
          data: data && !a.data.length ? data : a.data,
          ...(preview && !a.preview?.length && { preview }),
          ...(orig && a.orig && !a.orig.data.length && { orig: { ...a.orig, data: orig } }),
        }
      : a;
  });
}
/** Pictures that the browser would not take at the last save. The words are stored all the same. */
export let refused: string[] = [];
/** Writes the text always, and only the pictures that are new. False, and nothing written, when another window has saved the paper since `was`:
 * looking and writing are one step, so of two windows that save at the same moment the second one knows. */
export async function savePaper(p: Paper, assets: Asset[], was = ''): Promise<boolean> {
  const no: string[] = [];
  for (const a of assets)
    if (written.get(key(p.id, a.name)) !== a.data)
      try {
        await putAsset(p.id, a);
        written.set(key(p.id, a.name), a.data);
      } catch {
        no.push(a.name);
      }
  refused = no;
  let mine = true;
  await tx('readwrite', 'papers', (s) => {
    const r = s.get(p.id);
    r.onsuccess = () => {
      const there = (r.result as Paper | undefined)?.rev;
      if (was && there && there !== was) mine = false;
      else s.put({ ...p, names: assets.map((a) => a.name) });
    };
    return r;
  });
  return mine;
}
export async function loadPaper(id: string): Promise<(Paper & { assets: Asset[] }) | undefined> {
  const p = await tx<Paper | undefined>('readonly', 'papers', (s) => s.get(id));
  if (!p) return;
  const got = p.assets ?? whole(await tx<(Asset | Piece)[]>('readonly', 'files', (s) => s.getAll(range(id))));
  if (!p.assets) for (const a of got) written.set(key(id, a.name), a.data);
  return { ...p, assets: got };
}
export const listPapers = async () =>
  (await tx<Paper[]>('readonly', 'papers', (s) => s.getAll())).sort((a, b) => b.time - a.time);
export const deletePaper = async (id: string) => {
  await tx('readwrite', 'papers', (s) => s.delete(id));
  await tx('readwrite', 'files', (s) => s.delete(range(id)));
  await tx('readwrite', 'history', (s) => s.delete(range(id)));
};
/** The running record of edits; see backup.ts. */
export const addHistory = (id: string, at: string, l: string) =>
  tx('readwrite', 'history', (s) => s.put(l, key(id, at)));
export async function historyOf(id: string): Promise<[string, string][]> {
  const [k, v] = await Promise.all([
    tx<IDBValidKey[]>('readonly', 'history', (s) => s.getAllKeys(range(id))),
    tx<string[]>('readonly', 'history', (s) => s.getAll(range(id))),
  ]);
  return k.slice(0, v.length).map((x, i) => [String(x), v[i]]);
}
export const dropHistory = (id: string, before: string) =>
  tx('readwrite', 'history', (s) => s.delete(IDBKeyRange.bound(`${id}/`, before, false, true)));
/** Every picture a paper has held, also those deleted from it since. */
export const picturesOf = async (id: string) =>
  whole(await tx<(Asset | Piece)[]>('readonly', 'files', (s) => s.getAll(range(id))));
export const getSetting = <T>(k: string) => tx<T | undefined>('readonly', 'settings', (s) => s.get(k));
export const setSetting = (k: string, v: unknown) =>
  tx('readwrite', 'settings', (s) => (v === undefined ? s.delete(k) : s.put(v, k)) as IDBRequest<unknown>);
/** Finds a picture in any stored paper, for figures copied from one paper to another. */
export async function findAsset(name: string): Promise<Asset | undefined> {
  const keys = await tx<IDBValidKey[]>('readonly', 'files', (s) => s.getAllKeys());
  const k = keys.find((x) => String(x).endsWith('/' + name));
  return k === undefined
    ? undefined
    : whole(
        await tx<(Asset | Piece)[]>('readonly', 'files', (s) =>
          s.getAll(IDBKeyRange.bound(k, `${String(k)}\u0001\uffff`)),
        ),
      ).find((a) => a.name === name);
}
/** The last words typed before a reload or crash; localStorage is the only store that writes at once. */
const RESCUE = 'rescue';
/** One for each paper: two windows may close at the same time. */ const slot = (id: string) => `${RESCUE}:${id}`;
export const putRescue = (id: string, rev: string, doc: unknown, name: string) => {
  try {
    localStorage.setItem(slot(id), JSON.stringify({ id, rev, doc, name }));
  } catch {
    /* too big: the normal save still runs */
  }
};
export const takeRescue = (id: string): { rev: string; doc: unknown; name?: string } | null => {
  const k = localStorage.getItem(slot(id)) ? slot(id) : RESCUE,
    s = localStorage.getItem(k);
  if (!s) return null;
  if (k === RESCUE && !s.startsWith(`{"id":"${id}"`)) return null;
  localStorage.removeItem(k);
  try {
    const r = JSON.parse(s);
    return r.id === id ? r : null;
  } catch {
    return null;
  }
};
export const clearRescue = (id: string) => localStorage.removeItem(slot(id));

export function usedAssets(doc: PMNode): Set<string> {
  const u = new Set<string>();
  doc.forEach((n) => {
    if (n.type.name === 'figure')
      for (const i of n.attrs.images) {
        if (i.asset) u.add(i.asset);
        if (i.from) u.add(i.from);
      }
    if (n.type.name === 'biography' && n.attrs.photo) u.add(n.attrs.photo);
  });
  return u;
}

/** Everything that is stored with a paper: its pictures, and the sound of spoken comments. */
export const heldAssets = (doc: PMNode) => new Set([...usedAssets(doc), ...voiceAssets(doc)]);

/** The saved file is an ordinary LaTeX project: main.tex plus figures. Spoken comments lie beside it; a project that goes to a journal is made without them. */
export async function toZip(doc: PMNode, assets: Assets, voice = true): Promise<Blob> {
  // A photo is packed already, and packing it again took most of the time of a save. A very large drawing is packed fast.
  const pack = (n: string, d: { length: number }) =>
    /\.(jpe?g|png|webp|webm|ogg|m4a|mp4)$/i.test(n)
      ? { compression: 'STORE' as const }
      : d.length > 4e6
        ? { compression: 'DEFLATE' as const, compressionOptions: { level: 1 } }
        : {};
  const z = new JSZip();
  const date = new Date(Date.UTC(1980, 0, 1));
  z.file('main.tex', toLatex(doc).tex, { date });
  for (const n of usedAssets(doc)) {
    const a = assets.get(n);
    if (a) {
      z.file(`figures/${n}`, a.data, { date, createFolders: false, ...pack(n, a.data) });
      if (a.orig)
        z.file(`figures/originals/${n.replace(/\.\w+$/, '')}${/\.\w+$/.exec(a.orig.name)?.[0] ?? ''}`, a.orig.data, {
          date,
          createFolders: false,
          ...pack(a.orig.name, a.orig.data),
        });
    }
  }
  if (voice && notesOf(doc).length) {
    z.file(VOICE_FILE, JSON.stringify({ v: 1, notes: notesOf(doc) }), { date, createFolders: false });
    for (const n of voiceAssets(doc)) {
      const a = assets.get(n);
      if (a) z.file(`review/${n}`, a.data, { date, createFolders: false, ...pack(n, a.data) });
    }
  }
  return z.generateAsync({ type: 'blob', compression: 'DEFLATE' });
}

export async function openFile(
  file: File,
  assets: Assets,
): Promise<{ doc: PMNode; missing: string[]; left?: string[] }> {
  let tex: string;
  const files = new Map<string, JSZip.JSZipObject>();
  if (/\.tex$/i.test(file.name)) tex = await file.text();
  else if (/\.(texpaper|zip)$/i.test(file.name)) {
    const z = await JSZip.loadAsync(await file.arrayBuffer());
    z.forEach((p, f) => {
      if (!f.dir && !p.startsWith('__MACOSX')) files.set(p, f);
    });
    const texs = [...files.keys()].filter((p) => /\.tex$/i.test(p));
    const src = new Map(await Promise.all(texs.map(async (p) => [p, await files.get(p)!.async('string')] as const)));
    const main =
      texs.find((p) => /(^|\/)main\.tex$/.test(p) && src.get(p)!.includes('\\documentclass')) ??
      texs.find((p) => src.get(p)!.includes('\\documentclass')) ??
      texs[0];
    if (!main) throw new Error('This zip has no .tex file in it.');
    const dir = main.includes('/') ? main.slice(0, main.lastIndexOf('/') + 1) : '';
    const expand = (s: string, d = 0): string =>
      d > 6
        ? s
        : s.replace(/^([^%\n]*)\\(?:input|include)\s*\{([^}]+)\}/gm, (m, pre, p) => {
            const t = src.get(dir + p) ?? src.get(`${dir}${p}.tex`);
            return t === undefined ? m : pre + expand(t, d + 1);
          });
    tex = expand(src.get(main)!);
  } else throw new Error('Open a .texpaper, .zip or .tex file.');
  assets.clear();
  const names = new Map<string, string>();
  const missing: string[] = [];
  const jobs: Promise<void>[] = [];
  const renamed = new Map<string, string>();
  const pathFor = (p: string) => {
    const c = p.replace(/^\.\//, '');
    const all = [...files.keys()].filter((f) => !/(^|\/)originals\//.test(f));
    const re = /\.(pdf|png|jpe?g|svg)$/i;
    return (
      all.find((f) => f === c || f.endsWith('/' + c)) ??
      all.find((f) => re.test(f) && (f.replace(re, '') === c || f.replace(re, '').endsWith('/' + c))) ??
      all.find(
        (f) =>
          re.test(f) &&
          f.split('/').pop()!.replace(re, '') ===
            c
              .split('/')
              .pop()!
              .replace(/\.\w+$/, ''),
      )
    );
  };
  // The original of a picture has its name. Older files have the author's own file name there, which counts only when it can belong to one picture alone.
  const stemOf = (p: string) =>
      p
        .split('/')
        .pop()!
        .replace(/\.\w+$/, ''),
    originals = [...files.keys()].filter((f) => /(^|\/)originals\//.test(f)),
    stems = [...files.keys()].filter((f) => /\.(pdf|png|jpe?g)$/i.test(f) && !originals.includes(f)).map(stemOf),
    bare = (s: string) => s.replace(/-[a-z0-9]{4}(-\d+)?$/, '');
  const originalOf = (stem: string) => {
    const own = originals.find((f) => stemOf(f) === stem);
    if (own || bare(stem) === stem) return own;
    const l = originals.filter((f) => !stems.includes(stemOf(f)) && plainStem(stemOf(f)) === bare(stem));
    return l.length === 1 && stems.filter((s) => bare(s) === bare(stem)).length === 1 ? l[0] : undefined;
  };
  const taken = new Set<string>();
  const asset = (p: string) => {
    const known = names.get(p);
    if (known) return known;
    const hit = pathFor(p);
    let n = (hit ?? p).split('/').pop()!;
    if (!/\.\w+$/.test(n)) n += '.png';
    const stem = n.replace(/\.\w+$/, ''),
      ext = n.slice(stem.length);
    for (let i = 2; taken.has(n); i++) n = `${stem}-${i}${ext}`;
    taken.add(n);
    names.set(p, n);
    if (hit)
      jobs.push(
        files
          .get(hit)!
          .async('uint8array')
          .then(async (d) => {
            const o = originalOf(stemOf(hit));
            const real = await assets.add(new Blob([d as BlobPart], { type: guessMime(hit) }), n, true);
            if (real !== n) renamed.set(n, real);
            const a = assets.get(real);
            if (o && a)
              a.orig = { name: o.split('/').pop()!, mime: guessMime(o), data: await files.get(o)!.async('uint8array') };
          })
          .catch(() => {
            missing.push(p);
          }),
      );
    else missing.push(p);
    return n;
  };
  const bibs = await Promise.all([...files].filter(([p]) => /\.bib$/i.test(p)).map(([, f]) => f.async('string')));
  const entries = new Map(bibs.flatMap((b) => parseBibtex(b)).map((e) => [e.key, e]));
  const left: string[] = [];
  let doc = parseLatex(tex, {
    asset,
    left: (x) => left.push(x),
    bib: (keys) =>
      keys.map((k) => {
        const e = entries.get(k);
        return e
          ? formatEntry(e)
          : schema.nodes.bibitem.create({ id: k }, schema.text(`${k} (not found in the .bib file)`));
      }),
  });
  await Promise.all(jobs);
  // A converted picture (SVG, TIFF) got another extension.
  if (renamed.size) {
    const j = JSON.stringify(doc.toJSON(), (k, v) =>
      (k === 'asset' || k === 'photo' || k === 'from') && renamed.has(v) ? renamed.get(v) : v,
    );
    doc = schema.nodeFromJSON(JSON.parse(j));
  }
  const said = [...files.keys()].find((p) => p === VOICE_FILE || p.endsWith('/' + VOICE_FILE));
  if (said) {
    const voice = readNotes(await files.get(said)!.async('string')),
      dir = said.slice(0, -'voice.json'.length);
    if (voice.length) doc = doc.type.create({ ...doc.attrs, voice }, doc.content);
    for (const n of voiceAssets(doc)) {
      const f = files.get(dir + n);
      if (f) assets.put({ name: n, mime: soundMime(n), data: await f.async('uint8array'), w: 0, h: 0 });
    }
  }
  doc.check();
  return { doc, missing, left };
}
