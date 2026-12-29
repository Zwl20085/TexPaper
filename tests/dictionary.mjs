// A word learned in one window counts in the other, and neither window loses the other's words. node tests/dictionary.mjs
import assert from 'node:assert/strict';
import { serve, launch, built } from './e2e.mjs';
const s = serve(),
  { browser } = await launch(s.url),
  c = await browser.newContext({ viewport: { width: 1500, height: 950 } }),
  a = await c.newPage(),
  b = await c.newPage();
for (const p of [a, b]) {
  await p.bringToFront();
  await p.goto(s.url);
  await p.waitForSelector('body[data-ready]');
  await built(p);
}
const marks = (p, w) =>
  p.evaluate((x) => [...document.querySelectorAll('.ProseMirror .typo')].filter((e) => e.textContent === x).length, w);
const until = async (f, m) => {
  for (let i = 0; i < 100; i++) {
    if (await f()) return;
    await a.waitForTimeout(100);
  }
  assert.fail(m);
};
for (const p of [a, b]) {
  await p.bringToFront();
  await p.evaluate(async () => {
    await __app.setDoc(__app.view.state.doc);
    __app.view.dispatch(__app.view.state.tr.insertText('zqone zqtwo ', 1));
  });
  await until(() => marks(p, 'zqone'), 'not marked');
}
const learn = async (p, w) => {
  await p.bringToFront();
  await p.locator('.ProseMirror .typo', { hasText: w }).first().click({ button: 'right' });
  await p.getByText('Add to dictionary').click();
};
await learn(a, 'zqone');
await until(async () => !(await marks(a, 'zqone')) && !(await marks(b, 'zqone')), 'still marked in the other window');
await learn(b, 'zqtwo');
await until(async () => !(await marks(a, 'zqtwo')), 'still marked in the first window');
assert.deepEqual(await a.evaluate(() => JSON.parse(localStorage.getItem('dictionary'))), ['zqone', 'zqtwo']);
console.log('ok a word learned in one window counts in the other');
await browser.close();
s.close?.();
process.exit(0);
