import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { parseSync } from 'vite';
import { expect, it } from 'vitest';

interface Node {
  type: string;
  [k: string]: unknown;
}
const isNode = (x: unknown): x is Node => typeof (x as Node | null)?.type === 'string';
/** The names a piece of a file reads while the file loads, so not those inside functions or types. */
function reads(n: Node, out: Set<string>, at = '') {
  if (/Function|^TS(Type|Interface)|^ImportDeclaration$/.test(n.type)) return;
  if (n.type === 'Identifier' && at !== 'key' && at !== 'property') out.add(n.name as string);
  for (const [k, v] of Object.entries(n)) {
    const name = (k === 'key' || k === 'property') && !n.computed ? k : '';
    for (const x of Array.isArray(v) ? v : [v]) if (isNode(x)) reads(x, out, name);
  }
}

// The files of src/app use each other in circles, so one of them may load before another that it uses.
it('no file of the window reads from another one that has not loaded yet', () => {
  const uses = new Map<string, string[]>(),
    early: [string, string, string][] = [],
    order: string[] = [],
    made = new Map<string, Set<string>>();
  const load = (f: string) => {
    if (uses.has(f)) return;
    const body = parseSync(f, readFileSync(f, 'utf8')).program.body as unknown as Node[],
      l: string[] = [],
      from = new Map<string, string>(),
      functions = new Set<string>();
    uses.set(f, l);
    made.set(f, functions);
    const names = new Set<string>();
    for (const st of body) {
      const d = isNode(st.declaration) ? st.declaration : st;
      if (d.type === 'FunctionDeclaration') functions.add((d.id as { name: string }).name);
      reads(st, names);
      if (st.type !== 'ImportDeclaration' || st.importKind === 'type') continue;
      const s = (st.source as { value: string }).value,
        file = path.posix.join(path.posix.dirname(f), `${s}.ts`);
      if (!s.startsWith('.') || !existsSync(file)) continue;
      const parts = (st.specifiers as { importKind?: string; local: { name: string } }[]).filter(
        (x) => x.importKind !== 'type',
      );
      if (parts.length || !(st.specifiers as unknown[]).length) l.push(file);
      for (const x of parts) from.set(x.local.name, file);
    }
    for (const n of names) if (from.has(n)) early.push([f, from.get(n)!, n]);
    l.forEach(load);
    order.push(f);
  };
  load('src/main.ts');
  expect(order.length).toBeGreaterThan(80);
  expect(
    early
      .filter(([f, g, n]) => order.indexOf(g) > order.indexOf(f) && !made.get(g)!.has(n))
      .map(([f, g, n]) => `${f} reads ${n} of ${g}`),
  ).toEqual([]);
});
