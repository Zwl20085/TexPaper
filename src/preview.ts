/** The preview window: the finished pages alone, for a second screen. The editor that opened it sends every new build. */
import './style.css';
import * as I from 'lucide';
import { PdfView } from './pages/pdfview';
import { h, icon } from './ui/dom';
import type { FromPreview, ToPreview } from './pages/second';

const editor = window.opener as Window | null;
const say = (m: FromPreview) => editor?.postMessage(m, location.origin);
const status = h(
    'button',
    {
      type: 'button',
      class: 'pvs',
      role: 'status',
      disabled: true,
      onclick: () => {
        say({ t: 'problem' });
        editor?.focus();
      },
    },
    'Waiting for the editor…',
  ),
  name = h('b'),
  level = h('span', { class: 'zl' }),
  host = h('div', { class: 'pdfhost pv', tabIndex: 0 });
const btn = (ic: I.IconNode, label: string, f: () => void, text = '') =>
  h(
    'button',
    { type: 'button', class: 'sm', title: label, 'aria-label': label, onclick: f },
    icon(ic, 17),
    text && h('span', {}, text),
  );
const whole = btn(I.File, 'Fit whole pages, side by side when there is room', () => set('page', 1), 'Whole page'),
  wide = btn(I.MoveHorizontal, 'Fit the width of the window', () => set('width', 1), 'Page width');
document.getElementById('app')!.append(
  h(
    'div',
    { class: 'ph pvh' },
    name,
    status,
    h('span', { class: 'grow' }),
    h('span', { class: 'hint' }, 'Double-click text to find it in the editor'),
    whole,
    wide,
    btn(I.ZoomOut, 'Zoom out (Ctrl+-)', () => step(-0.1)),
    level,
    btn(I.ZoomIn, 'Zoom in (Ctrl++)', () => step(0.1)),
  ),
  host,
);

// The editor's own window comes to the front with the words selected, ready to type.
const pdf = new PdfView(host, (text) => {
  say({ t: 'find', text });
  editor?.focus();
});
let rec = false;
pdf.watch(
  () => rec,
  (text, click) => say({ t: 'at', text, click }),
);
function set(fit: 'page' | 'width', zoom: number) {
  // The same place of the paper stays at the top.
  const at = pdf.place();
  pdf.fit = fit;
  pdf.zoom = Math.min(4, Math.max(0.3, Math.round(zoom * 10) / 10));
  pdf.layout();
  pdf.goTo(at);
  localStorage.setItem('pvfit', fit);
  localStorage.setItem('pvzoom', String(pdf.zoom));
  level.textContent = `${Math.round(pdf.zoom * 100)}%`;
  for (const [b, f] of [
    [whole, 'page'],
    [wide, 'width'],
  ] as const) {
    b.classList.toggle('on', fit === f);
    b.setAttribute('aria-pressed', String(fit === f));
  }
}
const step = (d: number) => set(pdf.fit, (pdf.zoom || 1) + d);
set(localStorage.getItem('pvfit') === 'width' ? 'width' : 'page', Number(localStorage.getItem('pvzoom')) || 1);

let linked = false,
  paper = '',
  showing: Promise<unknown> = Promise.resolve(),
  next: Uint8Array | null = null;
/** Only the newest build is drawn when they come faster than the pages can be. */
const show = (d: Uint8Array) => {
  const busy = !!next;
  next = d;
  if (!busy)
    showing = showing
      .then(async () => {
        const n = next!;
        next = null;
        const top = turn;
        turn = false;
        await pdf.show(n);
        if (top) host.scrollTop = 0;
      })
      .catch((e) => console.error(e));
};
let turn = false;
addEventListener('message', (e: MessageEvent<ToPreview>) => {
  // A page that is just going away is no longer named as the source.
  if (e.origin !== location.origin || (e.source && e.source !== editor)) return;
  const m = e.data;
  if (m.t === 'bye') {
    linked = false;
    return;
  }
  linked = true;
  if (m.t === 'pdf') return show(m.pdf);
  if (m.t !== 'state') return;
  const s = m.state;
  rec = s.rec;
  if (paper && s.paper !== paper) turn = true;
  paper = s.paper;
  name.textContent = s.name;
  document.title = `${s.name} - Preview - TexPaper`;
  status.textContent = s.status;
  status.title = s.status;
  status.classList.toggle('bad', s.bad);
  status.disabled = !s.bad;
});
// Asked again until the editor answers: it may still be starting, or have been reloaded.
const hello = () => {
  if (!editor || editor.closed) {
    window.close();
    status.textContent = 'The editor was closed. Open the preview again from the editor.';
  } else if (!linked) say({ t: 'hello' });
};
hello();
setInterval(hello, 500);
addEventListener('pagehide', () => say({ t: 'gone' }));
addEventListener('keydown', (e) => {
  if (!e.ctrlKey && !e.metaKey) return;
  const f = {
    s: () => say({ t: 'save' }),
    '-': () => step(-0.1),
    '+': () => step(0.1),
    '=': () => step(0.1),
    0: () => set(pdf.fit, 1),
  }[e.key.toLowerCase()];
  if (f) {
    e.preventDefault();
    f();
  }
});
host.addEventListener(
  'wheel',
  (e) => {
    if (e.ctrlKey) {
      e.preventDefault();
      step(e.deltaY < 0 ? 0.1 : -0.1);
    }
  },
  { passive: false },
);
host.focus();
