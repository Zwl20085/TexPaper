import type { Node as PMNode } from 'prosemirror-model';
import { schema } from './schema';

const N = schema.nodes;
/** Headings and equations without a number have no label in the file, so their inner names differ. */
const bare = (n: PMNode) => (n.type === N.heading && n.attrs.style === 'star' || n.type === N.equation && !n.attrs.numbered ? n.type.create({ ...n.attrs, id: '' }, n.content) : n);
export const same = (p: PMNode, q: PMNode) => p.eq(q) || bare(p).eq(bare(q));
/** The blocks from `a` to `b` of the old paper became those from `c` to `d` of the new one. */
export interface Hunk { a: number; b: number; c: number; d: number }
export function hunks(old: PMNode, now: PMNode): Hunk[] {
  let s = 0, x = old.childCount, y = now.childCount; while (s < x && s < y && same(old.child(s), now.child(s))) s++; while (x > s && y > s && same(old.child(x - 1), now.child(y - 1))) { x--; y--; }
  const n = x - s, m = y - s; if (!n && !m) return []; if (!n || !m || n * m > 1e6) return [{ a: s, b: x, c: s, d: y }];
  const w = m + 1, eq = new Uint8Array(n * m), L = new Uint32Array((n + 1) * w); for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i * w + j] = (eq[i * m + j] = +same(old.child(s + i), now.child(s + j))) ? L[(i + 1) * w + j + 1] + 1 : Math.max(L[(i + 1) * w + j], L[i * w + j + 1]);
  const out: Hunk[] = []; for (let i = 0, j = 0; i < n || j < m;) { if (i < n && j < m && eq[i * m + j]) { i++; j++; continue; } const h = { a: s + i, b: 0, c: s + j, d: 0 }; while ((i < n || j < m) && !(i < n && j < m && eq[i * m + j])) if (j >= m || i < n && L[(i + 1) * w + j] >= L[i * w + j + 1]) i++; else j++; h.b = s + i; h.d = s + j; out.push(h); } return out;
}
export interface Merge { /** Blocks of the open paper, and the blocks of the file that take their place. In order. */ put: { from: number; to: number; c: number; d: number }[]; attrs: Record<string, unknown>; /** The open paper has something that the file does not. */ kept: boolean }
/** What the file brings that the open paper does not have yet, or null when both changed the same block or setting. */
export function merge(base: PMNode, mine: PMNode, file: PMNode): Merge | null {
  const m = hunks(base, mine), t = hunks(base, file), put: Merge['put'] = [], attrs: Record<string, unknown> = {}; let kept = m.length > 0;
  for (const h of t) {
    // Two insertions at one place have no order; anything else that only touches is clear.
    if (m.some((k) => (h.a < k.b && k.a < h.b) || (h.a === h.b && k.a === k.b ? h.a === k.a : false))) return null;
    const by = m.reduce((n, k) => (k.b <= h.a ? n + k.d - k.c - (k.b - k.a) : n), 0); put.push({ from: h.a + by, to: h.b + by, c: h.c, d: h.d });
  }
  const j = (v: unknown) => JSON.stringify(v); for (const k of Object.keys(file.attrs)) { const b = j(base.attrs[k]), x = j(mine.attrs[k]), y = j(file.attrs[k]); if (x !== b && x !== y) kept = true; if (y === b || y === x) continue; if (x !== b) return null; attrs[k] = file.attrs[k]; }
  return { put, attrs, kept };
}
