// What the desktop app saves, and what it says about it. Each case has its own app and folder. Needs a build in ../dist and ../dist-cli, and a screen: xvfb-run -a node desktop/saving.mjs [part of a name]
import { fileAt, fileDo } from '../tests/file-menu.mjs';
import { kill } from './kill.mjs';
import { createRequire } from 'node:module';
import { spawnSync, spawn } from 'node:child_process';
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  existsSync,
  rmSync,
  renameSync,
  copyFileSync,
  chmodSync,
  readdirSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const D = import.meta.dirname,
  rq = createRequire(import.meta.url),
  { _electron } = rq('playwright-core'),
  el = process.env.APP || rq('electron'),
  APPARGS = process.env.APP ? [] : [D],
  W = (ms) => new Promise((r) => setTimeout(r, ms)),
  want = new RegExp(process.argv[2] ?? '.');
const cli = (...a) => {
  const r = spawnSync(process.execPath, [path.join(D, '../dist-cli/texpaper.mjs'), ...a], { encoding: 'utf8' });
  return (r.stdout + r.stderr).trim();
};
/** A virus scanner may hold a file in the folder for a moment. */
const move = async (a, b) => {
  for (let i = 0; ; i++)
    try {
      return renameSync(a, b);
    } catch (e) {
      if (i > 30) throw e;
      await W(200);
    }
};
const inFile = (f, t) => cli('read', f).includes(t);
class S {
  constructor() {
    this.d = mkdtempSync(path.join(os.tmpdir(), 'sv-'));
  }
  P(n) {
    return path.join(this.d, n);
  }
  make(n) {
    const f = this.P(n);
    cli('new', f, '--title', 'Paper ' + n[0]);
    cli('insert', f, '--latex', 'Body of ' + n[0] + '.', '--no-track');
    return f;
  }
  async start(...files) {
    this.app = await _electron.launch({
      executablePath: el,
      args: [...APPARGS, '--no-sandbox', ...files],
      env: { ...process.env, EDITOR_DATA: this.d + '/data', EDITOR_NO_UPDATE: '1' },
    });
    this.p = this.app.process();
    await this.app.evaluate(({ dialog }) => {
      globalThis.asked = [];
      globalThis.reply = 2;
      dialog.showMessageBox = async (_w, o) => {
        asked.push(o.message);
        return { response: reply };
      };
      dialog.showSaveDialog = async () => ({ canceled: !globalThis.saveTo, filePath: globalThis.saveTo });
      dialog.showOpenDialog = async () => ({ canceled: !globalThis.openThis, filePaths: [globalThis.openThis] });
    });
    this.w = await this.app.firstWindow();
    await this.ready();
  }
  async ready(w = this.w) {
    await w.waitForFunction(() => document.body.dataset.ready === '1' && window.__app?.view, null, { timeout: 30000 });
    await W(700);
    await this.shows(/^(?!.*Saving…)/, w);
  }
  /** The header, as soon as it reads like this. A slow machine gets its time, and a wrong header still fails its case. */
  async shows(re, w = this.w) {
    for (let i = 0; i < 40 && !re.test(await this.head(w)); i++) await W(200);
    return this.head(w);
  }
  set(o) {
    return this.app.evaluate((_e, x) => Object.assign(globalThis, x), o);
  }
  asked() {
    return this.app.evaluate(() => globalThis.asked.splice(0));
  }
  async type(t, w = this.w) {
    await w.locator('.doc p').last().click();
    await w.keyboard.press('End');
    await w.keyboard.type(t);
  }
  async save(w = this.w) {
    await w.keyboard.press('Control+s');
    await W(1300);
    await this.shows(/^(?!.*Saving…)/, w);
    // A virus scanner may hold the old file, and the app then tries again for three seconds.
    for (
      let i = 0;
      i < 20 && /not yet in/.test(await this.head(w)) && !(await this.app.evaluate(() => asked.length));
      i++
    )
      await W(200);
  }
  head(w = this.w) {
    return w.evaluate(
      () => document.querySelector('.name').value + ' | ' + document.querySelector('.saved').textContent,
    );
  }
  text(w = this.w) {
    return w.evaluate(() => __app.view.state.doc.textContent);
  }
  toast(w = this.w) {
    return w.evaluate(() => [...document.querySelectorAll('.toast')].map((x) => x.innerText.slice(0, 170)));
  }
  title() {
    return this.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map((w) => w.getTitle()));
  }
  async close(n = 0) {
    await this.app.evaluate(({ BrowserWindow }, n) => BrowserWindow.getAllWindows()[n]?.close(), n).catch(() => {});
    await W(1800);
    // It ends, or it stays because the person said Cancel. Until then it is still at work.
    const stays = () =>
      this.app
        .evaluate(({ BrowserWindow }) => (asked.length > 0 && reply === 2) || BrowserWindow.getAllWindows().length > 1)
        .catch(() => false);
    for (let i = 0; i < 30 && this.alive() && !(await stays()); i++) await W(200);
  }
  alive() {
    return this.p.exitCode === null && this.p.signalCode === null;
  }
  kill() {
    return new Promise((r) => {
      const p = this.p;
      if (p.exitCode !== null || p.signalCode) return r();
      p.once('exit', () => setTimeout(r, 300));
      kill(p);
    });
  }
  async file(item) {
    await fileDo(this.w, item);
    await W(900);
  }
}
const lab = async (s) => {
  const o = [];
  for (let i = 0; i < 6; i++) {
    o.push(
      (await s.head())
        .split('| ')[1]
        .replace('Saved in the app, not yet in', 'NOT YET')
        .replace('Saved on this computer', 'OLD LABEL'),
    );
    await W(1000);
  }
  return o;
};
const sw = (how, reply) => async (s) => {
  const f = s.make('A.texpaper'),
    g = s.make('B.texpaper');
  await s.start(f);
  await s.type(' ONE');
  if (how !== 'fast') await W(1500);
  await s.set({ openThis: g, reply });
  if (how === 'recent') {
    await s.set({ reply: 1 });
    await s.file('New');
    await s.set({ reply });
    await s.asked();
    await s.w.keyboard.type('zz');
    await s.w.click('.tab.file');
    await s.w
      .locator('.fs .rp')
      .filter({ has: s.w.locator('b', { hasText: /^A$/ }) })
      .first()
      .click();
    await W(1500);
    return [(await s.text()).includes('ONE'), await s.asked(), await s.head()];
  }
  await s.file(how === 'open' ? 'Open…' : 'New');
  await W(800);
  const a = await s.asked(),
    t = await s.text(),
    still = t.includes('Body of A'),
    F = inFile(f, 'ONE');
  return [
    a.length === 1 && (reply === 2 ? still && t.includes('ONE') && !F : !still && F === (reply === 0)),
    a,
    'A still open',
    still,
    'in file',
    F,
    await s.head(),
  ];
};
const T = {
  newSave: sw('new', 0),
  newDont: sw('new', 1),
  newCancel: sw('new', 2),
  openSave: sw('open', 0),
  openDont: sw('open', 1),
  openCancel: sw('open', 2),
  newFast: sw('fast', 0),
  fromRecent: sw('recent', 2),
  async newWhenSaved(s) {
    const f = s.make('A.texpaper');
    await s.start(f);
    await s.type(' ONE');
    await s.save();
    await s.file('New');
    const a = await s.asked();
    return [!a.length && !(await s.text()).includes('ONE'), a];
  },
  async newSaveFails(s) {
    mkdirSync(s.P('u'));
    const f = s.make('u/A.texpaper');
    await s.start(f);
    await s.type(' ONE');
    await W(1500);
    await move(s.P('u'), s.P('v'));
    await s.set({ reply: 0 });
    await s.file('New');
    await W(1500);
    return [(await s.text()).includes('ONE'), await s.toast(), await s.asked()];
  },
  async sampleOverUnsaved(s) {
    const f = s.make('A.texpaper');
    await s.start(f);
    await s.type(' ONE');
    await W(1500);
    await s.file('Open the sample paper');
    return [(await s.asked()).length === 1, await s.head()];
  },
  async bookOverUnsaved(s) {
    const f = s.make('A.texpaper');
    await s.start(f);
    await s.type(' ONE');
    await W(1500);
    await s.file('New book');
    return [(await s.asked()).length === 1, await s.head()];
  },
  async journalOverUnsaved(s) {
    const f = s.make('A.texpaper');
    await s.start(f);
    await s.type(' ONE');
    await W(1500);
    await s.file('TPEL');
    await W(300);
    const b = s.w.locator('dialog[open] .primary');
    if (await b.count()) await b.first().click();
    await W(1500);
    return [(await s.asked()).length === 1, (await s.text()).includes('ONE')];
  },
  async t4button(s) {
    const f = s.make('A.texpaper');
    await s.start(f);
    await s.set({ reply: 1 });
    await s.type(' ONE');
    await s.close();
    await s.start(f);
    const t = await s.toast();
    const y = await s.text();
    await s.w.locator('.toast button').first().click();
    await W(1500);
    const x = await s.text();
    await W(1500);
    return [!y.includes('ONE') && y.includes('Body of A') && x.includes('ONE') && !inFile(f, 'ONE'), t, await s.head()];
  },
  async t3button(s) {
    const f = s.make('A.texpaper');
    await s.start(f);
    await s.type(' MINE');
    await W(1200);
    await s.kill();
    cli('insert', f, '--latex', 'OTHERS text.', '--no-track');
    await s.start(f);
    const t = await s.toast();
    await s.w.locator('.toast button').first().click();
    await W(2500);
    const x = await s.text(),
      h = await s.head();
    await s.set({ reply: 2 });
    await s.save();
    return [x.includes('MINE') && inFile(f, 'OTHERS'), t, h, x.includes('OTHERS'), 'asked at Ctrl+S', await s.asked()];
  },
  async L1open(s) {
    const f = s.make('A.texpaper');
    await s.start(f);
    return [true, await lab(s)];
  },
  async L2afterKill(s) {
    const f = s.make('A.texpaper');
    await s.start(f);
    await s.type(' ONE');
    await W(1200);
    await s.kill();
    await s.start(f);
    return [true, await lab(s)];
  },
  async L3dontSave(s) {
    const f = s.make('A.texpaper');
    await s.start(f);
    await s.set({ reply: 1 });
    await s.type(' ONE');
    await s.close();
    await s.start(f);
    return [true, await lab(s)];
  },
  async L4saveAsCancel(s) {
    const f = s.make('A.texpaper');
    await s.start(f);
    await s.type(' ONE');
    await s.file('Save as…');
    return [true, await lab(s)];
  },
  async L5recent(s) {
    const f = s.make('A.texpaper');
    await s.start(f);
    await s.set({ reply: 1 });
    await s.type(' ONE');
    await W(1500);
    await s.file('New');
    const a = await lab(s);
    await s.w.click('.tab.file');
    await W(1200);
    const items = await s.w.$$eval('.fs .rp', (e) => e.map((x) => x.innerText.replace(/\n/g, ' ')));
    await s.w
      .locator('.fs .rp')
      .filter({ hasText: /A\.texpaper/ })
      .first()
      .click()
      .catch(() => {});
    return [
      items.some((x) => /not all in A/i.test(x)),
      items.filter((x) => /A\.tex|not |in no/i.test(x)),
      a,
      await lab(s),
      (await s.text()).includes('ONE'),
      await s.title(),
      (await s.save(), inFile(f, 'ONE')),
    ];
  },
  async L6typing(s) {
    const f = s.make('A.texpaper');
    await s.start(f);
    await s.save();
    await W(2500);
    const o = [];
    await s.type(' x');
    for (let i = 0; i < 10; i++) {
      await s.w.keyboard.type('word ', { delay: 50 });
      o.push((await s.head()).split('| ')[1]);
    }
    return [true, [...new Set(o)]];
  },
  async labels(s) {
    const f = s.make('A.texpaper');
    await s.start(f);
    const o = [await s.shows(/Saved to/)];
    await s.type(' ONE');
    o.push(await s.shows(/not yet/));
    await s.save();
    o.push(await s.shows(/Saved to/));
    await s.type(' TWO');
    o.push(await s.shows(/not yet/));
    await s.w.keyboard.press('Control+z');
    o.push(await s.shows(/Saved to/), await s.title());
    return [
      /Saved to/.test(o[0]) &&
        /not yet/.test(o[1]) &&
        /Saved to/.test(o[2]) &&
        /not yet/.test(o[3]) &&
        /Saved to/.test(o[4]),
      o,
    ];
  },
  async neverSaved(s) {
    await s.start();
    await s.file('New');
    await s.w.keyboard.type('Fresh title');
    await W(2500);
    const h = await s.head();
    await s.close();
    const a = s.alive() ? await s.asked() : 'closed without a question';
    await s.kill();
    await s.start();
    return [(await s.text()).includes('Fresh title'), h, a, await s.head()];
  },
  async closeCancel(s) {
    const f = s.make('A.texpaper');
    await s.start(f);
    await s.type(' ONE');
    await s.close();
    const a = await s.asked();
    return [s.alive() && a.length === 1 && (await s.text()).includes('ONE') && !inFile(f, 'ONE'), a];
  },
  async closeSave(s) {
    const f = s.make('A.texpaper');
    await s.start(f);
    await s.set({ reply: 0 });
    await s.type(' ONE');
    await s.close();
    return [!s.alive() && inFile(f, 'ONE'), s.alive()];
  },
  async dontSaveThenOpen(s) {
    const f = s.make('A.texpaper');
    await s.start(f);
    await s.set({ reply: 1 });
    await s.type(' ONE');
    await s.close();
    const gone = !s.alive();
    await s.start(f);
    const t = await s.text();
    return [
      gone && !inFile(f, 'ONE'),
      'reopened file shows the unsaved words: ' + t.includes('ONE'),
      await s.head(),
      await s.toast(),
    ];
  },
  async newOverUnsaved(s) {
    const f = s.make('A.texpaper');
    await s.start(f);
    await s.type(' ONE');
    await W(1500);
    await s.file('New');
    const a = await s.asked(),
      t = await s.toast(),
      h = await s.head();
    await s.close();
    const b = s.alive() ? await s.asked() : [];
    return [
      inFile(f, 'ONE') || a.length + b.length + t.length > 0,
      'question at New',
      a,
      t,
      h,
      'question at closing',
      b,
      'closed',
      !s.alive(),
      'in file',
      inFile(f, 'ONE'),
    ];
  },
  async openOverUnsaved(s) {
    const f = s.make('A.texpaper'),
      g = s.make('B.texpaper');
    await s.start(f);
    await s.type(' ONE');
    await W(1500);
    await s.set({ openThis: g });
    await s.file('Open…');
    const a = await s.asked(),
      t = await s.toast();
    await s.close();
    return [inFile(f, 'ONE') || a.length + t.length > 0, a, t, 'closed', !s.alive()];
  },
  async backToFirst(s) {
    const f = s.make('A.texpaper'),
      g = s.make('B.texpaper');
    await s.start(f);
    await s.set({ reply: 1 });
    await s.type(' ONE');
    await W(1500);
    await s.set({ openThis: g });
    await s.file('Open…');
    await s.type(' BEE');
    await s.save();
    await s.set({ openThis: f });
    await s.file('Open…');
    const t0 = await s.text(),
      q = await s.toast();
    await s.w.locator('.toast button').first().click();
    await W(1500);
    const t = await s.text(),
      h = [await s.head(), q];
    await s.save();
    return [!t0.includes('ONE') && t.includes('ONE') && inFile(f, 'ONE') && inFile(g, 'BEE') && !inFile(g, 'ONE'), h];
  },
  async deleted(s) {
    const f = s.make('A.texpaper');
    await s.start(f);
    await s.type(' ONE');
    rmSync(f);
    await W(2500);
    const h = await s.head();
    await s.save();
    return [existsSync(f) && inFile(f, 'ONE'), h, await s.head(), await s.toast()];
  },
  async deletedAfterSave(s) {
    const f = s.make('A.texpaper');
    await s.start(f);
    await s.type(' ONE');
    await s.save();
    rmSync(f);
    await W(4000);
    const h = await s.head();
    await s.set({ reply: 2 });
    await s.close();
    return [!/Saved to/.test(h) || s.alive(), h, 'closed without a question: ' + !s.alive()];
  },
  async moved(s) {
    const f = s.make('A.texpaper');
    await s.start(f);
    await s.type(' ONE');
    await s.save();
    mkdirSync(s.P('x'));
    renameSync(f, s.P('x/A2.texpaper'));
    await W(2500);
    await s.type(' TWO');
    await s.save();
    return [
      true,
      'old place written again',
      existsSync(f),
      'moved file has TWO',
      inFile(s.P('x/A2.texpaper'), 'TWO'),
      await s.head(),
      await s.toast(),
    ];
  },
  async folderGone(s) {
    mkdirSync(s.P('u'));
    const f = s.make('u/A.texpaper');
    await s.start(f);
    await s.type(' ONE');
    await move(s.P('u'), s.P('v'));
    await s.save();
    const t = await s.toast(),
      h = await s.head();
    await s.set({ reply: 0 });
    await s.close();
    return [/not there/.test(t.join()) && s.alive(), t, h, 'stays open when Save fails at closing', s.alive()];
  },
  async diskFull(s) {
    mkdirSync(s.P('m'));
    const m = spawnSync('mount', ['-t', 'tmpfs', '-o', 'size=64k', 'tmpfs', s.P('m')]);
    if (m.status) return [true, 'no mount here'];
    try {
      const f = s.make('A.texpaper'),
        g = s.P('m/A.texpaper');
      copyFileSync(f, g);
      await s.start(g);
      await s.type(' ONE');
      const old = readFileSync(g);
      writeFileSync(s.P('m/fill'), Buffer.alloc(4096));
      for (let i = 0; i < 40; i++)
        try {
          writeFileSync(s.P('m/f' + i), Buffer.alloc(4096));
        } catch {
          break;
        }
      await s.save();
      const t = await s.toast();
      return [
        /full/.test(t.join()) && readFileSync(g).equals(old),
        t,
        await s.head(),
        readdirSync(s.P('m')).filter((x) => /tmp/.test(x)),
      ];
    } finally {
      await s.kill();
      spawnSync('umount', [s.P('m')]);
    }
  },
  async killed(s) {
    const f = s.make('A.texpaper');
    await s.start(f);
    await s.type(' ONE');
    await W(1200);
    await s.kill();
    await s.start(f);
    const t = await s.text();
    return [t.includes('ONE'), await s.head(), await s.toast()];
  },
  async killedAtOnce(s) {
    const f = s.make('A.texpaper');
    await s.start(f);
    await s.type(' ONE TWO THREE FOUR FIVE');
    await s.kill();
    await s.start(f);
    const t = await s.text();
    return [true, 'kept: ' + t.match(/Body of A\..{0,30}/)?.[0]];
  },
  async newerOnDisk(s) {
    const f = s.make('A.texpaper');
    await s.start(f);
    await s.type(' MINE');
    await W(1200);
    await s.kill();
    cli('insert', f, '--latex', 'OTHERS text.', '--no-track');
    await s.start(f);
    const t = await s.text(),
      h = await s.head(),
      n = await s.toast();
    await s.w.click('.tab.file');
    const m = await s.w.evaluate(() => document.querySelector('.fs .fbody').innerText);
    return [t.includes('OTHERS'), 'mine in the window', t.includes('MINE'), h, n, m.split('\n').slice(-6)];
  },
  async readonly(s) {
    const f = s.make('A.texpaper');
    chmodSync(f, 0o444);
    await s.start(f);
    await s.type(' ONE');
    await s.save();
    return [true, 'written (root)', inFile(f, 'ONE'), await s.toast()];
  },
  async sameFileTwice(s) {
    const f = s.make('A.texpaper');
    await s.start(f);
    const p = spawn(el, [...APPARGS, '--no-sandbox', f], {
      env: { ...process.env, EDITOR_DATA: s.d + '/data', EDITOR_NO_UPDATE: '1' },
    });
    await W(3000);
    p.kill();
    return [(await s.title()).length === 1, await s.title()];
  },
  async saveAs(s) {
    const f = s.make('A.texpaper');
    await s.start(f);
    await s.type(' ONE');
    await s.set({ saveTo: s.P('C.texpaper') });
    await s.file('Save as…');
    await W(800);
    const h1 = await s.head();
    await s.type(' TWO');
    await s.save();
    return [!inFile(f, 'ONE') && inFile(s.P('C.texpaper'), 'TWO'), h1, await s.head(), await s.title()];
  },
  async academic(s) {
    const f = s.make('A.texpaper'),
      d = new Date(),
      two = (n) => String(n).padStart(2, '0'),
      day = two(d.getFullYear() % 100) + two(d.getMonth() + 1) + two(d.getDate()),
      P = (v, t = 'Loss') => s.P(`${day}-${t}-v${v}-ZWT.texpaper`),
      go = async (t = '') => {
        await s.w.click('.tab.file');
        await s.w.click('.fnav [data-go=academic]');
        await W(500);
        if (t) await s.w.fill('.at', t);
        if (!(await s.w.inputValue('.aw'))) await s.w.fill('.aw', 'ZWT');
        await s.w.click('.fs [data-act=academic]');
        await W(1300);
      };
    await s.start(f);
    await s.type(' ONE');
    await go('Loss');
    const one = existsSync(P(0)) && inFile(P(0), 'ONE') && !inFile(f, 'ONE'),
      t = await s.toast(),
      h = await s.head();
    await s.type(' TWO');
    await go();
    const two2 = inFile(P(1), 'TWO') && !inFile(P(0), 'TWO');
    await s.type(' THREE');
    await s.save();
    const three = inFile(P(1), 'THREE');
    writeFileSync(P(2), 'x');
    await go();
    const kept = readFileSync(P(2), 'utf8') === 'x',
      still = /Saved to/.test(await s.shows(/Saved to/));
    rmSync(P(2));
    await go();
    return [
      /Saved to .*v0-ZWT/.test(h) &&
        one &&
        two2 &&
        three &&
        kept &&
        still &&
        existsSync(P(2)) &&
        !t.join().includes('gone') &&
        h.startsWith(`${day}-Loss-v0-ZWT`),
      { one, two2, three, kept, still },
      t,
      h,
      await s.title(),
      readdirSync(s.d),
    ];
  },
  async saveAsCancel(s) {
    const f = s.make('A.texpaper');
    await s.start(f);
    await s.type(' ONE');
    await s.file('Save as…');
    const h = await s.head();
    await s.save();
    return [inFile(f, 'ONE') && /not yet/.test(h), h, await s.toast()];
  },
  async saveAsOverOpen(s) {
    const f = s.make('A.texpaper'),
      g = s.make('B.texpaper');
    await s.start(f);
    const p = spawn(el, [...APPARGS, '--no-sandbox', g], {
      env: { ...process.env, EDITOR_DATA: s.d + '/data', EDITOR_NO_UPDATE: '1' },
    });
    await W(3500);
    p.kill();
    const w2 = s.app.windows().find((x) => x !== s.w);
    await s.ready(w2);
    await s.type(' BEE', w2);
    await W(1500);
    await s.w.bringToFront();
    await s.set({ saveTo: g });
    await s.file('Save as…');
    await W(2500);
    const h2 = await s.head(w2),
      t2 = await s.toast(w2);
    await s.save(w2);
    return [
      true,
      'B window says',
      h2,
      t2,
      'after Ctrl+S there',
      await s.head(w2),
      'asked',
      await s.asked(),
      'file has',
      ['Body of A', 'Body of B', 'BEE'].filter((x) => inFile(g, x)),
    ];
  },
  async typeDuringSave(s) {
    const f = s.make('A.texpaper');
    await s.start(f);
    await s.type(' a');
    for (let i = 0; i < 8; i++) {
      await s.w.keyboard.press('Control+s');
      await s.w.keyboard.type(` k${i}`);
    }
    await W(3500);
    const t = await s.text(),
      F = cli('read', f),
      n = [0, 1, 2, 3, 4, 5, 6, 7].filter((i) => F.includes('k' + i)).length,
      h = await s.head();
    return [n === 8 ? /Saved to/.test(h) : /not yet/.test(h), 'in the file', n, h, t.includes('k7')];
  },
  async exportOnly(s) {
    const f = s.make('A.texpaper');
    await s.start(f);
    await s.type(' ONE');
    await s.set({ saveTo: s.P('o.docx') });
    await s.w.getByRole('button', { name: 'Word', exact: true }).first().click();
    await W(3500);
    return [/not yet/.test(await s.head()) && existsSync(s.P('o.docx')), await s.head(), await s.toast()];
  },
  async lastPaperBack(s) {
    const f = s.make('A.texpaper');
    await s.start(f);
    await s.set({ reply: 1 });
    await s.type(' ONE');
    await s.close();
    await s.start();
    await W(1200);
    const h = await s.head();
    await s.save();
    return [(await s.text()).includes('ONE') && /not yet/.test(h) && inFile(f, 'ONE'), h];
  },
  async quitTwo(s) {
    const f = s.make('A.texpaper'),
      g = s.make('B.texpaper');
    await s.start(f);
    const p = spawn(el, [...APPARGS, '--no-sandbox', g], {
      env: { ...process.env, EDITOR_DATA: s.d + '/data', EDITOR_NO_UPDATE: '1' },
    });
    await W(3500);
    p.kill();
    const w2 = s.app.windows().find((x) => x !== s.w);
    await s.ready(w2);
    await s.type(' ONE');
    await s.type(' BEE', w2);
    await s.set({ reply: 0 });
    await s.app.evaluate(({ app }) => app.quit()).catch(() => {});
    await W(4000);
    return [!s.alive() && inFile(f, 'ONE') && inFile(g, 'BEE'), s.alive()];
  },
  async rename(s) {
    const f = s.make('A.texpaper');
    await s.start(f);
    await s.w.fill('.name', 'My new name');
    await s.w.keyboard.press('Enter');
    await s.type(' ONE');
    await s.save();
    await W(800);
    return [inFile(f, 'ONE'), await s.head(), await s.title(), readdirSync(s.d).filter((x) => /texpaper/.test(x))];
  },
  // [FO9] The ways of somebody who comes from Word.
  wordWays: async (s) => {
    const f = s.make('A.texpaper'),
      there = async (n) => {
        for (let i = 0; i < 100 && !existsSync(s.P(n)); i++) await W(200);
        return existsSync(s.P(n));
      };
    await s.start(f);
    await s.set({ saveTo: s.P('B.pdf') });
    await fileAt(s.w, 'saveas');
    await s.w.dblclick('.fkind:has([value=pdf])');
    const pdf = await there('B.pdf');
    await s.set({ saveTo: s.P('C.texpaper') });
    await s.w.keyboard.press('F12');
    const f12 = await there('C.texpaper');
    await W(800);
    await s.set({ saveTo: s.P('D.texpaper') });
    await s.w.keyboard.press('Control+Shift+s');
    const shift = await there('D.texpaper');
    await W(800);
    await s.set({ saveTo: s.P('E.texpaper') });
    await fileAt(s.w);
    await s.w.dblclick('.fnav [data-go=saveas]');
    const nav = await there('E.texpaper');
    await W(1200);
    await s.w.keyboard.press('Control+n');
    await W(1200);
    const blank = await s.head(),
      text = await s.text();
    await s.set({ openThis: f });
    await fileAt(s.w);
    await s.w.dblclick('.fnav [data-go=open]');
    await W(1500);
    return [
      pdf &&
        f12 &&
        shift &&
        nav &&
        /^Untitled paper/.test(blank) &&
        !text.includes('Body of A') &&
        (await s.text()).includes('Body of A'),
      { pdf, f12, shift, nav, blank },
      await s.asked(),
      await s.head(),
    ];
  },
};
let failed = 0;
const q = Object.entries(T).filter(([n]) => want.test(n));
if (!q.length) {
  console.log(`FAIL no case is called ${want.source}`);
  process.exit(1);
}
await Promise.all(
  [0, 1, 2, 3].map(async () => {
    while (q.length) {
      const [n, f] = q.shift(),
        s = new S();
      let r;
      try {
        r = await f(s);
      } catch (e) {
        r = [false, 'THREW ' + e.message.slice(0, 1500)];
      }
      if (!r[0]) failed++;
      console.log(r[0] ? 'ok  ' : 'FAIL', n, JSON.stringify(r.slice(1)).slice(0, 1700));
      if (s.p) await Promise.race([s.kill(), W(3000)]);
      try {
        rmSync(s.d, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
      } catch {
        /* Windows still holds a file of the killed app: the folder is a temporary one */
      }
    }
  }),
);
console.log(failed ? `${failed} failed` : 'all right');
process.exit(failed ? 1 : 0);
