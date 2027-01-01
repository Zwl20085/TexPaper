// The order of the paper on the page for typing and on the LaTeX page. node tests/regress-order.mjs; SEEDS=100-160 tries more made-up papers.
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import {
  start,
  step,
  done,
  ev,
  W,
  put,
  p,
  h,
  raw,
  fn,
  ul,
  fig,
  table,
  bib,
  word,
  build,
  picture,
  choose,
  tab,
} from './regress-lib.mjs';
const { getDocument } = await import(pathToFileURL(path.resolve('node_modules/pdfjs-dist/legacy/build/pdf.mjs')).href);

await start();
/** Every block has a word of its own, such as Q07. */
const Q = (i) => `Q${String(i).padStart(2, '0')}`,
  WORDS =
    'the converter keeps soft switching over the full load range and the waveforms agree with the analysis '.split(' ');
/** Where each word stands on the page for typing, and in the PDF: page, points from the left and from the top. */
async function places() {
  await build(/built in|point|problem/);
  await W(500);
  const left = await ev(() => {
    const v = __app.view,
      box = v.dom.getBoundingClientRect(),
      css = getComputedStyle(v.dom.parentElement),
      pt = (n) => parseFloat(css.getPropertyValue(n)),
      k = box.width / pt('--w'),
      sheet = pt('--h') + 2 * pt('--mt') + 16,
      out = {},
      w = document.createTreeWalker(v.dom, 4),
      r = document.createRange();
    while (w.nextNode())
      for (const m of w.currentNode.data.matchAll(/Q\d\d/g)) {
        r.setStart(w.currentNode, m.index);
        r.setEnd(w.currentNode, m.index + 3);
        const b = r.getBoundingClientRect(),
          y = (b.top - box.top) / k,
          page = Math.floor(y / sheet);
        out[m[0]] = [page, (b.left - box.left) / k, y - page * sheet];
      }
    return out;
  });
  const bytes = await ev(() => {
    let s = '';
    for (const c of __app.build.pdf) s += String.fromCharCode(c);
    return btoa(s);
  });
  if (process.env.KEEP) writeFileSync(process.env.KEEP, Buffer.from(bytes, 'base64'));
  const d = await getDocument({ data: new Uint8Array(Buffer.from(bytes, 'base64')), verbosity: 0 }).promise,
    right = {},
    notes = [],
    low = [];
  for (let i = 1; i <= d.numPages; i++) {
    const g = await d.getPage(i),
      [, , wide, high] = g.view;
    for (const x of (await g.getTextContent()).items) {
      if (/What stands below/.test(x.str)) notes.push(i);
      const y = high - x.transform[5];
      if (x.str.trim() && y > high - 40) low.push(`page ${i}: ${x.str}`);
      for (const m of x.str.matchAll(/Q\d\d/g)) {
        assert(!right[m[0]], `${m[0]} is printed twice`);
        right[m[0]] = [i - 1, x.transform[4] + (x.width * m.index) / x.str.length, y];
      }
    }
    assert(wide > 0);
  }
  return { left, right, low, notes: notes.length, pages: d.numPages };
}
/** Words as they are read. A float across the page parts it: what stands above it comes first. */
const read = (at, wide) => {
  const mark = Object.entries(at).filter(([q]) => wide.has(q));
  const key = ([q, [page, x, y]]) => [
    page,
    mark.filter(([m, [g, , v]]) => m !== q && g === page && v < y).length,
    wide.has(q) ? 2 : x > 300 ? 1 : 0,
    y,
  ];
  return Object.entries(at)
    .map((e) => [e[0], key(e)])
    .sort(([, a], [, b]) => a.map((v, i) => v - b[i]).find((v) => v) ?? 0)
    .map(([q]) => q);
};
async function same(body, o = {}) {
  const wide = new Set();
  let n = 0;
  const list = body.flatMap((f) => {
    const q = Q(n++),
      b = f(q);
    if (b.attrs?.wide || /\{(figure|table|algorithm)\*\}/.test(b.attrs?.latex)) wide.add(q);
    return b;
  });
  await put(list, { ...o, attrs: { ...o.attrs, layout: { dropCap: false, ...o.layout } } });
  const { left, right, low, notes, pages } = await places(),
    all = body.map((_, i) => Q(i));
  const short = (s) => s.join(' ').replace(/[Qx]/g, '');
  assert.deepEqual(low, [], 'text runs out of the page');
  assert.equal(notes, JSON.stringify(list).split('What stands below').length - 1, 'footnotes in the PDF');
  assert.equal(short(read(right, wide)), short(all), 'order on the LaTeX page');
  assert.equal(short(read(left, wide)), short(all), 'order on the page for typing');
  return { left, right, pages };
}
const NAMES = {};
/** A paragraph, heading and so on with its word. */
const text = (words) => (q) => p(`${q} ${Array.from({ length: words }, (_, i) => WORDS[i % WORDS.length]).join(' ')}.`),
  head = (level) => (q) => h(`${q} part`, `sec:${q}`, level),
  picOf = (name, wide) => (q) => fig(`fig:${q}`, `${q} a picture`, [NAMES[name]], wide),
  tab2 = (rows, wide) => (q) =>
    table(
      [['Name', 'Value'], ...Array.from({ length: rows }, (_, i) => [`part ${i}`, `${i}`])],
      `tab:${q}`,
      `${q} values`,
      { wide },
    ),
  note = (q) => p(`${q} a footnote`, fn('What stands below the column.'), ' and more.'),
  sum = (q) => p(`${q} and the sum`, { type: 'hard_break' }, 'goes on.'),
  list = (q) => ul(`${q} first`, 'second', 'third'),
  code = (env) => (q) =>
    raw(
      `\\begin{${env}}[!t]\n\\centering\n\\fbox{\\rule{0pt}{60pt}\\hspace{100pt}}\n\\caption{${q} code}\n\\end{${env}}`,
    ),
  algo = (env) => (q) =>
    raw(
      `\\begin{${env}}[t]\n\\caption{${q} steps}\n\\begin{algorithmic}[1]\n\\STATE $x = 1$\n\\STATE $y = 2$\n\\end{algorithmic}\n\\end{${env}}`,
    );
const pics = async () => {
  for (const [n, w, g] of [
    ['flat.png', 900, 250],
    ['normal.png', 900, 600],
    ['high.png', 600, 900],
  ])
    NAMES[n] = await picture(n, w, g);
};

await step('[LR1] figures and tables stand where they stand in the text, on both pages', async () => {
  await pics();
  await same([
    ...Array.from({ length: 8 }, () => head(1)),
    tab2(3),
    head(1),
    text(8),
    picOf('normal.png'),
    ...Array.from({ length: 4 }, () => text(1)),
    picOf('normal.png'),
    ...Array.from({ length: 6 }, () => text(2)),
  ]);
});
await step(
  '[LR2] a figure that does not fit goes on to the next column, and the text behind it stays behind it',
  async () => {
    await pics();
    await same([text(300), text(200), picOf('high.png'), text(20), tab2(8), text(250), picOf('high.png'), text(60)]);
  },
);
await step('[LR3] figures and tables across the page stand between the text before and behind them', async () => {
  await pics();
  for (const n of [0, 60, 420, 760]) {
    await same([text(n || 1), picOf('flat.png', true), text(200), tab2(4, true), text(300)]);
  }
  await same([
    text(500),
    picOf('flat.png', true),
    tab2(3, true),
    picOf('normal.png', true),
    head(1),
    text(400),
    picOf('normal.png', true),
    text(90),
  ]);
});
await step('[LR4] figures, tables and algorithms typed as LaTeX code stay in place too', async () => {
  await same([
    text(60),
    code('figure'),
    text(40),
    algo('algorithm'),
    text(40),
    code('figure*'),
    text(200),
    algo('algorithm*'),
    text(50),
    code('table'),
    text(9),
  ]);
});
await step('[LR5] the first-page footnote keeps its place under a figure across the page', async () => {
  await pics();
  for (const n of [40, 520]) {
    await same([text(n), picOf('flat.png', true), text(700)]);
    await ev(() => {
      const v = __app.view,
        at = v.state.doc.child(0).nodeSize + v.state.doc.child(1).nodeSize + 2;
      v.dispatch(v.state.tr.insertText('Manuscript received in May.', at));
    });
    await build();
    const foot = await ev(async () => {
      let s = '';
      for (const c of __app.build.pdf) s += String.fromCharCode(c);
      return btoa(s);
    });
    const g = await (
        await getDocument({ data: new Uint8Array(Buffer.from(foot, 'base64')), verbosity: 0 }).promise
      ).getPage(1),
      it = (await g.getTextContent()).items.find((x) => /Manuscript/.test(x.str));
    assert(it && it.transform[4] < 100 && it.transform[5] < 75, JSON.stringify(it?.transform));
  }
});
await step('[LR6] the Layout tab puts figures at the top of a column, and back', async () => {
  await pics();
  const body = [text(60), picOf('normal.png'), text(30)];
  await same(body);
  await tab('Layout');
  const NAME = 'Where figures and tables stand on the finished page';
  await choose(NAME, 'top');
  const { right } = await places();
  assert(right.Q01[1] > 300, JSON.stringify(right));
  assert(!/here@/.test(await ev(() => __app.toLatex(__app.view.state.doc).tex)));
  await choose(NAME, 'here');
  assert.deepEqual(read((await places()).right, new Set()), ['Q00', 'Q01', 'Q02']);
});
await step('[LR7] the number of a heading without text and its mark stand on one line', async () => {
  await put([h('', 'sec:e'), p('Text')]);
  const high = await ev(() =>
    [true, false].map((on) => {
      __app.view.dom.parentElement.classList.toggle('marks', on);
      return document.querySelector('[data-id="sec:e"]').getBoundingClientRect().height;
    }),
  );
  await ev(() => __app.view.dom.parentElement.classList.add('marks'));
  assert(Math.abs(high[0] - high[1]) < 1, high.join());
});
await step('[LR9] a heading goes with the figure across the page that it stands above', async () => {
  await pics();
  for (const [n, level] of [
    [440, 1],
    [560, 2],
    [300, 3],
  ]) {
    const { right } = await same([text(n), head(level), picOf('normal.png', true), text(30)]);
    assert.equal(right.Q01[0], right.Q02[0], `heading ${level} behind ${n} words`);
  }
});
await step('[LR10] a long footnote below figures across the page stays on the paper', async () => {
  await pics();
  const long = (q) => p(`${q} twelve words`, fn('The note goes on for a while. '.repeat(24)), ' range.');
  for (const rows of [20, 23, 25])
    await same([text(60), picOf('flat.png', true), tab2(rows, true), head(1), long, text(400)]);
});
await step('[LR11] what the preamble makes float stays in place, and the abstract stays first', async () => {
  const preamble = '\\newcommand{\\myfig}[1]{\\begin{figure}[t]\\centering\\fbox{Box}\\caption{#1}\\end{figure}}';
  await same([text(200), (q) => raw(`\\myfig{${q}}`), text(60)], { attrs: { preamble } });
});
await step('[LR12] a figure inside a box does not stop LaTeX', async () => {
  await pics();
  const boxed = (q) =>
    raw(
      `\\noindent\\begin{minipage}{\\linewidth}\n\\begin{figure}[H]\n${q}\\rule{10pt}{100pt}\n\\end{figure}\n\\end{minipage}`,
    );
  await same([text(30), picOf('normal.png', true), boxed, text(30)]);
});
await step('[LR13] figures across the page stand in place in the Word file', async () => {
  await pics();
  await put([text(60)('Q00'), picOf('flat.png', true)('Q01'), text(60)('Q02'), tab2(2, true)('Q03'), text(9)('Q04')], {
    attrs: { layout: { dropCap: false } },
  });
  const { xml } = await word();
  assert.deepEqual([...new Set(xml.match(/(?<!fig:|tab:)Q\d\d/g))], ['Q00', 'Q01', 'Q02', 'Q03', 'Q04']);
  assert(!/tblpPr/.test(xml));
  assert.deepEqual(
    [...xml.matchAll(/<w:cols ([^>]*)/g)].map((m) => /num="2"/.test(m[1])),
    [false, true, false, true, false, true],
  );
});
await step(
  '[LR14] in a book, code for a figure across the page stays in place and adds no part to the Word file',
  async () => {
    const body = [text(60), code('figure*'), text(60)];
    await same(body, { layout: { look: 'book' } });
    const { xml } = await word();
    const at = ['Q00', 'descr="\\begin{figure*}', 'Q02'].map((x) => xml.indexOf(x));
    assert(at[0] >= 0 && at[0] < at[1] && at[1] < at[2], at.join());
    assert(!/w:num="2"/.test(xml));
  },
);
await step('[LR8] made-up papers with figures, tables, lists and equations read the same on both pages', async () => {
  const [a, b] = (process.env.SEEDS ?? '1-4').split('-').map(Number);
  const bad = [];
  for (let seed = a; seed <= b; seed++) {
    await pics();
    let s = seed * 7919;
    const rnd = (n) => ((s = (s * 1103515245 + 12345) % 2147483648), Math.floor((s / 2147483648) * n));
    const make = [
      () => text(1 + rnd(160)),
      () => text(1 + rnd(160)),
      () => text(1 + rnd(40)),
      () => head(1 + rnd(3)),
      () => list,
      () => picOf(['flat.png', 'normal.png', 'high.png'][rnd(3)]),
      () => tab2(1 + rnd(9)),
      () => picOf(['flat.png', 'normal.png'][rnd(2)], true),
      () => tab2(1 + rnd(6), true),
      () => code(['figure', 'table', 'figure*'][rnd(3)]),
    ];
    make.push(
      () => note,
      () => sum,
    );
    // Each third paper has a footnote below its title, and some have other page settings.
    const layout = [{}, { paper: 'a4' }, { line: 1.5 }, { look: 'tie' }, { look: 'tii', paper: 'a4' }][seed % 5],
      thanks =
        seed % 3
          ? ''
          : 'Manuscript received in May. The authors are with Example University, and this work had a grant.';
    const body = Array.from({ length: 8 + rnd(28) }, () => make[rnd(make.length)]());
    try {
      await same(body, { refs: [bib('k', 'A. Author, A Book.')], layout, thanks });
    } catch (e) {
      bad.push(`seed ${seed}: ${e.message}`);
      if (process.env.SEEDS)
        console.log(bad.at(-1), (await ev(() => __app.build?.log ?? '')).match(/^! .*/gm)?.slice(0, 3));
    }
  }
  assert.deepEqual(bad, []);
});
await done();
