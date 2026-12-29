import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import type { Node as PMNode } from 'prosemirror-model';
import { hash, writeWhole } from '../../desktop/files.js';
import { Assets, guessMime } from '../files/assets';
import { openFile, toZip, usedAssets } from '../files/storage';
import { convertInApp } from './host';
import { fail } from './fail';

/** Width, height and whether pdfTeX and Word take the picture as it is; the app redraws the others on white. */
export function readPicture(d: Uint8Array): { ext: string; w: number; h: number; plain: boolean } | null {
  const v = new DataView(d.buffer, d.byteOffset, d.byteLength),
    at = (i: number, s: string) => [...s].every((c, k) => d[i + k] === c.charCodeAt(0));
  if (d[0] === 0x89 && at(1, 'PNG') && d.length > 33)
    return {
      ext: '.png',
      w: v.getUint32(16),
      h: v.getUint32(20),
      plain:
        d[24] !== 16 &&
        d[25] !== 4 &&
        d[25] !== 6 &&
        d[28] === 0 &&
        !Buffer.from(d.buffer, d.byteOffset, Math.min(d.length, 65536)).includes('tRNS'),
    };
  if (at(0, '%PDF')) return { ext: '.pdf', w: 0, h: 0, plain: true };
  if (d[0] === 0xff && d[1] === 0xd8)
    for (let i = 2; i + 9 < d.length && d[i] === 0xff;) {
      const m = d[i + 1],
        len = v.getUint16(i + 2);
      if (m === 0xe1) return { ext: '.jpg', w: 0, h: 0, plain: false };
      if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m))
        return { ext: '.jpg', w: v.getUint16(i + 7), h: v.getUint16(i + 5), plain: d[i + 9] !== 4 };
      i += 2 + len;
    }
  return null;
}
/** Pictures inside a saved paper are already in their final form, so they are kept byte for byte. */
class Kept extends Assets {
  constructor(private strict: boolean) {
    super();
  }
  override async add(file: Blob, fileName: string): Promise<string> {
    const data = new Uint8Array(await file.arrayBuffer()),
      p = readPicture(data);
    if (!p || (!this.strict && !p.plain)) throw new Error('has to be converted');
    const n = fileName.split('/').pop()!;
    this.put({ name: n, mime: guessMime(n), data, w: p.w, h: p.h });
    return n;
  }
}

export interface Paper {
  path: string;
  name: string;
  doc: PMNode;
  assets: Assets;
  /** Of the file as it was read. */ disk: string;
  missing: string[];
  own: boolean;
}
/** Writes a file, with plain words when that is not possible. */
export async function writeOut(to: string, data: Uint8Array | string): Promise<void> {
  const dir = path.dirname(to);
  if (
    !(await stat(dir).then(
      (s) => s.isDirectory(),
      () => false,
    ))
  )
    fail(`Not written: there is no folder ${dir}`);
  // A new file takes the place of the old one, which a write protection would not stop on every system.
  const old = await stat(to).catch(() => null);
  if (old?.isDirectory()) fail(`Not written: ${to} is a folder`);
  if (old && !(old.mode & 0o222)) fail(`Not written: ${to} is read-only.`);
  try {
    await writeWhole(to, data);
  } catch (e) {
    const c = (e as NodeJS.ErrnoException).code;
    fail(
      `Not written: ${c === 'ENOSPC' ? 'the disk is full' : c === 'EACCES' || c === 'EPERM' || c === 'EROFS' ? `${to} may not be written` : (e as Error).message}.`,
    );
  }
}
const words = (e: unknown, p: string) => {
  const c = (e as NodeJS.ErrnoException).code;
  return c === 'ENOENT' ? `There is no file ${p}` : c === 'EISDIR' ? `${p} is a folder` : (e as Error).message;
};
export async function openPaper(file: string): Promise<Paper> {
  const p = path.resolve(file);
  if (!/\.(texpaper|zip|tex)$/i.test(p))
    fail(`${path.basename(p)}: only .texpaper, .zip and .tex files can be read. A .docx cannot be opened.`);
  let data: Buffer;
  try {
    data = await readFile(p);
  } catch (e) {
    return fail(words(e, p));
  }
  const own = /\.texpaper$/i.test(p),
    name = path.basename(p).replace(/\.\w+$/, ''),
    read = async (d: Uint8Array, n: string, strict: boolean) => {
      const assets = new Kept(strict);
      return { assets, ...(await openFile(new File([d as BlobPart], n), assets)) };
    };
  let r;
  try {
    r = await read(data, path.basename(p), own);
  } catch (e) {
    return fail(
      `${path.basename(p)} could not be opened: ${/zip|corrupt|end of data/i.test((e as Error).message) ? 'the file is damaged, or it is not a paper.' : (e as Error).message}`,
    );
  }
  return { path: p, name, doc: r.doc, assets: r.assets, disk: hash(data), missing: r.missing, own };
}
const exists = (p: string) =>
  stat(p).then(
    () => true,
    () => false,
  );
/** Writes the paper back, unless the file has changed since it was read. */
export async function savePaperFile(p: Paper, doc: PMNode, to = p.path): Promise<void> {
  if (!/\.texpaper$/i.test(to))
    fail('Changes can only be written to a .texpaper file. Use "import" to make one from a .tex file or a .zip.');
  const lost = [...usedAssets(doc)].filter((n) => !p.assets.get(n));
  if (lost.length && p.own)
    fail(`Not written: these pictures could not be read, and writing would lose them: ${lost.join(', ')}`);
  const data = new Uint8Array(await (await toZip(doc, p.assets)).arrayBuffer());
  if (to === p.path) {
    const now = await readFile(to).then(hash, () => '');
    if (now !== p.disk)
      fail('Not written: the file was changed by someone else a moment ago. Read it again, then repeat the change.');
  } else if (await exists(to)) fail(`${to} exists already. Choose another name.`);
  await writeOut(to, data);
  p.disk = hash(data);
}
export async function addPicture(a: Assets, file: string): Promise<string> {
  let d: Uint8Array;
  try {
    d = new Uint8Array(await readFile(file));
  } catch (e) {
    return fail(words(e, file));
  }
  const p = readPicture(d);
  if (p?.plain) {
    const n = a.uniqueName(path.basename(file).replace(/\.\w+$/, '') + p.ext, d);
    a.put({ name: n, mime: guessMime(n), data: d, w: p.w, h: p.h });
    return n;
  }
  const c = await convertInApp(d, path.basename(file));
  const n = a.uniqueName(path.basename(file).replace(/\.\w+$/, '') + c.ext, c.data);
  a.put({ name: n, mime: c.mime, data: c.data, w: c.w, h: c.h, orig: c.orig });
  return n;
}
