// Packs the sources of everything in public/tex into one folder, for the tex-sources branch.
// The licences of many TeX files ask for this: float.sty, for example, may only be shared with float.dtx.
//
//   node scripts/tex-sources.mjs OUT texlive-base_2023.20240207.orig.tar.xz texlive-extra_2023.20240207.orig.tar.xz
//
// Both archives come from http://archive.ubuntu.com/ubuntu/pool/universe/t/. Run it again when build-tex-bundle.mjs changes.
import { execFile, execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { promisify } from 'node:util';
import path from 'node:path';

const [out, ...archives] = process.argv.slice(2);
if (archives.length !== 2) throw new Error('usage: tex-sources.mjs OUT BASE.tar.xz EXTRA.tar.xz');
const root = path.resolve(import.meta.dirname, '..'),
  run = promisify(execFile),
  big = { maxBuffer: 1 << 28 };
const z = gunzipSync(readFileSync(path.join(root, 'public/tex/texmf.bin')));
const shipped = new Set(Object.keys(JSON.parse(z.subarray(4, 4 + z.readUInt32LE(0)).toString())));
// Made by the build itself, not taken from TeX Live.
const ours = new Set(['latex.fmt', 'pdftex.map']);
// Used while the format is built, and so contained in latex.fmt.
const packages = new Set([
  'hyph-utf8',
  'hyphen-base',
  'unicode-data',
  'latex-fonts',
  'cm',
  'l3kernel',
  'l3backend',
  'firstaid',
]);

const lists = await Promise.all(
  archives.map(async (a) =>
    (await run('tar', ['-tf', a], big)).stdout.split('\n').filter((l) => l && !l.endsWith('/')),
  ),
);
const inTree = (l) => {
  const i = l.indexOf('/texmf-dist/');
  return i < 0 ? '' : l.slice(i + 12);
};
const found = new Set();
for (const l of lists.flat()) {
  const r = inTree(l),
    name = path.posix.basename(r);
  if (!shipped.has(name)) continue;
  const p = r.split('/');
  if (p[0] === 'tex' && ['latex', 'generic'].includes(p[1])) {
    found.add(name);
    packages.add(p[2]);
  } else if (r.startsWith('tex/context/'))
    found.add(name); // one self-contained file for PDF pictures
  else if (p[0] === 'fonts' && ['tfm', 'type1', 'vf', 'enc'].includes(p[1])) {
    found.add(name);
    packages.add(p[1] === 'type1' && p[2] === 'urw' ? 'urw-' + p[3] : p[3]);
  }
}
const lost = [...shipped].filter((n) => !found.has(n) && !ours.has(n));
if (lost.length) throw new Error('no source found for: ' + lost.join(', '));

// Sources, documentation (it holds the licence and README files) and the files as TeX Live has them.
const wanted = (r) => {
  const p = r.split('/');
  if (p[0] === 'source' || p[0] === 'doc')
    return p.length > 3 && packages.has(p[2]) && ['latex', 'generic', 'fonts'].includes(p[1]);
  if (p[0] === 'tex') return ['latex', 'generic'].includes(p[1]) && packages.has(p[2]);
  return (p[0] === 'fonts' || p[1] === 'context') && shipped.has(p.at(-1));
};
const tree = path.resolve(out);
mkdirSync(tree, { recursive: true });
await Promise.all(
  archives.map(async (a, i) => {
    const names = lists[i].filter((l) => wanted(inTree(l)));
    if (!names.length) return;
    const list = path.join(tree, `.list${i}`);
    writeFileSync(list, names.join('\n') + '\n');
    await run('tar', ['-xf', a, '-C', tree, '--strip-components=1', '-T', list], big);
    execFileSync('rm', [list]);
  }),
);
console.log(`${shipped.size - ours.size} files traced to ${packages.size} packages`);
