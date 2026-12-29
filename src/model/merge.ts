import type { Node as PMNode } from 'prosemirror-model';
import { schema } from './schema';
import { notesOf } from '../editor/voice';

const N = schema.nodes;
/** Headings and equations without a number have no label in the file, so their inner names differ. */
const bare = (n: PMNode) =>
  (n.type === N.heading && n.attrs.style === 'star') || (n.type === N.equation && !n.attrs.numbered)
    ? n.type.create({ ...n.attrs, id: '' }, n.content)
    : n;
export const same = (p: PMNode, q: PMNode) => p.eq(q) || bare(p).eq(bare(q));
/** The blocks from `a` to `b` of the old paper became those from `c` to `d` of the new one. */
export interface Hunk {
  a: number;
  b: number;
  c: number;
  d: number;
}
export function hunks(old: PMNode, now: PMNode): Hunk[] {
  let s = 0,
    x = old.childCount,
    y = now.childCount;
  while (s < x && s < y && same(old.child(s), now.child(s))) s++;
  while (x > s && y > s && same(old.child(x - 1), now.child(y - 1))) {
    x--;
    y--;
  }
  const n = x - s,
    m = y - s;
  if (!n && !m) return [];
  if (!n || !m || n * m > 1e6) return [{ a: s, b: x, c: s, d: y }];
  const w = m + 1,
    eq = new Uint8Array(n * m),
    L = new Uint32Array((n + 1) * w);
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      L[i * w + j] = (eq[i * m + j] = +same(old.child(s + i), now.child(s + j)))
        ? L[(i + 1) * w + j + 1] + 1
        : Math.max(L[(i + 1) * w + j], L[i * w + j + 1]);
  const out: Hunk[] = [];
  for (let i = 0, j = 0; i < n || j < m;) {
    if (i < n && j < m && eq[i * m + j]) {
      i++;
      j++;
      continue;
    }
    const h = { a: s + i, b: 0, c: s + j, d: 0 };
    while ((i < n || j < m) && !(i < n && j < m && eq[i * m + j]))
      if (j >= m || (i < n && L[(i + 1) * w + j] >= L[i * w + j + 1])) i++;
      else j++;
    h.b = s + i;
    h.d = s + j;
    out.push(h);
  }
  return out;
}
export interface Merge {
  /** The file, with the references of both when both changed them. The blocks to put in come from here. */ file: PMNode;
  /** Blocks of the open paper, and the blocks of the file that take their place. In order. */ put: {
    from: number;
    to: number;
    c: number;
    d: number;
  }[];
  attrs: Record<string, unknown>;
  /** The open paper has something that the file does not. */ kept: boolean;
}
const bibAt = (d: PMNode) => {
  let at = -1;
  d.forEach((n, _p, i) => {
    if (n.type === N.bibliography) at = i;
  });
  return at;
};
const withChild = (d: PMNode, i: number, n: PMNode) => d.type.create(d.attrs, d.content.replaceChild(i, n), d.marks);
/** References are told apart by their keys, and their order does not matter, because they are numbered by citation. Null when both changed the same one. */
function mergeRefs(base: PMNode, mine: PMNode, file: PMNode): PMNode | null {
  const by = (l: PMNode) => {
      const m = new Map<string, PMNode>();
      l.forEach((n) => m.set(n.attrs.id, n));
      return m.size === l.childCount ? m : null;
    },
    b = by(base),
    m = by(mine),
    f = by(file);
  if (!b || !m || !f) return null;
  const eq = (x?: PMNode, y?: PMNode) => (x && y ? x.eq(y) : x === y),
    out: PMNode[] = [];
  for (const k of new Set([...m.keys(), ...f.keys(), ...b.keys()])) {
    const o = b.get(k),
      x = m.get(k),
      y = f.get(k);
    if (!eq(x, o) && !eq(y, o) && !eq(x, y)) return null;
    const n = eq(x, o) ? y : x;
    if (n) out.push(n);
  }
  return base.type.create(mine.attrs, out);
}
/** What the file brings that the open paper does not have yet, or null when both changed the same block or setting. */
export function merge(base: PMNode, mine: PMNode, file: PMNode): Merge | null {
  let refs = false;
  {
    const b = bibAt(base),
      x = bibAt(mine),
      y = bibAt(file);
    if (b >= 0 && x >= 0 && y >= 0) {
      const o = base.child(b),
        p = mine.child(x),
        q = file.child(y);
      if (!o.eq(p) && !o.eq(q) && !p.eq(q)) {
        const n = mergeRefs(o, p, q);
        if (!n) return null;
        refs = !n.eq(q);
        base = withChild(base, b, p);
        file = withChild(file, y, n);
      }
    }
  }
  const m = hunks(base, mine),
    t = hunks(base, file),
    put: Merge['put'] = [],
    attrs: Record<string, unknown> = {};
  let kept = refs || m.length > 0;
  for (const h of t) {
    // Two insertions at one place have no order; anything else that only touches is clear.
    if (m.some((k) => (h.a < k.b && k.a < h.b) || (h.a === h.b && k.a === k.b ? h.a === k.a : false))) return null;
    const by = m.reduce((n, k) => (k.b <= h.a ? n + k.d - k.c - (k.b - k.a) : n), 0);
    put.push({ from: h.a + by, to: h.b + by, c: h.c, d: h.d });
  }
  const j = (v: unknown) => JSON.stringify(v);
  for (const k of Object.keys(file.attrs)) {
    if (k === 'voice') continue;
    const b = j(base.attrs[k]),
      x = j(mine.attrs[k]),
      y = j(file.attrs[k]);
    if (x !== b && x !== y) kept = true;
    if (y === b || y === x) continue;
    if (x !== b) return null;
    attrs[k] = file.attrs[k];
  }
  // Recordings are taken one by one: each side may have made or deleted some.
  const [vb, vx, vy] = [base, mine, file].map((d) => new Set(notesOf(d).map((n) => n.id))),
    add = notesOf(file).filter((n) => !vb.has(n.id) && !vx.has(n.id)),
    stay = notesOf(mine).filter((n) => vy.has(n.id) || !vb.has(n.id));
  if (add.length || stay.length < vx.size) attrs.voice = [...stay, ...add];
  if ([...vx].some((i) => !vb.has(i) && !vy.has(i)) || [...vb].some((i) => vy.has(i) && !vx.has(i))) kept = true;
  return { file, put, attrs, kept };
}
