/** The nomenclature: symbols on the left, what they mean on the right. Inside it is a table of two columns, so rows, pasting from Excel and Track Changes work as in any table. A row of one wide heading cell names a group, such as "Parameters". */
import { Fragment, type Node as PMNode } from 'prosemirror-model';
import { type Command, type EditorState, Plugin, TextSelection, type Transaction } from 'prosemirror-state';
import { CellSelection, __pastedCells as pastedCells, selectedRect } from 'prosemirror-tables';
import { closeHistory } from 'prosemirror-history';
import { isBook } from './layout';
import { newId, schema } from './schema';
import { GREEK_NAMES } from '../latex/chars';

const N = schema.nodes,
  M = schema.marks;
const NAME = /nomenclature|(list of|main) symbols|\bnotations?\b|符号/i;
const para = (c?: Fragment | null) => N.paragraph.create(null, c),
  cell = (p: readonly PMNode[]) => N.table_cell.create({ align: 'left' }, p.length ? [...p] : para());
export const isGroup = (row: PMNode) =>
  row.childCount === 1 && row.firstChild!.type === N.table_header && row.firstChild!.attrs.colspan === 2;
/** About how many letters wide a symbol is printed. */
export const symbolLen = (paras: readonly PMNode[]) =>
  paras.reduce((a, p) => {
    p.forEach((c) => {
      a += c.isText
        ? c.text!.length * (c.marks.some((m) => m.type === M.sub || m.type === M.sup) ? 0.7 : 1)
        : c.type === N.inline_math
          ? (c.attrs.latex as string)
              .replace(/\\(?:mathrm|text|mathbf|bm|mathit|left|right|hat|bar|dot|tilde|vec)\b|[{}^_\s]/g, '')
              .replace(/\\[a-zA-Z]+/g, 'x').length
          : 4;
    });
    return a;
  }, 0);
export const symbolRow = (sym: readonly PMNode[], text: readonly PMNode[], tc: unknown = null) =>
  N.table_row.create({ tc }, [cell(sym), cell(text)]);
export const groupRow = (p: readonly PMNode[], tc: unknown = null) =>
  N.table_row.create({ tc }, N.table_header.create({ align: 'left', colspan: 2 }, p.length ? [...p] : para()));
export const makeNomen = (rows: PMNode[] = []) =>
  N.nomenclature.create({ kind: 'symbols' }, N.table.create(null, rows.length ? rows : [symbolRow([], [])]));
export function nomenAt(
  s: EditorState,
): { node: PMNode; pos: number; row: number; col: number; rowPos: number } | null {
  const { $from } = s.selection;
  for (let d = $from.depth; d > 0; d--)
    if ($from.node(d).type === N.nomenclature)
      return {
        node: $from.node(d),
        pos: $from.before(d),
        row: $from.depth > d ? $from.index(d + 1) : 0,
        col: $from.depth > d + 1 ? $from.index(d + 2) : 0,
        rowPos: $from.depth > d + 1 ? $from.before(d + 2) : $from.pos,
      };
  return null;
}

const blank = (n: PMNode) => {
  let e = true;
  n.descendants((x) => {
    if (x.isInline) e = false;
    return e;
  });
  return e;
};
/** Several cells become one text, with commas between them. */
function joined(cells: readonly PMNode[]): PMNode[] {
  const full = cells.filter((c) => !blank(c));
  if (full.length < 2) return [...((full[0] ?? cells[0])?.children ?? [])];
  let f = Fragment.empty;
  full.forEach((c, i) => {
    if (i) f = f.append(Fragment.from(schema.text(', ')));
    c.forEach((p, _o, k) => {
      if (k) f = f.append(Fragment.from(schema.text(' ')));
      f = f.append(p.content);
    });
  });
  return [para(f)];
}
const proper = (row: PMNode) =>
  (isGroup(row) && row.firstChild!.attrs.rowspan === 1 && row.firstChild!.attrs.align === 'left') ||
  (row.childCount === 2 &&
    row.children.every(
      (c) => c.type === N.table_cell && c.attrs.colspan === 1 && c.attrs.rowspan === 1 && c.attrs.align === 'left',
    ));
/** Whatever an edit or a paste did to the table, it stays a list of symbols with their meanings. */
function repair(state: EditorState): Transaction | null {
  const tr = state.tr;
  state.doc.forEach((n, pos) => {
    if (n.type !== N.nomenclature) return;
    let at = pos + 2;
    n.child(0).forEach((row) => {
      if (!proper(row)) {
        const cells = row.children,
          lone = cells.length === 1 && cells[0].type === N.table_header && cells[0].attrs.colspan > 1,
          a = tr.mapping.map(at),
          b = a + row.nodeSize,
          tc = row.attrs.tc,
          to = lone
            ? groupRow(joined(cells), tc)
            : symbolRow(cells.length ? cells[0].children : [], joined(cells.slice(1)), tc);
        const { $head, empty } = tr.selection,
          inside = empty && $head.pos > a && $head.pos < b,
          k = inside ? Math.min(1, $head.depth > 2 ? $head.index(3) : 0) : 0,
          off = $head.parentOffset;
        tr.replaceWith(a, b, to);
        if (inside) {
          const start = a + 1 + (k && to.childCount > 1 ? to.firstChild!.nodeSize : 0) + 2;
          tr.setSelection(
            TextSelection.near(
              tr.doc.resolve(
                Math.min(start + off, start + to.child(Math.min(k, to.childCount - 1)).firstChild!.content.size),
              ),
            ),
          );
        }
      }
      at += row.nodeSize;
    });
  });
  return tr.docChanged ? tr : null;
}

/** V_dc, \theta_r and R as they are printed: a slanted letter with a lowered index. Null when there is nothing to do. */
export function neat(p: PMNode): PMNode[] | null {
  if (!p.childCount || !p.children.every((c) => c.isText && c.marks.every((m) => m.type === M.ins))) return null;
  const t = p.textContent,
    had = p.firstChild!.marks;
  let i = 0;
  const out: PMNode[] = [];
  const put = (s: string, ...m: ReturnType<typeof M.em.create>[]) => {
    if (s)
      out.push(
        schema.text(
          s,
          m.reduce((a, x) => x.addToSet(a), had),
        ),
      );
  };
  for (const m of t.matchAll(/(\\[A-Za-z]+|\p{L}+)((?:[_^](?:\{[^{}]+\}|[\p{L}\p{N}*]+))*)/gu)) {
    const letter = m[1][0] === '\\' ? GREEK_NAMES[m[1].slice(1)] : m[1],
      alone = /(^|[,;]\s*)$/.test(t.slice(0, m.index)) && /^\s*([,;]|$)/.test(t.slice(m.index + m[0].length));
    if (!letter || (!m[2] && !(alone && [...letter].length === 1))) continue;
    put(t.slice(i, m.index));
    if (/^[A-Za-z]$/.test(letter)) put(letter, M.em.create());
    else put(letter);
    for (const x of m[2].matchAll(/([_^])(?:\{([^{}]+)\}|([^_^]+))/g))
      put(x[2] ?? x[3], (x[1] === '_' ? M.sub : M.sup).create());
    i = m.index + m[0].length;
  }
  put(t.slice(i));
  return i && !(out.length === 1 && out[0].text === t && out[0].marks.length === had.length) ? out : null;
}
const tidySymbol = (auto: () => boolean, state: EditorState, dispatch: (tr: Transaction) => void) => {
  const at = nomenAt(state),
    p = state.selection.$from.parent;
  if (!auto() || !at || at.col || isGroup(at.node.child(0).child(at.row)) || p.type !== N.paragraph) return;
  const to = neat(p);
  if (!to) return;
  const a = state.selection.$from.start();
  dispatch(closeHistory(state.tr.replaceWith(a, a + p.content.size, to)));
};
const cursor = (tr: Transaction, pos: number, back = false) =>
  tr.setSelection(TextSelection.near(tr.doc.resolve(pos), back ? -1 : 1)).scrollIntoView();

/** Enter goes from the symbol to its meaning, and from there to a new row. In an empty last row it leaves the list, as in any list. */
const enter: Command = (state, dispatch) => {
  const at = nomenAt(state),
    { $from, empty } = state.selection;
  if (!at || !empty) return false;
  const table = at.node.child(0),
    row = table.child(at.row),
    group = isGroup(row),
    c = row.child(at.col);
  if (!dispatch) return true;
  if (blank(row) && at.row === table.childCount - 1) {
    let tr = state.tr;
    if (table.childCount > 1) tr = tr.delete(at.rowPos, at.rowPos + row.nodeSize);
    let end = tr.mapping.map(at.pos + at.node.nodeSize);
    const next = tr.doc.nodeAt(end);
    if (!next?.isTextblock) tr = tr.insert(end, para());
    dispatch(cursor(tr, end + 1));
    return true;
  }
  if (!group && !at.col) {
    dispatch(cursor(state.tr, at.rowPos + 1 + row.child(0).nodeSize + 2 + row.child(1).firstChild!.content.size, true));
    return true;
  }
  if ($from.parentOffset < $from.parent.content.size || $from.index($from.depth - 1) < c.childCount - 1) return false;
  const end = at.rowPos + row.nodeSize;
  if (at.row + 1 < table.childCount && blank(table.child(at.row + 1))) {
    dispatch(cursor(state.tr, end + 1));
    return true;
  }
  dispatch(cursor(state.tr.insert(end, symbolRow([], [])), end + 3));
  return true;
};
/** Backspace in an empty row takes the row away. */
const backspace: Command = (state, dispatch) => {
  const at = nomenAt(state);
  if (!at || !state.selection.empty || at.col || state.selection.$from.parentOffset) return false;
  const t = at.node.child(0),
    row = t.child(at.row);
  if (!blank(row) || t.childCount < 2) return false;
  const tr = state.tr.delete(at.rowPos, at.rowPos + row.nodeSize);
  dispatch?.(cursor(tr, at.row ? at.rowPos - 1 : at.rowPos + 1, !!at.row));
  return true;
};
export const nomenPlugin = (auto: () => boolean) =>
  new Plugin({
    appendTransaction: (trs, _o, s) => (trs.some((t) => t.docChanged) ? repair(s) : null),
    props: {
      handlePaste(v, _e, slice) {
        // Rows cut or copied in the paper itself: a pair is a symbol with its meaning, whatever cell the cursor is in.
        if (!nomenAt(v.state)) return false;
        const got = pastedCells(slice);
        if (!got || got.width < 2) return false;
        return addSymbols(
          got.rows.map((r) => [...r.content]),
          true,
        )(v.state, v.dispatch);
      },
      handleKeyDown(v, e) {
        if (e.ctrlKey || e.metaKey || e.altKey || v.composing || !nomenAt(v.state)) return false;
        if (e.key === 'Backspace' && !e.shiftKey) return backspace(v.state, v.dispatch);
        if (e.shiftKey || (e.key !== 'Enter' && e.key !== 'Tab')) return false;
        tidySymbol(auto, v.state, v.dispatch);
        return e.key === 'Enter' && enter(v.state, v.dispatch);
      },
    },
  });

/** A heading for the rows below, such as "Indices" or "Parameters". In such a heading, it goes back to a symbol. */
export const toggleGroup: Command = (state, dispatch) => {
  const at = nomenAt(state);
  if (!at) return false;
  if (!dispatch) return true;
  const row = at.node.child(0).child(at.row),
    end = at.rowPos + row.nodeSize;
  if (isGroup(row))
    dispatch(
      cursor(
        state.tr.replaceWith(at.rowPos, end, symbolRow(row.firstChild!.children, [], row.attrs.tc)),
        at.rowPos + 3,
      ),
    );
  else
    dispatch(
      cursor(
        blank(row) && !row.attrs.tc
          ? state.tr.replaceWith(at.rowPos, end, groupRow([]))
          : state.tr.insert(at.rowPos, groupRow([])),
        at.rowPos + 3,
      ),
    );
  return true;
};

const find = (doc: PMNode, ok: (n: PMNode, i: number) => boolean) => {
  let r = { i: -1, pos: -1 };
  doc.forEach((n, pos, i) => {
    if (r.i < 0 && i >= 5 && ok(n, i)) r = { i, pos };
  });
  return r;
};
/** Goes to the list, or makes it where IEEE wants it: under its own heading, before the introduction. */
export const goNomen: Command = (state, dispatch) => {
  const { doc } = state;
  if (!dispatch) return true;
  const own = find(doc, (n) => n.type === N.nomenclature && n.attrs.tc?.kind !== 'del');
  if (own.i >= 0) {
    dispatch(cursor(state.tr, own.pos + 4));
    return true;
  }
  const head = find(doc, (n) => n.type === N.heading && NAME.test(n.textContent) && n.attrs.tc?.kind !== 'del');
  let at: number,
    tr = state.tr;
  if (head.i >= 0) {
    at = head.pos + doc.child(head.i).nodeSize;
    const next = doc.maybeChild(head.i + 1);
    tr =
      next?.type === N.paragraph && !next.content.size && !next.attrs.tc
        ? tr.replaceWith(at, at + next.nodeSize, makeNomen())
        : tr.insert(at, makeNomen());
  } else {
    let to = find(doc, (n) => n.type === N.heading && n.attrs.level === 1 && n.attrs.style !== 'star');
    if (to.i < 0) to = find(doc, (n) => (isBook(doc) ? n.type === N.bibliography : true));
    const h = N.heading.create({ level: 1, style: 'star', id: newId('sec') }, schema.text('Nomenclature'));
    tr = tr.insert(to.pos, [h, makeNomen()]);
    at = to.pos + h.nodeSize;
  }
  dispatch(cursor(tr, at + 4));
  return true;
};

const SYM = /symbol|notation|variable|符号|变量/i,
  HEAD =
    /symbol|notation|variable|parameter|quantity|description|meaning|definition|name|符号|变量|参数|含义|说明|描述|名称/i,
  UNIT = /^\s*(units?|单位)\b/i;
/** A table that lists symbols, for example one pasted from Word, becomes a nomenclature. */
const tidied = (ps: readonly PMNode[]) =>
  ps.map((p) => {
    const c = neat(p);
    return c ? para(Fragment.from(c)) : p;
  });
function fromRows(rows: readonly PMNode[], own = false): PMNode[] {
  const first = rows[0].children,
    head =
      !own &&
      rows.length > 1 &&
      first.length > 1 &&
      first.some((c) => HEAD.test(c.textContent)) &&
      first.every((c) => c.type === N.table_header || HEAD.test(c.textContent) || UNIT.test(c.textContent) || blank(c)),
    swap = head && first.length > 1 && !SYM.test(first[0].textContent) && SYM.test(first[1].textContent),
    unit = head ? first.findIndex((c) => UNIT.test(c.textContent)) : -1;
  return (head ? rows.slice(1) : rows)
    .filter((r) => !blank(r))
    .map((r) => {
      let c = r.children;
      if (c.length === 1)
        return c[0].attrs.colspan > 1
          ? groupRow(c[0].children, r.attrs.tc)
          : symbolRow(tidied(c[0].children), [], r.attrs.tc);
      const u = unit > 1 && c.length === first.length && !blank(c[unit]) ? c[unit] : null;
      c = c.filter((_x, i) => unit < 2 || c.length !== first.length || i !== unit);
      if (swap) c = [c[1], c[0], ...c.slice(2)];
      let text = joined(c.slice(1));
      if (u) {
        const l = text.at(-1) ?? para();
        text = [
          ...text.slice(0, -1),
          para(
            l.content
              .append(Fragment.from(schema.text(l.content.size ? ' (' : '(')))
              .append(joined([u])[0].content)
              .append(Fragment.from(schema.text(')'))),
          ),
        ];
      }
      return symbolRow(tidied(c[0].children), text, r.attrs.tc);
    });
}
/** With cells selected that hold nothing, as after cutting them, whole rows come in for theirs. */
const emptied =
  (cells: PMNode[][], own: boolean): Command =>
  (state, dispatch) => {
    const s = state.selection;
    if (!(s instanceof CellSelection) || s.$anchorCell.node(-2).type !== N.nomenclature) return false;
    const r = selectedRect(state),
      t = r.table.children,
      old = t.slice(r.top, r.bottom);
    if (!old.every((x) => blank(x) && !x.attrs.tc)) return false;
    const rows = fromRows(
      cells.map((c) => N.table_row.create(null, c)),
      own,
    );
    if (!rows.length) return false;
    if (!dispatch) return true;
    const size = (l: readonly PMNode[]) => l.reduce((a, x) => a + x.nodeSize, 0),
      from = r.tableStart + size(t.slice(0, r.top));
    const tr = state.tr.replaceWith(from, from + size(old), rows);
    dispatch(cursor(tr, from + size(rows) - 1, true));
    return true;
  };
/** Rows of cells pasted at the caret come in as new symbols. Nothing that was there is lost. */
export const addSymbols =
  (cells: PMNode[][], own = false): Command =>
  (state, dispatch) => {
    const at = nomenAt(state);
    if (!at || !(state.selection instanceof TextSelection)) return emptied(cells, own)(state, dispatch);
    const rows = fromRows(
      cells.map((c) => N.table_row.create(null, c)),
      own,
    );
    if (!rows.length) return false;
    if (!dispatch) return true;
    const row = at.node.child(0).child(at.row),
      end = at.rowPos + row.nodeSize,
      from = blank(row) && !row.attrs.tc ? at.rowPos : end;
    const tr = state.tr.replaceWith(from, end, rows);
    dispatch(cursor(tr, from + rows.reduce((a, r) => a + r.nodeSize, 0) - 1, true));
    return true;
  };
/** "V_dc  DC-link voltage": the symbol ends at a tab, at a wide gap, at a sign, or at the first space. */
function fromLine(p: PMNode): PMNode {
  const t = p.textBetween(0, p.content.size, undefined, '\ufffc'),
    m =
      /\s*[\t\u2003]\s*|\s{2,}/.exec(t) ??
      /\s*(?:=|:|\s[-–—]\s)\s*/.exec(t) ??
      (/^\ufffc\s*/.test(t) ? { index: 1, 0: /^\ufffc(\s*)/.exec(t)![1] } : /\s+/.exec(t));
  if (!m || !m.index) return symbolRow([para(p.content)], []);
  return symbolRow(tidied([para(p.content.cut(0, m.index))]), [para(p.content.cut(m.index + m[0].length))]);
}
export const canConvert: Command = (state) => !!source(state);
function source(state: EditorState): { from: number; to: number; rows: () => PMNode[]; id: string } | null {
  const { $from, $to } = state.selection;
  if ($from.depth && $from.node(1).type === N.table_block) {
    const n = $from.node(1);
    return { from: $from.before(1), to: $from.after(1), rows: () => fromRows(n.child(1).children), id: n.attrs.id };
  }
  if ($from.depth !== 1 || $to.depth !== 1 || $from.index(0) < 5 || $from.index(0) === $to.index(0)) return null;
  const l = state.doc.children.slice($from.index(0), $to.index(0) + 1);
  return l.every((n) => n.type === N.paragraph) && l.some((n) => n.content.size)
    ? { from: $from.before(1), to: $to.after(1), rows: () => l.filter((n) => n.content.size).map(fromLine), id: '' }
    : null;
}
export const convert: Command = (state, dispatch) => {
  const s = source(state);
  if (!s) return false;
  if (!dispatch) return true;
  const rows = s.rows(),
    l = makeNomen(rows);
  let tr = state.tr.replaceWith(s.from, s.to, l);
  const end = s.from + l.nodeSize;
  if (!tr.doc.nodeAt(end) || tr.doc.nodeAt(end)!.type === N.bibliography) tr = tr.insert(end, para());
  dispatch(cursor(tr, s.from + 4));
  return true;
};
/** Whether the list has any words in it. */
export const isBlankNomen = (n: PMNode) => blank(n);
