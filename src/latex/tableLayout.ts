import type { Node as PMNode } from 'prosemirror-model';

export interface Cell { node: PMNode; row: number; col: number; rs: number; cs: number; header: boolean; align: string }
export interface Grid { rows: number; cols: number; cells: Cell[]; headerRows: number; widths: number[] | null; natural: number[] }

const textLen = (n: PMNode) => {
  let best = 0;
  n.forEach((p) => {
    let l = 0;
    p.forEach((c) => { l += c.isText ? c.text!.length : c.type.name === 'inline_math' ? Math.min(20, c.attrs.latex.replace(/\\[a-zA-Z]+|[{}^_]/g, 'x').length) : 4; });
    best = Math.max(best, l);
  });
  return best;
};

/**
 * Resolves spans and picks column widths in points. `widths` is null when the
 * content fits unwrapped. PDF and Word use the same numbers, so tables match.
 */
export function layoutTable(table: PMNode, available: number): Grid {
  const cells: Cell[] = []; const taken: boolean[][] = [];
  table.forEach((row, _o, r) => {
    let c = 0; taken[r] ??= [];
    row.forEach((cell) => {
      while (taken[r][c]) c++;
      const cs = cell.attrs.colspan ?? 1, rs = Math.min(cell.attrs.rowspan ?? 1, table.childCount - r);
      for (let i = 0; i < rs; i++) for (let j = 0; j < cs; j++) (taken[r + i] ??= [])[c + j] = true;
      cells.push({ node: cell, row: r, col: c, rs, cs, header: cell.type.name === 'table_header', align: cell.attrs.align ?? 'center' });
      c += cs;
    });
  });
  const cols = Math.max(1, ...taken.map((t) => t.length)), rows = table.childCount;
  let headerRows = 0;
  while (headerRows < rows && cells.filter((c) => c.row === headerRows).every((c) => c.header) && cells.some((c) => c.row === headerRows)) headerRows++;
  const natural = Array(cols).fill(10);
  for (const c of cells) if (c.cs === 1) natural[c.col] = Math.max(natural[c.col], textLen(c.node) * (c.header ? 4.6 : 4.1) + 2);
  for (const c of cells) if (c.cs > 1) {
    const need = textLen(c.node) * 4.3 + 2, have = natural.slice(c.col, c.col + c.cs).reduce((a, b) => a + b, 0) + 12 * (c.cs - 1);
    if (need > have) for (let i = 0; i < c.cs; i++) natural[c.col + i] += (need - have) / c.cs;
  }
  const room = available - 12 * cols;
  let widths: number[] | null = null;
  if (natural.reduce((a, b) => a + b, 0) > room) {
    // Narrow columns keep their natural width; the rest share what is left.
    widths = Array(cols).fill(0); let left = room, open = natural.map((_, i) => i);
    for (;;) {
      const share = left / open.length, small = open.filter((i) => natural[i] <= share);
      if (!small.length) {
        const total = open.reduce((a, i) => a + Math.sqrt(natural[i]), 0);
        for (const i of open) widths[i] = (left * Math.sqrt(natural[i])) / total;
        break;
      }
      for (const i of small) { widths[i] = natural[i]; left -= natural[i]; }
      open = open.filter((i) => !small.includes(i));
      if (!open.length) break;
    }
    widths = widths.map((w) => Math.round(w * 10) / 10);
  }
  return { rows, cols, cells, headerRows, widths, natural };
}
