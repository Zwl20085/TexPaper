import { describe, expect, it } from 'vitest';
import type { Node as PMNode } from 'prosemirror-model';
import { parseLatex } from '../src/latex/parse';
import { toLatex } from '../src/latex/export';
import { computeNumbering, refText, citesAt, citeText } from '../src/model/numbering';
import { indexLines, splitTerm, sections, blankBook } from '../src/model/book';

export const SRC = String.raw`\documentclass{book}
\begin{document}
\frontmatter
\title{Power Converters}\author{First Author, \IEEEmembership{Member, IEEE}\thanks{First Author is with a university.}}
\maketitle
\begin{abstract}
What the book is about.
\end{abstract}
\tableofcontents
\chapter*{Preface}
Thanks to all.
\mainmatter
\part{Basics}\label{p1}
\chapter{Introduction}\label{c1}
A converter\index{converter}\label{ix:1} is shown in Figure~\ref{f1} and \cite{b,a}.
\begin{figure}[t]
\centering
\includegraphics[width=0.8\linewidth]{figures/a.png}
\caption{A figure.}
\label{f1}
\end{figure}
\begin{equation}
a=b
\label{e1}
\end{equation}
\section{History}\label{s11}
See Chapter~\ref{c2} and Section~\ref{s211}, and Appendix~\ref{ap}.\index{converter!history}\label{ix:2}
\begin{thebibliography}{9}
\bibitem{b} Book B.
\bibitem{a} Book A.
\end{thebibliography}
\chapter{Control}\label{c2}
\section{Loops}\label{s21}
\subsection{Current Loop}\label{s211}
Only \cite{a} is used, with \eqref{e2}.
\begin{equation}
c=d
\label{e2}
\end{equation}
\appendix
\chapter{Proofs}\label{ap}
\section{First Proof}\label{sa1}
Text with $x$.
\begin{equation}
x=y
\label{e3}
\end{equation}
\end{document}`;
const strip = (d: PMNode) => JSON.stringify(d.toJSON()).replace(/sec:[a-z0-9]+/g, 'sec:x');

describe('books', () => {
  const doc = parseLatex(SRC);
  const num = computeNumbering(doc);
  const ref = (id: string) => refText(num.targets.get(id), false);
  it('numbers by chapter', () => {
    expect(['p1', 'c1', 'c2', 'ap', 's11', 's211', 'sa1', 'f1', 'e1', 'e2', 'e3'].map(ref)).toEqual([
      'Part I',
      'Chapter 1',
      'Chapter 2',
      'Appendix A',
      'Section 1.1',
      'Section 2.1.1',
      'Section A.1',
      'Figure 1.1',
      '(1.1)',
      '(2.1)',
      '(A.1)',
    ]);
  });
  it('counts references anew in each chapter', () => {
    const at = (id: string) => citesAt(num, num.targets.get(id)!.pos + 1);
    expect(citeText(['b', 'a'], at('c1'))).toBe('[1], [2]');
    expect(citeText(['a'], at('c2'))).toBe('[1]');
  });
  it('survives saving and opening, twice', () => {
    const one = parseLatex(toLatex(doc).tex),
      two = parseLatex(toLatex(one).tex);
    expect(strip(one) === strip(doc)).toBe(true);
    expect(toLatex(two).tex).toBe(toLatex(one).tex);
  });
  it('keeps references that are cited nowhere', () => {
    const d = parseLatex(SRC.replace('\\bibitem{a}', '\\bibitem{z} Book Z.\n\\bibitem{a}'));
    const back = parseLatex(toLatex(d).tex);
    expect(back.textContent).toContain('Book Z.');
    let k = 0;
    back.descendants((n) => {
      if (n.type.name === 'bibitem') k++;
    });
    expect(k).toBe(3);
  });
  it('sorts the index and lists sections', () => {
    expect(indexLines(doc)).toEqual([{ term: 'converter', marks: [1], subs: [{ term: 'history', marks: [2] }] }]);
    expect(sections(doc, num).map((s) => `${s.kind}:${s.label}:${s.title}`)).toEqual([
      'front::Title page',
      'chapter::Preface',
      'part:Part I:Basics',
      'chapter:1:Introduction',
      'chapter:2:Control',
      'chapter:Appendix A:Proofs',
      'end::References and author',
    ]);
  });
  it('typesets one chapter with the numbers of the whole book', () => {
    const s = sections(doc, num)[4];
    const t = toLatex(doc, { only: { from: s.from, to: s.to, page: 9 } }).tex;
    expect(t).toContain('\\setcounter{chapter}{1}\\setcounter{page}{9}');
    expect(t).toContain('ch4@a');
    expect(t).not.toContain('Thanks to all');
  });
  it('keeps the numbers a note points at', () => {
    const notes: string[] = [];
    parseLatex(
      SRC.replace('Text with $x$.', 'Text\\footnote{See Section~\\ref{s211}, \\eqref{e3} and \\cite{a}.}. \\cite{b,a}'),
    ).descendants((n) => {
      if (n.type.name === 'footnote') notes.push(n.attrs.text);
    });
    expect(notes).toEqual(['See Section 2.1.1, (A.1) and [2].']);
  });
  it('prints the references of a chapter before a part once', () => {
    const t = toLatex(parseLatex(SRC.replace('\\chapter{Control}', '\\part{More}\\label{p2}\n\\chapter{Control}'))).tex;
    expect(t.match(/begin\{thebibliography\}/g)!.length).toBe(2);
  });
  it('index entries: captions, odd signs, text that is not printed', () => {
    const d = parseLatex(
      SRC.replace('\\caption{A figure.}', '\\index{z "@w}\\label{ix:7}%\n\\caption{A figure.}')
        .replace('What the book is about.', 'What\\index{hidden}\\label{ix:8} it is.')
        .replace('\\chapter{Control}', '\\chapter{Control\\cite{a}}'),
    );
    expect(indexLines(d).map((l) => l.term)).toEqual(['converter', 'z @w']);
    const t = toLatex(d).tex;
    expect(t).toContain('Control\\cite{ch4@a}');
    expect(toLatex(parseLatex(t)).tex).toBe(t);
    expect(splitTerm('!sub')).toEqual(['sub', '']);
    expect(computeNumbering(d).targets.has('f1')).toBe(true);
  });
  it('makes a new book', () => {
    const b = blankBook();
    b.check();
    parseLatex(toLatex(b).tex).check();
  });
});
