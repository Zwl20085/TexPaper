// Packs what a paper with Chinese characters needs besides texmf.bin: the CJK package and the font AR PL SungtiL GB, the same `gbsn` that TeX Live has.
//
//   apt-get download latex-cjk-common latex-cjk-chinese-arphic-gbsn00lp && for d in *.deb; do dpkg-deb -x $d x; done
//   (and put ifpdf.sty from the package texlive-latex-base into x/usr/share/texmf/tex/latex/CJK)
//   node scripts/build-cjk-bundle.mjs x/usr/share/texmf
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import path from 'node:path';
const from = process.argv[2],
  root = path.resolve(import.meta.dirname, '..'),
  files = new Map(),
  tex = path.join(from, 'tex/latex/CJK');
if (!from) throw new Error('usage: build-cjk-bundle.mjs TEXMF');
const add = (dir, re) => {
  for (const f of readdirSync(dir)) if (re.test(f)) files.set(f, readFileSync(path.join(dir, f)));
};
add(path.join(tex, 'mule'), /^MULEenc\.sty$/);
add(tex, /^(ifpdf\.sty|CJK\.(enc|sty)|CJKutf8\.sty|CJKulem\.sty|standard\.(bdg|chr|enc))$/);
add(path.join(tex, 'UTF8'), /^(UTF8\.(bdg|chr|enc)|c70gbsn\.fdx?)$/);
add(path.join(from, 'fonts/tfm/arphic/gbsnu'), /\.tfm$/);
add(path.join(from, 'fonts/type1/arphic/gbsnu'), /\.pfb$/);
// Which characters the font has: one bit each, by blocks of 256.
const have = {};
for (const f of readdirSync(path.join(from, 'fonts/afm/arphic/gbsnu'))) {
  const plane = f.slice(5, 7),
    bits = Buffer.alloc(32);
  let n = 0;
  for (const m of readFileSync(path.join(from, 'fonts/afm/arphic/gbsnu', f), 'latin1').matchAll(/^C (\d+) ;/gm)) {
    bits[m[1] >> 3] |= 1 << (m[1] & 7);
    n++;
  }
  if (n && /^(30|ff|[4-9][0-9a-f])$/.test(plane)) have[plane] = bits.toString('base64');
}
writeFileSync(path.join(root, 'src/data/hanzi.json'), JSON.stringify(have) + '\n');
const index = {},
  parts = [];
let off = 0;
for (const n of [...files.keys()].sort()) {
  const b = files.get(n);
  index[n] = [off, b.length];
  off += b.length;
  parts.push(b);
}
const head = Buffer.from(JSON.stringify(index)),
  len = Buffer.alloc(4);
len.writeUInt32LE(head.length);
const z = gzipSync(Buffer.concat([len, head, ...parts]), { level: 9 });
writeFileSync(path.join(root, 'public/tex/cjk.bin'), z);
console.log(files.size, 'files', (z.length / 1e6).toFixed(2), 'MB');
