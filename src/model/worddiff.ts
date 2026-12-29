/** Changes a line of text by touching only the words that differ. AI agents and the boxes with fields use it, so Track Changes shows just what is new. */
import { Fragment, type Node as PMNode } from 'prosemirror-model';
import type { Transaction } from 'prosemirror-state';
import { schema } from './schema';

export const hidden = (n: PMNode) =>
  n.isInline ? n.marks.some((m) => m.type.name === 'del') : n.attrs.tc?.kind === 'del' && !n.isTextblock;
interface Token {
  key: string;
  /** Where it stands. A struck word can lie inside of it. */ at: [number, number][];
  node: PMNode;
}
/** Words, spaces and signs, each with its style. */
function tokens(p: PMNode, start: number): Token[] {
  const out: Token[] = [];
  p.forEach((c, o) => {
    if (hidden(c)) return;
    const marks = c.marks.filter((m) => m.type.name !== 'ins' && m.type.name !== 'del'),
      style = marks
        .map((m) => m.type.name + JSON.stringify(m.attrs))
        .sort()
        .join();
    if (!c.isText) {
      out.push({
        key: `\0${c.type.name}${JSON.stringify(c.attrs)}${style}`,
        at: [[start + o, start + o + c.nodeSize]],
        node: c.mark(marks),
      });
      return;
    }
    for (const m of c.text!.matchAll(/\s+|[\p{L}\p{N}\p{M}]+|[^\s\p{L}\p{N}\p{M}]/gu)) {
      const l = out.at(-1),
        span: [number, number] = [start + o + m.index, start + o + m.index + m[0].length],
        same = (re: RegExp) => re.test(m[0]) && re.test(l!.node.text ?? '');
      if (
        !m.index &&
        l?.node.isText &&
        l.key.endsWith('\0' + style) &&
        (same(/^\s+$/) || same(/^[\p{L}\p{N}\p{M}]+$/u))
      ) {
        const t = l.node.text! + m[0];
        out[out.length - 1] = { key: t + '\0' + style, at: [...l.at, span], node: schema.text(t, marks) };
      } else out.push({ key: m[0] + '\0' + style, at: [span], node: schema.text(m[0], marks) });
    }
  });
  while (/^\s+\0/.test(out.at(-1)?.key ?? '')) out.pop();
  return out;
}
interface Hunk {
  a: [number, number];
  b: [number, number];
}
function diff(a: Token[], b: Token[]): Hunk[] {
  let s = 0;
  while (s < a.length && s < b.length && a[s].key === b[s].key) s++;
  let ea = a.length,
    eb = b.length;
  while (ea > s && eb > s && a[ea - 1].key === b[eb - 1].key) {
    ea--;
    eb--;
  }
  const n = ea - s,
    m = eb - s;
  if (!n && !m) return [];
  if (n * m > 6e6) return [{ a: [s, ea], b: [s, eb] }];
  const w = m + 1,
    L = new Uint16Array((n + 1) * w);
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      L[i * w + j] =
        a[s + i].key === b[s + j].key ? L[(i + 1) * w + j + 1] + 1 : Math.max(L[(i + 1) * w + j], L[i * w + j + 1]);
  const out: Hunk[] = [];
  let i = 0,
    j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && a[s + i].key === b[s + j].key) {
      i++;
      j++;
      continue;
    }
    const i0 = i,
      j0 = j;
    while ((i < n || j < m) && !(i < n && j < m && a[s + i].key === b[s + j].key)) {
      if (j >= m || (i < n && L[(i + 1) * w + j] >= L[i * w + j + 1])) i++;
      else j++;
    }
    // A space that both have in the middle of a rewritten phrase does not cut it in two.
    const l = out.at(-1);
    if (
      l &&
      l.a[1] < s + i0 &&
      a.slice(l.a[1], s + i0).every((t) => /^\s+\0/.test(t.key)) &&
      (l.a[0] < l.a[1] || l.b[0] < l.b[1])
    ) {
      l.a[1] = s + i;
      l.b[1] = s + j;
    } else out.push({ a: [s + i0, s + i], b: [s + j0, s + j] });
  }
  return out;
}
/** Makes one line of text read like another by touching only the words that differ. */
export function textInto(tr: Transaction, pos: number, now: PMNode, want: PMNode) {
  const a = tokens(now, pos + 1),
    b = tokens(want, 0);
  for (const h of diff(a, b).reverse()) {
    const add = Fragment.fromArray(b.slice(...h.b).map((t) => t.node)),
      runs: [number, number][] = [];
    for (const t of a.slice(...h.a))
      for (const [from, to] of t.at) {
        const l = runs.at(-1);
        if (l && l[1] === from) l[1] = to;
        else runs.push([from, to]);
      }
    const at = h.a[0] ? a[h.a[0] - 1].at.at(-1)![1] : (a[0]?.at[0][0] ?? pos + 1 + now.content.size);
    const last = runs.pop();
    if (last) {
      if (add.size) tr.replaceWith(last[0], last[1], add);
      else tr.delete(last[0], last[1]);
      for (const r of runs.reverse()) tr.delete(r[0], r[1]);
    } else if (add.size) tr.insert(at, add);
  }
}
