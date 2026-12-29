import { createElement, type IconNode } from 'lucide';

/** Tooltips are written with Ctrl; on a Mac they show the Mac's own signs. */
export const MAC = /Mac|iP(hone|ad|od)/.test(navigator.platform);
export const keys = (s: string) =>
  MAC
    ? s.replace(
        /Ctrl\+((?:(?:Shift|Alt)\+)*)(\S)/g,
        (_, m: string, k: string) =>
          (m.includes('Alt') ? '⌥' : '') + (m.includes('Shift') ? '⇧' : '') + (k === 'Y' && !m ? '⇧⌘Z' : '⌘' + k),
      )
    : s;

type Child = Node | string | null | undefined | false;
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Record<string, unknown> = {},
  ...kids: Child[]
): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (let [k, v] of Object.entries(props)) {
    if (MAC && typeof v === 'string' && /^(title|aria-label|data-tip)$/.test(k)) v = keys(v);
    if (v === undefined || v === false || v === null) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v as EventListener);
    else if (k === 'class') e.className = v as string;
    else if (k in e && k !== 'list' && k !== 'style') (e as unknown as Record<string, unknown>)[k] = v;
    else e.setAttribute(k, v === true ? '' : String(v));
  }
  e.append(...kids.filter((x): x is Node | string => !!x).map((x) => (typeof x === 'string' ? keys(x) : x)));
  return e;
}
export const icon = (n: IconNode, size = 18) => {
  const s = createElement(n, { width: size, height: size, 'stroke-width': 1.6 });
  s.setAttribute('aria-hidden', 'true');
  return s;
};

/** Modal dialog. `build` gets a close function; resolves when the dialog is gone. */
export function modal(
  title: string,
  build: (close: () => void, d: HTMLDialogElement) => { body: Node[]; actions?: HTMLElement[]; onOpen?: () => void },
  cls = '',
): Promise<void> {
  return new Promise((ok) => {
    const d = h('dialog', { class: `modal ${cls}`, 'aria-label': title });
    const close = () => d.close();
    const b = build(close, d);
    d.append(
      h(
        'header',
        {},
        h('h2', {}, title),
        h('button', { class: 'x', type: 'button', 'aria-label': 'Close', onclick: close }, '×'),
      ),
      h('div', { class: 'mbody' }, ...b.body),
    );
    if (b.actions) d.append(h('footer', {}, ...b.actions));
    // What was typed or put in here is not in the paper until the box is finished.
    d.addEventListener('input', (e) => {
      if ((e.target as HTMLInputElement).type !== 'search') d.dataset.edited = '1';
    });
    d.addEventListener('click', (e) => {
      if ((e.target as HTMLElement).closest('.palette button')) d.dataset.edited = '1';
    });
    d.addEventListener('close', () => {
      d.remove();
      ok();
    });
    document.body.append(d);
    d.showModal();
    b.onOpen?.();
  });
}
/** The open box whose text is not in the paper yet; with `say`, it tells the person. */
export function unfinished(say = ''): boolean {
  const d = [...document.querySelectorAll<HTMLDialogElement>('dialog.modal[open][data-edited]')].at(-1);
  if (!d || !say) return !!d;
  d.querySelector('.finish')?.remove();
  (d.querySelector('footer') ?? d).prepend(h('p', { class: 'finish err', role: 'alert' }, say));
  return true;
}
export const primary = (label: string, onclick: () => void) =>
  h('button', { class: 'primary', type: 'button', onclick }, label);
export const plain = (label: string, onclick: () => void) =>
  h('button', { class: 'plain', type: 'button', onclick }, label);

export function popup(anchor: HTMLElement, body: HTMLElement) {
  document.querySelector('.popup')?.remove();
  const r = anchor.getBoundingClientRect();
  const p = h('div', { class: 'popup' }, body);
  document.body.append(p);
  p.style.top = `${r.bottom + 4}px`;
  p.style.left = `${Math.max(8, Math.min(r.left, innerWidth - p.offsetWidth - 8))}px`;
  const off = (e: Event) => {
    if (e instanceof KeyboardEvent ? e.key === 'Escape' : !p.contains(e.target as Node)) done();
  };
  const done = () => {
    p.remove();
    removeEventListener('pointerdown', off, true);
    removeEventListener('keydown', off, true);
  };
  setTimeout(() => {
    addEventListener('pointerdown', off, true);
    addEventListener('keydown', off, true);
  });
  return done;
}
let toastT: ReturnType<typeof setTimeout>;
export function toast(msg: string, ms = 4500, ...acts: [string, () => void][]) {
  document.querySelector('.toast')?.remove();
  const t = h(
    'div',
    { class: 'toast', role: 'status' },
    msg,
    ...acts.map(([l, f]) =>
      h(
        'button',
        {
          type: 'button',
          onclick: () => {
            t.remove();
            f();
          },
        },
        l,
      ),
    ),
  );
  document.body.append(t);
  clearTimeout(toastT);
  toastT = setTimeout(() => t.remove(), ms);
  return t;
}
