import type { Node as PMNode } from 'prosemirror-model';
import type { Engine } from './engine';
import type { Assets } from '../files/assets';
import { citesAt, computeNumbering, rawFloats } from '../model/numbering';
import { isBook } from '../model/layout';
import { usedAssets } from '../files/storage';

/** LaTeX's words on the newest blocks, for tests. */
export const rawLog: string[] = [];
export interface RawPicture {
  png: Uint8Array;
  /** Points. */ w: number;
  h: number;
  wide: boolean;
}
/** LaTeX blocks that Word has no words for, such as algorithms, as sharp pictures of what LaTeX makes of them. */
export async function rawPictures(
  doc: PMNode,
  tex: string,
  engine: Engine,
  assets: Assets,
): Promise<Map<PMNode, RawPicture>> {
  rawLog.length = 0;
  const book = isBook(doc),
    places = new Map<PMNode, number>(),
    out = new Map<PMNode, RawPicture>(),
    list: PMNode[] = [],
    count = { fig: 0, tab: 0, alg: 0, chap: 0, app: 0 },
    start = new Map<PMNode, typeof count>();
  doc.descendants((n, p) => {
    if (book && n.type.name === 'heading' && n.attrs.level === 1 && !['star', 'part'].includes(n.attrs.style)) {
      if (n.attrs.style === 'appendix' || count.app) count.app++;
      else count.chap++;
      count.fig = count.tab = count.alg = 0;
    }
    if (n.type.name === 'figure') count.fig++;
    else if (n.type.name === 'table_block') count.tab++;
    else if (n.type.name === 'raw_block') {
      start.set(n, { ...count });
      if (book) places.set(n, p);
      for (const f of rawFloats(n.attrs.latex)) count[f.kind]++;
    }
    if (n.type.name === 'raw_block') list.push(n);
    return !n.isTextblock;
  });
  if (!list.length) return out;
  const pre = tex.slice(0, tex.indexOf('\\begin{document}'));
  const { pdfjs } = await import('./pdfjs');
  const O = pdfjs.OPS,
    DRAW = new Set([O.showText, O.stroke, O.fill, O.eoFill, O.fillStroke, O.constructPath, O.paintImageXObject]);
  // The block is typeset alone, so it is told the numbers of the whole paper.
  const num = computeNumbering(doc);
  const known = (n: PMNode) =>
    '\\makeatletter' +
    [...num.targets, ...(book ? citesAt(num, places.get(n)!) : [])]
      .map(([id, t]) =>
        /[\\{}%#]/.test(id)
          ? ''
          : t.kind === 'cite'
            ? `\\global\\@namedef{b@${id}}{${t.num}}`
            : `\\global\\@namedef{r@${id}}{{${t.num}}{1}{}{}{}}`,
      )
      .join('%\n') +
    '\\makeatother';
  for (const n of list) {
    const src = n.attrs.latex as string,
      c0 = start.get(n)!;
    try {
      // `H` keeps a float where it is, alone on its page.
      const body = `\\setlength{\\textheight}{3000pt}\\setlength{\\paperheight}{3200pt}\\pdfpageheight=3200pt\n\\begin{document}\n\\pagestyle{empty}\\thispagestyle{empty}\\makeatletter\\@ifundefined{c@algorithm}{}{\\setcounter{algorithm}{${c0.alg}}}\\makeatother${known(n)}${book ? (c0.app ? `\\appendix\\setcounter{chapter}{${c0.app}}` : `\\setcounter{chapter}{${c0.chap}}`) : ''}\\setcounter{figure}{${c0.fig}}\\setcounter{table}{${c0.tab}}\n\\noindent ${src}\n\\end{document}\n`;
      const r = await engine.compile(pre + body, assets, usedAssets(doc), false, true);
      if (r) rawLog.push(r.log);
      if (!r?.pdf || /^! /m.test(r.log)) continue;
      const pdf = await pdfjs.getDocument({ data: r.pdf.slice() }).promise,
        k = 4,
        page = await (async () => {
          for (let i = 1; i <= pdf.numPages; i++) {
            const p = await pdf.getPage(i),
              o = await p.getOperatorList();
            if (o.fnArray.some((x) => DRAW.has(x))) return p;
          }
          return pdf.getPage(1);
        })(),
        v = page.getViewport({ scale: k }),
        c = document.createElement('canvas');
      c.width = Math.ceil(v.width);
      c.height = Math.ceil(v.height);
      await page.render({ canvas: c, viewport: v }).promise;
      void pdf.loadingTask.destroy();
      const g = c.getContext('2d')!,
        d = g.getImageData(0, 0, c.width, c.height).data;
      let x0 = c.width,
        y0 = c.height,
        x1 = -1,
        y1 = -1;
      for (let y = 0; y < c.height; y++)
        for (let x = 0; x < c.width; x++) {
          const i = (y * c.width + x) * 4;
          if (d[i] + d[i + 1] + d[i + 2] < 720) {
            if (x < x0) x0 = x;
            if (x > x1) x1 = x;
            if (y < y0) y0 = y;
            if (y > y1) y1 = y;
          }
        }
      if (x1 < 0) continue;
      const w = x1 - x0 + 1,
        h = y1 - y0 + 1,
        cut = document.createElement('canvas');
      cut.width = w;
      cut.height = h;
      cut.getContext('2d')!.drawImage(c, x0, y0, w, h, 0, 0, w, h);
      const b = await new Promise<Blob | null>((ok) => cut.toBlob(ok));
      if (b) out.set(n, { png: new Uint8Array(await b.arrayBuffer()), w: w / k, h: h / k, wide: !book && w / k > 256 });
    } catch {
      /* stays as text */
    }
  }
  return out;
}
