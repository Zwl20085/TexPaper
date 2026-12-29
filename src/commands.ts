import { chainCommands, baseKeymap, setBlockType, toggleMark, selectAll } from 'prosemirror-commands';
import { redo, undo } from 'prosemirror-history';
import { liftListItem, sinkListItem, splitListItem, wrapInList } from 'prosemirror-schema-list';
import { type Command, NodeSelection, TextSelection, type EditorState } from 'prosemirror-state';
import { addRowAfter, goToNextCell, isInTable } from 'prosemirror-tables';
import type { Node as PMNode, NodeType } from 'prosemirror-model';
import { InputRule, inputRules, wrappingInputRule } from 'prosemirror-inputrules';
import { schema, newId } from './schema';
import { nextText } from './track';
import { GREEK_NAMES, mathChars } from './latex/chars';
import { layoutTable } from './latex/tableLayout';
import type { ParaFormat } from './layout';

const N = schema.nodes, M = schema.marks;

/** Enter in a one-line field moves on instead of splitting it. */
const nextField: Command = (state, dispatch) => {
  const { $from } = state.selection; const t = $from.parent.type;
  if (![N.title, N.authors, N.abstract, N.keywords, N.caption, N.bio_name, N.bio_text].includes(t)) return false;
  const after = $from.after(t === N.caption || t === N.bio_name || t === N.bio_text ? $from.depth - (t === N.bio_name ? 0 : 1) : $from.depth);
  if (!dispatch) return true; let tr = state.tr;
  // Authors → abstract; the optional first-page footnote is reached with a click.
  if (t === N.authors) { dispatch(tr.setSelection(TextSelection.near(tr.doc.resolve(after + tr.doc.nodeAt(after)!.nodeSize + 1))).scrollIntoView()); return true; }
  const $a = tr.doc.resolve(Math.min(after, tr.doc.content.size));
  if (t === N.caption && $from.node(-1).type === N.table_block) tr = tr.setSelection(TextSelection.near(tr.doc.resolve($from.after() + 1)));
  else { if (t === N.caption && $a.nodeAfter?.type !== N.paragraph) tr = tr.insert(after, N.paragraph.create()); tr = tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(after, tr.doc.content.size)))); }
  dispatch(tr.scrollIntoView()); return true;
};
/** Enter in the reference list starts a new reference with its own key. */
const splitBib: Command = (state, dispatch) => {
  const { $from, $to } = state.selection; if ($from.parent.type !== N.bibitem || !$from.sameParent($to)) return false;
  dispatch?.(state.tr.deleteSelection().split($from.pos, 1, [{ type: N.bibitem, attrs: { id: newId('ref') } }]).scrollIntoView()); return true;
};

const inBody = (s: EditorState) => { const { $from } = s.selection; return $from.depth === 0 ? $from.index(0) >= 5 : $from.index(0) >= 5 && $from.node(1).type !== N.bibliography && $from.node(1).type !== N.biography; };
export const bibPos = (doc: PMNode) => { let p = 0; doc.forEach((n, pos) => { if (n.type === N.bibliography) p = pos; }); return p; };

export function insertBlock(node: PMNode, splitText = false): Command {
  return (state, dispatch) => {
    if (!dispatch) return true; const { $from } = state.selection; let tr = state.tr; let at: number;
    if (!inBody(state)) { at = bibPos(tr.doc); tr = tr.insert(at, node); }
    else {
      const top = $from.depth ? $from.node(1) : null; const start = $from.depth ? $from.before(1) : $from.pos, end = $from.depth ? $from.after(1) : $from.pos + (state.selection instanceof NodeSelection ? state.selection.node.nodeSize : 0);
      if (top?.type === N.paragraph && !top.content.size) { at = start; tr = tr.replaceWith(start, end, node); }
      else if (splitText && $from.depth === 1 && top?.type === N.paragraph && $from.parentOffset > 0 && $from.parentOffset < top.content.size) { tr = tr.split($from.pos); at = $from.pos + 1; tr = tr.insert(at, node); }
      else { at = $from.parentOffset === 0 && $from.depth === 1 && splitText ? start : end; tr = tr.insert(at, node); }
    }
    const next = tr.doc.nodeAt(at + node.nodeSize); if (!next || next.type !== N.paragraph) tr = tr.insert(at + node.nodeSize, N.paragraph.create());
    tr = tr.setSelection(node.isAtom ? NodeSelection.create(tr.doc, at) : TextSelection.near(tr.doc.resolve(at + 1)));
    dispatch(tr.scrollIntoView()); return true;
  };
}
export const insertInline = (node: PMNode): Command => (state, dispatch) => {
  const { $from, $to } = state.selection; if (!$from.parent.inlineContent) return false;
  if (!$from.parent.canReplaceWith($from.index(), $to.index(), node.type)) return false;
  dispatch?.(state.tr.replaceSelectionWith(node.mark(state.storedMarks ?? $from.marks())).scrollIntoView()); return true;
};

export type StyleName = 'body' | 'h1' | 'h2' | 'h3' | 'h4' | 'star' | 'appendix';
export function setStyle(s: StyleName): Command {
  return (state, dispatch) => {
    if (!inBody(state)) return false; if (s === 'body') return setBlockType(N.paragraph)(state, dispatch);
    const old = state.selection.$from.parent; const id = old.type === N.heading ? old.attrs.id : newId('sec');
    return setBlockType(N.heading, { level: /^h\d$/.test(s) ? Number(s[1]) : 1, id, style: s === 'star' || s === 'appendix' ? s : 'num' })(state, dispatch);
  };
}
export function currentStyle(state: EditorState): string {
  const { $from } = state.selection; const p = $from.parent; if (p.type === N.heading) return p.attrs.style === 'num' ? `h${p.attrs.level}` : p.attrs.style;
  return p.type === N.paragraph && inBody(state) && $from.node(1).type !== N.table_block ? 'body' : '';
}
export function toggleList(type: NodeType): Command {
  return (state, dispatch) => {
    const { $from } = state.selection; if (!inBody(state)) return false;
    for (let d = $from.depth; d > 0; d--) { const n = $from.node(d); if (n.type === N.list_item) { const list = $from.node(d - 1); if (list.type === type) return liftListItem(N.list_item)(state, dispatch); dispatch?.(state.tr.setNodeMarkup($from.before(d - 1), type)); return true; } }
    return wrapInList(type)(state, dispatch);
  };
}
export const clearFormat: Command = (state, dispatch) => { const { from, to, empty } = state.selection; if (empty) return false; if (dispatch) { let tr = state.tr; for (const m of Object.values(M)) if (m !== M.ins && m !== M.del) tr = tr.removeMark(from, to, m); dispatch(tr); } return true; };
export const setAlign = (align: string): Command => (state, dispatch) => {
  let tr = state.tr; const { from, to, $from } = state.selection; const hit = new Set<number>();
  state.selection.ranges.forEach((r) => state.doc.nodesBetween(r.$from.pos, r.$to.pos, (n, p) => { if (n.type === N.table_cell || n.type === N.table_header) hit.add(p); }));
  for (let d = $from.depth; d > 0; d--) if ($from.node(d).type === N.table_cell || $from.node(d).type === N.table_header) hit.add($from.before(d));
  void from; void to; if (!hit.size) return false; for (const p of hit) tr = tr.setNodeAttribute(p, 'align', align); dispatch?.(tr); return true;
};
/** Finds the enclosing figure or table so contextual tabs can act on it. */
export function enclosing(state: EditorState, ...types: NodeType[]): { node: PMNode; pos: number } | null {
  const s = state.selection; if (s instanceof NodeSelection && types.includes(s.node.type)) return { node: s.node, pos: s.from };
  for (let d = s.$from.depth; d > 0; d--) if (types.includes(s.$from.node(d).type)) return { node: s.$from.node(d), pos: s.$from.before(d) };
  return null;
}
export const setAttr = (name: string, value: unknown, ...types: NodeType[]): Command => (state, dispatch) => { const e = enclosing(state, ...types); if (!e) return false; dispatch?.(state.tr.setNodeAttribute(e.pos, name, value)); return true; };
export const removeBlock = (...types: NodeType[]): Command => (state, dispatch) => { const e = enclosing(state, ...types); if (!e) return false; dispatch?.(state.tr.delete(e.pos, e.pos + e.node.nodeSize).scrollIntoView()); return true; };

/** Delete at the end of a paragraph or heading takes in the first list item after it, as Word does. */
const joinList: Command = (state, dispatch) => {
  const { $from, empty } = state.selection; if (!empty || $from.parentOffset < $from.parent.content.size || ![N.paragraph, N.heading].includes($from.parent.type)) return false; const next = state.doc.resolve($from.after()).nodeAfter; if (next?.isTextblock || next && !/_list$/.test(next.type.name) || !next && $from.depth === 1) return false; for (let d = $from.depth; d > 0; d--) if (/^table_|thanks/.test($from.node(d).type.name)) return false;
  const to = nextText(state.doc, $from.after()); if (to < 0) return false; dispatch?.(state.tr.delete($from.pos, to).scrollIntoView()); return true;
};
/** Backspace at the start of a paragraph after a list joins the last item, as Word does. */
const joinItem: Command = (state, dispatch) => {
  const { $from, empty } = state.selection; if (!empty || $from.parentOffset || $from.depth !== 1 || $from.parent.type !== N.paragraph) return false; let n = state.doc.resolve($from.before()).nodeBefore, p = $from.before(); if (!n || !/_list$/.test(n.type.name)) return false;
  while (n && !n.isTextblock && n.lastChild) { p--; n = n.lastChild; } if (n?.type !== N.paragraph) return false; if (!dispatch) return true; const full = $from.parent.content.size > 0, tr = full ? state.tr.delete(p - 1, $from.pos) : state.tr.delete($from.before(), $from.after()); dispatch((full ? tr : tr.setSelection(TextSelection.create(tr.doc, p - 1))).scrollIntoView()); return true;
};
/** Tab in the last cell adds a row, as in Word. */
const newRow: Command = (state, dispatch, view) => { if (!isInTable(state)) return false; addRowAfter(state, dispatch); if (view && dispatch) goToNextCell(1)(view.state, dispatch); return true; };
export const keys = (ui: Record<string, () => void>): Record<string, Command> => {
  const call = (n: string): Command => () => { ui[n](); return true; };
  return {
    'Mod-z': undo, 'Mod-y': redo, 'Shift-Mod-z': redo, 'Mod-b': toggleMark(M.strong), 'Mod-i': toggleMark(M.em), 'Mod-u': toggleMark(M.underline), 'Mod-=': toggleMark(M.sub), 'Mod-Shift-=': toggleMark(M.sup), 'Mod-Shift-+': toggleMark(M.sup), 'Mod-Space': clearFormat, 'Mod-]': growSize(1), 'Mod-[': growSize(-1), 'Mod-Shift->': growSize(1), 'Mod-Shift-<': growSize(-1), 'Mod-Shift-.': growSize(1), 'Mod-Shift-,': growSize(-1), 'Mod-l': alignText('left'), 'Mod-e': alignText('center'), 'Mod-r': alignText('right'), 'Mod-j': alignText('justify'),
    'Mod-Alt-1': setStyle('h1'), 'Mod-Alt-2': setStyle('h2'), 'Mod-Alt-3': setStyle('h3'), 'Mod-Alt-0': setStyle('body'), 'Mod-Shift-n': setStyle('body'), 'Mod-Shift-l': toggleList(N.bullet_list),
    'Alt-=': call('inlineMath'), 'Mod-Shift-e': call('equation'), 'Mod-s': call('save'), 'Mod-o': call('open'), 'Mod-f': call('find'), 'Mod-h': call('find'), 'Mod-Shift-c': call('cite'), 'Mod-Shift-r': call('xref'), 'Mod-Alt-t': call('track'),
    Tab: chainCommands(goToNextCell(1), newRow, (s, d) => { let k = 0; for (let i = s.selection.$from.depth; i > 0; i--) if (s.selection.$from.node(i).type === N.list_item) k++; return k >= 4 || sinkListItem(N.list_item)(s, d); }, (s, d) => { if (s.selection.$from.parent.type.name.match(/title|authors|abstract|keywords|bio_name/)) return nextField(s, d); return true; }), 'Shift-Tab': chainCommands(goToNextCell(-1), liftListItem(N.list_item), () => true),
    Delete: joinList, Backspace: joinItem, Enter: chainCommands(nextField, splitBib, splitListItem(N.list_item), liftListItem(N.list_item), baseKeymap.Enter), 'Shift-Enter': (s, d) => { if (!s.selection.$from.parent.inlineContent) return false; d?.(s.tr.replaceSelectionWith(N.hard_break.create()).scrollIntoView()); return true; }, 'Mod-a': selectAll,
  };
};

export const rules = inputRules({ rules: [
  new InputRule(/(?:^|[\s({[“‘—–\ufffc])"$/, (s, _m, _a, b) => s.tr.insertText('“', b)), new InputRule(/"$/, '”'),
  new InputRule(/(?:^|[\s({[“])'$/, (s, _m, _a, b) => s.tr.insertText('‘', b)), new InputRule(/'$/, '’'),
  new InputRule(/–-$/, '—'), new InputRule(/--$/, '–'),
  // \alpha and a space give a plain Greek letter in the text font, as many authors like it.
  // \theta_1, \alpha^{ref} and \theta_1^2 work too. The next backslash ends a letter as well.
  new InputRule(/\\([A-Za-z]+)((?:[_^](?:[A-Za-z0-9]|\{[^{}]{1,12}\}))*)([\s,.;:)\]=/\\-])$/, (s, m, a, b) => {
    const c = GREEK_NAMES[m[1]] ?? mathChars[m[1]]; if (!c) return null; const had = s.selection.$from.marks(); if (!m[2]) return s.tr.insertText(c + m[3], a, b);
    const parts = [...m[2].matchAll(/([_^])(?:\{([^{}]*)\}|(.))/g)].map((x) => s.schema.text(x[2] ?? x[3], (x[1] === '_' ? M.sub : M.sup).create().addToSet(had)));
    return s.tr.insertText(c, a, b).insert(a + c.length, [...parts, s.schema.text(m[3], had)]);
  }),
  // Typing $x^2$ makes an inline equation, for people who know LaTeX.
  new InputRule(/\$([^$\s](?:[^$]*[^$\s\\])?)\$$/, (s, m, a, b) => s.tr.replaceWith(a, b, N.inline_math.create({ latex: m[1] }))),
  wrappingInputRule(/^\s*[-*•]\s$/, N.bullet_list), wrappingInputRule(/^\s*1[.)]\s$/, N.ordered_list),
] });

// ---------- sizes, spacing, tables ----------
const BASE_SIZE: Record<string, number> = { title: 24, authors: 11, abstract: 9, keywords: 9, caption: 8, bibitem: 8, bio_name: 8, bio_text: 8 };
function baseSize(state: EditorState): number { const { $from } = state.selection; for (let d = $from.depth; d > 0; d--) { const n = $from.node(d); if (n.type === N.table_block && $from.parent.type !== N.caption) return n.attrs.size; if (n.type === N.thanks) return 8; } return BASE_SIZE[$from.parent.type.name] ?? 10; }
export function fontSize(state: EditorState): number { const { from, to, empty, $from } = state.selection; let m = M.size.isInSet(state.storedMarks ?? $from.marks()); if (!empty) { m = undefined; let first = true; state.doc.nodesBetween(from, to, (n) => { if (n.isText && first) { m = M.size.isInSet(n.marks); first = false; } }); } return m?.attrs.pt ?? baseSize(state); }
export const setSize = (pt: number): Command => (state, dispatch) => {
  const { from, to, empty } = state.selection, base = baseSize(state); if (!state.selection.$from.parent.inlineContent && empty) return false; if (!dispatch) return true;
  if (empty) dispatch(pt === base ? state.tr.removeStoredMark(M.size) : state.tr.addStoredMark(M.size.create({ pt }))); else { let tr = state.tr.removeMark(from, to, M.size); if (pt !== base) tr = tr.addMark(from, to, M.size.create({ pt })); dispatch(tr); } return true;
};
export const SIZES = [6, 7, 8, 9, 10, 11, 12, 14, 16, 18, 20, 24];
export const growSize = (d: 1 | -1): Command => (state, dispatch) => { const s = fontSize(state), next = d > 0 ? SIZES.find((x) => x > s) : SIZES.findLast((x) => x < s); return next ? setSize(next)(state, dispatch) : false; };

/** The body paragraphs in the selection. Text in cells and front matter keeps the journal's format. */
export function paragraphs(state: EditorState): number[] { const out: number[] = []; const { from, to } = state.selection; state.doc.nodesBetween(from, to, (n, p, parent) => { if (n.type === N.table_block || n.type === N.thanks) return false; if (n.type === N.paragraph && parent?.type.name !== 'thanks') out.push(p); return !n.isTextblock; }); return out; }
export const setPara = (attrs: Partial<ParaFormat>): Command => (state, dispatch) => { const l = paragraphs(state); if (!l.length) return false; if (dispatch) { let tr = state.tr; for (const p of l) for (const [k, v] of Object.entries(attrs)) if (state.doc.nodeAt(p)!.attrs[k] !== v) tr = tr.setNodeAttribute(p, k, v); if (tr.docChanged) dispatch(tr); } return true; };
export const paraOf = (state: EditorState): ParaFormat | null => { const p = paragraphs(state)[0]; return p === undefined ? null : state.doc.nodeAt(p)!.attrs as ParaFormat; };
export const alignText = (a: 'left' | 'center' | 'right' | 'justify'): Command => (state, dispatch) => (isInTable(state) ? a !== 'justify' && setAlign(a)(state, dispatch) : setPara({ align: a === 'justify' ? null : a })(state, dispatch));
export const alignOf = (state: EditorState): string => { const c = enclosing(state, N.table_cell, N.table_header); return c ? c.node.attrs.align : paraOf(state)?.align ?? (paraOf(state) ? 'justify' : ''); };

const NUMERIC = /^[+\-−–±<>≤≥~≈]?\s*\d[\d,]*(\.\d+)?\s*(%|°C?|[kKmMµnpGT]?(V|A|W|Hz|Ω|H|F|s|m|g|J|N)|×.*|[a-zµ]{0,3}\d?)?$/;
/** One click for a tidy table: numbers on the decimal point, words on the left, short entries centred, and a width that fits. */
export const autoAlign: Command = (state, dispatch) => {
  const e = enclosing(state, N.table_block); if (!e) return false; if (!dispatch) return true; const table = e.node.child(1), at = e.pos + 1 + e.node.child(0).nodeSize + 1; const g = layoutTable(table, 252, e.node.attrs.size, 'content'); let tr = state.tr;
  const where = new Map<PMNode, number>(); table.forEach((row, ro) => row.forEach((c, co) => { where.set(c, at + ro + 1 + co); }));
  for (let c = 0; c < g.cols; c++) {
    const body = g.cells.filter((x) => x.col === c && x.cs === 1 && x.row >= g.headerRows), texts = body.map((x) => x.node.textContent.trim()).filter((t) => t && !/^[-–—]+$|^n\/?a$/i.test(t)); const num = texts.length > 0 && texts.every((t) => NUMERIC.test(t)), long = texts.some((t) => t.length > 22), points = new Set(texts.map((t) => /\.(\d+)/.exec(t)?.[1].length ?? 0));
    const al = num ? (points.size > 1 || new Set(texts.map((t) => t.replace(/\D.*$/, '').length)).size > 1 ? 'decimal' : 'center') : long || c === 0 && g.cols > 1 && texts.length > 1 ? 'left' : 'center';
    for (const x of g.cells.filter((x) => x.col === c && x.cs === 1)) { const want = x.row < g.headerRows ? (al === 'left' ? 'left' : 'center') : al; if (x.align !== want) tr = tr.setNodeAttribute(where.get(x.node)!, 'align', want); }
  }
  const crowded = !!g.widths, wide = crowded && g.natural.reduce((a, b) => a + b, 0) > 252 * 1.35; if (wide !== e.node.attrs.wide && (wide || !crowded)) tr = tr.setNodeAttribute(e.pos, 'wide', wide); if (tr.docChanged) dispatch(tr); return true;
};
