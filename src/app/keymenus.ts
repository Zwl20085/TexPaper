/** The two menus at the cursor: what to refer to, and what to insert. */
import * as I from 'lucide';
import { type Node as PMNode } from 'prosemirror-model';
import { NodeSelection, TextSelection } from 'prosemirror-state';
import * as C from '../editor/commands';
import { letters, visible } from '../model/fields';
import { isBook } from '../model/layout';
import { letter } from '../model/figures';
import { renderMath } from '../model/math';
import { refText } from '../model/numbering';
import { makeTable } from '../model/schema';
import { bookCites } from '../ui/booktab';
import { toast } from '../ui/dom';
import { type Anchor, type Kind, pickMenu, type Row, tableGrid } from '../ui/pickmenu';
import { shortcutsDialog } from '../ui/shortcuts';
import { equation, latexCode } from './equations';
import { figure, pictureGrid } from './figures';
import { cite, footnote, refNodes, subfigures, xref } from './references';
import { N, num, run, view } from './state';
import { nomenclature } from './tables';
import { symbols } from './textformat';

/** Where the cursor is on screen, on the finished page or in the editor. */
export function caretPlace(): Anchor {
  const c = document.querySelector('.pgcaret')?.getBoundingClientRect();
  if (c?.height) return c;
  try {
    return view.coordsAtPos(view.state.selection.head);
  } catch {
    return { left: innerWidth / 3, top: innerHeight / 3, bottom: innerHeight / 3 };
  }
}

/** The menu for referring to something: what kind, then which one. On a citation or cross-reference it opens that one's box. */
export function refMenu() {
  const s = view.state,
    sel = s.selection,
    own = sel instanceof NodeSelection ? sel.node.type : null;
  if (own === N.citation) return void cite();
  if (own === N.crossref) return void xref();
  if (!sel.$from.parent.inlineContent) return toast('Put the cursor in the text first, then insert the reference.');
  const n = bookCites(num(), sel.from),
    subs = subfigures();
  const put = (node: PMNode) => {
    /* behind a clicked formula, not in its place */ const x = view.state.selection;
    if (x instanceof NodeSelection)
      view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, x.to)));
    if (!C.insertInline(node)(view.state, view.dispatch, view))
      toast('A reference cannot stand here. Put the cursor in a paragraph.');
    view.focus();
  };
  const lit = (): Row[] =>
    refNodes()
      .map(({ node }) => ({ node, k: Number(n.targets.get(node.attrs.id)?.num) || 1e9 }))
      .sort((a, b) => a.k - b.k)
      .map(({ node, k }) => ({
        no: k < 1e9 ? `[${k}]` : 'new',
        text: letters(visible(node)) || '(empty reference)',
        id: node.attrs.id,
        run: () => put(N.citation.create({ ids: [node.attrs.id] })),
      }));
  const of = (kind: string) => (): Row[] =>
    [...n.targets]
      .filter(([, t]) => t.kind === kind)
      .flatMap(([id, t]) => {
        const go = (sub: string) => () => put(N.crossref.create({ target: id, bare: false, sub })),
          no = refText(t, false);
        return [
          {
            no,
            text: t.text || '(no caption)',
            html: kind === 'eq' ? renderMath(t.text, false) : undefined,
            run: go(''),
          },
          ...(subs.get(id) ?? []).map((x, i) => ({
            no: `${no}(${letter(i)})`,
            text: x || '(no caption)',
            run: go(letter(i)),
          })),
        ];
      });
  const kind = (label: string, ic: I.IconNode, hot: string, k: string): Kind => ({
    label,
    icon: ic,
    hot,
    rows: of(k),
    off: ![...n.targets.values()].some((t) => t.kind === k),
  });
  pickMenu(
    'Insert a reference',
    caretPlace(),
    [
      {
        label: 'Literature [1]',
        icon: I.Quote,
        hot: 'c',
        rows: lit,
        many: (l) => put(N.citation.create({ ids: l.map((r) => (r as Row & { id: string }).id) })),
        more: { label: 'New reference…', run: () => void cite() },
      },
      kind('Figure', I.Image, 'f', 'fig'),
      kind('Table', I.Table, 't', 'tab'),
      kind('Equation', I.Sigma, 'e', 'eq'),
      kind('Section', I.Heading, 's', 'sec'),
      ...[kind('Algorithm', I.Code, 'a', 'alg')].filter((k) => !k.off),
      { label: 'New reference…', icon: I.BookPlus, hot: 'n', run: () => void cite() },
    ],
    () => view.focus(),
  );
}

/** The menu for putting in something new. */
export function insertMenu() {
  const book = isBook(view.state.doc);
  const head = (no: string, text: string, k: C.StyleName, find = ''): Row => ({
    no,
    text,
    find,
    run: () => run(C.setStyle(k)),
  });
  pickMenu(
    'Insert',
    caretPlace(),
    [
      {
        label: 'Table',
        icon: I.Table,
        hot: 't',
        panel: (pick) => tableGrid((r, c) => pick(() => run(C.insertBlock(makeTable(r, c))))),
      },
      { label: 'Figure…', icon: I.Image, hot: 'f', run: () => void figure() },
      {
        label: 'Picture grid',
        icon: I.LayoutGrid,
        hot: 'g',
        panel: (pick) => tableGrid((r, c) => pick(() => pictureGrid(r, c)), 'pictures'),
      },
      { label: 'Equation…', icon: I.Sigma, hot: 'e', key: 'Ctrl+Shift+E', run: () => void equation(true) },
      { label: 'Math in the sentence…', icon: I.Radical, hot: 'm', key: 'Alt+=', run: () => void equation(false) },
      {
        label: 'Heading',
        icon: I.Heading,
        hot: 'h',
        rows: () =>
          book
            ? [
                head('1', 'Chapter', 'h1', '1'),
                head('1.1', 'Section', 'h2', '2'),
                head('1.1.1', 'Subsection', 'h3', '3'),
                head('', 'Sub-subsection', 'h4', '4'),
                head('', 'Chapter without number, such as a preface', 'star'),
                head('', 'Appendix', 'appendix'),
                head('', 'Part', 'part'),
              ]
            : [
                head('I.', 'Section', 'h1', '1'),
                head('A.', 'Subsection', 'h2', '2'),
                head('1)', 'Sub-subsection', 'h3', '3'),
                head('', 'Section without number', 'star'),
                head('', 'Appendix', 'appendix'),
              ],
      },
      { label: 'Reference to…', icon: I.Link, hot: 'r', key: 'Ctrl+Shift+C', run: refMenu },
      { label: 'Footnote…', icon: I.Superscript, hot: 'n', run: footnote },
      { label: 'Symbol…', icon: I.Omega, hot: 's', run: () => void symbols() },
      { label: 'Nomenclature', icon: I.BookA, hot: 'o', run: nomenclature },
      {
        label: 'Page break',
        icon: I.SeparatorHorizontal,
        hot: 'p',
        key: 'Ctrl+Enter',
        run: () => run(C.breakHere('\\clearpage')),
      },
      ...(book
        ? []
        : [
            {
              label: 'Column break',
              icon: I.Columns2,
              hot: 'b',
              key: 'Ctrl+Shift+Enter',
              run: () => run(C.breakHere('\\newpage')),
            },
          ]),
      { label: 'LaTeX code…', icon: I.Code, hot: 'l', run: latexCode },
      {
        label: 'All shortcuts…',
        icon: I.Keyboard,
        hot: 'k',
        run: () => void shortcutsDialog().then(() => view.focus()),
      },
    ],
    () => view.focus(),
  );
}
