import { describe, expect, it } from 'vitest';
import { Blob as NodeBlob } from 'node:buffer';
import { writeFileSync } from 'node:fs';
import { EditorState, TextSelection, type Command } from 'prosemirror-state';
import { TableMap } from 'prosemirror-tables';
import type { Node as PMNode } from 'prosemirror-model';
import { Assets } from '../src/files/assets';
import { blankBook } from '../src/model/book';
import { typeset } from '../src/agent/tex';
import { toDocx } from '../src/docx/export';
import { checkPaper, JOURNALS, journalPaper } from '../src/model/journals';
import { toLatex } from '../src/latex/export';
import { parseLatex } from '../src/latex/parse';
import { convert, goNomen, groupRow, makeNomen, neat, nomenPlugin, symbolRow, toggleGroup } from '../src/model/nomen';
import { rows, cols } from '../src/model/tables';
import { blankDoc, makeTable, schema } from '../src/model/schema';
import { layoutOf } from '../src/model/layout';
import { decideAll, tracked } from '../src/model/track';
import { fillCells, gridCells } from '../src/editor/paste';
import { blocksOf } from '../src/agent/blocks';
import { replaceBlock, parseBlocks } from '../src/agent/edit';

// jsdom has no Blob.stream, which the LaTeX worker reads its files with.
globalThis.Blob = NodeBlob as never;
const N = schema.nodes,
  M = schema.marks,
  t = (s: string, ...m: string[]) =>
    schema.text(
      s,
      m.map((k) => M[k].create()),
    ),
  p = (...c: PMNode[]) => N.paragraph.create(null, c),
  im = (latex: string) => N.inline_math.create({ latex });
const LIST = () =>
  makeNomen([
    groupRow([p(t('Parameters'))]),
    symbolRow([p(im('V_{\\mathrm{dc}}'))], [p(t('DC-link voltage (V), 5% ripple.'))]),
    symbolRow(
      [p(t('L', 'em'), t('s', 'sub'))],
      [p(t('Stator inductance, a rather long meaning that has to go over more than one line of the column.'))],
    ),
    symbolRow([p(t('θ'), t('r', 'sub'))], [p(t('Rotor angle,')), p(t('second line.'))]),
    groupRow([p(t('Indices and superscripts'))]),
    symbolRow([p(im('x[k]'))], [p(t('[k] is the sample.'))]),
    symbolRow([p(t('d, q'))], [p(t('Axes, see '), N.footnote.create({ text: 'A note.' }), t('.'))]),
    symbolRow([p()], [p(t('No symbol.'))]),
    symbolRow([p(t('Z'))], [p()]),
    symbolRow([p()], [p()]),
  ]);
const doc = (list: PMNode, base = blankDoc()) => {
  const k = [...base.children];
  k.splice(5, 0, N.heading.create({ level: 1, style: 'star', id: 'sec:n' }, t('Nomenclature')), list);
  return N.doc.create(base.attrs, k);
};
const listOf = (d: PMNode) => d.children.find((n) => n.type === N.nomenclature)!;
const show = (n: PMNode) =>
  n
    .child(0)
    .children.map(
      (r) =>
        (r.attrs.tc ? `#${r.attrs.tc.kind} ` : '') +
        r.children
          .map((c) =>
            c.children
              .map((x) => x.children.map((y) => (y.isText ? y.text : `<${y.attrs.latex ?? y.attrs.text}>`)).join(''))
              .join('/'),
          )
          .join(' | '),
    );
const start = (d: PMNode, at = 'Z') => {
  const s = EditorState.create({ doc: d, plugins: [nomenPlugin(() => true)] });
  let q = -1;
  d.descendants((n, o) => {
    if (q < 0 && n.isText && n.text === at) q = o;
    return true;
  });
  return s.apply(s.tr.setSelection(TextSelection.near(d.resolve(q < 0 ? 0 : q))));
};
const run = (s: EditorState, c: Command) => {
  let o = s;
  expect(
    c(s, (tr) => {
      o = s.apply(tr);
    }),
  ).toBe(true);
  o.doc.check();
  const l = listOf(o.doc);
  if (l) expect(TableMap.get(l.child(0)).width).toBe(2);
  return o;
};

describe('nomenclature', () => {
  it('comes back whole from its LaTeX', () => {
    const d = doc(LIST()),
      back = parseLatex(toLatex(d).tex);
    expect(show(listOf(back))).toEqual(show(listOf(d)));
    expect(toLatex(back).tex).toBe(toLatex(d).tex);
  });
  it('is typeset, in a paper and in a book', async () => {
    for (const [k, base] of [
      ['paper', blankDoc()],
      ['book', blankBook()],
      ['tec', journalPaper(JOURNALS.find((j) => j.id === 'tec')!)],
    ] as const) {
      const d = k === 'tec' ? base : doc(LIST(), base),
        r = await typeset(toLatex(d).tex, new Assets(), new Set());
      expect(r.log).not.toMatch(/^!/m);
      expect(r.log).not.toMatch(/Overfull/);
      expect(r.pdf).toBeTruthy();
      if (process.env.OUT) {
        writeFileSync(`${process.env.OUT}/${k}.pdf`, r.pdf!);
        writeFileSync(`${process.env.OUT}/${k}.docx`, (await toDocx(d, () => undefined)).blob);
      }
    }
  }, 60000);
  it('reads the lists of other papers, and leaves code that holds more', () => {
    const f = (b: string, pre = '') =>
      parseLatex(
        `\\documentclass[journal]{IEEEtran}${pre}\\begin{document}\\title{T}\\maketitle\n${b}\n\\end{document}`,
      );
    expect(
      show(
        listOf(
          f(
            '\\section*{Nomenclature}\n\\begin{description}\n\\item[$P$] Power.\n\\item[$x_{[k]}$] State.\n\\end{description}',
          ),
        ),
      ),
    ).toEqual(['<P> | Power.', '<x_{[k]}> | State.']);
    expect(
      show(
        listOf(
          f(
            '\\section{Intro}\nLet $P$\\nomenclature[a]{$P$}{Power} be.\n\\printnomenclature',
            '\\usepackage{nomencl}\\makenomenclature',
          ),
        ),
      ),
    ).toEqual(['<P> | Power']);
    const odd = f('\\begin{IEEEdescription}\\item[A] \\begin{itemize}\\item x\\end{itemize}\\end{IEEEdescription}');
    expect(listOf(odd)).toBeUndefined();
    expect(odd.child(5).type).toBe(N.raw_block);
  });
  it('is typeset with a line break at the edge of a symbol', async () => {
    const br = (sub = false) => N.hard_break.create(null, null, sub ? [schema.marks.sub.create()] : []),
      row = (...x: PMNode[]) => symbolRow([p(...x)], [p(t('Meaning'))]);
    for (const book of [false, true]) {
      const r = await typeset(
        toLatex(
          doc(
            makeNomen([row(br(), t('a')), row(t('b'), br()), row(t('c'), br(true)), row(t('d'), br(), t('e'))]),
            book ? blankBook() : blankDoc(),
          ),
        ).tex,
        new Assets(),
        new Set(),
      );
      expect(r.log).not.toMatch(/^!/m);
      expect(r.pdf).toBeTruthy();
    }
  }, 60000);
  it('keeps a formula that is the whole symbol in the line in Word', async () => {
    const { default: JSZip } = await import('jszip'),
      d = doc(makeNomen([symbolRow([p(im('\\frac{a}{b}'))], [p(t('Ratio '), im('x'))])])),
      z = await JSZip.loadAsync((await toDocx(d, () => undefined)).blob as never),
      x = await z.file('word/document.xml')!.async('string');
    expect(x.match(/<\/m:oMath><w:r>(?:<w:rPr>.*?<\/w:rPr>)?<w:t[^>]*>\u200b<\/w:t><\/w:r><\/w:p>/g)?.length).toBe(1);
  });
  it('goes before the introduction, and fills a heading that waits for it', () => {
    let s = run(start(blankDoc()), goNomen);
    expect(s.doc.children.slice(5, 8).map((n) => n.type.name)).toEqual(['heading', 'nomenclature', 'heading']);
    expect(run(s, goNomen).doc.eq(s.doc)).toBe(true);
    const k = [...blankDoc().children];
    k.splice(5, 0, N.heading.create({ level: 1, style: 'star', id: 'x' }, t('NOMENCLATURE')), p());
    s = run(start(N.doc.create(null, k)), goNomen);
    expect(s.doc.child(6).type).toBe(N.nomenclature);
    expect(s.doc.child(7).type).toBe(N.heading);
    s = run(start(blankBook()), goNomen);
    expect(s.doc.children.filter((n) => n.type === N.nomenclature).length).toBe(1);
    const tec = JOURNALS.find((j) => j.id === 'tec')!;
    expect(checkPaper(journalPaper(tec), 1).some((c) => /no symbols/.test(c.text))).toBe(true);
  });
  it('stays a list of two columns whatever is done to it', () => {
    const s0 = start(doc(LIST()));
    let s = run(s0, rows(1));
    expect(show(listOf(s.doc)).length).toBe(11);
    s = run(s0, cols(1));
    expect(show(listOf(s.doc))).toEqual(show(LIST()));
    s = run(s0, fillCells(gridCells('A\tone\tV\nB\ttwo\t\nC\tthree\tA')));
    expect(show(listOf(s.doc)).slice(9, 12)).toEqual(['A | one, V', 'B | two', 'C | three, A']);
    s = run(s0, toggleGroup);
    expect(show(listOf(s.doc))[8]).toBe('');
    s = run(s, toggleGroup);
    expect(show(listOf(s.doc))[8]).toBe(' | ');
  });
  it('is made from a table and from typed lines', () => {
    const T = makeTable(3, 3),
      cell = (x: string, head = false) => N[head ? 'table_header' : 'table_cell'].create(null, x ? p(t(x)) : p()),
      tb = N.table_block.create(T.attrs, [
        N.caption.create(),
        N.table.create(
          null,
          [
            ['Parameter', 'Symbol', 'Unit'],
            ['Voltage', 'V', 'kV'],
            ['Slip', 's', ''],
          ].map((r, i) =>
            N.table_row.create(
              null,
              r.map((c) => cell(c, !i)),
            ),
          ),
        ),
      ]);
    const k = [...blankDoc().children];
    k.splice(6, 0, tb);
    let s = run(start(N.doc.create(null, k), 'Slip'), convert);
    expect(show(listOf(s.doc))).toEqual(['V | Voltage (kV)', 's | Slip']);
    k.splice(
      6,
      1,
      p(t('Vdc\u2003DC voltage')),
      p(im('P'), t(' active power')),
      p(t('Q = reactive power')),
      p(t('fs switching frequency')),
      p(t('end')),
    );
    s = start(N.doc.create(null, k), 'end');
    const a = [0, 1, 2, 3, 4, 5].reduce((x, i) => x + k[i].nodeSize, 0) + 1;
    s = s.apply(s.tr.setSelection(TextSelection.create(s.doc, a, s.selection.from)));
    expect(show(listOf(run(s, convert).doc))).toEqual([
      'Vdc | DC voltage',
      '<P> | active power',
      'Q | reactive power',
      'fs | switching frequency',
      'end | ',
    ]);
  });
  it('sets typed symbols as they are printed', () => {
    const f = (s: string) =>
      neat(p(t(s)))
        ?.map((n) => n.text + n.marks.map((m) => `:${m.type.name}`).join(''))
        .join(' ') ?? null;
    expect(f('V_dc')).toBe('V:em dc:sub');
    expect(f('\\theta_r')).toBe('θ r:sub');
    expect(f('R')).toBe('R:em');
    expect(f('i_d^*, i_q')).toBe('i:em d:sub *:sup ,  i:em q:sub'.replace(',  ', ',  '));
    expect(f('PWM')).toBeNull();
    expect(f('T_{s,max}')).toBe('T:em s,max:sub');
    expect(f('θ')).toBeNull();
  });
  it('records its changes, and gives them up again', async () => {
    const on = (d: PMNode) => N.doc.create({ ...d.attrs, layout: { ...layoutOf(d), track: true } }, d.children);
    const d = on(doc(LIST()));
    let s = start(d);
    const step = (c: Command) => {
      c(s, (tr) => {
        s = s.apply(tracked(tr, s));
      });
    };
    step(rows(1));
    step((x, go) => {
      go!(x.tr.insertText('new'));
      return true;
    });
    {
      let at = -1,
        size = 0;
      s.doc.descendants((n, o) => {
        if (at < 0 && n.type === N.table_row && n.textContent.startsWith('d, q')) {
          at = o;
          size = n.nodeSize;
        }
        return true;
      });
      step((x, go) => {
        go!(x.tr.delete(at, at + size));
        return true;
      });
    }
    const l = show(listOf(s.doc));
    expect(l.filter((x) => /^#ins/.test(x)).length).toBe(1);
    expect(l.filter((x) => /^#del/.test(x)).length).toBe(1);
    const back = parseLatex(toLatex(s.doc).tex);
    expect(show(listOf(back))).toEqual(l);
    expect((await typeset(toLatex(s.doc).tex, new Assets(), new Set())).log).not.toMatch(/^!/m);
    const x = (await toDocx(s.doc, () => undefined)).blob;
    expect(x.length).toBeGreaterThan(1000);
    let no = s,
      yes = s;
    decideAll(false)(s, (tr) => {
      no = s.apply(tr);
    });
    decideAll(true)(s, (tr) => {
      yes = s.apply(tr);
    });
    expect(show(listOf(no.doc))).toEqual(show(LIST()));
    expect(show(listOf(yes.doc)).length).toBe(10);
  }, 60000);
  it('is a block that an agent can read and change', () => {
    const d = doc(LIST()),
      b = blocksOf(d).find((x) => x.kind === 'nomenclature')!;
    const { nodes, labels } = parseBlocks(b.latex.replace('DC-link voltage', 'Supply voltage'), d);
    const r = replaceBlock(d, b.pos, nodes, labels, { track: true }).doc;
    expect(toLatex(r, { final: true }).tex).toContain('Supply voltage');
  });
});
