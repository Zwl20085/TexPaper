import * as I from 'lucide';
import type { Command, EditorState } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import type { Tab } from './ribbon';
import * as C from '../editor/commands';
import { citesAt, type Numbering } from '../model/numbering';
import { isBook } from '../model/book';
import { chapterKey, isWhole, setWhole } from '../editor/bookview';
import { goTo } from '../editor/plugins';

interface Host {
  run: (c: Command) => void;
  view: () => EditorView;
  num: () => Numbering;
  wholeBook: () => void;
  index: () => void;
  add: () => void;
  shift: (d: number) => void;
  canShift: (d: number) => boolean;
  remove: () => void;
  canRemove: () => boolean;
}
/** The numbers the citation window shows are those of the chapter the cursor is in. */
export const bookCites = (num: Numbering, pos: number): Numbering =>
  num.refs ? { ...num, targets: new Map([...num.targets, ...citesAt(num, pos)]) } : num;

const style = (id: string, label: string) => ({ id, label, cls: `b-${id}` });
/** The styles of a book, for its own tab and for Home. */
export const bookStyles = [
  style('part', 'Part'),
  style('h1', 'Chapter'),
  style('h2', 'Section'),
  style('h3', 'Subsection'),
  style('h4', 'Sub-sub'),
  style('star', 'Preface etc.'),
  style('appendix', 'Appendix'),
  style('body', 'Body text'),
];
export function bookTab(o: Host): Tab {
  const at = (s: EditorState) => chapterKey.getState(s)!,
    go = (i: number) => {
      const v = o.view(),
        s = at(v.state).list[i];
      if (s) goTo(v, s.from);
    };
  const move = (d: number) => ({
    enabled: (s: EditorState) => !!at(s).list[at(s).at + d],
    run: () => go(at(o.view().state).at + d),
  });
  return {
    id: 'book',
    name: 'Book',
    when: (s) => isBook(s.doc),
    groups: [
      {
        name: 'Chapter',
        items: [
          { label: 'Previous', big: true, icon: I.ChevronLeft, ...move(-1) },
          { label: 'Next', big: true, icon: I.ChevronRight, ...move(1) },
          { label: 'New chapter', big: true, icon: I.FilePlus2, tip: 'A new chapter behind this one', run: o.add },
          {
            label: 'Move chapter up',
            icon: I.ArrowUp,
            tip: 'Put this chapter before the one above it',
            enabled: () => o.canShift(-1),
            run: () => o.shift(-1),
          },
          {
            label: 'Move chapter down',
            icon: I.ArrowDown,
            tip: 'Put this chapter behind the next one',
            enabled: () => o.canShift(1),
            run: () => o.shift(1),
          },
          {
            label: 'Delete chapter',
            icon: I.Trash2,
            tip: 'Delete this chapter with everything in it',
            enabled: o.canRemove,
            run: o.remove,
          },
        ],
      },
      {
        name: 'Heading styles',
        items: [
          {
            gallery: bookStyles,
            value: C.currentStyle,
            run: (v: string) => o.run(C.setStyle(v as C.StyleName)),
          },
        ],
      },
      {
        name: 'Index',
        items: [
          {
            label: 'Index entry',
            big: true,
            icon: I.BookmarkPlus,
            tip: 'Put the selected words into the index',
            run: o.index,
          },
        ],
      },
      {
        name: 'Show',
        items: [
          {
            label: 'One chapter',
            big: true,
            icon: I.FileText,
            tip: 'Show and build only the chapter you are in. Fastest for long books.',
            active: (s) => !isWhole(s),
            run: () => setWhole(o.view(), false),
          },
          { label: 'Whole book', big: true, icon: I.BookOpen, active: isWhole, run: () => setWhole(o.view(), true) },
          {
            label: 'Build all pages',
            big: true,
            icon: I.Files,
            tip: 'Build the whole book in the LaTeX pane, with contents, index and final page numbers',
            run: o.wholeBook,
          },
        ],
      },
    ],
  };
}
