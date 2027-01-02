/** Find and replace. */
import { TextSelection } from 'prosemirror-state';
import { isWhole, nowAt } from '../editor/bookview';
import { findKey } from '../editor/plugins';
import { holdAt, topOf } from '../editor/steady';
import { isBook } from '../model/book';
import { schema } from '../model/schema';
import { h, toast } from '../ui/dom';
import { canvas, findBar } from './frame';
import { view } from './state';

const fq = h('input', { placeholder: 'Find', 'aria-label': 'Find' });
const fr = h('input', { placeholder: 'Replace with', 'aria-label': 'Replace with' });
const fc = h('span', { class: 'hint' });
const fcase = h('input', { type: 'checkbox' });
const setFind = (m: object, show = true) => {
  view.dispatch(view.state.tr.setMeta(findKey, m));
  const f = findKey.getState(view.state)!;
  fc.textContent = f.query ? (f.hits.length ? `${f.index + 1} of ${f.hits.length}` : 'No matches') : '';
  const x = f.hits[f.index];
  if (show && x) {
    const c = isBook(view.state.doc) && !isWhole(view.state) ? nowAt(view.state) : undefined;
    if (c && (x.from < c.from || x.from >= c.to)) {
      view.dispatch(view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(x.from))));
      requestAnimationFrame(() => requestAnimationFrame(() => setFind({})));
      return;
    }
    const d = view.domAtPos(x.from).node;
    (d instanceof Element ? d : d.parentElement)?.scrollIntoView({ block: 'nearest' });
  }
};
/** Where the cursor was when Find was opened: the search begins there, and Esc goes back when nothing found was chosen. */
let origin = 0;
let chosen = false;
/** A letter typed into the field must not turn to another chapter at once: the next letter may already rule that place out. */
let later: ReturnType<typeof setTimeout> | undefined;
const showLater = () => {
  clearTimeout(later);
  later = setTimeout(() => {
    later = undefined;
    setFind({});
  }, 500);
};
const waiting = () => {
  const was = later !== undefined;
  clearTimeout(later);
  later = undefined;
  return was;
};
const step = (d: number) => {
  chosen = true;
  setFind({ index: findKey.getState(view.state)!.index + (waiting() ? 0 : d) });
};
/** The first place behind the cursor. */
function seek(query: string) {
  view.dispatch(view.state.tr.setMeta(findKey, { query }));
  const { hits } = findKey.getState(view.state)!,
    index = Math.max(
      0,
      hits.findIndex((x) => x.to > origin),
    ),
    c = isBook(view.state.doc) && !isWhole(view.state) ? nowAt(view.state) : undefined,
    x = hits[index],
    far = !!c && !!x && (x.from < c.from || x.from >= c.to);
  waiting();
  setFind({ index }, !far);
  if (far) showLater();
}

function replace(all: boolean) {
  const f = findKey.getState(view.state)!;
  if (!f.hits.length) return;
  chosen = true;
  let tr = view.state.tr;
  const like = (t: string) => {
      const r = fr.value;
      return f.matchCase || !r || r !== r.toLowerCase() || f.query !== f.query.toLowerCase() || t === t.toLowerCase()
        ? r
        : t.length > 1 && t === t.toUpperCase()
          ? r.toUpperCase()
          : t[0] !== t[0].toLowerCase()
            ? r[0].toUpperCase() + r.slice(1)
            : r;
    },
    doc = view.state.doc,
    q = f.query.length;
  for (const x of (all ? [...f.hits] : [f.hits[f.index]]).reverse()) {
    if (x.at !== undefined) {
      const n = tr.doc.nodeAt(x.from)!,
        t = n.attrs.text as string;
      tr = tr.replaceWith(
        x.from,
        x.to,
        n.type.create(
          { ...n.attrs, text: t.slice(0, x.at) + like(t.slice(x.at, x.at + q)) + t.slice(x.at + q) },
          null,
          n.marks,
        ),
      );
      continue;
    }
    const m = view.state.doc.resolve(x.from).marksAcross(view.state.doc.resolve(x.to)) ?? [];
    tr = fr.value
      ? tr.replaceWith(x.from, x.to, schema.text(like(doc.textBetween(x.from, x.to)), m))
      : tr.delete(x.from, x.to);
  }
  view.dispatch(tr);
  setFind(all ? {} : { index: findKey.getState(view.state)!.hits.length - (f.hits.length - f.index - 1) });
  if (all) toast(`${f.hits.length} replaced.`);
}

export function openFind() {
  findBar.hidden = false;
  const { from, to } = view.state.selection;
  origin = from;
  chosen = false;
  const s = view.state.doc.textBetween(from, to);
  if (s && s.length < 80) fq.value = s;
  fq.focus();
  fq.select();
  seek(fq.value);
}

function closeFind(back = false) {
  waiting();
  const f = findKey.getState(view.state)!,
    x = f.hits[f.index],
    was = nowAt(view.state)?.from;
  if (back && !chosen && isBook(view.state.doc))
    view.dispatch(
      view.state.tr
        .setSelection(TextSelection.near(view.state.doc.resolve(Math.min(origin, view.state.doc.content.size))))
        .scrollIntoView(),
    );
  else if (x)
    view.dispatch(
      view.state.tr.setSelection(TextSelection.create(view.state.doc, x.at === undefined ? x.from : x.to, x.to)),
    );
  findBar.hidden = true;
  setFind({ query: '' }, false);
  view.focus();
  // Another chapter is laid out only now, so one scroll would miss the cursor.
  const y = (topOf(view, view.state.selection.head) ?? 0) - canvas.getBoundingClientRect().top;
  if (isBook(view.state.doc) && (was !== nowAt(view.state)?.from || y < 0 || y > canvas.clientHeight - 30))
    holdAt(view, () => topOf(view, view.state.selection.head), canvas.clientHeight * 0.35);
}

fq.addEventListener('input', () => {
  chosen = false;
  seek(fq.value);
});
fcase.addEventListener('change', () => setFind({ matchCase: fcase.checked }));
fq.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    step(e.shiftKey ? -1 : 1);
  }
});
findBar.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeFind(true);
});
const fb = (t: string, f: () => void) => h('button', { type: 'button', class: 'plain', onclick: f }, t);
findBar.append(
  fq,
  fb('Previous', () => step(-1)),
  fb('Next', () => step(1)),
  fc,
  h('label', {}, fcase, ' Match case'),
  fr,
  fb('Replace', () => replace(false)),
  fb('Replace all', () => replace(true)),
  h('span', { class: 'grow' }),
  h('button', { class: 'x', type: 'button', 'aria-label': 'Close', onclick: () => closeFind() }, '×'),
);
