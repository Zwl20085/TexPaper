import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import type { Assets } from '../files/assets';
import { fail } from './fail';

const here = import.meta.dirname;
/** The built page, which also holds the TeX files: beside the command in the app, in dist or public in the code. */
export const webRoot = () =>
  [
    path.join(here, '../web'),
    path.join(here, '../dist'),
    path.join(here, '../public'),
    path.join(here, '../../public'),
  ].find((d) => existsSync(path.join(d, 'tex/texmf.bin'))) ??
  fail('The LaTeX files are missing. Run "npm run build" first.');

type Reply = { pdf?: ArrayBuffer; log?: string; error?: string; ok?: boolean };
let ready: Promise<(m: object) => Promise<Reply>> | null = null;
/** Runs the page's own TeX worker, unchanged, so the same paper gives the same bytes here and there. */
async function start(): Promise<(m: object) => Promise<Reply>> {
  const dir = path.join(webRoot(), 'tex'),
    read = (n: string) => readFileSync(path.join(dir, path.basename(n)));
  let got: (r: Reply) => void = () => {};
  const self: Record<string, unknown> = {
    console: { log() {}, error() {}, warn() {} },
    performance,
    TextDecoder,
    TextEncoder,
    Blob,
    Response,
    DecompressionStream,
    URL,
    setTimeout,
    clearTimeout,
    location: { href: 'bundle:/worker.js' },
    postMessage: (m: Reply) => got(m),
    close() {},
  };
  self.self = self;
  const ctx = vm.createContext(self);
  const run = (n: string) => vm.runInContext(read(n).toString('utf8'), ctx, { filename: n });
  self.importScripts = (n: string) => {
    run(n);
  };
  self.fetch = async (u: string) => {
    const b = read(String(u));
    return new Response(new Uint8Array(b), {
      headers: { 'content-type': u.endsWith('.wasm') ? 'application/wasm' : 'application/octet-stream' },
    });
  };
  run('worker.js');
  const post = self.onmessage as (e: { data: object }) => Promise<void>;
  const call = (m: object) =>
    new Promise<Reply>((ok) => {
      got = ok;
      void post({ data: m });
    });
  const r = await call({ cmd: 'init' });
  if (r.error) throw new Error(`LaTeX could not start: ${r.error}`);
  return call;
}
let queue: Promise<unknown> = Promise.resolve(),
  no = 1;
export function typeset(
  tex: string,
  assets: Assets,
  used: Set<string>,
): Promise<{ pdf: Uint8Array | null; log: string }> {
  const job = queue.then(async () => {
    const call = await (ready ??= start()),
      files = [...used].flatMap((n) => {
        const a = assets.get(n);
        return a ? [{ name: `figures/${n}`, id: no++, data: a.data }] : [];
      });
    const r = await call({ cmd: 'compile', tex, files, fresh: true });
    return { pdf: r.pdf ? new Uint8Array(r.pdf) : null, log: r.log || r.error || '' };
  });
  queue = job.catch(() => {
    ready = null;
  });
  return job;
}
/** Pages in a PDF from pdfTeX, from its log. */
export const pagesOf = (log: string) =>
  Number(/Output written on [\s\S]*?\((\d+)\s+pages?/.exec(log.replace(/\n/g, ''))?.[1] ?? 0);
