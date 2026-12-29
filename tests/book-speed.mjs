// Typing in a book of about 400 pages: node tests/book-speed.mjs [out-dir]. Run `npm run build` first.
import path from 'node:path';
import { mkdirSync } from 'node:fs';
import { serve, launch, built } from './e2e.mjs';
const out = process.argv[2] || 'test-output';
mkdirSync(out, { recursive: true });
let failed = 0;
const ok = (name, v, extra = '') => {
  if (!v) failed++;
  console.log(`${v ? 'ok  ' : 'FAIL'} ${name} (${extra})`);
};
const text =
  'The converter keeps the output voltage constant while the load changes, and the controller sets the duty cycle in each switching period. ';
const chapter = (c) =>
  `\\chapter{Chapter Number ${c}}\\label{c${c}}\n` +
  Array.from(
    { length: 12 },
    (_, s) =>
      `\\section{Section ${s}}\\label{s${c}-${s}}\n` +
      Array.from(
        { length: 9 },
        (_, p) =>
          `${text.repeat(5)} See Section~\\ref{s${c}-${s}} and \\cite{r${(c * 7 + s * 3 + p) % 90}} with $x_{${p}}=y$.\\index{topic ${(c * s + p) % 60}} ${text.repeat(3)}\n\n${p % 4 ? '' : `\\begin{equation}\nv_{${p}}=D v_i\n\\label{e${c}-${s}-${p}}\n\\end{equation}\n`}`,
      ).join(''),
  ).join('');
const book = `\\documentclass{book}\n\\begin{document}\n\\title{A Long Book}\\author{A. Author}\n\\maketitle\n${Array.from({ length: 15 }, (_, c) => chapter(c + 1)).join('')}\n\\begin{thebibliography}{90}\n${Array.from({ length: 90 }, (_, i) => `\\bibitem{r${i}} A.~Author, Work number ${i}. Wiley, 2020.\n`).join('')}\\end{thebibliography}\n\\end{document}`;
const s = serve();
const { browser, page, errors } = await launch(s.url);
await built(page);
const idle = async (ms = 700) => {
  await page.waitForTimeout(ms);
  await page.waitForFunction(() => !/Building/.test(document.querySelector('.build').textContent), null, {
    timeout: 100000,
  });
  return page.textContent('.build');
};
const type = async (name, limit) => {
  await page.evaluate(() => {
    const v = __app.view;
    let p = -1,
      seen = 0;
    v.state.doc.descendants((n, pos) => {
      if (n.type.name === 'heading' && n.attrs.level === 1) seen++;
      if (seen === 8 && p < 0 && n.type.name === 'paragraph') p = pos + n.nodeSize - 1;
      return p < 0;
    });
    const S = v.state.selection.constructor;
    const T = v.state.tr;
    v.dispatch(T.setSelection(S.near(T.doc.resolve(p))).scrollIntoView());
    v.focus();
  });
  await page.waitForTimeout(1500);
  await page.evaluate(() => {
    window.__lat = [];
    window.__long = [];
    if (!window.__po) {
      window.__po = new PerformanceObserver((l) => l.getEntries().forEach((e) => __long.push(Math.round(e.duration))));
      __po.observe({ entryTypes: ['longtask'] });
      addEventListener(
        'keydown',
        () => {
          const t = performance.now();
          requestAnimationFrame(() => {
            const c = new MessageChannel();
            c.port1.onmessage = () => __lat.push(performance.now() - t);
            c.port2.postMessage(0);
          });
        },
        true,
      );
    }
  });
  for (const ch of 'typing in a very long book must stay quick. '.repeat(2)) {
    await page.keyboard.type(ch);
    await page.waitForTimeout(35);
  }
  await page.waitForTimeout(1200);
  const [lat, long] = await page.evaluate(() => [__lat.sort((a, b) => a - b), __long]);
  const p95 = lat[Math.floor(lat.length * 0.95)];
  ok(
    name,
    p95 < limit * (Number(process.env.SLOW) || 1),
    `median ${lat[lat.length >> 1].toFixed(1)} ms, 95% under ${p95.toFixed(1)} ms, most ${lat.at(-1).toFixed(0)} ms; long tasks ${long.join(' ') || 'none'}`,
  );
};
try {
  let t = Date.now();
  await page.evaluate((x) => __app.open(new File([x], 'long.tex')), book);
  console.log('opened in', Date.now() - t, 'ms', await idle());
  await type('one chapter on screen', 50);
  console.log('chapter:', await idle());
  await page.click('.tab:has-text("Book")');
  await page.click('.pane:not([hidden]) button[aria-label="Build all pages"]');
  console.log('whole book:', await idle());
  t = Date.now();
  await page.click('.pane:not([hidden]) button[aria-label="Next"]');
  await page.waitForTimeout(0);
  console.log(
    'next chapter shown in',
    await page.evaluate(
      () =>
        new Promise((o) => {
          const t = performance.now();
          requestAnimationFrame(() => setTimeout(() => o(performance.now() - t)));
        }),
    ),
    Date.now() - t,
  );
  await idle();
  t = Date.now();
  await page.click('.pane:not([hidden]) button[aria-label="Whole book"]');
  await page.evaluate(() => new Promise((o) => requestAnimationFrame(() => setTimeout(o))));
  console.log('whole book on screen in', Date.now() - t, 'ms');
  await idle();
  await type('whole book on screen', 50);
  console.log(await idle());
  await page.screenshot({ path: path.join(out, 'book-long.png') });
  ok('no page errors', !errors.length, errors.join(' | ').slice(0, 300));
} catch (e) {
  failed++;
  console.log('FAIL', e.message);
}
await browser.close();
s.close();
process.exit(failed ? 1 : 0);
