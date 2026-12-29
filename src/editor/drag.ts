// Dragging text, figures, tables and equations with the mouse, with Word's habits: Ctrl copies, spaces look after themselves,
// whole paragraphs land between paragraphs, and nothing is taken away before it has arrived somewhere.
import { closeHistory } from 'prosemirror-history';
import { Fragment, type Node as PMNode, type ResolvedPos, Slice } from 'prosemirror-model';
import { NodeSelection, Selection, TextSelection, type EditorState } from 'prosemirror-state';
import { dropPoint } from 'prosemirror-transform';
import type { EditorView } from 'prosemirror-view';
import { movePic, picsOf } from '../model/figures';
import { carryRefs, wasCut } from './clip';
import { schema } from '../model/schema';

const N = schema.nodes;
interface Held {
  slice: Slice;
  move: boolean;
  node?: NodeSelection;
  /** What is taken away, when it is more than the selection. */ range?: [number, number];
  list?: PMNode;
  pic?: number;
}
const held = (v: EditorView) => v.dragging as unknown as Held | null;
const isList = (n: PMNode) => n.type === N.bullet_list || n.type === N.ordered_list,
  holds = (n: PMNode) => isList(n) || n.type === N.bibliography;

/** Whole paragraphs, headings or list items under a selection: what they are, and where they stand. */
export function blocksOf(s: EditorState): { slice: Slice; range: [number, number]; list?: PMNode } | null {
  const { selection: sel, doc } = s;
  if (!(sel instanceof TextSelection) || sel.empty) return null;
  const { $from, $to } = sel;
  if ($from.parentOffset || $to.parentOffset !== $to.parent.content.size || $from.depth < 1) return null;
  const starts = ($p: ResolvedPos, d: number) => {
      for (let k = d + 1; k <= $p.depth; k++) if ($p.before(k) !== $p.start(k - 1)) return false;
      return true;
    },
    ends = ($p: ResolvedPos, d: number) => {
      for (let k = d + 1; k <= $p.depth; k++) if ($p.after(k) !== $p.end(k - 1)) return false;
      return true;
    };
  if ($from.node(1).type === N.bibliography || !starts($from, 1) || !ends($to, 1)) {
    // Some items of one list, or entries of the reference list.
    for (let d = Math.min($from.depth, $to.depth); d >= 1; d--)
      if (holds($from.node(d)) && $from.start(d) === $to.start(d) && starts($from, d + 1) && ends($to, d + 1)) {
        const a = $from.before(d + 1),
          b = $to.after(d + 1);
        return { slice: doc.slice(a, b), range: [a, b], list: $from.node(d) };
      }
    return null;
  }
  const a = $from.before(1),
    b = $to.after(1);
  let ok = true;
  doc.nodesBetween(a, b, (n, p, parent) => {
    if (parent === doc && p >= a && p < b && !n.type.isInGroup('block')) ok = false;
    return false;
  });
  return ok ? { slice: new Slice(doc.slice(a, b).content, 0, 0), range: [a, b] } : null;
}

const word = (c: string) =>
    /[\p{L}\p{N}\uFFFC]/u.test(c) && !/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(c),
  stop = (c: string) => /[.,;:!?)\]\u201d]/.test(c);
const textOf = (f: Fragment) => f.textBetween(0, f.size, '', '\uFFFC'),
  prev = ($p: ResolvedPos) =>
    $p.parentOffset ? $p.parent.textBetween($p.parentOffset - 1, $p.parentOffset, '', '\uFFFC') : '',
  next = ($p: ResolvedPos) =>
    $p.parentOffset < $p.parent.content.size
      ? $p.parent.textBetween($p.parentOffset, $p.parentOffset + 1, '', '\uFFFC')
      : '';
/** Words with the spaces that they need between their new neighbours. Not inside a word, and digits may join digits. */
function spaced(put: Fragment, $a: ResolvedPos, $b: ResolvedPos): Fragment {
  const core = textOf(put),
    a = prev($a),
    b = next($b),
    x = core[0],
    y = core.at(-1)!,
    sp = Fragment.from(schema.text(' ')),
    num = (c: string, d: string) => /\d/.test(c) && /\d/.test(d);
  if (!core || (word(a) && word(b))) return put;
  if ((word(a) || stop(a)) && (word(x) || x === '(') && !num(a, x)) put = sp.append(put);
  if ((word(y) || stop(y)) && (word(b) || b === '(') && !num(y, b)) put = put.append(sp);
  return put;
}
/** Whole words last cut or copied, which get their spaces when they are pasted. */
let words = '';
/** Whole words in one paragraph are taken: what goes from the text with them, the space on one side included. */
export function takeWords(s: EditorState): [number, number] | null {
  words = '';
  const { $from, $to, from, to } = s.selection;
  if (!(s.selection instanceof TextSelection) || from === to || !$from.sameParent($to)) return null;
  const f = $from.parent.content.cut($from.parentOffset, $to.parentOffset),
    t = textOf(f);
  if (t !== t.trim() || (word(prev($from)) && word(t[0])) || (word(t.at(-1)!) && word(next($to)))) return null;
  words = t;
  return tidyWords(s, f, from, to, from).cut;
}
/** The same words pasted. */
export function putWords(s: EditorState, slice: Slice): Fragment | null {
  if (!words || !(s.selection instanceof TextSelection) || slice.content.childCount !== 1) return null;
  const k = slice.content.firstChild!,
    f = k.isTextblock ? k.content : k.isInline ? slice.content : null,
    { $from, $to } = s.selection;
  if (
    !f ||
    textOf(f) !== words ||
    !$from.sameParent($to) ||
    !$from.parent.isTextblock ||
    $from.parent.type === N.bibitem
  )
    return null;
  const put = spaced(f, $from, $to);
  return put.size > f.size ? put : null;
}
/** Words that move take their space with them, as Word does: "a b c" without b is "a c", and b never sticks to its new neighbours. */
function tidyWords(
  s: EditorState,
  f: Fragment,
  from: number,
  to: number,
  at: number,
): { put: Fragment; cut: [number, number] } {
  const t = textOf(f),
    core = t.trim(),
    L = prev(s.doc.resolve(from)),
    R = next(s.doc.resolve(to));
  let cut: [number, number] = [from, to];
  if (!core || (word(L) && word(t[0])) || (word(t.at(-1)!) && word(R))) return { put: f, cut };
  const lead = t.length - t.trimStart().length,
    tail = t.length - t.trimEnd().length,
    gone = (c: string) => c === '' || c === ' ' || stop(c);
  if (lead || tail) {
    if (word(L) || stop(L)) {
      if (word(R) || R === '(') cut = tail ? [from, to - 1] : [from + 1, to];
    } else if (L === ' ' && gone(R)) cut = [from - 1, to];
  } else if (L === ' ' && gone(R)) cut = [from - 1, to];
  else if (!L && R === ' ') cut = [from, to + 1];
  return { put: spaced(f.cut(lead, f.size - tail), s.doc.resolve(at), s.doc.resolve(at)), cut };
}
/** Paragraphs as one line, for a title, a caption or another place that has only one. */
function asLine(f: Fragment): Fragment | null {
  const o: PMNode[] = [];
  let ok = true;
  f.descendants((n) => {
    if (!n.isTextblock) {
      if (!isList(n) && n.type !== N.list_item) ok = false;
      return ok;
    }
    if (n.content.size) {
      if (o.length) o.push(schema.text(' '));
      n.forEach((c) => o.push(c));
    }
    return false;
  });
  return ok && o.length ? Fragment.fromArray(o) : null;
}
const oneLine = (n: PMNode) => n.isTextblock && n.type !== N.paragraph && n.type !== N.heading && n.type !== N.bibitem;

/** The nearest place for blocks. Above the text it is the start of the text, below it the end. */
function placeFor(doc: PMNode, at: number, slice: Slice): number {
  let start = 0,
    end = 0,
    i = 0;
  doc.forEach((n, p) => {
    if (i++ === 5) start = p;
    if (n.type === N.bibliography) end = p;
  });
  return at < start ? start : at > end ? end : (dropPoint(doc, at, slice) ?? -1);
}

/** Drops what is being dragged inside this paper. False: not from here. */
export function dropHere(v: EditorView, e: DragEvent, slice: Slice, moved: boolean, say: (t: string) => void): boolean {
  const d = held(v);
  if (!d) return false;
  const s = v.state,
    doc = s.doc,
    mouse = v.posAtCoords({ left: e.clientX, top: e.clientY });
  if (!mouse) return true;
  const over = d.node && d.pic !== undefined ? picAt(v, d, e) : null;
  if (over) {
    const tr = movePic(s, d.node!.from, d.pic!, over.to);
    if (tr) v.dispatch(closeHistory(tr));
    v.focus();
    return true;
  }
  let [from, to] = d.range ?? (d.node ? [d.node.from, d.node.to] : [s.selection.from, s.selection.to]);
  const $m = doc.resolve(mouse.pos);
  let tr = s.tr,
    a = -1,
    b = -1;
  if (!d.node && !(s.selection instanceof TextSelection)) return true;
  const line = d.node
    ? null
    : !d.range && slice.content.childCount === 1 && slice.content.firstChild!.isTextblock
      ? slice.content.firstChild!.content
      : !d.range && slice.content.firstChild?.isInline
        ? slice.content
        : oneLine($m.parent)
          ? asLine(slice.content)
          : null;
  if ((d.node?.node.isInline && $m.parent.inlineContent) || (line && $m.parent.inlineContent)) {
    const f = line ?? slice.content,
      at = mouse.pos;
    if (moved && at >= from && at <= to) return true;
    const { put, cut } = tidyWords(s, f, from, to, at);
    if (moved && at >= cut[0] && at <= cut[1]) return true;
    if (!$m.parent.canReplace($m.index(), $m.index(), put)) {
      say('This cannot go there, so it stays where it was.');
      return true;
    }
    [from, to] = cut;
    tr.insert(at, put);
    a = at;
    b = at + put.size;
  } else {
    const closed = !slice.openStart && !slice.openEnd;
    let f = slice.content;
    let at = closed || !$m.parent.isTextblock ? placeFor(doc, mouse.pos, slice) : mouse.pos;
    if (oneLine($m.parent)) at = placeFor(doc, mouse.pos, new Slice(Fragment.from(N.figure.create()), 0, 0));
    if (at < 0) {
      say('This cannot go there, so it stays where it was.');
      return true;
    }
    if (moved && at >= from && at <= to) return true;
    const $a = doc.resolve(at);
    try {
      if (closed) {
        if (d.list?.type === N.bibliography && $a.parent.type !== N.bibliography) throw 0;
        if (d.list && isList(d.list) && !isList($a.parent)) f = Fragment.from(d.list.type.create(null, f));
        tr.insert(at, f);
      } else tr.replaceRange(at, at, slice);
      tr.doc.check();
    } catch {
      tr = s.tr;
    }
    if (tr.doc.eq(doc)) {
      say('This cannot go there, so it stays where it was.');
      return true;
    }
    a = tr.mapping.map(at, -1);
    b = tr.mapping.map(at, 1);
  }
  if (moved) {
    const x = tr.mapping.map(from, 1),
      y = tr.mapping.map(to, -1),
      n = tr.steps.length,
      $x = tr.doc.resolve(x);
    if (d.list && $x.parent.childCount && $x.start() === x && $x.end() === y && isList($x.parent))
      tr.delete(x - 1, y + 1);
    else if ($x.depth && !$x.parent.isTextblock && $x.start() === x && $x.end() === y)
      tr.replaceWith(x, y, N.paragraph.create());
    else tr.delete(x, y);
    const m = tr.mapping.slice(n);
    a = m.map(a, 1);
    b = m.map(b, -1);
  }
  const $a = tr.doc.resolve(a);
  const only = d.node && $a.nodeAfter?.type === d.node.node.type;
  tr.setSelection(
    only && NodeSelection.isSelectable($a.nodeAfter!)
      ? NodeSelection.create(tr.doc, a)
      : (TextSelection.between(tr.doc.resolve(Math.min(a, b)), tr.doc.resolve(Math.max(a, b))) ?? Selection.near($a)),
  );
  v.focus();
  v.dispatch(closeHistory(tr.setMeta('uiEvent', 'drop').scrollIntoView()));
  return true;
}

/** The picture of the same figure under the mouse, and the side of it. */
function picAt(
  v: EditorView,
  d: Held,
  e: { clientX: number; clientY: number },
): { el: HTMLElement; to: number; after: boolean; down: boolean } | null {
  const fig = v.nodeDOM(d.node!.from);
  if (!(fig instanceof HTMLElement) || picsOf(d.node!.node).length < 2) return null;
  const all = [...fig.querySelectorAll<HTMLElement>('.pic')],
    el = (document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null)?.closest<HTMLElement>('.pic'),
    i = el ? all.indexOf(el) : -1;
  if (i < 0) return null;
  const r = el!.getBoundingClientRect(),
    down = r.width > fig.getBoundingClientRect().width * 0.6,
    after = down ? e.clientY > r.top + r.height / 2 : e.clientX > r.left + r.width / 2;
  return { el: el!, to: i + (after ? 1 : 0), after, down };
}
/** Above a picture of the figure that is dragged, the line shows its new place in the figure and not one in the text. */
export const overPic = (v: EditorView, e: { clientX: number; clientY: number }) => {
  const d = held(v);
  return !!d?.node && d.pic !== undefined && d.node.node.type === N.figure && !!picAt(v, d, e);
};

/** Call once after the view exists, so that these listeners come after its own. */
export function dragging(v: EditorView) {
  N.figure.spec.disableDropCursor = (view: EditorView, _p: unknown, e: DragEvent) => overPic(view, e);
  let mark: HTMLElement | null = null;
  const clear = () => {
    mark?.classList.remove('pbefore', 'pafter', 'pover', 'punder');
    mark = null;
  };
  // A quick hand moves many pixels at once. The editor then takes the drag for a new selection, so it does not see the first moves over something that can be dragged.
  v.dom.addEventListener('mousedown', (e) => {
    const down = (v as unknown as { input: { mouseDown: { mightDrag: unknown } | null } }).input.mouseDown;
    if (e.button || !down?.mightDrag) return;
    const s = v.dom.ownerDocument.getSelection(),
      was = [s?.anchorNode, s?.anchorOffset, s?.focusNode, s?.focusOffset];
    let left = 8;
    const move = (m: MouseEvent) => {
        if (
          !(m.buttons & 1) ||
          (Math.abs(m.clientX - e.clientX) > 8 && !left--) ||
          [s?.anchorNode, s?.anchorOffset, s?.focusNode, s?.focusOffset].some((x, i) => x !== was[i])
        )
          return done();
        m.stopPropagation();
      },
      done = () => {
        for (const t of ['mouseup', 'dragstart', 'blur']) window.removeEventListener(t, done, true);
        window.removeEventListener('mousemove', move, true);
      };
    window.addEventListener('mousemove', move, true);
    for (const t of ['mouseup', 'dragstart', 'blur']) window.addEventListener(t, done, true);
  });
  v.dom.addEventListener('dragstart', (e) => {
    const d = held(v);
    if (!d) return;
    carryRefs(e.dataTransfer, v.state.doc);
    if (!d.node && v.state.selection instanceof NodeSelection) d.node = v.state.selection;
    if (d.node) {
      if (d.node.node.type === N.figure) {
        const el = (document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null)?.closest('.pic'),
          i = el ? [...el.parentElement!.children].indexOf(el) : -1;
        if (i >= 0) d.pic = i;
      }
      return;
    }
    const b = blocksOf(v.state);
    if (b) Object.assign(d, b);
  });
  v.dom.addEventListener('dragover', (e) => {
    clear();
    const d = held(v);
    if (!d?.node || d.pic === undefined) return;
    const o = picAt(v, d, e);
    if (!o || o.to === d.pic || o.to === d.pic + 1) return;
    mark = o.el;
    mark.classList.add(o.down ? (o.after ? 'punder' : 'pover') : o.after ? 'pafter' : 'pbefore');
  });
  for (const t of ['copy', 'cut'])
    v.dom.addEventListener(t, (e) => {
      const d = (e as ClipboardEvent).clipboardData;
      carryRefs(d, v.state.doc);
      if (t === 'cut') wasCut(v, d);
    });
  for (const t of ['drop', 'dragend', 'dragleave']) v.dom.addEventListener(t, clear);
}
/** Starts a drag from outside the text, such as the handle of a table. */
export function dragNode(v: EditorView, e: DragEvent, pos: number, picture: Element) {
  const node = NodeSelection.create(v.state.doc, pos),
    { dom, text, slice } = v.serializeForClipboard(node.content());
  const t = e.dataTransfer!;
  t.clearData();
  t.setData('text/html', dom.innerHTML);
  t.setData('text/plain', text);
  t.effectAllowed = 'copyMove';
  t.setDragImage(picture, 8, 8);
  v.dispatch(v.state.tr.setSelection(node));
  (v as unknown as { dragging: Held | null }).dragging = { slice, move: true, node };
}
