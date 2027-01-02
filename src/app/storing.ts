/** Keeps the paper in the store of the browser while the author types. */
import { placeOf } from '../editor/bookview';
import type { Node as PMNode } from 'prosemirror-model';
import { nodeViews } from '../editor/nodeviews';
import { spareAt } from '../editor/bookview';
import { goTo } from '../editor/plugins';
import * as S from '../editor/spell';
import { freshen } from '../editor/voice';
import { desk } from '../files/desktop';
import {
  clearRescue,
  findAsset,
  heldAssets,
  loadPaper,
  putRescue,
  refused,
  savePaper,
  usedAssets,
} from '../files/storage';
import { keptText, leftOut } from '../model/final';
import { sections } from '../model/book';
import { isBook } from '../model/layout';
import { renderMath } from '../model/math';
import { docFromJSON } from '../model/schema';
import { h, toast } from '../ui/dom';
import { narrow } from '../ui/phone';
import { helping } from './assist';
import { nameBox } from './bars';
import { chapterMenu } from './chapters';
import { schedule } from './building';
import { editMath, editRaw } from './equations';
import { canvas, outline, saved, words } from './frame';
import { checkInfo } from './pagesetup';
import { openNow, setPaper, wipe } from './papers';
import { lazyUi } from './ribbon';
import { keptInfo } from './saving';
import { app, assets, num, view } from './state';
import { recorder } from './versions';
import { applyView, followText, second, view$ } from './views';
import { voiceUi } from './voice';

export let saveT: ReturnType<typeof setTimeout> | undefined;
let docT: ReturnType<typeof setTimeout> | undefined;
export let edits = 0;
const peers = 'BroadcastChannel' in window ? new BroadcastChannel('ieee-paper-editor') : null;

/** Typing without a pause is stored this often, in milliseconds, so that a crash takes no more than that: every 2 s, and in a long book, where storing takes time, up to every 8 s. */
let keep = 2000;
let firstT = 0;

export function dirty() {
  edits++;
  saved.textContent = 'Saving…';
  saved.title = '';
  firstT ||= Date.now();
  clearTimeout(saveT);
  saveT = setTimeout(() => void flush(), Math.max(0, Math.min(500, firstT + keep - Date.now())));
  clearTimeout(docT);
  docT = setTimeout(afterDoc, 350);
  schedule();
}

let toldPic = '';
let writing: Promise<void> = Promise.resolve();
export const flush = () => {
  recorder.capture();
  return (writing = writing.then(store, store));
};

async function store() {
  clearTimeout(saveT);
  firstT = 0;
  if (!app.paperId || edits === app.savedAt) return;
  const mine = edits,
    doc = freshen(view.state),
    used = heldAssets(doc);
  try {
    // Another window saved this paper meanwhile: keep both versions instead of overwriting one.
    const t0 = performance.now(),
      json = doc.toJSON();
    keep = Math.min(8000, Math.max(2000, (performance.now() - t0) * 150));
    const next = crypto.randomUUID(),
      put = (was: string) =>
        savePaper(
          { id: app.paperId, name: app.paperName, time: Date.now(), rev: next, doc: json },
          [...assets.map.values()].filter((a) => used.has(a.name)),
          was,
        );
    if (!(await put(app.rev))) {
      app.paperId = crypto.randomUUID();
      app.rev = '';
      app.paperName += ' (this window)';
      nameBox.value = app.paperName;
      openNow(app.paperId);
      toast(
        'This paper was also changed in another window. Your version here is now saved as a separate paper; both are in the File menu.',
        12000,
      );
      await put('');
    }
    app.rev = next;
    app.savedAt = mine;
    peers?.postMessage({ id: app.paperId, rev: app.rev });
    clearRescue(app.paperId);
    if (edits === mine) keptInfo();
    // The words are safe; the author has to know which picture is not.
    if (refused.length) {
      const l = refused.join(', ');
      if (edits === mine) saved.textContent = 'A picture is not saved. Use Save.';
      if (l !== toldPic) {
        toldPic = l;
        toast(`The text is saved, but there was no room here for ${l}. Use File, Save to keep it in a file.`, 15000);
      }
    } else toldPic = '';
  } catch {
    saved.textContent = desk ? 'Not saved in the app. Use Save.' : 'Not saved in the browser. Use Save.';
  }
}

window.addEventListener('storage', (e) => {
  if (e.key === 'dictionary') {
    S.relearn();
    void S.refresh(view);
  }
});
peers?.addEventListener('message', (e) => {
  if (e.data.id === app.paperId && e.data.rev !== app.rev && edits === app.savedAt) void follow(app.paperId);
});

/** Takes over what another window saved, unless something was typed here while it loaded: then the next save keeps both versions. */
async function follow(id: string) {
  const at = edits,
    p = await loadPaper(id);
  if (!p || app.paperId !== id || edits !== at || app.savedAt !== at) return;
  const top = canvas.scrollTop;
  // Nothing waits between this check and the new page: the settling of the backup comes after it.
  wipe();
  for (const a of p.assets) assets.put(a);
  await setPaper(docFromJSON(p.doc), id, p.name, p.rev ?? '-');
  canvas.scrollTop = top;
}

/** Pictures of a figure copied from another paper come along from the browser's store. */
async function adopt() {
  const gone = [...usedAssets(view.state.doc)].filter((n) => !assets.get(n));
  let got = false;
  for (const n of gone) {
    const a = await findAsset(n).catch(() => undefined);
    if (a) {
      assets.put(a);
      got = true;
    }
  }
  if (got) {
    view.setProps({
      nodeViews: nodeViews(
        assets,
        (p) => void editMath(p),
        (p) => void editRaw(p),
      ),
    });
    dirty();
  }
}

export function afterDoc() {
  const t = view.state.doc.textBetween(0, view.state.doc.content.size, ' ', ' ');
  words.textContent = `${(t.match(/[\p{L}\p{N}][\p{L}\p{N}'’.-]*/gu) ?? []).length} words`;
  if (view$.nav) drawOutline();
  void adopt();
  checkInfo();
  voiceUi();
  helping?.();
  second.state();
  lazyUi();
}

export function drawOutline() {
  const n = num(),
    out = leftOut(view.state.doc);
  const go = (pos: number) => {
    goTo(view, pos);
    if (isBook(view.state.doc)) {
      app.behind = true;
      followText();
    }
    if (narrow.matches) {
      view$.nav = false;
      applyView();
    }
  };
  /** A heading as it reads, with its maths. */
  const plain = (x: PMNode): (string | Node)[] =>
    x.children.flatMap((c) => {
      if (out(c)) return [];
      if (c.type.name !== 'inline_math')
        return keptText(c, out).replace(/\$([^$]*)\$/g, (_, t: string) => t.replace(/\\[a-zA-Z]+(?=\{)|[{}\\]/g, ''));
      const m = h('span');
      m.innerHTML = renderMath(c.attrs.latex, false);
      return m;
    });
  /** The pane is drawn a moment after the text changes, and by then a heading may stand elsewhere. */
  const still = (x: PMNode, pos: number) => {
    let at = pos;
    if (view.state.doc.nodeAt(pos)?.attrs.id !== x.attrs.id)
      view.state.doc.forEach((n, p) => {
        if (n.type === x.type && n.attrs.id === x.attrs.id) at = p;
      });
    return at;
  };
  const named = (x: PMNode, empty: string) => {
    const p = plain(x);
    return p.some((t) => typeof t !== 'string' || t.trim()) ? p : [empty];
  };
  // A book is shown one piece at a time, so the pieces without a heading need an entry as well: the title page and the end.
  const book = isBook(view.state.doc) ? sections(view.state.doc) : [],
    last = book.find((s) => s.kind === 'end'),
    entry = (cls: string, tip: string, text: (string | Node)[], pos: number) =>
      spot(pos, h('button', { type: 'button', class: cls, title: tip, onclick: () => go(pos) }, ...text));
  spots = [];
  outline.replaceChildren(
    h('b', {}, 'Navigation'),
    ...(book.length ? [entry('ol1 olt', 'Title page', named(view.state.doc.child(0), '(book title)'), 0)] : []),
    ...[...n.headings].map(([pos, label]) => {
      const x = view.state.doc.nodeAt(pos)!;
      return spot(
        pos,
        h(
          'button',
          {
            type: 'button',
            class: `ol${x.attrs.level}`,
            onclick: () => go(still(x, pos)),
            oncontextmenu: (e: MouseEvent) => {
              if (isBook(view.state.doc) && chapterMenu(e.clientX, e.clientY, still(x, pos))) e.preventDefault();
            },
          },
          `${label}${/^(Appendix|Part) /.test(label) ? ': ' : ''}`,
          ...named(x, '(empty heading)'),
        ),
      );
    }),
    ...(last ? [entry('ol1', 'All references and the authors', [last.title], last.from)] : []),
  );
  nowAtSpot = null;
  markOutline();
}
/** The entries of Navigation and the places they go to. */
let spots: { pos: number; el: HTMLElement }[] = [];
let nowAtSpot: HTMLElement | null = null;
const spot = (pos: number, el: HTMLElement) => {
  spots.push({ pos, el });
  return el;
};
/** Shows in Navigation where the cursor is. */
export function markOutline() {
  if (!view$.nav) return;
  // A line that is there only for the cursor is not counted in the places of the entries.
  const p = Math.min(placeOf(view.state.selection), (spareAt(view.state) ?? Infinity) - 1),
    el = spots.filter((s) => s.pos <= p).at(-1)?.el ?? null;
  if (el === nowAtSpot) return;
  nowAtSpot?.removeAttribute('aria-current');
  nowAtSpot = el;
  el?.setAttribute('aria-current', 'true');
  if (el && !outline.matches(':hover')) el.scrollIntoView({ block: 'nearest' });
}

export const rescue = () => {
  if (app.paperId && edits !== app.savedAt) putRescue(app.paperId, app.rev, view.state.doc.toJSON(), app.paperName);
};
