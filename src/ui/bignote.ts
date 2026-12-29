import type { Shrunk, Tell } from '../files/large';
import { h } from './dom';

const mb = (n: number) => `${n >= 1e7 ? Math.round(n / 1e6) : n >= 1e5 ? (n / 1e6).toFixed(1) : '0.1'} MB`;
const words = (e: Shrunk) =>
  ({
    vector: 'Still a vector drawing, sharp at any size. In print, lines move by no more than 0.02 mm.',
    photo: e.wide
      ? `Made ${e.w} pixels wide instead of ${e.wide}. That is 600 dpi over the full page, as much as IEEE asks for.`
      : 'Packed better at its full size.',
    picture: `It has too many parts or too fine lines to look right as a PDF drawing, so the paper holds a sharp picture of it, ${e.w} pixels wide.`,
    same: 'It could not be made smaller without a visible loss, so it was kept as it is. Saving may take longer.',
  })[e.how];
/** The card that says that a very large picture is being made smaller, and what became of it. It stays until it is closed. */
export function bigNote(): { tell: Tell; /** Takes away what is still marked as being worked on. */ end: () => void } {
  let list: HTMLElement | null = null,
    now: HTMLElement | null = null;
  const line = (...x: (Node | string)[]) => {
    if (!list?.isConnected) {
      document.querySelector('.bignote')?.remove();
      const l = (list = h('ul', {})),
        card = h(
          'section',
          { class: 'bignote', role: 'status', 'aria-label': 'Large picture' },
          h(
            'header',
            {},
            h('b', {}, 'Large picture'),
            h('button', { type: 'button', 'aria-label': 'Close', onclick: () => card.remove() }, '×'),
          ),
          l,
        );
      document.body.append(card);
    }
    const li = h('li', {}, ...x);
    list!.append(li);
    return li;
  };
  return {
    tell: (e) => {
      now?.remove();
      now = null;
      if ('start' in e) {
        now = line(
          h('b', {}, e.start),
          ` has ${mb(e.size)}. Making it smaller, so that the paper stays quick…`,
          h('i', { class: 'bar' }),
        );
        now.setAttribute('aria-busy', 'true');
      } else
        line(
          h('b', {}, e.name),
          h('span', { class: 'sizes' }, e.how === 'same' ? mb(e.before) : `${mb(e.before)} → ${mb(e.after)}`),
          h('span', {}, words(e)),
          h('small', {}, 'Your own file is unchanged.'),
        );
    },
    end: () => {
      now?.remove();
      now = null;
      if (list && !list.children.length) list.closest('.bignote')?.remove();
    },
  };
}
