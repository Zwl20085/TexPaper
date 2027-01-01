/** Saving into files, and exporting to Word and PDF. */
import { freshen } from '../editor/voice';
import { makeName } from '../files/academic';
import { agreed, catchUp, desk, exportTo, PAPER, sumOf } from '../files/desktop';
import { bookLog } from '../pages/booklog';
import { setSetting, toZip } from '../files/storage';
import {
  askPlace,
  canPlace,
  changedSince,
  dropEmpty,
  fileFor,
  keepFile,
  mayWrite,
  whyNot,
  writeTo,
} from '../files/webfile';
import { toLatex } from '../latex/export';
import { isBook } from '../model/book';
import { layoutOf } from '../model/layout';
import * as T from '../model/track';
import { Engine, texError } from '../pages/engine';
import { rawPictures } from '../pages/rawpics';
import { confirmDialog, listDialog } from '../ui/dialogs';
import { h, modal, plain, primary, toast } from '../ui/dom';
import { type Format } from '../ui/filescreen';
import { nameBox } from './bars';
import { build, compileAll, skipped } from './building';
import { saved } from './frame';
import { paperNo } from './papers';
import { app, assets, view } from './state';
import { dirty, edits, flush, rescue } from './storing';
import { backupUi, recorder } from './versions';
import { voice } from './voice';

const SAVED = 'Saved in this browser';

export function download(b: Blob, name: string) {
  if (desk) return void exportTo(b, name);
  const a = h('a', { href: URL.createObjectURL(b), download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

export const fileName = (ext: string, name = app.paperName) =>
  `${name.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'paper'}.${ext}`;

/** In the installed app: straight back into the file the paper came from. */
export function saveDesk(as: boolean | 'beside', name?: string): Promise<boolean> {
  const r = saves.then(() => writeDesk(as, false, name));
  saves = r.catch(() => {});
  return r;
}

/** One save after the other: a save during "Save as" belongs in the new file. */
let saves: Promise<unknown> = Promise.resolve();

async function writeDesk(as: boolean | 'beside', joined = false, name?: string): Promise<boolean> {
  await voice.finish();
  // What an agent has just written comes in first, so that saving does not have to choose.
  if (!as) joined = (await catchUp()) || joined;
  const id = app.paperId,
    blob = await zipped();
  try {
    const f = await desk!.save(
      id,
      new Uint8Array(await blob.arrayBuffer()),
      await sumOf(blob),
      fileName(PAPER, name),
      as,
    );
    if (!f) return false;
    if (f.changed) return writeDesk(as, joined, name);
    if (!f.error) {
      agreed(id, blob);
      fileInfo(0);
    }
    if (f.error) {
      toast(f.error, 60000, ['Save as…', () => void saveDesk(true)]);
      return false;
    }
    const n = f.name.replace(/\.\w+$/, '');
    if (id === app.paperId) {
      if (f.fresh) {
        fileOf = null;
        rename(n);
      }
      void recorder.settle();
    }
    toast(
      `Saved to ${f.name}${f.again ? '. The file was gone from its folder, so it is written again' : ''}${joined ? ', together with the changes of another program' : ''}`,
    );
    return true;
  } catch (e) {
    toast(`Not saved: ${(e as Error).message}`, 9000);
    return false;
  }
}

/** The paper is called like its file. */
const rename = (n: string) => {
  if (n !== app.paperName) {
    app.paperName = n;
    nameBox.value = n;
    recorder.rename(n);
    dirty();
  }
};

/** True when the paper was handed over to a file. `as` asks for another place first. */
export function save(as = false, name?: string): Promise<boolean> {
  if (desk) return saveDesk(as, name);
  // A box of ours or of the browser is open for this already.
  if (asking) return Promise.resolve(false);
  const r = saves.then(() => saveWeb(as, name));
  saves = r.catch(() => {});
  return r;
}
let asking = false;
const during = async <T>(p: Promise<T>): Promise<T> => {
  asking = true;
  try {
    return await p;
  } finally {
    asking = false;
  }
};
const PAPER_TYPE = 'application/zip';

/** On the website: back into the file the paper came from, and for a paper without one the person chooses. */
async function saveWeb(as: boolean, name?: string): Promise<boolean> {
  const id = app.paperId;
  const own = app.file ?? (await fileFor(id)) ?? null;
  if (id !== app.paperId) return false;
  app.file = own;
  let fresh: FileSystemFileHandle | null = null;
  if (as || !app.file) {
    // Before the paper is packed, which can take longer than the browser waits after a click.
    const to = await during(askPlace(fileName(PAPER, name), 'Paper', PAPER_TYPE, app.file?.handle));
    if (!to) return false;
    if (to === 'none') {
      await downloadPaper(name);
      return true;
    }
    fresh = to;
  }
  await voice.finish();
  return putPaper(id, fresh, name);
}

async function downloadPaper(name?: string) {
  await voice.finish();
  const blob = await zipped(),
    n = fileName(PAPER, name);
  download(blob, n);
  handed(blob, n, 'Paper');
}

/** Writes the paper into the file that was just chosen, or into its own. That stays its file when it cannot be written just now: the next save tries it again. */
async function putPaper(id: string, fresh: FileSystemFileHandle | null, name?: string): Promise<boolean> {
  if (id !== app.paperId) {
    if (fresh) await dropEmpty(fresh);
    return false;
  }
  const own = app.file,
    to = fresh ?? own!.handle;
  try {
    if (!(await during(mayWrite(to)))) throw new DOMException('', 'NotAllowedError');
    if (!fresh && own && (await changedSince(own))) {
      const act = await during(askClash(to.name));
      if (act === 'as') return saveWeb(true, name);
      if (act !== 'replace') return false;
    }
    if (id !== app.paperId) return false;
    const kept = await writeTo(to, await zipped());
    await keepFile(id, kept);
    if (id !== app.paperId) return true;
    app.file = kept;
    if (fresh) rename(to.name.replace(/\.(texpaper|zip)$/i, ''));
    toast(`Saved to ${to.name}`);
    return true;
  } catch (e) {
    toast(
      `Not saved: ${fresh ? to.name : `${to.name} still holds the older version`}. ${whyNot(e)}.`,
      60000,
      ['Try again', () => void queued(() => putPaper(id, fresh, name))],
      ['Save as…', () => void save(true)],
      ['Download a copy', () => void downloadPaper(name)],
    );
    return false;
  }
}
const queued = (f: () => Promise<boolean>) => {
  const r = saves.then(f);
  saves = r.catch(() => {});
  return r;
};

async function askClash(file: string): Promise<'as' | 'replace' | ''> {
  let act: 'as' | 'replace' | '' = '';
  await modal(`${file} was changed outside this window`, (close) => {
    const go = (a: typeof act) => () => {
      act = a;
      close();
    };
    return {
      body: [
        h(
          'p',
          {},
          'Another person, program or window wrote the file since it was last opened or saved here. Saving here replaces those changes.',
        ),
      ],
      actions: [
        plain('Cancel', close),
        plain('Replace the file', go('replace')),
        primary('Save as a new file…', go('as')),
      ],
    };
  });
  return act;
}

export const INITIALS = 'initials';

/** A new file under the next name of the group's pattern. The version goes into the file, and back again when nothing was written. */
export async function academicSave(title: string, v: number, who: string, elsewhere: boolean): Promise<void> {
  const id = app.paperId,
    was = layoutOf(view.state.doc).named,
    now = makeName(new Date(), title, v),
    name = makeName(new Date(), title, v, who),
    put = (named: string) => view.dispatch(T.setLayout(view.state, { named }));
  await setSetting(INITIALS, who).catch(() => {});
  const job = saves.then(async () => {
    if (id !== app.paperId) return;
    put(now);
    let ok = false;
    try {
      ok = desk ? await writeDesk(elsewhere || 'beside', false, name) : await saveWeb(true, name);
    } finally {
      if (id === app.paperId) {
        if (!ok && layoutOf(view.state.doc).named === now) put(was);
        else if (ok && !desk && !canPlace()) rename(name);
      }
    }
  });
  saves = job.catch(() => {});
  await job;
  view.focus();
}

/** Says where a file went, and offers another place for it. */
function handed(b: Blob, name: string, what: string, note = '') {
  if (desk) return; // It asks where to save, and reports by itself.
  toast(
    `${what} saved: “${name}” is in your downloads folder. If one was there already, the new one has a number after its name.${note}`,
    12000,
    ['Save again', () => download(b, name)],
    ...(canPlace() ? [['Save as…', () => void elsewhere(b, name, what, note)] as [string, () => void]] : []),
  );
}
async function elsewhere(b: Blob, name: string, what: string, note: string) {
  const to = await askPlace(name, what, b.type);
  if (to) await deliver(b, name, what, note, to);
}
/** Where an export goes: a file chosen before, or the downloads folder, or what the installed app asks. */
type Target = FileSystemFileHandle | 'none';
async function deliver(b: Blob, name: string, what: string, note: string, to: Target) {
  if (to === 'none') {
    download(b, name);
    return handed(b, name, what, note);
  }
  try {
    if (!(await mayWrite(to))) throw new DOMException('', 'NotAllowedError');
    await writeTo(to, b);
    toast(`Saved to ${to.name}${note && `.${note}`}`, note ? 12000 : undefined);
  } catch (e) {
    toast(
      `Not saved: ${to.name}. ${whyNot(e)}.`,
      60000,
      ['Try again', () => void deliver(b, name, what, note, to)],
      ['Save as…', () => void elsewhere(b, name, what, note)],
    );
  }
}

let stale = false;
let exporting = false;
addEventListener('vite:preloadError', () => {
  stale = true;
});

/** A part of the program could not be loaded: the site was updated, or there is no connection. */
export const missingPart = (e: unknown) =>
  stale ||
  /dynamically imported module|importing a module script|error loading|Failed to fetch|fake worker/i.test(
    String((e as Error)?.message ?? e),
  );

export async function reloadApp() {
  rescue();
  await flush();
  location.reload();
}

export async function failed(what: string, e: unknown) {
  console.error(e);
  const why = String((e as Error)?.message ?? e).slice(0, 160);
  if (!missingPart(e)) return void toast(`${what} did not work: ${why}`, 12000);
  if (
    await confirmDialog(
      navigator.onLine ? 'TexPaper was updated' : 'No connection',
      navigator.onLine
        ? 'A newer version came online while this window was open, so a part of the old one is missing. Reload to go on. Your paper is saved and opens again as it is.'
        : `${what} needs a part of the program that was not loaded yet. Connect to the internet, then reload. Your paper is saved in this browser.`,
      'Reload',
    )
  )
    await reloadApp();
}

const WORD = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
export async function exportWord(as?: string, to: Target = 'none') {
  if (exporting) return void (to !== 'none' && dropEmpty(to));
  exporting = true;
  let given = false;
  toast('Making the Word file…', 120000);
  // One state of the paper for all of it, also when the author types on.
  const doc = view.state.doc,
    mine = paperNo;
  try {
    const { toDocx } = await import('../docx/export');
    const raws = await rawPictures(doc, toLatex(doc).tex, (app.engine ??= new Engine()), assets);
    const r = await toDocx(doc, (n) => assets.get(n), raws, await bookLog(doc, app.engine, assets));
    if (mine !== paperNo) {
      toast('No Word file was saved, because another paper was opened meanwhile.', 9000);
      return;
    }
    given = true;
    await deliver(
      new Blob([r.blob as BlobPart], { type: WORD }),
      fileName('docx', as),
      'Word file',
      isBook(doc)
        ? ' The contents and the index show the pages of the PDF. In Word, press Ctrl+A and then F9 once to count the pages of the Word file.'
        : '',
      to,
    );
    if (r.warnings.length)
      await listDialog(
        'Word file saved, with notes',
        'These parts could not be turned into Word objects. Check them in Word:',
        r.warnings,
      );
  } catch (e) {
    document.querySelector('.toast')?.remove();
    void desk?.tell('exportFailed', String((e as Error)?.message ?? e));
    await failed('The Word export', e);
  } finally {
    exporting = false;
    if (!given && to !== 'none') await dropEmpty(to);
  }
}

export async function exportPdf(as?: string, to: Target = 'none') {
  toast('Making the PDF…', 120000);
  const mine = paperNo,
    made = await compileAll();
  if (to !== 'none' && (mine !== paperNo || !made?.pdf || texError(made.log))) await dropEmpty(to);
  if (mine !== paperNo) {
    toast('No PDF was saved, because another paper was opened meanwhile.', 9000);
    return;
  }
  if (made?.pdf && !texError(made.log)) {
    const boxes = [...skipped].map(([n, m]) => `${n.textContent.slice(0, 70) || n.type.name.replace('_', ' ')}: ${m}`);
    await deliver(new Blob([made.pdf as BlobPart], { type: 'application/pdf' }), fileName('pdf', as), 'PDF', '', to);
    if (boxes.length)
      await listDialog(
        'PDF saved, with parts left out',
        'LaTeX could not set these parts. The PDF shows a box in their place:',
        boxes,
      );
  } else {
    void desk?.tell('exportFailed', 'The PDF could not be built. TexPaper shows the LaTeX problem.');
    toast('The PDF could not be built. See the LaTeX problem at the bottom.', 9000);
  }
}

/** The paper as it goes into its file. */
export const zipped = () => toZip(freshen(view.state), assets);

const TYPES: Record<Exclude<Format, 'texpaper'>, [string, string]> = {
  docx: ['Word file', WORD],
  pdf: ['PDF', 'application/pdf'],
  zip: ['LaTeX project', 'application/zip'],
  tex: ['LaTeX text', 'text/x-tex'],
};
/** Another place, name or type for the open paper. The place is asked first, and the file is made while nobody waits for a question. */
export async function saveAs(f: Format, name: string): Promise<void> {
  if (f === 'texpaper') return void (await save(true, name));
  const n = fileName(f, name),
    [what, mime] = TYPES[f],
    // Choosing an old file empties it at once, so a PDF that cannot be made now does not cost the last good one.
    broken = f === 'pdf' && !!build && !!texError(build.log),
    to = desk || broken ? 'none' : await askPlace(n, what, mime);
  if (!to) return;
  if (f === 'docx') return exportWord(name, to);
  if (f === 'pdf') return exportPdf(name, to);
  const b =
    f === 'zip'
      ? await toZip(view.state.doc, assets, false)
      : new Blob([toLatex(view.state.doc).tex], { type: 'text/x-tex' });
  await deliver(b, n, what, '', to);
}

/** In the installed app: whether the file has the newest words too. Until that is known, it does not say "Saved". */
let fileT: ReturnType<typeof setTimeout> | undefined;
export let fileOf: { id: string; name: string } | null = null;
const NOFILE = 'Saved in the app, not in a file yet';
const behind = (n: string) => `Saved in the app, not yet in ${n}`;
const say = (t: string) => {
  saved.textContent = saved.title = t;
};

export function keptInfo() {
  if (!desk) return say(SAVED);
  if (fileOf?.id === app.paperId) {
    say(fileOf.name ? behind(fileOf.name) : NOFILE);
    fileInfo(1000);
  } else fileInfo(100);
}

export function fileInfo(wait: number) {
  clearTimeout(fileT);
  if (!desk) return;
  fileT = setTimeout(async () => {
    const id = app.paperId,
      at = edits,
      now = () => id === app.paperId && at === edits && at === app.savedAt;
    if (!now()) return;
    const f = await desk!.current(id).catch(() => null),
      sum = f && !f.gone ? await sumOf(await zipped()) : '';
    if (!now()) return;
    fileOf = { id, name: f?.name ?? '' };
    backupUi();
    /* Its file is known only now, or has just been made. */ if (f && recorder.disk === 'none') void recorder.settle();
    say(
      !f
        ? NOFILE
        : f.gone
          ? `Saved in the app. ${f.name} is gone from its folder`
          : f.sum === sum
            ? `Saved to ${f.name}`
            : behind(f.name),
    );
  }, wait);
}
