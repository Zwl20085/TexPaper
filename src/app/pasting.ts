/** What comes in by paste and drop. */
import { Fragment, type Node as PMNode, Slice } from 'prosemirror-model';
import { EditorState, TextSelection } from 'prosemirror-state';
import { isInTable } from 'prosemirror-tables';
import { EditorView } from 'prosemirror-view';
import * as C from '../editor/commands';
import { dropHere } from '../editor/drag';
import {
  fillCells,
  fillFromHtml,
  gridCells,
  isGrid,
  readHtml,
  rtfPictures,
  splitRefs,
  tableFromGrid,
} from '../editor/paste';
import { newId, schema } from '../model/schema';
import { toast } from '../ui/dom';
import { figure, imageFiles } from './figures';
import { atPlace, keepPlace } from './places';
import { assets, N, run, view } from './state';

export const isField = (s: EditorState) => {
  const p = s.selection.$from.parent;
  return p.isTextblock && p.type !== N.paragraph;
};
export let inner = false;

/** A title or caption is one line of text: pasted paragraphs are joined with a space. */
export const oneLiner = () => {
  const p = view.state.selection.$from.parent;
  return p.isTextblock && p.type !== N.paragraph && p.type !== N.heading && p.type !== N.bibitem;
};

export function oneLine(s: Slice): Slice {
  if (
    !s.content.firstChild?.isBlock ||
    !oneLiner() ||
    (s.content.childCount > 1 && s.content.content.some((n) => !n.type.isInGroup('block') && n.type !== N.bibitem))
  )
    return s;
  const out: PMNode[] = [];
  let all = true;
  s.content.descendants((n) => {
    if (!n.isTextblock) {
      if (n.type !== N.bullet_list && n.type !== N.ordered_list && n.type !== N.list_item) all = false;
      return all;
    }
    if (n.content.size) {
      if (out.length) out.push(schema.text(' '));
      n.forEach((c) => out.push(c));
    }
    return false;
  });
  return all ? new Slice(Fragment.fromArray(out), 0, 0) : s;
}

/** Pastes from Word, Excel, PowerPoint, PDF viewers and drawing programs. Returns false for the editor's own content. */
export function paste(e: ClipboardEvent): boolean {
  const cd = e.clipboardData;
  if (inner || !cd) return false;
  const html = cd.getData('text/html'),
    text = cd.getData('text/plain');
  if (/data-pm-slice/.test(html)) return false;
  const s = view.state;
  const pics = imageFiles(cd.files);
  if (
    /^\s*(<\?xml[\s\S]{0,400}?\?>\s*)?(<!--[\s\S]*?-->\s*)?(<!DOCTYPE svg[\s\S]*?>\s*)?<svg[\s>][\s\S]*<\/svg>\s*$/i.test(
      text,
    )
  ) {
    void figure([new File([text], 'pasted.svg', { type: 'image/svg+xml' })]);
    return true;
  }
  if ((isInTable(s) && !pics.length) || (isInTable(s) && /<table/i.test(html))) {
    if (/<table/i.test(html) && fillFromHtml(html)(s, view.dispatch)) return true;
    if (isGrid(text) && fillCells(gridCells(text))(s, view.dispatch)) return true;
  }
  // PowerPoint offers its shapes as SVG text beside a small PNG; the drawing is the better one.
  const drawn = cd.getData('image/svg+xml');
  if (
    /<svg[\s>]/i.test(drawn) &&
    (pics.length || !text.trim()) &&
    !/<(table|p|li)[\s>]/i.test(html.replace(/<p[^>]*>\s*(<!--[\s\S]*?-->)*\s*<\/p>/gi, ''))
  ) {
    void figure([new File([drawn], 'pasted.svg', { type: 'image/svg+xml' })]);
    return true;
  }
  // Edge names the drawing here but hands it out only through the other clipboard, which may ask for permission.
  if (!drawn && pics.length && !text.trim() && [...cd.types].includes('image/svg+xml') && navigator.clipboard?.read) {
    const read = (async () => {
      for (const i of await navigator.clipboard.read())
        if (i.types.includes('image/svg+xml')) {
          const t = await (await i.getType('image/svg+xml')).text();
          if (/<svg[\s>]/i.test(t)) return t;
        }
      return '';
    })();
    void Promise.race([read, new Promise<string>((ok) => setTimeout(() => ok(''), 15000))])
      .catch(() => '')
      .then((t) => {
        if (t) return figure([new File([t], 'pasted.svg', { type: 'image/svg+xml' })]);
        toast(
          'Pasted as a pixel picture. For sharp lines, allow clipboard access when the browser asks, or save the drawing as EMF or SVG and drop the file here.',
          9000,
        );
        return figure(pics.slice(0, 1));
      });
    return true;
  }
  const svg = !text.trim() && /<svg[\s>]/i.test(html);
  if (pics.length && (!text.trim() || !html) && !svg) {
    // One picture offered in several formats: take the sharpest. Several files are several pictures.
    const rank = (f: File) =>
      ['svg', 'emf', 'wmf', 'pdf', 'png', 'tif', 'jp'].findIndex((x) => (f.type + f.name).toLowerCase().includes(x));
    const same =
      pics.length > 1 &&
      new Set(pics.map((f) => f.type)).size === pics.length &&
      new Set(pics.map((f) => f.name.replace(/\.\w+$/, ''))).size === 1;
    void figure(same ? [...pics].sort((a, b) => rank(a) - rank(b)).slice(0, 1) : pics);
    if (pics.length === 1 && /<|PowerPoint|Visio/i.test(html) && /png/.test(pics[0].type))
      toast(
        'Pasted as a pixel picture. For sharp lines in print, use Save as Picture (EMF or SVG) there and drop the file here.',
        9000,
      );
    return true;
  }
  if (s.selection.$from.parent.type === N.bibitem && /\n/.test(text.trim())) {
    const refs = splitRefs(text);
    if (refs.length > 1) {
      const { $from } = s.selection;
      const items = refs.map((r) => N.bibitem.create({ id: newId('ref') }, schema.text(r)));
      view.dispatch(
        $from.parent.content.size
          ? s.tr.insert($from.after(), items)
          : s.tr.replaceWith($from.before(), $from.after(), items),
      );
      return true;
    }
  }
  if (!html) {
    if (isGrid(text) && !isField(s)) {
      run(C.insertBlock(tableFromGrid(text)));
      return true;
    }
    return false;
  }
  const got = readHtml(html);
  if (!got.images.length) {
    insertHtml(got.html);
    return true;
  }
  const rtf = cd.getData('text/rtf');
  void withPictures(got.html, got.images, rtf ? rtfPictures(rtf) : [], pics);
  return true;
}

function insertHtml(html: string) {
  // A list goes on lines of its own, not into the end of a sentence.
  const { $from, empty } = view.state.selection,
    list = /^\s*<(ul|ol)\b/.test(html);
  if (list && empty && $from.depth === 1 && $from.parent.type === N.paragraph && $from.parent.content.size) {
    const end = $from.parentOffset === $from.parent.content.size;
    let tr = view.state.tr.split($from.pos);
    if (!end) tr = tr.split($from.pos);
    tr = tr.setSelection(TextSelection.create(tr.doc, $from.pos + 2));
    view.dispatch(tr);
  }
  inner = true;
  try {
    view.pasteHTML(html);
  } finally {
    inner = false;
  }
  // The cursor must be able to leave a figure or table pasted at the very end.
  const b = C.bibPos(view.state.doc),
    last = view.state.doc.resolve(b).nodeBefore;
  if (last && ['table_block', 'nomenclature', 'figure', 'raw_block'].includes(last.type.name))
    view.dispatch(view.state.tr.insert(b, N.paragraph.create()));
}

async function withPictures(
  html: string,
  images: { id: string; src: string }[],
  rtf: { data: Uint8Array; name: string }[],
  files: File[],
) {
  const place = keepPlace(),
    soon = setTimeout(() => toast('Reading the pictures…', 6e5), 400);
  let lost = 0;
  const local = images.filter((i) => !/^(data|https?|blob):/i.test(i.src));
  for (const im of images) {
    let file: File | null = null;
    try {
      const k = local.indexOf(im);
      if (/^data:/i.test(im.src)) {
        const b = await (await fetch(im.src)).blob();
        file = new File([b], `pasted.${/svg/.test(b.type) ? 'svg' : 'png'}`, { type: b.type });
      } else if (k >= 0 && rtf.length === local.length) file = new File([rtf[k].data as BlobPart], rtf[k].name);
      else if (k >= 0 && files[k]) file = files[k];
      else if (/^https?:/i.test(im.src)) {
        const b = await (
          await fetch(im.src, { credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(8000) })
        ).blob();
        file = new File([b], im.src.split(/[?#]/)[0].split('/').pop() || 'pasted.png', { type: b.type });
      }
    } catch {
      /* counted below */
    }
    const name = file && (await assets.add(file, file.name).catch(() => ''));
    const re = new RegExp(`<figure data-images="\\[\\]" data-pending="${im.id}">([\\s\\S]*?)</figure>`);
    if (name)
      html = html.replace(
        re,
        (_a, c) =>
          `<figure data-id="" data-images="${JSON.stringify([{ asset: name, width: 1, sub: '' }]).replace(/"/g, '&quot;')}">${c}</figure>`,
      );
    else {
      lost++;
      html = html.replace(re, (_a, c) => c.replace(/<\/?figcaption>/g, ''));
    }
  }
  clearTimeout(soon);
  document.querySelector('.toast')?.remove();
  if (!atPlace(place, () => insertHtml(html))) return;
  view.focus();
  if (lost)
    toast(
      `${lost} picture${lost > 1 ? 's' : ''} could not be read from the clipboard. Save ${lost > 1 ? 'them' : 'it'} as a file and use Insert → Figure.`,
      10000,
    );
}

/** What another program or window drops here goes the same way as a paste, at the place under the mouse. */
export function dropped(v: EditorView, e: DragEvent, moved: boolean, slice: Slice): boolean {
  if (v.dragging) return dropHere(v, e, slice, moved, (t) => toast(t));
  const d = e.dataTransfer,
    at = v.posAtCoords({ left: e.clientX, top: e.clientY });
  if (!d || !at) return false;
  const html = d.getData('text/html'),
    text = d.getData('text/plain');
  if (!html && !text) return false;
  v.dispatch(v.state.tr.setSelection(TextSelection.near(v.state.doc.resolve(at.pos))));
  v.focus();
  if (!paste({ clipboardData: d } as unknown as ClipboardEvent)) {
    if (html) v.pasteHTML(html);
    else v.pasteText(text);
  }
  return true;
}
