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
    if (Object.hasOwn(index, n)) { const [o, l, from] = index[n]; return [n, (from || bundle).subarray(o, o + l)]; }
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

/** An archive: the length of its index, the index, the files. */
async function unpack(name) {
  const res = await fetch(name); if (!res.ok) throw new Error(`${name} is missing`);
  let buf = await res.arrayBuffer();
  const head = new Uint8Array(buf, 0, 2);
  // Some servers already undo the gzip layer.
  if (head[0] === 0x1f && head[1] === 0x8b) buf = await new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  const n = new DataView(buf).getUint32(0, true);
  return [JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n))), new Uint8Array(buf, 4 + n)];
}
/** Chinese characters come in an archive of their own, fetched when a paper has some. */
let chinese = false;
async function addChinese() {
  if (chinese) return; const [more, data] = await unpack('cjk.bin'); for (const [n, [o, l]] of Object.entries(more)) if (!Object.hasOwn(index, n)) index[n] = [o, l, data]; chinese = true;
}
async function init(noFormat) {
  [index, bundle] = await unpack('texmf.bin');
  // The engine reads the font map once, so it names the Chinese font from the start.
  let map = new TextDecoder('latin1').decode(lookup(11, 'pdftex.map')[1]); for (let i = 0; i < 256; i++) { const f = 'gbsnu' + i.toString(16).padStart(2, '0'); map += `${f} ${f} <${f}.pfb\n`; } extra.set('pdftex.map', new TextEncoder().encode(map));
  await engineReady;
  if (!noFormat) extra.set('swiftlatexpdftex.fmt', lookup(10, 'latex.fmt')[1]);
}
function run(fn) { let r; sink = (m) => { r = m; }; fn(); sink = null; return r; }
function mkdirs(p) { const parts = p.split('/').slice(0, -1); let d = '/work'; for (const x of parts) { d += '/' + x; try { FS.mkdir(d); } catch { /* exists */ } } }

// Reading the packages takes most of a build. While somebody types on the finished page, TeX's memory
// after the preamble is kept as a format, as `pdftex -ini "&latex" preamble \dump` does.
const START = '\\begin{document}', FMT = ' swiftlatexpdftex.fmt', INI = '*pdflatex.ini', QUICK = ' quick.fmt';
let kept = '', spots = null; const refused = new Set();
// The two names are constants in the engine's memory, which it restores from this copy before every run.
function named(at, was, name, fn) { const m = self.initmem, put = (s) => { for (let i = 0; i < was.length; i++) m[at + i] = i < s.length ? s.charCodeAt(i) : 0; }; put(name); try { return fn(); } finally { put(was); } }
function spot(s) { const m = self.initmem; out: for (let i = 0; i < m.length - s.length; i++) { for (let j = 0; j < s.length; j++) if (m[i + j] !== s.charCodeAt(j)) continue out; if (!m[i + s.length]) return i; } return -1; }
function remember(pre) {
  if (kept === pre) return true; if (refused.has(pre)) return false; kept = ''; const tell = console.error; console.error = () => {}; // it looks for the format under another name
  try {
    spots ??= [spot(FMT), spot(INI)]; if (spots.some((x) => x < 0)) throw new Error('names not found');
    extra.set('l.fmt', lookup(10, 'latex.fmt')[1]); FS.writeFile('/work/p.ini', pre + '\n\\dump\n');
    const r = named(spots[1], INI, '&l p.ini', () => run(compileFormatRoutine)); if (/^! /m.test(r.log)) throw new Error('preamble');
    FS.writeFile('/tex/quick.fmt', FS.readFile('/work/p.fmt')); FS.unlink('/work/p.fmt'); extra.set('quick.fmt', FS.readFile('/tex/quick.fmt')); kept = pre; return true;
  } catch { refused.add(pre); return false; } finally { console.error = tell; }
}

function compile({ tex, files, fresh, quick }, again) {
  const t0 = performance.now(); const cut = quick ? tex.indexOf(START) : -1; quick = cut > 0 && remember(tex.slice(0, cut));
  const keep = new Set(files.map((f) => f.name));
  for (const n of [...written.keys()]) if (!keep.has(n)) { try { FS.unlink('/work/' + n); } catch { /* gone */ } written.delete(n); }
  for (const f of files) if (f.data && written.get(f.name) !== f.id) { mkdirs(f.name); FS.writeFile('/work/' + f.name, f.data); written.set(f.name, f.id); }
  const clear = () => { for (const e of ['aux', 'out', 'toc', 'lof', 'lot', 'ind', 'loa']) { try { FS.unlink('/work/main.' + e); } catch { /* none */ } } };
  if (fresh) clear();
  // Comment lines stand in for the preamble, so that line numbers stay.
  FS.writeFile('/work/main.tex', quick ? '%\n'.repeat(tex.slice(0, cut).split('\n').length - 1) + tex.slice(cut) : tex); const tex1 = () => run(compileLaTeXRoutine), go = quick ? () => named(spots[0], FMT, QUICK, tex1) : tex1;
  self.mainfile = 'main.tex';
  missing.clear();
  const aux = () => { try { return FS.readFile('/work/main.aux', { encoding: 'utf8' }); } catch { return ''; } };
  let r, passes = 0, prev = aux(); const old = !!prev;
  // Repeat until cross-references settle, so output depends only on the source.
  do { r = go(); passes++; const now = aux(); if (now === prev) break; prev = now; } while (r.pdf && passes < 4);
  if (quick) extra.delete('quick.fmt'); // the engine has its own copy now
  // Anything unexpected is built again in the ordinary way.
  if (quick && (!r.pdf || /^! /m.test(r.log))) { const x = compile({ tex, files }, again); return { ...x, ms: performance.now() - t0 }; }
  // What the build before left behind can name commands that this source no longer defines: start clean once.
  if (old && !again && (!r.pdf || /^! /m.test(r.log))) { const x = compile({ tex, files, fresh: true }, true); return { ...x, ms: performance.now() - t0 }; }
  return { pdf: r.pdf, log: r.log, passes, ms: performance.now() - t0, missing: [...missing], quick };
}
self.onmessage = async ({ data }) => {
  try {
    if (data.cmd === 'init') { await init(data.noFormat); realPost({ ok: true }); }
    else if (data.cmd === 'format') { extra.set('pdflatex.ini', new TextEncoder().encode(data.ini + '\n\\dump\n')); const r = run(compileFormatRoutine); realPost({ fmt: r.pdf, log: r.log, status: r.status, missing: [...missing] }); }
    else if (data.cmd === 'compile') { if (data.tex.includes('{CJKutf8}')) await addChinese().catch(() => {}); const r = compile(data); realPost(r, r.pdf ? [r.pdf] : []); }
  } catch (e) { realPost({ error: String(e && e.message || e), log: self.memlog || '' }); }
};
})();
