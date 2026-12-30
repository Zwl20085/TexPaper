// Editing on the finished pages of a book of 200 pages: node tests/onpage-book.mjs [chapter|whole] [out-dir]. Run `npm run build` first.
import path from 'node:path';
import { serve, launch, built } from './e2e.mjs';
const mode = process.argv[2] === 'whole' ? 'whole' : 'chapter',
  out = process.argv[3];
let failed = 0;
const ok = (n, v, x = '') => {
  if (!v) failed++;
  console.log(`${v ? 'ok  ' : 'FAIL'} ${n} (${typeof x === 'string' ? x : JSON.stringify(x)})`);
};
const words =
  'converter keeps output voltage constant while load changes and controller sets duty cycle switching period loss core copper winding field torque speed rotor flux grid filter inductor capacitor bridge phase shift gain margin sample delay noise sensor estimate model test bench result shows higher lower stable smooth fast slow heat limit'.split(
    ' ',
  );
let seed = 7;
const rnd = (n) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
const say = (n) => {
  const w = Array.from({ length: n }, () => words[rnd(words.length)]).join(' ');
  return w[0].toUpperCase() + w.slice(1) + '. ';
};
const chapter = (c) =>
  `\\chapter{Topic ${c} of the Book}\\label{c${c}}\n` +
  Array.from(
    { length: 12 },
    (_, s) =>
      `\\section{Section ${c}-${s} on ${words[rnd(60)]}}\\label{s${c}-${s}}\n` +
      Array.from(
        { length: 9 },
        (_, p) =>
          `${s === 5 && p === 2 ? `Marker${'abcdefgh'[c - 1]} starts here. ` : ''}${say(12)}${say(18)}${say(15)}${say(22)}See Section~\\ref{s${c}-${s}} and \\cite{r${(c * 7 + s * 3 + p) % 40}} with $x_{${p}}=y$.\\index{topic ${(c * s + p) % 40}} ${say(20)}${say(17)}\n\n${p % 4 ? '' : `\\begin{equation}\nv_{${p}}=D v_i\n\\label{e${c}-${s}-${p}}\n\\end{equation}\n`}`,
      ).join(''),
  ).join('');
const book = `\\documentclass{book}\n\\begin{document}\n\\title{A Long Book}\\author{A. Author}\n\\maketitle\n${Array.from({ length: 8 }, (_, c) => chapter(c + 1)).join('')}\n\\begin{thebibliography}{40}\n${Array.from({ length: 40 }, (_, i) => `\\bibitem{r${i}} A.~Author, Work number ${i}. Wiley, 2020.\n`).join('')}\\end{thebibliography}\n\\end{document}`;
const s = serve();
const { browser, page, errors } = await launch(s.url);
await built(page);
const wait = (ms) => page.waitForTimeout(ms),
  status = () => page.textContent('.build'),
  rest = async (ms = 300) => {
    await wait(ms);
    await page.waitForFunction(() => /built in|problem/.test(document.querySelector('.build').textContent), null, {
      timeout: 60000,
      polling: 100,
    });
  };
await page.evaluate((x) => __app.open(new File([x], 'long.tex')), book);
await wait(700);
await rest(700);
// Into chapter 5, then onto the finished page.
await page.evaluate(() => {
  const v = __app.view;
  let p = -1;
  v.state.doc.descendants((n, q) => {
    if (p < 0 && n.isText && n.text.includes('Markere')) p = q + 5;
  });
  const S = v.state.selection.constructor;
  v.dispatch(v.state.tr.setSelection(S.near(v.state.doc.resolve(p))));
});
await rest(1000);
if (mode === 'whole') {
  await page.click('.tab:has-text("Book")');
  await page.click('.pane:not([hidden]) button[aria-label="Whole book"]');
  await rest(500);
}
console.log(mode, await status());
await page.click('.top .pill:has-text("Track Changes")');
let t = Date.now();
await page.click('.ph button:has-text("Edit on this page")');
await rest(300);
const spot = () =>
  page.evaluate(() => {
    const v = __app.view,
      q = __app.pages.probe(),
      s = q.spot(v.state.selection.head);
    if (!s) return null;
    const r = __app.pdf.page(s.page).getBoundingClientRect(),
      z = __app.pdf.size(s.page);
    return { page: s.page, x: r.left + (s.x / z.width) * r.width, y: r.top + ((s.y - 3) / z.height) * r.height };
  });
const goTo = (w) =>
  page.evaluate((w) => {
    const v = __app.view;
    let p = -1;
    v.state.doc.descendants((n, q) => {
      if (p < 0 && n.isText && n.text.includes(w)) p = q + n.text.indexOf(w) + w.length;
    });
    const S = v.state.selection.constructor;
    const X = Object.getPrototypeOf(S).near ? Object.getPrototypeOf(S) : S;
    v.dispatch(v.state.tr.setSelection(X.near(v.state.doc.resolve(p))));
    v.focus();
    return p;
  }, w);
await goTo('Markere starts');
t = Date.now();
await page.waitForSelector('.pgcaret', { timeout: 20000 });
await wait(300);
let c = await spot();
ok('the page goes to the cursor', c && c.y > 180 && c.y < 930, { ms: Date.now() - t, ...c });
await page.mouse.click(c.x, c.y);
ok(
  'a click on the page finds the word',
  (await page.evaluate(() => {
    const s = __app.view.state;
    return s.doc.textBetween(s.selection.head - 6, s.selection.head);
  })) === 'starts',
);
const cover = await page.evaluate(async () => {
  await __app.pages.probe().full();
  const { map, fold } = __app.pages.probe(),
    have = new Set(map.cells.map((c) => c.pos));
  let all = 0,
    miss = 0;
  map.doc.descendants((n, p) => {
    if (n.isText)
      for (let i = 0; i < n.text.length; i++)
        if (fold(n.text[i])) {
          all++;
          if (!have.has(p + i)) miss++;
        }
  });
  return [miss, all];
});
ok('nearly every letter of the chapter has its place', cover[0] < cover[1] * 0.01, cover);
// One key at a time: the echo, then the page as LaTeX sets it.
const one = [];
for (let i = 0; i < 4; i++) {
  await page.evaluate(() => {
    const k = __app.pages.probe().spot(__app.view.state.selection.head).page,
      b = __app.pdf.canvas(k);
    window.R = null;
    __app.view.dom.addEventListener(
      'keydown',
      () => {
        const t = performance.now();
        let e = 0;
        const f = () => {
          if (!e && document.querySelector('.pgecho')) e = performance.now() - t;
          if (__app.pdf.canvas(k) !== b) window.R = [Math.round(e), Math.round(performance.now() - t)];
          else setTimeout(f, 2);
        };
        f();
      },
      { once: true, capture: true },
    );
  });
  await page.keyboard.type('x');
  await page.waitForFunction(() => window.R, null, { timeout: 15000, polling: 20 });
  one.push(await page.evaluate(() => R));
  await wait(150);
}
const mid = (k) => one.map((x) => x[k]).sort((a, b) => a - b)[2];
ok('a letter shows at once, and the chapter is set again soon', mid(0) < 200 && mid(1) < 2500, one);
if (out) await page.screenshot({ path: path.join(out, `book-${mode}-typing.png`) });
t = Date.now();
const say2 = ' typed at the pace of a quick writer';
await page.keyboard.type(say2, { delay: 60 });
const took = Date.now() - t;
await wait(1500);
ok(
  'steady typing keeps up',
  took < say2.length * 60 * 2.2,
  `${took} ms for ${say2.length} keys, ${say2.length * 60} at best`,
);
// A slow machine may still be setting the chapter; a page that never follows is the fault.
await page.waitForFunction(() => !__app.pages.probe().gap, null, { timeout: 15000, polling: 50 }).catch(() => {});
ok(
  'the page has it',
  await page.evaluate(
    () =>
      !__app.pages.probe().gap &&
      /ins/.test(JSON.stringify(__app.view.state.doc.nodeAt(__app.view.state.selection.$from.before()).toJSON())),
  ),
);
if (mode === 'whole') {
  // A new heading in chapter 5: the contents and the later pages follow after a rest, and the later chapters can be edited all along.
  const later = await page.evaluate(() => __app.pages.parts?.[6]?.page ?? __app.pages.probe().parts[6].page);
  await goTo('Markere starts');
  await page.keyboard.press('End');
  for (let i = 0; i < 3; i++) {
    await page.keyboard.press('Enter');
    await page.keyboard.press('Control+Enter');
  }
  await wait(1800);
  const now = await page.evaluate(() => __app.pages.probe().parts[6].page);
  ok('later chapters move with the pages', now > later, [later, now]);
  await goTo('Markerg starts');
  await wait(1500);
  c = await spot();
  ok('a later chapter is still where it belongs', c && c.page >= now, c);
  await page.keyboard.type('Y');
  await page.waitForFunction(() => /Updating/.test(document.querySelector('.build').textContent), null, {
    timeout: 15000,
  });
  t = Date.now();
  await page.keyboard.type('Z');
  await wait(60);
  ok(
    'typing goes on while the contents are updated',
    !!(await page.$('.pgecho')) || (await page.evaluate(() => !__app.pages.probe().gap)),
  );
  await rest(3500);
  console.log('all pages after', Date.now() - t, 'ms:', await status());
  ok(
    'the whole book is current again',
    await page.evaluate(() => __app.build.tex.includes('YZ') || /Y\}.*Z|YZ/.test(__app.build.tex)),
  );
}
if (out) await page.screenshot({ path: path.join(out, `book-${mode}.png`) });
ok('no errors', !errors.length, errors.slice(0, 3));
await browser.close();
s.close();
process.exit(failed ? 1 : 0);
