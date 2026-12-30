/** References and authors as fields, and pasted references: problems found by hand. An open one uses it.fails. */
import { Fragment } from 'prosemirror-model';
import { expect, it } from 'vitest';
import { buildRef, letters, parsePeople, parseRef } from '../src/model/fields';
import { readRefs } from '../src/import/refread';
import { toLatex } from '../src/latex/export';
import { parseLatex } from '../src/latex/parse';
import { schema } from '../src/model/schema';
const text = (s: string) => Fragment.from(schema.text(s)),
  pasted = (s: string) => readRefs(s).map((x) => x.node.textContent);
it('[SS1] a website with a place, a date and “Accessed”: a DOI does not go between “[Online]” and “Available”', () => {
  for (const s of [
    'Maker, “Data sheet,” Munich, Germany, 2019. Accessed: Mar. 3, 2021. [Online]. Available: https://example.com/a.pdf',
    'A. Bee, “Preprint,” 2023, arXiv:2301.01234. [Online]. Available: https://arxiv.org/abs/2301.01234.',
  ]) {
    const r = parseRef(text(s));
    expect(r.pieces.map((p) => letters(p.v)).join(' | ')).not.toMatch(/\[Online\]/);
    expect(letters(buildRef(r, new Map([['doi', text('10.1/n')]])))).toMatch(/\[Online\]\. Available: https/);
  }
});
it('[SS2] Chicago style from Google Scholar: volume and number are right', () => {
  expect(
    pasted(
      'Bee, Ann, and Carl Dee. "A study of drives." IEEE Transactions on Power Electronics 35, no. 4 (2020): 100-110.',
    ),
  ).toEqual([
    'A. Bee and C. Dee, “A study of drives,” IEEE Trans. Power Electron., vol. 35, no. 4, pp. 100–110, 2020.',
  ]);
});
it('[SS3] a citation copied from IEEE Xplore is a journal article, without its keywords', () => {
  const f = readRefs(
      'A. Bee and C. Dee, "A study of drives," in IEEE Transactions on Power Electronics, vol. 35, no. 4, pp. 100-110, April 2020, doi: 10.1109/TPEL.2020.1. keywords: {Drives;Motors},',
    )[0],
    r = parseRef(f.node.content);
  expect(r.type).toBe('article');
  expect(f.node.textContent).not.toMatch(/keywords|in IEEE Trans/);
});
it('[SS4] “A. Bee (Member, IEEE)”, as IEEE Xplore and IEEE Access write it, is one author', () => {
  expect(parsePeople(text('A. Bee (Member, IEEE), C. Dee (Senior Member, IEEE), and E. Eff')).list.length).toBe(3);
});
it.fails('[NT1] a book saved and opened again keeps each footnote of a section title', () => {
  const chapter = (n: number) => `\\chapter{C${n}}\n\\section{S${n}\\footnote{Note ${n}.}}\nWords ${n}.\n`,
    book = `\\documentclass{book}\\begin{document}\\title{T}\\maketitle\n\\mainmatter\n${chapter(1)}${chapter(2)}\\end{document}`,
    notes = (d: ReturnType<typeof parseLatex>) => {
      const o: string[] = [];
      d.descendants((n) => void (n.type.name === 'footnote' && o.push(n.attrs.text)));
      return o;
    },
    doc = parseLatex(book);
  expect(notes(doc).length, 'the test itself').toBe(2);
  expect(notes(parseLatex(toLatex(doc).tex))).toEqual(['Note 1.', 'Note 2.']);
});
