/** The Assist helpers, in a panel beside the paper. */
import { isBook } from '../model/layout';
import * as I from 'lucide';
import { type Node as PMNode } from 'prosemirror-model';
import { NodeSelection, TextSelection } from 'prosemirror-state';
import * as A from '../editor/assist';
import { goTo } from '../editor/plugins';
import * as S from '../editor/spell';
import { journalOf } from '../model/journals';
import * as T from '../model/track';
import { textDialog } from '../ui/dialogs';
import { h, toast } from '../ui/dom';
import { type Tab } from '../ui/ribbon';
import { lastOnly, pageCount } from './building';
import { num, view } from './state';

export const helper = h('aside', { class: 'helper', hidden: true, 'aria-label': 'Assist' });
export let helping: (() => void) | null = null;

export function showHelper(title: string, make: () => Node[], live = true) {
  const draw = () => {
    const y = helper.scrollTop;
    helper.replaceChildren(
      h(
        'header',
        {},
        h('b', {}, title),
        h(
          'button',
          {
            type: 'button',
            class: 'x',
            'aria-label': 'Close',
            onclick: () => {
              helper.hidden = true;
              helping = null;
              view.focus();
            },
          },
          '×',
        ),
      ),
      ...make(),
    );
    helper.scrollTop = y;
  };
  helping = live ? draw : null;
  helper.hidden = false;
  helper.scrollTop = 0;
  draw();
}

const jumpTo = (from: number, to: number) => {
  const d = view.state.doc,
    max = d.content.size,
    n = d.nodeAt(from);
  const sel =
    n && !n.isInline && NodeSelection.isSelectable(n) && from + n.nodeSize === to
      ? NodeSelection.create(d, from)
      : TextSelection.between(d.resolve(Math.min(from, max)), d.resolve(Math.min(to, max)));
  view.dispatch(view.state.tr.setSelection(sel).scrollIntoView());
  const e = view.domAtPos(sel.from).node;
  (e instanceof Element ? e : e.parentElement)?.scrollIntoView({ block: 'center' });
  view.focus();
};
const report = (f: (d: PMNode) => A.Report) => () => {
  showHelper(f(view.state.doc).title, () => {
    const r = f(view.state.doc);
    return [
      h('p', { class: 'hint' }, r.intro),
      ...(r.hits.length
        ? r.hits
            .slice(0, 200)
            .map((x) =>
              h(
                'button',
                { type: 'button', class: 'hitrow', onclick: () => jumpTo(x.from, x.to) },
                h('b', {}, x.note),
                h('span', {}, x.text),
              ),
            )
        : [h('p', {}, r.none)]),
    ];
  });
};
const showLengths = () =>
  showHelper('Length', () => {
    const l = A.lengths(view.state.doc),
      j = journalOf(view.state.doc),
      top = Math.max(1, ...l.parts.map((p) => p.words));
    return [
      h(
        'p',
        { class: 'hint' },
        `${l.total} words${isBook(view.state.doc) ? ' in the whole book' : ''}${pageCount && !(isBook(view.state.doc) && lastOnly) ? `, ${pageCount} page${pageCount === 1 ? '' : 's'}` : ''}${j ? `. ${j.short}: ${j.free} pages${j.max ? `, up to ${j.max} with charges` : ''}, abstract ${j.abstract[0] ? `${j.abstract[0]} to ` : 'up to '}${j.abstract[1]} words` : ''}.`,
      ),
      h(
        'p',
        { class: 'hint' },
        isBook(view.state.doc)
          ? 'Counted: title, chapters and references.'
          : 'Counted: title, abstract, sections and references. The bottom bar also counts the authors, the first-page footnote, the index terms and the biographies.',
      ),
      ...l.parts.map((p) =>
        h(
          'button',
          { type: 'button', class: 'hitrow', onclick: () => goTo(view, p.pos) },
          h('b', {}, p.name || '(empty heading)'),
          h('span', { class: 'bar' }, h('i', { style: `width:${Math.round((p.words / top) * 70)}%` }), ` ${p.words}`),
        ),
      ),
    ];
  });
const showPhrases = () =>
  showHelper(
    'Phrases',
    () => [
      h('p', { class: 'hint' }, 'Click a phrase to put it at the cursor. … marks what you fill in.'),
      ...A.PHRASES.flatMap(([t, l]) => [
        h('h3', {}, t),
        ...l.map((x) =>
          h(
            'button',
            {
              type: 'button',
              class: 'hitrow',
              onmousedown: (e: Event) => e.preventDefault(),
              onclick: () => {
                const at = view.state.selection.from;
                view.dispatch(view.state.tr.insertText(x));
                const p = view.state.doc.textBetween(at, view.state.selection.to, undefined, '\ufffc').indexOf('…');
                if (p >= 0)
                  view.dispatch(
                    view.state.tr
                      .setSelection(TextSelection.create(view.state.doc, at + p, at + p + 1))
                      .scrollIntoView(),
                  );
                view.focus();
              },
            },
            h('span', {}, x),
          ),
        ),
      ]),
    ],
    false,
  );

/** Every tracked change as a list that can be pasted into the reply to the reviewers. */
async function listChanges() {
  const l = T.changes(view.state.doc);
  if (!l.length) return void toast('There are no tracked changes in this paper.');
  const n = num();
  const where = (p: number) => {
    let s = '';
    for (const [q] of n.headings)
      if (q < p) {
        const x = view.state.doc.nodeAt(q)!;
        if (x.attrs.level === 1) s = `${n.headings.get(q)}${x.textContent}`;
      }
    return s || 'Front matter';
  };
  const rows = l.map(
    (c, i) =>
      `${i + 1}. ${where(c.from)}: ${c.kind === 'ins' ? 'added' : 'deleted'} ${c.what && c.what !== 'paragraph' ? `a ${c.what}` : `“${c.text.replace(/\s+/g, ' ').trim()}”`} (${c.author})`,
  );
  const v = await textDialog('List of changes', rows.join('\n'), {
    ok: 'Copy',
    hint: 'For the reply to the reviewers. Edit it here if you like, then copy it.',
  });
  view.focus();
  if (v !== null)
    await navigator.clipboard.writeText(v).then(
      () => toast('Copied.'),
      () => toast('The browser did not allow copying. Select the text and press Ctrl+C.'),
    );
}

/** Only voices that work on this computer: online voices would send the text away. */
async function localVoice(lang: string) {
  const y = window.speechSynthesis;
  if (!y.getVoices().length)
    await new Promise<void>((ok) => {
      y.addEventListener('voiceschanged', () => ok(), { once: true });
      setTimeout(ok, 1500);
    });
  const l = y.getVoices().filter((v) => v.localService && /^en\b/i.test(v.lang.replace('_', '-')));
  return l.find((v) => v.lang.replace('_', '-') === lang) ?? l[0] ?? null;
}

async function readAloud() {
  const y = window.speechSynthesis;
  if (!y) return void toast('This browser cannot read aloud.');
  if (y.speaking) return y.cancel();
  const { from, to, empty, $from } = view.state.selection;
  const t = (
    empty
      ? $from.parent.textBetween(0, $from.parent.content.size, ' ', ' ')
      : view.state.doc.textBetween(from, to, '\n', ' ')
  ).trim();
  if (!t) return void toast('Put the cursor in a paragraph, or select what should be read.');
  const voice = await localVoice(S.opts.lang === 'gb' ? 'en-GB' : 'en-US');
  if (!voice)
    return void toast(
      'This browser has no English voice on this computer. Online voices are not used, because they would send your text to a server.',
      8000,
    );
  for (const p of t.match(/[^.!?]+[.!?]*\s*/g) ?? [t]) {
    const u = new SpeechSynthesisUtterance(p);
    u.voice = voice;
    u.lang = voice.lang;
    y.speak(u);
  }
  toast('Reading. Click Read aloud again to stop.');
}

const focusMode = () => {
  const on = document.body.classList.toggle('calm');
  if (on) toast('Only the page is shown. Press Escape to bring everything back.', 6000);
  view.focus();
};
export const assistTab = (): Tab => ({
  id: 'assist',
  name: 'Assist',
  groups: [
    {
      name: 'Check my text',
      items: [
        {
          label: 'Writing check',
          big: true,
          icon: I.TextSearch,
          tip: 'Doubled words, long sentences, units without a space and other slips',
          run: report(A.writing),
        },
        {
          label: 'Abbreviations',
          big: true,
          icon: I.WholeWord,
          tip: 'Used before they are explained, or explained twice',
          run: report(A.abbreviations),
        },
        {
          label: 'Mentions',
          big: true,
          icon: I.Unlink,
          tip: 'References never cited, figures never mentioned, numbers typed by hand',
          run: report(A.links),
        },
      ],
    },
    {
      name: 'Write',
      items: [
        {
          label: 'Length',
          big: true,
          icon: I.ChartBar,
          tip: 'Words in each section, and the limits of the journal',
          run: showLengths,
        },
        {
          label: 'Phrases',
          big: true,
          icon: I.MessageSquareQuote,
          tip: 'Common sentences of a paper to start from',
          run: showPhrases,
        },
        {
          label: 'Read aloud',
          big: true,
          icon: I.Volume2,
          tip: 'Reads the selection or the paragraph. Hearing a text shows its slips.',
          run: readAloud,
        },
        { label: 'Focus', big: true, icon: I.Maximize, tip: 'Hides everything but the page', run: focusMode },
      ],
    },
    {
      name: 'Revision',
      items: [
        {
          label: 'List of changes',
          big: true,
          icon: I.ClipboardList,
          tip: 'All tracked changes as text for the reply to the reviewers',
          run: () => void listChanges(),
        },
      ],
    },
  ],
});
