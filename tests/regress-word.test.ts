// @ts-nocheck
/** What real Word showed wrong, looked for in the parts of the Word file. it.fails marks a problem that is still open: when it is solved, the test says so; then make it `it`, and take "open" out of regressions.json. */
import { expect, it } from 'vitest';
import JSZip from 'jszip';
import { Assets } from '../src/files/assets';
import { toDocx } from '../src/docx/export';
import { parseLatex } from '../src/latex/parse';
import { schema } from '../src/model/schema';
const N = schema.nodes,
  picture = Uint8Array.from(
    atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC'),
    (x) => x.charCodeAt(0),
  );
const xml = async (doc) => {
  const a = new Assets();
  a.put({ name: 'q.png', mime: 'image/png', data: picture, width: 1, height: 1 });
  return (await JSZip.loadAsync((await toDocx(doc, (n) => a.get(n))).blob)).file('word/document.xml').async('string');
};
const paper = (body) =>
  parseLatex(
    `\\documentclass[journal]{IEEEtran}\n\\usepackage{nomencl}\\makenomenclature\n\\begin{document}\n\\title{T}\n\\author{A}\n\\maketitle\n\\section{One}\n${body}\n\\end{document}`,
  );

it('[AA1] rows of pictures stay together with each other and the caption', async () => {
  const d = paper('Words.'),
    k = [...d.children];
  k.push(
    N.figure.create(
      { id: 'f', images: ['a', 'b'].map((sub) => ({ asset: 'q.png', width: 0.9, sub })) },
      N.caption.create(null, schema.text('Several')),
    ),
  );
  const x = await xml(N.doc.create(null, k)),
    from = x.indexOf('(a) a'),
    to = x.indexOf('Several');
  expect(from).toBeGreaterThan(0);
  expect(to).toBeGreaterThan(from);
  const between =
    x
      .slice(x.indexOf('</w:tbl>', from), to)
      .match(/<w:p>(?:(?!<\/w:p>).)*w:line="\d+" w:lineRule="exact"(?:(?!<\/w:p>).)*<\/w:p>/gs) ?? [];
  for (const p of between) expect(p).toContain('<w:keepNext/>');
});
it('[AA2] a fraction in the list of symbols stands at the left like the others', async () => {
  const x = await xml(paper('Let it be.\\nomenclature{$\\frac{a}{b}$}{Slope}\n\\printnomenclature')),
    at = x.indexOf('<m:f>');
  expect(at).toBeGreaterThan(0);
  const p = x.slice(x.lastIndexOf('<w:p>', at), x.indexOf('</w:p>', at)); // Word centres a formula that is alone in its paragraph
  expect(/<m:jc m:val="left"\/>/.test(p) || /<w:t[ >]/.test(p.replace(/<m:oMath>.*<\/m:oMath>/s, ''))).toBe(true);
});

it('[PP1] the contents of a book have bookmarks of their own: Word deletes them when it updates the contents', async () => {
  const x = await xml(
    parseLatex(
      '\\documentclass{book}\n\\begin{document}\n\\title{T}\\author{A}\\maketitle\n\\chapter{One}\\label{c1}\nSee Chapter~\\ref{c2}.\n\\chapter{Two}\\label{c2}\nSee Chapter~\\ref{c1}.\n\\end{document}',
    ),
  );
  const of = (kind) => [...x.matchAll(new RegExp(`<w:instrText[^>]*> ?${kind} (\\S+)`, 'g'))].map((m) => m[1]),
    toc = of('PAGEREF'),
    refs = of('REF');
  expect(toc.length).toBeGreaterThan(1);
  expect(refs.length).toBeGreaterThan(1);
  expect(refs.filter((r) => toc.includes(r))).toEqual([]);
});
