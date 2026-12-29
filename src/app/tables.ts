/** Tables and the nomenclature. */
import { undo } from 'prosemirror-history';
import { type Command, EditorState } from 'prosemirror-state';
import { deleteRow } from 'prosemirror-tables';
import * as C from '../editor/commands';
import * as Y from '../model/nomen';
import { span } from '../model/tables';
import { toast } from '../ui/dom';
import { N, run, view } from './state';

export const inTab = (s: EditorState) => !!C.enclosing(s, N.table_block);
export const inNom = (s: EditorState) => !!C.enclosing(s, N.nomenclature);

/** The last row takes the list with it. */
export const delRow: Command = (s, d) =>
  span(s).rows >= (C.enclosing(s, N.nomenclature)?.node.child(0).childCount ?? 0)
    ? C.removeBlock(N.nomenclature)(s, d)
    : deleteRow(s, d);

export function nomenclature() {
  const s = view.state;
  if (!Y.canConvert(s)) {
    const had = s.doc.children.some((n) => n.type === N.nomenclature && n.attrs.tc?.kind !== 'del');
    run(Y.goNomen);
    return had
      ? undefined
      : toast(
          'Type a symbol, press Enter, then type what it means. Enter again starts the next one. V_dc becomes a V with a lowered dc.',
          9000,
        );
  }
  const id = C.enclosing(s, N.table_block)?.node.attrs.id as string | undefined;
  let k = 0;
  s.doc.descendants((n) => {
    if (id && n.type === N.crossref && n.attrs.target === id) k++;
    return !n.isAtom;
  });
  run(Y.convert);
  toast(
    `This is a nomenclature now.${k ? ` ${k} cross-reference${k > 1 ? 's' : ''} to the table now point${k > 1 ? '' : 's'} at nothing.` : ''}`,
    9000,
    ['Undo', () => run(undo)],
  );
}

export const LOOKS: [string, string][] = [
  ['three', 'Three lines'],
  ['double', 'Double lines'],
  ['rows', 'Row lines'],
  ['grid', 'Grid'],
  ['shaded', 'Shaded head'],
  ['plain', 'No lines'],
];
