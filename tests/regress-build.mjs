// Building a book while something else is being built: the finished book must not be swapped for one chapter. node tests/regress-build.mjs <folder> [part of a name]
import { readFileSync } from 'node:fs';
import JSZip from 'jszip';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { run } from './cases/run.mjs';
import { BOOK } from './book-sample.mjs';
const text = (h) => h.page.textContent('.build');
/** The sample book with the cursor in its second chapter, shown by itself. LaTeX takes `ms` longer for each build, as with a long book, and window.sent counts the builds. */
const slow = (h, ms) =>
  h.page.evaluate((ms) => {
    window.sent = 0;
    const f = (window.post ??= Worker.prototype.postMessage);
    Worker.prototype.postMessage = function (m, ...a) {
      if (m?.cmd !== 'compile') return f.call(this, m, ...a);
      window.sent++;
      setTimeout(() => f.call(this, m, ...a), ms);
    };
  }, ms);
const start = async (h, ms) => {
  await slow(h, ms);
  await h.page.evaluate((b) => __app.open(new File([b], 'b.tex')), BOOK);
  await h.page.evaluate(() => {
    const v = __app.view,
      S = Object.getPrototypeOf(v.state.selection.constructor);
    let r = 0;
    v.state.doc.descendants((n, o) => {
      if (n.type.name === 'footnote' && /second chapter/.test(n.attrs.text)) r = o;
    });
    v.dispatch(v.state.tr.setSelection(S.near(v.state.doc.resolve(r))));
    v.focus();
  });
  await h.page.waitForFunction(() => /in this chapter/.test(document.querySelector('.build').textContent), null, {
    timeout: 20000,
  });
};
const PAPER =
  '\\documentclass[journal]{IEEEtran}\\begin{document}\\title{T}\\maketitle\n\\section{One}\nOwn words.\n\n\\begin{picture}(50,20)\\put(0,0){\\line(1,0){50}}\\end{picture}\n\nOther words.\n\n\\begin{picture}(70,20)\\put(0,0){\\line(1,0){70}}\\end{picture}\n\\end{document}';
const typeOn = (h) => async () => {
  await h.page.evaluate(() => __app.view.focus());
  await h.page.keyboard.type('abcdef', { delay: 600 });
};
const pdf = async (h, then, what = 'PDF') => {
  const d = h.page.waitForEvent('download', { timeout: 25000 });
  await h.page.locator('.pill.quick', { hasText: what }).click();
  await then?.();
  return readFileSync(await (await d).path());
};
await run({
  '[BP1] Build all pages, pressed while the page numbers are being counted, keeps the whole book in view': async (
    h,
  ) => {
    await start(h, 500);
    const n = await h.page.evaluate(() => window.sent);
    await h.page.waitForFunction((n) => window.sent > n, n, { timeout: 15000, polling: 20 });
    await h.page.click('.tab:text-is("Book")');
    await h.page.click('.pane:not([hidden]) button[aria-label="Build all pages"]');
    await h.page.waitForFunction(() => /pages · built in/.test(document.querySelector('.build').textContent), null, {
      timeout: 20000,
    });
    await h.wait(3000);
    const t = await text(h);
    return !/in this chapter|Building/.test(t) || t;
  },
  '[BP2] the PDF of a book holds every chapter, also when the author types on while it is made': async (h) => {
    await start(h, 2500);
    await h.wait(9000); // the page numbers are counted by now
    await h.type('x');
    await h.wait(700);
    const { length: typed } = await pdf(h, async () => {
      await h.page.evaluate(() => __app.view.focus());
      await h.page.keyboard.type(' and more words', { delay: 60 });
    });
    await h.wait(6000);
    const { length: all } = await pdf(h);
    return Math.abs(typed - all) < all / 10 || { all, typed };
  },
  '[BP3] the PDF of a paper holds the words typed before the click, also when the author types on': async (h) => {
    await h.page.evaluate((b) => __app.open(new File([b], 'a.tex')), PAPER);
    await slow(h, 2500);
    await h.wait(6000);
    await h.endOf('Own words');
    await h.type(' Zebra.');
    await h.wait(700);
    const d = await getDocument({ data: new Uint8Array(await pdf(h, typeOn(h))) }).promise,
      t = (await (await d.getPage(1)).getTextContent()).items.map((x) => x.str).join('');
    return /Zebra/.test(t) || t;
  },
  '[BP4] a Word file keeps the pictures of LaTeX code when the author types on while it is made': async (h) => {
    await h.page.evaluate((b) => __app.open(new File([b], 'a.tex')), PAPER);
    await slow(h, 2000);
    await h.wait(6000);
    await h.endOf('Own words');
    const z = await JSZip.loadAsync(await pdf(h, typeOn(h), 'Word')),
      n = Object.keys(z.files).filter((x) => /media\/\w/.test(x));
    return n.length === 2 || n;
  },
});
