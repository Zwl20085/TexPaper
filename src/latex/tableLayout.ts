import type { Node as PMNode } from 'prosemirror-model';

export interface Cell {
  node: PMNode;
  row: number;
  col: number;
  rs: number;
  cs: number;
  header: boolean;
  align: string;
}
export interface Grid {
  /** Rows made of header cells only; merged cells can push the header line further down. */ headCells: number;
  rows: number;
  cols: number;
  cells: Cell[];
  headerRows: number;
  widths: number[] | null;
  natural: number[];
  /** Space on each side of a cell, in points. */ sep: number;
  /** Digits to pad on the left and right, for columns lined up on the decimal point. */ pads: Map<
    PMNode,
    [string, string]
  >;
}

const textLen = (n: PMNode) => {
  let best = 0;
  n.forEach((p) => {
    let l = 0;
    p.forEach((c) => {
      l += c.isText
        ? c.text!.length
        : c.type.name === 'inline_math'
          ? Math.min(20, c.attrs.latex.replace(/\\[a-zA-Z]+|[{}^_]/g, 'x').length)
          : 4;
    });
    best = Math.max(best, l);
  });
  return best;
};

/**
 * Resolves spans and picks column widths in points. `widths` is null when the
 * content fits unwrapped. PDF and Word use the same numbers, so tables match.
 */
const NUM = /^([+\-−–±<>≤≥~≈]?)(\d[\d,]*)?(\.\d+)?(?=$|[\s%*†‡(±×/])/;
/** Invisible digits that line numbers up on the decimal point. */
export function decimalPads(cells: Cell[]): Map<PMNode, [string, string]> {
  const out = new Map<PMNode, [string, string]>();
  const byCol = new Map<number, Cell[]>();
  for (const c of cells)
    if (c.align === 'decimal' && !c.header && c.cs === 1) byCol.set(c.col, [...(byCol.get(c.col) ?? []), c]);
  for (const list of byCol.values()) {
    const parts = list
      .map((c) => {
        const t = c.node.textContent.trim();
        const m = NUM.exec(t);
        return m && (m[2] || m[3]) ? { c, l: m[1] + (m[2] ?? ''), r: (m[3] ?? '') + t.slice(m[0].length) } : null;
      })
      .filter((x) => !!x);
    // 97 % under 96.5 %: only the digits are missing, not the unit.
    const units = parts.map((p) => /[^.\d].*$/.exec(p.r)?.[0] ?? '');
    if (units[0] && units.every((u) => u === units[0]))
      for (const p of parts) p.r = p.r.slice(0, p.r.length - units[0].length);
    const L = parts.reduce((a, b) => (b.l.length > a.length ? b.l : a), ''),
      R = parts.reduce((a, b) => (b.r.length > a.length ? b.r : a), '');
    for (const p of parts) out.set(p.c.node, [L.slice(0, L.length - p.l.length), R.slice(p.r.length)]);
  }
  return out;
}

export function layoutTable(table: PMNode, available: number, size = 8, fit = 'content'): Grid {
  const cells: Cell[] = [];
  const taken: boolean[][] = [];
  table.forEach((row, _o, r) => {
    let c = 0;
    taken[r] ??= [];
    row.forEach((cell) => {
      while (taken[r][c]) c++;
      const cs = cell.attrs.colspan ?? 1,
        rs = Math.min(cell.attrs.rowspan ?? 1, table.childCount - r);
      for (let i = 0; i < rs; i++) for (let j = 0; j < cs; j++) (taken[r + i] ??= [])[c + j] = true;
      cells.push({
        node: cell,
        row: r,
        col: c,
        rs,
        cs,
        header: cell.type.name === 'table_header',
        align: cell.attrs.align ?? 'center',
      });
      c += cs;
    });
  });
  const cols = Math.max(1, ...taken.map((t) => t.length)),
    rows = table.childCount;
  let headerRows = 0;
  while (
    headerRows < rows &&
    cells.filter((c) => c.row === headerRows).every((c) => c.header) &&
    cells.some((c) => c.row === headerRows)
  )
    headerRows++;
  const headCells = headerRows;
  // A merged header cell can reach further down than the first row.
  for (let more = headerRows > 0; more;) {
    const end = Math.max(...cells.filter((c) => c.row < headerRows && c.header).map((c) => c.row + c.rs));
    more = end > headerRows && end < rows;
    if (more) headerRows = end;
  }
  const natural = Array(cols).fill(10);
  const pads = decimalPads(cells);
  for (const c of cells) {
    const p = pads.get(c.node);
    if (p)
      natural[c.col] = Math.max(
        natural[c.col],
        (c.node.textContent.trim().length + p[0].length + p[1].length) * 0.53 * size + 2,
      );
  }
  for (const c of cells)
    if (c.cs === 1)
      natural[c.col] = Math.max(natural[c.col], (textLen(c.node) * (c.header ? 4.6 : 4.1) * size) / 8 + 2);
  for (const c of cells)
    if (c.cs > 1) {
      const need = (textLen(c.node) * 4.3 * size) / 8 + 2,
        have = natural.slice(c.col, c.col + c.cs).reduce((a, b) => a + b, 0) + 12 * (c.cs - 1);
      if (need > have) for (let i = 0; i < c.cs; i++) natural[c.col + i] += (need - have) / c.cs;
    }
  const sum = natural.reduce((a, b) => a + b, 0);
  // Tighten the gaps before wrapping any text.
  const sep = Math.floor(Math.max(cols > 8 ? 2 : 3, Math.min(6, (available - sum) / (2 * cols))) * 10) / 10;
  const room = available - 2 * sep * cols;
  let widths: number[] | null = null;
  if (sum > room + 0.5) {
    // Narrow columns keep their natural width; the rest share what is left.
    widths = Array(cols).fill(0);
    let left = room,
      open = natural.map((_, i) => i);
    for (;;) {
      const share = left / open.length,
        small = open.filter((i) => natural[i] <= share);
      if (!small.length) {
        const total = open.reduce((a, i) => a + Math.sqrt(natural[i]), 0);
        for (const i of open) widths[i] = (left * Math.sqrt(natural[i])) / total;
        break;
      }
      for (const i of small) {
        widths[i] = natural[i];
        left -= natural[i];
      }
      open = open.filter((i) => !small.includes(i));
      if (!open.length) break;
    }
    widths = widths.map((w) => Math.round(w * 10) / 10);
  } else if (fit === 'column') widths = natural.map((w) => Math.floor((w * room * 10) / sum) / 10);
  return { headCells, rows, cols, cells, headerRows, widths, natural, sep, pads };
}
