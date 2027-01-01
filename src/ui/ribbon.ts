import type { EditorState } from 'prosemirror-state';
import { ArrowDownRight, ChevronDown, type IconNode } from 'lucide';
import { h, icon } from './dom';

export interface Item {
  label: string;
  icon?: IconNode;
  text?: string;
  tip?: string;
  big?: boolean;
  run: (el: HTMLElement) => void;
  active?: (s: EditorState) => boolean;
  enabled?: (s: EditorState) => boolean;
  /** Left out where it makes no sense, as columns in a book. */ when?: (s: EditorState) => boolean;
  cls?: string;
}
export type Entry =
  | Item
  | {
      select: [string, string][];
      value: (s: EditorState) => string;
      run: (v: string) => void;
      label: string;
      /** Sits in a row of small buttons. */ inline?: boolean;
      enabled?: (s: EditorState) => boolean;
    }
  | {
      gallery: { id: string; label: string; cls: string; tip?: string }[];
      value: (s: EditorState) => string;
      run: (v: string) => void;
    }
  | 'break';
export interface Group {
  name: string;
  items: Entry[];
  when?: (s: EditorState) => boolean;
  /** The small button in the lower right corner, which opens the full dialog. */ more?: {
    tip: string;
    run: () => void;
  };
  /** Which groups fold first in a narrow window: 0 before all others, 2 after them. */ rank?: 0 | 1 | 2;
}
export interface Tab {
  id: string;
  name: string;
  groups: Group[];
  when?: (s: EditorState) => boolean;
}

export class Ribbon {
  dom = h('div', { class: 'ribbon' });
  private bar = h('div', { class: 'tabs', role: 'tablist' });
  private body = h('div', { class: 'rbody' });
  private upd: { tab: string; f: (s: EditorState) => void }[] = [];
  private btn = new Map<string, HTMLElement>();
  private pane = new Map<string, HTMLElement>();
  private cur = '';
  private last = '';
  constructor(
    private tabs: Tab[],
    file: (el: HTMLElement) => void,
    right: HTMLElement,
  ) {
    const fb = h('button', { class: 'tab file', type: 'button', onclick: () => file(fb) }, 'File');
    this.bar.append(fb);
    for (const t of tabs) {
      const b = h(
        'button',
        {
          class: `tab${t.when ? ' ctx' : ''}`,
          type: 'button',
          role: 'tab',
          hidden: !!t.when,
          onclick: () => {
            const again = this.cur === t.id && !this.dom.classList.contains('shut');
            this.open(t.id);
            this.dom.classList.toggle('shut', again);
            this.byKeys = false;
            this.fit();
          },
        },
        t.name,
      );
      this.btn.set(t.id, b);
      this.bar.append(b);
      const p = h(
        'div',
        { class: 'pane', hidden: true, role: 'tabpanel' },
        ...t.groups.map((g) => this.group(t.id, g)),
      );
      this.pane.set(t.id, p);
      this.body.append(p);
    }
    this.bar.append(h('span', { class: 'grow' }), right);
    this.dom.append(this.bar, this.body);
    // Keep the text selection while using the ribbon.
    this.dom.addEventListener('mousedown', (e) => {
      if (!(e.target as HTMLElement).closest('select,input')) e.preventDefault();
    });
    this.open(tabs[0].id);
    new ResizeObserver(() => this.fit()).observe(this.body);
    void document.fonts?.ready.then(() => this.fit());
  }
  private group(tab: string, g: Group) {
    const inner = h(
      'div',
      { class: 'inner' },
      h('div', { class: 'gi' }, ...this.items(tab, g.items)),
      h(
        'div',
        { class: 'gn' },
        h('span', {}, g.name),
        g.more &&
          h(
            'button',
            { type: 'button', class: 'more', title: g.more.tip, 'aria-label': g.more.tip, onclick: g.more.run },
            icon(ArrowDownRight, 12),
          ),
      ),
    );
    const first = g.items.find((x): x is Item => typeof x === 'object' && 'icon' in x && !!x.icon);
    const fold = h(
      'button',
      {
        type: 'button',
        class: 'big fold',
        title: g.name,
        'aria-label': `${g.name} group`,
        'aria-haspopup': 'true',
        onclick: () => (el.classList.contains('drop') ? this.shut?.() : this.drop(el, inner)),
      },
      first ? icon(first.icon!, 26) : h('span', { class: 'aa' }, 'Aa'),
      h('span', {}, g.name, icon(ChevronDown, 11) as unknown as Node),
    );
    const el = h('div', { class: 'group' }, fold, inner);
    el.dataset.rank = String(g.rank ?? 1);
    if (g.when)
      this.upd.push({
        tab,
        f: (s) => {
          const off = !g.when!(s);
          if (el.hidden !== off) {
            el.hidden = off;
            this.fit();
          }
        },
      });
    return el;
  }
  private byKeys = false;
  /** Only the names of the tabs stay while the on-screen keyboard is up; a tap on one brings its commands. Matters on small screens only (phone.css). */
  fold(on: boolean) {
    const c = this.dom.classList;
    if (on ? !c.contains('shut') : this.byKeys) {
      this.shut?.();
      c.toggle('shut', on);
      this.byKeys = on;
      if (!on) this.fit();
    }
  }
  private shut: (() => void) | null = null;
  /** Opens a folded group below its button. */
  private drop(el: HTMLElement, inner: HTMLElement) {
    this.shut?.();
    const r = el.getBoundingClientRect();
    el.classList.add('drop');
    document.body.classList.add('dropped');
    inner.style.top = `${r.bottom}px`;
    inner.style.left = `${Math.max(4, Math.min(r.left, innerWidth - inner.offsetWidth - 4))}px`;
    const off = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !el.contains(e.target as Node)) this.shut?.();
    };
    const pick = (e: Event) => {
      if ((e.target as Element).closest('button')) this.shut?.();
    };
    this.shut = () => {
      this.shut = null;
      el.classList.remove('drop');
      document.body.classList.remove('dropped');
      inner.removeEventListener('click', pick);
      removeEventListener('pointerdown', off, true);
      removeEventListener('keydown', off, true);
    };
    inner.addEventListener('click', pick);
    addEventListener('pointerdown', off, true);
    addEventListener('keydown', off, true);
  }
  /** Folds groups from the right until the tab fits the window, as Word does. */
  private fit() {
    const p = this.pane.get(this.cur);
    if (!p || !this.body.clientWidth) return;
    this.shut?.();
    const gs = [...p.children] as HTMLElement[];
    for (const g of gs) g.classList.remove('tight');
    gs.reverse();
    gs.sort((a, b) => Number(a.dataset.rank) - Number(b.dataset.rank));
    for (const g of gs) {
      if (p.scrollWidth <= this.body.clientWidth) break;
      const w = g.offsetWidth;
      g.classList.add('tight');
      if (g.offsetWidth >= w) g.classList.remove('tight');
    }
    for (const g of [...gs].reverse())
      if (g.classList.contains('tight')) {
        g.classList.remove('tight');
        if (p.scrollWidth > this.body.clientWidth) g.classList.add('tight');
      }
  }
  private items(tab: string, items: Entry[]): HTMLElement[] {
    const cols: HTMLElement[] = [];
    let small: HTMLElement | null = null;
    for (const it of items) {
      if (it === 'break') {
        small = null;
        continue;
      }
      if ('select' in it) {
        const s = h(
          'select',
          { 'aria-label': it.label, title: it.label, onchange: () => it.run(s.value) },
          ...it.select.map(([v, l]) => h('option', { value: v }, l)),
        );
        this.upd.push({
          tab,
          f: (st) => {
            const v = it.value(st);
            if (s.value !== v) {
              if (v && ![...s.options].some((o) => o.value === v)) s.append(h('option', { value: v }, v));
              s.value = v;
            }
            if (it.enabled) s.disabled = !it.enabled(st);
          },
        });
        if (it.inline) {
          if (!small) {
            small = h('div', { class: 'small' });
            cols.push(small);
          }
          small.append(s);
          continue;
        }
        cols.push(h('div', { class: 'small' }, s));
        continue;
      }
      if ('gallery' in it) {
        const g = h('div', { class: 'gallery' });
        for (const x of it.gallery) {
          const b = h(
            'button',
            { type: 'button', class: `sty ${x.cls}`, title: x.tip ?? x.label, onclick: () => it.run(x.id) },
            x.label,
          );
          g.append(b);
          this.upd.push({ tab, f: (st) => b.classList.toggle('on', it.value(st) === x.id) });
        }
        cols.push(g);
        continue;
      }
      const b: HTMLButtonElement = h(
        'button',
        {
          type: 'button',
          class: `${it.big ? 'big' : 'sm'} ${it.cls ?? ''}`,
          title: it.tip ?? it.label,
          'aria-label': it.label,
          onclick: () => it.run(b),
        },
        it.icon && icon(it.icon, it.big ? 26 : 17),
        it.text ? h('span', { class: 'tx' }, it.text) : it.big && h('span', {}, it.label),
      );
      if (it.active || it.enabled || it.when)
        this.upd.push({
          tab,
          f: (st) => {
            if (it.active) {
              const a = it.active(st);
              b.classList.toggle('on', a);
              b.setAttribute('aria-pressed', String(a));
            }
            if (it.enabled) b.disabled = !it.enabled(st);
            if (it.when) b.hidden = !it.when(st);
          },
        });
      if (it.big) {
        cols.push(b);
        small = null;
      } else {
        if (!small) {
          small = h('div', { class: 'small' });
          cols.push(small);
        }
        small.append(b);
      }
    }
    return cols;
  }
  open(id: string) {
    this.cur = id;
    if (!this.tabs.find((t) => t.id === id)?.when) this.last = id;
    for (const [k, p] of this.pane) {
      p.hidden = k !== id;
      this.btn.get(k)!.classList.toggle('sel', k === id);
      this.btn.get(k)!.setAttribute('aria-selected', String(k === id));
    }
    if (this.state) this.update(this.state);
    this.fit();
  }
  private state: EditorState | null = null;
  update(s: EditorState) {
    this.state = s;
    for (const t of this.tabs)
      if (t.when) {
        const b = this.btn.get(t.id)!,
          on = t.when(s);
        if (b.hidden === on) {
          b.hidden = !on;
          if (!on && this.cur === t.id) return this.open(this.last);
        }
      }
    for (const u of this.upd) if (u.tab === this.cur) u.f(s);
  }
}
