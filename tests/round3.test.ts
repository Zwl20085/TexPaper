import { describe, expect, it } from 'vitest';
import { blankDoc, schema } from '../src/model/schema';
import { toLatex } from '../src/latex/export';
import { parseLatex } from '../src/latex/parse';

const N = schema.nodes,
  M = schema.marks,
  t = (s: string, ...m: ReturnType<typeof M.strong.create>[]) => schema.text(s, m),
  p = (...c: ReturnType<typeof t>[]) => N.paragraph.create(null, c);
const paper = (...b: ReturnType<typeof p>[]) => {
  const d = blankDoc(),
    k: (typeof d)[] = [];
  d.forEach((n, _o, i) => {
    if (i < 6) k.push(n);
  });
  return N.doc.create(d.attrs, [...k, ...b, d.lastChild!]);
};
const body = (d: ReturnType<typeof paper>) => {
  const o: string[] = [];
  d.forEach((n, _o, i) => {
    if (i > 5 && n.type !== N.bibliography) o.push(JSON.stringify(n.toJSON().content ?? ''));
  });
  return o;
};
const again = (d: ReturnType<typeof paper>) => parseLatex(toLatex(d).tex);

describe('what is typed shows', () => {
  it('keeps repeated spaces and empty lines', () => {
    const d = paper(
      p(t('one a     b')),
      p(),
      p(),
      p(t('   lead and'), t('  bold  ', M.strong.create()), t(' end')),
      p(),
    );
    const x = toLatex(d).tex;
    expect(x).toContain('a \\ \\ \\ \\ b');
    expect(x.match(/^\\emptyline$/gm)?.length).toBe(2);
    expect(body(again(d))).toEqual(body(d).slice(0, 4));
  });
  it('keeps an empty line with a tracked end and a format', () => {
    const tc = { kind: 'ins', author: 'A', date: '2026-01-01T00:00Z' };
    const d = paper(p(t('x')), N.paragraph.create({ tc }), N.paragraph.create({ before: 12 }), p(t('y')));
    const r = again(d);
    expect(r.child(7).attrs.tc).toMatchObject(tc);
    expect(r.child(8).attrs.before).toBe(12);
    expect(r.child(8).content.size).toBe(0);
  });
  it('keeps new character formats and symbols', () => {
    const d = paper(
      p(
        t('sans', M.sans.create()),
        t(' caps', M.smallcaps.create()),
        t(' all', M.allcaps.create()),
        t(' gone', M.strike.create()),
        t('red', M.color.create({ hex: 'C00000' })),
        t(' ① ⑪ ☺ ⚡ \u2003 z'),
      ),
    );
    expect(toLatex(d).unsupported).toEqual([]);
    expect(body(again(d))).toEqual(body(d));
  });
  it('a paper of its own with one empty paragraph prints none', () => {
    expect(toLatex(blankDoc()).tex).not.toContain('emptyline');
  });
});
