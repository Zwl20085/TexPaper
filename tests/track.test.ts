import { baseKeymap, joinBackward, splitBlock } from 'prosemirror-commands';
import { type Node as PMNode } from 'prosemirror-model';
import { splitListItem } from 'prosemirror-schema-list';
import { type Command, EditorState, TextSelection } from 'prosemirror-state';
import { beforeEach, expect, test, vi } from 'vitest';
import { parseLatex } from '../src/latex/parse';
import { toLatex } from '../src/latex/export';
import { author, changes, decideAll, isTracking, setLayout, tracked } from '../src/model/track';
import { schema } from '../src/model/schema';

const store = new Map<string, string>();
beforeEach(() => {
  globalThis.localStorage ??= {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
  } as never;
  author.name = 'Super Visor';
});
const N = schema.nodes;
const p = (...t: (string | PMNode)[]) =>
  N.paragraph.create(
    null,
    t.map((x) => (typeof x === 'string' ? schema.text(x) : x)),
  );
const base = () =>
  N.doc.create(null, [
    N.title.create(null, schema.text('Title')),
    N.authors.create(),
    N.thanks.create(null, p()),
    N.abstract.create(null, schema.text('Abstract text here.')),
    N.keywords.create(),
    N.heading.create({ id: 'sec:a' }, schema.text('Intro')),
    p('First paragraph of text.'),
    p('Second ', N.inline_math.create({ latex: 'x' }), ' paragraph.'),
    N.bullet_list.create(null, [N.list_item.create(null, p('one')), N.list_item.create(null, p('two'))]),
    N.equation.create({ latex: 'a=b', id: 'eq:1' }),
    p('Third one.'),
    p('Last one.'),
    N.bibliography.create(null, N.bibitem.create({ id: 'r' }, schema.text('Ref one.'))),
  ]);
const start = () => {
  let s = EditorState.create({ doc: base() });
  s = s.apply(setLayout(s, { track: true }));
  expect(isTracking(s)).toBe(true);
  return s;
};
const flat = (d: PMNode) => {
  const o: string[] = [];
  d.forEach((n, _p, i) => {
    if (i > 4)
      o.push(
        JSON.stringify(n.toJSON())
          .replace(/"tc":null,?/g, '')
          .replace(/"id":"[^"]*",?/g, ''),
      );
  });
  return o;
};
const text = (d: PMNode) => d.textBetween(0, d.content.size, '\n', '*').replace(/\n+/g, '\n').trim();
const all = (s: EditorState, yes: boolean) => {
  let r = s;
  decideAll(yes)(s, (t) => {
    r = s.apply(t);
  });
  return r.doc;
};

vi.setConfig({ testTimeout: 60000 });
test('typing, deleting, Enter and joining are recorded and can be undone or kept', () => {
  let s = start();
  const run = (f: Command) =>
    f(s, (t) => {
      s = s.apply(tracked(t, s));
    });
  const at = (t: string, o = 0) => {
    let r = -1;
    s.doc.descendants((n, pos) => {
      if (n.isText && n.text!.includes(t)) r = pos + n.text!.indexOf(t) + o;
    });
    return r;
  };
  const type = (x: string) => {
    for (const c of x) s = s.apply(tracked(s.tr.insertText(c), s));
  };
  s = s.apply(s.tr.setSelection(TextSelection.create(s.doc, at('paragraph of'))));
  type('new ');
  expect(s.selection.head).toBe(at('new ') + 4);
  run(splitBlock);
  type('Q');
  expect(changes(s.doc).length).toBe(1);
  expect(changes(s.doc)[0].text).toBe('new ¶Q');
  // Backspace over one's own text removes it, over old text strikes it.
  const bs = () => {
    const h = s.selection.head;
    if (s.selection.$from.parentOffset === 0) run(joinBackward);
    else s = s.apply(tracked(s.tr.delete(h - 1, h), s));
  };
  bs();
  bs();
  expect(text(s.doc)).toContain('First new paragraph');
  for (let i = 0; i < 6; i++) bs();
  expect(text(s.doc)).toContain('First paragraph');
  expect(changes(s.doc).map((c) => c.kind + c.text)).toEqual(['delt ']);
  expect(text(all(s, true))).toContain('Firsparagraph');
  expect(flat(all(s, false))).toEqual(flat(base()));
  void baseKeymap;
});
test('replacing a selection strikes the old words and adds the new', () => {
  let s = start();
  const from = s.doc.content.size;
  void from;
  let a = 0;
  s.doc.descendants((n, pos) => {
    if (n.isText && n.text === 'Third one.') a = pos;
  });
  s = s.apply(s.tr.setSelection(TextSelection.create(s.doc, a, a + 5)));
  s = s.apply(tracked(s.tr.insertText('F'), s));
  s = s.apply(tracked(s.tr.insertText('g'), s));
  expect(changes(s.doc).map((c) => c.kind + c.text)).toEqual(['delThird', 'insFg']);
  expect(text(all(s, true))).toContain('Fg one.');
  expect(flat(all(s, false))).toEqual(flat(base()));
});
test('random edits: accept gives the plain edit, reject gives the original', () => {
  let seed = 7;
  const rnd = (n: number) => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed % n;
  };
  let done = 0;
  for (let round = 0; round < 1500; round++) {
    let s = start(),
      q = EditorState.create({ doc: base() });
    const lo =
        q.doc.child(0).nodeSize +
        q.doc.child(1).nodeSize +
        q.doc.child(2).nodeSize +
        q.doc.child(3).nodeSize +
        q.doc.child(4).nodeSize,
      hi = q.doc.content.size - q.doc.lastChild!.nodeSize;
    const a = lo + 1 + rnd(hi - lo - 2),
      b = Math.min(hi - 1, a + rnd(40));
    const op = rnd(5),
      sel = TextSelection.between(q.doc.resolve(a), q.doc.resolve(b));
    const act = (st: EditorState) => {
      const t = st.tr.setSelection(TextSelection.between(st.doc.resolve(a), st.doc.resolve(b)));
      const st2 = st.apply(t);
      switch (op) {
        case 0:
          return [st2, st2.tr.insertText('XY')] as const;
        case 1:
          return [st2, st2.tr.deleteSelection()] as const;
        case 2: {
          let r = st2.tr;
          splitBlock(st2, (x) => {
            r = x;
          });
          return [st2, r] as const;
        }
        case 3:
          return [st2, st2.tr.replaceSelectionWith(N.figure.create({ id: 'fig:z' }, N.caption.create()))] as const;
        default:
          return [
            st2,
            st2.tr.replaceSelection(
              schema.nodes.doc
                .create(
                  null,
                  [...Array(5).keys()]
                    .map((i) => q.doc.child(i))
                    .concat([p('P one'), p('P two'), N.bibliography.create()]),
                )
                .slice(lo + 1, lo + 12),
            ),
          ] as const;
      }
    };
    const [q2, qt] = act(q),
      [s2, st] = act(s);
    q = q2.apply(qt);
    s = s2.apply(tracked(st, s2));
    s.doc.check();
    done++;
    const info = `round ${round} op ${op} ${sel.from}-${sel.to}\n${text(s.doc)}`;
    expect(flat(all(s, false)), 'reject ' + info).toEqual(flat(base()));
    expect(text(all(s, true)).replace(/\n/g, '|'), 'accept ' + info).toBe(text(q.doc).replace(/\n/g, '|'));
    if (round % 25 === 0) {
      const back = parseLatex(toLatex(s.doc).tex);
      const l = (d: PMNode) => changes(d).map((c) => c.kind + c.text.replace(/\s+/g, ''));
      expect(l(back), info).toEqual(l(s.doc));
    }
  }
  expect(done).toBe(1500);
});

test('long sessions by two people: rejecting everything gives the original', () => {
  let seed = 99;
  const rnd = (n: number) => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return (seed >> 8) % n;
  };
  for (let round = 0; round < 150; round++) {
    let s = start();
    const log: string[] = [];
    for (let k = 0; k < 14; k++) {
      author.name = rnd(3) ? 'Super Visor' : 'Other One';
      let lo = 0;
      for (let i = 0; i < 5; i++) lo += s.doc.child(i).nodeSize;
      const hi = s.doc.content.size - s.doc.lastChild!.nodeSize;
      const a = lo + 1 + rnd(hi - lo - 2),
        b = Math.min(hi - 1, a + (rnd(2) ? rnd(12) : 0));
      s = s.apply(s.tr.setSelection(TextSelection.between(s.doc.resolve(a), s.doc.resolve(b))));
      const op = rnd(4);
      let t = s.tr;
      if (!s.selection.$from.parent.isTextblock) continue;
      if (op === 0) t = t.insertText('ab');
      else if (op === 1) t = t.deleteSelection();
      else if (op === 2) {
        try {
          splitBlock(s, (x) => {
            t = x;
          });
        } catch {
          continue;
        }
      } else
        joinBackward(s, (x) => {
          t = x;
        });
      log.push(`${op} ${s.selection.from}-${s.selection.to} ${author.name[0]}`);
      const old = s;
      try {
        s = s.apply(tracked(t, s));
        s.doc.check();
        if (text(all(s, false)) !== text(all(old, false)))
          throw new Error('reject changed: ' + text(all(s, false)) + '\nNEW ' + s.doc);
      } catch (e) {
        throw new Error(`${round} ${log.join('; ')}: ${(e as Error).message}\n${old.doc}`);
      }
    }
    expect(text(all(s, false)).replace(/\n/g, '|'), `${round}: ${log.join('; ')}\n${s.doc}`).toBe(
      text(base()).replace(/\n/g, '|'),
    );
    const y = all(s, true);
    y.check();
    expect(changes(y)).toEqual([]);
  }
});

test('random edits through tables, figures and nested lists, by two people', () => {
  const cell = (s: string, h = false) => N[h ? 'table_header' : 'table_cell'].create(null, p(s));
  const li = (...c: PMNode[]) => N.list_item.create(null, c),
    t = (s: string) => schema.text(s);
  const doc = N.doc.create({ layout: { track: true } }, [
    N.title.create(null, t('Title')),
    N.authors.create(),
    N.thanks.create(null, p()),
    N.abstract.create(null, t('Abstract.')),
    N.keywords.create(),
    N.heading.create({ id: 'sec:1' }, t('Introduction')),
    p('The converter is used here.'),
    N.bullet_list.create(null, [
      li(p('First point')),
      li(p('Second point'), N.bullet_list.create(null, [li(p('Nested one')), li(p('Nested two'))])),
      li(p('Third point')),
    ]),
    p('Text before'),
    N.equation.create({ latex: 'a=b', id: 'eq:1' }),
    p('where a is it.'),
    N.heading.create({ level: 2, id: 'sec:2' }, t('Model')),
    N.figure.create({ id: 'fig:1' }, N.caption.create(null, t('Main circuit.'))),
    N.table_block.create({ id: 'tab:1' }, [
      N.caption.create(null, t('Parameters')),
      N.table.create(null, [
        N.table_row.create(null, [cell('Item', true), cell('Value', true)]),
        N.table_row.create(null, [cell('Voltage'), cell('400 V')]),
      ]),
    ]),
    p('After the table.'),
    N.heading.create({ id: 'sec:3' }, t('Conclusion')),
    p('Final words.'),
    N.bibliography.create(null, [N.bibitem.create({ id: 'r1' }, t('One.'))]),
  ]);
  let seed = Number(process.env.SEED ?? 5);
  const rnd = (n: number) => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return (seed >> 8) % n;
  };
  const bad: string[] = [];
  let big = 0;
  for (let round = 0; round < 600; round++) {
    let s = EditorState.create({ doc });
    const log: string[] = [];
    const n = 1 + rnd(5);
    for (let k = 0; k < n; k++) {
      author.name = rnd(3) ? 'Ann' : 'Bob';
      let lo = 0;
      for (let i = 0; i < 5; i++) lo += s.doc.child(i).nodeSize;
      const hi = s.doc.content.size - s.doc.lastChild!.nodeSize,
        a = lo + 1 + rnd(hi - lo - 2),
        b = Math.min(hi - 1, a + (rnd(3) ? rnd(14) : rnd(90)));
      s = s.apply(s.tr.setSelection(TextSelection.between(s.doc.resolve(a), s.doc.resolve(b))));
      if (!(s.selection instanceof TextSelection) || !s.selection.$from.parent.isTextblock) continue;
      const op = rnd(6);
      let tr = s.tr,
        r: typeof tr = tr;
      const old = s;
      if (op === 0) r = tr.insertText('X');
      else if (op === 1) r = tr.deleteSelection();
      else if (op === 2)
        splitBlock(s, (x) => {
          r = x;
        });
      else if (op === 3)
        joinBackward(s, (x) => {
          r = x;
        });
      else if (op === 4)
        splitListItem(N.list_item)(s, (x) => {
          r = x;
        });
      else {
        const cut = s.selection.content();
        s = s.apply(tracked(tr.deleteSelection(), s));
        log.push('cut:' + s.doc);
        const to = lo + 1 + rnd(s.doc.content.size - s.doc.lastChild!.nodeSize - lo - 2);
        s = s.apply(s.tr.setSelection(TextSelection.near(s.doc.resolve(to))));
        r = s.tr.replaceSelection(cut);
      }
      log.push(`${op}@${a}-${b}`);
      if (!r.docChanged) continue;
      try {
        const t2 = tracked(r, s);
        if (t2.getMeta('unrecorded')) break;
        s = s.apply(t2);
        s.doc.check();
      } catch (e) {
        bad.push(`${round} ${log.join(' ')} threw ${(e as Error).message}`);
        break;
      }
      if (s.doc.childCount - old.doc.childCount > 3) big++;
      const no = all(s, false),
        yes = all(s, true);
      const want = JSON.stringify(doc.toJSON()),
        got = JSON.stringify(no.toJSON());
      if (got !== want) {
        let i = 0;
        while (got[i] === want[i]) i++;
        bad.push(
          `${round} ${log.join(' ')} REJECT …${got.slice(i - 80, i + 60)}\n   OLD ${old.doc}\n   NEW ${s.doc}\n   REJ ${no}`,
        );
        break;
      }
      yes.check();
      if (changes(yes).length) {
        bad.push(`${round} ${log.join(' ')} ACCEPT leaves\n   OLD ${old.doc}\n   NEW ${s.doc}\n   ACC ${yes}`);
        break;
      }
    }
  }
  if (bad.length)
    console.log(
      bad.length,
      'bad\n' +
        bad
          .sort((a, b) => a.length - b.length)
          .slice(0, 4)
          .join('\n'),
    );
  void big;
  expect(bad.length).toBe(0);
});
