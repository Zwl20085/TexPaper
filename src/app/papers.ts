/** Opening, making and leaving papers, and the File screen. */
import { closeHistory, undo } from 'prosemirror-history';
import { type Node as PMNode } from 'prosemirror-model';
import { TextSelection } from 'prosemirror-state';
import { nodeViews } from '../editor/nodeviews';
import { notesOf } from '../editor/voice';
import { known, tidyInitials } from '../files/academic';
import { Assets } from '../files/assets';
import { desk, isPaperFile, PAPER, reopened, sumOf, type Swapped, take } from '../files/desktop';
import {
  deletePaper,
  getSetting,
  listPapers,
  loadPaper,
  openFile,
  type Paper,
  takeRescue,
  toZip,
} from '../files/storage';
import { isHistory } from '../files/tidy';
import { askOpen, droppedHandle, keepFile } from '../files/webfile';
import { katexMacros } from '../latex/parse';
import { blankBook, isBook } from '../model/book';
import { type Journal, journalOf, journalPaper, JOURNALS } from '../model/journals';
import { layoutOf } from '../model/layout';
import { setMacros } from '../model/math';
import { merge, type Merge } from '../model/merge';
import { sampleDoc } from '../model/sample';
import { blankDoc, docFromJSON } from '../model/schema';
import * as T from '../model/track';
import { aboutText, agentDialog, confirmDialog, listDialog } from '../ui/dialogs';
import { h, modal, plain, primary, toast } from '../ui/dom';
import { closeFileScreen, fileScreen } from '../ui/filescreen';
import { nameBox } from './bars';
import { buildT, pageCount, skipped } from './building';
import { keepPlace, toPlace } from './chapters';
import { newState } from './editor';
import { editMath, editRaw } from './equations';
import { canvas, saved, words } from './frame';
import { checkList, info } from './pagesetup';
import { pick } from './places';
import { academicSave, INITIALS, keptInfo, save, saveAs } from './saving';
import { app, assets, desktop, run, view } from './state';
import { afterDoc, dirty, edits, flush, saveT } from './storing';
import { backupDialog, oldVersions, recorder, tidyOld, versions } from './versions';
import { applyView, pages, view$ } from './views';
import { voice } from './voice';

export async function setPaper(doc: PMNode, id: string, name: string, stored = '') {
  if (app.paperId !== id) voice.stop();
  if (app.paperId !== id) {
    app.bookPages = [];
    app.labels.clear();
  }
  keepPlace();
  if (app.paperId && app.paperId !== id) await recorder.settle();
  app.paperId = id;
  pages?.reset();
  app.made = null;
  app.rev = stored;
  skipped.clear();
  app.paperName = name;
  nameBox.value = name;
  app.file = null;
  setMacros(katexMacros(doc.attrs.preamble));
  view.updateState(newState(doc));
  recorder.open(id, name, view.state.doc);
  canvas.scrollTop = 0;
  toPlace(id);
  afterDoc();
  openNow(id);
  void reopened(id);
  dirty();
  if (stored) {
    app.savedAt = edits;
    clearTimeout(saveT);
    keptInfo();
  }
  void voice.recover();
}

/** Before another paper takes the place of this one. */
export const leave = async (): Promise<boolean> => {
  await voice.finish();
  await flush();
  // The store is full or broken: the words are only in this window, and another paper would take their place.
  if (!desk && edits !== app.savedAt) {
    let act: 'save' | 'go' | '' = '';
    await modal('This paper is not stored', (close) => ({
      body: [
        h(
          'p',
          {},
          `The browser could not keep the newest changes to “${app.paperName}”. The disk may be full. If you go on, they are lost. Save the paper to a file first.`,
        ),
      ],
      actions: [
        plain('Cancel', close),
        plain('Go on without them', () => {
          act = 'go';
          close();
        }),
        primary('Save as…', () => {
          act = 'save';
          close();
        }),
      ],
    }));
    const a = act as string;
    if (a === 'go') return true;
    if (a !== 'save') return false;
    await save(true);
    return false;
  }
  return !desk || desk.leave();
};

/** For the paper `id`: the same one again needs no question. */
export const makeRoom = async (id: string) => {
  if (id !== app.paperId) return leave();
  await voice.finish();
  await flush();
  return edits === app.savedAt || leave();
};

/** Another paper comes in: a build that is still running belongs to the old one, whose pictures are gone. */
export const openNow = (id: string) => {
  localStorage.setItem('paper', id);
  localStorage.setItem('paperAt', String(Date.now()));
};
export let paperNo = 0;

export function wipe() {
  assets.clear();
  paperNo++;
  clearTimeout(buildT);
}

/** `from` is where the file lies, so that Save can go back to it on the website. */
export async function openPaper(file?: File, asked = false, from?: FileSystemFileHandle): Promise<void> {
  if (desk && !file) {
    const g = await desk.open();
    if (g && !g.error && !(await makeRoom(g.id))) return;
    await take(g);
    return;
  }
  let f = file;
  if (!f) {
    const at = await askOpen(app.file?.handle);
    if (!at) return;
    if (at !== 'none') {
      from = at;
      try {
        f = await at.getFile();
      } catch (e) {
        return void toast(`Could not open ${at.name}: ${(e as Error).message}`, 9000);
      }
    } else f = (await pick(`.${PAPER},.zip,.tex,.paperbackup,.texhistory`))[0];
  }
  if (!f) return;
  if (isHistory(f.name)) {
    await voice.finish();
    await flush();
    await oldVersions(f);
    return;
  }
  if (/\.paperbackup$/i.test(f.name)) {
    await voice.finish();
    await flush();
    await versions(f);
    return;
  }
  if (!asked && !(await leave())) return;
  const tmp = new Assets();
  try {
    const r = await openFile(f, tmp);
    wipe();
    for (const a of tmp.map.values()) assets.put(a);
    await setPaper(r.doc, crypto.randomUUID(), f.name.replace(/\.(texpaper|zip|tex)$/i, ''));
    if (from && !desk && isOwn(f.name)) {
      app.file = { handle: from, time: f.lastModified, sum: await sumOf(f) };
      await keepFile(app.paperId, app.file);
    }
    if (isBook(r.doc) && !view$.nav) {
      view$.nav = true;
      applyView();
    }
    if (notesOf(r.doc).length) voice.open();
    if (r.missing.length)
      await listDialog(
        'Opened, with missing pictures',
        'These files were not found next to the LaTeX source. Open the .zip of the whole project, or add them again:',
        r.missing,
      );
    if (r.left?.length)
      await listDialog(
        'Opened, with empty cells in a figure',
        'These parts of a figure hold no picture. Their captions are kept below empty cells, where you can put a picture:',
        r.left,
      );
  } catch (e) {
    toast(`Could not open ${f.name}: ${(e as Error).message}`, 9000);
  }
}

/** Save goes back only to a file of this program. A project of somebody's LaTeX editor is not replaced. */
const isOwn = (n: string) => new RegExp(`\\.${PAPER}$`, 'i').test(n);

/** Opens a paper that was dropped on the window. False when there is none among the files. */
export function openDropped(e: DragEvent): boolean {
  const f = [...(e.dataTransfer?.files ?? [])].find(
    (x) => isPaperFile(x.name) || /\.(paperbackup|texhistory)$/i.test(x.name),
  );
  if (!f) return false;
  const from = desk ? undefined : droppedHandle(e, f);
  closeFileScreen();
  void (async () => {
    const g = desk && (await desk.dropped(f));
    if (g) {
      if (g.error || (await makeRoom(g.id))) await take(g);
    } else await openPaper(f, false, await from);
  })();
  return true;
}

/** The file of the open paper was written by an AI agent or somebody else: its text comes in as one step, which Undo takes back. */
let composed = 0;
document.addEventListener(
  'compositionend',
  () => {
    composed = Date.now();
  },
  true,
); // The editor reads the composed letters from the page a moment later.

export async function swap(f: File, still: () => boolean, base?: File): Promise<Swapped> {
  const tmp = new Assets(),
    before = view.state.doc;
  let r, old;
  try {
    r = await openFile(f, tmp);
    old = base && (await openFile(base, new Assets()));
  } catch {
    return 'bad';
  }
  if (!still() || view.state.doc !== before || view.composing || Date.now() - composed < 300) return 'busy';
  const m: Merge | null = merge(old?.doc ?? before, before, r.doc);
  if (!m) return 'both';
  for (const a of tmp.map.values())
    if (!assets.get(a.name) || assets.get(a.name)!.data.length !== a.data.length) assets.put(a);
  const top = canvas.scrollTop,
    had = T.changes(before).length;
  // Only the blocks that differ are touched, so the cursor and the rest of the page stay.
  const at = (d: PMNode, i: number) => {
    let p = 0;
    for (let k = 0; k < i; k++) p += d.child(k).nodeSize;
    return p;
  };
  let tr = view.state.tr;
  for (const h of m.put.reverse())
    tr = tr.replaceWith(at(before, h.from), at(before, h.to), m.file.slice(at(m.file, h.c), at(m.file, h.d)).content);
  for (const [k, v] of Object.entries(m.attrs)) tr = tr.setDocAttribute(k, v);
  if (tr.docChanged) {
    view.dispatch(closeHistory(tr.setMeta('untracked', true)));
    view.setProps({
      nodeViews: nodeViews(
        assets,
        (p) => void editMath(p),
        (p) => void editRaw(p),
      ),
    });
    canvas.scrollTop = top;
    const n = T.changes(view.state.doc).length - had;
    toast(
      `${f.name} was changed by another program. You see the new version${n > 0 ? `, with ${n} new tracked change${n > 1 ? 's' : ''}` : ''}${m.kept ? '. Your own unsaved changes are still here' : ''}.`,
      9000,
      ['Undo', () => run(undo)],
    );
  }
  return m.kept ? 'kept' : 'done';
}

export async function newPaper(j?: Journal) {
  if (!(await leave())) return;
  wipe();
  await setPaper(j ? journalPaper(j) : blankDoc(), crypto.randomUUID(), j ? `${j.short} paper` : 'Untitled paper');
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 1)));
  view.focus();
}

async function newBook() {
  if (!(await leave())) return;
  wipe();
  await setPaper(blankBook(), crypto.randomUUID(), 'Untitled book');
  if (!view$.nav) {
    view$.nav = true;
    applyView();
  }
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 1)));
  view.focus();
}

/** The hash of a paper in the store, as its file would have it. */
export async function storedSum(id: string): Promise<string> {
  const p = await loadPaper(id);
  if (!p) return '';
  const a = new Assets();
  for (const x of p.assets) a.put(x);
  return sumOf(await toZip(docFromJSON(p.doc), a));
}

/** Papers without a name of their own are told apart by their title. */
function called(p: Paper): string {
  const all = (n: { text?: string; content?: unknown[] }): string =>
      n.text ?? (n.content ?? []).map((x) => all(x as typeof n)).join(''),
    t = /^Untitled /.test(p.name) ? all((p.doc as { content?: object[] }).content?.[0] ?? {}).trim() : '';
  return t ? `${p.name}: ${t.length > 60 ? `${t.slice(0, 57)}…` : t}` : p.name;
}

/** What the File screen can do. */
export function fileMenu() {
  const each = (k: string) => {
      let n = 0;
      view.state.doc.descendants((x) => {
        if (x.type.name === k) n++;
        return x.isBlock;
      });
      return n;
    },
    one = (n: number, a: string, b = `${a}s`): [string, string] => [n === 1 ? a : b, String(n)],
    d = view.state.doc,
    j = journalOf(d);
  fileScreen(
    {
      desk: !!desk,
      name: () => app.paperName,
      where: () => saved.textContent ?? '',
      journals: JOURNALS,
      called,
      facts: () => [
        ...(j ? [['Journal', j.short] as [string, string]] : isBook(d) ? [['Kind', 'Book'] as [string, string]] : []),
        ...(pageCount && !isBook(d) ? [one(pageCount, 'Page')] : []),
        ['Words', words.textContent!.replace(/ words$/, '')],
        one(each('figure'), 'Figure'),
        one(each('table_block'), 'Table'),
        one(each('equation'), 'Equation'),
        one(each('bibitem'), 'Reference'),
      ],
      papers: async () => (await listPapers()).filter((p) => p.id !== app.paperId),
      note: async (p, quick) => {
        const f = await desk?.filed(p.id);
        return !desk
          ? ''
          : !f
            ? 'in no file'
            : !quick && f.sum !== (await storedSum(p.id))
              ? `not all in ${f.name}`
              : f.name;
      },
      blank: (x) => void newPaper(x),
      book: () => void newBook(),
      browse: () => void openPaper(),
      open: (p) => void leave().then((y) => y && restore(p.id)),
      sample: () =>
        void (async () => {
          if (!(await leave())) return;
          wipe();
          await setPaper(await sampleDoc(assets), crypto.randomUUID(), 'Sample paper');
        })(),
      remove: async (p) => {
        const f = (await desk?.filed(p.id)) ?? null;
        if (
          !(await confirmDialog(
            'Delete paper',
            `Delete “${called(p)}” from this ${desk ? 'app' : 'browser'}? ${!desk ? 'Files you saved elsewhere stay.' : f ? `The file ${f.name} stays. Changes that are not in it are gone.` : 'It is in no file that the app knows, so it is gone for good.'}`,
            'Delete',
          ))
        )
          return false;
        await deletePaper(p.id);
        await keepFile(p.id, undefined);
        return true;
      },
      save: () => void save(),
      academic: async () => ({
        last: known(app.paperName, layoutOf(view.state.doc).named),
        initials: tidyInitials((await getSetting<string>(INITIALS).catch(() => '')) ?? ''),
        folder:
          (await desk?.current(app.paperId).then(
            (f) => f?.folder ?? '',
            () => '',
          )) ?? '',
      }),
      tidy: () => void tidyOld(),
      academicSave: (t, v, who, elsewhere) => void academicSave(t, v, who, elsewhere),
      saveAs: (f, name) => void saveAs(f, name),
      details: () => void info(),
      versions: () => void versions(),
      backup: () => void backupDialog(),
      check: j && !isBook(d) ? () => void checkList() : null,
      agent: desk ? () => void desk!.agent().then(agentDialog) : null,
      about: () => h('div', {}, ...aboutText(__BUILD__, !desktop, desk?.version)),
    },
    document.getElementById('app')!,
    () => view.focus(),
  );
}

export async function restore(id: string): Promise<boolean> {
  const last = takeRescue(id),
    /* A paper that could never be stored has only this. */ p =
      (await loadPaper(id)) ??
      (last && { id, name: last.name ?? 'Untitled paper', time: 0, rev: last.rev, doc: last.doc, assets: [] });
  if (!p) return false;
  const newer = last && last.rev === (p.rev ?? '');
  const doc = docFromJSON(newer ? last.doc : p.doc);
  const top = id === app.paperId ? canvas.scrollTop : 0;
  wipe();
  for (const a of p.assets) assets.put(a);
  await setPaper(doc, id, p.name, p.rev ?? '-');
  canvas.scrollTop = top;
  if (newer) dirty();
  return true;
}
