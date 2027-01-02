/** The editor itself: its plugins and what it does with keys, mouse and clipboard. */
import { baseKeymap } from 'prosemirror-commands';
import { dropCursor } from 'prosemirror-dropcursor';
import { gapCursor } from 'prosemirror-gapcursor';
import { closeHistory, history } from 'prosemirror-history';
import { keymap } from 'prosemirror-keymap';
import { type Node as PMNode } from 'prosemirror-model';
import { EditorState, NodeSelection, TextSelection } from 'prosemirror-state';
import { tableEditing } from 'prosemirror-tables';
import { EditorView } from 'prosemirror-view';
import { autofix, isFix } from '../editor/autofix';
import { chapterKey, chapterView, isSpareLine, isWhole, nowAt, spareLine } from '../editor/bookview';
import { boxClicks, plainClick } from '../editor/boxclick';
import { bringRefs, clipboards, fitPaste, paper, pasteBack, rekeyed } from '../editor/clip';
import * as C from '../editor/commands';
import { ownSpaces, forOthers, plainText } from '../editor/copyout';
import { dragging } from '../editor/drag';
import { firstPage } from '../editor/firstpage';
import { pageNotes } from '../editor/notes';
import { nodeViews } from '../editor/nodeviews';
import { readHtml, reflow } from '../editor/paste';
import { breakMarks, decimals, find, gapText, jump, numbering, placeholders } from '../editor/plugins';
import * as S from '../editor/spell';
import { voicePlugin } from '../editor/voice';
import { katexMacros } from '../latex/parse';
import { setMacros } from '../model/math';
import * as Y from '../model/nomen';
import { blankDoc } from '../model/schema';
import { rowEnd, tableEdges } from '../model/tables';
import * as T from '../model/track';
import { toast } from '../ui/dom';
import { closeMenu } from '../ui/menu';
import { editHere, openBox } from './boxes';
import { schedule } from './building';
import { menuAt, merged, pasteFrom, plainPaste, rightClick } from './contextmenu';
import { editMath, editRaw, equation } from './equations';
import { cellAt, figure, fillCell, imageFiles } from './figures';
import { openFind } from './find';
import { canvas, page } from './frame';
import { insertMenu, refMenu } from './keymenus';
import { sheets } from './pagesetup';
import { openDropped, openPaper } from './papers';
import { dropped, inner, isField, oneLine, oneLiner, paste } from './pasting';
import { places } from './places';
import { addRefs, refOf, xref } from './references';
import { lazyUi } from './ribbon';
import { save } from './saving';
import { spellNext } from './spelling';
import { app, assets, N, num, setView, view } from './state';
import { dirty } from './storing';
import { font, toggleMarks } from './textformat';
import { toggleTracking } from './tracking';
import { recorder } from './versions';
import { alone, centre, followText, pages, setAlone } from './views';
import { keepPlace } from './chapters';
import { holdAt, topOf } from '../editor/steady';
import { voice } from './voice';

export function newState(doc: PMNode) {
  for (const p of places) p.alive = false;
  places.clear();
  const k = C.keys({
    inlineMath: () => void equation(false),
    equation: () => void equation(true),
    save: () => void save(),
    saveAs: () => void save(true),
    open: () => void openPaper(),
    find: () => openFind(),
    cite: refMenu,
    insert: insertMenu,
    xref: () => void xref(),
    track: toggleTracking,
    box: editHere,
    onPage: () => setAlone(!alone),
    marks: toggleMarks,
    font: () => void font(),
    spell: spellNext,
    plain: () => void pasteFrom('text'),
  });
  return EditorState.create({
    doc,
    plugins: [
      numbering,
      firstPage,
      ...clipboards(),
      autofix(() => S.opts.auto),
      C.rules,
      Y.nomenPlugin(() => S.opts.auto),
      rowEnd,
      keymap(k),
      keymap(baseKeymap),
      history(),
      dropCursor({ color: '#1f5fa8', width: 2 }),
      gapText,
      gapCursor(),
      tableEditing(),
      placeholders,
      decimals,
      chapterView(localStorage.getItem('whole') === '1'),
      spareLine(),
      pageNotes,
      breakMarks,
      S.spelling,
      T.trackView,
      voicePlugin(),
      find,
      jump,
      boxClicks(
        (b) => void openBox(b),
        () => voice.listening,
      ),
    ],
  });
}

/** The paper as it was when something was last copied from it. */
let copied: EditorState | null = null;

/** Another chapter is on screen: its pages are built next. */
function turned(was: number | null) {
  localStorage.setItem('whole', isWhole(view.state) ? '1' : '0');
  const head = () => view.state.selection.head,
    edge = canvas.getBoundingClientRect().top,
    high = canvas.clientHeight;
  if (was !== null) {
    // The same text, shown in another way: the line with the cursor stays where it was in the window.
    const y = was - edge,
      seen = y > 0 && y < high - 30;
    holdAt(view, () => topOf(view, head()), seen ? y : high * 0.35);
    requestAnimationFrame(() => centre(true));
  } else
    requestAnimationFrame(() => {
      const at = view.coordsAtPos(head()).top - canvas.getBoundingClientRect().top + canvas.scrollTop;
      if (!isWhole(view.state) && at < canvas.clientHeight * 0.8) canvas.scrollTop = 0;
      centre(true);
    });
  keepPlace();
  if (!app.fromPages) {
    // The pages on screen can be those of before; the next ones have to follow as well.
    app.behind = true;
    followText();
    app.behind = true;
    schedule(150);
  }
  lazyUi();
}

let toldAt = 0;

export function mount() {
  setView(
    new EditorView(page, {
      state: newState(blankDoc()),
      nodeViews: nodeViews(
        assets,
        (p) => void editMath(p),
        (p) => void editRaw(p),
      ),
      attributes: { class: 'doc', spellcheck: 'false', lang: 'en', autocorrect: 'off', 'aria-label': 'Paper' },
      transformPastedHTML: (t) => (
        bringRefs(t, view.state.doc),
        inner || /data-pm-slice/.test(t)
          ? ownSpaces(t)
          : readHtml(t).html.replace(/<figure[^>]*data-pending[^>]*>/g, '<figure>')
      ),
      transformPastedText: (t) => {
        const r = reflow(t, isField(view.state));
        return oneLiner() ? r.replace(/^[\r\n]+|[\r\n]+$/g, '').replace(/[ \t]*[\r\n]+\s*/g, ' ') : r;
      },
      transformCopied: (x, v) => {
        copied = v.state;
        return x;
      },
      clipboardTextSerializer: (x, v) => plainText(x, v.state),
      transformPasted: (x) =>
        view.dragging ? T.cleanSlice(x) : oneLine(rekeyed(plainPaste ? merged(T.cleanSlice(x)) : T.cleanSlice(x))),
      handleDOMEvents: {
        compositionstart(v) {
          const t = T.composing(v.state);
          if (t) v.dispatch(t);
          return false;
        },
      },
      dispatchTransaction(tr0) {
        // An automatic change is one step of its own for Ctrl+Z, apart from the typing before and after it.
        const auto = !!tr0.getMeta(C.rules) || isFix(tr0),
          tr = T.tracked(tr0, view.state);
        if (auto || (autoWas && tr.docChanged)) closeHistory(tr);
        if (tr.docChanged) autoWas = auto;
        const was = nowAt(view.state)?.from ?? -1,
          wide = isWhole(view.state),
          y = tr.getMeta(chapterKey) ? topOf(view, view.state.selection.head) : null;
        const r = view.state.applyTransaction(tr);
        if (tr.docChanged)
          for (const p of places)
            for (const t of r.transactions) {
              p.from = t.mapping.map(p.from);
              p.to = Math.max(p.from, t.mapping.map(p.to, -1));
            }
        view.updateState(r.state);
        if (!tr.docChanged && (was !== (nowAt(view.state)?.from ?? -1) || wide !== isWhole(view.state)))
          turned(wide !== isWhole(view.state) ? y : null);
        if (tr.getMeta('unrecorded') && Date.now() - toldAt > 6e5) {
          toldAt = Date.now();
          toast(
            'This change is applied, but Track Changes does not record formatting. Your co-authors will not see it marked.',
            7000,
          );
        }
        // A line that comes and goes with the cursor is nothing to save or to print.
        const made = r.transactions.filter((t) => t.docChanged),
          real = made.some((t) => !isSpareLine(t));
        if (made.length) {
          recorder.record(r.transactions, r.state.doc);
          if (
            view.state.doc.attrs.preamble !== tr.before.attrs.preamble &&
            setMacros(katexMacros(view.state.doc.attrs.preamble))
          )
            view.setProps({
              nodeViews: nodeViews(
                assets,
                (p) => void editMath(p),
                (p) => void editRaw(p),
              ),
            });
          if (real) dirty();
        }
        pages?.update(tr);
        if (!tr.docChanged) for (const t of made) pages?.update(t);
        lazyUi();
      },
      handleScrollToSelection: () => alone,
      handlePaste(v, e, slice) {
        return (!inner && !plainPaste && pasteBack(v, e.clipboardData)) || paste(e) || fitPaste(v, slice);
      },
      handleClickOn(v, _p, n, pos, e) {
        if (n.type !== N.figure || !(e.target as HTMLElement).closest('.pics')) return false;
        v.dispatch(v.state.tr.setSelection(NodeSelection.create(v.state.doc, pos)));
        const i = cellAt(e);
        if (i >= 0 && !e.button) void fillCell(pos, i);
        return true;
      },
      handleDrop(v, e, slice, moved) {
        const all = [...(e.dataTransfer?.files ?? [])];
        if (v.dragging || !all.length) return dropped(v, e, !!moved, slice);
        if (openDropped(e)) return true;
        const f = imageFiles(e.dataTransfer?.files);
        if (!f.length) return false;
        const i = cellAt(e);
        if (i >= 0) {
          void fillCell(v.posAtDOM((e.target as Element).closest('.fig')!, 0) - 1, i, f);
          return true;
        }
        const at = v.posAtCoords({ left: e.clientX, top: e.clientY });
        if (at) v.dispatch(v.state.tr.setSelection(TextSelection.near(v.state.doc.resolve(at.pos))));
        void figure(f);
        return true;
      },
    }),
  );
  addEventListener(
    'pointerdown',
    (e) => {
      if (pages && canvas.contains(e.target as Node)) {
        pages.active = false;
        pages.update();
      }
    },
    true,
  );
  sheets.mount(view.dom);
  canvas.addEventListener(
    'scroll',
    () => {
      if (Math.abs(canvas.scrollTop - menuAt) > 3) closeMenu();
    },
    { passive: true },
  );
  view.dom.addEventListener('contextmenu', rightClick);
  page.addEventListener('contextmenu', (e) => {
    if (e.target instanceof Element && e.target.closest('.pnotes')) rightClick(e);
  });
  tableEdges(view, canvas);
  paper.id = () => app.paperId;
  dragging(view);
  // After the editor's own part, and with the numbers from before a cut.
  for (const t of ['copy', 'cut'])
    view.dom.addEventListener(t, (e) => {
      const d = (e as ClipboardEvent).clipboardData,
        x = d?.getData('text/html');
      if (d && x && copied) d.setData('text/html', forOthers(x, copied, assets));
      copied = null;
    });
  // The lists at the end of the chapters of a book, and the list of a paper while it is empty.
  view.dom.addEventListener('click', (e) => {
    const t = e.target as Element;
    if (
      e.detail > 1 ||
      e.shiftKey ||
      e.ctrlKey ||
      e.metaKey ||
      voice.listening ||
      (!getSelection()?.isCollapsed && t.closest('.chrefs'))
    )
      return;
    const id = t.closest<HTMLElement>('.chrefs .bibitem')?.dataset.ref,
      r = id !== undefined && refOf(id);
    if (r) void openBox({ kind: 'bibitem', pos: r.pos, node: r.node });
    else if (t.matches('.bib') && !t.querySelector('.bibitem')) void addRefs();
  });
  // The footnotes of a book, at the foot of its pages or at the end of a chapter.
  page.addEventListener('click', (e) => {
    const t = (e.target as Element).closest<HTMLElement>('.pnote'),
      pos = t && num().notes?.[Number(t.dataset.i)]?.pos,
      node = typeof pos === 'number' ? view.state.doc.nodeAt(pos) : null;
    if (typeof pos !== 'number' || node?.type !== N.footnote || !plainClick(e) || voice.listening) return;
    if (!getSelection()?.isCollapsed && t!.contains(getSelection()!.anchorNode)) return;
    view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, pos)));
    void openBox({ kind: 'footnote', pos, node });
  });
  // Clicking the empty part of the paper puts the cursor at the nearest text.
  canvas.addEventListener('dragover', (e) => e.preventDefault());
  canvas.addEventListener('drop', (e) => {
    if (!e.defaultPrevented) e.preventDefault();
  });
}

/** Blocks LaTeX rejected, by node: replaced by a marked box so the rest of the paper still builds. */
let autoWas = false;
