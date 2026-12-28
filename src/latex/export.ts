import type { Node as PMNode, Mark } from 'prosemirror-model';
import { computeNumbering, isContinuation, type Numbering } from '../numbering';
import { escapeText } from './chars';
import { layoutTable } from './tableLayout';
import type { FigImage } from '../schema';

export const PREAMBLE = String.raw`\documentclass[journal]{IEEEtran}
\usepackage[T1]{fontenc}
\usepackage[utf8]{inputenc}
\usepackage{amsmath,amssymb,amsfonts,bm}
\usepackage{cite}
\usepackage{graphicx}
\usepackage{xcolor}
\usepackage{booktabs,multirow,array}
\usepackage[caption=false,font=footnotesize]{subfig}
\usepackage{textcomp}
\usepackage{url}
`;
const COLUMN = 252, PAGE = 516;

export interface LatexResult { tex: string; unsupported: string[]; /** Top-level node positions by output line. */ lines: [number, number][] }

export function toLatex(doc: PMNode, numbering: Numbering = computeNumbering(doc)): LatexResult {
  const bad = new Set<string>(); const { targets } = numbering;
  const esc = (s: string) => escapeText(s, bad);
  const label = (id: string) => (id ? `\\label{${id}}` : '');

  function wrap(s: string, marks: readonly Mark[], authors: boolean): string {
    for (const m of [...marks].reverse()) {
      const t = m.type.name;
      if (t === 'strong') s = `\\textbf{${s}}`;
      else if (t === 'em') s = authors ? `\\IEEEmembership{${s}}` : `\\textit{${s}}`;
      else if (t === 'underline') s = `\\underline{${s}}`;
      else if (t === 'sup') s = `\\textsuperscript{${s}}`;
      else if (t === 'sub') s = `\\textsubscript{${s}}`;
      else if (t === 'code') s = `\\texttt{${s}}`;
      else if (t === 'revised') s = `\\textcolor{blue}{${s}}`;
    }
    return s;
  }
  function atom(n: PMNode): string {
    switch (n.type.name) {
      case 'text': return esc(n.text!);
      case 'hard_break': return '\\\\ ';
      case 'inline_math': return n.attrs.latex.trim() ? `$${n.attrs.latex.trim()}$` : '';
      case 'citation': { const ids = n.attrs.ids.filter((i: string) => targets.has(i)); return ids.length ? `\\cite{${ids.join(',')}}` : '[?]'; }
      case 'crossref': {
        const t = targets.get(n.attrs.target); if (!t) return '??';
        if (t.kind === 'eq') return n.attrs.bare ? `\\ref{${n.attrs.target}}` : `\\eqref{${n.attrs.target}}`;
        const pre = n.attrs.bare ? '' : { fig: 'Fig.~', tab: 'Table~', sec: 'Section~', cite: '' }[t.kind];
        return `${pre}\\ref{${n.attrs.target}}`;
      }
      case 'footnote': return `\\footnote{${esc(n.attrs.text)}}`;
      case 'raw_inline': return n.attrs.latex;
    }
    return '';
  }
  // Nested marks are opened once per run, so "**a *b* c**" stays one \textbf.
  function inline(n: PMNode, authors = false): string {
    const kids: PMNode[] = []; n.forEach((c) => kids.push(c));
    const go = (list: PMNode[], depth: number): string => {
      let out = '';
      for (let i = 0; i < list.length;) {
        const m = list[i].marks[depth];
        if (!m) { out += atom(list[i++]); continue; }
        let j = i; while (j < list.length && list[j].marks[depth]?.eq(m)) j++;
        out += wrap(go(list.slice(i, j), depth + 1), [m], authors); i = j;
      }
      return out;
    };
    return go(kids, 0).trim();
  }

  function eqBody(latex: string): string {
    const s = latex.trim();
    return /\\\\|(^|[^\\])&/.test(s.replace(/\\begin\{(\w+\*?)\}[\s\S]*?\\end\{\1\}/g, '')) ? `\\begin{aligned}\n${s}\n\\end{aligned}` : s;
  }
  function equation(n: PMNode): string {
    if (!n.attrs.latex.trim()) return n.attrs.numbered ? `\\begin{equation}\n\\,${label(n.attrs.id)}\n\\end{equation}` : '';
    return n.attrs.numbered
      ? `\\begin{equation}\n${eqBody(n.attrs.latex)}\n${label(n.attrs.id)}\n\\end{equation}`
      : `\\begin{equation*}\n${eqBody(n.attrs.latex)}\n\\end{equation*}`;
  }
  function figure(n: PMNode): string {
    const env = n.attrs.wide ? 'figure*' : 'figure'; const imgs = n.attrs.images as FigImage[];
    const many = imgs.length > 1; let used = 0;
    const body = imgs.map((im, i) => {
      const g = `\\includegraphics[width=${im.width.toFixed(3).replace(/0+$/, '').replace(/\.$/, '')}\\linewidth]{figures/${im.asset}}`;
      if (!many) return g;
      used += im.width; const brk = used > 1.001 && i > 0; if (brk) used = im.width;
      return `${brk ? '\\\\\n' : i ? '\\hfil\n' : ''}\\subfloat[${esc(im.sub)}]{${g}}`;
    }).join('');
    return `\\begin{${env}}[t]\n\\centering\n${body || '\\fbox{\\rule{0pt}{1in}\\hspace{2in}}'}\n\\caption{${inline(n.firstChild!)}}\n${label(n.attrs.id)}\n\\end{${env}}`;
  }
  const colAlign = (a: string) => ({ left: 'l', right: 'r' } as Record<string, string>)[a] ?? 'c';
  function table(n: PMNode): string {
    const env = n.attrs.wide ? 'table*' : 'table', grid = n.attrs.grid as boolean;
    const g = layoutTable(n.child(1), n.attrs.wide ? PAGE : COLUMN); const bar = grid ? '|' : '';
    const ragged: Record<string, string> = { left: '\\raggedright', right: '\\raggedleft' };
    const colSpec = (c: number, span: number, align: string) => {
      if (!g.widths) return colAlign(align);
      const w = g.widths.slice(c, c + span).reduce((a, b) => a + b, 0) + 12 * (span - 1);
      return `>{${ragged[align] ?? '\\centering'}\\arraybackslash}m{${w.toFixed(1)}pt}`;
    };
    // The most common body alignment becomes the column's; exceptions use \multicolumn.
    const aligns = Array.from({ length: g.cols }, (_, c) => {
      const a = g.cells.filter((x) => x.col === c && x.cs === 1 && x.row >= g.headerRows).map((x) => x.align);
      return a.sort((x, y) => a.filter((v) => v === y).length - a.filter((v) => v === x).length)[0] ?? 'center';
    });
    const rowsOut: string[] = [];
    const rule = (r: number) => {
      if (!grid) return r === 0 ? '\\toprule' : r === g.rows ? '\\bottomrule' : r === g.headerRows ? '\\midrule' : '';
      if (r === 0 || r === g.rows) return '\\hline';
      const free = Array.from({ length: g.cols }, (_, c) => !g.cells.some((x) => x.row < r && x.row + x.rs > r && c >= x.col && c < x.col + x.cs));
      if (free.every(Boolean)) return '\\hline';
      let s = ''; for (let c = 0; c < g.cols; c++) if (free[c]) { let e = c; while (free[e + 1]) e++; s += `\\cline{${c + 1}-${e + 1}}`; c = e; }
      return s;
    };
    for (let r = 0; r < g.rows; r++) {
      const parts: string[] = [];
      for (let c = 0; c < g.cols; c++) {
        const x = g.cells.find((y) => r >= y.row && r < y.row + y.rs && c >= y.col && c < y.col + y.cs);
        if (!x || x.row !== r) {
          if (x && x.cs > 1) { parts.push(`\\multicolumn{${x.cs}}{${c === 0 ? bar : ''}c${bar}}{}`); c += x.cs - 1; } else parts.push('');
          continue;
        }
        const ps: string[] = []; x.node.forEach((p) => ps.push(inline(p)));
        let s = ps.length > 1 ? (g.widths ? ps.join(' \\newline ') : `\\shortstack{${ps.join('\\\\')}}`) : ps[0];
        if (x.header && s) s = `\\textbf{${s}}`;
        if (x.rs > 1) s = `\\multirow{${x.rs}}{${g.widths && x.cs === 1 ? '=' : '*'}}{${g.widths && x.cs === 1 ? (ragged[x.align] ?? '\\centering') + ' ' : ''}${s}}`;
        if (x.cs > 1 || x.align !== aligns[c]) s = `\\multicolumn{${x.cs}}{${c === 0 ? bar : ''}${colSpec(c, x.cs, x.align)}${bar}}{${s}}`;
        parts.push(s); c += x.cs - 1;
      }
      rowsOut.push([rule(r), parts.join(' & ') + ' \\\\'].filter(Boolean).join('\n'));
    }
    const spec = bar + aligns.map((a, c) => colSpec(c, 1, a)).join(bar) + bar;
    return `\\begin{${env}}[t]\n\\caption{${inline(n.firstChild!)}}\n${label(n.attrs.id)}\n\\centering\n\\footnotesize\n${grid ? '\\renewcommand{\\arraystretch}{1.25}\n' : ''}\\begin{tabular}{${spec}}\n${rowsOut.join('\n')}\n${rule(g.rows)}\n\\end{tabular}\n\\end{${env}}`;
  }
  function list(n: PMNode): string {
    const env = n.type.name === 'bullet_list' ? 'itemize' : 'enumerate'; const items: string[] = [];
    n.forEach((li) => { const parts: string[] = []; li.forEach((c) => parts.push(block(c))); items.push('\\item ' + parts.join('\n\n')); });
    return `\\begin{${env}}\n${items.join('\n')}\n\\end{${env}}`;
  }
  let appendix = false, dropCap = false, sawHeading = false;
  function heading(n: PMNode): string {
    const cmd = ['section', 'subsection', 'subsubsection', 'paragraph'][n.attrs.level - 1]; let pre = '';
    if (n.attrs.style === 'appendix' && !appendix) { appendix = true; pre = '\\appendices\n'; }
    return `${pre}\\${cmd}${n.attrs.style === 'star' ? '*' : ''}{${inline(n)}}${n.attrs.style === 'star' ? '' : '\n' + label(n.attrs.id)}`;
  }
  function paragraph(n: PMNode): string {
    let s = inline(n);
    if (dropCap && s) {
      dropCap = false; const first = n.firstChild!;
      const m = first.isText && !first.marks.length && /^([A-Za-z])([A-Za-z]*)(?=[\s,.]|$)/.exec(s);
      if (m) s = `\\IEEEPARstart{${m[1]}}{${m[2]}}${s.slice(m[0].length)}`;
    }
    return s;
  }
  function block(n: PMNode): string {
    switch (n.type.name) {
      case 'heading': { const s = heading(n); if (!sawHeading) { sawHeading = true; dropCap = true; } return s; }
      case 'paragraph': return paragraph(n);
      case 'equation': return equation(n);
      case 'figure': return figure(n);
      case 'table_block': return table(n);
      case 'bullet_list': case 'ordered_list': return list(n);
      case 'raw_block': return n.attrs.latex;
    }
    return '';
  }

  const a = doc.attrs; const out: string[] = []; const lines: [number, number][] = []; let line = 1;
  const push = (s: string, pos = -1) => { if (pos >= 0) lines.push([line, pos]); out.push(s); line += s.split('\n').length; };
  const pos: number[] = []; doc.forEach((_n, o) => pos.push(o));
  const [title, authors, thanks, abstract, keywords] = [0, 1, 2, 3, 4].map((i) => doc.child(i));
  const thanksOut: string[] = []; thanks.forEach((p) => { const s = inline(p); if (s) thanksOut.push(`\\thanks{${s}}`); });

  push(PREAMBLE + (a.preamble.trim() ? `% --- custom preamble ---\n${a.preamble.trim()}\n% --- end custom preamble ---\n` : '')
    + '% Fixed metadata, so equal sources give byte-identical PDFs.\n\\pdfinfoomitdate=1\n\\pdfsuppressptexinfo=-1\n\\pdftrailerid{}\n\\setcounter{topnumber}{4}\n\\setcounter{totalnumber}{6}\n\\setcounter{dbltopnumber}{3}\n\n\\begin{document}\n');
  push(`\\title{${inline(title) || '~'}}\n`, pos[0]);
  push(`\\author{${[inline(authors, true), ...thanksOut].join('%\n')}}\n`, pos[1]);
  push(`\\markboth{${esc([a.journal, a.issue].filter(Boolean).join(', '))}}{${esc(a.running)}}\n\\maketitle\n% Keep figures from landing above the abstract.\n\\suppressfloats[t]\n`);
  if (abstract.content.size) push(`\\begin{abstract}\n${inline(abstract)}\n\\end{abstract}\n`, pos[3]);
  if (keywords.content.size) push(`\\begin{IEEEkeywords}\n${inline(keywords)}\n\\end{IEEEkeywords}\n`, pos[4]);
  doc.forEach((n, o, i) => {
    if (i < 5) return;
    if (n.type.name === 'bibliography') {
      if (!n.childCount) return;
      const items: string[] = []; n.forEach((b) => items.push(`\\bibitem{${b.attrs.id}}\n${inline(b)}`));
      push(`\\begin{thebibliography}{${'9'.repeat(String(n.childCount).length)}}\n${items.join('\n\n')}\n\\end{thebibliography}\n`, o);
    } else if (n.type.name === 'biography') {
      const env = n.attrs.photo ? 'IEEEbiography' : 'IEEEbiographynophoto';
      const opt = n.attrs.photo ? `[{\\includegraphics[width=1in,height=1.25in,clip,keepaspectratio]{figures/${n.attrs.photo}}}]` : '';
      push(`\\begin{${env}}${opt}{${inline(n.child(0))}}\n${inline(n.child(1))}\n\\end{${env}}\n`, o);
    } else {
      const s = block(n); if (!s) return;
      // No blank line around a display equation that sits inside a sentence.
      const next = i + 1 < doc.childCount ? doc.child(i + 1) : null;
      push(s + (next && (next.type.name === 'equation' && n.type.name === 'paragraph' || isContinuation(n, next)) ? '' : '\n'), o);
    }
  });
  push('\\end{document}\n');
  return { tex: out.join('\n'), unsupported: [...bad], lines };
}
