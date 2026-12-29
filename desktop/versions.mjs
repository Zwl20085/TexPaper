// The backup beside the paper, and old versions in one file, in the installed app. Needs a build and a screen: xvfb-run -a node desktop/versions.mjs [part of a name]
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { fileAt, fileDo } from '../tests/file-menu.mjs';
import { addHistory, Backups, pathOf, toBin, versionsIn } from './beside.js';
const D = import.meta.dirname,
  rq = createRequire(import.meta.url),
  { _electron } = rq('playwright-core'),
  want = new RegExp(process.argv[2] ?? '.'),
  W = (n) => new Promise((r) => setTimeout(r, n)),
  sha = (b) => createHash('sha256').update(b).digest('hex'),
  root = mkdtempSync(path.join(os.tmpdir(), 'vs-'));
let bad = 0,
  no = 0;
const cli = (...a) =>
  spawnSync(process.execPath, [path.join(D, '../dist-cli/texpaper.mjs'), ...a], { encoding: 'utf8' });
async function step(name, f) {
  if (!want.test(name)) return;
  const d = path.join(root, `t${no++}`);
  mkdirSync(d);
  try {
    await f(d);
    console.log(`ok ${name}`);
  } catch (e) {
    bad++;
    console.log(`FAIL ${name}: ${e.stack?.slice(0, 700)}`);
  }
}
async function app(d, file) {
  const a = await _electron.launch({
    executablePath: process.env.APP || rq('electron'),
    args: [...(process.env.APP ? [] : [D]), '--no-sandbox', ...(file ? [file] : [])],
    env: { ...process.env, EDITOR_DATA: path.join(d, 'data'), EDITOR_NO_UPDATE: '1' },
  });
  await a.evaluate(({ dialog, shell }) => {
    globalThis.binned = [];
    dialog.showMessageBox = async () => ({ response: 1 });
    dialog.showSaveDialog = async () => ({ canceled: !globalThis.saveTo, filePath: globalThis.saveTo });
    /* On Windows the real Recycle Bin is tried. */ if (process.platform !== 'win32')
      shell.trashItem = async (p) => {
        binned.push(p);
        process.getBuiltinModule('node:fs').renameSync(p, `${p}.binned`);
      };
  });
  const w = await a.firstWindow();
  w.setDefaultTimeout(15000);
  await w.waitForFunction(() => document.body.dataset.ready === '1' && window.__app?.view);
  await W(700);
  return {
    a,
    w,
    type: async (t) => {
      await w.locator('.doc p').last().click();
      await w.keyboard.press('End');
      await w.keyboard.type(t);
      await W(1400);
    },
    status: () =>
      w.evaluate(() =>
        [...document.querySelectorAll('.status .build')].map((x) => x.textContent).find((x) => /^Backup/.test(x)),
      ),
    settle: () => w.evaluate(() => __app.recorder.settle()),
    end: async () => {
      await a.evaluate(({ app }) => app.exit()).catch(() => {});
      await W(300);
    },
    read: (t) =>
      w.evaluate(async (t) => {
        const b = __app.readBackup(t),
          o = [];
        for (const p of b.points) o.push((await p.doc()).textContent);
        return { o, broken: b.broken, pics: b.assets.length };
      }, t),
  };
}
const make = (d, n) => {
    mkdirSync(path.join(d, 'p'), { recursive: true });
    const f = path.join(d, 'p', n);
    cli('new', f, '--title', 'Paper');
    cli('insert', f, '--latex', 'Body text.', '--no-track');
    return f;
  },
  backups = (d) => readdirSync(d).filter((n) => /\.paperbackup$/.test(n)),
  save = async (x) => {
    await x.w.keyboard.press('Control+s');
    await W(1300);
  };

await step('files are named only within the folder of the paper', async (d) => {
  for (const n of ['../a.texpaper', '/etc/passwd', 'a.docx', '', '..', 'x/../a.texpaper', '.a.texpaper'])
    assert.throws(() => pathOf(d, n));
  assert.equal(pathOf(d, 'a.texpaper'), path.join(d, 'a.texpaper'));
});
await step('a history file is only added to when it is the one that was read', async (d) => {
  const n = 'P-old versions.texhistory',
    p = path.join(d, n);
  assert.ok((await addHistory(d, n, '', Buffer.from('one'))).path);
  assert.equal((await addHistory(d, n, '', Buffer.from('two'))).changed, true);
  assert.equal((await addHistory(d, n, sha('other'), Buffer.from('two'))).changed, true);
  await addHistory(d, n, sha('one'), Buffer.from('two'));
  assert.equal(readFileSync(p, 'utf8'), 'onetwo');
  assert.deepEqual(readdirSync(d), [n]);
});
await step('only a file that is unchanged and not open goes to the bin', async (d) => {
  for (const n of 'abcd') writeFileSync(path.join(d, `${n}.texpaper`), n);
  const went = [],
    r = await toBin(
      d,
      [
        { name: 'a.texpaper', sum: sha('a') },
        { name: 'b.texpaper', sum: sha('old') },
        { name: 'c.texpaper', sum: sha('c') },
        { name: 'gone.texpaper', sum: '' },
        { name: 'x.texhistory', sum: '' },
      ],
      (p) => p.endsWith('c.texpaper'),
      async (p) => {
        went.push(path.basename(p));
      },
    );
  assert.deepEqual(went, ['a.texpaper']);
  assert.deepEqual(r.done, ['a.texpaper']);
  assert.equal(r.kept.length, 4);
  assert.equal((await versionsIn(d)).length, 4);
});
await step('a backup is only added to at its end', async (d) => {
  const b = new Backups(path.join(d, 'spare')),
    f = path.join(d, 'a.texpaper'),
    n = 'a 1.paperbackup';
  await b.append(f, n, 0, Buffer.from('one'));
  await assert.rejects(b.append(f, n, 0, Buffer.from('x')));
  await assert.rejects(b.append(f, n, 2, Buffer.from('x')));
  await b.append(f, n, 3, Buffer.from('two'));
  assert.equal(readFileSync(path.join(d, n), 'utf8'), 'onetwo');
  assert.equal((await b.read(f, n, 2, 5)).toString(), 'etw');
  assert.equal((await b.list(f)).away, false);
  writeFileSync(path.join(d, 'b.paperbackup'), '');
  await b.append(f, 'b.paperbackup', 0, Buffer.from('x'));
  assert.equal(await b.size(f, 'b.paperbackup'), 1);
});

await step('the backup lies beside the paper by itself, but not for a paper that is only read', async (d) => {
  const f = make(d, 'A.texpaper'),
    p = path.dirname(f);
  let x = await app(d, f);
  await W(2500);
  assert.deepEqual(readdirSync(p), ['A.texpaper']);
  await x.type(' ONE');
  await x.settle();
  let l = backups(p);
  assert.equal(l.length, 1);
  assert.match(l[0], /^A \w{8}\.paperbackup$/);
  assert.match(await x.status(), /Backup: on/);
  let r = await x.read(readFileSync(path.join(p, l[0]), 'utf8'));
  assert.ok(r.broken === 0 && r.o.at(-1).includes('ONE') && !r.o[0].includes('ONE'));
  await save(x);
  await x.end();
  x = await app(d, f);
  await x.type(' TWO');
  await x.settle();
  assert.deepEqual(backups(p), l);
  r = await x.read(readFileSync(path.join(p, l[0]), 'utf8'));
  assert.ok(r.broken === 0 && r.o.some((t) => /ONE/.test(t) && !/TWO/.test(t)) && /TWO/.test(r.o.at(-1)));
  // A sync program cuts it off; then the whole folder is moved away, which is another place.
  const q = path.join(p, l[0]);
  writeFileSync(q, readFileSync(q).subarray(0, -30));
  await x.type(' THREE');
  await x.settle();
  r = await x.read(readFileSync(q, 'utf8'));
  assert.ok(r.broken <= 1 && ['ONE', 'TWO', 'THREE'].every((t) => r.o.at(-1).includes(t)), JSON.stringify(r));
  await x.end();
});
await step('a file that the app did not make is never written to', async (d) => {
  const f = make(d, 'A.texpaper'),
    p = path.dirname(f),
    x = await app(d, f),
    id = await x.w.evaluate(() => localStorage.getItem('paper')),
    mine = `x ${id.slice(0, 8)}.paperbackup`,
    other = `A ${id.slice(0, 8)}.paperbackup`,
    h = '00000000 {"k":"H","v":1,"id":"somebody-else","name":"A","t":1}\n';
  writeFileSync(path.join(p, mine), 'my own notes');
  writeFileSync(path.join(p, other), h);
  await x.type(' ONE');
  await x.settle();
  assert.equal(readFileSync(path.join(p, mine), 'utf8'), 'my own notes');
  assert.equal(readFileSync(path.join(p, other), 'utf8'), h);
  assert.equal(backups(p).length, 3);
  await x.end();
});
await step('a new paper gets its backup with the first save, and with it all that was before', async (d) => {
  const x = await app(d);
  await fileDo(x.w, 'New');
  await W(900);
  await x.w.keyboard.type('EARLY');
  await W(2500);
  assert.match(await x.status(), /after the first save/);
  mkdirSync(path.join(d, 'q'));
  await x.a.evaluate(
    (_e, p) => {
      globalThis.saveTo = p;
    },
    path.join(d, 'q', 'New one.texpaper'),
  );
  await save(x);
  await x.settle();
  const l = backups(path.join(d, 'q'));
  assert.equal(l.length, 1);
  const r = await x.read(readFileSync(path.join(d, 'q', l[0]), 'utf8'));
  assert.ok(r.o.at(-1).includes('EARLY'));
  await W(600);
  assert.match(await x.status(), /Backup: on/);
  // Saved into another folder: the backup goes there too, whole.
  mkdirSync(path.join(d, 'r'));
  await x.a.evaluate(
    (_e, p) => {
      globalThis.saveTo = p;
    },
    path.join(d, 'r', 'Moved.texpaper'),
  );
  await fileDo(x.w, 'Save as');
  await W(1500);
  await x.type(' LATER');
  await x.settle();
  const m = backups(path.join(d, 'r'));
  assert.equal(m.length, 1);
  const y = await x.read(readFileSync(path.join(d, 'r', m[0]), 'utf8'));
  assert.ok(y.broken === 0 && y.o.some((t) => /EARLY/.test(t) && !/LATER/.test(t)) && /LATER/.test(y.o.at(-1)));
  await x.end();
});
await step('a folder that takes no files: the backup goes into the app’s folder, and the person is told', async (d) => {
  if (process.platform === 'win32')
    return console.log('   (not tried on Windows, where a folder cannot be protected this simply)');
  const f = make(d, 'A.texpaper'),
    p = path.dirname(f),
    ro =
      spawnSync('mount', ['--bind', p, p]).status === 0 &&
      spawnSync('mount', ['-o', 'remount,ro,bind', p]).status === 0;
  if (!ro) {
    chmodSync(p, 0o555);
    if (process.getuid?.() === 0) return console.log('   (cannot be tried here: root may write everywhere)');
  }
  try {
    const x = await app(d, f);
    await x.type(' ONE');
    await x.settle();
    await W(300);
    assert.match(await x.w.textContent('.toast'), /takes no other files/);
    assert.match(await x.status(), /app’s folder/);
    assert.equal(backups(p).length, 0);
    assert.equal(backups(path.join(d, 'data', 'Backups')).length, 1);
    await x.end();
  } finally {
    if (ro) spawnSync('umount', [p]);
    else chmodSync(p, 0o755);
  }
});
await step('turned off, nothing is written, also after a restart', async (d) => {
  const f = make(d, 'A.texpaper');
  let x = await app(d, f);
  await fileDo(x.w, 'Backup file');
  await x.w.click('dialog button:has-text("Turn off")');
  await x.type(' ONE');
  await x.settle();
  assert.equal(backups(path.dirname(f)).length, 0);
  await save(x);
  await x.end();
  x = await app(d, f);
  await x.type(' TWO');
  await x.settle();
  assert.equal(backups(path.dirname(f)).length, 0);
  assert.match(await x.status(), /is off/);
  await fileDo(x.w, 'Backup file');
  await x.w.click('dialog button:has-text("Turn on")');
  await W(800);
  assert.equal(backups(path.dirname(f)).length, 1);
  await x.end();
});

await step('old versions: put together, tried out, and to the bin only when the person says so', async (d) => {
  const f = make(d, 'A.texpaper'),
    p = path.dirname(f),
    x = await app(d, f),
    w = x.w,
    academic = async (t) => {
      await fileAt(w, 'academic');
      await W(500);
      if (t) {
        await w.fill('.at', t);
        await w.fill('.aw', 'ZWT');
      }
      await w.click('[data-act=academic]');
      await W(1500);
    },
    names = () =>
      readdirSync(p)
        .filter((n) => /-v\d+-ZWT\.texpaper$/.test(n))
        .sort();
  await x.type(' ZERO');
  await academic('Loss');
  await x.type(' ONEa');
  await save(x);
  await x.type(' ONEb');
  await academic();
  await x.type(' TWO');
  await save(x);
  await academic();
  assert.equal(names().length, 3, String(readdirSync(p)));
  const were = names().map((n) => readFileSync(path.join(p, n)));
  const tidy = async () => {
    await fileAt(w, 'academic');
    await w.click('[data-act=tidy]');
    await w.waitForSelector('.tdlg .told');
    await w.click('.tdlg .primary');
    await w.waitForSelector('.tdlg button:has-text("Keep the files")', { timeout: 20000 });
  };
  await tidy();
  if (process.env.SHOTS) await w.screenshot({ path: path.join(process.env.SHOTS, 'desk-tidy.png') });
  assert.deepEqual(
    await w
      .locator('.tdlg p')
      .allTextContents()
      .then((t) => t.some((q) => /2 old files are still there/.test(q))),
    true,
  );
  await w.click('.tdlg button:has-text("Keep the files")');
  assert.equal(names().length, 3);
  const h = path.join(p, 'Loss-old versions.texhistory'),
    size = statSync(h).size;
  assert.ok(size > 0);
  // Again: nothing new is written. One of the files changes meanwhile, so it stays.
  await tidy();
  assert.equal(statSync(h).size, size);
  const v1 = path.join(p, names()[1]);
  writeFileSync(v1, Buffer.concat([were[1], Buffer.from(' ')]));
  await w.click('.tdlg button:has-text("Move to")');
  await w.waitForSelector('.tdlg button:has-text("Close")');
  const t = await w.textContent('.tdlg');
  assert.match(t, /1 file moved/);
  assert.match(t, /changed since/);
  assert.equal(names().length, 2);
  assert.ok(existsSync(v1));
  await w.click('.tdlg footer .primary');
  const r = await w.evaluate(
    async ([b, want]) => {
      const { Attic, readBackup } = __app.old,
        a = await Attic.open(new Blob([Uint8Array.from(atob(b), (c) => c.charCodeAt(0))])),
        o = [];
      for (const s of want) {
        await a.restore(s);
        const m = await a.small(s),
          t = [];
        for (const q of readBackup(m.text).points) t.push((await q.doc()).textContent);
        o.push(t);
      }
      return o;
    },
    [readFileSync(h).toString('base64'), were.slice(0, 2).map(sha)],
  );
  // v0 went on with plain Save after its name was given, and that belongs to v0.
  assert.ok(
    /ONEa/.test(r[0].at(-1)) &&
      !r[0].some((q) => /ONEb/.test(q)) &&
      /ONEa/.test(r[1][0]) &&
      !/ONEb/.test(r[1][0]) &&
      /TWO/.test(r[1].at(-1)),
    JSON.stringify(r),
  );
  await x.end();
});
process.exit(bad ? 1 : 0);
