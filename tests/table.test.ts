import { describe, expect, it } from 'vitest';
import { Fragment } from 'prosemirror-model';
import { EditorState, TextSelection, type Command } from 'prosemirror-state';
import { CellSelection, mergeCells, TableMap, tableEditing } from 'prosemirror-tables';
import { makeTable, schema } from '../src/model/schema';
import { cols, lastRow, rows } from '../src/model/tables';
import { blankDoc } from '../src/model/schema';
import { toLatex } from '../src/latex/export';
import { parseLatex } from '../src/latex/parse';

const N = schema.nodes;
const start = (r: number, c: number) => {
  const b = blankDoc();
  const kids = b.content.content.slice();
  kids.splice(kids.length - 1, 0, makeTable(r, c));
  return EditorState.create({ doc: b.copy(Fragment.from(kids)), plugins: [tableEditing()] });
};
const table = (s: EditorState) => {
  let at = -1;
  s.doc.descendants((n, p) => {
    if (n.type === N.table) at = p;
  });
  return { at, node: s.doc.nodeAt(at)!, map: TableMap.get(s.doc.nodeAt(at)!) };
};
const put = (s: EditorState, r: number, c: number, r2 = r, c2 = c) => {
  const t = table(s),
    p = (a: number, b: number) => t.at + 1 + t.map.map[a * t.map.width + b];
  return s.apply(
    s.tr.setSelection(
      r === r2 && c === c2
        ? TextSelection.near(s.doc.resolve(p(r, c) + 1))
        : (CellSelection.create(s.doc, p(r, c), p(r2, c2)) as never),
    ),
  );
};
const run = (s: EditorState, c: Command) => {
  let o = s;
  expect(
    c(s, (tr) => {
      o = s.apply(tr);
    }),
  ).toBe(true);
  o.doc.check();
  expect(table(o).map.problems).toBeNull();
  return o;
};

describe('rows and columns', () => {
  it('takes alignment from the neighbour and keeps one heading row', () => {
    let s = start(3, 3);
    const t = table(s);
    s = s.apply(s.tr.setNodeAttribute(t.at + 1 + t.map.map[7], 'align', 'decimal'));
    s = run(put(s, 2, 0), rows(1));
    const m = table(s);
    expect(m.map.height).toBe(4);
    expect(m.node.child(3).child(1).attrs.align).toBe('decimal');
    s = run(put(s, 0, 0), rows(1));
    expect(table(s).node.child(0).firstChild!.type).toBe(N.table_header);
    expect(table(s).node.child(1).firstChild!.type).toBe(N.table_cell);
    s = run(put(s, 1, 0), cols(-1));
    expect(table(s).map.width).toBe(4);
    expect(table(s).node.child(0).firstChild!.type).toBe(N.table_header);
    expect(table(s).node.child(2).firstChild!.type).toBe(N.table_cell);
  });
  it('adds as many as are selected, and Tab adds one', () => {
    let s = start(4, 4);
    s = run(put(s, 1, 1, 2, 2), rows(-1));
    expect(table(s).map.height).toBe(6);
    s = run(put(s, 1, 0, 2, 2), cols(1));
    expect(table(s).map.width).toBe(7);
    s = run(put(s, 5, 6), lastRow);
    expect(table(s).map.height).toBe(7);
  });
  it('stays a proper table with merged cells, wherever rows and columns go', () => {
    let x = 7;
    const R = (n: number) => {
      x = (x * 1103515245 + 12345) & 0x7fffffff;
      return Math.floor(x / 65536) % n;
    };
    for (let k = 0; k < 250; k++) {
      let s = start(2 + R(4), 2 + R(4));
      for (let i = 0; i < 6; i++) {
        const { map } = table(s),
          r = R(map.height),
          c = R(map.width),
          r2 = Math.min(map.height - 1, r + R(3)),
          c2 = Math.min(map.width - 1, c + R(3)),
          op = R(5);
        s = put(s, r, c, r2, c2);
        if (op === 0) {
          let o = s;
          mergeCells(s, (tr) => {
            o = s.apply(tr);
          });
          s = o;
          continue;
        }
        const before = table(s).map;
        s = run(s, [rows(-1), rows(1), cols(-1), cols(1)][op - 1]);
        const now = table(s).map;
        expect(
          op < 3
            ? now.height > before.height && now.width === before.width
            : now.width > before.width && now.height === before.height,
        ).toBe(true);
      }
    }
  });
  it('keeps every cell when it is saved and opened again', () => {
    let x = 11;
    const R = (n: number) => {
      x = (x * 1103515245 + 12345) & 0x7fffffff;
      return Math.floor(x / 65536) % n;
    };
    const show = (t: ReturnType<typeof table>) =>
      t.node.content.content
        .map((r) =>
          r.content.content
            .map(
              (c) =>
                `${c.attrs.colspan}x${c.attrs.rowspan}[${c.content.content
                  .map((p) => p.textContent)
                  .join('/')
                  .replace(/^\/+|\/+$/g, '')}]`,
            )
            .join(' '),
        )
        .join(' | ');
    for (let k = 0; k < 400; k++) {
      let s = start(1 + R(5), k % 3 ? 1 + R(4) : 1),
        n = 0;
      const long = R(4) === 0;
      for (let i = 0; i < 4; i++) {
        const { map } = table(s),
          r = R(map.height),
          c = R(map.width);
        s = put(s, r, c, Math.min(map.height - 1, r + R(3)), Math.min(map.width - 1, c + R(3)));
        let o = s;
        mergeCells(s, (tr) => {
          o = s.apply(tr);
        });
        s = o;
      }
      const { at, node } = table(s);
      const cells: number[] = [];
      node.descendants((c, p) => {
        if (c.type === N.table_cell || c.type === N.table_header) cells.push(at + 1 + p);
      });
      let tr = s.tr;
      for (const p of cells.reverse()) {
        const c = tr.doc.nodeAt(p)!,
          type = R(6) ? c.type : c.type === N.table_cell ? N.table_header : N.table_cell;
        const lines = Array.from({ length: 1 + R(3) }, () =>
          N.paragraph.create(
            null,
            R(5) ? schema.text(`w${++n}${long ? ' some longer words that need a line of their own' : ''}`) : null,
          ),
        );
        tr = tr.replaceWith(
          p,
          p + c.nodeSize,
          type.create({ ...c.attrs, align: ['left', 'center', 'right', 'decimal'][R(4)] }, lines),
        );
      }
      s = s.apply(tr);
      const tex = toLatex(s.doc).tex,
        back = EditorState.create({ doc: parseLatex(tex) });
      expect(show(table(back)), tex.slice(tex.indexOf('\\begin{tabular}'), tex.indexOf('\\end{tabular}'))).toBe(
        show(table(s)),
      );
    }
  });
});
