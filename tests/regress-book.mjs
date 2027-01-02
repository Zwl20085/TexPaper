// Problems found by drafting, in books and on the second screen: node tests/regress-book.mjs. Run `npm run build` first. ONLY=a90,a91 runs single steps.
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
  tab,
  btn,
  menu,
  reopen,
  picture,
  build,
  put,
  p,
  raw,
  fn,
  h,
  table,
  fig,
} from './regress-lib.mjs';
const { page } = await start();
const book = async () => {
    await menu('New book');
    await W(300);
  },
  style = async (s) => {
    await tab('Book');
    await page.click(`.pane:not([hidden]) .sty.b-${s}`);
    await W(100);
  },
  whole = async () => {
    await build(null);
    await tab('Book');
    await btn('Build all pages');
    return build(/^(?!.*in this chapter).*built in/);
  };
const after = async (x, words) => {
    await caret(x);
    await K('End', 'Enter');
    await type(words);
  },
  add = async (k) => {
    await K('Control+Shift+c', 'n');
    await page.fill(
      'dialog textarea',
      `@article{${k}, author={Doe, Ann}, title={Made-up title ${k}}, journal={IEEE Trans. Test}, year={2021}, volume={3}}`,
    );
    await page.click('dialog .primary');
    await W(120);
  };
const index = async (x) => {
    await tab('Book');
    await btn('Index entry');
    await page.waitForSelector('dialog input, dialog textarea');
    await K('Control+a');
    await type(x);
    await page.click('dialog .primary');
    await W(120);
  },
  clean = (b) =>
    assert.doesNotMatch(b.log, /undefined references|multiply.defined|Citation .* undefined|Reference .* undefined/i);

await step('[a90] Build all pages works after a Greek letter is taken out of a heading', async () => {
  await book();
  await caret('Background');
  await K('End');
  await type(' of the α-phase');
  await whole();
  for (let i = 0; i < 8; i++) await K('Backspace');
  await W(300);
  await whole();
});
await step('[a91] a table with an index entry in its caption keeps its label', async () => {
  await book();
  await after('Introduction', 'See this.');
  await tab('Insert');
  await btn('Table');
  await page.click('.tgrid button[aria-label="2 rows, 2 columns"]');
  await W(150);
  await type('Ratings');
  await index('rating');
  const id = () =>
    ev(() => {
      let a;
      __app.view.state.doc.descendants((n) => {
        if (n.type.name === 'table_block') a = n.attrs.id;
      });
      return a;
    });
  const was = await id();
  await reopen(false);
  assert.equal(await id(), was);
  clean(await whole());
});
await step('[a92] a citation in a chapter title belongs to that chapter', async () => {
  await book();
  await caret('Second Chapter');
  await K('End');
  await add('k1');
  clean(await whole());
});
await step('[a93] citations under a Part heading print their list once', async () => {
  await book();
  await after('Introduction', 'Intro cites');
  await add('i1');
  await caret('Second Chapter');
  await K('End', 'Enter');
  await type('Second.');
  await K('Enter');
  await type('Part Two');
  await style('part');
  await K('End', 'Enter');
  await type('Words for the part');
  await add('p1');
  await K('Enter');
  await type('Third');
  await style('h1');
  await K('End', 'Enter');
  await type('Third text.');
  const x = await ev(() => __app.toLatex(__app.view.state.doc).tex);
  assert.equal((x.match(/\\bibitem\{[^}]*p1\}/g) ?? []).length, 1);
  clean(await whole());
});
await step('[a94] an index entry alone in an empty paragraph gets no extra line', async () => {
  await book();
  await caret('Preface');
  await K('End', 'ArrowDown');
  await index('early');
  await reopen(false);
});
await step('[a95] index terms with @ come back whole', async () => {
  await book();
  await after('Introduction', 'Text');
  await index('z @w');
  await reopen(false);
  assert.match(
    await ev(() => {
      let a = '';
      __app.view.state.doc.descendants((n) => {
        if (/index/.test(n.type.name)) a += JSON.stringify(n.attrs);
      });
      return a;
    }),
    /z @w/,
  );
});
await step('[a96] an index term that starts with ! is not lost without a word', async () => {
  await book();
  await after('Introduction', 'Text');
  await tab('Book');
  await btn('Index entry');
  await page.waitForSelector('dialog input, dialog textarea');
  await K('Control+a');
  await type('!sub');
  await page.click('dialog .primary');
  await W(300);
  if (await page.$('dialog[open]')) return;
  await whole();
  assert.match(await ev(() => __app.build.tex), /\\item (\\pageno\{index@\})?sub\\ixpages/);
});
await step('[a100] Build all pages is not replaced by the chapter that was just typed in', async () => {
  await book();
  await build();
  await caret('Background');
  await K('End');
  await tab('Book');
  await caret('Background');
  await type(' words');
  await btn('Build all pages');
  await W(2500);
  assert.doesNotMatch(await page.textContent('.build'), /in this chapter/);
});
await step('[a101] an index entry in the affiliation does not stop the book', async () => {
  await book();
  await ev(() => {
    const v = __app.view;
    let q = -1;
    v.state.doc.descendants((n, o) => {
      if (q < 0 && n.type.name === 'thanks') q = o + 2;
    });
    v.dispatch(v.state.tr.setSelection(window.TS.create(v.state.doc, q)));
    v.focus();
  });
  await type('Name');
  await index('modulation');
  await whole();
});

// ---------- second screen ----------
const second = async () => {
  const [q] = await Promise.all([
    page.waitForEvent('popup'),
    (async () => {
      await tab('View');
      await btn('Second screen');
    })(),
  ]);
  await q.setViewportSize({ width: 1500, height: 900 });
  await q.waitForFunction(() => document.querySelectorAll('.pdfpage canvas').length > 0);
  return q;
};
await step('[a105] a double-click in the whole book keeps the whole book in the preview', async () => {
  await book();
  await after('Second Chapter', 'Unmistakable sentence lives here.');
  await build();
  const q = await second();
  await page.bringToFront();
  await caret('Preface');
  await whole();
  await W(500);
  const n = await q.locator('.pdfpage').count();
  assert.ok(n > 2, `${n} pages`);
  await q.evaluate(() => document.querySelectorAll('.pdfpage')[5]?.scrollIntoView());
  await W(400);
  const c = await q.locator('.pdfpage').nth(5).boundingBox();
  for (let f = 0.1; f < 0.45; f += 0.02) {
    await q.mouse.dblclick(c.x + c.width * 0.32, c.y + c.height * f);
    await W(100);
    if (/Unmistakable/.test(await ev(() => __app.view.state.selection.$from.parent.textContent))) break;
  }
  assert.match(await ev(() => __app.view.state.selection.$from.parent.textContent), /Unmistakable/);
  await W(1500);
  assert.equal(await q.locator('.pdfpage').count(), n);
  await q.close();
});
await step('[a106] a click on the problem in the preview goes there', async () => {
  await put([p('Fine.')]);
  await build();
  const q = await second();
  await put([p('Fine.'), raw('\\begin{foo} \\bad')]);
  await build(null);
  await W(600);
  await ev(() => {
    const v = __app.view;
    v.dispatch(v.state.tr.setSelection(window.TS.create(v.state.doc, 1)));
  });
  await q.click('.pvs');
  await W(500);
  const at = await ev(() => [__app.view.state.selection.from, !!document.querySelector('dialog[open]')]);
  assert.ok(at[0] > 1 || at[1], JSON.stringify(at));
  await q.close();
});
const heads = () =>
  ev(() => {
    const o = [];
    __app.view.state.doc.forEach((n) => {
      if (n.type.name === 'heading') o.push(n.textContent);
    });
    return o;
  });
await step('[a125] Enter before a chapter title makes no chapter that is out of sight', async () => {
  await book();
  await caret('Second Chapter', 'at');
  await K('Enter');
  await W(200);
  assert.ok(!(await heads()).includes(''), JSON.stringify(await heads()));
});
await step('[a127] Backspace takes away the empty title of a part or a chapter', async () => {
  await book();
  await after('Background', 'Words.');
  await K('Enter');
  await type('Part Two');
  await style('part');
  for (const x of ['Part Two', 'Second Chapter']) {
    await caret(x);
    for (const _ of x) await K('Backspace');
    await K('Backspace');
    await W(200);
    assert.ok(!(await heads()).includes(''), `${x}: ${JSON.stringify(await heads())}`);
  }
});
await step('[a129] the finished page shows what Find finds', async () => {
  const L =
    'The converter keeps the output voltage constant while the load changes, and the controller sets the duty cycle. '.repeat(
      9,
    );
  await put([
    ...Array.from({ length: 26 }, () => p(L)),
    p('Needle is found here.'),
    ...Array.from({ length: 6 }, () => p(L)),
  ]);
  await build();
  await page.click('.ph button:has-text("Edit on this page")');
  await W(1500);
  await K('Control+f');
  await page.fill('input[aria-label="Find"]', 'Needle');
  await K('Enter');
  await W(1500);
  const y = await ev(() => {
    let q = 0;
    __app.view.state.doc.descendants((n, x) => {
      if (n.isText && n.text.includes('Needle')) q = x + 3;
    });
    const s = __app.pages.probe().spot(q);
    if (!s) return null;
    const r = __app.pdf.page(s.page).getBoundingClientRect(),
      z = __app.pdf.size(s.page);
    return Math.round(r.top + (s.y / z.height) * r.height);
  });
  await K('Escape');
  await page.click('.ph button:has-text("Back to the editor")');
  assert.ok(y !== null && y > 150 && y < 1000, `the words are at ${y}, out of sight`);
});
// ---------- footnotes and the pane Navigation ----------
/** Where the marks and the notes of the chapter on screen stand, in points from the top of the first sheet. */
const places = (w = 612, step = 808) =>
  ev(
    ([w, step]) => {
      const d = document.querySelector('.doc').getBoundingClientRect(),
        k = d.width / w,
        y = (v) => (v - d.top) / k,
        on = (q) => [...document.querySelectorAll(q)].filter((e) => e.getClientRects().length),
        page = (v) => Math.floor(v / step);
      const marks = Object.fromEntries(
          on('.doc .fn').map((e) => [e.dataset.num, page(y(e.getClientRects()[0].bottom))]),
        ),
        notes = {},
        foot = [];
      let over = '';
      for (const b of on('.pn-page')) {
        const q = b.getBoundingClientRect();
        foot.push(Math.round((y(q.bottom) % step) * 10) / 10);
        for (const n of b.querySelectorAll('.pnote')) notes[n.querySelector('sup').textContent] = page(y(q.top));
        for (const p of on('.doc > :not(.pn-room)')) {
          const g = document.createRange();
          g.selectNodeContents(p);
          for (const r of g.getClientRects())
            if (r.width > 1 && r.bottom > q.top + 3 && r.top < q.bottom - 1) over = p.textContent.slice(0, 30);
        }
      }
      return { marks, notes, foot, over };
    },
    [w, step],
  );
const together = async (n) => {
  const x = await places();
  assert.equal(Object.keys(x.marks).length, n);
  assert.deepEqual(x.notes, x.marks);
  assert.ok(
    x.foot.every((v) => Math.abs(v - 684) < 1),
    `a page's text ends at 684, the notes at ${x.foot}`,
  );
  assert.equal(x.over, '', 'text under the notes');
  return x;
};
const WORDS = 'The converter keeps the output voltage constant while the load changes. ',
  chapter = (n) =>
    Array.from({ length: n }, (_, i) =>
      p(
        `Paragraph ${i}. ${WORDS.repeat(3 + (i % 5))}`,
        ...(i % 2 ? [fn(`Note ${i}. ${'With more words. '.repeat((i * 3) % 17)}`)] : []),
        ` ${WORDS.repeat(4)}`,
      ),
    ),
  LOOK = { attrs: { layout: { look: 'book' } } };
await step('[BK1] the affiliations of a book stand at the foot of its title page', async () => {
  await put(chapter(1), { ...LOOK, thanks: 'The author is with a university.' });
  await ev(() => __app.view.dispatch(__app.view.state.tr.setSelection(window.TS.create(__app.view.state.doc, 1))));
  await W(200);
  const at = () =>
    ev(() => {
      const d = document.querySelector('.doc').getBoundingClientRect(),
        f = document.querySelector('.pf-thanks').getBoundingClientRect();
      return Math.round(((f.bottom - d.top) / d.width) * 612);
    });
  assert.equal(await at(), 684);
  await tab('Book');
  await btn('Whole book');
  await W(300);
  assert.equal(await at(), 684);
  const gap = await ev(
    () =>
      document.querySelector('.hd1').getBoundingClientRect().top -
      document.querySelector('.pf-thanks').getBoundingClientRect().bottom,
  );
  await btn('One chapter');
  assert.ok(gap > 20, `the first chapter begins ${gap} below the affiliations`);
});
await step('[BK2] footnotes of a book stand at the foot of the page that holds their mark', async () => {
  await put(chapter(36), LOOK);
  await W(600);
  const a = await together(18);
  assert.ok(new Set(Object.values(a.marks)).size > 4, JSON.stringify(a.marks));
  // A change moves marks to other pages, and the notes go along. Taking it back gives the old pages.
  await caret('Paragraph 2.');
  await type(` ${WORDS.repeat(5)}`);
  await W(600);
  await together(18);
  for (let i = 0; i < 9; i++) await K('Control+z');
  await W(600);
  assert.deepEqual(await together(18), a);
  // A click on a note changes it.
  await page.locator('.pnotes .pnote').first().click();
  await page.waitForSelector('dialog textarea, dialog input');
  await K('Control+a');
  await type('Other words.');
  await page.click('dialog .primary');
  await W(600);
  assert.match(await page.locator('.pnotes .pnote').first().textContent(), /^1Other words\.$/);
  await together(18);
});
await step('[BK6] a footnote in a table longer than a page does not stop the app', async () => {
  const cell = (i) => (i === 4 ? [p('Cell', fn('A note in a long table.'))] : `Row ${i}`);
  for (const n of [43, 46, 60]) {
    await put([...chapter(2), table(Array.from({ length: n }, (_, i) => [cell(i), 'B'])), ...chapter(4)], LOOK);
    const t0 = Date.now();
    await W(600);
    const x = await places();
    assert.ok(Date.now() - t0 < 4000, `${n} rows took ${Date.now() - t0} ms`);
    assert.deepEqual(x.notes, x.marks);
    assert.equal(x.over, '', `${n} rows: ${JSON.stringify(x)}`);
    assert.ok(Math.max(...Object.values(x.marks)) < 8, JSON.stringify(x.marks));
  }
});
await step('[BK7] an A4 page of a book is as high as a sheet of A4, and its footnotes stand at its foot', async () => {
  await put(chapter(20), { attrs: { layout: { look: 'book', paper: 'a4' } } });
  await W(600);
  const r = await ev(() => {
    const d = document.querySelector('.doc').getBoundingClientRect(),
      k = d.width / 595.28;
    return {
      pages: (d.height / k + 16) / 857.89,
      feet: [...document.querySelectorAll('.pn-page')].map(
        (e) => (((e.getBoundingClientRect().bottom - d.top) / k) % 857.89) - 708.945,
      ),
    };
  });
  assert.ok(Math.abs(r.pages - Math.round(r.pages)) < 0.01, `${r.pages} sheets`);
  assert.ok(r.feet.length > 3 && r.feet.every((v) => Math.abs(v) < 1), JSON.stringify(r.feet));
  const x = await places(595.28, 857.89);
  assert.deepEqual(x.notes, x.marks);
  assert.equal(x.over, '');
});
await step('[BK8] a footnote in a biography stands on the page of the authors', async () => {
  await put([p('Text.', fn('One.'))], {
    ...LOOK,
    after: [
      {
        type: 'biography',
        attrs: { photo: '' },
        content: [
          { type: 'bio_name', content: [{ type: 'text', text: 'A. Author' }] },
          { type: 'bio_text', content: [{ type: 'text', text: 'writes books' }, fn('About the author.')] },
        ],
      },
    ],
  });
  const now = () => ev(() => [...document.querySelectorAll('.pnotes .pnote')].map((e) => e.textContent).join());
  await W(500);
  assert.equal(await now(), '1One.');
  await tab('Book');
  await btn('Next');
  await W(500);
  assert.equal(await now(), '1About the author.');
});
await step('[BK9] a picture above the footnotes of a book keeps its size', async () => {
  const name = await picture('plot.png', 400, 190);
  for (let n = 10; n < 34; n += 3) {
    await put([p(WORDS.repeat(n), fn('A note of this page.')), fig('fig:a', 'A picture', [name]), ...chapter(2)], LOOK);
    await W(350);
    const r = await ev(() => {
      const r = document.querySelector('.doc .fig img').getBoundingClientRect();
      return [r.width, r.height];
    });
    assert.ok(r[0] > 150 && r[1] > 60, `${n} sentences: ${r}`);
    assert.equal((await places()).over, '');
  }
});
await step('[BK10] a jump into a chapter with many footnotes shows the place', async () => {
  await put([...chapter(30), h('Far Section', 'sec:f', 2), ...chapter(4), h('Second', 'sec:2'), p('Text.')], LOOK);
  await ev(() => document.body.classList.remove('nonav'));
  await caret('Text.');
  await W(300);
  await ev(() => {
    const v = __app.view;
    let q = 0;
    v.state.doc.descendants((n, o) => {
      if (n.textContent === 'Far Section' && n.type.name === 'heading') q = o;
    });
    v.dispatch(v.state.tr.setSelection(window.TS.create(v.state.doc, q + 1)));
    v.nodeDOM(q).scrollIntoView({ block: 'center' });
    v.focus();
  });
  for (const ms of [60, 400]) {
    await W(ms);
    const y = await ev(() => {
      const c = document.querySelector('.canvas').getBoundingClientRect(),
        r = [...document.querySelectorAll('.hd2')].find((e) => e.textContent === 'Far Section').getBoundingClientRect();
      return (r.top - c.top) / c.height;
    });
    assert.ok(y > 0.05 && y < 0.9, `after ${ms} ms the heading stands at ${y} of the window`);
  }
});
await step('[BK11] a long footnote that goes to the next page leaves no big gap behind', async () => {
  await put([p(WORDS.repeat(34)), p(WORDS.repeat(4), fn('Long words. '.repeat(260))), p(WORDS.repeat(20))], LOOK);
  await W(600);
  const x = await places();
  assert.deepEqual(x.notes, x.marks);
  assert.equal(x.over, '');
  for (let n = 26; n < 36; n += 3) {
    await put([p(WORDS.repeat(n)), p(WORDS.repeat(4), fn('Long words. '.repeat(160))), p(WORDS.repeat(20))], LOOK);
    await W(500);
    // The mark is then in the first lines of its page: all lines before it stayed.
    const y = await ev(() => {
      const d = document.querySelector('.doc').getBoundingClientRect(),
        m = document.querySelector('.doc .fn').getBoundingClientRect();
      return ((m.top - d.top) / d.width) * 612;
    });
    assert.ok(y < 800 || y < 808 + 108 + 40, `${n}: the mark stands at ${y - 808} of page 2`);
  }
});
await step('[BK23] many long footnotes on a page do not run over the next page', async () => {
  for (const [a, b] of [
    [15, 15],
    [8, 20],
    [3, 9],
  ]) {
    await put(
      Array.from({ length: 10 }, () => p(WORDS.repeat(a), fn(WORDS.repeat(b)))),
      LOOK,
    );
    await W(700);
    await together(10);
  }
});
await step('[BK3] the pane Navigation shows the title of a book and goes to it', async () => {
  await book();
  const first = page.locator('.outline button').first();
  assert.equal(await first.textContent(), '(book title)');
  await type('Made-up Machines');
  await W(700);
  assert.equal(await first.textContent(), 'Made-up Machines');
  await type(' $x^2$');
  await W(700);
  assert.ok(await first.locator('.katex').count());
  await page.click('.outline button:has-text("Second Chapter")');
  await W(200);
  await first.click();
  await W(200);
  assert.equal(await ev(() => __app.view.state.selection.$from.parent.type.name), 'title');
  assert.ok(await page.isVisible('.pf-title'));
  await page.click('.outline button:has-text("References and author")');
  await W(200);
  assert.ok(await page.isVisible('.bib'));
});
await step('[BK4] the tab Home names the styles of a book as a book does', async () => {
  const styles = () =>
    ev(() =>
      [...document.querySelectorAll('.pane:not([hidden]) .sty')]
        .filter((b) => !b.closest('.group').hidden)
        .map((b) => b.textContent),
    );
  await book();
  await tab('Home');
  assert.ok((await styles()).includes('Chapter'), JSON.stringify(await styles()));
  assert.ok(!(await styles()).includes('I. Section'));
  await put([p('A paper.')]);
  await tab('Home');
  assert.ok((await styles()).includes('I. Section'));
});
await step('[BK5] with the whole book on screen, the footnotes stand at the end of their chapter', async () => {
  await put([...chapter(4), h('Second', 'sec:2'), p('Text.', fn('Last note.'))], LOOK);
  await tab('Book');
  await btn('Whole book');
  await W(400);
  const l = await ev(() =>
    [...document.querySelectorAll('.chnotes')].map((e) => [
      e.checkVisibility(),
      e.textContent,
      e.nextElementSibling?.className ?? '',
    ]),
  );
  await btn('One chapter');
  assert.equal(l.length, 2);
  assert.ok(l.every((x) => x[0]));
  assert.match(l[0][1], /^1Note 1.*2Note 3/);
  assert.match(l[0][2], /hd1/);
  assert.equal(l[1][1], '1Last note.');
});
void picture;
await done();
