import * as I from 'lucide';
import type { Paper } from '../files/storage';
import type { Journal } from '../model/journals';
import { WORDMARK } from '../data/wordmark';
import { type Known, day, makeName, nextVersion, tidy, tidyInitials } from '../files/academic';
import { h, icon, keys } from './dom';

/** A place for a file on this computer: what it is good for, and what it does not hold. */
export type Format = 'texpaper' | 'docx' | 'pdf' | 'zip' | 'tex';
export type Section = 'home' | 'new' | 'open' | 'info' | 'academic' | 'saveas' | 'about';
export interface FileActions {
  desk: boolean;
  name(): string;
  /** Where the open paper is stored now. */ where(): string;
  facts(): [string, string][];
  journals: Journal[];
  papers(): Promise<Paper[]>;
  called(p: Paper): string;
  /** What the file of a paper does not have yet. With `quick`, only whether there is a file. */ note(
    p: Paper,
    quick: boolean,
  ): Promise<string>;
  blank(j?: Journal): void;
  book(): void;
  sample(): void;
  browse(): void;
  open(p: Paper): void;
  /** Asks first. True when the paper is gone. */ remove(p: Paper): Promise<boolean>;
  /** The last short title and version of this paper, the initials used on this computer, and the folder of its file. */ academic(): Promise<{
    last: Known | null;
    initials: string;
    folder: string;
  }>;
  /** Writes the next version. `elsewhere` asks for a folder. */ /** Puts the old versions into one file. */ tidy(): void;
  academicSave(title: string, v: number, initials: string, elsewhere: boolean): void;
  save(): void;
  saveAs(f: Format, name: string): void;
  details(): void;
  versions(): void;
  backup(): void;
  check: (() => void) | null;
  agent: (() => void) | null;
  about(): HTMLElement;
}

const S = 'http://www.w3.org/2000/svg';
function svg(tag: string, props: Record<string, string | number>, ...kids: Element[]) {
  const e = document.createElementNS(S, tag);
  for (const [k, v] of Object.entries(props)) e.setAttribute(k, String(v));
  e.append(...kids);
  return e;
}

// ---------- the logo in the background ----------
/** The five lines of text beside and below the T: x, y and width in the logo. */
const LINES = [
  [41, 12, 12],
  [41, 22, 12],
  [41, 32.5, 12],
  [11, 44, 42],
  [11, 52, 28],
];
const T = 'M11 12H37V21H33.5L31.5 17H27.5V33L31 34.5V37H17V34.5L20.5 33V17H16.5L14.5 21H11Z';
/** How long each line is in each place, as a part of its own length. The last page of text looks different everywhere. */
const SHAPES: Record<string, number[]> = {
  home: [1, 1, 1, 1, 1],
  new: [1, 0.45, 0, 0, 0],
  open: [1, 0.7, 1, 0.62, 1.5],
  info: [0.5, 1, 0.5, 0.8, 0.8],
  academic: [0.5, 0.8, 0.35, 1, 0.45],
  texpaper: [1, 1, 1, 1, 1],
  docx: [1, 1, 0.6, 1, 1.5],
  pdf: [1, 1, 1, 1, 1.5],
  zip: [0.6, 0.6, 0.6, 0.45, 0.67],
  tex: [0.7, 1, 0.4, 0.55, 1.2],
  about: [1, 1, 1, 1, 1],
};
const mark = (cls: string, box = '0 0 64 64') =>
  svg(
    'svg',
    { viewBox: box, class: cls, 'aria-hidden': 'true' },
    svg(
      'defs',
      {},
      svg(
        'linearGradient',
        { id: 'fmark-ink', gradientUnits: 'userSpaceOnUse', x1: 8, y1: 10, x2: 56, y2: 58 },
        svg('stop', { offset: 0, class: 's0' }),
        svg('stop', { offset: 1, class: 's1' }),
      ),
    ),
    svg('path', { d: T, class: 'g' }),
    ...LINES.map(([x, y, w]) => svg('rect', { x, y, width: w, height: 4, rx: 1, class: 'l' })),
  );

// ---------- small pages ----------
/** A page drawn from the paper itself, so that papers can be told apart by their look. */
interface Bit {
  k: 'title' | 'names' | 'wide' | 'head' | 'text' | 'fig' | 'table' | 'eq';
  n: number;
}
interface Look {
  cols: 1 | 2;
  bits: Bit[];
  ink?: string;
  plus?: boolean;
}
function sheet({ cols, bits, ink, plus }: Look) {
  const W = 68,
    H = 88,
    M = 7,
    gap = 4,
    cw = cols === 2 ? (W - 2 * M - gap) / 2 : W - 2 * M,
    g = svg(
      'svg',
      { viewBox: `0 0 ${W} ${H}`, class: 'sheetlet', 'aria-hidden': 'true' },
      svg('rect', { width: W, height: H, class: 'p' }),
    );
  let y = 9,
    col = 0,
    top = 9;
  const bar = (x: number, w: number, t: number, cls: string, fill = '') =>
    g.append(
      svg('rect', { x, y, width: Math.max(1, w), height: t, class: cls, ...(fill ? { style: `fill:${fill}` } : {}) }),
    );
  const room = (n: number) => {
    if (y + n <= H - 7) return true;
    col++;
    y = top;
    return col < cols;
  };
  for (const b of bits) {
    const x = M + col * (cw + gap);
    if (b.k === 'title') {
      const w = Math.min(46, Math.max(20, b.n));
      bar((W - w) / 2, w, 3, 'd', ink);
      y += 5.5;
      top = y;
      continue;
    }
    if (b.k === 'names') {
      bar((W - 22) / 2, 22, 1.4, 't');
      y += 5;
      top = y;
      continue;
    }
    if (b.k === 'head') {
      if (!room(5)) break;
      const at = M + col * (cw + gap),
        w = Math.min(cw * 0.7, Math.max(8, b.n));
      y += 1;
      bar(cols === 2 ? at + (cw - w) / 2 : at, w, 1.6, 'd', ink);
      y += 3.4;
      continue;
    }
    if (b.k === 'fig' || b.k === 'table') {
      if (!room(15)) break;
      const at = M + col * (cw + gap);
      y += 0.5;
      bar(at, cw, 12, b.k === 'fig' ? 'f' : 'tb');
      if (b.k === 'table')
        for (const r of [3, 6, 9]) g.append(svg('rect', { x: at, y: y + r, width: cw, height: 0.5, class: 't' }));
      y += 14.5;
      continue;
    }
    if (b.k === 'eq') {
      if (!room(5)) break;
      const at = M + col * (cw + gap);
      y += 0.6;
      bar(at + cw * 0.2, cw * 0.6, 1.8, 'd');
      y += 3.8;
      continue;
    }
    void x;
    let left = b.n,
      over = false;
    while (left > 0) {
      if (!room(2.4)) {
        over = true;
        break;
      }
      bar(M + col * (cw + gap), cw * Math.min(1, Math.max(0.25, left)), 1.1, 't');
      y += 2.4;
      left--;
    }
    if (over) break;
    y += 0.6;
  }
  if (plus) g.append(svg('path', { d: 'M34 37V51M27 44H41', class: 'plus' }));
  return g;
}
const PAPER: Bit[] = [
  { k: 'title', n: 42 },
  { k: 'names', n: 1 },
  { k: 'text', n: 5.4 },
  { k: 'head', n: 14 },
  { k: 'text', n: 6.5 },
  { k: 'eq', n: 1 },
  { k: 'text', n: 4.3 },
  { k: 'fig', n: 1 },
  { k: 'text', n: 7.5 },
  { k: 'head', n: 12 },
  { k: 'text', n: 20 },
];
const BOOK: Bit[] = [
  { k: 'head', n: 16 },
  { k: 'head', n: 34 },
  { k: 'text', n: 5.5 },
  { k: 'head', n: 22 },
  { k: 'text', n: 6.3 },
  { k: 'fig', n: 1 },
  { k: 'text', n: 20 },
];
/** The first page of a stored paper, roughly. */
function portrait(p: Paper): Look {
  type J = { type: string; text?: string; attrs?: Record<string, unknown>; content?: J[] };
  const d = p.doc as J,
    len = (n: J): number =>
      (n.text?.length ?? 0) + (n.content ?? []).reduce((s, x) => s + len(x), n.type === 'inline_math' ? 6 : 0),
    look = (d.attrs?.layout as { look?: string } | undefined)?.look,
    one = look === 'book',
    per = one ? 90 : 48,
    bits: Bit[] = [];
  for (const n of (d.content ?? []).slice(0, 40)) {
    const c = len(n);
    if (n.type === 'title') {
      if (c) bits.push({ k: 'title', n: c * 0.8 });
    } else if (n.type === 'authors') {
      if (c) bits.push({ k: 'names', n: 1 });
    } else if (n.type === 'heading') bits.push({ k: 'head', n: c });
    else if (n.type === 'figure') bits.push({ k: 'fig', n: 1 });
    else if (n.type === 'table_block') bits.push({ k: 'table', n: 1 });
    else if (n.type === 'equation') bits.push({ k: 'eq', n: 1 });
    else if (c && n.type !== 'thanks') bits.push({ k: 'text', n: Math.max(0.3, Math.min(40, c / per)) });
  }
  return { cols: one ? 1 : 2, bits, ink: look === 'tii' ? '#004393' : '' };
}

// ---------- formats ----------
interface Kind {
  id: Format;
  name: string;
  line: string;
  good: string[];
  not?: string;
}
const KINDS: Kind[] = [
  {
    id: 'texpaper',
    name: 'TexPaper paper',
    line: 'To go on writing later',
    good: [
      'Holds everything: text, pictures, tracked changes and spoken comments',
      'Save goes back to this file from now on',
      'Inside, it is an ordinary LaTeX project',
    ],
  },
  {
    id: 'docx',
    name: 'Word document',
    line: 'For co-authors who use Word',
    good: [
      'Equations stay editable in Word',
      'Citations and cross-references become Word fields',
      'Tracked changes stay as revisions',
    ],
    not: 'Word sets its own pages, so page breaks can differ from the PDF.',
  },
  {
    id: 'pdf',
    name: 'PDF',
    line: 'To read, print or send',
    good: ['The page as LaTeX sets it, with the IEEE class', 'Looks the same on every computer'],
    not: 'A PDF cannot be opened here again. Keep a TexPaper file too.',
  },
  {
    id: 'zip',
    name: 'LaTeX project',
    line: 'For the journal, or another LaTeX editor',
    good: ['main.tex together with the figures', 'Can be opened here again'],
    not: 'Spoken comments are left out.',
  },
  {
    id: 'tex',
    name: 'LaTeX text only',
    line: 'One .tex file',
    good: ['The source of the paper as plain text', 'Can be opened here again'],
    not: 'Pictures are not in it. Choose LaTeX project to keep them.',
  },
];
const leaf = (ext: string) =>
  h(
    'span',
    { class: `leaf k-${ext}`, 'aria-hidden': 'true' },
    h('i', {}, ext === 'texpaper' ? 'T' : ext.toUpperCase()),
  );

/** Who double-clicks a paper here opens it with the first click. The second must not hit what lies below. */
let heed = () => {};
function swallow() {
  heed();
  const kinds = ['mousedown', 'mouseup', 'click', 'dblclick'],
    no = (e: Event) => {
      if ((e as MouseEvent).detail < 2) return;
      e.preventDefault();
      e.stopPropagation();
    };
  for (const k of kinds) addEventListener(k, no, true);
  heed = () => {
    for (const k of kinds) removeEventListener(k, no, true);
  };
  setTimeout(heed, 600);
}
let shut: (() => void) | null = null;
export const closeFileScreen = () => shut?.();
/** The full window behind the File tab: what to do on the left, and on the right what belongs to it. */
export function fileScreen(a: FileActions, app: HTMLElement, back: () => void) {
  shut?.();
  let list: Promise<Paper[]> | null = null;
  const papers = () => (list ??= a.papers().catch(() => []));
  const body = h('div', { class: 'fbody' }),
    art = h(
      'div',
      { class: 'fart', 'aria-hidden': 'true' },
      h('div', { class: 'glow' }),
      mark('fmark') as unknown as Node,
    ),
    nav = h('nav', { class: 'fnav', 'aria-label': 'File' });
  const dom = h(
    'div',
    { class: 'fs', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'File' },
    nav,
    h('section', { class: 'fsheet' }, body),
    art,
  );
  const lines = [...art.querySelectorAll<SVGElement>('.l')];
  /** The colours and the lines of the logo follow the place, and on the Save As page the format. */
  const tone = (k: string) => {
    if (dom.dataset.tone === k) return;
    dom.dataset.tone = k;
    lines.forEach((l, i) => {
      l.style.transform = `scaleX(${SHAPES[k][i]})`;
    });
  };
  const done = () => {
    if (shut !== done) return;
    shut = null;
    dom.remove();
    document.body.classList.remove('filing');
    app.inert = false;
    removeEventListener('keydown', key, true);
    swallow();
  };
  const go = (f: () => void) => () => {
      done();
      f();
    },
    leave = () => {
      done();
      back();
    };
  const head = (t: string, ...more: (Node | string)[]) => h('header', { class: 'fhead' }, h('h1', {}, t), ...more),
    sub = (t: string, ...more: Node[]) => h('div', { class: 'fsub' }, h('h2', {}, t), ...more);
  const card = (label: string, note: string, pic: Element, f: () => void, act: string) => {
    const b = h(
      'button',
      { type: 'button', class: 'fcard', title: note, onclick: go(f) },
      pic as unknown as Node,
      h('b', {}, label),
      h('small', {}, note),
    );
    b.dataset.act = act;
    return b;
  };
  const row = (ic: I.IconNode, label: string, note: string, f: () => void, act: string) => {
    const b = h(
      'button',
      { type: 'button', class: 'frow', onclick: go(f) },
      icon(ic, 22),
      h('span', {}, h('b', {}, label), h('small', {}, note)),
    );
    b.dataset.act = act;
    return b;
  };

  /** Papers with a page each. `most` leaves out the older ones. */
  const recent = (most: number) => {
    const box = h('div', { class: 'recents' }, h('p', { class: 'hint' }, 'Looking for papers…')),
      at = body;
    void (async () => {
      const all = await papers();
      if (!box.isConnected && at.childElementCount) return;
      box.textContent = '';
      const some = all.slice(0, most);
      if (!some.length)
        return void box.append(
          h(
            'p',
            { class: 'hint' },
            `Other papers that you write or open in this ${a.desk ? 'app' : 'browser'} are listed here.`,
          ),
        );
      const notes = some.map((p) => {
        const note = h('small', { class: 'where' }),
          when = new Date(p.time),
          today = when.toDateString() === new Date().toDateString(),
          r = h(
            'div',
            { class: 'recent' },
            h(
              'button',
              { type: 'button', class: 'rp', onclick: go(() => a.open(p)) },
              sheet(portrait(p)) as unknown as Node,
              h('span', {}, h('b', {}, a.called(p)), note),
              h(
                'small',
                {},
                today
                  ? when.toLocaleTimeString([], { timeStyle: 'short' })
                  : when.toLocaleDateString([], { dateStyle: 'medium' }),
              ),
            ),
            h(
              'button',
              {
                type: 'button',
                class: 'del',
                title: 'Delete',
                'aria-label': `Delete ${p.name}`,
                onclick: () =>
                  void a.remove(p).then((y) => {
                    if (!y) return;
                    list = null;
                    r.remove();
                    nav.querySelector<HTMLElement>('.on')?.focus();
                  }),
              },
              icon(I.Trash2, 16),
            ),
          );
        r.dataset.find = a.called(p).toLowerCase();
        box.append(r);
        return note;
      });
      if (a.desk)
        for (const [i, p] of some.entries()) {
          if (!box.isConnected) return;
          notes[i].textContent = await a.note(p, i >= 8).catch(() => '');
        }
    })();
    return box;
  };
  const start = (few: boolean) =>
    h(
      'div',
      { class: 'fcards' },
      card(
        'Blank paper',
        'Two columns, IEEE style',
        sheet({ cols: 2, bits: [], plus: true }),
        () => a.blank(),
        'blank',
      ),
      ...(few ? a.journals.slice(0, 2) : a.journals).map((j) =>
        card(
          j.short,
          `${j.name.replace(/^IEEE(\/ASME)? Transactions on /, '')}. ${j.free} pages${j.max ? `, up to ${j.max} with charges` : ''}${j.blind ? ', blind review' : ''}`,
          sheet({ cols: 2, bits: PAPER, ink: j.look === 'tii' ? '#004393' : '' }),
          () => a.blank(j),
          j.id,
        ),
      ),
      card(
        'Book',
        'Wiley-IEEE Press, one column with chapters',
        sheet({ cols: 1, bits: BOOK }),
        () => a.book(),
        'book',
      ),
      card('Sample paper', 'Shows what the editor can do', sheet({ cols: 2, bits: PAPER }), () => a.sample(), 'sample'),
    );

  const pages: Record<Section, () => void> = {
    home: () => {
      body.append(
        head('Home'),
        sub('New', h('button', { type: 'button', class: 'flink', onclick: () => show('new') }, 'Journal templates')),
        start(true),
        sub(
          'Recent papers',
          h('button', { type: 'button', class: 'flink', onclick: () => show('open') }, 'All papers'),
        ),
        recent(6),
      );
    },
    new: () => {
      body.append(
        head('New'),
        h('p', { class: 'flead' }, 'A journal template brings its page, its header and its page limits.'),
        start(false),
      );
    },
    open: () => {
      const find = h('input', {
          type: 'search',
          class: 'ffind',
          placeholder: 'Find a paper',
          'aria-label': 'Find a paper',
          oninput: () => {
            const q = find.value.trim().toLowerCase();
            let n = 0;
            for (const r of rows.querySelectorAll<HTMLElement>('.recent')) {
              r.hidden = !r.dataset.find!.includes(q);
              if (!r.hidden) n++;
            }
            none.hidden = !q || !!n;
          },
        }),
        rows = recent(Infinity),
        none = h('p', { class: 'hint', hidden: true }, 'No paper has this in its name.');
      body.append(
        head('Open'),
        row(
          I.FolderOpen,
          'Browse this computer…',
          '.texpaper, .zip, .tex, .paperbackup or .texhistory',
          () => a.browse(),
          'browse',
        ),
        sub(`Papers in this ${a.desk ? 'app' : 'browser'}`, find),
        rows,
        none,
      );
    },
    info: () => {
      body.append(
        head('Info'),
        h('p', { class: 'flead' }, h('b', {}, a.name()), h('br'), a.where()),
        h('dl', { class: 'ffacts' }, ...a.facts().map(([k, v]) => h('div', {}, h('dd', {}, v), h('dt', {}, k)))),
      );
      if (a.check)
        body.append(
          row(I.ListChecks, 'Check against the journal…', 'Pages, abstract, references and captions', a.check, 'check'),
        );
      body.append(
        row(I.History, 'Version history…', 'Go back to an earlier state of this paper', () => a.versions(), 'versions'),
        row(
          I.HardDriveDownload,
          'Backup file…',
          a.desk
            ? 'A second copy of every edit, beside the file of the paper'
            : 'A second copy of every edit, in a folder you choose',
          () => a.backup(),
          'backup',
        ),
        row(
          I.Settings2,
          'Paper details…',
          'Journal name, page header and LaTeX preamble',
          () => a.details(),
          'details',
        ),
      );
      if (a.agent)
        body.append(
          row(I.Bot, 'Connect an AI agent…', 'Lets an agent on this computer read and edit papers', a.agent, 'agent'),
        );
    },
    academic: () => {
      let last: Known | null = null;
      const field = (cls: string, label: string, o: Record<string, unknown>) =>
        h('input', {
          class: cls,
          'aria-label': label,
          spellcheck: false,
          autocomplete: 'off',
          onkeydown: (e: KeyboardEvent) => {
            if (e.key === 'Enter' && !e.isComposing) {
              e.preventDefault();
              write(false);
            }
          },
          ...o,
        });
      const title = field('at', 'Short title', {
          placeholder: 'e.g. PMSM loss model',
          maxLength: 80,
          oninput: () => draw(),
        }),
        ver = h('b', { class: 'av' }),
        who = field('aw', 'Your initials', { placeholder: 'e.g. ZWT', maxLength: 12, oninput: () => draw() });
      const part = (label: string, note: Node | string, ...x: Node[]) =>
          h('label', { class: 'apart' }, h('small', {}, label), h('span', {}, ...x), h('em', {}, note)),
        dash = () => h('b', { class: 'adash', 'aria-hidden': 'true' }, '-'),
        vnote = h('span', {}),
        full = h('output', { class: 'afull' }),
        where = h('p', { class: 'hint' }),
        miss = h('p', { class: 'err', role: 'alert' });
      const got = () => ({ t: tidy(title.value), v: nextVersion(last, title.value), w: tidyInitials(who.value) });
      const draw = () => {
        const g = got();
        ver.textContent = `v${g.v}`;
        full.textContent = `${makeName(new Date(), g.t || '…', g.v, g.w || '…')}.texpaper`;
        vnote.textContent = !last
          ? 'first version'
          : nextVersion(last, title.value)
            ? `the last one was v${last.v}`
            : 'new title, starts at 0';
        miss.textContent = '';
      };
      const write = (elsewhere: boolean) => {
        const g = got(),
          no = !g.t ? title : !g.w ? who : null;
        if (no) {
          miss.textContent =
            no === title
              ? 'Give the paper a short title first. Two to four words are enough.'
              : 'Type your initials first. They are remembered on this computer.';
          return no.focus();
        }
        done();
        a.academicSave(g.t, g.v, g.w, elsewhere);
      };
      const go = h('button', { type: 'button', class: 'primary fsave', onclick: () => write(false) }, 'Save'),
        other = h(
          'button',
          { type: 'button', class: 'flink', hidden: true, onclick: () => write(true) },
          'Save in another folder…',
        );
      go.dataset.act = 'academic';
      other.dataset.act = 'academic-other';
      body.append(
        head('Academic Save'),
        h(
          'p',
          { class: 'flead' },
          h('mark', { class: 'atag' }, 'Academic naming pattern'),
          ' Each save is a new file with the next version number. The text of the paper is not changed, and earlier versions stay.',
        ),
        h(
          'div',
          { class: 'aname' },
          part('Date', 'today', h('b', { class: 'ad' }, day(new Date()))),
          dash(),
          part('Short title', 'goes with the paper', title),
          dash(),
          part('Version', vnote, ver),
          dash(),
          part('Your initials', 'kept on this computer', who),
        ),
        full,
        miss,
        h('div', { class: 'ago' }, go, other),
        where,
        h(
          'ul',
          { class: 'anotes' },
          h(
            'li',
            {},
            'A co-author who opens the file finds the title and the version filled in, and only gives their own initials, once.',
          ),
          h('li', {}, 'Another short title is another paper, so its version starts again at 0.'),
          h('li', {}, 'Save and Save As work as before. They do not change the version.'),
        ),
        row(
          I.Archive,
          'Tidy old versions…',
          'Puts them into one file that keeps each picture only once. Any version can be taken out again',
          () => a.tidy(),
          'tidy',
        ),
      );
      draw();
      void a.academic().then((k) => {
        if (!title.isConnected) return;
        last = k.last;
        if (!title.value) title.value = last?.title ?? '';
        if (!who.value) who.value = k.initials;
        draw();
        other.hidden = !k.folder;
        where.textContent = k.folder
          ? `Goes into ${k.folder}`
          : a.desk || 'showSaveFilePicker' in window
            ? 'You choose the folder next.'
            : 'The file goes to your downloads folder.';
        if (document.activeElement?.closest('.fbody')) return;
        const f = !title.value ? title : !who.value ? who : go;
        f.focus();
      });
    },
    saveas: () => {
      let now = KINDS[0];
      const name = h('input', {
          class: 'fname',
          value: a.name(),
          spellcheck: false,
          'aria-label': 'File name',
          onkeydown: (e: KeyboardEvent) => {
            if (e.key === 'Enter' && !e.isComposing) {
              e.preventDefault();
              save.click();
            }
          },
        }),
        ext = h('span', {}),
        facts = h('div', { class: 'fdetail', 'aria-live': 'polite' }),
        save = h('button', {
          type: 'button',
          class: 'primary fsave',
          onclick: () => {
            const n = name.value.trim() || a.name(),
              k = now.id;
            done();
            a.saveAs(k, n);
          },
        });
      save.dataset.act = 'write';
      const pick = (k: Kind) => {
        now = k;
        tone(k.id);
        ext.textContent = `.${k.id}`;
        save.textContent = 'Save';
        facts.replaceChildren(
          h('h2', {}, k.name),
          h('ul', {}, ...k.good.map((t) => h('li', {}, t))),
          ...(k.not ? [h('p', {}, k.not)] : []),
        );
      };
      const kinds = h(
        'div',
        { class: 'fkinds', role: 'radiogroup', 'aria-label': 'File type' },
        ...KINDS.map((k, i) => {
          const r = h('input', {
            type: 'radio',
            name: 'filekind',
            value: k.id,
            checked: !i,
            onchange: () => pick(k),
            onkeydown: (e: KeyboardEvent) => {
              if (e.key !== 'Enter') return;
              e.preventDefault();
              save.click();
            },
          });
          return h(
            'label',
            { class: 'fkind', ondblclick: () => save.click() },
            r,
            leaf(k.id),
            h('span', {}, h('b', {}, k.name), h('small', {}, k.line)),
          );
        }),
      );
      const can = 'showSaveFilePicker' in window;
      pick(now);
      body.append(
        head('Save As'),
        h('div', { class: 'fnamebox' }, name, ext, save),
        h(
          'p',
          { class: 'hint' },
          a.desk || can
            ? 'Press Save, or double-click a type below, to choose the folder.'
            : 'Press Save, or double-click a type below. The file goes to your downloads folder.',
        ),
        h('div', { class: 'fsplit' }, kinds, facts),
      );
      setTimeout(() => {
        if (name.isConnected && document.activeElement?.closest('.fnav')) return;
        if (name.isConnected) {
          name.focus();
          name.select();
        }
      });
    },
    about: () => {
      body.append(
        head('About'),
        svg(
          'svg',
          { viewBox: '79 12 197 46', class: 'fword', role: 'img', 'aria-label': 'TexPaper' },
          svg('path', { d: WORDMARK }),
        ) as unknown as Node,
        a.about(),
      );
    },
  };
  const tabs = new Map<string, HTMLElement>();
  function show(s: Section) {
    body.textContent = '';
    body.parentElement!.scrollTop = 0;
    body.className = `fbody f-${s}`;
    for (const [k, b] of tabs) {
      b.classList.toggle('on', k === s);
      if (k === s) b.setAttribute('aria-current', 'page');
      else b.removeAttribute('aria-current');
    }
    if (s !== 'saveas') tone(s);
    pages[s]();
  }
  const item = (id: Section | 'save', ic: I.IconNode, label: string, f: () => void, key = '') => {
    const b = h(
      'button',
      { type: 'button', onclick: f, title: key ? `${label} (${key})` : label },
      icon(ic, 18),
      h('span', {}, label),
    );
    b.dataset.go = id;
    tabs.set(id, b);
    return b;
  };
  /** A double click goes straight to the window of the system that the place leads to. */
  const twice = (b: HTMLElement, f: () => void) => {
    b.addEventListener('dblclick', go(f));
    return b;
  };
  const to = (s: Section) => () => show(s),
    academicItem = item('academic', I.GraduationCap, 'Academic Save', to('academic'));
  academicItem.classList.add('acad');
  academicItem.title = 'Academic naming pattern: date, short title, version, initials';
  academicItem.lastElementChild!.append(h('small', {}, 'Academic naming pattern'));
  nav.append(
    h(
      'button',
      {
        type: 'button',
        class: 'fback',
        title: 'Back to the paper (Esc)',
        'aria-label': 'Back to the paper',
        onclick: leave,
      },
      icon(I.ArrowLeft, 20),
    ),
    item('home', I.House, 'Home', to('home')),
    item('new', I.FilePlus, 'New', to('new')),
    twice(item('open', I.FolderOpen, 'Open', to('open')), () => a.browse()),
    h('hr'),
    item('info', I.FileText, 'Info', to('info')),
    academicItem,
    item(
      'save',
      I.Save,
      'Save',
      go(() => a.save()),
      keys('Ctrl+S'),
    ),
    twice(item('saveas', I.SaveAll, 'Save As', to('saveas')), () => a.saveAs('texpaper', a.name())),
    h('span', { class: 'grow' }),
    item('about', I.Info, 'About', to('about')),
  );
  const key = (e: KeyboardEvent) => {
    if (document.querySelector('dialog[open]')) return;
    const mod = (e.ctrlKey || e.metaKey) && !e.altKey,
      k = e.key.toLowerCase();
    if (e.key === 'Escape' && !e.isComposing) {
      e.preventDefault();
      e.stopPropagation();
      return leave();
    }
    if (mod && k === 'f') {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    if (mod && (k === 'o' || k === 's')) return done();
    const el = document.activeElement;
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && el?.closest('.fnav')) {
      const b = [...nav.querySelectorAll<HTMLElement>('button')],
        i = b.indexOf(el as HTMLElement);
      b[(i + (e.key === 'ArrowDown' ? 1 : -1) + b.length) % b.length].focus();
      e.preventDefault();
    }
  };
  shut = done;
  heed();
  app.inert = true;
  document.body.classList.add('filing');
  document.body.append(dom);
  addEventListener('keydown', key, true);
  show('home');
  tabs.get('home')!.focus({ preventScroll: true });
  return { show };
}
