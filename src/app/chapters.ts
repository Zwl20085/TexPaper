/** Chapters of a book as whole things: new, moved, deleted; the place the author was at; the way to the next one. */
import * as I from 'lucide';
import { closeHistory } from 'prosemirror-history';
import { type Node as PMNode } from 'prosemirror-model';
import { TextSelection, type Transaction } from 'prosemirror-state';
import { chapterKey, dropSpare, isWhole, nowAt } from '../editor/bookview';
import { goTo } from '../editor/plugins';
import { holdAt, topOf } from '../editor/steady';
import { isBook, sections, type Section } from '../model/book';
import { newId } from '../model/schema';
import { confirmDialog } from '../ui/dialogs';
import { h, toast } from '../ui/dom';
import { contextMenu, type MenuItem } from '../ui/menu';
import { canvas, nextBar } from './frame';
import { app, N, num, view } from './state';

const list = () => chapterKey.getState(view.state)?.list ?? [],
  here = () => chapterKey.getState(view.state)?.at ?? 0,
  real = (s?: Section) => s?.kind === 'chapter' || s?.kind === 'part';
const titled = (s: Section) => {
  const label = num().headings.get(s.from)?.trim();
  return [label, s.title.trim() || (s.kind === 'chapter' || s.kind === 'part' ? '(empty heading)' : '')]
    .filter(Boolean)
    .join(' ');
};
/** One step for Ctrl+Z, and the pages of the chapters are counted again. */
const send = (tr: Transaction) => {
  app.bookPages = [];
  view.dispatch(closeHistory(tr.setMeta('chapters', true)));
  view.focus();
};

/** Behind the chapter `i`, in front of the references when that is the last. */
export function newChapter(i = here()) {
  dropSpare(view);
  const s = list()[i];
  if (!s) return;
  const at = s.kind === 'end' ? s.from : s.to,
    // Behind an appendix only another one can follow.
    style = list().some((x) => x.style === 'appendix' && x.from < at) ? 'appendix' : 'num',
    tr = view.state.tr.insert(at, [N.heading.create({ level: 1, id: newId('sec'), style }), N.paragraph.create()]);
  send(tr.setSelection(TextSelection.create(tr.doc, at + 1)));
  requestAnimationFrame(() => holdAt(view, () => topOf(view, at + 1), canvas.clientHeight * 0.3));
}

export const canMove = (d: number, i = here()) => real(list()[i]) && real(list()[i + d]);
export function moveChapter(d: number, i = here()) {
  if (!canMove(d, i)) return;
  dropSpare(view);
  const s = list()[i],
    o = list()[i + d],
    { doc, selection } = view.state,
    inside = selection.head > s.from && selection.head < s.to,
    off = selection.head - s.from,
    part = doc.slice(s.from, s.to).content,
    to = d < 0 ? o.from : o.to - (s.to - s.from),
    tr = view.state.tr.delete(s.from, s.to).insert(to, part);
  if (inside) tr.setSelection(TextSelection.near(tr.doc.resolve(to + off)));
  send(tr.setMeta('untracked', true).setMeta('unrecorded', true));
  if (isWhole(view.state)) goTo(view, to);
  toast(
    `“${s.title.trim() || 'The chapter'}” now stands ${d < 0 ? 'before' : 'after'} “${o.title.trim() || 'the other one'}”.`,
  );
}

export const canDelete = (i = here()) => real(list()[i]) && list().filter(real).length > 1;
export async function deleteChapter(i = here()) {
  const s = list()[i];
  if (!s || !canDelete(i)) return;
  const ok = await confirmDialog(
    s.kind === 'part' ? 'Delete this part heading?' : 'Delete this chapter?',
    s.kind === 'part'
      ? `“${titled(s)}” and the text before its first chapter are deleted. Its chapters stay. Undo brings it back.`
      : `“${titled(s)}” and everything in it is deleted. Undo brings it back.`,
    'Delete',
  );
  const now = list()[i];
  if (!ok || !now || now.from !== s.from || now.to !== s.to) return view.focus();
  const inside = view.state.selection.head >= s.from && view.state.selection.head <= s.to,
    next = list()[i + 1],
    nextId = real(next) ? idOf(view.state.doc, next) : '';
  dropSpare(view);
  const { from, to } = list()[i];
  send(view.state.tr.delete(from, to));
  if (!inside) return;
  // The cursor goes to the title that comes next, or to the end of the text before: never into a reference or a table.
  // With Track Changes on the chapter is still there, struck out, so the place is looked up afterwards.
  let at = 1;
  view.state.doc.forEach((n, p) => {
    if (nextId ? n.attrs.id === nextId && p >= from : n.isTextblock && p < from)
      at = p + 1 + (nextId ? 0 : n.content.size);
  });
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, at)).scrollIntoView());
}

/** The right mouse button on a chapter in Navigation. */
export function chapterMenu(x: number, y: number, pos: number) {
  const i = list().findIndex((s) => s.from === pos && real(s));
  if (i < 0) return false;
  contextMenu(
    x,
    y,
    [
      { label: 'New chapter after this one', icon: I.FilePlus2, run: () => newChapter(i) },
      { label: 'Move up', icon: I.ArrowUp, off: !canMove(-1, i), run: () => moveChapter(-1, i) },
      { label: 'Move down', icon: I.ArrowDown, off: !canMove(1, i), run: () => moveChapter(1, i) },
      'line',
      { label: 'Delete…', icon: I.Trash2, off: !canDelete(i), run: () => void deleteChapter(i) },
    ] as MenuItem[],
    () => view.focus(),
  );
  return true;
}

// ---------- the place somebody was at ----------
/** A chapter by the name of its heading, and how far into it: that holds when other chapters change. */
type Place = [id: string, off: number];
const KEY = 'bookPlaces',
  idOf = (doc: PMNode, s: Section) =>
    s.kind === 'front' ? '' : s.kind === 'end' ? 'end' : doc.nodeAt(s.from)!.attrs.id;
export const placeNow = (): Place | null => {
  const s = nowAt(view.state);
  return s ? [idOf(view.state.doc, s), view.state.selection.head - s.from] : null;
};
export function placeIn(doc: PMNode, [id, off]: Place): number | null {
  const s = sections(doc).find((x) => idOf(doc, x) === id);
  return s ? Math.min(s.from + off, s.to - 1) : null;
}
const places = (): Record<string, Place> => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}');
  } catch {
    return {};
  }
};
export function keepPlace() {
  const p = app.paperId && isBook(view.state.doc) ? placeNow() : null;
  if (!p) return;
  const all = places();
  delete all[app.paperId];
  try {
    localStorage.setItem(
      KEY,
      JSON.stringify(Object.fromEntries([...Object.entries(all).slice(-40), [app.paperId, p]])),
    );
  } catch {
    /* no room: the book opens at its title page */
  }
}
/** A book opens where it was left. */
export function toPlace(id: string) {
  const p = isBook(view.state.doc) ? places()[id] : undefined,
    at = p && placeIn(view.state.doc, p);
  if (!p?.[0] || typeof at !== 'number') return;
  view.dispatch(view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(at))));
  requestAnimationFrame(() => holdAt(view, () => topOf(view, view.state.selection.head), canvas.clientHeight * 0.4));
}
addEventListener('pagehide', keepPlace);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) keepPlace();
});

// ---------- below the last page of a chapter ----------
let drawn = '';
/** The chapters before and after the one on screen. */
export function drawNext() {
  const s = view.state,
    l = isBook(s.doc) && !isWhole(s) ? list() : [],
    at = here(),
    long = !!chapterKey.getState(s)?.flow && l.length > 0,
    a = l[at - 1],
    b = l[at + 1],
    sig = JSON.stringify([a && titled(a), b && titled(b), long]);
  nextBar.hidden = !l.length;
  if (sig === drawn) return;
  drawn = sig;
  const go = (x: Section, d: number, text: string) =>
    h(
      'button',
      {
        type: 'button',
        onclick: () => {
          const to = list()[here() + d];
          if (to) goTo(view, to.from);
        },
      },
      h('small', {}, text),
      titled(x),
    );
  nextBar.replaceChildren(
    a ? go(a, -1, 'Previous') : h('span'),
    b ? go(b, 1, 'Next') : h('span'),
    ...(long
      ? [h('p', {}, 'This chapter is very long, so it is shown without page breaks here. The PDF has them.')]
      : []),
  );
}
