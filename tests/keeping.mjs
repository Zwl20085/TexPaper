// What stays when the browser's store is full, and how older papers are found. node tests/keeping.mjs [out-dir]
import { fileDo } from './file-menu.mjs';
import assert from 'node:assert/strict';
import path from 'node:path';
import { serve, launch, built } from './e2e.mjs';
const s = serve(),
  { browser, page: w } = await launch(s.url);
w.setDefaultTimeout(15000);
await built(w);
const type = (t) =>
    w.evaluate((x) => {
      const v = __app.view;
      v.dispatch(v.state.tr.insertText(x, 1));
    }, t),
  menu = (n) => fileDo(w, n),
  stored = () => w.waitForFunction(() => document.querySelector('.saved').textContent.startsWith('Saved')),
  text = () => w.evaluate(() => __app.view.state.doc.textContent);
for (let i = 0; i < 11; i++) {
  await menu('New');
  await w.waitForTimeout(80);
  await type(`Paper number ${i} `);
  await stored();
}
await menu('All papers');
await w.locator('.fs .recent').nth(10).waitFor();
assert.equal(await w.locator('.fs .recent').count(), 11);
if (process.argv[2]) await w.screenshot({ path: path.join(process.argv[2], 'papers.png') });
await w.locator('.fs .recent').nth(9).locator('button').first().click();
await w.waitForFunction(() => /Paper number 0/.test(__app.view.state.doc.textContent));
console.log('ok every paper can be reached');
await w.evaluate(() => {
  const p = IDBObjectStore.prototype;
  window.put = p.put;
  p.put = () => {
    throw new DOMException('full', 'QuotaExceededError');
  };
});
await type('Kept? ');
await w.waitForFunction(() => /^Not saved/.test(document.querySelector('.saved').textContent));
await menu('New');
await w.getByRole('button', { name: 'Cancel' }).click();
assert.match(await text(), /^Kept\? Paper number 0/);
if (process.argv[2]) {
  await menu('New');
  await w.screenshot({ path: path.join(process.argv[2], 'full.png') });
  await w.getByRole('button', { name: 'Cancel' }).click();
}
await w.evaluate(() => {
  IDBObjectStore.prototype.put = window.put;
});
await menu('New');
await w.waitForFunction(() => !/Kept/.test(__app.view.state.doc.textContent));
console.log('ok a full store does not lose the paper');
await browser.close();
process.exit(0);
