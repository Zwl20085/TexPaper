// Drives a book in Chrome: node tests/book-e2e.mjs [out-dir]. Run `npm run build` first.
import { fileAt } from './file-menu.mjs';
import JSZip from 'jszip';
import { writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { serve, launch, built, b64 } from './e2e.mjs';
import { BOOK } from './book-sample.mjs';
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
const idle = async () => {
  await page.waitForTimeout(500);
  await page.waitForFunction(() => !/Building/.test(document.querySelector('.build').textContent), null, {
    timeout: 120000,
  });
  await built(page);
  return page.textContent('.build');
};
try {
  await fileAt(page, 'new');
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(out, 'b-file.png') });
  await page.click('.fs [data-act=book]');
  await page.waitForTimeout(600);
  ok('new book opens with the Book tab', await page.isVisible('.tab:has-text("Book")'));
  await page.screenshot({ path: path.join(out, 'b-new.png') });
  ok('new book builds', /built in/.test(await idle()), await page.textContent('.build'));
  const probs = () =>
    page.evaluate(() => {
      const l = (__app.build?.log ?? '').split('\n');
      return l
        .flatMap((x, i) => (/^!|^l\.\d|Overfull|undefined/.test(x) ? [l.slice(i, i + 2).join(' ')] : []))
        .slice(0, 14)
        .join('\n');
    });
  const pdf = async (n) => writeFileSync(path.join(out, n), await b64(page, '__app.build.pdf'));
  console.log(await probs());
  await pdf('b-new.pdf');
  if (failed) throw new Error('the empty book does not build');
  // A small book with everything in it.
  await page.evaluate((t) => __app.open(new File([t], 'book.tex')), BOOK);
  await page.waitForTimeout(500);
  ok('trial book builds one part', /built in/.test(await idle()), await page.textContent('.build'));
  await page.screenshot({ path: path.join(out, 'b-front.png') });
  await page.click('.tab:has-text("Book")');
  const next = '.pane:not([hidden]) button[aria-label="Next"]';
  for (let i = 1; i <= 5; i++) {
    await page.click(next);
    const b = await idle();
    ok(`part ${i} builds`, /built in/.test(b), b);
    console.log(await probs());
    await page.screenshot({ path: path.join(out, `b-ch${i}.png`) });
    await pdf(`b-ch${i}.pdf`);
  }
  await page.click('.pane:not([hidden]) button[aria-label="Build all pages"]');
  ok('whole book builds', /built in/.test(await idle()), await page.textContent('.build'));
  console.log(await probs());
  await pdf('b-all.pdf');
  await page.click('.pane:not([hidden]) button[aria-label="Whole book"]');
  await page.waitForTimeout(500);
  await idle();
  await page.screenshot({ path: path.join(out, 'b-whole.png') });
  // Editing: styles, index, citations, keys that must not reach hidden chapters, saving.
  await page.click('.pane:not([hidden]) button[aria-label="One chapter"]');
  await page.waitForTimeout(300);
  const caret = (t, end = true) =>
    page.evaluate(
      ([t, end]) => {
        const v = __app.view;
        let p = -1;
        v.state.doc.descendants((n, pos) => {
          if (p < 0 && n.isTextblock && n.textContent.includes(t)) p = end ? pos + n.nodeSize - 1 : pos + 1;
        });
        const S = v.state.selection.constructor,
          T = v.state.tr;
        v.dispatch(T.setSelection(S.near(T.doc.resolve(p))));
        v.focus();
      },
      [t, end],
    );
  const text = () => page.evaluate(() => __app.view.state.doc.textContent);
  const kids = () => page.evaluate(() => __app.view.state.doc.childCount);
  await caret('Control', false);
  const n0 = await kids(),
    t0 = await text();
  await page.keyboard.press('Backspace');
  ok('Backspace at a chapter title stays in the chapter', (await kids()) === n0 && (await text()) === t0);
  await caret('Only ');
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Delete');
  const t1 = await text();
  ok(
    'select all and delete keeps the other chapters',
    t1.includes('Introduction to a Rather') && t1.includes('First Proof') && !t1.includes('Only '),
    `${t0.length} to ${t1.length}`,
  );
  await page.keyboard.press('Control+z');
  ok('undo brings the chapter back', (await text()) === t0);
  await caret('Only ');
  await page.keyboard.press('Enter');
  await page.keyboard.type('New Chapter');
  await page.click('.tab:has-text("Book")');
  await page.click('.pane:not([hidden]) .sty.b-h1');
  await page.waitForTimeout(400);
  ok(
    'a paragraph becomes chapter 3',
    (await page.evaluate(() =>
      [...document.querySelectorAll('.hd1')].find((e) => e.textContent.includes('New Chapter'))?.dataset.num.trim(),
    )) === '3',
  );
  await page.screenshot({ path: path.join(out, 'b-edit.png') });
  await page.keyboard.press('Enter');
  await page.keyboard.type('Cites ');
  await page.keyboard.press('Control+Shift+C');
  await page.keyboard.press('n');
  await page.waitForSelector('dialog .picklist');
  await page.screenshot({ path: path.join(out, 'b-cite.png') });
  await page.click('dialog .picklist label:has-text("Book B")');
  await page.click('dialog .primary');
  await page.waitForTimeout(200);
  ok(
    'its first citation is [1]',
    (await page.evaluate(() =>
      [...document.querySelectorAll('.cite')]
        .filter((e) => e.offsetParent)
        .map((e) => e.dataset.num)
        .join(),
    )) === '[1]',
  );
  await page.click('.pane:not([hidden]) button[aria-label="Index entry"]');
  await page.waitForSelector('dialog input, dialog textarea');
  await page.keyboard.type('inverter!three-phase');
  await page.click('dialog .primary');
  await page.waitForTimeout(200);
  ok(
    'index entry',
    (await page.evaluate(() => {
      let k = 0;
      __app.view.state.doc.descendants((n) => {
        if (n.attrs.term === 'inverter!three-phase') k++;
      });
      return k;
    })) === 1,
  );
  ok('edited chapter builds', /built in/.test(await idle()), await page.textContent('.build'));
  console.log(await probs());
  await page.click('.pane:not([hidden]) button[aria-label="Build all pages"]');
  ok('edited book builds', /built in/.test(await idle()), await page.textContent('.build'));
  console.log(await probs());
  await pdf('b-edited.pdf');
  const j0 = await page.evaluate(() => JSON.stringify(__app.view.state.doc.toJSON()));
  await page.waitForTimeout(800);
  await page.reload();
  await page.waitForSelector('body[data-ready]');
  await page.waitForTimeout(400);
  ok(
    'book is still there after a reload',
    (await page.evaluate(() => JSON.stringify(__app.view.state.doc.toJSON()))) === j0,
  );
  ok('Book tab after a reload', await page.isVisible('.tab:has-text("Book")'));
  const word = await b64(
    page,
    '__app.docx().then((r) => { console.log(r.warnings.join("; ")); return r.blob; })',
  ).catch((e) => {
    console.log(e.message.slice(0, 600));
    return Buffer.from('');
  });
  writeFileSync(path.join(out, 'b.docx'), word);
  ok('Word file is made', word.length > 9000, word.length);
  {
    const z = await JSZip.loadAsync(word),
      x = await z.file('word/document.xml').async('string'),
      h = await z.file('word/header_toc.xml').async('string');
    ok(
      'the contents heading cannot list itself',
      /w:val="TOCHeading"\/><\/w:pPr><w:r><w:t[^>]*>Contents</.test(x) &&
        !/w:val="Heading1"(?:(?!<\/w:p>).)*>Contents</.test(x) &&
        /Contents/.test(h) &&
        !/STYLEREF/.test(h) &&
        /rIdHdr_toc"/.test(x),
    );
  }
  ok('no page errors', !errors.length, errors.join(' | ').slice(0, 600));
} catch (e) {
  failed++;
  console.log('FAIL', e.message);
  await page.screenshot({ path: path.join(out, 'b-fail.png') });
}
await browser.close();
s.close();
process.exit(failed ? 1 : 0);
