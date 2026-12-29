// Editing on the finished LaTeX page: node tests/onpage.mjs [out-dir]. Run `npm run build` first.
import path from 'node:path';
import { serve, launch, built } from './e2e.mjs';
const s = serve();
const { browser, page, errors } = await launch(s.url);
let failed = 0;
const ok = (n, v, x = '') => {
  if (!v) failed++;
  console.log(`${v ? 'ok  ' : 'FAIL'} ${n}${v ? '' : ` → ${JSON.stringify(x)}`}`);
};
const shot = (n) => (process.argv[2] ? page.screenshot({ path: path.join(process.argv[2], `${n}.png`) }) : null);
const wait = (ms) => page.waitForTimeout(ms);
/** The point on the screen where a word of the paper is printed; scrolls there first. */
const find = async (w, end = true, block = '') => {
  const f = () =>
    page.evaluate(
      ([w, end, block]) => {
        const v = __app.view;
        let p = -1;
        v.state.doc.descendants((n, q, up) => {
          if (
            p < 0 &&
            n.isText &&
            n.text.includes(w) &&
            (!block || up.type.name === block || v.state.doc.resolve(q).node(1)?.type.name === block)
          )
            p = q + n.text.indexOf(w) + (end ? w.length : 0);
        });
        const c = p >= 0 && __app.pages.probe().spot(p);
        if (!c) return { p };
        const el = __app.pdf.page(c.page),
          z = __app.pdf.size(c.page),
          h = __app.pdf.host;
        h.scrollTop +=
          el.getBoundingClientRect().top - h.getBoundingClientRect().top + (c.y / z.height) * el.offsetHeight - 300;
        const r = el.getBoundingClientRect();
        return { p, x: r.left + (c.x / z.width) * r.width, y: r.top + ((c.y - 3) / z.height) * r.height };
      },
      [w, end, block],
    );
  await f();
  await wait(350);
  return f();
};
const head = () => page.evaluate(() => __app.view.state.selection.head),
  sel = () =>
    page.evaluate(() => {
      const s = __app.view.state;
      return s.doc.textBetween(s.selection.from, s.selection.to, '|', '*');
    });
const text = () => page.evaluate(() => __app.view.state.doc.textContent),
  marks = () =>
    page.evaluate(() => {
      const o = [];
      __app.view.state.doc.descendants((n) => {
        for (const m of n.marks ?? [])
          if (/ins|del/.test(m.type.name)) o.push(`${m.type.name}:${n.text ?? n.type.name}`);
        if (n.attrs.tc) o.push(`${n.attrs.tc.kind}#${n.type.name}`);
      });
      return o;
    });
/** Everything printed, with its place, to compare two builds. */
const ink = () =>
  page.evaluate(() =>
    JSON.stringify(
      [...__app.pages.probe().map.ink.values()].map((l) =>
        l.map((g) => [g.c, Math.round(g.x0 * 10), Math.round(g.y * 10)]),
      ),
    ),
  );
await built(page);
await wait(600);

let c = await find('Lists work as');
await page.mouse.click(c.x, c.y);
ok('a click beside the editor puts the cursor there', (await head()) === c.p, [await head(), c.p]);
ok('the page shows it', !!(await page.$('.pgcaret')));
await page.keyboard.type(' well');
await wait(30);
ok('typed letters are on the page at once', /Lists work as well/.test(await text()) && !!(await page.$('.pgecho')));
await page
  .waitForFunction(() => !document.querySelector('.pgecho') && __app.build.tex.includes('Lists work as well'), null, {
    timeout: 5000,
  })
  .catch(() => {});
ok(
  'then LaTeX has set them',
  !(await page.$('.pgecho')) && (await page.evaluate(() => __app.build.tex.includes('Lists work as well'))),
);
for (let i = 0; i < 5; i++) await page.keyboard.press('Backspace');
const plain = await text();

await page.click('.top .pill:has-text("Track Changes")');
await page.click('.ph button:has-text("Edit on this page")');
await wait(1500);
ok(
  'the page has the window',
  await page.evaluate(() => document.querySelector('.pdfpane').offsetWidth > innerWidth * 0.95),
);
const cover = await page.evaluate(async () => {
  await __app.pages.probe().full();
  const { map, fold } = __app.pages.probe(),
    have = new Set(map.cells.map((c) => c.pos));
  let all = 0,
    miss = 0;
  __app.view.state.doc.descendants((n, p) => {
    if (n.isText)
      for (let i = 0; i < n.text.length; i++)
        if (fold(n.text[i])) {
          all++;
          if (!have.has(p + i)) miss++;
        }
  });
  return [miss, all];
});
ok('nearly every letter has its place', cover[0] <= cover[1] * 0.002, cover);
c = await find('Lists work as');
await page.mouse.dblclick(c.x - 6, c.y);
ok('double-click takes the word', (await sel()) === 'as', await sel());
await page.keyboard.type('like');
await wait(40);
ok(
  'replaced: old word struck, new one inserted',
  (await marks()).join() === 'del:as,ins:like' || (await marks()).join() === 'ins:like,del:as',
  await marks(),
);
await shot('typed');
await wait(1000);
await shot('set');
// An input method composes in the hidden editor; its window follows the cursor on the page.
const cdp = await page.context().newCDPSession(page);
for (const t of ['n', 'ni', '你好']) {
  await cdp.send('Input.imeSetComposition', { text: t, selectionStart: t.length, selectionEnd: t.length });
  await wait(40);
}
const off = await page.evaluate(() => {
  const v = __app.view,
    a = v.coordsAtPos(v.state.selection.head),
    b = document.querySelector('.pgcaret')?.getBoundingClientRect();
  return b && [a.left - b.left, a.bottom - b.bottom].map(Math.abs);
});
ok('the input method opens at the cursor', off && Math.max(...off) < 25, off);
await cdp.send('Input.insertText', { text: '你好' });
await wait(80);
ok(
  'Chinese goes in as an insertion',
  (await marks()).some((x) => /ins:.*你好/.test(x)),
  await marks(),
);
// Chinese is printed, stays in its paragraph, and long text wraps inside the column before LaTeX has set it.
await page.keyboard.type('我们提出了一种新的控制方法，可以在负载突变时保持输出电压稳定。 and more', { delay: 5 });
await wait(40);
const wide = await page.evaluate(() => {
  const p = document.querySelector('.pgecho')?.getBoundingClientRect(),
    q = __app.pdf.page(0).getBoundingClientRect();
  return p && [(p.right - q.left) / q.width, p.height / q.height];
});
ok('new letters stay in their column', wide && wide[0] < 0.505 && wide[1] > 0.03, wide);
await page
  .waitForFunction(() => !document.querySelector('.pgecho') && __app.build.tex.includes('控制方法，'), null, {
    timeout: 8000,
  })
  .catch(() => {});
const zh = await page.evaluate(() => {
  const g = [...__app.pages.probe().map.ink.values()].flat(),
    a = g.findIndex((x) => x.c === '提'),
    w = g.slice(0, a).findLast((x) => x.c === 'k');
  return [
    g
      .filter((x) => /\p{Script=Han}/u.test(x.c))
      .map((x) => x.c)
      .join(''),
    g.some((x) => x.c === '?'),
    Math.abs(g[a]?.y - w?.y) < 4,
    document.querySelector('.build').textContent,
  ];
});
ok('LaTeX prints Chinese in the same line', /我们提出了一种新的控制方法/.test(zh[0]) && !zh[1] && zh[2], zh);
c = await find('Lists work');
await page.mouse.click(c.x, c.y);
await page.keyboard.press('End');
const end = await head();
await page.keyboard.press('Home');
const home = await head();
ok('Home and End follow the printed line', home < c.p && end > c.p && end - home < 90, [home, c.p, end]);
await page.keyboard.press('ArrowDown');
const down = await head();
await page.keyboard.press('ArrowUp');
ok('Down and Up go line by line', down > end - 1 && Math.abs((await head()) - home) < 3, [home, down, await head()]);
await page.mouse.move(c.x - 30, c.y);
await page.mouse.down();
await page.mouse.move(c.x + 60, c.y, { steps: 4 });
await page.mouse.up();
ok('dragging selects', (await sel()).length > 5 && !!(await page.$('.pgsel')), await sel());
await page.keyboard.press('ArrowRight');
await page.keyboard.press('End');
await page.keyboard.press('Enter');
await page.keyboard.type('A new paragraph.');
await wait(1000);
c = await find('A new paragraph');
ok(
  'Enter makes a paragraph, printed on its own line',
  !!c.x && (await marks()).some((x) => /ins#paragraph/.test(x)),
  await marks(),
);
// Things that are one piece.
const eq = async (t) =>
  page.evaluate(async (t) => {
    const { map } = __app.pages.probe();
    let p = -1;
    __app.view.state.doc.descendants((n, q) => {
      if (p < 0 && n.type.name === t) p = q;
    });
    const c = map.cells.find((x) => x.pos === p && x.atom) ?? map.pictures.find((x) => x.pos === p);
    if (!c) return null;
    const y = c.y ?? (c.y0 + c.y1) / 2,
      el = __app.pdf.page(c.page),
      z = __app.pdf.size(c.page),
      h = __app.pdf.host;
    h.scrollTop +=
      el.getBoundingClientRect().top - h.getBoundingClientRect().top + (y / z.height) * el.offsetHeight - 300;
    await new Promise((r) => setTimeout(r, 300));
    const r = el.getBoundingClientRect();
    return {
      x: r.left + ((c.x0 + c.x1) / 2 / z.width) * r.width,
      y: r.top + ((y - (c.y ? 2 : 0)) / z.height) * r.height,
    };
  }, t);
await wait(1500);
for (const t of ['equation', 'figure', 'citation']) {
  const q = await eq(t);
  if (!q) {
    ok(`${t} is found on the page`, false);
    continue;
  }
  await page.mouse.click(q.x, q.y);
  await page.waitForSelector('.pgnode', { timeout: 1000 }).catch(() => {});
  ok(
    `a click takes the whole ${t}`,
    (await page.evaluate(() => __app.view.state.selection.node?.type.name)) === t && !!(await page.$('.pgnode')),
    [
      q,
      await page.evaluate(({ x, y }) => {
        const s = __app.view.state.selection,
          e = document.elementFromPoint(x, y);
        return [
          s.constructor.name,
          s.from,
          s.to,
          s.$from.parent.type.name,
          e?.className,
          e?.tagName,
          __app.pages.posAt(x, y),
          !!document.querySelector('.pgnode'),
        ];
      }, q),
    ],
  );
}
{
  const q = await eq('equation');
  await page.mouse.dblclick(q.x, q.y);
  await page.waitForSelector('dialog textarea', { timeout: 5000 }).then(
    () => ok('double-click opens the equation', true),
    () => ok('double-click opens the equation', false),
  );
  await page.keyboard.press('Escape');
  await wait(200);
  if (await page.$('dialog[open]')) await page.click('dialog button:has-text("Cancel")');
}
const word = await page.evaluate(() => {
  let w = '';
  __app.view.state.doc.descendants((n, p) => {
    if (!w && n.type.name === 'table_cell' && n.textContent.length > 2) w = n.textContent;
  });
  return w;
});
c = await find(word, true, 'table_block');
await page.mouse.click(c.x - 1, c.y);
await page.keyboard.type('9');
await wait(700);
ok('a table cell takes text', (await marks()).includes('ins:9'), [word, await marks()]);
await page.mouse.click(c.x, c.y, { button: 'right' });
ok(
  'right click offers accept and reject',
  /Accept insertion/.test(await page.textContent('.menu.ctx').catch(() => '')),
  await page.textContent('.menu.ctx').catch(() => ''),
);
await page.keyboard.press('Escape');
await shot('table');
// Both ways of building give the same page.
await page.keyboard.type('8');
await wait(700);
const fast = [
  await page.evaluate(() =>
    __app.pages
      .probe()
      .full()
      .then(() => __app.build.quick),
  ),
  await ink(),
];
await wait(1500);
const slow = await page.evaluate(() => __app.build.quick);
await page.evaluate(() => {
  const doc = __app.view.state.doc;
  return __app.pdf
    .show(__app.build.pdf, {
      doc,
      scope: { final: false },
      parts: [{ from: 0, to: doc.content.size, page: 0, count: -1 }],
    })
    .then(() => __app.pages.probe().full());
});
ok(
  'the quick build prints the same as the ordinary one',
  fast[0] === true && slow === false && (await ink()) === fast[1],
  [fast[0], slow],
);
await page.click('.ph button:has-text("Back to the editor")');
await page.click('.tab:has-text("Review")');
await page.click('button[aria-label="Reject all"]');
await page.click('dialog .primary');
await wait(100);
ok('reject all gives the paper back', (await text()) === plain);
ok('no errors', !errors.length, errors);
await browser.close();
s.close();
console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
