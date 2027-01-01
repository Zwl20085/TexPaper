import type { Node as PMNode } from 'prosemirror-model';

/** Page setup. Kept as one attribute so older papers open with the defaults. */
export interface Layout {
  journal: string;
  look: 'ieee' | 'tie' | 'tii' | 'book';
  paper: 'letter' | 'a4';
  /** First-page header; empty repeats the journal line. */
  first: string;
  footer: string;
  firstFooter: string;
  pageNum: 'header' | 'footer' | 'none';
  dropCap: boolean;
  line: number;
  /** Where figures and tables stand on the finished page: where they stand in the text, or at the top of a column. */
  floats: 'here' | 'top';
  markup: 'show' | 'final';
  /** Track changes is on for this paper. */ track: boolean;
  /** The last name from Academic Save, without the initials; see academic.ts. */ named: string;
  /** Header, page number and look as they were under each journal, so that going back to it brings them back. */ own: Record<
    string,
    [string, Layout['pageNum']]
  >;
  /** Headings that were parts when this paper was a book, by id. */ parts: string[];
}
export const DEFAULT_LAYOUT: Layout = {
  journal: '',
  look: 'ieee',
  paper: 'letter',
  first: '',
  footer: '',
  firstFooter: '',
  pageNum: 'header',
  dropCap: true,
  line: 1,
  floats: 'here',
  markup: 'show',
  track: false,
  named: '',
  own: {},
  parts: [],
};
/** A single-column book for Wiley-IEEE Press; see book.ts. */
export const isBook = (doc: PMNode) => (doc.attrs.layout as Partial<Layout> | undefined)?.look === 'book';
export const layoutOf = (doc: PMNode): Layout => ({ ...DEFAULT_LAYOUT, ...(doc.attrs.layout as Partial<Layout>) });
/** Only what differs from the defaults is stored. */
export const slim = (l: Partial<Layout>): Partial<Layout> =>
  Object.fromEntries(
    Object.entries(l).filter(([k, v]) => k in DEFAULT_LAYOUT && v !== DEFAULT_LAYOUT[k as keyof Layout]),
  );

export interface PageText {
  first: string;
  odd: string;
  even: string;
  footer: string;
  firstFooter: string;
  pageNum: Layout['pageNum'];
}
/** The header and footer of every kind of page, as plain text. */
export function pageText(doc: PMNode): PageText {
  const l = layoutOf(doc),
    even = [doc.attrs.journal, doc.attrs.issue].filter(Boolean).join(', ');
  return {
    first: l.first || even,
    odd: doc.attrs.running || even,
    even,
    footer: l.footer,
    firstFooter: l.firstFooter || l.footer,
    pageNum: l.pageNum,
  };
}
export function splitJournal(s: string): { journal: string; issue: string } {
  const k = s.search(/,\s*vol/i);
  return k < 0 ? { journal: s.trim(), issue: '' } : { journal: s.slice(0, k).trim(), issue: s.slice(k + 1).trim() };
}

/** Points: sheet, text block and margins of IEEEtran journals. */
export const PAPER = {
  letter: { w: 612, h: 792, text: 696, top: 48, side: 48 },
  a4: { w: 595.28, h: 841.89, text: 744, top: 48.5, side: 39.64 },
} as const;

/** Text block of Wiley's authoring template for books: 31 by 48 picas. */
export const BOOK = { w: 372, text: 576 } as const;

export type ParaFormat = {
  align: null | 'left' | 'center' | 'right' | 'justify';
  line: null | string;
  before: null | number;
  after: null | number;
  indent: null | number;
};
export const PARA_KEYS = ['align', 'line', 'before', 'after', 'indent'] as const;
export const hasFormat = (n: PMNode) => PARA_KEYS.some((k) => n.attrs[k] != null);
