import type { Node as PMNode } from 'prosemirror-model';
import {
  AllSelection,
  Plugin,
  PluginKey,
  Selection,
  TextSelection,
  type EditorState,
  type Transaction,
  NodeSelection,
} from 'prosemirror-state';
import { Decoration, DecorationSet, type EditorView } from 'prosemirror-view';
import { isBook, sectionAt, sections, type Section } from '../model/book';
import type { Numbering } from '../model/numbering';
import { renderMath } from '../model/math';
import { schema } from '../model/schema';

/** Footnotes as they stand below the text. `data-i` is the place of a note in the list of the whole book. */
export function drawNotes(notes: { i: number; num: number; text: string; gone?: boolean }[]): HTMLElement {
  const box = document.createElement('div');
  box.contentEditable = 'false';
  for (const n of notes) {
    const d = document.createElement('div'),
      no = document.createElement('sup');
    d.className = n.gone ? 'pnote gone' : 'pnote';
    d.dataset.i = String(n.i);
    d.title = 'Click to change this footnote';
    no.textContent = String(n.num);
    d.append(no);
    for (const t of n.text.split(/(\$[^$]+\$)/))
      if (/^\$.+\$$/.test(t)) {
        const m = document.createElement('span');
        m.innerHTML = renderMath(t.slice(1, -1), false);
        d.append(m);
      } else d.append(t);
    box.append(d);
  }
  return box;
}

/** The references of each chapter, shown at its end. A click on one opens its box. */
export function chapterLists(doc: PMNode, num: Numbering): Decoration[] {
  const items = new Map<string, PMNode>();
  let end = doc.content.size;
  doc.forEach((n, p) => {
    if (n.type.name === 'bibliography') {
      end = p;
      n.forEach((b) => items.set(b.attrs.id, b));
    }
  });
  const all = num.notes!.map((n, i) => ({ ...n, i })),
    listed = (notes: typeof all, at: number) =>
      Decoration.widget(at, () => Object.assign(drawNotes(notes), { className: 'chnotes' }), {
        key: `notes${notes.map((n) => `${n.i} ${n.num} ${n.gone} ${n.text}`).join('|')}`,
        // Kept behind a line that is added at the end of the chapter.
        side: 1,
        ignoreSelection: true,
      }),
    last = all.filter((n) => n.chapter === end);
  const lists = num.refs!.flatMap((r, i) => {
    const notes = all.filter((n) => r.from && n.chapter === r.from);
    if (!r.ids.length && !notes.length) return [];
    const next = num.refs![i + 1]?.from ?? end;
    let at = next;
    // A part heading stands between two chapters; the list goes in front of it.
    for (
      let $p = doc.resolve(at);
      $p.nodeBefore?.type.name === 'heading' && $p.nodeBefore.attrs.style === 'part';
      $p = doc.resolve(at)
    )
      at -= $p.nodeBefore.nodeSize;
    const under = notes.length ? [listed(notes, at)] : [];
    if (!r.ids.length) return under;
    const key = `refs${r.from}|${r.ids.map((id) => items.get(id)?.textContent).join('|')}`;
    return [
      ...under,
      Decoration.widget(
        at,
        () => {
          const box = document.createElement('div');
          box.className = 'chrefs';
          box.contentEditable = 'false';
          box.dataset.from = String(r.from);
          box.title = 'Made from your citations. Click one to change it.';
          const h = document.createElement('div');
          h.className = 'chrefs-h';
          h.textContent = 'References';
          box.append(h);
          r.ids.forEach((id, k) => {
            const d = document.createElement('div');
            d.className = 'bibitem';
            d.dataset.num = `[${k + 1}]`;
            d.dataset.ref = id;
            items.get(id)?.forEach((c) => {
              const s = document.createElement(c.marks.some((m) => m.type.name === 'em') ? 'i' : 'span');
              s.textContent = c.isText ? c.text! : '';
              d.append(s);
            });
            box.append(d);
          });
          return box;
        },
        { key, side: 2, ignoreSelection: true },
      ),
    ];
  });
  return last.length ? [...lists, listed(last, doc.content.size)] : lists;
}

/** One chapter at a time: the others stay in the document but are not laid out, so a long book types like a short one. */
interface ViewState {
  whole: boolean;
  list: Section[];
  at: number;
  deco: DecorationSet;
  sig: string;
  /** No page breaks on screen: the whole book, or a chapter too long to lay out in pages at every key. */ flow: boolean;
}
/** Characters, about 20 pages. */
const LONG = 60000;
export const chapterKey = new PluginKey<ViewState>('chapter');
const EMPTY: ViewState = { whole: false, list: [], at: 0, deco: DecorationSet.empty, sig: '', flow: false };
function make(doc: PMNode, whole: boolean, at: number, list: Section[], old?: ViewState): ViewState {
  // Only the edges are marked; style.css hides what is outside them. A mark on every hidden block would cost time at every key.
  const s = list[at],
    d: Decoration[] = [];
  const edge = (pos: number, cls: string) => {
    const n = doc.nodeAt(pos);
    if (n) d.push(Decoration.node(pos, pos + n.nodeSize, { class: cls }));
  };
  if (!whole && s) {
    edge(s.from, 'ch-on');
    if (s.to < doc.content.size) edge(s.to, 'ch-off');
  }
  return {
    whole,
    list,
    at,
    deco: DecorationSet.create(doc, d),
    sig: `${at}/${list.length}`,
    flow:
      old && old.at === at && old.whole === whole && old.list.length === list.length
        ? old.flow
        : whole || (!!s && s.to - s.from > LONG),
  };
}
/** Blocks that no text can be typed into, or only into a part of them. */
const SOLID = new Set(['equation', 'figure', 'table_block', 'raw_block', 'nomenclature']);
/** An empty line behind an equation, a table or a figure at the end of a chapter. It is there only while the cursor is in it: no step of Ctrl+Z, and nothing to save. */
const lineKey = new PluginKey<number | null>('spareLine');
export const isSpareLine = (tr: Transaction) => tr.getMeta(lineKey) !== undefined;
/** Where that line is, or null. */
export const spareAt = (s: EditorState): number | null => lineKey.getState(s) ?? null;
/** Takes that line away before a chapter is moved or deleted, or it would stay for good. */
export function dropSpare(view: EditorView) {
  const at = spareAt(view.state);
  if (at === null || view.state.doc.nodeAt(at)?.content.size) return;
  view.dispatch(
    view.state.tr
      .delete(at, at + 2)
      .setMeta(lineKey, null)
      .setMeta('untracked', true)
      .setMeta('addToHistory', false),
  );
}
/**
 * With Track Changes a deletion up to that line strikes everything in front of it, ends of paragraphs included.
 * When the line goes, the first struck end would be joined to the title of the next chapter, so that end stays.
 * A paragraph that is struck as a whole goes without a trace, and needs nothing.
 */
function struckEnd(doc: PMNode, at: number): number | null {
  const from = sections(doc).findLast((s) => s.from < at)?.from ?? 0,
    all: [PMNode, number][] = [];
  doc.nodesBetween(from, at, (n, p) => {
    if (p < from || p >= at) return false;
    if (SOLID.has(n.type.name) || n.isTextblock) all.push([n, p]);
    return !SOLID.has(n.type.name) && !n.isTextblock;
  });
  for (const [n, p] of all.reverse()) {
    if (n.attrs.tc?.kind !== 'del') break;
    if (!n.isTextblock) continue;
    if (p === from || n.children.some((c) => !c.marks.some((m) => m.type.name === 'del'))) return p;
  }
  return null;
}
const addLine = (tr: Transaction, at: number) =>
  tr
    .insert(at, schema.nodes.paragraph.create())
    .setMeta(lineKey, at)
    .setMeta('untracked', true)
    .setMeta('addToHistory', false);
export const spareLine = () =>
  new Plugin<number | null>({
    key: lineKey,
    state: {
      init: () => null,
      apply(tr, at) {
        const m = tr.getMeta(lineKey) as number | null | undefined;
        if (m !== undefined) return m;
        if (at === null || !tr.docChanged) return at;
        const r = tr.mapping.mapResult(at, 1);
        return r.deletedAfter ? null : r.pos;
      },
    },
    appendTransaction(_trs, _old, s) {
      const at = lineKey.getState(s) ?? null;
      if (at === null) return null;
      const n = s.doc.nodeAt(at),
        { from, to } = s.selection;
      if (n?.type !== schema.nodes.paragraph || n.content.size) return s.tr.setMeta(lineKey, null);
      if (isBook(s.doc) && from <= at + 1 && to >= at + 1) return null;
      const end = struckEnd(s.doc, at);
      if (end !== null)
        return s.tr.setNodeAttribute(end, 'tc', s.doc.nodeAt(end)!.attrs.tc.was ?? null).setMeta('untracked', true);
      return s.tr
        .delete(at, at + 2)
        .setMeta(lineKey, null)
        .setMeta('untracked', true)
        .setMeta('addToHistory', false);
    },
  });
/** The cursor goes to the end of the chapter on screen. Behind an equation, a table or a figure that takes a new paragraph. */
function toEnd(view: EditorView, c: Section) {
  const { doc } = view.state,
    last = doc.resolve(c.to).nodeBefore,
    tr = view.state.tr;
  if (last && SOLID.has(last.type.name)) addLine(tr, c.to);
  const at = tr.doc.resolve(last && SOLID.has(last.type.name) ? c.to + 1 : c.to);
  view.dispatch(tr.setSelection(TextSelection.near(at, -1)).scrollIntoView());
}
/** The whole chapter was selected and deleted: its empty title stays, or what is typed next goes to the chapter before it. */
function titled(trs: readonly Transaction[], old: EditorState, state: EditorState): Transaction | null {
  const v = chapterKey.getState(old)!,
    c = v.list[v.at],
    { from, to } = old.selection;
  if (v.whole || !c || (c.kind !== 'chapter' && c.kind !== 'part') || from > c.from + 1) return null;
  // The last place for a cursor can be deep in a list.
  if (to < Math.min(c.to - 1, Selection.near(old.doc.resolve(c.to), -1).to)) return null;
  if (!trs.some((t) => t.docChanged) || trs.some((t) => t.getMeta('history$') || t.getMeta('chapters'))) return null;
  const at = trs.reduce((p, t) => t.mapping.map(p, -1), c.from),
    was = old.doc.nodeAt(c.from)!,
    now = state.doc.nodeAt(at);
  let kept = -1;
  state.doc.forEach((n, p) => {
    if (n.attrs.id === was.attrs.id) kept = p;
  });
  // With Track Changes the chapter is still there, struck out.
  if (kept >= 0) {
    const tr = state.tr.setMeta('untracked', true),
      stop = sections(state.doc).find((x) => x.from === kept)?.to ?? 0,
      // New words can stand in a title of their own, and the old one goes into that.
      end = state.doc.nodeAt(stop)?.attrs.id === old.doc.nodeAt(c.to)?.attrs.id ? struckEnd(state.doc, stop) : null;
    if (end !== null) tr.setNodeAttribute(end, 'tc', state.doc.nodeAt(end)!.attrs.tc.was ?? null);
    if (state.selection.head <= kept) tr.setSelection(TextSelection.create(tr.doc, kept + 1));
    if (end !== null || state.selection.head <= kept) return tr;
  }
  if (
    now?.type === was.type &&
    now.attrs.level === 1 &&
    (now.attrs.id === was.attrs.id || now.attrs.id !== old.doc.nodeAt(c.to)?.attrs.id)
  )
    return null;
  if (kept >= 0 || state.doc.resolve(at).depth) return null;
  const tr = state.tr.insert(at, was.type.create({ ...was.attrs, tc: null }));
  return tr.setSelection(TextSelection.create(tr.doc, at + 1)).setMeta('untracked', true);
}
/** An arrow key was pressed just now. */
let arrow = '';
/** A click on the empty paper below a chapter goes to its end. The browser would take the nearest text, which can be one of a chapter out of sight. */
function pressed(view: EditorView, e: MouseEvent): boolean {
  const v = chapterKey.getState(view.state)!,
    c = v.list[v.at],
    t = e.target as Element;
  if (v.whole || !c || c.kind === 'front' || e.button !== 0 || e.shiftKey || e.detail > 1) return false;
  if (t !== view.dom && !t.matches('.chrefs, .chrefs-h')) return false;
  const last = view.state.doc.resolve(c.to).nodeBefore,
    dom = last && view.nodeDOM(c.to - last.nodeSize),
    r = dom instanceof HTMLElement ? [...dom.getClientRects()].at(-1) : undefined;
  if (!r || e.clientY <= r.bottom) return false;
  e.preventDefault();
  view.focus();
  toEnd(view, c);
  return true;
}
/** A figure that is chosen belongs to the chapter it begins in, also when it is the last thing there. */
export const placeOf = (s: Selection) => (s instanceof NodeSelection ? s.from : s.head);
export const chapterView = (startWhole = false) =>
  new Plugin<ViewState>({
    key: chapterKey,
    state: {
      init: (_c, s) => {
        if (!isBook(s.doc)) return { ...EMPTY, whole: startWhole };
        const l = sections(s.doc);
        return make(s.doc, startWhole, sectionAt(l, placeOf(s.selection)), l);
      },
      apply(tr, old, _o, s) {
        const m = tr.getMeta(chapterKey) as { whole: boolean } | undefined,
          whole = m?.whole ?? old.whole;
        if (!isBook(tr.doc)) return old.list.length || m ? { ...EMPTY, whole } : old;
        if (!tr.docChanged && !tr.selectionSet && !m) return old;
        const list = tr.docChanged || !old.list.length ? sections(tr.doc) : old.list,
          at =
            s.selection instanceof AllSelection
              ? Math.min(old.at, list.length - 1)
              : sectionAt(list, placeOf(s.selection));
        // Typing leaves the marks where they are. New blocks beside the visible ones are looked at again.
        if (
          !m &&
          whole === old.whole &&
          old.sig === `${at}/${list.length}` &&
          (!tr.docChanged || tr.doc.childCount === tr.before.childCount)
        ) {
          const deco = tr.docChanged ? old.deco.map(tr.mapping, tr.doc) : old.deco,
            from = list[at].from;
          // A chapter that was put somewhere else, or came back from an older version, has lost its marks.
          if (whole || deco.find(from, from + 1).some((d) => d.from === from)) return { ...old, list, at, deco };
        }
        return make(tr.doc, whole, at, list, old);
      },
    },
    /** An arrow key that would leave the chapter on screen stays in it. */
    appendTransaction(trs, old, state) {
      const again = titled(trs, old, state);
      if (again) return again;
      const a = chapterKey.getState(old)!,
        b = chapterKey.getState(state)!,
        c = a.list[a.at];
      if (!arrow || b.whole || !c || a.at === b.at || trs.some((t) => t.docChanged)) return null;
      if (/Up|Left/.test(arrow)) return state.tr.setSelection(TextSelection.near(state.doc.resolve(c.from + 1)));
      const last = state.doc.resolve(c.to).nodeBefore,
        tr = state.tr;
      if (last && SOLID.has(last.type.name)) {
        addLine(tr, c.to);
        return tr.setSelection(TextSelection.create(tr.doc, c.to + 1)).scrollIntoView();
      }
      return tr.setSelection(TextSelection.near(state.doc.resolve(c.to), -1));
    },
    props: {
      // Keys stay inside the chapter on screen, so nothing out of sight is selected, joined or deleted.
      handleDOMEvents: {
        mousedown: pressed,
        keydown: (view, e) => {
          arrow = /^Arrow(Up|Down|Left|Right)$/.test(e.key) && !e.shiftKey ? e.key : '';
          setTimeout(() => {
            arrow = '';
          });
          const v = chapterKey.getState(view.state)!,
            c = v.list[v.at];
          if (v.whole || !c || e.isComposing) return false;
          const { $from, empty } = view.state.selection,
            doc = view.state.doc,
            stop = () => {
              e.preventDefault();
              return true;
            };
          if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'a') {
            // A selection of text begins and ends in text, so an equation or a table at the end gets a line behind it.
            const tr = view.state.tr,
              more = c.kind !== 'front' && c.kind !== 'end' && SOLID.has(doc.resolve(c.to).nodeBefore?.type.name ?? '');
            if (more) addLine(tr, c.to);
            view.dispatch(
              tr.setSelection(TextSelection.between(tr.doc.resolve(c.from), tr.doc.resolve(c.to + (more ? 2 : 0)))),
            );
            return stop();
          }
          // The browser looks for the end of the text in the chapters out of sight, so these keys are answered here.
          const mac = e.metaKey && !e.ctrlKey,
            up = e.ctrlKey ? e.key === 'Home' : mac && e.key === 'ArrowUp',
            down = e.ctrlKey ? e.key === 'End' : mac && e.key === 'ArrowDown';
          if ((up || down) && !e.altKey) {
            if (down && !e.shiftKey && SOLID.has(doc.resolve(c.to).nodeBefore?.type.name ?? '')) {
              toEnd(view, c);
              return stop();
            }
            const to = Selection.findFrom(doc.resolve(up ? c.from : c.to), up ? 1 : -1, true);
            if (!to || to.head < c.from || to.head > c.to) return false;
            view.dispatch(
              view.state.tr
                .setSelection(
                  e.shiftKey
                    ? TextSelection.between(view.state.selection.$anchor, to.$head)
                    : TextSelection.near(to.$head),
                )
                .scrollIntoView(),
            );
            return stop();
          }
          if (empty && e.key === 'Backspace' && $from.pos === c.from + 1) return stop();
          if (empty && e.key === 'Delete' && c.to < doc.content.size && $from.pos === c.to - 1 && $from.depth === 1)
            return stop();
          return false;
        },
      },
      decorations: (s) => chapterKey.getState(s)!.deco,
      attributes: (s): Record<string, string> => {
        const v = chapterKey.getState(s)!;
        return v.list.length ? { class: `${v.whole ? 'allch' : 'onech'}${v.flow ? ' flow' : ''}` } : {};
      },
    },
  });
export const nowAt = (s: EditorState): Section | undefined => {
  const v = chapterKey.getState(s);
  return v?.list[v.at];
};
export const inFlow = (s: EditorState) => !!chapterKey.getState(s)?.flow;
export const isWhole = (s: EditorState) => !!chapterKey.getState(s)?.whole;
export const setWhole = (view: EditorView, whole: boolean) =>
  view.dispatch(view.state.tr.setMeta(chapterKey, { whole }));
