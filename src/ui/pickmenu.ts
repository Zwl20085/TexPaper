/** A menu at the cursor with a second level beside it: a letter or the arrows choose a kind, typing narrows what is listed there. The mouse works too. */
import type { IconNode } from 'lucide';
import { h, icon } from './dom';

export interface Row {
  /** The number, as the paper prints it. */ no: string;
  text: string;
  /** Shown instead of the text, such as a drawn equation. */ html?: string;
  /** More words that find it. */ find?: string;
  run: () => void;
}
export interface Panel {
  dom: HTMLElement;
  focus: () => void;
}
export interface Kind {
  label: string;
  icon: IconNode;
  /** The letter that chooses it. */ hot: string;
  key?: string;
  off?: boolean;
  run?: () => void;
  rows?: () => Row[];
  /** Several rows at once, ticked with Shift+Enter. */ many?: (l: Row[]) => void;
  /** A last line below the rows. */ more?: { label: string; run: () => void };
  /** Something of its own as the second level. */ panel?: (pick: (f: () => void) => void) => Panel;
}
export interface Anchor {
  left: number;
  top: number;
  bottom: number;
}

const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase(),
  tight = (s: string) => plain(s).replace(/[^\p{L}\p{N}\s]/gu, '');
/** Rows with every typed word; the one with exactly that number comes first. */
export function narrow(rows: Row[], q: string): Row[] {
  const words = plain(q).split(/\s+/).filter(Boolean);
  if (!words.length) return rows;
  const n = tight(q).replace(/\s/g, ''),
    nr = (r: Row) => tight(r.no).replace(/\s/g, '');
  const hit = rows.filter((r) => {
      const t = `${r.no} ${r.text} ${r.find ?? ''}`,
        a = plain(t),
        b = tight(t);
      return words.every((w) => a.includes(w) || (!!tight(w) && b.includes(tight(w))));
    }),
    own = n
      ? hit.filter((r) => nr(r) === n || nr(r).replace(/^(fig|table|section|appendix|algorithm|chapter)/, '') === n)
      : [];
  return [...own, ...hit.filter((r) => !own.includes(r))];
}

const MOST = 100;
let shut: (() => void) | null = null;
export function pickMenu(title: string, at: Anchor, kinds: Kind[], back: () => void) {
  shut?.();
  const root = h('div', { class: 'popup menu ctx pm', role: 'menu', 'aria-label': title }),
    box = h('div', { class: 'pmbox' }, root);
  let sub: HTMLElement | null = null,
    from: HTMLElement | null = null,
    timer = 0;
  const done = () => {
      clearTimeout(timer);
      box.remove();
      removeEventListener('pointerdown', off, true);
      if (shut === done) shut = null;
    },
    off = (e: Event) => {
      if (!box.contains(e.target as Node)) done();
    };
  const act = (f: () => void) => {
      done();
      back();
      f();
    },
    leave = () => {
      done();
      back();
    };
  const close = () => {
    sub?.remove();
    sub = null;
    from?.setAttribute('aria-expanded', 'false');
    from?.classList.remove('sel');
    const b = from;
    from = null;
    b?.focus();
  };
  const open = (k: Kind, b: HTMLElement) => {
    clearTimeout(timer);
    if (from === b) return;
    if (!k.rows && !k.panel) return act(k.run!);
    close();
    from = b;
    b.classList.add('sel');
    b.setAttribute('aria-expanded', 'true');
    const p = k.panel ? k.panel(act) : list(k);
    sub = h('div', { class: `popup pmsub${k.panel ? ' own' : ''}` }, p.dom);
    box.append(sub);
    const r = root.getBoundingClientRect(),
      w = sub.offsetWidth,
      right = r.right + 3;
    sub.style.left = `${right + w <= innerWidth - 4 ? right : r.left - w - 3 >= 4 ? r.left - w - 3 : Math.max(4, innerWidth - w - 6)}px`;
    sub.style.top = `${Math.max(4, Math.min(b.getBoundingClientRect().top - 6, innerHeight - sub.offsetHeight - 6))}px`;
    p.focus();
  };
  const list = (k: Kind): Panel => {
    const rows = k.rows!(),
      ticked = new Set<Row>();
    let now: Row[] = [],
      cur = 0;
    const ul = h('div', { class: 'pmlist', role: 'listbox', id: 'pmlist', 'aria-label': k.label });
    const q = h('input', {
      type: 'text',
      placeholder: 'Type to filter',
      'aria-label': `Filter: ${k.label}`,
      role: 'combobox',
      autocomplete: 'off',
      spellcheck: false,
    });
    q.setAttribute('aria-controls', 'pmlist');
    q.setAttribute('aria-expanded', 'true');
    const total = () => now.length + (k.more ? 1 : 0),
      els = () => [...ul.querySelectorAll<HTMLElement>('[role=option]')];
    const mark = () => {
      els().forEach((e, i) => {
        e.classList.toggle('on', i === cur);
        e.setAttribute('aria-selected', String(i === cur));
        if (i === cur) {
          q.setAttribute('aria-activedescendant', e.id);
          e.scrollIntoView({ block: 'nearest' });
        }
      });
    };
    const tick = (r: Row) => {
      if (!ticked.delete(r)) ticked.add(r);
      foot.textContent = ticked.size
        ? `${ticked.size} chosen. Enter inserts ${ticked.size > 1 ? 'them' : 'it'}.`
        : hint;
    };
    const take = (i: number) => {
      if (i === now.length) {
        if (k.more) act(k.more.run);
        return;
      }
      const r = now[i];
      if (!r) return;
      if (ticked.size && k.many) {
        ticked.add(r);
        const l = rows.filter((x) => ticked.has(x));
        return act(() => k.many!(l));
      }
      act(r.run);
    };
    const draw = () => {
      const hits = narrow(rows, q.value);
      now = hits.slice(0, MOST);
      cur = Math.max(0, Math.min(cur, total() - 1));
      ul.replaceChildren(
        ...now.map((r, i) => {
          const t = h('span');
          if (r.html) t.innerHTML = r.html;
          else t.textContent = r.text;
          const e = h(
            'div',
            {
              role: 'option',
              id: `pm-${i}`,
              class: ticked.has(r) ? 'tick' : '',
              onclick: (e: Event) => {
                if (k.many && (e as MouseEvent).shiftKey) {
                  tick(r);
                  draw();
                } else take(i);
              },
              onmousemove: () => {
                if (cur !== i) {
                  cur = i;
                  mark();
                }
              },
            },
            h('b'),
            t,
          );
          e.firstElementChild!.textContent = r.no;
          return e;
        }),
        ...(now.length ? [] : [h('p', { class: 'hint' }, rows.length ? 'Nothing matches.' : 'Nothing here yet.')]),
        ...(hits.length > MOST
          ? [h('p', { class: 'hint' }, `${hits.length - MOST} more. Type to narrow the list.`)]
          : []),
        ...(k.more
          ? [
              h(
                'div',
                {
                  role: 'option',
                  id: 'pm-more',
                  class: 'pmmore',
                  onclick: () => take(now.length),
                  onmousemove: () => {
                    if (cur !== now.length) {
                      cur = now.length;
                      mark();
                    }
                  },
                },
                h('b', {}, '+'),
                h('span', {}, k.more.label),
              ),
            ]
          : []),
      );
      mark();
    };
    const hint = k.many ? 'Enter inserts. Shift+Enter ticks several.' : 'Enter inserts. Esc goes back.',
      foot = h('div', { class: 'pmfoot', role: 'status' }, hint);
    q.addEventListener('input', () => {
      cur = 0;
      draw();
    });
    q.addEventListener('keydown', (e) => {
      if (e.isComposing || e.keyCode === 229) return e.stopPropagation();
      const n = total();
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') cur = n ? (cur + (e.key === 'ArrowDown' ? 1 : -1) + n) % n : 0;
      else if (e.key === 'PageDown' || e.key === 'PageUp')
        cur = Math.max(0, Math.min(n - 1, cur + (e.key === 'PageDown' ? 8 : -8)));
      else if (e.key === 'Enter') {
        e.preventDefault();
        e.stopPropagation();
        if (e.repeat) return;
        if (e.shiftKey && k.many) {
          if (now[cur]) {
            tick(now[cur]);
            if (q.value) {
              q.value = '';
              cur = 0;
            }
            draw();
          }
        } else if (ticked.size && k.many && !q.value && cur < now.length)
          act(() => k.many!(rows.filter((x) => ticked.has(x))));
        else take(cur);
        return;
      } else return;
      e.preventDefault();
      e.stopPropagation();
      mark();
    });
    draw();
    return { dom: h('div', {}, q, ul, foot), focus: () => q.focus() };
  };
  for (const k of kinds) {
    const b: HTMLButtonElement = h(
      'button',
      {
        type: 'button',
        role: 'menuitem',
        disabled: !!k.off,
        onclick: () => open(k, b),
        onmouseenter: () => {
          clearTimeout(timer);
          timer = window.setTimeout(() => {
            if (k.off || from === b) return;
            if (k.rows || k.panel) open(k, b);
            else if (sub) {
              close();
              b.focus();
            }
          }, 220);
        },
        onmouseleave: () => clearTimeout(timer),
      },
      icon(k.icon, 16),
      h('span', {}, k.label),
      h('kbd', {}, k.hot.toUpperCase()),
      h('em', {}, k.rows || k.panel ? '›' : ''),
    );
    if (k.rows || k.panel) {
      b.setAttribute('aria-haspopup', 'true');
      b.setAttribute('aria-expanded', 'false');
    }
    if (k.key) b.title = k.key;
    root.append(b);
  }
  box.addEventListener('mousedown', (e) => {
    if (!(e.target as Element).closest('input')) e.preventDefault();
  });
  box.addEventListener('contextmenu', (e) => e.preventDefault());
  box.addEventListener('keydown', (e) => {
    const inSub = !!sub?.contains(e.target as Node),
      typed = e.target instanceof HTMLInputElement,
      stop = () => {
        e.preventDefault();
        e.stopPropagation();
      };
    if ((e.ctrlKey || e.metaKey) && (e.key === '/' || e.code === 'Slash')) {
      stop();
      return leave();
    }
    if (e.key === 'Tab') {
      stop();
      return leave();
    }
    if (inSub) {
      if (
        e.key === 'Escape' ||
        (typed && !(e.target as HTMLInputElement).value && (e.key === 'ArrowLeft' || e.key === 'Backspace')) ||
        (!typed && e.key === 'ArrowLeft')
      ) {
        stop();
        if (!e.repeat) close();
      } else if ((e.ctrlKey || e.metaKey) && /^[sfo]$/i.test(e.key)) leave();
      return;
    }
    // Chinese input leaves e.key without the letter, and a key that still holds Ctrl from the shortcut counts too.
    const b = [...root.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')],
      i = b.indexOf(document.activeElement as HTMLButtonElement),
      c = /^[a-z]$/i.test(e.key) ? e.key.toLowerCase() : /^Key[A-Z]$/.test(e.code) ? e.code[3].toLowerCase() : '',
      k = c && !e.altKey ? kinds.findIndex((x) => x.hot === c && !x.off) : -1;
    if (/^(Shift|Control|Alt|Meta)$/.test(e.key)) return;
    stop();
    if (e.key === 'Escape') return leave();
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp')
      return b[(i + (e.key === 'ArrowDown' ? 1 : -1) + b.length) % b.length]?.focus();
    if (e.repeat) return;
    if (k >= 0) {
      const x = root.children[k] as HTMLElement;
      x.focus();
      open(kinds[k], x);
    } else if (e.key === 'ArrowRight' || e.key === 'Enter' || e.key === ' ') {
      const x = kinds[[...root.children].indexOf(b[i])];
      if (x && (e.key !== 'ArrowRight' || x.rows || x.panel)) open(x, b[i]);
    }
  });
  document.body.append(box);
  const w = root.offsetWidth,
    t = root.offsetHeight;
  root.style.left = `${Math.max(4, Math.min(at.left, innerWidth - w - 6))}px`;
  root.style.top = `${at.bottom + 4 + t <= innerHeight - 6 ? Math.max(4, at.bottom + 4) : at.top - t - 4 >= 4 ? Math.min(at.top - t - 4, innerHeight - t - 6) : Math.max(4, innerHeight - t - 6)}px`;
  shut = done;
  addEventListener('pointerdown', off, true);
  root.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
}

/** The squares that give the size of a new table. Arrow keys and Enter, or the mouse. */
export function tableGrid(pick: (rows: number, cols: number) => void, what = 'table'): Panel {
  const lab = h('div', { class: 'hint' }, `Insert ${what}`),
    g = h('div', { class: 'tgrid' }),
    cells: HTMLElement[] = [];
  let r = 3,
    c = 3;
  const show = (a: number, b: number) => {
    r = a;
    c = b;
    lab.textContent = `${r} × ${c} ${what}`;
    cells.forEach((x, i) => {
      x.classList.toggle('on', Math.floor(i / 8) < r && i % 8 < c);
      x.tabIndex = i === (r - 1) * 8 + c - 1 ? 0 : -1;
    });
  };
  for (let y = 1; y <= 8; y++)
    for (let x = 1; x <= 8; x++) {
      const b = h('button', {
        type: 'button',
        'aria-label': `${y} rows, ${x} columns`,
        onmouseenter: () => show(y, x),
        onclick: () => pick(y, x),
      });
      cells.push(b);
      g.append(b);
    }
  g.addEventListener('keydown', (e) => {
    const d = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[e.key];
    if (!d || (e.key === 'ArrowLeft' && c === 1)) return;
    e.preventDefault();
    e.stopPropagation();
    show(Math.max(1, Math.min(8, r + d[0])), Math.max(1, Math.min(8, c + d[1])));
    cells[(r - 1) * 8 + c - 1].focus();
  });
  return {
    dom: h('div', {}, lab, g),
    focus: () => {
      show(r, c);
      cells[(r - 1) * 8 + c - 1].focus();
    },
  };
}
