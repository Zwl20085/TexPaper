import type { Node as PMNode } from 'prosemirror-model';
import { alpha, rawFloats, rawLabels, roman, type Numbering, type Target } from './numbering';
import { keptText, leftOut, oldNames } from './final';
import { COPY, newId, schema } from './schema';
import { DEFAULT_LAYOUT, isBook, slim } from './layout';

/**
 * Books for Wiley-IEEE Press. A book is an ordinary paper document with `look: 'book'`: first-level headings are chapters,
 * and the heading styles "star", "appendix" and "part" make unnumbered chapters, appendices and parts.
 */
export type Section = {
  from: number;
  to: number;
  kind: 'front' | 'part' | 'chapter' | 'end';
  style: string;
  title: string;
  label: string;
};

/** The pieces a book is edited in: title page, each part and chapter, and what follows the last one. */
export function sections(doc: PMNode, num?: Numbering): Section[] {
  const out: Section[] = [{ from: 0, to: 0, kind: 'front', style: '', title: 'Title page', label: '' }];
  doc.forEach((n, pos) => {
    const k = n.type.name;
    if (k === 'heading' && n.attrs.level === 1)
      out.push({
        from: pos,
        to: pos,
        kind: n.attrs.style === 'part' ? 'part' : 'chapter',
        style: n.attrs.style,
        title: n.textContent,
        label: num?.headings.get(pos)?.trim() ?? '',
      });
    else if (k === 'bibliography')
      out.push({ from: pos, to: pos, kind: 'end', style: '', title: 'References and author', label: '' });
    out.at(-1)!.to = pos + n.nodeSize;
  });
  return out;
}
export const sectionAt = (list: Section[], pos: number) => {
  let i = list.length - 1;
  while (i > 0 && list[i].from > pos) i--;
  return i;
};

/** Chapter numbers in front of everything, as the book class does it, and one reference list for each chapter. */
export function bookNumbering(doc: PMNode, final = false): Numbering {
  const out = leftOut(doc, final),
    lost = new Set<string>();
  const targets = new Map<string, Target>(),
    headings = new Map<number, string>(),
    order: string[] = [],
    sig: string[] = ['book'],
    cited = new Set<string>();
  const notes: NonNullable<Numbering['notes']> = [];
  const refs: NonNullable<Numbering['refs']> = [{ from: 0, ids: [], targets: new Map() }];
  let part = 0,
    chap = 0,
    app = 0,
    fig = 0,
    tab = 0,
    eq = 0,
    alg = 0,
    fn = 0,
    chapter = 0,
    /** In a part or a chapter without a number the sections have none either. */ plain = false;
  const h = [0, 0, 0, 0],
    path = ['', '', '', ''];
  const put = (id: string, t: Target) => {
    sig.push(`${id}=${t.num}`);
    if (id && !targets.has(id)) targets.set(id, t);
  };
  const top = () => (app ? alpha(app) : String(chap)),
    of = (x: number) => (app || chap ? `${top()}.${x}` : String(x));
  doc.descendants((n, pos) => {
    if (out(n)) {
      if (n.attrs.id) lost.add(n.attrs.id);
      return false;
    }
    switch (n.type.name) {
      case 'text':
        return false;
      case 'heading': {
        const { level, id, style } = n.attrs;
        if (level === 1) refs.push({ from: pos, ids: [], targets: new Map() });
        if (level === 1) chapter = pos;
        if (level === 1 && style !== 'part') fn = 0;
        if (level === 1) plain = style === 'star' || style === 'part';
        if (style === 'part') {
          const num = roman(++part);
          headings.set(pos, `Part ${num}`);
          put(id, { kind: 'sec', num, pos, text: n.textContent, word: 'Part' });
          return true;
        }
        if (style === 'star') {
          headings.set(pos, '');
          sig.push('*' + level);
          return true;
        }
        if (plain) {
          headings.set(pos, '');
          put(id, {
            kind: 'sec',
            num: `“${keptText(n, out)}”`,
            pos,
            text: keptText(n, out),
            named: true,
            word: 'Section',
          });
          return true;
        }
        let num: string;
        if (level === 1) {
          if (style === 'appendix' || app) app++;
          else chap++;
          h.fill(0);
          fig = tab = eq = alg = 0;
          num = top();
        } else {
          h[level - 1]++;
          for (let i = level; i < 4; i++) h[i] = 0;
          num = [top(), ...h.slice(1, level)].join('.');
        }
        headings.set(pos, level === 1 && app ? `Appendix ${num}` : `${num}  `);
        path[level - 1] = id;
        put(id, {
          kind: 'sec',
          num,
          pos,
          text: keptText(n, out),
          app: app > 0,
          word: level > 1 ? 'Section' : app ? 'Appendix' : 'Chapter',
          path: path.slice(0, level),
        });
        return true;
      }
      case 'figure':
        put(n.attrs.id, { kind: 'fig', num: of(++fig), pos, text: n.textContent, word: 'Figure' });
        return true;
      case 'table_block':
        put(n.attrs.id, { kind: 'tab', num: of(++tab), pos, text: n.firstChild!.textContent, word: 'Table' });
        return true;
      case 'raw_block':
        for (const f of rawFloats(n.attrs.latex)) {
          const num = of(f.kind === 'fig' ? ++fig : f.kind === 'tab' ? ++tab : ++alg);
          sig.push(f.kind + num);
          for (const id of f.labels)
            put(id, {
              kind: f.kind,
              num,
              pos,
              text: f.text,
              raw: true,
              word: { fig: 'Figure', tab: 'Table', alg: 'Algorithm' }[f.kind],
            });
        }
        for (const id of rawLabels(n.attrs.latex)) put(id, { kind: 'sec', num: id, pos, text: id, raw: true });
        return false;
      case 'equation':
        if (n.attrs.numbered) put(n.attrs.id, { kind: 'eq', num: of(++eq), pos, text: n.attrs.latex });
        else sig.push('e');
        return false;
      case 'bibliography':
        // The page about the authors is a chapter of its own.
        chapter = pos;
        fn = 0;
        return true;
      case 'bibitem':
        put(n.attrs.id, { kind: 'cite', num: '', pos, text: n.textContent });
        sig.push(n.textContent);
        return true;
      case 'citation': {
        const r = refs.at(-1)!;
        for (const id of n.attrs.ids as string[]) {
          if (!cited.has(id)) {
            cited.add(id);
            order.push(id);
          }
          if (!r.ids.includes(id)) r.ids.push(id);
        }
        sig.push('c' + n.attrs.ids.join());
        return false;
      }
      case 'crossref':
        sig.push('r' + n.attrs.target + n.attrs.bare);
        return false;
      case 'footnote':
        notes.push({ chapter, pos, num: ++fn, text: n.attrs.text, gone: n.marks.some((m) => m.type.name === 'del') });
        sig.push('f' + n.attrs.text);
        return false;
    }
    return true;
  });
  oldNames(lost, targets, COPY);
  for (const r of refs) {
    let k = 0;
    r.ids = r.ids.filter((id) => targets.has(id));
    for (const id of r.ids) r.targets.set(id, { ...targets.get(id)!, num: String(++k) });
  }
  return { targets, headings, order, refs, notes, sig: sig.join('|') };
}

const N = schema.nodes,
  t = (s: string) => schema.text(s),
  p = (s = '') => N.paragraph.create(null, s ? t(s) : null);
const hd = (s: string, level = 1, style = 'num') =>
  N.heading.create({ level, id: newId('sec'), style }, s ? t(s) : null);
export function blankBook(): PMNode {
  return N.doc.create({ journal: '', issue: '', layout: slim({ ...DEFAULT_LAYOUT, look: 'book' }) }, [
    N.title.create(),
    N.authors.create(),
    N.thanks.create(null, p()),
    N.abstract.create(),
    N.keywords.create(),
    hd('Preface', 1, 'star'),
    p(),
    hd('Introduction'),
    p(),
    hd('Background', 2),
    p(),
    hd('Second Chapter'),
    p(),
    N.bibliography.create(),
    N.biography.create({ photo: '' }, [N.bio_name.create(), N.bio_text.create()]),
  ]);
}

/** Every index entry, sorted letter by letter the way Wiley asks, with the numbers of its marks. */
export interface IndexLine {
  term: string;
  marks: number[];
  subs: { term: string; marks: number[] }[];
}
export const splitTerm = (s: string): [string, string] => {
  const [a = '', ...b] = s
    .split('!')
    .map((x) => x.trim())
    .filter(Boolean);
  return [a, b.join(' ')];
};
export function indexLines(doc: PMNode): IndexLine[] {
  const all = new Map<string, IndexLine>();
  let k = 0;
  // Marks in text that is not printed, or printed once per chapter, count but have no page of their own.
  doc.descendants((n, _p, par) => {
    if (n.type.name !== 'index_mark') return !n.isText;
    k++;
    const [a, b] = splitTerm(n.attrs.term);
    if (!a || ['abstract', 'keywords', 'bibitem'].includes(par!.type.name)) return false;
    let l = all.get(a);
    if (!l) all.set(a, (l = { term: a, marks: [], subs: [] }));
    if (!b) l.marks.push(k);
    else {
      let s = l.subs.find((x) => x.term === b);
      if (!s) l.subs.push((s = { term: b, marks: [] }));
      s.marks.push(k);
    }
    return false;
  });
  const key = (s: string) =>
      s
        .toLowerCase()
        .replace(/^(the|an?|of|in|for|and|with|to) /, '')
        .replace(/[^\p{L}\p{N}]/gu, ''),
    by = (a: { term: string }, b: { term: string }) =>
      key(a.term).localeCompare(key(b.term), 'en') || a.term.localeCompare(b.term, 'en');
  const out = [...all.values()].sort(by);
  for (const l of out) l.subs.sort(by);
  return out;
}
export const initialOf = (s: string) => /^\p{L}/u.exec(s.normalize('NFD'))?.[0].toUpperCase() ?? '#';
export { isBook };
