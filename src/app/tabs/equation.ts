/** The Equation tab of the ribbon. */
import * as I from 'lucide';
import * as C from '../../editor/commands';
import { type Tab } from '../../ui/ribbon';
import { editMath } from '../equations';
import { N, view } from '../state';
import { attrOf, eqSel, toggleAttr } from './shared';

export const equationTab = (): Tab => ({
  id: 'eq',
  name: 'Equation',
  when: eqSel,
  groups: [
    {
      name: 'Equation',
      items: [
        {
          label: 'Edit',
          big: true,
          icon: I.Pencil,
          tip: 'Edit (double-click)',
          run: () => void editMath(view.state.selection.from),
        },
        {
          label: 'Numbered',
          big: true,
          icon: I.Hash,
          enabled: (s) => !!C.enclosing(s, N.equation),
          active: attrOf('numbered', N.equation),
          run: toggleAttr('numbered', N.equation),
        },
      ],
    },
  ],
});
