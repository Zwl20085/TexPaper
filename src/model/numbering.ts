import type { Node as PMNode } from 'prosemirror-model';
import { keptText, leftOut, oldNames } from './final';
import { isBook } from './layout';
import { bookNumbering } from './book';
import { COPY } from './schema';

export type RefKind = 'fig' | 'tab' | 'eq' | 'sec' | 'cite' | 'alg';
export interface Target {
  kind: RefKind;
  num: string;
  pos: number;
  text: string;
  app?: boolean;
  /** Heading ids from the section down, for composite numbers in Word. */ path?: string[];
  /** Inside a block of LaTeX code. */ raw?: boolean;
  /** A section without a number: its title stands in place of one. */ named?: boolean;
  /** The word before the number, where it differs from a paper's. */ word?: string;
}
export interface Numbering {
  targets: Map<string, Target>;
  /** What each heading shows before its text. */
  headings: Map<number, string>;
  order: string[];
  /** In a book, each chapter has its own list: where it starts, the works it cites in order, and their numbers there. */
  refs?: { from: number; ids: string[]; targets: Map<string, Target> }[];
  /** In a book, the footnotes of each chapter, which starts at `chapter`. */
  notes?: { chapter: number; pos: number; num: number; text: string; gone: boolean }[];
  sig: string;
}

export function roman(x: number): string {
  let s = '';
  for (const [v, r] of [
    [1000, 'M'],
    [900, 'CM'],
    [500, 'D'],
    [400, 'CD'],
    [100, 'C'],
    [90, 'XC'],
    [50, 'L'],
    [40, 'XL'],
    [10, 'X'],
    [9, 'IX'],
    [5, 'V'],
    [4, 'IV'],
    [1, 'I'],
  ] as const)
    while (x >= v) {
      s += r;
      x -= v;
    }
  return s;
}
/** A … Z, AA, BB, …, the way Word counts. */
export const alpha = (x: number) => String.fromCharCode(65 + ((x - 1) % 26)).repeat(Math.ceil(x / 26));

/** Numbered floats in a block of LaTeX code, in order. */
export function rawFloats(src: string): { kind: 'fig' | 'tab' | 'alg'; labels: string[]; text: string }[] {
  if (!src.includes('\\caption')) return [];
  const t = src.replace(/(^|[^\\])%.*$/gm, '$1');
  return [...t.matchAll(/\\begin\{(figure|table|algorithm|longtable)\*?\}([\s\S]*?)\\end\{\1\*?\}/g)].flatMap((m) => {
    // A label belongs to the caption before it; one that comes too early goes to the first.
    const [head, ...parts] = m[2].split(/\\caption(?![a-zA-Z*])/),
      labels = (x: string) => [...x.matchAll(/\\label\s*\{([^}]*)\}/g)].map((l) => l[1]);
    return parts.map((x, i) => ({
      kind: ({ figure: 'fig', table: 'tab', longtable: 'tab', algorithm: 'alg' } as const)[m[1] as 'figure'],
      labels: [...(i ? [] : labels(head)), ...labels(x)],
      text: /^\s*(?:\[[^\]]*\])?\s*\{([^{}]*)/.exec(x)?.[1] ?? '',
    }));
  });
}

/** The other labels in a block of LaTeX code: theorems, examples, equations. Only LaTeX knows their numbers, so the editor shows the name. */
export function rawLabels(src: string): string[] {
  if (!src.includes('\\label')) return [];
  const has = new Set(rawFloats(src).flatMap((f) => f.labels));
  return [...src.replace(/(^|[^\\])%.*$/gm, '$1').matchAll(/\\label\s*\{([^}]*)\}/g)]
    .map((m) => m[1])
    .filter((l) => !has.has(l) && !/^ix:\d+$/.test(l));
}

/** Numbers everything the way IEEEtran does. Shared by the editor and the Word export. With `final`, deleted parts are not counted. */
export function computeNumbering(doc: PMNode, final = false): Numbering {
  if (isBook(doc)) return bookNumbering(doc, final);
  const out = leftOut(doc, final),
    lost = new Set<string>();
  const targets = new Map<string, Target>();
  const headings = new Map<number, string>();
  const order: string[] = [];
  const seen = new Set<string>();
  const h = [0, 0, 0, 0];
  let app = 0,
    fig = 0,
    tab = 0,
    eq = 0,
    bib = 0,
    fn = 0,
    alg = 0;
  const sig: string[] = [];
  const path = ['', '', '', ''];
  const put = (id: string, t: Target) => {
    sig.push(id + '=' + t.num);
    if (id && !targets.has(id)) targets.set(id, t);
  };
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
        let label = '',
          num = '';
        if (style === 'star') {
          sig.push('*');
          headings.set(pos, '');
          return true;
        }
        if (level === 1) {
          h[1] = h[2] = h[3] = 0;
          if (style === 'appendix') {
            num = alpha(++app);
            label = `Appendix ${num}`;
          } else {
            num = roman(++h[0]);
            label = `${num}. `;
          }
        } else {
          h[level - 1]++;
          for (let i = level; i < 4; i++) h[i] = 0;
          const top = app ? alpha(app) : roman(h[0]);
          const a = alpha(Math.max(1, h[1]));
          if (level === 2) {
            label = `${a}. `;
            num = `${top}-${a}`;
          } else if (level === 3) {
            label = `${h[2]}) `;
            num = `${top}-${a}${h[2]}`;
          } else {
            label = `${alpha(h[3]).toLowerCase()}) `;
            num = `${top}-${a}${h[2]}${alpha(h[3]).toLowerCase()}`;
          }
        }
        headings.set(pos, label);
        sig.push(label);
        path[level - 1] = id;
        put(id, { kind: 'sec', num, pos, text: keptText(n, out), app: app > 0, path: path.slice(0, level) });
        return true;
      }
      case 'figure':
        put(n.attrs.id, { kind: 'fig', num: String(++fig), pos, text: n.textContent });
        return true;
      case 'table_block':
        put(n.attrs.id, { kind: 'tab', num: roman(++tab), pos, text: n.firstChild!.textContent });
        return true;
      case 'raw_block':
        for (const f of rawFloats(n.attrs.latex)) {
          const num = f.kind === 'fig' ? String(++fig) : f.kind === 'tab' ? roman(++tab) : String(++alg);
          sig.push(f.kind + num);
          for (const id of f.labels) put(id, { kind: f.kind, num, pos, text: f.text, raw: true });
        }
        for (const id of rawLabels(n.attrs.latex)) put(id, { kind: 'sec', num: id, pos, text: id, raw: true });
        return false;
      case 'equation':
        if (n.attrs.numbered) put(n.attrs.id, { kind: 'eq', num: String(++eq), pos, text: n.attrs.latex });
        else sig.push('e');
        return false;
      case 'bibitem':
        put(n.attrs.id, { kind: 'cite', num: String(++bib), pos, text: n.textContent });
        return true;
      case 'citation':
        for (const id of n.attrs.ids)
          if (!seen.has(id)) {
            seen.add(id);
            order.push(id);
          }
        sig.push('c' + n.attrs.ids.join());
        return false;
      case 'crossref':
        sig.push('r' + n.attrs.target + n.attrs.bare);
        return false;
      case 'footnote':
        sig.push('f' + ++fn);
        return false;
    }
    return true;
  });
  oldNames(lost, targets, COPY);
  return { targets, headings, order, sig: sig.join('|') };
}

/** The numbers that citations show at a place. In a paper they are the same everywhere. */
export function citesAt(num: Numbering, pos: number): Map<string, Target> {
  if (!num.refs) return num.targets;
  let i = num.refs.length - 1;
  while (i > 0 && num.refs[i].from > pos) i--;
  return num.refs[i].targets;
}

/** "[1], [3]–[5]", matching the cite package with IEEEtran. */
export function citeText(ids: string[], targets: Map<string, Target>): string {
  const nums = [...new Set(ids.map((i) => Number(targets.get(i)?.num ?? 0)))].sort((a, b) => a - b);
  const out: string[] = [];
  for (let i = 0; i < nums.length;) {
    let j = i;
    while (j + 1 < nums.length && nums[j] && nums[j + 1] === nums[j] + 1) j++;
    if (j - i >= 2) out.push(`[${nums[i]}]–[${nums[j]}]`);
    else for (let k = i; k <= j; k++) out.push(`[${nums[k] || '?'}]`);
    i = j + 1;
  }
  return out.join(', ');
}

export function refText(target: Target | undefined, bare: boolean): string {
  if (!target) return '??';
  if (target.kind === 'eq') return bare ? target.num : `(${target.num})`;
  if (bare || (target.raw && target.kind === 'sec')) return target.num;
  if (target.word) return `${target.word} ${target.num}`;
  return (
    { fig: 'Fig. ', tab: 'Table ', sec: target.app ? 'Appendix ' : 'Section ', cite: '', alg: 'Algorithm ' }[
      target.kind
    ] + target.num
  );
}

/** Text such as "where V is …" after an equation continues the paragraph, unindented. */
export function isContinuation(prev: PMNode | null | undefined, n: PMNode): boolean {
  return (
    prev?.type.name === 'equation' &&
    (n.type.name === 'equation' ||
      (n.type.name === 'paragraph' && n.attrs.indent == null && /^[a-z]/.test(n.textContent)))
  );
}

/** The empty paragraph right before the reference list is the place to go on typing. It is not printed; every other empty line is. */
export const isSpare = (doc: PMNode, i: number): boolean => {
  const n = doc.child(i);
  const next = doc.maybeChild(i + 1);
  if (n.type.name !== 'paragraph' || n.content.size || n.attrs.tc) return false;
  if (!isBook(doc)) return next?.type.name === 'bibliography';
  // In a book, the line behind an equation, a table or a figure at the end of any chapter.
  return (
    (next?.type.name === 'bibliography' || (next?.type.name === 'heading' && next.attrs.level === 1)) &&
    i > 0 &&
    !doc.child(i - 1).isTextblock
  );
};

/** The large first letter. One rule for the editor, the PDF and Word. */
export function dropCapOf(p: PMNode): { letter: string; rest: string; upper: boolean } | null {
  const f = p.firstChild;
  if (
    p.type.name !== 'paragraph' ||
    !f?.isText ||
    f.marks.some((m) => m.type.name !== 'ins' && m.type.name !== 'size') ||
    p.attrs.align === 'center' ||
    p.attrs.align === 'right'
  )
    return null;
  const m = /^([A-Za-zÀ-ÖØ-öø-ž])([A-Za-zÀ-ÖØ-öø-ž]*)/.exec(f.text!);
  if (!m) return null;
  // GaN, SiC and IoT keep their case; ordinary words continue in capitals.
  return {
    letter: m[1].toUpperCase(),
    rest: m[2],
    upper: !/[A-ZÀ-ÖØ-Þ]/.test(m[2]) && !/^\d/.test(f.text!.slice(m[0].length)),
  };
}
/** Position of the paragraph that opens the paper, or -1. */
export function dropCapPos(doc: PMNode, final = false): number {
  if (doc.attrs.layout?.dropCap === false || isBook(doc)) return -1;
  const out = leftOut(doc, final);
  let seen = false,
    at = -1,
    done = false,
    num = false;
  doc.forEach((n) => {
    if (n.type.name === 'heading' && n.attrs.style === 'num' && !out(n)) num = true;
  });
  doc.forEach((n, pos, i) => {
    if (i < 5 || done || out(n)) return;
    if (n.type.name === 'heading') {
      if (!num || n.attrs.style === 'num') seen = true;
    } else if (seen && n.type.name === 'paragraph' && n.content.size) {
      done = true;
      if (dropCapOf(n)) at = pos;
    } else if (seen && n.type.name !== 'paragraph') done = true;
  });
  return at;
}
/** Cross-references and citations whose target is gone. With `final`, those in deleted text do not count. */
export function dangling(doc: PMNode, targets: Map<string, Target>, final = false): number[] {
  const out: number[] = [],
    off = leftOut(doc, final);
  doc.descendants((n, pos) => {
    if (off(n)) return false;
    if (
      (n.type.name === 'crossref' && !targets.has(n.attrs.target)) ||
      (n.type.name === 'citation' && n.attrs.ids.some((i: string) => !targets.has(i)))
    )
      out.push(pos);
    return !n.isAtom;
  });
  return out;
}
