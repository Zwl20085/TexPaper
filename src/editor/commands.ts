import { chainCommands, baseKeymap, setBlockType, toggleMark, selectAll } from 'prosemirror-commands';
import { redo, undo } from 'prosemirror-history';
import { liftListItem, sinkListItem, splitListItem, wrapInList } from 'prosemirror-schema-list';
import { type Command, NodeSelection, TextSelection, type EditorState } from 'prosemirror-state';
import { goToNextCell, isInTable } from 'prosemirror-tables';
import { lastRow } from '../model/tables';
import type { Mark, MarkType, Node as PMNode, NodeType } from 'prosemirror-model';
import { InputRule, inputRules, wrappingInputRule } from 'prosemirror-inputrules';
import { schema, newId } from '../model/schema';
import { nextText, pastStruck } from '../model/track';
import { GREEK_NAMES, mathChars } from '../latex/chars';
import { layoutTable } from '../latex/tableLayout';
import type { ParaFormat } from '../model/layout';

const N = schema.nodes,
  M = schema.marks;

/** Enter in a one-line field moves on instead of splitting it. */
const nextField: Command = (state, dispatch) => {
  const { $from } = state.selection;
  const t = $from.parent.type;
  if (![N.title, N.authors, N.abstract, N.keywords, N.caption, N.bio_name, N.bio_text].includes(t)) return false;
  const after = $from.after(
    t === N.caption || t === N.bio_name || t === N.bio_text ? $from.depth - (t === N.bio_name ? 0 : 1) : $from.depth,
  );
  if (!dispatch) return true;
  let tr = state.tr;
  // Authors → abstract; the optional first-page footnote is reached with a click.
  if (t === N.authors) {
    dispatch(
      tr.setSelection(TextSelection.near(tr.doc.resolve(after + tr.doc.nodeAt(after)!.nodeSize + 1))).scrollIntoView(),
    );
    return true;
  }
  const $a = tr.doc.resolve(Math.min(after, tr.doc.content.size));
  if (t === N.caption && $from.node(-1).type === N.table_block)
    tr = tr.setSelection(TextSelection.near(tr.doc.resolve($from.after() + 1)));
  else {
    if (t === N.caption && $a.nodeAfter?.type !== N.paragraph) tr = tr.insert(after, N.paragraph.create());
    tr = tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(after, tr.doc.content.size))));
  }
  dispatch(tr.scrollIntoView());
  return true;
};
/** Enter in the reference list starts a new reference with its own key. */
const splitBib: Command = (state, dispatch) => {
  const { $from, $to } = state.selection;
  if ($from.parent.type !== N.bibitem || !$from.sameParent($to)) return false;
  // At the start, the new line goes above and the reference keeps its key.
  if (!$to.parentOffset && $from.parent.content.size) {
    dispatch?.(state.tr.insert($from.before(), N.bibitem.create({ id: newId('ref') })).scrollIntoView());
    return true;
  }
  dispatch?.(
    state.tr
      .deleteSelection()
      .split($from.pos, 1, [{ type: N.bibitem, attrs: { id: newId('ref') } }])
      .scrollIntoView(),
  );
  return true;
};

/** Enter in a heading, with Word's numbering in mind: before the text it makes room for a new heading above, after a lettered heading comes the next letter, and an empty heading turns into text. */
const headingEnter: Command = (state, dispatch) => {
  const { $from, empty } = state.selection,
    p = $from.parent;
  if (p.type !== N.heading || !empty) return false;
  const id = newId('sec'),
    no = sentence(state);
  if (no) {
    if (dispatch) {
      const tr = backToText(state, no);
      dispatch(tr.split(tr.selection.from).scrollIntoView());
    }
    return true;
  }
  if (!p.content.size) return setBlockType(N.paragraph)(state, dispatch);
  // New words in front of the struck old title: that title stays with them, and the next line comes after both.
  const goOn = p.attrs.style === 'num' && p.attrs.level > 1,
    past = pastStruck(state, goOn ? N.heading.create({ ...p.attrs, id, tc: null }) : N.paragraph.create());
  if (past) {
    dispatch?.(past.scrollIntoView());
    return true;
  }
  if (!$from.parentOffset) {
    dispatch?.(state.tr.insert($from.before(), N.heading.create({ ...p.attrs, id, tc: null })).scrollIntoView());
    return true;
  }
  if ($from.parentOffset < p.content.size || p.attrs.style !== 'num' || p.attrs.level < 2) return false;
  dispatch?.(state.tr.split($from.pos, 1, [{ type: N.heading, attrs: { ...p.attrs, id, tc: null } }]).scrollIntoView());
  return true;
};
/** Tab before a numbered heading moves it one level down, Shift+Tab one level up. */
const headingLevel =
  (by: number): Command =>
  (state, dispatch) => {
    const { $from, empty } = state.selection,
      p = $from.parent;
    if (p.type !== N.heading || !empty || $from.parentOffset) return false;
    const level = p.attrs.level + by;
    if (level >= 1 && level <= 4) dispatch?.(state.tr.setNodeMarkup($from.before(), null, { ...p.attrs, level }));
    return true;
  };
/** The browser leaves the large first letter out of its line, so Home would stop behind it. */
const home =
  (extend: boolean): Command =>
  (state, dispatch, view) => {
    const { $head, $anchor } = state.selection;
    if (!view || !$head.parentOffset || $head.depth !== 1) return false;
    const el = view.nodeDOM($head.before());
    if (!(el instanceof HTMLElement) || !el.classList.contains('dropcap')) return false;
    const start = $head.start();
    if (
      $head.parentOffset > 1 &&
      Math.abs(view.coordsAtPos($head.pos, -1).top - view.coordsAtPos(start + 1, 1).top) > 6
    )
      return false;
    dispatch?.(
      state.tr.setSelection(TextSelection.create(state.doc, extend ? $anchor.pos : start, start)).scrollIntoView(),
    );
    return true;
  };
/** A page or column break where the cursor is. */
export const breakHere =
  (tex: string): Command =>
  (state, dispatch) => {
    const { $from } = state.selection;
    if (!inBody(state)) return false;
    const b = N.raw_block.create({ latex: tex });
    if (!dispatch) return true;
    let tr = state.tr;
    if ($from.depth !== 1 || !$from.parent.isTextblock) {
      const end = $from.depth ? $from.after(1) : state.selection.to;
      tr = tr.insert(end, b);
      if (tr.doc.nodeAt(end + 1)?.type !== N.paragraph) tr = tr.insert(end + 1, N.paragraph.create());
      tr = tr.setSelection(TextSelection.near(tr.doc.resolve(end + 2)));
    } else {
      if (!state.selection.empty) tr = tr.deleteSelection();
      const p = tr.selection.$from;
      if (p.parentOffset) {
        if (p.parentOffset === p.parent.content.size && p.parent.type === N.heading)
          tr = tr.insert(p.after(), N.paragraph.create());
        else tr = tr.split(p.pos);
        const at = tr.doc.resolve(p.pos).after();
        tr = tr.insert(at, b).setSelection(TextSelection.near(tr.doc.resolve(at + 2)));
      } else {
        tr = tr.insert(p.before(), b);
      }
    }
    dispatch(tr.scrollIntoView());
    return true;
  };
const insert =
  (t: string): Command =>
  (state, dispatch) => {
    if (!state.selection.$from.parent.inlineContent) return false;
    dispatch?.(state.tr.insertText(t).scrollIntoView());
    return true;
  };

const inBody = (s: EditorState) => {
  const { $from } = s.selection;
  return $from.depth === 0
    ? $from.index(0) >= 5
    : $from.index(0) >= 5 && $from.node(1).type !== N.bibliography && $from.node(1).type !== N.biography;
};
export const bibPos = (doc: PMNode) => {
  let p = 0;
  doc.forEach((n, pos) => {
    if (n.type === N.bibliography) p = pos;
  });
  return p;
};

export function insertBlock(node: PMNode, splitText = false): Command {
  return (state, dispatch) => {
    if (!dispatch) return true;
    const { $from } = state.selection;
    let tr = state.tr;
    let at: number,
      split = false;
    if (!inBody(state)) {
      at = bibPos(tr.doc);
      tr = tr.insert(at, node);
    } else {
      const top = $from.depth ? $from.node(1) : null;
      const start = $from.depth ? $from.before(1) : $from.pos,
        end = $from.depth
          ? $from.after(1)
          : $from.pos + (state.selection instanceof NodeSelection ? state.selection.node.nodeSize : 0);
      if (top?.type === N.paragraph && !top.content.size) {
        at = start;
        tr = tr.replaceWith(start, end, node);
      } else if (
        splitText &&
        $from.depth === 1 &&
        top?.type === N.paragraph &&
        $from.parentOffset > 0 &&
        $from.parentOffset < top.content.size
      ) {
        tr = tr.split($from.pos);
        at = $from.pos + 1;
        split = true;
        tr = tr.insert(at, node);
      } else {
        split = $from.parentOffset === 0 && $from.depth === 1 && splitText;
        at = split ? start : end;
        tr = tr.insert(at, node);
      }
    }
    const next = tr.doc.nodeAt(at + node.nodeSize);
    if (!next || next.type === N.bibliography || next.type === N.biography)
      tr = tr.insert(at + node.nodeSize, N.paragraph.create());
    // Typing goes on behind an equation, in the rest of the paragraph or in a new one.
    if (node.type === N.equation) {
      const p = at + node.nodeSize,
        after = tr.doc.nodeAt(p);
      if (!after?.isTextblock || (!split && !(after.type === N.paragraph && !after.content.size)))
        tr = tr.insert(p, N.paragraph.create());
      dispatch(tr.setSelection(TextSelection.create(tr.doc, p + 1)).scrollIntoView());
      return true;
    }
    tr = tr.setSelection(node.isAtom ? NodeSelection.create(tr.doc, at) : TextSelection.near(tr.doc.resolve(at + 1)));
    dispatch(tr.scrollIntoView());
    return true;
  };
}
export const insertInline =
  (node: PMNode): Command =>
  (state, dispatch) => {
    const { $from, $to } = state.selection;
    if (!$from.parent.inlineContent) return false;
    if (!$from.parent.canReplaceWith($from.index(), $to.index(), node.type)) return false;
    dispatch?.(state.tr.replaceSelectionWith(node.mark(state.storedMarks ?? $from.marks())).scrollIntoView());
    return true;
  };

export type StyleName = 'body' | 'h1' | 'h2' | 'h3' | 'h4' | 'star' | 'appendix' | 'part';
export function setStyle(s: StyleName): Command {
  return (state, dispatch) => {
    if (!inBody(state)) return false;
    if (s === 'body') return setBlockType(N.paragraph)(state, dispatch);
    const old = state.selection.$from.parent;
    const id = old.type === N.heading ? old.attrs.id : newId('sec');
    // The style it has already is no change, and no step for Undo.
    if (state.selection.$from.sameParent(state.selection.$to) && currentStyle(state) === s) return true;
    return setBlockType(N.heading, {
      level: /^h\d$/.test(s) ? Number(s[1]) : 1,
      id,
      style: s === 'star' || s === 'appendix' || s === 'part' ? s : 'num',
    })(state, dispatch);
  };
}
export function currentStyle(state: EditorState): string {
  const { $from } = state.selection;
  const p = $from.parent;
  if (p.type === N.heading) return p.attrs.style === 'num' ? `h${p.attrs.level}` : p.attrs.style;
  return p.type === N.paragraph &&
    inBody(state) &&
    $from.node(1).type !== N.table_block &&
    $from.node(1).type !== N.nomenclature
    ? 'body'
    : '';
}
export function toggleList(type: NodeType): Command {
  return (state, dispatch) => {
    const { $from } = state.selection;
    if (!inBody(state)) return false;
    for (let d = $from.depth; d > 0; d--) {
      const n = $from.node(d);
      if (n.type === N.list_item) {
        const list = $from.node(d - 1);
        if (list.type === type) return liftListItem(N.list_item)(state, dispatch);
        dispatch?.(state.tr.setNodeMarkup($from.before(d - 1), type));
        return true;
      }
    }
    return wrapInList(type)(state, dispatch);
  };
}
export const clearFormat: Command = (state, dispatch) => {
  const { from, to, empty } = state.selection;
  if (empty) return false;
  if (dispatch) {
    let tr = state.tr;
    for (const m of Object.values(M)) if (m !== M.ins && m !== M.del) tr = tr.removeMark(from, to, m);
    dispatch(tr);
  }
  return true;
};
export const setAlign =
  (align: string): Command =>
  (state, dispatch) => {
    let tr = state.tr;
    const { from, to, $from } = state.selection;
    const hit = new Set<number>();
    state.selection.ranges.forEach((r) =>
      state.doc.nodesBetween(r.$from.pos, r.$to.pos, (n, p) => {
        if (n.type === N.table_cell || n.type === N.table_header) hit.add(p);
      }),
    );
    for (let d = $from.depth; d > 0; d--)
      if ($from.node(d).type === N.table_cell || $from.node(d).type === N.table_header) hit.add($from.before(d));
    void from;
    void to;
    if (!hit.size) return false;
    for (const p of hit) tr = tr.setNodeAttribute(p, 'align', align);
    dispatch?.(tr);
    return true;
  };
/** Finds the enclosing figure or table so contextual tabs can act on it. */
export function enclosing(state: EditorState, ...types: NodeType[]): { node: PMNode; pos: number } | null {
  const s = state.selection;
  if (s instanceof NodeSelection && types.includes(s.node.type)) return { node: s.node, pos: s.from };
  for (let d = s.$from.depth; d > 0; d--)
    if (types.includes(s.$from.node(d).type)) return { node: s.$from.node(d), pos: s.$from.before(d) };
  return null;
}
export const setAttr =
  (name: string, value: unknown, ...types: NodeType[]): Command =>
  (state, dispatch) => {
    const e = enclosing(state, ...types);
    if (!e) return false;
    dispatch?.(state.tr.setNodeAttribute(e.pos, name, value));
    return true;
  };
export const removeBlock =
  (...types: NodeType[]): Command =>
  (state, dispatch) => {
    const e = enclosing(state, ...types);
    if (!e) return false;
    dispatch?.(state.tr.delete(e.pos, e.pos + e.node.nodeSize).scrollIntoView());
    return true;
  };

/** Delete at the end of a paragraph or heading takes in the first list item after it, as Word does. */
const joinList: Command = (state, dispatch) => {
  const { $from, empty } = state.selection;
  if (!empty || $from.parentOffset < $from.parent.content.size || ![N.paragraph, N.heading].includes($from.parent.type))
    return false;
  const next = state.doc.resolve($from.after()).nodeAfter;
  if (next?.isTextblock || (next && !/_list$/.test(next.type.name)) || (!next && $from.depth === 1)) return false;
  for (let d = $from.depth; d > 0; d--) if (/^table_|thanks/.test($from.node(d).type.name)) return false;
  const to = nextText(state.doc, $from.after());
  if (to < 0) return false;
  dispatch?.(state.tr.delete($from.pos, to).scrollIntoView());
  return true;
};
/** Backspace at the start of a paragraph after a list joins the last item, as Word does. */
/** Backspace right after a typed "A. " became a heading gives the typed characters back. */
const unmade: Command = (state, dispatch) => {
  const { $from, empty } = state.selection,
    p = $from.parent,
    no = p.type === N.heading ? made.get(p.attrs.id) : undefined;
  if (!empty || no === undefined || p.content.size) return false;
  dispatch?.(backToText(state, no));
  return true;
};
const joinItem: Command = (state, dispatch) => {
  const { $from, empty } = state.selection;
  if (!empty || $from.parentOffset || $from.depth !== 1 || $from.parent.type !== N.paragraph) return false;
  let n = state.doc.resolve($from.before()).nodeBefore,
    p = $from.before();
  if (!n || !/_list$/.test(n.type.name)) return false;
  while (n && !n.isTextblock && n.lastChild) {
    p--;
    n = n.lastChild;
  }
  if (n?.type !== N.paragraph) return false;
  if (!dispatch) return true;
  const full = $from.parent.content.size > 0,
    tr = full ? state.tr.delete(p - 1, $from.pos) : state.tr.delete($from.before(), $from.after());
  dispatch((full ? tr : tr.setSelection(TextSelection.create(tr.doc, p - 1))).scrollIntoView());
  return true;
};
/** Tab in the last cell adds a row, as in Word. */
export const keys = (ui: Record<string, () => void>): Record<string, Command> => {
  const call =
    (n: string): Command =>
    () => {
      ui[n]();
      return true;
    };
  return {
    'Mod-z': undo,
    'Mod-y': redo,
    'Shift-Mod-z': redo,
    'Mod-b': toggleMark(M.strong),
    'Mod-i': toggleMark(M.em),
    'Mod-u': toggleMark(M.underline),
    'Mod-=': toggleMark(M.sub),
    'Mod-Shift-=': toggleMark(M.sup),
    'Mod-Shift-+': toggleMark(M.sup),
    'Mod-Space': clearFormat,
    'Mod-]': growSize(1),
    'Mod-[': growSize(-1),
    'Mod-Shift->': growSize(1),
    'Mod-Shift-<': growSize(-1),
    'Mod-Shift-.': growSize(1),
    'Mod-Shift-,': growSize(-1),
    'Mod-l': alignText('left'),
    'Mod-e': alignText('center'),
    'Mod-r': alignText('right'),
    'Mod-j': alignText('justify'),
    'Mod-Alt-1': setStyle('h1'),
    'Mod-Alt-2': setStyle('h2'),
    'Mod-Alt-3': setStyle('h3'),
    'Mod-Alt-0': setStyle('body'),
    'Mod-Shift-n': setStyle('body'),
    'Mod-Shift-l': toggleList(N.bullet_list),
    'Alt-=': call('inlineMath'),
    'Alt-Enter': call('box'),
    'Mod-Shift-e': call('equation'),
    'Mod-s': call('save'),
    'Mod-Shift-s': call('saveAs'),
    'Mod-o': call('open'),
    'Mod-f': call('find'),
    'Mod-h': call('find'),
    'Mod-Shift-c': call('cite'),
    'Mod-/': call('insert'),
    'Mod-Shift-r': call('xref'),
    'Mod-Alt-t': call('track'),
    'Mod-Alt-p': call('onPage'),
    Home: home(false),
    'Shift-Home': home(true),
    Tab: chainCommands(
      goToNextCell(1),
      lastRow,
      headingLevel(1),
      (s, d) => {
        let k = 0;
        for (let i = s.selection.$from.depth; i > 0; i--) if (s.selection.$from.node(i).type === N.list_item) k++;
        return k >= 4 || sinkListItem(N.list_item)(s, d);
      },
      (s, d) => {
        if (s.selection.$from.parent.type.name.match(/title|authors|abstract|keywords|bio_name/))
          return nextField(s, d);
        return insert('\u2003')(s, d) || true;
      },
    ),
    'Shift-Tab': chainCommands(goToNextCell(-1), liftListItem(N.list_item), headingLevel(-1), () => true),
    Delete: joinList,
    Backspace: chainCommands(unmade, joinItem),
    'Mod-Enter': breakHere('\\clearpage'),
    'Mod-Shift-Enter': breakHere('\\newpage'),
    'Mod-Shift- ': insert('\u00a0'),
    'Shift-F3': cycleCase,
    'Mod-Shift-k': toggleCaps(M.smallcaps),
    'Mod-Shift-a': toggleCaps(M.allcaps),
    'Mod-Shift-8': call('marks'),
    'Mod-Shift-*': call('marks'),
    'Mod-d': call('font'),
    F7: call('spell'),
    'Mod-Shift-v': call('plain'),
    Enter: chainCommands(
      nextField,
      splitBib,
      headingEnter,
      splitListItem(N.list_item),
      liftListItem(N.list_item),
      baseKeymap.Enter,
    ),
    'Shift-Enter': (s, d) => {
      if (!s.selection.$from.parent.inlineContent) return false;
      d?.(s.tr.replaceSelectionWith(N.hard_break.create()).scrollIntoView());
      return true;
    },
    'Mod-a': selectAll,
  };
};

/** Whether AutoCorrect works while typing. */
export const auto = { on: () => false };
const inP = (s: EditorState) =>
  s.selection.$from.parent.type === N.paragraph && s.selection.$from.depth === 1 && inBody(s);
/** The letter that the next heading of this level gets; "A. Smith" further down is a name. */
const nextLetter = (s: EditorState) => {
  const at = s.selection.$from.before();
  let k = 0;
  s.doc.forEach((n, p) => {
    if (p < at && n.type === N.heading) {
      if (n.attrs.level === 1) k = 0;
      else if (n.attrs.level === 2 && n.attrs.style === 'num') k++;
    }
  });
  return String.fromCharCode(65 + k);
};
/** Headings made from typed numbers, with that number. One that turns out to be a sentence becomes text again. */
const made = new Map<string, string>();
const sentence = (s: EditorState): string | null => {
  const p = s.selection.$from.parent;
  if (p.type !== N.heading) return null;
  const no = made.get(p.attrs.id);
  return no && /\p{Ll}.*[.?!:]$|^.{100,}/u.test(p.textContent) ? no : null;
};
const backToText = (s: EditorState, no: string) => {
  const { $from } = s.selection;
  made.delete($from.parent.attrs.id);
  return s.tr.setBlockType($from.start(), $from.start(), N.paragraph).insertText(no, $from.start());
};
/** A number typed by hand before a title makes a heading, which then numbers itself. */
const inH = (s: EditorState) =>
  s.selection.$from.parent.type === N.heading && s.selection.$from.parent.attrs.style === 'num';
const numbered =
  (level: number, only?: (s: EditorState, m: RegExpMatchArray) => boolean) =>
  (s: EditorState, m: RegExpMatchArray, a: number, b: number) => {
    const id = newId('sec');
    const r =
      auto.on() && inH(s)
        ? s.tr
            .setNodeMarkup(s.selection.$from.before(), null, { ...s.selection.$from.parent.attrs, level })
            .delete(a, b)
        : !auto.on() || !inP(s) || (only && !only(s, m))
          ? null
          : s.tr.delete(a, b).setBlockType(a, a, N.heading, { level, id, style: 'num' });
    if (r && !inH(s)) made.set(id, m[0]);
    return r;
  };
const after = (s: EditorState) => {
  const { $from } = s.selection,
    b = s.doc.resolve($from.before()).nodeBefore;
  return b?.type === N.heading ? (b.attrs.level as number) : 0;
};
export const rules = inputRules({
  rules: [
    new InputRule(/[.?!:]\s$/, (s, m) => {
      const no = sentence(s);
      return no ? backToText(s, no).insertText(m[0].slice(-1)) : null;
    }),
    // A caption numbers itself, so a number typed out of habit goes.
    new InputRule(/^(?:Fig(?:ure|\.)?|Table)\s*(?:\d+|[IVX]+)\s*[.:]\s$/i, (s, _m, a, b) =>
      s.selection.$from.parent.type === N.caption ? s.tr.delete(a, b) : null,
    ),
    new InputRule(/^(?:I|II|III|IV|V|VI|VII|VIII|IX|X)\. $/, numbered(1)),
    new InputRule(
      /^[A-H]\. $/,
      numbered(2, (s, m) => {
        let any = false;
        s.doc.forEach((n) => {
          any ||= n.type === N.heading;
        });
        return any && m[0][0] === nextLetter(s);
      }),
    ),
    new InputRule(
      /^\d\) $/,
      numbered(3, (s) => after(s) === 2),
    ),
    new InputRule(
      /^[a-h]\) $/,
      numbered(4, (s) => after(s) === 3),
    ),
    new InputRule(/(?:^|[\s({[“‘—–\ufffc])"$/, (s, _m, _a, b) => s.tr.insertText('“', b)),
    new InputRule(/"$/, '”'),
    new InputRule(/(?:^|[\s({[“])'$/, (s, _m, _a, b) => s.tr.insertText('‘', b)),
    new InputRule(/'$/, '’'),
    new InputRule(/–-$/, '—'),
    new InputRule(/--$/, '–'),
    // \alpha and a space give a plain Greek letter in the text font, as many authors like it.
    // \theta_1, \alpha^{ref} and \theta_1^2 work too. The next backslash ends a letter as well.
    new InputRule(/\\([A-Za-z]+)((?:[_^](?:[A-Za-z0-9]|\{[^{}]{1,12}\}))*)([\s,.;:)\]=/\\-])$/, (s, m, a, b) => {
      const c = GREEK_NAMES[m[1]] ?? mathChars[m[1]];
      if (!c) return null;
      const had = s.selection.$from.marks();
      if (!m[2]) return s.tr.insertText(c + m[3], a, b);
      const parts = [...m[2].matchAll(/([_^])(?:\{([^{}]*)\}|(.))/g)].map((x) =>
        s.schema.text(x[2] ?? x[3], (x[1] === '_' ? M.sub : M.sup).create().addToSet(had)),
      );
      return s.tr.insertText(c, a, b).insert(a + c.length, [...parts, s.schema.text(m[3], had)]);
    }),
    // $$x^2$$ alone in its paragraph is a displayed equation. Within a sentence it is an inline one.
    new InputRule(/\$\$\s*([^$\s\ufffc](?:[^$\ufffc]*[^$\s\\\ufffc])?)\s*\$\$$/, (s, m, a, b) => {
      const { $from } = s.selection;
      if (
        $from.depth !== 1 ||
        $from.parent.type !== N.paragraph ||
        $from.parent.textBetween(0, a - $from.start(), '', '\ufffc').trim() ||
        b !== $from.end()
      )
        return s.tr.replaceWith(a, b, N.inline_math.create({ latex: m[1] }));
      const node = N.equation.create({ id: newId('eq'), latex: m[1], numbered: false }),
        p = $from.before() + node.nodeSize,
        tr = s.tr.replaceWith($from.before(), $from.after(), node),
        next = tr.doc.nodeAt(p);
      if (next?.type !== N.paragraph || next.content.size) tr.insert(p, N.paragraph.create());
      tr.setSelection(TextSelection.create(tr.doc, p + 1)).scrollIntoView();
      return tr;
    }),
    // Typing $x^2$ makes an inline equation, for people who know LaTeX. An object in between is no part of one.
    new InputRule(/(?<!\$)\$([^$\s\ufffc](?:[^$\ufffc]*[^$\s\\\ufffc])?)\$$/, (s, m, a, b) =>
      s.tr.replaceWith(a, b, N.inline_math.create({ latex: m[1] })),
    ),
    wrappingInputRule(/^\s*[-*•]\s$/, N.bullet_list),
    wrappingInputRule(/^\s*1[.)]\s$/, N.ordered_list),
  ],
});

// ---------- character formats ----------
/** Capitals and small capitals take each other's place. */
export function toggleCaps(m: MarkType): Command {
  return toggleMark(m);
}
export type Case = 'upper' | 'lower' | 'title' | 'sentence' | 'toggle';
const SMALL = /^(a|an|the|and|or|but|nor|of|in|on|at|to|by|for|with|from|as|via|per|vs)$/i;
function recase(t: string, k: Case, start: boolean): string {
  if (k === 'upper') return t.toUpperCase();
  if (k === 'lower') return t.toLowerCase();
  if (k === 'toggle') return [...t].map((c) => (c === c.toLowerCase() ? c.toUpperCase() : c.toLowerCase())).join('');
  if (k === 'sentence') {
    let on = start;
    return t.toLowerCase().replace(/[.!?]\s+|\p{L}/gu, (x) => {
      if (!/\p{L}/u.test(x)) {
        on = true;
        return x;
      }
      const r = on ? x.toUpperCase() : x;
      on = false;
      return r;
    });
  }
  // Abbreviations such as GaN and PWM keep their form in a title.
  let first = start;
  return t.replace(/[\p{L}\p{N}’']+/gu, (w) => {
    const r =
      /\p{Lu}.*\p{Lu}/u.test(w.slice(1)) || (/^\p{Lu}{2,4}$/u.test(w) && t !== t.toUpperCase())
        ? w
        : !first && SMALL.test(w)
          ? w.toLowerCase()
          : w[0].toUpperCase() + w.slice(1).toLowerCase();
    first = false;
    return r;
  });
}
/** The selection, or the word at the cursor. */
export function reach(state: EditorState): [number, number] {
  const { from, to, empty, $from } = state.selection;
  if (!empty || !$from.parent.isTextblock) return [from, to];
  const t = $from.parent.textBetween(0, $from.parent.content.size, undefined, '\ufffc');
  let a = $from.parentOffset,
    b = a;
  const p = $from.parent,
    gone = (i: number) => {
      const n = p.nodeAt(i);
      return !!n && !!M.del.isInSet(n.marks);
    };
  while (a > 0 && !gone(a - 1) && /[\p{L}\p{N}’'-]/u.test(t[a - 1])) a--;
  while (b < t.length && !gone(b) && /[\p{L}\p{N}’'-]/u.test(t[b])) b++;
  return [$from.start() + a, $from.start() + b];
}
export const changeCase =
  (k: Case): Command =>
  (state, dispatch) => {
    const [from, to] = reach(state);
    if (from === to) return false;
    if (!dispatch) return true;
    const jobs: [number, number, PMNode][] = [];
    let last: PMNode | null = null,
      start = true;
    state.doc.nodesBetween(from, to, (n, p, parent) => {
      if (!n.isText || !parent) return true;
      if (M.del.isInSet(n.marks)) return false;
      if (parent !== last) {
        last = parent;
        start = true;
      }
      const a = Math.max(from, p),
        b = Math.min(to, p + n.nodeSize),
        t = n.text!.slice(a - p, b - p),
        r = recase(t, k, start);
      if (/\p{L}/u.test(t)) start = false;
      if (r !== t) jobs.push([a, b, state.schema.text(r, n.marks)]);
      return false;
    });
    const tr = state.tr;
    for (const [a, b, n] of jobs.reverse()) tr.replaceWith(a, b, n);
    if (tr.docChanged) {
      const m = tr.mapping;
      if (!state.selection.empty) tr.setSelection(TextSelection.create(tr.doc, m.map(from, -1), m.map(to, 1)));
      else tr.setSelection(TextSelection.create(tr.doc, Math.min(state.selection.from, tr.doc.content.size)));
      dispatch(tr);
    }
    return true;
  };
const live = (d: PMNode, a: number, b: number) => {
  let t = '';
  d.nodesBetween(a, b, (n, p) => {
    if (n.isText && !M.del.isInSet(n.marks)) t += n.text!.slice(Math.max(0, a - p), b - p) + ' ';
  });
  return t;
};
/** Shift+F3, as in Word: small letters, Capitals, ALL CAPITALS. */
export const cycleCase: Command = (state, dispatch) => {
  const [a, b] = reach(state),
    t = live(state.doc, a, b);
  if (!/\p{L}/u.test(t)) return false;
  return changeCase(t === t.toUpperCase() ? 'lower' : t === t.toLowerCase() ? 'title' : 'upper')(state, dispatch);
};
export interface FontFormat {
  face: 'serif' | 'sans' | 'mono';
  size: number;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strike: boolean;
  caps: '' | 'all' | 'small';
  script: '' | 'sup' | 'sub';
  color: string;
}
export function fontOf(state: EditorState): FontFormat {
  const { empty, from, to, $from } = state.selection;
  let ms = state.storedMarks ?? $from.marks();
  if (!empty) {
    let got = false;
    state.doc.nodesBetween(from, to, (n) => {
      if (n.isInline && !got) {
        ms = n.marks;
        got = true;
      }
      return !got;
    });
  }
  const has = (m: MarkType) => !!m.isInSet(ms);
  return {
    face: has(M.code) ? 'mono' : has(M.sans) ? 'sans' : 'serif',
    size: fontSize(state),
    bold: has(M.strong),
    italic: has(M.em),
    underline: has(M.underline),
    strike: has(M.strike),
    caps: has(M.allcaps) ? 'all' : has(M.smallcaps) ? 'small' : '',
    script: has(M.sup) ? 'sup' : has(M.sub) ? 'sub' : '',
    color: has(M.revised) ? '0000FF' : (M.color.isInSet(ms)?.attrs.hex ?? ''),
  };
}
/** Applies what was changed; everything else in the selection stays as it is. */
export const setFont =
  (f: Partial<FontFormat>): Command =>
  (state, dispatch) => {
    const { from, to, empty } = state.selection;
    if (!dispatch) return true;
    const base = baseSize(state);
    const tr = state.tr;
    const set = (ms: MarkType[], on: Mark | null) => {
      for (const m of ms)
        if (empty) tr.removeStoredMark(m);
        else tr.removeMark(from, to, m);
      if (on) {
        if (empty) tr.addStoredMark(on);
        else tr.addMark(from, to, on);
      }
    };
    if (f.face) set([M.code, M.sans], f.face === 'mono' ? M.code.create() : f.face === 'sans' ? M.sans.create() : null);
    if (f.size) set([M.size], f.size === base ? null : M.size.create({ pt: f.size }));
    if (f.bold !== undefined) set([M.strong], f.bold ? M.strong.create() : null);
    if (f.italic !== undefined) set([M.em], f.italic ? M.em.create() : null);
    if (f.underline !== undefined) set([M.underline], f.underline ? M.underline.create() : null);
    if (f.strike !== undefined) set([M.strike], f.strike ? M.strike.create() : null);
    if (f.caps !== undefined)
      set(
        [M.allcaps, M.smallcaps],
        f.caps === 'all' ? M.allcaps.create() : f.caps === 'small' ? M.smallcaps.create() : null,
      );
    if (f.script !== undefined)
      set([M.sup, M.sub], f.script === 'sup' ? M.sup.create() : f.script === 'sub' ? M.sub.create() : null);
    if (f.color !== undefined)
      set(
        [M.color, M.revised],
        !f.color || f.color === '000000'
          ? null
          : f.color === '0000FF'
            ? M.revised.create()
            : M.color.create({ hex: f.color }),
      );
    if (tr.docChanged || tr.storedMarksSet) dispatch(tr);
    return true;
  };

// ---------- sizes, spacing, tables ----------
const BASE_SIZE: Record<string, number> = {
  title: 24,
  authors: 11,
  abstract: 9,
  keywords: 9,
  caption: 8,
  bibitem: 8,
  bio_name: 8,
  bio_text: 8,
};
function baseSize(state: EditorState): number {
  const { $from } = state.selection;
  for (let d = $from.depth; d > 0; d--) {
    const n = $from.node(d);
    if (n.type === N.table_block && $from.parent.type !== N.caption) return n.attrs.size;
    if (n.type === N.thanks) return 8;
  }
  return BASE_SIZE[$from.parent.type.name] ?? 10;
}
export function fontSize(state: EditorState): number {
  const { from, to, empty, $from } = state.selection;
  let m = M.size.isInSet(state.storedMarks ?? $from.marks());
  if (!empty) {
    m = undefined;
    let first = true;
    state.doc.nodesBetween(from, to, (n) => {
      if (n.isText && first) {
        m = M.size.isInSet(n.marks);
        first = false;
      }
    });
  }
  return m?.attrs.pt ?? baseSize(state);
}
export const setSize =
  (pt: number): Command =>
  (state, dispatch) => {
    const { from, to, empty } = state.selection,
      base = baseSize(state);
    if (!state.selection.$from.parent.inlineContent && empty) return false;
    if (!dispatch) return true;
    if (empty)
      dispatch(pt === base ? state.tr.removeStoredMark(M.size) : state.tr.addStoredMark(M.size.create({ pt })));
    else {
      let tr = state.tr.removeMark(from, to, M.size);
      if (pt !== base) tr = tr.addMark(from, to, M.size.create({ pt }));
      dispatch(tr);
    }
    return true;
  };
export const SIZES = [6, 7, 8, 9, 10, 11, 12, 14, 16, 18, 20, 24];
export const growSize =
  (d: 1 | -1): Command =>
  (state, dispatch) => {
    const s = fontSize(state),
      next = d > 0 ? SIZES.find((x) => x > s) : SIZES.findLast((x) => x < s);
    return next ? setSize(next)(state, dispatch) : false;
  };

/** The body paragraphs in the selection. Text in cells and front matter keeps the journal's format. */
export function paragraphs(state: EditorState): number[] {
  const out: number[] = [];
  const { from, to } = state.selection;
  state.doc.nodesBetween(from, to, (n, p, parent) => {
    if (n.type === N.table_block || n.type === N.nomenclature || n.type === N.thanks) return false;
    if (n.type === N.paragraph && parent?.type.name !== 'thanks') out.push(p);
    return !n.isTextblock;
  });
  return out;
}
export const setPara =
  (attrs: Partial<ParaFormat>): Command =>
  (state, dispatch) => {
    const l = paragraphs(state);
    if (!l.length) return false;
    if (dispatch) {
      let tr = state.tr;
      for (const p of l)
        for (const [k, v] of Object.entries(attrs))
          if (state.doc.nodeAt(p)!.attrs[k] !== v) tr = tr.setNodeAttribute(p, k, v);
      if (tr.docChanged) dispatch(tr);
    }
    return true;
  };
export const paraOf = (state: EditorState): ParaFormat | null => {
  const p = paragraphs(state)[0];
  return p === undefined ? null : (state.doc.nodeAt(p)!.attrs as ParaFormat);
};
export const alignText =
  (a: 'left' | 'center' | 'right' | 'justify'): Command =>
  (state, dispatch) =>
    isInTable(state)
      ? a !== 'justify' && setAlign(a)(state, dispatch)
      : setPara({ align: a === 'justify' ? null : a })(state, dispatch);
export const alignOf = (state: EditorState): string => {
  const c = enclosing(state, N.table_cell, N.table_header);
  return c ? c.node.attrs.align : (paraOf(state)?.align ?? (paraOf(state) ? 'justify' : ''));
};

const NUMERIC =
  /^[+\-−–±<>≤≥~≈]?\s*\d[\d,]*(\.\d+)?\s*(%|°C?|[kKmMµnpGT]?(V|A|W|Hz|Ω|H|F|s|m|g|J|N)|×.*|[a-zµ]{0,3}\d?)?$/;
/** One click for a tidy table: numbers on the decimal point, words on the left, short entries centred, and a width that fits. */
export const autoAlign: Command = (state, dispatch) => {
  const e = enclosing(state, N.table_block);
  if (!e) return false;
  if (!dispatch) return true;
  const table = e.node.child(1),
    at = e.pos + 1 + e.node.child(0).nodeSize + 1;
  const g = layoutTable(table, 252, e.node.attrs.size, 'content');
  let tr = state.tr;
  const where = new Map<PMNode, number>();
  table.forEach((row, ro) =>
    row.forEach((c, co) => {
      where.set(c, at + ro + 1 + co);
    }),
  );
  for (let c = 0; c < g.cols; c++) {
    const body = g.cells.filter((x) => x.col === c && x.cs === 1 && x.row >= g.headerRows),
      texts = body.map((x) => x.node.textContent.trim()).filter((t) => t && !/^[-–—]+$|^n\/?a$/i.test(t));
    const num = texts.length > 0 && texts.every((t) => NUMERIC.test(t)),
      long = texts.some((t) => t.length > 22),
      points = new Set(texts.map((t) => /\.(\d+)/.exec(t)?.[1].length ?? 0));
    const al = num
      ? points.size > 1 || new Set(texts.map((t) => t.replace(/\D.*$/, '').length)).size > 1
        ? 'decimal'
        : 'center'
      : long || (c === 0 && g.cols > 1 && texts.length > 1)
        ? 'left'
        : 'center';
    for (const x of g.cells.filter((x) => x.col === c && x.cs === 1)) {
      const want = x.row < g.headerRows ? (al === 'left' ? 'left' : 'center') : al;
      if (x.align !== want) tr = tr.setNodeAttribute(where.get(x.node)!, 'align', want);
    }
  }
  const crowded = !!g.widths,
    wide = crowded && g.natural.reduce((a, b) => a + b, 0) > 252 * 1.35;
  if (wide !== e.node.attrs.wide && (wide || !crowded)) tr = tr.setNodeAttribute(e.pos, 'wide', wide);
  if (tr.docChanged) dispatch(tr);
  return true;
};
