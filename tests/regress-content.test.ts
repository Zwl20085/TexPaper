import { describe, it } from 'vitest';
import { Blob as NodeBlob } from 'node:buffer';
import JSZip from 'jszip';
import type { Node as PMNode } from 'prosemirror-model';
import { Assets } from '../src/files/assets';
import { typeset } from '../src/agent/tex';
import { toDocx } from '../src/docx/export';
import { toLatex } from '../src/latex/export';
import { parseLatex } from '../src/latex/parse';
import { cases, difference } from './cases/content';
import list from './regressions.json';

// jsdom has no Blob.stream, which the LaTeX worker reads its files with.
globalThis.Blob = NodeBlob as never;
const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
const words = async (pdf: Uint8Array) => {
  const d = await getDocument({ data: pdf.slice(), verbosity: 0 }).promise;
  let s = '';
  for (let i = 1; i <= d.numPages; i++)
    s += (await (await d.getPage(i)).getTextContent()).items.map((x) => ('str' in x ? x.str : '')).join(' ');
  return s;
};
const tight = (s: string) => s.replace(/\s+/g, ''),
  has = (s: string, r: RegExp) => r.test(s) || new RegExp(r.source.replace(/ \??/g, ''), r.flags).test(tight(s));
const picture = Uint8Array.from(
  atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC'),
  (x) => x.charCodeAt(0),
);

/** Differences that are meant to be: the words are still compared below. */
const KNOWN: Record<string, RegExp> = Object.fromEntries([
  ...[
    'br-start',
    'br-cell',
    'cell-enter',
    'cell-enter-body',
    'list-deep',
    'list-deep-ol',
    'empty-doc',
    'para-fmt-list',
    'nom-enter',
    'nom-br',
    'nom-br-tracked',
    'nom-enter-end',
  ].map((n) => [n, /^saved and opened/]), // an empty line at an edge; five levels become four
  ...[
    'ligatures',
    'spaces',
    'ul-long',
    'nbsp',
    'tab-math',
    'bib-trail',
    'greek-all',
    'layout-plain',
    'layout-full',
    'layout-nonum',
    'layout-line2',
    'layout-tie',
    'layout-tii',
    'layout-nodrop',
  ].map((n) => [n, /^saved and opened: text/]), // a space at the end, curly quotes
  ...['math-blank', 'eq-uni', 'eq-tag', 'eq-cn', 'eq-label', 'eq-num'].map((n) => [n, /^saved and opened: equation/]),
  ...['bib-odd', 'refnum-key', 'key-sp'].map((n) => [n, /^saved and opened: citation/]), // the LaTeX is cleaned
  ['tab-justify', /table_cell\/attrs\/align/],
  ['ref-dead', /points at something that was deleted/],
  ['ref-unnum', /crossref|points at something/],
  ['ref-star', /crossref|points at something/],
  ['eq-long', /^Overfull/],
]);
const letters = (d: PMNode) =>
  d
    .textBetween(0, d.content.size, '', () => '')
    .normalize('NFKC')
    .replace(/[\s\u200b]/g, '')
    .replace(/[“”"’‘'`]+/g, "'");

/** Still open: such a paper has to fail. When it passes, take "open" out of regressions.json. */
const open = new Set((list as { id: string; open?: boolean }[]).filter((r) => r.open).map((r) => r.id));

describe('papers that once went wrong', () => {
  for (const c of cases as { name: string; bugs: string[]; make: () => PMNode; pdf?: RegExp[] }[])
    (c.bugs.some((b) => open.has(b)) ? it.fails : it)(
      `${c.bugs.map((b: string) => `[${b}] `).join('')}${c.name}`,
      async () => {
        const assets = new Assets();
        assets.put({ name: 'q.png', mime: 'image/png', data: picture, width: 1, height: 1 } as never);
        const doc = c.make();
        doc.check();
        const bad: string[] = [];
        const { tex, unsupported } = toLatex(doc),
          back = parseLatex(tex);
        back.check();
        const d = difference(doc, back);
        if (d) bad.push(`saved and opened: ${d}`);
        if (letters(doc) !== letters(back))
          bad.push(`words lost: ${letters(doc).length} letters, ${letters(back).length} after opening`);
        if (toLatex(back).tex !== toLatex(parseLatex(toLatex(back).tex)).tex) bad.push('the second save differs');
        const { pdf, log } = await typeset(tex, assets, new Set(tex.includes('q.png') ? ['q.png'] : []));
        if (!pdf) bad.push('no PDF');
        for (const m of log.matchAll(/^! .*/gm)) bad.push(m[0]);
        for (const m of log.matchAll(/Overfull \\hbox \(([\d.]+)pt.*/g)) if (Number(m[1]) > 8) bad.push(m[0]);
        for (const m of log.matchAll(/Missing character.*|LaTeX Warning: (?:Reference|Citation|Too many).*/g))
          bad.push(m[0]);
        if (pdf && c.pdf?.length) {
          const s = await words(pdf);
          for (const r of c.pdf) if (!has(s, r)) bad.push(`the PDF lacks ${r}`);
        }
        const w = await toDocx(doc, (n) => assets.get(n)),
          xml = await (await JSZip.loadAsync(w.blob)).file('word/document.xml')!.async('string');
        if (new DOMParser().parseFromString(xml, 'application/xml').querySelector('parsererror'))
          bad.push('the Word file is damaged');
        bad.push(...w.warnings.map((x) => `Word: ${x}`));
        if (unsupported.length) bad.push(`not in the font: ${unsupported.join('')}`);
        const wrong = bad.filter((x) => !KNOWN[c.name]?.test(x));
        if (wrong.length) throw new Error(wrong.join('\n'));
      },
      30000,
    );
});
