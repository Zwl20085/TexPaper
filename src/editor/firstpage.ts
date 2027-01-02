import { isPlaceholder } from '../model/journals';
import type { Node as PMNode, ResolvedPos } from 'prosemirror-model';
import { Plugin, PluginKey, TextSelection, type EditorState } from 'prosemirror-state';
import { Decoration, DecorationSet, type EditorView } from 'prosemirror-view';
import { WIDE } from '../latex/here';
import { BOOK, isBook } from '../model/layout';
import { chapterKey, isWhole, nowAt } from './bookview';

/**
 * Word sets the first-page footnote at the foot of the left column. Here it is laid over that place, and two floats keep the
 * text away from it: a thin one down to the footnote, and one as wide as the column and as high as the footnote. A third,
 * as high as both, keeps the browser from making the columns shorter where a two-column block ends them. They stand before the abstract, or behind the last two-column figure or table of the first page, since such a block starts the columns anew.
 */
const key = new PluginKey<number>('firstPage');
const THANKS = 2;
const isWide = (n: PMNode) =>
  (['figure', 'table_block'].includes(n.type.name) && !!n.attrs.wide) ||
  (n.type.name === 'raw_block' && WIDE.test(n.attrs.latex));
const posOf = (doc: PMNode, child: number) => {
  let p = 0;
  for (let i = 0; i < child; i++) p += doc.child(i).nodeSize;
  return p;
};
/** The words a journal paper begins with say nothing in a book: they stand there in grey, and are not printed. */
const placeholders = (doc: PMNode): Decoration[] => {
  const d: Decoration[] = [],
    at = posOf(doc, 2) + 1;
  if (isBook(doc))
    doc.child(2).forEach((p, o) => {
      if (isPlaceholder(p))
        d.push(Decoration.node(at + o, at + o + p.nodeSize, { class: 'noprint', title: 'An example, not printed' }));
    });
  return d;
};
const make = () => {
  const d = document.createElement('div');
  d.className = 'fp';
  d.contentEditable = 'false';
  d.setAttribute('aria-hidden', 'true');
  for (const c of ['fp-all', 'fp-gap', 'fp-foot']) {
    const e = document.createElement('div');
    e.className = c;
    d.append(e);
  }
  return d;
};

class Foot {
  private watch = new ResizeObserver(() => this.fit());
  private seen: Element[] = [];
  private timer = 0;
  private page: HTMLElement;
  private classes: MutationObserver;
  constructor(private view: EditorView) {
    this.page = view.dom.parentElement!;
    this.classes = new MutationObserver(() => this.fit());
    this.classes.observe(this.page, { attributes: true, attributeFilter: ['class', 'data-paper', 'data-look'] });
    this.update(view);
  }
  destroy() {
    this.watch.disconnect();
    this.classes.disconnect();
    clearTimeout(this.timer);
  }
  update(_v: EditorView, old?: EditorState) {
    const s = this.view.state;
    if (
      old &&
      old.doc === s.doc &&
      key.getState(old) === key.getState(s) &&
      chapterKey.getState(old) === chapterKey.getState(s)
    )
      return;
    const k = this.view.dom.children,
      now = [...k].filter((e) => e.matches('.pf-title, .pf-authors, .pf-thanks'));
    if (now.some((e, i) => e !== this.seen[i])) {
      this.watch.disconnect();
      for (const e of now) this.watch.observe(e);
      this.seen = now;
    }
    this.fit();
    if (isBook(this.view.state.doc)) return;
    if (this.view.state.doc.children.some(isWide) || key.getState(this.view.state)! > THANKS) {
      clearTimeout(this.timer);
      this.timer = window.setTimeout(() => this.place(), 200);
    }
  }
  private get on() {
    return !this.page.classList.contains('web');
  }
  /** Points on the first sheet, whatever the zoom: where the text block ends, and how to measure from the top of the sheet. */
  private sheet() {
    const r = this.view.dom.getBoundingClientRect(),
      css = getComputedStyle(this.page),
      pt = (n: string) => parseFloat(css.getPropertyValue(n)),
      k = r.width / pt('--w');
    return { k, end: pt('--mt') + pt('--h'), y: (v: number) => (v - r.top) / k };
  }
  /** Gives the floats their heights. */
  private fit() {
    const s0 = this.view.state,
      book = isBook(s0.doc),
      end = this.page.classList.contains('web') && (!book || (!isWhole(s0) && nowAt(s0)?.kind === 'front'));
    this.page.classList.toggle('foot', this.on && !book);
    this.page.classList.toggle('bfoot', this.on && book);
    this.page.classList.toggle('footend', end);
    if (end) this.below();
    if (!this.on) return;
    const box = this.view.dom.querySelector<HTMLElement>(':scope > .fp'),
      foot = this.view.dom.querySelector<HTMLElement>(':scope > .pf-thanks');
    // Another chapter of a book is on screen, and the title page is out of sight.
    if (!box || !foot || (book && !isWhole(s0) && nowAt(s0)?.kind !== 'front')) return;
    const s = this.sheet();
    if (!(s.k > 0)) return;
    this.symbols(s.k);
    const none = !this.view.state.doc.child(THANKS).textContent.trim(),
      high = none ? 0 : foot.getBoundingClientRect().height / s.k,
      gap = Math.max(0, s.end - s.y(box.getBoundingClientRect().top) - high - 0.4);
    this.page.classList.toggle('nofoot', none);
    const [all, a, b] = box.children as unknown as HTMLElement[],
      set = (e: HTMLElement, v: number) => {
        const t = `${v.toFixed(2)}pt`;
        if (e.style.height !== t) e.style.height = t;
      };
    set(all, none ? 0 : gap + high + 0.2);
    set(a, none ? 0 : gap);
    set(b, high);
  }
  /** In one column the footnote stands below the end of the text, which leaves this much room for it. */
  private below() {
    const foot = this.view.dom.querySelector<HTMLElement>(':scope > .pf-thanks'),
      k = this.page.getBoundingClientRect().width / parseFloat(getComputedStyle(this.page).width);
    if (!foot || !(k > 0)) return;
    const t = `${(foot.getBoundingClientRect().height / k).toFixed(1)}px`;
    if (this.page.style.getPropertyValue('--foot') !== t) this.page.style.setProperty('--foot', t);
  }
  /** The rows of a nomenclature are apart from each other, so the width of the widest symbol is given to all of them. */
  private symbols(k: number) {
    for (const n of this.view.dom.querySelectorAll<HTMLElement>(':scope > .nom')) {
      let w = 32;
      for (const p of n.querySelectorAll('td:first-child:not(:only-child) > p'))
        w = Math.max(w, p.getBoundingClientRect().width / k);
      const t = `${w.toFixed(1)}pt`;
      if (this.page.style.getPropertyValue('--nw') !== t) this.page.style.setProperty('--nw', t);
    }
  }
  /** Finds the last two-column block that the first page has room for above the footnote. */
  private place() {
    if (!this.on || isBook(this.view.state.doc)) return;
    const doc = this.view.state.doc,
      box = this.view.dom.querySelector<HTMLElement>(':scope > .fp'),
      foot = this.view.dom.querySelector<HTMLElement>(':scope > .pf-thanks');
    if (!box || !foot) return;
    box.style.display = 'none';
    const s = this.sheet(),
      limit = s.end - foot.getBoundingClientRect().height / s.k;
    let at = THANKS,
      p = 0;
    doc.forEach((n, _o, i) => {
      if (p >= 0 && isWide(n)) {
        const e = this.view.nodeDOM(posOf(doc, i));
        if (e instanceof HTMLElement && s.y(e.getBoundingClientRect().bottom) <= limit) at = i + 1;
        else p = -1;
      }
    });
    box.style.display = '';
    if (at !== key.getState(this.view.state))
      this.view.dispatch(this.view.state.tr.setMeta(key, at).setMeta('addToHistory', false));
    this.fit();
  }
}
/** The arrow keys go from title to authors to abstract and back, past the footnote, which now stands elsewhere. */
function arrows(view: EditorView, e: KeyboardEvent): boolean {
  const way = { ArrowDown: 'down', ArrowUp: 'up', ArrowRight: 'forward', ArrowLeft: 'backward' }[e.key] as
    'down' | 'up' | 'forward' | 'backward' | undefined;
  if (
    !way ||
    e.shiftKey ||
    e.ctrlKey ||
    e.metaKey ||
    e.altKey ||
    e.isComposing ||
    !view.dom.parentElement?.matches('.foot, .bfoot, .footend')
  )
    return false;
  const { state } = view,
    { $head, empty } = state.selection,
    on = way === 'down' || way === 'forward';
  if (!empty || !$head.depth || !view.endOfTextblock(way)) return false;
  const i = $head.index(0),
    to = on
      ? [1, 3, undefined, way === 'down' ? 4 : undefined][i]
      : [undefined, 0, undefined, 1, way === 'up' ? 3 : undefined][i];
  if (to === undefined) return false;
  const p = posOf(state.doc, to) + 1,
    end = p + state.doc.child(to).content.size;
  let at = on ? p : end;
  if (way === 'down' || way === 'up') {
    const x = view.coordsAtPos($head.pos).left,
      r = view.coordsAtPos(at),
      hit = view.posAtCoords({ left: x, top: (r.top + r.bottom) / 2 });
    if (hit && hit.pos >= p && hit.pos <= end) at = hit.pos;
  }
  view.dispatch(state.tr.setSelection(TextSelection.create(state.doc, at)).scrollIntoView());
  return true;
}
/** Where the mouse is while its button is down. */
let held: { x: number; y: number } | null = null;
const inFoot = ($p: ResolvedPos) => $p.depth > 0 && $p.index(0) === THANKS;
const footOf = (view: EditorView) =>
  view.dom.parentElement?.matches('.foot, .bfoot, .footend')
    ? view.dom.querySelector<HTMLElement>(':scope > .pf-thanks')
    : null;
/** The place in the footnote that is nearest to a point. */
function nearest(view: EditorView, foot: HTMLElement, x: number, y: number): ResolvedPos | null {
  const t = foot.firstElementChild!.getBoundingClientRect(),
    l = foot.lastElementChild!.getBoundingClientRect(),
    clamp = (v: number, a: number, b: number) => Math.min(Math.max(v, a), b);
  const hit = view.posAtCoords({ left: clamp(x, l.left + 1, l.right - 1), top: clamp(y, t.top + 2, l.bottom - 2) }),
    $p = hit && view.state.doc.resolve(hit.pos);
  return $p && inFoot($p) && $p.parent.isTextblock ? $p : null;
}
/** Empty paper: neither text nor anything else to click on. */
const blank = (view: EditorView, foot: HTMLElement, x: number, y: number) => {
  const e = document.elementFromPoint(x, y);
  return !e || e === view.dom || e === foot || !view.dom.contains(e);
};
/** A selection that is dragged out of the footnote over empty paper stays in the footnote; the browser would take the end of the whole text. Over other text it goes there. */
function within(view: EditorView, $a: ResolvedPos, $h: ResolvedPos) {
  const foot = footOf(view);
  if (!held || !foot || !inFoot($a) || $a.pos === $h.pos || !blank(view, foot, held.x, held.y)) return null;
  const $p = nearest(view, foot, held.x, held.y);
  return $p && TextSelection.between($a, $p);
}
/** A click on the empty paper around the footnote (its line, the margin beside and below it) goes to the footnote, not to the end of the text. */
function press(view: EditorView, e: MouseEvent): boolean {
  if (e.button !== 0) return false;
  held = { x: e.clientX, y: e.clientY };
  const foot = footOf(view);
  let from: number | null = null;
  if (foot && !e.shiftKey && e.detail < 2 && (e.target === view.dom || e.target === foot)) {
    const r = foot.getBoundingClientRect(),
      pages = view.dom.parentElement!.matches('.foot, .bfoot'),
      k = r.width / (isBook(view.state.doc) ? BOOK.w : 252),
      $p =
        e.clientY >= r.top && (!pages || (e.clientX <= r.right + 7 * k && e.clientY <= r.bottom + 48 * k))
          ? nearest(view, foot, e.clientX, e.clientY)
          : null;
    if ($p) {
      e.preventDefault();
      from = $p.pos;
      view.focus();
      view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, from)).setMeta('pointer', true));
    }
  }
  const move = (m: MouseEvent) => {
    held = { x: m.clientX, y: m.clientY };
    if (from === null || !foot?.isConnected) return;
    const hit = blank(view, foot, m.clientX, m.clientY)
      ? nearest(view, foot, m.clientX, m.clientY)?.pos
      : view.posAtCoords({ left: m.clientX, top: m.clientY })?.pos;
    if (hit !== undefined && hit !== view.state.selection.head)
      view.dispatch(
        view.state.tr
          .setSelection(TextSelection.between(view.state.doc.resolve(from), view.state.doc.resolve(hit)))
          .setMeta('pointer', true),
      );
  };
  const up = () => {
    removeEventListener('mousemove', move, true);
    removeEventListener('mouseup', up, true);
    setTimeout(() => {
      held = null;
    }, 60);
  };
  addEventListener('mousemove', move, true);
  addEventListener('mouseup', up, true);
  return from !== null;
}
export const firstPage = new Plugin<number>({
  key,
  state: {
    init: () => THANKS,
    apply(tr, at, _old, s) {
      const to = tr.getMeta(key) as number | undefined;
      if (to !== undefined) return to;
      if (!tr.docChanged || at === THANKS) return at; // Behind the same block, wherever it is now.
      const p = tr.mapping.map(posOf(tr.before, at), -1),
        i = s.doc.resolve(Math.min(p, s.doc.content.size)).index(0);
      return i > THANKS && isWide(s.doc.child(i - 1)) ? i : THANKS;
    },
  },
  props: {
    handleKeyDown: arrows,
    createSelectionBetween: within,
    handleDOMEvents: { mousedown: press },
    decorations: (s) =>
      DecorationSet.create(s.doc, [
        Decoration.widget(posOf(s.doc, isBook(s.doc) ? THANKS : Math.min(key.getState(s)!, s.doc.childCount)), make, {
          side: -1,
          key: 'fp',
          ignoreSelection: true,
        }),
        ...placeholders(s.doc),
      ]),
  },
  view: (v) => new Foot(v),
});
