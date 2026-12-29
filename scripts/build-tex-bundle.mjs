// Packs the fixed set of TeX Live files the editor needs into one archive, then
// builds the LaTeX format, using the same WebAssembly engine
// the app ships. Needs a local TeX Live and Chrome; only maintainers run it.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { gzipSync } from 'node:zlib';
import { createServer } from 'node:http';
import path from 'node:path';
import { chromium } from 'playwright-core';

const root = path.resolve(import.meta.dirname, '..');
const out = path.join(root, 'public/tex');
const kpse = (...a) => {
  try {
    return execFileSync('kpsewhich', a, { encoding: 'utf8' }).trim();
  } catch {
    return '';
  }
};
const dist = kpse('-var-value=TEXMFDIST');
const files = new Map();
const add = (p) => {
  if (p && existsSync(p)) files.set(path.basename(p), readFileSync(p));
  else throw new Error('missing ' + p);
};
const addDir = (d, re) => {
  for (const f of readdirSync(path.join(dist, d)))
    if (re.test(f) && statSync(path.join(dist, d, f)).isFile()) add(path.join(dist, d, f));
};

// Every macro file the format build and common IEEE preambles touch.
const tex = /\.(sty|cls|clo|def|fd|cfg|tex|ltx|dfu|enc|mkii|code\.tex)$/;
for (const d of [
  'base',
  'amsmath',
  'amsfonts',
  'graphics',
  'graphics-cfg',
  'graphics-def',
  'psnfss',
  'ieeetran',
  'cite',
  'booktabs',
  'multirow',
  'subfig',
  'url',
  'xcolor',
  'algorithms',
  'algorithmicx',
  'float',
  'mathtools',
  'l3kernel',
  'l3backend',
  'etoolbox',
  'epstopdf-pkg',
  'tools',
  'stfloats',
  'hyperref',
  'nth',
  'balance',
  'soul',
  'enumitem',
]) {
  if (existsSync(path.join(dist, 'tex/latex', d)))
    addDir('tex/latex/' + d, /^(?!.*_\d{4}-).*\.(sty|cls|clo|def|fd|cfg|tex|ltx|dfu)$/);
}
for (const f of [
  'caption.sty',
  'caption3.sty',
  'subcaption.sty',
  'keyval.sty',
  'ifthen.sty',
  'iftex.sty',
  'ltxcmds.sty',
  'infwarerr.sty',
  'pdftexcmds.sty',
  'kvoptions.sty',
  'kvsetkeys.sty',
  'kvdefinekeys.sty',
  'supp-pdf.mkii',
  'pdftexconfig.tex',
  'latex.ltx',
  'hyphen.tex',
  'hyphen.cfg',
  'language.dat',
  'language.def',
  'glyphtounicode.tex',
  'UnicodeData.txt',
  'CaseFolding.txt',
  'SpecialCasing.txt',
  'WordBreakProperty.txt',
  'GraphemeBreakProperty.txt',
  'load-unicode-data.tex',
  'dehypht.tex',
  'loadhyph-en-us.tex',
  'hyph-en-us.tex',
  'loadhyph-en-gb.tex',
  'hyph-en-gb.tex',
  'colortbl.sty',
  'ulem.sty',
  'cancel.sty',
  'lgrtempora-tlf.fd',
  'lgr-tempora.enc',
  ...['Regular', 'Bold', 'Italic', 'BoldItalic'].flatMap((w) => [`Tempora-${w}-TLF-lgr.tfm`, `Tempora-${w}.pfb`]),
  'ltxcmds.sty',
  'hycolor.sty',
  'auxhook.sty',
  'refcount.sty',
  'gettitlestring.sty',
  'rerunfilecheck.sty',
  'uniquecounter.sty',
  'pdfescape.sty',
  'intcalc.sty',
  'bitset.sty',
  'bigintcalc.sty',
  'atbegshi.sty',
  'atveryend.sty',
  '8r.enc',
  'cm-super-ts1.enc',
]) {
  const p = kpse('-progname=pdflatex', f);
  if (p) add(p);
  else console.warn('skip', f);
}

// Metrics and Type 1 fonts: Times/Helvetica/Courier (URW clones), Computer Modern math, AMS symbols.
const wantFont = /\.(tfm|vf)$/;
for (const d of [
  'tfm/public/cm',
  'tfm/public/amsfonts/cmextra',
  'tfm/public/amsfonts/symbols',
  'tfm/public/amsfonts/euler',
  'tfm/public/latex-fonts',
  'tfm/adobe/times',
  'tfm/adobe/courier',
  'tfm/adobe/helvetic',
  'vf/adobe/times',
  'vf/adobe/courier',
  'vf/adobe/helvetic',
])
  if (existsSync(path.join(dist, 'fonts', d))) addDir('fonts/' + d, wantFont);
for (const d of [
  'public/amsfonts/cm',
  'public/amsfonts/symbols',
  'public/amsfonts/euler',
  'public/amsfonts/cmextra',
  'public/amsfonts/latxfont',
  'urw/times',
  'urw/courier',
  'urw/helvetic',
])
  if (existsSync(path.join(dist, 'fonts/type1', d))) addDir('fonts/type1/' + d, /\.pfb$/);

// Tempora's Greek slots for theta and kappa hold the curly math shapes; running text wants the plain letters.
files.set(
  'lgr-tempora.enc',
  Buffer.from(
    files.get('lgr-tempora.enc').toString('latin1').replace('/thetasymbolgreek', '/theta').replace('/kappa1', '/kappa'),
    'latin1',
  ),
);
for (const [w, theta, kappa] of [
  ['Regular', 534, 544],
  ['Bold', 540, 608],
  ['Italic', 586, 491],
  ['BoldItalic', 589, 549],
]) {
  const n = `Tempora-${w}-TLF-lgr.tfm`,
    dir = mkdtempSync(path.join(tmpdir(), 'tfm-')),
    pl = path.join(dir, 'a.pl'),
    tfm = path.join(dir, 'a.tfm');
  writeFileSync(tfm, files.get(n));
  execFileSync('tftopl', [tfm, pl]);
  let t = readFileSync(pl, 'latin1');
  for (const [c, v] of [
    ['j', theta],
    ['k', kappa],
  ])
    t = t.replace(new RegExp(`(\\(CHARACTER C ${c}\\s+\\(CHARWD R )[\\d.]+`), `$1${(v / 1000).toFixed(3)}`);
  writeFileSync(pl, t, 'latin1');
  execFileSync('pltotf', [pl, tfm]);
  files.set(n, readFileSync(tfm));
  rmSync(dir, { recursive: true });
}

// Font map limited to the fonts we ship.
const map =
  (readFileSync(kpse('pdftex.map'), 'latin1') + '\n' + readFileSync(kpse('--format=map', 'tempora.map'), 'latin1'))
    .split('\n')
    .filter((l) => {
      const m = l.match(/<\[?<?([\w-]+\.pfb)/);
      return m && files.has(m[1]);
    })
    .join('\n') + '\n';
files.set('pdftex.map', Buffer.from(map));
files.set(
  'language.dat',
  Buffer.from(
    'english hyphen.tex\n=usenglish\n=USenglish\n=american\ndumylang dumyhyph.tex\nnohyphenation zerohyph.tex\n',
  ),
);
for (const f of ['dumyhyph.tex', 'zerohyph.tex']) add(kpse(f));

const inis = {
  // Stock LaTeX, for imported papers whose preamble differs from ours.
  'latex.fmt': '\\input pdftexconfig.tex\n\\input latex.ltx\n',
};

function pack(m) {
  const names = [...m.keys()].sort();
  const index = {};
  let off = 0;
  const parts = [];
  for (const n of names) {
    const b = m.get(n);
    index[n] = [off, b.length];
    off += b.length;
    parts.push(b);
  }
  const head = Buffer.from(JSON.stringify(index));
  const len = Buffer.alloc(4);
  len.writeUInt32LE(head.length);
  return gzipSync(Buffer.concat([len, head, ...parts]), { level: 9 });
}
const write = () => {
  const z = pack(files);
  writeFileSync(path.join(out, 'texmf.bin'), z);
  console.log(files.size, 'files', (z.length / 1e6).toFixed(2), 'MB');
};
write();

const srv = createServer((q, r) => {
  const p = path.join(root, 'public', decodeURIComponent(q.url.split('?')[0]));
  if (q.url === '/') return (r.setHeader('content-type', 'text/html'), r.end('<!doctype html>'));
  if (!existsSync(p)) return (r.writeHead(404), r.end());
  r.setHeader(
    'content-type',
    { '.js': 'text/javascript', '.wasm': 'application/wasm' }[path.extname(p)] ?? 'application/octet-stream',
  );
  r.end(readFileSync(p));
}).listen(0);
const browser = await chromium.launch({
  executablePath: process.env.CHROME ?? '/usr/bin/google-chrome',
  args: ['--no-sandbox'],
});
try {
  const page = await browser.newPage();
  page.on('console', (m) => console.log(m.text().slice(0, 300)));
  await page.goto(`http://localhost:${srv.address().port}/`);
  for (const [name, ini] of Object.entries(inis)) {
    const res = await page.evaluate(
      async ({ ini }) => {
        const w = new Worker('/tex/worker.js');
        const call = (m) =>
          new Promise((ok) => {
            w.onmessage = (e) => ok(e.data);
            w.postMessage(m);
          });
        await call({ cmd: 'init', noFormat: true });
        const r = await call({ cmd: 'format', ini });
        if (!r.fmt) return r;
        let s = '';
        const u = new Uint8Array(r.fmt);
        for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768));
        return { b64: btoa(s), log: r.log };
      },
      { ini },
    );
    if (!res.b64) {
      console.log(res.log?.slice(-1500), res.missing);
      throw new Error('format failed');
    }
    files.set(name, Buffer.from(res.b64, 'base64'));
    console.log(name, files.get(name).length);
  }
} finally {
  await browser.close();
  srv.close();
}
// Only needed while building the format.
for (const n of [
  'latex.ltx',
  'expl3-code.tex',
  'expl3.ltx',
  'UnicodeData.txt',
  'CaseFolding.txt',
  'SpecialCasing.txt',
  'WordBreakProperty.txt',
  'GraphemeBreakProperty.txt',
  'expl3-generic.tex',
])
  files.delete(n);
write();
