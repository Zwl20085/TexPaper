import { Fragment, type Mark, type Node as PMNode, Slice } from 'prosemirror-model';
import { type Command, type EditorState, NodeSelection, Plugin, PluginKey, TextSelection, type Transaction } from 'prosemirror-state';
import { Mapping, ReplaceAroundStep, ReplaceStep, StepMap, Transform } from 'prosemirror-transform';
import { Decoration, DecorationSet } from 'prosemirror-view';
import { layoutOf, slim } from './layout';
import { authorHue, schema, type Change } from './schema';

const M = schema.marks, BLOCKS = new Set(['equation', 'figure', 'table_block', 'raw_block']), ENDS = new Set(['paragraph', 'heading']);
export const author = { get name() { return localStorage.getItem('author') || ''; }, set name(v: string) { localStorage.setItem('author', v.trim()); } };
const me = () => author.name || 'Author';
export const isTracking = (s: EditorState) => layoutOf(s.doc).track;
export const setLayout = (s: EditorState, l: object) => s.tr.setDocAttribute('layout', slim({ ...layoutOf(s.doc), ...l })).setMeta('addToHistory', false).setMeta('untracked', true);

const now = () => new Date(Math.floor(Date.now() / 60000) * 60000).toISOString().replace('.000Z', 'Z');
/** Words typed in one go share one mark, so the text is not cut up by the minute. */
function stamp(doc: PMNode, pos: number, kind: 'ins' | 'del'): Change {
  const $p = doc.resolve(Math.min(pos, doc.content.size)); for (const n of [$p.nodeBefore, $p.nodeAfter]) { const m = n?.marks.find((x) => x.type.name === kind); if (m && m.attrs.author === me() && Date.now() - Date.parse(m.attrs.date) < 36e5) return { kind, author: m.attrs.author, date: m.attrs.date }; }
  return { kind, author: me(), date: now() };
}
const markOf = (c: Change) => M[c.kind].create({ author: c.author, date: c.date });
const mine = (marks: readonly Mark[]) => marks.some((m) => m.type === M.ins && m.attrs.author === me());
const minePos = (n: PMNode) => n.attrs.tc?.kind === 'ins' && n.attrs.tc.author === me();
/** The spot where the next text block starts, when it can be joined to the one ending at `end`. */
function nextText(doc: PMNode, end: number): number {
  let $p = doc.resolve(end); while ($p.depth && $p.pos === $p.end()) $p = doc.resolve($p.after()); let p = $p.pos, n = $p.nodeAfter; while (n && !n.isTextblock && n.firstChild && /list/.test(n.type.name)) { p++; n = n.firstChild; }
  return n?.isTextblock && ENDS.has(n.type.name) ? p + 1 : -1;
}
/** Joins the block that contains `inside` with the text after it, or removes it when nothing is left. */
function dropEnd(tr: Transform, pos: number) {
  const n = tr.doc.nodeAt(pos); if (!n) return; const end = pos + n.nodeSize - 1, next = nextText(tr.doc, end + 1);
  if (!n.content.size) { const $p = tr.doc.resolve(pos); if ($p.parent.childCount > 1) tr.delete(pos, end + 1); else if ($p.parent.type.name === 'list_item') { const list = $p.node(-1); if (list.childCount > 1) tr.delete($p.before(), $p.after()); else tr.delete($p.before(-1), $p.after(-1)); } return; }
  if (next > 0) { const other = tr.doc.resolve(next).parent.attrs.tc; tr.delete(end, next); if (tr.doc.nodeAt(pos)) tr.setNodeAttribute(pos, 'tc', other ?? null); }
}

/** Marks a range as deleted instead of removing it. The author's own insertions really go. */
function strike(tr: Transform, from: number, to: number) {
  const ops: [number, () => void][] = []; const c = stamp(tr.doc, from, 'del'), m = markOf(c);
  tr.doc.nodesBetween(from, to, (n, p) => {
    const end = p + n.nodeSize;
    if (n.isInline) { const a = Math.max(from, p), b = Math.min(to, end); if (mine(n.marks)) ops.push([a, () => { tr.delete(a, b); }]); else if (!n.marks.some((x) => x.type === M.del)) ops.push([a, () => { tr.addMark(a, b, m); }]); return false; }
    if (BLOCKS.has(n.type.name) && p >= from && end <= to) { if (minePos(n)) ops.push([p, () => { tr.delete(p, end); }]); else if (n.attrs.tc?.kind !== 'del') ops.push([p, () => { tr.setNodeAttribute(p, 'tc', n.attrs.tc ? { ...c, was: n.attrs.tc } : c); }]); return false; }
    if (ENDS.has(n.type.name) && end - 1 >= from && end <= to) { if (minePos(n)) ops.push([end - 1, () => dropEnd(tr, p)]); else if (n.attrs.tc?.kind !== 'del') ops.push([end - 1, () => { tr.setNodeAttribute(p, 'tc', n.attrs.tc ? { ...c, was: n.attrs.tc } : c); }]); }
    return true;
  });
  // From the back, so earlier positions stay valid.
  ops.sort((a, b) => b[0] - a[0]).forEach(([, f]) => f());
}
function markNew(tr: Transform, from: number, to: number) {
  const c = stamp(tr.doc, from, 'ins'), m = markOf(c);
  tr.doc.nodesBetween(from, to, (n, p) => {
    const end = p + n.nodeSize; if (n.isInline) return false;
    if (BLOCKS.has(n.type.name) && p >= from && end <= to) { tr.setNodeAttribute(p, 'tc', c); return false; }
    if (ENDS.has(n.type.name) && end - 1 >= from && end <= to && end - 1 < to) tr.setNodeAttribute(p, 'tc', c); return true;
  });
  tr.addMark(from, to, m); tr.removeMark(from, to, M.del);
}

/** Rewrites an edit so that it is recorded as insertions and deletions. */
export function tracked(tr: Transaction, state: EditorState): Transaction {
  if (!tr.docChanged || !isTracking(state) || tr.getMeta('untracked') || tr.getMeta('history$') || tr.getMeta('addToHistory') === false) return tr;
  if (quiet(tr)) return tr;
  const out = state.tr; const all = new Mapping(); const undoMaps: StepMap[] = []; let caret = -1; const sel = state.selection;
  tr.steps.forEach((step0, i) => {
    // Joining text across lists also moves the rest of the block; what counts is the text taken out and put in.
    const step = step0 instanceof ReplaceAroundStep && holds(tr.docs[i], step0.from, step0.gapFrom) ? new ReplaceStep(step0.from, step0.gapFrom, upTo(step0.slice, step0.insert)) : step0;
    // Back to the old document, then forward through what has been done here; mirrors keep places inside new content.
    const map = new Mapping([...undoMaps].reverse()); const base = map.maps.length; all.maps.forEach((m, k) => { const mi = all.getMirror(k); map.appendMap(m, mi === undefined ? undefined : base - 1 - mi); }); void base;
    const start = out.steps.length; let mirror = -1; const before = tr.docs[i];
    if (step instanceof ReplaceStep && !structural(before, step)) {
      const s = step; const a = map.map(s.from, s.from === s.to ? 1 : -1), b = Math.max(a, map.map(s.to, 1)); const $a = before.resolve(s.from);
      if (/^(table|table_row|bibliography|doc_only)$/.test($a.parent.type.name) || a === b && s.from !== s.to) { const r = step.map(map); if (r) { mirror = out.steps.length; out.maybeStep(r); } }
      else {
        let at = b; if (b > a) { const n0 = out.steps.length; strike(out, a, b); const mm = out.mapping.slice(n0); at = mm.map(b, 1); caret = back(sel, s) ? mm.map(a, -1) : at; if (s.slice.size && !sameBlock(out.doc, mm.map(a, -1), at)) at = mm.map(a, -1); }
        const slice = b > a && shell(s.slice.content) ? Slice.empty : trim(unwrap(s.slice)); if (slice.size) {
          // Whole blocks go beside a paragraph rather than into its very end or start.
          const $at = out.doc.resolve(at); if (!slice.openStart && slice.content.firstChild!.isBlock && $at.parent.isTextblock) { if ($at.parentOffset === $at.parent.content.size) at = $at.after(); else if (!$at.parentOffset) at = $at.before(); }
          const size = out.doc.content.size, was = out.doc.resolve(at).parent.attrs.tc ?? null; const n1 = out.steps.length; const clean = slice; if (s.from === s.to || clean.openStart || clean.openEnd) { const r = out.maybeStep(new ReplaceStep(at, at, clean)); if (r.failed) out.replace(at, at, clean); } else out.replace(at, at, clean);
          const got = out.doc.content.size - size; if (out.steps.length === n1 + 1) mirror = n1; markNew(out, at, at + got); caret = -1; splitMark(out, at, got, was);
        }
      }
    } else { const r = step.map(map); if (r) { mirror = out.steps.length; if (out.maybeStep(r).failed) mirror = -1; } }
    undoMaps.push(step0.getMap().invert()); for (let k = start; k < out.steps.length; k++) all.appendMap(out.mapping.maps[k], k === mirror ? i : undefined);
  });
  const full = new Mapping([...undoMaps].reverse()); all.maps.forEach((m, k) => { const mi = all.getMirror(k); full.appendMap(m, mi === undefined ? undefined : undoMaps.length - 1 - mi); });
  if (caret >= 0 && tr.selection.empty) out.setSelection(TextSelection.near(out.doc.resolve(Math.min(caret, out.doc.content.size)), back(sel, null) ? -1 : 1));
  else if (tr.selectionSet || out.docChanged) { const h = Math.min(full.map(tr.selection.head, 1), out.doc.content.size); if (tr.selection instanceof NodeSelection) { const p = Math.min(full.map(tr.selection.from, 1), out.doc.content.size); const n = out.doc.nodeAt(p); if (n && NodeSelection.isSelectable(n)) out.setSelection(NodeSelection.create(out.doc, p)); } else out.setSelection(TextSelection.between(out.doc.resolve(tr.selection.empty ? h : Math.min(full.map(tr.selection.anchor, 1), out.doc.content.size)), out.doc.resolve(h))); }
  // Styles chosen for the next letter are kept, without the marks of tracked text around it.
  if (tr.storedMarksSet) out.setStoredMarks((tr.storedMarks ?? []).filter((m) => m.type !== M.ins && m.type !== M.del));
  for (const k of ['paste', 'uiEvent', 'composition', 'inputType']) if (tr.getMeta(k) !== undefined) out.setMeta(k, tr.getMeta(k)); if (tr.scrolledIntoView) out.scrollIntoView(); out.setTime(tr.time);
  return out;
}
const sameBlock = (doc: PMNode, a: number, b: number) => doc.resolve(a).sameParent(doc.resolve(b));
/** Backspace leaves the cursor before the struck text; Delete moves past it. */
const back = (sel: { from: number; to: number; empty: boolean; head: number }, s: ReplaceStep | null) => !sel.empty || !s || sel.head >= s.to || sel.head > s.from;
/** When a paragraph is split, its old end mark moves to the last part; the ends in between are new. */
function splitMark(tr: Transform, at: number, size: number, was: Change | null) { const $a = tr.doc.resolve(at), $b = tr.doc.resolve(at + size); if ($a.sameParent($b) || !$b.parent.isTextblock || !ENDS.has($b.parent.type.name)) return; tr.setNodeAttribute($b.before(), 'tc', was); if ($a.parent.isTextblock && ENDS.has($a.parent.type.name)) tr.setNodeAttribute($a.before(), 'tc', stamp(tr.doc, at, 'ins')); }
/** Changes of structure alone, such as making a list, are applied as they are. */
/** A block put into text comes wrapped in the empty halves of the split paragraph; those halves are not new content. */
const empty = (n: PMNode) => { let e = !BLOCKS.has(n.type.name) && !n.isInline; n.descendants((x) => { if (x.isInline || BLOCKS.has(x.type.name)) e = false; return e; }); return e; };
const shell = (f: Fragment) => f.content.every(empty);
function trim(s: Slice): Slice {
  let { content: c, openStart: a, openEnd: b } = s; if (c.childCount < 2 || !c.content.some((n) => !empty(n))) return s;
  if (b && empty(c.lastChild!)) { c = c.cut(0, c.size - c.lastChild!.nodeSize); b = 0; } if (a && empty(c.firstChild!)) { c = c.cut(c.firstChild!.nodeSize); a = 0; } return new Slice(c, a, b);
}
/** List shells that are only open at the edge of a slice belong to the old text, not to what is put in. */
function unwrap(s: Slice): Slice {
  let { content: c, openStart: a, openEnd: b } = s; while (a && b && c.childCount === 1) { c = c.firstChild!.content; a--; b--; } if (a < 2 && b < 2 || c.childCount < 2) return a === s.openStart ? s : new Slice(c, a, b);
  while (a > 1 && c.firstChild && !c.firstChild.isTextblock) { c = c.firstChild.content.append(c.cut(c.firstChild.nodeSize)); a--; } while (b > 1 && c.lastChild && !c.lastChild.isTextblock) { c = c.cut(0, c.size - c.lastChild.nodeSize).append(c.lastChild.content); b--; } return new Slice(c, a, b);
}
const structural = (doc: PMNode, s: ReplaceStep) => !s.slice.size && !holds(doc, s.from, s.to);
function holds(doc: PMNode, from: number, to: number): boolean { let hit = false; if (to > from) doc.nodesBetween(from, to, (n, p) => { if (ENDS.has(n.type.name) && p + n.nodeSize - 1 >= from && p + n.nodeSize <= to || n.isInline || BLOCKS.has(n.type.name)) hit = true; return !hit; }); return hit; }
function upTo(s: Slice, at: number): Slice { const c = s.content.cut(0, at + s.openStart); let d = 0; for (let n = c.lastChild; n && !n.isLeaf && d < 8; n = n.lastChild) d++; return new Slice(c, Math.min(s.openStart, d), d); }
/** Typing inside one's own insertion needs no rewriting. This also keeps Chinese and Japanese input methods undisturbed. */
function quiet(tr: Transaction): boolean {
  return tr.steps.every((s, i) => {
    if (!(s instanceof ReplaceStep)) return false; const d = tr.docs[i], $a = d.resolve(s.from); if (!$a.parent.isTextblock || !$a.sameParent(d.resolve(s.to)) || s.slice.openStart || s.slice.openEnd) return false; let ok = true;
    d.nodesBetween(s.from, s.to, (n) => { if (n.isInline && !mine(n.marks)) ok = false; return ok; }); s.slice.content.forEach((n) => { if (!n.isInline || !mine(n.marks) || n.marks.some((m) => m.type === M.del)) ok = false; }); return ok;
  });
}
/** Before an input method starts, so the letters are composed inside the insertion mark. */
export function composing(state: EditorState): Transaction | null {
  if (!isTracking(state) || !state.selection.$from.parent.inlineContent) return null; const { $from } = state.selection; const marks = state.storedMarks ?? $from.marks(); if (mine(marks) && !marks.some((m) => m.type === M.del)) return null;
  return state.tr.setStoredMarks(markOf(stamp(state.doc, $from.pos, 'ins')).addToSet(marks.filter((m) => m.type !== M.del && m.type !== M.ins)));
}

export interface Item { from: number; to: number; kind: 'ins' | 'del'; author: string; date: string; text: string; what: string }
const NAMES: Record<string, string> = { equation: 'equation', figure: 'figure', table_block: 'table', raw_block: 'LaTeX block' };
/** All changes in order. Neighbouring pieces by one person count as one, even across paragraphs. */
export function changes(doc: PMNode): Item[] {
  const out: Item[] = []; let open = false;
  const add = (from: number, to: number, c: Change, text: string, what = '') => { const l = out.at(-1); if (l && l.kind === c.kind && l.author === c.author && (l.to === from || open)) { l.to = to; l.text += text; l.what ||= what; } else out.push({ from, to, kind: c.kind, author: c.author, date: c.date, text, what }); open = false; };
  doc.descendants((n, p) => {
    const end = p + n.nodeSize;
    if (n.isInline) { const m = n.marks.find((x) => x.type === M.del) ?? n.marks.find((x) => x.type === M.ins); if (m) add(p, end, { kind: m.type.name as 'ins', author: m.attrs.author, date: m.attrs.date }, n.isText ? n.text! : n.type.name === 'inline_math' ? n.attrs.latex : '…'); else open = false; return false; }
    if (n.attrs.tc && BLOCKS.has(n.type.name)) { add(p, end, n.attrs.tc, '', NAMES[n.type.name]); return false; }
    if (n.isTextblock) { n.descendants((c, o) => { const m = c.marks.find((x) => x.type === M.del) ?? c.marks.find((x) => x.type === M.ins); if (m) add(p + 1 + o, p + 1 + o + c.nodeSize, { kind: m.type.name as 'ins', author: m.attrs.author, date: m.attrs.date }, c.isText ? c.text! : c.type.name === 'inline_math' ? c.attrs.latex : '…'); else open = false; return false; }); if (n.attrs.tc) { add(end - 1, end, n.attrs.tc, '¶', 'paragraph'); open = true; } else open = false; return false; }
    return true;
  });
  return out;
}
/** A list that a block had cut in two becomes one again. */
function heal(tr: Transform, p: number) { const $p = tr.doc.resolve(p), a = $p.nodeBefore, b = $p.nodeAfter; if (a && b && a.type === b.type && /_list$/.test(a.type.name)) tr.join(p); }
/** Accepts or rejects everything tracked between two places. */
export function settle(state: EditorState, from: number, to: number, accept: boolean, all = false): Transaction {
  const tr = state.tr; const ops: [number, () => void][] = []; const gone = (k: string) => (k === 'ins') !== accept, out = (c: Change) => gone(c.kind) || all && !accept && !!c.was, left = (c: Change) => (all ? null : c.was ?? null);
  state.doc.nodesBetween(from, to, (n, p) => {
    const end = p + n.nodeSize;
    if (n.isInline) { const del = n.marks.find((m) => m.type === M.del), ins = n.marks.find((m) => m.type === M.ins); if (!del && !ins) return false; const a = Math.max(from, p), b = Math.min(to, end); if (a >= b) return false; const top = del ?? ins!; const drop = all ? (!!del && accept) || (!!ins && !accept) : gone(top.type.name); ops.push([a, () => { if (drop) tr.delete(a, b); else for (const m of all ? [del, ins] : [top]) if (m) tr.removeMark(a, b, m); }]); return false; }
    const c = n.attrs.tc as Change | null; if (c && BLOCKS.has(n.type.name) && p >= from && end <= to) { ops.push([p, () => { if (out(c)) { tr.delete(p, end); heal(tr, p); } else tr.setNodeAttribute(p, 'tc', left(c)); }]); return false; }
    if (c && ENDS.has(n.type.name) && end - 1 >= from && end <= to) ops.push([end - 1, () => { if (out(c)) dropEnd(tr, p); else tr.setNodeAttribute(p, 'tc', left(c)); }]);
    if (n.type.name === 'bibitem') ops.push([p, () => { const x = tr.doc.nodeAt(p); if (x && !x.content.size && n.content.size) tr.delete(p, p + x.nodeSize); }]);
    return true;
  });
  ops.sort((a, b) => b[0] - a[0]).forEach(([, f]) => f()); return tr.setMeta('untracked', true).scrollIntoView();
}
export function current(state: EditorState): Item | null { const { from, to } = state.selection; const l = changes(state.doc); return l.find((c) => (from === to ? c.from <= from && c.to >= to : c.from < to && c.to > from)) ?? null; }
export const goChange = (d: 1 | -1): Command => (state, dispatch) => {
  const l = changes(state.doc); if (!l.length) return false; const { from, to } = state.selection; const c = d > 0 ? l.find((x) => x.from >= to && !(x.from === from && x.to === to)) ?? l[0] : l.findLast((x) => x.to <= from) ?? l.at(-1)!;
  dispatch?.(state.tr.setSelection(state.doc.nodeAt(c.from) && BLOCKS.has(state.doc.nodeAt(c.from)!.type.name) ? NodeSelection.create(state.doc, c.from) : TextSelection.between(state.doc.resolve(c.from), state.doc.resolve(c.to))).scrollIntoView()); return true;
};
/** Accept or reject the selected change, then move on to the next one, as Word does. */
export const decide = (accept: boolean): Command => (state, dispatch, view) => {
  const { from, to, empty } = state.selection; const c = current(state); if (!c) return goChange(1)(state, dispatch); const many = !empty && (from < c.from || to > c.to); if (!dispatch) return true;
  dispatch(many ? settle(state, from, to, accept) : settle(state, c.from, c.to, accept)); if (view && !many) goChange(1)(view.state, dispatch); return true;
};
export const decideAll = (accept: boolean): Command => (state, dispatch) => { if (!changes(state.doc).length) return false; dispatch?.(settle(state, 0, state.doc.content.size, accept, true)); return true; };
/** Pasted text starts without somebody's old change marks; struck text does not come along. */
export function cleanSlice(s: Slice): Slice {
  const fix = (f: Fragment): Fragment => { const o: PMNode[] = []; f.forEach((n) => { if (n.marks.some((m) => m.type === M.del)) return; const k = n.isText ? n : n.copy(fix(n.content)); const t = n.attrs.tc && !n.isText ? n.type.create({ ...n.attrs, tc: null }, k.content, n.marks) : k; o.push(t.mark(t.marks.filter((m) => m.type !== M.ins))); }); return Fragment.fromArray(o); };
  let any = false; s.content.descendants((n) => { if (n.attrs.tc || n.marks.some((m) => m.type === M.ins || m.type === M.del)) any = true; return !any; }); return any ? new Slice(fix(s.content), s.openStart, s.openEnd) : s;
}

export const trackKey = new PluginKey<DecorationSet>('track');
/** A bar in the margin and a pilcrow at changed paragraph ends. */
export const trackView = new Plugin<DecorationSet>({
  key: trackKey,
  state: { init: (_c, s) => draw(s.doc), apply: (tr, old, _o, s) => (tr.docChanged ? (plain(tr) && !old.find().length ? old : draw(s.doc)) : old) },
  props: { decorations: (s) => trackKey.getState(s) },
});
const plain = (tr: Transaction) => { let hit = false; for (const s of tr.steps) { if (!(s instanceof ReplaceStep)) return false; s.slice.content.descendants((n) => { if (n.attrs.tc || n.marks.some((m) => m.type === M.ins || m.type === M.del)) hit = true; return !hit; }); } return !hit; };
function draw(doc: PMNode): DecorationSet {
  const d: Decoration[] = [];
  doc.descendants((n, p) => {
    if (n.isInline) return false; const c = n.attrs.tc as Change | null | undefined; let hit = !!c; if (n.isTextblock && !hit) n.forEach((x) => { if (x.marks.some((m) => m.type === M.ins || m.type === M.del)) hit = true; });
    if (hit) d.push(Decoration.node(p, p + n.nodeSize, { class: `chg${c ? ` tc-${c.kind}` : ''}`, ...(c ? { style: `--h:${authorHue(c.author)}` } : {}) }));
    if (c && ENDS.has(n.type.name)) d.push(Decoration.widget(p + n.nodeSize - 1, () => { const e = document.createElement('span'); e.className = `pil pil-${c.kind}`; e.style.setProperty('--h', String(authorHue(c.author))); e.textContent = '¶'; e.title = `Paragraph ${c.kind === 'ins' ? 'added' : 'removed'} by ${c.author}`; return e; }, { side: 1, key: `pil${c.kind}${c.author}` }));
    return !n.isTextblock;
  });
  return DecorationSet.create(doc, d);
}
