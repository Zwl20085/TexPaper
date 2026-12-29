// Drives the app itself. Needs a build in ../dist, and a screen (xvfb-run -a on a server).
import { _electron } from 'playwright-core';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, copyFileSync, existsSync, readdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { Files, pickName, writeWhole } from './files.js';

const dir = mkdtempSync(path.join(os.tmpdir(), 'texpaper-')), data = path.join(dir, 'data'), electron = process.env.APP || createRequire(import.meta.url)('electron');
const P = (n) => path.join(dir, n), start = async (...files) => {
  const app = await _electron.launch({ executablePath: electron, args: [...(process.env.APP ? [] : [import.meta.dirname]), '--no-sandbox', ...files], env: { ...process.env, EDITOR_DATA: data, EDITOR_NO_UPDATE: '1' } });
  await app.evaluate(({ dialog }) => { globalThis.asked = []; globalThis.reply = 0; dialog.showMessageBox = async (_w, o) => { asked.push(o.message); return { response: reply }; }; dialog.showSaveDialog = async () => ({ canceled: !globalThis.saveTo, filePath: globalThis.saveTo }); dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [globalThis.openThis] }); });
  const w = await app.firstWindow(); await ready(w); return { app, w };
};
const ready = (w) => w.waitForFunction(() => document.body.dataset.ready === '1' && window.__app?.view, null, { timeout: 60000 });
const text = (w) => w.evaluate(() => window.__app.view.state.doc.textContent), type = (w, t) => w.evaluate((x) => { const v = window.__app.view; v.dispatch(v.state.tr.insertText(x, 1)); }, t);
const set = (app, o) => app.evaluate((_e, x) => Object.assign(globalThis, x), o), asked = (app) => app.evaluate(() => globalThis.asked.splice(0));
const shut = async (app, w) => { const gone = app.waitForEvent('close'); await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close()); await gone; };
const until = async (f, m) => { for (let i = 0; i < 100; i++) { if (await f()) return; await new Promise((r) => setTimeout(r, 100)); } throw new Error(m); };
const step = async (n, f) => { await f(); console.log('ok', n); };

await step('names', () => { assert.equal(pickName(['', ' Ada \0', 'x']), 'Ada'); assert.equal(pickName([null, undefined, 'login']), 'login'); });
await step('a file belongs to one paper, and a write leaves nothing behind', async () => { const f = new Files(P('f.json')); await f.set('a', { path: '/x' }); await f.set('b', { path: '/x' }); assert.equal(f.idOf('/x'), 'b'); assert.equal(new Files(P('f.json')).idOf('/x'), 'b'); await writeWhole(P('w'), 'one'); await writeWhole(P('w'), 'two'); assert.equal(readFileSync(P('w'), 'utf8'), 'two'); assert(!readdirSync(dir).some((x) => x.endsWith('.tmp'))); });

let { app, w } = await start();
await step('starts, and LaTeX builds the page', async () => { await w.waitForFunction(() => window.__app.build?.pdf?.length > 1000, null, { timeout: 60000 }); assert((await w.evaluate(() => window.desktop.user)).length > 0); });
await step('the page on the right and the name for Track Changes work', async () => {
  await w.waitForFunction(() => [...document.querySelectorAll('.pdfhost canvas')].some((c) => c.width > 100 && c.getContext('2d').getImageData(0, 0, c.width, c.height).data.some((x) => x < 90)), null, { timeout: 30000 });
  await w.evaluate(() => { document.querySelector('.name').blur(); window.__app.view.focus(); }); await w.keyboard.press('Control+Alt+t'); await w.keyboard.type('zq'); assert.equal(await w.evaluate(() => { let a = ''; window.__app.view.state.doc.descendants((n) => { for (const m of n.marks) if (m.type.name === 'ins') a = m.attrs.author; }); return a === window.desktop.user && a !== ''; }), true); await w.keyboard.press('Control+z'); await w.keyboard.press('Control+Alt+t');
});
await step('an export says where it went, or that the file is locked', async () => {
  const to = (p2) => app.evaluate(({ session }, x) => session.defaultSession.once('will-download', (_e, i) => i.setSavePath(x)), p2), said = (re) => w.waitForFunction((r) => new RegExp(r).test(document.querySelector('.toast')?.textContent ?? ''), re, { timeout: 60000 });
  await to(P('out.docx')); await w.getByRole('button', { name: 'Word', exact: true }).first().click(); await said('^Saved to out\\.docx'); assert.equal(readFileSync(P('out.docx')).subarray(0, 2).toString(), 'PK'); await w.keyboard.press('Escape');
  await to(P('no-such-folder\0'.replace('\0', '/x/y.pdf'))); await w.getByRole('button', { name: 'PDF', exact: true }).first().click(); await said('y\\.pdf'); 
});
await step('saves to a file with its own extension', async () => { await type(w, 'Alpha '); await set(app, { saveTo: P('My paper') }); await w.keyboard.press('Control+s'); await until(() => existsSync(P('My paper.texpaper')), 'no file'); await w.waitForFunction(() => document.querySelector('.name').value === 'My paper'); assert.equal(readFileSync(P('My paper.texpaper')).subarray(0, 2).toString(), 'PK'); });
await step('closing asks only when the file is behind', async () => { await until(() => w.evaluate(() => document.querySelector('.saved').textContent.startsWith('Saved')), 'not stored'); await type(w, 'Beta '); await set(app, { reply: 2 }); await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close()); await until(async () => (await app.evaluate(() => globalThis.asked.length)) === 1, 'no question'); assert.match((await asked(app))[0], /My paper\.texpaper/); assert.match(await text(w), /^Beta Alpha/); await set(app, { reply: 0 }); await shut(app, w); });
const saved = readFileSync(P('My paper.texpaper'));
await step('opens the file it was started with, and Save goes back to it', async () => {
  ({ app, w } = await start(P('My paper.texpaper'))); assert.match(await text(w), /^Beta Alpha/); await type(w, 'Gamma '); await w.keyboard.press('Control+s'); await until(() => !readFileSync(P('My paper.texpaper')).equals(saved), 'not written'); assert.deepEqual(await asked(app), []);
});
await step('unsaved words come back when the file is opened again', async () => { await type(w, 'Delta '); await set(app, { reply: 1 }); await shut(app, w); ({ app, w } = await start(P('My paper.texpaper'))); assert.match(await text(w), /^Delta Gamma Beta/); await set(app, { reply: 1 }); await shut(app, w); });
await step('a file changed by someone else wins, and is not overwritten without a question', async () => {
  writeFileSync(P('My paper.texpaper'), saved); ({ app, w } = await start(P('My paper.texpaper'))); assert.match(await text(w), /^Beta Alpha/); await w.waitForTimeout(300);
  copyFileSync(P('w'), P('My paper.texpaper')); await type(w, 'Eta '); await set(app, { reply: 2 }); await w.keyboard.press('Control+s'); await until(async () => (await app.evaluate(() => globalThis.asked.length)) === 1, 'no question'); assert.equal(readFileSync(P('My paper.texpaper'), 'utf8'), 'two'); await asked(app); await set(app, { reply: 1 }); await w.keyboard.press('Control+s'); await until(() => readFileSync(P('My paper.texpaper')).length > 1000, 'not replaced');
});
await step('a second file opens in a window of its own; the same file only once', async () => {
  copyFileSync(P('My paper.texpaper'), P('Zweites Ü 二.texpaper')); const open = (f) => app.evaluate(({ app: a }, x) => a.emit('second-instance', {}, ['app', x], '/'), f); const next = app.waitForEvent('window'); await open(P('Zweites Ü 二.texpaper')); const w2 = await next; await ready(w2); assert.match(await text(w2), /^Eta Beta/); assert.equal(await w2.evaluate(() => document.querySelector('.name').value), 'Zweites Ü 二');
  await open(P('My paper.texpaper')); await w.waitForTimeout(700); assert.equal(app.windows().length, 2);
  const gone = app.waitForEvent('close'); await app.evaluate(({ app: a }) => a.quit()); await gone;
});
await step('a damaged file gives a message, and the last paper is still there', async () => { writeFileSync(P('bad.texpaper'), 'not a zip'); ({ app, w } = await start(P('bad.texpaper'))); await w.waitForFunction(() => /Could not open/.test(document.querySelector('.toast')?.textContent ?? '')); assert((await text(w)).length > 50); await shut(app, w); });
console.log('all desktop tests passed'); process.exit(0);
