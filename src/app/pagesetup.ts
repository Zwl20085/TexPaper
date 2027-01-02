/** Page setup, headers and footers, and the journal or book a paper is for. */
import { undo } from 'prosemirror-history';
import { type Node as PMNode } from 'prosemirror-model';
import { EditorState, type Transaction } from 'prosemirror-state';
import { Sheets, type Spot } from '../editor/sheets';
import { isBook } from '../model/book';
import { checkPaper, headerName, journalLayout, journalOf, JOURNALS, withoutPlaceholder } from '../model/journals';
import { DEFAULT_LAYOUT, type Layout, layoutOf, pageText, slim, splitJournal } from '../model/layout';
import { infoDialog } from '../ui/dialogs';
import { h, modal, primary, toast } from '../ui/dom';
import { checkBtn } from './bars';
import { pageCount } from './building';
import { canvas, page } from './frame';
import { run, view } from './state';
import { applyView, view$ } from './views';

export const setPage = (l: Partial<Layout>, attrs: Record<string, string> = {}, also?: (tr: Transaction) => void) => {
  let tr = view.state.tr;
  also?.(tr);
  tr = tr.setDocAttribute('layout', slim({ ...layoutOf(view.state.doc), ...l }));
  for (const [k, v] of Object.entries(attrs)) tr = tr.setDocAttribute(k, v);
  view.dispatch(tr.setMeta('untracked', true));
  sheets.update();
};
export const sheets = new Sheets(
  page,
  () => view,
  (spot: Spot, text: string) => {
    const d = view.state.doc,
      l = layoutOf(d),
      main = (): Record<string, string> => {
        const { journal, issue } = splitJournal(text);
        return { journal, issue };
      };
    if (spot === 'footer') setPage({ footer: text, ...(l.firstFooter === text ? { firstFooter: '' } : {}) });
    else if (spot === 'firstFooter')
      setPage(l.footer || l.firstFooter ? { firstFooter: text || ' ' } : { footer: text });
    else if (spot === 'first' && l.first) setPage({ first: text || ' ' });
    else if (spot === 'odd' && d.attrs.running) setPage({}, { running: text || ' ' });
    else setPage({}, main());
  },
);

/** The switches of Word's Header and Footer tab. */
export const oddEven = (s: EditorState) => !!s.doc.attrs.running;
export const firstOwn = (s: EditorState) => !!layoutOf(s.doc).first;

export function toggleOdd() {
  const on = !oddEven(view.state),
    t = pageText(view.state.doc);
  setPage({}, { running: on ? 'AUTHOR et al.: SHORT TITLE' : '' });
  if (on)
    toast(
      `Odd pages have their own header now. Double-click it to edit. Even pages keep “${t.even.slice(0, 60)}”.`,
      7000,
    );
}

export function toggleFirst() {
  const on = !firstOwn(view.state);
  setPage({ first: on ? pageText(view.state.doc).first || ' ' : '' });
  if (on) toast('The first page has its own header now. Double-click it to edit.');
}

/** Where LaTeX puts figures and tables. */
export function floatsAt(v: string) {
  setPage({ floats: v as Layout['floats'] });
  toast(
    v === 'top'
      ? 'On the LaTeX page, figures and tables now go to the top of a column, as IEEE prints them. They stand elsewhere than on the page where you type.'
      : 'Figures and tables now stand in the same order on both pages. A column ends early when the next figure does not fit.',
    9000,
  );
}

export function useJournal(id: string) {
  const d = view.state.doc,
    l = layoutOf(d),
    was = isBook(d);
  if (id === (was ? BOOK_ID : l.journal)) return;
  if (id === BOOK_ID) return toBook();
  const j = JOURNALS.find((x) => x.id === id),
    head = d.attrs.journal as string,
    back = l.own[id],
    mine = OWN_HEADER(head);
  // What this paper has under the present choice is kept, so that coming back restores it exactly.
  const own: Layout['own'] = was ? l.own : { ...l.own, [l.journal]: [head, l.pageNum] };
  const journal = mine
    ? head
    : back && !OWN_HEADER(back[0])
      ? back[0]
      : j
        ? headerName(j)
        : (back?.[0] ?? 'IEEE TRANSACTIONS ON …');
  const base = j
    ? { ...DEFAULTS_FOR, ...journalLayout(l, j) }
    : { journal: '', look: 'ieee' as const, pageNum: l.journal || was ? ('header' as const) : l.pageNum };
  setPage(
    { ...base, ...(back ? { pageNum: back[1] } : {}), own, ...(was ? { parts: partIds(d) } : {}) },
    journal === head ? {} : { journal },
    was ? unpart : undefined,
  );
  if (was) canvas.scrollTop = 0;
  toast(
    j
      ? `${j.name}: page style and checks are set. ${j.notes[0]}`
      : 'No journal. The page style is the general one of IEEE Transactions.',
    9000,
    ['Undo', () => run(undo)],
  );
  checkInfo();
  view.focus();
}

/** The open paper becomes a book: first-level headings are its chapters. Undo, or a journal in the same list, turns it back. */
export const BOOK_ID = 'book';
export const BOOK_NAME = 'Book  Wiley-IEEE Press';

function toBook() {
  const d = view.state.doc,
    l = layoutOf(d);
  setPage(
    {
      look: 'book',
      journal: '',
      parts: DEFAULT_LAYOUT.parts,
      own: { ...l.own, [l.journal]: [d.attrs.journal, l.pageNum] },
    },
    {},
    (tr) => {
      d.forEach((n, p) => {
        if (
          n.type.name === 'heading' &&
          n.attrs.level === 1 &&
          n.attrs.style === 'star' &&
          Array.isArray(l.parts) &&
          l.parts.includes(n.attrs.id)
        )
          tr.setNodeAttribute(p, 'style', 'part');
      });
      const foot = withoutPlaceholder(tr.doc).child(2);
      if (!foot.eq(tr.doc.child(2))) {
        const at = tr.doc.child(0).nodeSize + tr.doc.child(1).nodeSize;
        tr.replaceWith(at, at + tr.doc.child(2).nodeSize, foot);
      }
    },
  );
  if (!view$.nav) {
    view$.nav = true;
    applyView();
  }
  canvas.scrollTop = 0;
  toast(
    'This is a book now, for Wiley-IEEE Press. Each section became a chapter, shown one at a time. The abstract and keywords stay in the file but are not printed. The Book tab has parts, chapters and the index.',
    12000,
    ['Undo', () => run(undo)],
  );
  checkInfo();
  view.focus();
}

const partIds = (d: PMNode) => {
  const ids = d.children
    .filter((n) => n.type.name === 'heading' && n.attrs.style === 'part')
    .map((n) => n.attrs.id as string)
    .filter(Boolean);
  return ids.length ? ids : DEFAULT_LAYOUT.parts;
};

/** Papers have no parts: such a heading stays as one without a number, and the page setup remembers it for when this is a book again. */
const unpart = (tr: Transaction) =>
  tr.doc.forEach((n, p) => {
    if (n.type.name === 'heading' && n.attrs.style === 'part') tr.setNodeAttribute(p, 'style', 'star');
  });

/** A header the author wrote stays; a journal's name in capitals is replaced. */
const OWN_HEADER = (s: string) =>
  !!s.trim() &&
  !JOURNALS.some((j) => headerName(j) === s.trim()) &&
  !/^IEEE(\/ASME)? (TRANSACTIONS|JOURNAL|LETTERS|ACCESS)\b[^a-z]*$/.test(s);
const DEFAULTS_FOR: Partial<Layout> = { look: 'ieee', pageNum: 'header' };

export async function checkList() {
  const j = journalOf(view.state.doc),
    l = checkPaper(view.state.doc, pageCount);
  await modal(j ? `Check for ${j.name}` : 'Check the paper', (close) => ({
    body: [
      h(
        'ul',
        { class: 'checklist' },
        ...[...l].sort((a, b) => +a.ok - +b.ok).map((c) => h('li', { class: c.ok ? 'yes' : 'no' }, c.text)),
      ),
      j && h('h3', {}, 'Also from the journal'),
      j && h('ul', { class: 'issues' }, ...j.notes.map((n) => h('li', {}, n))),
      h(
        'p',
        { class: 'hint' },
        j
          ? `Source: ${j.source}. Journals change their rules, so read the author page before you submit.`
          : 'Choose a journal in Layout to check its page, abstract and reference limits too.',
      ),
    ].filter((x) => !!x) as Node[],
    actions: [primary('Close', close)],
  }));
  view.focus();
}

export async function info() {
  const a = view.state.doc.attrs;
  const r = await infoDialog(a as Record<string, string>);
  if (r) {
    let tr = view.state.tr;
    for (const [k, v] of Object.entries(r)) if (v !== a[k]) tr = tr.setDocAttribute(k, v);
    if (tr.docChanged) view.dispatch(tr);
  }
  view.focus();
}

export function checkInfo() {
  const j = journalOf(view.state.doc);
  checkBtn.hidden = !j;
  if (!j) return;
  const n = checkPaper(view.state.doc, pageCount).filter((c) => !c.ok).length;
  checkBtn.textContent = n ? `${j.short}: ${n} to check` : `${j.short}: all checks pass`;
}
