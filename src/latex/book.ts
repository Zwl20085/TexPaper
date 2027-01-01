import type { Node as PMNode } from 'prosemirror-model';
import { BOOK, type Layout } from '../model/layout';
import { indexLines, initialOf } from '../model/book';

const R = String.raw;
export const bookClass = (
  l: Layout,
) => `\\documentclass[10pt,twoside,openany${l.paper === 'a4' ? ',a4paper' : ',letterpaper'}]{book}
\\renewcommand{\\rmdefault}{ptm}\\renewcommand{\\sfdefault}{phv}\\renewcommand{\\ttdefault}{pcr}
`;

/** The look of a book manuscript on LaTeX's own book class. Wiley sets the final pages itself, so this only needs to read well. */
export const BOOK_PRELUDE = R`% A book manuscript: text block of Wiley's authoring template, 31 by 48 picas, centred on the sheet.
\makeatletter
\setlength{\textwidth}{${String(BOOK.w)}pt}\setlength{\textheight}{${String(BOOK.text)}pt}
\setlength{\oddsidemargin}{\dimexpr(\paperwidth-\textwidth)/2-1in\relax}\setlength{\evensidemargin}{\oddsidemargin}
\setlength{\topmargin}{\dimexpr(\paperheight-\textheight)/2-1in-\headheight-\headsep\relax}
\pdfpagewidth=\paperwidth\pdfpageheight=\paperheight
\setlength{\parindent}{1em}\setlength{\emergencystretch}{1.5em}
\setcounter{secnumdepth}{3}\setcounter{tocdepth}{2}
\def\citepunct{], [}\def\citedash{]--[}
\providecommand{\IEEEmembership}[1]{\textit{#1}}
\def\labelenumi{\theenumi)}\def\labelenumii{\theenumii)}\def\labelenumiii{\theenumiii)}
\def\bk@app{\appendixname}
% Chapter number above the title, both flush left.
\def\@makechapterhead#1{{\def\baselinestretch{1}\parindent\z@\raggedright\hyphenpenalty\@M\normalfont\bfseries
\ifnum\c@secnumdepth>\m@ne\if@mainmatter\Large\ifx\@chapapp\bk@app\appendixname\space\fi\thechapter\par\nobreak\vskip 10\p@\fi\fi
\interlinepenalty\@M\huge #1\par\nobreak\vskip 28\p@}}
\def\@makeschapterhead#1{{\def\baselinestretch{1}\parindent\z@\raggedright\hyphenpenalty\@M\normalfont\bfseries\interlinepenalty\@M\huge #1\par\nobreak\vskip 28\p@}}
\renewcommand\section{\@startsection{section}{1}{\z@}{-3ex \@plus -1ex \@minus -.2ex}{1.4ex \@plus.2ex}{\normalfont\large\bfseries\raggedright}}
\renewcommand\subsection{\@startsection{subsection}{2}{\z@}{-2.6ex\@plus -1ex \@minus -.2ex}{1ex \@plus .2ex}{\normalfont\normalsize\bfseries\raggedright}}
\renewcommand\subsubsection{\@startsection{subsubsection}{3}{\z@}{-2.2ex\@plus -1ex \@minus -.2ex}{.8ex \@plus .2ex}{\normalfont\normalsize\bfseries\itshape\raggedright}}
% A title too long for the running head ends in dots.
\def\bk@fit#1{\setbox\z@\hbox{#1}\ifdim\wd\z@>\dimexpr\textwidth-4em\relax
{\clubpenalty\z@\widowpenalty\z@\interlinepenalty\z@\hbadness\@M\vbadness\@M\vfuzz\maxdimen\splittopskip\z@\setbox\z@\vbox{\hsize\dimexpr\textwidth-5.5em\relax\parindent\z@\raggedright\hyphenpenalty\@M\noindent#1\par}%
\setbox\tw@\vsplit\z@ to\ht\strutbox\setbox\tw@\vbox{\unvbox\tw@\global\setbox\@ne\lastbox}}\unhbox\@ne\unskip\unpenalty\unskip\,\dots\else\unhbox\z@\fi}
% Running heads: the chapter on even pages, the section on odd ones.
\def\chaptermark#1{\markboth{\if@mainmatter\ifnum\c@secnumdepth>\m@ne\thechapter\quad\fi\fi #1}{\if@mainmatter\ifnum\c@secnumdepth>\m@ne\thechapter\quad\fi\fi #1}}
\def\sectionmark#1{\markright{\ifnum\c@secnumdepth>\z@\thesection\quad\fi #1}}
\def\ps@headings{\let\@oddfoot\@empty\let\@evenfoot\@empty
\def\@evenhead{\normalfont\small\textbf{\thepage}\hfil\bk@fit{\leftmark}}\def\@oddhead{\normalfont\small\bk@fit{\rightmark}\hfil\textbf{\thepage}}\let\@mkboth\markboth}
\pagestyle{headings}\let\cleardoublepage\clearpage
\long\def\@makecaption#1#2{\ifx\@captype\@bookfig\vskip 6\p@\fi{\small\setbox\@tempboxa\hbox{\textbf{#1}\quad #2}\ifdim\wd\@tempboxa>\hsize\noindent\textbf{#1}\quad #2\par\else\hbox to\hsize{\hfil\box\@tempboxa\hfil}\fi}\ifx\@captype\@bookfig\else\vskip 5\p@\fi}
\def\@bookfig{figure}
% A chapter without a number, listed in the contents: \unnumchapter{Preface}.
\newcommand{\unnumchapter}[1]{\chapter*{#1}\setcounter{footnote}{0}\addcontentsline{toc}{chapter}{#1}\markboth{#1}{#1}}
% References at the end of each chapter. Keys carry the chapter, so that every list counts from 1.
\renewenvironment{thebibliography}[1]{\section*{References}\addcontentsline{toc}{section}{References}\small
\list{\@biblabel{\@arabic\c@enumiv}}{\settowidth\labelwidth{\@biblabel{#1}}\leftmargin\labelwidth\advance\leftmargin\labelsep\itemsep 1\p@\parsep\z@\usecounter{enumiv}\let\p@enumiv\@empty\renewcommand\theenumiv{\@arabic\c@enumiv}}\sloppy\clubpenalty4000\widowpenalty4000\sfcode${'`'}\.\@m}{\endlist}
% The list of symbols, under the name it has in IEEEtran.
\newcommand{\IEEEsetlabelwidth}[1]{\settowidth{\labelwidth}{#1}}\newcommand{\IEEEusemathlabelsep}{\labelsep 1em\relax}
\newenvironment{IEEEdescription}[1][]{\list{}{\labelwidth 2em\relax#1\leftmargin\labelwidth\advance\leftmargin\labelsep\itemsep 2\p@\parsep\z@\def\makelabel##1{##1\hfil}}}{\endlist}
% References that no chapter cites, and the description of the book: kept in this file, not printed.
\newenvironment{sparerefs}{\setbox\z@\vbox\bgroup\let\bibitem\@gobble}{\egroup}
\newenvironment{abstract}{\setbox\z@\vbox\bgroup}{\egroup}\newenvironment{IEEEkeywords}{\setbox\z@\vbox\bgroup}{\egroup}
\newcommand{\aboutauthors}{\unnumchapter{About the Author}}\newcommand{\abouttheauthors}{\unnumchapter{About the Authors}}
\newenvironment{IEEEbiography}[2][]{\par\medskip\noindent\begin{minipage}[t]{1.1in}\vspace{0pt}#1\end{minipage}\hfill\begin{minipage}[t]{\dimexpr\linewidth-1.2in\relax}\vspace{0pt}\textbf{#2} }{\end{minipage}\par\bigskip}
\newenvironment{IEEEbiographynophoto}[1]{\par\medskip\noindent\textbf{#1} }{\par\bigskip}
% \ixpages{1,4,9}: the pages of the marks ix:1, ix:4 and ix:9, each page once.
\newcommand{\ixpages}[1]{\def\ix@last{}\@for\ix@n:=#1\do{\@ifundefined{r@ix:\ix@n}{\G@refundefinedtrue}{\ix@show}}}
\def\ix@show{\protected@edef\ix@q{\expandafter\expandafter\expandafter\@secondoftwo\csname r@ix:\ix@n\endcsname}\ifx\ix@q\ix@last\else, \ix@q\let\ix@last\ix@q\fi}
\makeatother
`;

export function printIndex(doc: PMNode, esc: (s: string) => string): string {
  const l = indexLines(doc);
  if (!l.length) return '';
  const out: string[] = [];
  let was = '';
  for (const x of l) {
    const a = initialOf(x.term);
    if (was && a !== was) out.push('\\indexspace');
    was = a;
    out.push(`\\item ${esc(x.term)}${x.marks.length ? `\\ixpages{${x.marks.join()}}` : ''}`);
    for (const s of x.subs) out.push(`\\subitem ${esc(s.term)}\\ixpages{${s.marks.join()}}`);
  }
  return `\\begin{theindex}\n\\addcontentsline{toc}{chapter}{Index}\n${out.join('\n')}\n\\end{theindex}\n`;
}
