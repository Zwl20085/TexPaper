import JSZip from 'jszip';
import type { Node as PMNode } from 'prosemirror-model';
import { Assets, guessMime, type Asset } from './assets';
import { toLatex } from './latex/export';
import { parseLatex } from './latex/parse';
import { formatEntry, parseBibtex } from './bibtex';
import { schema } from './schema';

export interface Paper { id: string; name: string; time: number; doc: unknown; assets: Asset[] }
const open = () => new Promise<IDBDatabase>((ok, no) => { const r = indexedDB.open('ieee-paper-editor', 1); r.onupgradeneeded = () => r.result.createObjectStore('papers', { keyPath: 'id' }); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
let db: Promise<IDBDatabase> | null = null;
async function tx<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const d = await (db ??= open()); return new Promise((ok, no) => { const t = d.transaction('papers', mode); const r = f(t.objectStore('papers')); t.oncomplete = () => ok(r.result); t.onerror = () => no(t.error); t.onabort = () => no(t.error); });
}
export const savePaper = (p: Paper) => tx('readwrite', (s) => s.put(p));
export const loadPaper = (id: string) => tx<Paper | undefined>('readonly', (s) => s.get(id));
export const listPapers = async () => (await tx<Paper[]>('readonly', (s) => s.getAll())).sort((a, b) => b.time - a.time);
export const deletePaper = (id: string) => tx('readwrite', (s) => s.delete(id));

export function usedAssets(doc: PMNode): Set<string> {
  const u = new Set<string>(); doc.forEach((n) => { if (n.type.name === 'figure') for (const i of n.attrs.images) u.add(i.asset); if (n.type.name === 'biography' && n.attrs.photo) u.add(n.attrs.photo); }); return u;
}

/** The saved file is an ordinary LaTeX project: main.tex plus figures. */
export async function toZip(doc: PMNode, assets: Assets): Promise<Blob> {
  const z = new JSZip(); const date = new Date(Date.UTC(1980, 0, 1)); z.file('main.tex', toLatex(doc).tex, { date });
  for (const n of usedAssets(doc)) { const a = assets.get(n); if (a) z.file(`figures/${n}`, a.data, { date, createFolders: false }); }
  return z.generateAsync({ type: 'blob', compression: 'DEFLATE' });
}

export async function openFile(file: File, assets: Assets): Promise<{ doc: PMNode; missing: string[] }> {
  let tex: string; const files = new Map<string, JSZip.JSZipObject>();
  if (/\.tex$/i.test(file.name)) tex = await file.text();
  else if (/\.zip$/i.test(file.name)) {
    const z = await JSZip.loadAsync(await file.arrayBuffer()); z.forEach((p, f) => { if (!f.dir && !p.startsWith('__MACOSX')) files.set(p, f); });
    const texs = [...files.keys()].filter((p) => /\.tex$/i.test(p)); const src = new Map(await Promise.all(texs.map(async (p) => [p, await files.get(p)!.async('string')] as const)));
    const main = texs.find((p) => /(^|\/)main\.tex$/.test(p) && src.get(p)!.includes('\\documentclass')) ?? texs.find((p) => src.get(p)!.includes('\\documentclass')) ?? texs[0]; if (!main) throw new Error('This zip has no .tex file in it.');
    const dir = main.includes('/') ? main.slice(0, main.lastIndexOf('/') + 1) : ''; const expand = (s: string, d = 0): string => d > 6 ? s : s.replace(/^([^%\n]*)\\(?:input|include)\s*\{([^}]+)\}/gm, (m, pre, p) => { const t = src.get(dir + p) ?? src.get(`${dir}${p}.tex`); return t === undefined ? m : pre + expand(t, d + 1); });
    tex = expand(src.get(main)!);
  } else throw new Error('Open a .zip or .tex file.');
  assets.clear(); const names = new Map<string, string>(); const missing: string[] = []; const jobs: Promise<void>[] = [];
  const pathFor = (p: string) => { const c = p.replace(/^\.\//, ''); const all = [...files.keys()]; const re = /\.(pdf|png|jpe?g|svg)$/i; return all.find((f) => f === c || f.endsWith('/' + c)) ?? all.find((f) => re.test(f) && (f.replace(re, '') === c || f.replace(re, '').endsWith('/' + c))) ?? all.find((f) => re.test(f) && f.split('/').pop()!.replace(re, '') === c.split('/').pop()!.replace(/\.\w+$/, '')); };
  const taken = new Set<string>();
  const asset = (p: string) => {
    const known = names.get(p); if (known) return known; const hit = pathFor(p); let n = (hit ?? p).split('/').pop()!; if (!/\.\w+$/.test(n)) n += '.png';
    const stem = n.replace(/\.\w+$/, ''), ext = n.slice(stem.length); for (let i = 2; taken.has(n); i++) n = `${stem}-${i}${ext}`; taken.add(n);
    if (hit && /\.svg$/i.test(n)) n = n.replace(/\.svg$/i, '.png'); names.set(p, n);
    if (hit) jobs.push(files.get(hit)!.async('uint8array').then(async (d) => { await assets.add(new Blob([d as BlobPart], { type: guessMime(hit) }), n, true); }).catch(() => { missing.push(p); })); else missing.push(p); return n;
  };
  const bibs = await Promise.all([...files].filter(([p]) => /\.bib$/i.test(p)).map(([, f]) => f.async('string'))); const entries = new Map(bibs.flatMap((b) => parseBibtex(b)).map((e) => [e.key, e]));
  const doc = parseLatex(tex, { asset, bib: (keys) => keys.map((k) => { const e = entries.get(k); return e ? formatEntry(e) : schema.nodes.bibitem.create({ id: k }, schema.text(`${k} (not found in the .bib file)`)); }) });
  await Promise.all(jobs); doc.check(); return { doc, missing };
}
