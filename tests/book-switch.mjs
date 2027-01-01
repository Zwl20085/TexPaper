// A paper becomes a book from the journal list, and goes back: node tests/book-switch.mjs [out-dir]. Run `npm run build` first.
import { fileAt } from './file-menu.mjs';
import path from 'node:path';
import { mkdirSync } from 'node:fs';
import { serve, launch, built } from './e2e.mjs';
const out = process.argv[2] || 'test-output';
mkdirSync(out, { recursive: true });
let failed = 0;
const ok = (name, v, extra = '') => {
  if (!v) failed++;
  console.log(`${v ? 'ok  ' : 'FAIL'} ${name}${extra !== '' ? ` (${extra})` : ''}`);
};
const s = serve();
const { browser, page, errors } = await launch(s.url);
await built(page);
page.setDefaultTimeout(6000);
const idle = async () => {
  await page.waitForTimeout(700);
  await page.waitForFunction(() => !/Building/.test(document.querySelector('.build').textContent), null, {
    timeout: 60000,
  });
  return page.textContent('.build');
};
const tex = () => page.evaluate(() => __app.toLatex(__app.view.state.doc).tex),
  json = () => page.evaluate(() => JSON.stringify(__app.view.state.doc.toJSON())),
  body = async () => JSON.stringify(JSON.parse(await json()).content);
const J = '.pane:not([hidden]) select[aria-label="Journal"]';
const bare = (t) => t.replace(/,?"own":\{.*?\]\}/, '').replace(/% paper-editor: \{\}\n/, ''),
  heads = () => page.evaluate(() => Object.entries(__app.view.state.doc.attrs.layout.own ?? {}));
const pick = async (v) => {
  await page.click('.tab:has-text("Layout")');
  await page.selectOption(J, v);
  await page.waitForTimeout(200);
};
try {
  const j0 = await json(),
    t0 = await tex();
  await pick('book');
  await page.screenshot({ path: path.join(out, 'switch.png') });
  ok('the list shows the book', (await page.inputValue(J)) === 'book');
  ok('Book tab is there', await page.isVisible('.tab:has-text("Book")'));
  ok('content is untouched', (await body()) === JSON.stringify(JSON.parse(j0).content));
  let b = await idle();
  ok('chapter builds', /built in/.test(b), b);
  await page.click('.tab:has-text("Book")');
  await page.click('.pane:not([hidden]) button[aria-label="Build all pages"]');
  b = await idle();
  ok('whole book builds', /built in/.test(b), b);
  ok('sections are chapters', /\\chapter\{/.test(await tex()));
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(200);
  ok('Undo gives the paper back', (await json()) === j0 && (await tex()) === t0);
  ok('Book tab is gone', !(await page.isVisible('.tab:has-text("Book")')));
  for (const from of ['', 'tie', 'tii', 'tpel']) {
    await pick(from);
    const a = await tex(),
      H = await heads();
    await pick('book');
    await pick(from);
    ok(`${from || 'no journal'}, book and back`, bare(await tex()) === bare(a));
    const again = await heads();
    ok(
      '  other choices keep their headers',
      H.every(([k, v]) => JSON.stringify(again.find((x) => x[0] === k)?.[1]) === JSON.stringify(v)),
    );
    b = await idle();
    ok('  builds', /built in/.test(b), b);
  }
  await pick('book');
  await page.evaluate(() => {
    const v = __app.view;
    let p = -1;
    v.state.doc.forEach((n, o) => {
      if (p < 0 && n.type.name === 'heading') p = o;
    });
    v.dispatch(v.state.tr.setNodeAttribute(p, 'style', 'part'));
  });
  ok('a part in the book', /\\part\{/.test(await tex()));
  await pick('tie');
  ok('no part in the paper', !/\\part\{/.test(await tex()));
  {
    const reopen = async () => {
      await page.evaluate(async () => {
        const z = await __app.toZip();
        await __app.open(new File([z], 'a.zip'));
      });
      await page.waitForTimeout(400);
    };
    await reopen();
    await pick('tpel');
    await pick('book');
    ok(
      'the part is back, also after Save, Open and another journal',
      /\\part\{/.test(await tex()) && !/"parts"/.test(await tex()),
    );
    await pick('tie');
  }
  b = await idle();
  ok('  builds', /built in/.test(b), b);
  await pick('book');
  const z0 = await tex();
  await page.evaluate(async () => {
    const z = await __app.toZip();
    await __app.open(new File([z], 'a.zip'));
  });
  await page.waitForTimeout(400);
  ok('saved and opened as a book', (await tex()) === z0);
  await pick('tie');
  b = await idle();
  ok('and still goes back to a journal', /IEEEtran/.test(await tex()) && /built in/.test(b), b);
  {
    await page.evaluate(() => {
      const v = __app.view;
      v.dispatch(
        v.state.tr
          .setDocAttribute('issue', 'VOL. 7, NO. 3, MAY 2026')
          .setDocAttribute('running', 'SMITH et al.: A “TEST” — é {x} % \\\\'),
      );
    });
    await page.evaluate(() => {
      const v = __app.view,
        tr = v.state.tr;
      v.state.doc.descendants((n, o) => {
        if (['figure', 'table_block'].includes(n.type.name)) tr.setNodeAttribute(o, 'wide', true);
      });
      v.dispatch(tr);
    });
    const a = await tex();
    ok('the paper has a wide figure and table', /figure\*/.test(a) && /table\*/.test(a));
    await pick('book');
    await idle();
    await page.click('.tab:has-text("Book")');
    await page.click('.pane:not([hidden]) button[aria-label="Build all pages"]');
    b = await idle();
    ok('  they build in the book', /built in/.test(b), b);
    await page.evaluate(async () => {
      const z = await __app.toZip();
      await __app.open(new File([z], 'a.zip'));
    });
    await page.waitForTimeout(400);
    await pick('tie');
    ok(
      'volume line, running header, wide figure and table survive a saved book',
      bare(await tex()) === bare(a) && /SMITH/.test(a),
    );
    b = await idle();
    ok('  builds', /built in/.test(b), b);
  }
  await pick('book');
  await page.evaluate(() => {
    const v = __app.view;
    let p;
    v.state.doc.descendants((n, o) => {
      if (n.type.name === 'paragraph' && n.textContent.length > 200) p ??= o;
    });
    v.dispatch(v.state.tr.setSelection(v.state.selection.constructor.near(v.state.doc.resolve(p + 1))));
  });
  for (const w of [1280, 1366, 1500, 1920]) {
    await page.setViewportSize({ width: w, height: 800 });
    await page.waitForTimeout(250);
    const r = await page.evaluate(() => {
      const c = document.querySelector('.canvas'),
        v = __app.view,
        p = v.nodeDOM(v.state.selection.$from.before(1)).getBoundingClientRect(),
        q = c.getBoundingClientRect(),
        g = document.querySelector('.page').getBoundingClientRect();
      return [q.left, p.left, p.right, q.left + c.clientWidth, g.width].map(Math.round);
    });
    ok(`lines fit at ${w} px`, r[1] >= r[0] && r[2] <= r[3], r.join(' '));
    if (w === 1366) await page.screenshot({ path: path.join(out, 'switch-1366.png') });
  }
  {
    await page.evaluate(() =>
      __app.open(
        new File(
          [
            '\\documentclass{book}\\begin{document}\\title{T}\\author{A}\\maketitle\n\\part{Basics}\n' +
              'Text under the heading of a part. '.repeat(200) +
              '\n\\chapter{Next}\nHello.\n\\end{document}',
          ],
          'p.tex',
        ),
      ),
    );
    await page.waitForTimeout(600);
    await page.locator('.outline .ol1', { hasText: 'Basics' }).click();
    await page.waitForTimeout(300);
    const r = await page.evaluate(() => {
      const [a, b] = [...document.querySelectorAll('.doc > *')]
        .filter((e) => e.offsetHeight)
        .map((e) => e.getBoundingClientRect());
      return [a.left, b.left, a.bottom, b.top, a.width].map(Math.round);
    });
    ok(
      '[QQ1] text under a part heading stands on the page after it',
      Math.abs(r[0] - r[1]) < 2 && r[3] > r[2] + 200,
      r.join(' '),
    );
  }
  await pick('tie');
  await fileAt(page, 'new');
  await page.screenshot({ path: path.join(out, 'switch-new.png') });
  await page.click('.fs [data-act=book]');
  await page.waitForTimeout(500);
  ok(
    'new book from the File screen',
    (await page.isVisible('.tab:has-text("Book")')) &&
      (await page.evaluate(() => document.querySelector('.page').dataset.look === 'book')),
  );
  b = await idle();
  ok('  builds', /built in/.test(b), b);
  await pick('');
  b = await idle();
  ok(
    'an empty book becomes a paper',
    /IEEEtran/.test(await tex()) && /built in/.test(b),
    b +
      ' ' +
      (await page.evaluate(() =>
        JSON.stringify([__app.view.state.doc.attrs.journal, __app.view.state.doc.attrs.layout]),
      )),
  );
  ok('no page errors', !errors.length, errors.join(' | ').slice(0, 300));
} catch (e) {
  failed++;
  console.log('FAIL', e.message.slice(0, 300));
  await page.screenshot({ path: path.join(out, 'switch-fail.png') });
}
await browser.close();
s.close();
process.exit(failed ? 1 : 0);
