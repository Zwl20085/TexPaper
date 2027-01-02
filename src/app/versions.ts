/** The backup file and the version history. */
import { type Node as PMNode } from 'prosemirror-model';
import { EditorState, TextSelection } from 'prosemirror-state';
import { isBook } from '../model/book';
import { placeIn, placeNow } from './chapters';
import { EditorView } from 'prosemirror-view';
import { nodeViews } from '../editor/nodeviews';
import { numbering } from '../editor/plugins';
import { holdAt, topOf } from '../editor/steady';
import { known, sameTitle } from '../files/academic';
import { Assets } from '../files/assets';
import { allLines, type Backup, type Point, readBackup, Recorder, thin } from '../files/backup';
import { desk, PAPER } from '../files/desktop';
import { findAsset, heldAssets, historyOf, listPapers, picturesOf, usedAssets } from '../files/storage';
import { type Source } from '../files/tidy';
import { layoutOf } from '../model/layout';
import * as T from '../model/track';
import { listDialog } from '../ui/dialogs';
import { h, modal, plain, primary, toast } from '../ui/dom';
import { historyDialog, tidyDialog } from '../ui/tidy';
import { backInfo } from './bars';
import { renew } from './building';
import { editMath, editRaw } from './equations';
import { canvas } from './frame';
import { leave, openPaper, setPaper, wipe } from './papers';
import { pick } from './places';
import { download, fileName, fileOf } from './saving';
import { app, assets, view } from './state';
import { flush } from './storing';
import { voice } from './voice';

export const recorder = new Recorder(
  () => T.me(),
  () => {
    const u = heldAssets(view.state.doc);
    return [...assets.map.values()].filter((a) => u.has(a.name));
  },
  () => backupUi(),
);
const clock = (t: number) =>
  new Date(t).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
let toldAway = '';

export function backupUi() {
  if (desk) {
    const e = recorder.disk === 'error',
      no = recorder.disk === 'none' && fileOf?.id === app.paperId && !fileOf.name;
    backInfo.textContent = recorder.isOff
      ? 'Backup is off'
      : no
        ? 'Backup after the first save'
        : e
          ? 'Backup could not be written'
          : recorder.away
            ? 'Backup: in the app’s folder'
            : 'Backup: on';
    backInfo.classList.toggle('bad', e || (recorder.away && !recorder.isOff));
    backInfo.title = e
      ? recorder.error
      : recorder.isOff
        ? 'Edits are recorded inside the app only'
        : recorder.disk === 'on'
          ? `Every edit goes into ${recorder.fileName} in ${recorder.folder}`
          : 'Every edit goes into a backup file beside the file of the paper';
    if (recorder.away && !recorder.isOff && toldAway !== recorder.folder) {
      toldAway = recorder.folder;
      toast(`The folder of this paper takes no other files, so its backup is in ${recorder.folder}`, 12000);
    }
    if (!recorder.away) toldAway = '';
    if (recorder.earlier) {
      const f = recorder.earlier;
      recorder.earlier = '';
      toast(`Backup files now lie beside each paper by themselves. The earlier ones stay in the folder ${f}.`, 15000);
    }
    return;
  }
  const d = recorder.disk;
  backInfo.textContent =
    d === 'on'
      ? 'Backup file: on'
      : d === 'ask'
        ? 'Backup file paused. Click to go on'
        : d === 'error'
          ? 'Backup file could not be written'
          : 'No backup file';
  backInfo.classList.toggle('bad', d === 'ask' || d === 'error');
  backInfo.title =
    d === 'on'
      ? `Every edit goes into ${recorder.fileName || 'a file'} in the folder ${recorder.folder}`
      : d === 'error'
        ? recorder.error
        : 'Keep a second copy of every edit in a file on this computer';
}

export const backupClick = async () => {
  if (recorder.disk === 'ask') {
    if (await recorder.resume()) toast('Backup file is on again.');
    view.focus();
  } else await backupDialog();
};

async function saveBackup() {
  download(new Blob([await recorder.text()], { type: 'text/plain' }), fileName('paperbackup'));
  if (!desk) toast('Backup file saved. File → Open reads it back.');
}

/** In the installed app there is no folder to choose. */
async function backupDesk() {
  const off = recorder.isOff,
    on = recorder.disk === 'on';
  await modal('Backup file', (close) => ({
    body: [
      h(
        'p',
        {},
        'TexPaper records every edit in a backup file beside the file of the paper, a few seconds after you make it. If the paper is ever damaged, open the backup file to go back to any earlier state.',
      ),
      h(
        'p',
        {},
        off
          ? 'Off. Edits are recorded inside the app only.'
          : recorder.disk === 'error'
            ? `The last write failed: ${recorder.error}`
            : on
              ? `Folder: ${recorder.folder}. File: ${recorder.fileName}. Last written ${clock(recorder.lastDisk)}.${recorder.away ? ' This is a folder of the app, because the one of the paper takes no other files.' : ''}`
              : 'It is written after your next edit. A paper that is not in a file yet gets its backup file with the first save.',
      ),
      h(
        'p',
        { class: 'hint' },
        'It holds every small version, so it is for you. When you share the folder with others, they can read it there. Send only the paper file.',
      ),
    ],
    actions: [
      plain(off ? 'Turn on' : 'Turn off', () => {
        close();
        void recorder.turn(off);
      }),
      plain('Save a copy now', () => {
        close();
        void saveBackup();
      }),
      primary('Close', close),
    ],
  }));
  view.focus();
}

/** Papers in the app whose record can hold small versions of the paper `title`. */
async function sourcesOf(title: string): Promise<Source[]> {
  await flush();
  const out: Source[] = [];
  for (const p of await listPapers()) {
    const named = (p.doc as { attrs?: { layout?: { named?: string } } }).attrs?.layout?.named ?? '',
      k = known(p.name, named);
    if (!k || !sameTitle(k.title, title)) continue;
    const log = p.id === app.paperId ? await recorder.log() : (await historyOf(p.id)).map(([, l]) => l).join('');
    if (log) out.push({ log, pictures: () => picturesOf(p.id) });
  }
  return out;
}

export async function tidyOld() {
  const last = known(app.paperName, layoutOf(view.state.doc).named);
  await voice.finish();
  await flush();
  await tidyDialog({
    id: app.paperId,
    last,
    sources: sourcesOf,
    pick: () => pick('.texpaper,.texhistory', true),
    download,
  });
  view.focus();
}

/** Looks into a file of old versions. */
export async function oldVersions(f: File) {
  let pv: EditorView | null = null;
  const r = await historyDialog(f, (at, doc, box) => {
    pv?.destroy();
    pv = null;
    at.textContent = '';
    if (doc)
      pv = new EditorView(at, {
        state: EditorState.create({ doc, plugins: [numbering, T.trackView] }),
        editable: () => false,
        nodeViews: nodeViews(
          box,
          () => {},
          () => {},
        ),
        attributes: { class: 'doc' },
      });
  });
  (pv as EditorView | null)?.destroy();
  if (r?.save) download(new Blob([r.save as BlobPart]), `${r.name}.${PAPER}`);
  else if (r?.file) await openPaper(new File([r.file as BlobPart], `${r.name}.${PAPER}`));
  else if (r?.doc && (await leave())) {
    const used = heldAssets(r.doc),
      keep = r.assets.filter((a) => used.has(a.name));
    wipe();
    for (const a of keep) assets.put(a);
    await setPaper(r.doc, crypto.randomUUID(), `${r.name} (${clock(r.time).replace(/[/:]/g, '.')})`);
    const gone = [...used].filter((n) => !assets.get(n));
    if (gone.length)
      await listDialog('Opened, with missing pictures', 'The history file does not hold these pictures:', gone);
  }
  view.focus();
}

export async function backupDialog() {
  if (desk) return backupDesk();
  const d = recorder.disk,
    can = d !== 'unsupported';
  await modal('Backup file', (close) => ({
    body: [
      h(
        'p',
        {},
        can
          ? 'The editor can keep a file on this computer that records every edit, a few seconds after you make it. If this browser or the paper is ever damaged, open that file to go back to any earlier state.'
          : 'This browser cannot write to a folder by itself. Edits are recorded inside the browser, and you can save that record as a file at any time. Chrome and Edge can keep the file up to date for you.',
      ),
      h(
        'p',
        {},
        d === 'on'
          ? `On. Folder: ${recorder.folder}. File: ${recorder.fileName || 'written after the next edit'}.${recorder.lastDisk ? ` Last written ${clock(recorder.lastDisk)}.` : ''}`
          : d === 'ask'
            ? `Paused. The browser asks again before it writes to ${recorder.folder}.`
            : d === 'error'
              ? `The last write failed: ${recorder.error}`
              : can
                ? 'Off. Choose a folder, for example one that is also copied to OneDrive or a USB drive.'
                : '',
      ),
      h(
        'p',
        { class: 'hint' },
        'It does not replace Save. The file holds the whole paper with its history, so treat it as you would the paper.',
      ),
    ],
    actions: [
      d === 'on' &&
        plain('Turn off', () => {
          recorder.stop();
          close();
        }),
      plain('Save a copy now', () => {
        close();
        void saveBackup();
      }),
      plain('Close', close),
      can &&
        primary(d === 'ask' ? 'Go on' : recorder.folder ? 'Change folder…' : 'Choose folder…', () => {
          close();
          void (d === 'ask' ? recorder.resume() : recorder.choose()).then(
            (ok) => {
              if (ok) toast(`Every edit is now also kept in ${recorder.fileName}`, 7000);
            },
            (e: Error) => toast(`That folder cannot be used: ${e.message}`, 8000),
          );
        }),
    ].filter((x) => !!x) as HTMLElement[],
  }));
  view.focus();
}

/** Goes through earlier states of this paper, or of a backup file, with a preview. */
export async function versions(file?: File) {
  let b: Backup;
  try {
    b = readBackup(file ? await allLines(file) : await recorder.log());
  } catch (e) {
    return toast(`This backup could not be read: ${(e as Error).message}`, 9000);
  }
  const list = thin(b.points).reverse();
  if (!list.length)
    return void toast(file ? `${file.name} holds no version that can be rebuilt.` : 'No earlier versions yet.', 8000);
  const box = new Assets();
  for (const a of [...(file ? [] : assets.map.values()), ...b.assets]) box.put(a);
  let doc: PMNode | null = null,
    chosen: Point | null = null,
    act: 'here' | 'copy' | '' = '';
  await modal(
    file ? `Versions in ${file.name}` : 'Version history',
    (close, dlg) => {
      const names = h('div', { class: 'vlist', role: 'listbox', 'aria-label': 'Versions' }),
        show = h('div', { class: 'page web vpage' }),
        note = h('div', { class: 'hint' });
      let pv: EditorView | null = null;
      const go = async (p: Point, btn: HTMLElement) => {
        names.querySelector('.on')?.classList.remove('on');
        btn.classList.add('on');
        chosen = p;
        note.textContent = 'Building this version…';
        try {
          const d = await p.doc();
          if (chosen !== p) return;
          doc = d;
          for (const n of heldAssets(d))
            if (!box.get(n)) {
              const a = await findAsset(n).catch(() => undefined);
              if (a) box.put(a);
            }
          pv?.destroy();
          show.textContent = '';
          pv = new EditorView(show, {
            state: EditorState.create({ doc: d, plugins: [numbering, T.trackView] }),
            editable: () => false,
            nodeViews: nodeViews(
              box,
              () => {},
              () => {},
            ),
            attributes: { class: 'doc' },
          });
          note.textContent = `${clock(p.t)}${p.who ? ` · ${p.who}` : ''}`;
        } catch (e) {
          doc = null;
          note.textContent = `This version is damaged: ${(e as Error).message}`;
        }
      };
      let day = '';
      const rows = list.map((p, i) => {
        const d = new Date(p.t).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
        if (d !== day) {
          day = d;
          names.append(h('h3', {}, d));
        }
        const a = p.added.trim();
        const r = h(
          'button',
          { type: 'button', class: 'pick v', onclick: () => void go(p, r) },
          h('b', {}, new Date(p.t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })),
          h(
            'span',
            {},
            i === 0 && !file ? 'Latest. ' : '',
            a
              ? `“${a.length > 60 ? a.slice(0, 60) + '…' : a}”`
              : p.removed
                ? `${p.removed} characters removed`
                : 'Opened',
          ),
        );
        names.append(r);
        return r;
      });
      dlg.addEventListener('close', () => pv?.destroy());
      const use = (w: 'here' | 'copy') => () => {
        if (!doc) return;
        act = w;
        close();
      };
      return {
        body: [
          h(
            'div',
            { class: 'vwrap' },
            h(
              'div',
              { class: 'vleft' },
              b.broken
                ? h(
                    'p',
                    { class: 'err' },
                    `${b.broken} damaged record${b.broken > 1 ? 's' : ''} skipped. Everything below can still be used.`,
                  )
                : null,
              names,
            ),
            h('div', { class: 'vright' }, note, show),
          ),
        ],
        actions: [
          file
            ? null
            : plain('Open a backup file…', () => {
                close();
                void pick('.paperbackup').then((f) => {
                  if (f[0]) void versions(f[0]);
                });
              }),
          plain('Cancel', close),
          file ? null : plain('Open as a copy', use('copy')),
          file ? primary('Open this version', use('copy')) : primary('Restore this version', use('here')),
        ].filter((x) => !!x) as HTMLElement[],
        onOpen: () => rows[0].click(),
      };
    },
    'vdlg',
  );
  const d = doc as PMNode | null,
    v = chosen as Point | null;
  if (!act || !d || !v) return view.focus();
  if (act === 'here') {
    for (const n of usedAssets(d)) {
      const a = box.get(n);
      if (a && !assets.get(n)) assets.put(a);
    }
    const place = placeNow();
    let tr = view.state.tr.replaceWith(0, view.state.doc.content.size, d.content);
    for (const [k, x] of Object.entries(d.attrs)) if (k !== 'voice') tr = tr.setDocAttribute(k, x);
    // Without this the cursor is behind the last word, and a book shows the page with the authors.
    if (isBook(tr.doc))
      tr = tr.setSelection(TextSelection.near(tr.doc.resolve((place && placeIn(tr.doc, place)) ?? 1)));
    /* Recordings made since then stay. */ view.dispatch(tr.setMeta('untracked', true));
    view.setProps({
      nodeViews: nodeViews(
        assets,
        (p) => void editMath(p),
        (p) => void editRaw(p),
      ),
    });
    canvas.scrollTop = 0;
    if (isBook(d)) {
      holdAt(view, () => topOf(view, view.state.selection.head), canvas.clientHeight * 0.35);
      renew();
    }
    toast(`Back to ${clock(v.t)}. Undo returns to where you were.`, 7000);
  } else if (await leave()) {
    const used = heldAssets(d);
    const keep = [...box.map.values()].filter((a) => used.has(a.name));
    wipe();
    for (const a of keep) assets.put(a);
    await setPaper(d, crypto.randomUUID(), `${b.name} (${clock(v.t).replace(/[/:]/g, '.')})`);
    const gone = [...used].filter((n) => !assets.get(n));
    if (gone.length)
      await listDialog('Opened, with missing pictures', 'The backup does not hold these pictures:', gone);
  }
  view.focus();
}
