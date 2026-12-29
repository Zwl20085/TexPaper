// Figures with several pictures, (a) to (d): their arrangement and order. References such as "Fig. 2(b)" follow their picture.
import type { Node as PMNode } from 'prosemirror-model';
import type { Command, EditorState, Transaction } from 'prosemirror-state';
import { newId, schema, type FigImage } from './schema';
import { enclosing } from '../editor/commands';

const N = schema.nodes;
export const letter = (i: number) => String.fromCharCode(97 + i);
export const picsOf = (n: PMNode) => n.attrs.images as FigImage[];
export const figHere = (s: EditorState) => enclosing(s, N.figure);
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
  tr.setNodeAttribute(
    pos,
    'images',
    keep.map((k) => old[k]),
  );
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
    if (!f || picsOf(f.node).length < 2) return false;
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
            { id, wide: false, images: [{ ...im, width: 1, sub: '' }] },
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
    if (used + x.width > 1.001 && r.at(-1)!.length) {
      r.push([]);
      used = 0;
    }
    r.at(-1)!.push(i);
    used += x.width;
  });
  return r;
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
  (f: (im: FigImage[]) => number[]): Command =>
  (s, d) => {
    const e = figHere(s);
    if (!e || picsOf(e.node).length < 2) return false;
    const im = picsOf(e.node),
      w = f(im);
    d?.(
      s.tr.setNodeAttribute(
        e.pos,
        'images',
        im.map((x, i) => ({ ...x, width: w[i] })),
      ),
    );
    return true;
  };
export const arrange = (l: Layout) => setWidths((im) => widths(im.length, l));
export const arrangedAs = (l: Layout) => (s: EditorState) => {
  const e = figHere(s);
  if (!e) return false;
  const im = picsOf(e.node);
  return im.length > 1 && widths(im.length, l).every((w, i) => Math.abs(w - im[i].width) < 0.015);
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
