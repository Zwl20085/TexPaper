// Cut, copy and paste of the editor's own content: references travel with their citations, whole entries stay entries,
// and figures or tables never break the one they are pasted into.
import { closeHistory } from 'prosemirror-history';
import { Fragment, type Node as PMNode, Slice } from 'prosemirror-model';
import {
  AllSelection,
  NodeSelection,
  Plugin,
  PluginKey,
  TextSelection,
  type EditorState,
  type Transaction,
} from 'prosemirror-state';
import { CellSelection } from 'prosemirror-tables';
import { ReplaceStep } from 'prosemirror-transform';
import { GapCursor } from 'prosemirror-gapcursor';
import { Decoration, DecorationSet, type EditorView } from 'prosemirror-view';
import { blocksOf, putWords, takeWords } from './drag';
import { figHere, movePic, picsOf, removePic } from '../model/figures';
import { newId, schema } from '../model/schema';
import { asNew, isTracking } from '../model/track';

const N = schema.nodes;
const bibOf = (doc: PMNode) => {
  let at = 0,
    node: PMNode | null = null;
  doc.forEach((n, p) => {
    if (n.type === N.bibliography) {
      at = p;
      node = n;
    }
  });
  return { at, node: node! as PMNode };
};
const citesIn = (f: Fragment | PMNode) => {
  const s = new Set<string>();
  f.descendants((n) => {
    if (n.type === N.citation) for (const i of n.attrs.ids as string[]) s.add(i);
  });
  return s;
};

// ---------- references that belong to a passage ----------
/** The open paper. The window says which one it is. */
export const paper = { id: () => '' };
/** Adds the cited references to what goes to the clipboard or to another window. Runs after the editor has written it. */
export function carryRefs(t: DataTransfer | null, doc: PMNode) {
  const html = t?.getData('text/html');
  if (!html || !/data-cite=/.test(html) || !/data-pm-slice=/.test(html) || /data-refs=/.test(html)) return;
  const d = new DOMParser().parseFromString(html, 'text/html'),
    ids = new Set<string>();
  for (const e of d.querySelectorAll<HTMLElement>('[data-cite]'))
    for (const i of e.dataset.cite!.split(',')) ids.add(i);
  const out: unknown[] = [];
  bibOf(doc).node.forEach((b) => {
    if (ids.has(b.attrs.id)) out.push(b.toJSON());
  });
  const el = d.querySelector('[data-pm-slice]');
  if (!out.length || !el) return;
  el.setAttribute('data-refs', JSON.stringify(out));
  el.setAttribute('data-paper', paper.id());
  t!.setData('text/html', d.body.innerHTML);
}
let brought: { as: Map<string, string>; add: PMNode[] } | null = null;
const same = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''),
  doiOf = (t: string) =>
    /10\.\d{4,9}\/[^\s,;]+/
      .exec(t)?.[0]
      .replace(/[.)]+$/, '')
      .toLowerCase();
/** The same reference, perhaps corrected since it was copied. This holds within one paper only: another one may have the same key for
 *  “Part II” of the work, and a second entry is better than a wrong citation. */
const alike = (a: string, b: string) => {
  const words = (t: string) => new Set(t.toLowerCase().match(/[\p{L}\p{N}]+/gu)),
    [x, y] = [words(a), words(b)],
    both = [...x].filter((w) => y.has(w)).length;
  return both >= 0.6 * Math.max(x.size, y.size);
};
/** Reads the references that came along. One that this paper has already, under any key, is not added again. */
export function bringRefs(html: string, doc: PMNode) {
  brought = null;
  const el = /data-refs=/.test(html) && new DOMParser().parseFromString(html, 'text/html').querySelector('[data-refs]'),
    raw = el && el.getAttribute('data-refs'),
    here = el && !!paper.id() && el.getAttribute('data-paper') === paper.id();
  if (!raw) return;
  try {
    const have: PMNode[] = [];
    bibOf(doc).node.forEach((b) => {
      have.push(b);
    });
    const ids = new Set(have.map((b) => b.attrs.id as string)),
      as = new Map<string, string>(),
      add: PMNode[] = [];
    for (const j of JSON.parse(raw) as unknown[]) {
      const b = schema.nodeFromJSON(j);
      if (b.type !== N.bibitem || !b.textContent.trim()) continue;
      const id = b.attrs.id as string,
        own = have.find((x) => x.attrs.id === id);
      if (
        own &&
        (same(own.textContent) === same(b.textContent) ||
          (here && (/^ref:/.test(id) || alike(own.textContent, b.textContent))))
      )
        continue;
      const twin = have.find(
        (x) =>
          same(x.textContent) === same(b.textContent) ||
          (!!doiOf(b.textContent) && doiOf(x.textContent) === doiOf(b.textContent)),
      );
      if (twin) {
        as.set(id, twin.attrs.id);
        continue;
      }
      const key = ids.has(id) ? newId('ref') : id;
      if (key !== id) as.set(id, key);
      ids.add(key);
      add.push(N.bibitem.create({ id: key }, b.content));
    }
    if (as.size || add.length) brought = { as, add };
  } catch {
    brought = null;
  }
}
export function rekeyed(s: Slice): Slice {
  const as = brought?.as;
  if (!as?.size) return s;
  const fix = (f: Fragment): Fragment => {
    const o: PMNode[] = [];
    f.forEach((n) => {
      o.push(
        n.type === N.citation
          ? n.type.create({ ids: [...new Set((n.attrs.ids as string[]).map((i) => as.get(i) ?? i))] }, null, n.marks)
          : n.isText
            ? n
            : n.copy(fix(n.content)),
      );
    });
    return Fragment.fromArray(o);
  };
  return new Slice(fix(s.content), s.openStart, s.openEnd);
}

// ---------- one picture of a figure ----------
interface Pick {
  pos: number;
  i: number;
}
const pickKey = new PluginKey<Pick | null>('picture');
/** The picture that was clicked in a figure with several. */
export const picked = (s: EditorState): Pick | null => {
  const p = pickKey.getState(s),
    sel = s.selection;
  return p &&
    sel instanceof NodeSelection &&
    sel.node.type === N.figure &&
    sel.from === p.pos &&
    p.i < picsOf(sel.node).length &&
    picsOf(sel.node).length > 1
    ? p
    : null;
};
export const pick = (tr: Transaction, pos: number, i: number) => tr.setMeta(pickKey, { pos, i });

const tabular = (n: PMNode) => n.type === N.table_block || n.type === N.nomenclature,
  bound = (n: PMNode) => tabular(n) || n.type === N.figure || n.type === N.bibliography || n.type === N.biography;
const FRONT = [N.title, N.authors, N.thanks, N.abstract, N.keywords],
  isFront = (n: PMNode) => FRONT.includes(n.type),
  isBody = (n: PMNode) => n.type.isInGroup('block');
/** A selection that starts or ends in a table, a figure, the reference list or the part in front of the text. Of a table it takes whole rows, as in Word,
 *  of the reference list whole entries and of a figure all of it. What is left over never joins across such an edge. */
function across(s: EditorState): { slice: Slice; cut: () => Transaction } | null {
  const { selection: sel, doc } = s;
  if (sel.empty || !(sel instanceof TextSelection || sel instanceof AllSelection)) return null;
  const all = sel instanceof AllSelection,
    { $from, $to } = sel;
  if (!all && (!$from.depth || !$to.depth)) return null;
  const i = all ? 0 : $from.index(0),
    j = all ? doc.childCount - 1 : $to.index(0);
  if (i === j) return null;
  const first = doc.child(i),
    last = doc.child(j);
  if (!all && [first, last].every((n) => isBody(n) && !bound(n))) return null;
  const out: PMNode[] = [],
    cuts: [number, number][] = [];
  let at = 0,
    left = 0,
    bib = 0;
  const drop = (n: PMNode, from: number, to: number) => {
    out.push(n);
    cuts.push([from, to]);
  };
  doc.forEach((n, p, k) => {
    const end = p + n.nodeSize;
    at = end;
    if (n.type === N.bibliography) bib = p;
    if (k < i || k > j) {
      if (isBody(n)) left++;
      return;
    }
    const head = k === i && !all,
      tail = k === j && !all,
      a = head ? $from.pos : p + 1,
      b = tail ? $to.pos : end - 1;
    if (tabular(n) && (head || tail)) {
      // The rows from the selection to the end of the table, or from its start to the selection.
      const $p = head ? $from : $to,
        t = n.lastChild!,
        t0 = end - t.nodeSize;
      let r = -1;
      for (let d = 2; d <= $p.depth; d++) if ($p.node(d).type === N.table) r = $p.index(d);
      if (r < 0) {
        if (head || $p.parentOffset) drop(n, p, end);
        else left++;
        return;
      }
      let joined = false;
      t.descendants((c) => {
        if (c.attrs.rowspan > 1) joined = true;
        return c.type === N.table_row;
      });
      const f = head ? r : 0,
        g = head ? t.childCount : r + 1;
      if (joined || (!f && g === t.childCount)) return drop(n, p, end);
      const rows: PMNode[] = [];
      let x = t0,
        y = t0;
      t.forEach((w, o, q) => {
        if (q < f) x = t0 + o + w.nodeSize;
        if (q < g) y = t0 + o + w.nodeSize;
        if (q >= f && q < g) rows.push(w);
      });
      left++;
      const part = t.copy(Fragment.fromArray(rows));
      return drop(
        n.type === N.table_block
          ? n.type.create({ ...n.attrs, id: '' }, [N.caption.create(), part])
          : n.copy(Fragment.from(part)),
        x,
        y,
      );
    }
    if (n.type === N.bibliography) {
      const items: PMNode[] = [];
      let x = -1,
        y = -1;
      n.forEach((w, o) => {
        const z = p + 1 + o;
        if (z + w.nodeSize <= a || z >= b) return;
        if (x < 0) x = z;
        y = z + w.nodeSize;
        items.push(w);
      });
      if (items.length) drop(n.copy(Fragment.fromArray(items)), x, y);
      return;
    }
    if (!isFront(n) && (bound(n) || (!head && !tail))) return drop(n, p, end);
    if (isBody(n)) left++;
    if (a < b) drop(n.cut(a - p - 1, b - p - 1), a, b);
  });
  if (!out.length) return null;
  void at;
  return {
    slice: new Slice(Fragment.fromArray(out), 0, 0),
    cut: () => {
      const tr = s.tr;
      if (!left) tr.insert(bib, N.paragraph.create());
      for (const [x, y] of cuts.reverse()) tr.delete(tr.mapping.map(x, 1), tr.mapping.map(y, -1));
      return tr.setSelection(
        all ? TextSelection.near(tr.doc.resolve(1)) : TextSelection.near(tr.doc.resolve(tr.mapping.map($from.pos)), 1),
      );
    },
  };
}

// ---------- pasting where it was cut ----------
let lately: { before: EditorState; after: PMNode; caret: number; text: string } | null = null,
  prior: EditorState | null = null;
/** Called after the editor has cut. */
export function wasCut(v: EditorView, t: DataTransfer | null) {
  // The cursor waits between the blocks. An equation behind the place must not be selected, or a paste would replace it.
  const sel = v.state.selection;
  if (sel instanceof NodeSelection && sel.node.isBlock && sel.$from.depth === 0)
    v.dispatch(v.state.tr.setSelection(new GapCursor(sel.$from)));
  const before = prior;
  prior = lately = null;
  if (!t || !before || before.doc === v.state.doc) return;
  const l = (lately = { before, after: v.state.doc, caret: v.state.selection.from, text: t.getData('text/plain') });
  setTimeout(() => {
    if (v.state.doc === l.after) l.caret = v.state.selection.from;
  });
}
/** Cut and pasted at once in the same place, everything is as it was before, to the last table row. */
export function pasteBack(v: EditorView, t: DataTransfer | null): boolean {
  const l = lately,
    s = v.state;
  if (
    !l ||
    !t ||
    s.doc !== l.after ||
    !s.selection.empty ||
    s.selection.from !== l.caret ||
    !/data-pm-slice/.test(t.getData('text/html')) ||
    t.getData('text/plain').replace(/\r/g, '') !== l.text.replace(/\r/g, '')
  )
    return false;
  lately = null;
  const now = s.doc.content,
    was = l.before.doc.content,
    start = now.findDiffStart(was);
  if (start === null) return false;
  let { a, b } = now.findDiffEnd(was as never)!;
  const over = start - Math.min(a, b);
  if (over > 0) {
    a += over;
    b += over;
  }
  let tr = s.tr;
  try {
    tr.step(new ReplaceStep(start, a, l.before.doc.slice(start, b)));
    if (!tr.doc.eq(l.before.doc)) throw 0;
  } catch {
    tr = s.tr.replaceWith(0, now.size, was);
  }
  if (!tr.doc.eq(l.before.doc)) return false;
  tr.setSelection(TextSelection.near(tr.doc.resolve(l.before.selection.to), -1));
  v.dispatch(
    closeHistory(tr.setMeta('paste', true).setMeta('uiEvent', 'paste').setMeta('untracked', true).scrollIntoView()),
  );
  return true;
}
/** A passage with the title, the abstract or the references in it: each goes to its own place when that is empty, and comes in as text otherwise. */
function place(v: EditorView, kids: readonly PMNode[]): boolean {
  const s = v.state,
    tr = s.selection.empty ? s.tr : (across(s)?.cut() ?? s.tr.deleteSelection()),
    $c = tr.selection.$from,
    doc = tr.doc,
    top = $c.node(1),
    bare = (n: PMNode) => {
      let any = false;
      n.descendants((x) => {
        if (x.isInline) any = true;
      });
      return !any;
    },
    as = brought?.as;
  brought = null;
  const flow: PMNode[] = [],
    items: PMNode[] = [],
    bios: PMNode[] = [],
    fill: [number, PMNode][] = [];
  let own: Fragment | null = null;
  const text = (n: PMNode) => {
    if (n.isTextblock) {
      if (n.content.size) flow.push(N.paragraph.create(null, n.content));
    } else
      n.forEach((c) => {
        if (c.content.size) flow.push(c);
      });
  };
  kids.forEach((n, k) => {
    const at = FRONT.indexOf(n.type);
    if (at >= 0) {
      if (bare(n)) return;
      if (bare(doc.child(at)) && !fill.some((f) => f[0] === at)) fill.push([at, n]);
      else if (!k && top?.type === n.type && n.isTextblock) own = n.content;
      else text(n);
    } else if (n.type === N.bibliography)
      n.forEach((x) => {
        items.push(x);
      });
    else if (n.type === N.bibitem) items.push(n);
    else if (n.type === N.biography) bios.push(n);
    else if (isBody(n)) flow.push(n);
    else text(n);
  });
  let body = 0,
    end = 0,
    bodies = 0;
  doc.forEach((n, p, k) => {
    if (k === 5) body = p;
    if (isBody(n)) bodies++;
    if (n.type === N.bibliography) end = p;
  });
  const blank = bodies === 1 && doc.child(5).type === N.paragraph && !doc.child(5).content.size;
  const some = bios.filter((x) => !doc.children.some((y) => y.eq(x)));
  if (some.length) tr.insert(doc.content.size, some);
  const { node: list } = bibOf(doc),
    have = list.children.filter((x) => x.content.size),
    ids = new Set(have.map((x) => x.attrs.id as string)),
    add = items
      .filter((x) => x.content.size && !have.some((y) => same(y.textContent) === same(x.textContent)))
      .map((x) => {
        const id = as?.get(x.attrs.id) ?? x.attrs.id;
        return ids.has(id) || !id ? x.type.create({ id: newId('ref') }, x.content) : x.type.create({ id }, x.content);
      });
  if (add.length) {
    if (have.length) tr.insert(end + list.nodeSize - 1, add);
    else tr.replaceWith(end + 1, end + list.nodeSize - 1, add);
  }
  let caret = -1;
  if (flow.length) {
    let a: number, b: number;
    if (blank) {
      a = body;
      b = body + doc.child(5).nodeSize;
    } else if (!top || isFront(top)) a = b = body;
    else if (!isBody(top)) a = b = end;
    else if ($c.depth === 1 && !top.content.size && top.type === N.paragraph) {
      a = $c.before(1);
      b = $c.after(1);
    } else if ($c.depth === 1 && !$c.parentOffset) a = b = $c.before(1);
    else if ($c.depth === 1 && $c.parentOffset < top.content.size && top.isTextblock) {
      tr.split($c.pos);
      a = b = $c.pos + 1;
    } else a = b = $c.after(1);
    tr.replaceWith(a, b, flow);
    caret = a + flow.reduce((n, x) => n + x.nodeSize, 0);
  }
  if (own) {
    tr.insert($c.pos, own);
    if (caret >= 0) caret += (own as Fragment).size;
  }
  for (const [k, n] of fill.sort((x, y) => y[0] - x[0])) {
    let p = 0;
    for (let q = 0; q < k; q++) p += tr.doc.child(q).nodeSize;
    const old = tr.doc.child(k);
    tr.replaceWith(p + 1, p + old.nodeSize - 1, n.content);
    if (caret >= 0) caret += n.content.size - old.content.size;
  }
  try {
    tr.doc.check();
  } catch {
    return false;
  }
  if (caret >= 0) tr.setSelection(TextSelection.near(tr.doc.resolve(caret), -1));
  v.dispatch(closeHistory(tr.setMeta('paste', true).setMeta('uiEvent', 'paste').scrollIntoView()));
  return true;
}

const $in = (s: EditorState, t: PMNode['type']) => {
  const { $from } = s.selection;
  for (let d = $from.depth; d; d--) if ($from.node(d).type === t) return true;
  return false;
};
/** What a cut or copy takes when it is more, or less, than the selection itself. */
function special(
  s: EditorState,
  triple: boolean,
  cut: boolean,
  clip = false,
): { slice: Slice; cut: () => Transaction | null } | null {
  const p = picked(s);
  if (p) {
    const f = figHere(s)!,
      im = picsOf(f.node)[p.i];
    let tr: Transaction | null = null;
    return {
      slice: new Slice(
        Fragment.from(
          N.figure.create(
            { id: '', wide: f.node.attrs.wide, images: [{ ...im, width: 1, sub: '' }] },
            N.caption.create(null, im.sub ? schema.text(im.sub) : null),
          ),
        ),
        0,
        0,
      ),
      cut: () => {
        removePic(p.i)(s, (t) => {
          tr = t;
        });
        return tr;
      },
    };
  }
  const w = across(s);
  if (w) return w;
  const b = blocksOf(s);
  if (
    !b ||
    !(
      b.list?.type === N.bibliography ||
      (triple && cut) ||
      (clip && !b.list && b.slice.content.childCount > 1 && b.slice.content.firstChild!.type === N.heading)
    )
  )
    return null;
  const [from, to] = b.range;
  return {
    slice: b.slice,
    cut: () => {
      const $p = s.doc.resolve(from);
      if ($p.parent.type === N.bibliography && $p.start() === from && $p.end() === to) {
        const tr = s.tr.replaceWith(from, to, N.bibitem.create({ id: newId('ref') }));
        return tr.setSelection(TextSelection.create(tr.doc, from + 1));
      }
      const all = $p.start() === from && $p.end() === to;
      return $p.depth && all && $p.parent.type !== N.bibliography
        ? s.tr.delete(from - 1, to + 1)
        : s.tr.delete(from, to);
    },
  };
}
/** The last paragraph taken by three clicks. As in Word it includes the end of the paragraph. */
let three: { doc: PMNode; from: number; to: number } | null = null;
const tripled = (s: EditorState) =>
  !!three && three.doc === s.doc && three.from === s.selection.from && three.to === s.selection.to;

/** A table or figure pasted at the end of the text leaves the cursor in the references. It gets a paragraph of its own there. */
const behind = new Plugin({
  appendTransaction(trs, old, s) {
    if (!trs.some((t) => t.docChanged && (t.getMeta('paste') || t.getMeta('uiEvent') === 'paste'))) return null;
    const past = (d: PMNode, k: number) => {
        let b = -1;
        d.forEach((n, _p, i) => {
          if (n.type === N.bibliography) b = i;
        });
        return b >= 0 && k >= b ? b : -1;
      },
      a = old.selection.$from,
      b = s.selection.$from;
    if (trs.some((t) => t.getMeta('untracked') || t.getMeta('history$'))) return null;
    if (
      b.depth > 1 &&
      b.node(1).type === N.table_block &&
      !$in(old, N.table) &&
      a.node(1)?.type !== N.table_block &&
      !old.doc.children.includes(b.node(1))
    ) {
      const p = b.after(1),
        next = s.doc.nodeAt(p),
        tr = s.tr;
      if (!next?.isTextblock) tr.insert(p, N.paragraph.create());
      return tr.setSelection(TextSelection.create(tr.doc, p + 1));
    }
    if (past(old.doc, a.index(0)) >= 0 || past(s.doc, b.index(0)) < 0) return null;
    const { at } = bibOf(s.doc),
      n = s.doc.resolve(at).nodeBefore,
      tr = s.tr;
    if (!n || (n.type === N.paragraph && n.content.size)) return null;
    if (n.type !== N.paragraph) tr.insert(at, N.paragraph.create());
    return tr.setSelection(TextSelection.create(tr.doc, n.type === N.paragraph ? at - 1 : at + 1));
  },
});
export const clipboards = () => [clipboard(), behind];
const clipboard = () =>
  new Plugin<Pick | null>({
    key: pickKey,
    state: {
      init: () => null,
      apply: (tr, v) => {
        const m = tr.getMeta(pickKey) as Pick | undefined;
        return m ?? (tr.docChanged || tr.selectionSet ? null : v);
      },
    },
    appendTransaction(trs, _o, s) {
      if (
        !brought?.add.length ||
        !trs.some((t) => t.getMeta('paste') || t.getMeta('uiEvent') === 'paste' || t.getMeta('uiEvent') === 'drop')
      )
        return null;
      const cited = citesIn(s.doc),
        add = brought.add.filter((b) => cited.has(b.attrs.id));
      brought = null;
      if (!add.length) return null;
      const { at, node } = bibOf(s.doc);
      const tr = s.tr.insert(at + node.nodeSize - 1, add);
      if (isTracking(s)) asNew(tr, at + node.nodeSize - 1, tr.doc.resolve(at + 1).end());
      return tr;
    },
    props: {
      decorations(s) {
        const p = picked(s);
        return p
          ? DecorationSet.create(s.doc, [
              Decoration.node(p.pos, p.pos + s.doc.nodeAt(p.pos)!.nodeSize, { class: `picked pick${p.i}` }),
            ])
          : null;
      },
      handleDOMEvents: {
        mousedown(v, e) {
          if (e.detail < 3) three = null;
          const el = (e.target as Element).closest?.('.pic'),
            fig = el?.closest('.fig');
          if (!el || !fig || (e.target as Element).classList.contains('grip')) return false;
          const pos = v.posAtDOM(fig, 0) - 1,
            i = [...el.parentElement!.children].indexOf(el);
          if (v.state.doc.nodeAt(pos)?.type === N.figure && picsOf(v.state.doc.nodeAt(pos)!).length > 1)
            setTimeout(() => {
              if (v.state.doc.nodeAt(pos)?.type === N.figure)
                v.dispatch(pick(v.state.tr.setSelection(NodeSelection.create(v.state.doc, pos)), pos, i));
            });
          return false;
        },
        mouseup(v, e) {
          if (e.detail === 3)
            setTimeout(() => {
              const s = v.state;
              if (s.selection instanceof TextSelection && blocksOf(s))
                three = { doc: s.doc, from: s.selection.from, to: s.selection.to };
            });
          return false;
        },
        copy: (v, e) => take(v, e, false),
        cut: (v, e) => take(v, e, true),
      },
      handleKeyDown(v, e) {
        if (e.ctrlKey || e.metaKey || e.altKey) return false;
        const p = picked(v.state),
          go = (tr: Transaction | null) => {
            if (tr) v.dispatch(closeHistory(tr.scrollIntoView()));
            return !!tr;
          };
        if (e.key === 'Delete' || e.key === 'Backspace') {
          const s = v.state;
          if (
            [s.selection.$from, s.selection.$to].some(($p) => $p.node(1)?.type === N.nomenclature) &&
            !(s.selection instanceof AllSelection)
          )
            return false;
          const x = special(v.state, tripled(v.state), true);
          return x ? go(x.cut()) : false;
        }
        if (p && e.shiftKey && /^Arrow(Left|Right|Up|Down)$/.test(e.key)) {
          const back = /Left|Up/.test(e.key),
            tr = movePic(v.state, p.pos, p.i, back ? p.i - 1 : p.i + 2);
          return tr ? go(pick(tr, p.pos, p.i + (back ? -1 : 1))) : true;
        }
        return false;
      },
    },
  });
function take(v: EditorView, e: ClipboardEvent, cut: boolean): boolean {
  lately = null;
  prior = cut ? v.state : null;
  // After cells are cut the cursor waits in the first of them, so that they come back where they were.
  const cells = v.state.selection;
  if (cut && cells instanceof CellSelection) {
    const first = Math.min(...cells.ranges.map((r) => r.$from.pos));
    setTimeout(() => {
      if (v.state.selection instanceof CellSelection || $in(v.state, N.table))
        v.dispatch(
          v.state.tr.setSelection(TextSelection.near(v.state.doc.resolve(Math.min(first, v.state.doc.content.size)))),
        );
    });
    return false;
  }
  const x =
    v.hasFocus() || v.dom.contains(document.activeElement) ? special(v.state, tripled(v.state), cut, true) : null;
  if (!e.clipboardData) return false;
  if (!x) {
    const s = v.state,
      w = takeWords(s);
    if (!w || !cut || w[1] - w[0] === s.selection.to - s.selection.from) return false;
    const { dom, text } = v.serializeForClipboard(s.selection.content());
    e.preventDefault();
    e.clipboardData.clearData();
    e.clipboardData.setData('text/html', dom.innerHTML);
    e.clipboardData.setData('text/plain', text);
    v.dispatch(
      closeHistory(
        s.tr
          .delete(...w)
          .setMeta('uiEvent', 'cut')
          .scrollIntoView(),
      ),
    );
    return true;
  }
  const { dom, text } = v.serializeForClipboard(x.slice);
  e.preventDefault();
  e.clipboardData.clearData();
  e.clipboardData.setData('text/html', dom.innerHTML);
  e.clipboardData.setData('text/plain', text);
  if (cut) {
    const tr = x.cut();
    if (tr) v.dispatch(closeHistory(tr.setMeta('uiEvent', 'cut').scrollIntoView()));
  }
  return true;
}

/** Puts a pasted slice where it can stand. False: the usual way is right. */
export function fitPaste(v: EditorView, slice: Slice): boolean {
  const s = v.state,
    { $from, $to } = s.selection;
  const kids = slice.content.content;
  if (!kids.length) return false;
  const done = (tr: Transaction) => {
    v.dispatch(closeHistory(tr.setMeta('paste', true).setMeta('uiEvent', 'paste').scrollIntoView()));
    return true;
  };
  const w = putWords(s, slice);
  if (w) return done(s.tr.replaceWith(s.selection.from, s.selection.to, w));
  if (kids.length > 1 && kids.some((n) => isFront(n) || n.type === N.bibliography || n.type === N.biography))
    return place(v, kids);
  if (kids.every((n) => n.type === N.bibitem) || (kids.length === 1 && kids[0].type === N.bibliography)) {
    const items = kids[0].type === N.bibliography ? kids[0].content.content : kids;
    if (slice.openStart && items.length === 1) return false;
    if ($from.parent.type === N.bibitem && $from.sameParent($to)) {
      const empty = !$from.parent.content.size,
        a = empty || (!$from.parentOffset && !$to.parentOffset) ? $from.before() : $from.after(),
        tr = empty ? s.tr.replaceWith($from.before(), $from.after(), items) : s.tr.insert(a, items);
      return done(
        tr.setSelection(TextSelection.near(tr.doc.resolve(a + items.reduce((t, n) => t + n.nodeSize, 0)), -1)),
      );
    }
    return (v.pasteText(items.map((n) => n.textContent).join('\n\n')), true);
  }
  // Whole blocks at the edge of a paragraph or heading stand beside it and leave it as it is.
  if (
    !slice.openStart &&
    !slice.openEnd &&
    s.selection.empty &&
    $from.depth === 1 &&
    $from.parent.content.size &&
    kids.every(isBody) &&
    $from.parent.type.isInGroup('block')
  ) {
    const at = !$from.parentOffset
      ? $from.before()
      : $from.parentOffset === $from.parent.content.size
        ? $from.after()
        : -1;
    if (at >= 0) {
      const tr = s.tr.insert(at, slice.content);
      return done(tr.setSelection(TextSelection.near(tr.doc.resolve(at + slice.content.size), -1)));
    }
  }
  let blocks = false,
    rows = false;
  slice.content.descendants((n) => {
    if ([N.figure, N.table_block, N.nomenclature, N.equation, N.raw_block].includes(n.type)) blocks = true;
    if (!blocks && (n.type === N.table || n.type === N.table_row)) rows = true;
    return !blocks && !n.isTextblock;
  });
  if (rows && !blocks) return false;
  // The first-page footnote can't run on to the next page, so a long passage belongs in the text.
  if ($from.node(1)?.type === N.thanks && kids.length > 8) blocks = true;
  // Where only text belongs: a caption, a cell, the title and the other parts in front.
  let d = $from.depth;
  while (
    d > 0 &&
    $from.node(d).type !== N.table_cell &&
    $from.node(d).type !== N.table_header &&
    $from.node(d).type !== N.caption &&
    !(d === 1 && !$from.node(1).type.isInGroup('block'))
  )
    d--;
  if (!d) return false;
  if ($from.node(1).type === N.nomenclature) {
    let stay = kids.length < 2 && kids[0].type === N.nomenclature;
    if (!stay) {
      stay = true;
      slice.content.descendants((n) => {
        if (
          [N.figure, N.equation, N.raw_block, N.nomenclature].includes(n.type) ||
          (n.type === N.table_block && n.firstChild!.content.size)
        )
          stay = false;
        return stay;
      });
    }
    if (stay) return false;
  }
  const here = $from.node(d),
    top = $from.node(1);
  const flat = () => {
    const o: PMNode[] = [];
    slice.content.descendants((n) => {
      if (!n.isTextblock) return true;
      o.push(N.paragraph.create(null, n.content));
      return false;
    });
    return o;
  };
  if (!blocks) {
    if (
      (here.type !== N.table_cell && here.type !== N.table_header) ||
      kids.every((n) => n.isInline || n.type === N.paragraph)
    )
      return false;
    const f = flat();
    return f.length
      ? done(s.tr.replaceSelection(new Slice(Fragment.fromArray(f), slice.openStart ? 1 : 0, slice.openEnd ? 1 : 0)))
      : false;
  }
  if (kids.length === 1 && slice.openStart) return false;
  let at = $from.after(1);
  if (!top.type.isInGroup('block')) {
    let i = 0;
    at = 0;
    const b = bibOf(s.doc).at;
    s.doc.forEach((_n, p) => {
      if (i++ === 5) at = p;
    });
    if ($from.pos > b) at = b;
  }
  // Text that was cut in its middle stands as a paragraph of its own.
  const tr = s.tr.insert(at, slice.content);
  try {
    tr.doc.check();
  } catch {
    return false;
  }
  return done(tr.setSelection(TextSelection.near(tr.doc.resolve(at + slice.content.size), -1)));
}
