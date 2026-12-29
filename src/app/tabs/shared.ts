/** What several tabs of the ribbon use. */
import * as I from 'lucide';
import { EditorState, NodeSelection } from 'prosemirror-state';
import * as C from '../../editor/commands';
import { type Group } from '../../ui/ribbon';
import { copyRef, toCaption } from '../figures';
import { exportPdf, exportWord } from '../saving';
import { N, run, view } from '../state';

export const inFig = (s: EditorState) => !!C.enclosing(s, N.figure);
export const eqSel = (s: EditorState) =>
  s.selection instanceof NodeSelection &&
  (s.selection.node.type === N.equation || s.selection.node.type === N.inline_math);
export const attrOf =
  (k: string, ...t: Parameters<typeof C.enclosing>[1][]) =>
  (s: EditorState) =>
    !!C.enclosing(s, ...t)?.node.attrs[k];
export const toggleAttr =
  (k: string, ...t: Parameters<typeof C.enclosing>[1][]) =>
  () =>
    run(C.setAttr(k, !attrOf(k, ...t)(view.state), ...t));
export const exportGroup: Group = {
  name: 'Export',
  rank: 0,
  items: [
    {
      label: 'Word',
      big: true,
      icon: I.FileText,
      tip: 'Export to Word (.docx)',
      run: () => void exportWord(),
      cls: 'word',
    },
    { label: 'PDF', big: true, icon: I.FileDown, tip: 'Export to PDF', run: () => void exportPdf() },
  ],
};
export const capGroup = {
  name: 'Caption',
  items: [
    { label: 'Edit caption', big: true, icon: I.Captions, run: toCaption },
    {
      label: 'Copy reference',
      big: true,
      icon: I.Copy,
      tip: 'Copies “Fig. 2” or “Table I” as a live reference, to paste into a sentence',
      run: () => void copyRef(),
    },
  ],
};
