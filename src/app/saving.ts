/** Saving into files, and exporting to Word and PDF. */
import { freshen } from '../editor/voice';
import { makeName } from '../files/academic';
import { agreed, catchUp, desk, exportTo, PAPER, sumOf } from '../files/desktop';
import { setSetting, toZip } from '../files/storage';
import { toLatex } from '../latex/export';
import { isBook } from '../model/book';
import { layoutOf } from '../model/layout';
import * as T from '../model/track';
import { Engine, texError } from '../pages/engine';
import { rawPictures } from '../pages/rawpics';
import { confirmDialog, listDialog } from '../ui/dialogs';
import { h, toast } from '../ui/dom';
import { type Format } from '../ui/filescreen';
import { nameBox } from './bars';
import { compileAll, skipped } from './building';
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

/** True when the paper was handed over to a file. */
export async function save(as = false, name?: string): Promise<boolean> {
  if (desk) return saveDesk(as, name);
  await voice.finish();
  const blob = await zipped();
  type SFP = (o: object) => Promise<FileSystemFileHandle>;
  const picker = (window as unknown as { showSaveFilePicker?: SFP }).showSaveFilePicker;
  const copy = () => {
    const n = fileName(PAPER, name);
    download(blob, n);
    handed(blob, n, 'Paper');
  };
  if (!picker) {
    copy();
    return true;
  }
  let to = as ? null : app.handle;
  if (!to)
    try {
      to = await picker({
        suggestedName: fileName(PAPER, name),
        ...(app.handle ? { startIn: app.handle } : {}),
        types: [{ description: 'Paper', accept: { 'application/zip': [`.${PAPER}`] } }],
      });
    } catch (e) {
      if ((e as Error).name === 'AbortError') return false;
      copy();
      return true;
    }
  // The file stays the paper's file when it cannot be written just now: the next save tries it again.
  const id = app.paperId,
    write = async (to: FileSystemFileHandle): Promise<boolean> => {
      if (id !== app.paperId) return false;
      const blob = await zipped();
      try {
        const w = await to.createWritable();
        await w.write(blob);
        await w.close();
        app.handle = to;
        toast(`Saved to ${to.name}`);
        return true;
      } catch (e) {
        const n = (e as Error).name,
          why =
            n === 'NoModificationAllowedError' || n === 'InvalidStateError'
              ? 'Another program is using it'
              : n === 'NotAllowedError'
                ? 'The browser was not allowed to write to it'
                : n === 'NotFoundError'
                  ? 'It is no longer in its folder'
                  : n === 'QuotaExceededError'
                    ? 'The disk is full'
                    : 'It could not be written';
        toast(
          `Not saved: ${to.name} still holds the older version. ${why}.`,
          60000,
          ['Try again', () => void write(to)],
          ['Save as…', () => void save(true)],
          ['Download a copy', copy],
        );
        return false;
      }
    };
  return write(to);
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
      ok = desk ? await writeDesk(elsewhere || 'beside', false, name) : await save(true, name);
    } finally {
      if (id === app.paperId) {
        if (!ok && layoutOf(view.state.doc).named === now) put(was);
        else if (ok && !desk) rename(name);
      }
    }
  });
  saves = job.catch(() => {});
  await job;
  view.focus();
}

type Saver = (o: object) => Promise<FileSystemFileHandle>;

/** Says where a file went, and offers another place for it. */
function handed(b: Blob, name: string, what: string, note = '') {
  if (desk) return; // It asks where to save, and reports by itself.
  const pickFile = (window as unknown as { showSaveFilePicker?: Saver }).showSaveFilePicker,
    ext = name.slice(name.lastIndexOf('.'));
  const as = async () => {
    try {
      const f = await pickFile!({ suggestedName: name, types: [{ description: what, accept: { [b.type]: [ext] } }] });
      const w = await f.createWritable();
      await w.write(b);
      await w.close();
      toast(`Saved to ${f.name}`);
    } catch (e) {
      const n = (e as Error).name;
      if (n !== 'AbortError')
        toast(
          n === 'NoModificationAllowedError' || n === 'InvalidStateError'
            ? 'That file is open in another program. Close it there, or choose another name.'
            : `Could not write the file: ${(e as Error).message}`,
          9000,
          ['Save as…', () => void as()],
        );
    }
  };
  toast(
    `${what} saved: “${name}” is in your downloads folder. If one was there already, the new one has a number after its name.${note}`,
    12000,
    ['Save again', () => download(b, name)],
    ...(pickFile ? [['Save as…', () => void as()] as [string, () => void]] : []),
  );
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

export async function exportWord(as?: string) {
  if (exporting) return;
  exporting = true;
  toast('Making the Word file…', 120000);
  // One state of the paper for all of it, also when the author types on.
  const doc = view.state.doc,
    mine = paperNo;
  try {
    const { toDocx } = await import('../docx/export');
    const raws = await rawPictures(doc, toLatex(doc).tex, (app.engine ??= new Engine()), assets);
    const r = await toDocx(doc, (n) => assets.get(n), raws);
    if (mine !== paperNo) {
      toast('No Word file was saved, because another paper was opened meanwhile.', 9000);
      return;
    }
    const b = new Blob([r.blob as BlobPart], {
        type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      }),
      name = fileName('docx', as);
    download(b, name);
    handed(
      b,
      name,
      'Word file',
      isBook(doc)
        ? ' In Word, press Ctrl+A and then F9 once to fill in the page numbers of the contents and the index.'
        : '',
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
  }
}

export async function exportPdf(as?: string) {
  toast('Making the PDF…', 120000);
  const mine = paperNo,
    made = await compileAll();
  if (mine !== paperNo) {
    toast('No PDF was saved, because another paper was opened meanwhile.', 9000);
    return;
  }
  if (made?.pdf && !texError(made.log)) {
    const boxes = [...skipped].map(([n, m]) => `${n.textContent.slice(0, 70) || n.type.name.replace('_', ' ')}: ${m}`);
    const b = new Blob([made.pdf as BlobPart], { type: 'application/pdf' }),
      name = fileName('pdf', as);
    download(b, name);
    handed(b, name, 'PDF');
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

/** Another place, name or type for the open paper. */
export async function saveAs(f: Format, name: string): Promise<void> {
  if (f === 'texpaper') return void (await save(true, name));
  if (f === 'docx') return exportWord(name);
  if (f === 'pdf') return exportPdf(name);
  const n = fileName(f, name),
    b =
      f === 'zip'
        ? await toZip(view.state.doc, assets, false)
        : new Blob([toLatex(view.state.doc).tex], { type: 'text/x-tex' });
  download(b, n);
  handed(b, n, f === 'zip' ? 'LaTeX project' : 'LaTeX text');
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
