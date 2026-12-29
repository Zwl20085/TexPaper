// @vitest-environment node
// Problems found by drafting, where an AI agent and an author change one paper.
import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Node as PMNode } from 'prosemirror-model';
import { expect, test, vi } from 'vitest';
import '../src/agent/env';
import { blocksOf } from '../src/agent/blocks';
import { openPaper } from '../src/agent/file';
import { checkArgs } from '../src/agent/mcp';
import { OPS } from '../src/agent/ops';
import { merge } from '../src/model/merge';
import { blankDoc, schema } from '../src/model/schema';

vi.setConfig({ testTimeout: 30000 });
const dir = mkdtempSync(path.join(os.tmpdir(), 'texpaper-regress-'));
let no = 0;
const op = async (name: string, a: Record<string, unknown>, who = 'Bot') => {
  const o = OPS.find((x) => x.name === name)!;
  checkArgs(o, a);
  return o.run(a, who);
};
const fresh = async () => {
  const file = path.join(dir, `p${no++}.texpaper`);
  await op('new', { file, journal: 'tpel', title: 'Made-up title' });
  return file;
};
const words = async (f: string) =>
  blocksOf((await openPaper(f)).doc)
    .map((b) => b.latex)
    .join('\n');
const paper = (l: string[], refs: string[] = []) => {
  const b = blankDoc();
  return b.type.create(b.attrs, [
    ...[0, 1, 2, 3, 4].map((i) => b.child(i)),
    ...l.map((t) => schema.nodes.paragraph.create(null, schema.text(t))),
    schema.nodes.bibliography.create(
      null,
      refs.map((id) => schema.nodes.bibitem.create({ id }, schema.text(`Entry ${id}`))),
    ),
  ]);
};

test('[a102] insertions that start at the same moment are all in the file', async () => {
  const file = await fresh();
  await Promise.all([1, 2, 3, 4, 5, 6].map((i) => op('insert', { file, latex: `Parallel text ${i}.` })));
  const t = await words(file);
  for (let i = 1; i < 7; i++) expect(t).toContain(`Parallel text ${i}.`);
});
test('[a103] changes of author and agent in different paragraphs come together', () => {
  const r = merge(
    paper(['one', 'two', 'three']),
    paper(['one mine', 'two', 'three']),
    paper(['one', 'two', 'three theirs']),
  );
  expect(r).not.toBeNull();
  expect(r!.kept).toBe(true);
  expect(r!.put.length).toBe(1);
});
test('[a107] a reference added on each side: both stay, without a question', () => {
  const mine = paper(['one'], ['a', 'm']),
    r = merge(paper(['one'], ['a']), mine, paper(['one'], ['a', 'f']));
  expect(r).not.toBeNull();
  const l: PMNode[] = [];
  mine.forEach((n) => l.push(n));
  for (const h of [...r!.put].reverse())
    l.splice(h.from, h.to - h.from, ...Array.from({ length: h.d - h.c }, (_x, i) => r!.file.child(h.c + i)));
  expect(
    l
      .at(-1)!
      .children.map((n) => n.attrs.id)
      .sort(),
  ).toEqual(['a', 'f', 'm']);
});
test('[a104] words of the author in a paragraph that the agent deleted come back when the deletion is rejected', async () => {
  const file = await fresh();
  await op('insert', { file, latex: 'The ripple is small.\n\nThe last paragraph.', track: false });
  await op('replace', { file, find: 'is small', with: 'is very small' }, 'Author');
  const of = async () => blocksOf((await openPaper(file)).doc).find((b) => /ripple/.test(b.latex))!;
  const id = (await of()) as unknown as { handle?: string; id?: string };
  await op('delete', { file, block: [id.handle ?? id.id] }, 'Agent');
  await op('resolve_changes', { file, action: 'reject', author: 'Agent' });
  expect(await words(file)).toContain('is very small');
});
