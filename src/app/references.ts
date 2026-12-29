/** Citations, cross-references and the list of references. */
import { closeHistory } from 'prosemirror-history';
import { type Node as PMNode } from 'prosemirror-model';
import { NodeSelection, type Transaction } from 'prosemirror-state';
import * as C from '../editor/commands';
import { isBook } from '../model/book';
import { letters, visible } from '../model/fields';
import { type FigImage } from '../model/schema';
import { bookCites } from '../ui/booktab';
import { addRefsBox } from '../ui/boxes';
import { citeDialog, textDialog, xrefDialog } from '../ui/dialogs';
import { toast } from '../ui/dom';
import { openBox } from './boxes';
import { N, num, run, view } from './state';

export async function cite() {
  const sel = view.state.selection;
  const cur = sel instanceof NodeSelection && sel.node.type === N.citation ? sel.node : null;
  const r = await citeDialog(view.state.doc, bookCites(num(), sel.from), cur?.attrs.ids ?? []);
  view.focus();
  if (!r) return;
  // References first, so the citation resolves in the same undo step.
  let tr = view.state.tr;
  const b = C.bibPos(tr.doc);
  const end = b + tr.doc.nodeAt(b)!.nodeSize - 1;
  if (r.add.length) tr = tr.insert(end, r.add);
  if (r.ids.length) {
    if (cur) {
      if (r.ids.join() !== cur.attrs.ids.join()) tr = swapAtom(tr, sel.from, { ids: r.ids });
    } else if (sel.$from.parent.inlineContent) tr = tr.replaceSelectionWith(N.citation.create({ ids: r.ids }));
    else toast('Put the cursor in the text first, then insert the citation.');
  } else if (cur) tr = tr.delete(sel.from, sel.to);
  view.dispatch(tr.scrollIntoView());
}

export const refNodes = () => {
  const o: { node: PMNode; pos: number }[] = [];
  view.state.doc.descendants((n, pos) => {
    if (n.type === N.bibitem) o.push({ node: n, pos });
    return !n.isTextblock;
  });
  return o;
};

/** A reference as the boxes show it: its number in this paper, and its words. */
export const refNo = (id: string) => (isBook(view.state.doc) ? '' : (num().targets.get(id)?.num ?? ''));
export const refOf = (id: string) => refNodes().find((r) => r.node.attrs.id === id);

export async function addRefs() {
  await addRefsBox(
    () => refNodes().map((r) => ({ id: r.node.attrs.id, text: letters(visible(r.node)) })),
    (l) => {
      const b = C.bibPos(view.state.doc),
        bib = view.state.doc.nodeAt(b)!,
        blank = bib.childCount === 1 && !bib.firstChild!.content.size;
      view.dispatch(
        closeHistory(
          blank
            ? view.state.tr.replaceWith(b + 1, b + bib.nodeSize - 1, l)
            : view.state.tr.insert(b + bib.nodeSize - 1, l),
        ),
      );
    },
    (id) => {
      const r = refOf(id);
      return r ? { no: refNo(id), content: visible(r.node) } : null;
    },
    async (id) => {
      const r = refOf(id);
      if (r) await openBox({ kind: 'bibitem', pos: r.pos, node: r.node }, true);
    },
  );
  view.focus();
}

/** Another object of the same kind in its place. As a new one, Track Changes records it. */
export const swapAtom = (tr: Transaction, pos: number, attrs: object) => {
  const n = tr.doc.nodeAt(pos)!;
  tr.replaceWith(pos, pos + 1, n.type.create({ ...n.attrs, ...attrs }, null, n.marks));
  const at = tr.mapping.map(pos, -1);
  return tr.doc.nodeAt(at)?.type === n.type ? tr.setSelection(NodeSelection.create(tr.doc, at)) : tr;
};

export async function xref() {
  const s = view.state.selection,
    cur = s instanceof NodeSelection && s.node.type === N.crossref ? s.node : null,
    r = await xrefDialog(num(), subfigures(), cur?.attrs as never);
  view.focus();
  if (!r) return;
  if (!cur) run(C.insertInline(N.crossref.create(r)));
  else if (r.target !== cur.attrs.target || r.bare !== cur.attrs.bare || r.sub !== cur.attrs.sub)
    view.dispatch(swapAtom(view.state.tr, s.from, r));
}

export function footnote() {
  void textDialog('Footnote', '').then((t) => {
    view.focus();
    if (t?.trim()) run(C.insertInline(N.footnote.create({ text: t.trim() })));
  });
}

export function subfigures() {
  const m = new Map<string, string[]>();
  view.state.doc.descendants((n) => {
    if (n.type === N.figure && n.attrs.images.length > 1)
      m.set(
        n.attrs.id,
        n.attrs.images.map((i: FigImage) => i.sub),
      );
    return !n.isTextblock;
  });
  return m;
}

export async function indexEntry() {
  const { from, to, empty } = view.state.selection,
    t = await textDialog('Index entry', empty ? '' : view.state.doc.textBetween(from, Math.min(to, from + 120), ' '), {
      hint: 'The page of this place goes into the index at the end of the book. For an entry under another one, write main!sub, such as inverter!three-phase.',
    });
  view.focus();
  if (t?.trim()) {
    const n = N.index_mark.create({ term: t.trim() });
    view.dispatch(view.state.tr.insert(to, n).scrollIntoView());
  }
}
