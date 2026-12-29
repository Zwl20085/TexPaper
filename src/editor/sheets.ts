import type { Node as PMNode } from 'prosemirror-model';
import type { EditorView } from 'prosemirror-view';
import { layoutOf, PAPER, pageText } from '../model/layout';
import { h } from '../ui/dom';

export type Spot = 'first' | 'odd' | 'even' | 'footer' | 'firstFooter';
const GAP = 16;
/** Headers and footers, drawn over each sheet of the page view. Double-click to edit, as in Word. */
export class Sheets {
  dom = h('div', { class: 'sheets' });
  private sig = '';
  private editing = false;
  private timer = 0;
  constructor(
    private page: HTMLElement,
    private view: () => EditorView,
    private commit: (s: Spot, text: string) => void,
  ) {
    this.dom.addEventListener('dblclick', (e) => {
      const t = (e.target as HTMLElement).closest<HTMLElement>('.hf');
      if (t) {
        e.preventDefault();
        this.edit(t);
      }
    });
  }
  mount(paper: HTMLElement) {
    this.page.append(this.dom);
    new ResizeObserver(() => {
      if (!this.timer)
        this.timer = requestAnimationFrame(() => {
          this.timer = 0;
          this.update();
        });
    }).observe(paper);
  }
  private count(doc: PMNode): number {
    const p = PAPER[layoutOf(doc).paper],
      r = this.view().dom.getBoundingClientRect();
    return r.width ? Math.max(1, Math.round(((r.height / r.width) * p.w + GAP) / (p.h + GAP))) : 1;
  }
  update() {
    const doc = this.view().state.doc,
      l = layoutOf(doc);
    if (this.page.dataset.paper !== l.paper) this.page.dataset.paper = l.paper;
    this.page.style.setProperty('--line', String(l.line));
    if (this.page.dataset.look !== l.look) this.page.dataset.look = l.look;
    if (this.page.classList.contains('web') || this.editing) return;
    const n = this.count(doc),
      t = pageText(doc),
      sig = JSON.stringify([n, t, l.paper, !!doc.attrs.running]);
    if (sig === this.sig) return;
    this.sig = sig;
    const step = PAPER[l.paper].h + GAP,
      out: HTMLElement[] = [];
    for (let i = 0; i < n; i++) {
      const odd = i % 2 === 0,
        top: Spot = i === 0 ? 'first' : odd ? 'odd' : 'even',
        low: Spot = i === 0 ? 'firstFooter' : 'footer';
      const num = h('span', { class: 'pn' }, String(i + 1));
      const text = (s: Spot, v: string) =>
        h('span', { class: 'ht', 'data-spot': s, 'data-hint': /oot/.test(s) ? 'Footer' : 'Header' }, v.trim());
      const head = h('div', { class: `hf hh ${top}`, title: 'Double-click to edit the header' }),
        foot = h('div', { class: 'hf ff', title: 'Double-click to edit the footer' });
      const ht = text(top, t[top]);
      head.append(...(t.pageNum !== 'header' ? [ht] : top === 'even' && doc.attrs.running ? [num, ht] : [ht, num]));
      foot.append(text(low, t[low]), ...(t.pageNum === 'footer' ? [num] : []));
      head.style.top = `${i * step}pt`;
      foot.style.top = `${(i + 1) * step - GAP}pt`;
      out.push(head, foot);
    }
    this.dom.replaceChildren(...out);
  }
  /** Opens the header or footer of the sheet in sight. */
  start(foot: boolean, canvas: HTMLElement) {
    const mid = canvas.getBoundingClientRect();
    const all = [...this.dom.querySelectorAll<HTMLElement>(foot ? '.ff' : '.hh')];
    if (!all.length) return;
    const d = (e: HTMLElement) => Math.abs(e.getBoundingClientRect().top - (foot ? mid.bottom : mid.top));
    const t = all.sort((a, b) => d(a) - d(b))[0];
    t.scrollIntoView({ block: foot ? 'end' : 'start' });
    this.edit(t);
  }
  private edit(box: HTMLElement) {
    const t = box.querySelector<HTMLElement>('.ht')!;
    if (this.editing) return;
    this.editing = true;
    const was = t.textContent ?? '',
      spot = t.dataset.spot as Spot;
    this.page.classList.add('hfedit');
    box.classList.add('now');
    box.dataset.name = {
      first: 'First page header',
      odd: 'Header, odd pages',
      even: 'Header, even pages',
      footer: 'Footer',
      firstFooter: 'First page footer',
    }[spot];
    t.contentEditable = 'plaintext-only';
    t.focus();
    getSelection()?.selectAllChildren(t);
    const done = (save: boolean) => {
      t.removeEventListener('blur', blur);
      t.removeEventListener('keydown', key);
      t.contentEditable = 'false';
      this.editing = false;
      this.sig = '';
      this.page.classList.remove('hfedit');
      const v = (t.textContent ?? '').replace(/\s+/g, ' ').trim();
      if (save && v !== was) this.commit(spot, v);
      this.update();
    };
    const blur = () => done(true),
      key = (e: KeyboardEvent) => {
        e.stopPropagation();
        if (e.key === 'Enter' || e.key === 'Escape') {
          e.preventDefault();
          done(e.key === 'Enter');
          this.view().focus();
        }
      };
    t.addEventListener('blur', blur);
    t.addEventListener('keydown', key);
  }
}
