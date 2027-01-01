/** The top line, the buttons of the status line, and the pane of the finished pages. */
import * as I from 'lucide';
import { redo, undo } from 'prosemirror-history';
import { desk } from '../files/desktop';
import { h, icon } from '../ui/dom';
import { showProblem } from './building';
import { pdfHost, saved } from './frame';
import { checkList } from './pagesetup';
import { exportPdf, exportWord, reloadApp, save } from './saving';
import { app, run } from './state';
import { dirty } from './storing';
import { showMarkup, toggleTracking } from './tracking';
import { backupClick, recorder } from './versions';
import { alone, setAlone, twoScreens } from './views';
import { voice } from './voice';

export const nameBox = h('input', {
  class: 'name',
  'aria-label': 'Paper name',
  spellcheck: false,
  onchange: () => {
    app.paperName = nameBox.value.trim() || 'Untitled paper';
    nameBox.value = app.paperName;
    recorder.rename(app.paperName);
    dirty();
  },
});
export const buildInfo = h('button', { class: 'build', type: 'button', onclick: () => showProblem() });
export const trackInfo = h('button', {
  class: 'build',
  type: 'button',
  title: 'Turn Track Changes on or off',
  onclick: () => toggleTracking(),
});
export const hiddenInfo = h(
  'button',
  {
    class: 'build',
    type: 'button',
    hidden: true,
    title: 'The view is “Final, no markup”. Click to see what was deleted, struck through; then you can reject it',
    onclick: () => showMarkup(),
  },
  'Deleted text is hidden. Show it',
);
export const backInfo = h('button', { class: 'build', type: 'button', onclick: () => void backupClick() });
export const checkBtn = h('button', {
  class: 'build',
  type: 'button',
  hidden: true,
  title: 'Compare this paper with the rules of the journal',
  onclick: () => void checkList(),
});
export const aloneBtn = h(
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
export const pdfPane = h(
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
const qa = (ic: I.IconNode, t: string, f: () => void) =>
  h(
    'button',
    { type: 'button', title: t, 'aria-label': t, onclick: f, onmousedown: (e: Event) => e.preventDefault() },
    icon(ic, 16),
  );
export const newVersion = h(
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
export const trackPill = h(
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
export const voicePill = h(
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
export const flip = h(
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
/** The title bar of the installed app; it has no height in a browser. */
const titleText = h('span', {}, 'TexPaper');
export const titleBar = h(
  'div',
  { class: 'titlebar', 'aria-hidden': 'true' },
  h('img', { src: './icons/icon.svg', alt: '' }),
  titleText,
);
desk?.onTitle((t) => {
  titleText.textContent = t;
});
export const top = h(
  'div',
  { class: 'top' },
  qa(I.Save, 'Save (Ctrl+S)', () => void save()),
  qa(I.Undo2, 'Undo (Ctrl+Z)', () => run(undo)),
  qa(I.Redo2, 'Redo (Ctrl+Y)', () => run(redo)),
  quick('Word', I.FileText, 'Export to Word (.docx)', () => void exportWord()),
  quick('PDF', I.FileDown, 'Export to PDF', () => void exportPdf()),
  h('span', { class: 'grow' }),
  h('span', { class: 'namebox' }, nameBox),
  saved,
  h('span', { class: 'grow' }),
  newVersion,
  voicePill,
  flip,
  trackPill,
);
