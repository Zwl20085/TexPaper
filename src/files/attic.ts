/**
 * One file for the old versions of a paper, `.texhistory`. Every version comes back byte for byte as the file it was.
 * A paper file is a zip, so it is cut at the edges of what is packed in it. A piece that was met before, such as a picture, is only
 * named, never stored again. Pieces are known by the hash of their bytes, never by the name of the picture, so two pictures
 * with one name cannot be mixed up.
 *
 * The file is a row of records that are only ever added: "TXPH", length and checksum of a head, the head as JSON, then `n` bytes.
 *   H  begins the file          C  a piece, as it lies in the zip (`m` 8: deflated)
 *   V  a version: its pieces, and in the bytes what lies between them
 *   M  the small versions that led to a version, as the text of a backup file, and the pictures they need
 * A damaged record costs what needs it, and nothing else.
 */
import type { Asset } from './assets';
import { crc } from './backup';

type Pic = {
  name: string;
  mime: string;
  w: number;
  h: number;
  d: string;
  p?: string;
  o?: { name: string; mime: string; d: string };
};
type Head = { n: number } & (
  | { k: 'H'; v: 1; title: string }
  | { k: 'C'; sha: string; raw: string; m: 0 | 8 }
  | { k: 'V'; name: string; time: number; size: number; sha: string; at: (string | number)[] }
  | { k: 'M'; of: string; sha: string; count: number; pics: Pic[] }
);
type V = Extract<Head, { k: 'V' }>;
type M = Extract<Head, { k: 'M' }>;
/** A version in the file. `sha` is the hash of the paper file, and tells versions apart. */
export interface Old {
  name: string;
  time: number;
  size: number;
  sha: string;
  /** How many small versions lie under it. */ small: number;
}
export interface Small {
  text: string;
  count: number;
  assets: Asset[];
}

const enc = new TextEncoder(),
  dec = new TextDecoder(),
  SIGN = 'TXPH';
export const shaOf = async (d: Uint8Array) =>
  [...new Uint8Array(await crypto.subtle.digest('SHA-256', d as BufferSource))]
    .map((x) => x.toString(16).padStart(2, '0'))
    .join('');
const bytes = async (b: Blob) => new Uint8Array(await b.arrayBuffer());
const pipe = async (d: Uint8Array, t: CompressionStream | DecompressionStream) =>
  bytes(await new Response(new Blob([d as BlobPart]).stream().pipeThrough(t as never)).blob());
const inflate = (d: Uint8Array) => pipe(d, new DecompressionStream('deflate-raw')),
  deflate = (d: Uint8Array) => pipe(d, new CompressionStream('deflate-raw'));

/** Where the packed contents lie in a zip. Nothing for a file that is no plain zip; it is then one piece. */
export function cuts(d: Uint8Array): { from: number; to: number; m: number }[] {
  const v = new DataView(d.buffer, d.byteOffset, d.byteLength),
    out: { from: number; to: number; m: number }[] = [];
  try {
    let e = d.length - 22;
    while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
    if (e < 0) return [];
    let p = v.getUint32(e + 16, true);
    for (let i = v.getUint16(e + 10, true); i > 0; i--) {
      if (v.getUint32(p, true) !== 0x02014b50) return [];
      const at = v.getUint32(p + 42, true),
        size = v.getUint32(p + 20, true),
        m = v.getUint16(p + 10, true);
      if (v.getUint32(at, true) !== 0x04034b50) return [];
      const from = at + 30 + v.getUint16(at + 26, true) + v.getUint16(at + 28, true);
      if (from + size > d.length) return [];
      out.push({ from, to: from + size, m });
      p += 46 + v.getUint16(p + 28, true) + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
    }
  } catch {
    return [];
  }
  out.sort((a, b) => a.from - b.from);
  return out.every((c, i) => !i || c.from >= out[i - 1].to) ? out : [];
}

export class Attic {
  title = '';
  /** Records that could not be read. */ broken = 0;
  private vs = new Map<string, { h: V; at: Blob }>();
  private ms = new Map<string, { h: M; at: Blob }>();
  private cs = new Map<string, { m: 0 | 8; at: Blob }>();
  private raws = new Map<string, string>();
  private added: BlobPart[] = [];
  private constructor(private was: Blob) {}
  static start(title: string) {
    const a = new Attic(new Blob([]));
    a.title = title;
    a.write({ k: 'H', v: 1, title, n: 0 }, new Uint8Array(0));
    return a;
  }
  static async open(file: Blob): Promise<Attic> {
    const a = new Attic(file);
    let p = 0,
      body = 0,
      any = false;
    while (p < file.size) {
      const h = await a.head(p);
      if (h) {
        const from = p + 12 + h.len,
          to = from + h.h.n;
        if (to <= file.size) {
          a.keep(h.h, file.slice(from, to));
          any = true;
          body = from;
          p = to;
          continue;
        }
      }
      // Something is missing or wrong here. The next record is looked for from the last place that was sure.
      a.broken++;
      const q = await a.next(Math.max(body, h ? p + 12 : 0), p);
      if (q < 0) break;
      p = q;
      body = p + 12;
    }
    if (!any) throw new Error('This is not a history file of TexPaper.');
    return a;
  }
  private async head(p: number): Promise<{ h: Head; len: number } | null> {
    const f = await bytes(this.was.slice(p, p + 12));
    if (f.length < 12 || dec.decode(f.subarray(0, 4)) !== SIGN) return null;
    const v = new DataView(f.buffer),
      len = v.getUint32(4, true);
    if (len > 5e7 || p + 12 + len > this.was.size) return null;
    const t = dec.decode(await bytes(this.was.slice(p + 12, p + 12 + len)));
    if (parseInt(crc(t), 16) !== v.getUint32(8, true)) return null;
    try {
      return { h: JSON.parse(t), len };
    } catch {
      return null;
    }
  }
  /** The next sound record from `p` on, other than the one at `not`. */
  private async next(p: number, not: number): Promise<number> {
    for (const step = 1 << 20; p < this.was.size; p += step) {
      const d = await bytes(this.was.slice(p, p + step + 3));
      for (let i = d.indexOf(84); i >= 0; i = d.indexOf(84, i + 1))
        if (d[i + 1] === 88 && d[i + 2] === 80 && d[i + 3] === 72 && p + i !== not) {
          const h = await this.head(p + i);
          if (h && p + i + 12 + h.len + h.h.n <= this.was.size) return p + i;
        }
    }
    return -1;
  }
  private keep(h: Head, at: Blob) {
    if (h.k === 'H') this.title ||= h.title;
    else if (h.k === 'V') this.vs.set(h.sha, { h, at });
    else if (h.k === 'M') this.ms.set(h.of, { h, at });
    else if (h.k === 'C') {
      this.cs.set(h.sha, { m: h.m, at });
      if (h.raw) this.raws.set(h.raw, h.sha);
    }
  }
  private write(h: Head, d: Uint8Array) {
    const j = JSON.stringify(h),
      t = enc.encode(j),
      f = new Uint8Array(12),
      v = new DataView(f.buffer),
      at = new Blob([d as BlobPart]);
    f.set(enc.encode(SIGN));
    v.setUint32(4, t.length, true);
    v.setUint32(8, parseInt(crc(j), 16), true);
    this.added.push(f, t, at);
    this.keep(h, at);
  }

  /** What is new since the file was opened: it goes to the end of the file. */
  fresh(): Blob {
    return new Blob(this.added);
  }
  whole(): Blob {
    return new Blob([this.was, ...this.added]);
  }
  list(): Old[] {
    return [...this.vs.values()].map(({ h }) => ({
      name: h.name,
      time: h.time,
      size: h.size,
      sha: h.sha,
      small: this.ms.get(h.sha)?.h.count ?? 0,
    }));
  }
  has(sha: string) {
    return this.vs.has(sha);
  }

  private async piece(sha: string): Promise<Uint8Array> {
    const c = this.cs.get(sha),
      d = c && (await bytes(c.at));
    if (!d || (await shaOf(d)) !== sha) throw new Error('A part of it is damaged in the history file.');
    return d;
  }
  /** Puts a paper file in. A file that is there already is not stored again. */
  async add(name: string, time: number, d: Uint8Array): Promise<string> {
    const sha = await shaOf(d);
    if (
      this.vs.has(sha) &&
      (await this.restore(sha).then(
        () => true,
        () => false,
      ))
    )
      return sha;
    /* Not there yet, or damaged there. */ const at: V['at'] = [],
      glue: Uint8Array[] = [];
    let p = 0;
    const between = (to: number) => {
        if (to > p) {
          at.push(to - p);
          glue.push(d.subarray(p, to));
        }
      },
      big = cuts(d).filter((c) => c.to - c.from > 500);
    for (const c of big.length ? big : d.length ? [{ from: 0, to: d.length, m: -1 }] : []) {
      between(c.from);
      const x = d.subarray(c.from, c.to),
        id = await shaOf(x);
      if (
        !this.cs.has(id) ||
        !(await this.piece(id).then(
          () => true,
          () => false,
        ))
      ) {
        const raw = c.m === 8 ? await inflate(x).then(shaOf, () => '') : c.m ? '' : id;
        this.write({ k: 'C', sha: id, raw, m: raw && c.m === 8 ? 8 : 0, n: x.length }, x);
      }
      at.push(id);
      p = c.to;
    }
    between(d.length);
    this.write(
      { k: 'V', name, time, size: d.length, sha, at, n: glue.reduce((n, g) => n + g.length, 0) },
      await bytes(new Blob(glue as BlobPart[])),
    );
    return sha;
  }
  /** The paper file as it was. It is compared with its hash first, so this gives the right bytes or an error. */
  async restore(sha: string): Promise<Uint8Array> {
    const v = this.vs.get(sha);
    if (!v) throw new Error('This version is not in the history file.');
    const glue = await bytes(v.at),
      out = new Uint8Array(v.h.size);
    let p = 0,
      g = 0;
    for (const a of v.h.at) {
      const x = typeof a === 'number' ? glue.subarray(g, (g += a)) : await this.piece(a);
      if (p + x.length > out.length) break;
      out.set(x, p);
      p += x.length;
    }
    if (p !== out.length || (await shaOf(out)) !== sha) throw new Error('This version is damaged in the history file.');
    return out;
  }
  private async picture(d: Uint8Array): Promise<string> {
    const raw = await shaOf(d);
    if (
      !(await this.raw(raw).then(
        () => true,
        () => false,
      ))
    )
      this.write({ k: 'C', sha: raw, raw, m: 0, n: d.length }, d);
    return raw;
  }
  private async raw(raw: string): Promise<Uint8Array> {
    const id = this.raws.get(raw);
    if (!id) throw new Error('A picture is damaged in the history file.');
    const d = await this.piece(id);
    return this.cs.get(id)!.m === 8 ? inflate(d) : d;
  }
  /** Puts the small versions under their version. */
  async under(sha: string, s: Small): Promise<void> {
    if (
      !this.vs.has(sha) ||
      (await this.small(sha).then(
        (x) => x && x.assets.length >= s.assets.length,
        () => false,
      ))
    )
      return;
    const pics: Pic[] = [];
    for (const a of s.assets)
      pics.push({
        name: a.name,
        mime: a.mime,
        w: a.w,
        h: a.h,
        d: await this.picture(a.data),
        ...(a.preview ? { p: await this.picture(a.preview) } : {}),
        ...(a.orig ? { o: { name: a.orig.name, mime: a.orig.mime, d: await this.picture(a.orig.data) } } : {}),
      });
    const z = await deflate(enc.encode(s.text));
    this.write({ k: 'M', of: sha, sha: await shaOf(z), count: s.count, pics, n: z.length }, z);
  }
  /** The small versions of a version: the text of a backup file, which has a checksum in each line, and the pictures. */
  async small(sha: string): Promise<Small | null> {
    const m = this.ms.get(sha);
    if (!m) return null;
    const z = await bytes(m.at);
    if ((await shaOf(z)) !== m.h.sha) throw new Error('The small versions are damaged in the history file.');
    const assets: Asset[] = [];
    for (const p of m.h.pics)
      try {
        assets.push({
          name: p.name,
          mime: p.mime,
          w: p.w,
          h: p.h,
          data: await this.raw(p.d),
          ...(p.p ? { preview: await this.raw(p.p) } : {}),
          ...(p.o ? { orig: { name: p.o.name, mime: p.o.mime, data: await this.raw(p.o.d) } } : {}),
        });
      } catch {
        /* The versions without this picture are still good. */
      }
    return { text: dec.decode(await inflate(z)), count: m.h.count, assets };
  }
}
