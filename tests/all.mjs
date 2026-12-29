// Every problem met so far, again: runs all tests/*.mjs on the built app and fails when one fails. npm run regress [-- name…]
import { spawn } from 'node:child_process';
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const here = import.meta.dirname,
  out = path.resolve('test-output/regress'),
  want = process.argv.slice(2);
/** Parts that others use, and tools that make a paper. */
const NOT = ['all', 'book-sample', 'file-menu', 'machine-book', 'regress-lib'];
/** They measure time, so nothing else may run beside them. */
const ALONE = ['e2e', 'book-speed', 'book-e2e'];
const LIMIT = 300000,
  all = readdirSync(here)
    .filter((f) => f.endsWith('.mjs'))
    .map((f) => f.slice(0, -4))
    .filter((f) => !NOT.includes(f) && (!want.length || want.includes(f)));
if (!all.length || want.some((n) => !all.includes(n))) {
  console.error(`There is no such test: ${want.filter((n) => !all.includes(n)).join(', ')}`);
  process.exit(2);
}
mkdirSync(out, { recursive: true });
/** A test that broke off: the last step that passed, the error, and the line. */
const broke = (log) =>
  [
    log.match(/^ok .*$/gm)?.at(-1),
    log.match(/^.*(Error|Timeout|exceeded).*$/m)?.[0],
    ...(log.match(/^.*(waiting for|\.mjs:\d+).*$/gm) ?? []).slice(0, 6),
    log.trim().split('\n').at(-1),
  ]
    .filter(Boolean)
    .join('\n')
    .slice(0, 1500);
const run = (f) =>
  new Promise((ok) => {
    const dir = path.join(out, f),
      t0 = Date.now();
    mkdirSync(dir, { recursive: true });
    const p = spawn(process.execPath, [path.join(here, `${f}.mjs`), dir], {
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: process.platform !== 'win32',
    });
    let log = '',
      late = false;
    for (const s of [p.stdout, p.stderr])
      s.on('data', (d) => {
        log += d;
      });
    const t = setTimeout(() => {
      late = true;
      try {
        process.kill(process.platform === 'win32' ? p.pid : -p.pid, 'SIGKILL');
      } catch {
        /* gone */
      }
    }, LIMIT);
    p.on('exit', (c) => {
      clearTimeout(t);
      writeFileSync(path.join(dir, 'log.txt'), log);
      ok({
        f,
        good: c === 0 && !late && !/^FAIL/m.test(log),
        s: Math.round((Date.now() - t0) / 1000),
        why: late
          ? 'took more than 5 minutes'
          : log
              .match(/^FAIL.*$/gm)
              ?.slice(0, 5)
              .join('\n')
              .slice(0, 1500) || broke(log),
      });
    });
  });
const bad = [],
  unsteady = [];
/** A busy computer can make a good test fail, so a failure counts only when it comes back alone. */
const told = (r) => {
    console.log(`${r.good ? 'ok  ' : 'FAIL'} ${r.f} (${r.s} s)${r.good ? '' : `\n${r.why}`}`);
    return r;
  },
  first = [];
for (const f of all.filter((x) => ALONE.includes(x))) first.push(told(await run(f)));
const rest = all.filter((x) => !ALONE.includes(x));
await Promise.all(
  Array.from({ length: Math.max(1, Math.floor(os.cpus().length / 2)) }, async () => {
    while (rest.length) first.push(told(await run(rest.shift())));
  }),
);
for (const r of first.filter((x) => !x.good)) {
  console.log(`Again, alone: ${r.f}`);
  (told(await run(r.f)).good ? unsteady : bad).push(r.f);
}
console.log(
  `${all.length - bad.length} of ${all.length} passed${unsteady.length ? `. Only at the second try: ${unsteady.join(', ')}` : ''}${bad.length ? `. FAILED: ${bad.join(', ')}` : ''}`,
);
process.exit(bad.length ? 1 : 0);
