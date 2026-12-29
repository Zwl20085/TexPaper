/** Spoken comments. */
import { TextSelection } from 'prosemirror-state';
import { isWhole, nowAt } from '../editor/bookview';
import { notesOf } from '../editor/voice';
import { desk } from '../files/desktop';
import { isBook } from '../model/book';
import * as T from '../model/track';
import { Voice } from '../ui/voice';
import { showHelper } from './assist';
import { voicePill } from './bars';
import { canvas } from './frame';
import { ribbon } from './ribbon';
import { save } from './saving';
import { app, assets, num, view } from './state';
import { second } from './views';

export const voice: Voice = new Voice({
  view: () => view,
  canvas,
  assets,
  me: () => T.me(),
  paper: () => app.paperId,
  desk: !!desk,
  save: () => void save(),
  changed: () => {
    voiceUi();
    ribbon.update(view.state);
    second.state();
  },
  panel: (make) => showHelper('Spoken comments', make),
  where: (pos) => {
    let s = '';
    for (const [q, l] of num().headings) if (q < pos) s = `${l}${view.state.doc.nodeAt(q)?.textContent ?? ''}`;
    return s;
  },
  // In a book, the chapter comes on screen first.
  show: (pos) => {
    const c = isBook(view.state.doc) && !isWhole(view.state) ? nowAt(view.state) : undefined;
    if (c && (pos < c.from || pos >= c.to))
      view.dispatch(view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(pos))));
  },
});

export function voiceUi() {
  const n = notesOf(view.state.doc).length;
  voicePill.hidden = !n;
  voicePill.lastElementChild!.textContent = `${n} spoken comment${n === 1 ? '' : 's'}`;
}
