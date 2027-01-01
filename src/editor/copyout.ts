/** What Word, a mail program or a text editor finds on the clipboard: numbers, equations and pictures, not only the editor's own marks. */
import type { Node as PMNode, Slice } from 'prosemirror-model';
import { TextSelection, type EditorState } from 'prosemirror-state';
import type { Assets } from '../files/assets';
import { letter } from '../model/figures';
import { clipboardOmml } from '../docx/omml';
import { isBook } from '../model/layout';
import { macrosNow, mathml } from '../model/math';
import { citesAt, citeText, refText } from '../model/numbering';
import { numberingKey } from './plugins';

type Targets = Parameters<typeof citeText>[1];
const targetsOf = (s: EditorState): Targets => numberingKey.getState(s)!.num.targets;
/** The numbers of citations. In a book they are those of the chapter, which changes with every chapter title that is passed. */
function cites(s: EditorState) {
  const num = numberingKey.getState(s)!.num,
    from = new Map<string, number>();
  if (num.refs)
    s.doc.forEach((n, pos) => {
      if (n.type.name === 'heading' && n.attrs.level === 1) from.set(n.attrs.id, pos);
    });
  let T: Targets = citesAt(num, s.selection.from);
  return {
    pass: (id: string) => {
      const p = from.get(id);
      if (p !== undefined) T = citesAt(num, p);
    },
    text: (ids: string[]) => citeText(ids, T),
  };
}
const label = (t: ReturnType<Targets['get']>) =>
  !t ? '' : t.kind === 'fig' ? `Fig. ${t.num}. ` : t.kind === 'tab' ? `Table ${t.num}. ` : '';

/** Cells are set apart by tabs and rows by lines, as in a spreadsheet. */
export function plainText(slice: Slice, s: EditorState): string {
  const T = targetsOf(s),
    C = cites(s);
  const leaf = (n: PMNode): string => {
    const a = n.attrs;
    switch (n.type.name) {
      case 'citation':
        return C.text(a.ids);
      case 'crossref':
        return refText(T.get(a.target), a.bare) + a.sub;
      case 'footnote':
        return ` (${a.text})`;
      case 'raw_inline':
        return a.latex;
      case 'hard_break':
        return '\n';
      case 'index_mark':
        return '';
      default:
        return n.type.spec.leafText?.(n) ?? '';
    }
  };
  const block = (n: PMNode): string => {
    if (n.isText) return n.text!;
    if (n.isInline) return leaf(n);
    if (n.type.name === 'heading') C.pass(n.attrs.id);
    const t = T.get(n.attrs.id),
      k = n.content.content.map(block);
    switch (n.type.name) {
      case 'equation':
        return `$${n.attrs.latex}$${t && n.attrs.numbered ? `  (${t.num})` : ''}`;
      case 'raw_block':
        return n.attrs.latex;
      case 'table':
      case 'bullet_list':
      case 'ordered_list':
      case 'bibliography':
        return k.join('\n');
      case 'table_row':
        return k.join('\t');
      case 'table_cell':
      case 'table_header':
        return k.join(' ').replace(/\s*\n\s*/g, ' ');
      case 'figure':
      case 'table_block':
        return label(t) + k.join('\n\n');
      case 'bibitem':
        return (t && k.length ? `[${t.num}] ` : '') + k.join('');
      default:
        return k.join(n.isTextblock ? '' : '\n\n');
    }
  };
  return slice.content.content.map(block).join(slice.content.firstChild?.isInline ? '' : '\n\n');
}

function base64(d: Uint8Array): string {
  let o = '';
  for (let i = 0; i < d.length; i += 32768) o += String.fromCharCode(...d.subarray(i, i + 32768));
  return btoa(o);
}
function pictureData(assets: Assets, name: string): string {
  const a = assets.get(name);
  if (!a) return '';
  if (a.preview) return `data:image/png;base64,${base64(a.preview)}`;
  if (/png|jpe?g|gif/.test(a.mime)) return `data:${a.mime};base64,${base64(a.data)}`;
  // Word takes no SVG from here, so what is on the screen is drawn once more.
  const url = assets.url(name),
    im = [...document.images].find((x) => x.src === url && x.complete && x.naturalWidth);
  if (!im) return '';
  const c = document.createElement('canvas'),
    k = 1600 / Math.max(a.w, 1);
  c.width = 1600;
  c.height = Math.max(1, Math.round(a.h * k));
  const g = c.getContext('2d')!;
  g.fillStyle = '#fff';
  g.fillRect(0, 0, c.width, c.height);
  g.drawImage(im, 0, 0, c.width, c.height);
  try {
    return c.toDataURL('image/png');
  } catch {
    return '';
  }
}

/** The spaces behind equations, as they were before `forOthers`. */
export const ownSpaces = (html: string) => html.replace(/<span data-sp[^>]*>(?:&nbsp;|&#160;|\u00a0)<\/span>/g, ' ');

/** Fills in what the editor's own marks leave empty. All of it carries data-out or stands inside an atom, so it is passed over when it comes back. */
export function forOthers(html: string, s: EditorState, assets: Assets): string {
  if (!/data-pm-slice/.test(html)) return html;
  const d = new DOMParser().parseFromString(html, 'text/html'),
    T = targetsOf(s);
  let room = 24e6;
  const all = (q: string) => d.querySelectorAll<HTMLElement>(q),
    out = (tag: string, text = '') => {
      const e = d.createElement(tag);
      e.setAttribute('data-out', '');
      e.textContent = text;
      return e;
    };
  // The words of one paragraph, some or all, are words only: with a paragraph around them they would break a sentence of Word in two.
  const { $from, $to } = s.selection,
    first = d.body.firstElementChild,
    inside = s.selection instanceof TextSelection && $from.parentOffset > 0;
  let part = false;
  // Three clicks take the end of the paragraph too, as in Word, and it is pasted as a paragraph.
  const whole =
    $from.depth === 1 &&
    $from.parent.type.name === 'paragraph' &&
    /^1 1 /.test(first?.getAttribute('data-pm-slice') ?? '');
  if (
    first &&
    d.body.childElementCount === 1 &&
    first.hasAttribute('data-pm-slice') &&
    s.selection instanceof TextSelection &&
    $from.sameParent($to) &&
    (inside || $to.parentOffset < $to.parent.content.size || whole)
  ) {
    const e = d.createElement('span');
    for (const a of first.attributes) if (/^data-(refs|paper)$/.test(a.name)) e.setAttribute(a.name, a.value);
    e.setAttribute('data-pm-slice', '0 0 []');
    e.append(...first.childNodes);
    first.replaceWith(e);
    part = true;
  }
  // Word reads the first form, everything else the second. These comments don't survive in a document, so they are put in at the end.
  const forms: string[] = [],
    math = (latex: string, display: boolean) => {
      const w = !part && clipboardOmml(latex, display, macrosNow()),
        m = mathml(latex, display);
      forms.push(w ? `<!--[if gte msEquation 12]>${w}<![endif]--><![if !msEquation]>${m}<![endif]>` : m);
      return `\ue000${forms.length - 1}\ue001`;
    };
  for (const e of all('[data-math]')) e.textContent = math(e.dataset.math!, false);
  for (const e of all('[data-eq]')) {
    const t = T.get(e.dataset.id ?? ''),
      m = math(e.dataset.eq!, true);
    if (!t || e.dataset.numbered === 'false') {
      const p = out('p', m);
      p.setAttribute('align', 'center');
      e.append(p);
      continue;
    }
    const b = out('table');
    b.setAttribute('width', '100%');
    b.setAttribute('border', '0');
    b.innerHTML = `<tr><td width="8%"></td><td width="84%" align="center"><p align="center">${m}</p></td><td width="8%" align="right"><p align="right">(${t.num})</p></td></tr>`;
    e.append(b);
  }
  const C = cites(s);
  for (const e of all('[data-cite], h2'))
    if (e.dataset.cite === undefined) C.pass(e.dataset.id ?? '');
    else e.textContent = C.text(e.dataset.cite.split(',').filter(Boolean));
  for (const e of all('[data-ref]'))
    e.textContent = refText(T.get(e.dataset.ref!), e.dataset.bare === 'true') + (e.dataset.sub ?? '');
  for (const e of all('[data-footnote]')) e.textContent = ` (${e.dataset.footnote})`;
  const nums = new Map<string, string>();
  s.doc.descendants((n, pos) => {
    if (n.type.name === 'heading' && n.attrs.id)
      nums.set(n.attrs.id, numberingKey.getState(s)!.num.headings.get(pos) ?? '');
    return !n.isTextblock;
  });
  const lead = (e: HTMLElement, tag: string, t: string) => {
    if (t && e.textContent!.trim() && !(inside && e === first)) e.prepend(out(tag, t));
  };
  for (const e of all('h2, h3, h4, h5'))
    lead(e, 'span', (nums.get(e.dataset.id ?? '') ?? '').replace(/^Appendix \w+$/, '$&. '));
  for (const [k, t] of [
    ['abstract', 'Abstract'],
    ['keywords', 'Index Terms'],
  ])
    for (const e of all(`[data-node=${k}]`)) {
      lead(e, 'span', '\u2014');
      lead(e, 'em', t);
    }
  for (const e of all('.bibitem')) {
    const t = T.get(e.dataset.id ?? '');
    if (t && e.textContent) e.prepend(out('span', `[${t.num}] `));
  }
  for (const e of all('figure[data-images], [data-node=table]')) {
    const t = label(T.get(e.dataset.id ?? '')),
      c = e.querySelector('figcaption');
    if (t && c) c.prepend(out('span', t));
  }
  for (const e of all('figure[data-images]')) {
    let ims: { asset: string; sub?: string; width?: number }[] = [];
    try {
      ims = JSON.parse(e.dataset.images!);
    } catch {
      /* nothing to show */
    }
    const box = out('p');
    box.setAttribute('align', 'center');
    ims.forEach((im, i) => {
      const src = pictureData(assets, im.asset),
        a = assets.get(im.asset);
      if (!a || !src || src.length > room) return;
      room -= src.length;
      const g = d.createElement('img'),
        w = Math.round((e.dataset.wide === 'true' ? 688 : 336) * Math.min(1, im.width || 1));
      g.src = src;
      g.width = w;
      g.height = Math.round((w * a.h) / a.w);
      box.append(g);
      if (ims.length > 1) box.append(` (${letter(i)}) ${im.sub ?? ''} `);
    });
    if (box.childNodes.length) e.prepend(box);
  }
  // The size of captions, references and cells, unless a table has its own.
  const small = isBook(s.doc) ? 9 : 8,
    cell = (e: HTMLElement) =>
      parseFloat(e.closest<HTMLElement>('[data-node=table]')?.style.getPropertyValue('--ts') || '') || small;
  // Without a font Word takes its own, which is a Chinese one in a Chinese Word.
  if (first?.isConnected)
    for (const e of all('p, li, td, th, h1, h2, h3, h4, h5, .pf, .bibitem'))
      e.setAttribute(
        'style',
        [
          e.getAttribute('style'),
          "font-family:'Times New Roman',Times,serif",
          e.matches('[data-node=table] :is(td, th, td p, th p)')
            ? `font-size:${cell(e)}pt`
            : e.matches('.bibitem') && `font-size:${small}pt`,
        ]
          .filter(Boolean)
          .join(';'),
      );
  // Word can't calculate a size.
  for (const e of all('[data-pt]')) e.style.fontSize = `${e.dataset.pt}pt`;
  // Word doesn't know this tag, so the font stands on a span in it.
  if (!part)
    for (const e of all('figcaption')) {
      const f = d.createElement('span');
      f.setAttribute('style', `font-family:'Times New Roman',Times,serif;font-size:${small}pt`);
      f.append(...e.childNodes);
      e.append(f);
    }
  // Word drops a plain space behind such an equation. This one it keeps, and `ownSpaces` turns it back.
  if (part)
    for (const e of all('[data-math]')) {
      const w = d.createTreeWalker(d.body, NodeFilter.SHOW_TEXT);
      w.currentNode = e.lastChild ?? e;
      const t = w.nextNode() as Text | null;
      if (!t?.data.startsWith(' ')) continue;
      const sp = d.createElement('span');
      sp.setAttribute('data-sp', '');
      sp.textContent = '\u00a0';
      t.data = t.data.slice(1);
      t.before(sp);
    }
  const body = d.body.innerHTML.replace(/\ue000(\d+)\ue001/g, (_m, i) => forms[Number(i)]);
  // Word breaks the sentence at its own form of an equation and at a page around the words, so a part of a paragraph has neither.
  if (part) return body;
  return `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns:m="http://schemas.microsoft.com/office/2004/12/omml" xmlns="http://www.w3.org/TR/REC-html40"><body>${body}</body></html>`;
}
