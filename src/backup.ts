import type { Node as PMNode } from 'prosemirror-model';
import type { Transaction } from 'prosemirror-state';
import { Step } from 'prosemirror-transform';
import type { Asset } from './assets';
import { docFromJSON, schema } from './schema';
import { addHistory, dropHistory, getSetting, historyOf, setSetting } from './storage';

/**
 * A running record of a paper: a full copy now and then, and every edit in between.
 * It is plain text, one record a line, each with its own checksum. Lines are only ever added,
 * so a damaged or cut-off file still gives back everything outside the damaged part.
 * The same lines go to the browser's store and, when a folder is chosen, to a real file.
 */
type Rec = { k: 'H'; v: 1; id: string; name: string; t: number } | { k: 'S'; c: string; n: number; t: number; who: string; name: string; z: string } | { k: 'E'; c: string; n: number; t: number; who: string; s: unknown[] } | { k: 'A'; name: string; mime: string; w: number; h: number; d: string; p?: string; o?: { name: string; mime: string; d: string } };

const CRC = Uint32Array.from({ length: 256 }, (_, i) => { let c = i; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
export function crc(s: string): string { let c = ~0; for (let i = 0; i < s.length; i++) { const x = s.charCodeAt(i); c = CRC[(c ^ x) & 255] ^ (c >>> 8); if (x > 255) c = CRC[(c ^ (x >> 8)) & 255] ^ (c >>> 8); } return (~c >>> 0).toString(16).padStart(8, '0'); }
const line = (r: Rec) => { const j = JSON.stringify(r); return `${crc(j)} ${j}\n`; };
const b64 = (d: Uint8Array) => { let s = ''; for (let i = 0; i < d.length; i += 32768) s += String.fromCharCode(...d.subarray(i, i + 32768)); return btoa(s); };
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const pipe = async (d: Uint8Array, t: CompressionStream | DecompressionStream) => new Uint8Array(await new Response(new Blob([d as BlobPart]).stream().pipeThrough(t as never)).arrayBuffer());
const pack = async (doc: PMNode) => b64(await pipe(new TextEncoder().encode(JSON.stringify(doc.toJSON())), new CompressionStream('deflate')));
const unpack = async (z: string) => JSON.parse(new TextDecoder().decode(await pipe(unb64(z), new DecompressionStream('deflate'))));
const assetLine = (a: Asset) => line({ k: 'A', name: a.name, mime: a.mime, w: a.w, h: a.h, d: b64(a.data), ...(a.preview ? { p: b64(a.preview) } : {}), ...(a.orig ? { o: { name: a.orig.name, mime: a.orig.mime, d: b64(a.orig.data) } } : {}) });

// ---------- reading ----------
export interface Point { t: number; who: string; name: string; added: string; removed: number; /** Rebuilds the paper as it was. */ doc(): Promise<PMNode> }
export interface Backup { name: string; id: string; points: Point[]; assets: Asset[]; broken: number }
export function readBackup(text: string): Backup {
  const out: Backup = { name: 'Recovered paper', id: '', points: [], assets: [], broken: 0 }; const full = new Map<string, Extract<Rec, { k: 'S' }>>(), edits = new Map<string, Extract<Rec, { k: 'E' }>>();
  const names = new Map<string, string>(), list: { c: string; n: number; t: number; who: string; name: string; s: unknown[] }[] = []; const seen = new Set<string>();
  for (const l of text.split('\n')) {
    if (!l.trim()) continue; const j = l.slice(9).replace(/\r$/, ''); if (crc(j) !== l.slice(0, 8)) { out.broken++; continue; } let r: Rec; try { r = JSON.parse(j); } catch { out.broken++; continue; }
    if (r.k === 'H') { out.name = r.name; out.id = r.id; } else if (r.k === 'A') { if (!seen.has(r.name)) { seen.add(r.name); out.assets.push({ name: r.name, mime: r.mime, w: r.w, h: r.h, data: unb64(r.d), ...(r.p ? { preview: unb64(r.p) } : {}), ...(r.o ? { orig: { name: r.o.name, mime: r.o.mime, data: unb64(r.o.d) } } : {}) }); } }
    else { const key = `${r.c}/${r.n}`; if (r.k === 'S') { if (!full.has(key)) { full.set(key, r); names.set(r.c, r.name); out.name = r.name; if (!edits.has(key)) list.push({ ...r, s: [] }); } } else if (!edits.has(key)) { edits.set(key, r); list.push({ ...r, name: names.get(r.c) ?? out.name }); } }
  }
  const base = (c: string, n: number) => { for (let k = n; k >= 0; k--) { if (full.has(`${c}/${k}`)) return k; if (!edits.has(`${c}/${k}`)) return -1; } return -1; };
  for (const e of list) {
    const from = base(e.c, e.n); if (from < 0) { out.broken++; continue; } let added = '', removed = 0; for (const s of e.s as { slice?: { content?: unknown[] }; from?: number; to?: number }[]) { const w = JSON.stringify(s.slice?.content ?? []); for (const m of w.matchAll(/"text":"((?:[^"\\]|\\.)*)"/g)) added += JSON.parse(`"${m[1]}"`); removed += Math.max(0, (s.to ?? 0) - (s.from ?? 0)); }
    out.points.push({ t: e.t, who: e.who, name: e.name, added, removed, async doc() { let d = docFromJSON(await unpack(full.get(`${e.c}/${from}`)!.z)); for (let k = from + 1; k <= e.n; k++) for (const s of edits.get(`${e.c}/${k}`)!.s) { const r = Step.fromJSON(schema, s).apply(d); if (!r.doc) throw new Error(r.failed ?? 'This version could not be rebuilt.'); d = r.doc; } d.check(); return d; } });
  }
  out.points.sort((a, b) => a.t - b.t); return out;
}
/** The state at opening, then one entry a minute for the last hours, one in ten minutes before that. The last state before a pause always stays. */
export function thin(p: Point[]): Point[] {
  const out: Point[] = [], pend: Point[] = [], now = Date.now();
  p.forEach((x, i) => {
    const next = p[i + 1], step = now - x.t < 6 * 36e5 ? 6e4 : 6e5; pend.push(x); const opened = !x.added && !x.removed && pend.length === 1; if (!opened && next && Math.floor(next.t / step) === Math.floor(x.t / step)) return;
    const all = pend.splice(0); out.push({ ...x, added: all.map((y) => y.added).join(''), removed: all.reduce((n, y) => n + y.removed, 0) });
  });
  return out;
}

// ---------- writing ----------
type Dir = FileSystemDirectoryHandle & { queryPermission?(o: object): Promise<PermissionState>; requestPermission?(o: object): Promise<PermissionState> };
export type DiskState = 'unsupported' | 'none' | 'ask' | 'on' | 'error';
const MAX_FILE = 60e6, MAX_BROWSER = 30e6;

export class Recorder {
  disk: DiskState = 'showDirectoryPicker' in window ? 'none' : 'unsupported'; fileName = ''; folder = ''; lastDisk = 0; error = '';
  private id = ''; private name = ''; private doc: PMNode | null = null; private chain = ''; private n = 0; private steps: Step[] = []; private since = 0; private sinceT = 0; private timer: ReturnType<typeof setTimeout> | undefined; private first = 0;
  private work: Promise<unknown> = Promise.resolve(); private dir: Dir | null = null; private queue = ''; private diskT: ReturnType<typeof setTimeout> | undefined; private written: Set<string> | null = null; private size = 0; private seq = 0;
  constructor(private who: () => string, private assets: () => Asset[], private changed: () => void) {}
  /** Starts a new chain for a paper that was opened, made or replaced. */
  open(id: string, name: string, doc: PMNode) { this.flush(); const same = id === this.id; this.id = id; this.name = name; this.doc = doc; this.chain = crypto.randomUUID().slice(0, 8); this.n = 0; if (!same) { void this.run(() => this.toDisk()); this.run(async () => { this.written = null; this.fileName = ''; this.queue = ''; }); } const at = this.fix(); this.run(() => this.snapshot(at)); if (!same) void this.run(() => this.trim(id)); }
  rename(name: string) { if (name === this.name) return; this.name = name; if (this.doc) { this.flush(); this.n++; const at = this.fix(); this.run(() => this.snapshot(at)); } }
  record(trs: readonly Transaction[], doc: PMNode) { let any = false; for (const t of trs) for (const s of t.steps) { const last = this.steps.at(-1), m = last?.merge(s); if (m) this.steps[this.steps.length - 1] = m; else this.steps.push(s); any = true; } if (!any) return; this.doc = doc; this.first ||= Date.now(); clearTimeout(this.timer); if (Date.now() - this.first > 5000) this.flush(); else this.timer = setTimeout(() => this.flush(), 1200); }
  private fix() { return { id: this.id, name: this.name, doc: this.doc!, c: this.chain, n: this.n, t: Date.now(), who: this.who() }; }
  /** Closes the current batch of edits. */
  flush() {
    clearTimeout(this.timer); this.first = 0; if (!this.steps.length || !this.doc) return; const s = this.steps.map((x) => x.toJSON()); this.steps = []; this.n++; const at = this.fix(); this.run(() => this.put(at.id, line({ k: 'E', c: at.c, n: at.n, t: at.t, who: at.who, s })));
    // A full copy every two minutes of work, so damage to one line never costs more than that.
    if (++this.since >= 40 || Date.now() - this.sinceT > 12e4) this.run(() => this.snapshot(at));
  }
  private run<T>(f: () => Promise<T>): Promise<T | void> { const p = this.work.then(f); this.work = p.catch((e) => { console.warn('backup', e); }); return this.work as Promise<T | void>; }
  private async snapshot(a: ReturnType<Recorder['fix']>) { this.since = 0; this.sinceT = Date.now(); await this.put(a.id, line({ k: 'S', c: a.c, n: a.n, t: a.t, who: a.who, name: a.name, z: await pack(a.doc) })); }
  private async put(id: string, l: string) {
    if (id === this.id) { this.queue += l; if (this.disk === 'on' && !this.diskT) this.diskT = setTimeout(() => { this.diskT = undefined; void this.run(() => this.toDisk()); }, Math.min(30000, 1500 + this.size / 2500)); }
    await addHistory(id, `${Date.now().toString(36).padStart(9, '0')}-${(this.seq++).toString(36).padStart(5, '0')}-${this.chain}`, l);
  }
  private async trim(id: string) { const all = await historyOf(id); let size = all.reduce((a, [, l]) => a + l.length, 0); if (size < MAX_BROWSER) return; let k = 0; while (size > MAX_BROWSER * 0.7 && k < all.length) size -= all[k++][1].length; while (k < all.length && !/^\S+ \{"k":"S"/.test(all[k][1])) k++; if (k && k < all.length) await dropHistory(id, all[k][0]); }
  /** Everything known about a paper, as the text of a backup file. */
  async text(id = this.id, name = this.name, assets = this.assets()): Promise<string> { if (id === this.id) this.flush(); await this.work; return line({ k: 'H', v: 1, id, name, t: Date.now() }) + assets.map(assetLine).join('') + (await historyOf(id)).map(([, l]) => l).join(''); }

  // ---------- the file on disk ----------
  async restoreFolder() { if (this.disk === 'unsupported') return; const d = await getSetting<Dir>('backup-folder').catch(() => undefined); if (!d) return; this.dir = d; this.folder = d.name; const p = (await d.queryPermission?.({ mode: 'readwrite' }).catch(() => 'prompt')) ?? 'granted'; this.disk = p === 'granted' ? 'on' : 'ask'; this.changed(); if (this.disk === 'on') void this.run(() => this.toDisk()); }
  /** Browsers ask again for a folder after a restart; this needs a click. */
  async resume(): Promise<boolean> { if (!this.dir) return false; const p = await this.dir.requestPermission?.({ mode: 'readwrite' }).catch(() => 'denied') ?? 'granted'; this.disk = p === 'granted' ? 'on' : 'ask'; this.changed(); if (this.disk === 'on') await this.run(() => this.toDisk()); return this.disk === 'on'; }
  async choose(): Promise<boolean> {
    this.flush();
    try { this.dir = await (window as unknown as { showDirectoryPicker(o: object): Promise<Dir> }).showDirectoryPicker({ id: 'paper-backup', mode: 'readwrite', startIn: 'documents' }); } catch (e) { if ((e as Error).name === 'AbortError') return false; throw e; }
    await setSetting('backup-folder', this.dir).catch(() => {}); this.folder = this.dir.name; this.disk = 'on'; this.written = null; await this.run(() => this.toDisk()); return this.disk as DiskState === 'on';
  }
  stop() { this.dir = null; this.disk = 'none'; this.fileName = ''; void setSetting('backup-folder', undefined); this.changed(); }
  /** Waits until everything so far is on disk. */
  async settle() { this.flush(); await this.run(() => this.toDisk()); }
  private async toDisk() {
    if (this.disk !== 'on' && this.disk !== 'error' || !this.dir || !this.id) return; clearTimeout(this.diskT); this.diskT = undefined; const dir = this.dir, id = this.id;
    try {
      await (navigator.locks ? navigator.locks.request(`backup-${id}`, () => this.append(dir, id)) : this.append(dir, id)); this.disk = 'on'; this.error = ''; this.lastDisk = Date.now();
    } catch (e) { this.disk = (e as Error).name === 'NotAllowedError' ? 'ask' : 'error'; this.error = (e as Error).message; this.written = null; } this.changed();
  }
  private async append(dir: Dir, id: string): Promise<void> {
    const clean = this.name.replace(/[\\/:*?"<>|.]+/g, ' ').trim().slice(0, 80) || 'paper'; let add = '', from = 0;
    if (!this.written) {
      // The file made earlier for this paper goes on, even after a rename. A file that is not ours is never touched.
      let name = this.fileName; if (!name) for await (const [k, h] of (dir as unknown as { entries(): AsyncIterable<[string, FileSystemHandle]> }).entries()) if (h.kind === 'file' && k.endsWith(`${id.slice(0, 8)}.paperbackup`)) { const f = await (h as FileSystemFileHandle).getFile(); if (f.size < MAX_FILE && (!name || k > name)) name = k; }
      let old = ''; if (name) { const f = await (await dir.getFileHandle(name)).getFile().catch(() => null); old = f ? await f.text() : ''; }
      if (old && !/^[0-9a-f]{8} \{"k":"H"/.test(old)) { old = ''; name = ''; }
      let n = 1; if (!name) { do name = `${clean}${n > 1 ? ` (${n})` : ''} ${id.slice(0, 8)}.paperbackup`; while (n++ < 99 && await dir.getFileHandle(name).then(() => true, () => false)); }
      this.fileName = name; this.written = new Set([...old.matchAll(/^[0-9a-f]{8} \{"k":"A","name":"([^"]*)"/gm)].map((m) => m[1]));
      const have = new Set(old.split('\n').map((l) => l.slice(0, 8))); const log = (await historyOf(id)).map(([, l]) => l).filter((l) => !have.has(l.slice(0, 8))).join(''); this.queue = '';
      add = (old ? (old.endsWith('\n') ? '' : '\n') : line({ k: 'H', v: 1, id, name: this.name, t: Date.now() })) + log;
    } else { add = this.queue; this.queue = ''; }
    for (const a of this.assets()) if (!this.written.has(a.name)) { add += assetLine(a); this.written.add(a.name); }
    if (!add) return; const h = await dir.getFileHandle(this.fileName, { create: true }); from = (await h.getFile()).size; if (!from && !/^\S+ \{"k":"H"/.test(add)) { this.written = null; return this.append(dir, id); }
    // The browser writes to a side file and swaps it in, so a crash here leaves the old file whole.
    const w = await h.createWritable({ keepExistingData: true }); try { await w.write({ type: 'write', position: from, data: add }); await w.close(); } catch (e) { await w.abort().catch(() => {}); throw e; }
    this.size = from + add.length; if (this.size > MAX_FILE) { this.written = null; this.fileName = ''; }
  }
}
