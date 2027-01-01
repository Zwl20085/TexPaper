// Drives the app itself. Needs a build in ../dist, and a screen (xvfb-run -a on a server).
import { fileAt, fileDo } from '../tests/file-menu.mjs';
import { _electron } from 'playwright-core';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  mkdirSync,
  rmdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  copyFileSync,
  existsSync,
  readdirSync,
  writeFileSync,
  unlinkSync,
  chmodSync,
  utimesSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { Files, pickName, writeWhole } from './files.js';

const dir = mkdtempSync(path.join(os.tmpdir(), 'texpaper-')),
  data = path.join(dir, 'data'),
  electron = process.env.APP || createRequire(import.meta.url)('electron');
const P = (n) => path.join(dir, n),
  start = async (...files) => {
    const app = await _electron.launch({
      executablePath: electron,
      args: [
        ...(process.env.APP ? [] : [import.meta.dirname]),
        '--no-sandbox',
        '--use-fake-device-for-media-stream',
        ...files,
      ],
      env: { ...process.env, EDITOR_DATA: data, EDITOR_NO_UPDATE: '1', EDITOR_EMPTY: P('empty.texpaper') },
    });
    await app.evaluate(({ dialog }) => {
      globalThis.asked = [];
      globalThis.reply = 0;
      dialog.showMessageBox = async (_w, o) => {
        asked.push(o.message);
        return { response: reply };
      };
      dialog.showSaveDialog = async () => ({ canceled: !globalThis.saveTo, filePath: globalThis.saveTo });
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [globalThis.openThis] });
    });
    const w = await app.firstWindow();
    await ready(w);
    return { app, w };
  };
const ready = (w) =>
  w.waitForFunction(() => document.body.dataset.ready === '1' && window.__app?.view, null, { timeout: 60000 });
const text = (w) => w.evaluate(() => window.__app.view.state.doc.textContent),
  type = (w, t) =>
    w.evaluate((x) => {
      const v = window.__app.view;
      v.dispatch(v.state.tr.insertText(x, 1));
    }, t);
const set = (app, o) => app.evaluate((_e, x) => Object.assign(globalThis, x), o),
  asked = (app) => app.evaluate(() => globalThis.asked.splice(0));
const shut = async (app, w) => {
  const gone = app.waitForEvent('close');
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
  await gone;
};
const until = async (f, m) => {
  for (let i = 0; i < 100; i++) {
    if (await f()) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(m);
};
let app, w;
/** A step that fails says what the page and the dialogs showed, since the run on GitHub cannot be looked at. */
const step = async (n, f) => {
  try {
    await f();
  } catch (e) {
    console.log(
      'FAILED',
      n,
      '| message:',
      await w?.evaluate(() => document.querySelector('.toast')?.textContent, null).catch(() => '?'),
      '| dialogs:',
      await app?.evaluate(() => globalThis.asked).catch(() => '?'),
    );
    throw e;
  }
  console.log('ok', n);
};

await step('names', () => {
  assert.equal(pickName(['', ' Ada \0', 'x']), 'Ada');
  assert.equal(pickName([null, undefined, 'login']), 'login');
});
await step('a file belongs to one paper, and a write leaves nothing behind', async () => {
  const f = new Files(P('f.json'));
  await f.set('a', { path: '/x' });
  await f.set('b', { path: '/x' });
  assert.equal(f.idOf('/x'), 'b');
  assert.equal(new Files(P('f.json')).idOf('/x'), 'b');
  await writeWhole(P('w'), 'one');
  await writeWhole(P('w'), 'two');
  assert.equal(readFileSync(P('w'), 'utf8'), 'two');
  assert(!readdirSync(dir).some((x) => x.endsWith('.tmp')));
});

({ app, w } = await start());
await step('starts, and LaTeX builds the page', async () => {
  await w.waitForFunction(() => window.__app.build?.pdf?.length > 1000, null, { timeout: 60000 });
  assert((await w.evaluate(() => window.desktop.user)).length > 0);
});
await step('the page on the right and the name for Track Changes work', async () => {
  await w.waitForFunction(
    () =>
      [...document.querySelectorAll('.pdfhost canvas')].some(
        (c) =>
          c.width > 100 &&
          c
            .getContext('2d')
            .getImageData(0, 0, c.width, c.height)
            .data.some((x) => x < 90),
      ),
    null,
    { timeout: 30000 },
  );
  await w.evaluate(() => {
    document.querySelector('.name').blur();
    window.__app.view.focus();
  });
  await w.keyboard.press('Control+Alt+t');
  await w.keyboard.type('zq');
  assert.equal(
    await w.evaluate(() => {
      let a = '';
      window.__app.view.state.doc.descendants((n) => {
        for (const m of n.marks) if (m.type.name === 'ins') a = m.attrs.author;
      });
      return a === window.desktop.user && a !== '';
    }),
    true,
  );
  await w.keyboard.press('Control+z');
  await w.keyboard.press('Control+Alt+t');
});
await step('[w13] the blue line moves the window like the title bar, and its buttons and the name do not', async () => {
  const at = (s, k = 0.5) =>
      w.evaluate(
        ([q, f]) => {
          const e = document.querySelector(q),
            r = e.getBoundingClientRect();
          return {
            x: r.left + r.width * f,
            y: r.top + r.height / 2,
            drags: getComputedStyle(e).getPropertyValue('app-region'),
          };
        },
        [s, k],
      ),
    bar = await at('.titlebar'),
    blue = await at('.top'),
    gap = await at('.top .grow'),
    name = await at('.name'),
    beside = await at('.namebox', 0.1),
    undo = await at('.top button[title^="Undo"]');
  assert.equal(await w.evaluate(() => document.querySelector('.titlebar').offsetHeight), 32);
  assert.deepEqual(
    [bar, blue, name, undo].map((p) => p.drags),
    ['drag', 'drag', 'no-drag', 'no-drag'],
  );
  // A click on the line closes an open menu, so the page has to get it.
  await w.evaluate(() => window.__app.view.focus());
  await w.keyboard.press('Control+/');
  await w.waitForSelector('.popup');
  assert.equal((await at('.top')).drags, 'no-drag');
  await w.mouse.click(gap.x, gap.y);
  await w.waitForSelector('.popup', { state: 'detached' });
  assert.equal((await at('.top')).drags, 'drag');
  await w.click('.tab:has-text("File")');
  await w.waitForSelector('.fs');
  assert.equal((await at('.top')).drags, 'no-drag');
  assert.equal(await w.evaluate(() => document.querySelector('.fs').getBoundingClientRect().top), 32);
  await w.keyboard.press('Escape');
  await w.waitForSelector('.fs', { state: 'detached' });
  if (process.platform !== 'win32') return;
  // What Windows itself takes each place for: 2 is the title bar, 1 the page.
  const { hwnd, px } = await app.evaluate(
      ({ BrowserWindow, screen }, all) => {
        const b = BrowserWindow.getAllWindows()[0],
          o = b.getContentBounds();
        return {
          hwnd: String(b.getNativeWindowHandle().readBigUInt64LE()),
          px: all.map((p) => screen.dipToScreenPoint({ x: Math.round(o.x + p.x), y: Math.round(o.y + p.y) })),
        };
      },
      [bar, gap, beside, name, undo].map(({ x, y }) => ({ x, y })),
    ),
    asks = px.map(
      (p) => `[U.W]::SendMessage([IntPtr]${hwnd}, 0x84, [IntPtr]0, [IntPtr]${(p.y << 16) | (p.x & 0xffff)})`,
    ),
    r = spawnSync(
      'powershell',
      [
        '-NoProfile',
        '-Command',
        `Add-Type -Namespace U -Name W -MemberDefinition '[DllImport("user32.dll")] public static extern IntPtr SendMessage(IntPtr h, uint m, IntPtr w, IntPtr l);'; ${asks.join('; ')}`,
      ],
      { encoding: 'utf8' },
    );
  assert.deepEqual(r.stdout.trim().split(/\s+/), ['2', '2', '2', '1', '1'], r.stderr);
});
await step('an export says where it went, or that it failed', async () => {
  const said = (re) =>
      w.waitForFunction((r) => new RegExp(r).test(document.querySelector('.toast')?.textContent ?? ''), re, {
        timeout: 60000,
      }),
    click = (n) => w.getByRole('button', { name: n, exact: true }).first().click();
  await set(app, { saveTo: P('out.docx') });
  await click('Word');
  await said('^Saved to out\\.docx');
  assert.equal(readFileSync(P('out.docx')).subarray(0, 2).toString(), 'PK');
  await w.keyboard.press('Escape');
  await set(app, { saveTo: P('no such folder/y.pdf') });
  await click('PDF');
  await said('folder of y\\.pdf is not there');
});
await step('saves to a file with its own extension', async () => {
  await type(w, 'Alpha ');
  await set(app, { saveTo: P('My paper') });
  await w.keyboard.press('Control+s');
  await until(() => existsSync(P('My paper.texpaper')), 'no file');
  await w.waitForFunction(() => document.querySelector('.name').value === 'My paper');
  assert.equal(readFileSync(P('My paper.texpaper')).subarray(0, 2).toString(), 'PK');
  await w.waitForFunction(() => document.querySelector('.titlebar').textContent === 'My paper.texpaper - TexPaper');
});
await step('closing asks only when the file is behind', async () => {
  await until(() => w.evaluate(() => document.querySelector('.saved').textContent.startsWith('Saved')), 'not stored');
  await type(w, 'Beta ');
  await set(app, { reply: 2 });
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
  await until(async () => (await app.evaluate(() => globalThis.asked.length)) === 1, 'no question');
  assert.match((await asked(app))[0], /My paper\.texpaper/);
  assert.match(await text(w), /^Beta Alpha/);
  await set(app, { reply: 0 });
  await shut(app, w);
});
const saved = readFileSync(P('My paper.texpaper'));
await step('opens the file it was started with, and Save goes back to it', async () => {
  ({ app, w } = await start(P('My paper.texpaper')));
  assert.match(await text(w), /^Beta Alpha/);
  await type(w, 'Gamma ');
  await w.keyboard.press('Control+s');
  await w.waitForFunction(() => document.querySelector('.saved').textContent === 'Saved to My paper.texpaper');
  await until(() => !readFileSync(P('My paper.texpaper')).equals(saved), 'not written');
  assert.deepEqual(await asked(app), []);
});
await step('a name typed in the box stays; a folder that is gone gives a plain message and another place', async () => {
  await w.evaluate(() => {
    const b = document.querySelector('.name');
    b.value = 'Better name';
    b.dispatchEvent(new Event('change'));
  });
  await w.evaluate(() => window.__app.view.focus());
  await w.keyboard.press('Control+s');
  await w.waitForFunction(() => /^Saved to My paper/.test(document.querySelector('.toast')?.textContent ?? ''));
  assert.equal(await w.evaluate(() => document.querySelector('.name').value), 'Better name');
  mkdirSync(P('stick'));
  await set(app, { saveTo: P('stick/s.texpaper') });
  await fileDo(w, 'Save as…');
  await until(() => existsSync(P('stick/s.texpaper')), 'not saved there');
  renameSync(P('stick'), P('gone'));
  await type(w, 'Kappa ');
  await w.evaluate(() => window.__app.view.focus());
  await w.keyboard.press('Control+s');
  await w.waitForFunction(() =>
    /folder of s\.texpaper is not there/.test(document.querySelector('.toast')?.textContent ?? ''),
  );
  await set(app, { saveTo: P('My paper.texpaper') });
  await w.locator('.toast button', { hasText: 'Save as' }).click();
  await w.waitForFunction(() => /^Saved to My paper/.test(document.querySelector('.toast')?.textContent ?? ''));
  await w.evaluate(() => {
    const v = window.__app.view;
    v.dispatch(v.state.tr.delete(1, 7));
  });
  await w.keyboard.press('Control+s');
  await w.waitForTimeout(500);
});
await step('after Don’t save the file opens as it is, and the unsaved words can be had back', async () => {
  await type(w, 'Delta ');
  await set(app, { reply: 1 });
  await shut(app, w);
  ({ app, w } = await start(P('My paper.texpaper')));
  assert.match(await text(w), /^Gamma Beta/);
  await w.locator('.toast button', { hasText: 'Open my version' }).click();
  await w.waitForFunction(() => /^Delta Gamma Beta/.test(window.__app.view.state.doc.textContent));
  await set(app, { reply: 1 });
  await shut(app, w);
});
await step('a file changed by someone else wins, and is not overwritten without a question', async () => {
  writeFileSync(P('My paper.texpaper'), saved);
  ({ app, w } = await start(P('My paper.texpaper')));
  assert.match(await text(w), /^Beta Alpha/);
  await w.waitForTimeout(300);
  copyFileSync(P('w'), P('My paper.texpaper'));
  await type(w, 'Eta ');
  await set(app, { reply: 2 });
  await w.keyboard.press('Control+s');
  await until(async () => (await app.evaluate(() => globalThis.asked.length)) === 1, 'no question');
  assert.equal(readFileSync(P('My paper.texpaper'), 'utf8'), 'two');
  await asked(app);
  await set(app, { reply: 1 });
  await w.keyboard.press('Control+s');
  await until(() => readFileSync(P('My paper.texpaper')).length > 1000, 'not replaced');
});
await step('a second file opens in a window of its own; the same file only once', async () => {
  copyFileSync(P('My paper.texpaper'), P('Zweites Ü 二.texpaper'));
  const open = (f) => app.evaluate(({ app: a }, x) => a.emit('second-instance', {}, ['app', x], '/'), f);
  const next = app.waitForEvent('window');
  await open(P('Zweites Ü 二.texpaper'));
  const w2 = await next;
  await ready(w2);
  assert.match(await text(w2), /^Eta Beta/);
  assert.equal(await w2.evaluate(() => document.querySelector('.name').value), 'Zweites Ü 二');
  await open(P('My paper.texpaper'));
  await w.waitForTimeout(700);
  assert.equal(app.windows().length, 2);
  const gone = app.waitForEvent('close');
  await app.evaluate(({ app: a }) => a.quit());
  await gone;
});
await step('an update keeps every open paper, unsaved words and settings, without a question', async () => {
  ({ app, w } = await start(P('My paper.texpaper')));
  await type(w, 'Theta ');
  const file = readFileSync(P('My paper.texpaper')),
    zoom = await w.evaluate(() => {
      document.querySelector('[aria-label="Zoom in"]').click();
      return localStorage.getItem('zoom');
    });
  const next = app.waitForEvent('window');
  await app.evaluate(({ app: a }, x) => a.emit('second-instance', {}, ['app', x], '/'), P('Zweites Ü 二.texpaper'));
  const w2 = await next;
  await ready(w2);
  await type(w2, 'Iota ');
  await w.waitForFunction(() =>
    document.querySelector('.saved').textContent.startsWith('Saved in the app, not yet in '),
  );
  await app.evaluate(() => globalThis.updateForTest(null));
  const soon = w.getByRole('button', { name: /Getting version 9\.9\.9/ });
  await soon.waitFor();
  assert(await soon.isDisabled());
  await app.evaluate(({ app: a }) => globalThis.updateForTest(() => a.exit(0)));
  await w.getByRole('button', { name: /Version 9\.9\.9 is ready/ }).waitFor();
  const gone = app.waitForEvent('close');
  await w.getByRole('button', { name: /Version 9\.9\.9/ }).click();
  await gone;
  assert(readFileSync(P('My paper.texpaper')).equals(file));
  assert(JSON.parse(readFileSync(path.join(data, 'window.json'), 'utf8')).width > 300);
  ({ app, w } = await start());
  await until(() => app.windows().length === 2, 'one window');
  for (const x of app.windows()) await ready(x);
  assert.deepEqual((await Promise.all(app.windows().map(text))).map((t) => t.slice(0, 5).trim()).sort(), [
    'Iota',
    'Theta',
  ]);
  assert.equal(await w.evaluate(() => localStorage.getItem('zoom')), zoom);
  await set(app, { reply: 1 });
  const end = app.waitForEvent('close');
  await app.evaluate(({ app: a }) => a.quit());
  await end;
  assert(!readdirSync(data).some((x) => x.endsWith('.tmp')));
});
await step('the pages go to a window on another screen, follow the text, and come back', async () => {
  ({ app, w } = await start());
  await w.waitForFunction(() => window.__app.build?.pdf?.length > 1000, null, { timeout: 60000 });
  await app.evaluate(({ screen, BrowserWindow }) => {
    const one = screen.getPrimaryDisplay(),
      two = {
        ...one,
        id: 77,
        bounds: { x: 1600, y: 0, width: 1400, height: 1000 },
        workArea: { x: 1600, y: 0, width: 1400, height: 960 },
      };
    screen.getAllDisplays = () => [one, two];
    BrowserWindow.getAllWindows()[0].setBounds({ x: 0, y: 0, width: 1500, height: 900 });
  });
  const next = app.waitForEvent('window');
  await w.click('.ph button:has-text("Second screen")');
  let p = await next;
  const drawn = () =>
    p.waitForFunction(() => [...document.querySelectorAll('.pv canvas')].some((c) => c.width > 100), null, {
      timeout: 30000,
    });
  await drawn();
  const box = () =>
    app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()
        .find((x) => x.webContents.getURL().endsWith('preview.html'))
        ?.getNormalBounds(),
    );
  assert((await box()).x >= 1500, JSON.stringify(await box()));
  assert.equal(await w.isVisible('.pdfpane'), false);
  await w.reload();
  await ready(w);
  await w.waitForFunction(() => document.body.classList.contains('nopdf'));
  await type(w, 'Zeta ');
  await p.waitForFunction(() => /built in/.test(document.querySelector('.pvs').textContent));
  assert.equal(app.windows().length, 2);
  await p.close();
  await w.waitForSelector('.pdfpane canvas');
  await shut(app, w);
});
await step('[WN5] windows of a screen that is gone come back, and the others stay', async () => {
  ({ app, w } = await start());
  const gone = (x, y, width, height) =>
    app.evaluate(
      async ({ BrowserWindow, screen }, b) => {
        const p = BrowserWindow.getAllWindows()[0];
        p.setBounds(b);
        await new Promise((ok) => setTimeout(ok, 300));
        const was = p.getBounds();
        screen.emit('display-removed', {}, {});
        await new Promise((ok) => setTimeout(ok, 900));
        return { was, now: p.getBounds(), a: screen.getPrimaryDisplay().workArea };
      },
      { x, y, width, height },
    );
  const inside = ({ now: b, a }) =>
    b.x >= a.x && b.y >= a.y && b.x + b.width <= a.x + a.width && b.y + b.height <= a.y + a.height;
  let r = await gone(9000, 200, 800, 500);
  assert(r.was.x > r.a.width && inside(r), JSON.stringify(r));
  r = await gone(-3000, -900, 5000, 4000);
  assert(inside(r), JSON.stringify(r));
  r = await gone(r.a.width - 700, 100, 1440, 800);
  assert.deepEqual(r.now, r.was, 'a window that can still be moved stays');
  // Wide enough for the pane in the next steps, which start with this size.
  r = await gone(40, 30, 1440, 900);
  assert.deepEqual(r.now, r.was);
  await shut(app, w);
});
await step('closing the paper closes its preview', async () => {
  ({ app, w } = await start());
  await w.waitForFunction(() => window.__app.build?.pdf?.length > 1000, null, { timeout: 60000 });
  const next = app.waitForEvent('window');
  await w.click('.ph button:has-text("Second screen")');
  await next;
  await w.waitForTimeout(800);
  const gone = app.waitForEvent('close');
  await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()
      .find((x) => x.webContents.getURL().endsWith('index.html'))
      .close(),
  );
  await gone;
});
await step('an update with the preview open closes both, and the paper comes back', async () => {
  ({ app, w } = await start());
  await w.waitForFunction(() => window.__app.build?.pdf?.length > 1000, null, { timeout: 60000 });
  await type(w, 'Omega ');
  const next = app.waitForEvent('window');
  await w.click('.ph button:has-text("Second screen")');
  await next;
  await w.waitForTimeout(800);
  await app.evaluate(({ app: a }) => globalThis.updateForTest(() => a.quit()));
  const gone = app.waitForEvent('close');
  await w.getByRole('button', { name: /Version 9\.9\.9/ }).click();
  await gone;
  ({ app, w } = await start());
  assert.match(await text(w), /^Omega/);
  await set(app, { reply: 1 });
  const end = app.waitForEvent('close');
  await app.evaluate(({ app: a }) => a.quit());
  await end;
});
/** The command inside the app, run the way its launcher does. */
const inApp =
    process.env.APP && path.join(path.dirname(process.env.APP), 'resources', 'app.asar', 'cli', 'texpaper.mjs'),
  cli = (...a) => {
    const r = spawnSync(electron, [inApp || path.join(import.meta.dirname, '..', 'dist-cli', 'texpaper.mjs'), ...a], {
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
      encoding: 'utf8',
    });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout;
  };
await step('an agent changes the file of an open paper: the page follows, as tracked changes', async () => {
  const f = P('Agent paper.texpaper'),
    said = (re) =>
      w.waitForFunction((r) => new RegExp(r).test(document.querySelector('.toast')?.textContent ?? ''), re, {
        timeout: 30000,
      });
  cli('new', f, '--journal', 'tpel', '--title', 'First title');
  cli(
    'insert',
    f,
    '--latex',
    'The losses fall by ten percent.\n\n\\begin{equation}\nx = y^2\n\\end{equation}',
    '--section',
    'Introduction',
    '--no-track',
  );
  ({ app, w } = await start(f));
  assert.match(await text(w), /First title/);
  const say = cli('replace', f, '--find', 'ten percent', '--with', '10\\%', '--author', 'Robo');
  assert.match(say, /as tracked changes/);
  await said('changed by another program.*tracked change');
  assert.deepEqual(
    await w.evaluate(() => {
      const o = [];
      window.__app.view.state.doc.descendants((n) => {
        for (const m of n.marks) if (/ins|del/.test(m.type.name)) o.push(`${m.type.name} ${m.attrs.author} ${n.text}`);
      });
      return o;
    }),
    ['del Robo ten percent', 'ins Robo 10%'],
  );
  await until(() => w.evaluate(() => document.querySelector('.saved').textContent.startsWith('Saved')), 'not stored');
  await type(w, 'My ');
  cli('edit', f, 'keywords', '--latex', 'Losses, gains');
  await said('Your own unsaved changes are still here');
  assert.match(await text(w), /^My First title.*gains/s);
  await w.keyboard.press('Control+s');
  await said('^Saved to Agent');
  assert.match(cli('read', f), /My First title[^]*gains/);
  await w.reload();
  await ready(w);
  await w.waitForTimeout(500);
  await type(w, 'Now ');
  cli('replace', f, '--find', 'fall by', '--with', 'drop by');
  await said('Your own unsaved changes are still here');
  assert.match(await text(w), /^Now My First title.*drop by/s);
  await w.keyboard.press('Control+s');
  await said('^Saved to Agent');
  cli('edit', f, 'title', '--latex', 'First title', '--no-track');
  await said('You see the new version');
  await w.evaluate(() => {
    const v = window.__app.view,
      s = v.state.schema;
    let at = 0;
    v.state.doc.forEach((n, p) => {
      if (n.type.name === 'bibliography') at = p + n.nodeSize - 1;
    });
    v.dispatch(v.state.tr.insert(at, s.nodes.bibitem.create({ id: 'mine' }, s.text('My source.'))));
  });
  cli('add-references', f, '--bibtex', '@book{theirs, author={Kim, C.}, title={Drives}, year=2019}');
  await said('Your own unsaved changes are still here');
  await w.keyboard.press('Control+s');
  await said('^Saved to Agent');
  assert.match(cli('read', f), /ref:mine[^]*ref:theirs/);
  await set(app, { reply: 1 });
  for (let i = 0; i < 4; i++) {
    const was = await w.evaluate(() => window.__app.view.state.doc.child(0).textContent.length);
    await type(w, `K${i} `);
    cli('edit', f, 'keywords', '--latex', `Key word ${i}`, '--no-track');
    await w.keyboard.press('Control+s');
    await until(async () => cli('read', f).includes(`K${i} `), 'not saved');
    assert.ok(cli('read', f).includes(`Key word ${i}`));
    assert((await w.evaluate(() => window.__app.view.state.doc.child(0).textContent.length)) > was);
  }
  assert.deepEqual(await asked(app), []);
  await w.waitForTimeout(1800);
  cli('edit', f, 'title', '--latex', 'First title', '--no-track');
  await said('You see the new version');
  await type(w, 'Mine ');
  cli('edit', f, 'title', '--latex', 'First title again', '--no-track');
  cli('edit', f, 'keywords', '--latex', 'Losses, converters');
  await said('changes here at the same place');
  assert.match(await text(w), /^Mine First title/);
  assert.doesNotMatch(await text(w), /converters/);
  await w.locator('.toast button', { hasText: 'Show the file' }).click();
  await said('You see the new version');
  assert.match(await text(w), /^First title again.*converters/s);
  await w.evaluate(() => window.__app.view.focus());
  await w.keyboard.press('Control+z');
  assert.match(await text(w), /^Mine First title/);
  await w.keyboard.press('Control+y');
  assert.match(await text(w), /^First title/);
  await set(app, { reply: 1 });
  await w.waitForTimeout(800);
  assert.deepEqual(await asked(app), []);
});
await step('Word and PDF files from the command are those from the buttons', async () => {
  const f = P('Agent paper.texpaper'),
    said = (re) =>
      w.waitForFunction((r) => new RegExp(r).test(document.querySelector('.toast')?.textContent ?? ''), re, {
        timeout: 60000,
      });
  await w.keyboard.press('Control+s');
  await said('^Saved to Agent');
  for (const [n, ext] of [
    ['Word', 'docx'],
    ['PDF', 'pdf'],
  ]) {
    await set(app, { saveTo: P(`button.${ext}`) });
    await w.getByRole('button', { name: n, exact: true }).first().click();
    await said(`^Saved to button\\.${ext}`);
    cli('export', f, P(`command.${ext}`));
    assert(readFileSync(P(`button.${ext}`)).equals(readFileSync(P(`command.${ext}`))), ext);
  }
  writeFileSync(
    P('dot.svg'),
    '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="40"><rect width="80" height="40" fill="#fff"/><circle cx="20" cy="20" r="9" fill="#c00"/></svg>',
  );
  assert.match(cli('add-figure', f, P('dot.svg'), '--caption', 'A dot', '--label', 'fig:dot'), /figures\/dot-\w+\.pdf/);
  await said('changed by another program');
  assert.equal(await w.evaluate(() => window.__app.assets.map.size), 1);
  assert.match(cli('check', f), /builds without problems, 1 page/);
  await fileDo(w, 'Connect an AI agent…');
  assert.match(await w.locator('dialog').innerText(), /claude mcp add/);
  if (process.env.SHOT) await w.screenshot({ path: process.env.SHOT });
  await w.keyboard.press('Escape');
  await set(app, { reply: 1 });
  await shut(app, w);
});
await step('the empty paper behind New in the menu of Windows opens, and Save goes back to it', async () => {
  const f = P('New TexPaper paper.texpaper'),
    cli = path.join(import.meta.dirname, '..', 'dist-cli', 'texpaper.mjs');
  assert.equal(spawnSync(process.execPath, [cli, 'new', f]).status, 0);
  const empty = readFileSync(f);
  copyFileSync(f, P('empty.texpaper'));
  ({ app, w } = await start(f));
  assert.equal(await text(w), 'Introduction');
  assert.equal(await w.evaluate(() => document.querySelector('.name').value), 'New TexPaper paper');
  // Looking at it is no change, so closing asks nothing.
  await shut(app, w);
  assert(readFileSync(f).equals(empty));
  ({ app, w } = await start(f));
  await type(w, 'Fresh ');
  await w.keyboard.press('Control+s');
  await until(() => !readFileSync(f).equals(empty), 'not written');
  assert.deepEqual(await asked(app), []);
  await shut(app, w);
});
await step(
  '[NM1] a second new paper under the name of a renamed one opens empty, and keeps to its own file',
  async () => {
    const f = P('New TexPaper paper.texpaper'),
      empty = readFileSync(P('empty.texpaper'));
    writeFileSync(f, empty);
    ({ app, w } = await start(f));
    await type(w, 'First ');
    // The same file again only shows its window.
    const again = () => app.evaluate(({ app: a }, x) => void a.emit('second-instance', {}, ['x', x], ''), f);
    await again();
    await w.waitForTimeout(1000);
    assert.equal(app.windows().length, 1);
    renameSync(f, P('Renamed.texpaper'));
    writeFileSync(f, empty);
    const next = app.waitForEvent('window');
    await again();
    const x = await next;
    await ready(x);
    assert.equal(await text(x), 'Introduction');
    await w.waitForFunction(() => !/New TexPaper/.test(document.querySelector('.titlebar').textContent));
    // The first paper keeps its words and asks for a place.
    await set(app, { saveTo: P('First.texpaper') });
    await w.keyboard.press('Control+s');
    await until(() => existsSync(P('First.texpaper')), 'not asked for a place');
    assert(readFileSync(f).equals(empty));
    assert.match(await text(w), /^First /);
    const gone = app.waitForEvent('close');
    await app.evaluate(({ app: a }) => a.quit());
    await gone;
  },
);
await step(
  'spoken comments: the microphone is allowed, the camera is not, and closing keeps what was said',
  async () => {
    const f = P('Voice.texpaper');
    copyFileSync(P('My paper.texpaper'), f);
    ({ app, w } = await start(f));
    assert.equal(
      await w.evaluate(() =>
        navigator.mediaDevices.getUserMedia({ video: true }).then(
          () => 'given',
          (e) => e.name,
        ),
      ),
      'NotAllowedError',
    );
    const count = () => w.evaluate(() => window.__app.view.state.doc.attrs.voice.length);
    const record = async () => {
      await w.click('.tab:has-text("Review")');
      await w.click('.pane:not([hidden]) button[aria-label="Record comments"]');
      await w.waitForSelector('.recbar');
      await w.waitForTimeout(1600);
    };
    await record();
    await w.click('.recbar button:has-text("Done")');
    await w.waitForSelector('.vcard');
    assert.equal(await count(), 1);
    await w.waitForTimeout(300);
    await record();
    await set(app, { reply: 0 });
    const gone = app.waitForEvent('close');
    await app.evaluate(({ app: a }) => a.quit());
    await gone;
    ({ app, w } = await start(f));
    assert.equal(await count(), 2);
    assert.equal(await w.evaluate(() => window.__app.assets.map.size >= 2), true);
    await set(app, { reply: 1 });
    await shut(app, w);
  },
);
await step('a damaged file gives a message, and the last paper is still there', async () => {
  writeFileSync(P('bad.texpaper'), 'not a zip');
  ({ app, w } = await start(P('bad.texpaper')));
  await w.waitForFunction(() => /Could not open/.test(document.querySelector('.toast')?.textContent ?? ''));
  assert((await text(w)).length > 50);
  await shut(app, w);
});
await step('leaving a paper asks when its file is behind, and the top bar tells the truth', async () => {
  const A = P('Leave A.texpaper'),
    B = P('Leave B.texpaper'),
    head = (re) =>
      w.waitForFunction((r) => new RegExp(r).test(document.querySelector('.saved').textContent), re, {
        timeout: 15000,
      }),
    said = (re) =>
      w.waitForFunction((r) => new RegExp(r).test(document.querySelector('.toast')?.textContent ?? ''), re, {
        timeout: 15000,
      });
  const menu = (n) => fileDo(w, n),
    has = (f, t) => cli('read', f).includes(t);
  for (const f of [A, B]) cli('new', f, '--title', path.basename(f, '.texpaper'));
  ({ app, w } = await start(A));
  await app.evaluate(({ dialog }, f) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [f] });
  }, B);
  await head('^Saved to Leave A');
  await type(w, 'One ');
  await head('not yet in Leave A');
  await set(app, { reply: 2 });
  await menu('New');
  await until(async () => (await app.evaluate(() => globalThis.asked.length)) === 1, 'no question at New');
  await asked(app);
  assert.match(await text(w), /^One Leave A/);
  await set(app, { reply: 0 });
  await menu('Open…');
  await w.waitForFunction(() => /^Leave B/.test(window.__app.view.state.doc.textContent));
  assert(has(A, 'One'));
  assert.equal((await asked(app)).length, 1);
  await head('^Saved to Leave B');
  await type(w, 'Two ');
  await set(app, { reply: 1 });
  await menu('New');
  await head('not in a file yet');
  assert(!has(B, 'Two'));
  assert.equal((await asked(app)).length, 1);
  await menu('Open…');
  await said('Leave B.texpaper as it was saved');
  assert.deepEqual(await asked(app), []);
  assert.match(await text(w), /^Leave B/);
  await w.locator('.toast button', { hasText: 'Open my version' }).click();
  await w.waitForFunction(() => /^Two Leave B/.test(window.__app.view.state.doc.textContent));
  await head('not yet in Leave B');
  await fileAt(w);
  await w.locator('.fs .recent small', { hasText: 'in no file' }).first().waitFor();
  await w.keyboard.press('Escape');
  await app.evaluate(() => process.kill(process.pid, 'SIGKILL')).catch(() => {});
  await new Promise((r) => setTimeout(r, 1000));
  ({ app, w } = await start(B));
  await said('newest version.*not in Leave B');
  assert.match(await text(w), /^Two Leave B/);
  await w.locator('.toast button', { hasText: 'Show the file' }).click();
  await w.waitForFunction(() => /^Leave B/.test(window.__app.view.state.doc.textContent));
  await head('^Saved to Leave B');
  await w.evaluate(() => window.__app.view.focus());
  await w.keyboard.press('Control+z');
  await head('not yet in Leave B');
  await set(app, { reply: 1 });
  await shut(app, w);
  cli('edit', B, 'keywords', '--latex', 'Others', '--no-track');
  ({ app, w } = await start(B));
  await said('Your own version has changes');
  assert.match(await text(w), /^Leave B.*Others/s);
  await w.locator('.toast button', { hasText: 'Open my version' }).click();
  await w.waitForFunction(() => /^Two Leave B/.test(window.__app.view.state.doc.textContent));
  await head('not in a file yet');
  await shut(app, w);
  ({ app, w } = await start(A));
  await head('^Saved to Leave A');
  unlinkSync(A);
  await head('gone from its folder');
  await set(app, { reply: 0 });
  await shut(app, w);
  assert(has(A, 'One'));
});
await step('two windows, a full store and a read-only file: nothing is lost without a question', async () => {
  const A = P('Two A.texpaper'),
    B = P('Two B.texpaper'),
    said = (x, re) =>
      x.waitForFunction((r) => new RegExp(r).test(document.querySelector('.toast')?.textContent ?? ''), re, {
        timeout: 15000,
      }),
    menu = (x, n) => fileDo(x, n);
  for (const f of [A, B]) cli('new', f, '--title', path.basename(f, '.texpaper'));
  ({ app, w } = await start(A));
  const next = app.waitForEvent('window');
  await app.evaluate(({ app: a }, x) => a.emit('second-instance', {}, ['app', x], '/'), B);
  const w2 = await next;
  await ready(w2);
  const before = readFileSync(B);
  await set(app, { saveTo: B });
  await menu(w, 'Save as…');
  await said(w, 'open in another window');
  assert(readFileSync(B).equals(before));
  chmodSync(A, 0o444);
  await type(w, 'One ');
  await w.evaluate(() => window.__app.view.focus());
  await w.keyboard.press('Control+s');
  await said(w, 'read-only');
  assert(!cli('read', A).includes('One'));
  chmodSync(A, 0o644);
  const full = (x) =>
    x.evaluate(() => {
      window.put = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = () => {
        throw new DOMException('full', 'QuotaExceededError');
      };
    });
  await full(w);
  await full(w2);
  await type(w, 'Lost ');
  await type(w2, 'Gone ');
  await set(app, { reply: 2 });
  await app.evaluate(() =>
    globalThis.updateForTest(() => {
      globalThis.updated = true;
    }),
  );
  await w.getByRole('button', { name: /Version 9/ }).click();
  await until(() => app.evaluate(() => globalThis.asked.length > 0), 'an update asks nothing');
  assert.equal(await app.evaluate(() => !!globalThis.updated), false);
  await asked(app);
  assert(!existsSync(path.join(data, 'reopen.json')), 'the next start would open extra windows');
  await set(app, { reply: 2 });
  await w.evaluate(() => window.__app.view.focus());
  await app.evaluate(({ dialog }, f) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [f] });
  }, A);
  await menu(w, 'Open…');
  await until(() => app.evaluate(() => globalThis.asked.length > 0), 'the same file replaces the words');
  await asked(app);
  assert.match(await text(w), /^Lost One/);
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
  await until(() => app.evaluate(() => globalThis.asked.length > 0), 'closing asks nothing');
  assert.equal(app.windows().length, 2);
  await asked(app);
  for (const x of [w, w2]) await x.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  for (const x of [w, w2]) {
    await x.reload();
    await ready(x);
  }
  assert.match(await text(w), /^Lost One Two A/);
  assert.match(await text(w2), /^Gone Two B/);
  await set(app, { reply: 0 });
  const gone = app.waitForEvent('close');
  await app.evaluate(({ app: a }) => a.quit());
  await gone;
  assert(cli('read', A).includes('Lost One'));
  assert(cli('read', B).includes('Gone Two'));
});
await step('[KK4] a file held by another program is in use, not changed by somebody', async () => {
  // A folder in the place of the file cannot be read either, on every system.
  const f = P('Held.texpaper'),
    hold = () => {
      renameSync(f, P('aside'));
      mkdirSync(f);
    },
    free = () => {
      rmdirSync(f);
      renameSync(P('aside'), f);
    };
  cli('new', f, '--title', 'Held');
  ({ app, w } = await start(f));
  const save = async (t) => {
    await type(w, t);
    await w.evaluate(() => window.__app.view.focus());
    await w.keyboard.press('Control+s');
  };
  await app.evaluate(({ dialog }) => {
    dialog.showMessageBox = (_w, o) =>
      new Promise((ok) => {
        asked.push(o.message);
        o.signal?.addEventListener('abort', () => ok({ response: o.cancelId }));
        if (reply < 9) ok({ response: reply });
      });
  });
  await set(app, { reply: 2 });
  hold();
  await save('One ');
  await until(() => app.evaluate(() => globalThis.asked.length > 0), 'no question');
  assert.match((await asked(app)).join(), /in use by another program/);
  free();
  assert(!cli('read', f).includes('One'));
  await set(app, { reply: 9 });
  hold();
  await save('Two ');
  await until(() => app.evaluate(() => globalThis.asked.length > 0), 'no question');
  free();
  await until(() => cli('read', f).includes('Two One'), 'saving does not go on when the file is free');
  assert.equal((await asked(app)).length, 1);
  await shut(app, w);
});
await step('text in an open box is not lost at closing or Ctrl+S; what a crash left is cleared', async () => {
  const f = P('Box.texpaper'),
    old = P('~Box.texpaper.a1b2c3.tmp');
  cli('new', f, '--title', 'Box');
  writeFileSync(old, 'x');
  utimesSync(old, 1, 1);
  ({ app, w } = await start(f));
  await w.evaluate(() => {
    const v = window.__app.view;
    v.focus();
  });
  await w.keyboard.press('Alt+=');
  await w.locator('dialog textarea').waitFor();
  await w.locator('dialog textarea').fill('x = y^2');
  await w.keyboard.press('Control+s');
  await w.locator('.finish', { hasText: 'Not saved' }).waitFor();
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
  await w.locator('.finish', { hasText: 'Finish the box first' }).waitFor();
  assert.equal(app.windows().length, 1);
  await w.locator('dialog button', { hasText: /^OK$/ }).click();
  await w.waitForFunction(() => window.__app.toLatex(window.__app.view.state.doc).tex.includes('x = y^2'));
  await w.keyboard.press('Control+s');
  await until(() => cli('read', f).includes('x = y^2'), 'not saved');
  assert(!existsSync(old));
  await shut(app, w);
});
await step('[TT1] after an update that writes files in other bytes, a saved paper is still a saved paper', async () => {
  const f = P('Bytes.texpaper'),
    list = path.join(data, 'files.json'),
    head = (re) =>
      w.waitForFunction((r) => new RegExp(r).test(document.querySelector('.saved')?.textContent ?? ''), re, {
        timeout: 15000,
      }),
    older = () => {
      const j = JSON.parse(readFileSync(list, 'utf8'));
      for (const x of Object.values(j)) if (x.path === f) x.sum = 'written by an older version';
      writeFileSync(list, JSON.stringify(j));
    };
  cli('new', f, '--title', 'Bytes');
  ({ app, w } = await start(f));
  await head('^Saved to Bytes');
  await shut(app, w);
  older();
  ({ app, w } = await start(f));
  await head('^Saved to Bytes');
  assert(!(await w.locator('.toast', { hasText: 'newest version' }).count()));
  await shut(app, w);
  // Words that are really not in the file are still told.
  ({ app, w } = await start(f));
  await type(w, 'More ');
  await head('not yet in Bytes');
  await w.waitForTimeout(3000);
  await app.evaluate(() => process.kill(process.pid, 'SIGKILL')).catch(() => {});
  await new Promise((r) => setTimeout(r, 1000));
  older();
  ({ app, w } = await start(f));
  await w.locator('.toast', { hasText: 'newest version' }).waitFor();
  await head('not yet in Bytes');
  await set(app, { reply: 1 });
  await shut(app, w);
});
await step('a window that hangs can be closed', async () => {
  const f = P('Hang.texpaper');
  cli('new', f, '--title', 'Hang');
  process.env.EDITOR_PATIENCE = '2000';
  ({ app, w } = await start(f));
  delete process.env.EDITOR_PATIENCE;
  void w
    .evaluate(() => {
      setTimeout(() => {
        for (;;);
      }, 50);
    })
    .catch(() => {});
  await new Promise((r) => setTimeout(r, 500));
  await set(app, { reply: 0 });
  const x = (g) =>
    app.evaluate(({ BrowserWindow }, y) => {
      const l = BrowserWindow.getAllWindows();
      if (y) l[0].close();
      return l.length;
    }, g);
  await x(true);
  await until(() => app.evaluate(() => globalThis.asked.length === 1), 'no question');
  assert.match((await asked(app))[0], /does not answer/);
  assert.equal(await x(false), 1);
  await set(app, { reply: 1 });
  const gone = app.waitForEvent('close');
  await x(true);
  await Promise.race([gone, new Promise((_ok, no) => setTimeout(() => no(new Error('still there')), 15000))]);
});
await step('typing without a pause is stored on the way', async () => {
  const f = P('Fast.texpaper');
  cli('new', f, '--title', 'Fast');
  ({ app, w } = await start(f));
  const t0 = Date.now();
  let n = 0;
  while (Date.now() - t0 < 5000) {
    await type(w, `k${n++} `);
    await w.waitForTimeout(120);
  }
  await app.evaluate(() => process.kill(process.pid, 'SIGKILL')).catch(() => {});
  await new Promise((r) => setTimeout(r, 1000));
  ({ app, w } = await start(f));
  const kept = Number((await text(w)).match(/^k(\d+)/)?.[1] ?? -1);
  assert(kept > n * 0.4, `${kept} of ${n}`);
  await set(app, { reply: 1 });
  await shut(app, w);
});
console.log('all desktop tests passed');
process.exit(0);
