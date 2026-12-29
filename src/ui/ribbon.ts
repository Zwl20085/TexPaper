import type { EditorState } from 'prosemirror-state';
import type { IconNode } from 'lucide';
import { h, icon } from './dom';

export interface Item { label: string; icon?: IconNode; text?: string; tip?: string; big?: boolean; run: (el: HTMLElement) => void; active?: (s: EditorState) => boolean; enabled?: (s: EditorState) => boolean; cls?: string }
export type Entry = Item | { select: [string, string][]; value: (s: EditorState) => string; run: (v: string) => void; label: string; /** Sits in a row of small buttons. */ inline?: boolean; enabled?: (s: EditorState) => boolean } | { gallery: { id: string; label: string; cls: string }[]; value: (s: EditorState) => string; run: (v: string) => void } | 'break';
export interface Group { name: string; items: Entry[] }
export interface Tab { id: string; name: string; groups: Group[]; when?: (s: EditorState) => boolean }

export class Ribbon {
  dom = h('div', { class: 'ribbon' }); private bar = h('div', { class: 'tabs', role: 'tablist' }); private body = h('div', { class: 'rbody' });
  private upd: { tab: string; f: (s: EditorState) => void }[] = []; private btn = new Map<string, HTMLElement>(); private pane = new Map<string, HTMLElement>(); private cur = ''; private last = '';
  constructor(private tabs: Tab[], file: (el: HTMLElement) => void, right: HTMLElement) {
    const fb = h('button', { class: 'tab file', type: 'button', onclick: () => file(fb) }, 'File'); this.bar.append(fb);
    for (const t of tabs) {
      const b = h('button', { class: `tab${t.when ? ' ctx' : ''}`, type: 'button', role: 'tab', hidden: !!t.when, onclick: () => this.open(t.id) }, t.name); this.btn.set(t.id, b); this.bar.append(b);
      const p = h('div', { class: 'pane', hidden: true, role: 'tabpanel' }, ...t.groups.map((g) => h('div', { class: 'group' }, h('div', { class: 'gi' }, ...this.items(t.id, g.items)), h('div', { class: 'gn' }, g.name)))); this.pane.set(t.id, p); this.body.append(p);
    }
    this.bar.append(h('span', { class: 'grow' }), right); this.dom.append(this.bar, this.body);
    // Keep the text selection while using the ribbon.
    this.dom.addEventListener('mousedown', (e) => { if (!(e.target as HTMLElement).closest('select,input')) e.preventDefault(); }); this.open(tabs[0].id);
  }
  private items(tab: string, items: Entry[]): HTMLElement[] {
    const cols: HTMLElement[] = []; let small: HTMLElement | null = null;
    for (const it of items) {
      if (it === 'break') { small = null; continue; }
      if ('select' in it) { const s = h('select', { 'aria-label': it.label, title: it.label, onchange: () => it.run(s.value) }, ...it.select.map(([v, l]) => h('option', { value: v }, l))); this.upd.push({ tab, f: (st) => { const v = it.value(st); if (s.value !== v) { if (v && ![...s.options].some((o) => o.value === v)) s.append(h('option', { value: v }, v)); s.value = v; } if (it.enabled) s.disabled = !it.enabled(st); } }); if (it.inline) { if (!small) { small = h('div', { class: 'small' }); cols.push(small); } small.append(s); continue; } cols.push(h('div', { class: 'small' }, s)); continue; }
      if ('gallery' in it) { const g = h('div', { class: 'gallery' }); for (const x of it.gallery) { const b = h('button', { type: 'button', class: `sty ${x.cls}`, title: x.label, onclick: () => it.run(x.id) }, x.label); g.append(b); this.upd.push({ tab, f: (st) => b.classList.toggle('on', it.value(st) === x.id) }); } cols.push(g); continue; }
      const b: HTMLButtonElement = h('button', { type: 'button', class: `${it.big ? 'big' : 'sm'} ${it.cls ?? ''}`, title: it.tip ?? it.label, 'aria-label': it.label, onclick: () => it.run(b) }, it.icon && icon(it.icon, it.big ? 26 : 17), it.text ? h('span', { class: 'tx' }, it.text) : it.big && h('span', {}, it.label));
      if (it.active || it.enabled) this.upd.push({ tab, f: (st) => { if (it.active) { const a = it.active(st); b.classList.toggle('on', a); b.setAttribute('aria-pressed', String(a)); } if (it.enabled) b.disabled = !it.enabled(st); } });
      if (it.big) { cols.push(b); small = null; } else { if (!small) { small = h('div', { class: 'small' }); cols.push(small); } small.append(b); }
    }
    return cols;
  }
  open(id: string) { this.cur = id; if (!this.tabs.find((t) => t.id === id)?.when) this.last = id; for (const [k, p] of this.pane) { p.hidden = k !== id; this.btn.get(k)!.classList.toggle('sel', k === id); this.btn.get(k)!.setAttribute('aria-selected', String(k === id)); } if (this.state) this.update(this.state); }
  private state: EditorState | null = null;
  update(s: EditorState) {
    this.state = s;
    for (const t of this.tabs) if (t.when) { const b = this.btn.get(t.id)!, on = t.when(s); if (b.hidden === on) { b.hidden = !on; if (!on && this.cur === t.id) return this.open(this.last); } }
    for (const u of this.upd) if (u.tab === this.cur) u.f(s);
  }
}
