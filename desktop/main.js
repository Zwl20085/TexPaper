// The installed app: a window around the same build that runs online, plus files, the author's name and updates.
import { app, BrowserWindow, dialog, ipcMain, Menu, nativeTheme, protocol, screen, session, shell } from 'electron';
import { readFile, stat } from 'node:fs/promises';
import { appendFileSync, existsSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { addHistory, Backups, pathOf, toBin, versionsIn } from './beside.js';
import { authorName, Files, hash, paperIn, writeWhole } from './files.js';
import { jobFolder, runJob } from './job.js';
import { locked as oneAtATime } from './lock.js';
import { startNotices } from './notify.js';
import { startUpdates } from './updates.js';

const here = import.meta.dirname,
  ORIGIN = 'app://editor';
const web = existsSync(path.join(here, 'web')) ? path.join(here, 'web') : path.join(here, '..', 'dist');
const job = jobFolder();
// A job runs beside an open app, so it must not share its folder.
if (job) app.setPath('userData', path.join(job, 'data'));
else if (process.env.EDITOR_DATA) app.setPath('userData', process.env.EDITOR_DATA);
app.setAppUserModelId('io.github.zwl20085.texpaper');

/** What went wrong, for a report. It holds no text of a paper. */
const note = (what) => {
  try {
    const f = path.join(app.getPath('userData'), 'problems.log');
    if (existsSync(f) && statSync(f).size > 2e5) unlinkSync(f);
    appendFileSync(f, `${new Date().toISOString()} ${app.getVersion()} ${what}\n`);
  } catch {
    /* nothing to be done */
  }
};
process.on('uncaughtException', (e) => note(`main ${e?.stack ?? e}`));
process.on('unhandledRejection', (e) => note(`main ${e?.stack ?? e}`));
app.on('child-process-gone', (_e, d) => note(`${d.type} ${d.reason} ${d.exitCode}`));

/** A scheme of its own gives the page a fixed address, so the papers stored under it are found again after every update. */
protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, codeCache: true } },
]);
const MIME = {
  html: 'text/html',
  js: 'text/javascript',
  mjs: 'text/javascript',
  css: 'text/css',
  wasm: 'application/wasm',
  json: 'application/json',
  svg: 'image/svg+xml',
  png: 'image/png',
  jpg: 'image/jpeg',
  ttf: 'font/ttf',
  woff: 'font/woff',
  woff2: 'font/woff2',
};
async function serve(req) {
  const u = new URL(req.url),
    p = path.normalize(path.join(web, decodeURIComponent(u.pathname === '/' ? '/index.html' : u.pathname)));
  if (u.host !== 'editor' || !p.startsWith(web + path.sep)) return new Response('', { status: 404 });
  try {
    return new Response(await readFile(p), {
      headers: {
        'content-type': MIME[path.extname(p).slice(1)] ?? 'application/octet-stream',
        'x-content-type-options': 'nosniff',
      },
    });
  } catch {
    return new Response('', { status: 404 });
  }
}

// ---------- windows ----------
/** What each window shows: the paper, and the file it is to open first. */
const wins = new Map();
let files,
  backups,
  user = '',
  update = null,
  quitting = false,
  installing = null;
let lastFolder = '',
  tell = () => {};
tell.soon = tell;
/** The papers that were open before an update. */
const reopenFile = () => path.join(app.getPath('userData'), 'reopen.json');
const stateFile = () => path.join(app.getPath('userData'), 'window.json');
const real = (w) => w && !w.isDestroyed();
const focus = (w) => {
  if (w.isMinimized()) w.restore();
  w.focus();
};

/** A screen can go, or get another size or scale, at any time: a cable, a dock, or the made-up screen of a remote desktop program. A window whose title bar cannot be taken hold of comes back onto the nearest one. A window that opens shows its buttons too. */
function keepInReach(w, opens = false) {
  if (!real(w) || w.isMinimized() || w.isMaximized() || w.isFullScreen()) return;
  const b = w.getBounds(),
    y = b.y + 15,
    row = screen.getAllDisplays().flatMap(({ workArea: a }) => (y >= a.y && y < a.y + a.height ? [a] : []));
  const there = opens
    ? [b.x + 40, b.x + b.width - 70].every((x) => row.some((a) => x >= a.x && x < a.x + a.width))
    : row.some((a) => Math.min(b.x + b.width, a.x + a.width) - Math.max(b.x, a.x) >= 200);
  if (there) return;
  const a = screen.getDisplayMatching(b).workArea,
    width = Math.min(b.width, a.width),
    height = Math.min(b.height, a.height);
  w.setBounds({
    x: Math.max(a.x, Math.min(b.x, a.x + a.width - width)),
    y: Math.max(a.y, Math.min(b.y, a.y + a.height - height)),
    width,
    height,
  });
}
/** The system moves windows itself first, and tells of one change in several steps. */
function watchScreens() {
  let t;
  const soon = () => {
    clearTimeout(t);
    t = setTimeout(() => {
      for (const w of BrowserWindow.getAllWindows()) if (real(w) && w.isVisible()) keepInReach(w);
    }, 500);
  };
  for (const e of ['display-added', 'display-removed', 'display-metrics-changed']) screen.on(e, soon);
  // Its screen may have gone while it was minimized.
  app.on('browser-window-created', (_e, w) => w.on('restore', () => keepInReach(w)));
}

/** The page draws the title bar itself (.titlebar in style.css, with the same colours), since Electron lets a page move the window only without the bar of the system. The buttons at its end stay those of the system. */
const titleBar = () => ({
  height: 32,
  ...(nativeTheme.shouldUseDarkColors
    ? { color: '#202020', symbolColor: '#ffffff' }
    : { color: '#f3f3f3', symbolColor: '#000000' }),
});
nativeTheme.on('updated', () => {
  if (process.platform !== 'darwin') for (const w of wins.keys()) if (real(w)) w.setTitleBarOverlay(titleBar());
});

/** For the taskbar, and for the bar that the page draws. */
const entitle = (w, file) => {
  const t = file ? `${path.basename(file)} - ${app.name}` : app.name;
  w.setTitle(t);
  w.webContents.send('title', t);
};

/** The empty paper that Windows copies for New > TexPaper paper: all those files have the same bytes, and Windows gives a name again as soon as it is free. So a file that is still empty is told from an earlier one by its number on the disk. */
const EMPTY = process.env.EDITOR_EMPTY || path.join(path.dirname(process.execPath), 'templates', 'new.texpaper');
const number = (p) =>
  stat(p, { bigint: true }).then(
    (s) => String(s.ino),
    () => '',
  );
const isEmpty = async (h) => h === (await readFile(EMPTY).then(hash, () => '-'));
/** Another new file has taken the name of one this app knows: the earlier paper lets go of it. */
async function tellApart(p) {
  const id = files.idOf(p),
    f = id && files.get(id);
  if (!f?.number || (await number(p)) === f.number) return;
  const h = await readFile(p).then(hash, () => '');
  if (h !== f.disk || !(await isEmpty(h)) || files.get(id) !== f) return;
  files.forget(id);
  for (const [w, s] of wins)
    if (s.id === id && real(w)) {
      entitle(w, '');
      w.webContents.send('changed');
    }
}

async function openWindow(file, paper = '') {
  if (file) {
    await tellApart(path.resolve(file));
    const p = path.resolve(file),
      id = files.idOf(p);
    for (const [w, s] of wins) if (real(w) && (s.first === p || (id && s.id === id))) return focus(w);
  }
  let size = {};
  try {
    size = JSON.parse(readFileSync(stateFile(), 'utf8'));
  } catch {
    /* first start */
  }
  const other = [...wins.keys()].at(-1);
  const w = new BrowserWindow({
    width: size.width ?? 1440,
    height: size.height ?? 900,
    minWidth: 720,
    minHeight: 480,
    show: false,
    backgroundColor: '#f3f4f6',
    title: app.name,
    icon: path.join(here, 'build', 'icon.png'),
    titleBarStyle: 'hidden',
    titleBarOverlay: titleBar(),
    ...(real(other) && !size.max ? { x: other.getBounds().x + 28, y: other.getBounds().y + 28 } : {}),
    webPreferences: {
      preload: path.join(here, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: false,
    },
  });
  if (size.max) w.maximize();
  else keepInReach(w, true);
  wins.set(w, { id: '', first: file ? path.resolve(file) : '', paper, closing: false });
  w.once('ready-to-show', () => w.show());
  w.on('close', (e) => {
    if (wins.get(w)?.closing) return;
    e.preventDefault();
    void askClose(w);
  });
  w.on('closed', () => {
    wins.delete(w);
  });
  w.webContents.setWindowOpenHandler(({ url }) =>
    url === PREVIEW ? { action: 'allow', overrideBrowserWindowOptions: previewPlace(w) } : outside(url),
  );
  w.webContents.on('did-create-window', (p) => previewWindow(w, p));
  w.webContents.on('will-navigate', (e) => {
    if (!e.url.startsWith(ORIGIN)) e.preventDefault();
  });
  w.webContents.on('context-menu', (_e, p) => contextMenu(w, p));
  w.webContents.on('render-process-gone', (_e, d) => {
    note(`page ${d.reason} ${d.exitCode}`);
    if (d.reason !== 'clean-exit' && real(w)) w.reload();
  });
  await w.loadURL(`${ORIGIN}/index.html`).catch(() => {});
}
// ---------- the preview window, for a second screen ----------
const PREVIEW = `${ORIGIN}/preview.html`,
  previewFile = () => path.join(app.getPath('userData'), 'preview.json');
/** Links go to the browser; no other window opens. */
const outside = (url) => {
  if (/^(https?|mailto):/.test(url)) void shell.openExternal(url);
  return { action: 'deny' };
};
/** Where it was last, if that screen is there and is not the editor's. Else it fills another screen, or takes the right half of the only one. */
function previewPlace(w) {
  const mine = screen.getDisplayMatching(w.getBounds()),
    all = screen.getAllDisplays(),
    others = all.filter((d) => d.id !== mine.id),
    look = {
      show: false,
      minWidth: 420,
      minHeight: 320,
      backgroundColor: '#cfd4dc',
      title: app.name,
      icon: path.join(here, 'build', 'icon.png'),
    };
  let b;
  try {
    b = JSON.parse(readFileSync(previewFile(), 'utf8'));
  } catch {
    /* first time */
  }
  const on =
    b &&
    [b.x, b.y, b.width, b.height].every(Number.isInteger) &&
    (others.length ? others : all).find(
      (d) =>
        b.x + b.width / 2 >= d.bounds.x &&
        b.x + b.width / 2 < d.bounds.x + d.bounds.width &&
        b.y + b.height / 2 >= d.bounds.y &&
        b.y + b.height / 2 < d.bounds.y + d.bounds.height,
    );
  wins.get(w).fill = on ? !!b.max : others.length > 0;
  if (on) return { ...look, x: b.x, y: b.y, width: b.width, height: b.height };
  const a = (others[0] ?? mine).workArea;
  if (others.length) return { ...look, x: a.x, y: a.y, width: a.width, height: a.height };
  const half = Math.round(a.width / 2);
  return { ...look, x: a.x + a.width - half, y: a.y, width: half, height: a.height };
}
function previewWindow(w, p) {
  p.once('ready-to-show', () => {
    if (wins.get(w)?.fill) p.maximize();
    else keepInReach(p, true);
    p.show();
  });
  p.on('close', () => {
    if (p.isMinimized()) return;
    const b = p.getNormalBounds();
    try {
      writeFileSync(
        previewFile(),
        JSON.stringify({ x: b.x, y: b.y, width: b.width, height: b.height, max: p.isMaximized() }),
      );
    } catch {
      /* the usual place next time */
    }
  });
  p.webContents.setWindowOpenHandler(({ url }) => outside(url));
  p.webContents.on('will-navigate', (e) => {
    if (e.url !== PREVIEW) e.preventDefault();
  });
  p.webContents.on('render-process-gone', () => {
    if (real(p)) p.destroy();
  });
  w.once('closed', () => {
    if (real(p)) p.close();
  });
}
/** Shown only where the page has no menu of its own. */
function contextMenu(w, p) {
  const t = [];
  if (p.isEditable) t.push({ role: 'cut', enabled: p.editFlags.canCut });
  if (p.isEditable || p.selectionText) t.push({ role: 'copy', enabled: p.editFlags.canCopy });
  if (p.isEditable) t.push({ role: 'paste', enabled: p.editFlags.canPaste });
  if (t.length) Menu.buildFromTemplate(t).popup({ window: w });
}

// ---------- closing ----------
const asks = new Map();
let askNo = 0;
/** Asks the page something. A page that hangs gets no more than `ms`. */
const ask = (w, what, ms) =>
  new Promise((ok) => {
    const n = ++askNo;
    const t = setTimeout(() => {
      asks.delete(n);
      ok(null);
    }, ms);
    asks.set(n, {
      w,
      ok: (v) => {
        clearTimeout(t);
        ok(v);
      },
    });
    w.webContents.send('ask', n, what);
  });
const closeJobs = new Map();
function askClose(w) {
  if (!closeJobs.has(w))
    closeJobs.set(
      w,
      close(w).finally(() => closeJobs.delete(w)),
    );
  return closeJobs.get(w);
}
/** Before the paper leaves the window: asks when its file does not have the newest words. False when the person wants to stay. */
async function settled(w) {
  const r = await ask(w, 'state', Number(process.env.EDITOR_PATIENCE) || 15000);
  if (!real(w)) return true;
  if (!r) {
    if (w.webContents.isCrashed()) return true;
    focus(w);
    const { response } = await dialog.showMessageBox(w, {
      type: 'warning',
      message: 'TexPaper does not answer in this window.',
      detail: 'It may still be busy. Words typed in the last seconds may not be stored yet.',
      buttons: ['Wait', 'Close anyway'],
      defaultId: 0,
      cancelId: 0,
      noLink: true,
    });
    const s = wins.get(w);
    if (response === 1 && s) s.hung = true;
    return response === 1;
  }
  if (r.open) {
    focus(w);
    return false;
  }
  // For an update the paper comes back as it is, with the words that are not in its file yet, so there is nothing to ask.
  if (!r.lost && (!r.dirty || installing)) return true;
  focus(w);
  const { response } = await dialog.showMessageBox(w, {
    type: r.lost ? 'warning' : 'question',
    message: `Save the changes to ${r.name}?`,
    detail: r.lost
      ? 'The app could not store the newest changes. The disk may be full. If you don’t save, they are lost.'
      : `${r.gone ? 'The file is no longer in its folder. Save writes it again.' : 'If you don’t save, the file stays as it was.'} The app still keeps this version under File, Recent papers.`,
    buttons: ['Save', 'Don’t save', 'Cancel'],
    defaultId: 0,
    cancelId: 2,
    noLink: true,
  });
  // Next time the file opens as it is, and the words that were turned down are offered.
  const id = wins.get(w)?.id,
    f = files.get(id);
  if (response === 1 && f && !r.lost) await files.set(id, { ...f, declined: true });
  return response === 1 || (response === 0 && !!(await ask(w, 'save', 600000)));
}
async function close(w) {
  const s = wins.get(w);
  if (!real(w) || !s) return true;
  if (!(await settled(w))) {
    quitting = false;
    if (installing) {
      installing = null;
      try {
        unlinkSync(reopenFile());
      } catch {
        /* not there */
      }
    }
    return false;
  }
  if (!real(w)) return true;
  if (!w.isMinimized()) {
    const b = w.getNormalBounds();
    try {
      writeFileSync(stateFile(), JSON.stringify({ width: b.width, height: b.height, max: w.isMaximized() }));
    } catch {
      /* the next start uses the usual size */
    }
  }
  s.closing = true;
  session.defaultSession.flushStorageData();
  if (s.hung) /* It would wait for the page for ever. */ w.destroy();
  else w.close();
  return true;
}
app.on('before-quit', (e) => {
  if (![...wins.values()].some((s) => !s.closing)) return;
  e.preventDefault();
  if (quitting) return;
  quitting = true;
  void (async () => {
    for (const w of [...wins.keys()]) if (!(await askClose(w))) return;
    const go = installing;
    if (go) go();
    else app.quit();
  })();
});
app.on('window-all-closed', () => {
  if (!installing) app.quit();
});

// ---------- what the page may ask for ----------
const from = (e) => {
  const w = BrowserWindow.fromWebContents(e.sender);
  if (!w || !e.senderFrame?.url.startsWith(ORIGIN) || e.senderFrame !== e.sender.mainFrame)
    throw new Error('not allowed');
  return w;
};
const FILTERS = [{ name: 'Papers', extensions: ['texpaper', 'zip', 'tex', 'paperbackup', 'texhistory'] }];
/** A file for the page. When it is the one this app last wrote or read, the page takes its own copy, which may hold newer edits. */
async function give(p) {
  await tellApart(p);
  const data = await readFile(p),
    h = hash(data),
    id = files.idOf(p),
    f = id && files.get(id);
  files.note(p, h);
  const same = f && f.disk === h;
  return {
    path: p,
    name: path.basename(p),
    id: same && !f.declined ? id : '',
    /** The app has its own version, and somebody else wrote the file since, or the person chose not to save it. */ mine:
      f && (!same || f.declined) ? { id, sum: f.sum, declined: same } : null,
    data,
  };
}
function handle(name, f) {
  ipcMain.handle(name, (e, ...a) => f(from(e), ...a));
}
ipcMain.on('user', (e) => {
  e.returnValue = { user, version: app.getVersion() };
});
ipcMain.on('answer', (e, n, v) => {
  const a = asks.get(n);
  if (a && a.w.webContents === e.sender) {
    asks.delete(n);
    a.ok(v);
  }
});
handle('first', async (w) => {
  const s = wins.get(w),
    p = s.first;
  if (!p) {
    const id = s.paper || /* loaded again, for example after a crash of the page */ s.id;
    s.paper = '';
    return id ? { id } : null;
  }
  s.first = '';
  try {
    return await give(p);
  } catch (e) {
    return cannotOpen(p, e);
  }
});
handle('open', async (w) => {
  const r = await dialog.showOpenDialog(w, { filters: FILTERS, properties: ['openFile'] });
  if (r.canceled) return null;
  const p = r.filePaths[0];
  await tellApart(p);
  const id = files.idOf(p);
  for (const [o, s] of wins)
    if (o !== w && id && s.id === id) {
      focus(o);
      return null;
    }
  return give(p).catch((e) => cannotOpen(p, e));
});
/** The page read this file into the paper `id`; Save goes back to it. Only files the user picked can be named. */
handle('adopt', async (w, id, p, sum) => {
  const disk = paperIn(p) && files.seen(p);
  if (disk) await files.set(id, { path: p, sum, disk, ...((await isEmpty(disk)) ? { number: await number(p) } : {}) });
});
handle('current', (w, id) => {
  const s = wins.get(w);
  if (s) s.id = id;
  const f = files.get(id);
  entitle(w, f?.path);
  return f
    ? stat(f.path)
        .then(
          () => false,
          (e) => e.code === 'ENOENT',
        )
        .then((gone) => ({ name: path.basename(f.path), folder: path.dirname(f.path), sum: f.sum, gone }))
    : null;
});
handle('leave', (w) => settled(w));
/** The file of a paper that is not open here, if it is still there. */
handle('filed', async (_w, id) => {
  const f = files.get(id);
  return f &&
    (await stat(f.path).then(
      () => true,
      () => false,
    ))
    ? { name: path.basename(f.path), sum: f.sum }
    : null;
});
/** What this app has written since it started. */
const ours = new Set();
handle('save', async (w, ...a) => {
  const r = await save(w, ...a);
  if (r?.error) tell.soon(w, 'notSaved', r.error);
  return r;
});
async function save(w, id, data, sum, name, as) {
  const buf = Buffer.from(data);
  let f = files.get(id),
    p = as ? '' : (f?.path ?? ''),
    there = null,
    whole = '';
  const now = () => readFile(p).then(hash, (e) => (e.code === 'ENOENT' ? '' : 'unreadable'));
  if (p) {
    there = await now();
    // Held by a virus scanner or a sync program, mostly for a moment. That is no change by somebody else.
    for (let i = 0; there === 'unreadable'; i++) {
      if (i < 4) {
        await new Promise((r) => setTimeout(r, 250));
        there = await now();
        continue;
      }
      const c = new AbortController();
      let free = false;
      const t = setInterval(
        () =>
          void now().then((h) => {
            if (h !== 'unreadable') {
              free = true;
              c.abort();
            }
          }),
        1000,
      );
      const { response } = await dialog
        .showMessageBox(w, {
          type: 'warning',
          message: `${path.basename(p)} is in use by another program.`,
          detail:
            'It cannot be read or replaced now, so it was not saved. Your changes are safe in the app. Close the file in the other program; saving then goes on by itself.',
          buttons: ['Try again', 'Save as a new file…', 'Cancel'],
          defaultId: 0,
          cancelId: 2,
          noLink: true,
          signal: c.signal,
        })
        .finally(() => clearInterval(t));
      if (!free && response === 2) return null;
      if (!free && response === 1) {
        p = '';
        there = null;
        break;
      }
      there = await now();
      i = 0;
    }
    if (there && there !== f.disk && there !== hash(buf)) {
      const { response } = await dialog.showMessageBox(w, {
        type: 'warning',
        message: ours.has(there)
          ? `${path.basename(p)} holds another version of this paper, which you saved here.`
          : `${path.basename(p)} was changed by someone else or another program.`,
        detail: ours.has(there) ? 'Saving replaces that version.' : 'Saving here replaces those changes.',
        buttons: ['Save as a new file…', 'Replace the file', 'Cancel'],
        defaultId: 0,
        cancelId: 2,
        noLink: true,
      });
      if (response === 2) return null;
      if (response === 0) {
        p = '';
        there = null;
      }
    }
  }
  // Academic Save: the new version lies beside the old one. An existing file is never replaced without the usual question.
  if (as === 'beside' && f && path.basename(name) === name && paperIn(name)) {
    const q = path.join(path.dirname(f.path), name);
    if (
      (await stat(path.dirname(q)).then(
        (s) => s.isDirectory(),
        () => false,
      )) &&
      (await stat(q).then(
        () => false,
        (e) => e.code === 'ENOENT',
      ))
    ) {
      p = q;
      there = '';
      whole = q;
    }
  }
  if (!p) {
    const dir =
      f && (await stat(path.dirname(f.path)).catch(() => null)) ? path.dirname(f.path) : app.getPath('documents');
    const r = await dialog.showSaveDialog(w, {
      defaultPath: path.join(dir, name),
      filters: [{ name: 'Paper', extensions: ['texpaper'] }],
    });
    if (r.canceled || !r.filePath) return null;
    p = paperIn(r.filePath) ? r.filePath : `${r.filePath}.texpaper`;
  }
  // Two windows with one file would write over each other.
  const holder = files.idOf(p);
  if (holder && holder !== id)
    for (const [o, s] of wins)
      if (o !== w && s.id === holder)
        return {
          error: `${path.basename(p)} is open in another window. Close it there first, or choose another name.`,
        };
  // A new file takes the old one's place, which a write protection does not stop on every system.
  if (
    await stat(p).then(
      (s) => !(s.mode & 0o222),
      () => false,
    )
  )
    return {
      error: `${path.basename(p)} is read-only, so it was not saved. Save somewhere else, or remove the protection.`,
    };
  const fresh = p !== f?.path;
  saving.add(id);
  // An agent may have written since the look above. Then the question comes first.
  try {
    if (
      await oneAtATime(
        p,
        async () => {
          if (there !== null && (await now()) !== there) return true;
          await writeWhole(p, buf);
          ours.add(hash(buf));
          await files.set(id, { path: p, sum, disk: hash(buf) });
          return false;
        },
        15000,
      )
    )
      return { changed: true };
  } catch (e) {
    note(`save ${e.code}`);
    return { error: trouble(e, p) };
  } finally {
    saving.delete(id);
  }
  app.addRecentDocument(p);
  entitle(w, p);
  return { name: path.basename(p), folder: path.dirname(p), sum, fresh, again: there === '' && !whole };
}
// The page names a paper, never a folder: everything here happens beside the file of that paper.
const fileOf = (id) => files.get(id)?.path ?? '';
handle('backupList', (_w, id) => (fileOf(id) ? backups.list(fileOf(id)) : null));
handle('backupSize', (_w, id, name) => (fileOf(id) ? backups.size(fileOf(id), name) : -1));
handle('backupRead', (_w, id, name, from, to) => backups.read(fileOf(id), name, from, to));
handle('backupAppend', async (_w, id, name, from, data) => {
  const p = fileOf(id);
  if (!p) return 'The paper has no file';
  try {
    await backups.append(p, name, from, Buffer.from(data));
    return '';
  } catch (e) {
    note(`backup ${e.code}`);
    return e.code ? trouble(e, path.join(path.dirname(p), name)) : e.message;
  }
});
handle('versionsList', async (_w, id) => {
  const p = fileOf(id);
  return p
    ? { folder: path.dirname(p), open: path.basename(p), files: await versionsIn(path.dirname(p)).catch(() => []) }
    : null;
});
handle('versionsRead', (_w, id, name) => readFile(pathOf(path.dirname(fileOf(id)), name)));
handle('versionsAdd', async (_w, id, name, was, data) => {
  const p = fileOf(id);
  try {
    return await addHistory(path.dirname(p), name, was, Buffer.from(data));
  } catch (e) {
    note(`history ${e.code}`);
    return { error: trouble(e, path.join(path.dirname(p), name)) };
  }
});
handle('versionsBin', (_w, id, list) =>
  toBin(
    path.dirname(fileOf(id)),
    list,
    (p) => [...wins.values()].some((s) => s.id && fileOf(s.id) === p),
    (p) => shell.trashItem(p),
  ),
);

// An AI agent, a colleague or a sync program may write the file while the paper is open.
const looked = new Map(),
  saving = new Set();
async function look() {
  for (const [w, s] of wins) {
    const f = s.id && files.get(s.id);
    if (!f || !real(w) || saving.has(s.id)) continue;
    const was = looked.get(s.id),
      st = await stat(f.path).catch(() => null);
    if (!st) {
      if (was !== 'gone' && real(w)) {
        looked.set(s.id, 'gone');
        w.webContents.send('changed');
      }
      continue;
    }
    const mark = `${f.path} ${st.mtimeMs} ${st.size}`;
    if (was === mark) continue;
    const h = await readFile(f.path).then(hash, () => '');
    if (!h || saving.has(s.id) || files.get(s.id)?.path !== f.path) continue;
    looked.set(s.id, mark);
    if ((h !== files.get(s.id).disk || was === 'gone') && real(w)) w.webContents.send('changed');
  }
}
handle('reread', async (_w, id) => {
  const f = files.get(id);
  if (!f) return null;
  try {
    const g = await give(f.path);
    return { ...g, id: '', own: g.id === id || !!g.mine?.declined };
  } catch {
    return null;
  }
});
/** How a terminal or an AI agent starts the command that comes with this app. */
handle('agent', () => {
  const inside = existsSync(path.join(here, 'cli')),
    cli = inside ? path.join(here, 'cli', 'texpaper.mjs') : path.join(here, '..', 'dist-cli', 'texpaper.mjs'),
    bin =
      process.platform === 'win32'
        ? path.join(path.dirname(process.execPath), 'bin', 'texpaper.cmd')
        : path.join(process.resourcesPath, 'bin', 'texpaper');
  return {
    command: process.execPath,
    args: [cli, 'mcp'],
    env: { ELECTRON_RUN_AS_NODE: '1' },
    terminal: inside && existsSync(bin) ? bin : '',
  };
});
handle('dropped', async (w, p) => {
  if (!paperIn(p)) return null;
  return give(p).catch((e) => cannotOpen(p, e));
});
handle('update', () => ({ ready: !!update?.ready, coming: !!update?.coming, version: update?.version ?? '' }));
handle('restart', () => {
  if (!update?.ready) return;
  installing = update.install;
  quitting = false;
  try {
    writeFileSync(reopenFile(), JSON.stringify([...wins.values()].map((s) => s.id).filter(Boolean)));
  } catch {
    /* the last paper opens */
  }
  app.quit();
});
handle('front', (w) => focus(w));
/** What only the page knows. */
handle('tell', (w, kind, name) => {
  if (['came', 'clash', 'exportFailed'].includes(kind)) tell(w, kind, name);
});
function cannotOpen(p, e) {
  note(`open ${e.code}`);
  return {
    error: `Could not open ${path.basename(p)}: ${e.code === 'ENOENT' ? 'the file is no longer there.' : ['EBUSY', 'EPERM', 'EACCES'].includes(e.code) ? 'it is in use by another program, or you may not be allowed to read it. Close it there and open it again.' : e.message}`,
  };
}
/** A write that failed, in words that say what to do. */
function trouble(e, p) {
  const n = path.basename(p);
  if (e.code === 'ENOENT' || e.code === 'ENOTDIR' || !existsSync(path.dirname(p)))
    return `The folder of ${n} is not there now. If it is on a USB stick or a network drive, connect it and save again, or save somewhere else.`;
  if (e.code === 'ENOSPC') return `The disk is full, so ${n} was not saved. Make some room, or save somewhere else.`;
  if (['EBUSY', 'EPERM', 'EACCES', 'EROFS'].includes(e.code))
    return `${n} could not be written. It may be open in Word or another program, or you may not be allowed to write there.`;
  return `${n} could not be written: ${e.message}`;
}
/** Exports are written here and not as a download: Word opens downloads in Protected View. */
handle('export', async (w, data, name) => {
  tell(w, 'export', path.basename(name));
  const ext = path.extname(name).slice(1),
    r = await dialog.showSaveDialog(w, {
      title: 'Export',
      defaultPath: path.join(lastFolder || app.getPath('documents'), path.basename(name)),
      filters: [
        {
          name:
            {
              docx: 'Word document',
              pdf: 'PDF',
              zip: 'LaTeX project',
              tex: 'LaTeX text',
              paperbackup: 'Backup',
              texpaper: 'Paper',
            }[ext] ?? 'File',
          extensions: [ext],
        },
      ],
    });
  if (r.canceled || !r.filePath) return '';
  lastFolder = path.dirname(r.filePath);
  const n = path.basename(r.filePath);
  try {
    await writeWhole(r.filePath, Buffer.from(data));
    return `Saved to ${n}`;
  } catch (e) {
    const why = trouble(e, r.filePath);
    tell.soon(w, 'exportFailed', why);
    return why;
  }
});

// ---------- start ----------
/** The paper named on the command line, which is how Windows passes a double-clicked file. */
const named = (argv, cwd) => {
  const a = argv.slice(1).find((x) => !x.startsWith('-') && /\.(texpaper|paperbackup|texhistory)$/i.test(x));
  return a ? path.resolve(cwd, a) : '';
};
const locked = !job && app.requestSingleInstanceLock();
if (!locked && !job) app.quit();
if (job) void app.whenReady().then(() => runJob(job, serve, ORIGIN));
// A Mac hands over a double-clicked file this way, also before the app is ready.
let early = '';
app.on('open-file', (e, p) => {
  e.preventDefault();
  if (early === null) void openWindow(p);
  else early = p;
});
app.on('activate', () => {
  if (early === null && !wins.size) void openWindow();
});
if (locked) {
  // Not awaited at the top level: Electron is ready only after this file has finished loading.
  app.on('second-instance', (_e, argv, cwd) => {
    const f = named(argv, cwd);
    if (f) return void openWindow(f);
    const w = [...wins.keys()].at(-1);
    if (real(w)) focus(w);
    else void openWindow();
  });
  void app.whenReady().then(begin);
}
async function begin() {
  // The page has all the commands. A Mac needs a menu for its own ones, such as Quit and Copy; elsewhere a menu would only take the shortcuts.
  const mac = process.platform === 'darwin';
  Menu.setApplicationMenu(
    mac
      ? Menu.buildFromTemplate([
          { role: 'appMenu' },
          { label: 'Edit', submenu: [{ role: 'cut' }, { role: 'copy' }, { role: 'paste' }] },
          {
            label: 'Window',
            submenu: [
              { role: 'minimize' },
              { role: 'zoom' },
              { role: 'togglefullscreen' },
              { type: 'separator' },
              { role: 'close' },
            ],
          },
        ])
      : null,
  );
  watchScreens();
  files = new Files(path.join(app.getPath('userData'), 'files.json'));
  backups = new Backups(path.join(app.getPath('userData'), 'Backups'));
  protocol.handle('app', serve);
  const ours = (u) => String(u ?? '').startsWith(ORIGIN),
    allowed = new Set([
      'fileSystem',
      'clipboard-read',
      'clipboard-sanitized-write',
      'local-fonts',
      'persistent-storage',
    ]),
    ses = session.defaultSession;
  ses.setSpellCheckerEnabled(false);
  // The microphone is for spoken comments; the camera is never given.
  const sound = (t) => t.length > 0 && t.every((x) => x === 'audio');
  ses.setPermissionRequestHandler((_w, p, ok, d) =>
    ok((p === 'media' ? sound(d.mediaTypes ?? []) : allowed.has(p)) && ours(d.requestingUrl)),
  );
  ses.setPermissionCheckHandler(
    (_w, p, origin, d) => (p === 'media' ? d?.mediaType === 'audio' : allowed.has(p)) && ours(origin),
  );
  user = await authorName();
  const first = early || named(process.argv, process.cwd());
  early = null;
  let again = [];
  try {
    again = JSON.parse(readFileSync(reopenFile(), 'utf8'));
    unlinkSync(reopenFile());
  } catch {
    /* no update before this start */
  }
  if (first || !again.length) void openWindow(first);
  for (const id of new Set(again)) void openWindow('', String(id));
  void (async () => {
    for (;;) {
      await new Promise((r) => setTimeout(r, 1500));
      await look().catch(() => {});
    }
  })();
  tell = startNotices(focus, note);
  let toldOf = '';
  update = startUpdates((u) => {
    update = u;
    if (u.ready && toldOf !== u.version) {
      toldOf = u.version;
      tell([...wins.keys()].filter(real).at(-1), 'update', u.version);
    }
    for (const w of wins.keys())
      if (real(w)) w.webContents.send('update', { ready: u.ready, coming: u.coming, version: u.version });
  });
}
