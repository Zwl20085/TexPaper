/** Character and paragraph format, letter case, symbols, tables from the ribbon. */
import { isBook } from '../model/layout';
import * as I from 'lucide';
import { toggleMark } from 'prosemirror-commands';
import { type MarkType } from 'prosemirror-model';
import { EditorState } from 'prosemirror-state';
import * as C from '../editor/commands';
import { escapeText } from '../latex/chars';
import { makeTable } from '../model/schema';
import { COLORS, fontDialog, paraDialog, symbolDialog } from '../ui/dialogs';
import { h, popup, toast } from '../ui/dom';
import { tableGrid } from '../ui/pickmenu';
import { M, run, view } from './state';
import { applyView, view$ } from './views';

const has = (m: MarkType) => (s: EditorState) => {
  const { from, to, empty, $from } = s.selection;
  return empty ? !!m.isInSet(s.storedMarks ?? $from.marks()) : s.doc.rangeHasMark(from, to, m);
};
export const mark = (m: MarkType, ic: I.IconNode, label: string, tip = label) => ({
  label,
  tip,
  icon: ic,
  run: () => run(toggleMark(m)),
  active: has(m),
});

export const tablePicker = (a: HTMLElement) => gridPicker(a, (r, c) => run(C.insertBlock(makeTable(r, c))), 'table');
/** Rows and columns by pointing at them: for a table, or for the pictures of a figure. */
export function gridPicker(a: HTMLElement, pick: (rows: number, cols: number) => void, what = 'pictures') {
  const g = tableGrid((r, c) => {
    done();
    pick(r, c);
  }, what);
  g.dom.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') view.focus();
  });
  const done = popup(a, g.dom);
  g.focus();
}

const printable = (c: string) => {
  const bad = new Set<string>();
  escapeText(c, bad);
  return !bad.size;
};

export async function symbols() {
  await symbolDialog((c) => view.dispatch(view.state.tr.insertText(c).scrollIntoView()), printable);
  view.focus();
}

export async function paragraph() {
  const p = C.paraOf(view.state);
  if (!p) return void toast('Put the cursor in a body paragraph first.');
  const r = await paraDialog(p, isBook(view.state.doc) ? 'book' : 'journal');
  view.focus();
  if (r) run(C.setPara(r));
}

export const toggleMarks = () => {
  view$.marks = !view$.marks;
  applyView();
};
export const marksBtn = {
  label: 'Show spaces and paragraph marks',
  icon: I.Pilcrow,
  tip: 'Show or hide spaces, ¶ and other marks (Ctrl+Shift+8). They are not printed.',
  active: () => view$.marks,
  run: toggleMarks,
};

export async function font() {
  const s = view.state,
    [a, b] = [s.selection.from, s.selection.to];
  const r = await fontDialog(C.fontOf(s), C.SIZES, s.doc.textBetween(a, Math.min(b, a + 60), ' ', ' ').trim());
  view.focus();
  if (r && Object.keys(r).length) run(C.setFont(r));
}

function dropMenu(a: HTMLElement, l: [string, () => void, string?][]) {
  const m = h('div', { class: 'menu narrow' });
  for (const [t, f, c] of l)
    m.append(
      h(
        'button',
        {
          type: 'button',
          onmousedown: (e: Event) => e.preventDefault(),
          onclick: () => {
            done();
            f();
          },
        },
        c !== undefined && h('i', { class: 'dot', style: `background:#${c || '000'}` }),
        h('span', {}, t),
      ),
    );
  const done = popup(a, m);
}

const CASES: [string, C.Case][] = [
  ['UPPERCASE', 'upper'],
  ['lowercase', 'lower'],
  ['Capitalize Each Word', 'title'],
  ['Sentence case', 'sentence'],
  ['tOGGLE cASE', 'toggle'],
];
export const caseMenu = (a: HTMLElement) =>
  dropMenu(a, [
    ...CASES.map(([t, k]) => [t, () => run(C.changeCase(k))] as [string, () => void]),
    ['Small capitals (Ctrl+Shift+K)', () => run(C.toggleCaps(M.smallcaps))],
    ['All capitals as a format (Ctrl+Shift+A)', () => run(C.toggleCaps(M.allcaps))],
  ]);
export const colorMenu = (a: HTMLElement) =>
  dropMenu(
    a,
    COLORS.map(([hex, t]) => [t, () => run(C.setFont({ color: hex })), hex]),
  );

/** A letter on a rainbow bar (see .fcol), with an arrow for the list. */
export const FONT_COLOR: I.IconNode = [
  ['path', { d: 'M3.5 15 9 2.5 14.5 15M5.4 10.8h7.2' }],
  ['path', { d: 'm19 10 2.3 2.6 2.3-2.6' }],
];
export const style = (id: string, label: string, tip = label) => ({ id, label, cls: id, tip });
export const align = (a: string, ic: I.IconNode) => ({ label: `Align ${a}`, icon: ic, run: () => run(C.setAlign(a)) });
