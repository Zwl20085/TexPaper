// Figures with several pictures in rows and columns, as they are made and as they are printed. node tests/regress-grid.mjs [folder for pictures]. Run `npm run build` first.
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs';
import {
  start,
  step,
  done,
  build,
  put,
  p,
  ev,
  K,
  W,
  caret,
  type,
  tab,
  btn,
  body,
  fig,
  picture,
  reopen,
  word,
  toast,
  track,
} from './regress-lib.mjs';
const out = process.argv[2];
if (out) mkdirSync(out, { recursive: true });
const { page } = await start();
const shot = async (n) =>
    out &&
    (await page
      .locator('.fig')
      .first()
      .screenshot({ path: path.join(out, `${n}.png`) })),
  of = () =>
    ev(() => {
      let f = null;
      __app.view.state.doc.forEach((n) => {
        if (n.type.name === 'figure') f ??= n.attrs;
      });
      return f;
    }),
  file = async (name, w = 300, k = 200) => {
    const b = await ev(
      async ([w, k]) => {
        const c = Object.assign(document.createElement('canvas'), { width: w, height: k }),
          g = c.getContext('2d');
        g.fillStyle = `hsl(${(w * 7 + k) % 360} 50% 70%)`;
        g.fillRect(0, 0, w, k);
        return c.toDataURL('image/png').split(',')[1];
      },
      [w, k],
    );
    return { name, mimeType: 'image/png', buffer: Buffer.from(b, 'base64') };
  },
  choose = async (click, ...files) => {
    const c = page.waitForEvent('filechooser');
    await click();
    await (await c).setFiles(files);
    await W(300);
  };
/** Typesets and gives the boxes of the pictures on the page, in points, and the words. */
const printed = async (name) => {
  await build();
  const r = await ev(async () => {
    let s = '';
    for (const x of __app.build.pdf) s += String.fromCharCode(x);
    return { pdf: btoa(s), log: __app.build.log };
  });
  assert.doesNotMatch(r.log, /^! |Overfull/m);
  const data = Buffer.from(r.pdf, 'base64');
  if (out) writeFileSync(path.join(out, `${name}.pdf`), data);
  const d = await getDocument({ data: new Uint8Array(data), verbosity: 0 }).promise,
    at = [],
    text = [];
  for (let n = 1; n <= d.numPages; n++) {
    const pg = await d.getPage(n),
      l = await pg.getOperatorList();
    let m = [1, 0, 0, 1, 0, 0];
    const was = [];
    l.fnArray.forEach((f, i) => {
      if (f === OPS.save) was.push(m);
      else if (f === OPS.restore) m = was.pop();
      else if (f === OPS.transform) {
        const [a, b, c, e, x, y] = l.argsArray[i];
        m = [
          m[0] * a + m[2] * b,
          m[1] * a + m[3] * b,
          m[0] * c + m[2] * e,
          m[1] * c + m[3] * e,
          m[0] * x + m[2] * y + m[4],
          m[1] * x + m[3] * y + m[5],
        ];
      } else if (f === OPS.paintImageXObject) at.push({ x: m[4], y: m[5], w: m[0], h: m[3] });
    });
    text.push((await pg.getTextContent()).items.map((x) => x.str).join(' '));
  }
  return { at, text: text.join(' ').replace(/\s+/g, ' ') };
};
const near = (a, b, d = 1.5) => assert.ok(Math.abs(a - b) < d, `${a} is not ${b}`);
const gridPaper = async (attrs = {}) => {
  const a = await picture('wide.png', 400, 150),
    b = await picture('tall.png', 200, 320),
    c = await picture('even.png', 300, 210);
  const f = fig('fig:g', 'High-speed drives.', [
    { asset: a, width: 0.32, sub: 'Drive unit' },
    { asset: b, width: 0.32, sub: 'Test at 30 511 r/min with a long caption that takes lines' },
    { asset: c, width: 0.32, sub: 'Flux $B_r$' },
    { asset: c, width: 0.32, sub: 'Sleeve' },
    { asset: '', width: 0.32, sub: '' },
    { asset: a, width: 0.32, sub: 'Core' },
  ]);
  Object.assign(f.attrs, { cell: 0.24, frame: true }, attrs);
  await put([p('Text before.'), f, p('Text behind.')]);
};

await step(
  '[SF3] a grid of empty cells is filled by clicks, and its captions are written where they stand',
  async () => {
    await put([p('Text before.')]);
    await tab('Insert');
    await btn('Picture grid');
    await page.click('.tgrid button[aria-label="2 rows, 3 columns"]');
    await W(100);
    assert.equal((await of()).images.length, 6);
    await shot('empty');
    // Several files fill the cells behind the one that was clicked.
    await choose(() => page.click('.cell.empty >> nth=1'), await file('a.png'), await file('b.png', 200, 300));
    assert.deepEqual(
      (await of()).images.map((i) => !!i.asset),
      [false, true, true, false, false, false],
    );
    await choose(() => page.click('.cell.empty >> nth=0'), await file('c.png', 400, 100));
    assert.ok((await of()).images[0].asset);
    await page.click('.subcap >> nth=0');
    await type('Drive unit');
    await K('Tab');
    await type('Second $x$');
    await shot('writing');
    await K('Enter');
    assert.deepEqual((await of()).images.map((i) => i.sub).slice(0, 3), ['Drive unit', 'Second $x$', '']);
    await page.click('.subcap >> nth=0');
    await type(' and what is given up');
    await K('Escape');
    assert.equal((await of()).images[0].sub, 'Drive unit');
    await caret('Text before.');
    await type(' More');
    assert.match((await body()).join(), /before\. More/);
    await reopen(false);
  },
);
await step('[SF4] the grid stands alike on the page for typing, in the PDF and in Word', async () => {
  await gridPaper();
  const cells = await ev(() => {
    const o = document.querySelector('.pics').getBoundingClientRect();
    return [...document.querySelectorAll('.cell')].map((c) => {
      const r = c.getBoundingClientRect();
      return [(r.left - o.left) / o.width, r.width / o.width, r.height / o.width, r.top];
    });
  });
  await shot('grid');
  for (const c of cells) near(c[2], 0.24, 0.004);
  near(cells[0][3], cells[1][3]);
  near(cells[3][3], cells[5][3]);
  const { at, text } = await printed('grid');
  assert.equal(at.length, 5);
  for (const w of ['(a) Drive unit', '(e)', '(f) Core', 'High-speed drives']) assert.ok(text.includes(w), w);
  // All stand inside their cells: 252 points are the column.
  for (const a of at) assert.ok(a.w <= 0.3205 * 252 && a.h <= 0.2405 * 252, JSON.stringify(a));
  near(at[0].y + at[0].h / 2, at[1].y + at[1].h / 2);
  near(at[3].y + at[3].h / 2, at[4].y + at[4].h / 2);
  near((at[2].x - at[0].x) / 252, cells[2][0] - cells[0][0], 0.01);
  const w = await word();
  assert.equal((w.xml.match(/<w:trHeight w:val="1\d{3}" w:hRule="atLeast"\/>/g) ?? []).length, 2);
  assert.ok(!/missing figure/.test(w.xml) && !/\$B_r\$/.test(w.xml));
  await reopen();
});
await step('[SF5] pictures of one row stand on one line, also above captions of different length', async () => {
  const a = await picture('a.png', 300, 200);
  await put([
    fig('fig:a', 'Two', [
      { asset: a, width: 0.48, sub: 'Short' },
      { asset: a, width: 0.48, sub: 'A caption that is so long that it needs more than one line below its picture' },
    ]),
  ]);
  const y = await page.$$eval('.pic img', (l) => l.map((x) => x.getBoundingClientRect().bottom));
  near(y[0], y[1]);
  const { at } = await printed('rows');
  near(at[0].y, at[1].y);
});
await step('[SF6] the buttons turn a figure into a grid and back, and the corner sizes column and rows', async () => {
  const a = await picture('a.png', 300, 200),
    b = await picture('b.png', 200, 300);
  await put([
    fig(
      'fig:a',
      'Four',
      [a, b, a, b].map((asset) => ({ asset, width: 0.48, sub: '' })),
    ),
  ]);
  await page.click('.pic >> nth=0');
  await W(60);
  await tab('Figure');
  await btn('Equal cells');
  assert.ok((await of()).cell > 0.3);
  await btn('Frames');
  assert.equal((await of()).frame, true);
  const was = (await of()).cell;
  await page.hover('.pic >> nth=3');
  const r = await page.locator('.grip').nth(3).boundingBox(),
    full = (await page.locator('.pics').boundingBox()).width;
  await page.mouse.move(r.x + 5, r.y + 5);
  await page.mouse.down();
  await page.mouse.move(r.x + 5 - full * 0.1, r.y + 5 + full * 0.1, { steps: 4 });
  await page.mouse.up();
  const f = await of();
  near(f.cell, was + 0.1, 0.01);
  near(f.images[1].width, 0.38, 0.01);
  near(f.images[3].width, 0.38, 0.01);
  assert.equal(f.images[0].width, 0.48);
  await page.click('.pic >> nth=0');
  await btn('Add row');
  assert.equal((await of()).images.length, 6);
  await reopen();
  await K('Control+z');
});
await step('[SF7] pictures pasted or dropped onto an empty cell go into it', async () => {
  await gridPaper();
  const drop = await ev(async () => {
    const c = document.createElement('canvas');
    c.width = c.height = 50;
    const f = new File([await new Promise((o) => c.toBlob(o))], 'd.png', { type: 'image/png' }),
      d = new DataTransfer(),
      e = document.querySelector('.cell.empty'),
      r = e.getBoundingClientRect();
    d.items.add(f);
    return e.dispatchEvent(
      new DragEvent('drop', { dataTransfer: d, bubbles: true, cancelable: true, clientX: r.x + 9, clientY: r.y + 9 }),
    );
  });
  assert.equal(drop, false);
  await W(300);
  assert.ok((await of()).images[4].asset, await toast());
  assert.equal((await of()).images.length, 6);
});
await step('[SF8] in a book the grid has one number, and its parts are named by letter', async () => {
  await ev(
    async (src) => __app.open(new File([src], 'made-up.tex')),
    String.raw`\documentclass{book}
\begin{document}
\title{T}\author{A}\maketitle
\chapter{Drives}
See Fig.~\ref{fig:b}.
\begin{figure}\figgrid[0.4pt]{0.2\linewidth}\subfloat[{One}]{\includegraphics[width=0.32\linewidth]{figures/}}\hfil\subfloat[{Two}\label{fig:b}]{\includegraphics[width=0.32\linewidth]{figures/}}\caption{All}\label{fig:all}\end{figure}
\end{document}`,
  );
  await W(300);
  await ev(() => {
    const v = __app.view;
    let at = 0;
    v.state.doc.forEach((n, q) => {
      if (n.textContent.startsWith('See')) at = q + 2;
    });
    v.dispatch(v.state.tr.setSelection(window.TS.create(v.state.doc, at)));
  });
  const { text } = await printed('book');
  assert.match(text, /See (Fig\.|Figure) 1\.1\(b\)/);
  assert.match(text, /\(a\) One.*\(b\) Two.*Figure 1\.1/);
  await reopen();
});
const subs = () =>
  ev(() => {
    const o = [];
    __app.view.state.doc.forEach((n) => {
      if (n.type.name === 'figure') o.push([n.attrs.tc?.kind ?? '', n.attrs.images.map((i) => i.sub).join('|')]);
    });
    return o;
  });
await step('[SF10] with Track Changes on, captions typed with pauses and Tab are all kept', async () => {
  await gridPaper();
  await track();
  await page.click('.subcap >> nth=3');
  await type(' one ');
  await W(900);
  await type('two');
  await W(900);
  await type(' three');
  await K('Tab');
  await type('Empty');
  await K('Control+s');
  await type(' yet');
  await K('Tab');
  await type('!');
  await K('Enter');
  const s = await subs();
  assert.equal(s.length, 2);
  assert.equal(s[0][0], 'del');
  assert.match(s[0][1], /Sleeve\|\|Core$/);
  assert.match(s[1][1], /Sleeve one two three\|Empty yet\|Core!$/);
  // A struck figure is not written in.
  await page.click('.subcap >> nth=0');
  assert.equal(await page.$('.subtext'), null);
  await track(false);
});
await step(
  '[SF11] a click leads from one caption to the next, Enter to the main one, and leaving the page keeps the words',
  async () => {
    await gridPaper();
    await caret('Text before.');
    await page.click('.subcap >> nth=0');
    await type(' A');
    await page.click('.subcap >> nth=1');
    await type(' B');
    await page.click('.cell >> nth=2');
    await page.click('.subcap >> nth=5');
    await type(' C');
    await ev(() => dispatchEvent(new Event('pagehide')));
    assert.match((await subs())[0][1], /^Drive unit A\|.*lines B\|.*\|Core C$/);
    await K('Enter');
    await type(' Main.');
    assert.match((await body()).join(), /High-speed drives\. Main\./);
    // The empty cell opens the picker although a caption was being written.
    await page.click('.subcap >> nth=0');
    await type('!');
    await choose(() => page.click('.cell.empty'), await file('z.png'));
    assert.ok((await of()).images[4].asset);
    assert.match((await subs())[0][1], /^Drive unit A!/);
  },
);
await step('[SF14] a click on a cell of a figure that ends its chapter stays in that chapter', async () => {
  await ev(
    async (src) => __app.open(new File([src], 'made-up.tex')),
    String.raw`\documentclass{book}
\begin{document}
\title{T}\author{A}\maketitle
\chapter{First}
Text.
\begin{figure}\figgrid{0.2\linewidth}\subfloat[{One}]{\includegraphics[width=0.32\linewidth]{figures/}}\hfil\subfloat[{Two}]{\includegraphics[width=0.32\linewidth]{figures/}}\caption{All}\end{figure}
\chapter{Second}
More.
\end{document}`,
  );
  await W(300);
  await ev(() => {
    const v = __app.view;
    let at = 0;
    v.state.doc.forEach((n, q) => {
      if (n.textContent === 'Text.') at = q + 2;
    });
    v.dispatch(v.state.tr.setSelection(window.TS.create(v.state.doc, at)));
  });
  await W(100);
  await choose(() => page.click('.cell.empty >> nth=0'), await file('q.png'));
  assert.ok(await page.isVisible('.fig'));
  assert.ok((await of()).images[0].asset);
});
await step('[SF12] a picture beside a part that is none stays in the paper, and the part is named', async () => {
  const z = new JSZip();
  z.file(
    'main.tex',
    String.raw`\documentclass{article}\begin{document}\title{T}\maketitle
Text.
\begin{figure}\begin{subfigure}{0.4\textwidth}\includegraphics[width=\textwidth]{img/even.png}\caption{One}\end{subfigure}
\begin{subfigure}{0.4\textwidth}\fbox{Box}\caption{Two}\end{subfigure}\caption{All}\end{figure}
\end{document}`,
  );
  z.file('img/even.png', (await file('even.png')).buffer);
  const b = (await z.generateAsync({ type: 'nodebuffer' })).toString('base64');
  await ev((b) => {
    void __app.open(new File([Uint8Array.from(atob(b), (c) => c.charCodeAt(0))], 'p.zip'));
  }, b);
  await page.waitForSelector('dialog[open]');
  assert.match(await page.locator('dialog[open]').innerText(), /part \(b\): \\fbox\{Box\}/);
  await K('Escape');
  await reopen();
  assert.ok(await ev((n) => !!__app.assets.get(n), (await of()).images[0].asset));
  const { at, text } = await printed('odd');
  assert.equal(at.length, 1);
  assert.match(text, /\(a\) One.*\(b\) Two/);
});
await done();
