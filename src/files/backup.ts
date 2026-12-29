import type { Node as PMNode } from 'prosemirror-model';
import type { Transaction } from 'prosemirror-state';
import { Step } from 'prosemirror-transform';
import type { Asset } from './assets';
import { desk } from './desktop';
import { docFromJSON, schema } from '../model/schema';
import { addHistory, dropHistory, getSetting, historyOf, picturesOf, setSetting } from './storage';

/**
 * A running record of a paper: a full copy now and then, and every edit in between.
 * It is plain text, one record a line, each with its own checksum. Lines are only ever added,
 * so a damaged or cut-off file still gives back everything outside the damaged part.
 * The same lines go to the browser's store and, when a folder is chosen, to a real file.
 */
type Rec =
  | { k: 'H'; v: 1; id: string; name: string; t: number }
  | { k: 'S'; c: string; n: number; t: number; who: string; name: string; z: string }
  | { k: 'E'; c: string; n: number; t: number; who: string; s: unknown[] }
  | {
      k: 'A';
      name: string;
      mime: string;
      w: number;
      h: number;
      d: string;
      p?: string;
      o?: { name: string; mime: string; d: string };
    };

const CRC = Uint32Array.from({ length: 256 }, (_, i) => {
  let c = i;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
export function crc(s: string): string {
  let c = ~0;
  for (let i = 0; i < s.length; i++) {
    const x = s.charCodeAt(i);
    c = CRC[(c ^ x) & 255] ^ (c >>> 8);
    if (x > 255) c = CRC[(c ^ (x >> 8)) & 255] ^ (c >>> 8);
  }
  return (~c >>> 0).toString(16).padStart(8, '0');
}
const line = (r: Rec) => {
  const j = JSON.stringify(r);
  return `${crc(j)} ${j}\n`;
};
const b64 = (d: Uint8Array) => {
  let s = '';
  for (let i = 0; i < d.length; i += 32768) s += String.fromCharCode(...d.subarray(i, i + 32768));
  return btoa(s);
};
const unb64 = (s: string) => {
  const t = atob(s),
    o = new Uint8Array(t.length);
  for (let i = 0; i < t.length; i++) o[i] = t.charCodeAt(i);
  return o;
};
const pipe = async (d: Uint8Array, t: CompressionStream | DecompressionStream) =>
  new Uint8Array(await new Response(new Blob([d as BlobPart]).stream().pipeThrough(t as never)).arrayBuffer());
const pack = async (doc: PMNode) =>
  b64(await pipe(new TextEncoder().encode(JSON.stringify(doc.toJSON())), new CompressionStream('deflate')));
const unpack = async (z: string) =>
  JSON.parse(new TextDecoder().decode(await pipe(unb64(z), new DecompressionStream('deflate'))));
const assetLine = (a: Asset) =>
  line({
    k: 'A',
    name: a.name,
    mime: a.mime,
    w: a.w,
    h: a.h,
    d: b64(a.data),
    ...(a.preview ? { p: b64(a.preview) } : {}),
    ...(a.orig ? { o: { name: a.orig.name, mime: a.orig.mime, d: b64(a.orig.data) } } : {}),
  });

// ---------- reading ----------
export interface Point {
  /** Its place in the record. */ at: string;
  t: number;
  who: string;
  name: string;
  added: string;
  removed: number;
  /** Rebuilds the paper as it was. */ doc(): Promise<PMNode>;
}
export interface Backup {
  name: string;
  id: string;
  points: Point[];
  assets: Asset[];
  broken: number;
}
/** The lines of a file, a part at a time: one with many pictures is longer than a string can be. */
export async function* linesOf(f: Bytes): AsyncGenerator<string> {
  const dec = new TextDecoder();
  let rest: string[] = [];
  for (let p = 0; p < f.size; p += 8e6) {
    const a = dec.decode(await f.slice(p, Math.min(f.size, p + 8e6)).arrayBuffer(), { stream: true }).split('\n');
    rest.push(a.shift()!);
    if (a.length) {
      yield `${rest.join('')}\n`;
      rest = [a.pop()!];
      for (const l of a) yield `${l}\n`;
    }
  }
  const end = rest.join('') + dec.decode();
  if (end) yield end;
}
export async function allLines(f: Bytes): Promise<string[]> {
  const o: string[] = [];
  for await (const l of linesOf(f)) o.push(l);
  return o;
}
export function readBackup(text: string | string[]): Backup {
  const out: Backup = { name: 'Recovered paper', id: '', points: [], assets: [], broken: 0 };
  const full = new Map<string, Extract<Rec, { k: 'S' }>>(),
    edits = new Map<string, Extract<Rec, { k: 'E' }>>();
  const names = new Map<string, string>(),
    list: { c: string; n: number; t: number; who: string; name: string; s: unknown[] }[] = [];
  const seen = new Set<string>();
  for (const l of typeof text === 'string' ? text.split('\n') : text) {
    if (!l.trim()) continue;
    const j = l.slice(9).replace(/\r?\n?$/, '');
    if (crc(j) !== l.slice(0, 8)) {
      out.broken++;
      continue;
    }
    let r: Rec;
    try {
      r = JSON.parse(j);
    } catch {
      out.broken++;
      continue;
    }
    if (r.k === 'H') {
      out.name = r.name;
      out.id = r.id;
    } else if (r.k === 'A') {
      if (!seen.has(r.name)) {
        seen.add(r.name);
        out.assets.push({
          name: r.name,
          mime: r.mime,
          w: r.w,
          h: r.h,
          data: unb64(r.d),
          ...(r.p ? { preview: unb64(r.p) } : {}),
          ...(r.o ? { orig: { name: r.o.name, mime: r.o.mime, data: unb64(r.o.d) } } : {}),
        });
      }
    } else {
      const key = `${r.c}/${r.n}`;
      if (r.k === 'S') {
        if (!full.has(key)) {
          full.set(key, r);
          names.set(r.c, r.name);
          out.name = r.name;
          if (!edits.has(key)) list.push({ ...r, s: [] });
        }
      } else if (!edits.has(key)) {
        edits.set(key, r);
        list.push({ ...r, name: names.get(r.c) ?? out.name });
      }
    }
  }
  const base = (c: string, n: number) => {
    for (let k = n; k >= 0; k--) {
      if (full.has(`${c}/${k}`)) return k;
      if (!edits.has(`${c}/${k}`)) return -1;
    }
    return -1;
  };
  for (const e of list) {
    const from = base(e.c, e.n);
    if (from < 0) {
      out.broken++;
      continue;
    }
    let added = '',
      removed = 0;
    for (const s of e.s as { slice?: { content?: unknown[] }; from?: number; to?: number }[]) {
      const w = JSON.stringify(s.slice?.content ?? []);
      for (const m of w.matchAll(/"text":"((?:[^"\\]|\\.)*)"/g)) added += JSON.parse(`"${m[1]}"`);
      removed += Math.max(0, (s.to ?? 0) - (s.from ?? 0));
    }
    out.points.push({
      at: `${e.c}/${e.n}`,
      t: e.t,
      who: e.who,
      name: e.name,
      added,
      removed,
      async doc() {
        let d = docFromJSON(await unpack(full.get(`${e.c}/${from}`)!.z));
        for (let k = from + 1; k <= e.n; k++)
          for (const s of edits.get(`${e.c}/${k}`)!.s) {
            const r = Step.fromJSON(schema, s).apply(d);
            if (!r.doc) throw new Error(r.failed ?? 'This version could not be rebuilt.');
            d = r.doc;
          }
        d.check();
        return d;
      },
    });
  }
  out.points.sort((a, b) => a.t - b.t);
  return out;
}
/** Some states of a record, next to each other, as a record of their own that needs nothing else. Of the full copies one in four stays. */
export async function excerpt(text: string, points: Point[]): Promise<string> {
  const want = new Set(points.map((p) => p.at)),
    full = new Map<string, string>(),
    edit = new Map<string, string>();
  let out = line({ k: 'H', v: 1, id: '', name: points[0]?.name ?? '', t: points[0]?.t ?? 0 }),
    n = 0;
  for (const l of text.split('\n')) {
    const m = /^([0-9a-f]{8}) (\{"k":"([SE])","c":"([^"]*)","n":(\d+),.*)$/.exec(l);
    if (!m || !want.has(`${m[4]}/${m[5]}`) || crc(m[2]) !== m[1]) continue;
    const to = m[3] === 'S' ? full : edit,
      key = `${m[4]}/${m[5]}`;
    if (!to.has(key)) to.set(key, `${l}\n`);
  }
  for (const p of points) {
    const i = p.at.lastIndexOf('/'),
      c = p.at.slice(0, i),
      k = Number(p.at.slice(i + 1)),
      e = edit.get(p.at),
      f = full.get(p.at),
      alone = !want.has(`${c}/${k - 1}`);
    if (e) out += e;
    if (f && (alone || !e || n++ % 4 === 0)) out += f;
    else if (alone) out += line({ k: 'S', c, n: k, t: p.t, who: p.who, name: p.name, z: await pack(await p.doc()) });
  }
  return out;
}
/** The state at opening, then one entry a minute for the last hours, one in ten minutes before that. The last state before a pause always stays. */
export function thin(p: Point[]): Point[] {
  const out: Point[] = [],
    pend: Point[] = [],
    now = Date.now();
  p.forEach((x, i) => {
    const next = p[i + 1],
      step = now - x.t < 6 * 36e5 ? 6e4 : 6e5;
    pend.push(x);
    const opened = !x.added && !x.removed && pend.length === 1;
    if (!opened && next && next.removed <= 30 && Math.floor(next.t / step) === Math.floor(x.t / step)) return;
    const all = pend.splice(0);
    out.push({ ...x, added: all.map((y) => y.added).join(''), removed: all.reduce((n, y) => n + y.removed, 0) });
  });
  return out;
}

// ---------- writing ----------
interface Bytes {
  size: number;
  slice(from: number, to: number): { arrayBuffer(): Promise<ArrayBuffer> };
}
/** Where backup files are written: the folder that a browser was given, or in the installed app the one of the paper's own file. */
interface Disk {
  names(): Promise<string[]>;
  /** -1 when it is not there. */ size(name: string): Promise<number>;
  read(name: string): Promise<Bytes>;
  append(name: string, from: number, add: string[]): Promise<void>;
}
class Folder implements Disk {
  constructor(private dir: Dir) {}
  async names() {
    const o: string[] = [];
    for await (const [k, h] of (
      this.dir as unknown as { entries(): AsyncIterable<[string, FileSystemHandle]> }
    ).entries())
      if (h.kind === 'file') o.push(k);
    return o;
  }
  size(name: string) {
    return this.dir
      .getFileHandle(name)
      .then((h) => h.getFile())
      .then(
        (f) => f.size,
        () => -1,
      );
  }
  async read(name: string) {
    return (await this.dir.getFileHandle(name)).getFile();
  }
  async append(name: string, _from: number, add: string[]) {
    const h = await this.dir.getFileHandle(name, { create: true }),
      from = (await h.getFile()).size;
    // The browser writes to a side file and swaps it in, so a crash here leaves the old file whole.
    const w = await h.createWritable({ keepExistingData: true });
    try {
      await w.write({ type: 'write', position: from, data: new Blob(add) });
      await w.close();
    } catch (e) {
      await w.abort().catch(() => {});
      throw e;
    }
  }
}
/** Beside the file of the paper `id`. */
class Beside implements Disk {
  constructor(
    private id: string,
    private files: string[],
  ) {}
  async names() {
    return this.files;
  }
  size(name: string) {
    return desk!.backup.size(this.id, name);
  }
  async read(name: string): Promise<Bytes> {
    return {
      size: await this.size(name),
      slice: (a, b) => ({
        arrayBuffer: async () => {
          const d = await desk!.backup.read(this.id, name, a, b);
          return d.slice().buffer as ArrayBuffer;
        },
      }),
    };
  }
  async append(name: string, from: number, add: string[]) {
    const e = await desk!.backup.append(this.id, name, from, new Uint8Array(await new Blob(add).arrayBuffer()));
    if (e) throw new Error(e);
  }
}
type Dir = FileSystemDirectoryHandle & {
  queryPermission?(o: object): Promise<PermissionState>;
  requestPermission?(o: object): Promise<PermissionState>;
};
export type DiskState = 'unsupported' | 'none' | 'ask' | 'on' | 'error';
/** Text of the record in one file before a new one is begun; pictures do not count, since they are written once. */
const MAX_LOG = 60e6,
  MAX_BROWSER = 30e6;
/** What belongs to one paper, so that a late write can never mix two papers. */
interface Target {
  id: string;
  name: string;
  pics: Map<string, Asset>;
  queue: string;
  file: string;
  have: Set<string> | null;
  size: number;
  log: number;
  /** Something was written in it since it was opened. Reading a paper leaves nothing beside it. */ edited: boolean;
}

export class Recorder {
  /** In the installed app: the paper's folder takes no files, so the backup is in a folder of the app. */ away = false;
  private off = false;
  disk: DiskState = desk ? 'none' : 'showDirectoryPicker' in window ? 'none' : 'unsupported';
  folder = '';
  lastDisk = 0;
  error = '';
  private at: Target = this.target('', '');
  private doc: PMNode | null = null;
  private chain = '';
  private n = 0;
  private steps: Step[] = [];
  private since = 0;
  private sinceT = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private first = 0;
  private work: Promise<unknown> = Promise.resolve();
  private dir: Dir | null = null;
  private diskT: ReturnType<typeof setTimeout> | undefined;
  private seq = 0;
  private fails = 0;
  constructor(
    private who: () => string,
    private assets: () => Asset[],
    private changed: () => void,
  ) {}
  get fileName() {
    return this.at.file;
  }
  private target(id: string, name: string): Target {
    return { id, name, pics: new Map(), queue: '', file: '', have: null, size: 0, log: 0, edited: false };
  }
  /** Starts a new chain for a paper that was opened, made or replaced. */
  open(id: string, name: string, doc: PMNode) {
    this.flush();
    if (id !== this.at.id) {
      const old = this.at;
      if (old.id) void this.run(() => this.toDisk(old));
      this.at = this.target(id, name);
      if (desk) {
        this.disk = 'none';
        this.folder = '';
        this.lastDisk = 0;
        this.changed();
      }
      void this.run(() => this.trim(id));
    }
    this.at.name = name;
    this.doc = doc;
    this.chain = crypto.randomUUID().slice(0, 8);
    this.n = 0;
    this.pictures();
    this.copy();
  }
  rename(name: string) {
    if (name === this.at.name) return;
    this.flush();
    this.at.name = name;
    if (this.doc) {
      this.n++;
      this.copy();
    }
  }
  record(trs: readonly Transaction[], doc: PMNode) {
    // What is there just before a large deletion becomes a state of its own.
    if (
      trs.some((t) =>
        t.steps.some((s) => {
          let less = 0;
          s.getMap().forEach((a, b, c, d) => {
            less += b - a - (d - c);
          });
          return less > 30;
        }),
      )
    )
      this.flush();
    let any = false;
    for (const t of trs)
      for (const s of t.steps) {
        const last = this.steps.at(-1),
          m = last?.merge(s);
        if (m) this.steps[this.steps.length - 1] = m;
        else this.steps.push(s);
        any = true;
      }
    if (!any) return;
    this.at.edited = true;
    this.doc = doc;
    this.first ||= Date.now();
    clearTimeout(this.timer);
    if (Date.now() - this.first > 5000) this.flush();
    else this.timer = setTimeout(() => this.flush(), 1200);
  }
  private pictures() {
    for (const a of this.assets()) this.at.pics.set(a.name, a);
  }
  private fix() {
    return {
      to: this.at,
      name: this.at.name,
      doc: this.doc!,
      c: this.chain,
      n: this.n,
      t: Date.now(),
      who: this.who(),
    };
  }
  /** Notes the pictures at once: the paper may be another one by the time the file is written. */
  capture() {
    if (this.doc) {
      this.flush();
      this.pictures();
    }
  }
  /** Closes the current batch of edits. */
  flush() {
    clearTimeout(this.timer);
    this.first = 0;
    if (!this.steps.length || !this.doc) return;
    const s = this.steps.map((x) => x.toJSON());
    this.steps = [];
    this.n++;
    this.pictures();
    const at = this.fix();
    void this.run(() => this.put(at.to, line({ k: 'E', c: at.c, n: at.n, t: at.t, who: at.who, s })));
    // A full copy every two minutes of work, so damage to one line never costs more than that.
    if (++this.since >= 40 || Date.now() - this.sinceT > 12e4) this.copy();
  }
  private run(f: () => Promise<unknown>): Promise<unknown> {
    this.work = this.work.then(f).catch((e) => {
      console.warn('backup', e);
    });
    return this.work;
  }
  private copy() {
    this.since = 0;
    this.sinceT = Date.now();
    const a = this.fix();
    void this.run(async () =>
      this.put(a.to, line({ k: 'S', c: a.c, n: a.n, t: a.t, who: a.who, name: a.name, z: await pack(a.doc) })),
    );
  }
  private async put(to: Target, l: string) {
    to.queue += l;
    if ((desk ? to.edited && !this.off : this.disk === 'on' || this.disk === 'error') && !this.diskT)
      this.later(Math.min(30000, 1500 + to.log / 2500));
    await addHistory(
      to.id,
      `${Date.now().toString(36).padStart(9, '0')}-${(this.seq++).toString(36).padStart(5, '0')}-${this.chain}`,
      l,
    );
  }
  private later(ms: number) {
    clearTimeout(this.diskT);
    this.diskT = setTimeout(() => {
      this.diskT = undefined;
      const to = this.at;
      void this.run(() => this.toDisk(to));
    }, ms);
  }
  private async trim(id: string) {
    const all = await historyOf(id);
    let size = all.reduce((a, [, l]) => a + l.length, 0);
    if (size < MAX_BROWSER) return;
    let k = 0;
    while (size > MAX_BROWSER * 0.7 && k < all.length) size -= all[k++][1].length;
    while (k < all.length && !/^\S+ \{"k":"S"/.test(all[k][1])) k++;
    if (k && k < all.length) await dropHistory(id, all[k][0]);
  }
  private async all(to: Target): Promise<Asset[]> {
    const m = new Map((await picturesOf(to.id).catch(() => [])).map((a) => [a.name, a]));
    for (const [k, a] of to.pics) m.set(k, a);
    return [...m.values()];
  }
  /** The record without its pictures, for the version list. */
  async log(): Promise<string> {
    this.flush();
    await this.work;
    return (
      line({ k: 'H', v: 1, id: this.at.id, name: this.at.name, t: Date.now() }) +
      (await historyOf(this.at.id)).map(([, l]) => l).join('')
    );
  }
  /** Everything known about this paper, as the text of a backup file. */
  async text(): Promise<string> {
    const to = this.at;
    return (await this.log()) + (await this.all(to)).map(assetLine).join('');
  }

  // ---------- the file on disk ----------
  /** The older app asked for a folder. Its files stay there, and the new ones, which hold the whole record again, lie beside the papers. */
  private async besides() {
    this.off = !!(await getSetting('backup-off').catch(() => false));
    const d = await getSetting<Dir>('backup-folder').catch(() => undefined);
    if (d) {
      this.earlier = d.name;
      await setSetting('backup-folder', undefined).catch(() => {});
    }
    this.changed();
  }
  /** The folder that was chosen before. */ earlier = '';
  get isOff() {
    return this.off;
  }
  async turn(on: boolean) {
    this.off = !on;
    await setSetting('backup-off', on ? undefined : true).catch(() => {});
    if (on) {
      this.at.edited = true;
      this.at.have = null;
      await this.settle();
    } else {
      clearTimeout(this.diskT);
      this.diskT = undefined;
      this.disk = 'none';
    }
    this.changed();
  }
  async restoreFolder() {
    if (desk) return this.besides();
    if (this.disk === 'unsupported') return;
    const d = await getSetting<Dir>('backup-folder').catch(() => undefined);
    if (!d) return;
    this.dir = d;
    this.folder = d.name;
    const p = (await d.queryPermission?.({ mode: 'readwrite' }).catch(() => 'prompt')) ?? 'granted';
    this.disk = p === 'granted' ? 'on' : 'ask';
    this.changed();
    if (this.disk === 'on') void this.settle();
  }
  /** Browsers ask again for a folder after a restart; this needs a click. */
  async resume(): Promise<boolean> {
    if (!this.dir) return false;
    const p = (await this.dir.requestPermission?.({ mode: 'readwrite' }).catch(() => 'denied')) ?? 'granted';
    this.disk = p === 'granted' ? 'on' : 'ask';
    this.changed();
    if (this.disk === 'on') await this.settle();
    return this.disk === 'on';
  }
  async choose(): Promise<boolean> {
    this.flush();
    try {
      this.dir = await (window as unknown as { showDirectoryPicker(o: object): Promise<Dir> }).showDirectoryPicker({
        id: 'paper-backup',
        mode: 'readwrite',
        startIn: 'documents',
      });
    } catch (e) {
      if ((e as Error).name === 'AbortError') return false;
      if (/already active/.test((e as Error).message))
        throw new Error('Another window for files is still open. Close it, then choose the folder.');
      throw e;
    }
    await setSetting('backup-folder', this.dir).catch(() => {});
    this.folder = this.dir.name;
    this.disk = 'on';
    this.at.have = null;
    this.at.file = '';
    await this.settle();
    return (this.disk as DiskState) === 'on';
  }
  stop() {
    this.dir = null;
    this.disk = 'none';
    this.at.file = '';
    this.at.have = null;
    clearTimeout(this.diskT);
    this.diskT = undefined;
    void setSetting('backup-folder', undefined);
    this.changed();
  }
  /** Waits until everything so far is on disk. */
  async settle() {
    this.flush();
    const to = this.at;
    await this.run(() => this.toDisk(to));
  }
  private async toDisk(to: Target) {
    if (!to.id || (desk ? this.off || !to.edited : (this.disk !== 'on' && this.disk !== 'error') || !this.dir)) return;
    if (to === this.at) {
      clearTimeout(this.diskT);
      this.diskT = undefined;
    }
    try {
      let dir: Disk;
      if (desk) {
        const p = await desk.backup.list(to.id);
        if (!p) {
          to.have = null;
          to.queue = '';
          if (to === this.at) {
            this.disk = 'none';
            this.changed();
          }
          return;
        }
        dir = new Beside(to.id, p.files);
        if (to === this.at) {
          this.folder = p.folder;
          this.away = p.away;
        }
      } else dir = new Folder(this.dir!);
      await (navigator.locks
        ? navigator.locks.request(`backup-${to.id}`, () => this.append(dir, to))
        : this.append(dir, to));
      if (desk && to !== this.at) return;
      this.disk = 'on';
      this.error = '';
      this.fails = 0;
      this.lastDisk = Date.now();
    } catch (e) {
      if (desk && to !== this.at) return console.warn('backup', e); // The app still has it, and the next edit of that paper writes it.
      this.disk = (e as Error).name === 'NotAllowedError' ? 'ask' : 'error';
      this.error = (e as Error).message;
      to.have = null;
      // Another program may hold the file for a moment, or the disk may be full: try again, a little later each time.
      if (this.disk === 'error' && to === this.at) this.later(Math.min(60000, 2000 * 2 ** Math.min(6, this.fails++)));
    }
    this.changed();
  }
  private async append(dir: Disk, to: Target): Promise<void> {
    const clean =
        to.name
          .replace(/[\\/:*?"<>|.\x00-\x1f]+/g, ' ')
          .trim()
          .slice(0, 80) || 'paper',
      tail = `${to.id.slice(0, 8)}.paperbackup`;
    let add: string[] = [];
    // Somebody else changed the file, such as a sync program that put an older copy back: compare it with the record again.
    if (to.have) {
      const n = await dir.size(to.file);
      if (n !== to.size) to.have = null;
      else if (to.log > MAX_LOG) {
        to.have = null;
        to.file = 'new';
      }
    }
    if (!to.have) {
      // The file made earlier for this paper goes on, even after a rename. A file that is not ours is never touched.
      const names = (await dir.names()).filter((k) => k.endsWith(tail)),
        have = new Set<string>(),
        pics = new Set<string>(),
        fresh = to.file === 'new';
      let log = 0,
        name = '',
        open = false;
      if (!fresh)
        for (const k of names.sort((a, b) =>
          a === to.file ? -1 : b === to.file ? 1 : b.length - a.length || (a < b ? 1 : -1),
        )) {
          const f = await dir.read(k),
            head = new TextDecoder().decode(await f.slice(0, Math.min(f.size, 120)).arrayBuffer()),
            whose = /^[0-9a-f]{8} \{"k":"H","v":1,"id":"([^"]*)"/.exec(head);
          if ((f.size && !/^[0-9a-f]{8} \{"k":"[HSEA]"/.test(head)) || (whose && whose[1] !== to.id)) continue;
          name = k;
          if (!f.size) break;
          open = true;
          for await (const x of linesOf(f)) {
            const l = x.replace(/\n$/, ''),
              good = !!l && crc(l.slice(9)) === l.slice(0, 8),
              a = /^[0-9a-f]{8} \{"k":"A","name":"((?:[^"\\]|\\.)*)"/.exec(l.slice(0, 600));
            if (a) {
              if (good) pics.add(JSON.parse(`"${a[1]}"`));
            } else {
              if (good) have.add(l.slice(0, 8));
              log += l.length;
            }
            if (l === x) add = ['\n'];
          }
          break;
        }
      let n = 1;
      if (!name)
        do name = `${clean}${n > 1 ? ` (${n})` : ''} ${tail}`;
        while (n++ < 999 && (await dir.size(name)) >= 0);
      const all = (await historyOf(to.id)).map(([, l]) => l);
      let miss = all.filter((l) => !have.has(l.slice(0, 8)));
      // A file that takes over from a full one begins with the newest full copy.
      if (fresh) {
        const k = all.findLastIndex((l) => /^\S+ \{"k":"S"/.test(l));
        miss = all.slice(Math.max(0, k));
      }
      to.queue = '';
      if (!open) add = [line({ k: 'H', v: 1, id: to.id, name: to.name, t: Date.now() })];
      add.push(...miss);
      to.file = name;
      to.have = pics;
      to.log = log + add.reduce((n, l) => n + l.length, 0);
      to.size = -1;
      for (const a of await this.all(to))
        if (!pics.has(a.name)) {
          add.push(assetLine(a));
          pics.add(a.name);
        }
    } else {
      add = to.queue ? [to.queue] : [];
      to.log += to.queue.length;
      to.queue = '';
      for (const a of to.pics.values())
        if (!to.have.has(a.name)) {
          add.push(assetLine(a));
          to.have.add(a.name);
        }
    }
    if (add.length) await dir.append(to.file, Math.max(0, to.size >= 0 ? to.size : await dir.size(to.file)), add);
    to.size = await dir.size(to.file);
  }
}
