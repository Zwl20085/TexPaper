// Collects the licence texts of everything the built app contains into public/THIRD_PARTY_NOTICES.txt.
// Run after changing dependencies: node scripts/build-notices.mjs
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

// The second file holds what the installed app adds: node scripts/build-notices.mjs desktop
const app = process.argv[2] === 'desktop',
  root = path.resolve(import.meta.dirname, '..', app ? 'desktop' : '');
const lock = JSON.parse(readFileSync(path.join(root, 'package-lock.json'), 'utf8')).packages;
const parts = [],
  missing = [];
for (const [dir, p] of Object.entries(lock)) {
  // Optional parts are kept: jsPDF loads html2canvas, canvg and DOMPurify, and the build contains them. Canvas for Node.js is not in it.
  if (!dir || p.dev || p.devOptional || dir.includes('@napi-rs/') || dir.includes('/@types/')) continue;
  const at = path.join(root, dir),
    name = dir.split('node_modules/').pop();
  if (!existsSync(at)) throw new Error(`${name} is not installed; run npm ci first`);
  const files = readdirSync(at)
    .filter((f) => /^(licen[cs]e|copying|notice|third_party_notices|feel-free)/i.test(f))
    .sort();
  if (!files.length) missing.push(name);
  const text = files.map((f) => readFileSync(path.join(at, f), 'utf8').replace(/\r\n/g, '\n').trim()).join('\n\n');
  parts.push([
    `${name} ${p.version}`,
    `Licence: ${p.license ?? 'see below'}\n\n${text || 'The package contains no licence file.'}`,
  ]);
}
const vera = readFileSync(path.join(root, 'src/data/DEJAVU-LICENSE.txt'), 'utf8').trim();
parts.push(['Symbol outlines from DejaVu Sans', vera]);
parts.sort(([a], [b]) => (a < b ? -1 : 1));
const line = '='.repeat(78);
const head = `Third-party notices

This app contains the software below. Each part keeps its own licence. THIRD_PARTY.md
in the source repository lists the LaTeX engine, the TeX files and the fonts:
https://github.com/Zwl20085/ieee-paper-editor/blob/main/THIRD_PARTY.md`;
writeFileSync(
  path.join(root, app ? 'licences/npm-packages.txt' : 'public/THIRD_PARTY_NOTICES.txt'),
  [head, ...parts.map(([n, t]) => `${line}\n${n}\n${line}\n\n${t}`)].join('\n\n') + '\n',
);
console.log(`${parts.length} packages`, missing.length ? `without a licence file: ${missing.join(', ')}` : '');
