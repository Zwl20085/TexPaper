/** Pictures and captions: inserting, arranging, copying the reference. */
import * as I from 'lucide';
import { Fragment, type Node as PMNode, Slice } from 'prosemirror-model';
import { closeHistory } from 'prosemirror-history';
import { TextSelection } from 'prosemirror-state';
import { picked } from '../editor/clip';
import * as C from '../editor/commands';
import { invertPicture } from '../files/invert';
import {
  arrange,
  emptyGrid,
  figHere,
  fillCells,
  type Layout as Arrangement,
  letter,
  movePic,
  picsOf,
} from '../model/figures';
import { refText } from '../model/numbering';
import { type FigImage, makeTable, newId } from '../model/schema';
import { bigNote } from '../ui/bignote';
import { textDialog } from '../ui/dialogs';
import { toast } from '../ui/dom';
import { picAtMenu } from './contextmenu';
import { atPlace, keepPlace, LATE, pick, places } from './places';
import { assets, N, num, run, view } from './state';

const PICS = '.png,.jpg,.jpeg,.svg,.svgz,.pdf,.emf,.wmf,.emz,.wmz,.tif,.tiff,.gif,.webp,.bmp,.vsdx,.vsd';

export async function addPictures(files: File[]): Promise<FigImage[]> {
  // A large file may hold everything up for a while, so the note is on the screen before the work begins.
  const text = files.length > 1 ? `Reading ${files.length} pictures…` : `Reading ${files[0]?.name}…`;
  let note: HTMLElement | null = null;
  const say = () => {
      note = toast(text, 6e5);
      note.setAttribute('aria-busy', 'true');
    },
    soon = setTimeout(say, 300);
  if (files.some((f) => f.size > 4e5)) {
    clearTimeout(soon);
    say();
    await new Promise((k) => setTimeout(k, 60));
  }
  try {
    return await convertAll(files);
  } finally {
    clearTimeout(soon);
    (note as HTMLElement | null)?.remove();
  }
}

async function convertAll(files: File[]): Promise<FigImage[]> {
  const out: FigImage[] = [],
    note = bigNote();
  for (const f of files)
    try {
      let told = false;
      const name = await assets.add(f, f.name, false, (e) => {
          told ||= 'how' in e;
          note.tell(e);
        }),
        a = assets.get(name);
      out.push({ asset: name, width: 1, sub: '' });
      if (!told && a?.mime === 'image/png' && /\.(svgz?|emf|emz|wmf|wmz)$/i.test(f.name))
        setTimeout(() =>
          toast(
            `${f.name} ${a.big ? 'has very many parts, so the paper holds it' : 'would not look the same as a PDF drawing, so the paper holds it'} as a sharp picture, ${a.w} pixels wide.${a.big && !a.orig ? ' The SVG file itself is too large for the paper, so keep it in a safe place.' : ''}`,
            8000,
          ),
        );
    } catch (e) {
      toast((e as Error).message, 12000);
    }
  note.end();
  const w = out.length > 1 ? 0.48 : 1;
  return out.map((i) => ({ ...i, width: w }));
}

/** A grid of empty cells. Each takes a picture by a click, a drop or a paste. */
export function pictureGrid(rows: number, cols: number) {
  if (rows * cols > 26) return void toast('A figure has room for 26 pictures, (a) to (z).', 6000);
  if (rows * cols < 2) return void figure();
  run(C.insertBlock(emptyGrid(rows, cols)));
  toast('Click a cell to choose its picture, or drop pictures onto it. Click (a), (b), … to write the captions.', 9000);
}

/** Puts pictures into cell `i` and the empty ones behind it. Without files it asks for them; a cell that has a picture gets the new one instead. */
export async function fillCell(pos: number, i: number, files?: File[]) {
  if (view.state.doc.nodeAt(pos)?.attrs.tc?.kind === 'del')
    return void toast('This figure is struck. Use the copy below it.', 6000);
  const place = keepPlace({ from: pos, to: pos + 1 }),
    was = picsOf(view.state.doc.nodeAt(pos)!)[i]?.asset,
    got = files ?? (await pick(PICS, !was)),
    add = got.length ? await addPictures(got) : [];
  places.delete(place);
  if (!add.length) return;
  const now = place.alive ? view.state.doc.nodeAt(place.from) : null;
  if (now?.type !== N.figure || picsOf(now)[i]?.asset !== was) return void toast(LATE, 8000);
  const all = fillCells(picsOf(now), add, i);
  if (all.length > 26) return void toast('A figure has room for 26 pictures, (a) to (z).', 6000);
  view.dispatch(closeHistory(view.state.tr.setNodeAttribute(place.from, 'images', all)));
}
/** The empty cell that is chosen, as the place for a pasted picture. */
const openCell = () => {
  const f = figHere(view.state),
    i = picNow();
  return f && i >= 0 && !picsOf(f.node)[i].asset ? { pos: f.pos, i } : null;
};

/** The empty cell under the mouse, or -1. */
export function cellAt(e: Event): number {
  const c = (e.target as Element).closest?.('.cell.empty')?.parentElement;
  return c ? [...c.parentElement!.children].indexOf(c) : -1;
}

export async function figure(files?: File[], place = keepPlace()) {
  const cell = files?.length ? openCell() : null;
  if (cell) {
    places.delete(place);
    return void fillCell(cell.pos, cell.i, files);
  }
  const got = files ?? (await pick(PICS, true)),
    images = got.length ? await addPictures(got) : [];
  if (!images.length) return void places.delete(place);
  if (!atPlace(place, () => run(C.insertBlock(N.figure.create({ id: newId('fig'), images }, N.caption.create())))))
    return;
  if (images.length > 1)
    toast(
      `One figure with (a) to (${letter(images.length - 1)}). Drag a picture to change the order. Arrange:`,
      12000,
      ...(images.length > 2 ? (['stack', 'two', 'row'] as Arrangement[]) : (['stack', 'row'] as Arrangement[])).map(
        (l): [string, () => void] => [ARRANGE.find((a) => a[0] === l)![1], () => run(arrange(l))],
      ),
    );
}

/** The usual ways to place (a), (b), (c), (d). */
export const ARRANGE: [Arrangement, string, I.IconNode][] = [
  ['stack', 'Stacked', I.Rows3],
  ['row', 'One row', I.Columns3],
  ['two', '2 per row', I.Grid2x2],
  ['three', '3 per row', I.Grid3x3],
  ['top', 'First on top', I.LayoutPanelTop],
];
export const shapeOf = (n: string) => {
  const a = assets.get(n);
  return a ? a.w / a.h : 1;
};
export const picNow = () => picked(view.state)?.i ?? -1;

/** Turns the colours of a picture round, or goes back to the picture it was made from. Both stay in the paper. */
export async function invertPic(i: number) {
  const f = figHere(view.state),
    im = f && picsOf(f.node)[i],
    a = im && assets.get(im.asset);
  if (!f || !im) return;
  let next: FigImage,
    pos = f.pos;
  if (im.from) {
    if (!assets.get(im.from)) return void toast('The original of this picture is not in the paper.', 8000);
    const { from, ...rest } = im;
    next = { ...rest, asset: from };
  } else {
    if (!a) return void toast('This picture is missing. Add it again first.', 8000);
    const place = keepPlace({ from: f.pos, to: f.pos + 1 });
    let note: HTMLElement | null = null;
    const soon = setTimeout(() => {
      note = toast('Inverting the colours…', 6e5);
      note.setAttribute('aria-busy', 'true');
    }, 300);
    try {
      const b = await invertPicture(a, async (x) => assets.get(await assets.add(x, x.name))!);
      next = { ...im, asset: b.name, from: a.name };
      if (a.mime === 'application/pdf' && b.mime !== a.mime)
        setTimeout(() =>
          toast(`The inverted drawing is a sharp picture, ${b.w} pixels wide. The original drawing is kept.`, 8000),
        );
    } catch (e) {
      return void toast((e as Error).message, 8000);
    } finally {
      places.delete(place);
      clearTimeout(soon);
      (note as HTMLElement | null)?.remove();
    }
    if (!place.alive) return void toast(LATE, 8000);
    pos = place.from;
  }
  // The author may have moved or resized pictures meanwhile.
  const now = view.state.doc.nodeAt(pos);
  if (now?.type !== N.figure) return void toast(LATE, 8000);
  const l = picsOf(now),
    k = l[i]?.asset === im.asset ? i : l.findIndex((x) => x.asset === im.asset);
  if (k < 0) return;
  view.dispatch(
    closeHistory(
      view.state.tr.setNodeAttribute(
        pos,
        'images',
        l.map((x, n) => (n === k ? { ...next, width: x.width, sub: x.sub } : x)),
      ),
    ),
  );
}

export function swapPic(d: number) {
  const f = figHere(view.state),
    i = picAtMenu;
  const tr = f && movePic(view.state, f.pos, i, d < 0 ? i - 1 : i + 2);
  if (tr) view.dispatch(tr);
  view.focus();
}

/** The figure or table at the cursor or, as in Word, the one just above or below it. */
function floatHere(): { node: PMNode; pos: number } | null {
  const s = view.state,
    own = C.enclosing(s, N.figure, N.table_block);
  if (own) return own;
  const { $from } = s.selection,
    d = s.doc,
    i = $from.index(0);
  const is = (n: PMNode | null) => n && (n.type === N.figure || n.type === N.table_block);
  for (const k of [i, i - 1, i + 1])
    if (k >= 0 && k < d.childCount && is(d.child(k))) {
      let pos = 0;
      for (let j = 0; j < k; j++) pos += d.child(j).nodeSize;
      return { node: d.child(k), pos };
    }
  return null;
}

/** Puts the cursor into the caption. Without a figure or table nearby it offers to insert one. */
export function toCaption() {
  const f = floatHere();
  if (!f) {
    view.focus();
    return toast(
      'Every figure and table has its caption with it, and the number comes by itself. Insert one here:',
      9000,
      ['Figure…', () => void figure()],
      ['Table 3 × 3', () => run(C.insertBlock(makeTable(3, 3)))],
    );
  }
  f.node.forEach((c, o) => {
    if (c.type === N.caption)
      view.dispatch(
        view.state.tr
          .setSelection(TextSelection.create(view.state.doc, f.pos + 1 + o + 1 + c.content.size))
          .scrollIntoView(),
      );
  });
  view.focus();
}

/** "Fig. 2" on the clipboard, as a live reference that can be pasted into any sentence. */
export async function copyRef() {
  const f = floatHere(),
    t = f && num().targets.get(f.node.attrs.id);
  if (!f || !t) return void toast('Put the cursor in a figure or table first.');
  const { dom, text } = view.serializeForClipboard(
      new Slice(Fragment.from(N.crossref.create({ target: f.node.attrs.id })), 0, 0),
    ),
    label = refText(t, false) || text;
  try {
    await navigator.clipboard.write([
      new ClipboardItem({
        'text/html': new Blob([dom.innerHTML], { type: 'text/html' }),
        'text/plain': new Blob([label], { type: 'text/plain' }),
      }),
    ]);
    toast(`${label} is copied. Paste it into a sentence; the number stays right when figures move.`, 6000);
  } catch {
    toast('The browser did not allow copying. Use Cross-reference (Ctrl+Shift+R) in the sentence instead.', 6000);
  }
  view.focus();
}

export async function morePictures() {
  const e = C.enclosing(view.state, N.figure);
  if (!e) return;
  const place = keepPlace({ from: e.pos, to: e.pos + 1 }),
    got = await pick(PICS, true),
    add = got.length ? await addPictures(got) : [];
  places.delete(place);
  if (!add.length) return;
  if (!place.alive) return void toast(LATE, 8000);
  const now = view.state.doc.nodeAt(place.from);
  if (now?.type !== N.figure) return void figure(got, keepPlace({ from: place.from, to: place.from }));
  const all = fillCells(picsOf(now), add);
  if (all.length > 26) return void toast('A figure has room for 26 pictures, (a) to (z).', 6000);
  view.dispatch(view.state.tr.setNodeAttribute(place.from, 'images', all));
}

export async function subcaptions() {
  const e = C.enclosing(view.state, N.figure);
  if (!e) return;
  const im = e.node.attrs.images as FigImage[];
  const v = await textDialog('Subfigure captions', im.map((i) => i.sub).join('\n'), {
    hint: 'One line for each picture: (a), (b), …',
  });
  if (v !== null) {
    const l = v.split('\n');
    view.dispatch(
      view.state.tr.setNodeAttribute(
        e.pos,
        'images',
        im.map((i, k) => ({ ...i, sub: (l[k] ?? '').trim() })),
      ),
    );
  }
}

export const imageFiles = (l: FileList | undefined | null) =>
  [...(l ?? [])].filter(
    (f) =>
      /^image\/|pdf$/.test(f.type) || /\.(png|jpe?g|svgz?|pdf|emf|wmf|emz|wmz|tiff?|gif|webp|bmp|vsdx?)$/i.test(f.name),
  );
