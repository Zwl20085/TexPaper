// The notifications of the system. Needs a build in ../dist and ../dist-cli, and a screen: xvfb-run -a node desktop/notify.mjs. NATIVE=5 also shows one for real, for that many seconds, and prints what the system answered.
import { _electron } from 'playwright-core';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync } from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';

const D = import.meta.dirname,
  dir = mkdtempSync(path.join(os.tmpdir(), 'texpaper-notify-')),
  P = (n) => path.join(dir, n),
  wait = (ms) => new Promise((r) => setTimeout(r, ms));
const cli = (...a) => {
  const r = spawnSync(process.execPath, [path.join(D, '../dist-cli/texpaper.mjs'), ...a], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
};
const file = P('My paper.texpaper');
cli('new', file, '--title', 'Test');
cli('insert', file, '--latex', 'First text.', '--no-track');
const app = await _electron.launch({
  executablePath: process.env.APP || createRequire(import.meta.url)('electron'),
  args: [...(process.env.APP ? [] : [D]), '--no-sandbox', file],
  env: { ...process.env, EDITOR_DATA: P('data'), EDITOR_NO_UPDATE: '1' },
});
const w = await app.firstWindow();
await w.waitForFunction(() => document.body.dataset.ready === '1' && window.__app?.view, null, { timeout: 60000 });
/** Shows are recorded, not shown. `inFront` stands for the author being in the app, which a server without a desktop cannot say. */
await app.evaluate(({ Notification, BrowserWindow, dialog }) => {
  Object.assign(globalThis, {
    told: [],
    closed: 0,
    inFront: false,
    raised: 0,
    flashed: 0,
    last: null,
    realShow: Notification.prototype.show,
    saveTo: '',
  });
  BrowserWindow.getFocusedWindow = () => (inFront ? BrowserWindow.getAllWindows()[0] : null);
  Notification.isSupported = () => true;
  Notification.prototype.show = function () {
    told.push(`${this.title} | ${this.body}`);
    last = this;
  };
  Notification.prototype.close = function () {
    closed++;
  };
  const b = BrowserWindow.getAllWindows()[0];
  b.focus = () => {
    raised++;
  };
  b.flashFrame = (on) => {
    if (on) flashed++;
  };
  dialog.showSaveDialog = async () => ({ canceled: !saveTo, filePath: saveTo });
  dialog.showMessageBox = async () => ({ response: 2 });
});
const set = (o) => app.evaluate((_e, x) => Object.assign(globalThis, x), o),
  get = (k) => app.evaluate((_e, x) => globalThis[x], k),
  told = () => app.evaluate(() => told.splice(0));
/** The author comes back to the window. */
const back = () =>
  app.evaluate(({ app: a, BrowserWindow }) => {
    a.emit('browser-window-focus', {}, BrowserWindow.getAllWindows()[0]);
  });
const comes = async (re) => {
  for (let i = 0; i < 200; i++) {
    const t = await get('told');
    if (t.length) {
      assert.match(t[0], re);
      await wait(300);
      assert.equal((await told()).length, 1);
      return;
    }
    await wait(100);
  }
  throw new Error(`no notification like ${re}`);
};
const click = (n) => w.getByRole('button', { name: n, exact: true }).first().click(),
  step = async (n, f) => {
    try {
      await f();
    } catch (e) {
      console.log('FAILED', n);
      await app.close().catch(() => {});
      throw e;
    }
    console.log('ok', n);
  };
const hasText = (t) =>
  w.waitForFunction((x) => window.__app.view.state.doc.textContent.includes(x), t, { timeout: 20000 });

await step('a finished export calls the author back, and a click opens the window', async () => {
  await set({ saveTo: P('out.docx') });
  await click('Word');
  await comes(/^Your file is ready \| Choose where to save .*\.docx/);
  await app.evaluate(() => {
    last.emit('click', {});
  });
  assert.equal(await get('raised'), 1);
  await w.keyboard.press('Escape');
  await wait(700);
  assert.deepEqual(await told(), []);
});
await step('coming back takes the notice away', async () => {
  await back();
  assert.equal(await get('closed'), 1);
});
await step('nothing comes while the author is in the app', async () => {
  await set({ inFront: true });
  await click('Word');
  await w.waitForFunction(() => /^Saved to/.test(document.querySelector('.toast')?.textContent ?? ''), null, {
    timeout: 30000,
  });
  await wait(700);
  assert.deepEqual(await told(), []);
  await w.keyboard.press('Escape');
  await set({ inFront: false });
});
await step('an export that cannot be written says why', async () => {
  await set({ saveTo: P('no folder/y.docx') });
  await click('Word');
  for (let i = 0; i < 300 && (await get('told')).length < 2; i++) await wait(100);
  assert.match((await told())[1] ?? '', /^The export did not work \| The folder of y\.docx is not there/);
  await back();
  await w.keyboard.press('Escape');
});
await step('a change by an agent comes once until the author is back', async () => {
  cli('insert', file, '--latex', 'Second text.', '--no-track');
  await hasText('Second text');
  await comes(/^My paper\.texpaper was changed \| /);
  cli('insert', file, '--latex', 'Third text.', '--no-track');
  await hasText('Third text');
  await wait(500);
  assert.deepEqual(await told(), []);
  await back();
  cli('insert', file, '--latex', 'Fourth text.', '--no-track');
  await hasText('Fourth text');
  await comes(/was changed/);
  await back();
});
await step('saving that fails', async () => {
  chmodSync(file, 0o444);
  await w.keyboard.press('Control+s');
  await comes(/^Your paper was not saved \| .*read-only/);
  chmodSync(file, 0o644);
  await back();
});
if (!process.env.APP)
  await step('a new version comes once', async () => {
    await app.evaluate(() => {
      updateForTest(() => {});
      updateForTest(() => {});
    });
    await comes(/^TexPaper 9\.9\.9 is ready/);
  });
await step('when the system refuses, the taskbar or the Dock shows it', async () => {
  const n = await app.evaluate(({ app: a }) => {
    if (a.dock)
      a.dock.bounce = () => {
        flashed++;
        return 0;
      };
    flashed = 0;
    last.emit('failed', {}, 'refused');
    return flashed;
  });
  assert.equal(n, 1);
});
if (process.env.NATIVE)
  await step('the system takes one', async () => {
    const r = await app.evaluate(
      ({ Notification }) =>
        new Promise((ok) => {
          const n = new Notification({ title: 'TexPaper 9.9.9 is ready', body: 'A test of the notification.' });
          globalThis.keep = n;
          n.on('show', () => ok('shown'));
          n.on('failed', (_e, why) => ok(`failed: ${why}`));
          setTimeout(() => ok('no answer'), 15000);
          realShow.call(n);
        }),
    );
    console.log('SYSTEM', process.platform, r);
    await wait(Number(process.env.NATIVE) * 1000);
  });
await app.close().catch(() => {});
