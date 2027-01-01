/** What is on screen: panes, zoom, second screen, editing on the finished page. */
import * as I from 'lucide';
import * as S from '../editor/spell';
import { desk } from '../files/desktop';
import * as T from '../model/track';
import { PageEditor } from '../pages/pageedit';
import { PdfView } from '../pages/pdfview';
import { Second } from '../pages/second';
import { toast } from '../ui/dom';
import { contextMenu } from '../ui/menu';
import { narrow, touch } from '../ui/phone';
import { aloneBtn, buildInfo, flip } from './bars';
import { clickOnPage, openBox, openOnPage } from './boxes';
import { refOf } from './references';
import { build, lastOnly, schedule, showProblem } from './building';
import { menuFor, setPicAtMenu } from './contextmenu';
import { picNow } from './figures';
import { canvas, page, pdfHost, zoomLab } from './frame';
import { locate, seek } from './locating';
import { ribbon } from './ribbon';
import { save } from './saving';
import { spellMenu } from './spelling';
import { app, num, view } from './state';
import { drawOutline } from './storing';
import { toggleTracking } from './tracking';
import { voice } from './voice';

export const view$ = {
  pdf: localStorage.getItem('pdf') !== '0',
  nav: localStorage.getItem('nav') === '1',
  marks: localStorage.getItem('marks') !== '0',
  web: localStorage.getItem('web') === '1' || !CSS.supports('column-wrap', 'wrap'),
  zoom: Number(localStorage.getItem('zoom')) || 1,
};

/** The finished pages in a window of their own. The pane beside the text makes room meanwhile, and comes back when that window closes. */
export const second = new Second({
  state: () => ({
    paper: app.paperId,
    name: app.paperName,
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
export const inPane = () => view$.pdf && !second.open;

export function twoScreens() {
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
export async function showPages() {
  if (!build?.pdf || !inPane()) return;
  if (!pdf) {
    pdf = new PdfView(pdfHost, () => {});
    pages = new PageEditor(pdf, {
      view: () => view,
      open: openOnPage,
      click: clickOnPage,
      ref: (from, no) => {
        const r = refOf(num().refs?.find((x) => x.from === from)?.ids[no - 1] ?? '');
        if (r) void openBox({ kind: 'bibitem', pos: r.pos, node: r.node });
      },
      menu: menuOnPage,
      alone: () => alone,
      move: (tr) => {
        app.fromPages = !lastOnly;
        try {
          view.dispatch(tr);
        } finally {
          app.fromPages = false;
        }
      },
    });
    pdf.watch(
      () => voice.listening,
      (t, click, x, y) => voice.atPos(pages?.posAt(x, y) ?? seek(t), click),
    );
    if (alone) pdf.zoom = pageZoom;
  }
  await pdf.show(build.pdf, app.made ?? undefined);
  followText();
}

/** The finished pages go to the chapter that is on screen, as soon as they have it. */
export function followText() {
  if (app.behind && pages && inPane() && (alone || pages.reveal(view.state.selection.head))) app.behind = false;
}

/** Revising on the finished page: the editor goes out of sight but still does all the work, so undo, Track Changes and saving are the same. */
export let alone = false;
export let pages: PageEditor | null = null;
let pageZoom = Number(localStorage.getItem('pageZoom')) || 0;

export function setAlone(on: boolean) {
  if (on === alone) return;
  if (on) aside = [canvas.scrollLeft, widths()];
  if (on && second.open) second.close();
  if (on && !view$.pdf) view$.pdf = true;
  alone = on;
  document.body.classList.toggle('alone', on);
  // Meanwhile the editor was moved under the cursor on the page (`under` in pageedit.ts).
  canvas.style.transform = '';
  aloneBtn.lastElementChild!.textContent = on ? 'Back to the editor' : 'Edit on this page';
  aloneBtn.classList.toggle('on', on);
  if (on && !pageZoom) pageZoom = Math.min(1, Math.round((980 / Math.max(300, innerWidth - 60)) * 20) / 20);
  if (pdf) pdf.zoom = on ? pageZoom : 0;
  applyView();
  // Out of sight the text has one column and nothing to scroll to, which loses the place.
  if (!on && widths() === aside[1]) canvas.scrollLeft = aside[0];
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

function menuOnPage(x: number, y: number) {
  setPicAtMenu(picNow());
  const s = view.state,
    w = s.selection.empty ? S.typoAt(s, s.selection.from) : undefined;
  if (w) void spellMenu(w).then((m) => contextMenu(x, y, [...m, ...menuFor()], () => view.focus()));
  else contextMenu(x, y, menuFor(), () => view.focus());
}

let fitted = '';
/** How far the text was scrolled to the side, and its widths, before the finished page took its place. */
let aside: [number, string] = [0, ''];
const widths = () => `${canvas.clientWidth} ${page.offsetWidth} ${view$.zoom} ${page.dataset.look}`;
/** In a narrow window the wide empty margins of a book go out of sight first, so that whole lines stay in view. They can be scrolled to. Where somebody scrolled to stays until a width changes. */
export function centre(always = false) {
  if (alone || (!always && widths() === fitted)) return;
  fitted = widths();
  if (page.dataset.look !== 'book' || oneColumn()) return;
  const doc = page.querySelector('.doc');
  if (!doc) return;
  const text =
    doc.getBoundingClientRect().left -
    canvas.getBoundingClientRect().left +
    canvas.scrollLeft +
    parseFloat(getComputedStyle(doc).paddingLeft) * view$.zoom;
  canvas.scrollLeft = Math.min((canvas.scrollWidth - canvas.clientWidth) / 2, text - 20);
}
const sizes = new ResizeObserver(() => centre());
for (const e of [canvas, page]) sizes.observe(e);
// A book that is opened has the look of one only after its page is there.
new MutationObserver(() => centre()).observe(page, { attributes: true, attributeFilter: ['data-look', 'data-paper'] });

function drawZoom() {
  page.style.setProperty('zoom', String(view$.zoom));
  zoomLab.textContent = `${Math.round(view$.zoom * 100)}%`;
  localStorage.setItem('zoom', String(view$.zoom));
}

export function applyView() {
  if (alone && !inPane()) setAlone(false);
  document.body.classList.toggle('nopdf', !inPane());
  document.body.classList.toggle('nonav', !view$.nav);
  page.classList.toggle('web', oneColumn() || alone);
  /* out of sight, the cheaper view will do */ page.classList.toggle('marks', view$.marks);
  drawZoom();
  centre(); // The size that an observer sees does not change with the zoom.
  for (const k of ['pdf', 'nav', 'web', 'marks'] as const) localStorage.setItem(k, view$[k] ? '1' : '0');
  if (view$.nav) drawOutline();
  schedule(0);
  if (view) ribbon.update(view.state);
}

/** On a phone two columns would be cut off or too small to read. The choice for wide screens is kept. */
export const oneColumn = () => view$.web || narrow.matches;

export function zoomPages(z: number) {
  if (!pdf) return;
  pdf.zoom = pageZoom = z;
  localStorage.setItem('pageZoom', String(z));
  pdf.layout();
  zoomLab.textContent = `${Math.round(z * 100)}%`;
}

const nextZoom = (d: number) => Math.min(2, Math.max(0.5, Math.round((view$.zoom + d) * 10) / 10));
export const zoom = (d: number) => {
  if (alone && pdf) return zoomPages(Math.min(3, Math.max(0.3, Math.round(((pdf.zoom || 1) + d) * 20) / 20)));
  view$.zoom = nextZoom(d);
  applyView();
};

/** Ctrl and the wheel over the text make it larger or smaller, and what is under the mouse stays there. Two fingers on a touchpad arrive the same way, in many small turns. */
let turned = 0;
export function wheelZoom(e: WheelEvent) {
  if (!e.ctrlKey) return;
  e.preventDefault(); // Also at the largest and smallest size, or the browser would zoom the whole window.
  const d = e.deltaY * (e.deltaMode ? 40 : 1);
  turned = turned * d < 0 ? d : turned + d;
  // Chromium reports a pinch as 100 · ln(scale), so 10 is one step of 10 %. A notch of a mouse wheel is far more, and is one step too.
  if (Math.abs(turned) < 10) return;
  const z = nextZoom(turned < 0 ? 0.1 : -0.1);
  turned %= 10;
  if (z === view$.zoom) return;
  let at: Element = page;
  for (let x = e.target as Element | null; x && x !== page; x = x.parentElement)
    if (x.parentElement === view.dom) at = x;
  const was = at.getBoundingClientRect();
  view$.zoom = z;
  drawZoom();
  const now = at.getBoundingClientRect(),
    part = (from: number, size: number, p: number) => (size ? (p - from) / size : 0);
  canvas.scrollTop += now.top + part(was.top, was.height, e.clientY) * now.height - e.clientY;
  canvas.scrollLeft += now.left + part(was.left, was.width, e.clientX) * now.width - e.clientX;
  fitted = widths();
}
export const onPage = {
  label: 'Edit final page',
  big: true,
  icon: I.BookOpenCheck,
  tip: 'Shows only the finished LaTeX pages, and lets you change them directly (Ctrl+Alt+P)',
  active: () => alone,
  run: () => setAlone(!alone),
};
export let pdf: PdfView | null = null;
