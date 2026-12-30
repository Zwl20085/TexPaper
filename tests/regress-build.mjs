// Building a book while something else is being built: the finished book must not be swapped for one chapter. node tests/regress-build.mjs <folder> [part of a name]
import { readFileSync } from 'node:fs';
import { run } from './cases/run.mjs';
import { BOOK } from './book-sample.mjs';
const text = (h) => h.page.textContent('.build');
/** The sample book with the cursor in its second chapter, shown by itself. LaTeX takes `ms` longer for each build, as with a long book, and window.sent counts the builds. */
const start = async (h, ms) => {
  await h.page.evaluate((ms) => {
    window.sent = 0;
    const f = (window.post ??= Worker.prototype.postMessage);
    Worker.prototype.postMessage = function (m, ...a) {
      if (m?.cmd !== 'compile') return f.call(this, m, ...a);
      window.sent++;
      setTimeout(() => f.call(this, m, ...a), ms);
    };
  }, ms);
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
const pdf = async (h, then) => {
  const d = h.page.waitForEvent('download', { timeout: 25000 });
  await h.page.locator('.pill.quick', { hasText: 'PDF' }).click();
  await then?.();
  return readFileSync(await (await d).path()).length;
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
    const typed = await pdf(h, async () => {
      await h.page.evaluate(() => __app.view.focus());
      await h.page.keyboard.type(' and more words', { delay: 60 });
    });
    await h.wait(6000);
    const all = await pdf(h);
    return Math.abs(typed - all) < all / 10 || { all, typed };
  },
});
