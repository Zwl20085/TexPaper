// The File screen: its places, Save As in every type under a new name, and the way back. node tests/file-screen.mjs [out-dir]
import assert from 'node:assert/strict';
import path from 'node:path';
import { readFileSync } from 'node:fs';
import JSZip from 'jszip';
import { serve, launch, built, b64 } from './e2e.mjs';
import { fileAt, fileDo } from './file-menu.mjs';
const s = serve(),
  { browser, page: w, errors } = await launch(s.url);
w.setDefaultTimeout(8000);
await built(w);
const out = process.argv[2],
  W = (n) => w.waitForTimeout(n),
  ok = (t) => console.log(`ok ${t}`);
let failed = 0;
const step = async (t, f) => {
  try {
    await f();
    ok(t);
  } catch (e) {
    failed++;
    console.log(`FAIL ${t} → ${e.stack}`);
    if (out) await w.screenshot({ path: path.join(out, `fail-${failed}.png`) });
  }
};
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
  window.real = window.showSaveFilePicker;
  window.showSaveFilePicker = undefined;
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
await w.evaluate(() => {
  window.showSaveFilePicker = async (o) => {
    window.asked = o.suggestedName;
    throw new DOMException('no', 'AbortError');
  };
});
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
await w.keyboard.press('Escape');

// From here on the browser can ask for a place. Its windows are played with real files of the page's own folder.
const places = () =>
  w.evaluate(async () => {
    window.disk = await navigator.storage.getDirectory();
    window.asks = [];
    window.openThis = '';
    window.showSaveFilePicker = async (o) => {
      asks.push(`save ${o.suggestedName}`);
      return disk.getFileHandle(o.suggestedName, { create: true });
    };
    window.showOpenFilePicker = async () => {
      asks.push('open');
      if (!openThis) throw new DOMException('no', 'AbortError');
      return [await disk.getFileHandle(openThis)];
    };
  });
const asks = () => w.evaluate(() => asks.splice(0)),
  file = (n, size = 30) =>
    w.evaluate(
      async ([n, size]) =>
        disk.getFileHandle(n).then(
          async (h) => (await (await h.getFile()).text()).slice(0, size),
          () => null,
        ),
      [n, size],
    ),
  /** The words of a paper in a file. */ words = async (n) => {
    await w.evaluate(async (n) => {
      window.b64 = (await (await disk.getFileHandle(n)).getFile()).arrayBuffer().then((b) => new Uint8Array(b));
    }, n);
    const z = await JSZip.loadAsync(await b64(w, 'window.b64'));
    return z.file('main.tex').async('string');
  },
  toast = (re) => w.waitForFunction((t) => new RegExp(t).test(document.querySelector('.toast')?.textContent), re),
  write = async (t) => {
    await w.evaluate(() => {
      document.querySelector('.toast')?.remove();
      __app.view.focus();
    });
    await w.keyboard.press('Control+Home');
    await w.keyboard.type(t);
    await W(100);
  };
let loads = 0;
w.on('download', () => loads++);
await places();
await step('[FO1] a double click on a type asks for its place at once, and the file goes there', async () => {
  for (const [t, head] of [
    ['texpaper', 'PK'],
    ['docx', 'PK'],
    ['pdf', '%PDF'],
    ['zip', 'PK'],
    ['tex', '\\documentclass'],
  ]) {
    await fileAt(w, 'saveas');
    await w.fill('.fname', 'Twice');
    await w.dblclick(`.fkind:has([value=${t}])`);
    await w.waitForFunction(() => asks.length);
    assert.deepEqual(await asks(), [`save Twice.${t}`]);
    await toast(`Saved to Twice.${t}`);
    assert.ok((await file(`Twice.${t}`, 200)).includes(head), t);
    assert.equal(await open(), 0);
  }
  assert.equal(loads, 0);
});
await step('[FO2] an export that does not work leaves no empty file', async () => {
  const set = (t) => w.evaluate((t) => __app.view.dispatch(__app.view.state.tr.setDocAttribute('preamble', t)), t);
  await set('\\errmessage{made to fail}');
  await fileAt(w, 'saveas');
  await w.fill('.fname', 'Gone');
  await w.dblclick('.fkind:has([value=pdf])');
  await toast('The PDF could not be built');
  assert.deepEqual(await asks(), ['save Gone.pdf']);
  assert.equal(await file('Gone.pdf'), null);
  // The problem is known now: a good PDF from before is not put at risk.
  const old = await file('Twice.pdf', 1e7);
  await fileAt(w, 'saveas');
  await w.fill('.fname', 'Twice');
  await w.evaluate(() => document.querySelector('.toast')?.remove());
  await w.dblclick('.fkind:has([value=pdf])');
  await toast('The PDF could not be built');
  assert.deepEqual(await asks(), []);
  assert.equal(await file('Twice.pdf', 1e7), old);
  await set('');
  errors.length = 0;
});
await step('[FO3] a new paper asks for its place once, also after the page was loaded again', async () => {
  await fileDo(w, 'New');
  await W(800);
  await write('Alpha ');
  await w.keyboard.press('Control+s');
  await toast('Saved to Untitled paper');
  assert.deepEqual(await asks(), ['save Untitled paper.texpaper']);
  await write('Beta ');
  await w.keyboard.press('Control+s');
  await W(600);
  assert.deepEqual(await asks(), []);
  assert.match(await words('Untitled paper.texpaper'), /Beta Alpha/);
  await W(900);
  await w.reload();
  await w.waitForSelector('body[data-ready]');
  await places();
  await write('Gamma ');
  await w.keyboard.press('Control+s');
  await toast('Saved to Untitled paper');
  assert.deepEqual(await asks(), []);
  assert.match(await words('Untitled paper.texpaper'), /Gamma Beta Alpha/);
});
await step('[FO4] a file that somebody else wrote meanwhile is not replaced without a question', async () => {
  const put = (t) =>
    w.evaluate(async (t) => {
      document.querySelector('.toast')?.remove();
      const o = await (await disk.getFileHandle('Untitled paper.texpaper')).createWritable();
      await o.write(t);
      await o.close();
    }, t);
  await put('theirs');
  await write('Delta ');
  await w.keyboard.press('Control+s');
  await w.click('dialog button:has-text("Cancel")');
  await W(300);
  assert.equal(await file('Untitled paper.texpaper'), 'theirs');
  await w.keyboard.press('Control+s');
  await w.click('dialog button:has-text("Replace the file")');
  await toast('Saved to Untitled paper');
  assert.match(await words('Untitled paper.texpaper'), /Delta/);
  await put('theirs');
  await w.keyboard.press('Control+s');
  await w.evaluate(() => {
    const f = showSaveFilePicker;
    window.showSaveFilePicker = (o) => f({ ...o, suggestedName: 'Mine.texpaper' });
  });
  await w.click('dialog .primary');
  await toast('Saved to Mine');
  assert.equal(await file('Untitled paper.texpaper'), 'theirs');
  assert.equal(await w.inputValue('.name'), 'Mine');
  await places();
});
await step('[FO5] Save goes back to the file that was opened', async () => {
  await w.evaluate(() => {
    openThis = 'Twice.texpaper';
  });
  await w.keyboard.press('Control+o');
  await w.waitForFunction(() => document.querySelector('.name').value === 'Twice');
  await write('Back ');
  await asks();
  await w.keyboard.press('Control+s');
  await toast('Saved to Twice');
  assert.deepEqual(await asks(), []);
  assert.match(await words('Twice.texpaper'), /Back/);
  // A project of a LaTeX editor is not replaced by Save.
  await w.evaluate(() => {
    openThis = 'Twice.zip';
  });
  await write('More ');
  const old = await file('Twice.zip', 1e6);
  await w.keyboard.press('Control+o');
  await w.waitForFunction(() => !__app.view.state.doc.textContent.includes('More'));
  await asks();
  await w.keyboard.press('Control+s');
  await w.waitForFunction(() => asks.length);
  assert.deepEqual(await asks(), ['save Twice.texpaper']);
  assert.equal(await file('Twice.zip', 1e6), old);
});
await step('[FO6] Ctrl+Shift+S, and a double click on Open or Save As, ask at once', async () => {
  await W(500);
  await asks();
  await w.keyboard.press('Control+Shift+s');
  await w.waitForFunction(() => asks.length);
  assert.match((await asks()).join(), /^save /);
  await W(500);
  await fileAt(w);
  await w.dblclick('.fnav [data-go=saveas]');
  await w.waitForFunction(() => asks.length);
  assert.match((await asks()).join(), /^save /);
  await W(500);
  await w.evaluate(() => {
    openThis = '';
  });
  await fileAt(w);
  await w.dblclick('.fnav [data-go=open]');
  await w.waitForFunction(() => asks.length);
  assert.deepEqual(await asks(), ['open']);
});
await step('[FO7] a paper dropped on the File screen or the ribbon opens, and the page stays', async () => {
  const drop = (on, name) =>
    w.evaluate(
      async ([on, name]) => {
        const d = new DataTransfer(),
          f = await (await disk.getFileHandle('Twice.texpaper')).getFile();
        d.items.add(new File([f], name));
        const el = document.querySelector(on),
          fire = (t) =>
            el.dispatchEvent(
              new DragEvent(t, { dataTransfer: d, bubbles: true, cancelable: true, clientX: 5, clientY: 5 }),
            );
        return [!fire('dragover'), !fire('drop')];
      },
      [on, name],
    );
  await W(500);
  await fileAt(w);
  assert.deepEqual(await drop('.fsheet', 'Fallen.texpaper'), [true, true]);
  await w.waitForFunction(() => document.querySelector('.name').value === 'Fallen');
  assert.equal(await open(), 0);
  assert.deepEqual(await drop('.ribbon', 'Other.texpaper'), [true, true]);
  await w.waitForFunction(() => document.querySelector('.name').value === 'Other');
  assert.deepEqual(await drop('.ribbon', 'notes.bin'), [true, true]);
});
await step('[FO8] the second click on a recent paper does not reach the text below', async () => {
  await W(500);
  await fileAt(w);
  await w.evaluate(() => {
    window.hits = 0;
    for (const t of ['mousedown', 'click', 'dblclick'])
      document.getElementById('app').addEventListener(t, () => hits++);
  });
  await w.locator('.fs .recent .rp').first().dblclick();
  await W(700);
  assert.equal(await open(), 0);
  assert.equal(await w.evaluate(() => hits), 0);
});
assert.deepEqual(errors, []);
assert.equal(failed, 0);
await browser.close();
s.close();
process.exit(0);
