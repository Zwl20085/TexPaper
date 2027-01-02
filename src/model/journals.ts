import { Fragment, type Node as PMNode } from 'prosemirror-model';
import { blankDoc, newId, schema } from './schema';
import { isBlankNomen, makeNomen } from './nomen';
import { DEFAULT_LAYOUT, layoutOf, slim, type Layout } from './layout';

/** What each journal asks for. Taken from its author pages; rules change, so the source is named beside them. */
export interface Journal {
  id: string;
  short: string;
  name: string;
  look: Layout['look'];
  pageNum: Layout['pageNum'];
  /** Pages without extra cost, and the most the journal takes. */
  free: number;
  max?: number;
  fee: string;
  abstract: [number, number];
  keywords?: [number, number];
  refs?: number;
  bios: 'required' | 'later' | '';
  blind?: boolean;
  nomenclature?: boolean;
  notes: string[];
  source: string;
}
const COMMON = 'General IEEE Transactions rules';
export const JOURNALS: Journal[] = [
  {
    id: 'tpel',
    short: 'TPEL',
    name: 'IEEE Transactions on Power Electronics',
    look: 'ieee',
    pageNum: 'none',
    free: 10,
    fee: '$200 for each page after 10',
    abstract: [150, 200],
    bios: 'later',
    notes: [
      'Letters have up to 4 pages, correspondence up to 2.',
      'Leave out page numbers, line numbers, biographies and photos in the first submission.',
    ],
    source: 'TPEL author instructions, 2025',
  },
  {
    id: 'tie',
    short: 'TIE',
    name: 'IEEE Transactions on Industrial Electronics',
    look: 'tie',
    pageNum: 'none',
    free: 8,
    max: 10,
    fee: 'extra pages are charged ($250 for page 9, $200 for page 10)',
    abstract: [0, 200],
    bios: 'required',
    notes: [
      'Biographies count towards the pages. Letters have 3 pages and no biographies.',
      'Index terms are in alphabetical order.',
      'Use “et al.” in a reference with more than 6 authors.',
    ],
    source: 'TIE journal template, 2024',
  },
  {
    id: 'tii',
    short: 'TII',
    name: 'IEEE Transactions on Industrial Informatics',
    look: 'tii',
    pageNum: 'header',
    free: 8,
    max: 12,
    fee: 'pages after 8 are charged',
    abstract: [0, 200],
    refs: 30,
    bios: '',
    blind: true,
    notes: [
      'Review is blind: leave out names, affiliations and thanks.',
      'Each author may cite at most 2 of their own papers.',
      'The logo at the top of the official template is not included here.',
    ],
    source: 'TII author pages',
  },
  {
    id: 'tia',
    short: 'TIA',
    name: 'IEEE Transactions on Industry Applications',
    look: 'ieee',
    pageNum: 'header',
    free: 10,
    fee: 'check the page charges on the journal site',
    abstract: [0, 250],
    bios: '',
    notes: [
      'The specific rules of this journal could not be read. General IEEE rules are used, so check its author page.',
    ],
    source: COMMON,
  },
  {
    id: 'tte',
    short: 'TTE',
    name: 'IEEE Transactions on Transportation Electrification',
    look: 'ieee',
    pageNum: 'none',
    free: 8,
    max: 10,
    fee: 'pages after 8 are charged',
    abstract: [0, 200],
    keywords: [1, 5],
    bios: 'later',
    notes: [
      'Papers over 10 pages (12 for reviews) may be returned.',
      'Leave out page numbers, line numbers and biographies in the first submission.',
    ],
    source: 'TTE author instructions, January 2024',
  },
  {
    id: 'tmech',
    short: 'TMECH',
    name: 'IEEE/ASME Transactions on Mechatronics',
    look: 'ieee',
    pageNum: 'header',
    free: 8,
    max: 12,
    fee: '$200 for each page after 8',
    abstract: [0, 200],
    keywords: [3, 5],
    bios: 'later',
    notes: ['Short papers have 4 pages, letters 2 pages with an abstract of up to 80 words.', 'Number the pages.'],
    source: 'TMECH author instructions',
  },
  {
    id: 'tec',
    short: 'TEC',
    name: 'IEEE Transactions on Energy Conversion',
    look: 'ieee',
    pageNum: 'header',
    free: 10,
    max: 12,
    fee: '$250 for each page after 12',
    abstract: [150, 200],
    keywords: [3, 10],
    bios: '',
    nomenclature: true,
    notes: ['A Nomenclature section goes before the Introduction.', 'List all authors in the references.'],
    source: 'TEC author instructions',
  },
];
export const journalOf = (doc: PMNode): Journal | undefined => JOURNALS.find((j) => j.id === layoutOf(doc).journal);
/** Page setup for a journal. Everything the author set by hand stays. */
export const journalLayout = (l: Layout, j: Journal): Partial<Layout> =>
  slim({ ...l, journal: j.id, look: j.look, pageNum: j.pageNum });

export const headerName = (j: Journal) => j.name.toUpperCase();
/** What a new paper says in its first-page footnote until the author writes there. */
const DATES =
    'Manuscript received Month xx, 20xx; revised Month xx, 20xx; accepted Month xx, 20xx. (Corresponding author: Name.)',
  PLACE = 'The authors are with the Department, University, City, Country (e-mail: author@example.com).';
/** One of those lines just as it came: plain words, no change recorded on them. A book does not print it. */
export const isPlaceholder = (p: PMNode) =>
  p.type.name === 'paragraph' &&
  p.childCount === 1 &&
  p.firstChild!.isText &&
  !p.firstChild!.marks.length &&
  (p.textContent === DATES || p.textContent === PLACE) &&
  p.hasMarkup(p.type);
/** For a paper that becomes a book. Only that step takes them away, where Undo brings them back; opening a book changes nothing. */
export function withoutPlaceholder(doc: PMNode): PMNode {
  const foot = doc.child(2),
    kept = foot.children.filter((p) => !isPlaceholder(p));
  if (kept.length === foot.childCount) return doc;
  return doc.copy(
    doc.content.replaceChild(2, foot.copy(Fragment.from(kept.length ? kept : schema.nodes.paragraph.create()))),
  );
}
export function journalPaper(j: Journal): PMNode {
  const N = schema.nodes,
    b = blankDoc(),
    t = (s: string) => schema.text(s),
    p = (s = '') => N.paragraph.create(null, s ? t(s) : null),
    hd = (s: string, style = 'num') => N.heading.create({ level: 1, id: newId('sec'), style }, t(s));
  const kids: PMNode[] = [
    b.child(0),
    b.child(1),
    N.thanks.create(null, j.blind ? p() : [p(DATES), p(PLACE)]),
    b.child(3),
    b.child(4),
  ];
  if (j.nomenclature) kids.push(hd('Nomenclature', 'star'), makeNomen());
  kids.push(hd('Introduction'), p(), hd('Conclusion'), p(), b.lastChild!);
  if (j.bios === 'required') kids.push(N.biography.create({ photo: '' }, [N.bio_name.create(), N.bio_text.create()]));
  return N.doc.create(
    {
      ...b.attrs,
      journal: headerName(j),
      issue: 'VOL. XX, NO. X, XXXX 20XX',
      layout: journalLayout(DEFAULT_LAYOUT, j),
    },
    kids,
  );
}

export interface Check {
  ok: boolean;
  text: string;
}
const wordsIn = (s: string) => (s.match(/[\p{L}\p{N}][\p{L}\p{N}'’.-]*/gu) ?? []).length;
/** Points to look at before sending the paper. Only facts that can be read from the paper itself. */
export function checkPaper(doc: PMNode, pages: number): Check[] {
  const j = journalOf(doc),
    out: Check[] = [];
  const add = (ok: boolean, text: string) => out.push({ ok, text });
  const abs = wordsIn(doc.child(3).textContent),
    keys = doc
      .child(4)
      .textContent.split(/[,;]/)
      .map((s) => s.trim())
      .filter(Boolean);
  const used = new Set<string>(),
    cites = new Set<string>();
  let refs = 0,
    bios = 0,
    empty = 0;
  const figs: [string, string][] = [];
  let f = 0,
    tb = 0;
  doc.descendants((n) => {
    const k = n.type.name;
    if (n.attrs.tc?.kind === 'del' && n.isBlock && !n.isTextblock) return false;
    if (k === 'crossref') used.add(n.attrs.target);
    else if (k === 'citation') n.attrs.ids.forEach((i: string) => cites.add(i));
    else if (k === 'bibitem') refs++;
    else if (k === 'biography' && n.textContent.trim()) bios++;
    else if (k === 'figure') {
      figs.push([n.attrs.id, `Fig. ${++f}`]);
      if (!n.textContent.trim()) empty++;
    } else if (k === 'table_block') {
      figs.push([n.attrs.id, `Table ${++tb}`]);
      if (!n.firstChild!.textContent.trim()) empty++;
    }
    return true;
  });
  if (j && pages) {
    if (j.max && pages > j.max) add(false, `${pages} pages. ${j.short} takes up to ${j.max}.`);
    else if (pages > j.free) add(false, `${pages} pages. ${j.free} are free; ${j.fee}.`);
    else add(true, `${pages} page${pages === 1 ? '' : 's'}, up to ${j.free} without extra cost`);
  }
  const [lo, hi] = j?.abstract ?? [0, 250];
  add(
    abs > 0 && abs >= lo && abs <= hi,
    abs
      ? `Abstract has ${abs} words${abs > hi ? `, more than ${hi}` : abs < lo ? `, fewer than ${lo}` : ''}`
      : 'The abstract is empty',
  );
  if (/\$|\\cite/.test(doc.child(3).textContent) || hasInline(doc.child(3), 'citation'))
    add(false, 'The abstract holds a citation. IEEE abstracts stand on their own.');
  const [kl, kh] = j?.keywords ?? [1, 99];
  add(
    keys.length >= kl && keys.length <= kh,
    keys.length
      ? `${keys.length} index term${keys.length === 1 ? '' : 's'}${keys.length > kh ? `, more than ${kh}` : keys.length < kl ? `, fewer than ${kl}` : ''}`
      : 'No index terms yet',
  );
  if (keys.length > 1 && j?.id === 'tie') {
    const s = [...keys].sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' }));
    add(
      s.join() === keys.join(),
      s.join() === keys.join() ? 'Index terms are in alphabetical order' : 'Index terms are not in alphabetical order',
    );
  }
  if (j?.refs) add(refs <= j.refs, `${refs} references, up to ${j.refs}`);
  const lone = refs - cites.size;
  if (refs && lone > 0) add(false, `${lone} reference${lone > 1 ? 's are' : ' is'} never cited`);
  const silent = figs.filter(([id]) => !used.has(id)).map(([, n]) => n);
  if (figs.length)
    add(
      !silent.length,
      silent.length
        ? `Never mentioned with a cross-reference: ${silent.slice(0, 8).join(', ')}${silent.length > 8 ? '…' : ''}`
        : 'Every figure and table is mentioned in the text',
    );
  if (empty) add(false, `${empty} figure${empty > 1 ? 's or tables have' : ' or table has'} no caption`);
  if (j?.bios === 'required')
    add(bios > 0, bios ? `${bios} author biograph${bios > 1 ? 'ies' : 'y'}` : 'Author biographies are missing');
  if (j?.bios === 'later' && bios) add(false, 'Biographies are left out in the first submission');
  if (j?.blind) {
    const names = doc.child(1).textContent.trim() || doc.child(2).textContent.trim() || bios;
    add(
      !names,
      names
        ? 'Review is blind: author names, footnote and biographies should be empty in the first submission'
        : 'No author names, as blind review asks',
    );
  }
  if (j?.nomenclature) {
    let has = false,
      bare = false;
    doc.forEach((n) => {
      if (n.type.name === 'nomenclature' && isBlankNomen(n)) bare = true;
      if (n.type.name === 'heading' && /nomenclature/i.test(n.textContent)) has = true;
    });
    add(has, has ? 'Has a Nomenclature section' : 'A Nomenclature section before the Introduction is missing');
    if (has && bare) add(false, 'The Nomenclature has no symbols yet');
  }
  return out;
}
function hasInline(n: PMNode, k: string) {
  let hit = false;
  n.descendants((c) => {
    if (c.type.name === k) hit = true;
    return !hit;
  });
  return hit;
}
