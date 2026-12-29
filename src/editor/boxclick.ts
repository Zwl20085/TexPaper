/** What a plain click opens a box for. Dragging, Shift, Ctrl and double clicks select as everywhere. */
import type { Node as PMNode } from 'prosemirror-model';
import { NodeSelection, Plugin, PluginKey, TextSelection, type EditorState } from 'prosemirror-state';
import { Decoration, DecorationSet, type EditorView } from 'prosemirror-view';

export type BoxKind = 'authors' | 'bibitem' | 'biography' | 'citation' | 'crossref' | 'footnote' | 'index_mark';
export interface Spot {
  kind: BoxKind;
  pos: number;
  node: PMNode;
}
const ATOMS = new Set(['citation', 'crossref', 'footnote', 'index_mark']);
/** The line that somebody edits as text just now: clicks in it only move the cursor, until the cursor goes elsewhere. */
export const textKey = new PluginKey<number>('asText');

/** What has a box at a place in the paper. `node`: the click was on something that is one piece. */
export function boxAt(s: EditorState, pos: number, node = false): Spot | null {
  const n = s.doc.nodeAt(pos);
  if (node && n && ATOMS.has(n.type.name)) return { kind: n.type.name as BoxKind, pos, node: n };
  const $p = s.doc.resolve(pos);
  for (let d = $p.depth; d > 0; d--) {
    const x = $p.node(d),
      k = x.type.name;
    if (k === 'authors' || k === 'bibitem') return { kind: k, pos: $p.before(d), node: x };
    // The text of a biography is free text. Only while it is empty, a click asks for it.
    if (k === 'biography')
      return $p.parent.type.name === 'bio_text' && $p.parent.content.size
        ? null
        : { kind: k, pos: $p.before(d), node: x };
  }
  return null;
}
export const boxClicks = (open: (b: Spot) => void, quiet: () => boolean) =>
  new Plugin<number>({
    key: textKey,
    state: {
      init: () => -1,
      apply(tr, old, _o, s) {
        const m = tr.getMeta(textKey) as number | undefined;
        if (m !== undefined) return m;
        if (old < 0) return old;
        const p = tr.mapping.map(old),
          n = tr.doc.nodeAt(p);
        return n && s.selection.from > p && s.selection.to < p + n.nodeSize ? p : -1;
      },
    },
    props: {
      decorations(s) {
        const p = textKey.getState(s)!,
          n = p >= 0 ? s.doc.nodeAt(p) : null;
        return n ? DecorationSet.create(s.doc, [Decoration.node(p, p + n.nodeSize, { class: 'astext' })]) : null;
      },
      handleClickOn(view, pos, n, at, e, direct) {
        if (!direct || !plainClick(e) || quiet()) return false;
        const photo = (e.target as Element).closest?.('.biophoto'),
          b =
            photo && n.type.name === 'biography'
              ? { kind: 'biography' as const, pos: at, node: n }
              : boxAt(view.state, ATOMS.has(n.type.name) ? at : pos, ATOMS.has(n.type.name));
        if (!b || inText(view.state, b)) return false;
        place(view, b, pos);
        open(b);
        return true;
      },
    },
  });
export const plainClick = (e: MouseEvent) =>
  e.button === 0 && e.detail < 2 && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey;
export const inText = (s: EditorState, b: Spot) => textKey.getState(s) === b.pos;
/** The cursor goes where the click was, so that it is there when the box closes. */
function place(view: EditorView, b: Spot, pos: number) {
  const s = view.state,
    sel = ATOMS.has(b.kind) ? NodeSelection.create(s.doc, b.pos) : TextSelection.near(s.doc.resolve(pos));
  if (!s.selection.eq(sel)) view.dispatch(s.tr.setSelection(sel));
  view.focus();
}
/** From now on this line is edited as text. */
export function editAsText(view: EditorView, pos: number) {
  const s = view.state,
    n = s.doc.nodeAt(pos);
  if (!n) return;
  const own = s.selection.from > pos && s.selection.to < pos + n.nodeSize,
    tr = own ? s.tr : s.tr.setSelection(TextSelection.near(s.doc.resolve(pos + 1)));
  view.dispatch(tr.setMeta(textKey, pos).scrollIntoView());
  view.focus();
}
