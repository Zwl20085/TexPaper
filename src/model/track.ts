import { Fragment, type Mark, type Node as PMNode, Slice } from 'prosemirror-model';
import {
  type Command,
  type EditorState,
  NodeSelection,
  Plugin,
  PluginKey,
  TextSelection,
  type Transaction,
} from 'prosemirror-state';
import { Mapping, ReplaceAroundStep, ReplaceStep, type Step, StepMap, Transform } from 'prosemirror-transform';
import { Decoration, DecorationSet } from 'prosemirror-view';
import { isFinal, leftOut } from './final';
import { layoutOf, slim } from './layout';
import { authorHue, COPY, newId, schema, type Change } from './schema';

const M = schema.marks,
  BLOCKS = new Set(['equation', 'figure', 'table_block', 'nomenclature', 'raw_block']),
  ENDS = new Set(['paragraph', 'heading']);
export const author = {
  get name() {
    return localStorage.getItem('author') || '';
  },
  set name(v: string) {
    localStorage.setItem('author', v.trim());
  },
};
/** Nobody is asked for a name: the desktop app knows it, and elsewhere it is “Author” until it is changed in Review. */
export const me = () => author.name || (window as unknown as { desktop?: { user?: string } }).desktop?.user || 'Author';
export const isTracking = (s: EditorState) => layoutOf(s.doc).track;
export const setLayout = (s: EditorState, l: object) =>
  s.tr
    .setDocAttribute('layout', slim({ ...layoutOf(s.doc), ...l }))
    .setMeta('addToHistory', false)
    .setMeta('untracked', true);

const now = () => new Date(Math.floor(Date.now() / 60000) * 60000).toISOString().replace('.000Z', 'Z');
/** Words typed in one go share one mark, so the text is not cut up by the minute. */
function stamp(doc: PMNode, pos: number, kind: 'ins' | 'del'): Change {
  const $p = doc.resolve(Math.min(pos, doc.content.size));
  for (const n of [$p.nodeBefore, $p.nodeAfter]) {
    const m = n?.marks.find((x) => x.type.name === kind);
    if (m && m.attrs.author === me() && Date.now() - Date.parse(m.attrs.date) < 36e5)
      return { kind, author: m.attrs.author, date: m.attrs.date };
  }
  return { kind, author: me(), date: now() };
}
const markOf = (c: Change) => M[c.kind].create({ author: c.author, date: c.date });
const mine = (marks: readonly Mark[]) => marks.some((m) => m.type === M.ins && m.attrs.author === me());
const minePos = (n: PMNode) => n.attrs.tc?.kind === 'ins' && n.attrs.tc.author === me();
/** The spot where the next text block starts, when it can be joined to the one ending at `end`. */
export function nextText(doc: PMNode, end: number): number {
  let $p = doc.resolve(end);
  while ($p.depth && $p.pos === $p.end()) $p = doc.resolve($p.after());
  let p = $p.pos,
    n = $p.nodeAfter;
  while (n && !n.isTextblock && n.firstChild && /list/.test(n.type.name)) {
    p++;
    n = n.firstChild;
  }
  return n?.isTextblock && ENDS.has(n.type.name) ? p + 1 : -1;
}
/** Joins the block that contains `inside` with the text after it, or removes it when nothing is left. */
function dropEnd(tr: Transform, pos: number) {
  const n = tr.doc.nodeAt(pos);
  if (!n) return;
  const end = pos + n.nodeSize - 1,
    next = nextText(tr.doc, end + 1);
  if (!n.content.size) {
    const $p = tr.doc.resolve(pos);
    if ($p.parent.childCount > 1) tr.delete(pos, end + 1);
    else if ($p.parent.type.name === 'list_item') {
      const list = $p.node(-1);
      if (list.childCount > 1) tr.delete($p.before(), $p.after());
      else tr.delete($p.before(-1), $p.after(-1));
    }
    return;
  }
  if (next <= 0) return void tr.setNodeAttribute(pos, 'tc', null);
  {
    const other = tr.doc.resolve(next).parent.attrs.tc;
    tr.delete(end, next);
    if (tr.doc.nodeAt(pos)) tr.setNodeAttribute(pos, 'tc', other ?? null);
  }
}

/** The end of the last paragraph in a cell always stays, so it carries no change. */
const lastInCell = (doc: PMNode, p: number) => {
  const $p = doc.resolve(p);
  return /^table_(cell|header)$/.test($p.parent.type.name) && $p.index() === $p.parent.childCount - 1;
};

/** Marks a range as deleted instead of removing it. The author's own insertions really go. */
function strike(tr: Transform, from: number, to: number) {
  const ops: [number, () => void][] = [];
  const c = stamp(tr.doc, from, 'del'),
    m = markOf(c);
  tr.doc.nodesBetween(from, to, (n, p) => {
    const end = p + n.nodeSize;
    if (n.isInline) {
      const a = Math.max(from, p),
        b = Math.min(to, end);
      if (mine(n.marks))
        ops.push([
          a,
          () => {
            tr.delete(a, b);
          },
        ]);
      else if (!n.marks.some((x) => x.type === M.del))
        ops.push([
          a,
          () => {
            tr.addMark(a, b, m);
          },
        ]);
      return false;
    }
    if (BLOCKS.has(n.type.name) && p >= from && end <= to) {
      if (minePos(n))
        ops.push([
          p,
          () => {
            tr.delete(p, end);
          },
        ]);
      else if (n.attrs.tc?.kind !== 'del')
        ops.push([
          p,
          () => {
            tr.setNodeAttribute(p, 'tc', n.attrs.tc ? { ...c, was: n.attrs.tc } : c);
          },
        ]);
      return false;
    }
    if (n.type.name === 'table_row' && p >= from && end <= to) {
      if (minePos(n)) {
        ops.push([
          p,
          () => {
            tr.delete(p, end);
          },
        ]);
        return false;
      }
      if (n.attrs.tc?.kind !== 'del')
        ops.push([
          p,
          () => {
            tr.setNodeAttribute(p, 'tc', n.attrs.tc ? { ...c, was: n.attrs.tc } : c);
          },
        ]);
    }
    if (ENDS.has(n.type.name) && end - 1 >= from && end <= to && !lastInCell(tr.doc, p)) {
      if (minePos(n) && p + 1 >= from && n.content.size) {
        let every = true;
        n.forEach((x) => {
          every &&= mine(x.marks);
        });
        if (every) {
          ops.push([
            end - 1,
            () => {
              tr.delete(p + 1, end - 1);
              dropEnd(tr, p);
            },
          ]);
          return false;
        }
      }
      if (minePos(n)) ops.push([end - 1, () => dropEnd(tr, p)]);
      else if (n.attrs.tc?.kind !== 'del')
        ops.push([
          end - 1,
          () => {
            tr.setNodeAttribute(p, 'tc', n.attrs.tc ? { ...c, was: n.attrs.tc } : c);
          },
        ]);
    }
    return true;
  });
  // From the back, so earlier positions stay valid.
  ops.sort((a, b) => b[0] - a[0]).forEach(([, f]) => f());
}
/** Marks whole references as inserted. */
export function asNew(tr: Transform, from: number, to: number) {
  tr.addMark(from, to, markOf(stamp(tr.doc, from, 'ins')));
}
function markNew(tr: Transform, from: number, to: number) {
  const c = stamp(tr.doc, from, 'ins'),
    m = markOf(c);
  tr.doc.nodesBetween(from, to, (n, p) => {
    const end = p + n.nodeSize;
    if (n.isInline) return false;
    if (BLOCKS.has(n.type.name) && p >= from && end <= to) {
      tr.setNodeAttribute(p, 'tc', c);
      return false;
    }
    if (n.type.name === 'table_row' && p >= from && end <= to) tr.setNodeAttribute(p, 'tc', c);
    if (/^table_(cell|header)$/.test(n.type.name)) return true;
    if (ENDS.has(n.type.name) && end - 1 >= from && end <= to && end - 1 < to && !lastInCell(tr.doc, p))
      tr.setNodeAttribute(p, 'tc', c);
    return true;
  });
  tr.addMark(from, to, m);
  tr.removeMark(from, to, M.del);
}

/** Rewrites an edit so that it is recorded as insertions and deletions. */
export function tracked(tr: Transaction, state: EditorState): Transaction {
  if (!tr.docChanged || tr.getMeta('untracked') || tr.getMeta('history$') || tr.getMeta('addToHistory') === false)
    return tr;
  if (!isTracking(state)) {
    keepEnds(tr);
    return tr;
  }
  if (quiet(tr)) return tr;
  const count = tr.steps.length;
  keepEnds(tr);
  const steps = tr.steps.slice(0, count);
  if (inOne(tr)) return record(tr, state, steps);
  const refs = inRefs(tr, state);
  if (refs) return refs;
  // Everything beyond one paragraph is checked: undoing the record has to give back the old paper, keeping it the new one.
  const oldText = flat(state.doc),
    newText = flat(tr.doc);
  if (
    oldText === newText &&
    !steps.some((s, i) => s instanceof ReplaceStep && itemJoin(tr.docs[i], s) >= 0) &&
    flat(settled(tr.doc, false)) === flat(settled(state.doc, false))
  ) {
    tr.setMeta('unrecorded', true);
    return tr;
  }
  let out: Transaction | null = null;
  try {
    out = record(tr, state, steps);
    out.doc.check();
  } catch {
    out = null;
  }
  if (
    out &&
    ((oldText === newText && flat(settled(out.doc, false)) === flat(settled(state.doc, false))) ||
      (shape(settled(out.doc, false)) === shape(settled(state.doc, false)) &&
        flat(settled(out.doc, true)) === flat(settled(tr.doc, true))))
  )
    return out;
  return whole(tr, state) ?? out ?? tr;
}
/** An edit of several references: each one is compared with what it was. Entries that go are struck and stay in the list, new ones stand where they were put. */
function inRefs(tr: Transaction, state: EditorState): Transaction | null {
  const O = state.doc,
    R = tr.doc,
    find = (d: PMNode) => {
      let k = -1,
        at = 0;
      d.forEach((n, o, i) => {
        if (n.type.name === 'bibliography') {
          k = i;
          at = o;
        }
      });
      return [k, at];
    };
  const [k, at] = find(O),
    [kR, atR] = find(R);
  if (k < 0 || kR < 0 || O.child(k).eq(R.child(kR))) return null;
  const olds = O.child(k).content.content,
    news = [...R.child(kR).content.content];
  if (news.length === 1 && !news[0].content.size && olds.length && !olds.some((o) => o.attrs.id === news[0].attrs.id))
    news.length = 0;
  // The text in front changed as well: that part is recorded on its own. A citation that brings its reference along only adds one.
  let body = state.tr;
  const rest = (d: PMNode, p: number, i: number) => d.slice(p + d.child(i).nodeSize).content;
  if (!rest(O, at, k).eq(rest(R, atR, kR))) return null;
  if (!O.slice(0, at).content.eq(R.slice(0, atR).content)) {
    if (olds.every((o) => news.some((n) => n.eq(o)))) return null;
    const t = state.tr.replaceWith(0, at, R.slice(0, atR).content);
    if (tr.selection.head < atR) t.setSelection(TextSelection.near(t.doc.resolve(tr.selection.head), -1));
    const w = whole(t, state);
    if (!w) return null;
    body = w;
  }
  if (olds.length === news.length && olds.every((x) => news.some((y) => y.eq(x)))) return null; // Only their order.
  const del = markOf(stamp(O, at, 'del')),
    ins = markOf(stamp(O, at, 'ins')),
    isDel = (n: PMNode) => n.marks.some((m) => m.type === M.del),
    each = (f: Fragment, g: (n: PMNode) => PMNode | null) => {
      const o: PMNode[] = [];
      f.forEach((n) => {
        const x = g(n);
        if (x) o.push(x);
      });
      return Fragment.from(o);
    };
  const struck = (f: Fragment) => each(f, (n) => (isDel(n) ? n : mine(n.marks) ? null : n.mark(del.addToSet(n.marks)))),
    fresh = (f: Fragment) =>
      each(f, (n) => (isDel(n) ? null : n.mark(ins.addToSet(n.marks.filter((m) => m.type !== M.ins)))));
  const pair = new Map<PMNode, PMNode>(),
    used = new Set<number>();
  olds.forEach((o) => {
    let j = news.findIndex((n, i) => !used.has(i) && n.eq(o));
    if (j < 0)
      j = news.findIndex((n, i) => !used.has(i) && n.attrs.id === o.attrs.id && !olds.some((q) => q !== o && q.eq(n)));
    if (j >= 0) {
      used.add(j);
      pair.set(o, news[j]);
    }
  });
  const items: PMNode[] = [],
    place = new Map<PMNode, number>(),
    { $head } = tr.selection,
    here = $head.depth >= 2 && $head.node(1).type.name === 'bibliography' ? $head.index(1) : -1;
  let caret: [number, number] | null = null;
  news.forEach((n, i) => {
    const o = [...pair].find(([, y]) => y === n)?.[0],
      off = i === here ? $head.parentOffset : -1;
    let out: PMNode,
      c = off;
    if (o && o.eq(n)) out = n;
    else if (o) {
      const A = o.content,
        B = n.content,
        s = A.findDiffStart(B) ?? Math.min(A.size, B.size);
      let { a, b } = A.findDiffEnd(B as never) ?? { a: A.size, b: B.size };
      const d = s - Math.min(a, b);
      if (d > 0) {
        a += d;
        b += d;
      }
      const was = struck(A.cut(s, a)),
        now = fresh(B.cut(s, b));
      out = n.copy(A.cut(0, s).append(was).append(now).append(B.cut(b)));
      if (off > s) c = off <= b ? s + was.size + fresh(B.cut(s, off)).size : out.content.size - (B.size - off);
    } else {
      // A copy of an entry that is struck takes its place once that one has gone for good.
      const twin = olds.find((q) => q.attrs.id === n.attrs.id),
        id = !twin
          ? n.attrs.id
          : pair.has(twin) && !twin.children.every(isDel)
            ? newId('ref')
            : `${String(twin.attrs.id).replace(COPY, '')}-mv${newId('').slice(1)}`;
      out = n.type.create({ ...n.attrs, id }, fresh(n.content));
      if (off > 0) c = fresh(n.content.cut(0, off)).size;
    }
    if (o) place.set(o, items.length);
    if (c >= 0) caret = [items.length, c];
    items.push(out);
  });
  // What went stays after the entry that it followed.
  olds.forEach((o, i) => {
    if (pair.has(o)) return;
    const c = struck(o.content);
    if (!c.size) return;
    const after = i && place.has(olds[i - 1]) ? place.get(olds[i - 1])! + 1 : 0;
    items.splice(after, 0, o.copy(c));
    for (const [q, x] of place) if (x >= after) place.set(q, x + 1);
    if (caret && caret[0] >= after) caret[0]++;
    place.set(o, after);
  });
  const moved = body.docChanged,
    kept = body.selection,
    base = find(body.doc)[1],
    out = body.replaceWith(base + 1, base + O.child(k).nodeSize - 1, Fragment.from(items));
  try {
    out.doc.check();
  } catch {
    return null;
  }
  if (shape(settled(out.doc, false)) !== shape(settled(O, false)) && news.every((n) => n.content.size)) return null;
  let pos = -1;
  if (caret) {
    pos = base + 1;
    for (let i = 0; i < caret[0]; i++) pos += items[i].nodeSize;
    pos += 1 + (caret as [number, number])[1];
  } else {
    const q = state.selection.$to,
      i = q.depth >= 2 && q.node(1) === O.child(k) ? place.get(q.node(2)) : undefined;
    if (i !== undefined && !moved) {
      pos = base + 1;
      for (let j = 0; j <= i; j++) pos += items[j].nodeSize;
      pos--;
    }
  }
  out.setSelection(
    TextSelection.near(
      out.doc.resolve(pos >= 0 ? pos : Math.min(moved ? kept.head : tr.selection.head, out.doc.content.size)),
      -1,
    ),
  );
  if (tr.scrolledIntoView) out.scrollIntoView();
  out.setTime(tr.time);
  for (const m of ['paste', 'uiEvent']) if (tr.getMeta(m) !== undefined) out.setMeta(m, tr.getMeta(m));
  return out;
}
const inOne = (tr: Transaction) =>
  tr.steps.every((s, i) => {
    if (!(s instanceof ReplaceStep) || s.slice.openStart || s.slice.openEnd || s.slice.content.firstChild?.isBlock)
      return false;
    const $a = tr.docs[i].resolve(s.from);
    return $a.parent.isTextblock && $a.sameParent(tr.docs[i].resolve(s.to));
  });
/** Splitting a paragraph copies its attributes. A struck paragraph end belongs to the second half only. A new style must not drop the change on a paragraph end. */
function keepEnds(tr: Transaction) {
  const n = tr.steps.length;
  for (let i = 0; i < n; i++) {
    const s = tr.steps[i];
    if (
      s instanceof ReplaceAroundStep &&
      s.gapFrom === s.from + 1 &&
      s.slice.content.childCount === 1 &&
      s.slice.content.firstChild!.isTextblock
    ) {
      const tc = tr.docs[i].nodeAt(s.from)?.attrs.tc,
        p = tr.mapping.slice(i).map(s.from, -1);
      if (tc && tr.doc.nodeAt(p)?.isTextblock && !tr.doc.nodeAt(p)!.attrs.tc) tr.setNodeAttribute(p, 'tc', tc);
    }
    // Paragraphs that become one by a deletion end where the last one ended, so a struck end of the first is gone.
    // Up to the end of a list that is a step around nothing, with the first paragraph as it was.
    const bare =
      s instanceof ReplaceAroundStep &&
      s.gapFrom === s.gapTo &&
      s.slice.openStart === 1 &&
      s.slice.content.childCount === 1;
    if (
      (s instanceof ReplaceStep || bare) &&
      s.to > s.from &&
      (bare || !s.slice.size || !s.slice.content.firstChild!.isBlock)
    ) {
      const $a = tr.docs[i].resolve(s.from),
        last = lastText(tr.docs[i], s.to),
        p = $a.depth ? tr.mapping.slice(i).map($a.before(), -1) : -1,
        n = p >= 0 ? tr.doc.nodeAt(p) : null;
      if (
        last &&
        last !== $a.parent &&
        ENDS.has($a.parent.type.name) &&
        n?.type === $a.parent.type &&
        $a.parent.attrs.tc &&
        n.attrs.tc &&
        !last.attrs.tc
      )
        tr.setNodeAttribute(p, 'tc', null);
    }
    if (!(s instanceof ReplaceStep) || !s.slice.openStart || !s.slice.openEnd || s.slice.content.childCount < 2)
      continue;
    const $a = tr.docs[i].resolve(s.from);
    if (!$a.parent.isTextblock || $a.parent.attrs.tc?.kind !== 'del') continue;
    const p = tr.mapping.slice(i).map($a.before(), -1);
    if (tr.doc.nodeAt(p)?.attrs.tc) tr.setNodeAttribute(p, 'tc', null);
  }
}
/** The paragraph that `pos` is in, or the last one in front of it. */
function lastText(doc: PMNode, pos: number): PMNode | null {
  const $p = doc.resolve(pos);
  let n: PMNode | null | undefined = $p.parent.isTextblock ? $p.parent : $p.nodeBefore;
  while (n && !n.isTextblock) n = n.lastChild;
  return n && ENDS.has(n.type.name) ? n : null;
}
/** With the cursor between new words and struck ones that end the block: a new block behind it, with the change recorded. Null anywhere else. */
export function pastStruck(state: EditorState, block: PMNode): Transaction | null {
  const { $from, empty } = state.selection,
    p = $from.parent,
    struck = (n: PMNode) => n.marks.some((m) => m.type === M.del),
    all = (n: PMNode) => n.children.every(struck);
  if (!isTracking(state) || !empty || $from.depth !== 1 || $from.parentOffset === p.content.size) return null;
  const rest = p.cut($from.parentOffset);
  if (!all(rest) || all(p.cut(0, $from.parentOffset))) return null;
  const at = $from.before(),
    tr = state.tr;
  if (p.attrs.tc?.kind === 'del') {
    // This block was to be joined with the end of what is struck behind it. Now it ends by itself, and that end goes too.
    let last = -1;
    state.doc.nodesBetween($from.after(), state.doc.content.size, (n, q) => {
      if (last >= 0) return false;
      if (!ENDS.has(n.type.name)) return !n.isTextblock && !BLOCKS.has(n.type.name);
      if (n.attrs.tc?.kind !== 'del') last = q;
      return false;
    });
    const n = last >= 0 ? state.doc.nodeAt(last)! : null;
    if (n?.content.size && all(n)) tr.setNodeAttribute(last, 'tc', { ...p.attrs.tc, was: n.attrs.tc ?? null });
    tr.setNodeAttribute(at, 'tc', p.attrs.tc.was ?? null);
  }
  const to = $from.after();
  tr.insert(to, block.type.create({ ...block.attrs, tc: stamp(state.doc, $from.pos, 'ins') }, block.content));
  return tr.setSelection(TextSelection.create(tr.doc, to + 1)).setMeta('untracked', true);
}
/** A step that only takes away the border between two list items: the position of the paragraph before it, or -1. */
function itemJoin(doc: PMNode, s: ReplaceStep): number {
  if (s.slice.size || s.to - s.from < 2 || holds(doc, s.from, s.to)) return -1;
  const $a = doc.resolve(s.from),
    $b = doc.resolve(s.to);
  if (
    ($a.parent.type.name !== 'list_item' &&
      $a.parent.type.name !== 'bullet_list' &&
      $a.parent.type.name !== 'ordered_list') ||
    $a.depth !== $b.depth
  )
    return -1;
  let p = s.from,
    n = $a.nodeBefore;
  while (n && !n.isTextblock && n.lastChild) {
    p--;
    n = n.lastChild;
  }
  return n && ENDS.has(n.type.name) ? p - n.nodeSize : -1;
}
const settled = (doc: PMNode, accept: boolean) => resolve(new Transform(doc), 0, doc.content.size, accept, true).doc;
/** The words, equations, pictures and cells of a paper, without its formatting. */
function flat(doc: PMNode): string {
  const o: string[] = [];
  const inl = (n: PMNode) => {
    let s = '';
    n.forEach((c) => {
      s += c.isText ? c.text : `\u0001${c.type.name}${JSON.stringify(c.attrs)}`;
    });
    return s;
  };
  doc.descendants((n) => {
    if (n.isTextblock) {
      if (n.content.size || n.type.name !== 'paragraph') o.push((ENDS.has(n.type.name) ? 'p' : n.type.name) + inl(n));
      else o.push('p');
      return false;
    }
    if (n.type.name === 'figure')
      o.push('f' + JSON.stringify((n.attrs.images as { asset: string; sub: string }[]).map((i) => [i.asset, i.sub])));
    else if (n.type.name === 'equation' || n.type.name === 'raw_block') o.push(n.type.name + n.attrs.latex);
    else if (n.type.name === 'table_row') o.push('r');
    else if (/^table_(cell|header)$/.test(n.type.name)) o.push(`c${n.attrs.colspan}.${n.attrs.rowspan}`);
    return true;
  });
  return o.join('\n');
}
const shape = (doc: PMNode) => {
  const o: string[] = [];
  doc.descendants((n) => {
    if (n.isInline) return false;
    o.push(n.type.name + (n.isTextblock ? '' : n.childCount));
    return !n.isTextblock;
  });
  return flat(doc) + o.join(' ');
};
/** The safe way for edits that cannot be told word by word: the old blocks are struck and the new ones stand after them. */
function whole(tr: Transaction, state: EditorState): Transaction | null {
  const O = state.doc,
    R = tr.doc,
    bib = (d: PMNode) => {
      let i = 0;
      d.forEach((n, _o, k) => {
        if (n.type.name === 'bibliography') i = k;
      });
      return i;
    };
  const lastO = bib(O),
    lastR = bib(R);
  let a = 0;
  const same = (x: PMNode, y: PMNode) => x === y || x.eq(y);
  while (a < lastO && a < lastR && same(O.child(a), R.child(a))) a++;
  if (a < 5) return null;
  for (let k = 0; k < 5; k++) if (!same(O.child(k), R.child(k))) return null;
  for (let k = 0; k < O.childCount - lastO; k++)
    if (lastR + k >= R.childCount || !same(O.child(lastO + k), R.child(lastR + k))) return null;
  let bo = lastO,
    br = lastR;
  while (bo > a && br > a && same(O.child(bo - 1), R.child(br - 1))) {
    bo--;
    br--;
  }
  const linked = (n: PMNode) => {
    let e: PMNode | null = n;
    while (e && !e.isTextblock) {
      if (BLOCKS.has(e.type.name)) return false;
      e = e.lastChild;
    }
    return !!e?.attrs.tc;
  };
  while (a > 5 && linked(O.child(a - 1))) a--;
  while (bo < lastO && br < lastR && ((bo > a && linked(O.child(bo - 1))) || (br > a && linked(R.child(br - 1))))) {
    bo++;
    br++;
  }
  const at = (d: PMNode, i: number) => {
    let p = 0;
    for (let k = 0; k < i; k++) p += d.child(k).nodeSize;
    return p;
  };
  const from = at(R, a),
    to = at(R, br),
    fresh = resolve(new Transform(R), from, to, true, true),
    end = fresh.mapping.map(to, 1);
  const add = fresh.doc.slice(from, end).content;
  const out = state.tr;
  const oFrom = at(O, a),
    oTo = at(O, bo);
  strike(out, oFrom, oTo);
  const put = out.mapping.map(oTo, 1);
  if (add.size) {
    out.insert(put, add);
    markNew(out, put, put + add.size);
  }
  try {
    out.doc.check();
  } catch {
    return null;
  }
  if (shape(settled(out.doc, false)) !== shape(settled(O, false))) return null;
  const h = tr.selection.head,
    pos =
      h >= from && h <= to
        ? put + Math.max(0, Math.min(add.size, fresh.mapping.map(h, -1) - from))
        : h > to
          ? out.doc.content.size - (R.content.size - h)
          : h;
  out.setSelection(TextSelection.near(out.doc.resolve(Math.max(0, Math.min(pos, out.doc.content.size)))));
  if (tr.scrolledIntoView) out.scrollIntoView();
  out.setTime(tr.time);
  for (const k of ['paste', 'uiEvent']) if (tr.getMeta(k) !== undefined) out.setMeta(k, tr.getMeta(k));
  return out;
}
function record(tr: Transaction, state: EditorState, steps: readonly Step[]): Transaction {
  const out = state.tr;
  const all = new Mapping();
  const undoMaps: StepMap[] = [];
  let caret = -1;
  const sel = state.selection;
  steps.forEach((step0, i) => {
    // Joining text across lists also moves the rest of the block; what counts is the text taken out and put in.
    const step =
      step0 instanceof ReplaceAroundStep && holds(tr.docs[i], step0.from, step0.gapFrom)
        ? new ReplaceStep(step0.from, step0.gapFrom, upTo(step0.slice, step0.insert))
        : step0;
    // Back to the old document, then forward through what has been done here; mirrors keep places inside new content.
    const map = new Mapping([...undoMaps].reverse());
    const base = map.maps.length;
    all.maps.forEach((m, k) => {
      const mi = all.getMirror(k);
      map.appendMap(m, mi === undefined ? undefined : base - 1 - mi);
    });
    void base;
    const start = out.steps.length;
    let mirror = -1;
    const before = tr.docs[i];
    if (
      step instanceof ReplaceStep &&
      (!structural(before, step) ||
        itemJoin(before, step) >= 0 ||
        before.resolve(step.from).parent.type.name === 'table')
    ) {
      const s = step;
      const a = map.map(s.from, s.from === s.to ? 1 : -1),
        b = Math.max(a, map.map(s.to, 1));
      const $a = before.resolve(s.from);
      const block = $a.depth && $a.parent.type.name === 'table' ? out.doc.resolve(a).node(-1) : null,
        join = itemJoin(before, s);
      if (join >= 0) {
        const p = map.map(join, 1),
          n = out.doc.nodeAt(p);
        if (n && !n.attrs.tc) {
          out.setNodeAttribute(p, 'tc', stamp(out.doc, p, 'del'));
          caret = -1;
        }
      } else if (block && !minePos(block) && b > a && !s.slice.size) strike(out, a, b);
      else if (block && !minePos(block) && a === b && s.slice.size && !s.slice.openStart) {
        const n1 = out.steps.length;
        out.step(new ReplaceStep(a, a, s.slice));
        mirror = n1;
        markNew(out, a, a + s.slice.size);
      } else if (
        /^(table|table_row|bibliography|doc_only)$/.test($a.parent.type.name) ||
        (a === b && s.from !== s.to)
      ) {
        const r = step.map(map);
        if (r) {
          mirror = out.steps.length;
          const put = !out.maybeStep(r).failed && $a.parent.type.name === 'bibliography' && s.from === s.to;
          // A reference that comes with its citation goes again when that is rejected.
          if (put) asNew(out, (r as ReplaceStep).from, (r as ReplaceStep).from + s.slice.size);
        }
      } else {
        let at = b,
          ahead = false;
        if (b > a) {
          const n0 = out.steps.length,
            line = out.doc.nodeAt(a),
            above = out.doc.resolve(a).nodeBefore;
          // A figure or an equation takes the place of a line made with Enter: the end of the paragraph above is the old one again.
          if (
            line?.type.name === 'paragraph' &&
            line.nodeSize === 2 &&
            b === a + 2 &&
            above?.type.name === 'paragraph' &&
            minePos(above) &&
            BLOCKS.has(s.slice.content.firstChild?.type.name ?? '')
          ) {
            out.setNodeAttribute(a - above.nodeSize, 'tc', line.attrs.tc ?? null);
            out.delete(a, b);
          } else {
            strike(out, a, b);
            // Everything up to a struck end is gone: the end of the first paragraph is the one that is left, and it must not join what follows.
            const $s = before.resolve(s.from),
              last = lastText(before, s.to),
              q =
                $s.parent.isTextblock && last && last !== $s.parent
                  ? out.mapping.slice(n0).map(out.docs[n0].resolve(a).before(), -1)
                  : -1,
              first = q >= 0 ? out.doc.nodeAt(q) : null;
            if (
              first?.type === $s.parent.type &&
              !$s.parent.attrs.tc &&
              first.attrs.tc?.kind === 'del' &&
              (last!.attrs.tc?.kind === 'del' || !before.resolve(s.to).parent.isTextblock)
            )
              out.setNodeAttribute(q, 'tc', null);
          }
          const mm = out.mapping.slice(n0);
          at = mm.map(b, 1);
          // Whole blocks and the beginning of a paragraph are gone: what is left is that paragraph, and typing goes on in it.
          const rest = !before.resolve(s.from).parent.isTextblock && ENDS.has(before.resolve(s.to).parent.type.name);
          caret = back(sel, s) && !rest ? mm.map(a, -1) : at;
          if (s.slice.size && !sameBlock(out.doc, mm.map(a, -1), at)) {
            at = mm.map(a, -1);
            ahead = true;
          }
        }
        const inItem =
          s.slice.openStart > 1 &&
          s.slice.content.firstChild!.type.name === 'list_item' &&
          out.doc.resolve(at).depth > 1 &&
          out.doc.resolve(at).node(-1).type.name === 'list_item';
        const slice = b > a && shell(s.slice.content) ? Slice.empty : inItem ? s.slice : trim(unwrap(s.slice));
        if (slice.size) {
          // Whole blocks go beside a paragraph rather than into its very end or start.
          const $at = out.doc.resolve(at);
          if (!slice.openStart && slice.content.firstChild!.isBlock && $at.parent.isTextblock) {
            if ($at.parentOffset === $at.parent.content.size) at = $at.after();
            else if (!$at.parentOffset) at = $at.before();
          }
          const size = out.doc.content.size,
            was = out.doc.resolve(at).parent.attrs.tc ?? null;
          const n1 = out.steps.length;
          const clean = slice;
          if (s.from === s.to || clean.openStart || clean.openEnd) {
            const r = out.maybeStep(new ReplaceStep(at, at, clean));
            if (r.failed) out.replace(at, at, clean);
          } else out.replace(at, at, clean);
          const got = out.doc.content.size - size;
          if (out.steps.length === n1 + 1) mirror = n1;
          markNew(out, at, at + got);
          // New words that stand before the struck paragraphs: the next letter goes on behind them.
          const typed = ahead && tr.selection.head === tr.mapping.slice(i + 1).map(s.from + s.slice.size);
          caret = typed && out.doc.resolve(at).parent.isTextblock ? at + got : -1;
          splitMark(out, at, got, was);
        }
      }
    } else {
      // A new style for a paragraph makes a new node, which has to keep the change on its end.
      const r = step.map(map);
      if (r) {
        const p =
            r instanceof ReplaceAroundStep &&
            r.gapFrom === r.from + 1 &&
            r.slice.content.childCount === 1 &&
            r.slice.content.firstChild!.isTextblock
              ? r.from
              : -1,
          tc = p >= 0 ? out.doc.nodeAt(p)?.attrs.tc : null;
        mirror = out.steps.length;
        if (out.maybeStep(r).failed) mirror = -1;
        else if (tc) out.setNodeAttribute(p, 'tc', tc);
      }
    }
    undoMaps.push(step0.getMap().invert());
    for (let k = start; k < out.steps.length; k++) all.appendMap(out.mapping.maps[k], k === mirror ? i : undefined);
  });
  const full = new Mapping([...undoMaps].reverse());
  all.maps.forEach((m, k) => {
    const mi = all.getMirror(k);
    full.appendMap(m, mi === undefined ? undefined : undoMaps.length - 1 - mi);
  });
  if (caret >= 0 && tr.selection.empty) {
    // In front of a paragraph that was struck from its beginning the cursor goes into it, not into the one before.
    const $c = out.doc.resolve(Math.min(caret, out.doc.content.size));
    let n = $c.nodeAfter;
    while (n && /list/.test(n.type.name)) n = n.firstChild;
    const ahead = !!n?.isTextblock && !!n.firstChild?.marks.some((m) => m.type === M.del);
    out.setSelection(TextSelection.near($c, back(sel, null) && !ahead ? -1 : 1));
  } else if (tr.selectionSet || out.docChanged) {
    const h = Math.min(full.map(tr.selection.head, 1), out.doc.content.size);
    if (tr.selection instanceof NodeSelection) {
      const p = Math.min(full.map(tr.selection.from, 1), out.doc.content.size);
      const n = out.doc.nodeAt(p);
      if (n && NodeSelection.isSelectable(n)) out.setSelection(NodeSelection.create(out.doc, p));
    } else
      out.setSelection(
        TextSelection.between(
          out.doc.resolve(tr.selection.empty ? h : Math.min(full.map(tr.selection.anchor, 1), out.doc.content.size)),
          out.doc.resolve(h),
        ),
      );
  }
  // Styles chosen for the next letter are kept, without the marks of tracked text around it.
  if (tr.storedMarksSet) out.setStoredMarks((tr.storedMarks ?? []).filter((m) => m.type !== M.ins && m.type !== M.del));
  for (const k of ['paste', 'uiEvent', 'composition', 'inputType'])
    if (tr.getMeta(k) !== undefined) out.setMeta(k, tr.getMeta(k));
  if (tr.scrolledIntoView) out.scrollIntoView();
  out.setTime(tr.time);
  return out;
}
const sameBlock = (doc: PMNode, a: number, b: number) => doc.resolve(a).sameParent(doc.resolve(b));
/** Backspace leaves the cursor before the struck text; Delete moves past it. */
const back = (sel: { from: number; to: number; empty: boolean; head: number }, s: ReplaceStep | null) =>
  !sel.empty || !s || sel.head >= s.to || sel.head > s.from;
/** When a paragraph is split, its old end mark moves to the last part; the ends in between are new. */
function splitMark(tr: Transform, at: number, size: number, was: Change | null) {
  const $a = tr.doc.resolve(at),
    $b = tr.doc.resolve(at + size);
  if ($a.sameParent($b) || !$b.parent.isTextblock || !ENDS.has($b.parent.type.name)) return;
  tr.setNodeAttribute($b.before(), 'tc', was);
  if ($a.parent.isTextblock && ENDS.has($a.parent.type.name))
    tr.setNodeAttribute($a.before(), 'tc', stamp(tr.doc, at, 'ins'));
}
/** Changes of structure alone, such as making a list, are applied as they are. */
/** A block put into text comes wrapped in the empty halves of the split paragraph; those halves are not new content. */
const empty = (n: PMNode) => {
  let e = !BLOCKS.has(n.type.name) && !n.isInline;
  n.descendants((x) => {
    if (x.isInline || BLOCKS.has(x.type.name)) e = false;
    return e;
  });
  return e;
};
const shell = (f: Fragment) => f.content.every(empty);
function trim(s: Slice): Slice {
  let { content: c, openStart: a, openEnd: b } = s;
  if (c.childCount < 2 || !c.content.some((n) => !empty(n))) return s;
  if (b && empty(c.lastChild!)) {
    c = c.cut(0, c.size - c.lastChild!.nodeSize);
    b = 0;
  }
  if (a && empty(c.firstChild!)) {
    c = c.cut(c.firstChild!.nodeSize);
    a = 0;
  }
  return new Slice(c, a, b);
}
/** List shells that are only open at the edge of a slice belong to the old text, not to what is put in. */
function unwrap(s: Slice): Slice {
  let { content: c, openStart: a, openEnd: b } = s;
  while (a && b && c.childCount === 1) {
    c = c.firstChild!.content;
    a--;
    b--;
  }
  if ((a < 2 && b < 2) || c.childCount < 2) return a === s.openStart ? s : new Slice(c, a, b);
  while (a > 1 && c.firstChild && !c.firstChild.isTextblock) {
    c = c.firstChild.content.append(c.cut(c.firstChild.nodeSize));
    a--;
  }
  while (b > 1 && c.lastChild && !c.lastChild.isTextblock) {
    c = c.cut(0, c.size - c.lastChild.nodeSize).append(c.lastChild.content);
    b--;
  }
  return new Slice(c, a, b);
}
const structural = (doc: PMNode, s: ReplaceStep) => !s.slice.size && !holds(doc, s.from, s.to);
function holds(doc: PMNode, from: number, to: number): boolean {
  let hit = false;
  if (to > from)
    doc.nodesBetween(from, to, (n, p) => {
      if (
        (ENDS.has(n.type.name) && p + n.nodeSize - 1 >= from && p + n.nodeSize <= to) ||
        n.isInline ||
        BLOCKS.has(n.type.name)
      )
        hit = true;
      return !hit;
    });
  return hit;
}
function upTo(s: Slice, at: number): Slice {
  const c = s.content.cut(0, at + s.openStart);
  let d = 0;
  for (let n = c.lastChild; n && !n.isLeaf && d < 8; n = n.lastChild) d++;
  return new Slice(c, Math.min(s.openStart, d), d);
}
/** Typing inside one's own insertion needs no rewriting. This also keeps Chinese and Japanese input methods undisturbed. */
function quiet(tr: Transaction): boolean {
  return tr.steps.every((s, i) => {
    if (!(s instanceof ReplaceStep)) return false;
    const d = tr.docs[i],
      $a = d.resolve(s.from);
    if (!$a.parent.isTextblock || !$a.sameParent(d.resolve(s.to)) || s.slice.openStart || s.slice.openEnd) return false;
    let ok = true;
    d.nodesBetween(s.from, s.to, (n) => {
      if (n.isInline && !mine(n.marks)) ok = false;
      return ok;
    });
    s.slice.content.forEach((n) => {
      if (!n.isInline || !mine(n.marks) || n.marks.some((m) => m.type === M.del)) ok = false;
    });
    return ok;
  });
}
/** Before an input method starts, so the letters are composed inside the insertion mark. */
export function composing(state: EditorState): Transaction | null {
  if (!isTracking(state) || !state.selection.$from.parent.inlineContent) return null;
  const { $from } = state.selection;
  const marks = state.storedMarks ?? $from.marks();
  if (mine(marks) && !marks.some((m) => m.type === M.del)) return null;
  return state.tr.setStoredMarks(
    markOf(stamp(state.doc, $from.pos, 'ins')).addToSet(marks.filter((m) => m.type !== M.del && m.type !== M.ins)),
  );
}

export interface Item {
  from: number;
  to: number;
  kind: 'ins' | 'del';
  author: string;
  date: string;
  text: string;
  what: string;
}
const NAMES: Record<string, string> = {
  equation: 'equation',
  figure: 'figure',
  table_block: 'table',
  nomenclature: 'nomenclature',
  raw_block: 'LaTeX block',
};
/** All changes in order. Neighbouring pieces by one person count as one, even across paragraphs. */
export function changes(doc: PMNode): Item[] {
  const out: Item[] = [];
  let open = false;
  const add = (from: number, to: number, c: Change, text: string, what = '') => {
    const l = out.at(-1);
    if (l && l.kind === c.kind && l.author === c.author && (l.to === from || open)) {
      l.to = to;
      l.text += text;
      l.what ||= what;
    } else out.push({ from, to, kind: c.kind, author: c.author, date: c.date, text, what });
    open = false;
  };
  doc.descendants((n, p) => {
    const end = p + n.nodeSize;
    if (n.isInline) {
      const m = n.marks.find((x) => x.type === M.del) ?? n.marks.find((x) => x.type === M.ins);
      if (m)
        add(
          p,
          end,
          { kind: m.type.name as 'ins', author: m.attrs.author, date: m.attrs.date },
          n.isText ? n.text! : n.type.name === 'inline_math' ? n.attrs.latex : '…',
        );
      else open = false;
      return false;
    }
    if (n.attrs.tc && BLOCKS.has(n.type.name)) {
      add(p, end, n.attrs.tc, '', NAMES[n.type.name]);
      return false;
    }
    if (n.attrs.tc && n.type.name === 'table_row') {
      add(p, end, n.attrs.tc, '', 'table row');
      return false;
    }
    if (n.isTextblock) {
      n.descendants((c, o) => {
        const m = c.marks.find((x) => x.type === M.del) ?? c.marks.find((x) => x.type === M.ins);
        if (m)
          add(
            p + 1 + o,
            p + 1 + o + c.nodeSize,
            { kind: m.type.name as 'ins', author: m.attrs.author, date: m.attrs.date },
            c.isText ? c.text! : c.type.name === 'inline_math' ? c.attrs.latex : '…',
          );
        else open = false;
        return false;
      });
      if (n.attrs.tc) {
        add(end - 1, end, n.attrs.tc, '¶', 'paragraph');
        open = true;
      } else open = false;
      return false;
    }
    return true;
  });
  return out;
}
/** A list that a block had cut in two becomes one again. */
function heal(tr: Transform, p: number) {
  const $p = tr.doc.resolve(p),
    a = $p.nodeBefore,
    b = $p.nodeAfter;
  if (a && b && a.type === b.type && /_list$/.test(a.type.name)) tr.join(p);
}
/** Accepts or rejects everything tracked between two places. */
export const settle = (state: EditorState, from: number, to: number, accept: boolean, all = false): Transaction =>
  resolve(state.tr, from, to, accept, all).setMeta('untracked', true).scrollIntoView();
function resolve<T extends Transform>(tr: T, from: number, to: number, accept: boolean, all: boolean): T {
  const ops: [number, () => void][] = [];
  const gone = (k: string) => (k === 'ins') !== accept,
    out = (c: Change) => gone(c.kind) || (all && !accept && !!c.was),
    left = (c: Change) => (all ? null : (c.was ?? null));
  const drops = (n: PMNode) => {
    const del = n.marks.find((m) => m.type === M.del),
      ins = n.marks.find((m) => m.type === M.ins);
    return all ? (!!del && accept) || (!!ins && !accept) : !!(del ?? ins) && gone((del ?? ins)!.type.name);
  };
  tr.doc.nodesBetween(from, to, (n, p, parent) => {
    const end = p + n.nodeSize;
    if (n.type.name === 'table_row' && n.attrs.tc && p >= from && end <= to) {
      if (out(n.attrs.tc)) {
        ops.push([
          p,
          () => {
            const $p = tr.doc.resolve(p);
            if ($p.parent.childCount > 1) tr.delete(p, end);
            else tr.delete($p.before(-1), $p.after(-1));
          },
        ]);
        return false;
      }
      ops.push([
        p,
        () => {
          tr.setNodeAttribute(p, 'tc', left(n.attrs.tc));
        },
      ]);
    }
    if (n.isInline) {
      const del = n.marks.find((m) => m.type === M.del),
        ins = n.marks.find((m) => m.type === M.ins);
      if (!del && !ins) return false;
      const a = Math.max(from, p),
        b = Math.min(to, end);
      if (a >= b) return false;
      const top = del ?? ins!;
      const drop = drops(n);
      ops.push([
        a,
        () => {
          if (drop) tr.delete(a, b);
          else for (const m of all ? [del, ins] : [top]) if (m) tr.removeMark(a, b, m);
        },
      ]);
      return false;
    }
    const c = n.attrs.tc as Change | null;
    if (c && BLOCKS.has(n.type.name) && p >= from && end <= to) {
      ops.push([
        p,
        () => {
          if (out(c)) {
            tr.delete(p, end);
            heal(tr, p);
          } else tr.setNodeAttribute(p, 'tc', left(c));
        },
      ]);
      return !out(c);
    }
    // A paragraph that goes as a whole leaves the next one as it is.
    if (c && ENDS.has(n.type.name) && p + 1 >= from && end <= to && out(c) && n.content.size) {
      let every = true;
      n.forEach((x) => {
        every &&= drops(x);
      });
      if (every && !/^table_/.test(parent?.type.name ?? '')) {
        ops.push([
          end - 1,
          () => {
            tr.delete(p + 1, end - 1);
            dropEnd(tr, p);
          },
        ]);
        return false;
      }
    }
    if (c && ENDS.has(n.type.name) && end - 1 >= from && end <= to)
      ops.push([
        end - 1,
        () => {
          if (out(c)) dropEnd(tr, p);
          else tr.setNodeAttribute(p, 'tc', left(c));
        },
      ]);
    if (n.type.name === 'bibitem')
      ops.push([
        p,
        () => {
          const x = tr.doc.nodeAt(p);
          if (x && !x.content.size && (n.content.size || (all && tr.doc.resolve(p).parent.childCount > 1)))
            tr.delete(p, p + x.nodeSize);
        },
      ]);
    return true;
  });
  ops.sort((a, b) => b[0] - a[0]).forEach(([, f]) => f());
  return tr;
}
export function current(state: EditorState): Item | null {
  const { from, to } = state.selection;
  const l = changes(state.doc);
  return l.find((c) => (from === to ? c.from <= from && c.to >= to : c.from < to && c.to > from)) ?? null;
}
export const goChange =
  (d: 1 | -1): Command =>
  (state, dispatch) => {
    const l = changes(state.doc);
    if (!l.length) return false;
    const { from, to } = state.selection;
    const c =
      d > 0
        ? (l.find((x) => x.from >= to && !(x.from === from && x.to === to)) ?? l[0])
        : (l.findLast((x) => x.to <= from) ?? l.at(-1)!);
    dispatch?.(
      state.tr
        .setSelection(
          state.doc.nodeAt(c.from) && BLOCKS.has(state.doc.nodeAt(c.from)!.type.name)
            ? NodeSelection.create(state.doc, c.from)
            : TextSelection.between(state.doc.resolve(c.from), state.doc.resolve(c.to)),
        )
        .scrollIntoView(),
    );
    return true;
  };
/** Accept or reject the selected change, then move on to the next one, as Word does. */
export const decide =
  (accept: boolean): Command =>
  (state, dispatch, view) => {
    const { from, to, empty } = state.selection;
    const c = current(state);
    if (!c) return goChange(1)(state, dispatch);
    const many = !empty && (from < c.from || to > c.to);
    if (!dispatch) return true;
    dispatch(many ? settle(state, from, to, accept) : settle(state, c.from, c.to, accept));
    if (view && !many) goChange(1)(view.state, dispatch);
    return true;
  };
export const decideAll =
  (accept: boolean): Command =>
  (state, dispatch) => {
    if (!changes(state.doc).length) return false;
    dispatch?.(settle(state, 0, state.doc.content.size, accept, true));
    return true;
  };
/** Pasted text starts without somebody's old change marks; struck text does not come along. */
export function cleanSlice(s: Slice): Slice {
  const fix = (f: Fragment): Fragment => {
    const o: PMNode[] = [];
    f.forEach((n) => {
      if (n.marks.some((m) => m.type === M.del)) return;
      const k = n.isText ? n : n.copy(fix(n.content));
      const t = n.attrs.tc && !n.isText ? n.type.create({ ...n.attrs, tc: null }, k.content, n.marks) : k;
      o.push(t.mark(t.marks.filter((m) => m.type !== M.ins)));
    });
    return Fragment.fromArray(o);
  };
  let any = false;
  s.content.descendants((n) => {
    if (n.attrs.tc || n.marks.some((m) => m.type === M.ins || m.type === M.del)) any = true;
    return !any;
  });
  return any ? new Slice(fix(s.content), s.openStart, s.openEnd) : s;
}

export const trackKey = new PluginKey<DecorationSet>('track');
/** A bar in the margin and a pilcrow at changed paragraph ends. */
export const trackView = new Plugin<DecorationSet>({
  key: trackKey,
  state: {
    init: (_c, s) => draw(s.doc),
    apply: (tr, old, _o, s) => (tr.docChanged ? (plain(tr) && !old.find().length ? old : draw(s.doc)) : old),
  },
  props: { decorations: (s) => here(s, trackKey.getState(s)!) },
});
const plain = (tr: Transaction) => {
  let hit = false;
  for (const s of tr.steps) {
    if (!(s instanceof ReplaceStep)) return false;
    s.slice.content.descendants((n) => {
      if (n.attrs.tc || n.marks.some((m) => m.type === M.ins || m.type === M.del)) hit = true;
      return !hit;
    });
  }
  return !hit;
};
/** In the final view a deleted paragraph is hidden, but not while the cursor stands in it: one cannot type out of sight. */
function here(s: EditorState, set: DecorationSet): DecorationSet {
  if (!isFinal(s.doc)) return set;
  const { $head } = s.selection,
    out = leftOut(s.doc),
    d: Decoration[] = [];
  for (let i = $head.depth; i > 0; i--)
    if (out($head.node(i))) d.push(Decoration.node($head.before(i), $head.after(i), { class: 'tc-here' }));
  return d.length ? set.add(s.doc, d) : set;
}
/** Something deleted is out of sight. */
export function hidesText(doc: PMNode): boolean {
  if (!isFinal(doc)) return false;
  let hit = false;
  doc.descendants((n) => {
    hit ||= n.attrs.tc?.kind === 'del' || n.marks.some((m) => m.type === M.del);
    return !hit;
  });
  return hit;
}
function draw(doc: PMNode): DecorationSet {
  const d: Decoration[] = [],
    out = leftOut(doc, true);
  doc.descendants((n, p) => {
    if (n.isInline) return false;
    if (!BLOCKS.has(n.type.name) && out(n)) d.push(Decoration.node(p, p + n.nodeSize, { class: 'tc-gone' }));
    const c = n.attrs.tc as Change | null | undefined;
    let hit = !!c;
    if (n.isTextblock && !hit)
      n.forEach((x) => {
        if (x.marks.some((m) => m.type === M.ins || m.type === M.del)) hit = true;
      });
    if (hit)
      d.push(
        Decoration.node(p, p + n.nodeSize, {
          class: `chg${c ? ` tc-${c.kind}` : ''}`,
          ...(c ? { style: `--h:${authorHue(c.author)}` } : {}),
        }),
      );
    if (c && ENDS.has(n.type.name))
      d.push(
        Decoration.widget(
          p + n.nodeSize - 1,
          () => {
            const e = document.createElement('span');
            e.className = `pil pil-${c.kind}`;
            e.style.setProperty('--h', String(authorHue(c.author)));
            e.textContent = '¶';
            e.title = `Paragraph ${c.kind === 'ins' ? 'added' : 'removed'} by ${c.author}`;
            return e;
          },
          { side: 1, key: `pil${c.kind}${c.author}` },
        ),
      );
    return !n.isTextblock;
  });
  return DecorationSet.create(doc, d);
}
