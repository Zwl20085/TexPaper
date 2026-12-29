/** A field in a box that holds text of the paper: italics, equations and references in it stay what they are. */
import { baseKeymap, toggleMark } from 'prosemirror-commands';
import { history, redo, undo } from 'prosemirror-history';
import { InputRule, inputRules } from 'prosemirror-inputrules';
import { keymap } from 'prosemirror-keymap';
import { DOMSerializer, type Fragment, type Node as PMNode } from 'prosemirror-model';
import { EditorState, Selection } from 'prosemirror-state';
import { EditorView, type NodeViewConstructor } from 'prosemirror-view';
import { renderMath } from '../model/math';
import { schema } from '../model/schema';
import { equationDialog } from './dialogs';
import { h } from './dom';

const M = schema.marks;
/** How something that is not a letter looks in a box. */
function chip(n: PMNode): HTMLElement {
  if (n.type.name === 'inline_math') {
    const e = h('span', { class: 'im' });
    e.innerHTML = renderMath(n.attrs.latex, false);
    return e;
  }
  if (n.type.name === 'hard_break') return document.createElement('br');
  return h(
    'span',
    { class: 'chip' },
    {
      citation: '[ref]',
      crossref: 'ref',
      footnote: 'footnote',
      index_mark: 'index',
      raw_inline: String(n.attrs.latex ?? ''),
    }[n.type.name] ?? '…',
  );
}
const math: NodeViewConstructor = (n, view, at) => {
  const dom = chip(n);
  dom.title = 'Double-click to edit';
  dom.addEventListener('dblclick', (e) => {
    e.preventDefault();
    void equationDialog({ latex: n.attrs.latex, numbered: false, display: false }).then((r) => {
      const p = at();
      if (r?.latex && p !== undefined) view.dispatch(view.state.tr.setNodeAttribute(p, 'latex', r.latex));
      view.focus();
    });
  });
  return { dom, ignoreMutation: () => true };
};
const plainView: NodeViewConstructor = (n) => ({ dom: chip(n), ignoreMutation: () => true });
/** Shows a line as it will read on the page. */
export function drawLine(f: Fragment): Node {
  const s = DOMSerializer.fromSchema(schema),
    out = document.createDocumentFragment();
  f.forEach((n) => {
    if (n.isText) out.append(s.serializeNode(n));
    else out.append(chip(n));
  });
  return out;
}

export interface Rich {
  dom: HTMLElement;
  get(): Fragment;
  set(f: Fragment): void;
  focus(): void;
  destroy(): void;
}
export function richField(
  label: string,
  f: Fragment,
  o: { hint?: string; long?: boolean; enter?: () => void; change?: () => void } = {},
): Rich {
  const doc = (x: Fragment) => schema.nodes.paragraph.create(null, x),
    quote = (re: RegExp, to: string) => new InputRule(re, to),
    box = h('div', { class: `rich${o.long ? ' long' : ''}` });
  const state = (x: Fragment) =>
    EditorState.create({
      doc: doc(x),
      plugins: [
        inputRules({
          rules: [
            quote(/(?:^|[\s({[“])'$/, '‘'),
            quote(/'$/, '’'),
            quote(/--$/, '–'),
            new InputRule(/\$([^$\s](?:[^$]*[^$\s])?)\$$/, (s, m, a, b) =>
              s.tr.replaceWith(a, b, schema.nodes.inline_math.create({ latex: m[1] })),
            ),
          ],
        }),
        keymap({
          'Mod-z': undo,
          'Mod-y': redo,
          'Shift-Mod-z': redo,
          'Mod-b': toggleMark(M.strong),
          'Mod-i': toggleMark(M.em),
          'Mod-=': toggleMark(M.sub),
          'Mod-Shift-=': toggleMark(M.sup),
          'Mod-Shift-+': toggleMark(M.sup),
          Enter: () => {
            o.enter?.();
            return true;
          },
          'Mod-Enter': () => {
            o.enter?.();
            return true;
          },
          'Shift-Enter': () => true,
          Escape: () => {
            box.closest('dialog')?.close();
            return true;
          },
        }),
        keymap(baseKeymap),
        history(),
      ],
    });
  const view = new EditorView(box, {
    state: state(f),
    nodeViews: {
      inline_math: math,
      ...Object.fromEntries(
        ['citation', 'crossref', 'footnote', 'index_mark', 'raw_inline'].map((k) => [k, plainView]),
      ),
    },
    attributes: {
      role: 'textbox',
      'aria-label': label,
      'aria-multiline': String(!!o.long),
      spellcheck: 'false',
      autocorrect: 'off',
      ...(o.hint ? { 'data-hint': o.hint } : {}),
    },
    // One line stays one line. Text from other programs comes without its looks.
    handlePaste(v, e) {
      const d = e.clipboardData,
        t = d?.getData('text/plain') ?? '';
      if (!t || (/data-pm-slice/.test(d!.getData('text/html')) && !/\n/.test(t.trim()))) return false;
      v.dispatch(v.state.tr.insertText(t.replace(/\s+/g, ' ').trim()).scrollIntoView());
      return true;
    },
    dispatchTransaction(tr) {
      view.updateState(view.state.apply(tr));
      mark();
      if (tr.docChanged) {
        const d = box.closest('dialog');
        if (d) d.dataset.edited = '1';
        o.change?.();
      }
    },
  });
  const mark = () => box.classList.toggle('blank', !view.state.doc.content.size);
  mark();
  return {
    dom: box,
    get: () => view.state.doc.content,
    set: (x) => {
      view.updateState(state(x));
      mark();
    },
    focus: () => {
      view.dispatch(view.state.tr.setSelection(Selection.atEnd(view.state.doc)));
      view.focus();
    },
    destroy: () => view.destroy(),
  };
}
