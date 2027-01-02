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
% The title page: the affiliations at its foot have no marks, so that two of them never read as one number.
% The first \markednotes of them stand beside a name and have one.
\def\markednotes{0}\let\bk@thanks\thanks
\def\bk@plain#1{\xdef\@thanks{\unexpanded\expandafter{\@thanks}\unexpanded{\bk@note{#1}}}}
\def\bk@note#1{\begingroup\let\footnote\bk@inner\let\thanks\bk@inner\def\@makefntext##1{\noindent##1}\let\@thefnmark\@empty\@footnotetext{#1}\endgroup}
% A footnote inside such a note comes after it.
\def\bk@inner#1{\footnotemark\xdef\bk@more{\unexpanded\expandafter{\bk@more}\noexpand\footnotetext[\the\c@footnote]{\unexpanded{#1}}}}\let\bk@more\@empty
\def\maketitle{\begin{titlepage}\let\footnoterule\relax\def\thanks{\ifnum\c@footnote<\markednotes\relax\expandafter\bk@thanks\else\expandafter\bk@plain\fi}\let\footnote\thanks\def\and{\quad}\null\vskip 74\p@
{\centering\hyphenpenalty\@M\normalfont\fontsize{24}{28}\selectfont\@title\par\vskip 20\p@\fontsize{11}{13}\selectfont\@author\par}\@thanks\bk@more\vfil\null\end{titlepage}%
\setcounter{footnote}{0}\global\let\@thanks\@empty\global\let\maketitle\relax}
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
\AtBeginDocument{\edef\bk@depth{\the\c@secnumdepth}}
% \pageno{x} writes the page of a place into the log, for the contents list of the Word file.
\newcommand{\pageno}[1]{\write\@unused{TPAGE #1 \thepage}}\newcommand{\markpage}[1]{\@ifundefined{r@ix:#1}{}{\typeout{TPAGE ix:#1 \expandafter\expandafter\expandafter\@secondoftwo\csname r@ix:#1\endcsname}}}
\def\bk@one#1#2\bk@one{#1}\newcommand{\marklabel}[1]{\@ifundefined{r@#1}{}{\typeout{TLABEL {\expandafter\expandafter\expandafter\bk@one\csname r@#1\endcsname\bk@one} #1}}}
% Places for the bookmarks of the PDF: \pdfplace{n} names the heading that follows.
\let\bk@place\@empty\newcommand{\pdfplace}[1]{\gdef\bk@place{#1}}
\def\bk@dest{\ifx\bk@place\@empty\else\pdfdest name{at\bk@place} xyz\relax\edef\bk@x{\noexpand\pageno{\bk@place}}\bk@x\global\let\bk@place\@empty\fi}
\begingroup\catcode${'`'}\|=0 \catcode${'`'}\\=12 |gdef|pdfbs{\}|endgroup
\newcommand{\pdflabels}{\pdfcatalog{/PageLabels<</Nums[0<</S/r>>\ifnum\ReadonlyShipoutCounter>\z@\the\ReadonlyShipoutCounter<</S/D>>\fi]>>}}
% Sections have numbers in numbered chapters only. Elsewhere a reference gives the title.
\let\bk@part\@part\def\@part{\setcounter{secnumdepth}{0}\bk@dest\bk@part}
\let\bk@chapter\@chapter\def\@chapter{\setcounter{secnumdepth}{\bk@depth}\bk@chapter}
\def\bk@name#1#2{\bk@dest\ifnum\c@secnumdepth<#1\relax\protected@edef\@currentlabel{\textquotedblleft #2\textquotedblright}\fi}
% Running heads: the chapter on even pages, the section on odd ones.
\def\chaptermark#1{\bk@dest\markboth{\if@mainmatter\ifnum\c@secnumdepth>\m@ne\thechapter\quad\fi\fi #1}{\if@mainmatter\ifnum\c@secnumdepth>\m@ne\thechapter\quad\fi\fi #1}}
\def\sectionmark#1{\bk@name\@ne{#1}\markright{\ifnum\c@secnumdepth>\z@\thesection\quad\fi #1}}
\def\subsectionmark{\bk@name\tw@}\def\subsubsectionmark{\bk@name\thr@@}
\def\ps@headings{\let\@oddfoot\@empty\let\@evenfoot\@empty
\def\@evenhead{\normalfont\small\textbf{\thepage}\hfil\bk@fit{\leftmark}}\def\@oddhead{\normalfont\small\bk@fit{\rightmark}\hfil\textbf{\thepage}}\let\@mkboth\markboth}
\pagestyle{headings}\let\cleardoublepage\clearpage
% Page 1 is the front of a sheet.
\def\mainmatter{\clearpage\ifodd\c@page\else\null\thispagestyle{empty}\newpage\fi\@mainmattertrue\pagenumbering{arabic}}
% In the contents a long number such as 10.10 takes the room it needs.
\def\numberline#1{\setbox\z@\hbox{#1\kern.5em}\ifdim\wd\z@>\@tempdima\box\z@\else\hb@xt@\@tempdima{#1\hfil}\fi}
\long\def\@makecaption#1#2{\ifx\@captype\@bookfig\vskip 6\p@\fi{\small\setbox\@tempboxa\hbox{\textbf{#1}\quad #2}\ifdim\wd\@tempboxa>\hsize\noindent\textbf{#1}\quad #2\par\else\hbox to\hsize{\hfil\box\@tempboxa\hfil}\fi}\ifx\@captype\@bookfig\else\vskip 5\p@\fi}
\def\@bookfig{figure}
% A chapter without a number, listed in the contents: \unnumchapter{Preface}.
\newcommand{\unnumchapter}{\@ifnextchar[{\bk@unnum}{\bk@same}}\def\bk@same#1{\bk@unnum[{#1}]{#1}}
\def\bk@unnum[#1]#2{\chapter*{#2}\setcounter{footnote}{0}\setcounter{secnumdepth}{0}\bk@dest\addcontentsline{toc}{chapter}{#1}\markboth{#1}{#1}}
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

/** With `trace`, the log says on which page the index begins and where its marks are. */
export function printIndex(doc: PMNode, esc: (s: string) => string, trace = false): string {
  const l = indexLines(doc);
  if (!l.length) return '';
  const out: string[] = [];
  let was = '';
  for (const x of l) {
    const a = initialOf(x.term);
    if (was && a !== was) out.push('\\indexspace');
    was = a;
    out.push(
      `\\item ${trace && !out.length ? '\\pageno{index@}' : ''}${esc(x.term)}${x.marks.length ? `\\ixpages{${x.marks.join()}}` : ''}`,
    );
    for (const s of x.subs) out.push(`\\subitem ${esc(s.term)}\\ixpages{${s.marks.join()}}`);
  }
  return `\\begin{theindex}\n\\addcontentsline{toc}{chapter}{Index}\n${out.join('\n')}\n\\end{theindex}\n${
    trace
      ? l
          .flatMap((x) => [...x.marks, ...x.subs.flatMap((s) => s.marks)])
          .map((k) => `\\markpage{${k}}`)
          .join('') + '\n'
      : ''
  }`;
}
