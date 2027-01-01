import { Plugin, type EditorState } from 'prosemirror-state';
import { Decoration, DecorationSet, type EditorView } from 'prosemirror-view';
import type { Numbering } from '../model/numbering';
import { BOOK, isBook, layoutOf, PAPER } from '../model/layout';
import { chapterKey, drawNotes, inFlow, isWhole, nowAt } from './bookview';
import { numberingKey } from './plugins';

/**
 * The footnotes of a book stand at the foot of the page that holds their mark, as in the PDF. They are drawn over that place,
 * and floats keep the text away from it. The floats start behind the chapter title and follow each other down the pages: one
 * without width as far as the notes of a page, then one as wide as the page and as high as those notes, and so on.
 * Without pages on screen, the notes are listed at the end of the chapter instead; see chapterLists in bookview.ts.
 */
type Note = NonNullable<Numbering['notes']>[number] & { i: number };
/** Points: between the text and the first note, and what is left free so that rounding never pushes a float to the next page. */
const RULE = 9,
  SLACK = 0.4;

/** The notes of the chapter on screen, when it is shown in pages. */
function onScreen(s: EditorState): Note[] {
  const at = isBook(s.doc) && !isWhole(s) && !inFlow(s) ? nowAt(s) : undefined;
  if (!at || at.kind === 'front') return [];
  return numberingKey
    .getState(s)!
    .num.notes!.map((n, i) => ({ ...n, i }))
    .filter((n) => n.chapter === at.from);
}

class Notes {
  private layer = document.createElement('div');
  /** Points kept free at the foot of each page. */
  private kept: number[] = [];
  /** Pages where no room can be made, since what holds the mark would go away from it for ever, such as a table longer than a page. Their notes stand in the margin below the text. */
  private tight = new Set<number>();
  private typed = true;
  private turned = true;
  private high = new Map<string, number>();
  private frame = 0;
  private later = 0;
  private drawn = '';
  private watch: ResizeObserver;
  private classes: MutationObserver;
  private page: HTMLElement;
  private again = () => this.soon();
  private fonts = () => {
    this.high.clear();
    this.soon();
  };
  constructor(private view: EditorView) {
    this.page = view.dom.parentElement!;
    this.layer.className = 'pnotes';
    this.page.append(this.layer);
    this.watch = new ResizeObserver(this.again);
    this.watch.observe(view.dom);
    this.classes = new MutationObserver(this.again);
    this.classes.observe(this.page, { attributes: true, attributeFilter: ['class', 'data-paper', 'data-look'] });
    view.dom.addEventListener('load', this.again, true);
    document.fonts.addEventListener('loadingdone', this.fonts);
    this.soon();
  }
  destroy() {
    this.watch.disconnect();
    this.classes.disconnect();
    this.view.dom.removeEventListener('load', this.again, true);
    document.fonts.removeEventListener('loadingdone', this.fonts);
    cancelAnimationFrame(this.frame);
    clearTimeout(this.later);
    this.layer.remove();
  }
  update(_v: EditorView, old: EditorState) {
    const s = this.view.state;
    if (old.doc === s.doc && chapterKey.getState(old) === chapterKey.getState(s)) return;
    // Another chapter: its room is made before it is seen, so that the place somebody jumped to stays in sight.
    if (nowAt(old)?.from !== nowAt(s)?.from && old.doc === s.doc) this.turned = true;
    this.typed = true;
    this.soon();
  }
  private soon() {
    if (!isBook(this.view.state.doc) && !this.drawn) return;
    this.frame ||= requestAnimationFrame(() => {
      this.frame = 0;
      this.fit();
    });
  }
  private fit() {
    const s = this.view.state,
      notes = this.page.classList.contains('web') ? [] : onScreen(s),
      box = this.view.dom.querySelector<HTMLElement>(':scope > .pn-room'),
      width = this.view.dom.getBoundingClientRect().width;
    clearTimeout(this.later);
    if (!notes.length || !box || !width) {
      if (this.drawn) this.layer.replaceChildren();
      this.drawn = '';
      if (!notes.length) {
        this.kept = [];
        this.tight.clear();
      }
      return;
    }
    const l = PAPER[layoutOf(s.doc).paper],
      k = width / l.w,
      step = l.h + 16,
      top = (l.h - BOOK.text) / 2,
      end = top + BOOK.text;
    this.heights(notes, k);
    /** Where things stand now: the page of each note's mark, and where the floats begin. */
    const look = () => {
      const y0 = this.view.dom.getBoundingClientRect().top,
        y = (v: number) => (v - y0) / k,
        b = y(box.getClientRects()[0].top),
        base = Math.max(0, Math.floor(b / step));
      let was = 0;
      const at = notes.map((n) => {
        const d = this.view.nodeDOM(n.pos),
          r = d instanceof HTMLElement ? d.getClientRects()[0] : undefined;
        // A mark that is not laid out goes with the one before it.
        return (was = r ? Math.max(0, Math.floor(y((r.top + r.bottom) / 2) / step)) : was);
      });
      return { at, base, gap: base * step + end - b };
    };
    const most = BOOK.text - 60;
    /** What these notes need, in points. */
    const sum = (l: Note[]) => l.reduce((x, n) => x + this.high.get(`${n.num} ${n.text}`)!, l.length ? RULE : 0);
    // A page full of notes still has to hold some text.
    const need = (at: number[], p: number) =>
      this.tight.has(p) ? 0 : Math.min(sum(notes.filter((_, i) => at[i] === p)), most);
    /** Writes the heights of the floats. */
    const room = ({ base, gap }: { base: number; gap: number }) => {
      const want: number[] = [];
      let free = gap - SLACK;
      for (let p = base; p < this.kept.length; p++) {
        const h = this.kept[p] ?? 0;
        if (h && free > h) {
          want.push(free - h, h);
          free = 0;
        }
        free += BOOK.text;
      }
      while (box.children.length > want.length) box.lastChild!.remove();
      want.forEach((h, i) => {
        const e = (box.children[i] ?? box.appendChild(document.createElement('div'))) as HTMLElement,
          t = `${h.toFixed(2)}pt`;
        if (i % 2) e.className = 'pn-foot';
        if (e.style.height !== t) e.style.height = t;
      });
    };
    room(look());
    let now = look();
    const bad = () => {
      for (let p = now.base; p <= Math.max(this.kept.length - 1, ...now.at); p++)
        if (Math.abs(need(now.at, p) - (this.kept[p] ?? 0)) > 0.05) return p;
      return -1;
    };
    let from = bad();
    // What was too long for its page may have become shorter.
    if (this.typed && this.tight.size) from = Math.min(...this.tight, from < 0 ? Infinity : from);
    this.typed = false;
    this.draw(notes, now.at, step, end);
    if (from < 0) return;
    // While somebody types, the notes only follow their marks. The room for them is made in the next pause.
    const solve = () => {
      const hold = this.holdStill();
      this.kept.length = Math.min(this.kept.length, from);
      room(now);
      now = look();
      for (const p of [...this.tight]) if (p >= from) this.tight.delete(p);
      /** The page that a mark was pushed away from. */
      const pushed = new Map<number, number>();
      const last = () => Math.max(...now.at);
      let rounds = 0;
      for (let p = Math.max(from, now.base); p <= last() && rounds < 200; p++) {
        const h = need(now.at, p);
        if (!h) continue;
        rounds++;
        const set = (x: number) => {
          this.kept[p] = x;
          room(now);
          now = look();
        };
        const all = now.at.flatMap((q, i) => (q === p ? [i] : [])),
          whole = (k: number) => sum(all.slice(0, k).map((i) => notes[i]));
        set(h);
        if (all.every((i) => now.at[i] === p) && (all.length < 2 || whole(all.length) <= most)) continue;
        // Not all of them fit. Each mark that stays with its note is kept. The first that does not goes to the next page, with its note and all after it.
        let k = 0;
        for (; k < all.length && (!k || whole(k + 1) <= most); k++) {
          set(Math.min(whole(k + 1), most));
          if (now.at[all[k]] !== p) break;
        }
        if (k === all.length) continue;
        const first = all[k],
          back = k ? Infinity : (pushed.get(first) ?? Infinity);
        if (!pushed.has(first)) pushed.set(first, p);
        if (back === Infinity) {
          // No more room than it takes to keep that mark away, so that the page fills up again as far as it goes.
          let low = k ? whole(k) : 0,
            high = Math.min(whole(k + 1), most);
          set(high);
          while (now.at[first] === p && high < BOOK.text - 14) set((high = Math.min(high + 60, BOOK.text - 14)));
          while (high - low > 6) {
            const mid = (low + high) / 2;
            set(mid);
            if (now.at[first] === p) low = mid;
            else high = mid;
          }
          set(high);
          continue;
        }
        // Pushed a second time: it cannot stand above its note on any page, so it goes back to where it was.
        this.tight.add(back);
        this.kept.length = back;
        for (const [i, q] of pushed) if (q >= back) pushed.delete(i);
        room(now);
        now = look();
        p = back;
      }
      hold();
      this.draw(notes, now.at, step, end);
    };
    if (this.turned) solve();
    else this.later = window.setTimeout(solve, 120);
    this.turned = false;
  }
  /** Keeps what is in sight where it is: the line of the cursor, or else the block at the top. */
  private holdStill(): () => void {
    const scroll = this.page.parentElement;
    if (!scroll) return () => {};
    const box = scroll.getBoundingClientRect(),
      seen = (r: DOMRect) => r.height > 0 && r.bottom > box.top && r.top < box.bottom,
      head = this.view.state.selection.head,
      top = () => {
        try {
          const c = this.view.coordsAtPos(head);
          return new DOMRect(c.left, c.top, 1, c.bottom - c.top);
        } catch {
          return new DOMRect();
        }
      },
      block = seen(top()) ? null : [...this.view.dom.children].find((e) => seen(e.getBoundingClientRect())),
      at = () => (block ? block.getBoundingClientRect().top : top().top),
      // A block that began above the window says nothing about what is in sight after it went to another page.
      was = at(),
      y = scroll.scrollTop;
    return () => {
      if (block && was < box.top) {
        if (scroll.scrollTop !== y) scroll.scrollTop = y;
        return;
      }
      const d = at() - was;
      if (Math.abs(d) > 0.5) scroll.scrollTop += d;
    };
  }
  /** Measures the notes that were not measured yet, each on its own. */
  private heights(notes: Note[], k: number) {
    const todo = notes.filter((n) => !this.high.has(`${n.num} ${n.text}`));
    if (!todo.length) return;
    const e = drawNotes(todo);
    e.className = 'pn-page';
    e.style.visibility = 'hidden';
    this.layer.append(e);
    [...e.children].forEach((c, i) =>
      this.high.set(`${todo[i].num} ${todo[i].text}`, c.getBoundingClientRect().height / k),
    );
    e.remove();
  }
  private draw(notes: Note[], at: number[], step: number, end: number) {
    const sig = JSON.stringify([step, [...this.tight], notes.map((n, i) => [n.i, n.num, n.text, n.gone, at[i]])]);
    if (sig === this.drawn) return;
    this.drawn = sig;
    this.layer.replaceChildren(
      ...[...new Set(at)].map((p) => {
        const e = drawNotes(notes.filter((_, i) => at[i] === p));
        e.className = this.tight.has(p) ? 'pn-page below' : 'pn-page';
        e.style.top = `${p * step + end}pt`;
        return e;
      }),
    );
  }
}
const room = () => {
  const d = document.createElement('div');
  d.className = 'pn-room';
  d.contentEditable = 'false';
  d.setAttribute('aria-hidden', 'true');
  return d;
};
export const pageNotes = new Plugin({
  props: {
    decorations(s) {
      const c = onScreen(s).length ? nowAt(s) : undefined,
        head = c && s.doc.nodeAt(c.from);
      return head
        ? DecorationSet.create(s.doc, [
            Decoration.widget(c.from + head.nodeSize, room, {
              side: -3,
              key: `room${s.doc.resolve(c.from).index(0)}`,
              ignoreSelection: true,
            }),
          ])
        : null;
    },
  },
  view: (v) => new Notes(v),
});
