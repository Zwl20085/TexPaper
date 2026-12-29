// Drives the built app in Chrome: node tests/e2e.mjs [out-dir]. Run `npm run build` first.
import { createServer } from 'node:http';
import { readFileSync, existsSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';
const main = import.meta.url === `file://${process.argv[1]}`;
export const out = (main && process.argv[2]) || 'test-output';
if (main) mkdirSync(out, { recursive: true });
const dist = path.resolve(import.meta.dirname, '../dist');
export function serve() {
  const T = {
    '.html': 'text/html',
    '.js': 'text/javascript',
    '.mjs': 'text/javascript',
    '.css': 'text/css',
    '.wasm': 'application/wasm',
  };
  const s = createServer((q, r) => {
    const p = path.join(dist, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html'));
    if (!p.startsWith(dist) || !existsSync(p)) return r.writeHead(404).end();
    r.setHeader('content-type', T[path.extname(p)] ?? 'application/octet-stream');
    r.end(readFileSync(p));
  }).listen(0);
  return { url: `http://localhost:${s.address().port}/`, close: () => s.close() };
}
export async function launch(url, args = []) {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME ?? '/usr/bin/google-chrome',
    args: ['--no-sandbox', ...args],
  });
  const page = await browser.newPage({ viewport: { width: 1500, height: 950 }, acceptDownloads: true });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  await page.goto(url);
  await page.waitForSelector('body[data-ready]', { timeout: 20000 });
  return { browser, page, errors };
}
export const built = (page) =>
  page.waitForFunction(
    () => /built in|problem|could not|engine|font/i.test(document.querySelector('.build').textContent),
    null,
    { timeout: 30000 },
  );
export const b64 = (page, expr) =>
  page
    .evaluate(async (x) => {
      const u = new Uint8Array(await (0, eval)(x));
      let s = '';
      for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768));
      return btoa(s);
    }, expr)
    .then((s) => Buffer.from(s, 'base64'));

if (import.meta.url === `file://${process.argv[1]}`) {
  let failed = 0;
  const ok = (name, v, extra = '') => {
    if (!v) failed++;
    console.log(`${v ? 'ok  ' : 'FAIL'} ${name}${extra ? ` (${extra})` : ''}`);
  };
  const s = serve();
  const { browser, page, errors } = await launch(s.url);
  await built(page);
  const doc = (f) => page.evaluate(`(()=>{const v=__app.view,d=v.state.doc;return (${f})})()`);
  const settle = (ms = 60) => page.waitForTimeout(ms);
  // Puts the caret at the end of the paragraph that contains the text.
  const caret = (t) =>
    page.evaluate((t) => {
      const v = __app.view;
      let p = -1;
      v.state.doc.descendants((n, pos) => {
        if (n.isTextblock && n.textContent.includes(t)) p = pos + n.nodeSize - 1;
      });
      const S = v.state.selection.constructor;
      const T = v.state.tr;
      const Sel = Object.getPrototypeOf(S).near ? Object.getPrototypeOf(S) : S;
      v.dispatch(T.setSelection(Sel.near(T.doc.resolve(p), -1)));
      v.focus();
      return p;
    }, t);
  try {
    ok('sample builds', /built in/.test(await page.textContent('.build')), await page.textContent('.build'));
    await caret('Use File, New');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Energy is $E=mc^2$ and "quoted" text -- done.');
    ok(
      'typing, $math$ and smart quotes',
      /“quoted” text/.test(await doc('d.textContent')) &&
        (await doc(
          `(()=>{let m=0;d.descendants(n=>{if(n.type.name==='inline_math'&&n.attrs.latex==='E=mc^2')m++});return m})()`,
        )) === 1,
    );
    await page.keyboard.press('Control+Shift+C');
    await page.keyboard.press('n');
    await page.fill(
      'dialog textarea',
      '@article{new1, author={Zed, Amy}, title={Fresh Result}, journal={IEEE Trans. Test}, year=2024, volume=1}',
    );
    await page.click('dialog .primary');
    await settle();
    ok(
      'BibTeX citation is numbered [4]',
      (await page.evaluate(() => [...document.querySelectorAll('.cite')].at(-1).dataset.num)) === '[4]',
    );
    await caret('This paragraph starts');
    await page.keyboard.press('Control+Shift+C');
    await page.keyboard.press('n');
    await page.click('dialog .picklist label:has-text("Fresh")');
    await page.click('dialog .primary');
    await settle();
    ok(
      'references stay in citation order',
      await page.evaluate(() => {
        const n = [...document.querySelectorAll('.cite')].map((e) => e.dataset.num);
        return n.at(-1) === '[4]' && document.querySelectorAll('.bibitem')[3].textContent.includes('Fresh');
      }),
    );
    await page.keyboard.press('Control+z');
    await settle();
    await caret('Lists work as expected');
    await page.keyboard.press('Control+Shift+E');
    await page.waitForSelector('dialog math-field');
    await page.fill('dialog textarea', 'P = VI');
    await page.click('dialog .primary');
    await settle();
    ok(
      'equations renumber after an insert',
      JSON.stringify(await page.$$eval('.eq', (e) => e.map((x) => x.dataset.num))) === '["(1)","(2)","(3)"]',
    );
    await page.dblclick('.eq >> nth=2');
    await page.waitForSelector('dialog math-field');
    await settle(300);
    await page.keyboard.type('+x');
    await page.keyboard.press('Enter');
    await settle();
    ok(
      'visual equation field edits',
      /x/.test(
        await doc(`(()=>{let l='';d.descendants(n=>{if(n.type.name==='equation')l=n.attrs.latex});return l})()`),
      ),
      await doc(`(()=>{let l='';d.descendants(n=>{if(n.type.name==='equation')l=n.attrs.latex});return l})()`),
    );
    await caret('Use File, New');
    await page.click('.tab:has-text("Insert")');
    await page.click('.pane:not([hidden]) button[aria-label="Table"]');
    await page.click('.tgrid button[aria-label="3 rows, 3 columns"]');
    await settle();
    await page.keyboard.type('My caption');
    await page.keyboard.press('Enter');
    await page.keyboard.type('A');
    await page.keyboard.press('Tab');
    await page.keyboard.type('B');
    await settle();
    ok(
      'table with caption, Enter and Tab',
      await page.evaluate(() => {
        const t = [...document.querySelectorAll('.tb')].at(-1);
        return (
          t.dataset.num === 'II' &&
          t.querySelector('figcaption').textContent === 'My caption' &&
          t.querySelectorAll('th')[1].textContent === 'B'
        );
      }),
    );
    ok('Table tab appears', await page.isVisible('.tab.ctx:has-text("Table")'));
    await caret('Use File, New');
    await page.click('.tab:has-text("References")');
    await page.click('.pane:not([hidden]) button[aria-label="Cross-reference"]');
    await page.click('dialog .pick:has-text("Table II")');
    await settle();
    ok(
      'cross-reference',
      await page.evaluate(() => [...document.querySelectorAll('.xref')].some((e) => e.dataset.num === 'Table II')),
    );
    await page.keyboard.press('Control+f');
    await page.fill('.findbar input[placeholder=Find]', 'figures');
    await page.fill('.findbar input[placeholder="Replace with"]', 'pictures');
    ok('find', /of \d/.test(await page.textContent('.findbar .hint')));
    await page.click('.findbar button:has-text("Replace all")');
    await page.keyboard.press('Escape');
    await page.click('.findbar .x', { timeout: 500 }).catch(() => {});
    ok('replace all', !/figures/i.test(await doc('d.textContent')));
    await page.waitForTimeout(700);
    await built(page);
    await page.waitForFunction(() => !/Building/.test(document.querySelector('.build').textContent));
    ok('edited paper builds', /built in/.test(await page.textContent('.build')), await page.textContent('.build'));
    ok(
      'same source gives the same PDF',
      await page.evaluate(async () => {
        const own = __app.build;
        const w = async () => {
          const k = new Worker('tex/worker.js');
          const c = (m) =>
            new Promise((o) => {
              k.onmessage = (e) => o(e.data);
              k.postMessage(m);
            });
          await c({ cmd: 'init' });
          const a = __app.assets.get('sample-ripple.png');
          const r = await c({
            cmd: 'compile',
            tex: own.tex,
            files: [{ name: 'figures/sample-ripple.png', id: 1, data: a.data }],
          });
          k.terminate();
          return new Uint8Array(r.pdf);
        };
        const a = await w();
        await new Promise((r) => setTimeout(r, 1100));
        const b = await w();
        const c = own.pdf;
        return a.length === b.length && a.length === c.length && a.every((x, i) => x === b[i] && x === c[i]);
      }),
    );
    const before = await page.evaluate(() => __app.toLatex(__app.view.state.doc).tex);
    await page.waitForTimeout(1000);
    await page.reload();
    await page.waitForSelector('body[data-ready]');
    await settle(200);
    ok(
      'paper is still there after a reload',
      (await page.evaluate(() => __app.toLatex(__app.view.state.doc).tex)) === before,
    );
    // LaTeX error: reported, and the next good version builds again.
    await caret('Use File, New');
    await page.keyboard.press('Enter');
    await page.evaluate(() => {
      const v = __app.view,
        S = __app.schema;
      v.dispatch(v.state.tr.replaceSelectionWith(S.nodes.inline_math.create({ latex: '\\nosuch{x}' })));
    });
    await page.waitForFunction(() => /nosuch/.test(document.querySelector('.build').textContent), null, {
      timeout: 8000,
    });
    ok('LaTeX error is explained', true, await page.textContent('.build'));
    await page.keyboard.press('Control+z');
    await page.waitForFunction(() => /built in/.test(document.querySelector('.build').textContent), null, {
      timeout: 8000,
    });
    ok('recovers after the error', true);
    // Speed on a long paper: time from key press to the next painted frame.
    const pages = await page.evaluate(async () => {
      const v = __app.view,
        S = __app.schema,
        d = v.state.doc;
      const mid = [];
      d.forEach((n, _p, i) => {
        if (i > 4 && !['bibliography', 'biography'].includes(n.type.name)) mid.push(n);
      });
      let end = 0;
      d.forEach((n, p) => {
        if (n.type.name === 'bibliography') end = p;
      });
      const para = S.nodes.paragraph.create(
        null,
        S.text(
          'The converter is tested under steady load and the result agrees with the model within the accuracy of the probes. '.repeat(
            5,
          ),
        ),
      );
      const all = [];
      for (let i = 0; i < 12; i++) all.push(...mid, para, para, para);
      v.dispatch(v.state.tr.insert(end, all));
      await new Promise((r) => setTimeout(r, 2500));
      return document.querySelector('.build').textContent;
    });
    await caret('Double-click an equation');
    await page.evaluate(() => {
      window.__lat = [];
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
    });
    for (const ch of 'typing in the middle of a long paper must stay quick while pages rebuild. '.repeat(2)) {
      await page.keyboard.type(ch);
      await page.waitForTimeout(35);
    }
    const lat = (await page.evaluate(() => __lat)).sort((a, b) => a - b);
    const med = lat[lat.length >> 1],
      p95 = lat[Math.floor(lat.length * 0.95)];
    ok(
      'key to screen, long paper',
      p95 < 50 * (Number(process.env.SLOW) || 1),
      `${pages}; median ${med.toFixed(1)} ms, 95% under ${p95.toFixed(1)} ms, worst ${lat.at(-1).toFixed(1)} ms`,
    );
    await page.screenshot({ path: path.join(out, 'long.png') });
    ok('no page errors', !errors.filter((e) => !/Compilation failed/.test(e)).length, errors.join(' | ').slice(0, 300));
  } catch (e) {
    failed++;
    console.log('FAIL', e.message);
    await page.screenshot({ path: path.join(out, 'fail.png') });
  }
  await browser.close();
  s.close();
  process.exit(failed ? 1 : 0);
}
