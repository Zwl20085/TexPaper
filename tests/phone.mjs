// The website on a phone and a tablet, with taps instead of clicks: node tests/phone.mjs [out-dir]. An iPhone is only imitated: Chrome with a narrow window, no column-wrap, and a keyboard that lies over the page.
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { serve, built } from './e2e.mjs';
const out = process.argv[2] ?? 'test-output/phone';
mkdirSync(out, { recursive: true });
let failed = 0;
const ok = (name, v, extra = '') => {
  if (!v) failed++;
  console.log(`${v ? 'ok  ' : 'FAIL'} ${name}${extra !== '' ? ` (${extra})` : ''}`);
};
const s = serve(),
  browser = await chromium.launch({
    executablePath: process.env.CHROME ?? '/usr/bin/google-chrome',
    args: ['--no-sandbox'],
  });
async function open(width, height, iphone) {
  const c = await browser.newContext({
      viewport: { width, height },
      isMobile: true,
      hasTouch: true,
      deviceScaleFactor: 2,
    }),
    page = await c.newPage();
  page.setDefaultTimeout(8000);
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  if (iphone)
    await page.addInitScript(() => {
      const has = CSS.supports.bind(CSS);
      CSS.supports = (...a) => (/column-wrap/.test(a[0]) ? false : has(...a));
      const v = new EventTarget();
      let less = 0;
      Object.defineProperties(v, {
        height: { get: () => innerHeight - less },
        width: { get: () => innerWidth },
        scale: { value: 1 },
        offsetTop: { value: 0 },
      });
      Object.defineProperty(window, 'visualViewport', { value: v });
      window.keyboard = (px) => {
        less = px;
        v.dispatchEvent(new Event('resize'));
      };
    });
  await page.goto(s.url);
  await page.waitForSelector('body[data-ready]');
  await built(page);
  return page;
}
const box = (p, q) =>
    p.evaluate((q) => {
      const r = [...document.querySelectorAll(q)].find((e) => e.getClientRects().length)?.getBoundingClientRect();
      return r ? { l: r.left, r: r.right, t: r.top, b: r.bottom, w: r.width, h: r.height } : null;
    }, q),
  inside = (b, w, h) => !!b && b.l >= -1 && b.r <= w + 1 && b.t >= -1 && b.b <= h + 1;
const tab = (p, t) => p.locator(`.tab:text-is("${t}")`).tap(),
  shot = (p, n) => p.screenshot({ path: `${out}/${n}.png` });
/** Fingers, as the browser itself reports them. */
const fingers = async (p) => {
  const c = await p.context().newCDPSession(p);
  return (type, ...at) =>
    c.send('Input.dispatchTouchEvent', { type, touchPoints: at.map(([x, y], id) => ({ x, y, id })) });
};
async function phone(name, W, H, iphone) {
  const p = await open(W, H, iphone),
    w = (ms = 250) => p.waitForTimeout(ms);
  await shot(p, `${name}-home`);
  const fit = await p.evaluate(() => {
    const c = document.querySelector('.canvas');
    return [c.scrollWidth - c.clientWidth, document.documentElement.scrollWidth - innerWidth];
  });
  ok(
    `[PH1] ${name}: the text fits the width`,
    fit.every((x) => x <= 1),
    fit,
  );
  ok(
    `${name}: nothing at the top is cut off`,
    inside(await box(p, '.top .pill.flip'), W, H) &&
      inside(await box(p, '.top .pill[title^=Track]'), W, H) &&
      (await box(p, '.name')).w > 60,
  );
  for (const t of ['Home', 'Insert', 'Layout', 'References', 'Review', 'View']) {
    await tab(p, t);
    if (!(await p.isVisible('.rbody'))) await tab(p, t);
    for (const g of await p.locator('.pane:not([hidden]) .group.tight .fold').all()) {
      await g.tap();
      const b = await box(p, '.tight.drop .inner');
      if (!inside(b, W, H))
        ok(`${name}: group ${t}, ${await g.getAttribute('aria-label')} fits`, false, JSON.stringify(b));
      if (t === 'Home' && (await g.getAttribute('aria-label')) === 'Font group') await shot(p, `${name}-font`);
      await p.evaluate(() => dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })));
    }
  }
  ok(`${name}: all folded groups open inside the screen`, true);
  await tab(p, 'Home');
  await tab(p, 'Home');
  ok(`${name}: a second tap on a tab folds the ribbon`, !(await p.isVisible('.rbody')));
  await tab(p, 'Home');
  ok(`${name}: and a third brings it back`, await p.isVisible('.rbody'));
  await p.locator('.doc p', { hasText: 'shows a figure and a table' }).first().tap();
  await p.keyboard.type('Tapped. ');
  ok(`${name}: typing where the finger was`, /Tapped\. /.test(await p.textContent('.doc')));
  // The keyboard comes: on an iPhone over the page, elsewhere the window gets shorter.
  const keys = async (px) => {
    if (iphone) await p.evaluate((x) => window.keyboard(x), px);
    else await p.setViewportSize({ width: W, height: H - px });
    await w(300);
  };
  const last = p.locator('.doc p', { hasText: 'Double-click an equation' }).first();
  await last.scrollIntoViewIfNeeded();
  await last.tap();
  await keys(310);
  const seen = H - 310,
    at = await p.evaluate(() => __app.view.coordsAtPos(__app.view.state.selection.head));
  await shot(p, `${name}-keyboard`);
  ok(
    `[PH2] ${name}: the cursor stays above the keyboard`,
    at.bottom <= seen && at.top > 0,
    `${Math.round(at.bottom)} of ${seen}`,
  );
  ok(
    `${name}: the ribbon makes room for the keyboard`,
    !(await p.isVisible('.rbody')) && (await box(p, '.canvas')).h > seen * 0.6,
    Math.round((await box(p, '.canvas')).h),
  );
  await tab(p, 'Home');
  ok(`${name}: its commands are one tap away`, await p.isVisible('.rbody'));
  await tab(p, 'Home');
  await keys(0);
  await p.evaluate(() => document.activeElement.blur());
  if (!(await p.isVisible('.rbody'))) await tab(p, 'Home');
  await p.locator('.pf-authors').tap();
  await p.waitForSelector('dialog[open]');
  await w();
  await shot(p, `${name}-authors`);
  const wide = () =>
    p.evaluate(() => {
      const m = document.querySelector('dialog[open] .mbody');
      return m.scrollWidth - m.clientWidth;
    });
  ok(
    `${name}: the box for authors fits`,
    inside(await box(p, 'dialog[open]'), W, H) && (await wide()) <= 1,
    await wide(),
  );
  await p.locator('dialog .x').tap();
  await p.locator('.bibitem').first().tap();
  await p.waitForSelector('dialog[open]');
  await w();
  await shot(p, `${name}-reference`);
  /* The fonts of a phone may be wider than those here. */ await p.addStyleTag({
    content: '.mbody * { font-family: "Liberation Mono", monospace !important; }',
  });
  ok(
    `${name}: the box for a reference fits`,
    inside(await box(p, 'dialog[open]'), W, H) && (await wide()) <= 1,
    await wide(),
  );
  await p.locator('dialog .x').tap();
  await tab(p, 'File');
  await w(400);
  await shot(p, `${name}-file`);
  ok(
    `${name}: the File screen names its places`,
    (await p.isVisible('.fnav button:has-text("Open") span')) &&
      (await p.evaluate(() => document.querySelector('.fsheet').scrollWidth <= innerWidth)),
  );
  await p.locator('.fnav button:has-text("Save As")').tap();
  await w();
  await shot(p, `${name}-saveas`);
  await p.locator('.fnav button:has-text("Academic")').tap();
  await w();
  await shot(p, `${name}-academic`);
  ok(
    `${name}: saving fits`,
    await p.evaluate(() => {
      const f = document.querySelector('.fsheet');
      return f.scrollWidth <= f.clientWidth + 1;
    }),
  );
  await p.locator('.fback').tap();
  await w();
  await p.locator('.flip').tap();
  await p.waitForSelector('.pdfpage canvas');
  await w(500);
  await shot(p, `${name}-pages`);
  const pg = await box(p, '.pdfpage');
  ok(`${name}: the finished pages are one tap away`, pg.w > W * 0.85 && pg.r <= W + 1, Math.round(pg.w));
  ok(
    `${name}: and no keyboard comes up for reading`,
    await p.evaluate(() => !document.activeElement.closest?.('.doc')),
  );
  const f = await fingers(p),
    y = H / 2;
  await f('touchStart', [W / 2 - 40, y]);
  await f('touchStart', [W / 2 - 40, y], [W / 2 + 40, y]);
  for (let i = 1; i <= 8; i++) await f('touchMove', [W / 2 - 40 - i * 5, y], [W / 2 + 40 + i * 5, y]);
  await f('touchEnd');
  await w(500);
  const big = await box(p, '.pdfpage');
  await shot(p, `${name}-pinched`);
  ok(`${name}: two fingers enlarge the page`, big.w / pg.w > 1.6 && big.w / pg.w < 2.4, (big.w / pg.w).toFixed(2));
  const top = () => p.evaluate(() => document.querySelector('.pdfhost').scrollTop),
    before = await top(),
    sel = await p.evaluate(() => __app.view.state.selection.head);
  await f('touchStart', [W / 2, y + 100]);
  for (let i = 1; i <= 8; i++) await f('touchMove', [W / 2, y + 100 - i * 20]);
  await f('touchEnd');
  await w(400);
  ok(
    `${name}: a finger scrolls the page and moves no cursor`,
    (await top()) > before + 60 &&
      sel === (await p.evaluate(() => __app.view.state.selection.head)) &&
      (await p.evaluate(() => !document.activeElement.closest?.('.doc'))),
    (await top()) - before,
  );
  await p.touchscreen.tap(W / 2, y);
  await w(300);
  if (await p.$('dialog[open]')) await p.locator('dialog .x').tap();
  ok(
    `${name}: a tap on the page puts the cursor there`,
    sel !== (await p.evaluate(() => __app.view.state.selection.head)),
  );
  await p.locator('.flip').tap();
  await w();
  ok(
    `${name}: and back to the text`,
    await p.evaluate(() => getComputedStyle(document.querySelector('.canvas')).opacity === '1'),
  );
  ok(`${name}: no errors`, !p.errors.length, p.errors.join(' | '));
  await p.context().close();
}
async function tablet() {
  const p = await open(820, 1100, true);
  await shot(p, 'tablet');
  await p.locator('.flip').tap();
  await p.waitForSelector('.pdfpage canvas');
  await p.waitForTimeout(400);
  await shot(p, 'tablet-pages');
  ok('tablet: the finished pages can be seen', (await box(p, '.pdfpage')).w > 600);
  await p.locator('.flip').tap();
  await tab(p, 'File');
  await p.waitForTimeout(300);
  await shot(p, 'tablet-file');
  await p.locator('.fback').tap();
  await p.setViewportSize({ width: 1180, height: 820 });
  await p.waitForTimeout(500);
  ok(
    'tablet on its side: text and pages side by side',
    (await box(p, '.pdfpage'))?.w > 200 && !(await box(p, '.flip')),
  );
  await shot(p, 'tablet-wide');
  ok('tablet: no errors', !p.errors.length, p.errors.join(' | '));
  await p.context().close();
}
async function computer() {
  const c = await browser.newPage({ viewport: { width: 1500, height: 950 } });
  await c.goto(s.url);
  await c.waitForSelector('body[data-ready]');
  await built(c);
  await shot(c, 'computer');
  ok(
    'computer: ribbon and pages as before',
    (await box(c, '.rbody')).h === 92 &&
      !(await box(c, '.flip')) &&
      !!(await box(c, '.ph')) &&
      (await c.evaluate(() => !document.querySelector('.page').classList.contains('web'))),
  );
  await c.close();
}
for (const r of await Promise.allSettled([
  phone('iphone', 390, 760, true),
  phone('android', 360, 740, false),
  tablet(),
  computer(),
]))
  if (r.status === 'rejected') {
    failed++;
    console.log(`FAIL ${r.reason.stack.split('\n').slice(0, 8).join(' ')}`);
  }
await browser.close();
s.close();
console.log(`${failed} failed`);
process.exit(failed ? 1 : 0);
