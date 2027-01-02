/** The Figure tab of the ribbon. */
import { isBook } from '../../model/layout';
import * as I from 'lucide';
import * as C from '../../editor/commands';
import {
  addRow,
  arrange,
  arrangedAs,
  gridOf,
  removePic,
  sameHeight,
  toggleFrame,
  toggleGrid,
} from '../../model/figures';
import { type FigImage } from '../../model/schema';
import { type Tab } from '../../ui/ribbon';
import { ARRANGE, morePictures, picNow, shapeOf, subcaptions } from '../figures';
import { N, run, view } from '../state';
import { toast } from '../../ui/dom';
import { attrOf, capGroup, inFig, toggleAttr } from './shared';

export const figureTab = (): Tab => ({
  id: 'fig',
  name: 'Figure',
  when: inFig,
  groups: [
    capGroup,
    {
      name: 'Pictures',
      items: [
        { label: 'Add picture', big: true, icon: I.ImagePlus, run: () => void morePictures() },
        {
          label: 'Subcaptions',
          big: true,
          icon: I.Captions,
          enabled: (s) => (C.enclosing(s, N.figure)?.node.attrs.images.length ?? 0) > 1,
          run: () => void subcaptions(),
        },
      ],
    },
    {
      name: 'Arrange',
      items: [
        ...ARRANGE.map(([l, t, ic]) => ({
          label: t,
          text: t,
          icon: ic,
          tip: `${t}. Drag a picture to change the order`,
          enabled: arrange(l),
          active: arrangedAs(l),
          run: () => run(arrange(l)),
        })),
        {
          label: 'Remove picture',
          text: 'Remove picture',
          icon: I.Trash2,
          tip: 'Removes the picture that is clicked. The Delete key does the same',
          enabled: () => picNow() >= 0,
          run: () => run(removePic(picNow())),
        },
        {
          label: 'Equal heights',
          text: 'Equal heights',
          icon: I.AlignVerticalJustifyCenter,
          tip: 'Pictures side by side get the same height',
          enabled: sameHeight(shapeOf),
          run: () => run(sameHeight(shapeOf)),
        },
      ],
    },
    {
      name: 'Grid',
      items: [
        {
          label: 'Equal cells',
          big: true,
          icon: I.LayoutGrid,
          tip: 'All pictures stand in cells of the same height, like a table. Drag the corner of a cell to change its column and the height of the rows',
          enabled: (s) => (C.enclosing(s, N.figure)?.node.attrs.images.length ?? 0) > 1,
          active: (s) => {
            const f = C.enclosing(s, N.figure);
            return !!f && !!gridOf(f.node);
          },
          run: () =>
            toggleGrid(shapeOf)(view.state)
              ? run(toggleGrid(shapeOf))
              : void toast('Fill the empty cells first, or remove them with the Delete key.', 6000),
        },
        {
          label: 'Frames',
          text: 'Frames',
          icon: I.Frame,
          tip: 'A thin line around every cell',
          enabled: toggleFrame,
          active: attrOf('frame', N.figure),
          run: () => run(toggleFrame),
        },
        {
          label: 'Add row',
          text: 'Add row',
          icon: I.BetweenHorizontalStart,
          tip: 'A row of empty cells at the end',
          enabled: addRow,
          run: () => run(addRow),
        },
      ],
    },
    {
      name: 'Size',
      items: [
        {
          label: 'Span two columns',
          when: (s) => !isBook(s.doc),
          big: true,
          icon: I.StretchHorizontal,
          active: attrOf('wide', N.figure),
          run: toggleAttr('wide', N.figure),
        },
        ...[0.5, 0.75, 1].map((w) => ({
          label: `${w * 100}%`,
          text: `${w * 100}% width`,
          run: () => {
            const e = C.enclosing(view.state, N.figure);
            if (e)
              run(
                C.setAttr(
                  'images',
                  e.node.attrs.images.map((i: FigImage) => ({ ...i, width: w })),
                  N.figure,
                ),
              );
          },
        })),
      ],
    },
    {
      name: 'Figure',
      items: [{ label: 'Delete', big: true, icon: I.Trash2, run: () => run(C.removeBlock(N.figure)) }],
    },
  ],
});
