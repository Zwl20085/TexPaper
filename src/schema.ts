import { Schema, type NodeSpec, type MarkSpec, type Node as PMNode } from 'prosemirror-model';
import { tableNodes } from 'prosemirror-tables';

export interface FigImage { asset: string; width: number; sub: string }
export type HeadingStyle = 'num' | 'star' | 'appendix';

let counter = 0;
/** Short id, also used as the LaTeX label or citation key. */
export const newId = (prefix: string) =>
  `${prefix}:${(Date.now() % 1e8).toString(36)}${(counter++ % 1296).toString(36)}`;

const front = (name: string, placeholder: string, tag = 'div'): NodeSpec => ({
  content: 'inline*', defining: true, isolating: true, selectable: false,
  parseDOM: [{ tag: `${tag}[data-node=${name}]` }],
  toDOM: () => [tag, { 'data-node': name, 'data-placeholder': placeholder, class: `pf pf-${name}` }, 0],
});

const tables = tableNodes({
  tableGroup: '', cellContent: 'paragraph+',
  cellAttributes: {
    align: {
      default: 'center',
      getFromDOM: (d) => (d as HTMLElement).style.textAlign || 'center',
      setDOMAttr: (v, a) => { a.style = `text-align:${v};${(a.style as string) ?? ''}`; },
    },
  },
});

const nodes: Record<string, NodeSpec> = {
  doc: {
    content: 'title authors thanks abstract keywords block+ bibliography biography*',
    attrs: {
      journal: { default: 'IEEE TRANSACTIONS ON POWER ELECTRONICS' },
      issue: { default: 'VOL. XX, NO. X, XXXX 2026' },
      running: { default: '' },
      preamble: { default: '' },
    },
  },
  title: front('title', 'Paper title', 'h1'),
  authors: front('authors', 'First A. Author, Member, IEEE, and Second B. Author'),
  thanks: {
    content: 'paragraph+', defining: true, isolating: true, selectable: false,
    parseDOM: [{ tag: 'div[data-node=thanks]' }],
    toDOM: () => ['div', { 'data-node': 'thanks', class: 'pf pf-thanks' }, 0],
  },
  abstract: front('abstract', 'Write the abstract here.'),
  keywords: front('keywords', 'Power electronics, control, …'),

  paragraph: {
    content: 'inline*', group: 'block',
    parseDOM: [{ tag: 'p' }], toDOM: () => ['p', 0],
  },
  heading: {
    content: 'inline*', group: 'block', defining: true,
    attrs: { level: { default: 1 }, id: { default: '' }, style: { default: 'num' } },
    parseDOM: [1, 2, 3, 4].map((level) => ({
      tag: `h${level + 1}`,
      // Our own markup shifts levels by one (h1 is the title); Word's "Heading 2" is really level 2.
      getAttrs: (d: HTMLElement | string) => { const e = d as HTMLElement; return { level: e.dataset.id === undefined ? Math.min(4, level + 1) : level, id: e.dataset.id ?? '', style: e.dataset.style ?? 'num' }; },
    })).concat([{ tag: 'h1', getAttrs: () => ({ level: 1, id: '', style: 'num' }) }] as never),
    toDOM: (n) => [`h${n.attrs.level + 1}`, { class: `hd hd${n.attrs.level}`, 'data-id': n.attrs.id, 'data-style': n.attrs.style }, 0],
  },
  bullet_list: { content: 'list_item+', group: 'block', parseDOM: [{ tag: 'ul' }], toDOM: () => ['ul', 0] },
  ordered_list: { content: 'list_item+', group: 'block', parseDOM: [{ tag: 'ol' }], toDOM: () => ['ol', 0] },
  list_item: {
    content: 'paragraph (paragraph | equation | bullet_list | ordered_list)*', defining: true,
    parseDOM: [{ tag: 'li' }], toDOM: () => ['li', 0],
  },
  equation: {
    group: 'block', atom: true, draggable: true,
    attrs: { latex: { default: '' }, id: { default: '' }, numbered: { default: true } },
    parseDOM: [{ tag: 'div[data-eq]', getAttrs: (d) => { const e = d as HTMLElement; return { latex: e.dataset.eq, id: e.dataset.id ?? '', numbered: e.dataset.numbered !== 'false' }; } }],
    toDOM: (n) => ['div', { 'data-eq': n.attrs.latex, 'data-id': n.attrs.id, 'data-numbered': String(n.attrs.numbered) }],
  },
  figure: {
    group: 'block', content: 'caption', isolating: true, draggable: true,
    attrs: { id: { default: '' }, wide: { default: false }, images: { default: [] } },
    parseDOM: [{ tag: 'figure', getAttrs: (d) => { const e = d as HTMLElement; if (!e.dataset.images) return false; return { id: e.dataset.id ?? '', wide: e.dataset.wide === 'true', images: JSON.parse(e.dataset.images) }; } }],
    toDOM: (n) => ['figure', { 'data-id': n.attrs.id, 'data-wide': String(n.attrs.wide), 'data-images': JSON.stringify(n.attrs.images) }, 0],
  },
  table_block: {
    group: 'block', content: 'caption table', isolating: true,
    attrs: { id: { default: '' }, wide: { default: false }, grid: { default: false } },
    parseDOM: [{ tag: 'div[data-node=table]', getAttrs: (d) => { const e = d as HTMLElement; return { id: e.dataset.id ?? '', wide: e.dataset.wide === 'true', grid: e.dataset.grid === 'true' }; } }],
    toDOM: (n) => ['div', { 'data-node': 'table', class: 'tb', 'data-id': n.attrs.id, 'data-wide': String(n.attrs.wide), 'data-grid': String(n.attrs.grid) }, 0],
  },
  caption: {
    content: 'inline*', defining: true, isolating: true, selectable: false,
    parseDOM: [{ tag: 'figcaption' }], toDOM: () => ['figcaption', { 'data-placeholder': 'Caption' }, 0],
  },
  raw_block: {
    group: 'block', atom: true, attrs: { latex: { default: '' } },
    parseDOM: [{ tag: 'pre[data-raw]', getAttrs: (d) => ({ latex: (d as HTMLElement).textContent ?? '' }) }],
    toDOM: (n) => ['pre', { 'data-raw': '1', class: 'raw' }, n.attrs.latex],
  },
  ...tables,

  bibliography: {
    content: 'bibitem*', isolating: true, selectable: false,
    parseDOM: [{ tag: 'div[data-node=bibliography]' }],
    toDOM: () => ['div', { 'data-node': 'bibliography', class: 'bib' }, 0],
  },
  bibitem: {
    content: 'inline*', defining: true, attrs: { id: { default: '' } },
    parseDOM: [{ tag: 'div[data-node=bibitem]', getAttrs: (d) => ({ id: (d as HTMLElement).dataset.id ?? '' }) }],
    toDOM: (n) => ['div', { 'data-node': 'bibitem', class: 'bibitem', 'data-id': n.attrs.id }, 0],
  },
  biography: {
    content: 'bio_name bio_text', isolating: true, attrs: { photo: { default: '' } },
    parseDOM: [{ tag: 'div[data-node=biography]', getAttrs: (d) => ({ photo: (d as HTMLElement).dataset.photo ?? '' }) }],
    toDOM: (n) => ['div', { 'data-node': 'biography', class: 'bio', 'data-photo': n.attrs.photo }, 0],
  },
  bio_name: front('bio_name', 'Author name'),
  bio_text: front('bio_text', '(Member, IEEE) received the B.Eng. degree …'),

  text: { group: 'inline' },
  hard_break: { group: 'inline', inline: true, selectable: false, parseDOM: [{ tag: 'br' }], toDOM: () => ['br'] },
  inline_math: {
    group: 'inline', inline: true, atom: true, attrs: { latex: { default: '' } },
    parseDOM: [{ tag: 'span[data-math]', getAttrs: (d) => ({ latex: (d as HTMLElement).dataset.math }) }],
    toDOM: (n) => ['span', { 'data-math': n.attrs.latex }],
    leafText: (n) => `$${n.attrs.latex}$`,
  },
  citation: {
    group: 'inline', inline: true, atom: true, attrs: { ids: { default: [] } },
    parseDOM: [{ tag: 'span[data-cite]', getAttrs: (d) => ({ ids: (d as HTMLElement).dataset.cite!.split(',').filter(Boolean) }) }],
    toDOM: (n) => ['span', { class: 'ref cite', 'data-cite': n.attrs.ids.join(',') }],
  },
  crossref: {
    group: 'inline', inline: true, atom: true, attrs: { target: {}, bare: { default: false } },
    parseDOM: [{ tag: 'span[data-ref]', getAttrs: (d) => ({ target: (d as HTMLElement).dataset.ref, bare: (d as HTMLElement).dataset.bare === 'true' }) }],
    toDOM: (n) => ['span', { class: 'ref xref', 'data-ref': n.attrs.target, 'data-bare': String(n.attrs.bare) }],
  },
  footnote: {
    group: 'inline', inline: true, atom: true, attrs: { text: { default: '' } },
    parseDOM: [{ tag: 'span[data-footnote]', getAttrs: (d) => ({ text: (d as HTMLElement).dataset.footnote }) }],
    toDOM: (n) => ['span', { class: 'fn', 'data-footnote': n.attrs.text, title: n.attrs.text }],
  },
  raw_inline: {
    group: 'inline', inline: true, atom: true, attrs: { latex: { default: '' } },
    parseDOM: [{ tag: 'code[data-raw]', getAttrs: (d) => ({ latex: (d as HTMLElement).textContent ?? '' }) }],
    toDOM: (n) => ['code', { 'data-raw': '1', class: 'raw' }, n.attrs.latex],
  },
};

const marks: Record<string, MarkSpec> = {
  strong: { parseDOM: [{ tag: 'strong' }, { tag: 'b', getAttrs: (d) => (d as HTMLElement).style.fontWeight !== 'normal' && null }, { style: 'font-weight', getAttrs: (v) => /^(bold(er)?|[6-9]\d{2})$/.test(v as string) && null }], toDOM: () => ['strong', 0] },
  em: { parseDOM: [{ tag: 'i' }, { tag: 'em' }, { style: 'font-style=italic' }], toDOM: () => ['em', 0] },
  underline: { parseDOM: [{ tag: 'u' }, { style: 'text-decoration=underline' }], toDOM: () => ['u', 0] },
  sup: { excludes: 'sub', parseDOM: [{ tag: 'sup' }], toDOM: () => ['sup', 0] },
  sub: { excludes: 'sup', parseDOM: [{ tag: 'sub' }], toDOM: () => ['sub', 0] },
  code: { parseDOM: [{ tag: 'code:not([data-raw])' }], toDOM: () => ['code', 0] },
  revised: { parseDOM: [{ tag: 'span.revised' }], toDOM: () => ['span', { class: 'revised' }, 0] },
};
marks.sup.excludes = 'sup sub'; marks.sub.excludes = 'sup sub';

export const schema = new Schema({ nodes, marks });
const n = schema.nodes;

export function makeTable(rows: number, cols: number): PMNode {
  const cell = (t: 'table_cell' | 'table_header') => n[t].createAndFill()!;
  return n.table_block.create({ id: newId('tab') }, [
    n.caption.create(),
    n.table.create(null, Array.from({ length: rows }, (_, r) =>
      n.table_row.create(null, Array.from({ length: cols }, () => cell(r === 0 ? 'table_header' : 'table_cell'))))),
  ]);
}

export function blankDoc(): PMNode {
  const p = () => n.paragraph.create();
  return n.doc.create(null, [
    n.title.create(), n.authors.create(), n.thanks.create(null, p()), n.abstract.create(), n.keywords.create(),
    n.heading.create({ level: 1, id: newId('sec') }, schema.text('Introduction')), p(), n.bibliography.create(),
  ]);
}
