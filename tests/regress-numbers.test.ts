import { EditorState } from 'prosemirror-state';
import { expect, test } from 'vitest';
import { numbering } from '../src/editor/plugins';
import { blankDoc, schema } from '../src/model/schema';

const N = schema.nodes;
test('[UU1] a block that is put in again keeps its number on the page', () => {
  const b = blankDoc(),
    parts = [0, 1, 2, 3, 4].map((i) => b.child(i)),
    fig = N.figure.create({ id: 'fig:a' }, N.caption.create(null, schema.text('Waves.'))),
    eq = N.equation.create({ id: 'eq:a', latex: 'x', numbered: true });
  let s = EditorState.create({
    doc: N.doc.create(b.attrs, [...parts, fig, eq, N.paragraph.create(null, schema.text('Words')), b.lastChild!]),
    plugins: [numbering],
  });
  const at = (type: string) => {
      let p = -1;
      s.doc.descendants((n, q) => {
        if (n.type.name === type) p = q;
      });
      return p;
    },
    has = (type: string) => {
      const p = at(type),
        n = s.doc.nodeAt(p)!;
      return numbering
        .getState(s)!
        .deco.find(p, p + n.nodeSize)
        .some((d) => d.from === p && d.to === p + n.nodeSize);
    };
  for (const t of ['figure', 'equation']) {
    expect(has(t)).toBe(true);
    const n = s.doc.nodeAt(at(t))!;
    s = s.apply(s.tr.setNodeMarkup(at(t), null, { ...n.attrs }));
    expect([t, has(t)]).toEqual([t, true]);
    const m = s.doc.nodeAt(at(t))!;
    s = s.apply(s.tr.replaceWith(at(t), at(t) + m.nodeSize, m));
    expect([t, has(t)]).toEqual([t, true]);
  }
});
