// The backup file: written while typing, survives damage and a lost browser store. node tests/backup.mjs [out-dir]
import { fileDo } from './file-menu.mjs';
import path from 'node:path';
import { serve, launch } from './e2e.mjs';

const s = serve();
const { browser, page, errors } = await launch(s.url);
let failed = 0;
const ok = (n, v, x = '') => {
  if (!v) failed++;
  console.log(`${v ? 'ok  ' : 'FAIL'} ${n}${v ? '' : ` → ${JSON.stringify(x)}`}`);
};

// The private file system stands in for a folder; it has the same interface.
await page.evaluate(() => {
  window.showDirectoryPicker = () => navigator.storage.getDirectory();
});
// The app may be replacing the file at that moment.
const read = async () => {
  for (let i = 0; ; i++)
    try {
      return await readOnce();
    } catch (e) {
      if (i > 5) throw e;
      await page.waitForTimeout(150);
    }
};
const readOnce = () =>
  page.evaluate(async () => {
    const d = await navigator.storage.getDirectory();
    const o = {};
    for await (const [k, h] of d.entries()) if (h.kind === 'file') o[k] = await (await h.getFile()).text();
    return o;
  });
const caret = (t) =>
  page.evaluate((t) => {
    const v = __app.view;
    let p = -1;
    v.state.doc.descendants((n, pos) => {
      if (n.isText && n.text.includes(t)) p = pos + n.text.indexOf(t) + t.length;
    });
    const Sel = Object.getPrototypeOf(v.state.selection.constructor);
    v.dispatch(v.state.tr.setSelection(Sel.near(v.state.doc.resolve(p))));
    v.focus();
  }, t);
const first = await page.evaluate(() => __app.toLatex(__app.view.state.doc).tex);

await caret('Use File, New');
await page.keyboard.type(' Before the folder.');
await page.click('.status .build:has-text("No backup file")');
await page.click('dialog .primary');
await page.waitForSelector('.status .build:has-text("Backup file: on")');
await page.waitForTimeout(600);
let f = await read();
const name = Object.keys(f)[0];
ok(
  'file is made at once, with earlier edits and pictures',
  /^Sample paper \w+\.paperbackup$/.test(name) && /Before the folder/.test(f[name]) && /"k":"A"/.test(f[name]),
  Object.keys(f),
);

await page.keyboard.type(' Typed later.');
await page.waitForTimeout(4200);
f = await read();
ok('typing reaches the file by itself', /Typed later/.test(f[name]));
const size = f[name].length;
await page.keyboard.type(' More.');
await page.waitForTimeout(4200);
f = await read();
ok('lines are only added', f[name].length > size && f[name].length < size + 3000, f[name].length - size);

await page.evaluate(() => {
  __app.recorder.rename('Sample paper 2');
  __app.recorder.rename('Sample paper');
}); // makes full copies
await page.keyboard.type(' Last words.');
await page.waitForTimeout(1500);
await page.evaluate(() => __app.recorder.settle());
const file = (await read())[name];
await fileDo(page, 'Version history');
await page.waitForSelector('.vpage .doc');
await page.waitForTimeout(200);
await page.screenshot({ path: path.join(process.argv[2] || '.', 'versions.png') });
ok('versions are listed', (await page.$$('.pick.v')).length >= 1);
await page.click('dialog button:has-text("Cancel")');

// A new computer: empty browser, only the file. Also with a damaged middle and a cut-off end.
const c = await browser.newContext({ viewport: { width: 1500, height: 950 } });
const p2 = await c.newPage();
p2.on('pageerror', (e) => errors.push(e.message));
await p2.goto(s.url);
await p2.waitForSelector('body[data-ready]');
const states = (t) =>
  p2.evaluate(async (t) => {
    const b = __app.readBackup(t);
    const o = [];
    for (const q of b.points) {
      const d = await q.doc();
      o.push({ t: d.textContent, tex: __app.toLatex(d).tex });
    }
    return { broken: b.broken, n: b.points.length, assets: b.assets.map((a) => [a.name, a.data.length]), o };
  }, t);
let r = await states(file);
const n0 = r.n;
ok(
  'every state is rebuilt from the file alone',
  r.broken === 0 &&
    r.o.some((x) => x.tex === first) &&
    r.o.some((x) => /Typed later\. More\./.test(x.t)) &&
    r.assets.length === 1,
  [r.broken, r.n, r.assets],
);
r = await states(file.slice(0, file.length - 40));
ok('a cut-off end loses only the last step', r.broken === 1 && r.n === n0 - 1, [r.broken, r.n, n0]);
const lines = file.split('\n');
const k = lines.findIndex((l) => /Typed later/.test(l));
lines[k] = lines[k].replace('later', 'latXr');
r = await states(lines.join('\n'));
ok(
  'damage in the middle keeps the states around it',
  r.broken >= 1 && r.o.some((x) => x.tex === first) && r.o.some((x) => /Last words/.test(x.t)),
  [r.broken, r.n, n0],
);

await p2.evaluate((t) => {
  void __app.open(new File([t], 'x.paperbackup'));
}, file);
await p2.waitForSelector('.vpage .doc');
await p2.waitForTimeout(150);
await (await p2.$$('.pick.v')).at(-1).click();
await p2.waitForTimeout(200);
await p2.click('dialog .primary');
await p2.waitForTimeout(500);
ok(
  'a version opens as a paper with its picture',
  await p2.evaluate(
    () =>
      /This|THIS/.test(__app.view.state.doc.textContent) &&
      [...document.querySelectorAll('.pic img')].every((i) => i.naturalWidth > 0),
  ),
);

// The same paper after a reload goes on in the same file.
await page.reload();
await page.waitForSelector('body[data-ready]');
await page.waitForTimeout(1200);
await page.evaluate(() => {
  const v = __app.view;
  v.dispatch(v.state.tr.insertText('After reload', 1));
});
await page.waitForTimeout(1300);
await page.evaluate(() => __app.recorder.settle());
f = await read();
ok(
  'one file across sessions',
  Object.keys(f).length === 1 && /After reload/.test(f[name]) && f[name].startsWith(file.slice(0, 5000)),
  Object.keys(f),
);
r = await states(f[name]);
ok('still sound', r.broken === 0, r.broken);

// Restore in place, and undo it.
await fileDo(page, 'Version history');
await page.waitForSelector('.vpage .doc');
await (await page.$$('.pick.v')).at(-1).click();
await page.waitForTimeout(200);
await page.click('dialog .primary');
await page.waitForTimeout(150);
await page.keyboard.press('Control+z');
const un = await page.evaluate(() => __app.view.state.doc.textContent);
ok('restore can be undone', /After reload/.test(un), un.slice(0, 80));

// A folder that refuses writes for a while (OneDrive, a full disk), then works again.
const tail = async () => {
  const o = await read();
  return Object.values(o).join('\n');
};
await page.evaluate(() => {
  const P = FileSystemFileHandle.prototype;
  window.__cw = P.createWritable;
  window.__no = 0;
  P.createWritable = function () {
    window.__no++;
    return Promise.reject(new DOMException('busy', 'NoModificationAllowedError'));
  };
});
await page.evaluate(() => {
  const v = __app.view;
  v.dispatch(v.state.tr.insertText('While locked ', 1));
});
await page.waitForTimeout(3200);
const tries = await page.evaluate(() => {
  FileSystemFileHandle.prototype.createWritable = window.__cw;
  return window.__no;
});
await page.evaluate(() => {
  const v = __app.view;
  v.dispatch(v.state.tr.insertText('After lock ', 1));
});
let got = '';
for (let i = 0; i < 20 && !/After lock/.test(got); i++) {
  await page.waitForTimeout(500);
  got = await tail();
}
f = await read();
r = await states(f[name]);
ok(
  'writes that failed are made good',
  tries > 0 && r.broken === 0 && r.o.some((x) => /After lock/.test(x.t)) && r.o.some((x) => /While locked/.test(x.t)),
  [tries, r.broken, r.n],
);

// An older copy of the file is put back by a sync program: the next write must leave a whole file.
await page.evaluate(
  async ([name, old]) => {
    const h = await (await navigator.storage.getDirectory()).getFileHandle(name);
    const w = await h.createWritable();
    await w.write(old);
    await w.close();
  },
  [name, file],
);
await page.evaluate(() => {
  const v = __app.view;
  v.dispatch(v.state.tr.insertText('After sync ', 1));
});
got = '';
for (let i = 0; i < 20 && !/After sync/.test(got); i++) {
  await page.waitForTimeout(500);
  got = await tail();
}
f = await read();
r = await states(f[name]);
ok('an older copy put back does not break the file', r.broken === 0 && r.o.some((x) => /After sync/.test(x.t)), [
  r.broken,
  r.n,
]);

// Everything is selected and deleted: the state just before stays.
await page.evaluate(() => {
  const v = __app.view;
  v.dispatch(v.state.tr.insertText('Just before the accident ', 1));
  const a = v.state.doc;
  let s = 0,
    e = 0;
  a.forEach((n, p) => {
    if (n.type.name === 'heading' && !s) s = p;
    if (n.type.name === 'bibliography') e = p;
  });
  v.dispatch(v.state.tr.delete(s, e));
});
got = '';
for (let i = 0; i < 20 && !/Just before the accident/.test(got); i++) {
  await page.waitForTimeout(500);
  got = await tail();
}
f = await read();
r = await states(f[name]);
ok(
  'the state before a large deletion is kept',
  r.o.some((x) => /Just before the accident/.test(x.t) && x.t.length > 2000),
  r.o.map((x) => x.t.length),
);
ok('no page errors', !errors.length, errors);
await browser.close();
s.close();
process.exit(failed ? 1 : 0);
