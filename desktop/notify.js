// Notifications of the system: a toast on Windows, Notification Center on a Mac. They come only while the author is in another program; in front, the page says it itself.
import { app, BrowserWindow, Notification } from 'electron';

/** `name` is a file, a version, or what went wrong. A Mac cuts a text at 256 bytes. */
const TEXTS = {
  update: (v) => [
    `TexPaper ${v} is ready`,
    'Restart TexPaper to use it, or go on writing. It is also put in place when you close the app.',
  ],
  export: (n) => ['Your file is ready', `Choose where to save ${n}.`],
  exportFailed: (why) => ['The export did not work', why],
  notSaved: (why) => ['Your paper was not saved', why],
  came: (n) => [
    `${n} was changed`,
    'Another program or an AI agent changed the file. The changes are in your open paper.',
  ],
  clash: (n) => [
    `${n} was changed by another program`,
    'You changed the same place, so nothing was replaced. Open TexPaper to choose.',
  ],
};
const short = (t) => {
  const s = String(t ?? '')
    .replace(/\s+/g, ' ')
    .trim();
  return s.length > 80 ? `${s.slice(0, 79)}…` : s;
};
/** What is on show, by window and kind. Held here, or a click on it would be lost. */
const shown = new Map();
const real = (w) => w && !w.isDestroyed();
export const away = () => !BrowserWindow.getFocusedWindow();

/** `front` brings a window to the front, `note` writes to the list of problems. */
export function startNotices(front, note) {
  if (process.platform === 'win32') app.setToastActivatorCLSID('{6E0B4C5D-2F1A-4B7E-9C38-51D7A0F3E264}'); // The same at every start, so Windows keeps one entry for the app.
  // Back in the app, the notice has done its work. Those without a window go with any.
  app.on('browser-window-focus', (_e, w) => {
    for (const [k, x] of shown)
      if (!real(x.w) || x.w === w || x.kind === 'update') {
        shown.delete(k);
        x.n.close();
      }
    if (process.platform === 'win32') w.flashFrame(false);
  });
  // A Mac asks once whether TexPaper may notify. Asking at the start keeps the first notice from getting lost behind that question.
  if (process.platform === 'darwin')
    void Notification.getHistory()
      .then((l) => {
        for (const n of l) n.close();
      })
      .catch(() => {});
  /** Tells about `w`. The same kind comes once until the author is back in the window. */
  const tell = (w, kind, name) => {
    const text = TEXTS[kind],
      key = `${kind} ${w?.id}`;
    if (!text || !real(w) || !away() || shown.has(key)) return;
    // Notifications may be turned off, so the taskbar or the Dock shows it instead.
    const nudge = () => {
      if (process.platform === 'darwin') app.dock?.bounce('informational');
      else if (real(w)) w.flashFrame(true);
    };
    if (!Notification.isSupported()) return nudge();
    const [title, body] = text(
        kind === 'exportFailed' || kind === 'notSaved' ? String(name ?? '').slice(0, 200) : short(name),
      ),
      n = new Notification({ title, body });
    shown.set(key, { n, w, kind });
    n.on('click', () => {
      if (real(w)) front(w);
    });
    n.on('failed', (_e, why) => {
      note(`notification ${why}`);
      nudge();
    });
    n.show();
  };
  /** After a dialog the focus needs a moment to come back. */
  tell.soon = (...a) => {
    setTimeout(() => tell(...a), 500);
  };
  return tell;
}
