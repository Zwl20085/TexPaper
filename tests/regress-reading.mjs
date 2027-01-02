// Moving about in a book: the two views, Navigation, the finished pages, Find, whole chapters. node tests/regress-reading.mjs. Run `npm run build` first. ONLY=BK24 runs single steps.
import assert from 'node:assert/strict';
import {
  start,
  step,
  done,
  ev,
  type,
  K,
  W,
  caret,
  build,
  put,
  p,
  h,
  cite,
  bib,
  table,
  tab,
  btn,
  menu,
} from './regress-lib.mjs';
const { page } = await start();
await tab('View');
await btn('Navigation');
const LOOK = { attrs: { layout: { look: 'book' } } },
  refs = [bib('ref:a', 'First A. Author, Made-up work A, 2020.')],
  words = 'The controller keeps the output steady while the load changes from one period to the next. '.repeat(6),
  long = (n, mark) => Array.from({ length: n }, (_, i) => p(`${mark}${i} starts here. ${words}`));
const book = (n = 24) =>
  put(
    [
      ...long(n, 'one'),
      h('Second', 'sec:two'),
      ...long(n, 'two'),
      h('Middle', 'sec:mid', 2),
      ...long(n, 'mid'),
      h('Third', 'sec:three'),
      p('Text of three ', cite('ref:a'), '.'),
      ...long(n, 'three'),
    ],
    { ...LOOK, refs },
  );
const row = () =>
    ev(() => {
      const v = __app.view,
        c = document.querySelector('.canvas').getBoundingClientRect();
      return Math.round(v.coordsAtPos(v.state.selection.head).top - c.top);
    }),
  high = () => ev(() => document.querySelector('.canvas').clientHeight),
  nav = (x) => page.click(`.outline button:has-text("${x}")`),
  centre = () =>
    ev(() =>
      __app.view.domAtPos(__app.view.state.selection.head).node.parentElement.scrollIntoView({ block: 'center' }),
    ),
  one = async () => {
    await tab('Book');
    await btn('One chapter');
    await W(300);
  },
  whole = async () => {
    await tab('Book');
    await btn('Whole book');
    await W(300);
  },
  sheets = () =>
    ev(() => {
      const b = document.querySelector('.pdfhost'),
        t = b.getBoundingClientRect().top,
        l = [...b.querySelectorAll('.pdfpage')];
      return { n: l.length, at: l.findIndex((x) => x.getBoundingClientRect().bottom > t + 40) };
    }),
  heads = () =>
    ev(() => {
      const o = [];
      __app.view.state.doc.forEach((n) => n.type.name === 'heading' && o.push(n.textContent));
      return o;
    });

await step('[BK24] the line with the cursor stays in the window when the view changes', async () => {
  await book();
  await one();
  for (const x of ['two12', 'mid20', 'three3']) {
    await caret(x);
    await W(200);
    await centre();
    await W(200);
    const a = await row();
    await whole();
    await W(400);
    const b = await row();
    assert.ok(Math.abs(a - b) < 12, `${x}: to the whole book from ${a} to ${b}`);
    await one();
    await W(400);
    const c = await row();
    assert.ok(c > 0 && c < (await high()), `${x}: back at ${c}`);
  }
});
await step('[BK25] in the whole book one click in Navigation is enough', async () => {
  await book();
  await whole();
  for (const x of ['Third', 'Introduction', 'Middle', 'Second', 'Third']) {
    await nav(x);
    await W(700);
    const y = await row();
    assert.ok(y > 0 && y < (await high()), `${x} at ${y}`);
    assert.match(await ev(() => document.querySelector('.outline [aria-current]').textContent), new RegExp(x));
  }
  await one();
});
await step('[BK26] the finished pages go to the chapter on screen', async () => {
  await book();
  await one();
  await caret('one20');
  await build();
  await ev(() => {
    document.querySelector('.pdfhost').scrollTop = 1e6;
  });
  await nav('Second');
  await build();
  await W(600);
  assert.equal((await sheets()).at, 0, 'a new chapter begins at its first page');
  await nav('Middle');
  await W(800);
  assert.ok((await sheets()).at > 0, 'a section further on');
  await whole();
  await build();
  await W(800);
  const mid = (await sheets()).at;
  await nav('Third');
  await W(800);
  const third = (await sheets()).at;
  await nav('Introduction');
  await W(800);
  const first = (await sheets()).at;
  assert.ok(first > 0 && first < mid && mid < third, JSON.stringify([first, mid, third]));
  await one();
});
await step('[BK27] a click on a page of the whole book leaves the whole book there', async () => {
  await book();
  await one();
  await caret('one3');
  await build();
  await btn('Build all pages');
  await build(/^(?!.*in this chapter).*built in/);
  const { n } = await sheets();
  await ev(() => {
    const b = document.querySelector('.pdfhost');
    b.scrollTop = b.scrollHeight * 0.55;
  });
  await W(1500);
  const r = await ev(() => {
    const b = document.querySelector('.pdfhost').getBoundingClientRect();
    return [b.left + b.width / 2, b.top + b.height / 2];
  });
  const was = await ev(() => __app.view.state.selection.head);
  await page.mouse.click(...r);
  await W(1800);
  assert.ok((await ev(() => __app.view.state.selection.head)) !== was, 'the cursor went there');
  assert.equal((await sheets()).n, n);
});
await step('[BK28] chapters are made, moved and deleted as a whole', async () => {
  await book(2);
  await one();
  await caret('two1');
  await tab('Book');
  await btn('Move chapter up');
  assert.deepEqual(await heads(), ['Second', 'Middle', 'Introduction', 'Third']);
  const t = () => ev(() => __app.view.state.doc.textContent);
  assert.ok((await t()).indexOf('Second') < (await t()).indexOf('Introduction'));
  await type('HERE');
  assert.match(await t(), /two1HERE/);
  await K('Control+z', 'Control+z');
  assert.ok((await t()).indexOf('Second') > (await t()).indexOf('Introduction'));
  await caret('two1');
  await btn('New chapter');
  await type('Brand New');
  await K('Enter');
  await type('Its text.');
  assert.deepEqual(await heads(), ['Introduction', 'Second', 'Middle', 'Brand New', 'Third']);
  await page.click('.outline button:has-text("Third")', { button: 'right' });
  await page.click('.menu >> text="Move up"');
  assert.deepEqual(await heads(), ['Introduction', 'Second', 'Middle', 'Third', 'Brand New']);
  await page.click('.outline button:has-text("Brand New")', { button: 'right' });
  await page.click('.menu >> text="Delete…"');
  await page.click('dialog .primary');
  await W(200);
  assert.deepEqual(await heads(), ['Introduction', 'Second', 'Middle', 'Third']);
  await K('Control+z');
  assert.deepEqual(await heads(), ['Introduction', 'Second', 'Middle', 'Third', 'Brand New']);
});
await step('[BK29] Find begins at the cursor, and Esc goes back', async () => {
  await book(3);
  await one();
  await caret('mid1');
  const was = await ev(() => __app.view.state.selection.head);
  await K('Control+f');
  const f = 'input[aria-label="Find"]';
  await page.fill(f, '');
  await page.type(f, 'starts');
  const hit = () => ev(() => document.querySelector('.doc .hit.cur')?.closest('p')?.textContent.slice(0, 6));
  assert.match(await hit(), /^mid1/);
  await page.fill(f, 'three0');
  await W(900);
  assert.match(await hit(), /^three0/);
  await K('Escape');
  await W(200);
  assert.equal(await ev(() => __app.view.state.selection.head), was);
  await K('Control+f');
  await page.fill(f, 'three0');
  await K('Enter', 'Escape');
  await W(200);
  assert.equal(await ev(() => __app.view.state.selection.$head.parent.textContent.slice(0, 6)), 'three0');
});
await step('[BK30] a book opens where it was left', async () => {
  await book(8);
  await one();
  await caret('mid5');
  await type('X');
  await W(3500);
  await page.reload();
  await page.waitForSelector('body[data-ready]');
  await W(800);
  await ev(() => {
    window.TS = __app.view.state.selection.constructor;
  });
  assert.match(await ev(() => __app.view.state.selection.$head.parent.textContent.slice(0, 6)), /^mid5X/);
  const y = await row();
  assert.ok(y > 0 && y < (await high()), `at ${y}`);
});
await step('[BK35] an older version of a book opens at the chapter somebody was in', async () => {
  await book(3);
  await one();
  await caret('two1');
  for (const x of ['A', 'B', 'C']) {
    await type(x);
    await W(1200);
  }
  await menu('Version history');
  await page.locator('.vdlg .vlist .v').last().click();
  await W(300);
  await page.click('.vdlg .primary');
  await W(400);
  assert.equal(await ev(() => __app.view.state.selection.$head.parent.textContent.slice(0, 4)), 'two1');
  assert.ok(await page.isVisible('.doc .ch-on:has-text("Second")'));
});
await step('[BK34] a table of a book is as wide as in print, with its caption in one line', async () => {
  await put(
    [
      table(
        [
          ['A', 'B'],
          ['1', '2'],
        ],
        'tab:a',
        'Ratings',
      ),
      p('End.'),
    ],
    LOOK,
  );
  const [w, full, cap] = await ev(() => {
    const t = document.querySelector('.tb'),
      r = document.createRange();
    r.selectNodeContents(t.querySelector('figcaption'));
    return [
      t.querySelector('table').offsetWidth,
      t.offsetWidth,
      getComputedStyle(t.querySelector('figcaption'), '::before').content,
    ];
  });
  assert.ok(w < full / 2, `${w} of ${full}`);
  assert.match(cap, /Table .*1\.1/);
});
await step('[BK31] the status line does not stay at “Building…”', async () => {
  await book(3);
  await one();
  await caret('two1');
  await build();
  for (let i = 0; i < 3; i++) {
    await nav('Third');
    await W(190);
    await nav('Second');
    await W(190);
  }
  await build(/built in/);
});
await step('[BK32] Ctrl+click on a citation shows the work in the list of its chapter', async () => {
  await book(6);
  await one();
  await caret('Text of three');
  await W(200);
  const was = await ev(() => __app.view.state.selection.head);
  await page.click('.doc .ch-on ~ p .cite, .doc .ch-on ~ p [data-ids]', { modifiers: ['Control'] });
  await W(500);
  const r = await ev(() => {
    const e = document.querySelector('.chrefs .bibitem.found')?.getBoundingClientRect(),
      c = document.querySelector('.canvas').getBoundingClientRect();
    return e && e.top > c.top && e.bottom < c.bottom;
  });
  assert.ok(r);
  assert.ok(Math.abs((await ev(() => __app.view.state.selection.head)) - was) < 4);
});
await step('[BK33] below a chapter are the ways to the ones beside it', async () => {
  await book(3);
  await one();
  await caret('two1');
  await W(200);
  const t = await page.innerText('.nextbar');
  assert.match(t, /Introduction[^]*Third/);
  await page.click('.nextbar button:has-text("Third")');
  await W(200);
  assert.equal(await ev(() => __app.view.state.selection.$head.parent.textContent), 'Third');
  await whole();
  assert.ok(await page.isHidden('.nextbar'));
  await one();
});
await step(
  '[BK49] the finished pages and the cursor are found again after a change of view or of version',
  async () => {
    const seen = () => page.evaluate(() => __app.pdf.place()[0]),
      inside = async () => {
        const y = await row();
        assert.ok(y > 0 && y < (await high()) - 20, `cursor at ${y}`);
      };
    await book();
    await one();
    await caret('mid20');
    await build();
    await W(800);
    const inChapter = await seen();
    assert.ok(inChapter > 1);
    await whole();
    await build();
    await W(1200);
    const inBook = await seen();
    assert.ok(inBook > inChapter + 2, `${inBook} in the book, ${inChapter} in the chapter`);
    await one();
    await build();
    await W(1200);
    assert.equal(await seen(), inChapter);
    await tab('Book');
    await btn('Build all pages');
    await build(/^(?!.*in this chapter).*built in/);
    await W(1200);
    assert.ok((await seen()) >= inBook, `all pages: ${await seen()}, ${inBook}`);
    // Find, chosen in another chapter.
    await K('Control+f');
    await page.fill('input[aria-label="Find"]', 'three20');
    await W(900);
    await page.focus('input[aria-label="Find"]');
    await K('Enter', 'Escape');
    await W(600);
    assert.equal(await ev(() => __app.view.state.selection.$head.parent.textContent.slice(0, 7)), 'three20');
    await inside();
    // Another version, in which this chapter is the same.
    await caret('two3');
    await type('A');
    await W(1500);
    await type('B');
    await W(1500);
    await caret('three20');
    await build();
    await menu('Version history');
    await page.locator('.vdlg .vlist .v').last().click();
    await W(300);
    await page.click('.vdlg .primary');
    await W(600);
    await inside();
  },
);
await step('[BK55] numbers of three digits stand in one line in front of the references', async () => {
  const many = (n) =>
    Array.from({ length: n }, (_, i) =>
      bib(
        `ref:m${i}`,
        `A. Author, Made-up work number ${i}, with a title that is long enough to run on into a second line of the list, 2020.`,
      ),
    );
  for (const look of ['book', 'ieee'])
    for (const n of [99, 115]) {
      const refs = many(n);
      await put([p('Text ', ...refs.map((r) => cite(r.attrs.id)), '.')], { attrs: { layout: { look } }, refs });
      await W(200);
      const r = await ev(
        (q) => {
          const l = [...document.querySelectorAll(q)].filter((x) => x.getClientRects().length),
            x = l.at(-1),
            s = getComputedStyle(x, '::before'),
            c = document.createElement('canvas').getContext('2d');
          c.font = `${s.fontSize} ${s.fontFamily}`;
          return {
            n: l.length,
            text: c.measureText(x.dataset.num).width,
            room: parseFloat(s.width),
            high: parseFloat(s.height) / parseFloat(s.lineHeight),
            gap: parseFloat(getComputedStyle(x).paddingLeft) - parseFloat(s.width),
          };
        },
        look === 'book' ? '.chrefs .bibitem' : '.bib .bibitem',
      );
      assert.equal(r.n, n);
      assert.ok(r.high < 1.5 && r.gap > 3, `${look}, ${n}: ${JSON.stringify(r)}`);
      assert.ok(n < 100 || r.text <= r.room + 0.5, `${look}, ${n}: ${JSON.stringify(r)}`);
    }
});
await done();
