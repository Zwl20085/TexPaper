/** Author lines and references as fields. The text of the paper stays what it is: it is cut into pieces here, and a change puts it together again with every piece nobody touched as it was. */
import { Fragment, type Mark, type Node as PMNode } from 'prosemirror-model';
import { schema } from './schema';
import { hidden } from './worddiff';

const em = schema.marks.em,
  lit = (s: string) => (s ? Fragment.from(schema.text(s)) : Fragment.empty);
/** The letters of a line. An equation or another object counts as one. */
export const letters = (f: Fragment) => {
  let s = '';
  f.forEach((n) => {
    s += n.isText ? n.text! : '\ufffc'.repeat(n.nodeSize);
  });
  return s;
};
/** A line as it reads with all tracked changes accepted. */
export const visible = (n: PMNode): Fragment => {
  const o: PMNode[] = [];
  n.forEach((c) => {
    if (!hidden(c)) o.push(c.mark(c.marks.filter((m: Mark) => m.type.name !== 'ins')));
  });
  return Fragment.fromArray(o);
};
const each = (f: Fragment, g: (n: PMNode) => PMNode) => {
  const o: PMNode[] = [];
  f.forEach((n) => o.push(g(n)));
  return Fragment.fromArray(o);
};
const italic = (f: Fragment) => each(f, (n) => n.mark(em.create().addToSet(n.marks))),
  upright = (f: Fragment) => each(f, (n) => n.mark(em.removeFromSet(n.marks)));
const slanted = (f: Fragment) => {
  let k = 0;
  f.forEach((n) => {
    if (em.isInSet(n.marks)) k++;
  });
  return k && k === f.childCount ? 'all' : k ? 'some' : 'none';
};
/** Without spaces at the ends. */
export const trimmed = (f: Fragment) => {
  const s = letters(f),
    a = /^\s*/.exec(s)![0].length;
  return f.cut(a, Math.max(a, s.trimEnd().length));
};

// ---------- references ----------
export type RefType = 'article' | 'conference' | 'book' | 'thesis' | 'web' | 'text';
export const REF_TYPES: [RefType, string][] = [
  ['article', 'Journal article'],
  ['conference', 'Conference paper'],
  ['book', 'Book'],
  ['thesis', 'Thesis'],
  ['web', 'Website, standard or other'],
  ['text', 'Plain text'],
];
/** `sep` stands before a piece, `pre` and `post` are its signs, such as “vol.” or the quotation marks. Without a value they are the usual ones. */
interface Piece {
  k: string;
  sep: Fragment | null;
  pre: Fragment | null;
  v: Fragment;
  post: Fragment | null;
}
export interface Ref {
  type: RefType;
  pieces: Piece[];
  tail: Fragment | null;
}
const KEYS: Record<RefType, string[]> = {
  article: ['author', 'title', 'journal', 'volume', 'number', 'pages', 'date', 'doi', 'url'],
  conference: ['author', 'title', 'booktitle', 'place', 'date', 'pages', 'doi', 'url'],
  book: ['author', 'title', 'edition', 'publisher', 'date', 'doi', 'url'],
  thesis: ['author', 'title', 'thesis', 'school', 'date', 'doi', 'url'],
  web: ['author', 'title', 'journal', 'date', 'url'],
  text: ['text'],
};
const RANK = [
  'author',
  'title',
  'thesis',
  'edition',
  'journal',
  'booktitle',
  'publisher',
  'school',
  'place',
  'volume',
  'number',
  'pages',
  'date',
  'doi',
  'url',
];
/** The fields to show: those of the type, and whatever else the reference holds. */
export const keysOf = (type: RefType, r: Ref): string[] => {
  if (type === 'text') return ['text'];
  const own = KEYS[type];
  return [...own, ...r.pieces.map((p) => p.k).filter((k) => !own.includes(k) && k !== 'text')];
};
export const valueOf = (r: Ref, k: string): Fragment => r.pieces.find((p) => p.k === k)?.v ?? Fragment.empty;

const MON =
    '(?:Jan|Feb|Mar|Apr|May|June?|July?|Aug|Sept?|Oct|Nov|Dec|Spring|Summer|Fall|Autumn|Winter|First|Second|Third|Fourth)[a-z]*\\.?',
  DAY = new RegExp(`^${MON}\\s+\\d{1,2}(?:\\s*[-–]\\s*(?:${MON}\\s+)?\\d{1,2})?$`),
  YEAR = /^(?:1[89]|20)(?:\d\d|XX|xx)[a-z]?$/;
const DATE = new RegExp(
  `^(?:${MON}(?:\\s*[/–-]\\s*${MON})?(?:\\s+\\d{1,2}(?:\\s*[-–]\\s*(?:${MON}\\s+)?\\d{1,2})?,?)?\\s+|(?:\\d\\w+|First|Second|Third|Fourth)\\s+[Qq]uart\\.?,?\\s+)?(?:1[89]|20)(?:\\d\\d|XX|xx)[a-z]?$`,
);
const KINDS: [string, RegExp][] = [
  ['volume', /^(vol\.\s*|vol\s+)(.+)()$/i],
  ['number', /^(no\.\s*|no\s+)(.+)()$/i],
  ['pages', /^(pp?\.\s*)(.+)()$/i],
  ['doi', /^(doi:?\s*|(?:doi:?\s*)?https?:\/\/(?:dx\.)?doi\.org\/)(10\.\S+)()$/i],
  ['url', /^(\[Online\]\.?\s*(?:Available:?\s*)?|Available:?\s*|)(https?:\S+)()$/i],
  ['edition', /^()(\S+(?: \S+)?)(\s+ed\.)$/i],
  ['thesis', /^()((?:Ph\.?\s?D|M\.?\s?(?:S|Sc|Eng|Phil)|B\.|Master|Doctoral|Diploma).*(?:dissertation|thesis))()$/i],
  ['booktitle', /^(in\s+)(.+)()$/],
];

export function parseRef(f: Fragment): Ref {
  const s = letters(f),
    plain: Ref = { type: 'text', pieces: [{ k: 'text', sep: null, pre: null, v: f, post: null }], tail: null };
  if (!s.trim()) return { type: 'article', pieces: [], tail: null };
  const slant: boolean[] = [];
  f.forEach((n) => {
    for (let i = 0; i < n.nodeSize; i++) slant.push(!!em.isInSet(n.marks));
  });
  const stop = /\.\s*$/.exec(s)?.index ?? s.trimEnd().length,
    pieces: Piece[] = [];
  let at = 0;
  const cut = (a: number, b: number) => f.cut(a, b);
  const put = (k: string, a: number, b: number, pre = 0, post = 0) => {
    pieces.push({ k, sep: cut(at, a), pre: cut(a, a + pre), v: cut(a + pre, b - post), post: cut(b - post, b) });
    at = b;
  };
  let quoted = false;
  const q = /[“"‟]/.exec(s),
    end = q ? s.slice(q.index + 1).search(/[”"]/) : -1;
  let from = -1,
    to = -1;
  if (q && end > 0) {
    quoted = true;
    from = q.index;
    to = q.index + 1 + end + 1;
  } else {
    // Without quotation marks, the title of a book is the first thing in italics.
    for (let i = 0; i < stop;) {
      if (!slant[i]) {
        i++;
        continue;
      }
      let j = i;
      while (j < stop && slant[j]) j++;
      if (!/^[\s,.]*(et al\.?[\s,]*)?$/.test(s.slice(i, j))) {
        from = i;
        to = j;
        break;
      }
      i = j;
    }
  }
  if (from < 0) return plain;
  const lead = s.slice(0, from).replace(/[\s,]+$/, '');
  if (!quoted && (/\d{4}/.test(lead) || (from && lead.length === from))) return plain;
  if (lead) put('author', 0, lead.length);
  if (quoted) {
    const inner = s.slice(from + 1, to - 1),
      last = /[,.]\s*$/.exec(inner)?.[0].length ?? 0;
    let b = to;
    if (s[b] === ',' && !last) b++;
    put('title', from, b, 1, b - to + 1 + last);
  } else {
    const last = /[\s,.]*$/.exec(s.slice(from, to))![0].length;
    put('title', from, to - last);
  }
  // The rest is cut at its commas, but not inside italics and not in an address.
  const spots: [number, number][] = [];
  let i = at;
  while (i < stop && /[\s,.]/.test(s[i])) i++;
  let a = i;
  while (i < stop) {
    const t = s.slice(i),
      gap =
        /^(?:,\s+|\.\s+(?=\[Online\]|doi:|Accessed|Available)|\s+(?=\[Online\]))/i.exec(t)?.[0] ??
        (/\bed\.$/.test(s.slice(a, i)) ? /^\s+/.exec(t)?.[0] : undefined);
    if (
      !gap ||
      (/^\[Online\]$/i.test(s.slice(a, i)) && /^\./.test(gap)) ||
      (/^Accessed(?: on)?:?\s*(?:\d{1,2}\s+)?[A-Z][a-z]+\.?(?:\s+\d{1,2})?$/.test(s.slice(a, i)) &&
        /^,\s+\d{4}\b/.test(t)) ||
      i + gap.length >= stop ||
      (slant[i] && slant[i + gap.length]) ||
      (/https?:\/\/\S*$/.test(s.slice(a, i)) && !/^,?\s/.test(t))
    ) {
      i++;
      continue;
    }
    spots.push([a, i]);
    i += gap.length;
    a = i;
  }
  if (a < stop) spots.push([a, stop]);
  let main = false;
  const first = quoted ? '' : 'publisher';
  let school = false,
    more = 0;
  for (let x = 0; x < spots.length; x++) {
    let [b, e] = spots[x];
    if (x + 1 < spots.length && DAY.test(s.slice(b, e)) && YEAR.test(s.slice(...spots[x + 1]))) e = spots[++x][1];
    const t = s.slice(b, e),
      have = (k: string) => pieces.some((p) => p.k === k);
    if (DATE.test(t) && !have('date')) {
      put('date', b, e);
      continue;
    }
    const hit = KINDS.map(([k, re]) => [k, re.exec(t)] as const).find(([k, m]) => m && !have(k));
    if (hit) {
      const [k, m] = hit;
      put(k, b, e, m![1].length, m![3].length);
      if (k === 'booktitle') main = true;
      if (k === 'thesis') school = true;
      continue;
    }
    // What says nothing about itself goes together with its neighbour of the same kind.
    while (x + 1 < spots.length && !(quoted && !main && !school && slant[b] && !slant[spots[x + 1][0]])) {
      const [c, d] = spots[x + 1],
        u = s.slice(c, d);
      if (DATE.test(u) || DAY.test(u) || KINDS.some(([, re]) => re.test(u))) break;
      e = d;
      x++;
    }
    const k =
      first && !have(first)
        ? first
        : school && !have('school')
          ? 'school'
          : have('booktitle') && !have('place')
            ? 'place'
            : quoted && !main && !have('journal') && !have('volume')
              ? 'journal'
              : `more${more++ || ''}`;
    if (k === 'journal') main = true;
    put(k, b, e);
  }
  const has = (k: string) => pieces.some((p) => p.k === k),
    type: RefType = !quoted
      ? 'book'
      : has('booktitle')
        ? 'conference'
        : has('thesis')
          ? 'thesis'
          : has('url') && !has('volume')
            ? 'web'
            : 'article';
  return { type, pieces, tail: f.cut(at) };
}

/** The usual signs around a value. */
function signs(k: string, type: RefType, v: Fragment): [string, string] {
  const s = letters(v);
  switch (k) {
    case 'title':
      return type === 'book' ? ['', ''] : ['“', /[?!]$/.test(s) ? '”' : ',”'];
    case 'volume':
      return ['vol. ', ''];
    case 'number':
      return ['no. ', ''];
    case 'pages':
      return [/[-–,]/.test(s) ? 'pp. ' : 'p. ', ''];
    case 'booktitle':
      return ['in ', ''];
    case 'edition':
      return ['', ' ed.'];
    case 'doi':
      return ['doi: ', ''];
    case 'url':
      return ['[Online]. Available: ', ''];
    default:
      return ['', ''];
  }
}
const slants = (k: string, type: RefType) =>
  (k === 'journal' && type !== 'web') || k === 'booktitle' || (k === 'title' && type === 'book');
const JOIN: Partial<Record<string, RegExp>> = {
  doi: /^\s*(?:doi:\s*)?(?:https?:\/\/(?:dx\.)?doi\.org\/)?/i,
  volume: /^\s*vol\.\s*/i,
  number: /^\s*no\.\s*/i,
  pages: /^\s*pp?\.\s*/i,
  booktitle: /^\s*in\s+(?=\S)/,
  edition: /^/,
};
/** Puts a reference together with new values. Pieces that were not changed keep their signs, also unusual ones. */
export function buildRef(r: Ref, values: Map<string, Fragment>, type: RefType = r.type): Fragment {
  if (type === 'text') return values.get('text') ?? valueOf(r, 'text');
  const anew = type !== r.type;
  let l: Piece[] = r.pieces
    .filter((p) => p.k !== 'text')
    .map((p) =>
      anew
        ? {
            ...p,
            sep: null,
            pre: null,
            post: null,
            v: slants(p.k, type)
              ? slanted(p.v) === 'none'
                ? italic(p.v)
                : p.v
              : slants(p.k, r.type)
                ? upright(p.v)
                : p.v,
          }
        : { ...p },
    );
  for (const [k, raw] of values) {
    if (k === 'text') continue;
    let v = trimmed(raw);
    const i = l.findIndex((p) => p.k === k),
      was = l[i];
    const rest = letters(v),
      typed = JOIN[k]?.exec(rest)?.[0].length ?? 0;
    if (typed) v = v.cut(typed);
    if (k === 'edition') v = v.cut(0, letters(v).replace(/\s+ed(ition|\.)?$/i, '').length);
    if (k === 'title')
      v = v.cut(0, letters(v).replace(/[,.]$/, (c) => (c === '.' && /\b[A-Z]\.$/.test(letters(v)) ? c : '')).length);
    if (was?.v.eq(v)) continue;
    if (k === 'pages') {
      const t = letters(v),
        at = /^\w+(\s*-+\s*)\w+$/.exec(t);
      if (at) {
        const x = t.indexOf(at[1]);
        v = v
          .cut(0, x)
          .append(lit('–'))
          .append(v.cut(x + at[1].length));
      }
    }
    const next = l[i + 1];
    if (!v.size) {
      if (i < 0) continue;
      l.splice(i, 1);
      if (next) next.sep = null;
      continue;
    }
    if (slants(k, type) && slanted(v) === 'none' && (!was || slanted(was.v) === 'all')) v = italic(v);
    if (was) {
      const [a0, b0] = signs(k, type, was.v),
        [a, b] = signs(k, type, v);
      l[i] = { ...was, v, pre: a !== a0 ? null : was.pre, post: b !== b0 ? null : was.post };
      continue;
    }
    const own = KEYS[type].includes(k) ? KEYS[type] : RANK,
      rank = own.indexOf(k);
    let to = l.findIndex((p) => own.indexOf(p.k) > rank);
    if (k === 'doi') {
      const seen = l.findIndex((p) => /^Accessed/i.test(letters(p.v)));
      if (seen >= 0) to = to < 0 ? seen : Math.min(to, seen);
    }
    if (to < 0) to = l.length;
    l.splice(to, 0, { k, sep: null, pre: null, v, post: null });
    if (l[to + 1]) l[to + 1].sep = null;
  }
  if (anew)
    l = l
      .map((p, i) => ({ p, i, r: KEYS[type].indexOf(p.k) }))
      .sort((a, b) => (a.r < 0 ? 50 : a.r) - (b.r < 0 ? 50 : b.r) || a.i - b.i)
      .map((x) => x.p);
  const end = l.at(-1),
    was = r.pieces.at(-1),
    dot = end?.k === 'title' && type !== 'book' && (was?.k !== 'title' || anew) && !/[?!]$/.test(letters(end.v));
  if (dot) end.post = lit('.”');
  else if (was?.k === 'title' && end !== was && type !== 'book') {
    const t = l.find((p) => p.k === 'title');
    if (t && t !== end && t.post && /^\./.test(letters(t.post))) t.post = null;
  }
  let out = Fragment.empty;
  l.forEach((p, i) => {
    const [a, b] = signs(p.k, type, p.v),
      before = l[i - 1],
      s = letters(out),
      ends = /\.$/.test(s);
    const sep = !i
      ? ''
      : before.k === 'title' && type !== 'book'
        ? ' '
        : before.k === 'edition'
          ? ' '
          : p.k === 'url' || /^Accessed/i.test(letters(p.v)) || (p.k === 'publisher' && before.k === 'title')
            ? ends
              ? ' '
              : '. '
            : ', ';
    out = out
      .append(i ? (p.sep ?? lit(sep)) : Fragment.empty)
      .append(p.pre ?? lit(a))
      .append(p.v)
      .append(p.post ?? lit(b));
  });
  if (!out.size || dot) return out;
  const s = letters(out),
    last = l.at(-1)!,
    url = last.k === 'url';
  return out.append(
    r.tail && !anew && r.pieces.at(-1)?.k === last.k
      ? /\.$/.test(s)
        ? r.tail.cut(/^\./.test(letters(r.tail)) ? 1 : 0)
        : r.tail
      : lit(/\.$/.test(s) || url ? '' : '.'),
  );
}

// ---------- authors ----------
/** One author. `from` is the place in the line it was read from. */
export interface Person {
  name: Fragment;
  member: Fragment;
  from?: number;
}
interface Read {
  sep: Fragment;
  name: Fragment;
  msep: Fragment;
  member: Fragment;
  /** The bracket after “(Member, IEEE)”. */ mend: Fragment;
}
export interface People {
  list: Read[];
  tail: Fragment;
}
export const GRADES = [
  'Member, IEEE',
  'Senior Member, IEEE',
  'Fellow, IEEE',
  'Life Fellow, IEEE',
  'Life Senior Member, IEEE',
  'Student Member, IEEE',
  'Graduate Student Member, IEEE',
  'Associate Member, IEEE',
];
const GRADE = /^(?:(?:Graduate|Student|Senior|Life|Associate|Affiliate|Honorary)\s+)*(?:Member|Fellow|Affiliate)$/i,
  CLUB = /^[A-Z]{3,6}[\d*†‡§¶,]*$/,
  SUFFIX = /^(?:Jr\.?|Sr\.?|II|III|IV|Ph\.?\s?D\.?|M\.?D\.?|P\.?E\.?)$/;
export function parsePeople(f: Fragment): People {
  const s = letters(f),
    raised: boolean[] = [];
  f.forEach((n) => {
    for (let i = 0; i < n.nodeSize; i++) raised.push(n.marks.some((m) => m.type.name === 'sup'));
  });
  const cuts: { sep: [number, number]; from: number; to: number; comma: boolean }[] = [];
  let from = 0,
    sep: [number, number] = [0, 0];
  for (const m of s.matchAll(/(?:,\s*)?(?<![\p{L}])(?:and|&)\s+|,\s+|\s*[，、；;]\s*/gu)) {
    if (raised[m.index]) continue;
    const open = s.lastIndexOf('(', m.index);
    if (open >= from && !s.slice(open, m.index).includes(')') && s.includes(')', m.index)) continue;
    const word = /^(and|&)/.test(m[0]);
    let a = m.index;
    if (word) while (a > from && /\s/.test(s[a - 1])) a--;
    if (a <= from) {
      sep = [sep[0], m.index + m[0].length];
      from = sep[1];
      continue;
    }
    cuts.push({ sep, from, to: a, comma: /^,/.test(s.slice(...sep)) && !/and|&/.test(s.slice(...sep)) });
    sep = [a, m.index + m[0].length];
    from = sep[1];
  }
  const end = s.trimEnd().length;
  if (end > from || !cuts.length)
    cuts.push({
      sep,
      from,
      to: Math.max(end, from),
      comma: /^,/.test(s.slice(...sep)) && !/and|&/.test(s.slice(...sep)),
    });
  else from = end;
  const list: { sep: [number, number]; name: [number, number]; msep: [number, number]; member: [number, number] }[] =
    [];
  let last = 0;
  for (const c of cuts) {
    const t = s.slice(c.from, c.to),
      p = list.at(-1),
      grade = !!p && p.member[1] > p.member[0];
    last = c.to;
    if (p && c.comma && !grade && GRADE.test(t)) {
      p.msep = c.sep;
      p.member = [c.from, c.to];
    } else if (p && c.comma && grade && CLUB.test(t)) p.member[1] = c.to;
    else if (p && c.comma && !grade && SUFFIX.test(t)) p.name[1] = c.to;
    else list.push({ sep: c.sep, name: [c.from, c.to], msep: [c.to, c.to], member: [c.to, c.to] });
  }
  if (!s.trim()) return { list: [], tail: Fragment.empty };
  const g = (x: [number, number]) => f.cut(...x);
  const bracket = (n: [number, number], q: [number, number], m: [number, number]) => {
    const b = m[1] > m[0] ? null : /^(.*?\S)(\s*\()([^(),]+)((?:,\s*[^()]*)?)(\)\s*)$/.exec(s.slice(...n));
    if (!b || !GRADE.test(b[3].trim())) return { name: g(n), msep: g(q), member: g(m), mend: Fragment.empty };
    const x = n[0] + b[1].length,
      y = x + b[2].length,
      z = y + b[3].length + b[4].length;
    return { name: g([n[0], x]), msep: g([x, y]), member: g([y, z]), mend: g([z, n[1]]) };
  };
  return { list: list.map((p) => ({ sep: g(p.sep), ...bracket(p.name, p.msep, p.member) })), tail: f.cut(last) };
}
export function buildPeople(was: People, now: Person[]): Fragment {
  const l = now
      .map((p) => ({ ...p, name: trimmed(p.name), member: trimmed(p.member) }))
      .filter((p) => p.name.size || p.member.size),
    same = l.length === was.list.length && l.every((p, i) => p.from === i);
  let out = Fragment.empty;
  l.forEach((p, i) => {
    const o = p.from === undefined ? undefined : was.list[p.from],
      before = l[i - 1],
      last = i === l.length - 1,
      usual = !i
        ? ''
        : !last
          ? ', '
          : l.length === 2 && (!before.member.size || was.list.some((x) => x.mend.size))
            ? ' and '
            : ', and ',
      kept = same && !!o && (!i || !!before.member.size === !!was.list[i - 1].member.size);
    // The sign that stood at this place stays when it is still right.
    const here = was.list[i]?.sep,
      sep = kept ? o.sep : here && letters(here).replace(/\s+/g, ' ') === usual ? here : lit(usual);
    out = out.append(sep).append(p.name);
    if (p.member.size) {
      const like = o?.msep.size ? o : was.list.find((x) => x.mend.size);
      out = out
        .append(like?.msep ?? lit(', '))
        .append(p.member)
        .append(like?.mend ?? Fragment.empty);
    }
  });
  return same ? out.append(was.tail) : out;
}
/** “Member, IEEE”, as IEEE sets it. */
export const gradeText = (s: string): Fragment => (s.trim() ? italic(lit(s.trim())) : Fragment.empty);

/** A pasted reference has lost its italics: the journal or the proceedings get them back. */
export function dressRef(f: Fragment): Fragment {
  const r = parseRef(f);
  if (r.type === 'text' || slanted(f) !== 'none') return f;
  let out = Fragment.empty;
  for (const p of r.pieces)
    out = out
      .append(p.sep!)
      .append(p.pre!)
      .append(slants(p.k, r.type) ? italic(p.v) : p.v)
      .append(p.post!);
  return out.append(r.tail!);
}
