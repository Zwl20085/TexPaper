import { WIDE } from '../latex/here';
import { isBook } from '../model/layout';
import type { Node as PMNode } from 'prosemirror-model';
import { NodeSelection } from 'prosemirror-state';
import type { EditorView, NodeView, NodeViewConstructor } from 'prosemirror-view';
import type { Assets } from '../files/assets';
import type { FigImage } from '../model/schema';
import { renderMath } from '../model/math';

const el = (tag: string, cls = '') => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  return e;
};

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
      this.draw();
    }
    draw() {
      const imgs = this.node.attrs.images as FigImage[];
      this.dom.classList.toggle('wide', this.node.attrs.wide);
      this.pics.textContent = '';
      imgs.forEach((im, i) => {
        const box = el('div', 'pic');
        box.style.width = `${im.width * 100}%`;
        const img = el('img') as HTMLImageElement;
        img.draggable = false;
        const a = assets.get(im.asset);
        if (a) {
          img.width = a.w;
          img.height = a.h;
          img.src = assets.url(im.asset);
          box.append(img);
        } else {
          const m = el('div', 'missing');
          m.textContent = `Missing: ${im.asset}`;
          box.append(m);
        }
        if (imgs.length > 1) {
          const s = el('div', 'subcap');
          s.textContent = `(${String.fromCharCode(97 + i)}) ${im.sub}`;
          box.append(s);
        }
        const h = el('span', 'grip');
        h.title = 'Drag to resize';
        h.addEventListener('pointerdown', (e) => this.resize(e, i, box, h));
        box.append(h);
        this.pics.append(box);
      });
      if (!imgs.length) {
        const m = el('div', 'missing');
        m.textContent = 'No picture yet. Use Figure → Add picture.';
        this.pics.append(m);
      }
    }
    resize(e: PointerEvent, i: number, box: HTMLElement, h: HTMLElement) {
      e.preventDefault();
      e.stopPropagation();
      h.setPointerCapture(e.pointerId);
      const full = this.pics.getBoundingClientRect().width,
        w0 = box.getBoundingClientRect().width,
        x0 = e.clientX;
      let w = w0 / full,
        wide = this.node.attrs.wide as boolean;
      const wide0 = wide,
        ratio = 516 / 252,
        one = isBook(this.view.state.doc);
      // Dragged past the column, a figure takes both columns; made small again, it goes back into one.
      const move = (ev: PointerEvent) => {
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
      const ch = n.attrs.images !== this.node.attrs.images || n.attrs.wide !== this.node.attrs.wide;
      this.node = n;
      if (ch) this.draw();
      return true;
    }
    stopEvent(e: Event) {
      return (e.target as HTMLElement).classList?.contains('grip');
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
