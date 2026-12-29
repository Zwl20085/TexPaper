// Track Changes in the real window, including a Chinese input method: node tests/track.mjs [out-dir]
import path from 'node:path';
import { serve, launch, built } from './e2e.mjs';
const s = serve();
const { browser, page, errors } = await launch(s.url);
let failed = 0;
const ok = (n, v, x = '') => {
  if (!v) failed++;
  console.log(`${v ? 'ok  ' : 'FAIL'} ${n}${v ? '' : ` → ${JSON.stringify(x)}`}`);
};
const caret = (t, end = true) =>
  page.evaluate(
    ([t, end]) => {
      const v = __app.view;
      let p = -1;
      v.state.doc.descendants((n, pos) => {
        if (n.isText && n.text.includes(t)) p = pos + n.text.indexOf(t) + (end ? t.length : 0);
      });
      const Sel = Object.getPrototypeOf(v.state.selection.constructor);
      v.dispatch(v.state.tr.setSelection(Sel.near(v.state.doc.resolve(p))));
      v.focus();
    },
    [t, end],
  );
const list = () =>
  page.evaluate(() => {
    const o = [];
    __app.view.state.doc.descendants((n) => {
      for (const m of n.marks ?? [])
        if (/ins|del/.test(m.type.name)) o.push(m.type.name + ':' + (n.text ?? n.type.name));
      if (n.attrs.tc) o.push(n.attrs.tc.kind + '#' + n.type.name);
    });
    return o;
  });
const plain = await page.evaluate(() => __app.view.state.doc.textContent);
await page.click('.tab:has-text("Review")');
await page.evaluate(() => localStorage.setItem('author', 'Prof. Li'));
await page.click('.pane:not([hidden]) button[aria-label="Track Changes"]');
await page.waitForTimeout(400);
ok('no question is asked', !(await page.$('dialog[open]')));
ok('tracking is on', await page.isVisible('.status .build:has-text("Track Changes: on")'));
await caret('Double-click an');
await page.keyboard.type(' existing');
ok('typed words are insertions', (await list()).join() === 'ins: existing', await list());
for (let i = 0; i < 8; i++) await page.keyboard.press('Backspace');
await page.keyboard.type('old');
ok('own words really go', (await list()).join() === 'ins: old', await list());
await caret('Double-click');
for (let i = 0; i < 5; i++) await page.keyboard.press('Backspace');
await page.keyboard.type('X');
ok(
  'old words are struck, new ones land before them',
  (await list()).includes('del:click') && (await list()).includes('ins:X'),
  await list(),
);
await page.keyboard.press('Delete');
await page.keyboard.press('Control+Backspace');
console.log('   ', await list());
// Input method: "nihao" composed to 你好.
await caret('Lists work as');
const cdp = await page.context().newCDPSession(page);
for (const t of ['n', 'ni', 'nih', '你好']) {
  await cdp.send('Input.imeSetComposition', { text: t, selectionStart: t.length, selectionEnd: t.length });
  await page.waitForTimeout(30);
}
await cdp.send('Input.insertText', { text: '你好' });
await page.waitForTimeout(60);
ok(
  'Chinese input method',
  (await list()).includes('ins:你好') && !(await list()).some((x) => /ni/.test(x)),
  await list(),
);
await caret('Use File, New');
await page.keyboard.press('Enter');
await page.keyboard.type('A new paragraph.');
await page.waitForTimeout(60);
ok(
  'new paragraph is an insertion',
  (await list()).some((x) => x === 'ins#paragraph'),
  await list(),
);
await page.click('.eq >> nth=0');
await page.keyboard.press('Delete');
ok('deleted equation stays, struck', (await list()).includes('del#equation'), await list());
await caret(' old', false);
await page.keyboard.press('ArrowRight');
await page.waitForTimeout(200);
ok('nothing covers the text', !(await page.$('.chgcard')));
await page.click('.doc ins >> nth=0', { button: 'right' });
ok(
  'right click offers both choices',
  /Accept insertion/.test(await page.textContent('.menu.ctx')) &&
    /Reject insertion/.test(await page.textContent('.menu.ctx')),
  await page.textContent('.menu.ctx'),
);
await page.keyboard.press('Escape');
await page.screenshot({ path: path.join(process.argv[2] || '.', 'track.png') });
await page.waitForTimeout(600);
await built(page);
ok(
  'PDF with markup builds',
  /built in|PDF font/.test(await page.textContent('.build')),
  await page.textContent('.build'),
);
const tex = await page.evaluate(() => __app.toLatex(__app.view.state.doc).tex);
await page.evaluate((t) => {
  void __app.open(new File([t], 'a.tex'));
}, tex);
await page.waitForTimeout(600);
if (await page.$('dialog[open]')) await page.click('dialog .primary');
await page.waitForTimeout(500);
ok('changes survive save and open', (await page.evaluate(() => __app.toLatex(__app.view.state.doc).tex)) === tex);
ok('tracking is still on', await page.isVisible('.status .build:has-text("Track Changes: on")'));
await page.click('button[aria-label="Reject all"]');
await page.click('dialog .primary');
await page.waitForTimeout(80);
ok(
  'reject all gives the paper back',
  (await page.evaluate(() => __app.view.state.doc.textContent)) === plain,
  await list(),
);
await page.keyboard.press('Control+z');
ok('undo brings the changes back', (await list()).length > 5);
await page.click('button[aria-label="Accept all"]');
await page.click('dialog .primary');
await page.waitForTimeout(80);
ok(
  'accept all leaves no marks',
  !(await list()).length && /你好/.test(await page.evaluate(() => __app.view.state.doc.textContent)),
  await list(),
);
ok('no page errors', !errors.length, errors);
await browser.close();
s.close();
process.exit(failed ? 1 : 0);
