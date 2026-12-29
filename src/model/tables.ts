import { Fragment, type Node as PMNode } from 'prosemirror-model';
import { EditorState, NodeSelection, Plugin, PluginKey, TextSelection, type Command } from 'prosemirror-state';
import { Decoration, DecorationSet, type EditorView } from 'prosemirror-view';
import {
  addColumn,
  addRow,
  CellSelection,
  deleteColumn,
  deleteRow,
  isInTable,
  selectedRect,
  TableMap,
} from 'prosemirror-tables';
import { ArrowDown, ArrowRight, Move, Plus } from 'lucide';
import { dragNode } from '../editor/drag';
import { schema } from './schema';
import { h, icon } from '../ui/dom';

const N = schema.nodes;
const fresh = (kind: PMNode['type'], align: string) => kind.createAndFill({ align })!;
/** The table at a place, with the row and column edges of its cells. */
interface Spot {
  table: PMNode;
  start: number;
  map: TableMap;
}
const spotAt = (doc: PMNode, start: number): Spot => {
  const table = doc.nodeAt(start - 1)!;
  return { table, start, map: TableMap.get(table) };
};
const cellAt = (t: Spot, row: number, col: number) => t.table.nodeAt(t.map.map[row * t.map.width + col])!;
const rowPos = (t: Spot, row: number) => {
  let p = t.start;
  for (let i = 0; i < row; i++) p += t.table.child(i).nodeSize;
  return p;
};

/** Where merged cells cross the edge, one row or column at a time; each needs a transaction of its own to count from. */
function oneByOne(tr: EditorState['tr'], count: number, f: (one: EditorState['tr']) => void) {
  for (let i = 0; i < count; i++) {
    const one = EditorState.create({ doc: tr.doc }).tr;
    f(one);
    for (const s of one.steps) tr.step(s);
  }
}
/** Adds rows at an edge. Like Word, they take the alignment of the row they were made from. */
function putRows(state: EditorState, start: number, at: number, from: number, count: number) {
  const t = spotAt(state.doc, start),
    { width, height, map } = t.map;
  let tr = state.tr;
  const cut =
    at > 0 &&
    at < height &&
    Array.from({ length: width }, (_, c) => map[(at - 1) * width + c] === map[at * width + c]).some(Boolean);
  if (cut)
    oneByOne(tr, count, (one) =>
      addRow(one, { ...spotAt(one.doc, start), tableStart: start, left: 0, right: width, top: at, bottom: at }, at),
    );
  else {
    const row = () =>
      N.table_row.create(
        null,
        Array.from({ length: width }, (_, c) => {
          const ref = cellAt(t, from, c),
            other = at > from ? (at < height ? at : from - 1) : -1,
            head =
              ref.type === N.table_header &&
              (at <= from || (other >= 0 && cellAt(t, other, c).type === N.table_header));
          return fresh(head ? N.table_header : N.table_cell, ref.attrs.align);
        }),
      );
    tr = tr.insert(rowPos(t, at), Fragment.from(Array.from({ length: count }, row)));
  }
  return tr;
}
const caret = (tr: EditorState['tr'], start: number, row: number, col: number) => {
  const t = spotAt(tr.doc, start);
  return tr
    .setSelection(
      TextSelection.near(tr.doc.resolve(start + t.map.map[row * t.map.width + Math.min(col, t.map.width - 1)] + 1)),
    )
    .scrollIntoView();
};
/** As many rows or columns as are selected. */
export const span = (s: EditorState) => {
  if (!isInTable(s)) return { rows: 1, cols: 1 };
  const r = selectedRect(s);
  return { rows: r.bottom - r.top, cols: r.right - r.left };
};
export const rows =
  (side: -1 | 1): Command =>
  (state, dispatch) => {
    if (!isInTable(state)) return false;
    if (!dispatch) return true;
    const r = selectedRect(state),
      at = side < 0 ? r.top : r.bottom;
    dispatch(
      caret(
        putRows(state, r.tableStart, at, side < 0 ? r.top : r.bottom - 1, r.bottom - r.top),
        r.tableStart,
        at,
        state.doc.resolve(r.tableStart).node(-1).type === N.nomenclature ? 0 : r.left,
      ),
    );
    return true;
  };
function putCols(state: EditorState, start: number, at: number, from: number, count: number) {
  const t = spotAt(state.doc, start),
    { width, height, map } = t.map;
  const tr = state.tr;
  const cut = Array.from(
    { length: height },
    (_, r) =>
      (at > 0 && at < width && map[r * width + at - 1] === map[r * width + at]) ||
      t.map.findCell(map[r * width + from]).bottom - t.map.findCell(map[r * width + from]).top > 1,
  ).some(Boolean);
  if (cut)
    oneByOne(tr, count, (one) =>
      addColumn(one, { ...spotAt(one.doc, start), tableStart: start, left: at, right: at, top: 0, bottom: height }, at),
    );
  else
    for (let r = height - 1; r >= 0; r--) {
      const ref = cellAt(t, r, from),
        kind =
          ref.type === N.table_header && r > 0 && width > 1 && cellAt(t, r, from ? 0 : 1).type !== N.table_header
            ? N.table_cell
            : ref.type;
      tr.insert(
        start + t.map.positionAt(r, at, t.table),
        Fragment.from(Array.from({ length: count }, () => fresh(kind, ref.attrs.align))),
      );
    }
  return tr;
}
export const cols =
  (side: -1 | 1): Command =>
  (state, dispatch) => {
    if (!isInTable(state)) return false;
    if (!dispatch) return true;
    const r = selectedRect(state),
      at = side < 0 ? r.left : r.right;
    dispatch(
      caret(
        putCols(state, r.tableStart, at, side < 0 ? r.left : r.right - 1, r.right - r.left),
        r.tableStart,
        r.top,
        at,
      ),
    );
    return true;
  };
/** Tab in the last cell. */
export const lastRow: Command = (state, dispatch) => {
  if (!isInTable(state)) return false;
  const r = selectedRect(state);
  dispatch?.(caret(putRows(state, r.tableStart, r.bottom, r.bottom - 1, 1), r.tableStart, r.bottom, 0));
  return true;
};
const whole: Command = (state, dispatch) => {
  const { $from } = state.selection;
  for (let d = $from.depth; d > 0; d--)
    if ($from.node(d).type === N.table_block || $from.node(d).type === N.nomenclature) {
      dispatch?.(state.tr.delete($from.before(d), $from.after(d)).scrollIntoView());
      return true;
    }
  return false;
};
/** Backspace on whole rows or columns takes them away; Delete only empties the cells. */
const backspace: Command = (state, dispatch) => {
  const s = state.selection;
  if (!(s instanceof CellSelection)) return false;
  const r = s.isRowSelection(),
    c = s.isColSelection();
  return r && c ? whole(state, dispatch) : r ? deleteRow(state, dispatch) : c ? deleteColumn(state, dispatch) : false;
};

// ---------- the place behind the last cell of a row ----------
/** In Word the cursor can stand behind the last cell, where Enter adds a row. Here the real cursor is at the end of
 * that cell and this mark says that it stands outside. Any other move or edit clears the mark. */
export const endKey = new PluginKey<{ start: number; row: number } | null>('rowEnd');
function toRowEnd(v: EditorView, start: number, row: number) {
  const t = spotAt(v.state.doc, start),
    cell = start + t.map.map[(row + 1) * t.map.width - 1],
    end = cell + v.state.doc.nodeAt(cell)!.nodeSize - 1;
  v.dispatch(
    v.state.tr
      .setSelection(TextSelection.near(v.state.doc.resolve(end), -1))
      .setMeta(endKey, { start, row })
      .scrollIntoView(),
  );
  v.focus();
}
export const rowEnd = new Plugin<{ start: number; row: number } | null>({
  key: endKey,
  state: {
    init: () => null,
    apply: (tr, old) => {
      const m = tr.getMeta(endKey) as { start: number; row: number } | null | undefined;
      return m !== undefined ? m : tr.docChanged || tr.selectionSet ? null : old;
    },
  },
  props: {
    decorations(s) {
      const e = endKey.getState(s);
      if (!e) return null;
      const t = spotAt(s.doc, e.start),
        at = e.start + t.map.map[(e.row + 1) * t.map.width - 1],
        c = s.doc.nodeAt(at);
      return c && DecorationSet.create(s.doc, [Decoration.node(at, at + c.nodeSize, { class: 'rowend' })]);
    },
    handleKeyDown(v, e) {
      const s = v.state,
        at = endKey.getState(s),
        plain = !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey;
      if (!plain) return false;
      if (at) {
        if (e.key === 'Enter') {
          v.dispatch(caret(putRows(s, at.start, at.row + 1, at.row, 1), at.start, at.row + 1, 0));
          return true;
        }
        if (e.key === 'Backspace' || e.key === 'Delete' || e.key === 'ArrowLeft' || e.key === 'End') {
          if (e.key !== 'End') v.dispatch(s.tr.setMeta(endKey, null));
          return true;
        }
        return false;
      }
      if (e.key === 'Backspace') return backspace(s, v.dispatch);
      if (e.key === 'End' && s.selection.empty && isInTable(s)) {
        // End goes to the end of the line first; pressed again there, it goes behind the row.
        const r = selectedRect(s),
          { $head } = s.selection;
        if (
          r.right !== r.map.width ||
          $head.parentOffset < $head.parent.content.size ||
          $head.index(-1) < $head.node(-1).childCount - 1
        )
          return false;
        toRowEnd(v, r.tableStart, r.top);
        return true;
      }
      return false;
    },
  },
});

// ---------- the mouse at the edges of a table ----------
type Hit = { kind: 'end' | 'row' | 'col' | 'addRow' | 'addCol'; start: number; i: number; x: number; y: number };
function hit(v: EditorView, canvas: HTMLElement, x: number, y: number): Hit | null {
  let el: HTMLTableElement | null = null;
  for (const t of v.dom.querySelectorAll('table')) {
    const r = t.getBoundingClientRect();
    if (x >= r.left - 16 && x <= r.right + 14 && y >= r.top - 10 && y <= r.bottom + 4) {
      el = t;
      break;
    }
  }
  if (!el) return null;
  const wrap = (el.closest('.tableWrapper') ?? el).getBoundingClientRect(),
    box = el.getBoundingClientRect(),
    left = Math.max(box.left, wrap.left),
    right = Math.min(box.right, wrap.right),
    view = canvas.getBoundingClientRect();
  if (y < view.top || y > view.bottom) return null;
  const start = v.posAtDOM(el.rows[0]?.parentElement ?? el, 0),
    lines = [...el.rows].map((r) => r.getBoundingClientRect());
  if (!lines.length || v.state.doc.nodeAt(start - 1)?.type !== N.table) return null;
  const inside = lines.findIndex((r) => y >= r.top && y < r.bottom);
  if (x > right && inside >= 0) return { kind: 'end', start, i: inside, x: right, y };
  if (x < left) {
    const ys = [lines[0].top, ...lines.map((r) => r.bottom)],
      k = ys.findIndex((q) => Math.abs(q - y) <= 5);
    return k >= 0
      ? { kind: 'addRow', start, i: k, x: left, y: ys[k] }
      : inside >= 0
        ? { kind: 'row', start, i: inside, x: left, y }
        : null;
  }
  // The strip that selects a column ends where the caption begins, at any zoom.
  const cap = el.closest('.tb')?.querySelector('figcaption')?.getBoundingClientRect(),
    over = cap && cap.bottom <= box.top + 2 ? cap.bottom : -Infinity;
  if (y < box.top + 1 && y > over && x <= right && !el.closest('.nom')) {
    // Merged cells hide some edges, so every row is asked for the edges it shows.
    const t = spotAt(v.state.doc, start),
      xs = new Map<number, number>();
    for (let p = 0; p < t.map.map.length; p++) {
      const r = t.map.findCell(t.map.map[p]);
      if (xs.has(r.left) && xs.has(r.right)) continue;
      const d = v.nodeDOM(start + t.map.map[p]);
      if (d instanceof HTMLElement) {
        const q = d.getBoundingClientRect();
        xs.set(r.left, q.left);
        xs.set(r.right, q.right);
      }
    }
    const l = [...xs].sort((a, b) => a[0] - b[0]),
      near = l.find(([, q]) => Math.abs(q - x) <= 5);
    if (near) return { kind: 'addCol', start, i: near[0], x: near[1], y: box.top };
    for (let k = 0; k + 1 < l.length; k++)
      if (x > l[k][1] && x < l[k + 1][1]) return { kind: 'col', start, i: l[k][0], x, y: box.top };
  }
  return null;
}
const TIPS = {
  end: 'Click, then press Enter for a new row',
  row: 'Select the row',
  col: 'Select the column',
  addRow: 'Insert a row here',
  addCol: 'Insert a column here',
};
/** Word's edges: a plus sign between rows and columns, an arrow that selects them, and the place behind a row. */
export function tableEdges(v: EditorView, canvas: HTMLElement) {
  const sign = h('div', { class: 'tplus', hidden: true }),
    line = h('div', { class: 'tline', hidden: true });
  const glyph = { addRow: icon(Plus, 12), addCol: icon(Plus, 12), row: icon(ArrowRight, 14), col: icon(ArrowDown, 14) };
  document.body.append(line, sign);
  let now: Hit | null = null;
  const show = (n: Hit | null) => {
    now = n;
    sign.hidden = !n || n.kind === 'end';
    line.hidden = !n || !n.kind.startsWith('add');
    canvas.classList.toggle('attend', n?.kind === 'end');
    canvas.classList.toggle('atedge', !!n && n.kind !== 'end');
    if (!n || n.kind === 'end') {
      canvas.title = n ? TIPS.end : '';
      return;
    }
    canvas.title = TIPS[n.kind];
    sign.className = `tplus ${n.kind}`;
    sign.replaceChildren(glyph[n.kind]);
    const across = n.kind === 'row' || n.kind === 'addRow';
    sign.style.left = `${across ? n.x - 17 : n.x - 8}px`;
    sign.style.top = `${across ? n.y - 8 : n.y - 17}px`;
    if (!line.hidden) {
      const el = v.nodeDOM(n.start - 1),
        b = (el instanceof HTMLElement ? el : canvas).getBoundingClientRect();
      Object.assign(
        line.style,
        across
          ? { left: `${n.x}px`, top: `${n.y - 1}px`, width: `${b.width}px`, height: '2px' }
          : { left: `${n.x - 1}px`, top: `${n.y}px`, width: '2px', height: `${b.height}px` },
      );
    }
  };
  // Word's handle at the corner: drag it to move the table, click it to select the table.
  const grab = h(
    'div',
    { class: 'tmove', draggable: 'true', hidden: true, title: 'Drag to move the table. Click to select it.' },
    icon(Move, 12),
  );
  document.body.append(grab);
  let tb: HTMLElement | null = null;
  const corner = (x: number, y: number) => {
    tb = null;
    const view = canvas.getBoundingClientRect();
    for (const t of v.dom.querySelectorAll<HTMLElement>('.tb')) {
      const el = t.querySelector('table');
      if (!el) continue;
      const r = el.getBoundingClientRect(),
        b = t.getBoundingClientRect();
      if (x < r.left - 26 || x > r.right + 14 || y < Math.min(b.top, r.top - 24) || y > r.bottom + 4) continue;
      if (r.top - 20 > view.top) {
        tb = t;
        grab.style.left = `${r.left - 20}px`;
        grab.style.top = `${r.top - 20}px`;
      }
      break;
    }
    grab.hidden = !tb;
  };
  const block = () => {
    const p = tb ? v.posAtDOM(tb, 0) - 1 : -1;
    return p >= 0 && v.state.doc.nodeAt(p)?.type === N.table_block ? p : -1;
  };
  grab.addEventListener('dragstart', (e) => {
    const p = block();
    if (p < 0 || !tb) return e.preventDefault();
    dragNode(v, e, p, tb);
    requestAnimationFrame(() => {
      grab.hidden = true;
    });
  });
  grab.addEventListener('dragend', () => {
    (v as unknown as { dragging: unknown }).dragging = null;
  });
  grab.addEventListener('click', () => {
    const p = block();
    if (p >= 0) {
      v.dispatch(v.state.tr.setSelection(NodeSelection.create(v.state.doc, p)));
      v.focus();
    }
  });
  let busy = 0,
    last: MouseEvent;
  canvas.addEventListener('mousemove', (e) => {
    last = e;
    if (e.buttons) {
      if (now) show(null);
      return;
    }
    if (!busy)
      busy = requestAnimationFrame(() => {
        busy = 0;
        corner(last.clientX, last.clientY);
        show(document.querySelector('.popup, dialog[open]') ? null : hit(v, canvas, last.clientX, last.clientY));
      });
  });
  canvas.addEventListener('mouseleave', (e) => {
    show(null);
    if (!grab.contains(e.relatedTarget as Node | null)) grab.hidden = true;
  });
  canvas.addEventListener(
    'scroll',
    () => {
      grab.hidden = true;
      if (now) show(null);
    },
    { passive: true },
  );
  // A drag that leaves the table takes the rows it went over and goes on into the text, as in Word.
  v.dom.addEventListener('mousedown', (e) => {
    const cell = (e.target as Element).closest?.('td, th'),
      table = cell?.closest('table');
    if (!table || e.button || e.shiftKey || e.ctrlKey || e.metaKey) return;
    const p0 = v.posAtCoords({ left: e.clientX, top: e.clientY })?.pos;
    if (p0 === undefined) return;
    let out = false,
      shot: TextSelection | null = null;
    const over = (m: MouseEvent) => {
      if (!(m.buttons & 1)) return done();
      const r = table.getBoundingClientRect(),
        t = m.target as Node;
      if (
        table.contains(t) ||
        !v.dom.contains(t) ||
        (m.clientY >= r.top && m.clientY <= r.bottom && m.clientX > r.left - 12 && m.clientX < r.right + 12)
      ) {
        out = false;
        shot = null;
        return;
      }
      const doc = v.state.doc,
        p1 = v.posAtCoords({ left: m.clientX, top: m.clientY })?.pos;
      if (p1 === undefined || p0 > doc.content.size) return;
      const $a = doc.resolve(p0);
      let d = $a.depth;
      while (d && $a.node(d).type !== N.table) d--;
      if (!d || (p1 > $a.before(d) && p1 < $a.after(d))) return;
      m.stopPropagation();
      m.preventDefault();
      out = true;
      const down = p1 > p0,
        row = $a.index(d),
        from = down
          ? TextSelection.near(doc.resolve($a.posAtIndex(row, d) + 1), 1).from
          : TextSelection.near(doc.resolve($a.posAtIndex(row + 1, d) - 1), -1).to,
        $h = doc.resolve(p1),
        head = $h.parent.inlineContent ? p1 : TextSelection.near($h, down ? -1 : 1).head;
      shot = TextSelection.create(doc, from, head);
      if (!v.state.selection.eq(shot)) v.dispatch(v.state.tr.setSelection(shot));
    };
    const done = () => {
      window.removeEventListener('mousemove', over, true);
      window.removeEventListener('mouseup', done, true);
      if (out && shot) {
        const last = shot;
        setTimeout(() => {
          if (last.$from.doc === v.state.doc && !v.state.selection.eq(last)) v.dispatch(v.state.tr.setSelection(last));
        });
      }
    };
    window.addEventListener('mousemove', over, true);
    window.addEventListener('mouseup', done, true);
  });
  canvas.addEventListener(
    'mousedown',
    (e) => {
      if (e.button || e.shiftKey || (e.target as Element).closest?.('td, th')) return;
      const n = hit(v, canvas, e.clientX, e.clientY);
      if (!n) return;
      e.preventDefault();
      e.stopPropagation();
      show(null);
      const s = v.state;
      if (n.kind === 'end') return toRowEnd(v, n.start, n.i);
      const t = spotAt(s.doc, n.start),
        { width, height, map } = t.map;
      if (n.kind === 'addRow') v.dispatch(caret(putRows(s, n.start, n.i, Math.max(0, n.i - 1), 1), n.start, n.i, 0));
      else if (n.kind === 'addCol')
        v.dispatch(caret(putCols(s, n.start, n.i, Math.max(0, n.i - 1), 1), n.start, 0, n.i));
      else {
        const at = (p: number) => s.doc.resolve(n.start + map[p]);
        v.dispatch(
          s.tr.setSelection(
            n.kind === 'row'
              ? CellSelection.rowSelection(at(n.i * width), at(n.i * width + width - 1))
              : CellSelection.colSelection(at(n.i), at((height - 1) * width + n.i)),
          ),
        );
      }
      v.focus();
    },
    true,
  );
}
