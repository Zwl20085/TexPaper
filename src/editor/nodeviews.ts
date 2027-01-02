import { gridOf, letter, rowsOf, sizeCell } from '../model/figures';
import { WIDE } from '../latex/here';
import { isBook } from '../model/layout';
import type { Node as PMNode } from 'prosemirror-model';
import { NodeSelection, TextSelection } from 'prosemirror-state';
import type { EditorView, NodeView, NodeViewConstructor } from 'prosemirror-view';
import type { Assets } from '../files/assets';
import type { FigImage } from '../model/schema';
import { renderMath } from '../model/math';

const el = (tag: string, cls = '') => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  return e;
};

/** Puts a caption of (a), (b), … that is still being written into the paper. */
export let keepCaption: () => void = () => {};

export function nodeViews(
  assets: Assets,
  onEditMath: (pos: number) => void,
  onEditRaw: (pos: number) => void,
): Record<string, NodeViewConstructor> {
  class MathView implements NodeView {
    dom: HTMLElement;
    body: HTMLElement;
    constructor(
      public node: PMNode,
      view: EditorView,
      getPos: () => number | undefined,
    ) {
      const block = node.type.name === 'equation';
      this.dom = el(block ? 'div' : 'span', block ? 'eq' : 'im');
      this.body = el(block ? 'div' : 'span', 'mb');
      this.dom.append(this.body);
      this.draw();
      this.dom.addEventListener('dblclick', (e) => {
        e.preventDefault();
        const p = getPos();
        if (p !== undefined) {
          view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, p)));
          onEditMath(p);
        }
      });
    }
    draw() {
      const l = this.node.attrs.latex as string;
      if (l.trim()) this.body.innerHTML = renderMath(l, this.node.type.name === 'equation');
      else {
        this.body.textContent = 'Type equation here';
      }
      this.dom.classList.toggle('blank', !l.trim());
    }
    update(n: PMNode) {
      if (n.type !== this.node.type) return false;
      const ch = n.attrs.latex !== this.node.attrs.latex;
      this.node = n;
      if (ch) this.draw();
      return true;
    }
    ignoreMutation() {
      return true;
    }
  }
  interface Writing {
    of: FigureView;
    i: number;
    keep(): void;
    /** Closes the field and gives the figure to go on in. */
    end(v?: string): FigureView;
  }
  const figureAt = new WeakMap<Node, FigureView>();
  /** The caption of a picture that is being written. */
  let writing: Writing | null = null;
  keepCaption = () => writing?.keep();
  class FigureView implements NodeView {
    dom = el('figure', 'fig');
    pics = el('div', 'pics');
    contentDOM = el('div', 'capwrap');
    constructor(
      public node: PMNode,
      public view: EditorView,
      public getPos: () => number | undefined,
    ) {
      this.pics.contentEditable = 'false';
      this.dom.append(this.pics, this.contentDOM);
      figureAt.set(this.dom, this);
      this.draw();
    }
    draw() {
      const imgs = this.node.attrs.images as FigImage[];
      this.dom.classList.toggle('wide', this.node.attrs.wide);
      this.pics.textContent = '';
      const many = imgs.length > 1,
        cell = gridOf(this.node),
        rows = many ? rowsOf(imgs) : [];
      this.pics.classList.toggle('many', many);
      this.pics.classList.toggle('cells', !!cell);
      this.pics.classList.toggle('framed', !!cell && this.node.attrs.frame);
      imgs.forEach((im, i) => {
        const box = el('div', 'pic');
        box.style.width = `${im.width * 100}%`;
        // In a grid the picture stands in the middle of its cell.
        const hold = cell ? el('div', 'cell') : box;
        if (cell) {
          hold.style.aspectRatio = String(im.width / cell);
          box.append(hold);
        }
        const img = el('img') as HTMLImageElement;
        img.draggable = false;
        const a = assets.get(im.asset);
        if (a) {
          img.width = a.w;
          img.height = a.h;
          img.src = assets.url(im.asset);
          hold.append(img);
        } else if (many && !im.asset) {
          hold.classList.add('empty');
          hold.title = 'Click to choose a picture, or drop one here';
          hold.textContent = '+';
        } else {
          const m = el('div', 'missing');
          m.textContent = `Missing: ${im.asset}`;
          hold.append(m);
        }
        if (many) {
          const s = el('div', 'subcap');
          this.label(s, i);
          s.title = 'Click to write the caption of this picture';
          // Already at the press of the button: a field that closes on the way must not swallow the click.
          s.addEventListener('mousedown', (e) => {
            if (e.button || (e.target as Element).closest('.subtext')) return;
            e.preventDefault();
            const of = writing?.of,
              to = writing?.end();
            (of === this && to ? to : this).write(i);
          });
          box.append(s);
        }
        const h = el('span', 'grip');
        h.title = 'Drag to resize';
        h.addEventListener('pointerdown', (e) => this.resize(e, i, box, h));
        box.append(h);
        this.pics.append(box);
        if (many) box.style.order = String(2 * i);
      });
      // Behind all pictures, so that their places count as before.
      for (const r of rows.slice(1))
        if (imgs[r[0]].br) {
          const b = el('div', 'rowend');
          b.style.order = String(2 * r[0] - 1);
          this.pics.append(b);
        }
      if (!imgs.length) {
        const m = el('div', 'missing');
        m.textContent = 'No picture yet. Use Figure → Add picture.';
        this.pics.append(m);
      }
    }
    /** The letter and the caption below one picture. */
    label(s: HTMLElement, i: number) {
      s.replaceChildren(`(${letter(i)}) `);
      for (const x of ((this.node.attrs.images as FigImage[])[i]?.sub ?? '').split(/(\$[^$]+\$)/))
        if (/^\$.+\$$/.test(x)) {
          const m = el('span');
          m.innerHTML = renderMath(x.slice(1, -1), false);
          s.append(m);
        } else s.append(x);
    }
    /** The caption of one picture is written where it stands. Enter ends it, Tab goes on to the next one. `from` is a field that goes on here. */
    write(i: number, from?: { text: string; a: number; b: number }) {
      const s = this.pics.querySelectorAll<HTMLElement>('.subcap')[i],
        was = (this.node.attrs.images as FigImage[])[i]?.sub;
      if (!s || was === undefined || !this.view.editable || writing || this.node.attrs.tc?.kind === 'del') return;
      const box = el('textarea', 'subtext') as HTMLTextAreaElement;
      box.value = from?.text ?? was;
      box.rows = 1;
      box.spellcheck = true;
      box.setAttribute('aria-label', `Caption of picture (${letter(i)})`);
      s.replaceChildren(`(${letter(i)}) `, box);
      let soon: ReturnType<typeof setTimeout> | undefined,
        typing = false;
      const shut = () => {
        clearTimeout(soon);
        writing = null;
        if (this.stale) this.draw();
        else this.label(s, i);
        this.stale = false;
      };
      /** Puts the text into the paper. With Track Changes on, the figure may be struck and a changed copy stand behind it: gives the one that counts. */
      const put = (v = box.value): FigureView => {
        clearTimeout(soon);
        const p = this.getPos(),
          im = this.node.attrs.images as FigImage[],
          sub = v.replace(/\s+/g, ' ').trim();
        if (p === undefined || !im[i] || im[i].sub === sub) return this;
        this.view.dispatch(
          this.view.state.tr.setNodeAttribute(
            p,
            'images',
            im.map((x, k) => (k === i ? { ...x, sub } : x)),
          ),
        );
        if (this.node.attrs.tc?.kind !== 'del') return this;
        const d = this.view.state.doc,
          at = this.getPos();
        if (at === undefined) return this;
        const near = [at + this.node.nodeSize, at - (d.resolve(at).nodeBefore?.nodeSize ?? 0)];
        for (const q of near)
          if (q !== at && d.nodeAt(q)?.type === this.node.type && d.nodeAt(q)!.attrs.images[i]?.sub === sub)
            return figureAt.get(this.view.nodeDOM(q) as Node) ?? this;
        return this;
      };
      const keep = () => {
        const to = put();
        if (to === this || writing !== me) return;
        const go = { text: box.value, a: box.selectionStart, b: box.selectionEnd };
        shut();
        to.write(i, go);
      };
      const end = (v?: string): FigureView => {
        if (writing !== me) return this;
        const to = put(v);
        shut();
        return to;
      };
      const me: Writing = { of: this, i, keep, end };
      writing = me;
      box.addEventListener('compositionstart', () => {
        typing = true;
      });
      box.addEventListener('compositionend', () => {
        typing = false;
      });
      box.addEventListener('input', () => {
        clearTimeout(soon);
        // A pause in writing saves, as it does in the text.
        const later = () => (typing ? (soon = setTimeout(later, 400)) : keep());
        soon = setTimeout(later, 400);
      });
      box.addEventListener('keydown', (e) => {
        if (e.isComposing) return;
        if (e.ctrlKey || e.metaKey) {
          if (e.key.toLowerCase() === 's') keep();
          return;
        }
        const n = (this.node.attrs.images as FigImage[]).length,
          next = i + (e.shiftKey ? -1 : 1);
        if (e.key === 'Tab' && next >= 0 && next < n) {
          e.preventDefault();
          end().write(next);
        } else if (e.key === 'Enter' || e.key === 'Tab' || e.key === 'Escape') {
          e.preventDefault();
          end(e.key === 'Escape' ? was : undefined).toCaption();
        } else return;
        e.stopPropagation();
      });
      box.addEventListener('blur', () => end());
      box.focus();
      if (from) box.setSelectionRange(from.a, from.b);
      else box.setSelectionRange(was.length, was.length);
    }
    /** What is typed next goes into the caption of the whole, not to where the cursor was before. */
    toCaption() {
      const p = this.getPos();
      if (p !== undefined)
        this.view.dispatch(
          this.view.state.tr.setSelection(
            TextSelection.create(this.view.state.doc, p + 2 + this.node.firstChild!.content.size),
          ),
        );
      this.view.focus();
    }
    /** Something else than the caption that is being written has changed. */
    stale = false;
    resize(e: PointerEvent, i: number, box: HTMLElement, h: HTMLElement) {
      e.preventDefault();
      e.stopPropagation();
      h.setPointerCapture(e.pointerId);
      const full = this.pics.getBoundingClientRect().width,
        w0 = box.getBoundingClientRect().width,
        x0 = e.clientX,
        y0 = e.clientY,
        cell0 = gridOf(this.node),
        boxes = [...this.pics.querySelectorAll<HTMLElement>('.pic')];
      let cell = cell0,
        sized: FigImage[] | null = null;
      let w = w0 / full,
        wide = this.node.attrs.wide as boolean;
      const wide0 = wide,
        ratio = 516 / 252,
        one = isBook(this.view.state.doc);
      // Dragged past the column, a figure takes both columns; made small again, it goes back into one.
      const move = (ev: PointerEvent) => {
        // The corner of a cell moves its column and all rows, as in a table.
        if (cell0) {
          const im = this.node.attrs.images as FigImage[],
            dx = ev.clientX - x0,
            dy = ev.clientY - y0;
          sized = Math.abs(dx) > 3 ? sizeCell(im, i, (w0 + dx) / full) : im;
          cell = Math.round(Math.max(0.03, Math.min(1.5, cell0 + (Math.abs(dy) > 3 ? dy / full : 0))) * 1000) / 1000;
          sized.forEach((x, k) => {
            boxes[k].style.width = `${x.width * 100}%`;
            (boxes[k].firstElementChild as HTMLElement).style.aspectRatio = String(x.width / cell);
          });
          return;
        }
        const raw = (w0 + (ev.clientX - x0) * 2) / full;
        wide = one || this.node.attrs.images.length > 1 ? wide0 : wide0 ? raw > 0.42 : raw > 1.12;
        w = Math.max(0.1, Math.min(1, wide === wide0 ? raw : wide ? raw / ratio : raw * ratio));
        w = Math.round(w * 100) / 100;
        box.style.width = wide && !wide0 ? '100%' : `${w * 100}%`;
        this.dom.classList.toggle('flip', wide !== wide0);
        this.dom.dataset.flip = wide ? 'Release to span both columns' : 'Release to fit one column';
      };
      const up = () => {
        h.removeEventListener('pointermove', move);
        const p = this.getPos();
        if (p === undefined) return;
        if (cell0) {
          if (sized)
            this.view.dispatch(
              this.view.state.tr.setNodeAttribute(p, 'images', sized).setNodeAttribute(p, 'cell', cell),
            );
          return;
        }
        const images = (this.node.attrs.images as FigImage[]).map((im, k) => (k === i ? { ...im, width: w } : im));
        this.dom.classList.remove('flip');
        let tr = this.view.state.tr.setNodeAttribute(p, 'images', images);
        if (wide !== wide0) tr = tr.setNodeAttribute(p, 'wide', wide);
        this.view.dispatch(tr);
      };
      h.addEventListener('pointermove', move);
      h.addEventListener('pointerup', up, { once: true });
    }
    update(n: PMNode) {
      if (n.type !== this.node.type) return false;
      const old = this.node.attrs,
        ch = (['images', 'wide', 'cell', 'frame'] as const).some((k) => n.attrs[k] !== old[k]);
      this.node = n;
      // While a caption is written here, its field stays. Ending it draws all of it again.
      if (!ch) return true;
      if (writing?.of !== this) this.draw();
      else {
        const k = writing.i,
          rest = (a: PMNode['attrs']) =>
            JSON.stringify([
              a.images.map((x: FigImage, j: number) => (j === k ? { ...x, sub: '' } : x)),
              a.wide,
              a.cell,
              a.frame,
            ]);
        this.stale ||= rest(old) !== rest(n.attrs);
      }
      return true;
    }
    stopEvent(e: Event) {
      return (
        !!(e.target as HTMLElement).closest?.('.grip, .subtext') ||
        (e.type === 'mousedown' && !!(e.target as HTMLElement).closest?.('.subcap'))
      );
    }
    ignoreMutation(m: { target: Node; type: string }) {
      return m.type !== 'selection' && !this.contentDOM.contains(m.target);
    }
  }
  class RawView implements NodeView {
    dom: HTMLElement;
    constructor(
      public node: PMNode,
      _v: EditorView,
      getPos: () => number | undefined,
    ) {
      this.dom = el(node.isInline ? 'code' : 'pre', 'raw');
      this.dom.textContent = node.attrs.latex;
      this.dom.classList.toggle('wide', !node.isInline && WIDE.test(node.attrs.latex));
      this.dom.title = 'LaTeX code. Double-click to edit.';
      const br = /^\s*\\(clearpage|cleardoublepage|newpage)\s*$/.exec(node.attrs.latex)?.[1];
      if (br && !node.isInline) {
        this.dom.classList.add('brk');
        this.dom.dataset.brk = br === 'newpage' ? 'Column break' : 'Page break';
        this.dom.title = '';
      }
      this.dom.addEventListener('dblclick', (e) => {
        e.preventDefault();
        const p = getPos();
        if (p !== undefined) onEditRaw(p);
      });
    }
    update(n: PMNode) {
      if (n.type !== this.node.type) return false;
      this.node = n;
      if (this.dom.textContent !== n.attrs.latex) this.dom.textContent = n.attrs.latex;
      this.dom.classList.toggle('wide', !n.isInline && WIDE.test(n.attrs.latex));
      return true;
    }
    ignoreMutation() {
      return true;
    }
  }
  class BioView implements NodeView {
    dom = el('div', 'bio');
    contentDOM = el('div', 'biotext');
    img = el('img', 'biophoto') as HTMLImageElement;
    constructor(public node: PMNode) {
      this.dom.append(this.img, this.contentDOM);
      this.draw();
    }
    draw() {
      const p = this.node.attrs.photo;
      this.img.hidden = !p;
      if (p) this.img.src = assets.url(p);
    }
    update(n: PMNode) {
      if (n.type !== this.node.type) return false;
      this.node = n;
      this.draw();
      return true;
    }
    ignoreMutation(m: { target: Node; type: string }) {
      return m.type !== 'selection' && !this.contentDOM.contains(m.target);
    }
  }
  const mk =
    (C: new (n: PMNode, v: EditorView, g: () => number | undefined) => NodeView): NodeViewConstructor =>
    (n, v, g) =>
      new C(n, v, g);
  return {
    equation: mk(MathView),
    inline_math: mk(MathView),
    figure: mk(FigureView),
    raw_block: mk(RawView),
    raw_inline: mk(RawView),
    biography: (n) => new BioView(n),
  };
}
