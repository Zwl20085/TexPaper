import type { Node as PMNode } from 'prosemirror-model';
import { Plugin, PluginKey, TextSelection, type EditorState } from 'prosemirror-state';
import { Decoration, DecorationSet, type EditorView } from 'prosemirror-view';
import { isBook } from './layout';

/**
 * Word sets the first-page footnote at the foot of the left column. Here it is laid over that place, and two floats keep the
 * text away from it: a thin one down to the footnote, and one as wide as the column and as high as the footnote. A third,
 * as high as both, keeps the browser from making the columns shorter where a two-column block ends them. They stand before the abstract, or behind the last two-column figure or table of the first page, since such a block starts the columns anew.
 */
const key = new PluginKey<number>('firstPage');
const THANKS = 2;
const isWide = (n: PMNode) => ['figure', 'table_block'].includes(n.type.name) && !!n.attrs.wide;
const posOf = (doc: PMNode, child: number) => { let p = 0; for (let i = 0; i < child; i++) p += doc.child(i).nodeSize; return p; };
const make = () => { const d = document.createElement('div'); d.className = 'fp'; d.contentEditable = 'false'; d.setAttribute('aria-hidden', 'true'); for (const c of ['fp-all', 'fp-gap', 'fp-foot']) { const e = document.createElement('div'); e.className = c; d.append(e); } return d; };

class Foot {
  private watch = new ResizeObserver(() => this.fit()); private seen: Element[] = []; private timer = 0; private page: HTMLElement;
  private classes: MutationObserver;
  constructor(private view: EditorView) {
    this.page = view.dom.parentElement!; this.classes = new MutationObserver(() => this.fit()); this.classes.observe(this.page, { attributes: true, attributeFilter: ['class', 'data-paper', 'data-look'] }); this.update(view);
  }
  destroy() { this.watch.disconnect(); this.classes.disconnect(); clearTimeout(this.timer); }
  update(_v: EditorView, old?: EditorState) {
    if (old && old.doc === this.view.state.doc && key.getState(old) === key.getState(this.view.state)) return;
    const k = this.view.dom.children, now = [...k].filter((e) => e.matches('.pf-title, .pf-authors, .pf-thanks')); if (now.some((e, i) => e !== this.seen[i])) { this.watch.disconnect(); for (const e of now) this.watch.observe(e); this.seen = now; }
    this.fit(); if (this.view.state.doc.children.some(isWide) || key.getState(this.view.state)! > THANKS) { clearTimeout(this.timer); this.timer = window.setTimeout(() => this.place(), 200); }
  }
  private get on() { return !this.page.classList.contains('web') && !isBook(this.view.state.doc); }
  /** Points on the first sheet, whatever the zoom: where the text block ends, and how to measure from the top of the sheet. */
  private sheet() { const r = this.view.dom.getBoundingClientRect(), css = getComputedStyle(this.page), pt = (n: string) => parseFloat(css.getPropertyValue(n)), k = r.width / pt('--w'); return { k, end: pt('--mt') + pt('--h'), y: (v: number) => (v - r.top) / k }; }
  /** Gives the floats their heights. */
  private fit() {
    const end = this.page.classList.contains('web') && !isBook(this.view.state.doc); this.page.classList.toggle('foot', this.on); this.page.classList.toggle('footend', end); if (end) this.below(); if (!this.on) return; const box = this.view.dom.querySelector<HTMLElement>(':scope > .fp'), foot = this.view.dom.querySelector<HTMLElement>(':scope > .pf-thanks'); if (!box || !foot) return;
    const s = this.sheet(); if (!(s.k > 0)) return; this.symbols(s.k); const none = !this.view.state.doc.child(THANKS).textContent.trim(), high = none ? 0 : foot.getBoundingClientRect().height / s.k, gap = Math.max(0, s.end - s.y(box.getBoundingClientRect().top) - high - 0.4);
    this.page.classList.toggle('nofoot', none); const [all, a, b] = box.children as unknown as HTMLElement[], set = (e: HTMLElement, v: number) => { const t = `${v.toFixed(2)}pt`; if (e.style.height !== t) e.style.height = t; }; set(all, none ? 0 : gap + high + 0.2); set(a, none ? 0 : gap); set(b, high);
  }
  /** In one column the footnote stands below the end of the text, which leaves this much room for it. */
  private below() { const foot = this.view.dom.querySelector<HTMLElement>(':scope > .pf-thanks'), k = this.page.getBoundingClientRect().width / parseFloat(getComputedStyle(this.page).width); if (!foot || !(k > 0)) return; const t = `${(foot.getBoundingClientRect().height / k).toFixed(1)}px`; if (this.page.style.getPropertyValue('--foot') !== t) this.page.style.setProperty('--foot', t); }
  /** The rows of a nomenclature are apart from each other, so the width of the widest symbol is given to all of them. */
  private symbols(k: number) {
    for (const n of this.view.dom.querySelectorAll<HTMLElement>(':scope > .nom')) { let w = 32; for (const p of n.querySelectorAll('td:first-child:not(:only-child) > p')) w = Math.max(w, p.getBoundingClientRect().width / k); const t = `${w.toFixed(1)}pt`; if (this.page.style.getPropertyValue('--nw') !== t) this.page.style.setProperty('--nw', t); }
  }
  /** Finds the last two-column block that the first page has room for above the footnote. */
  private place() {
    if (!this.on) return; const doc = this.view.state.doc, box = this.view.dom.querySelector<HTMLElement>(':scope > .fp'), foot = this.view.dom.querySelector<HTMLElement>(':scope > .pf-thanks'); if (!box || !foot) return;
    box.style.display = 'none'; const s = this.sheet(), limit = s.end - foot.getBoundingClientRect().height / s.k; let at = THANKS, p = 0;
    doc.forEach((n, _o, i) => { if (p >= 0 && isWide(n)) { const e = this.view.nodeDOM(posOf(doc, i)); if (e instanceof HTMLElement && s.y(e.getBoundingClientRect().bottom) <= limit) at = i + 1; else p = -1; } });
    box.style.display = ''; if (at !== key.getState(this.view.state)) this.view.dispatch(this.view.state.tr.setMeta(key, at).setMeta('addToHistory', false)); this.fit();
  }
}
/** The arrow keys go from title to authors to abstract and back, past the footnote, which now stands elsewhere. */
function arrows(view: EditorView, e: KeyboardEvent): boolean {
  const way = { ArrowDown: 'down', ArrowUp: 'up', ArrowRight: 'forward', ArrowLeft: 'backward' }[e.key] as 'down' | 'up' | 'forward' | 'backward' | undefined; if (!way || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey || e.isComposing || !view.dom.parentElement?.matches('.foot, .footend')) return false;
  const { state } = view, { $head, empty } = state.selection, on = way === 'down' || way === 'forward'; if (!empty || !$head.depth || !view.endOfTextblock(way)) return false;
  const i = $head.index(0), to = on ? [1, 3, undefined, way === 'down' ? 4 : undefined][i] : [undefined, 0, undefined, 1, way === 'up' ? 3 : undefined][i]; if (to === undefined) return false;
  const p = posOf(state.doc, to) + 1, end = p + state.doc.child(to).content.size; let at = on ? p : end;
  if (way === 'down' || way === 'up') { const x = view.coordsAtPos($head.pos).left, r = view.coordsAtPos(at), hit = view.posAtCoords({ left: x, top: (r.top + r.bottom) / 2 }); if (hit && hit.pos >= p && hit.pos <= end) at = hit.pos; }
  view.dispatch(state.tr.setSelection(TextSelection.create(state.doc, at)).scrollIntoView()); return true;
}
export const firstPage = new Plugin<number>({
  key,
  state: {
    init: () => THANKS,
    apply(tr, at, _old, s) { const to = tr.getMeta(key) as number | undefined; if (to !== undefined) return to; if (!tr.docChanged || at === THANKS) return at; // Behind the same block, wherever it is now.
      const p = tr.mapping.map(posOf(tr.before, at), -1), i = s.doc.resolve(Math.min(p, s.doc.content.size)).index(0); return i > THANKS && isWide(s.doc.child(i - 1)) ? i : THANKS; },
  },
  props: { handleKeyDown: arrows, decorations: (s) => (isBook(s.doc) ? null : DecorationSet.create(s.doc, [Decoration.widget(posOf(s.doc, Math.min(key.getState(s)!, s.doc.childCount)), make, { side: -1, key: 'fp', ignoreSelection: true })])) },
  view: (v) => new Foot(v),
});
