// Academic Save: the file name with date, short title, version and initials. node tests/academic.mjs [out-dir]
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
  ok = (t) => console.log(`ok ${t}`),
  d = new Date(),
  two = (n) => String(n).padStart(2, '0'),
  day = two(d.getFullYear() % 100) + two(d.getMonth() + 1) + two(d.getDate());
const at = async () => {
    await fileAt(w, 'academic');
    await w.waitForFunction(() => document.querySelector('.f-academic .hint').textContent);
  },
  val = () =>
    w.evaluate(() =>
      ['.at', '.av', '.aw'].map((c) => {
        const e = document.querySelector(c);
        return e.value ?? e.textContent;
      }),
    ),
  full = () => w.textContent('.afull'),
  text = () => w.evaluate(() => __app.view.state.doc.textContent),
  focus = () => w.evaluate(() => document.activeElement.className || document.activeElement.dataset.act);
const noPicker = () =>
    w.evaluate(() => {
      window.showSaveFilePicker = undefined;
    }),
  save = async () => {
    const [x] = await Promise.all([w.waitForEvent('download'), w.keyboard.press('Enter')]);
    return x;
  };
await noPicker();
const words = await text();
await fileAt(w);
if (out) (await w.waitForTimeout(900), await w.screenshot({ path: path.join(out, 'academic-home.png') }));
assert.deepEqual(await w.$$eval('.fnav [data-go]', (e) => e.map((x) => x.dataset.go).slice(4, 7)), [
  'academic',
  'save',
  'saveas',
]);
assert.match(await w.textContent('.fnav .acad'), /Academic naming pattern/);
await w.keyboard.press('Escape');
ok('it is the first of the save entries, and says what it is');
await at();
assert.deepEqual(await val(), ['', 'v0', '']);
assert.equal(await focus(), 'at');
await w.keyboard.press('Enter');
assert.match(await w.textContent('.f-academic .err'), /short title/);
await w.keyboard.type('PMSM: loss model');
await w.keyboard.press('Enter');
assert.match(await w.textContent('.f-academic .err'), /initials/);
assert.equal(await focus(), 'aw');
await w.keyboard.type('ZWT');
assert.equal(await full(), `${day}-PMSM loss model-v0-ZWT.texpaper`);
if (out) (await w.waitForTimeout(900), await w.screenshot({ path: path.join(out, 'academic-first.png') }));
let f = await save();
assert.equal(f.suggestedFilename(), `${day}-PMSM loss model-v0-ZWT.texpaper`);
const first = readFileSync(await f.path());
await w.waitForFunction((n) => document.querySelector('.name').value === n, `${day}-PMSM loss model-v0-ZWT`);
assert.equal(await text(), words);
ok('the first save asks for the title and the initials, and starts at v0');
await at();
assert.deepEqual(await val(), ['PMSM loss model', 'v1', 'ZWT']);
assert.equal(await focus(), 'primary fsave');
if (out) (await w.waitForTimeout(900), await w.screenshot({ path: path.join(out, 'academic-next.png') }));
f = await save();
assert.equal(f.suggestedFilename(), `${day}-PMSM loss model-v1-ZWT.texpaper`);
ok('the next one needs only Enter');
await w.evaluate(() => {
  __app.view.focus();
});
await w.keyboard.press('Control+z');
await at();
assert.equal((await val())[1], 'v2');
await w.keyboard.press('Escape');
ok('Undo does not take a version back');
await fileAt(w, 'saveas');
await w.fill('.fname', 'For Li');
await Promise.all([w.waitForEvent('download'), w.keyboard.press('Enter')]);
await w.fill('.name', 'For Li');
await w.keyboard.press('Tab');
await at();
assert.deepEqual(await val(), ['PMSM loss model', 'v2', 'ZWT']);
ok('another file name in between changes nothing');
await w.fill('.at', 'Torque ripple');
assert.equal((await val())[1], 'v0');
await w.fill('.at', 'pmsm loss model');
assert.equal((await val())[1], 'v2');
await w.fill('.at', 'Torque ripple');
await w.focus('.at');
f = await save();
assert.equal(f.suggestedFilename(), `${day}-Torque ripple-v0-ZWT.texpaper`);
ok('another title starts at zero');
await at();
assert.equal(await w.locator('.f-academic input').count(), 2);
await w.keyboard.press('Escape');
ok('the version is shown, not typed');
await w.evaluate(() => {
  window.showSaveFilePicker = async (o) => {
    window.asked = o.suggestedName;
    throw new DOMException('no', 'AbortError');
  };
});
await at();
await w.keyboard.press('Enter');
await w.waitForFunction(() => window.asked);
assert.equal(await w.evaluate(() => window.asked), `${day}-Torque ripple-v1-ZWT.texpaper`);
await w.waitForTimeout(300);
await at();
assert.equal((await val())[1], 'v1');
await w.keyboard.press('Escape');
ok('Cancel does not use up a version');
// A co-author on another computer gets the file under any name.
const b = await browser.newContext(),
  y = await b.newPage();
await y.goto(s.url);
await built(y);
await y.evaluate(() => {
  window.showSaveFilePicker = window.showOpenFilePicker = undefined;
});
await fileAt(y, 'open');
const [c] = await Promise.all([y.waitForEvent('filechooser'), y.click('.fs [data-act=browse]')]);
await c.setFiles({ name: 'from mail.texpaper', mimeType: 'application/zip', buffer: first });
await y.waitForFunction(() => document.querySelector('.name').value === 'from mail');
await fileAt(y, 'academic');
await y.waitForFunction(() => document.querySelector('.at').value);
assert.deepEqual(
  await y.evaluate(() =>
    ['.at', '.av', '.aw'].map((c) => {
      const e = document.querySelector(c);
      return e.value ?? e.textContent;
    }),
  ),
  ['PMSM loss model', 'v1', ''],
);
await y.fill('.aw', 'LI');
const [g] = await Promise.all([y.waitForEvent('download'), y.keyboard.press('Enter')]);
assert.equal(g.suggestedFilename(), `${day}-PMSM loss model-v1-LI.texpaper`);
await b.close();
ok('a co-author only gives the initials');
await noPicker();
await fileDo(w, 'New');
await w.waitForTimeout(1200);
await at();
assert.deepEqual(await val(), ['', 'v0', 'ZWT']);
ok('a new paper has no title yet, and the initials stay');
await w.keyboard.press('Escape');
await w.fill('.name', '241103-Old paper-v7-LI (1)');
await w.keyboard.press('Tab');
await at();
assert.deepEqual(await val(), ['Old paper', 'v8', 'ZWT']);
await w.keyboard.press('Escape');
ok('a file that the group named by hand goes on from its number');
assert.deepEqual(errors, []);
await browser.close();
s.close();
process.exit(0);
