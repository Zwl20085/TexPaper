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
} from './regress-lib.mjs';
const { page } = await start();
const book = async () => {
    await menu('New book');
    await W(300);
  },
  style = async (s) => {
    await tab('Book');
    await page.click(`.sty.b-${s}`);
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
  assert.match(await ev(() => __app.build.tex), /\\item sub\\ixpages/);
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
  await q.evaluate(() => document.querySelectorAll('.pdfpage')[4]?.scrollIntoView());
  await W(400);
  const c = await q.locator('.pdfpage').nth(4).boundingBox();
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
void picture;
await done();
