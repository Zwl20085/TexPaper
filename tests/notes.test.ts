/** Footnotes in titles and captions: the text comes back to its own mark. */
import type { Node as PMNode } from 'prosemirror-model';
import { expect, test } from 'vitest';
import { toLatex } from '../src/latex/export';
import { parseLatex } from '../src/latex/parse';

const book = (body: string) =>
  `\\documentclass{book}\n\\title{T}\n\\begin{document}\n\\maketitle\n${body}\n\\end{document}`;
const notes = (d: PMNode) => {
  const o: string[] = [];
  d.descendants((n) => {
    if (n.type.name === 'footnote') o.push(n.attrs.text);
  });
  return o;
};
const again = (d: PMNode, times = 2) => {
  for (let i = 0; i < times; i++) d = parseLatex(toLatex(d).tex);
  return d;
};

test('[NT2] footnotes in titles and captions of a book stay in their chapters', () => {
  const chapter = (k: string, cmd = 'chapter') =>
    `\\${cmd}{C${k}\\footnote{title ${k}}}\n\\section{S${k}\\footnote{section ${k}}}\nWords\\footnote{words ${k}}.\n\\begin{figure}\\caption{F${k}\\footnote{figure ${k}}}\\end{figure}\n\\begin{table}\\caption{T${k}\\footnote{table ${k}}}\\begin{tabular}{cc}a & b\\\\\\end{tabular}\\end{table}`;
  const d = parseLatex(book(['1', '2', '3'].map((k) => chapter(k, k === '2' ? 'chapter*' : 'chapter')).join('\n\n'))),
    a = notes(d);
  expect(a.length).toBe(15);
  expect(new Set(a).size).toBe(15);
  expect(notes(again(d))).toEqual(a);
  expect(toLatex(again(d)).tex).toBe(toLatex(again(d, 1)).tex);
});
test('[NT2] marks and texts written by hand', () => {
  const p = (s: string) => notes(parseLatex(`\\documentclass{IEEEtran}\n\\begin{document}\n${s}\n\\end{document}`));
  expect(p('A\\footnotemark[1] b\\footnotemark[1].\n\\footnotetext[1]{one}')).toEqual(['one', 'one']);
  expect(p('A\\footnotemark[1].\n\\footnotetext[1]{one}\nB\\footnotemark[1].')).toEqual(['one', 'one']);
  expect(p('A\\footnotemark[2] b\\footnotemark[1].\n\\footnotetext[1]{one}\\footnotetext[2]{two {x}}')).toEqual([
    'two x',
    'one',
  ]);
  const q = notes(
    parseLatex(
      book(
        '\\chapter{A}\nA\\footnotemark[1].\n\\footnotetext[1]{one} B\\footnotemark[1].\n\\chapter{B}\nC\\footnotemark[1].\n\\footnotetext[1]{two}',
      ),
    ),
  );
  expect(q).toEqual(['one', 'one', 'two']);
});
