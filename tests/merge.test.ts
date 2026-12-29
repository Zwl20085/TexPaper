import { describe, expect, it } from 'vitest';
import type { Node as PMNode } from 'prosemirror-model';
import { merge } from '../src/model/merge';
import { blankDoc, schema } from '../src/model/schema';

const paper = (l: string[], attrs = {}) => {
  const b = blankDoc();
  return b.type.create(
    { ...b.attrs, ...attrs },
    [0, 1, 2, 3, 4]
      .map((i) => b.child(i))
      .concat(
        l.map((t) => schema.nodes.paragraph.create(null, schema.text(t))),
        b.lastChild!,
      ),
  );
};
const read = (d: PMNode) => {
  const o: string[] = [];
  d.forEach((n, _p, i) => {
    if (i > 4 && i < d.childCount - 1) o.push(n.textContent);
  });
  return o;
};
const both = (base: string[], mine: string[], file: string[]) => {
  const m = paper(mine),
    f = paper(file),
    r = merge(paper(base), m, f);
  if (!r) return null;
  const l: PMNode[] = [];
  m.forEach((n) => l.push(n));
  for (const h of r.put.reverse())
    l.splice(h.from, h.to - h.from, ...Array.from({ length: h.d - h.c }, (_x, i) => f.child(h.c + i)));
  return read(m.type.create(m.attrs, l));
};
describe('two versions of a paper', () => {
  it('keep the changes of both, and ask when they meet', () => {
    expect(both(['a', 'b', 'c'], ['A', 'b', 'c'], ['a', 'b', 'C', 'd'])).toEqual(['A', 'b', 'C', 'd']);
    expect(both(['a', 'b', 'c'], ['x', 'y', 'a', 'c'], ['a', 'b', 'c', 'z'])).toEqual(['x', 'y', 'a', 'c', 'z']);
    expect(both(['a', 'b'], ['a', 'B'], ['a', 'n', 'b'])).toEqual(['a', 'n', 'B']);
    expect(both(['a', 'b'], ['a', 'x'], ['a', 'y'])).toBeNull();
    expect(both(['a', 'b'], ['a', 'x', 'b'], ['a', 'y', 'b'])).toBeNull();
    expect(both(['a', 'b', 'c'], ['a', 'c'], ['a', 'B', 'c'])).toBeNull();
    expect(both(['a'], ['b'], ['a'])).toEqual(['b']);
  });
  it('settings too', () => {
    const b = paper(['a']),
      r = merge(b, paper(['a'], { issue: 'mine' }), paper(['a'], { running: 'file' }))!;
    expect(r.attrs).toEqual({ running: 'file' });
    expect(r.kept).toBe(true);
    expect(merge(b, paper(['a'], { issue: 'x' }), paper(['a'], { issue: 'y' }))).toBeNull();
    expect(merge(b, b, paper(['a']))).toMatchObject({ put: [], attrs: {}, kept: false });
  });
  it('references go by their keys', () => {
    const refs = (o: Record<string, string>) => {
      const d = paper(['a']),
        l: PMNode[] = [];
      d.forEach((n) =>
        l.push(
          n.type === schema.nodes.bibliography
            ? n.type.create(
                n.attrs,
                Object.entries(o).map(([id, t]) => schema.nodes.bibitem.create({ id }, schema.text(t))),
              )
            : n,
        ),
      );
      return d.type.create(d.attrs, l);
    };
    const go = (b: Record<string, string>, m: Record<string, string>, f: Record<string, string>) => {
      const mine = refs(m),
        r = merge(refs(b), mine, refs(f));
      if (!r) return null;
      const l: PMNode[] = [];
      mine.forEach((n) => l.push(n));
      for (const h of r.put)
        l.splice(h.from, h.to - h.from, ...Array.from({ length: h.d - h.c }, (_x, i) => r.file.child(h.c + i)));
      const o: Record<string, string> = {};
      l.at(-1)!.forEach((n) => {
        o[n.attrs.id] = n.textContent;
      });
      return [o, r.kept];
    };
    expect(go({ a: '1', b: '2' }, { a: '1', b: '2', m: '3' }, { a: '1', b: '2', f: '4' })).toEqual([
      { a: '1', b: '2', m: '3', f: '4' },
      true,
    ]);
    expect(go({ a: '1', b: '2' }, { b: '2' }, { a: '1', b: 'two' })).toEqual([{ b: 'two' }, true]);
    expect(go({}, { m: '1' }, { f: '2' })).toEqual([{ m: '1', f: '2' }, true]);
    expect(go({ a: '1' }, { a: 'x' }, { a: 'y' })).toBeNull();
    expect(go({ a: '1' }, {}, { a: 'y' })).toBeNull();
    expect(go({}, { n: '1' }, { n: '2' })).toBeNull();
    expect(go({}, { n: '1' }, { n: '1', f: '2' })).toEqual([{ n: '1', f: '2' }, false]);
  });
  it('no word gets lost in random edits', () => {
    let s = 3,
      met = 0;
    const rnd = (n: number) => (s = (s * 1103515245 + 12345) % 2147483648) % n;
    for (let k = 0; k < 1500; k++) {
      const base = Array.from({ length: 1 + rnd(8) }, (_x, i) => `p${i}`),
        edit = (who: string) => {
          const l = [...base];
          for (let i = rnd(3); i >= 0; i--) {
            const at = rnd(l.length + 1),
              t = `${who}${i}`;
            if (rnd(3) === 0) l.splice(at, 0, t);
            else if (rnd(2)) l.splice(at, 1);
            else if (at < l.length) l[at] = t;
          }
          return l;
        };
      const mine = edit('m'),
        file = edit('f'),
        r = both(base, mine, file);
      if (!r) {
        met++;
        continue;
      }
      for (const x of new Set([...mine, ...file]))
        expect(r.includes(x), `${base}|${mine}|${file}|${r}|${x}`).toBe(
          !base.includes(x) || (mine.includes(x) && file.includes(x)),
        );
      const order = (l: string[]) => expect(r.filter((x) => l.includes(x))).toEqual(l.filter((x) => r.includes(x)));
      order(mine);
      order(file);
    }
    expect(met).toBeGreaterThan(100);
    expect(met).toBeLessThan(1400);
  });
});
