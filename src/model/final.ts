/** What is left out while the paper is shown as if all tracked changes were accepted ("Final, no markup"). */
import type { Node as PMNode } from 'prosemirror-model';
import { isBook, layoutOf } from './layout';

export const isFinal = (doc: PMNode): boolean => layoutOf(doc).markup === 'final';
const struck = (n: PMNode) => n.marks.some((m) => m.type.name === 'del');
/** Accepting all changes would take this away as a whole, not just some words in it. */
function goes(n: PMNode): boolean {
  if (n.isInline) return struck(n);
  switch (n.type.name) {
    case 'paragraph':
    case 'heading':
      return n.attrs.tc?.kind === 'del' && n.children.every(struck);
    case 'bullet_list':
    case 'ordered_list':
    case 'list_item':
      return n.childCount > 0 && n.children.every(goes);
    case 'bibitem':
      return n.childCount > 0 && n.children.every(struck);
  }
  return n.attrs.tc?.kind === 'del';
}
/** Tells which parts are left out. The chapters of a book stay, because the book is edited and built by them. */
export function leftOut(doc: PMNode, final = isFinal(doc)): (n: PMNode) => boolean {
  if (!final) return () => false;
  return isBook(doc) ? (n) => !(n.type.name === 'heading' && n.attrs.level === 1) && goes(n) : goes;
}
/** The text of a block without the words that are left out. */
export const keptText = (n: PMNode, out: (n: PMNode) => boolean): string =>
  n.isText ? n.text! : n.children.map((c) => (out(c) ? '' : keptText(c, out))).join('');
/** With a moved block only the new place is left, and it answers to the old name as well. */
export function oldNames<T>(ids: Set<string>, targets: Map<string, T>, copy: RegExp) {
  for (const [id, t] of [...targets]) {
    const was = id.replace(copy, '');
    if (was !== id && ids.has(was) && !targets.has(was)) targets.set(was, t);
  }
}
