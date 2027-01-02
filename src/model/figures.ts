// Figures with several pictures, (a) to (d): their arrangement and order. References such as "Fig. 2(b)" follow their picture.
import type { Node as PMNode } from 'prosemirror-model';
import type { Command, EditorState, Transaction } from 'prosemirror-state';
import { newId, schema, type FigImage } from './schema';
import { enclosing } from '../editor/commands';

const N = schema.nodes;
export const letter = (i: number) => String.fromCharCode(97 + i);
export const picsOf = (n: PMNode) => n.attrs.images as FigImage[];
export const figHere = (s: EditorState) => enclosing(s, N.figure);
const withBreak = ({ br: _br, ...im }: FigImage, br: boolean): FigImage => (br ? { ...im, br: true } : im);
/** The figure is a grid: every picture stands in the middle of a cell, and all cells are equally high. */
export const gridOf = (n: PMNode) => (picsOf(n).length > 1 ? (n.attrs.cell as number) : 0);
/** The same pictures in a new order or fewer of them; `keep` holds their old places. */
function reorder(
  tr: Transaction,
  pos: number,
  keep: number[],
  other: (sub: string) => { target: string; sub: string } | null = () => null,
): Transaction {
  const fig = tr.doc.nodeAt(pos)!,
    old = picsOf(fig),
    id = fig.attrs.id as string;
  // A row that was begun by hand belongs to the place, not to the picture.
  tr.setNodeAttribute(
    pos,
    'images',
    keep.length === 1 && !old[keep[0]].asset
      ? []
      : keep.map((k, i) => withBreak(old[k], keep.length === old.length && !!old[i].br)),
  );
  if (keep.length === 1 && fig.attrs.cell) tr.setNodeAttribute(pos, 'cell', 0).setNodeAttribute(pos, 'frame', false);
  if (id && old.length > 1)
    tr.doc.descendants((n, p) => {
      if (n.type !== N.crossref || n.attrs.target !== id || !n.attrs.sub) return !n.isAtom;
      const k = keep.indexOf(n.attrs.sub.charCodeAt(0) - 97),
        to =
          k < 0
            ? (other(n.attrs.sub) ?? { target: id, sub: '' })
            : { target: id, sub: keep.length > 1 ? letter(k) : '' };
      if (to.sub !== n.attrs.sub) tr.setNodeAttribute(p, 'sub', to.sub);
      if (to.target !== id) tr.setNodeAttribute(p, 'target', to.target);
      return false;
    });
  return tr;
}
/** Moves picture `from` so that it stands before the one that is now at `to`. */
export function movePic(s: EditorState, pos: number, from: number, to: number): Transaction | null {
  const n = s.doc.nodeAt(pos);
  if (n?.type !== N.figure) return null;
  const o = picsOf(n).map((_x, i) => i);
  if (from < 0 || from >= o.length || to < 0 || to > o.length || to === from || to === from + 1) return null;
  o.splice(from, 1);
  o.splice(to > from ? to - 1 : to, 0, from);
  return reorder(s.tr, pos, o);
}
const whole = (tr: Transaction) => tr.setMeta('untracked', true).setMeta('unrecorded', true);
export const removePic =
  (i: number): Command =>
  (s, d) => {
    const f = figHere(s);
    if (!f || picsOf(f.node).length < 2) return false;
    d?.(
      whole(
        reorder(
          s.tr,
          f.pos,
          picsOf(f.node)
            .map((_x, k) => k)
            .filter((k) => k !== i),
        ),
      ),
    );
    return true;
  };
/** Makes one picture a figure of its own, right after this one. Its text becomes the caption. */
export const splitPic =
  (i: number): Command =>
  (s, d) => {
    const f = figHere(s);
    if (!f || picsOf(f.node).length < 2 || !picsOf(f.node)[i]?.asset) return false;
    if (!d) return true;
    const im = picsOf(f.node)[i],
      id = newId('fig');
    const tr = reorder(
      s.tr,
      f.pos,
      picsOf(f.node)
        .map((_x, k) => k)
        .filter((k) => k !== i),
      () => ({ target: id, sub: '' }),
    );
    d(
      whole(
        tr.insert(
          f.pos + tr.doc.nodeAt(f.pos)!.nodeSize,
          N.figure.create(
            { id, wide: false, images: [{ ...withBreak(im, false), width: 1, sub: '' }] },
            N.caption.create(null, im.sub ? schema.text(im.sub) : null),
          ),
        ),
      ),
    );
    return true;
  };
const plain = (n: PMNode) => {
  let t = '';
  n.forEach((c) => {
    t += c.isText ? c.text : c.type === N.inline_math ? `$${c.attrs.latex}$` : '';
  });
  return t.trim();
};
/** Takes the pictures of the next figure into this one. */
export const joinNext: Command = (s, d) => {
  const f = figHere(s),
    nx = f && s.doc.nodeAt(f.pos + f.node.nodeSize);
  if (
    !f ||
    nx?.type !== N.figure ||
    f.node.attrs.tc ||
    nx.attrs.tc ||
    !picsOf(f.node).length ||
    !picsOf(nx).length ||
    picsOf(f.node).length + picsOf(nx).length > 26
  )
    return false;
  if (!d) return true;
  const a = picsOf(f.node),
    b = picsOf(nx),
    at = f.pos + f.node.nodeSize,
    one = b.length === 1,
    cap = nx.firstChild!,
    tr = s.tr;
  tr.doc.descendants((n, p) => {
    if (n.type !== N.crossref || n.attrs.target !== nx.attrs.id) return !n.isAtom;
    tr.setNodeAttribute(p, 'target', f.node.attrs.id);
    tr.setNodeAttribute(
      p,
      'sub',
      one ? letter(a.length) : n.attrs.sub ? letter(a.length + n.attrs.sub.charCodeAt(0) - 97) : '',
    );
    return false;
  });
  tr.delete(at, at + nx.nodeSize);
  const w = (x: FigImage) => ({ ...x, width: Math.min(x.width, 0.48) });
  // Empty cells need a grid to stand in.
  if (gridOf(nx) && !f.node.attrs.cell)
    tr.setNodeAttribute(f.pos, 'cell', gridOf(nx)).setNodeAttribute(f.pos, 'frame', nx.attrs.frame);
  tr.setNodeAttribute(f.pos, 'images', [
    ...a.map((x) => (a.length > 1 ? x : w(x))),
    ...b.map((x) => (one ? { ...w(x), sub: plain(cap) || x.sub } : x)),
  ]);
  if (!one && cap.content.size) {
    const end = f.pos + f.node.nodeSize - 2;
    if (f.node.firstChild!.content.size) tr.insert(end, schema.text(' '));
    tr.insert(tr.mapping.slice(tr.steps.length - 1).map(end), cap.content);
  }
  d(whole(tr));
  return true;
};

const PER = [0, 1, 0.48, 0.32, 0.24, 0.19];
export const perRow = (n: number) => PER[n] ?? Math.floor(96 / n) / 100;
/** The pictures as they come to stand in rows, the same way in the editor, the PDF and Word. */
export function rowsOf(im: FigImage[]): number[][] {
  const r: number[][] = [[]];
  let used = 0;
  im.forEach((x, i) => {
    if ((used + x.width > 1.001 || x.br) && r.at(-1)!.length) {
      r.push([]);
      used = 0;
    }
    r.at(-1)!.push(i);
    used += x.width;
  });
  return r;
}
/** Keeps the mark of a new row only where the row before would have room for the picture. */
export function tidyRows(im: FigImage[]): FigImage[] {
  let used = 0;
  return im.map((x, i) => {
    const full = used + x.width > 1.001,
      br = !!x.br && i > 0;
    used = (br || full ? 0 : used) + x.width;
    return withBreak(x, br && !full);
  });
}
export type Layout = 'stack' | 'two' | 'three' | 'row' | 'top';
export function widths(n: number, l: Layout): number[] {
  return Array.from({ length: n }, (_x, i) =>
    l === 'stack'
      ? 1
      : l === 'two'
        ? perRow(2)
        : l === 'three'
          ? perRow(3)
          : l === 'row'
            ? perRow(n)
            : i
              ? perRow(Math.min(3, n - 1))
              : 1,
  );
}
const setWidths =
  (f: (im: FigImage[]) => number[], anew = false): Command =>
  (s, d) => {
    const e = figHere(s);
    if (!e || picsOf(e.node).length < 2) return false;
    const im = picsOf(e.node);
    if (!anew && gridOf(e.node)) return false;
    const w = f(im);
    if (d) {
      const tr = s.tr.setNodeAttribute(
        e.pos,
        'images',
        im.map((x, i) => ({ ...withBreak(x, !anew && !!x.br), width: w[i] })),
      );
      // Cells keep their shape when they become wider or narrower.
      const max = (l: number[]) => Math.max(...l);
      if (anew && gridOf(e.node))
        tr.setNodeAttribute(e.pos, 'cell', part((gridOf(e.node) * max(w)) / max(im.map((x) => x.width))));
      d(tr);
    }
    return true;
  };
export const arrange = (l: Layout) => setWidths((im) => widths(im.length, l), true);
export const arrangedAs = (l: Layout) => (s: EditorState) => {
  const e = figHere(s);
  if (!e) return false;
  const im = picsOf(e.node);
  return (
    im.length > 1 && !im.some((x) => x.br) && widths(im.length, l).every((w, i) => Math.abs(w - im[i].width) < 0.015)
  );
};
/** Pictures side by side get the same height, whatever their shapes. */
export const sameHeight = (shape: (asset: string) => number): Command =>
  setWidths((im) => {
    const w = im.map((x) => x.width);
    for (const r of rowsOf(im)) {
      if (r.length < 2) continue;
      const all = Math.min(
          0.96,
          r.reduce((a, i) => a + im[i].width, 0),
        ),
        sum = r.reduce((a, i) => a + shape(im[i].asset), 0);
      for (const i of r) w[i] = Math.max(0.05, Math.floor(((all * shape(im[i].asset)) / sum) * 1000) / 1000);
    }
    return w;
  });

// ---------- grids ----------
const part = (x: number) => Math.round(Math.max(0.03, Math.min(1.5, x)) * 1000) / 1000;
/** A figure with empty cells, to be filled one by one. */
export const emptyGrid = (rows: number, cols: number) =>
  N.figure.create(
    {
      id: newId('fig'),
      images: Array.from({ length: rows * cols }, () => ({ asset: '', width: perRow(cols), sub: '' })),
      cell: part(perRow(cols) * 0.72),
    },
    N.caption.create(),
  );
/** The height of the cells that suits most of the pictures. */
export function cellFor(im: FigImage[], shape: (asset: string) => number): number {
  const h = im.map((x) => x.width / shape(x.asset)).sort((a, b) => a - b);
  return part(h[h.length >> 1]);
}
/** Turns a figure into a grid and back. */
export const toggleGrid =
  (shape: (asset: string) => number): Command =>
  (s, d) => {
    const e = figHere(s);
    if (!e || picsOf(e.node).length < 2) return false;
    const im = picsOf(e.node);
    if (gridOf(e.node)) {
      if (im.some((x) => !x.asset)) return false;
      d?.(s.tr.setNodeAttribute(e.pos, 'cell', 0).setNodeAttribute(e.pos, 'frame', false));
      return true;
    }
    d?.(s.tr.setNodeAttribute(e.pos, 'cell', cellFor(im, shape)));
    return true;
  };
export const toggleFrame: Command = (s, d) => {
  const e = figHere(s);
  if (!e || !gridOf(e.node)) return false;
  d?.(s.tr.setNodeAttribute(e.pos, 'frame', !e.node.attrs.frame));
  return true;
};
/** One more row of empty cells, as wide as those of the last full row. */
export const addRow: Command = (s, d) => {
  const e = figHere(s);
  if (!e || !gridOf(e.node)) return false;
  const im = picsOf(e.node),
    rows = rowsOf(im),
    row = rows.reduce((a, b) => (b.length >= a.length ? b : a));
  if (im.length + row.length > 26) return false;
  d?.(
    s.tr.setNodeAttribute(
      e.pos,
      'images',
      tidyRows([
        ...im,
        ...row.map((k, i): FigImage => ({ asset: '', width: im[k].width, sub: '', ...(i ? {} : { br: true }) })),
      ]),
    ),
  );
  return true;
};
/** Dragging the corner of a cell: its column gets the width and every row the height, as in a table. */
export function sizeCell(im: FigImage[], i: number, width: number): FigImage[] {
  const rows = rowsOf(im),
    c = rows.find((r) => r.includes(i))!.indexOf(i);
  const room = Math.min(
    ...rows.filter((r) => c in r).map((r) => 1 - r.reduce((a, k) => a + (k === r[c] ? 0 : im[k].width), 0)),
  );
  const w = Math.max(0.05, Math.min(room, width)),
    // A narrower column must not draw the next row up.
    first = new Set(rows.slice(1).map((r) => r[0])),
    col = new Set(rows.map((r) => r[c]));
  return tidyRows(
    im.map((x, k) => ({
      ...withBreak(x, first.has(k)),
      width: col.has(k) ? Math.floor(w * 1000) / 1000 : x.width,
    })),
  );
}
/** Puts pictures into the empty cells, first into `at`. What finds no cell comes behind, as wide as the last one. */
export function fillCells(im: FigImage[], add: FigImage[], at = -1): FigImage[] {
  const o = [...im],
    left = [...add],
    put = (k: number) => {
      const { width, sub, br } = o[k],
        { asset, from } = left.shift()!;
      o[k] = { asset, width, sub, ...(from ? { from } : {}), ...(br ? { br } : {}) };
    };
  if (left.length && o[at]) put(at);
  for (let k = Math.max(0, at); k < o.length && left.length; k++) if (!o[k].asset) put(k);
  const w = o.length > 1 ? o.at(-1)!.width : o.length + left.length > 1 ? 0.48 : 1;
  return [
    ...o.map((x) => (o.length === 1 ? { ...x, width: Math.min(x.width, w) } : x)),
    ...left.map((x) => ({ ...x, width: w })),
  ];
}
