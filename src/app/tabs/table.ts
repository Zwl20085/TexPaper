/** The Table tab of the ribbon. */
import { isBook } from '../../model/layout';
import * as I from 'lucide';
import { EditorState } from 'prosemirror-state';
import { deleteColumn, deleteRow, isInTable, mergeCells, splitCell, toggleHeaderRow } from 'prosemirror-tables';
import * as C from '../../editor/commands';
import { cols, rows } from '../../model/tables';
import { type Tab } from '../../ui/ribbon';
import { N, run } from '../state';
import { inTab, LOOKS } from '../tables';
import { attrOf, capGroup, toggleAttr } from './shared';
import { align } from '../textformat';

export const tableTab = (): Tab => ({
  id: 'tab',
  name: 'Table',
  when: inTab,
  groups: [
    {
      name: 'Caption',
      items: [
        { ...capGroup.items[0], big: false, text: 'Edit caption' },
        { ...capGroup.items[1], big: false, text: 'Copy reference' },
      ],
    },
    {
      name: 'Rows and columns',
      items: [
        {
          label: 'Add row',
          big: true,
          icon: I.BetweenHorizontalStart,
          enabled: isInTable,
          tip: 'New row below. Also: Enter behind the last cell of a row, or Tab in the last cell',
          run: () => run(rows(1)),
        },
        {
          label: 'Add column',
          big: true,
          icon: I.BetweenVerticalStart,
          enabled: isInTable,
          tip: 'New column to the right',
          run: () => run(cols(1)),
        },
        { label: 'Delete row', text: 'Delete row', icon: I.Minus, enabled: isInTable, run: () => run(deleteRow) },
        {
          label: 'Delete column',
          text: 'Delete column',
          icon: I.Minus,
          enabled: isInTable,
          run: () => run(deleteColumn),
        },
      ],
    },
    {
      name: 'Cells',
      items: [
        {
          label: 'Merge cells',
          text: 'Merge cells',
          icon: I.TableCellsMerge,
          enabled: (s) => mergeCells(s),
          run: () => run(mergeCells),
        },
        {
          label: 'Split cell',
          text: 'Split cell',
          icon: I.TableCellsSplit,
          enabled: (s) => splitCell(s),
          run: () => run(splitCell),
        },
        {
          label: 'Header row',
          text: 'Header row',
          icon: I.PanelTop,
          enabled: isInTable,
          run: () => run(toggleHeaderRow),
        },
      ],
    },
    {
      name: 'Alignment',
      items: [
        {
          label: 'Auto align',
          big: true,
          icon: I.WandSparkles,
          tip: 'Numbers on the decimal point, words on the left, and a width that fits',
          run: () => run(C.autoAlign),
        },
        align('left', I.AlignLeft),
        align('center', I.AlignCenter),
        align('right', I.AlignRight),
        {
          label: 'Align on the decimal point',
          text: 'Decimal',
          icon: I.DecimalsArrowRight,
          run: () => run(C.setAlign('decimal')),
        },
      ],
    },
    {
      name: 'Table design',
      items: [
        {
          gallery: LOOKS.map(([id, label]) => ({ id, label, cls: `lk lk-${id}` })),
          value: (s: EditorState) => C.enclosing(s, N.table_block)?.node.attrs.look ?? '',
          run: (v: string) => run(C.setAttr('look', v, N.table_block)),
        },
      ],
    },
    {
      name: 'Size',
      items: [
        {
          label: 'Span two columns',
          when: (s: EditorState) => !isBook(s.doc),
          big: true,
          icon: I.StretchHorizontal,
          active: attrOf('wide', N.table_block),
          run: toggleAttr('wide', N.table_block),
        },
        {
          select: [
            ['content', 'Fit to content'],
            ['column', 'Fill the width'],
          ],
          label: 'Table width',
          inline: true,
          value: (s: EditorState) => C.enclosing(s, N.table_block)?.node.attrs.fit ?? 'content',
          run: (v: string) => run(C.setAttr('fit', v, N.table_block)),
        },
        {
          select: [6, 7, 8, 9, 10].map((x) => [String(x), `Text ${x} pt`] as [string, string]),
          label: 'Table text size',
          inline: true,
          value: (s: EditorState) => String(C.enclosing(s, N.table_block)?.node.attrs.size ?? 8),
          run: (v: string) => run(C.setAttr('size', Number(v), N.table_block)),
        },
      ],
    },
    {
      name: 'Table',
      items: [{ label: 'Delete', big: true, icon: I.Trash2, run: () => run(C.removeBlock(N.table_block)) }],
    },
  ],
});
