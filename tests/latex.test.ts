import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseLatex, inlineFromLatex } from '../src/latex/parse';
import { toLatex } from '../src/latex/export';
import { computeNumbering, citeText, rawFloats, refText } from '../src/model/numbering';
import { formatEntry, parseBibtex } from '../src/import/bibtex';
import { latexToOmml } from '../src/docx/omml';
import { toDocx } from '../src/docx/export';
import { blankDoc, schema } from '../src/model/schema';

const src = readFileSync('tests/stress.tex', 'utf8');
const doc = parseLatex(src);

describe('LaTeX', () => {
  it('reads a foreign paper into a valid document', () => {
    doc.check();
    const types: string[] = [];
    doc.forEach((n) => types.push(n.type.name));
    expect(types.filter((t) => t === 'equation')).toHaveLength(4);
    expect(types.filter((t) => t === 'figure')).toHaveLength(2);
    expect(types.filter((t) => t === 'table_block')).toHaveLength(2);
    expect(types.filter((t) => t === 'raw_block')).toHaveLength(1);
    expect(types.filter((t) => t === 'biography')).toHaveLength(2);
    expect(doc.child(1).textContent).toContain('Córdoba');
    expect(doc.attrs.journal).toBe('IEEE Transactions on Testing');
    expect(doc.attrs.preamble).toContain('\\vect');
  });
  it('save and reopen loses nothing', () => {
    const tex = toLatex(doc).tex;
    const again = parseLatex(tex);
    /* unnumbered blocks have no \label, so their internal ids differ */ const flat = (d: typeof doc) =>
      JSON.stringify(d.toJSON()).replace(/"(eq|sec):[0-9a-z]{4,}"/g, '"id"');
    expect(flat(again)).toEqual(flat(doc));
    expect(toLatex(again).tex).toBe(tex);
  });
  it('blank paper survives a round trip', () => {
    const b = blankDoc();
    expect(toLatex(parseLatex(toLatex(b).tex)).tex).toBe(toLatex(b).tex);
  });
  it('invisible signs in decimal columns do not come back as text', () => {
    const t = (c: string) =>
      `\\documentclass[journal]{IEEEtran}\n\\begin{document}\n\\title{T}\n\\maketitle\n\\section{A}\n${c}\n\\end{document}`;
    const d = parseLatex(
      t(
        '\\begin{table}[t]\n\\caption{C}\n\\begin{tabular}{lc}\nx & y \\\\\na & \\phantom{\\ensuremath{-}}2.1 \\\\\nb & $-$0.15 \\\\\nc & \\textbf{\\phantom{\\ensuremath{-}}5\\phantom{.05}} \\\\\n\\end{tabular}\n\\end{table}',
      ),
    );
    const raw: string[] = [];
    d.descendants((n) => {
      if (n.type.name === 'raw_inline') raw.push(n.attrs.latex);
    });
    expect(raw).toEqual([]);
    expect(d.textContent).toContain('2.1');
    const x = toLatex(d).tex;
    expect(toLatex(parseLatex(x)).tex).toBe(x);
  });
  it('labels in LaTeX code belong to the caption before them', () => {
    const f = rawFloats(
      '\\begin{figure}\\begin{minipage}{1in}\\caption{A}\\label{fa}\\end{minipage}\\begin{minipage}{1in}\\caption{B}\\label{fb}\\end{minipage}\\end{figure}',
    );
    expect(f.map((x) => [x.text, x.labels.join()])).toEqual([
      ['A', 'fa'],
      ['B', 'fb'],
    ]);
  });
  it('every numbered line of an align keeps its number and label', () => {
    const d = parseLatex(
      '\\documentclass{IEEEtran}\n\\begin{document}\n\\title{T}\n\\maketitle\n\\section{A}\n\\begin{align}\na &= b \\label{e1}\\\\\nc &= \\begin{bmatrix}1\\\\2\\end{bmatrix} \\nonumber\\\\\n&\\quad + d \\label{e2}\n\\end{align}\nSee \\eqref{e2}.\n\\end{document}',
    );
    const eq: string[] = [];
    d.descendants((n) => {
      if (n.type.name === 'equation') eq.push(n.attrs.id);
    });
    expect(eq).toEqual(['e1', 'e2']);
    expect(computeNumbering(d).targets.get('e2')!.num).toBe('2');
    const x = toLatex(d).tex;
    expect(toLatex(parseLatex(x)).tex).toBe(x);
  });
  it('page breaks and space of the author stay', () => {
    const x =
      '\\documentclass[journal]{IEEEtran}\n\\begin{document}\n\\title{T}\n\\maketitle\n\\section{A}\nOne.\n\n\\clearpage\n\nTwo.\n\n\\vspace{1mm}\n\nThree.\n\\end{document}';
    const y = toLatex(parseLatex(x)).tex;
    expect(y).toContain('\\clearpage');
    expect(y).toContain('\\vspace{1mm}');
    expect(toLatex(parseLatex(y)).tex).toBe(y);
  });
  it('escapes everything a user can type', () => {
    const nasty = 'a\\b {c} $5 & #1 50% x_y ^ ~ <tag> | “q” ‘s’ – — … µ Ω ≤ × ° é ł "x" \u00a0z [k] -- `';
    const p = schema.nodes.paragraph.create(null, schema.text(nasty));
    const d = blankDoc();
    const d2 = d.copy(d.content.replaceChild(6, p));
    const { tex, unsupported } = toLatex(d2);
    expect(unsupported).toEqual([]);
    const back = parseLatex(tex);
    expect(back.child(6).textContent.replace(/µ/g, 'μ')).toContain(
      'a\\b {c} $5 & #1 50% x_y ^ ~ <tag> | “q” ‘s’ – — …',
    );
    expect(toLatex(back).tex).toBe(tex);
  });
  it('reports characters LaTeX cannot set', () => {
    const d = blankDoc(),
      r = (x: string) =>
        toLatex(d.copy(d.content.replaceChild(6, schema.nodes.paragraph.create(null, schema.text(x)))));
    expect(r('한글 中').unsupported).toEqual(['한', '글']);
    expect(r('한').tex).not.toContain('CJKutf8');
  });
  it('prints Chinese, with full-width marks beside it only', () => {
    const d = blankDoc(),
      r = (x: string) =>
        toLatex(d.copy(d.content.replaceChild(6, schema.nodes.paragraph.create(null, schema.text(x)))));
    const z = r('变换器（yes），好。 A，B');
    expect(z.unsupported).toEqual([]);
    expect(z.tex).toContain('\\usepackage{CJKutf8}');
    expect(z.tex).toContain('变换器（yes');
    expect(z.tex).toContain('，好。');
    expect(z.tex).toContain('A\\typed[{,}]{，}B');
  });
});
describe('numbering', () => {
  const n = computeNumbering(doc);
  const t = (id: string) => refText(n.targets.get(id), false);
  it('matches IEEEtran', () => {
    expect(t('fig:sub')).toBe('Fig. 1');
    expect(t('tab:m')).toBe('Table I');
    expect(t('eq:max')).toBe('(1)');
    expect(t('eq:al')).toBe('(2)');
    expect(t('sec:sub')).toBe('Section I-A');
  });
  it('compresses citations', () => {
    const m = new Map(
      ['a', 'b', 'c', 'd', 'e'].map((k, i) => [k, { kind: 'cite' as const, num: String(i + 1), pos: 0, text: '' }]),
    );
    expect(citeText(['e', 'a', 'b', 'c'], m)).toBe('[1]–[3], [5]');
    expect(citeText(['a', 'b'], m)).toBe('[1], [2]');
    expect(citeText(['zz'], m)).toBe('[?]');
  });
});
describe('BibTeX', () => {
  it('formats IEEE style', () => {
    const e =
      parseBibtex(`@string{tpe = "IEEE Trans. Power Electron."} @article{x1, author={Smith, John A. and van der Berg, Kees and M{\\"u}ller, J.-P.}, title={A {GaN} Converter}, journal=tpe, volume=3, number={4}, pages={10--20}, month=mar, year={2020}, doi={10.1/x}}
      @inproceedings{x2, author={Doe, Jane}, title="Hello", booktitle={Proc. ECCE}, year=2019, pages={5}}`);
    expect(formatEntry(e[0]).textContent).toBe(
      'J. A. Smith, K. van der Berg, and J.-P. Müller, “A GaN Converter,” IEEE Trans. Power Electron., vol. 3, no. 4, pp. 10–20, Mar. 2020, doi: 10.1/x.',
    );
    expect(formatEntry(e[1]).textContent).toBe('J. Doe, “Hello,” in Proc. ECCE, 2019, p. 5.');
  });
});
describe('Word', () => {
  it('turns every sample equation into native Word math', () => {
    const eqs: string[] = [];
    doc.descendants((n) => {
      if (n.type.name === 'equation' || n.type.name === 'inline_math') eqs.push(n.attrs.latex);
    });
    const macros = { '\\vect': '\\mathbf{#1}', '\\diag': '\\operatorname{diag}' };
    for (const e of eqs) {
      const x = latexToOmml(e, true, macros);
      expect(
        new DOMParser().parseFromString(`<r xmlns:m="m" xmlns:w="w">${x}</r>`, 'text/xml').querySelector('parsererror'),
      ).toBeNull();
    }
    expect(latexToOmml('\\sum_{i=1}^n x_i', true)).toContain('<m:nary>');
    expect(latexToOmml('\\left(\\frac{a}{b}\\right)', true)).toContain('<m:d>');
    expect(latexToOmml('\\hat{x}', false)).toContain('<m:acc>');
  });
  it('writes the same bytes for the same paper', async () => {
    const a = await toDocx(doc, () => undefined),
      b = await toDocx(doc, () => undefined);
    expect(Buffer.from(a.blob).equals(Buffer.from(b.blob))).toBe(true);
    expect(a.warnings.some((w) => w.includes('algorithm'))).toBe(true);
  });
});
void inlineFromLatex;
