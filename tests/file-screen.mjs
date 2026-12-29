// The File screen: its places, Save As in every type under a new name, and the way back. node tests/file-screen.mjs [out-dir]
import assert from 'node:assert/strict';
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { serve, launch, built } from './e2e.mjs';
import { fileAt, fileDo } from './file-menu.mjs';
const s = serve(),
  { browser, page: w, errors } = await launch(s.url);
w.setDefaultTimeout(15000);
await built(w);
const out = process.argv[2],
  W = (n) => w.waitForTimeout(n),
  ok = (t) => console.log(`ok ${t}`);
const doc = () => w.evaluate(() => __app.view.state.doc.textContent),
  open = () => w.locator('.fs').count(),
  tone = () => w.evaluate(() => document.querySelector('.fs').dataset.tone);
await fileAt(w);
for (const x of ['home', 'new', 'open', 'info', 'saveas', 'about']) {
  await w.click(`.fnav [data-go=${x}]`);
  await W(out ? 800 : 0);
  assert.ok((await w.textContent('.fbody h1')).length);
  assert.equal(await tone(), x === 'saveas' ? 'texpaper' : x);
  if (out) await w.screenshot({ path: path.join(out, `file-${x}.png`) });
}
ok('every place opens');
const before = await doc();
await w.click('.fnav [data-go=home]');
await w.keyboard.type('zz');
await w.keyboard.press('ArrowDown');
assert.equal(await w.evaluate(() => document.activeElement.dataset.go), 'new');
await w.keyboard.press('Control+f');
assert.ok(await w.locator('.findbar').isHidden());
await w.keyboard.press('Escape');
assert.equal(await open(), 0);
assert.equal(await doc(), before);
assert.ok(await w.evaluate(() => __app.view.hasFocus() && !document.getElementById('app').inert));
ok('Escape goes back to the text, and keys do not reach it before');
await w.evaluate(() => {
  window.showSaveFilePicker = async (o) => {
    window.asked = o.suggestedName;
    throw new DOMException('no', 'AbortError');
  };
});
for (const [t, head] of [
  ['pdf', '%PDF'],
  ['docx', 'PK'],
  ['zip', 'PK'],
  ['tex', '\\documentclass'],
]) {
  await fileAt(w, 'saveas');
  await w.click(`.fkind:has([value=${t}])`);
  assert.equal(await tone(), t);
  await w.fill('.fname', 'Second try');
  const [d] = await Promise.all([w.waitForEvent('download', { timeout: 60000 }), w.keyboard.press('Enter')]);
  assert.equal(d.suggestedFilename(), `Second try.${t}`);
  assert.ok(
    readFileSync(await d.path(), 'latin1')
      .slice(0, 4000)
      .includes(head),
    t,
  );
  assert.equal(await open(), 0);
  if (await w.locator('dialog[open]').count()) await w.keyboard.press('Escape');
}
ok('Save As writes each type under the given name');
await fileAt(w, 'saveas');
await w.fill('.fname', 'Third*');
await w.click('.fsave');
await w.waitForFunction(() => window.asked);
assert.equal(await w.evaluate(() => window.asked), 'Third.texpaper');
assert.notEqual(await w.inputValue('.name'), 'Third*');
ok('a TexPaper file asks for its place, and Cancel leaves the paper as it was');
await fileDo(w, 'New');
await W(1200);
await fileAt(w, 'open');
await w.locator('.fs .recent').first().waitFor();
const n = await w.locator('.fs .recent').count();
await w.fill('.ffind', 'nothing like this');
assert.equal(await w.locator('.fs .recent:visible').count(), 0);
await w.fill('.ffind', 'sample');
assert.equal(await w.locator('.fs .recent:visible').count(), 1);
ok('papers are found by name');
await w.hover('.fs .recent:visible');
await w.click('.fs .recent:visible .del');
await w.click('dialog button:has-text("Cancel")');
assert.equal(await w.locator('.fs .recent').count(), n);
await w.click('.fs .recent:visible .del');
await w.click('dialog .primary');
await w.waitForFunction((n) => document.querySelectorAll('.fs .recent').length === n - 1, n);
assert.equal(await open(), 1);
ok('deleting asks, and stays on the screen');
assert.deepEqual(errors, []);
await browser.close();
s.close();
process.exit(0);
