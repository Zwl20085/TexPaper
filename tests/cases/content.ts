// @ts-nocheck
/**
 * Papers in which something once went wrong when they were typeset, saved and opened again, or written for Word.
 * `bugs` gives the numbers of the problems in tests/regressions.json. Made-up text only.
 */
import * as bibtex from '../../src/import/bibtex';
import * as papers from '../../src/model/schema';
// Names of their own, so that a paper written as text finds them.
const { formatEntry, parseBibtex } = bibtex,
  { blankDoc, schema: S } = papers;
const N = S.nodes,
  M = S.marks,
  C = [],
  c = (name, doc, o = {}) => C.push({ name, doc, ...o }),
  both = (...x) => ({ pdf: x });
const T = (s, ...m) =>
  S.text(
    s,
    m.map((x) => (typeof x === 'string' ? M[x].create() : x)),
  );
const conv = (x) => (typeof x === 'string' ? (x ? [T(x)] : []) : Array.isArray(x) ? x.flatMap(conv) : [x]);
const p = (...x) => N.paragraph.create(null, x.flatMap(conv));
let k = 0;
const h = (l, t, a = {}) => N.heading.create({ level: l, id: a.id ?? 'sec:x' + k++, style: a.style ?? 'num' }, conv(t));
const cell = (x, a = {}) => (a.h ? N.table_header : N.table_cell).create({ align: 'center', ...a.a }, a.ps ?? p(x));
const row = (...c) => N.table_row.create(null, c);
const tab = (cap, rows, a = {}) =>
  N.table_block.create({ id: 'tab:x' + k++, ...a }, [N.caption.create(null, conv(cap)), N.table.create(null, rows)]);
const fig = (cap, images = [], a = {}) =>
  N.figure.create({ id: 'fig:x' + k++, images, ...a }, N.caption.create(null, conv(cap)));
const eq = (latex, a = {}) => N.equation.create({ latex, id: 'eq:x' + k++, numbered: true, ...a });
const m = (latex) => N.inline_math.create({ latex });
const br = () => N.hard_break.create();
const cite = (...ids) => N.citation.create({ ids });
const ref = (target, bare = false) => N.crossref.create({ target, bare });
const fn = (text) => N.footnote.create({ text });
const bib = (...i) =>
  N.bibliography.create(
    null,
    i.map(([id, t]) => N.bibitem.create({ id }, conv(t))),
  );
const li = (...c) => N.list_item.create(null, c),
  ul = (...c) => N.bullet_list.create(null, c),
  ol = (...c) => N.ordered_list.create(null, c);
const D = (body, o = {}) =>
  N.doc.create(o.attrs ?? {}, [
    N.title.create(null, conv(o.title ?? 'Test Title')),
    N.authors.create(null, conv(o.authors ?? 'A. Author')),
    N.thanks.create(null, o.thanks ?? p()),
    N.abstract.create(null, conv(o.abstract ?? 'Abs text.')),
    N.keywords.create(null, conv(o.keywords ?? 'Kw')),
    ...(o.raw ? [] : [h(1, 'Introduction'), p('Start here.')]),
    ...body,
    o.bib ?? N.bibliography.create(),
    ...(o.bios ?? []),
  ]);

{
  // part 1
  // headings and numbering
  c(
    'head-levels',
    () =>
      D([
        h(2, 'Sub one'),
        h(3, 'Subsub'),
        h(4, 'Para'),
        p('x'),
        h(2, 'Sub two'),
        h(3, 'Again'),
        h(1, 'Second'),
        h(2, 'Fresh'),
        p('y'),
      ]),
    both(/A\. ?Sub one/, /1\) ?Subsub/, /a\) ?Para/, /B\. ?Sub two/, /II\. ?SECOND/i, /A\. ?Fresh/),
  );
  c(
    'head-appendix',
    () =>
      D([
        h(2, 'In a'),
        h(2, 'In b'),
        p('x'),
        h(1, 'Proof of it', { style: 'appendix', id: 'sec:apA' }),
        h(2, 'First step'),
        p('Text ', ref('sec:apA'), ' end.'),
        h(1, 'More proof', { style: 'appendix' }),
        h(2, 'Other step'),
        p('z'),
      ]),
    both(
      /APPENDIX A ?PROOF OF IT/i,
      /A\. ?First step/,
      /APPENDIX B ?MORE PROOF/i,
      /A\. ?Other step/,
      /Text Appendix A end/,
    ),
  );
  c(
    'head-star',
    () =>
      D([
        h(2, 'One'),
        p('x'),
        h(1, 'Acknowledgment', { style: 'star' }),
        p('Thanks.'),
        h(1, 'Next'),
        h(2, 'Two'),
        p('q'),
      ]),
    both(/II\. ?NEXT/i, /A\. ?Two/),
  );
  c(
    'head-sub-first',
    () => D([h(2, 'Lonely'), p('hello', ' there'), h(1, 'Intro', { id: 'sec:i' })], { raw: true }),
    both(/A\. ?Lonely/),
  );
  c('head-27subs', () => D(Array.from({ length: 27 }, (_, i) => h(2, 'Sub ' + i)).concat(p('x'))));
  c('head-rich', () =>
    D(
      [
        h(1, ['Effect of ', m('\\alpha'), ' on ', T('GaN', 'em'), ' & 5% loss']),
        p('x'),
        h(2, ['With cite ', cite('a')]),
        p('x'),
        h(2, ['foot', fn('a note')]),
        p('t'),
      ],
      { bib: bib(['a', 'Ref A.']) },
    ),
  );
  c('head-break', () => D([h(1, ['Line one', br(), 'line two']), p('x')]));
  // drop cap
  const dc = (n, t, o) => C.push({ name: 'drop-' + n, doc: `()=>D([h(1,'Introduction'),${t}],{raw:true})`, ...o });
  dc(
    'power',
    `p('Power electronics is here and the paragraph goes on for several more lines of text to see that the wrapping is right around the big letter in both.')`,
    both(/OWER electronics/),
  );
  dc('A', `p('A new method is shown here to be good.')`, both(/new method/i));
  dc('GaN', `p('GaN devices switch fast.')`, { pdf: [/aN devices/], docx: [/aN devices/] });
  dc('hyphen', `p('Grid-connected inverters are common.')`, both(/RID-connected|rid-connected|RID-CONNECTED/));
  dc('digit', `p('48-V systems are common.')`, both(/48-V/));
  dc('quote', `p('“Smart” grids are common.')`, both(/Smart/i));
  dc('accent', `p('Élan vital is used.')`, both(/LAN vital|lan vital/));
  dc('umlaut', `p('Zürich is used.')`, both(/ÜRICH is|ürich is/));
  dc('bold', `p(T('Bold','strong'),' start of text.')`, both(/B ?OLD|Bold/));
  dc('oneword', `p('Hello')`, both(/ELLO/));
  dc('cite', `p('Power',m('x'),' is.')`);
  dc('apos', `p('Moore’s law is used.')`, both(/OORE.S law|oore.s law|OORE.s law/));
  dc('empty-then', `p(),p('Later text begins.')`, both(/ATER text/));
  dc('list-first', `ul(li(p('item one'))),p('After list text.')`);
  dc('sub-first', `h(2,'Background'),p('Nested start text.')`, both(/ESTED start/));
  dc('colon', `p('Background: this is.')`, both(/ACKGROUND/));
  dc('greek', `p('α is used here.')`);
  // text traps
  c('br-bracket', () => D([p('Line', br(), '[3] bracket'), p('Line', br(), '* star')]));
  c('br-start', () => D([p(br(), 'After break'), p('x', br(), br(), 'y'), p('end', br())]));
  c('br-caption', () => D([fig(['Cap one', br(), 'two']), tab(['Tab one', br(), 'two'], [row(cell('a'))])]));
  c(
    'br-cell',
    () =>
      D([
        tab('T', [
          row(cell('H1', { h: 1 }), cell('H2', { h: 1 })),
          row(cell('', { ps: [p('up', br(), 'down')] }), cell('b')),
        ]),
      ]),
    both(/up/, /down/),
  );
  c('br-title', () =>
    D([p('x')], {
      title: ['Long title', br(), 'second line'],
      authors: ['A. One', br(), 'B. Two'],
      abstract: ['one', br(), 'two'],
    }),
  );
  c(
    'row-bracket',
    () =>
      D([
        tab('T', [
          row(cell('H1', { h: 1 }), cell('H2', { h: 1 })),
          row(cell('[5]'), cell('b')),
          row(cell('* x'), cell('[k]')),
        ]),
      ]),
    both(/\[5\]/, /\* x/),
  );
  c(
    'row-bracket-grid',
    () => D([tab('T', [row(cell('[5]'), cell('b')), row(cell('[6] p.u.'), cell('b'))], { grid: true })]),
    both(/\[6\]/),
  );
  c('item-bracket', () => D([ul(li(p('[abc] text here')), li(p('normal')))]), both(/• \[abc\]/));
  c('sub-bracket', () => D([p('x [y] z')]));
  c('ligatures', () => D([p("a,,b ?`c !`d << >> -- --- `` '' \" fi")]), both(/a,,b/, /\?.c/));
  c('hyphens', () => D([p('a--b ---c')]), both(/a--b/));
  c('spaces', () => D([p('a  double   space'), p(' lead and trail ')]));
  c(
    'marks',
    () =>
      D([
        p(
          T('all', 'strong', 'em', 'underline'),
          ' ',
          T('sup', 'sup'),
          T('sub', 'sub'),
          ' ',
          T('code_x--y {z}', 'code'),
          T('rev', 'revised'),
          ' x',
          T(' spaced ', 'strong'),
          'y',
        ),
      ]),
    both(/x spaced y/),
  );
  c('ul-long', () =>
    D([
      p(
        T(
          'This underlined sentence is much longer than one single column and so has to break over lines properly in the PDF, as Word does. '.repeat(
            2,
          ),
          'underline',
        ),
      ),
    ]),
  );
  c('url', () =>
    D([p('See https://www.example.com/a_very/long/path/that/does/not/break/anywhere/in/the/column?x=1&y=2 for it.')]),
  );
  c('longword', () =>
    D([p('Email first.lastname_verylongname@engineering.department.university-of-somewhere.edu now')]),
  );
  c('math-dollar', () => D([p('cost ', m('\\$5'), ' and $5')]));
  c('math-blank', () => D([eq('a=b\n\nc=d'), eq('a &= b \\\\ c &= d \\\\'), eq('x % comment'), eq(''), p('q')]));
  c('nbsp', () => D([p('10\u00a0kV 5\u2009ms a\u202fb z\u200bz')]));
  // lists
  c('list-deep', () => {
    const mk = (d) => (d ? ul(li(p('l' + d), mk(d - 1))) : ul(li(p('leaf'))));
    return D([mk(4)]);
  });
  c('list-deep-ol', () => {
    const mk = (d) => (d ? ol(li(p('l' + d), mk(d - 1))) : ol(li(p('leaf'))));
    return D([mk(4)]);
  });
  c(
    'list-mix',
    () => D([ol(li(p('a'), p('second para'), eq('x=1')), li(p('b'), ul(li(p('c'))))), ol(li(p('restart')))]),
    { docx: [/1\) a/, /1\) restart/], pdf: [/1\) a/, /1\) restart/] },
  );
  c('list-empty', () => D([ul(li(p()), li(p('x')))]));
  c(
    'footnotes',
    () =>
      D([
        p('a', fn('first & 5%'), ' b', fn('second α')),
        fig(['cap', fn('in caption')]),
        tab('t', [row(cell(''), cell('', { ps: [p('v', fn('in table'))] }))]),
      ]),
    both(/first & 5%/, /in caption/, /in table/),
  );
  // refs
  c(
    'ref-all',
    () =>
      D([
        eq('a=1', { id: 'eq:a' }),
        fig('F', [], { id: 'fig:a' }),
        tab('T', [row(cell('1'))], { id: 'tab:a' }),
        h(1, 'Sec', { id: 'sec:a' }),
        h(2, 'Sub', { id: 'sec:b' }),
        p(
          'R ',
          ref('eq:a'),
          ' ',
          ref('fig:a'),
          ' ',
          ref('tab:a'),
          ' ',
          ref('sec:a'),
          ' ',
          ref('sec:b'),
          ' B ',
          ref('eq:a', true),
          ' ',
          ref('fig:a', true),
          ' ',
          ref('tab:a', true),
          ' ',
          ref('sec:b', true),
        ),
      ]),
    both(/R \(1\) Fig\. 1 Table I Section II Section II-A B 1 1 I II-A/),
  );
  c(
    'ref-caption',
    () =>
      D(
        [
          eq('a=1', { id: 'eq:a' }),
          fig(['See ', ref('eq:a'), ' and ', ref('tab:a'), ' ', cite('a')], [], { id: 'fig:a' }),
          tab(['Data of ', ref('fig:a')], [row(cell('', { ps: [p(ref('eq:a'), cite('a'))] }))], { id: 'tab:a' }),
        ],
        { bib: bib(['a', 'R.']) },
      ),
    both(/See \(1\) and Table I \[1\]/, /DATA OF FIG\. 1/i),
  );
  c('ref-dead', () => D([p('gone ', ref('nope'), ' ', cite('zip'))]), { fail: 'ok' });
  c('ref-unnum', () => D([eq('a=1', { id: 'eq:u', numbered: false }), p('u ', ref('eq:u'))]), {
    docx: [/u \?\?/],
    pdf: [/u \?\?/],
  });
  c('ref-star', () => D([h(1, 'Ack', { id: 'sec:s', style: 'star' }), p('u ', ref('sec:s'))]));
  c(
    'cites',
    () =>
      D(
        [
          p(
            'A ',
            cite('a', 'b', 'c'),
            ' B ',
            cite('e', 'a'),
            ' C ',
            cite('d'),
            ' D ',
            cite('a', 'b'),
            ' E ',
            cite('a', 'a'),
          ),
        ],
        { bib: bib(...'abced'.split('').map((x) => [x, 'Ref ' + x])) },
      ),
    both(/A \[1\]–\[3\] B \[1\], \[4\] C \[5\] D \[1\], \[2\] E \[1\]/),
  );
  c(
    'bib-120',
    () =>
      D([p('A ', cite('r119'))], {
        bib: bib(...Array.from({ length: 120 }, (_, i) => ['r' + i, 'Reference number ' + i])),
      }),
    both(/\[120\] ?Reference/),
  );
  c('bib-odd', () =>
    D([p('A ', cite('a b', 'c_d'))], {
      bib: bib(['a b', '[x] starts bracket'], ['c_d', 'url http://x.org/a_b%20c#d'], ['e%f', 'p']),
    }),
  );
  // floats
  c('floats-30', () => D(Array.from({ length: 30 }, (_, i) => fig('Figure ' + i))));
  c('tables-20', () => D(Array.from({ length: 20 }, (_, i) => tab('Tab ' + i, [row(cell('a' + i))]))));
  c(
    'header-special',
    () =>
      D([p('x')], {
        attrs: {
          journal: 'IEEE Trans. R&D 5% #1',
          issue: 'Vol. 1_2, α',
          running: 'Ümit et al.: $x$ & more',
          preamble: '',
        },
      }),
    both(/R&D 5% #1/i),
  );
  c('header-empty', () => D([p('x')], { attrs: { journal: '', issue: '', running: '', preamble: '' } }));
  c(
    'thanks',
    () => D([p('x')], { thanks: [p('Manuscript received α 5%.'), p('A. is with X (e-mail: a_b@c.d).')] }),
    both(/Manuscript received/, /a_b@c/),
  );
  c('empty-doc', () => blankDoc());
  c('bios', () =>
    D([p('x')], {
      bios: [
        N.biography.create({ photo: '' }, [
          N.bio_name.create(null, T('Al & Bo')),
          N.bio_text.create(null, T('was born.')),
        ]),
        N.biography.create({ photo: '' }, [N.bio_name.create(), N.bio_text.create()]),
      ],
    }),
  );
}
{
  // part 2
  const H = `const hd=(...x)=>row(...x.map(t=>cell(t,{h:1}))),r=(...x)=>row(...x.map(t=>cell(t)));`;
  const t = (name, body, o) => C.push({ name: 'tab-' + name, doc: `()=>{${H}return D([${body}])}`, ...o });
  t(
    '10col',
    `tab('Ten',[hd(...'ABCDEFGHIJ'.split('').map(x=>x+' (V)')),r(...'0123456789'.split('').map(x=>'12.3'+x))])`,
  );
  t(
    '10col-wide',
    `tab('Ten',[hd(...'ABCDEFGHIJ'.split('').map(x=>x+' (V)')),r(...'0123456789'.split('').map(x=>'12.3'+x))],{wide:true})`,
  );
  t('14col', `tab('Fourteen',[r(...Array.from({length:14},(_,i)=>'1'+i+'.55'))])`);
  t(
    'longtext',
    `tab('Long caption that is long enough to need two whole lines in the column of the paper',[hd('Method','Description'),r('Proposed','This is a long description of the method that must wrap inside the cell over several lines'),r('Other','short')])`,
  );
  t(
    'merge',
    `tab('M',[row(cell('Topology',{h:1,a:{rowspan:2}}),cell('Loss (W)',{h:1,a:{colspan:2}})),row(cell('Cond.',{h:1}),cell('Sw.',{h:1})),row(cell('Buck',{a:{rowspan:2}}),cell('1'),cell('2')),r('3','4')])`,
    both(/Topology/, /Cond\./),
  );
  t(
    'merge-grid',
    `tab('M',[row(cell('Topology',{a:{rowspan:2}}),cell('Loss (W)',{a:{colspan:2}})),r('Cond.','Sw.'),row(cell('Buck',{a:{rowspan:2,colspan:2}}),cell('1')),r('4')],{grid:true})`,
  );
  t(
    'merge-wrap',
    `tab('M',[row(cell('A very long header that spans everything and needs to wrap somewhere because it is long',{h:1,a:{colspan:3}})),row(cell('long merged row text wraps in here really over many lines',{a:{rowspan:3}}),cell('some more text in this cell that is long'),cell('x')),r('a','b'),r('c','d')])`,
  );
  t('all-span', `tab('M',[row(cell('only',{a:{rowspan:2}}),cell('also',{a:{rowspan:2}})),row()])`);
  t(
    'row-header-col',
    `tab('M',[row(cell('Vin',{h:1}),cell('48 V')),row(cell('Vout',{h:1}),cell('12 V'))])`,
    both(/Vin 48/),
  );
  t(
    'align',
    `tab('A',[row(cell('n',{h:1,a:{align:'left'}}),cell('v',{h:1,a:{align:'right'}})),row(cell('left',{a:{align:'left'}}),cell('1',{a:{align:'right'}})),row(cell('mid'),cell('10',{a:{align:'right'}}))])`,
  );
  t('justify', `tab('A',[row(cell('n',{a:{align:'justify'}}),cell('v',{a:{align:'start'}}))])`);
  t('empty', `tab('',[r('','')])`);
  t('multi-par', `tab('P',[row(cell('',{ps:[p('one'),p('two')]}),cell('x')),r('a','b')])`, both(/one/, /two/));
  t('math', `tab('M ',[hd('$','%'),row(cell('',{ps:p(m('\\\\frac{a}{b}'))}),cell('α & β'))])`);
  t('70rows', `tab('Long',Array.from({length:70},(_,i)=>r('row '+i,'v')))`, both(/row 69/));
  t(
    'bold-cell',
    `tab('B',[row(cell('',{h:1,ps:p(T('Bold head','strong'),' x')}),cell('y',{h:1})),row(cell('',{ps:p(T('Best','strong'))}),cell('n'))])`,
  );
  t('hline-text', `tab('B',[r('a')],{grid:true}),tab('C',[r('b')],{grid:true})`);
  const eqs = {
    aligned: 'a&=b+c\\\\ &=d',
    cases: 'f(x)=\\begin{cases}1,&x>0\\\\0,&\\text{otherwise}\\end{cases}',
    matrix: '\\begin{bmatrix}a&b\\\\c&d\\end{bmatrix}^{-1}',
    pmat: '\\begin{pmatrix}i_d\\\\i_q\\end{pmatrix}',
    vec: '\\vec{v}\\cdot\\mathbf{B}',
    bm: '\\bm{x}\\boldsymbol{\\theta}',
    text: 'P_{\\text{loss}}=3\\,\\text{W}',
    mathrm: 'v_{\\mathrm{dc}}(t)',
    left: '\\left.\\frac{dv}{dt}\\right|_{t=0}',
    under: '\\underbrace{a+b}_{\\text{sum}}',
    over: '\\overline{X}\\overrightarrow{AB}\\widehat{abc}',
    int: '\\int_0^T v(t)i(t)\\,\\mathrm{d}t',
    oint: '\\oint\\mathbf{E}\\cdot d\\mathbf{l}',
    iint: '\\iint_S f\\,dS',
    prod: '\\prod_{k=1}^{N}\\sum_{\\substack{i=1\\\\i\\ne k}}^{M}a_i',
    lim: '\\lim_{x\\to 0}\\frac{\\sin x}{x}=1',
    root: '\\sqrt[3]{x}',
    prime: "f'(x)+f''(x)",
    dots: 'a_1,\\ldots,a_n\\cdots\\vdots\\ddots',
    ang: '\\langle x\\rangle\\lVert x\\rVert\\lfloor x\\rfloor',
    degree: '90^\\circ',
    cal: '\\mathcal{L}\\mathbb{R}\\mathfrak{g}',
    arrow: 'A\\xrightarrow{k}B',
    stack: 'A\\overset{!}{=}B\\underset{x}{\\min}',
    binom: '\\binom{n}{k}',
    dfrac: '\\dfrac{1}{\\tfrac{a}{b}}',
    ops: '\\arg\\max_{x}\\operatorname{Re}\\{Z\\}',
    dot: '\\dot{x}\\ddot{x}\\tilde{x}\\bar{x}\\hat{x}',
    color: '\\color{red}x',
    not: '\\not= \\neq \\ngtr',
    uni: 'α+β≤Ω×2',
    angle: '10\\angle 30^{\\circ}',
    tag: 'x=1\\tag{5}',
    long: 'a_1+a_2+a_3+a_4+a_5+a_6+a_7+a_8+a_9+a_{10}+a_{11}+a_{12}+a_{13}+a_{14}+a_{15}',
    big: '\\big(\\Big[\\bigg\\{x\\bigg\\}\\Big]\\big)',
    multi: 'a=b\\\\c=d',
    array: '\\left[\\begin{array}{c|c}a&b\\\\\\hline c&d\\end{array}\\right]',
    triangleq: 'a\\triangleq b\\approx c\\propto d',
    space: 'a\\quad b\\qquad c\\;d',
    mathit: '\\mathit{THD}\\textbf{x}\\mathsf{T}',
    cn: '中',
    brace: '\\{a\\}\\%\\_\\&\\#',
    cancel: '\\cancel{x}',
    boxed: '\\boxed{E}',
    pmod: 'a\\pmod{n}',
    mid: '\\left\\{x\\middle|y\\right\\}',
    degC: '25~^{\\circ}\\mathrm{C}',
    label: 'x \\label{foo}',
    num: '\\nonumber x',
  };
  for (const [k, v] of Object.entries(eqs))
    C.push({ name: 'eq-' + k, doc: `()=>D([eq(${JSON.stringify(v)}),p('in ',m(${JSON.stringify(v)}),' end')])` });
  c(
    'greek-text',
    () =>
      D(
        [
          p(
            'θ, α, β; ',
            T('θαΩ', 'strong'),
            ' ',
            T('θ', 'em'),
            ' x',
            T('θ', 'sub'),
            ' v',
            T('α', 'sup'),
            ' ς ο Α Β Ε Τ Μ ∆t',
          ),
        ],
        { title: 'Effect of θ and Ω', abstract: 'In α', keywords: 'β', authors: 'Σ. X' },
      ),
    { pdf: [/θ|ϑ/, /Ω/] },
  );
  c('cn-punct', () => D([p('A，B。C（D）：E；F、G “H” ～')]));
  c('cjk', () => D([p('电力 test')]), { docx: [/电力/] });
  const bt = (n, s, re) =>
    C.push({
      name: 'bib-' + n,
      doc: `()=>{const e=parseBibtex(${JSON.stringify(s)});return D([p('A ',cite(e[0].key))],{bib:N.bibliography.create(null,e.map(formatEntry))})}`,
      ...both(...(re ?? [])),
    });
  bt('corp', '@techreport{x, author={{IEEE Standards Association}}, title={Std 1547}, institution={IEEE}, year=2018}', [
    /IEEE Standards Association/,
  ]);
  bt(
    'month',
    '@article{x, author={A B and C D}, title={T}, journal={J}, month=jan # "~10", year=2020, url={https://a.b/c_d%20e#f}}',
    [/2020/],
  );
  bt(
    'many',
    '@article{x, author={A Aa and B Bb and C Cc and D Dd and E Ee and F Ff and G Gg}, title={{HVDC} {\\alpha}-phase $\\beta$ 5\\% & more}, journal={J}, year=2020}',
    [/A\. Aa et al\./],
  );
  bt('unbal', '@article{x, title={bad {brace}, year=2020');
  bt('dup', '@article{x, title={One}, journal={J}}\n@article{x, title={Two}, journal={J}}');
  bt('jr', '@article{x, author={King, Jr., Martin L.}, title={Q?}, journal={J}, year=1}', [/M\. L\. King Jr\./]);
  bt('cn', '@article{x, author={张, 三 and Li, Si}, title={T}, journal={J}, year=2020}', [/S\. Li/]);
  bt('key', '@article{张2020, title={T}, journal={J}}\n@article{李2020, title={U}, journal={J}}');
  bt(
    'trail',
    '% comment\n@article{x,\n author = "A. B. Foo and {\\\'E}. Bar",\n title = "On {"}quotes{"}",\n journal = "J",\n pages = "1-3", year = "2020",\n}',
    [/pp\. 1–3/],
  );
}
{
  // part 3
  c('cell-enter', () =>
    D([tab('T', [row(cell('', { h: 1, ps: [p('a'), p()] }), cell('x', { h: 1 })), row(cell('b'), cell('c'))])]),
  );
  c('cell-enter-body', () =>
    D([tab('T', [row(cell('', { ps: [p('a'), p()] }), cell('x')), row(cell('', { ps: [p(), p('b')] }), cell('c'))])]),
  );
  c('cell-enter-mid', () => D([tab('T', [row(cell('', { ps: [p('a'), p(), p('b')] }), cell('x'))])]));
}
{
  // part 4
  const LONG = `const lorem='The converter is tested under steady load and the result agrees with the model within the accuracy of the probes. ';const long=n=>Array.from({length:n},()=>p(lorem.repeat(6)));const att=l=>({journal:'IEEE TRANSACTIONS ON TESTS',issue:'VOL. 1, NO. 2, MAY 2026',running:'AUTHOR et al.: SHORT TITLE OF IT',preamble:'',layout:l});`;
  const L = (n, l, o) =>
    C.push({
      name: 'layout-' + n,
      doc: `()=>{${LONG}return D([...long(26),h(1,'End'),p('Last words.')],{attrs:att(${l})})}`,
      ...o,
    });
  L('plain', '{}', both(/AUTHOR et al\.: SHORT TITLE/i, /IEEE TRANSACTIONS ON TESTS, VOL\. 1/));
  L(
    'full',
    `{paper:'a4',first:'First page only θ',footer:'Draft & private',firstFooter:'0885-8993 © 2026 IEEE',pageNum:'footer'}`,
    both(/First page only/, /Draft & private/, /0885-8993/),
  );
  L('nonum', `{pageNum:'none',footer:'F_1 50%'}`);
  L('line2', `{line:2}`);
  L('tie', `{look:'tie'}`);
  L('tii', `{look:'tii',paper:'a4'}`);
  L('nodrop', `{dropCap:false}`);
  const K = `const rows=()=>[row(cell('Name',{h:1}),cell('Value',{h:1}),cell('Unit',{h:1})),row(cell('Voltage',{a:{align:'left'}}),cell('48.25',{a:{align:'decimal'}}),cell('V')),row(cell('Current',{a:{align:'left'}}),cell('−7.5',{a:{align:'decimal'}}),cell('A')),row(cell('Loss',{a:{align:'left'}}),cell('1,120',{a:{align:'decimal'}}),cell('W')),row(cell('n/a',{a:{align:'left'}}),cell('N/A',{a:{align:'decimal'}}),cell('±0.1%'))];`;
  for (const look of ['three', 'grid', 'rows', 'double', 'shaded', 'plain'])
    C.push({
      name: 'look-' + look,
      doc: `()=>{${K}return D(['content','column'].flatMap(fit=>[7,10].map(size=>tab('Look ${look} '+fit+size,rows(),{look:'${look}',fit,size}))))}`,
      ...both(/48\.25/, /1,120/, /N\/A/),
    });
  for (const look of ['grid', 'rows', 'double', 'shaded'])
    C.push({
      name: 'lookmerge-' + look,
      doc: `()=>D([tab('M',[row(cell('Topology',{h:1,a:{rowspan:2}}),cell('Loss (W)',{h:1,a:{colspan:2}})),row(cell('Cond.',{h:1}),cell('Sw.',{h:1})),row(cell('Buck',{a:{rowspan:2}}),cell('1.5',{a:{align:'decimal'}}),cell('2')),row(cell('3.25',{a:{align:'decimal'}}),cell('4')),row(cell('all',{a:{colspan:3}}))],{look:'${look}',fit:'column',wide:${look === 'rows'}})])`,
    });
  c(
    'dec-odd',
    () =>
      D([
        tab('T', [
          row(cell('', { a: { align: 'decimal' } }), cell('1.2.3', { a: { align: 'decimal' } })),
          row(cell('$5.00', { a: { align: 'decimal' } }), cell('a. b', { a: { align: 'decimal' } })),
          row(
            cell('', { a: { align: 'decimal' }, ps: p(m('1.5'), ' x') }),
            cell('', { a: { align: 'decimal' }, ps: p(T('9.99', 'strong')) }),
          ),
          row(cell('10.5 ± 0.2', { a: { align: 'decimal' } }), cell('1.2e-3', { a: { align: 'decimal' } })),
        ]),
      ]),
    both(/\$5\.00/, /1\.2e-3/),
  );
  c('para-fmt', () =>
    D(
      [
        ['center', '1.5', 12, 6, null],
        ['left', '14pt', null, null, 0],
        ['right', null, null, 20, null],
        ['justify', '2', 0, 0, 20],
      ]
        .map(([align, line, before, after, indent], i) =>
          N.paragraph.create(
            { align, line, before, after, indent },
            T('Fmt ' + i + ' some words that are long enough to need two lines in the column of the paper.'),
          ),
        )
        .concat([p('normal after')]),
    ),
  );
  c('para-fmt-list', () =>
    D([
      ul(N.list_item.create(null, N.paragraph.create({ line: '2', before: 6 }, T('spaced item [x] text')))),
      N.paragraph.create({ line: '1.5' }, T('where')),
      eq('a=b'),
      N.paragraph.create({ align: 'center' }),
    ]),
  );
  c('para-dropfmt', () =>
    D(
      [
        h(1, 'Introduction'),
        N.paragraph.create(
          { line: '1.5' },
          T('Power systems are here and this text is long enough to wrap around in the column twice.'),
        ),
      ],
      { raw: true },
    ),
  );
  c('sizes', () =>
    D([
      p(
        T('eight', M.size.create({ pt: 8 })),
        ' ',
        T('twenty', M.size.create({ pt: 20 })),
        ' ',
        T('mix', 'strong', M.size.create({ pt: 14 })),
        T('β', M.size.create({ pt: 14 })),
      ),
      h(2, [T('Head big', M.size.create({ pt: 14 }))]),
      tab('c', [row(cell('', { ps: p(T('six', M.size.create({ pt: 6 }))) }))]),
    ]),
  );
  const tc = `const I=(d='2026-12-28T10:00:00Z')=>M.ins.create({author:'Prof. {Li} & 张',date:d}),X=()=>M.del.create({author:'Prof. Li',date:'2026-12-28T10:00:00Z'}),ch=k=>({kind:k,author:'Prof. Li',date:'2026-12-28T10:00:00Z'});`;
  C.push({
    name: 'tc-basic',
    doc: `()=>{${tc}return D([p('Keep ',T('added θ [x]',I()),T(' removed long text that goes over the line so it must wrap properly in the column ',X()),m('x^2').mark([X()]),cite('a').mark([I()]),T('both',I(),X()),T('hl_%',M.strong.create(),I()),fn('note').mark([I()])),N.paragraph.create({tc:ch('del')},T('whole gone',X())),ul(li(p(T('item',I())))),tab([T('cap',I())],[row(cell('',{ps:p(T('cellins',I()),T('celldel',X()))}))])],{bib:bib(['a','R'])})}`,
    ...both(/added/, /cellins/),
  });
  C.push({
    name: 'tc-title',
    doc: `()=>{${tc}return D([p('x')],{title:['T ',T('new',I()),T('old',X())],abstract:['A ',T('newabs',I())],keywords:[T('kw',I())]})}`,
    ...both(/newabs/),
  });
  c(
    'subref',
    () =>
      D([
        fig(
          'F',
          [
            { asset: 'q.png', width: 0.48, sub: 'one' },
            { asset: 'q.png', width: 0.48, sub: 'two [x]' },
          ],
          { id: 'fig:a' },
        ),
        p(
          'See ',
          N.crossref.create({ target: 'fig:a', sub: 'b' }),
          ' and ',
          N.crossref.create({ target: 'fig:a', sub: 'a', bare: true }),
          '.',
        ),
      ]),
    both(/See Fig\. 1\(b\) and 1\(a\)\./),
  );
  c(
    'greek-all',
    () =>
      D(
        [
          p('αβγδεζηθικλμνξοπρστυφχψω ς ΑΒΓΔ ∆T ', T('θ', 'strong'), ' ', T('θ', 'em'), ' ≤±×°Ω ₀₁ ⁻¹'),
          h(2, 'Greek θ in head'),
          tab('Cap θ', [row(cell('α', { h: 1 }))]),
          eq('α+β≤Ω×2'),
        ],
        { title: 'Effect of θ', abstract: 'In α', authors: 'Σ. X' },
      ),
    both(/αβγδεζηθικλμνξοπρστυφχψω/),
  );
  c('tic-only', () => D([p('q `a` z')]));
  c('refnum-key', () => D([p(cite('e%f'))], { bib: bib(['e%f', 'p']) }));
  c('bib-br', () => D([p('q')], { bib: bib(['z', '[x] starts bracket']) }));
  c('key-sp', () => D([p(cite('a b'))], { bib: bib(['a b', 'p']) }));
  c('tex-cancel', () => D([p('q ', m('\\cancel{x}'))]));
  for (const j of ['tie+x'])
    c(
      'empty-hdr-a4',
      () =>
        D([p('x')], {
          attrs: {
            journal: '',
            issue: '',
            running: '',
            preamble: '',
            layout: { paper: 'a4', footer: '[draft] #1 _x_' },
          },
        }),
      both(/\[draft\] #1 _x_/),
    );
  // One single tracked change in the whole paper: the preamble has to know it.
  const once = (name, make, ...pdf) =>
    C.push({
      name: 'tc-once-' + name,
      doc: `()=>{${tc}const br=(k)=>N.hard_break.create(null,null,[k]);${make}}`,
      ...both(...pdf),
    });
  once('br', `return D([p('one',br(I()),'two')]);`, /one/);
  once('br-del', `return D([p('one',br(X()),'two')]);`, /two/);
  once('br-key', `return D([p('x')],{keywords:['one',br(I()),'two']});`, /one/);
  once('br-title', `return D([p('x')],{title:['one',br(I()),'two']});`, /one/);
  once('br-cell', `return D([tab('Cap',[row(cell('',{ps:p('one',br(I()),'two')}))])]);`, /one/);
  once('cite', `return D([p('one ',cite('a').mark([I()]))],{bib:bib(['a','R'])});`, /one/);
  once('math', `return D([p('one ',m('x^2').mark([I()]))]);`, /one/);
  once('note', `return D([p('one',fn('note').mark([I()]))]);`, /note/);
  once('par', `return D([N.paragraph.create({tc:ch('ins')},T('one')),p('two')]);`, /one/);
  once('caption', `return D([tab([T('cap',X())],[row(cell('a'))])]);`, /a/);
  const nom = (name, make) =>
    C.push({
      name: 'nom-' + name,
      doc: `()=>{${tc}const nc=(...ps)=>N.table_cell.create({align:'left'},ps),row2=(m,...ps)=>N.table_row.create(null,[nc(p(m)),nc(...ps.map(x=>typeof x==='string'?p(x):x))]),list=(...r)=>D([h(1,'One'),N.nomenclature.create({kind:'symbols'},N.table.create(null,r)),p('After.')]);return list(row2('Pa','First'),${make},row2('Pz','Last'));}`,
      ...both(/Coefficient/, /Last/),
    });
  once(
    'par-cell',
    `return D([tab('Cap',[row(cell('',{ps:N.paragraph.create({tc:ch('ins')})})),row(cell('Cells'))])]);`,
    /Cells/,
  );
  once('par-empty', `return D([N.paragraph.create({tc:ch('ins')}),p('two')]);`, /two/);
  once('par-item', `return D([ul(li(N.paragraph.create({tc:ch('ins')})),li(p('two')))]);`, /two/);
  nom('enter', `row2('kx',p(),p('Coefficient'))`);
  nom('enter-tracked', `row2('kx',N.paragraph.create({tc:ch('ins')}),p('Coefficient'))`);
  nom('br', `row2('kx',p(N.hard_break.create(),'Coefficient'))`);
  nom('br-tracked', `row2('kx',p(N.hard_break.create(null,null,[I()]),'Coefficient'))`);
  nom('enter-end', `row2('kx',p('Coefficient'),p())`);
  nom('two', `row2('kx',p('Coefficient'),p(),p('more'))`);
  nom('sym-enter', `row2('',p('Coefficient'))`);
  nom('par-tracked', `row2('kx',N.paragraph.create({tc:ch('ins')},T('Coefficient')),p('more'))`);
}
const BUGS = {
  'tc-once-par-cell': 'BB2',
  'tc-once-par-item': 'BB2',
  'nom-enter-tracked': 'DD1',
  'tc-once-br': 'BB1',
  'tc-once-br-del': 'BB1',
  'tc-once-br-key': 'BB1',
  'tc-once-br-title': 'BB1',
  'tc-once-br-cell': 'BB2',
  'row-bracket': 'A1',
  'br-bracket': 'A2',
  'br-start': 'A3',
  'head-rich': 'A4',
  footnotes: 'A5',
  'list-deep': 'A6',
  'list-deep-ol': 'A6',
  'head-27subs': 'A7',
  'math-blank': 'A8',
  'eq-uni': 'A9',
  'eq-aligned': 'A10',
  'eq-tag': 'A11',
  'eq-label': 'A11',
  'eq-cancel': 'A11 F1',
  'eq-cn': 'A12',
  'bib-many': 'A13',
  'bib-odd': 'A14',
  'cell-enter': 'A16',
  'cell-enter-body': 'A16',
  'cell-enter-mid': 'A16',
  'eq-cases': 'B1',
  'eq-bmat': 'B1',
  'eq-matrix': 'B1',
  'eq-pmat': 'B1',
  'greek-text': 'B2',
  'cn-punct': 'B2',
  cjk: 'B2',
  'item-bracket': 'B3',
  'br-cell': 'B4',
  ligatures: 'B5',
  'row-bracket-grid': 'B6',
  'tab-row-header-col': 'B6',
  'empty-doc': 'B7',
  'head-appendix': 'C1 C2',
  'drop-GaN': 'C3',
  'drop-colon': 'C4',
  'drop-hyphen': 'C4',
  'drop-apos': 'C4',
  'drop-accent': 'C4',
  'drop-umlaut': 'C4',
  'drop-digit': 'C4',
  'drop-quote': 'C4',
  'drop-bold': 'C4',
  'ul-long': 'D1',
  url: 'D2',
  longword: 'D2',
  'tab-14col': 'D3',
  'greek-all': 'D4',
  'tex-cancel': 'F1',
  'tic-only': 'F2',
  'dec-odd': 'F4',
  sizes: 'F5',
  'tc-basic': 'F5',
  'look-three': 'F4',
  'look-grid': 'F4',
  'look-rows': 'F4',
  'look-double': 'F4',
  'look-shaded': 'F4',
  'look-plain': 'F4',
  'lookmerge-grid': 'F6',
  'lookmerge-rows': 'F6',
  'lookmerge-double': 'F6',
  'lookmerge-shaded': 'F6',
};
/** A paper written as text is made here, where the short names above are known. */
export const cases = C.map((x) => ({
  ...x,
  bugs: (BUGS[x.name] ?? '').split(' ').filter(Boolean),
  make: () => (typeof x.doc === 'string' ? eval(x.doc) : x.doc)(),
}));

const norm = (d) => {
  const j = JSON.parse(JSON.stringify(d.toJSON()));
  const map = {};
  let c = 0;
  const id = (x) => (map[x] ??= 'i' + c++);
  const w = (n) => {
    if (n.attrs) {
      if (n.attrs.id !== undefined) n.attrs.id = n.type === 'bibitem' ? n.attrs.id : id(n.attrs.id);
      if (n.attrs.target) n.attrs.target = id(n.attrs.target);
    }
    n.content?.forEach(w);
  };
  w(j);
  return j;
};
const first = (a, b, path = '') => {
  if (JSON.stringify(a) === JSON.stringify(b)) return null;
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b)
    return `${path}: ${JSON.stringify(a)} -> ${JSON.stringify(b)}`;
  for (const q of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const r = first(a[q], b[q], (a.type ? a.type : path) + '/' + q);
    if (r) return r;
  }
  return null;
};
/** Where two papers differ, apart from the names of labels; null when they are the same. */
export const difference = (a, b) => first(norm(a), norm(b));
