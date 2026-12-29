// Makes very large SVG drawings small, and keeps them vector. Needs Node 22.18 or newer and no packages.
//   node scripts/shrink-svg.ts big.svg [small.svg] [--width inches] [--shift millimetres]
// --width  how wide the drawing is printed; 7.16 is a full IEEE page, 3.5 is one column.
// --shift  the furthest any line may move on paper; 0.021 mm is half a dot at 600 dpi.
import { readFileSync, writeFileSync } from 'node:fs';
import { shrinkSvg } from '../src/files/shrinksvg.ts';

const args = process.argv.slice(2),
  files: string[] = [];
const opt: Record<string, number> = {};
for (let i = 0; i < args.length; i++)
  if (/^--(width|shift)$/.test(args[i])) {
    const v = Number(args[++i]);
    if (!(v > 0)) {
      console.error(`${args[i - 1]} needs a number above 0.`);
      process.exit(2);
    }
    opt[args[i - 1].slice(2)] = v;
  } else files.push(args[i]);
if (!files.length || files.length > 2) {
  console.error('node shrink-svg big.svg [small.svg] [--width inches] [--shift millimetres]');
  process.exit(2);
}
const [from, to = from.replace(/(\.svg)?$/i, '.small.svg')] = files;
if (from === to) {
  console.error('The original is never written over. Give the small file another name.');
  process.exit(2);
}
const mb = (n: number) => `${(n / 1e6).toFixed(n < 1e6 ? 3 : 1)} MB`,
  t = performance.now();
try {
  const { svg, report: r } = shrinkSvg(readFileSync(from, 'utf8'), {
    width: opt.width,
    shift: opt.shift && opt.shift / 25.4,
  });
  if (r.after >= r.before) {
    console.log(
      `${from}: ${mb(r.before)} is as small as it gets. Nothing was written.${r.notes.map((n) => `\n  ${n}`).join('')}`,
    );
    process.exit(0);
  }
  writeFileSync(to, svg);
  console.log(
    `${to}: ${mb(r.before)} → ${mb(r.after)} in ${((performance.now() - t) / 1000).toFixed(1)} s\n  parts ${r.parts} → ${r.partsAfter}, points ${Math.round(r.points)} → ${r.pointsAfter}${r.hidden ? `, ${r.hidden} fully covered parts left out` : ''}${r.meshCells ? `, ${r.meshCells} mesh cells joined` : ''}${r.notes.map((n) => `\n  ${n}`).join('')}`,
  );
} catch (e) {
  console.error(`${from}: not changed, because of ${(e as Error).message}`);
  process.exit(1);
}
