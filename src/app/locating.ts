/** From a place on the finished page to the same place in the text. */
import { type Node as PMNode } from 'prosemirror-model';
import { TextSelection } from 'prosemirror-state';
import { isWhole, nowAt } from '../editor/bookview';
import { isBook } from '../model/book';
import { lastOnly, pageCount } from './building';
import { app, view } from './state';

/** From a line of the PDF to the same words in the editor. -1 when they are not found. */
const flats = new WeakMap<PMNode, string>();

export function seek(text: string): number {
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

export function locate(text: string) {
  const best = seek(text);
  if (best < 0) return;
  app.fromPages = !lastOnly;
  try {
    view.dispatch(view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(best))));
  } finally {
    app.fromPages = false;
  }
  const d = view.domAtPos(best).node;
  (d instanceof Element ? d : d.parentElement)?.scrollIntoView({ block: 'center' });
  view.focus();
}
