import { GapCursor } from 'prosemirror-gapcursor';
import { Plugin, PluginKey, type EditorState, type Transaction, TextSelection, NodeSelection } from 'prosemirror-state';
import { Decoration, DecorationSet, type EditorView } from 'prosemirror-view';
import type { Node as PMNode } from 'prosemirror-model';
import { Fragment } from 'prosemirror-model';
import {
  citesAt,
  citeText,
  computeNumbering,
  dropCapOf,
  dropCapPos,
  isContinuation,
  refText,
  type Numbering,
} from '../model/numbering';
import { isFinal, leftOut } from '../model/final';
import { COPY, schema, newId } from '../model/schema';
import { isBook } from '../model/layout';
import { chapterKey, chapterLists, isWhole } from './bookview';
import { holdAt } from './steady';
import { decimalPads, layoutTable } from '../latex/tableLayout';

interface NumState {
  num: Numbering;
  /** With the deleted parts counted too, whatever the view. Ids and the order of references go by this one. */ all: Numbering;
  deco: DecorationSet;
  struct: string;
}
export const numberingKey = new PluginKey<NumState>('numbering');

/** Paragraph roles that affect looks: drop cap and "where …" continuation lines. */
function structure(doc: PMNode): { sig: string; drop: number; cont: number[] } {
  const cont: number[] = [];
  let prev: PMNode | null = null;
  const sig: string[] = [];
  const drop = dropCapPos(doc, isFinal(doc));
  doc.forEach((n, pos, i) => {
    if (i >= 5 && n.type.name === 'paragraph' && isContinuation(prev, n)) {
      cont.push(pos);
      sig.push('c' + i);
    }
    if (pos === drop) {
      const c = dropCapOf(n)!;
      sig.push(`d${i}${c.letter}${c.rest}${c.upper}`);
    }
    prev = n;
  });
  return { sig: sig.join(), drop, cont };
}
function build(doc: PMNode, num: Numbering, st: ReturnType<typeof structure>): DecorationSet {
  const d: Decoration[] = [];
  const node = (pos: number, n: PMNode, attrs: Record<string, string>) =>
    d.push(Decoration.node(pos, pos + n.nodeSize, attrs));
  let fig = 0,
    fn = 0;
  const book = !!num.refs,
    out = leftOut(doc);
  doc.descendants((n, pos) => {
    if (out(n)) return false;
    switch (n.type.name) {
      case 'text':
        return false;
      case 'heading':
        if (book && n.attrs.level === 1 && n.attrs.style !== 'part') fn = 0;
        node(pos, n, { 'data-num': num.headings.get(pos) ?? '' });
        return true;
      case 'figure':
        node(pos, n, { style: `--n:"${book ? (num.targets.get(n.attrs.id)?.num ?? '') : ++fig}"` });
        return true;
      case 'table_block':
        {
          const no = num.targets.get(n.attrs.id)?.num ?? '';
          node(pos, n, book ? { 'data-num': no, style: `--n:"${no}"` } : { 'data-num': no });
        }
        return true;
      case 'equation':
        node(pos, n, { 'data-num': n.attrs.numbered ? `(${num.targets.get(n.attrs.id)?.num ?? '?'})` : '' });
        return false;
      case 'bibliography':
        if (book) fn = 0;
        return true;
      case 'bibitem':
        node(pos, n, { 'data-num': `[${num.targets.get(n.attrs.id)?.num ?? '?'}]` });
        return true;
      case 'citation':
        node(pos, n, { 'data-num': citeText(n.attrs.ids, citesAt(num, pos)) });
        return false;
      case 'crossref':
        node(pos, n, {
          'data-num': refText(num.targets.get(n.attrs.target), n.attrs.bare) + (n.attrs.sub ? `(${n.attrs.sub})` : ''),
          ...(num.targets.has(n.attrs.target) ? {} : { class: 'lost' }),
        });
        return false;
      case 'footnote':
        node(pos, n, { 'data-num': String(++fn) });
        return false;
    }
    return true;
  });
  if (st.drop >= 0) {
    const p = doc.nodeAt(st.drop)!,
      c = dropCapOf(p)!;
    node(st.drop, p, { class: 'dropcap' });
    if (c.upper && c.rest) d.push(Decoration.inline(st.drop + 2, st.drop + 2 + c.rest.length, { class: 'dcw' }));
  }
  for (const p of st.cont) node(p, doc.nodeAt(p)!, { class: 'cont' });
  if (book) d.push(...chapterLists(doc, num));
  return DecorationSet.create(doc, d);
}

export const numbering = new Plugin<NumState>({
  key: numberingKey,
  state: {
    init: (_c, s) => {
      const all = computeNumbering(s.doc),
        num = isFinal(s.doc) ? computeNumbering(s.doc, true) : all,
        st = structure(s.doc);
      return { num, all, struct: st.sig, deco: build(s.doc, num, st) };
    },
    apply(tr, old) {
      if (!tr.docChanged) return old;
      const all = computeNumbering(tr.doc),
        num = isFinal(tr.doc) ? computeNumbering(tr.doc, true) : all,
        st = structure(tr.doc);
      // Plain typing changes no numbers, so existing decorations are just shifted.
      // A block that was put in again with the same number has lost its decoration, and then all are built anew.
      if (num.sig === old.num.sig && st.sig === old.struct) {
        let lost = false;
        const deco = old.deco.map(tr.mapping, tr.doc, {
          onRemove: () => {
            lost = true;
          },
        });
        if (!lost) return { num, all, struct: old.struct, deco };
      }
      return { num, all, struct: st.sig, deco: build(tr.doc, num, st) };
    },
  },
  props: { decorations: (s) => numberingKey.getState(s)!.deco },
  appendTransaction(trs, old, state) {
    if (!trs.some((t) => t.docChanged)) return null;
    const a = numberingKey.getState(old)!.all,
      b = numberingKey.getState(state)!.all;
    const empty = leftover(trs, old, state);
    if (a.sig === b.sig && empty < 0) return null;
    const at = new Map<string, number>();
    for (const [id, t] of a.targets)
      at.set(
        id,
        trs.reduce((p, t2) => t2.mapping.map(p), t.pos),
      );
    return tidy(
      state,
      empty,
      at,
      !trs.some((t) => t.getMeta('history$')) &&
        (a.order.join() !== b.order.join() || bibKeys(old.doc) !== bibKeys(state.doc)),
    );
  },
});
const bibOf = (doc: PMNode) => {
  let r = { node: null as unknown as PMNode, pos: 0 };
  doc.forEach((n, pos) => {
    if (n.type.name === 'bibliography') r = { node: n, pos };
  });
  return r;
};
const bibKeys = (doc: PMNode) => {
  const k: string[] = [];
  bibOf(doc).node.forEach((b) => k.push(b.attrs.id));
  return k.join();
};

/** Cutting a whole section must not leave its empty, still numbered heading behind. */
function leftover(trs: readonly Transaction[], old: EditorState, state: EditorState): number {
  const { $from, $to, empty } = old.selection;
  // A chapter that is on screen alone stays, empty: what is typed next would else go to the one before it.
  if (isBook(state.doc) && !isWhole(old) && $from.parent.attrs.level === 1) return -1;
  if (empty || $from.sameParent($to) || $from.parent.type.name !== 'heading' || $from.parentOffset) return -1;
  const $p = state.doc.resolve(
    Math.min(
      trs.reduce((p, t) => t.mapping.map(p, -1), $from.pos),
      state.doc.content.size,
    ),
  );
  return $p.parent.type.name === 'heading' && !$p.parent.content.size && !trs.some((t) => t.getMeta('history$'))
    ? $p.before()
    : -1;
}
/** Gives pasted copies fresh ids and keeps references in order of first citation, as IEEE requires. */
function tidy(state: EditorState, empty: number, at: Map<string, number>, reorder: boolean): Transaction | null {
  const tr = state.tr;
  const seen = new Set<string>();
  const count = new Map<string, number>();
  state.doc.descendants((n) => {
    const id = n.attrs.id as string | undefined;
    if (id) count.set(id, (count.get(id) ?? 0) + 1);
    return !n.isTextblock;
  });
  const pre: Record<string, string> = {
    heading: 'sec',
    figure: 'fig',
    table_block: 'tab',
    equation: 'eq',
    bibitem: 'ref',
  };
  state.doc.descendants((n, pos) => {
    if (n.isText) return false;
    const p = pre[n.type.name];
    if (!p) return true;
    // The one that was there before keeps its id, wherever the copy lands.
    const id0 = n.attrs.id as string;
    const copy =
      count.get(id0)! > 1 && at.has(id0) && at.get(id0) !== pos && state.doc.nodeAt(at.get(id0)!)?.attrs.id === id0;
    if (!id0 || seen.has(id0) || copy) {
      const id = id0 && p !== 'ref' ? `${id0.replace(COPY, '')}-mv${newId('').slice(1)}` : newId(p);
      tr.setNodeAttribute(pos, 'id', id);
      seen.add(id);
    } else seen.add(n.attrs.id);
    // The first one is gone, so the copy is the thing itself: its references go on working.
    if (COPY.test(id0) && !copy) {
      const base = id0.replace(COPY, '');
      if (!count.has(base) && !seen.has(base)) {
        tr.setNodeAttribute(pos, 'id', base);
        seen.add(base);
      }
    }
    return true;
  });
  if (empty >= 0) tr.setNodeMarkup(empty, schema.nodes.paragraph);
  if (reorder) {
    const { node, pos } = bibOf(tr.doc);
    const items: PMNode[] = [];
    node.forEach((b) => items.push(b));
    const rank = new Map(computeNumbering(tr.doc).order.map((id, i) => [id, i]));
    let last = -1;
    const typing =
      state.selection.empty && state.selection.$from.parent.type.name === 'bibitem'
        ? state.selection.$from.parent.attrs.id
        : ''; // An empty line, and the one with the cursor, stay where they were made. Backspace then joins what Enter took apart.
    const sorted = items
      .map((b, i) => ({
        b,
        k: (last = rank.get(b.attrs.id) ?? (b.content.size && b.attrs.id !== typing ? 1e6 + i : last + 1e-3)),
      }))
      .sort((x, y) => x.k - y.k)
      .map((x) => x.b);
    if (sorted.some((b, i) => b !== items[i])) {
      const inside =
        state.selection.$from.pos > pos && state.selection.$from.pos < pos + node.nodeSize
          ? state.selection.$from
          : null;
      const item = inside && inside.depth >= 2 ? inside.node(2) : null,
        off = inside?.parentOffset ?? 0;
      tr.replaceWith(pos + 1, pos + node.nodeSize - 1, Fragment.fromArray(sorted));
      if (item) {
        let p = pos + 1;
        for (const b of sorted) {
          if (b.attrs.id === item.attrs.id) break;
          p += b.nodeSize;
        }
        tr.setSelection(TextSelection.create(tr.doc, Math.min(p + 1 + off, tr.doc.content.size)));
      }
    }
  }
  return tr.docChanged ? tr : null;
}

/** Placeholder text for empty front-matter fields. */
export const placeholders = new Plugin({
  props: {
    decorations(s) {
      const d: Decoration[] = [];
      const add = (n: PMNode, pos: number) => {
        if (!n.content.size) d.push(Decoration.node(pos, pos + n.nodeSize, { class: 'empty' }));
      };
      s.doc.forEach((n, pos, i) => {
        if (i < 5 && i !== 2) add(n, pos);
        else if (n.type.name === 'figure' || n.type.name === 'table_block') add(n.firstChild!, pos + 1);
        else if (n.type.name === 'nomenclature')
          n.child(0).forEach((r, ro) =>
            r.forEach((c, co, k) => {
              if (c.childCount === 1 && !c.firstChild!.content.size && (r.childCount < 2 || (ro < 1 && !n.textContent)))
                d.push(
                  Decoration.node(pos + 2 + ro + 1 + co + 1, pos + 2 + ro + 1 + co + 1 + c.firstChild!.nodeSize, {
                    class: 'empty',
                    'data-placeholder': r.childCount < 2 ? 'Group' : k ? 'Meaning' : 'Symbol',
                  }),
                );
            }),
          );
        else if (n.type.name === 'biography') n.forEach((c, o) => add(c, pos + 1 + o));
      });
      return DecorationSet.create(s.doc, d);
    },
  },
});

/** `at` is where the words are inside the text of a footnote. */
export interface Hit {
  from: number;
  to: number;
  at?: number;
}
interface FindState {
  query: string;
  matchCase: boolean;
  hits: Hit[];
  index: number;
  deco: DecorationSet;
}
export const findKey = new PluginKey<FindState>('find');
function search(doc: PMNode, q: string, cs: boolean) {
  const hits: Hit[] = [];
  if (!q) return hits;
  const low = (t: string) =>
      cs
        ? t
        : [...t]
            .map((c) => {
              const l = c.toLowerCase();
              return l.length === c.length ? l : c;
            })
            .join(''),
    needle = low(q);
  const each = (s: string, f: (i: number) => void) => {
    for (let i = s.indexOf(needle); i >= 0; i = s.indexOf(needle, i + needle.length)) f(i);
  };
  doc.descendants((n, pos) => {
    if (!n.isTextblock) return true;
    // Text that is only there as a tracked deletion is passed over.
    let s = '';
    const notes: [number, string][] = [];
    n.forEach((c, o) => {
      const gone = c.marks.some((m) => m.type.name === 'del');
      if (c.type.name === 'footnote' && !gone)
        notes.push([
          o,
          c.attrs.text.replace(/(?<!\\)\$(?:\\.|[^$\\])*\$|\\[a-zA-Z]+/g, (x: string) => '\0'.repeat(x.length)),
        ]);
      s += c.isText && !gone ? low(c.text!) : (gone ? '\0' : '\ufffc').repeat(c.nodeSize);
    });
    const mine: Hit[] = [];
    each(s, (i) => mine.push({ from: pos + 1 + i, to: pos + 1 + i + needle.length }));
    for (const [o, t] of notes) each(low(t), (at) => mine.push({ from: pos + 1 + o, to: pos + 2 + o, at }));
    hits.push(...mine.sort((a, b) => a.from - b.from || (a.at ?? 0) - (b.at ?? 0)));
    return false;
  });
  return hits;
}
export const find = new Plugin<FindState>({
  key: findKey,
  state: {
    init: () => ({ query: '', matchCase: false, hits: [], index: 0, deco: DecorationSet.empty }),
    apply(tr, st) {
      const m = tr.getMeta(findKey) as Partial<FindState> | undefined;
      if (!m && (!tr.docChanged || !st.query)) return st;
      const next = { ...st, ...m };
      if (tr.docChanged || (m && ('query' in m || 'matchCase' in m)))
        next.hits = search(tr.doc, next.query, next.matchCase);
      next.index = next.hits.length ? ((next.index % next.hits.length) + next.hits.length) % next.hits.length : 0;
      next.deco = DecorationSet.create(
        tr.doc,
        next.hits.map((h, i) => Decoration.inline(h.from, h.to, { class: i === next.index ? 'hit cur' : 'hit' })),
      );
      return next;
    },
  },
  props: { decorations: (s) => findKey.getState(s)!.deco },
});

/** Click on a citation or cross-reference with Ctrl/Cmd to jump to what it points at. */
export const jump = new Plugin({
  props: {
    handleClickOn(view, _p, node, np, e) {
      if (!(e.ctrlKey || e.metaKey)) return false;
      if (node.type.name === 'citation') return goToWork(view, np, node.attrs.ids[0]);
      const id = node.type.name === 'crossref' ? node.attrs.target : null;
      const t = id && numberingKey.getState(view.state)!.num.targets.get(id);
      if (!t) return false;
      goTo(view, t.pos);
      return true;
    },
  },
});
export function goTo(view: EditorView, pos: number) {
  const n = view.state.doc.nodeAt(pos);
  if (!n) return;
  const sel = n.isAtom
    ? NodeSelection.create(view.state.doc, pos)
    : TextSelection.near(view.state.doc.resolve(Math.min(pos + 1, view.state.doc.content.size)));
  view.dispatch(view.state.tr.setSelection(sel));
  const dom = view.nodeDOM(pos);
  if (dom instanceof Element) bring(view, dom);
  view.focus();
}
/** Into the middle of the window. */
function bring(view: EditorView, el: Element) {
  el.scrollIntoView({ block: 'center' });
  const box = view.dom.closest('.canvas');
  if (!box || !chapterKey.getState(view.state)?.flow) return;
  const room = box.clientHeight - el.getBoundingClientRect().height;
  holdAt(view, () => (el.isConnected ? el.getBoundingClientRect().top : null), Math.max(20, room / 2));
}
/** What a citation points at. In a book that is the list of its own chapter; the list of all works has no numbers. The cursor stays at the citation. */
export function goToWork(view: EditorView, pos: number, id: string) {
  const { num } = numberingKey.getState(view.state)!,
    t = num.targets.get(id);
  if (!t) return false;
  const from = num.refs?.filter((r) => r.from <= pos).at(-1)?.from,
    el =
      from === undefined
        ? undefined
        : [...view.dom.querySelectorAll<HTMLElement>(`.chrefs[data-from="${from}"] .bibitem`)].find(
            (x) => x.dataset.ref === id,
          );
  if (!el) goTo(view, t.pos);
  else {
    bring(view, el);
    el.classList.add('found');
    setTimeout(() => el.classList.remove('found'), 2500);
  }
  return true;
}
export const isFront = (s: EditorState) => s.selection.$from.depth >= 1 && s.selection.$from.index(0) < 5;

/** The bar between two blocks is only for places without text: beside a paragraph the cursor goes into it, and typing always makes a paragraph. */
export const gapText = new Plugin({
  appendTransaction(_t, _o, s) {
    if (!(s.selection instanceof GapCursor)) return null;
    const { $from } = s.selection,
      b = $from.nodeBefore;
    return b?.isTextblock ? s.tr.setSelection(TextSelection.create(s.doc, $from.pos - 1)) : null;
  },
  props: {
    handleTextInput(v, _f, _t, text) {
      if (!gapPara(v)) return false;
      v.dispatch(v.state.tr.insertText(text));
      return true;
    },
    handleDOMEvents: {
      compositionstart(v) {
        gapPara(v);
        return false;
      },
    },
  },
});
function gapPara(v: EditorView): boolean {
  const s = v.state,
    g = s.selection;
  // Letters never replace a selected equation, figure or table. They go behind it.
  if (g instanceof NodeSelection && g.node.isBlock && g.$from.depth === 0) {
    const p = g.to,
      next = s.doc.nodeAt(p),
      tr = s.tr;
    if (!(next?.type === schema.nodes.paragraph && !next.content.size)) tr.insert(p, schema.nodes.paragraph.create());
    v.dispatch(tr.setSelection(TextSelection.create(tr.doc, p + 1)));
    return true;
  }
  if (!(g instanceof GapCursor)) return false;
  const p = g.from,
    $p = s.doc.resolve(p),
    n = schema.nodes.paragraph;
  if (!$p.parent.canReplaceWith($p.index(), $p.index(), n)) return false;
  const tr = s.tr.insert(p, n.create());
  v.dispatch(tr.setSelection(TextSelection.create(tr.doc, p + 1)));
  return v.state.selection instanceof TextSelection;
}

/** The sign for a line break. The other marks are drawn by the style sheet and by a font, at no cost to typing. */
const breakKey = new PluginKey<DecorationSet>('breaks');
const breakSign = () => {
  const e = document.createElement('span');
  e.className = 'nl';
  e.textContent = '↵';
  return e;
};
const breaks = (doc: PMNode) => {
  const d: Decoration[] = [];
  doc.descendants((n, p) => {
    if (n.type.name === 'hard_break')
      d.push(Decoration.widget(p, breakSign, { side: -1, key: 'nl', ignoreSelection: true }));
    return !n.isAtom;
  });
  return DecorationSet.create(doc, d);
};
export const breakMarks = new Plugin<DecorationSet>({
  key: breakKey,
  state: { init: (_c, s) => breaks(s.doc), apply: (tr, old) => (tr.docChanged ? breaks(tr.doc) : old) },
  props: { decorations: (s) => breakKey.getState(s) },
});

/** Invisible digits before and after a number, so a column lines up on the decimal point here as in the PDF. */
const padded = new WeakMap<PMNode, [number, string, string][]>();
function padsOf(table: PMNode): [number, string, string][] {
  let l = padded.get(table);
  if (l) return l;
  l = [];
  let any = false;
  table.descendants((n) => {
    if (n.attrs.align === 'decimal') any = true;
    return !any && !n.isTextblock;
  });
  if (any) {
    const pads = decimalPads(layoutTable(table, 516).cells);
    table.forEach((row, ro) =>
      row.forEach((c, co) => {
        const p = pads.get(c);
        if (p && (p[0] || p[1])) l!.push([ro + 1 + co + 1, ...p]);
      }),
    );
  }
  padded.set(table, l);
  return l;
}
const decimalDeco = (doc: PMNode) => {
  const d: Decoration[] = [];
  doc.forEach((n, p) => {
    if (n.type.name !== 'table_block') return;
    const at = p + 1 + n.child(0).nodeSize + 1;
    for (const [o, l, r] of padsOf(n.child(1))) {
      const q = at + o,
        x = doc.nodeAt(q);
      if (x) d.push(Decoration.node(q, q + x.nodeSize, { 'data-pl': l, 'data-pr': r }));
    }
  });
  return DecorationSet.create(doc, d);
};
const decKey = new PluginKey<DecorationSet>('decimals');
export const decimals = new Plugin<DecorationSet>({
  key: decKey,
  state: { init: (_c, s) => decimalDeco(s.doc), apply: (tr, old) => (tr.docChanged ? decimalDeco(tr.doc) : old) },
  props: { decorations: (s) => decKey.getState(s) },
});
