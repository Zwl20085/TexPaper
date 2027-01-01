/** The Layout tab of the ribbon. */
import * as I from 'lucide';
import { EditorState } from 'prosemirror-state';
import * as C from '../../editor/commands';
import { isBook } from '../../model/book';
import { JOURNALS } from '../../model/journals';
import { type Layout, layoutOf } from '../../model/layout';
import { type Tab } from '../../ui/ribbon';
import { canvas } from '../frame';
import {
  BOOK_ID,
  BOOK_NAME,
  checkList,
  firstOwn,
  floatsAt,
  oddEven,
  setPage,
  sheets,
  toggleFirst,
  toggleOdd,
  useJournal,
} from '../pagesetup';
import { view } from '../state';
import { paragraph } from '../textformat';
import { oneColumn } from '../views';

export const layoutTab = (): Tab => ({
  id: 'layout',
  name: 'Layout',
  groups: [
    {
      name: 'Journal or book',
      items: [
        {
          select: [
            ['', 'No journal chosen'],
            [BOOK_ID, BOOK_NAME],
            ...JOURNALS.map(
              (j) => [j.id, `${j.short}  ${j.name.replace(/^IEEE(\/ASME)? Transactions on /, '')}`] as [string, string],
            ),
          ],
          label: 'Journal',
          value: (s: EditorState) => (isBook(s.doc) ? BOOK_ID : layoutOf(s.doc).journal),
          run: useJournal,
        },
        {
          label: 'Check',
          big: true,
          enabled: (s) => !isBook(s.doc),
          icon: I.ListChecks,
          tip: 'Compare this paper with the rules of the journal',
          run: () => void checkList(),
        },
      ],
    },
    {
      name: 'Header and footer',
      when: (s) => !isBook(s.doc),
      items: [
        {
          label: 'Header',
          big: true,
          icon: I.PanelTop,
          tip: 'Edit the header (or double-click it on the page)',
          enabled: () => !oneColumn(),
          run: () => sheets.start(false, canvas),
        },
        {
          label: 'Footer',
          big: true,
          icon: I.PanelBottom,
          tip: 'Edit the footer (or double-click it on the page)',
          enabled: () => !oneColumn(),
          run: () => sheets.start(true, canvas),
        },
        {
          label: 'Different first page',
          text: 'Different first page',
          icon: I.FileText,
          active: firstOwn,
          run: toggleFirst,
        },
        {
          label: 'Different odd and even pages',
          text: 'Different odd and even pages',
          icon: I.BookOpen,
          active: oddEven,
          run: toggleOdd,
        },
        {
          select: [
            ['header', 'Page number at the top'],
            ['footer', 'Page number at the bottom'],
            ['none', 'No page number'],
          ],
          label: 'Page number',
          value: (s: EditorState) => layoutOf(s.doc).pageNum,
          run: (v: string) => setPage({ pageNum: v as Layout['pageNum'] }),
        },
      ],
    },
    {
      name: 'Page',
      items: [
        {
          select: [
            ['letter', 'Letter'],
            ['a4', 'A4'],
          ],
          label: 'Paper size',
          value: (s: EditorState) => layoutOf(s.doc).paper,
          run: (v: string) => setPage({ paper: v as Layout['paper'] }),
        },
        {
          select: [
            ['1', 'Single spacing'],
            ['1.15', '1.15 spacing'],
            ['1.5', '1.5 spacing'],
            ['2', 'Double spacing'],
          ],
          label: 'Line spacing of the whole paper',
          value: (s: EditorState) => String(layoutOf(s.doc).line),
          run: (v: string) => setPage({ line: Number(v) }),
        },
        {
          select: [
            ['here', 'Figures and tables in place'],
            ['top', 'Figures and tables at column tops'],
          ],
          label: 'Where figures and tables stand on the finished page',
          value: (s: EditorState) => layoutOf(s.doc).floats,
          run: floatsAt,
        },
        {
          label: 'Large first letter',
          big: true,
          icon: I.CaseUpper,
          tip: 'The large letter that starts the first section',
          enabled: (s) => !isBook(s.doc),
          active: (s) => layoutOf(s.doc).dropCap && !isBook(s.doc),
          run: () => setPage({ dropCap: !layoutOf(view.state.doc).dropCap }),
        },
      ],
    },
    {
      name: 'Paragraph',
      more: { tip: 'Paragraph settings', run: () => void paragraph() },
      items: [
        {
          label: 'Spacing',
          big: true,
          icon: I.UnfoldVertical,
          tip: 'Line spacing, space before and after, indent',
          enabled: (s) => !!C.paraOf(s),
          run: () => void paragraph(),
        },
      ],
    },
  ],
});
