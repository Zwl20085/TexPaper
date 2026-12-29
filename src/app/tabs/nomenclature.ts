/** The Nomenclature tab of the ribbon. */
import * as I from 'lucide';
import * as C from '../../editor/commands';
import * as Y from '../../model/nomen';
import { rows } from '../../model/tables';
import { type Tab } from '../../ui/ribbon';
import { N, run } from '../state';
import { delRow, inNom } from '../tables';

export const nomenclatureTab = (): Tab => ({
  id: 'nom',
  name: 'Nomenclature',
  when: inNom,
  groups: [
    {
      name: 'Symbols',
      items: [
        {
          label: 'Add symbol',
          big: true,
          icon: I.BetweenHorizontalStart,
          tip: 'New row below. Also: Enter at the end of a meaning',
          run: () => run(rows(1)),
        },
        {
          label: 'Group heading',
          big: true,
          icon: I.Heading,
          tip: 'A heading for the symbols below, such as Indices or Parameters. Click again to turn it back into a symbol.',
          active: (s) => {
            const a = Y.nomenAt(s);
            return !!a && Y.isGroup(a.node.child(0).child(a.row));
          },
          run: () => run(Y.toggleGroup),
        },
        { label: 'Delete row', big: true, icon: I.Minus, run: () => run(delRow) },
      ],
    },
    {
      name: 'List',
      items: [{ label: 'Delete', big: true, icon: I.Trash2, run: () => run(C.removeBlock(N.nomenclature)) }],
    },
  ],
});
