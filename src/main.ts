import { autofix, isFix } from './editor/autofix';
import 'prosemirror-view/style/prosemirror.css';
import 'prosemirror-gapcursor/style/gapcursor.css';
import 'prosemirror-tables/style/tables.css';
import 'katex/dist/katex.min.css';
import './style.css';
import { fitKeyboard, narrow, noPane, pinch, touch } from './ui/phone';
import {
  AllSelection,
  EditorState,
  NodeSelection,
  TextSelection,
  type Command,
  type Transaction,
} from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import { closeHistory, history, redo, redoDepth, undo, undoDepth } from 'prosemirror-history';
import { keymap } from 'prosemirror-keymap';
import { baseKeymap, toggleMark } from 'prosemirror-commands';
import { dropCursor } from 'prosemirror-dropcursor';
import { gapCursor } from 'prosemirror-gapcursor';
import { rowEnd, rows, cols, span, tableEdges } from './model/tables';
import {
  deleteColumn,
  deleteRow,
  isInTable,
  mergeCells,
  splitCell,
  tableEditing,
  toggleHeaderRow,
} from 'prosemirror-tables';
import { DOMSerializer, Fragment, Slice, type MarkType, type Node as PMNode } from 'prosemirror-model';
import * as I from 'lucide';
import { Assets } from './files/assets';
import { authorHue, blankDoc, docFromJSON, makeTable, newId, schema, type FigImage } from './model/schema';
import { computeNumbering, dangling, refText } from './model/numbering';
import { DEFAULT_LAYOUT, layoutOf, pageText, splitJournal, slim, type Layout } from './model/layout';
import { Sheets, type Spot } from './editor/sheets';
import { firstPage } from './editor/firstpage';
import {
  checkPaper,
  headerName,
  journalLayout,
  journalOf,
  journalPaper,
  JOURNALS,
  type Journal,
} from './model/journals';
import {
  breakMarks,
  decimals,
  find,
  findKey,
  gapText,
  goTo,
  jump,
  numbering,
  numberingKey,
  placeholders,
} from './editor/plugins';
import { nodeViews } from './editor/nodeviews';
import * as C from './editor/commands';
import * as Y from './model/nomen';
import { Engine, texError, texLost, texPages, texTall, texOverfull, type BuildResult } from './pages/engine';
import { PdfView } from './pages/pdfview';
import { Second } from './pages/second';
import { PageEditor, type Made } from './pages/pageedit';
import { toLatex } from './latex/export';
import { katexMacros } from './latex/parse';
import { setMacros } from './model/math';
import {
  clearRescue,
  deletePaper,
  findAsset,
  getSetting,
  heldAssets,
  historyOf,
  listPapers,
  loadPaper,
  openFile,
  picturesOf,
  putRescue,
  refused,
  savePaper,
  setSetting,
  takeRescue,
  toZip,
  type Paper,
  usedAssets,
} from './files/storage';
import { type Group, Ribbon, type Tab } from './ui/ribbon';
import { addRefsBox, authorsBox, bioBox, refBox } from './ui/boxes';
import { boxAt, boxClicks, editAsText, inText, type Spot as BoxSpot } from './editor/boxclick';
import { letters, visible } from './model/fields';
import { textInto } from './model/worddiff';
import { bigNote } from './ui/bignote';
import { h, icon, modal, plain, popup, primary, toast, unfinished } from './ui/dom';
import {
  aboutText,
  agentDialog,
  citeDialog,
  COLORS,
  confirmDialog,
  equationDialog,
  FACES,
  fontDialog,
  infoDialog,
  listDialog,
  loadMathlive,
  logDialog,
  paraDialog,
  symbolDialog,
  textDialog,
  xrefDialog,
} from './ui/dialogs';
import {
  fillCells,
  fillFromHtml,
  gridCells,
  isGrid,
  readHtml,
  reflow,
  rtfPictures,
  splitRefs,
  tableFromGrid,
} from './editor/paste';
import * as T from './model/track';
import { allLines, readBackup, Recorder, thin, type Backup, type Point } from './files/backup';
import { closeMenu, contextMenu, type Entry, type MenuItem } from './ui/menu';
import * as S from './editor/spell';
import * as A from './editor/assist';
import { escapeText } from './latex/chars';
import { rawLog, rawPictures } from './pages/rawpics';
import { parseLatex } from './latex/parse';
import { sampleDoc } from './model/sample';
import { freshen, notesOf, voicePlugin } from './editor/voice';
import { Voice } from './ui/voice';
import {
  arrange,
  arrangedAs,
  figHere,
  joinNext,
  letter,
  movePic,
  picsOf,
  removePic,
  sameHeight,
  splitPic,
  type Layout as Arrangement,
} from './model/figures';
import { dragging, dropHere } from './editor/drag';
import { forOthers, plainText } from './editor/copyout';
import { bringRefs, clipboards, fitPaste, pasteBack, picked, rekeyed } from './editor/clip';
import { blankBook, isBook, sections } from './model/book';
import { chapterKey, chapterView, isWhole, nowAt, setWhole } from './editor/bookview';
import { bookTab, bookCites } from './ui/booktab';
import {
  agreed,
  catchUp,
  desk,
  exportTo,
  isPaperFile,
  newest,
  PAPER,
  reopened,
  startDesk,
  sumOf,
  take,
  type Swapped,
} from './files/desktop';
import { merge, type Merge } from './model/merge';
import { pickMenu, tableGrid, type Kind, type Anchor, type Row } from './ui/pickmenu';
import { renderMath } from './model/math';
import { shortcutsDialog } from './ui/shortcuts';
import { known, makeName, sameTitle, tidyInitials } from './files/academic';
import { isHistory, type Source } from './files/tidy';
import { historyDialog, tidyDialog } from './ui/tidy';
import { Attic, shaOf } from './files/attic';
import { fileScreen, type Format } from './ui/filescreen';

const SAVED = 'Saved in this browser';
const N = schema.nodes,
  M = schema.marks;
const assets = new Assets();
let paperId = '';
let paperName = 'Untitled paper';
let view: EditorView;
let handle: FileSystemFileHandle | null = null;
let build: BuildResult | null = null;
let lines: [number, number][] = [];
const recorder = new Recorder(
  () => T.me(),
  () => {
    const u = heldAssets(view.state.doc);
    return [...assets.map.values()].filter((a) => u.has(a.name));
  },
  () => backupUi(),
);
const num = () => numberingKey.getState(view.state)!.num;
const desktop = 'desktop' in window;
C.auto.on = () => S.opts.auto;
const run = (c: Command) => {
  c(view.state, view.dispatch, view);
  view.focus();
};

// ---------- layout ----------
const nameBox = h('input', {
  class: 'name',
  'aria-label': 'Paper name',
  spellcheck: false,
  onchange: () => {
    paperName = nameBox.value.trim() || 'Untitled paper';
    nameBox.value = paperName;
    recorder.rename(paperName);
    dirty();
  },
});
const saved = h('span', { class: 'saved', role: 'status' });
const words = h('span');
const buildInfo = h('button', { class: 'build', type: 'button', onclick: () => showProblem() });
const trackInfo = h('button', {
  class: 'build',
  type: 'button',
  title: 'Turn Track Changes on or off',
  onclick: () => toggleTracking(),
});
const backInfo = h('button', { class: 'build', type: 'button', onclick: () => void backupClick() });
const checkBtn = h('button', {
  class: 'build',
  type: 'button',
  hidden: true,
  title: 'Compare this paper with the rules of the journal',
  onclick: () => void checkList(),
});
const updInfo = h('button', { class: 'build', type: 'button', hidden: true });
const zoomLab = h('span', { class: 'zl' });
const page = h('div', { class: 'page' });
const canvas = h('main', { class: 'canvas' }, page);
const outline = h('nav', { class: 'outline', 'aria-label': 'Navigation' });
const pdfHost = h('div', { class: 'pdfhost' });
const splitter = h('div', { class: 'splitter', role: 'separator', 'aria-orientation': 'vertical' });
const aloneBtn = h(
  'button',
  {
    type: 'button',
    class: 'sm',
    title: 'Hides the editor and shows only the finished pages, which you can edit directly (Ctrl+Alt+P)',
    onclick: () => setAlone(!alone),
  },
  icon(I.FilePenLine, 15),
  h('span', {}, 'Edit on this page'),
);
const pdfPane = h(
  'aside',
  { class: 'pdfpane' },
  h(
    'div',
    { class: 'ph' },
    h('b', {}, 'LaTeX page'),
    h('span', { class: 'hint' }, 'Click to edit here'),
    h('span', { class: 'grow' }),
    aloneBtn,
    h(
      'button',
      {
        type: 'button',
        class: 'sm second',
        title: 'Shows these pages in a window of their own, for a second screen',
        onclick: () => twoScreens(),
      },
      icon(I.ExternalLink, 15),
      'Second screen',
    ),
  ),
  pdfHost,
);
const findBar = h('div', { class: 'findbar', hidden: true });
const qa = (ic: I.IconNode, t: string, f: () => void) =>
  h(
    'button',
    { type: 'button', title: t, 'aria-label': t, onclick: f, onmousedown: (e: Event) => e.preventDefault() },
    icon(ic, 16),
  );
const newVersion = h(
  'button',
  {
    type: 'button',
    class: 'pill new',
    hidden: true,
    title: 'Saves the paper and reloads the page',
    onclick: () => void reloadApp(),
  },
  icon(I.RefreshCw, 14),
  'New version: reload',
);
const trackPill = h(
  'button',
  {
    type: 'button',
    class: 'pill',
    title: 'Track Changes (Ctrl+Alt+T)',
    onmousedown: (e: Event) => e.preventDefault(),
    onclick: () => toggleTracking(),
  },
  icon(I.FilePenLine, 15),
  h('span'),
);
const voicePill = h(
  'button',
  {
    type: 'button',
    class: 'pill',
    hidden: true,
    title: 'Listen to the spoken comments in this paper',
    onclick: () => voice.open(),
  },
  icon(I.Headphones, 15),
  h('span'),
);
const quick = (t: string, ic: I.IconNode, tip: string, f: () => void) =>
  h(
    'button',
    { type: 'button', class: 'pill quick', title: tip, onmousedown: (e: Event) => e.preventDefault(), onclick: f },
    icon(ic, 15),
    h('span', {}, t),
  );
/** Where the finished pages do not fit beside the text, this turns from one to the other. */
const flip = h(
  'button',
  {
    type: 'button',
    class: 'pill flip',
    title: 'Turns between the text and the finished pages',
    onclick: () => setAlone(!alone),
  },
  icon(I.BookOpenCheck, 15),
  h('span', {}, 'Pages'),
);
const top = h(
  'div',
  { class: 'top' },
  qa(I.Save, 'Save (Ctrl+S)', () => void save()),
  qa(I.Undo2, 'Undo (Ctrl+Z)', () => run(undo)),
  qa(I.Redo2, 'Redo (Ctrl+Y)', () => run(redo)),
  quick('Word', I.FileText, 'Export to Word (.docx)', () => void exportWord()),
  quick('PDF', I.FileDown, 'Export to PDF', () => void exportPdf()),
  h('span', { class: 'grow' }),
  nameBox,
  saved,
  h('span', { class: 'grow' }),
  newVersion,
  voicePill,
  flip,
  trackPill,
);

// ---------- actions ----------
const has = (m: MarkType) => (s: EditorState) => {
  const { from, to, empty, $from } = s.selection;
  return empty ? !!m.isInSet(s.storedMarks ?? $from.marks()) : s.doc.rangeHasMark(from, to, m);
};
const mark = (m: MarkType, ic: I.IconNode, label: string, tip = label) => ({
  label,
  tip,
  icon: ic,
  run: () => run(toggleMark(m)),
  active: has(m),
});

async function equation(display: boolean) {
  const r = await equationDialog({ latex: '', numbered: true, display });
  view.focus();
  if (!r?.latex) return;
  run(
    r.display
      ? C.insertBlock(N.equation.create({ latex: r.latex, numbered: r.numbered, id: newId('eq') }), true)
      : C.insertInline(N.inline_math.create({ latex: r.latex })),
  );
}
async function editMath(pos: number) {
  const n = view.state.doc.nodeAt(pos);
  if (!n) return;
  const block = n.type === N.equation;
  const r = await equationDialog({ latex: n.attrs.latex, numbered: block ? n.attrs.numbered : true, display: block });
  if (!r) return view.focus();
  let tr = view.state.tr;
  if (!r.latex) tr = tr.delete(pos, pos + n.nodeSize);
  else if (r.display === block)
    tr = tr.setNodeMarkup(pos, null, block ? { ...n.attrs, latex: r.latex, numbered: r.numbered } : { latex: r.latex });
  else if (block)
    tr = tr.replaceWith(pos, pos + n.nodeSize, N.paragraph.create(null, N.inline_math.create({ latex: r.latex })));
  else {
    view.dispatch(tr.delete(pos, pos + 1).setSelection(TextSelection.create(tr.doc, pos)));
    return run(C.insertBlock(N.equation.create({ latex: r.latex, numbered: r.numbered, id: newId('eq') }), true));
  }
  // The cursor waits behind what was edited, so that the next letter doesn't replace it.
  const done = tr.doc.nodeAt(pos),
    end = pos + (done?.nodeSize ?? 0),
    after = tr.doc.nodeAt(end);
  if (r.latex && done?.isInline) tr = tr.setSelection(TextSelection.create(tr.doc, end));
  else if (r.latex && after?.isTextblock && after.type !== N.bibitem)
    tr = tr.setSelection(TextSelection.create(tr.doc, end + 1));
  view.dispatch(tr);
  view.focus();
}
/** Equations typed as code become equations, so that they are numbered with the others. Anything else stays code. */
function codeNodes(t: string): PMNode[] {
  if (/^\s*\\(?:\[|begin\{(equation|align|alignat|gather|multline|eqnarray|IEEEeqnarray)\*?\})/.test(t))
    try {
      const d = parseLatex(`\\begin{document}\n\\maketitle\n${t}\n\\end{document}`),
        out: PMNode[] = [];
      d.forEach((n, _o, i) => {
        if (i >= 5 && n.type !== N.bibliography) out.push(n);
      });
      if (out.length && out.every((n) => n.type === N.equation)) return out;
    } catch {
      /* stays code */
    }
  return [N.raw_block.create({ latex: t })];
}
const codeProblem = (v: string) => {
  const m = unclosed(v);
  return m && `${m}. LaTeX could not go on after this block.`;
};
async function editRaw(pos: number) {
  const n = view.state.doc.nodeAt(pos);
  if (!n) return;
  const v = await textDialog('LaTeX code', n.attrs.latex, {
    code: true,
    check: codeProblem,
    hint: 'This code goes into the PDF as is. In Word it becomes a picture of what LaTeX prints.',
  });
  if (v !== null)
    view.dispatch(
      v.trim() ? view.state.tr.setNodeAttribute(pos, 'latex', v) : view.state.tr.delete(pos, pos + n.nodeSize),
    );
  view.focus();
}
async function cite() {
  const sel = view.state.selection;
  const cur = sel instanceof NodeSelection && sel.node.type === N.citation ? sel.node : null;
  const r = await citeDialog(view.state.doc, bookCites(num(), sel.from), cur?.attrs.ids ?? []);
  view.focus();
  if (!r) return;
  // References first, so the citation resolves in the same undo step.
  let tr = view.state.tr;
  const b = C.bibPos(tr.doc);
  const end = b + tr.doc.nodeAt(b)!.nodeSize - 1;
  if (r.add.length) tr = tr.insert(end, r.add);
  if (r.ids.length) {
    if (cur) {
      if (r.ids.join() !== cur.attrs.ids.join()) tr = swapAtom(tr, sel.from, { ids: r.ids });
    } else if (sel.$from.parent.inlineContent) tr = tr.replaceSelectionWith(N.citation.create({ ids: r.ids }));
    else toast('Put the cursor in the text first, then insert the citation.');
  } else if (cur) tr = tr.delete(sel.from, sel.to);
  view.dispatch(tr.scrollIntoView());
}
const refNodes = () => {
  const o: { node: PMNode; pos: number }[] = [];
  view.state.doc.descendants((n, pos) => {
    if (n.type === N.bibitem) o.push({ node: n, pos });
    return !n.isTextblock;
  });
  return o;
};
/** A reference as the boxes show it: its number in this paper, and its words. */
const refNo = (id: string) => (isBook(view.state.doc) ? '' : (num().targets.get(id)?.num ?? '')),
  refOf = (id: string) => refNodes().find((r) => r.node.attrs.id === id);
async function addRefs() {
  await addRefsBox(
    () => refNodes().map((r) => ({ id: r.node.attrs.id, text: letters(visible(r.node)) })),
    (l) => {
      const b = C.bibPos(view.state.doc),
        bib = view.state.doc.nodeAt(b)!,
        blank = bib.childCount === 1 && !bib.firstChild!.content.size;
      view.dispatch(
        closeHistory(
          blank
            ? view.state.tr.replaceWith(b + 1, b + bib.nodeSize - 1, l)
            : view.state.tr.insert(b + bib.nodeSize - 1, l),
        ),
      );
    },
    (id) => {
      const r = refOf(id);
      return r ? { no: refNo(id), content: visible(r.node) } : null;
    },
    async (id) => {
      const r = refOf(id);
      if (r) await openBox({ kind: 'bibitem', pos: r.pos, node: r.node }, true);
    },
  );
  view.focus();
}
/** Another object of the same kind in its place. As a new one, Track Changes records it. */
const swapAtom = (tr: Transaction, pos: number, attrs: object) => {
  const n = tr.doc.nodeAt(pos)!;
  tr.replaceWith(pos, pos + 1, n.type.create({ ...n.attrs, ...attrs }, null, n.marks));
  const at = tr.mapping.map(pos, -1);
  return tr.doc.nodeAt(at)?.type === n.type ? tr.setSelection(NodeSelection.create(tr.doc, at)) : tr;
};
async function xref() {
  const s = view.state.selection,
    cur = s instanceof NodeSelection && s.node.type === N.crossref ? s.node : null,
    r = await xrefDialog(num(), subfigures(), cur?.attrs as never);
  view.focus();
  if (!r) return;
  if (!cur) run(C.insertInline(N.crossref.create(r)));
  else if (r.target !== cur.attrs.target || r.bare !== cur.attrs.bare || r.sub !== cur.attrs.sub)
    view.dispatch(swapAtom(view.state.tr, s.from, r));
}
/** Writes a line that came from a box. Only the words that differ are touched, so Track Changes shows those. */
function putLine(pos: number, f: Fragment) {
  const n = view.state.doc.nodeAt(pos);
  if (!n?.isTextblock) return;
  const tr = closeHistory(view.state.tr);
  textInto(tr, pos, n, n.type.create(n.attrs, f));
  if (tr.docChanged) view.dispatch(tr);
}
/** The box for what is at a place: authors, a reference, a biography, or a mark in the text. `stay`: it was opened from another box. */
async function openBox(b: BoxSpot, stay = false): Promise<void> {
  const { kind, node } = b;
  let { pos } = b;
  if (kind === 'citation') return cite();
  if (kind === 'crossref') return xref();
  if (kind === 'footnote' || kind === 'index_mark') {
    const k = kind === 'footnote' ? 'text' : 'term',
      t = await textDialog(kind === 'footnote' ? 'Footnote' : 'Index entry', node.attrs[k]);
    view.focus();
    if (t === null || t.trim() === node.attrs[k] || !view.state.doc.nodeAt(pos)?.eq(node)) return;
    return view.dispatch(
      t.trim() ? swapAtom(view.state.tr, pos, { [k]: t.trim() }) : view.state.tr.delete(pos, pos + 1),
    );
  }
  if (kind === 'authors') {
    const r = await authorsBox(visible(node), (f) => putLine(pos, f));
    view.focus();
    if (r === 'text') editAsText(view, pos);
    if (r === 'foot') {
      const p = pos + view.state.doc.nodeAt(pos)!.nodeSize;
      view.dispatch(
        view.state.tr
          .setSelection(TextSelection.near(view.state.doc.resolve(p + view.state.doc.nodeAt(p)!.nodeSize - 1), -1))
          .scrollIntoView(),
      );
    }
    return;
  }
  if (kind === 'bibitem') {
    const id = node.attrs.id as string;
    let cited = 0;
    view.state.doc.descendants((n) => {
      if (n.type === N.citation && n.attrs.ids.includes(id)) cited++;
      return !n.isText;
    });
    const r = await refBox(visible(node), refNo(id), cited),
      now = refOf(id);
    if (!stay) view.focus();
    if (!r || !now) return;
    pos = now.pos;
    if (r === 'text') {
      if (stay) for (const d of document.querySelectorAll<HTMLDialogElement>('dialog.modal[open]')) d.close();
      editAsText(view, pos);
    } else if (r === 'delete') {
      view.dispatch(closeHistory(view.state.tr.delete(pos, pos + now.node.nodeSize)));
      if (cited)
        toast(`Deleted. The text still cites it in ${cited} place${cited > 1 ? 's' : ''}, shown as [?].`, 9000, [
          'Undo',
          () => run(undo),
        ]);
    } else if (r === 'more') {
      if (!stay) await addRefs();
    } else putLine(pos, r.content);
    return;
  }
  const [name, text] = [node.child(0), node.child(1)],
    r = await bioBox(
      visible(name),
      visible(text),
      node.attrs.photo,
      (p) => assets.url(p),
      async () => {
        const f = await pick('.png,.jpg,.jpeg');
        return f[0] ? ((await addPictures([f[0]]))[0]?.asset ?? '') : '';
      },
    );
  view.focus();
  const now = view.state.doc.nodeAt(pos);
  if (!r || now?.type !== N.biography) return;
  if (r === 'text') editAsText(view, pos);
  else if (r === 'delete') view.dispatch(view.state.tr.delete(pos, pos + now.nodeSize));
  else {
    putLine(pos + 1 + now.child(0).nodeSize, r.text);
    putLine(pos + 1, r.name);
    if (r.photo !== node.attrs.photo) view.dispatch(view.state.tr.setNodeAttribute(pos, 'photo', r.photo));
  }
}
/** The box for where the cursor is, for the keyboard, the menu and the ribbon. */
const boxHere = () => {
  const s = view.state.selection;
  return boxAt(view.state, s.from, s instanceof NodeSelection);
};
function editHere() {
  const s = view.state.selection,
    n = s instanceof NodeSelection ? s.node : null,
    b = boxHere();
  if (b) void openBox(b);
  else if (n) openOnPage(s.from, n);
  else
    toast(
      'Alt+Enter opens the box for authors, references, citations and equations. Put the cursor in one of them first.',
    );
}
/** A click on the finished page. */
function clickOnPage(pos: number, node: boolean) {
  const b = boxAt(view.state, pos, node);
  if (b && !inText(view.state, b) && !voice.listening) void openBox(b);
}
const goAuthors = () =>
  void openBox({ kind: 'authors', pos: view.state.doc.child(0).nodeSize, node: view.state.doc.child(1) });
const pick = (accept: string, multiple = false) =>
  new Promise<File[]>((ok) => {
    const i = h('input', { type: 'file', accept, multiple });
    i.onchange = () => ok([...(i.files ?? [])]);
    i.oncancel = () => ok([]);
    i.click();
  });
const PICS = '.png,.jpg,.jpeg,.svg,.svgz,.pdf,.emf,.wmf,.emz,.wmz,.tif,.tiff,.gif,.webp,.bmp,.vsdx,.vsd';
/** Places in the paper that something is on its way to. They move along while the author goes on working, and end when another paper is opened. */
interface Place {
  from: number;
  to: number;
  alive: boolean;
}
const places = new Set<Place>();
const keepPlace = (s: { from: number; to: number } = view.state.selection): Place => {
  const p = { from: s.from, to: s.to, alive: true };
  places.add(p);
  return p;
};
const LATE = 'Another paper was opened before the picture was ready, so it was not added.';
/** Does something at a kept place. A cursor that has moved on stays where the author is working. */
function atPlace(p: Place, f: () => void): boolean {
  places.delete(p);
  if (!p.alive) {
    toast(LATE, 8000);
    return false;
  }
  const s = view.state.selection;
  if (s.from === p.from && s.to === p.to) {
    f();
    return true;
  }
  const me = keepPlace(s),
    set = (a: number, b: number) => {
      const d = view.state.doc;
      view.dispatch(
        view.state.tr.setSelection(
          TextSelection.between(d.resolve(Math.min(a, d.content.size)), d.resolve(Math.min(b, d.content.size))),
        ),
      );
    };
  set(p.from, p.to);
  f();
  places.delete(me);
  if (me.alive) {
    set(me.from, me.to);
    view.dispatch(view.state.tr.scrollIntoView());
  }
  return true;
}
async function addPictures(files: File[]): Promise<FigImage[]> {
  // A large file may hold everything up for a while, so the note is on the screen before the work begins.
  const text = files.length > 1 ? `Reading ${files.length} pictures…` : `Reading ${files[0]?.name}…`;
  let note: HTMLElement | null = null;
  const say = () => {
      note = toast(text, 6e5);
      note.setAttribute('aria-busy', 'true');
    },
    soon = setTimeout(say, 300);
  if (files.some((f) => f.size > 4e5)) {
    clearTimeout(soon);
    say();
    await new Promise((k) => setTimeout(k, 60));
  }
  try {
    return await convertAll(files);
  } finally {
    clearTimeout(soon);
    (note as HTMLElement | null)?.remove();
  }
}
async function convertAll(files: File[]): Promise<FigImage[]> {
  const out: FigImage[] = [],
    note = bigNote();
  for (const f of files)
    try {
      let told = false;
      const name = await assets.add(f, f.name, false, (e) => {
          told ||= 'how' in e;
          note.tell(e);
        }),
        a = assets.get(name);
      out.push({ asset: name, width: 1, sub: '' });
      if (!told && a?.mime === 'image/png' && /\.(svgz?|emf|emz|wmf|wmz)$/i.test(f.name))
        setTimeout(() =>
          toast(
            `${f.name} ${a.big ? 'has very many parts, so the paper holds it' : 'would not look the same as a PDF drawing, so the paper holds it'} as a sharp picture, ${a.w} pixels wide.${a.big && !a.orig ? ' The SVG file itself is too large for the paper, so keep it in a safe place.' : ''}`,
            8000,
          ),
        );
    } catch (e) {
      toast((e as Error).message, 12000);
    }
  note.end();
  const w = out.length > 1 ? 0.48 : 1;
  return out.map((i) => ({ ...i, width: w }));
}
async function figure(files?: File[], place = keepPlace()) {
  const got = files ?? (await pick(PICS, true)),
    images = got.length ? await addPictures(got) : [];
  if (!images.length) return void places.delete(place);
  if (!atPlace(place, () => run(C.insertBlock(N.figure.create({ id: newId('fig'), images }, N.caption.create())))))
    return;
  if (images.length > 1)
    toast(
      `One figure with (a) to (${letter(images.length - 1)}). Drag a picture to change the order. Arrange:`,
      12000,
      ...(images.length > 2 ? (['stack', 'two', 'row'] as Arrangement[]) : (['stack', 'row'] as Arrangement[])).map(
        (l): [string, () => void] => [ARRANGE.find((a) => a[0] === l)![1], () => run(arrange(l))],
      ),
    );
}
/** The usual ways to place (a), (b), (c), (d). */
const ARRANGE: [Arrangement, string, I.IconNode][] = [
  ['stack', 'Stacked', I.Rows3],
  ['row', 'One row', I.Columns3],
  ['two', '2 per row', I.Grid2x2],
  ['three', '3 per row', I.Grid3x3],
  ['top', 'First on top', I.LayoutPanelTop],
];
const shapeOf = (n: string) => {
  const a = assets.get(n);
  return a ? a.w / a.h : 1;
};
/** The picture under the last right click. */
let picAtMenu = -1;
const picNow = () => picked(view.state)?.i ?? -1;
function swapPic(d: number) {
  const f = figHere(view.state),
    i = picAtMenu;
  const tr = f && movePic(view.state, f.pos, i, d < 0 ? i - 1 : i + 2);
  if (tr) view.dispatch(tr);
  view.focus();
}
/** The figure or table at the cursor or, as in Word, the one just above or below it. */
function floatHere(): { node: PMNode; pos: number } | null {
  const s = view.state,
    own = C.enclosing(s, N.figure, N.table_block);
  if (own) return own;
  const { $from } = s.selection,
    d = s.doc,
    i = $from.index(0);
  const is = (n: PMNode | null) => n && (n.type === N.figure || n.type === N.table_block);
  for (const k of [i, i - 1, i + 1])
    if (k >= 0 && k < d.childCount && is(d.child(k))) {
      let pos = 0;
      for (let j = 0; j < k; j++) pos += d.child(j).nodeSize;
      return { node: d.child(k), pos };
    }
  return null;
}
/** Puts the cursor into the caption. Without a figure or table nearby it offers to insert one. */
function toCaption() {
  const f = floatHere();
  if (!f) {
    view.focus();
    return toast(
      'Every figure and table has its caption with it, and the number comes by itself. Insert one here:',
      9000,
      ['Figure…', () => void figure()],
      ['Table 3 × 3', () => run(C.insertBlock(makeTable(3, 3)))],
    );
  }
  f.node.forEach((c, o) => {
    if (c.type === N.caption)
      view.dispatch(
        view.state.tr
          .setSelection(TextSelection.create(view.state.doc, f.pos + 1 + o + 1 + c.content.size))
          .scrollIntoView(),
      );
  });
  view.focus();
}
/** "Fig. 2" on the clipboard, as a live reference that can be pasted into any sentence. */
async function copyRef() {
  const f = floatHere(),
    t = f && num().targets.get(f.node.attrs.id);
  if (!f || !t) return void toast('Put the cursor in a figure or table first.');
  const { dom, text } = view.serializeForClipboard(
      new Slice(Fragment.from(N.crossref.create({ target: f.node.attrs.id })), 0, 0),
    ),
    label = refText(t, false) || text;
  try {
    await navigator.clipboard.write([
      new ClipboardItem({
        'text/html': new Blob([dom.innerHTML], { type: 'text/html' }),
        'text/plain': new Blob([label], { type: 'text/plain' }),
      }),
    ]);
    toast(`${label} is copied. Paste it into a sentence; the number stays right when figures move.`, 6000);
  } catch {
    toast('The browser did not allow copying. Use Cross-reference (Ctrl+Shift+R) in the sentence instead.', 6000);
  }
  view.focus();
}
async function morePictures() {
  const e = C.enclosing(view.state, N.figure);
  if (!e) return;
  const place = keepPlace({ from: e.pos, to: e.pos + 1 }),
    got = await pick(PICS, true),
    add = got.length ? await addPictures(got) : [];
  places.delete(place);
  if (!add.length) return;
  if (!place.alive) return void toast(LATE, 8000);
  const now = view.state.doc.nodeAt(place.from);
  if (now?.type !== N.figure) return void figure(got, keepPlace({ from: place.from, to: place.from }));
  const all = [...now.attrs.images, ...add] as FigImage[];
  const w = all.length > 1 ? 0.48 : 1;
  view.dispatch(
    view.state.tr.setNodeAttribute(
      place.from,
      'images',
      all.map((i) => ({ ...i, width: Math.min(i.width, w) })),
    ),
  );
}
async function subcaptions() {
  const e = C.enclosing(view.state, N.figure);
  if (!e) return;
  const im = e.node.attrs.images as FigImage[];
  const v = await textDialog('Subfigure captions', im.map((i) => i.sub).join('\n'), {
    hint: 'One line for each picture: (a), (b), …',
  });
  if (v !== null) {
    const l = v.split('\n');
    view.dispatch(
      view.state.tr.setNodeAttribute(
        e.pos,
        'images',
        im.map((i, k) => ({ ...i, sub: (l[k] ?? '').trim() })),
      ),
    );
  }
}
function tablePicker(a: HTMLElement) {
  const g = tableGrid((r, c) => {
    done();
    run(C.insertBlock(makeTable(r, c)));
  });
  g.dom.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') view.focus();
  });
  const done = popup(a, g.dom);
  g.focus();
}
/** Where the cursor is on screen, on the finished page or in the editor. */
function caretPlace(): Anchor {
  const c = document.querySelector('.pgcaret')?.getBoundingClientRect();
  if (c?.height) return c;
  try {
    return view.coordsAtPos(view.state.selection.head);
  } catch {
    return { left: innerWidth / 3, top: innerHeight / 3, bottom: innerHeight / 3 };
  }
}
/** The menu for referring to something: what kind, then which one. On a citation or cross-reference it opens that one's box. */
function refMenu() {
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
function insertMenu() {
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
      { label: 'Equation…', icon: I.Sigma, hot: 'e', key: 'Ctrl+Shift+E', run: () => void equation(true) },
      { label: 'Math in the sentence…', icon: I.Radical, hot: 'm', key: 'Alt+=', run: () => void equation(false) },
      {
        label: 'Heading',
        icon: I.Heading,
        hot: 'h',
        rows: () => [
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
      {
        label: 'Column break',
        icon: I.Columns2,
        hot: 'b',
        key: 'Ctrl+Shift+Enter',
        run: () => run(C.breakHere('\\newpage')),
      },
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
function footnote() {
  void textDialog('Footnote', '').then((t) => {
    view.focus();
    if (t?.trim()) run(C.insertInline(N.footnote.create({ text: t.trim() })));
  });
}
function latexCode() {
  void textDialog('LaTeX code', '', {
    code: true,
    ok: 'Insert',
    check: codeProblem,
    hint: 'This code goes into the PDF as is. In Word it becomes a picture of what LaTeX prints.',
  }).then((t) => {
    view.focus();
    if (t?.trim()) {
      for (const x of codeNodes(t)) run(C.insertBlock(x));
    }
  });
}
const printable = (c: string) => {
  const bad = new Set<string>();
  escapeText(c, bad);
  return !bad.size;
};
async function symbols() {
  await symbolDialog((c) => view.dispatch(view.state.tr.insertText(c).scrollIntoView()), printable);
  view.focus();
}
async function biography() {
  const f = await pick('.png,.jpg,.jpeg');
  let photo = '';
  const place = keepPlace();
  if (f[0]) photo = (await addPictures([f[0]]))[0]?.asset ?? '';
  places.delete(place);
  if (!place.alive) return void toast(LATE, 8000);
  const end = view.state.doc.content.size;
  const tr = view.state.tr.insert(end, N.biography.create({ photo }, [N.bio_name.create(), N.bio_text.create()]));
  view.dispatch(tr.setSelection(TextSelection.create(tr.doc, end + 2)).scrollIntoView());
  view.focus();
}
// ---------- page setup ----------
const setPage = (l: Partial<Layout>, attrs: Record<string, string> = {}, also?: (tr: Transaction) => void) => {
  let tr = view.state.tr;
  also?.(tr);
  tr = tr.setDocAttribute('layout', slim({ ...layoutOf(view.state.doc), ...l }));
  for (const [k, v] of Object.entries(attrs)) tr = tr.setDocAttribute(k, v);
  view.dispatch(tr.setMeta('untracked', true));
  sheets.update();
};
const sheets = new Sheets(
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
const oddEven = (s: EditorState) => !!s.doc.attrs.running,
  firstOwn = (s: EditorState) => !!layoutOf(s.doc).first;
function toggleOdd() {
  const on = !oddEven(view.state),
    t = pageText(view.state.doc);
  setPage({}, { running: on ? 'AUTHOR et al.: SHORT TITLE' : '' });
  if (on)
    toast(
      `Odd pages have their own header now. Double-click it to edit. Even pages keep “${t.even.slice(0, 60)}”.`,
      7000,
    );
}
function toggleFirst() {
  const on = !firstOwn(view.state);
  setPage({ first: on ? pageText(view.state.doc).first || ' ' : '' });
  if (on) toast('The first page has its own header now. Double-click it to edit.');
}
function useJournal(id: string) {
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
const BOOK_ID = 'book',
  BOOK_NAME = 'Book  Wiley-IEEE Press';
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
    (tr) =>
      d.forEach((n, p) => {
        if (
          n.type.name === 'heading' &&
          n.attrs.level === 1 &&
          n.attrs.style === 'star' &&
          Array.isArray(l.parts) &&
          l.parts.includes(n.attrs.id)
        )
          tr.setNodeAttribute(p, 'style', 'part');
      }),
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
async function checkList() {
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
async function paragraph() {
  const p = C.paraOf(view.state);
  if (!p) return void toast('Put the cursor in a body paragraph first.');
  const r = await paraDialog(p);
  view.focus();
  if (r) run(C.setPara(r));
}
function subfigures() {
  const m = new Map<string, string[]>();
  view.state.doc.descendants((n) => {
    if (n.type === N.figure && n.attrs.images.length > 1)
      m.set(
        n.attrs.id,
        n.attrs.images.map((i: FigImage) => i.sub),
      );
    return !n.isTextblock;
  });
  return m;
}
async function info() {
  const a = view.state.doc.attrs;
  const r = await infoDialog(a as Record<string, string>);
  if (r) {
    let tr = view.state.tr;
    for (const [k, v] of Object.entries(r)) if (v !== a[k]) tr = tr.setDocAttribute(k, v);
    if (tr.docChanged) view.dispatch(tr);
  }
  view.focus();
}

function download(b: Blob, name: string) {
  if (desk) return void exportTo(b, name);
  const a = h('a', { href: URL.createObjectURL(b), download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
const fileName = (ext: string, name = paperName) => `${name.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'paper'}.${ext}`;
/** In the installed app: straight back into the file the paper came from. */
function saveDesk(as: boolean | 'beside', name?: string): Promise<boolean> {
  const r = saves.then(() => writeDesk(as, false, name));
  saves = r.catch(() => {});
  return r;
}
/** One save after the other: a save during "Save as" belongs in the new file. */
let saves: Promise<unknown> = Promise.resolve();
async function writeDesk(as: boolean | 'beside', joined = false, name?: string): Promise<boolean> {
  await voice.finish();
  // What an agent has just written comes in first, so that saving does not have to choose.
  if (!as) joined = (await catchUp()) || joined;
  const id = paperId,
    blob = await zipped();
  try {
    const f = await desk!.save(
      id,
      new Uint8Array(await blob.arrayBuffer()),
      await sumOf(blob),
      fileName(PAPER, name),
      as,
    );
    if (!f) return false;
    if (f.changed) return writeDesk(as, joined, name);
    if (!f.error) {
      agreed(id, blob);
      fileInfo(0);
    }
    if (f.error) {
      toast(f.error, 60000, ['Save as…', () => void saveDesk(true)]);
      return false;
    }
    const n = f.name.replace(/\.\w+$/, '');
    if (id === paperId) {
      if (f.fresh) {
        fileOf = null;
        rename(n);
      }
      void recorder.settle();
    }
    toast(
      `Saved to ${f.name}${f.again ? '. The file was gone from its folder, so it is written again' : ''}${joined ? ', together with the changes of another program' : ''}`,
    );
    return true;
  } catch (e) {
    toast(`Not saved: ${(e as Error).message}`, 9000);
    return false;
  }
}
/** The paper is called like its file. */
const rename = (n: string) => {
  if (n !== paperName) {
    paperName = n;
    nameBox.value = n;
    recorder.rename(n);
    dirty();
  }
};
/** True when the paper was handed over to a file. */
async function save(as = false, name?: string): Promise<boolean> {
  if (desk) return saveDesk(as, name);
  await voice.finish();
  const blob = await zipped();
  type SFP = (o: object) => Promise<FileSystemFileHandle>;
  const picker = (window as unknown as { showSaveFilePicker?: SFP }).showSaveFilePicker;
  const copy = () => {
    const n = fileName(PAPER, name);
    download(blob, n);
    handed(blob, n, 'Paper');
  };
  if (!picker) {
    copy();
    return true;
  }
  let to = as ? null : handle;
  if (!to)
    try {
      to = await picker({
        suggestedName: fileName(PAPER, name),
        ...(handle ? { startIn: handle } : {}),
        types: [{ description: 'Paper', accept: { 'application/zip': [`.${PAPER}`] } }],
      });
    } catch (e) {
      if ((e as Error).name === 'AbortError') return false;
      copy();
      return true;
    }
  // The file stays the paper's file when it cannot be written just now: the next save tries it again.
  const id = paperId,
    write = async (to: FileSystemFileHandle): Promise<boolean> => {
      if (id !== paperId) return false;
      const blob = await zipped();
      try {
        const w = await to.createWritable();
        await w.write(blob);
        await w.close();
        handle = to;
        toast(`Saved to ${to.name}`);
        return true;
      } catch (e) {
        const n = (e as Error).name,
          why =
            n === 'NoModificationAllowedError' || n === 'InvalidStateError'
              ? 'Another program is using it'
              : n === 'NotAllowedError'
                ? 'The browser was not allowed to write to it'
                : n === 'NotFoundError'
                  ? 'It is no longer in its folder'
                  : n === 'QuotaExceededError'
                    ? 'The disk is full'
                    : 'It could not be written';
        toast(
          `Not saved: ${to.name} still holds the older version. ${why}.`,
          60000,
          ['Try again', () => void write(to)],
          ['Save as…', () => void save(true)],
          ['Download a copy', copy],
        );
        return false;
      }
    };
  return write(to);
}
const INITIALS = 'initials';
/** A new file under the next name of the group's pattern. The version goes into the file, and back again when nothing was written. */
async function academicSave(title: string, v: number, who: string, elsewhere: boolean): Promise<void> {
  const id = paperId,
    was = layoutOf(view.state.doc).named,
    now = makeName(new Date(), title, v),
    name = makeName(new Date(), title, v, who),
    put = (named: string) => view.dispatch(T.setLayout(view.state, { named }));
  await setSetting(INITIALS, who).catch(() => {});
  const job = saves.then(async () => {
    if (id !== paperId) return;
    put(now);
    let ok = false;
    try {
      ok = desk ? await writeDesk(elsewhere || 'beside', false, name) : await save(true, name);
    } finally {
      if (id === paperId) {
        if (!ok && layoutOf(view.state.doc).named === now) put(was);
        else if (ok && !desk) rename(name);
      }
    }
  });
  saves = job.catch(() => {});
  await job;
  view.focus();
}
type Saver = (o: object) => Promise<FileSystemFileHandle>;
/** Says where a file went, and offers another place for it. */
function handed(b: Blob, name: string, what: string, note = '') {
  if (desk) return; // It asks where to save, and reports by itself.
  const pickFile = (window as unknown as { showSaveFilePicker?: Saver }).showSaveFilePicker,
    ext = name.slice(name.lastIndexOf('.'));
  const as = async () => {
    try {
      const f = await pickFile!({ suggestedName: name, types: [{ description: what, accept: { [b.type]: [ext] } }] });
      const w = await f.createWritable();
      await w.write(b);
      await w.close();
      toast(`Saved to ${f.name}`);
    } catch (e) {
      const n = (e as Error).name;
      if (n !== 'AbortError')
        toast(
          n === 'NoModificationAllowedError' || n === 'InvalidStateError'
            ? 'That file is open in another program. Close it there, or choose another name.'
            : `Could not write the file: ${(e as Error).message}`,
          9000,
          ['Save as…', () => void as()],
        );
    }
  };
  toast(
    `${what} saved: “${name}” is in your downloads folder. If one was there already, the new one has a number after its name.${note}`,
    12000,
    ['Save again', () => download(b, name)],
    ...(pickFile ? [['Save as…', () => void as()] as [string, () => void]] : []),
  );
}
let stale = false,
  exporting = false;
addEventListener('vite:preloadError', () => {
  stale = true;
});
/** A part of the program could not be loaded: the site was updated, or there is no connection. */
const missingPart = (e: unknown) =>
  stale ||
  /dynamically imported module|importing a module script|error loading|Failed to fetch|fake worker/i.test(
    String((e as Error)?.message ?? e),
  );
async function reloadApp() {
  rescue();
  await flush();
  location.reload();
}
async function failed(what: string, e: unknown) {
  console.error(e);
  const why = String((e as Error)?.message ?? e).slice(0, 160);
  if (!missingPart(e)) return void toast(`${what} did not work: ${why}`, 12000);
  if (
    await confirmDialog(
      navigator.onLine ? 'TexPaper was updated' : 'No connection',
      navigator.onLine
        ? 'A newer version came online while this window was open, so a part of the old one is missing. Reload to go on. Your paper is saved and opens again as it is.'
        : `${what} needs a part of the program that was not loaded yet. Connect to the internet, then reload. Your paper is saved in this browser.`,
      'Reload',
    )
  )
    await reloadApp();
}
async function exportWord(as?: string) {
  if (exporting) return;
  exporting = true;
  toast('Making the Word file…', 120000);
  try {
    const { toDocx } = await import('./docx/export');
    const raws = await rawPictures(view.state.doc, toLatex(view.state.doc).tex, (engine ??= new Engine()), assets);
    const r = await toDocx(view.state.doc, (n) => assets.get(n), raws);
    const b = new Blob([r.blob as BlobPart], {
        type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      }),
      name = fileName('docx', as);
    download(b, name);
    handed(
      b,
      name,
      'Word file',
      isBook(view.state.doc)
        ? ' In Word, press Ctrl+A and then F9 once to fill in the page numbers of the contents and the index.'
        : '',
    );
    if (r.warnings.length)
      await listDialog(
        'Word file saved, with notes',
        'These parts could not be turned into Word objects. Check them in Word:',
        r.warnings,
      );
  } catch (e) {
    document.querySelector('.toast')?.remove();
    void desk?.tell('exportFailed', String((e as Error)?.message ?? e));
    await failed('The Word export', e);
  } finally {
    exporting = false;
  }
}
async function exportPdf(as?: string) {
  toast('Making the PDF…', 120000);
  clearTimeout(buildT);
  await compile(true);
  if (build?.pdf && !texError(build.log)) {
    const boxes = [...skipped].map(([n, m]) => `${n.textContent.slice(0, 70) || n.type.name.replace('_', ' ')}: ${m}`);
    const b = new Blob([build.pdf as BlobPart], { type: 'application/pdf' }),
      name = fileName('pdf', as);
    download(b, name);
    handed(b, name, 'PDF');
    if (boxes.length)
      await listDialog(
        'PDF saved, with parts left out',
        'LaTeX could not set these parts. The PDF shows a box in their place:',
        boxes,
      );
  } else {
    void desk?.tell('exportFailed', 'The PDF could not be built. TexPaper shows the LaTeX problem.');
    toast('The PDF could not be built. See the LaTeX problem at the bottom.', 9000);
  }
}

async function setPaper(doc: PMNode, id: string, name: string, stored = '') {
  if (paperId !== id) voice.stop();
  if (paperId !== id) bookPages = [];
  if (paperId && paperId !== id) await recorder.settle();
  paperId = id;
  pages?.reset();
  made = null;
  rev = stored;
  skipped.clear();
  paperName = name;
  nameBox.value = name;
  handle = null;
  setMacros(katexMacros(doc.attrs.preamble));
  view.updateState(newState(doc));
  recorder.open(id, name, view.state.doc);
  canvas.scrollTop = 0;
  afterDoc();
  openNow(id);
  void reopened(id);
  dirty();
  if (stored) {
    savedAt = edits;
    clearTimeout(saveT);
    keptInfo();
  }
  void voice.recover();
}
/** The paper as it goes into its file. */
const zipped = () => toZip(freshen(view.state), assets);
/** Before another paper takes the place of this one. */
const leave = async (): Promise<boolean> => {
  await voice.finish();
  await flush();
  // The store is full or broken: the words are only in this window, and another paper would take their place.
  if (!desk && edits !== savedAt) {
    let act: 'save' | 'go' | '' = '';
    await modal('This paper is not stored', (close) => ({
      body: [
        h(
          'p',
          {},
          `The browser could not keep the newest changes to “${paperName}”. The disk may be full. If you go on, they are lost. Save the paper to a file first.`,
        ),
      ],
      actions: [
        plain('Cancel', close),
        plain('Go on without them', () => {
          act = 'go';
          close();
        }),
        primary('Save as…', () => {
          act = 'save';
          close();
        }),
      ],
    }));
    const a = act as string;
    if (a === 'go') return true;
    if (a !== 'save') return false;
    await save(true);
    return false;
  }
  return !desk || desk.leave();
};
/** For the paper `id`: the same one again needs no question. */
const makeRoom = async (id: string) => {
  if (id !== paperId) return leave();
  await voice.finish();
  await flush();
  return edits === savedAt || leave();
};
/** Another paper comes in: a build that is still running belongs to the old one, whose pictures are gone. */
const openNow = (id: string) => {
  localStorage.setItem('paper', id);
  localStorage.setItem('paperAt', String(Date.now()));
};
let paperNo = 0;
function wipe() {
  assets.clear();
  paperNo++;
  clearTimeout(buildT);
}
async function openPaper(file?: File, asked = false): Promise<void> {
  if (desk && !file) {
    const g = await desk.open();
    if (g && !g.error && !(await makeRoom(g.id))) return;
    await take(g);
    return;
  }
  const f = file ?? (await pick(`.${PAPER},.zip,.tex,.paperbackup,.texhistory`))[0];
  if (!f) return;
  if (isHistory(f.name)) {
    await voice.finish();
    await flush();
    await oldVersions(f);
    return;
  }
  if (/\.paperbackup$/i.test(f.name)) {
    await voice.finish();
    await flush();
    await versions(f);
    return;
  }
  if (!asked && !(await leave())) return;
  const tmp = new Assets();
  try {
    const r = await openFile(f, tmp);
    wipe();
    for (const a of tmp.map.values()) assets.put(a);
    await setPaper(r.doc, crypto.randomUUID(), f.name.replace(/\.(texpaper|zip|tex)$/i, ''));
    if (isBook(r.doc) && !view$.nav) {
      view$.nav = true;
      applyView();
    }
    if (notesOf(r.doc).length) voice.open();
    if (r.missing.length)
      await listDialog(
        'Opened, with missing pictures',
        'These files were not found next to the LaTeX source. Open the .zip of the whole project, or add them again:',
        r.missing,
      );
  } catch (e) {
    toast(`Could not open ${f.name}: ${(e as Error).message}`, 9000);
  }
}
/** The file of the open paper was written by an AI agent or somebody else: its text comes in as one step, which Undo takes back. */
let composed = 0;
document.addEventListener(
  'compositionend',
  () => {
    composed = Date.now();
  },
  true,
); // The editor reads the composed letters from the page a moment later.
async function swap(f: File, still: () => boolean, base?: File): Promise<Swapped> {
  const tmp = new Assets(),
    before = view.state.doc;
  let r, old;
  try {
    r = await openFile(f, tmp);
    old = base && (await openFile(base, new Assets()));
  } catch {
    return 'bad';
  }
  if (!still() || view.state.doc !== before || view.composing || Date.now() - composed < 300) return 'busy';
  const m: Merge | null = merge(old?.doc ?? before, before, r.doc);
  if (!m) return 'both';
  for (const a of tmp.map.values())
    if (!assets.get(a.name) || assets.get(a.name)!.data.length !== a.data.length) assets.put(a);
  const top = canvas.scrollTop,
    had = T.changes(before).length;
  // Only the blocks that differ are touched, so the cursor and the rest of the page stay.
  const at = (d: PMNode, i: number) => {
    let p = 0;
    for (let k = 0; k < i; k++) p += d.child(k).nodeSize;
    return p;
  };
  let tr = view.state.tr;
  for (const h of m.put.reverse())
    tr = tr.replaceWith(at(before, h.from), at(before, h.to), m.file.slice(at(m.file, h.c), at(m.file, h.d)).content);
  for (const [k, v] of Object.entries(m.attrs)) tr = tr.setDocAttribute(k, v);
  if (tr.docChanged) {
    view.dispatch(closeHistory(tr.setMeta('untracked', true)));
    view.setProps({
      nodeViews: nodeViews(
        assets,
        (p) => void editMath(p),
        (p) => void editRaw(p),
      ),
    });
    canvas.scrollTop = top;
    const n = T.changes(view.state.doc).length - had;
    toast(
      `${f.name} was changed by another program. You see the new version${n > 0 ? `, with ${n} new tracked change${n > 1 ? 's' : ''}` : ''}${m.kept ? '. Your own unsaved changes are still here' : ''}.`,
      9000,
      ['Undo', () => run(undo)],
    );
  }
  return m.kept ? 'kept' : 'done';
}
async function newPaper(j?: Journal) {
  if (!(await leave())) return;
  wipe();
  await setPaper(j ? journalPaper(j) : blankDoc(), crypto.randomUUID(), j ? `${j.short} paper` : 'Untitled paper');
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 1)));
  view.focus();
}
async function newBook() {
  if (!(await leave())) return;
  wipe();
  await setPaper(blankBook(), crypto.randomUUID(), 'Untitled book');
  if (!view$.nav) {
    view$.nav = true;
    applyView();
  }
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 1)));
  view.focus();
}
/** The hash of a paper in the store, as its file would have it. */
async function storedSum(id: string): Promise<string> {
  const p = await loadPaper(id);
  if (!p) return '';
  const a = new Assets();
  for (const x of p.assets) a.put(x);
  return sumOf(await toZip(docFromJSON(p.doc), a));
}
/** Papers without a name of their own are told apart by their title. */
function called(p: Paper): string {
  const all = (n: { text?: string; content?: unknown[] }): string =>
      n.text ?? (n.content ?? []).map((x) => all(x as typeof n)).join(''),
    t = /^Untitled /.test(p.name) ? all((p.doc as { content?: object[] }).content?.[0] ?? {}).trim() : '';
  return t ? `${p.name}: ${t.length > 60 ? `${t.slice(0, 57)}…` : t}` : p.name;
}
/** What the File screen can do. */
function fileMenu() {
  const each = (k: string) => {
      let n = 0;
      view.state.doc.descendants((x) => {
        if (x.type.name === k) n++;
        return x.isBlock;
      });
      return n;
    },
    one = (n: number, a: string, b = `${a}s`): [string, string] => [n === 1 ? a : b, String(n)],
    d = view.state.doc,
    j = journalOf(d);
  fileScreen(
    {
      desk: !!desk,
      name: () => paperName,
      where: () => saved.textContent ?? '',
      journals: JOURNALS,
      called,
      facts: () => [
        ...(j ? [['Journal', j.short] as [string, string]] : isBook(d) ? [['Kind', 'Book'] as [string, string]] : []),
        ...(pageCount && !isBook(d) ? [one(pageCount, 'Page')] : []),
        ['Words', words.textContent!.replace(/ words$/, '')],
        one(each('figure'), 'Figure'),
        one(each('table_block'), 'Table'),
        one(each('equation'), 'Equation'),
        one(each('bibitem'), 'Reference'),
      ],
      papers: async () => (await listPapers()).filter((p) => p.id !== paperId),
      note: async (p, quick) => {
        const f = await desk?.filed(p.id);
        return !desk
          ? ''
          : !f
            ? 'in no file'
            : !quick && f.sum !== (await storedSum(p.id))
              ? `not all in ${f.name}`
              : f.name;
      },
      blank: (x) => void newPaper(x),
      book: () => void newBook(),
      browse: () => void openPaper(),
      open: (p) => void leave().then((y) => y && restore(p.id)),
      sample: () =>
        void (async () => {
          if (!(await leave())) return;
          wipe();
          await setPaper(await sampleDoc(assets), crypto.randomUUID(), 'Sample paper');
        })(),
      remove: async (p) => {
        const f = (await desk?.filed(p.id)) ?? null;
        if (
          !(await confirmDialog(
            'Delete paper',
            `Delete “${called(p)}” from this ${desk ? 'app' : 'browser'}? ${!desk ? 'Files you saved elsewhere stay.' : f ? `The file ${f.name} stays. Changes that are not in it are gone.` : 'It is in no file that the app knows, so it is gone for good.'}`,
            'Delete',
          ))
        )
          return false;
        await deletePaper(p.id);
        return true;
      },
      save: () => void save(),
      academic: async () => ({
        last: known(paperName, layoutOf(view.state.doc).named),
        initials: tidyInitials((await getSetting<string>(INITIALS).catch(() => '')) ?? ''),
        folder:
          (await desk?.current(paperId).then(
            (f) => f?.folder ?? '',
            () => '',
          )) ?? '',
      }),
      tidy: () => void tidyOld(),
      academicSave: (t, v, who, elsewhere) => void academicSave(t, v, who, elsewhere),
      saveAs: (f, name) => void saveAs(f, name),
      details: () => void info(),
      versions: () => void versions(),
      backup: () => void backupDialog(),
      check: j && !isBook(d) ? () => void checkList() : null,
      agent: desk ? () => void desk!.agent().then(agentDialog) : null,
      about: () => h('div', {}, ...aboutText(__BUILD__, !desktop, desk?.version)),
    },
    document.getElementById('app')!,
    () => view.focus(),
  );
}
/** Another place, name or type for the open paper. */
async function saveAs(f: Format, name: string): Promise<void> {
  if (f === 'texpaper') return void (await save(true, name));
  if (f === 'docx') return exportWord(name);
  if (f === 'pdf') return exportPdf(name);
  const n = fileName(f, name),
    b =
      f === 'zip'
        ? await toZip(view.state.doc, assets, false)
        : new Blob([toLatex(view.state.doc).tex], { type: 'text/x-tex' });
  download(b, n);
  handed(b, n, f === 'zip' ? 'LaTeX project' : 'LaTeX text');
}
async function restore(id: string): Promise<boolean> {
  const last = takeRescue(id),
    /* A paper that could never be stored has only this. */ p =
      (await loadPaper(id)) ??
      (last && { id, name: last.name ?? 'Untitled paper', time: 0, rev: last.rev, doc: last.doc, assets: [] });
  if (!p) return false;
  const newer = last && last.rev === (p.rev ?? '');
  const doc = docFromJSON(newer ? last.doc : p.doc);
  const top = id === paperId ? canvas.scrollTop : 0;
  wipe();
  for (const a of p.assets) assets.put(a);
  await setPaper(doc, id, p.name, p.rev ?? '-');
  canvas.scrollTop = top;
  if (newer) dirty();
  return true;
}

// ---------- backup and versions ----------
const clock = (t: number) =>
  new Date(t).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
let toldAway = '';
function backupUi() {
  if (desk) {
    const e = recorder.disk === 'error',
      no = recorder.disk === 'none' && fileOf?.id === paperId && !fileOf.name;
    backInfo.textContent = recorder.isOff
      ? 'Backup is off'
      : no
        ? 'Backup after the first save'
        : e
          ? 'Backup could not be written'
          : recorder.away
            ? 'Backup: in the app’s folder'
            : 'Backup: on';
    backInfo.classList.toggle('bad', e || (recorder.away && !recorder.isOff));
    backInfo.title = e
      ? recorder.error
      : recorder.isOff
        ? 'Edits are recorded inside the app only'
        : recorder.disk === 'on'
          ? `Every edit goes into ${recorder.fileName} in ${recorder.folder}`
          : 'Every edit goes into a backup file beside the file of the paper';
    if (recorder.away && !recorder.isOff && toldAway !== recorder.folder) {
      toldAway = recorder.folder;
      toast(`The folder of this paper takes no other files, so its backup is in ${recorder.folder}`, 12000);
    }
    if (!recorder.away) toldAway = '';
    if (recorder.earlier) {
      const f = recorder.earlier;
      recorder.earlier = '';
      toast(`Backup files now lie beside each paper by themselves. The earlier ones stay in the folder ${f}.`, 15000);
    }
    return;
  }
  const d = recorder.disk;
  backInfo.textContent =
    d === 'on'
      ? 'Backup file: on'
      : d === 'ask'
        ? 'Backup file paused. Click to go on'
        : d === 'error'
          ? 'Backup file could not be written'
          : 'No backup file';
  backInfo.classList.toggle('bad', d === 'ask' || d === 'error');
  backInfo.title =
    d === 'on'
      ? `Every edit goes into ${recorder.fileName || 'a file'} in the folder ${recorder.folder}`
      : d === 'error'
        ? recorder.error
        : 'Keep a second copy of every edit in a file on this computer';
}
const backupClick = async () => {
  if (recorder.disk === 'ask') {
    if (await recorder.resume()) toast('Backup file is on again.');
    view.focus();
  } else await backupDialog();
};
async function saveBackup() {
  download(new Blob([await recorder.text()], { type: 'text/plain' }), fileName('paperbackup'));
  if (!desk) toast('Backup file saved. File → Open reads it back.');
}
/** In the installed app there is no folder to choose. */
async function backupDesk() {
  const off = recorder.isOff,
    on = recorder.disk === 'on';
  await modal('Backup file', (close) => ({
    body: [
      h(
        'p',
        {},
        'TexPaper records every edit in a backup file beside the file of the paper, a few seconds after you make it. If the paper is ever damaged, open the backup file to go back to any earlier state.',
      ),
      h(
        'p',
        {},
        off
          ? 'Off. Edits are recorded inside the app only.'
          : recorder.disk === 'error'
            ? `The last write failed: ${recorder.error}`
            : on
              ? `Folder: ${recorder.folder}. File: ${recorder.fileName}. Last written ${clock(recorder.lastDisk)}.${recorder.away ? ' This is a folder of the app, because the one of the paper takes no other files.' : ''}`
              : 'It is written after your next edit. A paper that is not in a file yet gets its backup file with the first save.',
      ),
      h(
        'p',
        { class: 'hint' },
        'It holds every small version, so it is for you. When you share the folder with others, they can read it there. Send only the paper file.',
      ),
    ],
    actions: [
      plain(off ? 'Turn on' : 'Turn off', () => {
        close();
        void recorder.turn(off);
      }),
      plain('Save a copy now', () => {
        close();
        void saveBackup();
      }),
      primary('Close', close),
    ],
  }));
  view.focus();
}
/** Papers in the app whose record can hold small versions of the paper `title`. */
async function sourcesOf(title: string): Promise<Source[]> {
  await flush();
  const out: Source[] = [];
  for (const p of await listPapers()) {
    const named = (p.doc as { attrs?: { layout?: { named?: string } } }).attrs?.layout?.named ?? '',
      k = known(p.name, named);
    if (!k || !sameTitle(k.title, title)) continue;
    const log = p.id === paperId ? await recorder.log() : (await historyOf(p.id)).map(([, l]) => l).join('');
    if (log) out.push({ log, pictures: () => picturesOf(p.id) });
  }
  return out;
}
async function tidyOld() {
  const last = known(paperName, layoutOf(view.state.doc).named);
  await voice.finish();
  await flush();
  await tidyDialog({
    id: paperId,
    last,
    sources: sourcesOf,
    pick: () => pick('.texpaper,.texhistory', true),
    download,
  });
  view.focus();
}
/** Looks into a file of old versions. */
async function oldVersions(f: File) {
  let pv: EditorView | null = null;
  const r = await historyDialog(f, (at, doc, box) => {
    pv?.destroy();
    pv = null;
    at.textContent = '';
    if (doc)
      pv = new EditorView(at, {
        state: EditorState.create({ doc, plugins: [numbering, T.trackView] }),
        editable: () => false,
        nodeViews: nodeViews(
          box,
          () => {},
          () => {},
        ),
        attributes: { class: 'doc' },
      });
  });
  (pv as EditorView | null)?.destroy();
  if (r?.save) download(new Blob([r.save as BlobPart]), `${r.name}.${PAPER}`);
  else if (r?.file) await openPaper(new File([r.file as BlobPart], `${r.name}.${PAPER}`));
  else if (r?.doc && (await leave())) {
    const used = heldAssets(r.doc),
      keep = r.assets.filter((a) => used.has(a.name));
    wipe();
    for (const a of keep) assets.put(a);
    await setPaper(r.doc, crypto.randomUUID(), `${r.name} (${clock(r.time).replace(/[/:]/g, '.')})`);
    const gone = [...used].filter((n) => !assets.get(n));
    if (gone.length)
      await listDialog('Opened, with missing pictures', 'The history file does not hold these pictures:', gone);
  }
  view.focus();
}
async function backupDialog() {
  if (desk) return backupDesk();
  const d = recorder.disk,
    can = d !== 'unsupported';
  await modal('Backup file', (close) => ({
    body: [
      h(
        'p',
        {},
        can
          ? 'The editor can keep a file on this computer that records every edit, a few seconds after you make it. If this browser or the paper is ever damaged, open that file to go back to any earlier state.'
          : 'This browser cannot write to a folder by itself. Edits are recorded inside the browser, and you can save that record as a file at any time. Chrome and Edge can keep the file up to date for you.',
      ),
      h(
        'p',
        {},
        d === 'on'
          ? `On. Folder: ${recorder.folder}. File: ${recorder.fileName || 'written after the next edit'}.${recorder.lastDisk ? ` Last written ${clock(recorder.lastDisk)}.` : ''}`
          : d === 'ask'
            ? `Paused. The browser asks again before it writes to ${recorder.folder}.`
            : d === 'error'
              ? `The last write failed: ${recorder.error}`
              : can
                ? 'Off. Choose a folder, for example one that is also copied to OneDrive or a USB drive.'
                : '',
      ),
      h(
        'p',
        { class: 'hint' },
        'It does not replace Save. The file holds the whole paper with its history, so treat it as you would the paper.',
      ),
    ],
    actions: [
      d === 'on' &&
        plain('Turn off', () => {
          recorder.stop();
          close();
        }),
      plain('Save a copy now', () => {
        close();
        void saveBackup();
      }),
      plain('Close', close),
      can &&
        primary(d === 'ask' ? 'Go on' : recorder.folder ? 'Change folder…' : 'Choose folder…', () => {
          close();
          void (d === 'ask' ? recorder.resume() : recorder.choose()).then(
            (ok) => {
              if (ok) toast(`Every edit is now also kept in ${recorder.fileName}`, 7000);
            },
            (e: Error) => toast(`That folder cannot be used: ${e.message}`, 8000),
          );
        }),
    ].filter((x) => !!x) as HTMLElement[],
  }));
  view.focus();
}
/** Goes through earlier states of this paper, or of a backup file, with a preview. */
async function versions(file?: File) {
  let b: Backup;
  try {
    b = readBackup(file ? await allLines(file) : await recorder.log());
  } catch (e) {
    return toast(`This backup could not be read: ${(e as Error).message}`, 9000);
  }
  const list = thin(b.points).reverse();
  if (!list.length)
    return void toast(file ? `${file.name} holds no version that can be rebuilt.` : 'No earlier versions yet.', 8000);
  const box = new Assets();
  for (const a of [...(file ? [] : assets.map.values()), ...b.assets]) box.put(a);
  let doc: PMNode | null = null,
    chosen: Point | null = null,
    act: 'here' | 'copy' | '' = '';
  await modal(
    file ? `Versions in ${file.name}` : 'Version history',
    (close, dlg) => {
      const names = h('div', { class: 'vlist', role: 'listbox', 'aria-label': 'Versions' }),
        show = h('div', { class: 'page web vpage' }),
        note = h('div', { class: 'hint' });
      let pv: EditorView | null = null;
      const go = async (p: Point, btn: HTMLElement) => {
        names.querySelector('.on')?.classList.remove('on');
        btn.classList.add('on');
        chosen = p;
        note.textContent = 'Building this version…';
        try {
          const d = await p.doc();
          if (chosen !== p) return;
          doc = d;
          for (const n of heldAssets(d))
            if (!box.get(n)) {
              const a = await findAsset(n).catch(() => undefined);
              if (a) box.put(a);
            }
          pv?.destroy();
          show.textContent = '';
          pv = new EditorView(show, {
            state: EditorState.create({ doc: d, plugins: [numbering, T.trackView] }),
            editable: () => false,
            nodeViews: nodeViews(
              box,
              () => {},
              () => {},
            ),
            attributes: { class: 'doc' },
          });
          note.textContent = `${clock(p.t)}${p.who ? ` · ${p.who}` : ''}`;
        } catch (e) {
          doc = null;
          note.textContent = `This version is damaged: ${(e as Error).message}`;
        }
      };
      let day = '';
      const rows = list.map((p, i) => {
        const d = new Date(p.t).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
        if (d !== day) {
          day = d;
          names.append(h('h3', {}, d));
        }
        const a = p.added.trim();
        const r = h(
          'button',
          { type: 'button', class: 'pick v', onclick: () => void go(p, r) },
          h('b', {}, new Date(p.t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })),
          h(
            'span',
            {},
            i === 0 && !file ? 'Latest. ' : '',
            a
              ? `“${a.length > 60 ? a.slice(0, 60) + '…' : a}”`
              : p.removed
                ? `${p.removed} characters removed`
                : 'Opened',
          ),
        );
        names.append(r);
        return r;
      });
      dlg.addEventListener('close', () => pv?.destroy());
      const use = (w: 'here' | 'copy') => () => {
        if (!doc) return;
        act = w;
        close();
      };
      return {
        body: [
          h(
            'div',
            { class: 'vwrap' },
            h(
              'div',
              { class: 'vleft' },
              b.broken
                ? h(
                    'p',
                    { class: 'err' },
                    `${b.broken} damaged record${b.broken > 1 ? 's' : ''} skipped. Everything below can still be used.`,
                  )
                : null,
              names,
            ),
            h('div', { class: 'vright' }, note, show),
          ),
        ],
        actions: [
          file
            ? null
            : plain('Open a backup file…', () => {
                close();
                void pick('.paperbackup').then((f) => {
                  if (f[0]) void versions(f[0]);
                });
              }),
          plain('Cancel', close),
          file ? null : plain('Open as a copy', use('copy')),
          file ? primary('Open this version', use('copy')) : primary('Restore this version', use('here')),
        ].filter((x) => !!x) as HTMLElement[],
        onOpen: () => rows[0].click(),
      };
    },
    'vdlg',
  );
  const d = doc as PMNode | null,
    v = chosen as Point | null;
  if (!act || !d || !v) return view.focus();
  if (act === 'here') {
    for (const n of usedAssets(d)) {
      const a = box.get(n);
      if (a && !assets.get(n)) assets.put(a);
    }
    let tr = view.state.tr.replaceWith(0, view.state.doc.content.size, d.content);
    for (const [k, x] of Object.entries(d.attrs)) if (k !== 'voice') tr = tr.setDocAttribute(k, x);
    /* Recordings made since then stay. */ view.dispatch(tr.setMeta('untracked', true));
    view.setProps({
      nodeViews: nodeViews(
        assets,
        (p) => void editMath(p),
        (p) => void editRaw(p),
      ),
    });
    canvas.scrollTop = 0;
    toast(`Back to ${clock(v.t)}. Undo returns to where you were.`, 7000);
  } else if (await leave()) {
    const used = heldAssets(d);
    const keep = [...box.map.values()].filter((a) => used.has(a.name));
    wipe();
    for (const a of keep) assets.put(a);
    await setPaper(d, crypto.randomUUID(), `${b.name} (${clock(v.t).replace(/[/:]/g, '.')})`);
    const gone = [...used].filter((n) => !assets.get(n));
    if (gone.length)
      await listDialog('Opened, with missing pictures', 'The backup does not hold these pictures:', gone);
  }
  view.focus();
}

// ---------- ribbon ----------
const toggleMarks = () => {
  view$.marks = !view$.marks;
  applyView();
};
const marksBtn = {
  label: 'Show spaces and paragraph marks',
  icon: I.Pilcrow,
  tip: 'Show or hide spaces, ¶ and other marks (Ctrl+Shift+8). They are not printed.',
  active: () => view$.marks,
  run: toggleMarks,
};
async function font() {
  const s = view.state,
    [a, b] = [s.selection.from, s.selection.to];
  const r = await fontDialog(C.fontOf(s), C.SIZES, s.doc.textBetween(a, Math.min(b, a + 60), ' ', ' ').trim());
  view.focus();
  if (r && Object.keys(r).length) run(C.setFont(r));
}
function dropMenu(a: HTMLElement, l: [string, () => void, string?][]) {
  const m = h('div', { class: 'menu narrow' });
  for (const [t, f, c] of l)
    m.append(
      h(
        'button',
        {
          type: 'button',
          onmousedown: (e: Event) => e.preventDefault(),
          onclick: () => {
            done();
            f();
          },
        },
        c !== undefined && h('i', { class: 'dot', style: `background:#${c || '000'}` }),
        h('span', {}, t),
      ),
    );
  const done = popup(a, m);
}
const CASES: [string, C.Case][] = [
  ['UPPERCASE', 'upper'],
  ['lowercase', 'lower'],
  ['Capitalize Each Word', 'title'],
  ['Sentence case', 'sentence'],
  ['tOGGLE cASE', 'toggle'],
];
const caseMenu = (a: HTMLElement) =>
  dropMenu(a, [
    ...CASES.map(([t, k]) => [t, () => run(C.changeCase(k))] as [string, () => void]),
    ['Small capitals (Ctrl+Shift+K)', () => run(C.toggleCaps(M.smallcaps))],
    ['All capitals as a format (Ctrl+Shift+A)', () => run(C.toggleCaps(M.allcaps))],
  ]);
const colorMenu = (a: HTMLElement) =>
  dropMenu(
    a,
    COLORS.map(([hex, t]) => [t, () => run(C.setFont({ color: hex })), hex]),
  );
/** A letter on a rainbow bar (see .fcol), with an arrow for the list. */
const FONT_COLOR: I.IconNode = [
  ['path', { d: 'M3.5 15 9 2.5 14.5 15M5.4 10.8h7.2' }],
  ['path', { d: 'm19 10 2.3 2.6 2.3-2.6' }],
];
function spellNext() {
  if (!S.opts.on) {
    S.opts.on = true;
  }
  void S.refresh(view).then(() => {
    const w = S.next(view);
    view.focus();
    if (!w) return void toast('No misspelled words. Names from the reference list and abbreviations are left out.');
    const c = view.coordsAtPos(w.to);
    void spellMenu(w).then((m) => contextMenu(c.left, c.bottom + 4, m, () => view.focus()));
  });
}
/** Suggestions for a misspelled word, then what else can be done with it. */
async function spellMenu(w: S.Word): Promise<MenuItem[]> {
  const l = await Promise.race([S.suggest(w.word), new Promise<string[]>((ok) => setTimeout(() => ok([]), 1500))]);
  const again = () => {
    void S.refresh(view);
    view.focus();
  };
  return [
    ...l.slice(0, 5).map((x) => ({
      label: x,
      bold: true,
      run: () => {
        S.swap(view, w, x);
        view.focus();
      },
    })),
    !l.length && { label: '(No suggestions)', off: true, run: () => {} },
    'line',
    {
      label: 'Ignore all',
      run: () => {
        S.ignore(w.word);
        again();
      },
    },
    {
      label: 'Add to dictionary',
      icon: I.BookPlus,
      run: () => {
        S.learn(w.word);
        again();
      },
    },
    'line',
  ];
}
// ---------- helpers, only for those who open them ----------
const helper = h('aside', { class: 'helper', hidden: true, 'aria-label': 'Assist' });
let helping: (() => void) | null = null;
function showHelper(title: string, make: () => Node[], live = true) {
  const draw = () => {
    const y = helper.scrollTop;
    helper.replaceChildren(
      h(
        'header',
        {},
        h('b', {}, title),
        h(
          'button',
          {
            type: 'button',
            class: 'x',
            'aria-label': 'Close',
            onclick: () => {
              helper.hidden = true;
              helping = null;
              view.focus();
            },
          },
          '×',
        ),
      ),
      ...make(),
    );
    helper.scrollTop = y;
  };
  helping = live ? draw : null;
  helper.hidden = false;
  helper.scrollTop = 0;
  draw();
}
const jumpTo = (from: number, to: number) => {
  const d = view.state.doc,
    max = d.content.size,
    n = d.nodeAt(from);
  const sel =
    n && !n.isInline && NodeSelection.isSelectable(n) && from + n.nodeSize === to
      ? NodeSelection.create(d, from)
      : TextSelection.between(d.resolve(Math.min(from, max)), d.resolve(Math.min(to, max)));
  view.dispatch(view.state.tr.setSelection(sel).scrollIntoView());
  const e = view.domAtPos(sel.from).node;
  (e instanceof Element ? e : e.parentElement)?.scrollIntoView({ block: 'center' });
  view.focus();
};
const report = (f: (d: PMNode) => A.Report) => () => {
  showHelper(f(view.state.doc).title, () => {
    const r = f(view.state.doc);
    return [
      h('p', { class: 'hint' }, r.intro),
      ...(r.hits.length
        ? r.hits
            .slice(0, 200)
            .map((x) =>
              h(
                'button',
                { type: 'button', class: 'hitrow', onclick: () => jumpTo(x.from, x.to) },
                h('b', {}, x.note),
                h('span', {}, x.text),
              ),
            )
        : [h('p', {}, r.none)]),
    ];
  });
};
const showLengths = () =>
  showHelper('Length', () => {
    const l = A.lengths(view.state.doc),
      j = journalOf(view.state.doc),
      top = Math.max(1, ...l.parts.map((p) => p.words));
    return [
      h(
        'p',
        { class: 'hint' },
        `${l.total} words${pageCount ? `, ${pageCount} page${pageCount === 1 ? '' : 's'}` : ''}${j ? `. ${j.short}: ${j.free} pages${j.max ? `, up to ${j.max} with charges` : ''}, abstract ${j.abstract[0] ? `${j.abstract[0]} to ` : 'up to '}${j.abstract[1]} words` : ''}.`,
      ),
      h(
        'p',
        { class: 'hint' },
        'Counted: title, abstract, sections and references. The bottom bar also counts the authors, the first-page footnote, the index terms and the biographies.',
      ),
      ...l.parts.map((p) =>
        h(
          'button',
          { type: 'button', class: 'hitrow', onclick: () => goTo(view, p.pos) },
          h('b', {}, p.name || '(empty heading)'),
          h('span', { class: 'bar' }, h('i', { style: `width:${Math.round((p.words / top) * 70)}%` }), ` ${p.words}`),
        ),
      ),
    ];
  });
const showPhrases = () =>
  showHelper(
    'Phrases',
    () => [
      h('p', { class: 'hint' }, 'Click a phrase to put it at the cursor. … marks what you fill in.'),
      ...A.PHRASES.flatMap(([t, l]) => [
        h('h3', {}, t),
        ...l.map((x) =>
          h(
            'button',
            {
              type: 'button',
              class: 'hitrow',
              onmousedown: (e: Event) => e.preventDefault(),
              onclick: () => {
                const at = view.state.selection.from;
                view.dispatch(view.state.tr.insertText(x));
                const p = view.state.doc.textBetween(at, view.state.selection.to, undefined, '\ufffc').indexOf('…');
                if (p >= 0)
                  view.dispatch(
                    view.state.tr
                      .setSelection(TextSelection.create(view.state.doc, at + p, at + p + 1))
                      .scrollIntoView(),
                  );
                view.focus();
              },
            },
            h('span', {}, x),
          ),
        ),
      ]),
    ],
    false,
  );
/** Every tracked change as a list that can be pasted into the reply to the reviewers. */
async function listChanges() {
  const l = T.changes(view.state.doc);
  if (!l.length) return void toast('There are no tracked changes in this paper.');
  const n = num();
  const where = (p: number) => {
    let s = '';
    for (const [q] of n.headings)
      if (q < p) {
        const x = view.state.doc.nodeAt(q)!;
        if (x.attrs.level === 1) s = `${n.headings.get(q)}${x.textContent}`;
      }
    return s || 'Front matter';
  };
  const rows = l.map(
    (c, i) =>
      `${i + 1}. ${where(c.from)}: ${c.kind === 'ins' ? 'added' : 'deleted'} ${c.what && c.what !== 'paragraph' ? `a ${c.what}` : `“${c.text.replace(/\s+/g, ' ').trim()}”`} (${c.author})`,
  );
  const v = await textDialog('List of changes', rows.join('\n'), {
    ok: 'Copy',
    hint: 'For the reply to the reviewers. Edit it here if you like, then copy it.',
  });
  view.focus();
  if (v !== null)
    await navigator.clipboard.writeText(v).then(
      () => toast('Copied.'),
      () => toast('The browser did not allow copying. Select the text and press Ctrl+C.'),
    );
}
/** Only voices that work on this computer: online voices would send the text away. */
async function localVoice(lang: string) {
  const y = window.speechSynthesis;
  if (!y.getVoices().length)
    await new Promise<void>((ok) => {
      y.addEventListener('voiceschanged', () => ok(), { once: true });
      setTimeout(ok, 1500);
    });
  const l = y.getVoices().filter((v) => v.localService && /^en\b/i.test(v.lang.replace('_', '-')));
  return l.find((v) => v.lang.replace('_', '-') === lang) ?? l[0] ?? null;
}
async function readAloud() {
  const y = window.speechSynthesis;
  if (!y) return void toast('This browser cannot read aloud.');
  if (y.speaking) return y.cancel();
  const { from, to, empty, $from } = view.state.selection;
  const t = (
    empty
      ? $from.parent.textBetween(0, $from.parent.content.size, ' ', ' ')
      : view.state.doc.textBetween(from, to, '\n', ' ')
  ).trim();
  if (!t) return void toast('Put the cursor in a paragraph, or select what should be read.');
  const voice = await localVoice(S.opts.lang === 'gb' ? 'en-GB' : 'en-US');
  if (!voice)
    return void toast(
      'This browser has no English voice on this computer. Online voices are not used, because they would send your text to a server.',
      8000,
    );
  for (const p of t.match(/[^.!?]+[.!?]*\s*/g) ?? [t]) {
    const u = new SpeechSynthesisUtterance(p);
    u.voice = voice;
    u.lang = voice.lang;
    y.speak(u);
  }
  toast('Reading. Click Read aloud again to stop.');
}
const focusMode = () => {
  const on = document.body.classList.toggle('calm');
  if (on) toast('Only the page is shown. Press Escape to bring everything back.', 6000);
  view.focus();
};
const assistTab: Tab = {
  id: 'assist',
  name: 'Assist',
  groups: [
    {
      name: 'Check my text',
      items: [
        {
          label: 'Writing check',
          big: true,
          icon: I.TextSearch,
          tip: 'Doubled words, long sentences, units without a space and other slips',
          run: report(A.writing),
        },
        {
          label: 'Abbreviations',
          big: true,
          icon: I.WholeWord,
          tip: 'Used before they are explained, or explained twice',
          run: report(A.abbreviations),
        },
        {
          label: 'Mentions',
          big: true,
          icon: I.Unlink,
          tip: 'References never cited, figures never mentioned, numbers typed by hand',
          run: report(A.links),
        },
      ],
    },
    {
      name: 'Write',
      items: [
        {
          label: 'Length',
          big: true,
          icon: I.ChartBar,
          tip: 'Words in each section, and the limits of the journal',
          run: showLengths,
        },
        {
          label: 'Phrases',
          big: true,
          icon: I.MessageSquareQuote,
          tip: 'Common sentences of a paper to start from',
          run: showPhrases,
        },
        {
          label: 'Read aloud',
          big: true,
          icon: I.Volume2,
          tip: 'Reads the selection or the paragraph. Hearing a text shows its slips.',
          run: readAloud,
        },
        { label: 'Focus', big: true, icon: I.Maximize, tip: 'Hides everything but the page', run: focusMode },
      ],
    },
    {
      name: 'Revision',
      items: [
        {
          label: 'List of changes',
          big: true,
          icon: I.ClipboardList,
          tip: 'All tracked changes as text for the reply to the reviewers',
          run: () => void listChanges(),
        },
      ],
    },
  ],
};
const style = (id: string, label: string, tip = label) => ({ id, label, cls: id, tip });
const inFig = (s: EditorState) => !!C.enclosing(s, N.figure),
  inTab = (s: EditorState) => !!C.enclosing(s, N.table_block);
const inNom = (s: EditorState) => !!C.enclosing(s, N.nomenclature);
/** The last row takes the list with it. */
const delRow: Command = (s, d) =>
  span(s).rows >= (C.enclosing(s, N.nomenclature)?.node.child(0).childCount ?? 0)
    ? C.removeBlock(N.nomenclature)(s, d)
    : deleteRow(s, d);
function nomenclature() {
  const s = view.state;
  if (!Y.canConvert(s)) {
    const had = s.doc.children.some((n) => n.type === N.nomenclature && n.attrs.tc?.kind !== 'del');
    run(Y.goNomen);
    return had
      ? undefined
      : toast(
          'Type a symbol, press Enter, then type what it means. Enter again starts the next one. V_dc becomes a V with a lowered dc.',
          9000,
        );
  }
  const id = C.enclosing(s, N.table_block)?.node.attrs.id as string | undefined;
  let k = 0;
  s.doc.descendants((n) => {
    if (id && n.type === N.crossref && n.attrs.target === id) k++;
    return !n.isAtom;
  });
  run(Y.convert);
  toast(
    `This is a nomenclature now.${k ? ` ${k} cross-reference${k > 1 ? 's' : ''} to the table now point${k > 1 ? '' : 's'} at nothing.` : ''}`,
    9000,
    ['Undo', () => run(undo)],
  );
}
const eqSel = (s: EditorState) =>
  s.selection instanceof NodeSelection &&
  (s.selection.node.type === N.equation || s.selection.node.type === N.inline_math);
const attrOf =
  (k: string, ...t: Parameters<typeof C.enclosing>[1][]) =>
  (s: EditorState) =>
    !!C.enclosing(s, ...t)?.node.attrs[k];
const toggleAttr =
  (k: string, ...t: Parameters<typeof C.enclosing>[1][]) =>
  () =>
    run(C.setAttr(k, !attrOf(k, ...t)(view.state), ...t));
const view$ = {
  pdf: localStorage.getItem('pdf') !== '0',
  nav: localStorage.getItem('nav') === '1',
  marks: localStorage.getItem('marks') !== '0',
  web: localStorage.getItem('web') === '1' || !CSS.supports('column-wrap', 'wrap'),
  zoom: Number(localStorage.getItem('zoom')) || 1,
};
/** The finished pages in a window of their own. The pane beside the text makes room meanwhile, and comes back when that window closes. */
const second = new Second({
  state: () => ({
    paper: paperId,
    name: paperName,
    status: buildInfo.textContent ?? '',
    bad: buildInfo.classList.contains('bad'),
    rec: voice.listening,
  }),
  pdf: () => build?.pdf ?? null,
  find: (t) => {
    locate(t);
    void desk?.front();
  },
  at: (t, click) => voice.atPos(seek(t), click),
  problem: () => {
    void desk?.front();
    showProblem();
  },
  save: () => void save(),
  changed: () => {
    applyView();
    void showPages();
  },
});
new MutationObserver(() => second.state()).observe(buildInfo, {
  childList: true,
  attributes: true,
  attributeFilter: ['class'],
});
const inPane = () => view$.pdf && !second.open;
function twoScreens() {
  if (second.open) second.close();
  else if (second.start())
    toast(
      desk
        ? 'The pages are in their own window now. On two screens it opens on the other one. Close it to have them here again.'
        : 'The pages are in their own window now. Drag it to your other screen. Close it to have them here again.',
      7000,
    );
  else toast('The browser blocked the window. Allow pop-ups for this site, then click Second screen again.', 9000);
}
/** The newest build, wherever the pages are shown now. */
async function showPages() {
  if (!build?.pdf || !inPane()) return;
  if (!pdf) {
    pdf = new PdfView(pdfHost, () => {});
    pages = new PageEditor(pdf, {
      view: () => view,
      open: openOnPage,
      click: clickOnPage,
      menu: menuOnPage,
      alone: () => alone,
    });
    pdf.watch(
      () => voice.listening,
      (t, click, x, y) => voice.atPos(pages?.posAt(x, y) ?? seek(t), click),
    );
    if (alone) pdf.zoom = pageZoom;
  }
  await pdf.show(build.pdf, made ?? undefined);
}
/** Revising on the finished page: the editor goes out of sight but still does all the work, so undo, Track Changes and saving are the same. */
let alone = false,
  pages: PageEditor | null = null,
  made: Made | null = null,
  pageZoom = Number(localStorage.getItem('pageZoom')) || 0;
function setAlone(on: boolean) {
  if (on === alone) return;
  if (on && second.open) second.close();
  if (on && !view$.pdf) view$.pdf = true;
  alone = on;
  document.body.classList.toggle('alone', on);
  aloneBtn.lastElementChild!.textContent = on ? 'Back to the editor' : 'Edit on this page';
  aloneBtn.classList.toggle('on', on);
  if (on && !pageZoom) pageZoom = Math.min(1, Math.round((980 / Math.max(300, innerWidth - 60)) * 20) / 20);
  if (pdf) pdf.zoom = on ? pageZoom : 0;
  applyView();
  if (!pdf?.count) void showPages();
  flip.lastElementChild!.textContent = on ? 'Text' : 'Pages';
  if (!touch.matches) view.focus();
  else if (on) view.dom.blur();
  /* or the keyboard would come up */ requestAnimationFrame(() => {
    pdf?.layout();
    pages?.update();
    if (!on) view.dispatch(view.state.tr.scrollIntoView());
  });
  if (on)
    toast(
      T.isTracking(view.state)
        ? 'You are editing the finished page. Every change is tracked.'
        : 'You are editing the finished page. Track Changes is off.',
      6000,
      ...(T.isTracking(view.state)
        ? []
        : [
            [
              'Track Changes',
              () => {
                if (!T.isTracking(view.state)) toggleTracking();
              },
            ] as [string, () => void],
          ]),
    );
}
function openOnPage(pos: number, n: PMNode) {
  if (n.type === N.equation || n.type === N.inline_math) void editMath(pos);
  else if (n.type === N.raw_block || n.type === N.raw_inline) void editRaw(pos);
  else {
    const b = boxAt(view.state, pos, true);
    if (b) void openBox(b);
  }
}
function menuOnPage(x: number, y: number) {
  const s = view.state,
    w = s.selection.empty ? S.typoAt(s, s.selection.from) : undefined;
  if (w) void spellMenu(w).then((m) => contextMenu(x, y, [...m, ...menuFor()], () => view.focus()));
  else contextMenu(x, y, menuFor(), () => view.focus());
}
function applyView() {
  if (alone && !inPane()) setAlone(false);
  document.body.classList.toggle('nopdf', !inPane());
  document.body.classList.toggle('nonav', !view$.nav);
  page.classList.toggle('web', oneColumn() || alone);
  /* out of sight, the cheaper view will do */ page.classList.toggle('marks', view$.marks);
  page.style.setProperty('zoom', String(view$.zoom));
  zoomLab.textContent = `${Math.round(view$.zoom * 100)}%`;
  for (const k of ['pdf', 'nav', 'web', 'marks'] as const) localStorage.setItem(k, view$[k] ? '1' : '0');
  localStorage.setItem('zoom', String(view$.zoom));
  if (view$.nav) drawOutline();
  schedule(0);
  if (view) ribbon.update(view.state);
}
/** On a phone two columns would be cut off or too small to read. The choice for wide screens is kept. */
const oneColumn = () => view$.web || narrow.matches;
function zoomPages(z: number) {
  if (!pdf) return;
  pdf.zoom = pageZoom = z;
  localStorage.setItem('pageZoom', String(z));
  pdf.layout();
  zoomLab.textContent = `${Math.round(z * 100)}%`;
}
const zoom = (d: number) => {
  if (alone && pdf) return zoomPages(Math.min(3, Math.max(0.3, Math.round(((pdf.zoom || 1) + d) * 20) / 20)));
  view$.zoom = Math.min(2, Math.max(0.5, Math.round((view$.zoom + d) * 10) / 10));
  applyView();
};
const align = (a: string, ic: I.IconNode) => ({ label: `Align ${a}`, icon: ic, run: () => run(C.setAlign(a)) });
const exportGroup: Group = {
  name: 'Export',
  rank: 0,
  items: [
    {
      label: 'Word',
      big: true,
      icon: I.FileText,
      tip: 'Export to Word (.docx)',
      run: () => void exportWord(),
      cls: 'word',
    },
    { label: 'PDF', big: true, icon: I.FileDown, tip: 'Export to PDF', run: () => void exportPdf() },
  ],
};
const hasChanges = (s: EditorState) => T.trackKey.getState(s)!.find().length > 0;
async function askName() {
  const n = await textDialog('Name on your changes', T.me(), {
    hint: 'Shown on every change you make while Track Changes is on, here and in Word.',
  });
  if (n !== null) {
    T.author.name = n.replace(/\s+/g, ' ');
    toast(`Your changes are marked as ${T.me()}.`);
  }
  view.focus();
}
function toggleTracking() {
  const on = !T.isTracking(view.state);
  view.dispatch(T.setLayout(view.state, on ? { track: true, markup: 'show' } : { track: false }));
  view.focus();
  toast(
    on
      ? 'Track Changes is on. What you add is underlined in colour, what you delete is struck through.'
      : hasChanges(view.state)
        ? 'Track Changes is off. The changes marked so far stay until you accept or reject them.'
        : 'Track Changes is off.',
    5000,
  );
}
const tracker = {
  label: 'Track Changes',
  big: true,
  icon: I.FilePenLine,
  cls: 'track',
  tip: 'Mark every insertion and deletion (Ctrl+Alt+T)',
  active: T.isTracking,
  run: toggleTracking,
};
const onPage = {
  label: 'Edit final page',
  big: true,
  icon: I.BookOpenCheck,
  tip: 'Shows only the finished LaTeX pages, and lets you change them directly (Ctrl+Alt+P)',
  active: () => alone,
  run: () => setAlone(!alone),
};
async function settleAll(yes: boolean) {
  const n = T.changes(view.state.doc).length;
  if (
    await confirmDialog(
      yes ? 'Accept all changes' : 'Reject all changes',
      `${yes ? 'Accept' : 'Reject'} ${n} change${n === 1 ? '' : 's'} in the whole paper? Undo brings them back.`,
      yes ? 'Accept all' : 'Reject all',
    )
  )
    run(T.decideAll(yes));
}
async function indexEntry() {
  const { from, to, empty } = view.state.selection,
    t = await textDialog('Index entry', empty ? '' : view.state.doc.textBetween(from, Math.min(to, from + 120), ' '), {
      hint: 'The page of this place goes into the index at the end of the book. For an entry under another one, write main!sub, such as inverter!three-phase.',
    });
  view.focus();
  if (t?.trim()) {
    const n = N.index_mark.create({ term: t.trim() });
    view.dispatch(view.state.tr.insert(to, n).scrollIntoView());
  }
}
const LOOKS: [string, string][] = [
  ['three', 'Three lines'],
  ['double', 'Double lines'],
  ['rows', 'Row lines'],
  ['grid', 'Grid'],
  ['shaded', 'Shaded head'],
  ['plain', 'No lines'],
];
const capGroup = {
  name: 'Caption',
  items: [
    { label: 'Edit caption', big: true, icon: I.Captions, run: toCaption },
    {
      label: 'Copy reference',
      big: true,
      icon: I.Copy,
      tip: 'Copies “Fig. 2” or “Table I” as a live reference, to paste into a sentence',
      run: () => void copyRef(),
    },
  ],
};
const tabs: Tab[] = [
  {
    id: 'home',
    name: 'Home',
    groups: [
      {
        name: 'Font',
        more: { tip: 'Font settings (Ctrl+D)', run: () => void font() },
        items: [
          {
            select: FACES,
            inline: true,
            label: 'Font',
            value: (s: EditorState) => C.fontOf(s).face,
            run: (v: string) => run(C.setFont({ face: v as C.FontFormat['face'] })),
          },
          {
            select: C.SIZES.map((x) => [String(x), String(x)] as [string, string]),
            inline: true,
            label: 'Font size',
            value: (s: EditorState) => String(C.fontSize(s)),
            run: (v: string) => run(C.setSize(Number(v))),
          },
          { label: 'Larger', icon: I.AArrowUp, tip: 'Larger text (Ctrl+Shift+>)', run: () => run(C.growSize(1)) },
          { label: 'Smaller', icon: I.AArrowDown, tip: 'Smaller text (Ctrl+Shift+<)', run: () => run(C.growSize(-1)) },
          {
            label: 'Change case',
            icon: I.CaseSensitive,
            tip: 'Change case: UPPERCASE, lowercase, Capitals (Shift+F3)',
            run: caseMenu,
          },
          'break',
          mark(M.strong, I.Bold, 'Bold', 'Bold (Ctrl+B)'),
          mark(M.em, I.Italic, 'Italic', 'Italic (Ctrl+I)'),
          mark(M.underline, I.Underline, 'Underline', 'Underline (Ctrl+U)'),
          mark(M.strike, I.Strikethrough, 'Strikethrough'),
          mark(M.sub, I.Subscript, 'Subscript', 'Subscript (Ctrl+=)'),
          mark(M.sup, I.Superscript, 'Superscript', 'Superscript (Ctrl+Shift+=)'),
          { label: 'Font color', icon: FONT_COLOR, cls: 'fcol', run: colorMenu },
          { label: 'Clear formatting', icon: I.RemoveFormatting, run: () => run(C.clearFormat) },
        ],
      },
      {
        name: 'Paragraph',
        more: { tip: 'Paragraph settings', run: () => void paragraph() },
        items: [
          ...(['left', 'center', 'right', 'justify'] as const).map((a) => ({
            label: `Align ${a}`,
            tip: {
              left: 'Align left (Ctrl+L)',
              center: 'Center (Ctrl+E)',
              right: 'Align right (Ctrl+R)',
              justify: 'Justify (Ctrl+J)',
            }[a],
            icon: { left: I.AlignLeft, center: I.AlignCenter, right: I.AlignRight, justify: I.AlignJustify }[a],
            active: (s: EditorState) => C.alignOf(s) === a,
            run: () => run(C.alignText(a)),
          })),
          {
            label: 'Bullets',
            icon: I.List,
            run: () => run(C.toggleList(N.bullet_list)),
            active: (s) => !!C.enclosing(s, N.bullet_list),
          },
          {
            label: 'Numbered list',
            icon: I.ListOrdered,
            run: () => run(C.toggleList(N.ordered_list)),
            active: (s) => !!C.enclosing(s, N.ordered_list),
          },
          marksBtn,
          'break',
          {
            select: [
              ['', 'Single'],
              ['1.15', '1.15'],
              ['1.5', '1.5'],
              ['2', 'Double'],
            ],
            inline: true,
            label: 'Line spacing',
            enabled: (s: EditorState) => !!C.paraOf(s),
            value: (s: EditorState) => C.paraOf(s)?.line ?? '',
            run: (v: string) => run(C.setPara({ line: v || null })),
          },
          {
            label: 'Paragraph settings',
            text: 'Spacing',
            icon: I.UnfoldVertical,
            tip: 'Line spacing, space before and after, indent',
            enabled: (s: EditorState) => !!C.paraOf(s),
            run: () => void paragraph(),
          },
          { ...mark(M.revised, I.Highlighter, 'Revised text', 'Blue text for changes in a revised manuscript') },
        ],
      },
      {
        name: 'Styles',
        items: [
          {
            gallery: [
              style('body', 'Body text', 'Ordinary paragraph (Ctrl+Alt+0)'),
              style('h1', 'I. Section', 'Section heading, numbered I., II., III. (Ctrl+Alt+1)'),
              style('h2', 'A. Subsection', 'Subsection heading, numbered A., B., C. (Ctrl+Alt+2)'),
              style('h3', '1) Sub-subsection', 'Third-level heading, numbered 1), 2), 3) (Ctrl+Alt+3)'),
              style('star', 'Section without number', 'For Nomenclature or Acknowledgment'),
              style('appendix', 'Appendix', 'Appendix A, Appendix B'),
            ],
            value: C.currentStyle,
            run: (v: string) => run(C.setStyle(v as C.StyleName)),
          },
        ],
      },
      {
        name: 'Insert',
        rank: 2,
        items: [
          {
            label: 'Figure',
            big: true,
            icon: I.Image,
            tip: 'Pictures with a numbered caption (Ctrl+/ then F). You can also paste or drop them on the page',
            run: () => void figure(),
          },
          {
            label: 'Table',
            big: true,
            icon: I.Table,
            tip: 'Table with a numbered caption (Ctrl+/ then T)',
            run: tablePicker,
          },
          {
            label: 'Caption',
            big: true,
            icon: I.Captions,
            tip: 'Go to the caption of the figure or table here',
            run: toCaption,
          },
          {
            label: 'Equation',
            text: 'Equation',
            icon: I.Sigma,
            tip: 'Equation (Ctrl+Shift+E)',
            run: () => void equation(true),
          },
          {
            label: 'Citation',
            text: 'Citation',
            icon: I.Quote,
            tip: 'Citation. Ctrl+Shift+C lists references, figures, tables and more at the cursor',
            run: () => void cite(),
          },
          {
            label: 'Cross-reference',
            text: 'Fig./Table ref.',
            icon: I.Link,
            tip: 'Cross-reference to a figure, table, equation or section (Ctrl+Shift+C)',
            run: () => void xref(),
          },
        ],
      },
      { name: 'Review', rank: 0, items: [tracker] },
      {
        name: 'Editing',
        items: [{ label: 'Find', big: true, icon: I.Search, tip: 'Find and replace (Ctrl+F)', run: () => openFind() }],
      },
      exportGroup,
    ],
  },
  {
    id: 'insert',
    name: 'Insert',
    groups: [
      {
        name: 'Pages',
        items: [
          {
            label: 'Page break',
            text: 'Page break',
            icon: I.SeparatorHorizontal,
            tip: 'Page break (Ctrl+Enter)',
            run: () => run(C.breakHere('\\clearpage')),
          },
          {
            label: 'Column break',
            text: 'Column break',
            icon: I.Columns2,
            tip: 'Column break (Ctrl+Shift+Enter)',
            run: () => run(C.breakHere('\\newpage')),
          },
        ],
      },
      {
        name: 'Tables',
        items: [
          {
            label: 'Table',
            big: true,
            icon: I.Table,
            tip: 'Table with a numbered caption (Ctrl+/ then T)',
            run: tablePicker,
          },
          {
            label: 'Nomenclature',
            big: true,
            icon: I.BookA,
            tip: 'List of symbols and their meanings, before the introduction. In a table, or with several lines selected, it turns those into the list.',
            run: nomenclature,
          },
        ],
      },
      {
        name: 'Figures',
        items: [
          {
            label: 'Figure',
            big: true,
            icon: I.Image,
            tip: 'PNG, JPG, TIFF, SVG, EMF, WMF or PDF (Ctrl+/ then F)',
            run: () => void figure(),
          },
        ],
      },
      {
        name: 'Math',
        items: [
          {
            label: 'Equation',
            big: true,
            icon: I.Sigma,
            tip: 'Numbered equation (Ctrl+Shift+E)',
            run: () => void equation(true),
          },
          {
            label: 'In-text math',
            big: true,
            icon: I.Radical,
            tip: 'Math in a sentence (Alt+=)',
            run: () => void equation(false),
          },
          {
            label: 'Symbol',
            big: true,
            icon: I.Omega,
            tip: 'Greek, math, arrows, circled numbers and more',
            run: () => void symbols(),
          },
        ],
      },
      {
        name: 'Links',
        items: [
          { label: 'Citation', big: true, icon: I.Quote, tip: 'Citation (Ctrl+Shift+C)', run: () => void cite() },
          {
            label: 'Cross-reference',
            big: true,
            icon: I.Link,
            tip: 'Cross-reference (Ctrl+Shift+C)',
            run: () => void xref(),
          },
        ],
      },
      {
        name: 'Other',
        items: [
          { label: 'Footnote', text: 'Footnote', icon: I.Superscript, tip: 'Footnote (Ctrl+/ then N)', run: footnote },
          {
            label: 'Authors',
            text: 'Authors',
            icon: I.Users,
            tip: 'Names and IEEE membership of the authors',
            run: goAuthors,
          },
          { label: 'Author biography', text: 'Author biography', icon: I.CircleUser, run: () => void biography() },
          { label: 'LaTeX code', text: 'LaTeX code', icon: I.Code, tip: 'LaTeX code (Ctrl+/ then L)', run: latexCode },
        ],
      },
    ],
  },
  {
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
                (j) =>
                  [j.id, `${j.short}  ${j.name.replace(/^IEEE(\/ASME)? Transactions on /, '')}`] as [string, string],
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
  },
  {
    id: 'refs',
    name: 'References',
    groups: [
      {
        name: 'Citations',
        items: [
          {
            label: 'Insert citation',
            big: true,
            icon: I.Quote,
            tip: 'Citation (Ctrl+Shift+C)',
            run: () => void cite(),
          },
          {
            label: 'Add references',
            big: true,
            icon: I.BookPlus,
            tip: 'Paste several at once: BibTeX, RIS, or references copied from a paper or Google Scholar',
            run: () => void addRefs(),
          },
        ],
      },
      {
        name: 'Captions',
        items: [
          {
            label: 'Caption',
            big: true,
            icon: I.Captions,
            tip: 'Go to the caption of the figure or table here',
            run: toCaption,
          },
          {
            label: 'Cross-reference',
            big: true,
            icon: I.Link,
            tip: 'Cross-reference (Ctrl+Shift+C)',
            run: () => void xref(),
          },
        ],
      },
      {
        name: 'Paper',
        items: [
          {
            label: 'Paper details',
            big: true,
            icon: I.Settings2,
            tip: 'Journal name and page headers',
            run: () => void info(),
          },
        ],
      },
    ],
  },
  {
    id: 'review',
    name: 'Review',
    groups: [
      {
        name: 'Spelling',
        items: [
          {
            label: 'Next spelling error',
            big: true,
            icon: I.SpellCheck,
            tip: 'Go to the next misspelled word (F7). Right-click a word with a red line for suggestions.',
            run: spellNext,
          },
          {
            label: 'Check spelling',
            text: 'Check while typing',
            icon: I.Check,
            tip: 'Red lines under misspelled words',
            active: () => S.opts.on,
            run: () => {
              S.opts.on = !S.opts.on;
              void S.refresh(view);
              ribbon.update(view.state);
            },
          },
          {
            label: 'AutoCorrect',
            text: 'AutoCorrect',
            icon: I.WandSparkles,
            tip: 'Corrects common slips while you type: small letters at the start of a sentence, a space before a comma, “teh”, “10 khz”. Ctrl+Z takes one back.',
            active: () => S.opts.auto,
            run: () => {
              S.opts.auto = !S.opts.auto;
              ribbon.update(view.state);
            },
          },
          {
            inline: true,
            select: [
              ['us', 'English (US)'],
              ['gb', 'English (UK)'],
            ],
            label: 'Spelling language',
            value: () => S.opts.lang,
            run: (v: string) => {
              S.opts.lang = v as 'us';
              void S.refresh(view);
            },
          },
        ],
      },
      {
        name: 'Voice',
        items: [
          {
            label: 'Record comments',
            big: true,
            icon: I.Mic,
            tip: 'Speak your comments while you read. The sound, and what you point at, go into this paper.',
            active: () => voice.recording,
            run: () => void voice.toggle(),
          },
          {
            label: 'Listen',
            big: true,
            icon: I.Headphones,
            tip: 'Play the spoken comments. The page follows the speaker.',
            run: () => voice.open(),
          },
        ],
      },
      {
        name: 'Tracking',
        items: [
          tracker,
          onPage,
          {
            label: 'Your name',
            text: 'Change your name',
            icon: I.CircleUser,
            tip: 'The name shown on your changes',
            run: () => void askName(),
          },
          {
            inline: true,
            select: [
              ['show', 'All markup'],
              ['final', 'Final, no markup'],
            ],
            label: 'Markup shown',
            value: (s: EditorState) => layoutOf(s.doc).markup,
            run: (v: string) =>
              run((s, d) => {
                d?.(T.setLayout(s, { markup: v }));
                return true;
              }),
          },
        ],
      },
      {
        name: 'Changes',
        items: [
          { label: 'Previous', big: true, icon: I.ChevronUp, enabled: hasChanges, run: () => run(T.goChange(-1)) },
          { label: 'Next', big: true, icon: I.ChevronDown, enabled: hasChanges, run: () => run(T.goChange(1)) },
          {
            label: 'Accept',
            big: true,
            icon: I.Check,
            tip: 'Accept this change and go to the next',
            enabled: hasChanges,
            run: () => run(T.decide(true)),
          },
          {
            label: 'Reject',
            big: true,
            icon: I.X,
            tip: 'Reject this change and go to the next',
            enabled: hasChanges,
            run: () => run(T.decide(false)),
          },
          {
            label: 'Accept all',
            text: 'Accept all changes',
            icon: I.CheckCheck,
            enabled: hasChanges,
            run: () => void settleAll(true),
          },
          {
            label: 'Reject all',
            text: 'Reject all changes',
            icon: I.Undo,
            enabled: hasChanges,
            run: () => void settleAll(false),
          },
        ],
      },
    ],
  },
  bookTab({ run, view: () => view, num, wholeBook: () => void compile(true), index: () => void indexEntry() }),
  {
    id: 'view',
    name: 'View',
    groups: [
      {
        name: 'Views',
        items: [
          {
            label: 'Two columns',
            big: true,
            icon: I.Columns2,
            enabled: () => CSS.supports('column-wrap', 'wrap') && !narrow.matches,
            active: () => !oneColumn(),
            run: () => {
              view$.web = false;
              applyView();
            },
          },
          {
            label: 'One column',
            big: true,
            icon: I.AlignJustify,
            active: oneColumn,
            run: () => {
              view$.web = true;
              applyView();
            },
          },
        ],
      },
      {
        name: 'Show',
        items: [
          { ...marksBtn, label: 'Spaces and ¶', big: true },
          {
            label: 'Navigation',
            big: true,
            icon: I.PanelLeft,
            active: () => view$.nav,
            run: () => {
              view$.nav = !view$.nav;
              applyView();
            },
          },
          {
            label: 'LaTeX page',
            big: true,
            icon: I.PanelRight,
            active: () => (noPane.matches ? alone : inPane()),
            run: () => {
              if (noPane.matches) return setAlone(!alone);
              view$.pdf = !inPane();
              if (second.open) second.close();
              else {
                applyView();
                void showPages();
              }
            },
          },
          {
            label: 'Second screen',
            big: true,
            icon: I.MonitorUp,
            tip: 'The LaTeX pages in a window of their own, for a second screen. The text gets this whole window.',
            active: () => second.open,
            run: twoScreens,
          },
        ],
      },
      {
        name: 'Zoom',
        items: [
          { label: 'Zoom out', big: true, icon: I.ZoomOut, run: () => zoom(-0.1) },
          { label: 'Zoom in', big: true, icon: I.ZoomIn, run: () => zoom(0.1) },
        ],
      },
      {
        name: 'Source',
        items: [
          {
            label: 'LaTeX log',
            big: true,
            icon: I.ScrollText,
            run: () => void logDialog(build?.log ?? 'Not built yet.'),
          },
        ],
      },
      {
        name: 'Help',
        items: [
          {
            label: 'Shortcuts',
            big: true,
            icon: I.Keyboard,
            tip: 'All keyboard shortcuts',
            run: () => void shortcutsDialog().then(() => view.focus()),
          },
        ],
      },
    ],
  },
  assistTab,
  {
    id: 'nom',
    name: 'Nomenclature',
    when: inNom,
    groups: [
      {
        name: 'Symbols',
        items: [
          {
            label: 'Add symbol',
            big: true,
            icon: I.BetweenHorizontalStart,
            tip: 'New row below. Also: Enter at the end of a meaning',
            run: () => run(rows(1)),
          },
          {
            label: 'Group heading',
            big: true,
            icon: I.Heading,
            tip: 'A heading for the symbols below, such as Indices or Parameters. Click again to turn it back into a symbol.',
            active: (s) => {
              const a = Y.nomenAt(s);
              return !!a && Y.isGroup(a.node.child(0).child(a.row));
            },
            run: () => run(Y.toggleGroup),
          },
          { label: 'Delete row', big: true, icon: I.Minus, run: () => run(delRow) },
        ],
      },
      {
        name: 'List',
        items: [{ label: 'Delete', big: true, icon: I.Trash2, run: () => run(C.removeBlock(N.nomenclature)) }],
      },
    ],
  },
  {
    id: 'fig',
    name: 'Figure',
    when: inFig,
    groups: [
      capGroup,
      {
        name: 'Pictures',
        items: [
          { label: 'Add picture', big: true, icon: I.ImagePlus, run: () => void morePictures() },
          {
            label: 'Subcaptions',
            big: true,
            icon: I.Captions,
            enabled: (s) => (C.enclosing(s, N.figure)?.node.attrs.images.length ?? 0) > 1,
            run: () => void subcaptions(),
          },
        ],
      },
      {
        name: 'Arrange',
        items: [
          ...ARRANGE.map(([l, t, ic]) => ({
            label: t,
            text: t,
            icon: ic,
            tip: `${t}. Drag a picture to change the order`,
            enabled: arrange(l),
            active: arrangedAs(l),
            run: () => run(arrange(l)),
          })),
          {
            label: 'Remove picture',
            text: 'Remove picture',
            icon: I.Trash2,
            tip: 'Removes the picture that is clicked. The Delete key does the same',
            enabled: () => picNow() >= 0,
            run: () => run(removePic(picNow())),
          },
          {
            label: 'Equal heights',
            text: 'Equal heights',
            icon: I.AlignVerticalJustifyCenter,
            tip: 'Pictures side by side get the same height',
            enabled: sameHeight(shapeOf),
            run: () => run(sameHeight(shapeOf)),
          },
        ],
      },
      {
        name: 'Size',
        items: [
          {
            label: 'Span two columns',
            big: true,
            icon: I.StretchHorizontal,
            active: attrOf('wide', N.figure),
            run: toggleAttr('wide', N.figure),
          },
          ...[0.5, 0.75, 1].map((w) => ({
            label: `${w * 100}%`,
            text: `${w * 100}% width`,
            run: () => {
              const e = C.enclosing(view.state, N.figure);
              if (e)
                run(
                  C.setAttr(
                    'images',
                    e.node.attrs.images.map((i: FigImage) => ({ ...i, width: w })),
                    N.figure,
                  ),
                );
            },
          })),
        ],
      },
      {
        name: 'Figure',
        items: [{ label: 'Delete', big: true, icon: I.Trash2, run: () => run(C.removeBlock(N.figure)) }],
      },
    ],
  },
  {
    id: 'tab',
    name: 'Table',
    when: inTab,
    groups: [
      {
        name: 'Caption',
        items: [
          { ...capGroup.items[0], big: false, text: 'Edit caption' },
          { ...capGroup.items[1], big: false, text: 'Copy reference' },
        ],
      },
      {
        name: 'Rows and columns',
        items: [
          {
            label: 'Add row',
            big: true,
            icon: I.BetweenHorizontalStart,
            enabled: isInTable,
            tip: 'New row below. Also: Enter behind the last cell of a row, or Tab in the last cell',
            run: () => run(rows(1)),
          },
          {
            label: 'Add column',
            big: true,
            icon: I.BetweenVerticalStart,
            enabled: isInTable,
            tip: 'New column to the right',
            run: () => run(cols(1)),
          },
          { label: 'Delete row', text: 'Delete row', icon: I.Minus, enabled: isInTable, run: () => run(deleteRow) },
          {
            label: 'Delete column',
            text: 'Delete column',
            icon: I.Minus,
            enabled: isInTable,
            run: () => run(deleteColumn),
          },
        ],
      },
      {
        name: 'Cells',
        items: [
          {
            label: 'Merge cells',
            text: 'Merge cells',
            icon: I.TableCellsMerge,
            enabled: (s) => mergeCells(s),
            run: () => run(mergeCells),
          },
          {
            label: 'Split cell',
            text: 'Split cell',
            icon: I.TableCellsSplit,
            enabled: (s) => splitCell(s),
            run: () => run(splitCell),
          },
          {
            label: 'Header row',
            text: 'Header row',
            icon: I.PanelTop,
            enabled: isInTable,
            run: () => run(toggleHeaderRow),
          },
        ],
      },
      {
        name: 'Alignment',
        items: [
          {
            label: 'Auto align',
            big: true,
            icon: I.WandSparkles,
            tip: 'Numbers on the decimal point, words on the left, and a width that fits',
            run: () => run(C.autoAlign),
          },
          align('left', I.AlignLeft),
          align('center', I.AlignCenter),
          align('right', I.AlignRight),
          {
            label: 'Align on the decimal point',
            text: 'Decimal',
            icon: I.DecimalsArrowRight,
            run: () => run(C.setAlign('decimal')),
          },
        ],
      },
      {
        name: 'Table design',
        items: [
          {
            gallery: LOOKS.map(([id, label]) => ({ id, label, cls: `lk lk-${id}` })),
            value: (s: EditorState) => C.enclosing(s, N.table_block)?.node.attrs.look ?? '',
            run: (v: string) => run(C.setAttr('look', v, N.table_block)),
          },
        ],
      },
      {
        name: 'Size',
        items: [
          {
            label: 'Span two columns',
            big: true,
            icon: I.StretchHorizontal,
            active: attrOf('wide', N.table_block),
            run: toggleAttr('wide', N.table_block),
          },
          {
            select: [
              ['content', 'Fit to content'],
              ['column', 'Fill the width'],
            ],
            label: 'Table width',
            inline: true,
            value: (s: EditorState) => C.enclosing(s, N.table_block)?.node.attrs.fit ?? 'content',
            run: (v: string) => run(C.setAttr('fit', v, N.table_block)),
          },
          {
            select: [6, 7, 8, 9, 10].map((x) => [String(x), `Text ${x} pt`] as [string, string]),
            label: 'Table text size',
            inline: true,
            value: (s: EditorState) => String(C.enclosing(s, N.table_block)?.node.attrs.size ?? 8),
            run: (v: string) => run(C.setAttr('size', Number(v), N.table_block)),
          },
        ],
      },
      {
        name: 'Table',
        items: [{ label: 'Delete', big: true, icon: I.Trash2, run: () => run(C.removeBlock(N.table_block)) }],
      },
    ],
  },
  {
    id: 'eq',
    name: 'Equation',
    when: eqSel,
    groups: [
      {
        name: 'Equation',
        items: [
          {
            label: 'Edit',
            big: true,
            icon: I.Pencil,
            tip: 'Edit (double-click)',
            run: () => void editMath(view.state.selection.from),
          },
          {
            label: 'Numbered',
            big: true,
            icon: I.Hash,
            enabled: (s) => !!C.enclosing(s, N.equation),
            active: attrOf('numbered', N.equation),
            run: toggleAttr('numbered', N.equation),
          },
        ],
      },
    ],
  },
];
const ribbon = new Ribbon(tabs, fileMenu, h('span'));
/** A phone turned on its side, or a window made narrow. */
for (const m of [narrow, noPane]) m.addEventListener('change', () => applyView());
pinch(
  pdfHost,
  () => alone,
  () => pdf?.zoom || 1,
  zoomPages,
);

// ---------- right click ----------
type Way = 'all' | 'merge' | 'text' | 'picture';
/** Paste from the menu. The browser may ask once whether this page may read the clipboard. */
async function pasteFrom(way: Way) {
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
let plainPaste = false;
/** Merge formatting: bold, italic and what carries meaning stays; size, font and colour come from here. */
const looks = new Set(['size', 'sans', 'color', 'revised', 'smallcaps', 'allcaps', 'underline', 'strike']);
const merged = (s: Slice): Slice => {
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
let menuAt = 0;
function rightClick(e: MouseEvent) {
  // Shift gives the browser's own menu, for its extensions and for inspecting.
  if (e.shiftKey || !(e.target instanceof Node)) return;
  // A long press on plain text selects words with the handles of the phone, which a menu of ours would cover.
  if (
    (e as PointerEvent).pointerType === 'touch' &&
    !(e.target instanceof Element && e.target.closest('table, .pic, .eq, .im, .ref, .fn, .typo, ins, del'))
  )
    return;
  e.preventDefault();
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
const BOX: Record<BoxSpot['kind'], string> = {
  authors: 'Edit authors…',
  bibitem: 'Edit reference…',
  biography: 'Edit biography…',
  citation: 'Edit citation…',
  crossref: 'Edit cross-reference…',
  footnote: 'Edit footnote…',
  index_mark: 'Edit index entry…',
};
function menuFor(): MenuItem[] {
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
        const t = num().targets.get(node.type === N.citation ? node.attrs.ids[0] : node.attrs.target);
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
          {
            label: 'Span two columns',
            checked: !!(tab ?? fig)!.node.attrs.wide,
            run: toggleAttr('wide', N.table_block, N.figure),
          },
          fig && { label: 'Add picture…', icon: I.ImagePlus, run: () => void morePictures() },
          fig && joinNext(s) && act('Join with the next figure', joinNext, I.Combine),
          ...((fig && !tab && picsOf(fig.node).length > 1
            ? [
                {
                  title: 'Arrange',
                  row: ARRANGE.map(([l, t, ic]) => ({ label: t, icon: ic, run: () => run(arrange(l)) })),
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

// ---------- find ----------
const fq = h('input', { placeholder: 'Find', 'aria-label': 'Find' }),
  fr = h('input', { placeholder: 'Replace with', 'aria-label': 'Replace with' }),
  fc = h('span', { class: 'hint' }),
  fcase = h('input', { type: 'checkbox' });
const setFind = (m: object, show = true) => {
  view.dispatch(view.state.tr.setMeta(findKey, m));
  const f = findKey.getState(view.state)!;
  fc.textContent = f.query ? (f.hits.length ? `${f.index + 1} of ${f.hits.length}` : 'No matches') : '';
  const x = f.hits[f.index];
  if (show && x) {
    const c = isBook(view.state.doc) && !isWhole(view.state) ? nowAt(view.state) : undefined;
    if (c && (x.from < c.from || x.from >= c.to)) {
      view.dispatch(view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(x.from))));
      requestAnimationFrame(() => requestAnimationFrame(() => setFind({})));
      return;
    }
    const d = view.domAtPos(x.from).node;
    (d instanceof Element ? d : d.parentElement)?.scrollIntoView({ block: 'nearest' });
  }
};
const step = (d: number) => setFind({ index: findKey.getState(view.state)!.index + d });
function replace(all: boolean) {
  const f = findKey.getState(view.state)!;
  if (!f.hits.length) return;
  let tr = view.state.tr;
  const like = (t: string) => {
      const r = fr.value;
      return f.matchCase || !r || r !== r.toLowerCase() || f.query !== f.query.toLowerCase() || t === t.toLowerCase()
        ? r
        : t.length > 1 && t === t.toUpperCase()
          ? r.toUpperCase()
          : t[0] !== t[0].toLowerCase()
            ? r[0].toUpperCase() + r.slice(1)
            : r;
    },
    doc = view.state.doc,
    q = f.query.length;
  for (const x of (all ? [...f.hits] : [f.hits[f.index]]).reverse()) {
    if (x.at !== undefined) {
      const n = tr.doc.nodeAt(x.from)!,
        t = n.attrs.text as string;
      tr = tr.replaceWith(
        x.from,
        x.to,
        n.type.create(
          { ...n.attrs, text: t.slice(0, x.at) + like(t.slice(x.at, x.at + q)) + t.slice(x.at + q) },
          null,
          n.marks,
        ),
      );
      continue;
    }
    const m = view.state.doc.resolve(x.from).marksAcross(view.state.doc.resolve(x.to)) ?? [];
    tr = fr.value
      ? tr.replaceWith(x.from, x.to, schema.text(like(doc.textBetween(x.from, x.to)), m))
      : tr.delete(x.from, x.to);
  }
  view.dispatch(tr);
  setFind(all ? {} : { index: findKey.getState(view.state)!.hits.length - (f.hits.length - f.index - 1) });
  if (all) toast(`${f.hits.length} replaced.`);
}
function openFind() {
  findBar.hidden = false;
  const { from, to } = view.state.selection;
  const s = view.state.doc.textBetween(from, to);
  if (s && s.length < 80) fq.value = s;
  fq.focus();
  fq.select();
  setFind({ query: fq.value, index: 0 });
}
function closeFind() {
  const f = findKey.getState(view.state)!,
    x = f.hits[f.index];
  if (x)
    view.dispatch(
      view.state.tr.setSelection(TextSelection.create(view.state.doc, x.at === undefined ? x.from : x.to, x.to)),
    );
  findBar.hidden = true;
  setFind({ query: '' }, false);
  view.focus();
}
fq.addEventListener('input', () => setFind({ query: fq.value, index: 0 }));
fcase.addEventListener('change', () => setFind({ matchCase: fcase.checked }));
fq.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    step(e.shiftKey ? -1 : 1);
  }
});
findBar.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeFind();
});
const fb = (t: string, f: () => void) => h('button', { type: 'button', class: 'plain', onclick: f }, t);
findBar.append(
  fq,
  fb('Previous', () => step(-1)),
  fb('Next', () => step(1)),
  fc,
  h('label', {}, fcase, ' Match case'),
  fr,
  fb('Replace', () => replace(false)),
  fb('Replace all', () => replace(true)),
  h('span', { class: 'grow' }),
  h('button', { class: 'x', type: 'button', 'aria-label': 'Close', onclick: closeFind }, '×'),
);

document
  .getElementById('app')!
  .append(
    top,
    ribbon.dom,
    findBar,
    h('div', { class: 'work' }, outline, canvas, helper, splitter, pdfPane),
    h(
      'footer',
      { class: 'status' },
      words,
      buildInfo,
      checkBtn,
      trackInfo,
      h('span', { class: 'grow' }),
      updInfo,
      backInfo,
      h('button', { type: 'button', 'aria-label': 'Zoom out', onclick: () => zoom(-0.1) }, '−'),
      zoomLab,
      h('button', { type: 'button', 'aria-label': 'Zoom in', onclick: () => zoom(0.1) }, '+'),
    ),
  );

// ---------- editor ----------
function newState(doc: PMNode) {
  for (const p of places) p.alive = false;
  places.clear();
  const k = C.keys({
    inlineMath: () => void equation(false),
    equation: () => void equation(true),
    save: () => void save(),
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
const isField = (s: EditorState) => {
  const p = s.selection.$from.parent;
  return p.isTextblock && p.type !== N.paragraph;
};
let inner = false;
/** A title or caption is one line of text: pasted paragraphs are joined with a space. */
const oneLiner = () => {
  const p = view.state.selection.$from.parent;
  return p.isTextblock && p.type !== N.paragraph && p.type !== N.heading && p.type !== N.bibitem;
};
function oneLine(s: Slice): Slice {
  if (
    !s.content.firstChild?.isBlock ||
    !oneLiner() ||
    (s.content.childCount > 1 && s.content.content.some((n) => !n.type.isInGroup('block') && n.type !== N.bibitem))
  )
    return s;
  const out: PMNode[] = [];
  let all = true;
  s.content.descendants((n) => {
    if (!n.isTextblock) {
      if (n.type !== N.bullet_list && n.type !== N.ordered_list && n.type !== N.list_item) all = false;
      return all;
    }
    if (n.content.size) {
      if (out.length) out.push(schema.text(' '));
      n.forEach((c) => out.push(c));
    }
    return false;
  });
  return all ? new Slice(Fragment.fromArray(out), 0, 0) : s;
}
/** Pastes from Word, Excel, PowerPoint, PDF viewers and drawing programs. Returns false for the editor's own content. */
function paste(e: ClipboardEvent): boolean {
  const cd = e.clipboardData;
  if (inner || !cd) return false;
  const html = cd.getData('text/html'),
    text = cd.getData('text/plain');
  if (/data-pm-slice/.test(html)) return false;
  const s = view.state;
  const pics = imageFiles(cd.files);
  if (
    /^\s*(<\?xml[\s\S]{0,400}?\?>\s*)?(<!--[\s\S]*?-->\s*)?(<!DOCTYPE svg[\s\S]*?>\s*)?<svg[\s>][\s\S]*<\/svg>\s*$/i.test(
      text,
    )
  ) {
    void figure([new File([text], 'pasted.svg', { type: 'image/svg+xml' })]);
    return true;
  }
  if ((isInTable(s) && !pics.length) || (isInTable(s) && /<table/i.test(html))) {
    if (/<table/i.test(html) && fillFromHtml(html)(s, view.dispatch)) return true;
    if (isGrid(text) && fillCells(gridCells(text))(s, view.dispatch)) return true;
  }
  // PowerPoint offers its shapes as SVG text beside a small PNG; the drawing is the better one.
  const drawn = cd.getData('image/svg+xml');
  if (
    /<svg[\s>]/i.test(drawn) &&
    (pics.length || !text.trim()) &&
    !/<(table|p|li)[\s>]/i.test(html.replace(/<p[^>]*>\s*(<!--[\s\S]*?-->)*\s*<\/p>/gi, ''))
  ) {
    void figure([new File([drawn], 'pasted.svg', { type: 'image/svg+xml' })]);
    return true;
  }
  // Edge names the drawing here but hands it out only through the other clipboard, which may ask for permission.
  if (!drawn && pics.length && !text.trim() && [...cd.types].includes('image/svg+xml') && navigator.clipboard?.read) {
    const read = (async () => {
      for (const i of await navigator.clipboard.read())
        if (i.types.includes('image/svg+xml')) {
          const t = await (await i.getType('image/svg+xml')).text();
          if (/<svg[\s>]/i.test(t)) return t;
        }
      return '';
    })();
    void Promise.race([read, new Promise<string>((ok) => setTimeout(() => ok(''), 15000))])
      .catch(() => '')
      .then((t) => {
        if (t) return figure([new File([t], 'pasted.svg', { type: 'image/svg+xml' })]);
        toast(
          'Pasted as a pixel picture. For sharp lines, allow clipboard access when the browser asks, or save the drawing as EMF or SVG and drop the file here.',
          9000,
        );
        return figure(pics.slice(0, 1));
      });
    return true;
  }
  const svg = !text.trim() && /<svg[\s>]/i.test(html);
  if (pics.length && (!text.trim() || !html) && !svg) {
    // One picture offered in several formats: take the sharpest. Several files are several pictures.
    const rank = (f: File) =>
      ['svg', 'emf', 'wmf', 'pdf', 'png', 'tif', 'jp'].findIndex((x) => (f.type + f.name).toLowerCase().includes(x));
    const same =
      pics.length > 1 &&
      new Set(pics.map((f) => f.type)).size === pics.length &&
      new Set(pics.map((f) => f.name.replace(/\.\w+$/, ''))).size === 1;
    void figure(same ? [...pics].sort((a, b) => rank(a) - rank(b)).slice(0, 1) : pics);
    if (pics.length === 1 && /<|PowerPoint|Visio/i.test(html) && /png/.test(pics[0].type))
      toast(
        'Pasted as a pixel picture. For sharp lines in print, use Save as Picture (EMF or SVG) there and drop the file here.',
        9000,
      );
    return true;
  }
  if (s.selection.$from.parent.type === N.bibitem && /\n/.test(text.trim())) {
    const refs = splitRefs(text);
    if (refs.length > 1) {
      const { $from } = s.selection;
      const items = refs.map((r) => N.bibitem.create({ id: newId('ref') }, schema.text(r)));
      view.dispatch(
        $from.parent.content.size
          ? s.tr.insert($from.after(), items)
          : s.tr.replaceWith($from.before(), $from.after(), items),
      );
      return true;
    }
  }
  if (!html) {
    if (isGrid(text) && !isField(s)) {
      run(C.insertBlock(tableFromGrid(text)));
      return true;
    }
    return false;
  }
  const got = readHtml(html);
  if (!got.images.length) {
    insertHtml(got.html);
    return true;
  }
  const rtf = cd.getData('text/rtf');
  void withPictures(got.html, got.images, rtf ? rtfPictures(rtf) : [], pics);
  return true;
}
function insertHtml(html: string) {
  // A list goes on lines of its own, not into the end of a sentence.
  const { $from, empty } = view.state.selection,
    list = /^\s*<(ul|ol)\b/.test(html);
  if (list && empty && $from.depth === 1 && $from.parent.type === N.paragraph && $from.parent.content.size) {
    const end = $from.parentOffset === $from.parent.content.size;
    let tr = view.state.tr.split($from.pos);
    if (!end) tr = tr.split($from.pos);
    tr = tr.setSelection(TextSelection.create(tr.doc, $from.pos + 2));
    view.dispatch(tr);
  }
  inner = true;
  try {
    view.pasteHTML(html);
  } finally {
    inner = false;
  }
  // The cursor must be able to leave a figure or table pasted at the very end.
  const b = C.bibPos(view.state.doc),
    last = view.state.doc.resolve(b).nodeBefore;
  if (last && ['table_block', 'nomenclature', 'figure', 'raw_block'].includes(last.type.name))
    view.dispatch(view.state.tr.insert(b, N.paragraph.create()));
}
async function withPictures(
  html: string,
  images: { id: string; src: string }[],
  rtf: { data: Uint8Array; name: string }[],
  files: File[],
) {
  const place = keepPlace(),
    soon = setTimeout(() => toast('Reading the pictures…', 6e5), 400);
  let lost = 0;
  const local = images.filter((i) => !/^(data|https?|blob):/i.test(i.src));
  for (const im of images) {
    let file: File | null = null;
    try {
      const k = local.indexOf(im);
      if (/^data:/i.test(im.src)) {
        const b = await (await fetch(im.src)).blob();
        file = new File([b], `pasted.${/svg/.test(b.type) ? 'svg' : 'png'}`, { type: b.type });
      } else if (k >= 0 && rtf.length === local.length) file = new File([rtf[k].data as BlobPart], rtf[k].name);
      else if (k >= 0 && files[k]) file = files[k];
      else if (/^https?:/i.test(im.src)) {
        const b = await (
          await fetch(im.src, { credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(8000) })
        ).blob();
        file = new File([b], im.src.split(/[?#]/)[0].split('/').pop() || 'pasted.png', { type: b.type });
      }
    } catch {
      /* counted below */
    }
    const name = file && (await assets.add(file, file.name).catch(() => ''));
    const re = new RegExp(`<figure data-images="\\[\\]" data-pending="${im.id}">([\\s\\S]*?)</figure>`);
    if (name)
      html = html.replace(
        re,
        (_a, c) =>
          `<figure data-id="" data-images="${JSON.stringify([{ asset: name, width: 1, sub: '' }]).replace(/"/g, '&quot;')}">${c}</figure>`,
      );
    else {
      lost++;
      html = html.replace(re, (_a, c) => c.replace(/<\/?figcaption>/g, ''));
    }
  }
  clearTimeout(soon);
  document.querySelector('.toast')?.remove();
  if (!atPlace(place, () => insertHtml(html))) return;
  view.focus();
  if (lost)
    toast(
      `${lost} picture${lost > 1 ? 's' : ''} could not be read from the clipboard. Save ${lost > 1 ? 'them' : 'it'} as a file and use Insert → Figure.`,
      10000,
    );
}
/** The paper as it was when something was last copied from it. */
let copied: EditorState | null = null;
/** What another program or window drops here goes the same way as a paste, at the place under the mouse. */
function dropped(v: EditorView, e: DragEvent, moved: boolean, slice: Slice): boolean {
  if (v.dragging) return dropHere(v, e, slice, moved, (t) => toast(t));
  const d = e.dataTransfer,
    at = v.posAtCoords({ left: e.clientX, top: e.clientY });
  if (!d || !at) return false;
  const html = d.getData('text/html'),
    text = d.getData('text/plain');
  if (!html && !text) return false;
  v.dispatch(v.state.tr.setSelection(TextSelection.near(v.state.doc.resolve(at.pos))));
  v.focus();
  if (!paste({ clipboardData: d } as unknown as ClipboardEvent)) {
    if (html) v.pasteHTML(html);
    else v.pasteText(text);
  }
  return true;
}
const imageFiles = (l: FileList | undefined | null) =>
  [...(l ?? [])].filter(
    (f) =>
      /^image\/|pdf$/.test(f.type) || /\.(png|jpe?g|svgz?|pdf|emf|wmf|emz|wmz|tiff?|gif|webp|bmp|vsdx?)$/i.test(f.name),
  );
/** A jump from the pages of the whole book leaves them as they are; typing builds the chapter again. */
let fromPages = false;
/** Another chapter is on screen: its pages are built next. */
function turned() {
  localStorage.setItem('whole', isWhole(view.state) ? '1' : '0');
  requestAnimationFrame(() => {
    const at = view.coordsAtPos(view.state.selection.head).top - canvas.getBoundingClientRect().top + canvas.scrollTop;
    if (at < canvas.clientHeight * 0.8) canvas.scrollTop = 0;
    canvas.scrollLeft = (canvas.scrollWidth - canvas.clientWidth) / 2;
  });
  if (!fromPages) schedule(150);
  lazyUi();
}
let toldAt = 0;
function mount() {
  view = new EditorView(page, {
    state: newState(blankDoc()),
    nodeViews: nodeViews(
      assets,
      (p) => void editMath(p),
      (p) => void editRaw(p),
    ),
    attributes: { class: 'doc', spellcheck: 'false', lang: 'en', autocorrect: 'off', 'aria-label': 'Paper' },
    transformPastedHTML: (t) => (
      bringRefs(t, view.state.doc),
      inner || /data-pm-slice/.test(t) ? t : readHtml(t).html.replace(/<figure[^>]*data-pending[^>]*>/g, '<figure>')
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
        wide = isWhole(view.state);
      const r = view.state.applyTransaction(tr);
      if (tr.docChanged)
        for (const p of places)
          for (const t of r.transactions) {
            p.from = t.mapping.map(p.from);
            p.to = Math.max(p.from, t.mapping.map(p.to, -1));
          }
      view.updateState(r.state);
      if (!tr.docChanged && (was !== (nowAt(view.state)?.from ?? -1) || wide !== isWhole(view.state))) turned();
      if (tr.getMeta('unrecorded') && Date.now() - toldAt > 6e5) {
        toldAt = Date.now();
        toast(
          'This change is applied, but Track Changes does not record formatting. Your co-authors will not see it marked.',
          7000,
        );
      }
      if (tr.docChanged) {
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
        dirty();
      }
      pages?.update(tr);
      lazyUi();
    },
    handleScrollToSelection: () => alone,
    handlePaste(v, e, slice) {
      return (!inner && !plainPaste && pasteBack(v, e.clipboardData)) || paste(e) || fitPaste(v, slice);
    },
    handleClickOn(v, _p, n, pos, e) {
      if (n.type !== N.figure || !(e.target as HTMLElement).closest('.pics')) return false;
      v.dispatch(v.state.tr.setSelection(NodeSelection.create(v.state.doc, pos)));
      return true;
    },
    handleDrop(v, e, slice, moved) {
      const all = [...(e.dataTransfer?.files ?? [])];
      if (v.dragging || !all.length) return dropped(v, e, !!moved, slice);
      const p = all.find((x) => isPaperFile(x.name) || /\.(paperbackup|texhistory)$/i.test(x.name));
      if (p) {
        void (async () => {
          const g = desk && (await desk.dropped(p));
          if (g) {
            if (g.error || (await makeRoom(g.id))) await take(g);
          } else await openPaper(p);
        })();
        return true;
      }
      const f = imageFiles(e.dataTransfer?.files);
      if (!f.length) return false;
      const at = v.posAtCoords({ left: e.clientX, top: e.clientY });
      if (at) v.dispatch(v.state.tr.setSelection(TextSelection.near(v.state.doc.resolve(at.pos))));
      void figure(f);
      return true;
    },
  });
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
  tableEdges(view, canvas);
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
  // Clicking the empty part of the paper puts the cursor at the nearest text.
  canvas.addEventListener('dragover', (e) => e.preventDefault());
  canvas.addEventListener('drop', (e) => {
    if (!e.defaultPrevented) e.preventDefault();
  });
}

// ---------- spoken comments ----------
const voice: Voice = new Voice({
  view: () => view,
  canvas,
  assets,
  me: () => T.me(),
  paper: () => paperId,
  desk: !!desk,
  save: () => void save(),
  changed: () => {
    voiceUi();
    ribbon.update(view.state);
    second.state();
  },
  panel: (make) => showHelper('Spoken comments', make),
  where: (pos) => {
    let s = '';
    for (const [q, l] of num().headings) if (q < pos) s = `${l}${view.state.doc.nodeAt(q)?.textContent ?? ''}`;
    return s;
  },
  // In a book, the chapter comes on screen first.
  show: (pos) => {
    const c = isBook(view.state.doc) && !isWhole(view.state) ? nowAt(view.state) : undefined;
    if (c && (pos < c.from || pos >= c.to))
      view.dispatch(view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(pos))));
  },
});
function voiceUi() {
  const n = notesOf(view.state.doc).length;
  voicePill.hidden = !n;
  voicePill.lastElementChild!.textContent = `${n} spoken comment${n === 1 ? '' : 's'}`;
}

// ---------- background work: never on the keystroke itself ----------
let uiT = 0,
  saveT: ReturnType<typeof setTimeout> | undefined,
  buildT: ReturnType<typeof setTimeout> | undefined,
  docT: ReturnType<typeof setTimeout> | undefined;
function lazyUi() {
  if (!uiT)
    uiT = requestAnimationFrame(() => {
      uiT = 0;
      ribbon.update(view.state);
      trackUi();
      sheets.update();
    });
}
function trackUi() {
  const l = layoutOf(view.state.doc);
  trackInfo.textContent = `Track Changes: ${l.track ? 'on' : 'off'}`;
  trackPill.lastElementChild!.textContent = trackInfo.textContent;
  for (const b of [trackPill, trackInfo]) {
    b.classList.toggle('on', l.track);
    b.setAttribute('aria-pressed', String(l.track));
  }
  page.classList.toggle('final', l.markup === 'final');
}
let edits = 0,
  savedAt = 0,
  rev = '';
const peers = 'BroadcastChannel' in window ? new BroadcastChannel('ieee-paper-editor') : null;
/** Typing without a pause is stored this often, in milliseconds, so that a crash takes no more than that: every 2 s, and in a long book, where storing takes time, up to every 8 s. */
let keep = 2000,
  firstT = 0;
function dirty() {
  edits++;
  saved.textContent = 'Saving…';
  saved.title = '';
  firstT ||= Date.now();
  clearTimeout(saveT);
  saveT = setTimeout(() => void flush(), Math.max(0, Math.min(500, firstT + keep - Date.now())));
  clearTimeout(docT);
  docT = setTimeout(afterDoc, 350);
  schedule();
}
/** In the installed app: whether the file has the newest words too. Until that is known, it does not say "Saved". */
let fileT: ReturnType<typeof setTimeout> | undefined,
  fileOf: { id: string; name: string } | null = null;
const NOFILE = 'Saved in the app, not in a file yet',
  behind = (n: string) => `Saved in the app, not yet in ${n}`,
  say = (t: string) => {
    saved.textContent = saved.title = t;
  };
function keptInfo() {
  if (!desk) return say(SAVED);
  if (fileOf?.id === paperId) {
    say(fileOf.name ? behind(fileOf.name) : NOFILE);
    fileInfo(1000);
  } else fileInfo(100);
}
function fileInfo(wait: number) {
  clearTimeout(fileT);
  if (!desk) return;
  fileT = setTimeout(async () => {
    const id = paperId,
      at = edits,
      now = () => id === paperId && at === edits && at === savedAt;
    if (!now()) return;
    const f = await desk!.current(id).catch(() => null),
      sum = f && !f.gone ? await sumOf(await zipped()) : '';
    if (!now()) return;
    fileOf = { id, name: f?.name ?? '' };
    backupUi();
    /* Its file is known only now, or has just been made. */ if (f && recorder.disk === 'none') void recorder.settle();
    say(
      !f
        ? NOFILE
        : f.gone
          ? `Saved in the app. ${f.name} is gone from its folder`
          : f.sum === sum
            ? `Saved to ${f.name}`
            : behind(f.name),
    );
  }, wait);
}
let toldPic = '';
let writing: Promise<void> = Promise.resolve();
const flush = () => {
  recorder.capture();
  return (writing = writing.then(store, store));
};
async function store() {
  clearTimeout(saveT);
  firstT = 0;
  if (!paperId || edits === savedAt) return;
  const mine = edits,
    doc = freshen(view.state),
    used = heldAssets(doc);
  try {
    // Another window saved this paper meanwhile: keep both versions instead of overwriting one.
    const t0 = performance.now(),
      json = doc.toJSON();
    keep = Math.min(8000, Math.max(2000, (performance.now() - t0) * 150));
    const next = crypto.randomUUID(),
      put = (was: string) =>
        savePaper(
          { id: paperId, name: paperName, time: Date.now(), rev: next, doc: json },
          [...assets.map.values()].filter((a) => used.has(a.name)),
          was,
        );
    if (!(await put(rev))) {
      paperId = crypto.randomUUID();
      rev = '';
      paperName += ' (this window)';
      nameBox.value = paperName;
      openNow(paperId);
      toast(
        'This paper was also changed in another window. Your version here is now saved as a separate paper; both are in the File menu.',
        12000,
      );
      await put('');
    }
    rev = next;
    savedAt = mine;
    peers?.postMessage({ id: paperId, rev });
    clearRescue(paperId);
    if (edits === mine) keptInfo();
    // The words are safe; the author has to know which picture is not.
    if (refused.length) {
      const l = refused.join(', ');
      if (edits === mine) saved.textContent = 'A picture is not saved. Use Save.';
      if (l !== toldPic) {
        toldPic = l;
        toast(`The text is saved, but there was no room here for ${l}. Use File, Save to keep it in a file.`, 15000);
      }
    } else toldPic = '';
  } catch {
    saved.textContent = desk ? 'Not saved in the app. Use Save.' : 'Not saved in the browser. Use Save.';
  }
}
window.addEventListener('storage', (e) => {
  if (e.key === 'dictionary') {
    S.relearn();
    void S.refresh(view);
  }
});
peers?.addEventListener('message', (e) => {
  if (e.data.id === paperId && e.data.rev !== rev && edits === savedAt) void follow(paperId);
});
/** Takes over what another window saved, unless something was typed here while it loaded: then the next save keeps both versions. */
async function follow(id: string) {
  const at = edits,
    p = await loadPaper(id);
  if (!p || paperId !== id || edits !== at || savedAt !== at) return;
  const top = canvas.scrollTop;
  // Nothing waits between this check and the new page: the settling of the backup comes after it.
  wipe();
  for (const a of p.assets) assets.put(a);
  await setPaper(docFromJSON(p.doc), id, p.name, p.rev ?? '-');
  canvas.scrollTop = top;
}
/** Pictures of a figure copied from another paper come along from the browser's store. */
async function adopt() {
  const gone = [...usedAssets(view.state.doc)].filter((n) => !assets.get(n));
  let got = false;
  for (const n of gone) {
    const a = await findAsset(n).catch(() => undefined);
    if (a) {
      assets.put(a);
      got = true;
    }
  }
  if (got) {
    view.setProps({
      nodeViews: nodeViews(
        assets,
        (p) => void editMath(p),
        (p) => void editRaw(p),
      ),
    });
    dirty();
  }
}
function checkInfo() {
  const j = journalOf(view.state.doc);
  checkBtn.hidden = !j;
  if (!j) return;
  const n = checkPaper(view.state.doc, pageCount).filter((c) => !c.ok).length;
  checkBtn.textContent = n ? `${j.short}: ${n} to check` : `${j.short}: all checks pass`;
}
function afterDoc() {
  const t = view.state.doc.textBetween(0, view.state.doc.content.size, ' ', ' ');
  words.textContent = `${(t.match(/[\p{L}\p{N}][\p{L}\p{N}'’.-]*/gu) ?? []).length} words`;
  if (view$.nav) drawOutline();
  void adopt();
  checkInfo();
  voiceUi();
  helping?.();
  second.state();
  lazyUi();
}
function drawOutline() {
  const n = num();
  outline.replaceChildren(
    h('b', {}, 'Navigation'),
    ...[...n.headings].map(([pos, label]) => {
      const x = view.state.doc.nodeAt(pos)!;
      return h(
        'button',
        {
          type: 'button',
          class: `ol${x.attrs.level}`,
          onclick: () => {
            goTo(view, pos);
            if (narrow.matches) {
              view$.nav = false;
              applyView();
            }
          },
        },
        `${label}${/^(Appendix|Part) /.test(label) ? ': ' : ''}${x.textContent.replace(/\$([^$]*)\$/g, (_, t: string) => t.replace(/\\[a-zA-Z]+(?=\{)|[{}\\]/g, '')) || '(empty heading)'}`,
      );
    }),
  );
}
/** Somebody is typing on the finished page: it is set again at once, and once more in the ordinary way when the hands rest. */
const live = () => !!pages?.on && inPane() && !second.open;
let restT: ReturnType<typeof setTimeout> | undefined;
const wholeBook = () => live() && isBook(view.state.doc) && isWhole(view.state);
let going = false,
  again = false,
  bulk: Engine | null = null;
/** One build after the other, each with the newest text. In a whole book only the chapter with the cursor is set; contents, index and later page numbers follow when the hands rest. */
async function liveBuild() {
  if (going) {
    again = true;
    return;
  }
  going = true;
  try {
    do {
      again = false;
      if (wholeBook()) await compileChapter();
      else await compile(false, false);
    } while (again && live());
  } finally {
    going = false;
  }
}
async function compileChapter() {
  const doc = view.state.doc,
    { list, at } = chapterKey.getState(view.state)!,
    s = list[at];
  if (!pages?.place(at, list.length) || !s || (s.kind !== 'chapter' && s.kind !== 'part') || !bookPages[at]) return;
  engine ??= new Engine();
  const where = new Map<PMNode, number>();
  doc.forEach((n, p) => where.set(n, p));
  const scope = scopeOf(doc),
    mine = paperNo,
    t = toLatex(doc, {
      only: { from: s.from, to: s.to, page: bookPages[at] },
      numbering: computeNumbering(doc),
      final: scope.final,
      skip: new Set([...skipped.keys()].flatMap((n) => where.get(n) ?? [])),
    });
  // Something LaTeX does not accept: the whole build that follows names the problem.
  const r = await engine.compile(t.tex, assets, usedAssets(doc), true).catch(() => null);
  if (!r?.pdf || mine !== paperNo || texError(r.log) || !live()) return;
  const n = texPages(r.log),
    was = pages!.place(at, list.length);
  await pdf!.show(
    r.pdf,
    { doc, scope, parts: [{ from: s.from, to: s.to, page: 0, count: -1 }], slot: at } satisfies Made,
    () => pages!.place(at, list.length),
  );
  if (n && was && n !== was.count && s.kind === 'chapter')
    for (let i = at + 1; i < bookPages.length; i++) bookPages[i] += n - was.count;
}
const scopeOf = (doc: PMNode): Made['scope'] => {
  const targets = num().targets,
    l = layoutOf(doc);
  return {
    top: isBook(doc) ? (l.paper === 'a4' ? 122 : 98) : undefined,
    final: l.markup === 'final',
    label: (id) => targets.get(id)?.num ?? '',
  };
};
function schedule(ms = 450) {
  clearTimeout(restT);
  if (live() && ms === 450 && paperId) {
    clearTimeout(buildT);
    buildT = setTimeout(() => void liveBuild(), 25);
    restT = setTimeout(() => void compile(), wholeBook() ? 2500 : 1200);
    return;
  }
  if (!(view$.pdf || second.open) || !paperId) return;
  clearTimeout(buildT);
  buildT = setTimeout(() => void compile(false, false), ms);
}
let engine: Engine | null = null,
  pdf: PdfView | null = null;
/** Blocks LaTeX rejected, by node: replaced by a marked box so the rest of the paper still builds. */
let autoWas = false;
const skipped = new Map<PMNode, string>();
let lastPre = '';
/** An environment that is never closed would swallow the rest of the paper. */
function unclosed(src: string): string | null {
  if (/\\(def|let|(re)?new(command|environment)|NewDocument\w+)\b/.test(src)) return null;
  const open: string[] = [];
  let t = src.replace(/(^|[^\\])%.*$/gm, '$1');
  for (let m; (m = /\\(begin|end)\s*\{([^{}]*)\}/.exec(t));) {
    t = t.slice(m.index + m[0].length);
    if (m[1] === 'end') {
      if (open.pop() !== m[2]) return `\\end{${m[2]}} has no \\begin`;
    } else if (/^(verbatim|lstlisting|comment)\*?$/.test(m[2])) {
      const e = t.indexOf(`\\end{${m[2]}}`);
      if (e < 0) return `\\begin{${m[2]}} is never closed`;
      t = t.slice(e + 6 + m[2].length);
    } else open.push(m[2]);
  }
  return open.length ? `\\begin{${open.at(-1)}} is never closed` : null;
}
/** The page each part of the book starts on, from the last time the whole book was built. */
let bookPages: number[] = [],
  lastOnly = false,
  countT: ReturnType<typeof setTimeout> | undefined;
const readPages = (doc: PMNode, log: string) => {
  const p = [...log.matchAll(/TEXPAPER \d+ (\d+)/g)].map((m) => Number(m[1]));
  if (p.length === sections(doc).filter((s) => s.kind === 'part' || s.kind === 'chapter').length) bookPages = [1, ...p];
};
/** Which sheets each part of a book is printed on, as the whole build reports it. */
const partsOf = (doc: PMNode, log: string): Made['parts'] => {
  const l = sections(doc),
    p = [0, ...[...log.matchAll(/TEXPAPER \d+ \d+ (\d+)/g)].map((m) => Number(m[1]))],
    end = /TEXPAPEREND (\d+)/.exec(log);
  if (end) p.push(Number(end[1]));
  return p.length === l.length
    ? l.map((s, i) => ({ from: s.from, to: s.to, page: p[i], count: i + 1 < p.length ? p[i + 1] - p[i] : -1 }))
    : [{ from: 0, to: doc.content.size, page: 0, count: -1 }];
};
/** While nothing is typed, the whole book is built once out of sight, so that chapters show their real page numbers. */
async function countPages() {
  const doc = view.state.doc,
    mine = paperNo;
  if (!engine || !isBook(doc) || bookPages.length) return;
  const r = await engine
    .compile(
      toLatex(doc, { trace: true, numbering: computeNumbering(doc), final: layoutOf(doc).markup === 'final' }).tex,
      assets,
      usedAssets(doc),
    )
    .catch(() => null);
  if (!r || mine !== paperNo || bookPages.length) return;
  readPages(doc, r.log);
  if (bookPages.length) schedule(100);
}
async function compile(all = false, calm = true) {
  if (all) clearTimeout(buildT); // a chapter build that still waits would take the place of the whole book
  engine ??= new Engine();
  const quick = live() && !all && !calm;
  const doc = view.state.doc;
  const at = new Map<PMNode, number>();
  doc.forEach((n, p) => at.set(n, p));
  for (const n of skipped.keys()) if (!at.has(n)) skipped.delete(n);
  if (doc.attrs.preamble !== lastPre) {
    skipped.clear();
    lastPre = doc.attrs.preamble;
  }
  const broken = () =>
    doc.forEach((n) => {
      const m = n.type.name === 'raw_block' ? unclosed(n.attrs.latex) : null;
      if (m) skipped.set(n, m);
    });
  broken();
  const now = isBook(doc) && !all && !isWhole(view.state) ? nowAt(view.state) : undefined,
    only =
      now && now.kind !== 'end'
        ? { from: now.from, to: now.to, page: bookPages[chapterKey.getState(view.state)!.at] ?? 1 }
        : undefined;
  const opts = () => ({
    only,
    trace: isBook(doc) && !only,
    numbering: computeNumbering(doc),
    skip: new Set([...skipped.keys()].map((n) => at.get(n)!)),
    final: layoutOf(doc).markup === 'final',
  });
  const mine = paperNo;
  let t = toLatex(doc, opts());
  if (build?.pdf && build.tex === t.tex && !needFig() && (quick || !build.quick)) return;
  const own = wholeBook() && !all,
    eng = own ? (bulk ??= new Engine()) : engine;
  /* a book takes seconds, and typing must not wait for it */ buildInfo.textContent = own
    ? 'Updating contents and page numbers…'
    : 'Building…';
  const figs = figKey();
  try {
    let r = await eng.compile(t.tex, assets, usedAssets(doc), quick);
    if (!r || mine !== paperNo) return;
    let err = texError(r.log);
    const first = r;
    for (let k = 0; err && k < 8 && !stopSkips; k++) {
      let pos = -1;
      for (const [n, p] of t.lines) if (n <= err.line) pos = p;
      const n = pos >= 0 ? doc.nodeAt(pos) : null;
      if (!n || n.type.name === 'bibliography' || skipped.has(n) || doc.resolve(pos).index(0) < 5) break;
      skipped.set(n, err.message);
      t = toLatex(doc, opts());
      const again = await eng.compile(t.tex, assets, usedAssets(doc), quick);
      if (!again || mine !== paperNo) return;
      r = again;
      err = texError(r.log);
    }
    if (err) {
      skipped.clear();
      broken();
      r = first;
      err = texError(r.log);
    }
    if (isBook(doc) && !only) readPages(doc, r.log);
    if (own && live() && view.state.doc !== doc) return; // typed on meanwhile: the next rest builds it again
    lastOnly = !!only;
    if (only && !bookPages.length) {
      clearTimeout(countT);
      countT = setTimeout(() => void countPages(), 2500);
    }
    const same = !!build?.quick && build.tex === r.tex && !!build.pdf;
    build = r;
    made = {
      doc,
      scope: scopeOf(doc),
      parts: only
        ? [{ from: only.from, to: only.to, page: 0, count: -1 }]
        : isBook(doc)
          ? partsOf(doc, r.log)
          : [{ from: 0, to: doc.content.size, page: 0, count: -1 }],
    };
    lines = t.lines;
    lastFigs = figs;
    const gone = err ? [] : texLost(r.log),
      wide = err ? null : texOverfull(r.log),
      tall = err ? null : texTall(r.log),
      bad = [...skipped][0],
      lost = dangling(doc, num().targets).length;
    buildInfo.classList.toggle(
      'bad',
      !!err || !r.pdf || !!t.unsupported.length || !!wide || !!tall || !!gone.length || !!bad || !!lost,
    );
    if (r.pdf) {
      second.pdf();
      if (!same) await showPages();
    }
    pageCount = texPages(r.log);
    const pages = `${pageCount || '?'} page${pageCount === 1 ? '' : 's'}`;
    buildInfo.textContent = err
      ? `LaTeX problem: ${err.message}`
      : bad
        ? `LaTeX problem: ${bad[1]}. Left out of the PDF: ${skipped.size} item${skipped.size > 1 ? 's' : ''}. Click to go there`
        : !r.pdf
          ? 'LaTeX could not build this version'
          : lost
            ? `${lost} reference${lost > 1 ? 's point' : ' points'} at something that was deleted (??). Click to go there`
            : t.unsupported.length
              ? `Not available in the PDF font: ${t.unsupported.slice(0, 8).join(' ')}`
              : gone.length
                ? `LaTeX code points at something that is not in the paper (??): ${gone.slice(0, 3).join(', ')}`
                : tall
                  ? `A figure, table or algorithm is ${Math.round(tall.pt)} pt too tall for the page and is cut off: click to see it`
                  : wide
                    ? `Too wide for its column by ${Math.round(wide.pt)} pt: click to see it`
                    : `${pages}${only ? ' in this chapter' : ''} · built in ${(r.ms / 1000).toFixed(1)} s`;
    buildInfo.title = buildInfo.classList.contains('bad') ? 'Click to go to the problem' : 'Click for the LaTeX log';
    onBuilt();
  } catch (e) {
    buildInfo.textContent = `LaTeX engine: ${(e as Error).message}`;
    buildInfo.classList.add('bad');
  }
}
let pageCount = 0;
const stopSkips = false;
const onBuilt = () => {
  checkInfo();
};
let lastFigs = '';
const figKey = () => [...usedAssets(view.state.doc)].map((n) => `${n}:${assets.get(n)?.data.length}`).join();
const needFig = () => figKey() !== lastFigs;
function showProblem() {
  const bad = [...skipped.keys()][0];
  if (bad) {
    let p = -1;
    view.state.doc.forEach((n, o) => {
      if (n === bad) p = o;
    });
    if (p >= 0) return goTo(view, p);
  }
  const lost = dangling(view.state.doc, num().targets)[0];
  if (lost !== undefined && !texError(build?.log ?? '')) {
    view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, lost)).scrollIntoView());
    (view.nodeDOM(lost) as HTMLElement | null)?.scrollIntoView?.({ block: 'center' });
    return view.focus();
  }
  const e = build && (texError(build.log) ?? texTall(build.log) ?? texOverfull(build.log));
  if (e?.line) {
    let pos = -1;
    for (const [n, p] of lines) if (n <= e.line) pos = p;
    if (pos >= 0) {
      goTo(view, pos);
      return;
    }
  }
  void logDialog(build?.log ?? 'Not built yet.');
}
/** From a line of the PDF to the same words in the editor. -1 when they are not found. */
const flats = new WeakMap<PMNode, string>();
function seek(text: string): number {
  const flat = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
  const want = text
    .split(/\s+/)
    .map(flat)
    .filter((w) => w.length > 1);
  let best = -1,
    score = 0;
  const now = isBook(view.state.doc) && !isWhole(view.state) ? nowAt(view.state) : undefined,
    c = now && now.kind !== 'end' && pageCount && lastOnly ? now : undefined; // the pages shown are this chapter's
  view.state.doc.descendants((n, pos) => {
    if (c && (pos < c.from || pos >= c.to)) return false;
    if (!n.isTextblock) return !n.isAtom;
    const t = n.textBetween(0, n.content.size, ' ', ' ');
    const f = flats.get(n) ?? flat(t);
    flats.set(n, f);
    for (let k = Math.min(want.length, 6); k > 0; k--)
      for (let i = 0; i + k <= want.length; i++) {
        const w = want.slice(i, i + k).join('');
        if (w.length <= score) continue;
        if (f.includes(w)) {
          score = w.length;
          const m = t.toLowerCase().indexOf(want[i]);
          best = pos + 1;
          let left = m;
          if (m >= 0)
            n.forEach((c, o) => {
              if (left >= 0 && c.isText && left < c.text!.length) {
                best = pos + 1 + o + left;
                left = -1;
              } else if (left >= 0) left -= c.isText ? c.text!.length : 1;
            });
        }
      }
    return false;
  });
  return score < 3 ? -1 : best;
}
function locate(text: string) {
  const best = seek(text);
  if (best < 0) return;
  fromPages = !lastOnly;
  try {
    view.dispatch(view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(best))));
  } finally {
    fromPages = false;
  }
  const d = view.domAtPos(best).node;
  (d instanceof Element ? d : d.parentElement)?.scrollIntoView({ block: 'center' });
  view.focus();
}

/** The line somebody types in stays above the keyboard. The second time is for a browser that sets the cursor only after the keyboard is up. */
const inSight = () => {
  if (document.body.classList.contains('kbd') && view.hasFocus() && !alone)
    view.dispatch(view.state.tr.scrollIntoView());
};
let sightT: ReturnType<typeof setTimeout>;
fitKeyboard(
  (up) => ribbon.fold(up),
  () => {
    requestAnimationFrame(inSight);
    clearTimeout(sightT);
    sightT = setTimeout(inSight, 200);
  },
);
splitter.addEventListener('pointerdown', (e) => {
  splitter.setPointerCapture(e.pointerId);
  const mv = (ev: PointerEvent) => {
    pdfPane.style.flexBasis = `${Math.min(innerWidth * 0.7, Math.max(260, innerWidth - ev.clientX))}px`;
  };
  splitter.addEventListener('pointermove', mv);
  splitter.addEventListener(
    'pointerup',
    () => {
      splitter.removeEventListener('pointermove', mv);
      localStorage.setItem('pw', pdfPane.style.flexBasis);
    },
    { once: true },
  );
});
pdfPane.style.flexBasis = localStorage.getItem('pw') ?? '';
addEventListener(
  'keydown',
  (e) => {
    if (
      (e.ctrlKey || e.metaKey) &&
      !e.altKey &&
      e.key.toLowerCase() === 's' &&
      document.querySelector('dialog[open]')
    ) {
      e.preventDefault();
      e.stopPropagation();
      if (!unfinished('Not saved. This is not in the paper yet: finish the box first, then save.')) void save();
    }
  },
  true,
);
addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && !e.defaultPrevented && !document.querySelector('dialog[open]')) {
    const k = e.key.toLowerCase();
    if (k === 's') {
      e.preventDefault();
      void save();
    } else if (k === 'f') {
      e.preventDefault();
      openFind();
    } else if (k === 'o') {
      e.preventDefault();
      void openPaper();
    } else if (
      !(e.target as Element).closest?.('input, textarea, select, [contenteditable=true], .pmbox') &&
      !document.body.classList.contains('filing') &&
      !e.altKey
    ) {
      if (k === 'c' && e.shiftKey) {
        e.preventDefault();
        refMenu();
      } else if (k === '/') {
        e.preventDefault();
        insertMenu();
      }
    }
  }
});
const rescue = () => {
  if (paperId && edits !== savedAt) putRescue(paperId, rev, view.state.doc.toJSON(), paperName);
};
addEventListener('visibilitychange', () => {
  if (document.hidden) {
    rescue();
    void flush();
    void recorder.settle();
  }
});
addEventListener('pagehide', rescue);
addEventListener('beforeunload', (e) => {
  rescue();
  if (!desk && unfinished()) e.preventDefault();
});

mount();
applyView();
backupUi();
void recorder.restoreFolder();
// The browser needs a click before it lets the page write to the folder again.
addEventListener(
  'click',
  () => {
    if (recorder.disk === 'ask') void recorder.resume();
  },
  { once: true, capture: true },
);
startDesk({
  closing: () => voice.finish(),
  id: () => paperId,
  zip: zipped,
  packed: async (f) => {
    const a = new Assets(),
      { doc } = await openFile(f, a);
    return sumOf(await toZip(freshen(newState(doc)), a));
  },
  settle: async () => {
    await flush();
    await recorder.settle();
  },
  restore,
  open: (f) => openPaper(f, true),
  check: () => fileInfo(0),
  lost: () => (edits !== savedAt ? paperName || 'this paper' : ''),
  stored: storedSum,
  save: () => saveDesk(false),
  tell: (t) => (t ? toast(t, 9000) : document.querySelector('.toast')?.remove()),
  badge: updInfo,
  swap,
  ask: (t, ...a) => toast(t, 60000, ...a),
});
const start = async () => {
  if (desk && (await take(await desk.first()))) return;
  // The note of the open paper reaches the disk late, the papers do not: after a crash the newest one counts.
  let id = localStorage.getItem('paper');
  const [last] = await listPapers().catch(() => []);
  if (last && last.time > Number(localStorage.getItem('paperAt') ?? Infinity)) id = last.id;
  if (id && (await restore(id).catch(() => false))) return newest(id);
  await setPaper(await sampleDoc(assets), crypto.randomUUID(), 'Sample paper');
};
void start()
  .then(() => document.fonts.ready)
  .then(() => {
    document.body.dataset.ready = '1';
    setTimeout(() => void warm(), 1500);
  });
// ---------- the program itself ----------
/** Loads the parts that are needed later while nobody waits, so that they work without a connection and after an update. */
async function warm() {
  for (const f of [
    () => import('./pages/pdfjs'),
    () => import('./docx/export'),
    () => loadMathlive(),
    () => import('./files/pictures'),
    () => import('emf-converter'),
    () => import('utif2'),
    () => import('jspdf'),
    () => import('svg2pdf.js'),
  ]) {
    await new Promise((ok) =>
      'requestIdleCallback' in window ? requestIdleCallback(ok, { timeout: 3000 }) : setTimeout(ok, 200),
    );
    await f().catch(() => {});
  }
}
/** Notices a newer version online. It never reloads by itself. */
let looked = 0;
async function look() {
  if (desktop || import.meta.env.DEV || !newVersion.hidden || Date.now() - looked < 3e5) return;
  looked = Date.now();
  try {
    const v = (await (await fetch('./version.json', { cache: 'no-store' })).json()) as { build: string };
    if (v.build && v.build !== __BUILD__) newVersion.hidden = false;
  } catch {
    /* offline */
  }
}
setInterval(() => void look(), 6e5);
addEventListener('visibilitychange', () => {
  if (!document.hidden) void look();
});
addEventListener('unhandledrejection', (e) => {
  if (missingPart(e.reason) && !document.querySelector('dialog[open]')) {
    e.preventDefault();
    void failed('This', e.reason);
  }
});
addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && document.body.classList.contains('calm') && !document.querySelector('dialog[open], .popup'))
    document.body.classList.remove('calm');
});
Object.assign(window, {
  __app: {
    recorder,
    readBackup,
    old: { Attic, shaOf, readBackup },
    get view() {
      return view;
    },
    get build() {
      return build;
    },
    get pages() {
      return pages;
    },
    get pdf() {
      return pdf;
    },
    assets,
    toLatex,
    toZip: zipped,
    open: (f: File) => openPaper(f),
    setDoc: (d: PMNode) => setPaper(d, crypto.randomUUID(), 'Test'),
    schema,
    rawLog,
    voice,
    docx: async () =>
      (await import('./docx/export')).toDocx(
        view.state.doc,
        (n) => assets.get(n),
        await rawPictures(view.state.doc, toLatex(view.state.doc).tex, (engine ??= new Engine()), assets),
      ),
  },
});
void AllSelection;
void DOMSerializer;
void undoDepth;
void redoDepth;
