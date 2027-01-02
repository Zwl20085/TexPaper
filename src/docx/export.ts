import { gridOf, letter, rowsOf } from '../model/figures';
import { isPlaceholder } from '../model/journals';
import JSZip from 'jszip';
import { Fragment, type Node as PMNode, type Mark } from 'prosemirror-model';
import { indexLines, initialOf, splitTerm } from '../model/book';
import { citesAt, computeNumbering, dropCapOf, dropCapPos, isContinuation, isSpare, refText } from '../model/numbering';
import { hasFormat, isBook, layoutOf, pageText, PAPER } from '../model/layout';
import { glyphOf, wordText } from '../latex/chars';
import { layoutTable } from '../latex/tableLayout';
import { isGroup, symbolLen } from '../model/nomen';
import { katexMacros } from '../latex/parse';
import { latexToOmml } from './omml';
import { STYLES, NUMBERING, SETTINGS, NS, BOOK_COL } from './styles';
import { isBig, type Asset } from '../files/assets';
import type { RawPicture } from '../pages/rawpics';
import type { Change, FigImage } from '../model/schema';

const X = (s: string) =>
  s
    .replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '');
const RPR = [
  'rStyle',
  'rFonts',
  'b',
  'i',
  'caps',
  'smallCaps',
  'strike',
  'vanish',
  'color',
  'position',
  'sz',
  'szCs',
  'highlight',
  'u',
  'vertAlign',
];
/** Run properties in the order of the schema, each of them once. */
const sorted = (s: string) => {
  const m = new Map<string, string>();
  for (const x of s.matchAll(/<w:(\w+)[^>]*\/>/g)) if (!m.has(x[1])) m.set(x[1], x[0]);
  return [...m]
    .sort((a, b) => RPR.indexOf(a[0]) - RPR.indexOf(b[0]))
    .map((x) => x[1])
    .join('');
};
const SYMFONT =
  '<w:rFonts w:ascii="Segoe UI Symbol" w:hAnsi="Segoe UI Symbol" w:eastAsia="Segoe UI Symbol" w:cs="Segoe UI Symbol"/>';
const EMU = 635; // per twip
const PARA = (style: string, inner: string, ppr = '') =>
  `<w:p><w:pPr><w:pStyle w:val="${style}"/>${ppr}</w:pPr>${inner}</w:p>`;
const NOBORDER =
  '<w:tblBorders>' +
  ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map((b) => `<w:${b} w:val="nil"/>`).join('') +
  '</w:tblBorders>';
const ZEROMAR = '<w:tblCellMar><w:left w:w="0" w:type="dxa"/><w:right w:w="0" w:type="dxa"/></w:tblCellMar>';
/** Word joins tables that touch; a hairline paragraph keeps them apart. */
const GAP = (pt: number, keep = false) =>
  `<w:p><w:pPr>${keep ? '<w:keepNext/>' : ''}<w:spacing w:before="0" w:after="0" w:line="${pt * 20}" w:lineRule="exact"/><w:rPr><w:sz w:val="2"/></w:rPr></w:pPr></w:p>`;
const FLOAT =
  '<w:tblpPr w:leftFromText="0" w:rightFromText="0" w:topFromText="0" w:bottomFromText="200" w:vertAnchor="margin" w:horzAnchor="margin" w:tblpXSpec="center" w:tblpYSpec="top"/><w:tblOverlap w:val="never"/>';

export interface DocxResult {
  blob: Uint8Array;
  warnings: string[];
}

const hasMath = (n: PMNode) => {
  let y = false;
  n.descendants((x) => {
    if (x.type.name === 'inline_math') y = true;
    return !y;
  });
  return y;
};
function fromRoman(s: string): number {
  if (!/^[IVXLC]+$/.test(s)) return 0;
  const v: Record<string, number> = { I: 1, V: 5, X: 10, L: 50, C: 100 };
  let t = 0;
  [...s].forEach((c, i) => {
    t += v[c] < (v[s[i + 1]] ?? 0) ? -v[c] : v[c];
  });
  return t;
}

export async function toDocx(
  doc: PMNode,
  asset: (name: string) => Asset | undefined,
  raws: Map<PMNode, RawPicture> = new Map(),
  /** The log of the whole book as LaTeX made it: its page numbers stand in the contents and the index until Word counts its own. */
  log = '',
): Promise<DocxResult> {
  const book = isBook(doc),
    COL = book ? BOOK_COL : 5040,
    FULL = book ? BOOK_COL : 10368; // twips
  const num = computeNumbering(doc);
  const { targets } = num;
  const printed = new Map([...log.matchAll(/TPAGE (\S+) (\w+)/g)].map((m) => [m[1], m[2]]));
  let chap = 0,
    starred = true,
    citing = targets;
  const macros = katexMacros(doc.attrs.preamble);
  const warnings: string[] = [];
  const setup = layoutOf(doc);
  const sheet = PAPER[setup.paper];
  let tcId = 5000;
  /** Turns finished WordprocessingML into a tracked insertion or deletion. */
  const at = (c: Change) =>
    `w:id="${tcId++}" w:author="${X(c.author || 'Author')}"${/^\d{4}-\d\d-\d\dT/.test(c.date) ? ` w:date="${c.date.slice(0, 19)}Z"` : ''}`;
  function track(xml: string, c: Change, marks = false): string {
    const T = c.kind;
    let out = xml.replace(
      /<w:r>[\s\S]*?<\/w:r>|<m:oMathPara>[\s\S]*?<\/m:oMathPara>|<m:oMath>[\s\S]*?<\/m:oMath>/g,
      (r) =>
        `<w:${T} ${at(c)}>${T === 'del' ? r.replace(/<(\/?)w:t(?=[ >])/g, '<$1w:delText').replace(/<(\/?)w:instrText(?=[ >])/g, '<$1w:delInstrText') : r}</w:${T}>`,
    );
    if (marks)
      out = out
        .replace(
          /(?:<w:rPr>((?:(?!<w:rPr>).)*?)<\/w:rPr>)?<\/w:pPr>/g,
          (_m, r: string | undefined) => `<w:rPr><w:${T} ${at(c)}/>${r ?? ''}</w:rPr></w:pPr>`,
        )
        .replace(/<\/w:trPr>/g, () => `<w:${T} ${at(c)}/></w:trPr>`);
    return out;
  }
  const markChange = (xml: string, c: Change | null) => {
    if (!c) return xml;
    const own = '<w:rPr><w:smallCaps/></w:rPr></w:pPr>',
      caps = xml.includes(own);
    if (caps) xml = xml.replace(own, '</w:pPr>');
    const i = xml.lastIndexOf('</w:pPr>');
    return i < 0
      ? xml
      : `${xml.slice(0, i)}<w:rPr>${c.was ? `<w:ins ${at(c.was)}/>` : ''}<w:${c.kind} ${at(c)}/>${caps ? '<w:smallCaps/>' : ''}</w:rPr>${xml.slice(i)}`;
  };
  const rowMark = (c: Change | null) => (c ? `<w:${c.kind} ${at(c)}/>` : '');
  const rels: string[] = [];
  const media = new Map<string, { rid: string; file: string; a: Asset; data: Uint8Array; svg?: Uint8Array }>();
  const footnotes: string[] = [];
  let drawing = 1,
    bm = 100;
  const bmName = new Map<string, string>();
  const mark = (id: string) => {
    let n = bmName.get(id);
    if (!n) {
      n = `_Ref${400000000 + bmName.size + 1}`;
      bmName.set(id, n);
    }
    return n;
  };
  // Word deletes the marks of the contents when it builds the contents anew, so those are not the ones that references use.
  const inContents = new Set<string>(),
    tocName = (name: string) => name.replace('_Ref', '_Toc');
  const bookmark = (name: string, inner0: string): string => {
    const i = bm++,
      inner = inContents.delete(name) ? bookmark(tocName(name), inner0) : inner0;
    return `<w:bookmarkStart w:id="${i}" w:name="${name}"/>${inner}<w:bookmarkEnd w:id="${i}"/>`;
  };
  const field = (code: string, shown: string, rpr = '') => {
    const r = rpr ? `<w:rPr>${rpr}</w:rPr>` : '';
    return `<w:r>${r}<w:fldChar w:fldCharType="begin"/></w:r><w:r>${r}<w:instrText xml:space="preserve"> ${code} </w:instrText></w:r><w:r>${r}<w:fldChar w:fldCharType="separate"/></w:r><w:r>${r}<w:t xml:space="preserve">${X(shown)}</w:t></w:r><w:r>${r}<w:fldChar w:fldCharType="end"/></w:r>`;
  };

  function rpr(marks: readonly Mark[], extra = ''): string {
    // Element order follows the schema; Word rejects some files that ignore it.
    const has = (m: string) => marks.some((x) => x.type.name === m);
    const size = marks.find((x) => x.type.name === 'size')?.attrs.pt as number | undefined;
    const face = has('code') ? 'Courier New' : has('sans') ? 'Arial' : '',
      hex = marks.find((x) => x.type.name === 'color')?.attrs.hex as string | undefined;
    const caps = !/caps\/>/i.test(extra);
    return sorted(
      (face ? `<w:rFonts w:ascii="${face}" w:hAnsi="${face}" w:cs="${face}"/>` : '') +
        (caps && has('allcaps') ? '<w:caps/>' : '') +
        (caps && has('smallcaps') ? '<w:smallCaps/>' : '') +
        (has('strike') ? '<w:strike/>' : '') +
        (hex ? `<w:color w:val="${hex}"/>` : '') +
        (has('strong') ? '<w:b/>' : '') +
        (has('em') ? '<w:i/>' : '') +
        extra +
        (has('revised') ? '<w:color w:val="0000FF"/>' : '') +
        (size ? `<w:sz w:val="${Math.round(size * 2)}"/><w:szCs w:val="${Math.round(size * 2)}"/>` : '') +
        (has('underline') ? '<w:u w:val="single"/>' : '') +
        (has('sup') ? '<w:vertAlign w:val="superscript"/>' : has('sub') ? '<w:vertAlign w:val="subscript"/>' : ''),
    );
  }
  const run1 = (t: string, p: string) =>
    t ? `<w:r>${p ? `<w:rPr>${p}</w:rPr>` : ''}<w:t xml:space="preserve">${X(wordText(t))}</w:t></w:r>` : '';
  // Symbols name a font that has them, so Word never shows an empty box.
  const run = (t: string, p = ''): string => {
    if (![...t].some(glyphOf)) return run1(t, p);
    let out = '',
      buf = '',
      on = false;
    const put = () => {
      out += run1(buf, on ? SYMFONT + p.replace(/<w:rFonts[^>]*\/>/, '') : p);
      buf = '';
    };
    for (const c of t) {
      const s = !!glyphOf(c);
      if (s !== on) {
        put();
        on = s;
      }
      buf += c;
    }
    put();
    return out;
  };
  function math(latex: string, display: boolean): string {
    if (!latex.trim()) return '';
    try {
      return latexToOmml(latex, display, macros);
    } catch (e) {
      warnings.push(
        `Equation left as LaTeX text: ${latex.slice(0, 60)} (${(e as Error).message.split('\n')[0].slice(0, 90)})`,
      );
      return `<m:oMath><m:r><m:rPr><m:nor/></m:rPr><m:t xml:space="preserve">${X(latex)}</m:t></m:r></m:oMath>`;
    }
  }
  const note = (inner: string, custom = false) => {
    const id = footnotes.length + 1;
    footnotes.push(
      `<w:footnote w:id="${id}">${inner.replace('</w:pPr>', '</w:pPr>' + (custom ? '' : '<w:r><w:rPr><w:rStyle w:val="FootnoteReference"/></w:rPr><w:footnoteRef/></w:r><w:r><w:t xml:space="preserve"> </w:t></w:r>'))}</w:footnote>`,
    );
    return `<w:r><w:rPr><w:rStyle w:val="FootnoteReference"/></w:rPr><w:footnoteReference ${custom ? 'w:customMarkFollows="1" ' : ''}w:id="${id}"/>${custom ? '<w:t xml:space="preserve"> </w:t>' : ''}</w:r>`;
  };
  /** Each chapter of a book has its own list, so a reference has a place in every chapter that cites it. */
  const refMark = (id: string) => mark(book ? `${chap}@${id}` : id);
  function cites(ids: string[], p: string): string {
    const items = [...new Set(ids)]
      .map((id) => ({ id, n: Number(citing.get(id)?.num ?? 0) }))
      .sort((a, b) => a.n - b.n);
    let out = '';
    const one = (x: { id: string; n: number }) =>
      x.n ? field(`REF ${refMark(x.id)} \\r \\h`, `[${x.n}]`, p) : run('[?]', p);
    for (let i = 0; i < items.length;) {
      let j = i;
      while (j + 1 < items.length && items[j].n && items[j + 1].n === items[j].n + 1) j++;
      if (out) out += run(', ', p);
      out +=
        j - i >= 2
          ? one(items[i]) + run('–', p) + one(items[j])
          : items
              .slice(i, j + 1)
              .map(one)
              .join(run(', ', p));
      i = j + 1;
    }
    return out;
  }
  const link = (id: string, s: string, p: string) => `<w:hyperlink w:anchor="${mark(id)}">${run(s, p)}</w:hyperlink>`;
  function inline(n: PMNode, extra = ''): string {
    let out = '';
    n.forEach((c) => {
      const p = rpr(c.marks, extra);
      const start = out.length;
      switch (c.type.name) {
        case 'text':
          out += run(c.text!, p);
          break;
        case 'hard_break':
          out += '<w:r><w:br/></w:r>';
          break;
        case 'inline_math':
          out += math(c.attrs.latex, false);
          break;
        case 'citation':
          out += cites(c.attrs.ids, p);
          break;
        case 'crossref': {
          const t = targets.get(c.attrs.target),
            s = refText(t, c.attrs.bare);
          const sub = c.attrs.sub ? `(${c.attrs.sub})` : '';
          if (!t) {
            out += run('??', p + '<w:highlight w:val="yellow"/>');
            warnings.push('A cross-reference points at something that was deleted (shown as ??).');
          } else if (t.raw)
            out += run(s + sub, p); // its number is inside the picture
          else if (t.named) out += link(c.attrs.target, s, p);
          else if (book && t.kind === 'sec') {
            const top = t.app && !t.num.includes('.'),
              live = field(`REF ${mark(c.attrs.target)} \\n \\h`, top || t.word === 'Part' ? s : t.num, p);
            out +=
              c.attrs.bare && (top || t.word === 'Part')
                ? link(c.attrs.target, s, p)
                : (c.attrs.bare || top || t.word === 'Part' ? '' : run(`${t.word} `, p)) + live;
          } else if (t.kind === 'sec') {
            // Live numbers for sections and lettered subsections; deeper levels jump to the heading.
            const path = t.path ?? [];
            const top = t.num.split('-')[0];
            const one = (id: string, sw: string, shown: string) => field(`REF ${mark(id)} \\${sw} \\h`, shown, p);
            const word = c.attrs.bare ? '' : 'Section ';
            if (path.length === 1)
              out += t.app
                ? c.attrs.bare
                  ? link(c.attrs.target, s, p)
                  : one(path[0], 'r', s)
                : run(word, p) + one(path[0], 'r', top);
            else if (path.length === 2 && path[0] && !(t.app && c.attrs.bare))
              out +=
                (t.app ? '' : run(word, p)) +
                one(path[0], 'r', t.app ? `Appendix ${top}` : top) +
                run('-', p) +
                one(path[1], 'n', t.num.split('-')[1]);
            else out += link(c.attrs.target, s, p);
          } else
            out +=
              field(`REF ${mark(c.attrs.target)}${c.attrs.bare ? 'n' : ''} \\h  \\* MERGEFORMAT`, s, p) + run(sub, p);
          break;
        }
        case 'footnote':
          out += note(
            PARA(
              'FootnoteText',
              c.attrs.text
                .split(/(\$[^$]+\$)/)
                .map((x: string) => (/^\$.+\$$/.test(x) ? math(x.slice(1, -1), false) : run(x)))
                .join(''),
            ),
          );
          break;
        case 'index_mark': {
          const e = splitTerm(c.attrs.term)
            .filter(Boolean)
            .map((x) => x.replace(/[":]/g, (y) => (y === ':' ? '\\:' : '\u201d')))
            .join(':');
          if (e)
            out += `<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> XE "${X(e)}" </w:instrText></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r>`;
          break;
        }
        case 'raw_inline':
          out += run(c.attrs.latex, '<w:highlight w:val="yellow"/>');
          warnings.push(`LaTeX kept as highlighted text: ${c.attrs.latex.slice(0, 60)}`);
          break;
      }
      const of = (k: 'ins' | 'del') => {
        const m = c.marks.find((x) => x.type.name === k);
        return m ? ({ kind: k, author: m.attrs.author, date: m.attrs.date } as Change) : null;
      };
      const ins = of('ins'),
        del = of('del');
      if (ins || del) {
        let x = track(out.slice(start), (del ?? ins)!);
        if (del && ins) x = x.replace(/<w:del [\s\S]*?<\/w:del>/g, (d) => `<w:ins ${at(ins)}>${d}</w:ins>`);
        out = out.slice(0, start) + x;
      }
    });
    // Word centres a formula that has a paragraph to itself. An unseen character beside it keeps it in the line, where the paragraph puts it.
    if (
      n.children.some((c) => c.type.name === 'inline_math') &&
      n.children.every(
        (c) => c.type.name === 'inline_math' || c.type.name === 'index_mark' || (c.isText && !c.text!.trim()),
      )
    )
      out += run('\u200b');
    return out;
  }

  function image(name: string, maxW: number, maxH = 12000): { xml: string; w: number; h: number } | null {
    const a = asset(name);
    if (!a) {
      warnings.push(`Missing figure file: ${name}`);
      return null;
    }
    let m = media.get(name);
    if (!m) {
      const native = a.orig && /x-emf|x-wmf/.test(a.orig.mime),
        svg = a.orig?.mime === 'image/svg+xml' && !a.big && !isBig(new TextDecoder().decode(a.orig.data));
      const file = `image${media.size + 1}.${native ? (a.orig!.mime === 'image/x-emf' ? 'emf' : 'wmf') : a.preview ? 'png' : a.mime === 'image/jpeg' ? 'jpg' : 'png'}`;
      m = {
        rid: `rIdImg${media.size + 1}`,
        file,
        a,
        data: native ? a.orig!.data : (a.preview ?? a.data),
        svg: svg ? a.orig!.data : undefined,
      };
      media.set(name, m);
      if (svg)
        rels.push(
          `<Relationship Id="${m.rid}s" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/${file.replace('.png', '.svg')}"/>`,
        );
      rels.push(
        `<Relationship Id="${m.rid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/${file}"/>`,
      );
    }
    let w = maxW,
      h = (maxW * a.h) / a.w;
    if (h > maxH) {
      w *= maxH / h;
      h = maxH;
    }
    const cx = Math.round(w * EMU),
      cy = Math.round(h * EMU),
      id = drawing++;
    const pic = `<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${id}" name="${X(name)}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${m.rid}">${m.svg ? `<a:extLst><a:ext uri="{96DAC541-7B7A-43D3-8B79-37D633B846F1}"><asvg:svgBlip xmlns:asvg="http://schemas.microsoft.com/office/drawing/2016/SVG/main" r:embed="${m.rid}s"/></a:ext></a:extLst>` : ''}</a:blip><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic>`;
    return {
      w,
      h,
      xml: `<wp:extent cx="${cx}" cy="${cy}"/>|<wp:docPr id="${id}" name="Picture ${id}" descr="${X(name)}"/><wp:cNvGraphicFramePr/>${pic}`,
    };
  }
  const inlineImage = (name: string, w: number, h?: number) => {
    const i = image(name, w, h);
    return i
      ? `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0">${i.xml.replace('|', '')}</wp:inline></w:drawing></w:r>`
      : run(`[missing figure ${name}]`, '<w:highlight w:val="yellow"/>');
  };

  let raw = 0;
  /** A typeset LaTeX block as a picture; its source is kept as the description. */
  function rawPicture(n: PMNode, r: RawPicture): string {
    const name = `latex-block-${++raw}.png`;
    const a = { name, mime: 'image/png', w: r.w, h: r.h, data: r.png } as Asset;
    const got = asset;
    asset = (x) => (x === name ? a : got(x));
    const W = r.wide ? FULL : COL,
      xml = PARA(
        'Figure',
        inlineImage(name, Math.min(W, r.w * 20)).replace(
          `descr="${name}"`,
          () => `descr="${X(n.attrs.latex.slice(0, 2000)).replace(/\n/g, '&#10;')}"`,
        ),
      ).replace('<w:keepNext/>', '');
    return r.wide && !flat ? floating(xml) : xml;
  }
  // Alternate page top and bottom, so neighbouring wide floats never compete for one spot.
  let floats = 0,
    flat = book || setup.floats === 'here';
  const floating = (body: string) =>
    `<w:tbl><w:tblPr>${floats++ % 2 ? FLOAT.replace('"top"', '"bottom"').replace('w:topFromText="0" w:bottomFromText="200"', 'w:topFromText="200" w:bottomFromText="0"') : FLOAT}<w:tblW w:w="${FULL}" w:type="dxa"/>${NOBORDER}<w:tblLayout w:type="fixed"/>${ZEROMAR}</w:tblPr><w:tblGrid><w:gridCol w:w="${FULL}"/></w:tblGrid><w:tr><w:trPr><w:cantSplit/></w:trPr><w:tc><w:tcPr><w:tcW w:w="${FULL}" w:type="dxa"/></w:tcPr>${body}</w:tc></w:tr></w:tbl>`;
  /** Word counts in file order. Where a wide float was moved further on, the number is set by hand. */
  const last: Record<string, number> = {},
    counted = new Set<string>();
  const seqCode = (code: string, shown: string) => {
    const k = code.split(' ')[1],
      v = /^\d+$/.test(shown) ? Number(shown) : fromRoman(shown);
    if (!v) return code;
    // In a chapter without a number nothing starts Word's count, so its first item says where it stands.
    const plain = v === (last[k] ?? 0) + 1 && !(starred && !counted.has(k));
    counted.add(k);
    last[k] = v;
    return plain ? code : `${code} \\r ${v}`;
  };
  /** 2.5: the chapter's number from its heading, then a count that starts again in each chapter. */
  const byChapter = (code: string, shown: string, p = '') => {
    const i = shown.lastIndexOf('.'),
      seq = seqCode(code, shown.slice(i + 1));
    return i < 0
      ? field(seq, shown, p)
      : (starred ? run(shown.slice(0, i), p) : field('STYLEREF 1 \\s', shown.slice(0, i), p)) +
          run('.', p) +
          // A count with \s 1 begins anew at every chapter heading, also at one without a number, whose figures go on with those before.
          field(starred ? seq : `${seq} \\s 1`, shown.slice(i + 1), p);
  };
  const seqLabel = (id: string, word: string, code: string, shown: string, p = '') => {
    if (book) {
      const name = mark(id || `anon${bm}`);
      return bookmark(name, run(word, p) + bookmark(name + 'n', byChapter(code, shown, p)));
    }
    const seq = seqCode(code, shown);
    const name = mark(id || `anon${bm}`);
    return bookmark(name, run(word, p) + bookmark(name + 'n', field(seq, shown, p)));
  };

  /** Plain text that may hold $math$, as in the captions of (a), (b), … */
  const mixed = (s: string) =>
    s
      .split(/(\$[^$]+\$)/)
      .filter(Boolean)
      .map((p) => (/^\$.+\$$/.test(p) ? math(p.slice(1, -1), false) : run(p)))
      .join('');
  function figure(n: PMNode): string {
    const wide = n.attrs.wide as boolean,
      W = wide ? FULL : COL;
    const imgs = n.attrs.images as FigImage[];
    const t = targets.get(n.attrs.id);
    let body = '';
    if (imgs.length === 1 && imgs[0].asset) body = PARA('Figure', inlineImage(imgs[0].asset, W * imgs[0].width));
    else if (imgs.length > 1) {
      const cell = gridOf(n) || (imgs.some((x) => !x.asset) ? 0.25 : 0),
        high = Math.round(cell * W),
        line = n.attrs.frame
          ? `<w:tcBorders>${['top', 'left', 'bottom', 'right'].map((b) => `<w:${b} w:val="single" w:sz="4" w:space="0" w:color="B3B3B3"/>`).join('')}</w:tcBorders>`
          : '';
      const tc = (w: number, inner: string, pr = '') =>
        `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/>${pr}</w:tcPr>${inner}</w:tc>`;
      // Each row is a table of its own: pictures above, captions below, so that both begin on one line. What is left of the width goes between them.
      body =
        rowsOf(imgs)
          .map((r) => {
            const left = Math.max(0, 1 - r.reduce((a, k) => a + imgs[k].width, 0)),
              gap = Math.floor((left * W) / (r.length + 1)),
              ws = r.map((k) => Math.floor(Math.min(1, imgs[k].width) * W)),
              grid = ws.flatMap((w, i) => (i && gap > 15 ? [gap, w] : [w]));
            const row = (one: (k: number, w: number) => string, pr: string) =>
              `<w:tr><w:trPr><w:cantSplit/>${pr}</w:trPr>${r.map((k, i) => (i && gap > 15 ? tc(gap, PARA('SubCaption', '')) : '') + one(k, ws[i])).join('')}</w:tr>`;
            return (
              `<w:tbl><w:tblPr><w:tblW w:w="${grid.reduce((a, b) => a + b, 0)}" w:type="dxa"/><w:jc w:val="center"/>${NOBORDER}<w:tblLayout w:type="fixed"/>${ZEROMAR}</w:tblPr><w:tblGrid>${grid.map((w) => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>` +
              row(
                (k, w) =>
                  tc(
                    w,
                    cell
                      ? PARA(
                          'Figure',
                          imgs[k].asset ? inlineImage(imgs[k].asset, w - 60, Math.max(200, high - 60)) : '',
                          '<w:spacing w:before="0" w:after="0"/>',
                        )
                      : PARA('Figure', inlineImage(imgs[k].asset, w - 60)),
                    cell ? `${line}<w:vAlign w:val="center"/>` : '<w:vAlign w:val="bottom"/>',
                  ),
                cell ? `<w:trHeight w:val="${high}" w:hRule="atLeast"/>` : '',
              ) +
              row((k, w) => tc(w, PARA('SubCaption', mixed(`(${letter(k)}) ${imgs[k].sub}`.trim()))), '') +
              '</w:tbl>'
            );
          })
          .join(GAP(2, true)) + GAP(2, true);
    } else body = PARA('Figure', run('[figure]', '<w:highlight w:val="yellow"/>'));
    body += PARA(
      'FigureCaption',
      seqLabel(n.attrs.id, book ? 'Figure ' : 'Fig. ', 'SEQ Figure \\* ARABIC', t?.num ?? '?', book ? '<w:b/>' : '') +
        run(book ? '\u2003' : '.  ') +
        inline(n.firstChild!),
    );
    return wide && !flat ? floating(body) : body;
  }
  function table(n: PMNode): string {
    // Rows that were added and then went with the whole table are in neither version. Word would keep them as empty rows.
    if (n.attrs.tc?.kind === 'del') {
      const keep: PMNode[] = [];
      let plain = true;
      n.child(1).forEach((r) => {
        if (r.attrs.tc?.kind !== 'ins') keep.push(r);
        r.forEach((c) => {
          if (c.attrs.rowspan > 1) plain = false;
        });
      });
      if (plain && keep.length && keep.length < n.child(1).childCount)
        n = n.copy(Fragment.fromArray([n.child(0), n.child(1).copy(Fragment.fromArray(keep))]));
    }
    const wide = n.attrs.wide as boolean,
      W = wide ? FULL : COL;
    const t = targets.get(n.attrs.id);
    const look = n.attrs.look as string,
      size = n.attrs.size as number;
    const g = layoutTable(n.child(1), W / 20, size, n.attrs.fit);
    let widths = (g.widths ?? g.natural).map((w, c) =>
      Math.round((w * (g.cells.some((x) => x.cs === 1 && x.col === c && hasMath(x.node)) ? 1.3 : 1) + 2 * g.sep) * 20),
    ); // Word's equation font is wider than LaTeX's
    const total = widths.reduce((a, b) => a + b, 0);
    if (total > W) widths = widths.map((w) => Math.floor((w * W) / total));
    const line = (b: string, sz: number) => `<w:${b} w:val="single" w:sz="${sz}" w:space="0" w:color="auto"/>`;
    const dbl = (b: string) => `<w:${b} w:val="double" w:sz="4" w:space="0" w:color="auto"/>`;
    const set =
      {
        three: [line('top', 8), line('bottom', 8)],
        shaded: [line('top', 8), line('bottom', 8)],
        double: [dbl('top'), dbl('bottom')],
        plain: [],
        rows: [line('top', 4), line('bottom', 4), line('insideH', 4)],
        grid: ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map((b) => line(b, 4)),
      }[look] ?? [];
    const borders = set.length ? `<w:tblBorders>${set.join('')}</w:tblBorders>` : NOBORDER;
    const underHead = ['three', 'shaded', 'double'].includes(look);
    const szx = size === 8 ? '' : `<w:sz w:val="${Math.round(size * 2)}"/>`;
    let rows = '';
    for (let r = 0; r < g.rows; r++) {
      let cells = '';
      for (let c = 0; c < g.cols;) {
        const x = g.cells.find((y) => r >= y.row && r < y.row + y.rs && c >= y.col && c < y.col + y.cs);
        const cs = x?.cs ?? 1;
        const w = widths.slice(c, c + cs).reduce((a, b) => a + b, 0);
        const first = x?.row === r;
        const lastHead =
          underHead &&
          g.headerRows > 0 &&
          (x ? x.row + x.rs : r + 1) === g.headerRows &&
          (x ? r === x.row + x.rs - 1 : true);
        const pad = x && g.pads.get(x.node);
        const fig = (t: string) =>
          t
            .replace(/[\d%]/g, '\u2007')
            .replace(/[.,]/g, '\u2008')
            .replace(/[+−–±-]/g, '\u2002');
        let body = '';
        if (x && first)
          x.node.forEach((p) => {
            const bold = x.header && !p.firstChild?.marks.some((m) => m.type.name === 'strong') ? '<w:b/>' : '';
            const text = inline(p, bold + szx);
            body += markChange(
              PARA(
                'TableText',
                pad && text ? run(fig(pad[0]), szx) + text + run(fig(pad[1]), szx) : text,
                `<w:jc w:val="${x.align === 'decimal' ? 'center' : x.align}"/>`,
              ),
              p === x.node.lastChild ? null : p.attrs.tc,
            );
          });
        cells += `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/>${cs > 1 ? `<w:gridSpan w:val="${cs}"/>` : ''}${x && x.rs > 1 ? `<w:vMerge${first ? ' w:val="restart"' : ''}/>` : ''}${lastHead ? `<w:tcBorders>${line('bottom', 4)}</w:tcBorders>` : ''}${look === 'shaded' && r < g.headerRows ? '<w:shd w:val="clear" w:color="auto" w:fill="E0E0E0"/>' : ''}<w:vAlign w:val="center"/></w:tcPr>${body || PARA('TableText', '')}</w:tc>`;
        c += cs;
      }
      rows += `<w:tr><w:trPr><w:cantSplit/>${r < g.headerRows ? '<w:tblHeader/>' : ''}<w:jc w:val="center"/>${rowMark(n.child(1).child(r).attrs.tc)}</w:trPr>${cells}</w:tr>`;
    }
    const caps = '<w:caps/>';
    const cap = book
      ? PARA(
          'TableTitle',
          seqLabel(n.attrs.id, 'Table ', 'SEQ Table \\* ARABIC', t?.num ?? '?', '<w:b/>') +
            run('\u2003') +
            inline(n.firstChild!),
        )
      : PARA(
          'TableTitle',
          seqLabel(n.attrs.id, 'Table ', 'SEQ Table \\* ROMAN', t?.num ?? '?', caps) +
            (n.firstChild!.content.size ? '<w:r><w:br/></w:r>' + inline(n.firstChild!, '<w:smallCaps/>') : ''),
        );
    const body =
      cap +
      `<w:tbl><w:tblPr><w:tblW w:w="${widths.reduce((a, b) => a + b, 0)}" w:type="dxa"/><w:jc w:val="center"/>${borders}<w:tblLayout w:type="fixed"/><w:tblCellMar><w:left w:w="${Math.round(g.sep * 14)}" w:type="dxa"/><w:right w:w="${Math.round(g.sep * 14)}" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${widths.map((w) => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>${rows}</w:tbl>`;
    return wide && !flat ? floating(body + GAP(2)) : body + GAP(10);
  }
  /** Two columns without lines. It runs on over columns and pages, as text does. */
  function nomen(n: PMNode): string {
    const t = n.child(0),
      size = (c: PMNode) => symbolLen(c.children) * (hasMath(c) ? 6.8 : 5.4) + 10,
      w0 = Math.round(
        Math.min(COL * 0.4, 20 * Math.max(30, ...t.children.filter((r) => !isGroup(r)).map((r) => size(r.child(0))))),
      ),
      w = [w0, COL - w0];
    const tc = (width: number, c: PMNode, span = '', it = '', keep = '') =>
      `<w:tc><w:tcPr><w:tcW w:w="${width}" w:type="dxa"/>${span}</w:tcPr>${c.children.map((p) => markChange(PARA('Nomenclature', inline(p, it), keep), p === c.lastChild ? null : p.attrs.tc)).join('')}</w:tc>`;
    const rows = t.children
      .map(
        (r) =>
          `<w:tr><w:trPr><w:cantSplit/>${rowMark(r.attrs.tc)}</w:trPr>${isGroup(r) ? tc(COL, r.child(0), '<w:gridSpan w:val="2"/>', '<w:i/>', '<w:keepNext/><w:spacing w:before="60" w:after="20"/>') : tc(w[0], r.child(0)) + tc(w[1], r.child(1))}</w:tr>`,
      )
      .join('');
    return `<w:tbl><w:tblPr><w:tblW w:w="${COL}" w:type="dxa"/>${NOBORDER}<w:tblLayout w:type="fixed"/>${ZEROMAR}</w:tblPr><w:tblGrid><w:gridCol w:w="${w[0]}"/><w:gridCol w:w="${w[1]}"/></w:tblGrid>${rows}</w:tbl>${GAP(2)}`;
  }
  function equation(n: PMNode, avail = COL): string {
    const m = math(n.attrs.latex, true);
    if (!m && !n.attrs.numbered) return '';
    const para = `<m:oMathPara><m:oMathParaPr><m:jc m:val="center"/></m:oMathParaPr>${m || '<m:oMath/>'}</m:oMathPara>`;
    if (!n.attrs.numbered) return PARA('Equation', para);
    const side = book ? 900 : 480,
      mid = avail - 2 * side;
    const t = targets.get(n.attrs.id);
    const nm = mark(n.attrs.id);
    const cell = (w: number, c: string) =>
      `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/><w:vAlign w:val="center"/></w:tcPr>${c}</w:tc>`;
    return `<w:tbl><w:tblPr><w:tblW w:w="${avail}" w:type="dxa"/>${avail === COL ? '' : `<w:tblInd w:w="${COL - avail}" w:type="dxa"/>`}${NOBORDER}<w:tblLayout w:type="fixed"/>${ZEROMAR}</w:tblPr><w:tblGrid><w:gridCol w:w="${side}"/><w:gridCol w:w="${mid}"/><w:gridCol w:w="${side}"/></w:tblGrid><w:tr><w:trPr><w:cantSplit/></w:trPr>${cell(side, PARA('Equation', ''))}${cell(mid, PARA('Equation', para))}${cell(side, PARA('Equation', bookmark(nm, run('(') + bookmark(nm + 'n', book ? byChapter('SEQ Equation \\* ARABIC', t?.num ?? '?') : field('SEQ Equation \\* ARABIC', t?.num ?? '?')) + run(')')), '<w:jc w:val="right"/>'))}</w:tr></w:tbl>${GAP(2)}`;
  }
  let listId = 10;
  const listNums: string[] = [];
  function list(n: PMNode, depth: number): string {
    const id = listId++;
    listNums.push(
      `<w:num w:numId="${id}"><w:abstractNumId w:val="${n.type.name === 'bullet_list' ? 3 : 4}"/>${Array.from({ length: 3 }, (_, l) => `<w:lvlOverride w:ilvl="${l}"><w:startOverride w:val="1"/></w:lvlOverride>`).join('')}</w:num>`,
    );
    const ilvl = Math.min(depth, 2);
    let out = '';
    n.forEach((li) =>
      li.forEach((c, _o, i) => {
        if (c.type.name === 'paragraph')
          out += markChange(
            PARA(
              'ListParagraph',
              inline(c),
              i === 0
                ? `<w:numPr><w:ilvl w:val="${ilvl}"/><w:numId w:val="${id}"/></w:numPr>`
                : `<w:ind w:left="${360 * (ilvl + 1)}" w:firstLine="0"/>`,
            ),
            c.attrs.tc,
          );
        else if (c.type.name === 'equation') out += equation(c, COL - 360 * (ilvl + 1));
        else out += list(c, depth + 1);
      }),
    );
    return out;
  }

  const HF0 = ['first', 'default', 'even'];
  const child = (i: number) => doc.child(i);
  const body: string[] = [];
  body.push(PARA('Title', inline(child(0))));
  if (!book) body.push(PARA('Authors', inline(child(1))));
  const tw = (pt: number) => Math.round(pt * 20);
  const refs =
    ['first', 'default', 'even'].map((k) => `<w:headerReference w:type="${k}" r:id="rIdHdr_${k}"/>`).join('') +
    ['first', 'default', 'even'].map((k) => `<w:footerReference w:type="${k}" r:id="rIdFtr_${k}"/>`).join('');
  const vert = (sheet.h - sheet.text) / 2,
    side = Math.floor((tw(sheet.w) - FULL) / 2);
  // The first page keeps its own header because the title section, and only that one, has a title page.
  const sect = (cols: number, type = '') =>
    `<w:sectPr>${cols > 1 ? refs.replace(/<w:\w+Reference w:type="first"[^>]*>/g, '') : refs}${type}<w:pgSz w:w="${tw(sheet.w)}" w:h="${tw(sheet.h)}"/><w:pgMar w:top="${tw(vert)}" w:right="${side}" w:bottom="${tw(vert)}" w:left="${side}" w:header="432" w:footer="432" w:gutter="0"/><w:cols ${cols > 1 ? `w:num="${cols}" ` : ''}w:space="288"/>${cols > 1 ? '' : '<w:titlePg/>'}</w:sectPr>`;
  if (!book)
    body.push(
      `<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="120" w:lineRule="exact"/>${sect(1)}</w:pPr></w:p>`,
    );
  let thanks = '';
  {
    const ps = child(2).children.filter((p) => p.content.size && !(book && isPlaceholder(p))); // Short ones stay together at the foot of one column.
    ps.forEach((p, i) => {
      thanks += PARA(
        'FootnoteText',
        inline(p),
        `${ps.length < 5 && i < ps.length - 1 ? '<w:keepNext/>' : ''}<w:keepLines/>`,
      );
    });
  }
  const thanksRef = thanks ? note(thanks, true) : '';
  const lead = (word: string, n: PMNode, style: string, before = '') =>
    PARA(style, before + run(word, style === 'Abstract' ? '<w:i/>' : '<w:i/>') + run('—') + inline(n));
  if (!book && child(3).content.size) body.push(lead('Abstract', child(3), 'Abstract', thanksRef));
  if (!book && child(4).content.size)
    body.push(lead('Index Terms', child(4), 'IndexTerms', child(3).content.size ? '' : thanksRef));

  // A book: a section for every part and chapter, so that notes start again and a chapter opens on a new page without a running head.
  let bios = false,
    main = false,
    started = false,
    byName = false,
    open = false,
    inToc = false;
  const bookSect = (o: { cols?: number; type?: string; plain?: boolean } = {}) => {
    const s = `<w:sectPr>${o.plain ? '' : ['first', inToc ? 'toc' : byName ? 'section' : 'default', inToc ? 'toceven' : 'even'].map((k, i) => `<w:headerReference w:type="${HF0[i]}" r:id="rIdHdr_${k}"/>`).join('') + HF0.map((k) => `<w:footerReference w:type="${k}" r:id="rIdFtr_${k}"/>`).join('')}<w:footnotePr><w:numRestart w:val="eachSect"/></w:footnotePr><w:type w:val="${o.type ?? 'nextPage'}"/><w:pgSz w:w="${tw(sheet.w)}" w:h="${tw(sheet.h)}"/><w:pgMar w:top="${tw((sheet.h - 576) / 2)}" w:right="${side}" w:bottom="${tw((sheet.h - 576) / 2)}" w:left="${side}" w:header="1440" w:footer="1440" w:gutter="0"/><w:pgNumType w:fmt="${main ? 'decimal' : 'lowerRoman'}"${main && !started ? ' w:start="1"' : ''}/><w:cols ${o.cols ? `w:num="${o.cols}" ` : ''}w:space="288"/>${o.type ? '' : '<w:titlePg/>'}</w:sectPr>`;
    inToc = false;
    if (main) started = true;
    return s;
  };
  const endSect = (o: { cols?: number; type?: string; plain?: boolean } = {}) =>
    body.push(
      `<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/>${bookSect(o)}</w:pPr></w:p>`,
    );
  const items = new Map<string, PMNode>();
  if (book)
    doc.forEach((n) => {
      if (n.type.name === 'bibliography') n.forEach((b) => items.set(b.attrs.id, b));
    });
  /** From [100] on the numbers of a list need more room than the style gives them. */
  const refIndent = (n: number) => {
    if (n < 100) return '';
    const w = Math.ceil(20 * ((String(n).length / 2 + 0.67) * (book ? 9 : 8) + 5));
    return `<w:ind w:left="${w}" w:hanging="${w}"/>`;
  };
  /** What stands at the end of a chapter: its references. */
  const endChapter = () => {
    const ids = num.refs![chap]?.ids ?? [];
    if (!open || !ids.length) return;
    const id = listId++;
    listNums.push(
      `<w:num w:numId="${id}"><w:abstractNumId w:val="2"/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="1"/></w:lvlOverride></w:num>`,
    );
    body.push(PARA('ReferenceHead', bookmark(mark(`list@${chap}`), run('References'))));
    for (const r of ids)
      body.push(
        PARA(
          'References',
          bookmark(refMark(r), inline(items.get(r)!)),
          `<w:numPr><w:ilvl w:val="0"/><w:numId w:val="${id}"/></w:numPr>${refIndent(ids.length)}`,
        ),
      );
    open = false;
  };
  /** A field that Word fills in itself; the lines shown until then come from here. */
  const filled = (code: string, lines: string[]) => {
    const b = `<w:r><w:fldChar w:fldCharType="begin" w:dirty="true"/></w:r><w:r><w:instrText xml:space="preserve"> ${code} </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r>`,
      e = '<w:r><w:fldChar w:fldCharType="end"/></w:r>';
    if (!lines.length) lines = [PARA('Text', '')];
    lines[0] = lines[0].replace('</w:pPr>', () => '</w:pPr>' + b);
    lines.push(PARA('Text', e));
    return lines.join('');
  };
  const writers = doc.children.filter(
      (x) => x.type.name === 'biography' && (x.textContent.trim() || x.attrs.photo),
    ).length,
    aboutHead = writers > 1 ? 'About the Authors' : 'About the Author';
  const plainHead = (t: string, id: string) =>
    PARA('Heading1', bookmark(mark(id), run(t)), '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="0"/></w:numPr>');
  const plainInline = (n: PMNode) => {
    const a: PMNode[] = [];
    n.forEach((c) => {
      if (c.type.name !== 'index_mark' && c.type.name !== 'footnote') a.push(c);
    });
    return a;
  };
  let contents: (() => void) | null = null;
  if (book) {
    body.push(PARA('Authors', inline(child(1)) + thanksRef));
    endSect({ plain: true });
    // Everything the contents list has after Word updates it, since its quick update renews only the page numbers.
    const lines: string[] = [],
      line = (lv: number, name: string, text: string, at: string) => {
        inContents.add(name);
        lines.push(
          PARA(
            `TOC${lv}`,
            `<w:hyperlink w:anchor="${tocName(name)}">${text}<w:r><w:tab/></w:r>${field(`PAGEREF ${tocName(name)} \\h`, printed.get(at) ?? ' ')}</w:hyperlink>`,
          ),
        );
      };
    let r = 0;
    const refsLine = () => {
      if (r > 0 && num.refs![r].ids.length) line(2, mark(`list@${r}`), run('References'), `list@${r}`);
    };
    for (const [pos, label] of num.headings) {
      const n = doc.nodeAt(pos)!,
        lv = n.attrs.level as number;
      if (lv === 1) {
        refsLine();
        r = num.refs!.findIndex((x) => x.from === pos);
      }
      if (lv <= 3)
        line(
          lv,
          mark(n.attrs.id || `h${pos}`),
          run(`${label.trim()}${label.trim() ? ' ' : ''}`) + inline(n.type.create(n.attrs, plainInline(n))),
          String(pos),
        );
    }
    refsLine();
    if (writers) line(1, mark('about@'), run(aboutHead), 'about@');
    if (indexLines(doc).length) line(1, mark('index@'), run('Index'), 'index@');
    // Word lists every paragraph in a heading style, so this one has a style of its own, and its pages a running head without STYLEREF.
    contents = () => {
      inToc = true;
      body.push(PARA('TOCHeading', run('Contents')));
      body.push(filled('TOC \\o "1-3" \\h \\z \\u', lines));
      contents = null;
    };
    // A dedication or the like comes before the contents, on a page of its own.
    const k = doc.children.findIndex(
      (n) => (n.type.name === 'heading' && n.attrs.level === 1) || n.type.name === 'bibliography',
    );
    if (
      doc.child(k).type.name !== 'heading' ||
      !doc.children.slice(5, k).some((n) => n.type.name !== 'paragraph' || n.content.size)
    )
      contents();
  }

  const capAt = dropCapPos(doc);
  let inApp = false;
  const whole = (xml: string, n: PMNode) =>
    n.attrs.tc
      ? track(
          xml.replace(/<w:(ins|del) [^>]*\/>/g, '').replace(/<w:(ins|del) [^>]*>([\s\S]*?)<\/w:\1>/g, '$2'),
          n.attrs.tc,
          true,
        )
      : xml;
  let prev: PMNode | null = null;
  // LaTeX never sets a two-column float on the page where it is called, so none may land above the title. The first page is
  // filled by estimate; wide floats wait until the text is past it.
  const rough = (n: PMNode, per = 54): number => Math.ceil(Math.max(1, n.textContent.length + 6 * n.childCount) / per);
  const pic = (a: string, w: number) => {
    const x = asset(a);
    return x ? (w * x.h) / x.w / 12 : 8;
  };
  const picLines = (n: PMNode, w: number) => {
    const im = n.attrs.images as FigImage[],
      cell = gridOf(n);
    if (cell) return rowsOf(im).length * ((cell * w) / 12 + 1);
    return im.reduce((a, x) => a + pic(x.asset, w * x.width) * Math.min(1, x.width), 0);
  };
  const linesOf = (n: PMNode): number => {
    switch (n.type.name) {
      case 'heading':
        return 2.4;
      case 'paragraph':
        return rough(n) * (n.attrs.line && !/pt$/.test(n.attrs.line) ? Number(n.attrs.line) : 1) * setup.line;
      case 'equation':
        return 2 + 2 * (1 + (String(n.attrs.latex).match(/\\\\/g) ?? []).length);
      case 'figure':
        return n.attrs.wide ? 0 : picLines(n, 252) + 2 + rough(n.firstChild!, 68);
      case 'table_block':
        return n.attrs.wide ? 0 : 4 + n.child(1).childCount;
      case 'nomenclature':
        return n.child(0).children.reduce((a, r) => a + rough(r.lastChild!, 42), 0);
      case 'raw_block':
        return raws.get(n)?.wide ? 0 : (raws.get(n)?.h ?? 12 * String(n.attrs.latex).split('\n').length) / 12 + 1;
      case 'bullet_list':
      case 'ordered_list': {
        let s = 0;
        n.descendants((x) => {
          if (x.isTextblock) s += rough(x, 50);
          return !x.isTextblock;
        });
        return s;
      }
      default:
        return 1;
    }
  };
  let used = 0;
  {
    const per = (n: PMNode, w: number, h: number) => rough(n, w) * h;
    used =
      2 * (per(child(0), 46, 2.3) + per(child(1), 90, 1.2) + 2) + per(child(3), 60, 0.84) + per(child(4), 60, 0.84) + 1;
    child(2).forEach((p) => {
      used += rough(p, 68) * 0.8;
    });
  }
  const full = 2 * (sheet.text / 12) * 1.04;
  const late: [PMNode, () => string][] = [];
  const isWide = (n: PMNode) =>
    (!book && (n.type.name === 'figure' || n.type.name === 'table_block') && n.attrs.wide) ||
    (n.type.name === 'raw_block' && !!raws.get(n)?.wide);
  // The top and the bottom of a page take turns. Floats for the same spot need a page of text or more between them, or Word sets one over the other.
  const spot: [number, number] = [-1e9, -1e9];
  const tall = (n: PMNode) =>
    n.type.name === 'figure'
      ? picLines(n, 516) + 2 + rough(n.firstChild!, 140)
      : n.type.name === 'table_block'
        ? 5 + n.child(1).childCount
        : (raws.get(n)?.h ?? 100) / 12 + 1;
  const high: [number, number] = [0, 0];
  const flush = () => {
    while (late.length && used > full) {
      const [n, make] = late[0],
        h = 2 * tall(n),
        k = floats % 2,
        page = full * 1.08;
      if (used - spot[k] <= page || (used - spot[1 - k] <= page && high[1 - k] + h > full * 0.85)) return;
      late.shift();
      spot[k] = used;
      high[k] = h;
      used += h;
      body.push(whole(make(), n));
    }
  };
  const endPart = (sect: string) =>
    `<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="120" w:lineRule="exact"/>${sect}</w:pPr></w:p>`;
  const place = (n: PMNode, make: () => string) => {
    const here = setup.floats === 'here';
    if (isWide(n) && here && !book) {
      // A part of the paper with one column. The text before it is shared out over both columns, as on the other pages.
      body.push(
        endPart(sect(2, '<w:type w:val="continuous"/>')),
        whole(make(), n),
        endPart(sect(1, '<w:type w:val="continuous"/>').replace('<w:titlePg/>', '')),
      );
    } else if (isWide(n) && !here) {
      late.push([n, make]);
      flush();
    } else body.push(whole(make(), n));
  };
  doc.forEach((n, pos, i) => {
    if (i < 5) return;
    if (prev?.type.name !== 'heading') flush();
    used += linesOf(n);
    switch (n.type.name) {
      case 'heading': {
        if (book && n.attrs.level === 1) {
          endChapter();
          if (contents) {
            endSect({ plain: true });
            contents();
          }
          endSect();
          if (n.attrs.style !== 'star') main = true;
          chap = num.refs!.findIndex((r) => r.from === pos);
          citing = citesAt(num, pos + 1);
          open = true;
          if (n.attrs.style === 'part') {
            byName = false;
            body.push(markChange(PARA('PartTitle', bookmark(mark(n.attrs.id || `h${pos}`), inline(n))), n.attrs.tc));
            break;
          }
          starred = n.attrs.style === 'star';
          counted.clear();
          if (!starred) for (const k of Object.keys(last)) last[k] = 0;
          // The running head of odd pages is the section, where one starts soon enough to be this chapter's own.
          byName = false;
          for (let j = i + 1, text = 0; j < doc.childCount && text < 1800; j++) {
            const x = doc.child(j);
            if (x.type.name === 'heading') {
              byName = x.attrs.level === 2;
              break;
            }
            if (x.type.name === 'bibliography') break;
            text += x.textContent.length + (x.isTextblock ? 0 : x.type.name === 'equation' ? 200 : 500);
          }
        }
        const inner = bookmark(mark(n.attrs.id || `h${pos}`), inline(n));
        const lv = n.attrs.level,
          st = book && lv > 1 && !num.headings.get(pos) ? 'star' : n.attrs.style;
        if (st === 'appendix') inApp = true;
        else if (st === 'num' && lv === 1 && !book) inApp = false;
        const np = (l: number, id: number) => `<w:numPr><w:ilvl w:val="${l}"/><w:numId w:val="${id}"/></w:numPr>`;
        const ppr =
          st === 'star'
            ? np(0, 0) + (lv > 1 ? '<w:ind w:left="0" w:firstLine="0"/>' : '')
            : inApp
              ? np(lv - 1, 3) + (st === 'appendix' && !book ? '<w:rPr><w:smallCaps/></w:rPr>' : '')
              : '';
        const next = i + 1 < doc.childCount ? doc.child(i + 1) : null;
        // IEEE runs small headings into their paragraph; Word does it with a hidden "style separator" mark.
        if (
          !book &&
          lv > 2 &&
          st === 'num' &&
          !n.attrs.tc &&
          next?.type.name === 'paragraph' &&
          next.content.size &&
          !next.attrs.tc &&
          !hasFormat(next)
        ) {
          body.push(
            PARA(
              `Heading${lv}`,
              inner + run(/[.:?!]$/.test(n.textContent) ? ' ' : ': '),
              ppr + '<w:rPr><w:vanish/><w:specVanish/></w:rPr>',
            ),
          );
          break;
        }
        body.push(
          markChange(
            PARA(`Heading${lv}`, (st === 'appendix' && !book ? '<w:r><w:br/></w:r>' : '') + inner, ppr),
            n.attrs.tc,
          ),
        );
        break;
      }
      case 'paragraph': {
        if (isSpare(doc, i)) break;
        const cap = pos === capAt ? dropCapOf(n) : null;
        const f = n.attrs;
        let xml: string;
        const spacing = [
          f.before != null && `w:before="${tw(f.before)}"`,
          f.after != null && `w:after="${tw(f.after)}"`,
          f.line &&
            (/pt$/.test(f.line)
              ? `w:line="${tw(parseFloat(f.line))}" w:lineRule="exact"`
              : `w:line="${Math.round(252 * Number(f.line))}" w:lineRule="auto"`),
        ]
          .filter(Boolean)
          .join(' ');
        const flush =
          isContinuation(prev, n) ||
          (book && prev?.type.name === 'heading') ||
          cap ||
          f.align === 'center' ||
          f.align === 'right';
        const ind = f.indent != null ? tw(f.indent) : flush ? 0 : null;
        // A first paragraph of one line leaves room for the second line of its large letter.
        const lone =
            cap && f.after == null && n.content.size < 46 && !n.textContent.includes('\n') ? 'w:after="240"' : '',
          gap = [hasFormat(n) ? spacing : '', lone].filter(Boolean).join(' ');
        const fmt =
          (gap ? `<w:spacing ${gap}/>` : '') +
          (ind != null ? `<w:ind w:firstLine="${ind}"/>` : '') +
          (f.align ? `<w:jc w:val="${f.align === 'justify' ? 'both' : f.align}"/>` : '');
        if (cap) {
          const mk = n.firstChild!.marks.find((m) => m.type.name === 'ins');
          const let1 = run(cap.letter, '<w:b/><w:position w:val="-3"/><w:sz w:val="56"/>');
          const word = run(cap.upper ? cap.rest.toUpperCase() : cap.rest);
          const t = (x: string) => (mk ? track(x, { kind: 'ins', author: mk.attrs.author, date: mk.attrs.date }) : x);
          body.push(
            `<w:p><w:pPr><w:pStyle w:val="Text"/><w:keepNext/><w:framePr w:dropCap="drop" w:lines="2" w:wrap="around" w:vAnchor="text" w:hAnchor="text"/><w:spacing w:line="480" w:lineRule="exact"/><w:ind w:firstLine="0"/></w:pPr>${t(let1)}</w:p>`,
          );
          xml = PARA('Text', t(word) + inline(n.cut(1 + cap.rest.length)), fmt);
        } else xml = PARA('Text', inline(n), fmt);
        body.push(markChange(xml, f.tc));
        break;
      }
      case 'equation':
        body.push(whole(equation(n), n));
        break;
      case 'figure':
        place(n, () => figure(n));
        break;
      case 'table_block':
        place(n, () => table(n));
        break;
      case 'nomenclature':
        body.push(whole(nomen(n), n));
        break;
      case 'bullet_list':
      case 'ordered_list':
        body.push(list(n, 0));
        break;
      case 'raw_block':
        if (/^\s*(\\(clearpage|cleardoublepage|newpage|pagebreak)\b(\[\d\])?\s*)+$/.test(n.attrs.latex)) {
          body.push(PARA('Text', `<w:r><w:br w:type="${/clear/.test(n.attrs.latex) ? 'page' : 'column'}"/></w:r>`));
          break;
        }
        if (
          /^\s*(\\(vspace|enlargethispage)\*?\s*\{[^{}]*\}\s*|\\(vfill|(small|med|big)skip|balance|nopagebreak(\[\d\])?)(?![a-zA-Z])\s*)+$/.test(
            n.attrs.latex,
          )
        )
          break; // room for LaTeX's own pages
        if (raws.has(n)) {
          const r = raws.get(n)!;
          place(n, () => rawPicture(n, r));
          break;
        }
        warnings.push(
          `LaTeX block not converted, left as highlighted text: ${n.attrs.latex.slice(0, 60).replace(/\s+/g, ' ')}…`,
        );
        body.push(
          PARA(
            'Text',
            n.attrs.latex
              .split('\n')
              .map((l: string) => run(l, '<w:highlight w:val="yellow"/>'))
              .join('<w:r><w:br/></w:r>'),
            '<w:ind w:firstLine="0"/><w:jc w:val="left"/>',
          ),
        );
        break;
      case 'bibliography':
        if (book) {
          endChapter();
          const left = [...items].filter(([id]) => !num.refs!.some((r) => r.ids.includes(id))).length;
          if (left) warnings.push(`${left} reference${left > 1 ? 's are' : ' is'} cited in no chapter and left out.`);
          break;
        }
        if (n.childCount) body.push(PARA('ReferenceHead', run('References')));
        n.forEach((b) => {
          flush();
          used += rough(b, 62) * 0.8;
          body.push(PARA('References', bookmark(mark(b.attrs.id), inline(b)), refIndent(n.childCount)));
        });
        break;
      case 'biography': {
        if (book) {
          if (!n.textContent.trim() && !n.attrs.photo) break;
          if (prev?.type.name !== 'biography' || !bios) {
            bios = true;
            endSect();
            byName = false;
            body.push(plainHead(aboutHead, 'about@'));
          }
        }
        const ph = n.attrs.photo ? image(n.attrs.photo, 1440, 1800) : null;
        let pic = '';
        if (ph) {
          const [ext, rest] = ph.xml.split('|');
          pic = `<w:r><w:drawing><wp:anchor distT="0" distB="45720" distL="0" distR="114300" simplePos="0" relativeHeight="${251658240 + pos}" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="0"><wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="column"><wp:align>left</wp:align></wp:positionH><wp:positionV relativeFrom="paragraph"><wp:posOffset>0</wp:posOffset></wp:positionV>${ext}<wp:effectExtent l="0" t="0" r="0" b="0"/><wp:wrapSquare wrapText="bothSides"/>${rest}</wp:anchor></w:drawing></w:r>`;
        }
        body.push(PARA('Biography', pic + inline(n.child(0), '<w:b/>') + run(' ') + inline(n.child(1))));
        break;
      }
    }
    prev = n;
  });

  // A paper that ends on its first page: what is left goes below the text, across the page.
  let tailSect = book ? '' : sect(2, '<w:type w:val="continuous"/>');
  if (book) {
    endChapter();
    const ix = indexLines(doc);
    if (ix.length) {
      endSect();
      byName = false;
      body.push(plainHead('Index', 'index@'));
      endSect();
      const lines: string[] = [];
      let was = '';
      const on = (marks: number[]) =>
        [...new Set(marks.flatMap((k) => printed.get(`ix:${k}`) ?? []))].map((x) => `, ${x}`).join('');
      for (const l of ix) {
        const a = initialOf(l.term);
        if (was && a !== was) lines.push(PARA('Index1', ''));
        was = a;
        lines.push(PARA('Index1', run(l.term + on(l.marks))));
        for (const s of l.subs) lines.push(PARA('Index2', run(s.term + on(s.marks))));
      }
      body.push(filled('INDEX \\e ", " \\z "1033"', lines));
    }
    tailSect = bookSect(ix.length ? { cols: 2, type: 'continuous' } : {});
  }
  if (late.length) {
    flat = true;
    body.push(endPart(tailSect));
    for (const [n, make] of late) body.push(whole(make(), n));
    tailSect = sect(1, '<w:type w:val="continuous"/>').replace('<w:titlePg/>', '');
  }

  const root = (tag: string, inner: string) =>
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:${tag} ${NS}>${inner}</w:${tag}>`;
  /** Headers that only a book has: chapters headed by section, and the contents list. */
  const BOOK_HF = ['section', 'toc', 'toceven'];
  const HF = ['first', 'default', 'even'];
  const pt = pageText(doc);
  const z = new JSZip();
  const date = new Date(Date.UTC(1980, 0, 1)); // fixed, so equal papers give equal files
  const put = (p: string, d: string | Uint8Array) => z.file(p, d, { date, createFolders: false });
  const OD = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
    CT = 'application/vnd.openxmlformats-officedocument.wordprocessingml';
  put(
    '[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="jpg" ContentType="image/jpeg"/><Default Extension="svg" ContentType="image/svg+xml"/><Default Extension="emf" ContentType="image/x-emf"/><Default Extension="wmf" ContentType="image/x-wmf"/><Override PartName="/word/document.xml" ContentType="${CT}.document.main+xml"/>${[
      ['styles', 'styles'],
      ['numbering', 'numbering'],
      ['settings', 'settings'],
      ['footnotes', 'footnotes'],
      ...(book ? BOOK_HF.map((k) => [`header_${k}`, 'header']) : []),
      ...HF.flatMap((k) => [
        [`header_${k}`, 'header'],
        [`footer_${k}`, 'footer'],
      ]),
    ]
      .map(([f, t]) => `<Override PartName="/word/${f}.xml" ContentType="${CT}.${t}+xml"/>`)
      .join(
        '',
      )}<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`,
  );
  put(
    '_rels/.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${OD}/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`,
  );
  put(
    'docProps/core.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${X(child(0).textContent)}</dc:title></cp:coreProperties>`,
  );
  put('word/document.xml', root('document', `<w:body>${body.join('')}${tailSect}</w:body>`));
  put('word/styles.xml', STYLES(setup.look, setup.line));
  put('word/numbering.xml', NUMBERING(listNums.join(''), book));
  put('word/settings.xml', SETTINGS(tcId > 5000 || setup.track));
  const sep = (id: number, t: string) =>
    `<w:footnote w:type="${t}" w:id="${id}"><w:p><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr><w:r><w:${t}/></w:r></w:p></w:footnote>`;
  put(
    'word/footnotes.xml',
    root('footnotes', sep(-1, 'separator') + sep(0, 'continuationSeparator') + footnotes.join('')),
  );
  const TAB = '<w:r><w:tab/></w:r>',
    PG = field('PAGE', '1');
  const headText = { first: pt.first, default: pt.odd, even: pt.even },
    footText = { first: pt.firstFooter, default: pt.footer, even: pt.footer };
  if (book) {
    const text = {
      first: PARA('Header', ''),
      default: PARA('Header', field('STYLEREF 1', '') + TAB + PG),
      section: PARA('Header', field('STYLEREF 2', '') + TAB + PG),
      even: PARA('Header', PG + TAB + field('STYLEREF 1', '')),
      toc: PARA('Header', run('Contents') + TAB + PG),
      toceven: PARA('Header', PG + TAB + run('Contents')),
    };
    for (const [k, x] of Object.entries(text)) put(`word/header_${k}.xml`, root('hdr', x));
    for (const k of HF) put(`word/footer_${k}.xml`, root('ftr', PARA('Footer', k === 'first' ? PG : '')));
    for (const k of BOOK_HF) rels.push(`<Relationship Id="rIdHdr_${k}" Type="${OD}/header" Target="header_${k}.xml"/>`);
  }
  const mirror = !!doc.attrs.running; // else LaTeX sets the paper one-sided, with equal pages
  if (!book)
    for (const k0 of HF as ('first' | 'default' | 'even')[]) {
      const k = mirror || k0 !== 'even' ? k0 : 'default';
      // As in IEEE Transactions: page number outside, so on the left of even pages.
      put(
        `word/header_${k0}.xml`,
        root(
          'hdr',
          PARA(
            'Header',
            pt.pageNum !== 'header'
              ? (k === 'even' ? TAB : '') + run(headText[k])
              : k === 'even'
                ? PG + TAB + run(headText[k])
                : run(headText[k]) + TAB + PG,
          ),
        ),
      );
      put(
        `word/footer_${k0}.xml`,
        root(
          'ftr',
          PARA('Footer', run(footText[k]) + (pt.pageNum === 'footer' ? (footText[k] ? run('\u2003') : '') + PG : '')),
        ),
      );
    }
  put(
    'word/_rels/document.xml.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${['styles', 'numbering', 'settings', 'footnotes'].map((f, i) => `<Relationship Id="rId${i + 1}" Type="${OD}/${f}" Target="${f}.xml"/>`).join('')}${HF.map((k) => `<Relationship Id="rIdHdr_${k}" Type="${OD}/header" Target="header_${k}.xml"/><Relationship Id="rIdFtr_${k}" Type="${OD}/footer" Target="footer_${k}.xml"/>`).join('')}${rels.join('')}</Relationships>`,
  );
  for (const m of media.values()) {
    put(`word/media/${m.file}`, m.data);
    if (m.svg) put(`word/media/${m.file.replace('.png', '.svg')}`, m.svg);
  }
  return { blob: await z.generateAsync({ type: 'uint8array', compression: 'DEFLATE' }), warnings };
}
