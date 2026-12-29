/** The boxes that a click on authors, references, biographies and marks opens. */
import { closeHistory, undo } from 'prosemirror-history';
import { Fragment, type Node as PMNode } from 'prosemirror-model';
import { NodeSelection, TextSelection } from 'prosemirror-state';
import { boxAt, editAsText, inText, type Spot as BoxSpot } from '../editor/boxclick';
import { visible } from '../model/fields';
import { textInto } from '../model/worddiff';
import { authorsBox, bioBox, refBox } from '../ui/boxes';
import { textDialog } from '../ui/dialogs';
import { toast } from '../ui/dom';
import { editMath, editRaw } from './equations';
import { addPictures } from './figures';
import { keepPlace, LATE, pick, places } from './places';
import { addRefs, cite, refNo, refOf, swapAtom, xref } from './references';
import { assets, N, run, view } from './state';
import { voice } from './voice';

/** Writes a line that came from a box. Only the words that differ are touched, so Track Changes shows those. */
function putLine(pos: number, f: Fragment) {
  const n = view.state.doc.nodeAt(pos);
  if (!n?.isTextblock) return;
  const tr = closeHistory(view.state.tr);
  textInto(tr, pos, n, n.type.create(n.attrs, f));
  if (tr.docChanged) view.dispatch(tr);
}

/** The box for what is at a place: authors, a reference, a biography, or a mark in the text. `stay`: it was opened from another box. */
export async function openBox(b: BoxSpot, stay = false): Promise<void> {
  const { kind, node } = b;
  let { pos } = b;
  if (kind === 'citation') return cite();
  if (kind === 'crossref') return xref();
  if (kind === 'footnote' || kind === 'index_mark') {
    const k = kind === 'footnote' ? 'text' : 'term',
      t = await textDialog(kind === 'footnote' ? 'Footnote' : 'Index entry', node.attrs[k]);
    view.focus();
    if (t === null || t.trim() === node.attrs[k] || !view.state.doc.nodeAt(pos)?.eq(node)) return;
    return view.dispatch(
      t.trim() ? swapAtom(view.state.tr, pos, { [k]: t.trim() }) : view.state.tr.delete(pos, pos + 1),
    );
  }
  if (kind === 'authors') {
    const r = await authorsBox(visible(node), (f) => putLine(pos, f));
    view.focus();
    if (r === 'text') editAsText(view, pos);
    if (r === 'foot') {
      const p = pos + view.state.doc.nodeAt(pos)!.nodeSize;
      view.dispatch(
        view.state.tr
          .setSelection(TextSelection.near(view.state.doc.resolve(p + view.state.doc.nodeAt(p)!.nodeSize - 1), -1))
          .scrollIntoView(),
      );
    }
    return;
  }
  if (kind === 'bibitem') {
    const id = node.attrs.id as string;
    let cited = 0;
    view.state.doc.descendants((n) => {
      if (n.type === N.citation && n.attrs.ids.includes(id)) cited++;
      return !n.isText;
    });
    const r = await refBox(visible(node), refNo(id), cited),
      now = refOf(id);
    if (!stay) view.focus();
    if (!r || !now) return;
    pos = now.pos;
    if (r === 'text') {
      if (stay) for (const d of document.querySelectorAll<HTMLDialogElement>('dialog.modal[open]')) d.close();
      editAsText(view, pos);
    } else if (r === 'delete') {
      view.dispatch(closeHistory(view.state.tr.delete(pos, pos + now.node.nodeSize)));
      if (cited)
        toast(`Deleted. The text still cites it in ${cited} place${cited > 1 ? 's' : ''}, shown as [?].`, 9000, [
          'Undo',
          () => run(undo),
        ]);
    } else if (r === 'more') {
      if (!stay) await addRefs();
    } else putLine(pos, r.content);
    return;
  }
  const [name, text] = [node.child(0), node.child(1)],
    r = await bioBox(
      visible(name),
      visible(text),
      node.attrs.photo,
      (p) => assets.url(p),
      async () => {
        const f = await pick('.png,.jpg,.jpeg');
        return f[0] ? ((await addPictures([f[0]]))[0]?.asset ?? '') : '';
      },
    );
  view.focus();
  const now = view.state.doc.nodeAt(pos);
  if (!r || now?.type !== N.biography) return;
  if (r === 'text') editAsText(view, pos);
  else if (r === 'delete') view.dispatch(view.state.tr.delete(pos, pos + now.nodeSize));
  else {
    putLine(pos + 1 + now.child(0).nodeSize, r.text);
    putLine(pos + 1, r.name);
    if (r.photo !== node.attrs.photo) view.dispatch(view.state.tr.setNodeAttribute(pos, 'photo', r.photo));
  }
}

/** The box for where the cursor is, for the keyboard, the menu and the ribbon. */
export const boxHere = () => {
  const s = view.state.selection;
  return boxAt(view.state, s.from, s instanceof NodeSelection);
};

export function editHere() {
  const s = view.state.selection,
    n = s instanceof NodeSelection ? s.node : null,
    b = boxHere();
  if (b) void openBox(b);
  else if (n) openOnPage(s.from, n);
  else
    toast(
      'Alt+Enter opens the box for authors, references, citations and equations. Put the cursor in one of them first.',
    );
}

/** A click on the finished page. */
export function clickOnPage(pos: number, node: boolean) {
  const b = boxAt(view.state, pos, node);
  if (b && !inText(view.state, b) && !voice.listening) void openBox(b);
}

export const goAuthors = () =>
  void openBox({ kind: 'authors', pos: view.state.doc.child(0).nodeSize, node: view.state.doc.child(1) });

export async function biography() {
  const f = await pick('.png,.jpg,.jpeg');
  let photo = '';
  const place = keepPlace();
  if (f[0]) photo = (await addPictures([f[0]]))[0]?.asset ?? '';
  places.delete(place);
  if (!place.alive) return void toast(LATE, 8000);
  const end = view.state.doc.content.size;
  const tr = view.state.tr.insert(end, N.biography.create({ photo }, [N.bio_name.create(), N.bio_text.create()]));
  view.dispatch(tr.setSelection(TextSelection.create(tr.doc, end + 2)).scrollIntoView());
  view.focus();
}

export function openOnPage(pos: number, n: PMNode) {
  if (n.type === N.equation || n.type === N.inline_math) void editMath(pos);
  else if (n.type === N.raw_block || n.type === N.raw_inline) void editRaw(pos);
  else {
    const b = boxAt(view.state, pos, true);
    if (b) void openBox(b);
  }
}

export const BOX: Record<BoxSpot['kind'], string> = {
  authors: 'Edit authors…',
  bibitem: 'Edit reference…',
  biography: 'Edit biography…',
  citation: 'Edit citation…',
  crossref: 'Edit cross-reference…',
  footnote: 'Edit footnote…',
  index_mark: 'Edit index entry…',
};
