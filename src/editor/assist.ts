import type { Node as PMNode } from 'prosemirror-model';
import { isBook } from '../model/layout';
import { computeNumbering, refText } from '../model/numbering';

/** Optional helpers. Each one only reads the paper and points at places; nothing is changed by itself. */
export interface Hit {
  from: number;
  to: number;
  text: string;
  note?: string;
}
export interface Report {
  title: string;
  intro: string;
  hits: Hit[];
  none: string;
}
const FRONT = 5,
  text = (n: PMNode) => {
    let s = '';
    n.forEach((c) => {
      s += c.isText
        ? c.marks.some((m) => m.type.name === 'del')
          ? '\u0000'.repeat(c.text!.length)
          : c.text
        : '\ufffc'.repeat(c.nodeSize);
    });
    return s;
  };
/** Running text: title, abstract, paragraphs, captions. Not references, biographies or author lines. */
function blocks(doc: PMNode, f: (t: string, start: number, n: PMNode) => void) {
  doc.descendants((n, p) => {
    if (['authors', 'thanks', 'bibliography', 'biography'].includes(n.type.name)) return false;
    if (n.isTextblock) {
      f(text(n), p + 1, n);
      return false;
    }
    return !n.isAtom;
  });
}
const count = (s: string) => (s.match(/[\p{L}\p{N}][\p{L}\p{N}'’.-]*/gu) ?? []).length;
const around = (t: string, a: number, b: number) => {
  const s = t.slice(Math.max(0, a - 24), Math.min(t.length, b + 24)).replace(/[\ufffc\u0000]+/g, '…');
  return `${a > 24 ? '…' : ''}${s}${b + 24 < t.length ? '…' : ''}`;
};

export interface Part {
  name: string;
  words: number;
  pos: number;
}
export function lengths(doc: PMNode): { parts: Part[]; total: number } {
  const num = computeNumbering(doc),
    parts: Part[] = [];
  let cur: Part | null = null;
  doc.forEach((n, p, i) => {
    if (i === 0) return void parts.push({ name: 'Title', words: count(text(n)), pos: p });
    if (i === 3 && isBook(doc)) return; // a book prints no abstract
    if (i === 3) return void parts.push({ name: 'Abstract', words: count(text(n)), pos: p });
    if (i < FRONT) return;
    if (n.type.name === 'bibliography' || n.type.name === 'biography') {
      if (n.type.name === 'bibliography' && n.childCount)
        parts.push({
          name: `References (${n.childCount})`,
          words: count(n.textBetween(0, n.content.size, ' ')),
          pos: p,
        });
      return;
    }
    if (n.type.name === 'heading' && n.attrs.level === 1) {
      cur = {
        name: `${(num.headings.get(p) ?? '').replace(/^((Part|Appendix) \w+)\s*$/, '$1: ')}${n.textContent}`,
        words: 0,
        pos: p,
      };
      parts.push(cur);
      return;
    }
    if (!cur) {
      cur = { name: 'Before the first section', words: 0, pos: p };
      parts.push(cur);
    }
    cur.words += count(n.textBetween(0, n.content.size, ' ', ' '));
  });
  return { parts, total: parts.reduce((a, x) => a + x.words, 0) };
}

const KNOWN = new Set(
  'IEEE USA UK EU PhD II III IV VI VII VIII IX XI AC DC LaTeX TeX IEEEtran BibTeX USB PDF LED CPU GPU ISO IEC'.split(
    ' ',
  ),
);
/** Abbreviations that are used before they are explained, explained twice, or explained and then never used. */
export function abbreviations(doc: PMNode): Report {
  const defs = new Map<string, Hit[]>(),
    uses = new Map<string, Hit[]>();
  const add = (m: Map<string, Hit[]>, k: string, h: Hit) => {
    const l = m.get(k);
    if (l) l.push(h);
    else m.set(k, [h]);
  };
  let zone = 0;
  const hits: Hit[] = [];
  const run = (from: number, to: number) => {
    defs.clear();
    uses.clear();
    doc.forEach((n, p, i) => {
      if (i < from || i > to || ['bibliography', 'biography'].includes(n.type.name)) return;
      const each = (t: string, s: number, b: PMNode) => {
        if (b.type.name === 'caption' || b.type.name === 'heading') return;
        for (const m of t.matchAll(
          /(\p{L}[\p{L}-]*(?:[ -]+[\p{L}-]+){1,7})\s+\(([A-Z][A-Za-z]*[A-Z][A-Za-z]*?)s?\)/gu,
        )) {
          const a = s + m.index! + m[0].lastIndexOf('(') + 1;
          add(defs, m[2], { from: a, to: a + m[2].length, text: around(t, m.index!, m.index! + m[0].length) });
        }
        for (const m of t.matchAll(/(?<![\p{L}\p{N}\ufffc_])([A-Z][A-Za-z]*[A-Z][A-Za-z]*?)s?(?![\p{L}\p{N}])/gu)) {
          const k = m[1];
          if (
            KNOWN.has(k) ||
            k.length > 7 ||
            /^[IVXLC]+$/.test(k) ||
            !/^(?:[A-Z]{2,}|[A-Z][a-z]?[A-Z][A-Za-z]*)$/.test(k)
          )
            continue;
          add(uses, k, {
            from: s + m.index!,
            to: s + m.index! + k.length,
            text: around(t, m.index!, m.index! + k.length),
          });
        }
      };
      if (n.isTextblock) each(text(n), p + 1, n);
      else
        n.descendants((x, o) => {
          if (x.isTextblock) each(text(x), p + 1 + o + 1, x);
          return !x.isTextblock && !x.isAtom;
        });
    });
    for (const [k, u] of uses) {
      const d = defs.get(k);
      if (!d) {
        if (u.length > 1 || zone)
          hits.push({
            ...u[0],
            note: `${k} is not explained${zone ? ' in the text' : ' in the abstract'}. Used ${u.length} time${u.length > 1 ? 's' : ''}.`,
          });
        continue;
      }
      if (u[0].from < d[0].from - 1) hits.push({ ...u[0], note: `${k} is used before it is explained.` });
      if (d.length > 1) hits.push({ ...d[1], note: `${k} is explained ${d.length} times.` });
      if (u.length === 1 && zone) hits.push({ ...d[0], note: `${k} is explained but not used again.` });
    }
  };
  run(3, 3);
  zone = 1;
  run(FRONT, doc.childCount);
  return {
    title: 'Abbreviations',
    intro:
      'IEEE asks for each abbreviation to be explained at its first use, once in the abstract and once in the text.',
    hits,
    none: 'Every abbreviation is explained once, before it is used.',
  };
}

const UNIT = '(?:[kKmMµμnpGT]?(?:Hz|V|A|W|Ω|F|H|J|T|Wh|VA|bit)|°C|dB|ms|µs|μs|ns|mm|cm|nm|kg|rpm|min)';
const RULES: [RegExp, string][] = [
  [/(?<![\p{L}\p{N}])(\p{L}{2,})\s+\1(?![\p{L}\p{N}])/giu, 'The same word twice'],
  [
    new RegExp(`(?<![\\p{L}\\p{N}.])\\d+(?:\\.\\d+)?${UNIT}(?![\\p{L}\\p{N}])`, 'gu'),
    'Put a space between a number and its unit',
  ],
  [
    /\b(?:can't|don't|doesn't|isn't|aren't|won't|it's|didn't|wasn't|weren't|hasn't|haven't|couldn't|wouldn't|we're|we've|let's)\b/gi,
    'Write short forms out in a paper',
  ],
  [
    /\b(?:can’t|don’t|doesn’t|isn’t|aren’t|won’t|it’s|didn’t|wasn’t|weren’t|hasn’t|haven’t|couldn’t|wouldn’t|we’re|we’ve|let’s)(?!\p{L})/giu,
    'Write short forms out in a paper',
  ],
  [/(?<=\S)[ \u00a0]+[,.;:](?=\s|$)/g, 'A space before a punctuation mark'],
  [/(?<=[a-z]),(?=[a-z])/g, 'A space is missing after the comma'],
  [/\b(?:Fig|Figs)(?!\.)\s+\d/g, 'IEEE writes “Fig.” with a full stop'],
  [/(?<=[.;,]\s)Figure\s+\d/g, 'Inside a sentence IEEE writes “Fig.”'],
  [
    /\b(?:in order to|due to the fact that|a large number of|it should be noted that|it is worth noting that|has the ability to|in the case of|as a matter of fact)\b/gi,
    'This can be shorter',
  ],
  [
    /\b(?:very|really|quite|obviously|clearly|of course|a lot of|huge|nowadays)\b/gi,
    'An everyday word; give a number or leave it out',
  ],
];
const LONG = 45;
/** Points of style that are easy to miss when one has read the text many times. */
export function writing(doc: PMNode): Report {
  const hits: Hit[] = [];
  blocks(doc, (t, s) => {
    for (const [re, note] of RULES)
      for (const m of t.matchAll(re))
        hits.push({
          from: s + m.index!,
          to: s + m.index! + m[0].length,
          text: around(t, m.index!, m.index! + m[0].length),
          note,
        });
    let at = 0;
    for (const m of [
      ...t.matchAll(
        /(?<!\b(?:Fig|Figs|Eq|Eqs|Ref|Refs|al|e\.g|i\.e|vs|etc|Sec|No|approx))[.!?](?=\s+[\p{Lu}\ufffc]|\s*$)/gu,
      ),
      { index: t.length },
    ]) {
      const x = t.slice(at, m.index);
      const n = count(x);
      if (n > LONG) {
        const a = at + (x.length - x.trimStart().length);
        hits.push({
          from: s + a,
          to: s + m.index!,
          text: `${x
            .trim()
            .slice(0, 60)
            .replace(/[\ufffc\u0000]+/g, '…')}…`,
          note: `A sentence of ${n} words`,
        });
      }
      at = m.index! + 1;
    }
  });
  hits.sort((a, b) => a.from - b.from);
  return {
    title: 'Writing check',
    intro: 'Suggestions only. You decide which ones fit.',
    hits,
    none: 'Nothing found.',
  };
}

/** What nobody refers to: references that are never cited, figures and tables the text never mentions, equations without need for a number. */
export function links(doc: PMNode): Report {
  const num = computeNumbering(doc),
    cited = new Set<string>(),
    used = new Set<string>();
  const hits: Hit[] = [];
  doc.descendants((n) => {
    if (n.type.name === 'citation') n.attrs.ids.forEach((i: string) => cited.add(i));
    else if (n.type.name === 'crossref') used.add(n.attrs.target);
    return !n.isAtom;
  });
  for (const [id, t] of num.targets) {
    if (t.raw) continue;
    const n = doc.nodeAt(t.pos);
    if (!n) continue;
    const to = t.pos + n.nodeSize;
    if (t.kind === 'cite') {
      if (!cited.has(id))
        hits.push({
          from: t.pos,
          to,
          text: t.text.slice(0, 80) || '(empty)',
          note: t.num ? `[${t.num}] is never cited` : 'This reference is never cited',
        });
    } else if ((t.kind === 'fig' || t.kind === 'tab') && !used.has(id))
      hits.push({
        from: t.pos,
        to,
        text: t.text.slice(0, 80) || '(no caption)',
        note: `${refText(t, false)} is never mentioned in the text`,
      });
  }
  const book = isBook(doc);
  // Numbers typed by hand do not follow when something is inserted before them.
  blocks(doc, (t, s, n) => {
    if (n.type.name !== 'caption')
      for (const m of t.matchAll(
        book
          ? /(?:Figs?\.|Figures?|Tables?|Eqs?\.|Equations?|Sections?|Chapters?|Appendix|Part)[ \u00a0]*\(?(?:(?:\d+|[A-Z])(?:\.\d+)+|\d+|[IVX]+\b|[A-H]\b)\)?|\[\d+\]/g
          : /(?:Figs?\.|Figure|Table|Eqs?\.|Equation|Section)[ \u00a0]*\(?(?:\d+|[IVX]+)\)?|\[\d+\]/g,
      ))
        hits.push({
          from: s + m.index!,
          to: s + m.index! + m[0].length,
          text: around(t, m.index!, m.index! + m[0].length),
          note: 'Typed by hand, so its number will not follow. Use Cross-reference or Citation',
        });
  });
  return {
    title: 'References and mentions',
    intro: book
      ? 'Every reference should be cited, and every figure and table mentioned in the text.'
      : 'IEEE asks that every reference is cited and every figure and table is mentioned in the text.',
    hits,
    none: 'Everything is mentioned, and every number is live.',
  };
}

/** Sentences to start from. The gaps are shown as …, and typing goes to the first one. */
export const PHRASES: [string, string[]][] = [
  [
    'Introduction',
    [
      'With the increasing demand for …, … has attracted considerable attention.',
      'However, the existing methods suffer from …',
      'To address this issue, this paper proposes …',
      'The main contributions of this paper are summarized as follows.',
      'The rest of this paper is organized as follows. Section II …',
    ],
  ],
  [
    'Method',
    [
      'Fig. … shows the topology of the proposed converter.',
      'For simplicity, the following assumptions are made.',
      'By applying Kirchhoff’s voltage law, … can be obtained as',
      'Substituting … into … yields',
      'where … denotes …, and … is …',
    ],
  ],
  [
    'Results',
    [
      'A … kW prototype was built to verify the proposed method.',
      'The key parameters are listed in Table …',
      'As can be seen from Fig. …, the measured results agree well with the simulation.',
      'The peak efficiency reaches … % at …',
      'Compared with …, the proposed method reduces … by … %.',
    ],
  ],
  [
    'Conclusion',
    [
      'This paper has presented …',
      'The experimental results verify the effectiveness of the proposed method.',
      'Future work will focus on …',
    ],
  ],
  [
    'Reply to reviewers',
    [
      'We thank the reviewer for this valuable comment.',
      'The manuscript has been revised accordingly. The changes are marked in Section …',
      'We agree with the reviewer that …',
      'We apologize for the unclear description. The sentence now reads: “…”',
    ],
  ],
];
