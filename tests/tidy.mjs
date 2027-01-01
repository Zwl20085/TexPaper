// Old versions of a paper in one file, on the website. node tests/tidy.mjs [out-dir]
import assert from 'node:assert/strict';
import path from 'node:path';
import { mkdtempSync, readFileSync, statSync } from 'node:fs';
import os from 'node:os';
import { serve, launch, built } from './e2e.mjs';
import { fileAt, fileDo } from './file-menu.mjs';
const s = serve(),
  { browser, page: w, errors } = await launch(s.url);
w.setDefaultTimeout(15000);
await built(w);
const out = process.argv[2],
  dir = mkdtempSync(path.join(os.tmpdir(), 'tidy-')),
  ok = (t) => console.log(`ok ${t}`),
  W = (n) => w.waitForTimeout(n);
const shot = async (n) => {
    if (out) await w.screenshot({ path: path.join(out, `${n}.png`) });
  },
  text = () => w.evaluate(() => __app.view.state.doc.textContent);
await w.evaluate(() => {
  window.showSaveFilePicker = window.showOpenFilePicker = undefined;
});
await fileDo(w, 'New');
await W(800);
/** A picture of noise, so that it cannot be packed smaller. */
const picture = (name, seed) =>
  w.evaluate(
    async ([name, seed]) => {
      const c = new OffscreenCanvas(500, 500),
        g = c.getContext('2d'),
        d = g.createImageData(500, 500);
      let x = seed;
      for (let i = 0; i < d.data.length; i++) {
        x = (Math.imul(x, 1103515245) + 12345) & 0x7fffffff;
        d.data[i] = i % 4 === 3 ? 255 : (x >> 16) & 255;
      }
      g.putImageData(d, 0, 0);
      const n = await __app.assets.add(await c.convertToBlob({ type: 'image/png' }), name),
        v = __app.view,
        N = __app.schema.nodes;
      let at = 0;
      v.state.doc.forEach((k, p) => {
        if (k.type.name === 'bibliography') at = p;
      });
      v.dispatch(
        v.state.tr.insert(
          at,
          N.figure.create(
            { id: `fig:${seed}`, images: [{ asset: n, width: 1, sub: '' }] },
            N.caption.create(null, __app.schema.text(`Caption ${seed}`)),
          ),
        ),
      );
      return n;
    },
    [name, seed],
  );
const write = async (t) => {
  await w.evaluate((t) => {
    const v = __app.view;
    let at = 0;
    v.state.doc.forEach((k, p) => {
      if (k.type.name === 'paragraph') at = p + 1;
    });
    v.dispatch(v.state.tr.insertText(t, at || 1));
  }, t);
  await W(1400);
};
const academic = async (title) => {
  await fileAt(w, 'academic');
  await w.waitForFunction(() => document.querySelector('.f-academic .hint').textContent);
  if (title) {
    await w.fill('.at', title);
    await w.fill('.aw', 'ZWT');
  }
  const [d] = await Promise.all([w.waitForEvent('download'), w.click('[data-act=academic]')]),
    p = path.join(dir, d.suggestedFilename());
  await d.saveAs(p);
  await W(400);
  return p;
};
const tidy = async (files) => {
    await fileAt(w, 'academic');
    const [c] = await Promise.all([w.waitForEvent('filechooser'), w.click('[data-act=tidy]')]);
    await c.setFiles(files);
  },
  open = async (f) => {
    await fileAt(w, 'open');
    const [c] = await Promise.all([w.waitForEvent('filechooser'), w.click('.fs [data-act=browse]')]);
    await c.setFiles(f);
  };

await picture('photo.png', 11);
await write('First idea. ');
await write('Second idea. ');
const v0 = await academic('PMSM loss');
await write('Reviewer one. ');
await write('Reviewer two. ');
const v1 = await academic();
await write('Proof. ');
const v2 = await academic();
await write('Last. ');
const v3 = await academic();
const all = [v0, v1, v2, v3],
  sizes = all.map((f) => statSync(f).size);
assert.ok(sizes[0] > 500000, String(sizes));
await tidy(all);
await w.waitForSelector('.tdlg .told');
await shot('tidy-1');
assert.equal(await w.locator('.told input:not(:disabled)').count(), 3);
assert.match(await w.locator('.told', { has: w.locator(':disabled') }).textContent(), /v3.*stays as it is/);
ok('the newest version stays, the older ones are put together');
await w.click('.tdlg .primary');
await w.waitForSelector('.tdlg button:has-text("Save the history file")');
await shot('tidy-2');
assert.match(await w.textContent('.tdlg'), /exactly as before/);
const [h] = await Promise.all([w.waitForEvent('download'), w.click('.tdlg .primary')]);
assert.equal(h.suggestedFilename(), 'PMSM loss-old versions.texhistory');
const hist = path.join(dir, h.suggestedFilename());
await h.saveAs(hist);
await w.click('.tdlg .primary');
assert.ok(statSync(hist).size < sizes[0] * 1.15, `${statSync(hist).size} ${sizes}`);
ok('three versions take the room of one, because the picture is there once');

await open(hist);
await w.waitForSelector('.vdlg .vbig');
assert.deepEqual(await w.$$eval('.vdlg .vbig b', (e) => e.map((x) => x.textContent)), ['v2', 'v1', 'v0']);
await w.waitForFunction(() => [...document.querySelectorAll('.vpage img')].some((i) => i.naturalWidth > 0));
await w.locator('.vdlg .vbig').nth(1).click();
await w.locator('.vmore').nth(1).click();
await W(500);
await shot('tidy-3');
const [r] = await Promise.all([w.waitForEvent('download'), w.click('.vdlg button:has-text("Save as a file")')]);
const back = path.join(dir, 'back');
await r.saveAs(back);
assert.equal(r.suggestedFilename(), path.basename(v1));
assert.ok(readFileSync(back).equals(readFileSync(v1)));
ok('a version comes out byte for byte as the file it was');
const states = (n) =>
  w.evaluate(
    async ([b, n]) => {
      const { Attic, readBackup } = __app.old,
        a = await Attic.open(new Blob([Uint8Array.from(atob(b), (c) => c.charCodeAt(0))])),
        v = a.list().find((x) => x.name.includes(`-v${n}-`)),
        s = await a.small(v.sha),
        o = [];
      if (!s) return null;
      for (const p of readBackup(s.text).points) o.push((await p.doc()).textContent);
      return { o, pics: s.assets.length };
    },
    [readFileSync(hist).toString('base64'), n],
  );
let a = await states(0);
assert.ok(
  a.o.some((t) => /First idea/.test(t) && !/Second/.test(t)) &&
    /Second idea/.test(a.o.at(-1)) &&
    !a.o.some((t) => /Reviewer/.test(t)) &&
    a.pics === 1,
  JSON.stringify(a),
);
let b = await states(1);
assert.ok(
  /Second idea/.test(b.o[0]) &&
    !/Reviewer/.test(b.o[0]) &&
    b.o.some((t) => /Reviewer one/.test(t) && !/two/.test(t)) &&
    /Reviewer two/.test(b.o.at(-1)) &&
    !b.o.some((t) => /Proof/.test(t)),
  JSON.stringify(b.o),
);
ok('each version has its own small versions, and v1 goes on from the end of v0');
await open(hist);
await w.waitForSelector('.vdlg .vbig');
await w.locator('.vmore').nth(1).click();
await w.waitForSelector('.vsmall .pick');
const small = w.locator('.vsmall:not([hidden]) .pick');
await small.last().click();
await w.waitForFunction(
  () =>
    /Second idea/.test(document.querySelector('.vpage').textContent) &&
    !/Reviewer/.test(document.querySelector('.vpage').textContent),
);
await w.click('.vdlg .primary');
await W(900);
assert.ok(!/Reviewer/.test(await text()) && /Second idea/.test(await text()));
assert.ok(await w.evaluate(() => [...document.querySelectorAll('.doc img')].every((i) => i.naturalWidth > 0)));
ok('a small version opens as a paper, with its picture');

// v3 is old once there is a v4: it goes to the end of the same file.
await open(v3);
await W(900);
await write('Later. ');
const v4 = await academic();
assert.match(v4, /-v4-/);
const old = readFileSync(hist);
await tidy([hist, v3, v4]);
await w.waitForSelector('.tdlg .told');
await w.click('.tdlg .primary');
await w.waitForSelector('.tdlg button:has-text("Save the history file")');
assert.match(await w.textContent('.tdlg'), /holds 4 versions/);
const [h2] = await Promise.all([w.waitForEvent('download'), w.click('.tdlg .primary')]);
await h2.saveAs(hist);
await w.click('.tdlg .primary');
const now = readFileSync(hist);
assert.ok(now.subarray(0, old.length).equals(old) && now.length - old.length < 60000, String(now.length - old.length));
ok('the next old version is added to the same file');
// Two pictures with one name.
await fileDo(w, 'New');
await W(800);
await picture('photo.png', 23);
await write('Other picture. ');
await w.fill('.name', '261201-PMSM loss-v1-LI');
await w.keyboard.press('Tab');
await fileAt(w, 'saveas');
const [x] = await Promise.all([w.waitForEvent('download'), w.click('.fsave')]),
  li = path.join(dir, '261201-PMSM loss-v1-LI.texpaper');
await x.saveAs(li);
await tidy([hist, li, v4]);
await w.waitForSelector('.tdlg .told');
await w.click('.tdlg .primary');
await w.waitForSelector('.tdlg button:has-text("Save the history file")');
const [h3] = await Promise.all([w.waitForEvent('download'), w.click('.tdlg .primary')]);
await h3.saveAs(hist);
await w.click('.tdlg .primary');
const same = await w.evaluate(
  async ([b, files]) => {
    const { Attic, shaOf } = __app.old,
      u = (b) => Uint8Array.from(atob(b), (c) => c.charCodeAt(0)),
      a = await Attic.open(new Blob([u(b)])),
      o = [];
    for (const f of files) {
      const d = u(f),
        r = await a.restore(await shaOf(d));
      o.push(r.length === d.length && r.every((x, i) => x === d[i]));
    }
    return o;
  },
  [readFileSync(hist).toString('base64'), [v0, v1, v2, v3, li].map((f) => readFileSync(f).toString('base64'))],
);
assert.deepEqual(same, [true, true, true, true, true]);
ok('another picture with the same name is kept apart');
assert.deepEqual(errors, []);
await browser.close();
s.close();
process.exit(0);
