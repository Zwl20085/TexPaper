import type { IconNode } from 'lucide';
import { h, icon } from './dom';

export interface Entry {
  label: string;
  icon?: IconNode;
  key?: string;
  run: () => void;
  off?: boolean;
  bold?: boolean;
  checked?: boolean;
}
/** A small button in a row, such as the paste options. */
export interface Row {
  title: string;
  row: Entry[];
}
export type MenuItem = Entry | Row | 'line' | false | null | undefined;

let shut: (() => void) | null = null;
export const closeMenu = () => shut?.();
/** The menu at the mouse pointer. Arrow keys, Enter and Escape work as in any menu. */
export function contextMenu(x: number, y: number, items: MenuItem[], back: () => void) {
  shut?.();
  const m = h('div', {
    class: 'popup menu ctx',
    role: 'menu',
    onmousedown: (e: Event) => e.preventDefault(),
    oncontextmenu: (e: Event) => e.preventDefault(),
  });
  let line = true;
  const go = (it: Entry) => () => {
    done();
    it.run();
  };
  for (const it of items) {
    if (!it) continue;
    if (it === 'line') {
      if (!line) m.append(h('hr'));
      line = true;
      continue;
    }
    line = false;
    if ('row' in it) {
      m.append(
        h(
          'div',
          { class: 'mrow' },
          h('span', {}, it.title),
          ...it.row.map((r) =>
            h(
              'button',
              {
                type: 'button',
                role: 'menuitem',
                title: r.label,
                'aria-label': r.label,
                disabled: !!r.off,
                onclick: go(r),
              },
              r.icon && icon(r.icon, 20),
            ),
          ),
        ),
      );
      continue;
    }
    m.append(
      h(
        'button',
        { type: 'button', role: 'menuitem', disabled: !!it.off, class: it.bold ? 'strong' : '', onclick: go(it) },
        it.checked ? h('i', {}, '✓') : it.icon ? icon(it.icon, 16) : h('i'),
        h('span', {}, it.label),
        it.key && h('small', {}, it.key),
      ),
    );
  }
  while (m.lastElementChild?.tagName === 'HR') m.lastElementChild.remove();
  document.body.append(m);
  m.style.left = `${Math.max(4, Math.min(x, innerWidth - m.offsetWidth - 6))}px`;
  m.style.top = `${Math.max(4, y + m.offsetHeight > innerHeight - 6 ? (y - m.offsetHeight > 4 ? y - m.offsetHeight : innerHeight - m.offsetHeight - 6) : y)}px`;
  const off = (e: Event) => {
    if (!m.contains(e.target as Node)) done();
  };
  const key = (e: KeyboardEvent) => {
    const b = [...m.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')],
      k = b.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp')
      b[(k + (e.key === 'ArrowDown' ? 1 : k < 0 ? 0 : -1) + b.length) % b.length]?.focus();
    else if (e.key === 'Escape' || e.key === 'Tab') {
      done();
      back();
    } else if ((e.key === 'Enter' || e.key === ' ') && k >= 0) b[k].click();
    else {
      if (!/^(Shift|Control|Alt|Meta)$/.test(e.key)) done();
      return;
    }
    e.preventDefault();
    e.stopPropagation();
  };
  const done = () => {
    m.remove();
    removeEventListener('pointerdown', off, true);
    removeEventListener('keydown', key, true);
    removeEventListener('blur', done);
    removeEventListener('wheel', off, true);
    if (shut === done) shut = null;
  };
  shut = done;
  addEventListener('pointerdown', off, true);
  addEventListener('keydown', key, true);
  addEventListener('blur', done);
  addEventListener('wheel', off, true);
}
