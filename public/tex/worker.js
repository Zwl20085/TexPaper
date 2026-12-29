// Runs pdfTeX (SwiftLaTeX build, unmodified) in a worker. The engine asks for TeX files
// with synchronous XHRs; those are answered from the bundled archive, so nothing
// ever leaves the machine and every install compiles with identical files.
/* global importScripts, FS, compileLaTeXRoutine, compileFormatRoutine, cwrap */
// Wrapped so our names cannot collide with the engine's own globals.
(() => {
let bundle = null, index = {}, extra = new Map();
const EXT = { 3: ['.tfm'], 10: ['.fmt'], 11: ['.map'], 26: ['', '.tex'], 32: ['.pfb'], 33: ['.vf'], 44: ['.enc'] };
function lookup(fmt, name) {
  for (const n of [name, ...(EXT[fmt] || []).map((e) => name + e)]) {
    if (extra.has(n)) return [n, extra.get(n)];
    if (Object.hasOwn(index, n)) { const [o, l] = index[n]; return [n, bundle.subarray(o, o + l)]; }
  }
  return null;
}
class BundleXHR {
  open(_m, url) { this.url = url; }
  getResponseHeader() { return this.id; }
  send() {
    const [fmt, ...rest] = this.url.slice(this.url.indexOf('pdftex/') + 7).split('/');
    const hit = lookup(fmt, rest.join('/'));
    if (!hit) { this.status = 301; missing.add(rest.join('/')); return; }
    this.status = 200; this.id = hit[0]; this.response = hit[1].slice().buffer;
  }
}
const missing = new Set();
self.XMLHttpRequest = BundleXHR;
console.log = () => {};
const realPost = self.postMessage.bind(self);
let sink = null;
self.postMessage = (m) => { if (sink) sink(m); };
const engineReady = new Promise((ok) => { sink = ok; });
importScripts('swiftlatexpdftex.js');
self.texlive_endpoint = 'bundle:/';
const written = new Map();

async function init(noFormat) {
  const res = await fetch('texmf.bin');
  let buf = await res.arrayBuffer();
  const head = new Uint8Array(buf, 0, 2);
  // Some servers already undo the gzip layer.
  if (head[0] === 0x1f && head[1] === 0x8b) buf = await new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  const n = new DataView(buf).getUint32(0, true);
  index = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n)));
  bundle = new Uint8Array(buf, 4 + n);
  await engineReady;
  if (!noFormat) extra.set('swiftlatexpdftex.fmt', lookup(10, 'latex.fmt')[1]);
}
function run(fn) { let r; sink = (m) => { r = m; }; fn(); sink = null; return r; }
function mkdirs(p) { const parts = p.split('/').slice(0, -1); let d = '/work'; for (const x of parts) { d += '/' + x; try { FS.mkdir(d); } catch { /* exists */ } } }

function compile({ tex, files, fresh }, again) {
  const t0 = performance.now();
  const keep = new Set(files.map((f) => f.name));
  for (const n of [...written.keys()]) if (!keep.has(n)) { try { FS.unlink('/work/' + n); } catch { /* gone */ } written.delete(n); }
  for (const f of files) if (f.data && written.get(f.name) !== f.id) { mkdirs(f.name); FS.writeFile('/work/' + f.name, f.data); written.set(f.name, f.id); }
  const clear = () => { for (const e of ['aux', 'out', 'toc', 'lof', 'lot', 'ind', 'loa']) { try { FS.unlink('/work/main.' + e); } catch { /* none */ } } };
  if (fresh) clear();
  FS.writeFile('/work/main.tex', tex);
  self.mainfile = 'main.tex';
  missing.clear();
  const aux = () => { try { return FS.readFile('/work/main.aux', { encoding: 'utf8' }); } catch { return ''; } };
  let r, passes = 0, prev = aux(); const old = !!prev;
  // Repeat until cross-references settle, so output depends only on the source.
  do { r = run(compileLaTeXRoutine); passes++; const now = aux(); if (now === prev) break; prev = now; } while (r.pdf && passes < 4);
  // What the build before left behind can name commands that this source no longer defines: start clean once.
  if (old && !again && (!r.pdf || /^! /m.test(r.log))) { const x = compile({ tex, files, fresh: true }, true); return { ...x, ms: performance.now() - t0 }; }
  return { pdf: r.pdf, log: r.log, passes, ms: performance.now() - t0, missing: [...missing] };
}
self.onmessage = async ({ data }) => {
  try {
    if (data.cmd === 'init') { await init(data.noFormat); realPost({ ok: true }); }
    else if (data.cmd === 'format') { extra.set('pdflatex.ini', new TextEncoder().encode(data.ini + '\n\\dump\n')); const r = run(compileFormatRoutine); realPost({ fmt: r.pdf, log: r.log, status: r.status, missing: [...missing] }); }
    else if (data.cmd === 'compile') { const r = compile(data); realPost(r, r.pdf ? [r.pdf] : []); }
  } catch (e) { realPost({ error: String(e && e.message || e), log: self.memlog || '' }); }
};
})();
