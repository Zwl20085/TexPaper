// Starts TexPaper in the page: loads the parts, and connects them with the window.
import { keepCaption } from './editor/nodeviews';
import { bookLog } from './pages/booklog';
import 'prosemirror-view/style/prosemirror.css';
import 'prosemirror-gapcursor/style/gapcursor.css';
import 'prosemirror-tables/style/tables.css';
import 'katex/dist/katex.min.css';
import './style.css';
import { type Node as PMNode } from 'prosemirror-model';
import * as C from './editor/commands';
import * as S from './editor/spell';
import { freshen } from './editor/voice';
import { Assets } from './files/assets';
import { Attic, shaOf } from './files/attic';
import { readBackup } from './files/backup';
import { desk, newest, startDesk, sumOf, take } from './files/desktop';
import { listPapers, openFile, toZip } from './files/storage';
import { toLatex } from './latex/export';
import { sampleDoc } from './model/sample';
import { schema } from './model/schema';
import { Engine } from './pages/engine';
import { rawLog, rawPictures } from './pages/rawpics';
import { loadMathlive } from './ui/dialogs';
import { h, toast, unfinished } from './ui/dom';
import { closeFileScreen } from './ui/filescreen';
import { fitKeyboard, narrow, noPane, pinch } from './ui/phone';
import { helper } from './app/assist';
import { backInfo, buildInfo, checkBtn, hiddenInfo, newVersion, pdfPane, titleBar, top, trackInfo } from './app/bars';
import { build } from './app/building';
import { mount, newState } from './app/editor';
import { openFind } from './app/find';
import { canvas, findBar, outline, pdfHost, splitter, updInfo, words, zoomLab } from './app/frame';
import { insertMenu, refMenu } from './app/keymenus';
import { newPaper, openDropped, openPaper, restore, setPaper, storedSum, swap } from './app/papers';
import { makeRibbon, ribbon } from './app/ribbon';
import { failed, fileInfo, missingPart, save, saveDesk, zipped } from './app/saving';
import { app, assets, desktop, view } from './app/state';
import { edits, flush, rescue } from './app/storing';
import { backupUi, recorder } from './app/versions';
import { alone, applyView, pages, pdf, second, wheelZoom, zoom, zoomPages } from './app/views';
import { voice } from './app/voice';

makeRibbon();
C.auto.on = () => S.opts.auto;
new MutationObserver(() => second.state()).observe(buildInfo, {
  childList: true,
  attributes: true,
  attributeFilter: ['class'],
});

/** A phone turned on its side, or a window made narrow. */
for (const m of [narrow, noPane]) m.addEventListener('change', () => applyView());
pinch(
  pdfHost,
  () => alone,
  () => pdf?.zoom || 1,
  zoomPages,
);
canvas.addEventListener('wheel', wheelZoom, { passive: false });
document
  .getElementById('app')!
  .append(
    titleBar,
    top,
    ribbon.dom,
    findBar,
    h('div', { class: 'work' }, outline, canvas, helper, splitter, pdfPane),
    h(
      'footer',
      { class: 'status' },
      words,
      buildInfo,
      checkBtn,
      trackInfo,
      hiddenInfo,
      h('span', { class: 'grow' }),
      updInfo,
      backInfo,
      h('button', { type: 'button', 'aria-label': 'Zoom out', onclick: () => zoom(-0.1) }, '−'),
      zoomLab,
      h('button', { type: 'button', 'aria-label': 'Zoom in', onclick: () => zoom(0.1) }, '+'),
    ),
  );

/** The line somebody types in stays above the keyboard. The second time is for a browser that sets the cursor only after the keyboard is up. */
const inSight = () => {
  if (document.body.classList.contains('kbd') && view.hasFocus() && !alone)
    view.dispatch(view.state.tr.scrollIntoView());
};
let sightT: ReturnType<typeof setTimeout>;
fitKeyboard(
  (up) => ribbon.fold(up),
  () => {
    requestAnimationFrame(inSight);
    clearTimeout(sightT);
    sightT = setTimeout(inSight, 200);
  },
);
splitter.addEventListener('pointerdown', (e) => {
  splitter.setPointerCapture(e.pointerId);
  const mv = (ev: PointerEvent) => {
    pdfPane.style.flexBasis = `${Math.min(innerWidth * 0.7, Math.max(260, innerWidth - ev.clientX))}px`;
  };
  splitter.addEventListener('pointermove', mv);
  splitter.addEventListener(
    'pointerup',
    () => {
      splitter.removeEventListener('pointermove', mv);
      localStorage.setItem('pw', pdfPane.style.flexBasis);
    },
    { once: true },
  );
});
pdfPane.style.flexBasis = localStorage.getItem('pw') ?? '';
addEventListener(
  'keydown',
  (e) => {
    if (
      (e.ctrlKey || e.metaKey) &&
      !e.altKey &&
      e.key.toLowerCase() === 's' &&
      document.querySelector('dialog[open]')
    ) {
      e.preventDefault();
      e.stopPropagation();
      if (!unfinished('Not saved. This is not in the paper yet: finish the box first, then save.'))
        void save(e.shiftKey);
    }
  },
  true,
);
addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && !e.defaultPrevented && !document.querySelector('dialog[open]')) {
    const k = e.key.toLowerCase();
    if (k === 's') {
      e.preventDefault();
      void save(e.shiftKey);
    } else if (k === 'f') {
      e.preventDefault();
      openFind();
    } else if (k === 'o') {
      e.preventDefault();
      void openPaper();
    } else if (
      !(e.target as Element).closest?.('input, textarea, select, [contenteditable=true], .pmbox') &&
      !document.body.classList.contains('filing') &&
      !e.altKey
    ) {
      if (k === 'c' && e.shiftKey) {
        e.preventDefault();
        refMenu();
      } else if (k === '/') {
        e.preventDefault();
        insertMenu();
      }
    }
  }
});
/** Only in the installed app: a browser has its own use for these keys. */
if (desk)
  addEventListener('keydown', (e) => {
    if (e.defaultPrevented || e.repeat || document.querySelector('dialog[open]')) return;
    const mod = e.ctrlKey || e.metaKey;
    if (e.key === 'F12' && !mod && !e.altKey) {
      e.preventDefault();
      closeFileScreen();
      void save(true);
    } else if (mod && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'n') {
      e.preventDefault();
      closeFileScreen();
      void newPaper();
    }
  });
/** A paper can be dropped anywhere. Without this the browser would leave the page and show the file. */
const withFiles = (e: DragEvent) => !e.defaultPrevented && !!e.dataTransfer?.types.includes('Files');
addEventListener('dragover', (e) => {
  if (withFiles(e)) e.preventDefault();
});
addEventListener('drop', (e) => {
  if (!withFiles(e)) return;
  e.preventDefault();
  if (!document.querySelector('dialog[open]')) openDropped(e);
});
addEventListener('visibilitychange', () => {
  if (document.hidden) {
    keepCaption();
    rescue();
    void flush();
    void recorder.settle();
  }
});
addEventListener('pagehide', () => {
  keepCaption();
  rescue();
});
addEventListener('beforeunload', (e) => {
  keepCaption();
  rescue();
  if (!desk && unfinished()) e.preventDefault();
});
mount();
applyView();
backupUi();
void recorder.restoreFolder();

// The browser needs a click before it lets the page write to the folder again.
addEventListener(
  'click',
  () => {
    if (recorder.disk === 'ask') void recorder.resume();
  },
  { once: true, capture: true },
);
startDesk({
  closing: () => voice.finish(),
  id: () => app.paperId,
  zip: zipped,
  packed: async (f) => {
    const a = new Assets(),
      { doc } = await openFile(f, a);
    return sumOf(await toZip(freshen(newState(doc)), a));
  },
  settle: async () => {
    await flush();
    await recorder.settle();
  },
  restore,
  open: (f) => openPaper(f, true),
  check: () => fileInfo(0),
  lost: () => (edits !== app.savedAt ? app.paperName || 'this paper' : ''),
  stored: storedSum,
  save: () => saveDesk(false),
  tell: (t) => (t ? toast(t, 9000) : document.querySelector('.toast')?.remove()),
  badge: updInfo,
  swap,
  ask: (t, ...a) => toast(t, 60000, ...a),
});
const start = async () => {
  if (desk && (await take(await desk.first()))) return;
  // The note of the open paper reaches the disk late, the papers do not: after a crash the newest one counts.
  let id = localStorage.getItem('paper');
  const [last] = await listPapers().catch(() => []);
  if (last && last.time > Number(localStorage.getItem('paperAt') ?? Infinity)) id = last.id;
  if (id && (await restore(id).catch(() => false))) return newest(id);
  await setPaper(await sampleDoc(assets), crypto.randomUUID(), 'Sample paper');
};
void start()
  .then(() => document.fonts.ready)
  .then(() => {
    document.body.dataset.ready = '1';
    setTimeout(() => void warm(), 1500);
  });

/** Loads the parts that are needed later while nobody waits, so that they work without a connection and after an update. */
async function warm() {
  for (const f of [
    () => import('./pages/pdfjs'),
    () => import('./docx/export'),
    () => loadMathlive(),
    () => import('./files/pictures'),
    () => import('emf-converter'),
    () => import('utif2'),
    () => import('jspdf'),
    () => import('svg2pdf.js'),
  ]) {
    await new Promise((ok) =>
      'requestIdleCallback' in window ? requestIdleCallback(ok, { timeout: 3000 }) : setTimeout(ok, 200),
    );
    await f().catch(() => {});
  }
}

/** Notices a newer version online. It never reloads by itself. */
let looked = 0;

async function look() {
  if (desktop || import.meta.env.DEV || !newVersion.hidden || Date.now() - looked < 3e5) return;
  looked = Date.now();
  try {
    const v = (await (await fetch('./version.json', { cache: 'no-store' })).json()) as { build: string };
    if (v.build && v.build !== __BUILD__) newVersion.hidden = false;
  } catch {
    /* offline */
  }
}

setInterval(() => void look(), 6e5);
addEventListener('visibilitychange', () => {
  if (!document.hidden) void look();
});
addEventListener('unhandledrejection', (e) => {
  if (missingPart(e.reason) && !document.querySelector('dialog[open]')) {
    e.preventDefault();
    void failed('This', e.reason);
  }
});
addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && document.body.classList.contains('calm') && !document.querySelector('dialog[open], .popup'))
    document.body.classList.remove('calm');
});
Object.assign(window, {
  __app: {
    recorder,
    readBackup,
    old: { Attic, shaOf, readBackup },
    get view() {
      return view;
    },
    get build() {
      return build;
    },
    get pages() {
      return pages;
    },
    get pdf() {
      return pdf;
    },
    assets,
    toLatex,
    toZip: zipped,
    open: (f: File) => openPaper(f),
    setDoc: (d: PMNode) => setPaper(d, crypto.randomUUID(), 'Test'),
    schema,
    rawLog,
    voice,
    docx: async () =>
      (await import('./docx/export')).toDocx(
        view.state.doc,
        (n) => assets.get(n),
        await rawPictures(view.state.doc, toLatex(view.state.doc).tex, (app.engine ??= new Engine()), assets),
        await bookLog(view.state.doc, app.engine, assets),
      ),
  },
});
