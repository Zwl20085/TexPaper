import { Schema, type NodeSpec, type MarkSpec, type Node as PMNode } from 'prosemirror-model';
import { tableNodes } from 'prosemirror-tables';

export interface FigImage {
  asset: string;
  width: number;
  sub: string;
  /** The picture that this one is the negative of. */
  from?: string;
  /** A new row begins here, also where the row before has room left. */
  br?: true;
}
export type HeadingStyle = 'num' | 'star' | 'appendix' | 'part';

let counter = 0;
/** Short id, also used as the LaTeX label or citation key. */
export const newId = (prefix: string) =>
  `${prefix}:${(Date.now() % 1e8).toString(36)}${(counter++ % 1296).toString(36)}`;

/** The mark in the id of a copy, also of a figure that was moved with Track Changes on. */
export const COPY = /-mv\w+$/;
/** Who made a tracked change, and when. `kind` is used on whole blocks and paragraph ends. */
export interface Change {
  kind: 'ins' | 'del';
  author: string;
  date: string;
  /** The insertion that somebody else then deleted. */ was?: Change;
}
/** A steady colour for each reviewer, as Word does. */
export const authorHue = (a: string) => {
  let h = 7;
  for (const c of a) h = (h * 31 + c.codePointAt(0)!) % 997;
  return [355, 215, 145, 285, 25, 185, 320, 260][h % 8];
};
const when = (d: string) => (d ? new Date(d).toLocaleString() : '');
const tcAttrs = (tc: Change | null): Record<string, string> =>
  tc
    ? {
        'data-tc': tc.kind,
        'data-tcv': JSON.stringify(tc),
        title: `${tc.kind === 'ins' ? 'Inserted' : 'Deleted'} by ${tc.author || 'unknown'} ${when(tc.date)}`,
      }
    : {};
const change = (kind: 'ins' | 'del'): MarkSpec => ({
  attrs: { author: { default: '' }, date: { default: '' } },
  inclusive: kind === 'ins',
  parseDOM: [
    {
      tag: `${kind}[data-author]`,
      getAttrs: (d) => ({ author: (d as HTMLElement).dataset.author, date: (d as HTMLElement).dataset.date }),
    },
  ],
  toDOM: (m) => [
    kind,
    {
      'data-author': m.attrs.author,
      'data-date': m.attrs.date,
      style: `--h:${authorHue(m.attrs.author)}`,
      title: `${kind === 'ins' ? 'Inserted' : 'Deleted'} by ${m.attrs.author || 'unknown'} ${when(m.attrs.date)}`,
    },
    0,
  ],
});

const front = (name: string, placeholder: string, tag = 'div'): NodeSpec => ({
  content: 'inline*',
  defining: true,
  isolating: true,
  selectable: false,
  parseDOM: [{ tag: `${tag}[data-node=${name}]` }],
  toDOM: () => [tag, { 'data-node': name, 'data-placeholder': placeholder, class: `pf pf-${name}` }, 0],
});

const tables = tableNodes({
  tableGroup: '',
  cellContent: 'paragraph+',
  cellAttributes: {
    align: {
      default: 'center',
      getFromDOM: (d) => {
        const e = d as HTMLElement;
        const v = e.dataset.align || e.style.textAlign || e.getAttribute('align') || '';
        return ['left', 'right', 'center', 'decimal'].includes(v) ? v : 'center';
      },
      setDOMAttr: (v, a) => {
        a['data-align'] = v;
        a.style = `text-align:${v === 'decimal' ? 'center' : v};${(a.style as string) ?? ''}`;
      },
    },
  },
});

tables.table_row = {
  ...tables.table_row,
  attrs: { tc: { default: null } },
  parseDOM: [{ tag: 'tr' }],
  toDOM: (n) => ['tr', tcAttrs(n.attrs.tc), 0],
};

const nodes: Record<string, NodeSpec> = {
  doc: {
    content: 'title authors thanks abstract keywords block+ bibliography biography*',
    attrs: {
      journal: { default: 'IEEE TRANSACTIONS ON POWER ELECTRONICS' },
      issue: { default: 'VOL. XX, NO. X, XXXX 2026' },
      running: { default: '' },
      preamble: { default: '' },
      layout: { default: {} },
      /** Spoken comments, see voice.ts. */
      voice: { default: [] },
    },
  },
  title: front('title', 'Paper title', 'h1'),
  authors: front('authors', 'First A. Author, Member, IEEE, and Second B. Author'),
  thanks: {
    content: 'paragraph+',
    defining: true,
    isolating: true,
    selectable: false,
    parseDOM: [{ tag: 'div[data-node=thanks]' }],
    toDOM: () => ['div', { 'data-node': 'thanks', class: 'pf pf-thanks' }, 0],
  },
  abstract: front('abstract', 'Write the abstract here.'),
  keywords: front('keywords', 'Power electronics, control, …'),

  paragraph: {
    content: 'inline*',
    group: 'block',
    attrs: {
      align: { default: null },
      line: { default: null },
      before: { default: null },
      after: { default: null },
      indent: { default: null },
      tc: { default: null },
    },
    // data-out: what copying adds for other programs, see copyout.ts.
    parseDOM: [
      { tag: '[data-out]', ignore: true, priority: 90 },
      {
        tag: 'p',
        getAttrs: (d) => {
          const e = d as HTMLElement;
          const f = e.dataset.fmt;
          return f ? JSON.parse(f) : null;
        },
      },
    ],
    toDOM: (n) => {
      const a = n.attrs,
        st: string[] = [];
      if (a.align) st.push(`text-align:${a.align}`);
      if (a.line) st.push(`line-height:${/pt$/.test(a.line) ? a.line : `${Number(a.line) * 1.2}em`}`);
      if (a.before != null) st.push(`margin-top:${a.before}pt`);
      if (a.after != null) st.push(`margin-bottom:${a.after}pt`);
      if (a.indent != null || a.align === 'center' || a.align === 'right') st.push(`text-indent:${a.indent ?? 0}pt`);
      const set = Object.fromEntries(Object.entries(a).filter(([, v]) => v !== null));
      return st.length || a.tc
        ? ['p', { style: st.join(';'), 'data-fmt': JSON.stringify(set), ...tcAttrs(a.tc) }, 0]
        : ['p', 0];
    },
  },
  heading: {
    content: 'inline*',
    group: 'block',
    defining: true,
    attrs: { level: { default: 1 }, id: { default: '' }, style: { default: 'num' }, tc: { default: null } },
    parseDOM: [1, 2, 3, 4]
      .map((level) => ({
        tag: `h${level + 1}`,
        // Our own markup shifts levels by one (h1 is the title); Word's "Heading 2" is really level 2.
        getAttrs: (d: HTMLElement | string) => {
          const e = d as HTMLElement;
          return {
            level: e.dataset.id === undefined ? Math.min(4, level + 1) : level,
            id: e.dataset.id ?? '',
            style: e.dataset.style ?? 'num',
          };
        },
      }))
      .concat([{ tag: 'h1', getAttrs: () => ({ level: 1, id: '', style: 'num' }) }] as never),
    toDOM: (n) => [
      `h${n.attrs.level + 1}`,
      { class: `hd hd${n.attrs.level}`, 'data-id': n.attrs.id, 'data-style': n.attrs.style, ...tcAttrs(n.attrs.tc) },
      0,
    ],
  },
  bullet_list: { content: 'list_item+', group: 'block', parseDOM: [{ tag: 'ul' }], toDOM: () => ['ul', 0] },
  ordered_list: { content: 'list_item+', group: 'block', parseDOM: [{ tag: 'ol' }], toDOM: () => ['ol', 0] },
  list_item: {
    content: 'paragraph (paragraph | equation | bullet_list | ordered_list)*',
    defining: true,
    parseDOM: [{ tag: 'li' }],
    toDOM: () => ['li', 0],
  },
  equation: {
    group: 'block',
    atom: true,
    draggable: true,
    attrs: { latex: { default: '' }, id: { default: '' }, numbered: { default: true }, tc: { default: null } },
    parseDOM: [
      {
        tag: 'div[data-eq]',
        getAttrs: (d) => {
          const e = d as HTMLElement;
          return { latex: e.dataset.eq, id: e.dataset.id ?? '', numbered: e.dataset.numbered !== 'false' };
        },
      },
    ],
    toDOM: (n) => [
      'div',
      { 'data-eq': n.attrs.latex, 'data-id': n.attrs.id, 'data-numbered': String(n.attrs.numbered) },
    ],
  },
  figure: {
    group: 'block',
    content: 'caption',
    isolating: true,
    draggable: true,
    attrs: {
      id: { default: '' },
      wide: { default: false },
      images: { default: [] },
      /** The height of every cell as a part of the figure's width. 0: each picture has its own height. */
      cell: { default: 0 },
      /** A thin line around every cell. */
      frame: { default: false },
      tc: { default: null },
    },
    parseDOM: [
      {
        tag: 'figure',
        getAttrs: (d) => {
          const e = d as HTMLElement;
          if (!e.dataset.images) return false;
          return {
            id: e.dataset.id ?? '',
            wide: e.dataset.wide === 'true',
            images: JSON.parse(e.dataset.images),
            cell: Number(e.dataset.cell) || 0,
            frame: e.dataset.frame === 'true',
          };
        },
      },
    ],
    toDOM: (n) => [
      'figure',
      {
        'data-id': n.attrs.id,
        'data-wide': String(n.attrs.wide),
        'data-images': JSON.stringify(n.attrs.images),
        ...(n.attrs.cell ? { 'data-cell': String(n.attrs.cell) } : {}),
        ...(n.attrs.frame ? { 'data-frame': 'true' } : {}),
      },
      0,
    ],
  },
  table_block: {
    group: 'block',
    content: 'caption table',
    isolating: true,
    attrs: {
      id: { default: '' },
      wide: { default: false },
      look: { default: 'three' },
      fit: { default: 'content' },
      size: { default: 8 },
      tc: { default: null },
    },
    parseDOM: [
      {
        tag: 'div[data-node=table]',
        getAttrs: (d) => {
          const e = d as HTMLElement;
          return {
            id: e.dataset.id ?? '',
            wide: e.dataset.wide === 'true',
            look: e.dataset.look ?? (e.dataset.grid === 'true' ? 'grid' : 'three'),
            fit: e.dataset.fit ?? 'content',
            size: Number(e.dataset.size) || 8,
          };
        },
      },
    ],
    toDOM: (n) => [
      'div',
      {
        'data-node': 'table',
        class: 'tb',
        'data-id': n.attrs.id,
        'data-wide': String(n.attrs.wide),
        'data-look': n.attrs.look,
        'data-fit': n.attrs.fit,
        'data-size': n.attrs.size,
        style: `--ts:${n.attrs.size}pt`,
        ...tcAttrs(n.attrs.tc),
      },
      0,
    ],
  },
  /** Symbols and their meanings, see nomen.ts. `kind` has no default on purpose: loose cells on the clipboard must never be wrapped into such a list. */
  nomenclature: {
    group: 'block',
    content: 'table',
    isolating: true,
    attrs: { kind: {}, tc: { default: null } },
    parseDOM: [{ tag: 'div[data-node=nomenclature]', getAttrs: () => ({ kind: 'symbols' }) }],
    toDOM: (n) => ['div', { 'data-node': 'nomenclature', class: 'nom', ...tcAttrs(n.attrs.tc) }, 0],
  },
  caption: {
    content: 'inline*',
    defining: true,
    isolating: true,
    selectable: false,
    parseDOM: [{ tag: 'figcaption' }],
    toDOM: () => ['figcaption', { 'data-placeholder': 'Caption' }, 0],
  },
  raw_block: {
    group: 'block',
    atom: true,
    draggable: true,
    attrs: { latex: { default: '' }, tc: { default: null } },
    parseDOM: [{ tag: 'pre[data-raw]', getAttrs: (d) => ({ latex: (d as HTMLElement).textContent ?? '' }) }],
    toDOM: (n) => ['pre', { 'data-raw': '1', class: 'raw' }, n.attrs.latex],
  },
  ...tables,

  bibliography: {
    content: 'bibitem*',
    isolating: true,
    selectable: false,
    allowGapCursor: false,
    parseDOM: [{ tag: 'div[data-node=bibliography]' }],
    toDOM: () => ['div', { 'data-node': 'bibliography', class: 'bib' }, 0],
  },
  bibitem: {
    content: 'inline*',
    defining: true,
    attrs: { id: { default: '' } },
    parseDOM: [{ tag: 'div[data-node=bibitem]', getAttrs: (d) => ({ id: (d as HTMLElement).dataset.id ?? '' }) }],
    toDOM: (n) => ['div', { 'data-node': 'bibitem', class: 'bibitem', 'data-id': n.attrs.id }, 0],
  },
  biography: {
    content: 'bio_name bio_text',
    isolating: true,
    attrs: { photo: { default: '' } },
    parseDOM: [
      { tag: 'div[data-node=biography]', getAttrs: (d) => ({ photo: (d as HTMLElement).dataset.photo ?? '' }) },
    ],
    toDOM: (n) => ['div', { 'data-node': 'biography', class: 'bio', 'data-photo': n.attrs.photo }, 0],
  },
  bio_name: front('bio_name', 'Author name'),
  bio_text: front('bio_text', '(Member, IEEE) received the B.Eng. degree …'),

  text: { group: 'inline' },
  hard_break: { group: 'inline', inline: true, selectable: false, parseDOM: [{ tag: 'br' }], toDOM: () => ['br'] },
  inline_math: {
    group: 'inline',
    inline: true,
    atom: true,
    attrs: { latex: { default: '' } },
    parseDOM: [{ tag: 'span[data-math]', getAttrs: (d) => ({ latex: (d as HTMLElement).dataset.math }) }],
    toDOM: (n) => ['span', { 'data-math': n.attrs.latex }],
    leafText: (n) => `$${n.attrs.latex}$`,
  },
  citation: {
    group: 'inline',
    inline: true,
    atom: true,
    attrs: { ids: { default: [] } },
    parseDOM: [
      {
        tag: 'span[data-cite]',
        getAttrs: (d) => ({ ids: (d as HTMLElement).dataset.cite!.split(',').filter(Boolean) }),
      },
    ],
    toDOM: (n) => ['span', { class: 'ref cite', 'data-cite': n.attrs.ids.join(',') }],
  },
  crossref: {
    group: 'inline',
    inline: true,
    atom: true,
    attrs: { target: {}, bare: { default: false }, sub: { default: '' } },
    parseDOM: [
      {
        tag: 'span[data-ref]',
        getAttrs: (d) => ({
          target: (d as HTMLElement).dataset.ref,
          bare: (d as HTMLElement).dataset.bare === 'true',
          sub: (d as HTMLElement).dataset.sub ?? '',
        }),
      },
    ],
    toDOM: (n) => [
      'span',
      { class: 'ref xref', 'data-ref': n.attrs.target, 'data-bare': String(n.attrs.bare), 'data-sub': n.attrs.sub },
    ],
  },
  footnote: {
    group: 'inline',
    inline: true,
    atom: true,
    attrs: { text: { default: '' } },
    parseDOM: [{ tag: 'span[data-footnote]', getAttrs: (d) => ({ text: (d as HTMLElement).dataset.footnote }) }],
    toDOM: (n) => ['span', { class: 'fn', 'data-footnote': n.attrs.text, title: n.attrs.text }],
  },
  /** An entry for the index of a book. "main!sub" makes a subentry. */
  index_mark: {
    group: 'inline',
    inline: true,
    atom: true,
    attrs: { term: { default: '' } },
    parseDOM: [{ tag: 'span[data-index]', getAttrs: (d) => ({ term: (d as HTMLElement).dataset.index }) }],
    toDOM: (n) => [
      'span',
      { class: 'ixm', 'data-index': n.attrs.term, title: `Index: ${n.attrs.term.replace('!', ', ')}` },
    ],
  },
  raw_inline: {
    group: 'inline',
    inline: true,
    atom: true,
    attrs: { latex: { default: '' } },
    parseDOM: [{ tag: 'code[data-raw]', getAttrs: (d) => ({ latex: (d as HTMLElement).textContent ?? '' }) }],
    toDOM: (n) => ['code', { 'data-raw': '1', class: 'raw' }, n.attrs.latex],
  },
};

const marks: Record<string, MarkSpec> = {
  strong: {
    parseDOM: [
      { tag: 'strong' },
      { tag: 'b', getAttrs: (d) => (d as HTMLElement).style.fontWeight !== 'normal' && null },
      { style: 'font-weight', getAttrs: (v) => /^(bold(er)?|[6-9]\d{2})$/.test(v as string) && null },
    ],
    toDOM: () => ['strong', 0],
  },
  em: { parseDOM: [{ tag: 'i' }, { tag: 'em' }, { style: 'font-style=italic' }], toDOM: () => ['em', 0] },
  underline: { parseDOM: [{ tag: 'u' }, { style: 'text-decoration=underline' }], toDOM: () => ['u', 0] },
  sup: { excludes: 'sub', parseDOM: [{ tag: 'sup' }], toDOM: () => ['sup', 0] },
  sub: { excludes: 'sup', parseDOM: [{ tag: 'sub' }], toDOM: () => ['sub', 0] },
  code: { excludes: 'sans code', parseDOM: [{ tag: 'code:not([data-raw])' }], toDOM: () => ['code', 0] },
  sans: { excludes: 'sans code', parseDOM: [{ tag: 'span.sans' }], toDOM: () => ['span', { class: 'sans' }, 0] },
  smallcaps: {
    excludes: 'smallcaps allcaps',
    parseDOM: [{ tag: 'span.smallcaps' }, { style: 'font-variant=small-caps' }],
    toDOM: () => ['span', { class: 'smallcaps' }, 0],
  },
  allcaps: {
    excludes: 'smallcaps allcaps',
    parseDOM: [{ tag: 'span.allcaps' }, { style: 'text-transform=uppercase' }],
    toDOM: () => ['span', { class: 'allcaps' }, 0],
  },
  strike: {
    parseDOM: [{ tag: 's' }, { tag: 'strike' }, { style: 'text-decoration=line-through' }],
    toDOM: () => ['s', 0],
  },
  color: {
    excludes: 'color revised',
    attrs: { hex: {} },
    parseDOM: [{ tag: 'span[data-color]', getAttrs: (d) => ({ hex: (d as HTMLElement).dataset.color }) }],
    toDOM: (m) => ['span', { 'data-color': m.attrs.hex, style: `color:#${m.attrs.hex}` }, 0],
  },
  revised: {
    excludes: 'color revised',
    parseDOM: [{ tag: 'span.revised' }],
    toDOM: () => ['span', { class: 'revised' }, 0],
  },
  size: {
    attrs: { pt: {} },
    parseDOM: [{ tag: 'span[data-pt]', getAttrs: (d) => ({ pt: Number((d as HTMLElement).dataset.pt) }) }],
    toDOM: (m) => ['span', { 'data-pt': m.attrs.pt, style: `font-size:calc(${m.attrs.pt} * var(--pt, 1pt))` }, 0],
  },
  ins: change('ins'),
  del: change('del'),
};
marks.ins.excludes = 'ins';
marks.del.excludes = 'del';
marks.sup.excludes = 'sup sub';
marks.sub.excludes = 'sup sub';

export const schema = new Schema({ nodes, marks });

/** Opens stored papers, including ones written by earlier versions. */
export function docFromJSON(json: unknown): PMNode {
  const fix = (x: { type?: string; attrs?: Record<string, unknown>; content?: unknown[] }) => {
    if (x.type === 'table_block' && x.attrs && 'grid' in x.attrs) {
      if (x.attrs.grid) x.attrs.look = 'grid';
      delete x.attrs.grid;
    }
    for (const c of x.content ?? []) fix(c as never);
  };
  const j = structuredClone(json) as never;
  fix(j);
  return schema.nodeFromJSON(j);
}
const n = schema.nodes;

export function makeTable(rows: number, cols: number): PMNode {
  const cell = (t: 'table_cell' | 'table_header') => n[t].createAndFill()!;
  return n.table_block.create({ id: newId('tab') }, [
    n.caption.create(),
    n.table.create(
      null,
      Array.from({ length: rows }, (_, r) =>
        n.table_row.create(
          null,
          Array.from({ length: cols }, () => cell(r === 0 ? 'table_header' : 'table_cell')),
        ),
      ),
    ),
  ]);
}

export function blankDoc(): PMNode {
  const p = () => n.paragraph.create();
  return n.doc.create(null, [
    n.title.create(),
    n.authors.create(),
    n.thanks.create(null, p()),
    n.abstract.create(),
    n.keywords.create(),
    n.heading.create({ level: 1, id: newId('sec') }, schema.text('Introduction')),
    p(),
    n.bibliography.create(),
  ]);
}
