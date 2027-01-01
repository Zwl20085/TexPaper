// The preview window for a second screen, in a real browser. node tests/second.mjs [out-dir]
import path from 'node:path';
import { serve, launch, built } from './e2e.mjs';
const out = process.argv[2] || '.',
  s = serve();
const { browser, page, errors } = await launch(s.url);
page.setDefaultTimeout(15000);
await built(page);
let failed = 0;
const ok = (n, v, x = '') => {
  if (!v) failed++;
  console.log(`${v ? 'ok  ' : 'FAIL'} ${n}${v ? '' : ` → ${JSON.stringify(x)}`}`);
};
const W = (t) => page.waitForTimeout(t),
  type = (t) =>
    page.evaluate((x) => {
      const v = __app.view;
      v.dispatch(v.state.tr.insertText(x, 1));
    }, t);
const openIt = async () => {
  const [p] = await Promise.all([page.waitForEvent('popup'), page.click('.ph button:has-text("Second screen")')]);
  p.setDefaultTimeout(15000);
  p.on('pageerror', (e) => errors.push(`preview: ${e.message}`));
  await p.setViewportSize({ width: 1600, height: 900 });
  await p.waitForFunction(() => document.querySelectorAll('.pdfpage canvas').length > 0);
  return p;
};
const ink = (p) =>
  p.evaluate(() => {
    const c = document.querySelector('.pdfpage canvas');
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let h = 0;
    for (let i = 0; i < d.length; i += 4) h = (h * 31 + d[i]) | 0;
    return h;
  });
await page.evaluate(() => {
  const S = __app.schema,
    v = __app.view,
    L =
      'The converter is used in many chargers and it has a high gain with low loss, which is why it is studied here. '.repeat(
        3,
      );
  let at = -1;
  v.state.doc.forEach((n, o) => {
    if (n.type.name === 'bibliography') at = o;
  });
  v.dispatch(
    v.state.tr.insert(
      at,
      Array.from({ length: 70 }, () => S.nodes.paragraph.create(null, S.text(L))),
    ),
  );
});
await page.waitForFunction(() => document.querySelectorAll('.pdfpane .pdfpage').length > 3);
const pages = await page.locator('.pdfpage').count();
const inPaneAt = () => page.evaluate(() => __app.pdf.place().reduce((a, b) => a + b));
{
  // Opened and closed again and again, the pane comes back where somebody was reading.
  await page.evaluate(() => __app.pdf.goTo([2, 0.5]));
  await W(300);
  const was = await inPaneAt(),
    seen = [];
  for (let i = 0; i < 4; i++) {
    const q = await openIt();
    await W(300);
    await q.close();
    await page.waitForSelector('.pdfpane .pdfpage canvas');
    await W(400);
    seen.push(await inPaneAt());
  }
  ok(
    '[WN1] the pane keeps its place while the pages are on the other screen',
    seen.every((x) => Math.abs(x - was) < 0.03),
    [was, seen],
  );
  await page.setViewportSize({ width: 1200, height: 800 });
  await W(500);
  const narrow = await inPaneAt();
  await page.setViewportSize({ width: 1500, height: 950 });
  await W(500);
  ok('[WN2] another width of the window keeps the place in the pane', Math.abs(narrow - was) < 0.03, [was, narrow]);
  // The window gets another width while the pane is away: the pages come back with the new width, before or after the pane has noticed it.
  const back = [];
  for (const width of [1100, 1500, 1150, 1500]) {
    await page.evaluate(() => __app.pdf.goTo([2, 0.5]));
    await W(200);
    const q = await openIt();
    await page.setViewportSize({ width, height: 950 });
    await W(300);
    await q.close();
    await page.waitForSelector('.pdfpane .pdfpage canvas');
    await W(500);
    back.push(await inPaneAt());
  }
  ok(
    '[WN6] another width while the pane is away keeps its place',
    back.every((x) => Math.abs(x - 2.5) < 0.03),
    back,
  );
  // A screen with more dots: the pages are drawn again, as sharp as it can show them. Only the height differs too: a made-up screen tells the page nothing else.
  const cdp = await page.context().newCDPSession(page),
    sharp = () =>
      page.evaluate(() => {
        const h = document.querySelector('.pdfhost').getBoundingClientRect(),
          c = [...document.querySelectorAll('.pdfpane .pdfpage canvas')].find(
            (x) => x.getBoundingClientRect().bottom > h.top,
          );
        return c.width / c.clientWidth;
      });
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: 1500,
    height: 940,
    deviceScaleFactor: 2,
    mobile: false,
  });
  await W(1200);
  const s2 = await sharp();
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: 1500,
    height: 950,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await W(600);
  await cdp.detach();
  ok('[WN3] the pages are sharp after a move to a sharper screen', Math.abs(s2 - 2) < 0.05, s2);
}
{
  // Out of sight, the editor is moved under the cursor on the finished page. Whichever way that view is left, it has to be back in its place.
  await page.click('.tab:text-is("View")');
  await page.click('.pane:not([hidden]) button[aria-label="Navigation"]');
  const view = (x) => page.click(`.pane:not([hidden]) button[aria-label="${x}"]`),
    at = () =>
      page.evaluate(() => {
        const c = document.querySelector('.canvas'),
          r = c.getBoundingClientRect(),
          w = document.querySelector('.work').getBoundingClientRect();
        return [
          c.style.transform,
          r.top - w.top,
          r.left - document.querySelector('.outline').getBoundingClientRect().right,
        ];
      });
  for (const [name, leave] of [
    ['Back to the editor', () => page.click('.ph button:has-text("Back to the editor")')],
    [
      'Second screen',
      async () => {
        const [q] = await Promise.all([page.waitForEvent('popup'), view('Second screen')]);
        await q.waitForSelector('.pdfpage canvas');
        return q;
      },
    ],
    ['LaTeX page', () => view('LaTeX page')],
  ]) {
    await page.click('.ph button:has-text("Edit on this page")');
    await W(600);
    const moved = (await at())[0];
    const q = await leave();
    await W(500);
    const now = await at();
    await page.click('.outline button >> nth=-1');
    await W(300);
    const top = await page.evaluate(() => document.getElementById('app').scrollTop);
    ok(
      `[WN4] the editor is in its place after the finished page was left by ${name}`,
      moved && !now[0] && Math.abs(now[1]) < 1 && Math.abs(now[2]) < 1 && top === 0,
      [moved, now, top],
    );
    await q?.close();
    if (name === 'LaTeX page') await view('LaTeX page');
    await page.waitForSelector('.pdfpane .pdfpage canvas');
  }
  await view('Navigation');
  await W(300);
}
let p = await openIt();
await W(500);
ok('the pane beside the text makes room', !(await page.isVisible('.pdfpane')));
ok('all pages are in the preview', (await p.locator('.pdfpage').count()) === pages, pages);
ok(
  'whole pages, side by side',
  await p.evaluate(() => {
    const [a, b] = [...document.querySelectorAll('.pdfpage')].map((x) => x.getBoundingClientRect()),
      h = document.querySelector('.pv').getBoundingClientRect();
    return a.bottom <= h.bottom && b.top === a.top && b.left > a.left;
  }),
);
ok(
  'name and state',
  /Sample paper/.test(await p.textContent('.pvh b')) && /built in/.test(await p.textContent('.pvs')),
  await p.textContent('.pvh'),
);
await page.bringToFront();
await page.screenshot({ path: path.join(out, 'second-editor.png') });
await p.bringToFront();
await p.screenshot({ path: path.join(out, 'second-preview.png') });
const was = await ink(p);
await type('Fresh words ');
let changed = false;
for (let i = 0; i < 60 && !changed; i++) {
  await W(150);
  changed = (await ink(p)) !== was;
}
ok('typing reaches the preview', changed);
ok(
  'page count without the pane',
  (await page.textContent('.status .build')).startsWith(`${pages} page`),
  await page.textContent('.status .build'),
);
await p.click('button[aria-label="Fit the width of the window"]');
await W(300);
ok('page width', await p.evaluate(() => document.querySelector('.pdfpage').offsetWidth > 1500));
await p.evaluate(() => {
  document.querySelector('.pv').scrollTop = 2600;
});
const at = () =>
  p.evaluate(() => {
    const h = document.querySelector('.pv'),
      l = [...document.querySelectorAll('.pdfpage')],
      y = h.scrollTop,
      i = l.findIndex((x) => x.offsetTop - l[0].offsetTop + x.offsetHeight > y);
    return i + (y - l[i].offsetTop + l[0].offsetTop) / l[i].offsetHeight;
  });
const a1 = await at();
await p.keyboard.press('Control+-');
await W(200);
const a2 = await at();
ok('zoom keeps the place', Math.abs(a1 - a2) < 0.02, [a1, a2]);
await type('More ');
await W(2500);
ok('a new build keeps the place', Math.abs((await at()) - a2) < 0.02, [a2, await at()]);
await p.keyboard.press('Control+0');
await p.click('button[aria-label^="Fit whole"]');
await p.evaluate(() => {
  document.querySelector('.pv').scrollTop = 0;
});
await W(500);
await page.evaluate(() => {
  const v = __app.view,
    S = Object.getPrototypeOf(v.state.selection.constructor);
  v.dispatch(v.state.tr.setSelection(S.near(v.state.doc.resolve(1))));
});
const b = await p.locator('.pdfpage').first().boundingBox();
await p.mouse.dblclick(b.x + b.width * 0.25, b.y + b.height * 0.62);
await W(500);
ok('a double-click finds the words in the editor', (await page.evaluate(() => __app.view.state.selection.from)) > 50);
await page.reload();
await page.waitForSelector('body[data-ready]');
await page.waitForFunction(() => document.body.classList.contains('nopdf'));
await built(page);
await W(800);
await p.waitForFunction(() => /built in/.test(document.querySelector('.pvs').textContent));
ok('a reloaded editor takes its preview back', true);
await page.evaluate(() => {
  const S = __app.schema,
    N = S.nodes,
    t = (x) => S.text(x);
  return __app.setDoc(
    N.doc.create({}, [
      N.title.create(null, t('Other')),
      N.authors.create(),
      N.thanks.create(),
      N.abstract.create(),
      N.keywords.create(),
      N.paragraph.create(null, t('Short.')),
      N.bibliography.create(),
    ]),
  );
});
await p.waitForFunction(
  () => document.querySelector('.pvh b').textContent === 'Test' && document.querySelectorAll('.pdfpage').length === 1,
);
ok('another paper', true);
await page.evaluate(() => {
  const v = __app.view,
    S = __app.schema;
  let at = -1;
  v.state.doc.forEach((n, o) => {
    if (n.type.name === 'bibliography') at = o;
  });
  v.dispatch(v.state.tr.insert(at, S.nodes.raw_block.create({ latex: '\\nosuchthing' })));
});
await p.click('.pvs.bad');
await W(300);
ok(
  'a click on the problem goes to it',
  (await page.evaluate(() => {
    const s = __app.view.state.selection;
    return (
      s.node?.type.name === 'raw_block' ||
      s.$from.nodeBefore?.type.name === 'raw_block' ||
      s.$from.nodeAfter?.type.name === 'raw_block' ||
      s.from
    );
  })) === true,
);
await page.evaluate(() => {
  const S = __app.schema,
    N = S.nodes,
    t = (x) => S.text(x),
    h1 = (id, x) => N.heading.create({ id, level: 1 }, t(x));
  return __app.setDoc(
    N.doc.create({ layout: { look: 'book' } }, [
      N.title.create(null, t('Book')),
      N.authors.create(),
      N.thanks.create(),
      N.abstract.create(),
      N.keywords.create(),
      h1('c1', 'First'),
      N.paragraph.create(null, t('Words of the opening chapter.')),
      h1('c2', 'Second'),
      N.paragraph.create(null, t('Sentence about zebras.')),
      N.bibliography.create(),
    ]),
  );
});
await p.waitForFunction(() => /in this chapter/.test(document.querySelector('.pvs').textContent));
await page.click('.tab:text-is("Book")');
await page.click('.pane:not([hidden]) button[aria-label="Build all pages"]');
await p.waitForFunction(() => /^\d+ pages · /.test(document.querySelector('.pvs').textContent));
await W(500);
const n = await p.locator('.pdfpage').count();
let hit = false;
for (let i = 0; i < n && !hit; i++) {
  const e = p.locator('.pdfpage').nth(i);
  await e.scrollIntoViewIfNeeded();
  await W(150);
  const q = await e.boundingBox();
  for (let y = 0.1; y < 0.5 && !hit; y += 0.015) {
    await p.mouse.dblclick(q.x + q.width * 0.35, q.y + q.height * y);
    await W(60);
    if (await page.evaluate(() => /zebras/.test(__app.view.state.selection.$from.parent.textContent))) {
      hit = true;
    }
  }
}
await W(1500);
ok('a jump into a chapter keeps the whole book', hit && (await p.locator('.pdfpage').count()) === n, [
  hit,
  n,
  await p.locator('.pdfpage').count(),
]);
await page.evaluate(() => {
  const S = __app.schema,
    N = S.nodes;
  return __app.setDoc(
    N.doc.create({}, [
      N.title.create(null, S.text('Other')),
      N.authors.create(),
      N.thanks.create(),
      N.abstract.create(),
      N.keywords.create(),
      N.paragraph.create(null, S.text('Short.')),
      N.bibliography.create(),
    ]),
  );
});
await p.waitForFunction(() => document.querySelectorAll('.pdfpage').length === 1);
await p.close();
await page.waitForSelector('.pdfpane .pdfpage canvas');
await W(300);
ok('closing it brings the pane back with the newest pages', (await page.locator('.pdfpane .pdfpage').count()) === 1);
{
  // A book page wider than its room: the empty margin is out of sight first, and all of the page can be scrolled to.
  await page.setViewportSize({ width: 1150, height: 950 });
  await W(400);
  await page.evaluate(() => {
    const S = __app.schema,
      N = S.nodes;
    return __app.setDoc(
      N.doc.create({ layout: { look: 'book' } }, [
        N.title.create(null, S.text('Book')),
        N.authors.create(),
        N.thanks.create(),
        N.abstract.create(),
        N.keywords.create(),
        N.heading.create({ id: 'c1', level: 1 }, S.text('First')),
        N.paragraph.create(null, S.text('Words of the opening chapter. '.repeat(20))),
        N.bibliography.create(),
      ]),
    );
  });
  const look = () =>
      page.evaluate(() => {
        const c = document.querySelector('.canvas'),
          l = c.getBoundingClientRect().left,
          p = document.querySelector('.pf-title');
        return {
          page: document.querySelector('.page').getBoundingClientRect().left - l,
          text: p.getBoundingClientRect().left - l,
          at: c.scrollLeft,
          more: c.scrollWidth - c.clientWidth,
        };
      }),
    to = (x) => page.evaluate((v) => (document.querySelector('.canvas').scrollLeft = v), x),
    bad = [];
  await W(300);
  const opened = await look();
  await to(opened.at - 30);
  await page.click('.ph button:has-text("Edit on this page")');
  await W(500);
  await page.click('.ph button:has-text("Back to the editor")');
  await W(500);
  const back = await look();
  ok(
    '[WN8] a book that is opened shows its text, and Edit on this page leaves it where it was',
    opened.more > 0 && opened.at > 30 && Math.abs(back.at - opened.at + 30) < 2,
    [opened, back],
  );
  await to(opened.at);
  for (const [width, zooms] of [
    [1150, 0],
    [1500, 4],
    [1150, 0],
  ]) {
    await page.setViewportSize({ width, height: 950 });
    for (let i = 0; i < zooms; i++) await page.click('.status button[aria-label="Zoom in"]');
    await W(400);
    const a = await look();
    await to(0);
    const b = await look();
    await type('x');
    await W(300);
    const c = await look();
    if (!(a.more > 0 && a.text >= 19 && (Math.abs(a.at - a.more / 2) < 2 || a.text < 22) && b.page >= 0 && c.at === 0))
      bad.push([width, a, b, c]);
  }
  ok('[WN7] a wide book page starts with its text in view, and its left side can be scrolled to', !bad.length, bad);
  await page.setViewportSize({ width: 1500, height: 950 });
  for (let i = 0; i < 4; i++) await page.click('.status button[aria-label="Zoom out"]');
  await W(300);
}
await page.click('.tab:text-is("View")');
await page.click('.pane:not([hidden]) button[aria-label="LaTeX page"]');
ok('the pane can be off', !(await page.isVisible('.pdfpane')));
{
  const [q] = await Promise.all([
    page.waitForEvent('popup'),
    page.click('.pane:not([hidden]) button[aria-label="Second screen"]'),
  ]);
  await q.waitForSelector('.pdfpage canvas');
  ok('it opens without the pane', true);
  await q.close();
  await W(1300);
  ok('and the pane stays off then', !(await page.isVisible('.pdfpane')));
  const [r] = await Promise.all([
    page.waitForEvent('popup'),
    page.click('.pane:not([hidden]) button[aria-label="Second screen"]'),
  ]);
  await r.waitForSelector('.pdfpage canvas');
  await Promise.all([r.waitForEvent('close'), page.click('.pane:not([hidden]) button[aria-label="LaTeX page"]')]);
  await page.waitForSelector('.pdfpane .pdfpage canvas');
  ok('LaTeX page brings the pages back', true);
}
p = await openIt();
await Promise.all([p.waitForEvent('close'), page.close()]);
ok('closing the editor closes the preview', true);
ok('no page errors', !errors.filter((e) => !/Compilation failed/.test(e)).length, errors);
await browser.close();
s.close();
process.exit(failed ? 1 : 0);
