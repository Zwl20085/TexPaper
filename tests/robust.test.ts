import { mkdirSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Node as PMNode } from 'prosemirror-model';
import { parseLatex } from '../src/latex/parse';
import { toLatex } from '../src/latex/export';
import { toDocx } from '../src/docx/export';
import { blankDoc, schema, type Change } from '../src/model/schema';

const N = schema.nodes,
  M = schema.marks;
const t = (s: string, ...m: ReturnType<typeof M.strong.create>[]) => schema.text(s, m);
const p = (...k: (string | PMNode)[]) =>
  N.paragraph.create(
    null,
    k.map((x) => (typeof x === 'string' ? t(x) : x)),
  );
const im = (latex: string) => N.inline_math.create({ latex });
const br = N.hard_break.create();
const eq = (latex: string, id = 'eq:' + latex.length) => N.equation.create({ latex, id });
const h = (level: number, s: string, id: string, style = 'num') =>
  N.heading.create({ level, id, style }, s ? t(s) : null);
const fn = (text: string) => N.footnote.create({ text });
const cell = (k: string | PMNode[], attrs = {}, head = false) =>
  N[head ? 'table_header' : 'table_cell'].create(attrs, typeof k === 'string' ? p(...(k ? [k] : [])) : k);
const table = (rows: PMNode[][], attrs = {}, cap: PMNode[] = [t('Caption')]) =>
  N.table_block.create({ id: 'tab:x', ...attrs }, [
    N.caption.create(null, cap),
    N.table.create(
      null,
      rows.map((r) => N.table_row.create(null, r)),
    ),
  ]);
const paper = (body: PMNode[], attrs = {}) => {
  const b = blankDoc();
  const k: PMNode[] = [];
  b.forEach((n, _o, i) => {
    if (i < 5) k.push(n);
  });
  k[0] = N.title.create(null, t('Title'));
  k[1] = N.authors.create(null, t('A. Author'));
  k[3] = N.abstract.create(null, t('Abstract.'));
  const d = N.doc.create(attrs, [
    ...k,
    ...body,
    N.bibliography.create(null, N.bibitem.create({ id: 'r1' }, t('A ref.'))),
  ]);
  d.check();
  return d;
};
const change = (kind: 'ins' | 'del'): Change => ({ kind, author: 'Prof. Li', date: '2026-12-28T10:00:00Z' });
const mk = (k: 'ins' | 'del') => M[k].create({ author: 'Prof. Li', date: '2026-12-28T10:00:00Z' });

/** Every paper is saved, reopened and saved again. DUMP=dir also writes the sources, to be built with LaTeX. */
const cases: Record<string, () => PMNode> = {
  brackets: () =>
    paper([
      h(1, 'Introduction', 'sec:i'),
      p('[3] starts, then', br, '[4] and', br, '* star'),
      table([
        [cell('Ref', {}, true), cell('V', {}, true)],
        [cell('[12]'), cell('*1')],
        [cell('[13]'), cell([p('a', br, '[b]')])],
      ]),
      N.bullet_list.create(null, [N.list_item.create(null, p('[abc] item')), N.list_item.create(null, p('plain'))]),
    ]),
  breaks: () =>
    paper([
      h(1, 'Introduction', 'sec:i'),
      p('one', br, br, 'two'),
      table([
        [cell([p('Switching', br, 'frequency')], {}, true), cell([p('a'), p()], {}, true)],
        [cell([p(t('bold', M.strong.create()), br, t('two', M.strong.create()))]), cell('')],
      ]),
    ]),
  footnotes: () =>
    paper([
      h(1, 'Introduction', 'sec:i'),
      p('Text', fn('first 5% & more')),
      N.heading.create({ level: 2, id: 'sec:f' }, [t('Head'), fn('in heading')]),
      table([[cell('a', {}, true)], [cell([p('b', fn('in cell'))])]], {}, [t('Cap'), fn('in caption')]),
      p('After', fn('last')),
    ]),
  lists: () => {
    let l = N.bullet_list.create(null, N.list_item.create(null, p('deep 6')));
    for (let i = 5; i > 0; i--) l = N.bullet_list.create(null, N.list_item.create(null, [p('deep ' + i), l]));
    return paper([h(1, 'Introduction', 'sec:i'), p('x'), l]);
  },
  greek: () =>
    paper([
      h(1, 'Loss of θ and Ω', 'sec:i'),
      p(
        'Angle θ, αβγδεζηθικλμνξοπρστυφχψω and ΑΒΓΔΕΖΗΘΙΚΛΜΝΞΟΠΡΣΤΥΦΧΨΩ, final ς; σ. ',
        t('bold θκσ', M.strong.create()),
        ' ',
        t('italic θκσ', M.em.create()),
        ' 5 µF, ∆T = 3 K, 10 Ω, 25 ℃, x₀, m⁻¹, 5‰, ħ ´ ℓ ‖ ≜ ∗ ∙ 𝑉 Ⅲ',
      ),
      N.equation.create({ latex: 'α+β≤Ω×2−η_{θ}', id: 'eq:g' }),
      p('In math ', im('μ_0 = 4π×10^{−7}'), ' and ', im('\\text{效率} = 98.5%')),
    ]),
  chinese: () =>
    paper([
      h(1, '绪论 intro', 'sec:i'),
      p('变换器 converter，good。（yes）：“ok”'),
      table([[cell('效率', {}, true)], [cell('98')]], {}, [t('效率表')]),
    ]),
  math: () =>
    paper([
      h(1, 'Introduction', 'sec:i'),
      p(
        'A ',
        im('f=\\begin{cases}1 & x>0\\\\0 & x<0\\end{cases}'),
        ' and ',
        im('\\begin{bmatrix}a&b\\\\c&d\\end{bmatrix}'),
        ' and ',
        im('a &= b \\\\ c &= d'),
      ),
      eq('a=1\n\n+2 % note'),
      eq('\\eta = 98.5%'),
      eq('\\begin{align}\na&=b\\label{z}\\\\\nc&=d\\tag{5}\n\\end{align}'),
      eq('\\cancel{x}+\\frac{di}{\\differentialD t}'),
      eq('{a'),
      eq('\\argmin_x f'),
      table([[cell('M', {}, true)], [cell([p(im('\\begin{bmatrix}a&b\\\\c&d\\end{bmatrix}'))])]]),
    ]),
  marks: () =>
    paper([
      h(1, 'Introduction', 'sec:i'),
      p(
        t(
          'A long underlined sentence that has to wrap over more than one line in a narrow column of the paper, see ',
          M.underline.create(),
        ),
        N.citation.create({ ids: ['r1'] }).mark([M.underline.create()]),
        t(' small', M.size.create({ pt: 8 })),
        t(' both', M.strong.create(), M.underline.create()),
        ' ,, ?` !` ’’ ‘‘ --- http://www.example.com/a_very_long/path/that/goes/on?and=on&more=yes%20',
      ),
    ]),
  dropcaps: () =>
    paper([
      h(1, 'Introduction', 'sec:i'),
      p('GaN devices are fast and they are small, which helps the converter to run at a high frequency all day.'),
    ]),
  dcdc: () =>
    paper([
      h(1, 'Introduction', 'sec:i'),
      p(
        'DC-DC converters are common and they are small, which helps the converter to run at a high frequency all day.',
      ),
    ]),
  accent: () =>
    paper([
      h(1, 'Introduction', 'sec:i'),
      p('École is a word and they are small, which helps the converter to run at a high frequency all day.'),
    ]),
  appendix: () =>
    paper([
      h(1, 'Introduction', 'sec:i'),
      h(2, 'One', 'sec:a'),
      h(2, 'Two', 'sec:b'),
      p(
        'See ',
        N.crossref.create({ target: 'app:a' }),
        ' and ',
        N.crossref.create({ target: 'app:s' }),
        ' and ',
        N.crossref.create({ target: 'sec:b' }),
        ' and ',
        N.crossref.create({ target: 'gone' }),
        N.citation.create({ ids: ['nokey'] }),
      ),
      h(1, 'Proof', 'app:a', 'appendix'),
      h(2, 'First step', 'app:s'),
      p('x'),
      h(1, 'Data', 'app:b', 'appendix'),
      h(2, 'Again', 'app:t'),
      p('y'),
    ]),
  many: () =>
    paper([h(1, 'Introduction', 'sec:i'), ...Array.from({ length: 29 }, (_, i) => h(2, `S${i}`, `sec:n${i}`)), p('x')]),
  tables: () =>
    paper([
      h(1, 'Introduction', 'sec:i'),
      p('x'),
      ...['three', 'grid', 'rows', 'double', 'shaded', 'plain'].map((look, i) =>
        table(
          [
            [cell('Name', {}, true), cell('Value', {}, true), cell('Unit', {}, true)],
            [cell('Voltage', { align: 'left' }, i === 1), cell('48.25', { align: 'decimal' }), cell('V')],
            [cell('Current', { align: 'left' }, i === 1), cell('−7.5', { align: 'decimal' }), cell('A')],
            [cell('Loss', { align: 'left' }, i === 1), cell('120', { align: 'decimal' }), cell('W')],
          ],
          { look, id: 'tab:' + look, fit: i % 2 ? 'column' : 'content', size: i === 2 ? 9 : 8 },
        ),
      ),
      table(
        [
          [cell('a'), cell('b')],
          [cell('c'), cell('d')],
        ],
        { look: 'grid', id: 'tab:nohead' },
      ),
      table(
        Array.from({ length: 3 }, (_, r) => Array.from({ length: 14 }, (_, c) => cell(`${r}.${c}2`, {}, !r))),
        { id: 'tab:wide' },
      ),
    ]),
  longtable: () =>
    paper([
      h(1, 'Introduction', 'sec:i'),
      p('x'),
      table(Array.from({ length: 130 }, (_, r) => [cell(`row ${r}`, {}, !r), cell(`${r * 3}`, {}, !r)])),
    ]),
  format: () =>
    paper([
      h(1, 'Introduction', 'sec:i'),
      N.paragraph.create(
        { align: 'center', line: '1.5', before: 12, after: 6 },
        t('Centred text with its own spacing, long enough to need two lines in the column.'),
      ),
      N.paragraph.create(
        { align: 'left', line: '14pt', indent: 0 },
        t('Ragged right text with exact spacing, long enough to need two lines in the column.'),
      ),
      p(
        t(
          'A whole paragraph in small type, long enough to need two lines in the column of the paper, yes.',
          M.size.create({ pt: 8 }),
        ),
      ),
      p('Normal again, and long enough to need two lines in the column of the paper, which is narrow.'),
    ]),
  changes: () =>
    paper([
      h(1, 'Introduction', 'sec:i'),
      p(
        'Keep ',
        t('added θ text', mk('ins')),
        t('removed text', mk('del')),
        im('x').mark([mk('ins')]),
        t('bold add', M.strong.create(), mk('ins')),
        im('y').mark([mk('del')]),
        N.citation.create({ ids: ['r1'] }).mark([mk('del')]),
      ),
      N.paragraph.create({ tc: change('ins') }, t('New paragraph', mk('ins'))),
      N.heading.create({ level: 2, id: 'sec:n', tc: change('ins') }, t('New head', mk('ins'))),
      N.equation.create({ latex: 'a=b', id: 'eq:t', tc: change('del') }),
      p('x'),
      table([[cell('a', {}, true)], [cell('b')]], { tc: change('ins') }),
    ]),
  headers: () =>
    paper([h(1, 'Introduction', 'sec:i'), p('x')], {
      journal: 'IEEE TRANSACTIONS ON TESTS',
      issue: 'VOL. 1, NO. 2',
      running: 'AUTHOR et al.: 50% & θ',
      layout: {
        paper: 'a4',
        first: 'First page only',
        footer: 'Draft — do not share',
        firstFooter: '0885-8993 © 2026 IEEE',
        pageNum: 'footer',
        line: 1.5,
      },
    }),
  tie: () =>
    paper(
      [
        h(1, 'Introduction', 'sec:i'),
        h(2, 'Sub', 'sec:s'),
        p('Body text here.'),
        table([[cell('a', {}, true)], [cell('b')]]),
        N.figure.create({ id: 'fig:a', images: [] }, N.caption.create(null, t('A figure caption.'))),
        N.biography.create({}, [N.bio_name.create(null, t('A. Author')), N.bio_text.create(null, t('was born.'))])
          .type === N.biography
          ? p('End.')
          : p(),
      ],
      { journal: 'IEEE TRANSACTIONS ON INDUSTRIAL ELECTRONICS', layout: { look: 'tie', pageNum: 'none' } },
    ),
  tii: () =>
    paper([h(1, 'Introduction', 'sec:i'), h(2, 'Sub', 'sec:s'), p('Body text here.')], { layout: { look: 'tii' } }),
};
const flat = (d: PMNode) => JSON.stringify(d.toJSON(), null, 1).replace(/"(eq|sec|tab|fig):[0-9a-z]{4,}"/g, '"id"');
describe('save and reopen', () => {
  for (const [name, make] of Object.entries(cases))
    it(name, async () => {
      const d = make(),
        tex = toLatex(d).tex;
      if (process.env.DUMP) {
        mkdirSync(process.env.DUMP, { recursive: true });
        writeFileSync(`${process.env.DUMP}/${name}.tex`, tex);
      }
      const back = parseLatex(tex);
      back.check();
      expect(toLatex(back).tex).toBe(tex);
      // These rewrite the source on purpose: cleaned math, joined breaks, flattened lists.
      if (!['breaks', 'brackets', 'math', 'greek', 'lists', 'marks'].includes(name)) expect(flat(back)).toBe(flat(d));
      const w = await toDocx(d, () => undefined);
      expect(w.blob.length).toBeGreaterThan(1000);
      if (process.env.DUMP) writeFileSync(`${process.env.DUMP}/${name}.docx`, w.blob);
    });
});
