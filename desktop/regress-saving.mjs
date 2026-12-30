// Problems found by drafting, in saving with the installed app: xvfb-run -a node regress-saving.mjs. Needs a build in ../dist. ONLY=a113,a114 runs single steps.
import { fileDo } from '../tests/file-menu.mjs';
import { kill as end } from './kill.mjs';
import { _electron } from 'playwright-core';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
const list = path.join(import.meta.dirname, '..', 'tests', 'regressions-attack.json');
let open = new Set();
try {
  open = new Set(
    JSON.parse(readFileSync(list, 'utf8'))
      .filter((x) => x.open)
      .map((x) => x.id),
  );
} catch {
  /* no list yet */
}
const electron = process.env.APP || createRequire(import.meta.url)('electron'),
  only = process.env.ONLY?.split(','),
  W = (ms) => new Promise((ok) => setTimeout(ok, ms));
let app,
  w,
  dir,
  failed = 0;
const P = (n) => path.join(dir, n);
const ready = (x) =>
  x.waitForFunction(() => document.body.dataset.ready === '1' && window.__app?.view, null, { timeout: 60000 });
const start = async (...files) => {
  app = await _electron.launch({
    executablePath: electron,
    args: [...(process.env.APP ? [] : [import.meta.dirname]), '--no-sandbox', ...files],
    env: { ...process.env, EDITOR_DATA: P('data'), EDITOR_NO_UPDATE: '1' },
  });
  await app.evaluate(({ dialog }) => {
    globalThis.asked = [];
    globalThis.reply = 0;
    globalThis.saveTo = '';
    dialog.showMessageBox = async (_w, o) => {
      asked.push(o.message);
      return { response: reply };
    };
    dialog.showSaveDialog = async () => ({ canceled: !globalThis.saveTo, filePath: globalThis.saveTo });
    dialog.showOpenDialog = async () => ({ canceled: !globalThis.openThis, filePaths: [globalThis.openThis] });
  });
  w = await app.firstWindow();
  w.setDefaultTimeout(9000);
  await ready(w);
  await W(200);
};
const set = (o) => app.evaluate((_e, x) => Object.assign(globalThis, x), o),
  asked = () => app.evaluate(() => globalThis.asked.splice(0)),
  text = (x = w) => x.evaluate(() => __app.view.state.doc.textContent),
  said = (x = w) => x.evaluate(() => [...document.querySelectorAll('.toast')].map((t) => t.innerText).join(' | '));
/** Types at the end of the last paragraph, like a person. */
const type = async (t, delay = 5, x = w) => {
  await x.evaluate(() => {
    const v = __app.view,
      d = v.state.doc;
    let at = 1;
    d.forEach((n, p) => {
      if (n.type.name === 'paragraph') at = p + n.nodeSize - 1;
    });
    const S = Object.getPrototypeOf(v.state.selection.constructor);
    v.dispatch(v.state.tr.setSelection((S.near ? S : v.state.selection.constructor).near(d.resolve(at))));
    v.focus();
  });
  await x.keyboard.type(t, { delay });
};
const menu = async (t) => {
  await fileDo(w, t);
  await W(450);
};
const save = async (n) => {
  if (n) await set({ saveTo: P(n) });
  await w.evaluate(() => document.querySelectorAll('.toast').forEach((t) => t.remove()));
  await w.keyboard.press('Control+s');
  await W(700);
};
const inFile = async (n) => {
  const z = await (
    await import('jszip').catch(() => import('../node_modules/jszip/lib/index.js'))
  ).default.loadAsync(readFileSync(P(`${n}.texpaper`)));
  return z.file('main.tex').async('string');
};
const closing = () =>
    app.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0].close();
    }),
  shut = async () => {
    const gone = app.waitForEvent('close', { timeout: 20000 });
    await closing();
    await gone;
  },
  gone = (ms) =>
    app.waitForEvent('close', { timeout: ms }).then(
      () => true,
      () => false,
    );
/** The power goes: nothing of the app gets a chance to act. */
const kill = async () => {
  const g = app.waitForEvent('close').catch(() => {});
  end(app.process());
  await g;
  await W(400);
};
const full = () =>
  w.evaluate(() => {
    IDBObjectStore.prototype.put = () => {
      throw new DOMException('full', 'QuotaExceededError');
    };
  });
/** Each step has a new folder and a new app with a new, empty paper. */
const step = async (what, f) => {
  const [, id, name] = /^\[(\w+)\] (.*)/s.exec(what);
  if (only && !only.includes(id)) return;
  dir = mkdtempSync(path.join(os.tmpdir(), 'texpaper-regress-'));
  let bad = '';
  try {
    await start();
    await menu('New');
    await f();
  } catch (e) {
    bad = String(e.message)
      .replace(/\u001b\[\d+m/g, '')
      .split('\n')
      .filter(Boolean)
      .slice(0, 5)
      .join(' ')
      .slice(0, 400);
  }
  try {
    end(app.process());
  } catch {
    /* closed already */
  }
  const was = open.has(id);
  if (bad && !was) failed++;
  console.log(
    `${bad ? (was ? 'OPEN' : 'FAIL') : 'ok  '} [${id}] ${name}${bad ? `: ${bad}` : was ? ' (marked open, but it passes: take the mark away)' : ''}`,
  );
};

await step('[a97] saving into a folder that is gone gives a plain message and another way', async () => {
  mkdirSync(P('stick'));
  await type('One.');
  await save('stick/a');
  // A virus scanner may hold a file in the folder for a moment.
  for (let i = 0; existsSync(P('stick')); i++)
    try {
      renameSync(P('stick'), P('away'));
    } catch (e) {
      if (i > 30) throw e;
      await W(200);
    }
  await type(' Two.');
  await save();
  const s = await said();
  assert.match(s, /Save as/);
  assert.doesNotMatch(s, /ENOENT|Error invoking/);
});
await step('[a99] a new name in the name box stays after saving', async () => {
  await type('One.');
  await save('a');
  await w.fill('.name', 'My name');
  await w.keyboard.press('Enter');
  await type(' Two.');
  await save();
  assert.equal(await w.inputValue('.name'), 'My name');
});
await step('[a108] saving right after another program wrote the file takes its text in', async () => {
  await type('Words of the author.');
  await save('a');
  const cli = (...a) =>
    new Promise((ok, no) => {
      const c = spawn(process.execPath, [path.join(import.meta.dirname, '..', 'dist-cli', 'texpaper.mjs'), ...a]);
      let o = '';
      c.stdout.on('data', (d) => {
        o += d;
      });
      c.stderr.on('data', (d) => {
        o += d;
      });
      c.on('close', (x) => (x ? no(new Error(o)) : ok(o)));
    });
  await cli('insert', P('a.texpaper'), '--latex', 'Words of the agent.');
  await asked();
  await type(' More.');
  await save();
  assert.deepEqual(await asked(), []);
  const t = await inFile('a');
  assert.match(t, /Words of the agent/);
  assert.match(t, /More\./);
});
await step('[a113] typing without a pause is stored, so a crash costs a few seconds at most', async () => {
  const n = 40;
  for (let i = 0; i < n; i++) await type(` w${i}z`, 45);
  await kill();
  await start();
  await W(500);
  const t = await text();
  let k = 0;
  while (k < n && t.includes(` w${k}z`)) k++;
  assert.ok(k >= n / 2, `${k} of ${n} words came back`);
});
await step('[a114] with a full store another paper does not take the place without a question', async () => {
  await type('Before.');
  await W(900);
  await full();
  await type(' Only here.');
  await W(900);
  await set({ reply: 2 });
  await menu('New');
  assert.match(await text(), /Only here/);
  assert.equal((await asked()).length, 1);
});
await step('[a114b] the same when the same file is opened again', async () => {
  await type('Before.');
  await save('a');
  await full();
  await type(' Only here.');
  await W(900);
  await set({ reply: 2, openThis: P('a.texpaper') });
  await menu('Open…');
  assert.match(await text(), /Only here/);
});
await step('[a115] every paper without a file can be found again', async () => {
  for (let i = 0; i < 10; i++) {
    await type(`Idea number ${i}.`);
    await W(650);
    await menu('New');
  }
  await menu('All papers');
  await w.locator('.fs .recent').nth(9).waitFor();
  const n = await w.locator('.fs .recent').count();
  assert.ok(n >= 10, `${n} papers`);
});
await step('[a116] text in an open box holds up closing, and Ctrl+S says why', async () => {
  await type('Text');
  await save('a');
  await w.keyboard.press('Alt+=');
  await w.waitForSelector('dialog math-field');
  await W(900);
  await w.keyboard.type('zq=1', { delay: 60 });
  await W(200);
  await save();
  assert.match(await w.innerText('dialog[open]'), /not in the paper yet/);
  const g = gone(3000);
  await closing();
  assert.equal(await g, false, 'the window closed');
});
await step('[a117] words that could not be stored are not dropped when another file is opened first', async () => {
  await type('Other paper.');
  await save('other');
  await menu('New');
  await type('Draft words.');
  await W(1000);
  await full();
  await type(' Late words.');
  await W(900);
  // The page crashes on the way out, so only the copy for such a case is left.
  await w.evaluate(() => {
    dispatchEvent(new Event('beforeunload'));
  });
  await W(300);
  await app.evaluate(({ session }) => session.defaultSession.flushStorageData());
  await W(700);
  await kill();
  await start(P('other.texpaper'));
  await menu('Untitled paper');
  assert.match(await text(), /Late words/);
});
/** The note of the open paper reaches the disk later than the papers do. Here it is put back to what the disk still had, so the step does not hang on the moment of the power cut. */
await step('[a118] after a power cut the newest paper opens', async () => {
  const note = () =>
    w.evaluate(() =>
      Object.fromEntries(['paper', 'paperAt'].map((k) => [k, localStorage.getItem(k)]).filter(([, v]) => v !== null)),
    );
  await type('Old paper.');
  await W(2000);
  const old = await note();
  await menu('New');
  await type('Newest paper.');
  await W(2000);
  assert.notEqual((await note()).paper, old.paper);
  await w.evaluate((o) => {
    for (const [k, v] of Object.entries(o)) localStorage.setItem(k, v);
  }, old);
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.session.flushStorageData());
  await W(1000);
  await kill();
  await start();
  await W(400);
  assert.match(await text(), /Newest paper/);
});
await step('[a119] what a crash left behind while saving goes at the next save', async () => {
  await type('One.');
  await save('a');
  writeFileSync(P('~a.texpaper.0a1b2c.tmp'), 'half');
  const t = new Date(Date.now() - 36e5);
  utimesSync(P('~a.texpaper.0a1b2c.tmp'), t, t);
  await type(' Two.');
  await save();
  assert.deepEqual(
    readdirSync(dir).filter((x) => /tmp$/.test(x)),
    [],
  );
});
await step('[a120] a window that hangs can be closed', async () => {
  await type('Text');
  await W(900);
  await set({ reply: 1 });
  await w.evaluate(() => {
    setTimeout(() => {
      for (;;);
    }, 10);
  });
  await W(300);
  const g = gone(40000);
  await closing();
  assert.equal(await g, true, 'still open after 40 s');
});
await step('[a121] the question before replacing names the author’s own other version', async () => {
  await type('Base.');
  await save('a');
  await type(' Turned down.');
  await W(900);
  await set({ reply: 1 });
  await shut();
  await start(P('a.texpaper'));
  await W(900);
  await type(' In the file version.');
  await W(900);
  await set({ reply: 0 });
  await w.locator('.toast button', { hasText: 'Open my version' }).click();
  await W(2000);
  await asked();
  await set({ reply: 2 });
  await save();
  const q = await asked();
  assert.equal(q.length, 1);
  assert.doesNotMatch(q[0], /someone else/);
});
process.exit(failed ? 1 : 0);
