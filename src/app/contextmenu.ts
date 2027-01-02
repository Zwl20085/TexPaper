/** The menu of the right mouse button. */
import { isBook } from '../model/layout';
import * as I from 'lucide';
import { Fragment, type Node as PMNode, Slice } from 'prosemirror-model';
import { type Command, NodeSelection, TextSelection } from 'prosemirror-state';
import { deleteColumn, deleteRow, isInTable, mergeCells, splitCell } from 'prosemirror-tables';
import * as C from '../editor/commands';
import { goTo, goToWork } from '../editor/plugins';
import * as S from '../editor/spell';
import { arrange, gridOf, joinNext, letter, picsOf, removePic, splitPic, toggleGrid } from '../model/figures';
import * as Y from '../model/nomen';
import { refText } from '../model/numbering';
import { cols, rows, span } from '../model/tables';
import * as T from '../model/track';
import { toast } from '../ui/dom';
import { contextMenu, type Entry, type MenuItem } from '../ui/menu';
import { BOX, boxHere, openBox } from './boxes';
import { editMath, editRaw, equation } from './equations';
import { ARRANGE, copyRef, figure, fillCell, invertPic, morePictures, shapeOf, swapPic, toCaption } from './figures';
import { canvas } from './frame';
import { caretPlace } from './keymenus';
import { cite, refOf, xref } from './references';
import { spellMenu } from './spelling';
import { N, num, run, view } from './state';
import { delRow, inNom, nomenclature } from './tables';
import { toggleAttr } from './tabs/shared';
import { font, paragraph, symbols, tablePicker } from './textformat';
import { hasChanges, toggleTracking } from './tracking';

/** The picture under the last right click. */
export let picAtMenu = -1;
export const setPicAtMenu = (i: number) => {
  picAtMenu = i;
};
type Way = 'all' | 'merge' | 'text' | 'picture';

/** Paste from the menu. The browser may ask once whether this page may read the clipboard. */
export async function pasteFrom(way: Way) {
  view.focus();
  const cb = navigator.clipboard;
  const no = () =>
    toast(
      `The browser did not let the menu read the clipboard. Press ${way === 'text' ? 'Ctrl+Shift+V' : 'Ctrl+V'} instead.`,
      7000,
    );
  try {
    if (way === 'text' || !cb?.read) {
      const t = await cb.readText();
      if (!t) return void toast('There is no text to paste.');
      view.pasteText(t);
      return;
    }
    const dt = new DataTransfer();
    let pics = 0,
      text = '';
    for (const i of await cb.read())
      for (const t of i.types) {
        const b = await i.getType(t);
        if (t.startsWith('image/')) {
          pics++;
          if (t === 'image/svg+xml') dt.setData(t, await b.text());
          else dt.items.add(new File([b], `pasted.${t.slice(6)}`, { type: t }));
        } else {
          const s = await b.text();
          if (t === 'text/plain') text = s;
          dt.setData(t, s);
        }
      }
    if (way === 'picture') {
      if (!pics)
        return void toast('There is no picture on the clipboard. Copy the drawing in PowerPoint or Visio first.', 6000);
      dt.clearData('text/html');
      dt.clearData('text/plain');
    }
    if (!pics && !text && !dt.getData('text/html')) return void toast('The clipboard is empty.');
    plainPaste = way === 'merge';
    try {
      view.dom.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    } finally {
      plainPaste = false;
    }
  } catch {
    no();
  }
}

export let plainPaste = false;

/** Merge formatting: bold, italic and what carries meaning stays; size, font and colour come from here. */
const looks = new Set(['size', 'sans', 'color', 'revised', 'smallcaps', 'allcaps', 'underline', 'strike']);
export const merged = (s: Slice): Slice => {
  const fix = (f: Fragment): Fragment => {
    const o: PMNode[] = [];
    f.forEach((n) => {
      const k = n.isText ? n : n.copy(fix(n.content));
      o.push(k.mark(k.marks.filter((m) => !looks.has(m.type.name))));
    });
    return Fragment.fromArray(o);
  };
  return new Slice(fix(s.content), s.openStart, s.openEnd);
};
const clip = (what: 'cut' | 'copy') => () => {
  view.focus();
  if (!document.execCommand(what)) toast(`Press Ctrl+${what === 'cut' ? 'X' : 'C'}.`);
};

/** Where the page stood when the menu opened: a scroll that ends just then must not close it. */
export let menuAt = 0;

export function rightClick(e: MouseEvent) {
  // Shift gives the browser's own menu, for its extensions and for inspecting.
  if (e.shiftKey || !(e.target instanceof Node)) return;
  // A long press on plain text selects words with the handles of the phone, which a menu of ours would cover.
  if (
    (e as PointerEvent).pointerType === 'touch' &&
    !(e.target instanceof Element && e.target.closest('table, .pic, .eq, .im, .ref, .fn, .typo, ins, del'))
  )
    return;
  e.preventDefault();
  // The lists that a book shows by itself are no places in the text.
  const own = e.target instanceof Element && e.target.closest<HTMLElement>('.chrefs, .chnotes, .pnotes');
  if (own) {
    menuAt = canvas.scrollTop;
    const t = e.target as Element,
      r = refOf(t.closest<HTMLElement>('.bibitem')?.dataset.ref ?? ''),
      at = num().notes?.[Number(t.closest<HTMLElement>('.pnote')?.dataset.i ?? -1)]?.pos,
      n = at === undefined ? null : view.state.doc.nodeAt(at);
    if (r)
      contextMenu(
        e.clientX,
        e.clientY,
        [
          {
            label: BOX.bibitem,
            icon: I.Pencil,
            run: () => void openBox({ kind: 'bibitem', pos: r.pos, node: r.node }),
          },
        ],
        () => view.focus(),
      );
    else if (n)
      contextMenu(
        e.clientX,
        e.clientY,
        [{ label: BOX.footnote, icon: I.Pencil, run: () => void openBox({ kind: 'footnote', pos: at!, node: n }) }],
        () => view.focus(),
      );
    return;
  }
  const pic = e.target instanceof Element ? e.target.closest('.pic') : null;
  picAtMenu = pic ? [...pic.parentElement!.children].indexOf(pic) : -1;
  const s0 = view.state,
    at = view.posAtCoords({ left: e.clientX, top: e.clientY }),
    sel = s0.selection;
  if (at && !(at.pos >= sel.from && at.pos <= sel.to && !sel.empty)) {
    const inside = at.inside >= 0 ? s0.doc.nodeAt(at.inside) : null,
      whole =
        inside &&
        ((inside.isAtom && !inside.isText) || (inside.type === N.figure && (e.target as Element).closest?.('.pics')));
    view.dispatch(
      s0.tr.setSelection(
        whole && NodeSelection.isSelectable(inside)
          ? NodeSelection.create(s0.doc, at.inside)
          : TextSelection.near(s0.doc.resolve(at.pos)),
      ),
    );
  }
  view.focus();
  menuAt = canvas.scrollTop;
  const s = view.state,
    w = at && s.selection.empty ? S.typoAt(s, at.pos) : undefined,
    x = e.clientX,
    y = e.clientY;
  if (w) void spellMenu(w).then((m) => contextMenu(x, y, [...m, ...menuFor()], () => view.focus()));
  else contextMenu(x, y, menuFor(), () => view.focus());
}

export function menuFor(): MenuItem[] {
  const s = view.state,
    sel = s.selection,
    node = sel instanceof NodeSelection ? sel.node : null,
    c = hasChanges(s) ? T.current(s) : null,
    inText = sel.$from.parent.inlineContent && !node,
    body = !!C.paraOf(s),
    fig = C.enclosing(s, N.figure),
    tab = C.enclosing(s, N.table_block),
    cell = isInTable(s),
    box = boxHere();
  const k = span(s),
    many = { rows: k.rows > 1 ? `${k.rows} rows` : 'row', cols: k.cols > 1 ? `${k.cols} columns` : 'column' };
  const pics = fig && !tab ? picsOf(fig.node).length : 0,
    turn = pics === 1 ? 0 : picAtMenu < pics ? picAtMenu : -1;
  const act = (label: string, cmd: Command, ic?: I.IconNode): Entry => ({
    label,
    icon: ic,
    off: !cmd(s),
    run: () => run(cmd),
  });
  return [
    c && {
      label: `Accept ${c.kind === 'ins' ? 'insertion' : 'deletion'} (${c.author})`,
      icon: I.Check,
      run: () => run(T.decide(true)),
    },
    c && { label: `Reject ${c.kind === 'ins' ? 'insertion' : 'deletion'}`, icon: I.X, run: () => run(T.decide(false)) },
    'line',
    { label: 'Cut', icon: I.Scissors, key: 'Ctrl+X', off: sel.empty, run: clip('cut') },
    { label: 'Copy', icon: I.Copy, key: 'Ctrl+C', off: sel.empty, run: clip('copy') },
    {
      title: 'Paste',
      row: [
        { label: 'Paste, keep formatting (Ctrl+V)', icon: I.ClipboardPaste, run: () => void pasteFrom('all') },
        {
          label: 'Merge formatting: bold and italic stay, size and colour come from here',
          icon: I.ClipboardList,
          run: () => void pasteFrom('merge'),
        },
        { label: 'Paste as picture', icon: I.Image, run: () => void pasteFrom('picture') },
        { label: 'Keep text only (Ctrl+Shift+V)', icon: I.ClipboardType, run: () => void pasteFrom('text') },
      ],
    },
    'line',
    ...(node?.type === N.equation || node?.type === N.inline_math
      ? ([
          { label: 'Edit equation…', icon: I.Pencil, run: () => void editMath(sel.from) },
          node.type === N.equation && {
            label: 'Numbered',
            checked: node.attrs.numbered,
            run: toggleAttr('numbered', N.equation),
          },
          {
            label: 'Delete equation',
            icon: I.Trash2,
            run: () =>
              run((st, d) => {
                d?.(st.tr.deleteSelection());
                return true;
              }),
          },
          'line',
        ] as MenuItem[])
      : []),
    box && { label: BOX[box.kind], icon: I.Pencil, key: 'Alt+Enter', run: () => void openBox(box) },
    (node?.type === N.citation || node?.type === N.crossref) && {
      label: 'Go to what it points at',
      icon: I.CornerDownRight,
      run: () => {
        const t = num().targets.get(node.attrs.target);
        if (node.type === N.citation && goToWork(view, sel.from, node.attrs.ids[0])) return;
        if (t) goTo(view, t.pos);
        else toast('What it points at was deleted.');
      },
    },
    (node?.type === N.raw_block || node?.type === N.raw_inline) && {
      label: 'Edit LaTeX code…',
      icon: I.Code,
      run: () => void editRaw(sel.from),
    },
    'line',
    ...(inNom(s)
      ? ([
          act(`Insert ${many.rows} above`, rows(-1), I.BetweenHorizontalEnd),
          act(`Insert ${many.rows} below`, rows(1), I.BetweenHorizontalStart),
          act('Group heading', Y.toggleGroup, I.Heading),
          act(`Delete ${many.rows}`, delRow, I.Minus),
          act('Delete nomenclature', C.removeBlock(N.nomenclature), I.Trash2),
          'line',
        ] as MenuItem[])
      : cell
        ? ([
            act(`Insert ${many.rows} above`, rows(-1), I.BetweenHorizontalEnd),
            act(`Insert ${many.rows} below`, rows(1), I.BetweenHorizontalStart),
            act(`Insert ${many.cols} left`, cols(-1), I.BetweenVerticalEnd),
            act(`Insert ${many.cols} right`, cols(1), I.BetweenVerticalStart),
            act(`Delete ${many.rows}`, deleteRow, I.Minus),
            act(`Delete ${many.cols}`, deleteColumn, I.Minus),
            act('Merge cells', mergeCells, I.TableCellsMerge),
            act('Split cell', splitCell, I.TableCellsSplit),
            act('Auto align', C.autoAlign, I.WandSparkles),
            'line',
          ] as MenuItem[])
        : []),
    ...(tab || fig
      ? ([
          { label: 'Edit caption', icon: I.Captions, run: toCaption },
          {
            label: `Copy reference (${refText(num().targets.get((tab ?? fig)!.node.attrs.id), false)})`,
            icon: I.Link,
            run: () => void copyRef(),
          },
          tab && { label: 'Turn into nomenclature', icon: I.BookA, run: nomenclature },
          !isBook(s.doc) && {
            label: 'Span two columns',
            checked: !!(tab ?? fig)!.node.attrs.wide,
            run: toggleAttr('wide', N.table_block, N.figure),
          },
          fig && { label: 'Add picture…', icon: I.ImagePlus, run: () => void morePictures() },
          turn >= 0 &&
            !!picsOf(fig!.node)[turn]?.asset && {
              label: pics > 1 ? `Invert colours of (${letter(turn)})` : 'Invert colours',
              icon: I.Contrast,
              checked: !!picsOf(fig!.node)[turn].from,
              run: () => void invertPic(turn),
            },
          turn >= 0 && {
            label: `${picsOf(fig!.node)[turn].asset ? 'Replace picture' : 'Choose picture'}${pics > 1 ? ` (${letter(turn)})` : ''}…`,
            icon: I.ImageUp,
            run: () => void fillCell(fig!.pos, turn),
          },
          fig && joinNext(s) && act('Join with the next figure', joinNext, I.Combine),
          ...((fig && !tab && picsOf(fig.node).length > 1
            ? [
                {
                  title: 'Arrange',
                  row: ARRANGE.map(([l, t, ic]) => ({ label: t, icon: ic, run: () => run(arrange(l)) })),
                },
                {
                  label: 'Equal cells',
                  checked: !!gridOf(fig.node),
                  off: !toggleGrid(shapeOf)(s),
                  run: () => run(toggleGrid(shapeOf)),
                },
                ...(picAtMenu >= 0
                  ? [
                      {
                        title: `Picture (${letter(picAtMenu)})`,
                        row: [
                          { label: 'Move earlier', icon: I.ArrowLeft, off: picAtMenu < 1, run: () => swapPic(-1) },
                          {
                            label: 'Move later',
                            icon: I.ArrowRight,
                            off: picAtMenu > picsOf(fig.node).length - 2,
                            run: () => swapPic(1),
                          },
                          {
                            label: 'Make it a figure of its own',
                            icon: I.Ungroup,
                            run: () => run(splitPic(picAtMenu)),
                          },
                          { label: 'Remove this picture', icon: I.Trash2, run: () => run(removePic(picAtMenu)) },
                        ],
                      },
                    ]
                  : []),
              ]
            : []) as MenuItem[]),
          {
            label: tab ? 'Delete table' : 'Delete figure',
            icon: I.Trash2,
            run: () => run(C.removeBlock(N.table_block, N.figure)),
          },
          'line',
        ] as MenuItem[])
      : []),
    (inText || !sel.empty) && !node && { label: 'Font…', icon: I.ALargeSmall, key: 'Ctrl+D', run: () => void font() },
    body && !node && { label: 'Paragraph…', icon: I.UnfoldVertical, run: () => void paragraph() },
    'line',
    ...(inText
      ? ([
          { label: 'Insert citation…', icon: I.Quote, key: 'Ctrl+Shift+C', run: () => void cite() },
          { label: 'Insert cross-reference…', icon: I.Link, run: () => void xref() },
          ...(body
            ? [
                { label: 'Insert figure…', icon: I.Image, run: () => void figure() },
                {
                  label: 'Insert table…',
                  icon: I.Table,
                  run: () => {
                    const c = caretPlace();
                    tablePicker({ getBoundingClientRect: () => c } as unknown as HTMLElement);
                  },
                },
              ]
            : []),
          { label: 'Insert equation…', icon: I.Radical, run: () => void equation(false) },
          { label: 'Insert symbol…', icon: I.Omega, run: () => void symbols() },
          'line',
        ] as MenuItem[])
      : []),
    { label: 'Track Changes', checked: T.isTracking(s), icon: I.FilePenLine, key: 'Ctrl+Alt+T', run: toggleTracking },
  ];
}
