import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/** A problem that was found once. `by` says who found it, `test` where it is guarded, `step` the words of an older test that does it; without a step the file has its number in brackets. "manual" is for what only a person, real Word or real Windows can show, and `look` says what to look at. `open` is not solved yet: its step may fail. */
interface Problem {
  id: string;
  what: string;
  by: string;
  test: string;
  step?: string;
  look?: string;
  open?: boolean;
}
const lists = readdirSync('tests').filter((f) => /^regressions.*\.json$/.test(f)),
  all: Problem[] = lists.flatMap((f) => JSON.parse(readFileSync(`tests/${f}`, 'utf8')));

describe('every problem that was found', () => {
  it('is listed once, in words', () => {
    expect(all.map((p) => p.id).filter((x, i, a) => a.indexOf(x) !== i)).toEqual([]);
    expect(all.filter((p) => !/^\w+$/.test(p.id) || !p.what || !p.by || !p.test)).toEqual([]);
  });
  it('has a test, or says what to look at', () => {
    const files = new Map<string, string>(),
      read = (f: string) => {
        if (!files.has(f)) files.set(f, existsSync(f) ? readFileSync(f, 'utf8') : '');
        return files.get(f)!;
      };
    // The numbers of the papers in tests/cases/content.ts stand in its list, not in brackets.
    const guarded = (p: Problem) =>
      p.test === 'manual'
        ? !!p.look
        : p.step
          ? read(p.test).includes(p.step)
          : p.test === 'tests/regress-content.test.ts'
            ? new RegExp(`: ['"][^'"]*\\b${p.id}\\b`).test(read('tests/cases/content.ts'))
            : read(p.test).includes(`[${p.id}]`);
    expect(all.filter((p) => !guarded(p)).map((p) => `${p.id}: ${p.what} (${p.test})`)).toEqual([]);
  });
  it('is known where a test names it', () => {
    const ids = new Set(all.map((p) => p.id));
    const named = readdirSync('tests')
      .filter((f) => /^regress-.*\.(mjs|ts)$/.test(f))
      .flatMap((f) =>
        [...readFileSync(`tests/${f}`, 'utf8').matchAll(/['"`][^'"`\n]*?\[([A-Za-z]+\d+)\]/g)].map((m) => m[1]),
      );
    expect([...new Set(named)].filter((x) => !ids.has(x))).toEqual([]);
  });
});
