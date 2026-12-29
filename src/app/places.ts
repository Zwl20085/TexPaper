/** Places in the paper that something is on its way to, and asking for files. */
import { TextSelection } from 'prosemirror-state';
import { h, toast } from '../ui/dom';
import { view } from './state';

export const pick = (accept: string, multiple = false) =>
  new Promise<File[]>((ok) => {
    const i = h('input', { type: 'file', accept, multiple });
    i.onchange = () => ok([...(i.files ?? [])]);
    i.oncancel = () => ok([]);
    i.click();
  });

/** Places in the paper that something is on its way to. They move along while the author goes on working, and end when another paper is opened. */
interface Place {
  from: number;
  to: number;
  alive: boolean;
}

export const places = new Set<Place>();
export const keepPlace = (s: { from: number; to: number } = view.state.selection): Place => {
  const p = { from: s.from, to: s.to, alive: true };
  places.add(p);
  return p;
};
export const LATE = 'Another paper was opened before the picture was ready, so it was not added.';

/** Does something at a kept place. A cursor that has moved on stays where the author is working. */
export function atPlace(p: Place, f: () => void): boolean {
  places.delete(p);
  if (!p.alive) {
    toast(LATE, 8000);
    return false;
  }
  const s = view.state.selection;
  if (s.from === p.from && s.to === p.to) {
    f();
    return true;
  }
  const me = keepPlace(s),
    set = (a: number, b: number) => {
      const d = view.state.doc;
      view.dispatch(
        view.state.tr.setSelection(
          TextSelection.between(d.resolve(Math.min(a, d.content.size)), d.resolve(Math.min(b, d.content.size))),
        ),
      );
    };
  set(p.from, p.to);
  f();
  places.delete(me);
  if (me.alive) {
    set(me.from, me.to);
    view.dispatch(view.state.tr.scrollIntoView());
  }
  return true;
}
