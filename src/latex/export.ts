import { rowsOf } from '../model/figures';
import { isPlaceholder } from '../model/journals';
import { Fragment, type Node as PMNode, type Mark } from 'prosemirror-model';
import {
  computeNumbering,
  dropCapOf,
  dropCapPos,
  isContinuation,
  isSpare,
  rawFloats,
  type Numbering,
} from '../model/numbering';
import { escapeText, mathToTex } from './chars';
import { cleanMath, wrapAlign } from './mathsrc';
import { layoutTable, type Grid } from './tableLayout';
import { prelude, documentClass } from './prelude';
import { BOOK, isBook, layoutOf } from '../model/layout';
import { printIndex } from './book';
import { isGroup, symbolLen } from '../model/nomen';
import { keptText, leftOut } from '../model/final';
import { COPY, type Change, type FigImage } from '../model/schema';

/** Outermost first. Marks that must break across lines come last. */
const ORDER = [
  'strong',
  'em',
  'sup',
  'sub',
  'code',
  'sans',
  'smallcaps',
  'color',
  'revised',
  'size',
  'ins',
  'del',
  'underline',
  'strike',
  'allcaps',
];
const LEAF = new Set(['ins', 'del', 'underline', 'strike', 'allcaps']);

/** Characters that LaTeX would act on cannot stay in a key. */
const citeKey = (k: string) => k.replace(/[\\{}%#~^$&,\s]+/g, '-');

export interface LatexResult {
  tex: string;
  unsupported: string[];
  /** Top-level node positions by output line. */ lines: [number, number][];
  /** The LaTeX of each top-level node, by position. */ parts: [number, string][];
}
export interface LatexOptions {
  numbering?: Numbering;
  /** Blocks replaced by a marked box, because LaTeX rejected them. */ skip?: Set<number>;
  /** Show the paper with all tracked changes accepted. */ final?: boolean;
  /** Only this part of a book, from one position to another, on these pages. */ only?: {
    from: number;
    to: number;
    page: number;
  };
  /** Numbers of labels in LaTeX code of other chapters, known from the last whole build. */ labels?: Map<
    string,
    string
  >;
  /** Report the page of every chapter in the log: its number, and how many sheets come before it. */ trace?: boolean;
}

export function toLatex(doc: PMNode, opts: LatexOptions = {}): LatexResult {
  const bad = new Set<string>();
  const num = opts.numbering ?? computeNumbering(doc, opts.final),
    { targets } = num;
  const setup = layoutOf(doc);
  const book = isBook(doc),
    COLUMN = book ? BOOK.w : 252,
    PAGE = book ? BOOK.w : 516;
  let refNo = 0,
    ixNo = 0,
    ixLate: string[] | null = null;
  const outside = new Set<string>();
  const inside = (id: string) => {
    const t = targets.get(id);
    if (t && opts.only && (t.pos < opts.only.from || t.pos >= opts.only.to)) outside.add(id);
    return id;
  };
  /** What a reference into another chapter prints. Only LaTeX knows the number of a theorem or of an equation in LaTeX code. */
  const numOf = (id: string) => {
    const t = targets.get(id)!;
    return t.raw && t.kind === 'sec' ? (opts.labels?.get(id) ?? '??') : t.num;
  };
  /** In a book each chapter lists its own references, so a key says which list it means. */
  const key = (id: string) => (book ? `ch${refNo}@${citeKey(id)}` : citeKey(id));
  const esc = (s: string) => escapeText(s, bad);
  // With all changes taken over, a figure that was moved is the only one left, and it answers to its old name.
  const off = leftOut(doc, !!opts.final),
    gone = new Set<string>();
  if (opts.final)
    doc.descendants((n) => {
      if (n.attrs.id && off(n)) gone.add(n.attrs.id);
      return !n.isTextblock;
    });
  const label = (id: string) => {
    const was = id && COPY.test(id) ? id.replace(COPY, '') : '';
    return id ? `\\label{${id}}${gone.delete(was) ? `\\label{${was}}` : ''}` : '';
  };
  const who = (c: { author: string; date: string }) => `{${esc(c.author)}}{${c.date.replace(/[^\w:.+-]/g, '')}}`;
  /** Footnotes inside floats and headings are typeset after them, where LaTeX can place them. */
  let fn = 0,
    late: [number, string][] | null = null,
    front = false;

  function wrap(s: string, m: Mark, authors: boolean): string {
    switch (m.type.name) {
      case 'strong':
        return `\\textbf{${s}}`;
      case 'em':
        return authors ? `\\IEEEmembership{${s}}` : `\\textit{${s}}`;
      case 'sup':
        return `\\textsuperscript{${s}}`;
      case 'sub':
        return `\\textsubscript{${s}}`;
      case 'code':
        return `\\texttt{${s}}`;
      case 'sans':
        return `\\textsf{${s}}`;
      case 'smallcaps':
        return `\\textsc{${s}}`;
      case 'color':
        return `\\textcolor[HTML]{${m.attrs.hex}}{${s}}`;
      case 'revised':
        return `\\textcolor{blue}{${s}}`;
      case 'size':
        return `\\fsize{${m.attrs.pt}}{${s}}`;
    }
    return s;
  }
  const math = (src: string) => mathToTex(cleanMath(src), bad);
  function atom(n: PMNode, first: boolean): string {
    switch (n.type.name) {
      case 'text':
        return esc(n.text!);
      case 'hard_break':
        return `${first ? '\\leavevmode' : ''}${late ? '\\protect' : ''}\\\\{}`;
      case 'inline_math': {
        const l = math(n.attrs.latex);
        return l ? `$${wrapAlign(l)}$` : '';
      }
      case 'citation': {
        const ids = n.attrs.ids.filter((i: string) => targets.has(i));
        return ids.length ? `\\cite{${ids.map(key).join(',')}}` : `\\lostcite{${n.attrs.ids.map(citeKey).join(',')}}`;
      }
      case 'crossref': {
        const t = targets.get(inside(n.attrs.target));
        if (!t) return `\\lostref{${n.attrs.target}}`;
        if (t.kind === 'eq') return n.attrs.bare ? `\\ref{${n.attrs.target}}` : `\\eqref{${n.attrs.target}}`;
        if (t.raw && t.kind === 'sec') return `\\${n.attrs.bare ? '' : 'eq'}ref{${n.attrs.target}}`;
        const pre = n.attrs.bare
          ? ''
          : t.word
            ? `${t.word}~`
            : { fig: 'Fig.~', tab: 'Table~', sec: t.app ? 'Appendix~' : 'Section~', cite: '', alg: 'Algorithm~' }[
                t.kind
              ];
        return `${pre}\\ref{${n.attrs.target}}${n.attrs.sub ? `(${n.attrs.sub})` : ''}`;
      }
      case 'footnote': {
        if (front) return `\\thanks{${mixed(n.attrs.text)}}`;
        fn++;
        if (!late) return `\\footnote{${mixed(n.attrs.text)}}`;
        late.push([fn, mixed(n.attrs.text)]);
        return `\\protect\\footnotemark[${fn}]`;
      }
      case 'index_mark': {
        ixNo++;
        if (!book) return '';
        const p = front ? '\\protect' : '';
        const s = `${p}\\index{${String(n.attrs.term)
          .split('!')
          .map((x) => esc(x).replaceAll('@', '"@'))
          .join('!')}}${p}\\label{ix:${ixNo}}`;
        if (!ixLate) return s;
        ixLate.push(s);
        return '';
      }
      case 'raw_inline':
        return n.attrs.latex;
    }
    return '';
  }
  function leaf(n: PMNode, first: boolean): string {
    let s = atom(n, first);
    if (!s) return s;
    // A tracked line break keeps its author in front of it.
    if (n.type.name === 'hard_break') {
      const c = n.marks.find((m) => /^(ins|del)$/.test(m.type.name));
      return c && !late && !opts.final ? `\\tcbr{${c.type.name}}${who(c.attrs as Change)}${s}` : s;
    }
    const own = n.marks
      .filter((m) => LEAF.has(m.type.name))
      .sort((a, b) => ORDER.indexOf(b.type.name) - ORDER.indexOf(a.type.name));
    const x = n.isText ? '' : 'x';
    for (const m of own) {
      if (m.type.name === 'allcaps') {
        if (n.isText) s = `\\MakeUppercase{${s}}`;
      } else if (m.type.name === 'strike') {
        if (n.type.name !== 'footnote') s = `\\strike${x}{${s}}`;
      } else if (m.type.name === 'underline') {
        if (n.type.name !== 'footnote') s = `\\ul${x}{${s}}`;
      } else if (opts.final)
        continue; // printed as if accepted
      else
        s = `\\tc${m.type.name}${m.type.name === 'ins' && /^(citation|crossref)$/.test(n.type.name) ? 'c' : x}${who(m.attrs as Change)}{${s}}`;
    }
    return s;
  }
  // Nested marks are opened once per run, so "**a *b* c**" stays one \textbf.
  function inline(n: PMNode, authors = false, lead = false): string {
    const kids: { n: PMNode; m: Mark[] }[] = [];
    n.forEach((c) => {
      if (!(opts.final && c.marks.some((m) => m.type.name === 'del')))
        kids.push({
          n: c,
          m: c.marks
            .filter((m) => !LEAF.has(m.type.name))
            .sort((a, b) => ORDER.indexOf(a.type.name) - ORDER.indexOf(b.type.name)),
        });
    });
    let started = false;
    const go = (list: typeof kids, depth: number): string => {
      let out = '';
      for (let i = 0; i < list.length;) {
        const m = list[i].m[depth];
        if (!m) {
          const s = leaf(list[i++].n, !started);
          if (s.trim()) started = true;
          out += s;
          continue;
        }
        let j = i;
        while (j < list.length && list[j].m[depth]?.eq(m)) j++;
        // \color swallows a leading space, so the space goes before the command.
        const in1 = go(list.slice(i, j), depth + 1),
          sp = m.type.name === 'revised' || m.type.name === 'color' ? /^ */.exec(in1)![0] : '';
        out += sp + (in1.length > sp.length ? wrap(in1.slice(sp.length), m, authors) : '');
        i = j;
      }
      return out;
    };
    // Typed spaces at the start of a paragraph show, as in Word; those at its end cannot be seen.
    const s = go(kids, 0).replace(/(?:(?<!\\)\\ |\s)+$/, '');
    return lead ? s.replace(/^ /, '\\ ') : s.replace(/^(?:\\ |\s)+/, '');
  }
  const change = (n: PMNode) => {
    const c = n.attrs.tc as Change | null;
    return c
      ? `{${c.kind}}${c.was ? who(c).replace(/\}$/, `;${esc(c.was.author)};${who(c.was).replace(/^[\s\S]*\{/, '')}`) : who(c)}`
      : '';
  };

  function equation(n: PMNode): string {
    const body = math(n.attrs.latex);
    if (!body) return n.attrs.numbered ? `\\begin{equation}\n\\,${label(n.attrs.id)}\n\\end{equation}` : '';
    return n.attrs.numbered
      ? `\\begin{equation}\n${wrapAlign(body)}\n${label(n.attrs.id)}\n\\end{equation}`
      : `\\begin{equation*}\n${wrapAlign(body)}\n\\end{equation*}`;
  }
  function figure(n: PMNode): string {
    // On a book's single column the star changes nothing, and it keeps the choice for when the book is a paper again.
    const env = n.attrs.wide ? 'figure*' : 'figure';
    const imgs = n.attrs.images as FigImage[];
    const many = imgs.length > 1;
    // An empty cell needs a height, whatever the figure says.
    const cell = many && (n.attrs.cell || (imgs.some((x) => !x.asset) ? 0.25 : 0));
    const grid = cell ? `\\figgrid${n.attrs.frame ? '[0.4pt]' : ''}{${cell}\\linewidth}\n` : '';
    const starts = new Set(rowsOf(imgs).map((r) => r[0]));
    const body = (many ? imgs : imgs.filter((x) => x.asset))
      .map((im, i) => {
        const g = `\\includegraphics[width=${im.width.toFixed(3).replace(/0+$/, '').replace(/\.$/, '')}\\linewidth]{figures/${im.asset}}${im.from ? `% inverted from figures/${im.from}` : ''}`;
        if (!many) return g;
        const brk = i > 0 && starts.has(i);
        return `${brk ? '\\\\\n' : i ? '\\hfil\n' : ''}\\subfloat[{${mixed(im.sub)}}]{${g}${im.from ? '\n' : ''}}`;
      })
      .join('');
    return `\\begin{${env}}[t]\n\\centering\n${grid}${body || '\\fbox{\\rule{0pt}{1in}\\hspace{2in}}'}\n\\caption{${inline(n.firstChild!)}}\n${label(n.attrs.id)}\n\\end{${env}}`;
  }
  /** Plain text that may hold $math$, as in subfigure captions. */
  const mixed = (s: string) =>
    s
      .split(/(\$[^$]+\$)/)
      .map((p) => (/^\$.+\$$/.test(p) ? `$${math(p)}$` : esc(p)))
      .join('');
  const colAlign = (a: string) => (({ left: 'l', right: 'r' }) as Record<string, string>)[a] ?? 'c';
  /** One entry per line of a cell: paragraphs and line breaks count alike. */
  function lines(cell: PMNode): string[] {
    const out: string[] = [];
    cell.forEach((p) => {
      let from = 0;
      const cut = (to: number) =>
        out.push(
          inline(p.cut(from, to)) +
            (to === p.content.size && p.attrs.tc && p !== cell.lastChild && !opts.final ? `\\tcpar${change(p)}` : ''),
        );
      p.forEach((c, o) => {
        if (c.type.name === 'hard_break') {
          cut(o);
          from = o + 1;
        }
      });
      cut(p.content.size);
    });
    if (cell.children.some((p) => p.attrs.tc) && !opts.final) return out;
    while (out.length > 1 && !out.at(-1)) out.pop();
    while (out.length > 1 && !out[0]) out.shift();
    return out;
  }
  const guard = (s: string) => (/^[[*]/.test(s) ? `{}${s}` : s);
  function table(n: PMNode): string {
    const env = n.attrs.wide ? 'table*' : 'table',
      look = n.attrs.look as string,
      grid = look === 'grid',
      size = n.attrs.size as number;
    let body = n.child(1);
    if (opts.final) {
      const keep: PMNode[] = [];
      body.forEach((r) => {
        if (r.attrs.tc?.kind !== 'del') keep.push(r);
      });
      if (keep.length && keep.length < body.childCount) body = body.copy(Fragment.from(keep));
    }
    const g = layoutTable(body, n.attrs.wide ? PAGE : COLUMN, size, n.attrs.fit);
    const bar = grid ? '|' : '';
    const ragged: Record<string, string> = { left: '\\raggedright', right: '\\raggedleft' };
    const colSpec = (c: number, span: number, align: string) => {
      if (!g.widths) return colAlign(align);
      const w = g.widths.slice(c, c + span).reduce((a, b) => a + b, 0) + 2 * g.sep * (span - 1);
      return `>{${ragged[align] ?? '\\centering'}\\arraybackslash\\hspace{0pt}}m{${w.toFixed(1)}pt}`;
    };
    // The most common body alignment becomes the column's; exceptions use \multicolumn.
    const same = (a: string) => (a === 'decimal' ? 'center' : a);
    const aligns = Array.from({ length: g.cols }, (_, c) => {
      const a = g.cells.filter((x) => x.col === c && x.cs === 1 && x.row >= g.headerRows).map((x) => same(x.align));
      return a.sort((x, y) => a.filter((v) => v === y).length - a.filter((v) => v === x).length)[0] ?? 'center';
    });
    const rule = (r: number, last: number) => {
      const head = r > 0 && r === g.headerRows;
      if (look === 'plain') return '';
      if (look === 'double') return r === 0 || r === last ? '\\hline\\hline' : head ? '\\hline' : '';
      if (look === 'three' || look === 'shaded')
        return r === 0 ? '\\toprule' : r === last ? '\\bottomrule' : head ? '\\midrule' : '';
      if (r === 0 || r === last) return '\\hline';
      const free = Array.from(
        { length: g.cols },
        (_, c) => !g.cells.some((x) => x.row < r && x.row + x.rs > r && c >= x.col && c < x.col + x.cs),
      );
      if (free.every(Boolean)) return '\\hline';
      let s = '';
      for (let c = 0; c < g.cols; c++)
        if (free[c]) {
          let e = c;
          while (free[e + 1]) e++;
          s += `\\cline{${c + 1}-${e + 1}}`;
          c = e;
        }
      return s;
    };
    const height: number[] = [];
    const dec: number[] = [];
    const row = (r: number): string => {
      const parts: string[] = [];
      let tall = 1;
      for (let c = 0; c < g.cols; c++) {
        const x = g.cells.find((y) => r >= y.row && r < y.row + y.rs && c >= y.col && c < y.col + y.cs);
        if (!x || x.row !== r) {
          if (x && x.cs > 1) {
            parts.push(`\\multicolumn{${x.cs}}{${c === 0 ? bar : ''}c${bar}}{}`);
            c += x.cs - 1;
          } else parts.push('');
          continue;
        }
        const ps = lines(x.node);
        const w = g.widths?.slice(c, c + x.cs).reduce((a, b) => a + b, 0);
        tall = Math.max(tall, ps.length, w ? Math.ceil((x.node.textContent.length * 4.2 * size) / 8 / w) : 1);
        let s =
          ps.length > 1
            ? g.widths
              ? ps.map((p) => p || '~').join(' \\newline ')
              : `\\shortstack{${ps.map((p) => guard(p) || '~').join('\\\\')}}`
            : (ps[0] ?? '');
        if (x.align === 'decimal') {
          if (!dec.includes(c + 1)) dec.push(c + 1);
          const p = g.pads.get(x.node);
          if (p && s) s = `${p[0] ? `\\phantom{${esc(p[0])}}` : ''}${s}${p[1] ? `\\phantom{${esc(p[1])}}` : ''}`;
        }
        if (x.header && s) s = `\\textbf{${s}}`;
        if (x.rs > 1)
          s = `\\multirow{${x.rs}}{${g.widths && x.cs === 1 ? '=' : '*'}}{${g.widths && x.cs === 1 ? (ragged[x.align] ?? '\\centering') + ' ' : ''}${s}}`;
        if (x.cs > 1 || same(x.align) !== aligns[c])
          s = `\\multicolumn{${x.cs}}{${c === 0 ? bar : ''}${colSpec(c, x.cs, x.align)}${bar}}{${s}}`;
        parts.push(s);
        c += x.cs - 1;
      }
      height[r] = tall * size * 1.2 + (grid ? 2.5 : 1);
      const tc = opts.final ? '' : change(body.child(r));
      return `${tc ? `\\tcrow${tc}` : ''}${look === 'shaded' && r < g.headerRows ? '\\rowcolor[gray]{0.88}' : ''}${guard(parts.join(' & '))} \\\\`;
    };
    const rows = Array.from({ length: g.rows }, (_, r) => row(r));
    const spec = bar + aligns.map((a, c) => colSpec(c, 1, a)).join(bar) + bar;
    const cols = [...Array(g.cols).keys()].filter(
      (c) =>
        c >= 0 &&
        g.rows > g.headerRows &&
        g.cells.filter((x) => x.col === c && x.row >= g.headerRows).every((x) => x.header),
    );
    let hc = 0;
    while (cols.includes(hc)) hc++;
    const extra = [
      n.attrs.fit === 'column' && 'fit',
      dec.length && `dec=${dec.sort((a, b) => a - b).join('.')}`,
      size !== 8 && `size=${size}`,
      g.headCells !== g.headerRows && `head=${g.headCells}`,
    ]
      .filter(Boolean)
      .join(';');
    const piece = (from: number, to: number, cont: boolean) => {
      const head = cont ? Array.from({ length: g.headerRows }, (_, r) => r) : [];
      const list = [...head, ...Array.from({ length: to - from }, (_, i) => from + i)];
      const body = list
        .map((r, i) => {
          const at = i === 0 ? 0 : cont && i === g.headerRows ? g.headerRows : r;
          return [rule(at, g.rows), rows[r]].filter(Boolean).join('\n');
        })
        .join('\n');
      return `\\begin{${env}}[t]\n${cont ? '\\tablecont\n\\caption{(Continued)}' : `\\caption{${caption}}\n${label(n.attrs.id)}`}\n\\tablelook{${look}}{${g.headerRows}}{${hc}}{${extra}}\n\\centering\n${size === 8 ? '\\footnotesize' : `\\fontsize{${size}}{${+(size * 1.2).toFixed(1)}}\\selectfont`}\n${g.sep === 6 ? '' : `\\setlength{\\tabcolsep}{${g.sep}pt}\n`}${['grid', 'rows', 'double'].includes(look) ? '\\renewcommand{\\arraystretch}{1.25}\n' : ''}\\begin{tabular}{${spec}}\n${body}\n${rule(g.rows, g.rows)}\n\\end{tabular}\n\\end{${env}}`;
    };
    const caption = inline(n.firstChild!);
    const breaks = split(g, height);
    const out: string[] = [];
    for (let i = 0; i < breaks.length - 1; i++) out.push(piece(breaks[i], breaks[i + 1], i > 0));
    return out.join('\n\n');
  }
  /** The list IEEEtran has for this. The label width comes from the longest symbols; a very long one just runs into its text. */
  function nomen(n: PMNode): string {
    const rows = n.child(0).children.filter((r) => !(opts.final && r.attrs.tc?.kind === 'del')),
      wide: [number, string][] = [];
    const out = rows.map((r) => {
      const tc = opts.final ? '' : change(r),
        pre = tc ? `\\tcitem${tc}\n` : '',
        one = (c: PMNode) =>
          c.children
            .map((p) => inline(p))
            .filter(Boolean)
            .join(' ');
      if (isGroup(r)) return `${pre}\\nomgroup{${one(r.child(0))}}`;
      const sym = one(r.child(0)),
        text = lines(r.child(1)).map((s) => (!s || s.startsWith('\\tcpar{') ? `~${s}` : s));
      if (sym) {
        const bare = r.child(0).children.map((p) => {
          const k: PMNode[] = [];
          p.forEach((c) => {
            if (!/^(footnote|index_mark|hard_break)$/.test(c.type.name))
              k.push(c.mark(c.marks.filter((m) => m.type.name !== 'ins' && m.type.name !== 'del')));
          });
          return p.type.create(null, k);
        });
        const len = symbolLen(bare);
        if (len <= 22) wide.push([len, bare.map((p) => inline(p)).join(' ')]);
      }
      return `${pre}\\item[${/[[\]]/.test(sym) ? `{${sym}}` : sym}] ${text.length > 1 ? text.join(' \\newline ') : text[0] === '~' ? '' : text[0]}`.trimEnd();
    });
    const top = [...new Set(wide.sort((a, b) => b[0] - a[0]).map((x) => x[1]))].slice(0, 4);
    return `\\begin{IEEEdescription}[\\raggedright\\let\\\\\\newline\\IEEEusemathlabelsep\\IEEEsetlabelwidth{${top.length > 1 ? `\\shortstack{${top.map(guard).join('\\\\')}}` : (top[0] ?? '\\hspace{2em}')}}]\n${out.join('\n')}\n\\end{IEEEdescription}`;
  }
  /** Row numbers where a table taller than a page continues on the next one. */
  function split(g: Grid, height: number[]): number[] {
    const max = 610 / setup.line,
      out = [0];
    let used = 0;
    const head = height.slice(0, g.headerRows).reduce((a, b) => a + b, 0);
    for (let r = 0; r < g.rows; r++) {
      if (used + height[r] > max && r > g.headerRows) {
        let b = r;
        while (b > out.at(-1)! + 1 && g.cells.some((x) => x.row < b && x.row + x.rs > b)) b--;
        out.push(b);
        used = head + height.slice(b, r).reduce((a, x) => a + x, 0);
      }
      used += height[r];
    }
    return [...out, g.rows];
  }
  function list(n: PMNode, depth = 1): string {
    const env = n.type.name === 'bullet_list' ? 'itemize' : 'enumerate';
    // LaTeX stops at four levels; anything deeper joins the fourth.
    const items = (l: PMNode): string[] => {
      const out: string[] = [];
      l.forEach((li) => {
        if (off(li)) return;
        const parts: string[] = [],
          more: string[] = [];
        li.forEach((c) => {
          if (off(c)) return;
          if (/_list$/.test(c.type.name)) {
            if (depth >= 4) more.push(...items(c));
            else parts.push(list(c, depth + 1));
          } else if (parts.length || c.type.name !== 'paragraph' || c.content.size) parts.push(block(c));
          else parts.push('');
        });
        const s = parts.join('\n\n');
        out.push('\\item ' + (s.startsWith('[') ? '{}' : '') + s, ...more);
      });
      return out;
    };
    return `\\begin{${env}}\n${items(n).join('\n')}\n\\end{${env}}`;
  }
  let appendix = false,
    main = false;
  const star0 = (n: PMNode) => n.attrs.style === 'star' && n.attrs.level > 1,
    /** Where a chapter begins: its page number, and the sheets before it. */
    sheet = (pos: number) => `\\clearpage\\typeout{TEXPAPER ${pos} \\arabic{page} \\the\\ReadonlyShipoutCounter}\n`;
  /** In a book the levels move up by one: chapter, section, subsection, subsubsection. */
  function bookHeading(n: PMNode, pos: number): string {
    const { level, style } = n.attrs;
    let pre = '';
    if (level === 1) refNo = num.refs!.findIndex((r) => r.from === pos);
    let text = inline(n);
    // Its page is full, so a note behind it would get a page of its own.
    if (style === 'part') {
      for (const [k, t] of late ?? []) text = text.replace(`\\protect\\footnotemark[${k}]`, () => `\\footnote{${t}}`);
      late = [];
    }
    // The contents and the running heads leave out notes and citations.
    const bare = n.children.filter((c) => !/^(footnote|citation|index_mark)$/.test(c.type.name)),
      short =
        star0(n) || !n.children.some((c) => /^(footnote|citation)$/.test(c.type.name))
          ? ''
          : `[{${inline(n.type.create(n.attrs, bare)).trim()}}]`,
      at = opts.trace && !star0(n) && level < 4 ? `\\pdfplace{${pos}}` : '';
    if (level === 1 && !main && !opts.only && style !== 'star') {
      main = true;
      pre = `\\mainmatter${opts.trace ? '\\pdflabels' : ''}\n`;
    }
    if (style === 'appendix' && !appendix) {
      appendix = true;
      pre += '\\appendix\n';
    }
    if (style === 'part')
      return `${pre}${opts.trace ? sheet(pos) : ''}${at}\\part${short}{${text}}\n${label(n.attrs.id)}`;
    if (level === 1 && style === 'star') return `${pre}${at}\\unnumchapter${short}{${text}}`;
    const star = style === 'star';
    return `${pre}${at}\\${['chapter', 'section', 'subsection', 'subsubsection'][level - 1]}${star ? '*' : ''}${short}{${text}}${star ? '' : '\n' + label(n.attrs.id)}`;
  }
  function heading(n: PMNode, pos: number): string {
    if (book) return bookHeading(n, pos);
    const cmd = ['section', 'subsection', 'subsubsection', 'paragraph'][n.attrs.level - 1];
    let pre = '';
    if (n.attrs.style === 'appendix' && !appendix) {
      appendix = true;
      pre = '\\appendices\n';
    }
    const star = n.attrs.style === 'star';
    return `${pre}\\${cmd}${star ? '*' : ''}{${inline(n)}}${star && !(Array.isArray(setup.parts) && setup.parts.includes(n.attrs.id)) ? '' : '\n' + label(n.attrs.id)}`;
  }
  const capAt = dropCapPos(doc, opts.final);
  function paragraph(n: PMNode, pos = -1): string {
    let s = inline(n, false, true);
    const a = n.attrs;
    if (!s) s = '\\emptyline';
    const cap = pos >= 0 && pos === capAt ? dropCapOf(n) : null;
    if (cap && n.firstChild!.marks.every((m) => m.type.name === 'size')) {
      const word = esc(n.firstChild!.text!.slice(0, 1 + cap.rest.length));
      const sized = /^\\fsize\{[\d.]+\}\{/.exec(s)?.[0] ?? '';
      if (sized && s.startsWith(sized + word))
        s = `\\IEEEPARstart{${esc(n.firstChild!.text![0])}}{${cap.upper && cap.rest ? `${sized}${esc(cap.rest)}}` : ''}}${sized}${s.slice(sized.length + (cap.upper ? word : esc(n.firstChild!.text![0])).length)}`;
      else if (s.startsWith(word))
        s =
          cap.upper && cap.rest
            ? `\\IEEEPARstart{${esc(n.firstChild!.text![0])}}{${esc(cap.rest)}}${s.slice(word.length)}`
            : `\\IEEEPARstart{${esc(n.firstChild!.text![0])}}{}${s.slice(esc(n.firstChild!.text![0]).length)}`;
    }
    if (a.tc && s) s += `\\tcpar${change(n)}`;
    if (cap && n.textContent.length + n.childCount * 3 < 90) s += '\\shortstart{}';
    // A paragraph set wholly in one size gets matching line spacing.
    const sizes = new Set<number>();
    n.forEach((c) => sizes.add(c.marks.find((m) => m.type.name === 'size')?.attrs.pt ?? 10));
    const pt = sizes.size === 1 ? [...sizes][0] : 10;
    const f = [
      a.align && `align=${a.align}`,
      a.line
        ? /pt$/.test(a.line)
          ? `lead=${parseFloat(a.line)}`
          : `line=${a.line}`
        : pt !== 10 && s && `auto=${+(pt * 1.2).toFixed(1)}`,
      a.before != null && `before=${a.before}`,
      a.after != null && `after=${a.after}`,
      a.indent != null && `indent=${a.indent}`,
    ]
      .filter(Boolean)
      .join(',');
    return f && s ? `\\begin{parfmt}{${f}}\n${s}\n\\end{parfmt}` : s;
  }
  function block(n: PMNode, pos = -1): string {
    if (pos >= 0 && opts.skip?.has(pos))
      return `\\begin{center}\\fbox{\\footnotesize LaTeX could not set this ${({ equation: 'equation', figure: 'figure', table_block: 'table', nomenclature: 'nomenclature' } as Record<string, string>)[n.type.name] ?? 'paragraph'}.}\\end{center}`;
    const c = n.attrs.tc as Change | null,
      whole = !!c && !['paragraph', 'heading'].includes(n.type.name);
    if (off(n)) return '';
    late = ['heading', 'figure', 'table_block', 'nomenclature'].includes(n.type.name) ? [] : null;
    ixLate = late && n.type.name !== 'nomenclature' ? [] : null;
    let s = '';
    if (book && n.type.name === 'heading' && n.attrs.level === 1 && n.attrs.style !== 'part') fn = 0;
    switch (n.type.name) {
      case 'heading':
        s = heading(n, pos);
        if (c) s += `\n\\tcpar${change(n)}`;
        break;
      case 'paragraph':
        s = paragraph(n, pos);
        break;
      case 'equation':
        s = equation(n);
        break;
      case 'figure':
        s = figure(n);
        break;
      case 'table_block':
        s = table(n);
        break;
      case 'nomenclature':
        s = nomen(n);
        break;
      case 'bullet_list':
      case 'ordered_list':
        s = list(n);
        break;
      case 'raw_block':
        s = n.attrs.latex;
        break;
    }
    if (late?.length) s += late.map(([k, t]) => `\n\\setcounter{footnote}{${k}}\\footnotetext[${k}]{${t}}`).join('');
    if (ixLate?.length)
      s =
        n.type.name === 'heading'
          ? `${s}\n${ixLate.join('')}`
          : s.replace('\\centering', () => `\\centering\n${ixLate!.join('')}%`);
    late = null;
    ixLate = null;
    return whole && s ? `\\tcblock${change(n)}\n${s}` : s;
  }

  // Positions of everything before a chapter that is typeset alone.
  if (opts.only)
    doc.nodesBetween(0, opts.only.from, (n) => {
      if (n.type.name === 'index_mark') ixNo++;
      return !n.isText;
    });
  const out: string[] = [];
  const map: [number, number][] = [],
    parts: [number, string][] = [];
  let line = 1;
  const push = (s: string, pos = -1) => {
    if (pos >= 0) {
      map.push([line, pos]);
      parts.push([pos, s.trimEnd()]);
    }
    out.push(s);
    line += s.split('\n').length;
  };
  let marked = 0;
  const filled = (n: PMNode) => n.children.some((c) => !off(c));
  const pos: number[] = [];
  doc.forEach((_n, o) => pos.push(o));
  if (book) return bookOut();
  /** One \\thanks for each paragraph. TeX runs out of room with too many of them, so the last one takes the rest. */
  function thanked(n: PMNode) {
    const o: string[] = [];
    n.forEach((p) => {
      if (book && isPlaceholder(p)) return;
      const s = inline(p);
      if (!s) return;
      if (o.length < 12) o.push(s);
      else o[11] += `\\endgraf\n${s}`;
    });
    return o.map((s) => `\\thanks{${s}}`);
  }
  const [title, authors, thanks, abstract, keywords] = [0, 1, 2, 3, 4].map((i) => doc.child(i));
  front = true;
  const thanksOut = thanked(thanks);
  const titleTex = inline(title),
    authorTex = inline(authors, true);
  front = false;
  const sans = setup.look === 'ieee' ? '' : '\\papertitle ';
  push(`\\title{${sans}${titleTex || '~'}}\n`, pos[0]);
  push(`\\author{${sans && '\\paperauthor '}${[authorTex, ...thanksOut].join('%\n')}}\n`, pos[1]);
  const even = [doc.attrs.journal, doc.attrs.issue].filter(Boolean).join(', ');
  push(
    `\\markboth{${esc(even)}}{${esc(doc.attrs.running)}}\n\\maketitle\n% Keep figures from landing above the abstract.\n\\suppressfloats[t]\n`,
  );
  if (filled(abstract)) push(`\\begin{abstract}\n${inline(abstract)}\n\\end{abstract}\n`, pos[3]);
  if (filled(keywords)) push(`\\begin{IEEEkeywords}\n${inline(keywords)}\n\\end{IEEEkeywords}\n`, pos[4]);
  doc.forEach((n, o, i) => {
    if (i < 5) return;
    if (n.type.name === 'bibliography') {
      const items = n.children.filter((b) => !off(b)).map((b) => `\\bibitem{${citeKey(b.attrs.id)}}\n${inline(b)}`);
      if (!items.length) return;
      push(
        `\\begin{thebibliography}{${'9'.repeat(String(items.length).length)}}\n${items.join('\n\n')}\n\\end{thebibliography}\n`,
        o,
      );
    } else if (n.type.name === 'biography') {
      const env = n.attrs.photo ? 'IEEEbiography' : 'IEEEbiographynophoto';
      const opt = n.attrs.photo
        ? `[{\\includegraphics[width=1in,height=1.25in,clip,keepaspectratio]{figures/${n.attrs.photo}}}]`
        : '';
      push(`\\begin{${env}}${opt}{${inline(n.child(0))}}\n${inline(n.child(1))}\n\\end{${env}}\n`, o);
    } else {
      if (isSpare(doc, i)) return;
      const s = block(n, o);
      if (!s) return;
      // No blank line around a display equation that sits inside a sentence.
      const next = i + 1 < doc.childCount ? doc.child(i + 1) : null;
      const plain = !s.startsWith('\\begin{parfmt}');
      push(
        s +
          (next &&
          plain &&
          ((next.type.name === 'equation' && !next.attrs.tc && n.type.name === 'paragraph') || isContinuation(n, next))
            ? ''
            : '\n'),
        o,
      );
    }
  });
  push('\\end{document}\n');
  return finish();
  function finish(): LatexResult {
    const body = out.join('\n');
    const head = `${documentClass(setup, doc.attrs.running)}${prelude(doc, setup, body, esc)}${marked ? `\\def\\markednotes{${marked}}\n` : ''}\n\\begin{document}\n\n`;
    const shift = head.split('\n').length - 1;
    return { tex: head + body, unsupported: [...bad], lines: map.map(([l, p]) => [l + shift, p]), parts };
  }

  function refList(i: number, final = false): string {
    const byId = new Map<string, PMNode>();
    doc.forEach((n) => {
      if (n.type.name === 'bibliography')
        n.forEach((b) => {
          if (!off(b)) byId.set(b.attrs.id, b);
        });
    });
    const was = refNo;
    refNo = i;
    const cited = new Set(num.refs!.flatMap((r) => r.ids)),
      ids = final ? [...byId.keys()].filter((k) => !cited.has(k)) : (num.refs![i]?.ids ?? []);
    const items = ids.map(
      (id, k) =>
        `\\bibitem{${final ? citeKey(id) : key(id)}}\n${opts.trace && !final && !k ? `\\pageno{list@${i}}` : ''}${inline(byId.get(id)!)}`,
    );
    refNo = was;
    return !items.length
      ? ''
      : final
        ? `\\begin{sparerefs}\n${items.join('\n\n')}\n\\end{sparerefs}\n`
        : `\\begin{thebibliography}{${'9'.repeat(String(ids.length).length)}}\n${items.join('\n\n')}\n\\end{thebibliography}\n`;
  }
  /** The pane with the chapters in a PDF reader, the page numbers it shows, and the title. Only in the PDF made here; the LaTeX for others has none of it. */
  function bookmarks(): string {
    const list: { pos: number; level: number; text: string }[] = [];
    doc.forEach((n, p) => {
      if (n.type.name !== 'heading' || off(n) || star0(n) || n.attrs.level > 3) return;
      const no = (num.headings.get(p) ?? '').trim(),
        level = n.attrs.style === 'part' ? 0 : n.attrs.level;
      list.push({ pos: p, level, text: `${no}${/^(Part|Appendix)/.test(no) ? ':' : ''} ${keptText(n, off)}`.trim() });
    });
    const text = (s: string) =>
        `\\pdfbs376\\pdfbs377${[...s.slice(0, 250)]
          .flatMap((c) => [...Array(c.length).keys()].map((i) => c.charCodeAt(i)))
          .map((c) => [c >> 8, c & 255].map((b) => `\\pdfbs${b.toString(8).padStart(3, '0')}`).join(''))
          .join('')}`,
      // A chapter that follows a part lies in it.
      depth = list.map((x, i) => (x.level === 0 ? 0 : x.level - (list.slice(0, i).some((y) => y.level === 0) ? 0 : 1)));
    return [
      ...list.map((x, i) => {
        let kids = 0;
        for (let j = i + 1; j < list.length && depth[j] > depth[i]; j++) if (depth[j] === depth[i] + 1) kids++;
        return `\\pdfoutline goto name{at${x.pos}}${kids ? ` count -${kids}` : ''}{${text(x.text)}}`;
      }),
      `\\pdfinfo{/Title(${text(keptText(f0(0), off))})/Author(${text(keptText(f0(1), off))})}\n`,
    ].join('%\n');
  }
  function f0(i: number) {
    return doc.child(i);
  }
  /** Whether a note stands before the last chapter that began the count anew. */
  function isNew(pos: number): boolean {
    let last = 0;
    doc.forEach((n, p) => {
      if (p < opts.only!.from && n.type.name === 'heading' && n.attrs.level === 1 && n.attrs.style !== 'part') last = p;
    });
    return pos < last;
  }
  function bookOut(): LatexResult {
    const part = opts.only,
      has = (p: number) => !part || (p >= part.from && p < part.to);
    const f = (i: number) => doc.child(i);
    let toc = false;
    if (has(0)) {
      front = true;
      const notes = thanked(f(2));
      const name = inline(f(0)),
        people = inline(f(1), true);
      // A footnote beside a name keeps its number. The notes that follow have none.
      marked = `${name}${people}`.split('\\thanks{').length - 1;
      push(`\\frontmatter\n\\title{${name || '~'}}\n`, pos[0]);
      push(`\\author{${[people, ...notes].join('%\n')}}\n\\date{}\n\\maketitle\n`, pos[1]);
      front = false;
      if (filled(f(3))) push(`\\begin{abstract}\n${inline(f(3))}\n\\end{abstract}\n`, pos[3]);
      if (filled(f(4))) push(`\\begin{IEEEkeywords}\n${inline(f(4))}\n\\end{IEEEkeywords}\n`, pos[4]);
      toc = !part;
    } else {
      // What the chapters before this one leave behind.
      const h = [0, 0];
      doc.forEach((n, p) => {
        if (p >= part!.from || n.type.name !== 'heading' || n.attrs.level !== 1) return;
        if (n.attrs.style === 'part') h[1]++;
        else if (n.attrs.style !== 'star') {
          if (n.attrs.style === 'appendix' && !appendix) {
            appendix = true;
            h[0] = 0;
          }
          h[0]++;
        }
      });
      const first = doc.nodeAt(part!.from)!;
      main = h[0] + h[1] > 0 || (first.type.name === 'heading' && first.attrs.style !== 'star');
      const lead = { fig: 0, tab: 0, eq: 0, alg: 0 };
      // An unnumbered chapter goes on with the figure numbers of the chapter before it.
      if (first.type.name === 'heading' && ['star', 'part'].includes(first.attrs.style))
        doc.forEach((n, p) => {
          if (p >= part!.from || off(n)) return;
          if (n.type.name === 'heading' && n.attrs.level === 1 && !['star', 'part'].includes(n.attrs.style)) {
            lead.fig = lead.tab = lead.eq = lead.alg = 0;
          } else if (n.type.name === 'figure') lead.fig++;
          else if (n.type.name === 'table_block') lead.tab++;
          else if (n.type.name === 'equation' && n.attrs.numbered) lead.eq++;
          else if (n.type.name === 'raw_block') for (const f of rawFloats(n.attrs.latex)) lead[f.kind]++;
        });
      // A part goes on with the notes of the chapter before it.
      const noted =
        first.attrs.style === 'part' ? num.notes!.filter((n) => n.pos < part!.from && !isNew(n.pos)).length : 0;
      fn = noted;
      push(
        `${main ? '\\mainmatter' : '\\frontmatter'}\n${appendix ? '\\appendix\n' : ''}\\setcounter{part}{${h[1]}}\\setcounter{chapter}{${h[0]}}\\setcounter{page}{${part!.page}}${lead.fig ? `\\setcounter{figure}{${lead.fig}}` : ''}${lead.tab ? `\\setcounter{table}{${lead.tab}}` : ''}${lead.eq ? `\\setcounter{equation}{${lead.eq}}` : ''}${lead.alg ? `\\makeatletter\\@ifundefined{c@algorithm}{}{\\setcounter{algorithm}{${lead.alg}}}\\makeatother` : ''}${noted ? `\\setcounter{footnote}{${noted}}` : ''}`,
      );
    }
    // Words on the title page, such as a dedication, stand before the contents.
    const contents = () => {
      if (toc) push('\\tableofcontents\n');
      toc = false;
    };
    let bios = false,
      people = 0;
    doc.forEach((n) => {
      if (n.type.name === 'biography' && (n.textContent.trim() || n.attrs.photo)) people++;
    });
    const close = () => {
      const s = refList(refNo);
      if (s) push(s);
    };
    doc.forEach((n, o, i) => {
      if (i < 5 || !has(o)) return;
      const k = n.type.name;
      if (k === 'bibliography' || (k === 'heading' && n.attrs.level === 1)) contents();
      if (k === 'heading' && n.attrs.level === 1 && !(part && o === part.from)) close();
      if (k === 'bibliography') {
        if (!part) {
          close();
          if (opts.trace) {
            push('\\clearpage\\typeout{TEXPAPEREND \\the\\ReadonlyShipoutCounter}');
            const own = [...targets].filter(([, t]) => t.raw && t.kind === 'sec').map(([id]) => `\\marklabel{${id}}`);
            if (own.length) push(own.join(''));
          }
          const s = refList(0, true);
          if (s) push(s, o);
        }
      } else if (k === 'biography') {
        if (!n.textContent.trim() && !n.attrs.photo) return;
        const env = n.attrs.photo ? 'IEEEbiography' : 'IEEEbiographynophoto',
          opt = n.attrs.photo
            ? `[{\\includegraphics[width=1in,height=1.25in,clip,keepaspectratio]{figures/${n.attrs.photo}}}]`
            : '';
        push(
          `${bios ? '' : people > 1 ? '\\abouttheauthors\n' : '\\aboutauthors\n'}\\begin{${env}}${opt}{${!bios && opts.trace ? '\\pageno{about@}' : ''}${inline(n.child(0))}}\n${inline(n.child(1))}\n\\end{${env}}\n`,
          o,
        );
        bios = true;
      } else {
        if (isSpare(doc, i)) return;
        const s = block(n, o);
        if (!s) return;
        const next = i + 1 < doc.childCount ? doc.child(i + 1) : null,
          plain = !s.startsWith('\\begin{parfmt}');
        push(
          s +
            (opts.trace && k === 'heading' && n.attrs.level === 1 && n.attrs.style !== 'part'
              ? `\n\\typeout{TEXPAPER ${o} \\arabic{page} \\the\\ReadonlyShipoutCounter}`
              : '') +
            (next &&
            plain &&
            ((next.type.name === 'equation' && !next.attrs.tc && k === 'paragraph') || isContinuation(n, next))
              ? ''
              : '\n'),
          o,
        );
      }
    });
    if (part) {
      if (part.from > 0 && doc.nodeAt(part.from)?.type.name === 'heading') close();
    } else {
      push(printIndex(doc, esc, !!opts.trace));
      if (opts.trace) push(bookmarks());
    }
    if (outside.size) {
      out[0] =
        `\\makeatletter${[...outside].map((id) => `\\global\\@namedef{r@${id}}{{${numOf(id)}}{1}}`).join('')}\\makeatother ` +
        out[0];
    }
    push('\\end{document}\n');
    return finish();
  }
}
