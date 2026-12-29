/** Moving through spelling errors, and the suggestions for a word. */
import * as I from 'lucide';
import * as S from '../editor/spell';
import { toast } from '../ui/dom';
import { contextMenu, type MenuItem } from '../ui/menu';
import { view } from './state';

export function spellNext() {
  if (!S.opts.on) {
    S.opts.on = true;
  }
  void S.refresh(view).then(() => {
    const w = S.next(view);
    view.focus();
    if (!w) return void toast('No misspelled words. Names from the reference list and abbreviations are left out.');
    const c = view.coordsAtPos(w.to);
    void spellMenu(w).then((m) => contextMenu(c.left, c.bottom + 4, m, () => view.focus()));
  });
}

/** Suggestions for a misspelled word, then what else can be done with it. */
export async function spellMenu(w: S.Word): Promise<MenuItem[]> {
  const l = await Promise.race([S.suggest(w.word), new Promise<string[]>((ok) => setTimeout(() => ok([]), 1500))]);
  const again = () => {
    void S.refresh(view);
    view.focus();
  };
  return [
    ...l.slice(0, 5).map((x) => ({
      label: x,
      bold: true,
      run: () => {
        S.swap(view, w, x);
        view.focus();
      },
    })),
    !l.length && { label: '(No suggestions)', off: true, run: () => {} },
    'line',
    {
      label: 'Ignore all',
      run: () => {
        S.ignore(w.word);
        again();
      },
    },
    {
      label: 'Add to dictionary',
      icon: I.BookPlus,
      run: () => {
        S.learn(w.word);
        again();
      },
    },
    'line',
  ];
}
