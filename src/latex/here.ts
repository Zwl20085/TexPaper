/** LaTeX moves figures and tables to the top of a column. This keeps them where they stand in the text, as the pages for typing and the Word file have them.
 *  One that is as wide as the page shares out the text before it over both columns above it, as the browser does. Nothing in the text itself changes, so without these lines the paper is set in the ordinary way. */
export const HERE = String.raw`% Figures and tables stay where they stand in the text. Without these lines, LaTeX moves them to the top of a column.
\makeatletter
\newbox\here@box\newbox\here@text\newbox\here@left\newbox\here@foot\newbox\here@lfoot\newbox\here@a\newbox\here@b
\interfootnotelinepenalty=100
\newdimen\here@h\newdimen\here@room\newif\ifhere@again\newif\ifhere@led
% A column that ends early, because a figure went on to the next one, keeps its lines together.
\let\here@makecol\@makecol
\def\@makecol{\global\here@againtrue\if@twocolumn\if@firstcolumn\global\setbox\here@left\copy\@cclv\global\setbox\here@lfoot\copy\footins\fi\fi
\setbox\here@a\vbox{\unvcopy\@cclv}\here@h\ht\here@a\ifvoid\footins\else\advance\here@h\ht\footins\advance\here@h\skip\footins\fi
\advance\here@h2.5\baselineskip\ifdim\here@h<\@colht\setbox\@cclv\vbox{\unvbox\@cclv\vskip\z@\@plus1fill}\fi\here@makecol}
% A heading that waits for the text behind it is printed first.
\def\here@float#1{\if@noskipsec\leavevmode\fi\par\def\@captype{#1}\let\@currbox\here@box
\global\setbox\here@box\color@vbox\normalcolor\vbox\bgroup\hsize\columnwidth\@parboxrestore\@floatboxreset\@setnobreak}
\def\@xfloat#1[#2]{\here@float{#1}\ignorespaces}
\def\end@float{\@endfloatbox\@largefloatcheck\here@fit\vskip\intextsep\box\here@box\vskip\intextsep}
% Below a float across the page, a column can be too short for it: then it starts the next page.
\def\here@fit{\ifinner\else\here@fit@\fi}
\def\here@fit@{\loop\here@room\@colht\ifdim\pagetotal>\z@\else\ifdim\pagegoal<\here@room\here@room\pagegoal\fi\fi
\ifdim\here@room<\ifdim\dimexpr\ht\here@box+\dp\here@box>\textheight\z@\else\dimexpr\ht\here@box+\dp\here@box\fi\vbox{}\newpage\repeat
\if@nobreak\ifdim\pagetotal<5\baselineskip\ifdim\dimexpr\pagetotal+\intextsep+\ht\here@box+\dp\here@box>\pagegoal\newpage\fi\fi\fi}
\def\@xdblfloat#1[#2]{\here@float{#1}\hsize\textwidth\linewidth\textwidth\ignorespaces}
\def\end@dblfloat{\if@twocolumn\@endfloatbox\@largefloatcheck\global\here@ledfalse\here@wide\else\end@float\fi}
% A float as wide as the page: the text before it is shared out over both columns above it, the text behind it goes on below.
\def\here@wide{\ifinner\vskip\intextsep\box\here@box\vskip\intextsep\else\here@wide@\fi}
\def\here@wide@{\par\begingroup\global\here@againfalse\global\setbox\here@text\box\voidb@x\global\setbox\here@foot\box\voidb@x
\ifdim\pagegoal=\maxdimen\else\pagegoal\maxdimen\nointerlineskip\vbox{}{%
\output{\global\deadcycles\z@\global\setbox\here@text\vbox{\unvbox\@cclv\setbox\z@\lastbox\unskip}\global\setbox\here@foot\box\footins}\penalty-\@M}\fi
\vbadness\@M\vfuzz\maxdimen\splittopskip\topskip\splitmaxdepth\maxdepth
\setbox\here@a\vbox{\if@firstcolumn\else\unvcopy\here@left\unskip\fi\ifvoid\here@text\else\unvcopy\here@text\fi}%
\ifdim\ht\here@a>\z@\here@split\else\here@h\z@\fi
\here@room\@colht\advance\here@room-\here@h\advance\here@room-\ht\here@box\advance\here@room-\dp\here@box\advance\here@room-\dbltextfloatsep
\ifdim\here@h>\z@\advance\here@room-\intextsep\fi
\setbox\z@\vbox{\if@firstcolumn\else\unvcopy\here@lfoot\fi\unvcopy\here@foot}%
\dimen@\here@room\ifdim\ht\z@>\z@\advance\dimen@-\ht\z@\advance\dimen@-\skip\footins\fi
\ifdim\dimen@<\z@\ifdim\@colht<\textheight\here@next\else\ifdim\here@h>\z@\here@next\fi\fi\fi\ifhere@again\else\here@put\fi\endgroup\ifhere@again\global\here@againfalse\expandafter\here@wide\fi}
% Two columns of the same height, as low as they can be.
\def\here@split{\setbox\here@b\box\here@a\here@h.5\ht\here@b\advance\here@h-\baselineskip
\loop\setbox\z@\copy\here@b\setbox\here@a\vsplit\z@ to\here@h\setbox\here@a\vbox{\unvbox\here@a}\setbox\tw@\vbox{\unvbox\z@}%
\ifdim\ifdim\ht\here@a>\ht\tw@\ht\here@a\else\ht\tw@\fi>\here@h\advance\here@h\p@\repeat
\ifdim\ht\here@a<\ht\tw@\here@h\ht\tw@\else\here@h\ht\here@a\fi\setbox\here@b\box\tw@}
% A heading right above the float goes with it, once.
\def\here@lead{\setbox\here@a\box\voidb@x\if@nobreak\ifhere@led\else\ifvoid\here@text\else\global\here@ledtrue
\splittopskip\z@\dimen@\ht\here@text
\loop\advance\dimen@-5\p@\setbox\here@a\copy\here@text\setbox\here@b\vsplit\here@a to\dimen@\ifdim\ifvoid\here@a\dimen@\else\z@\fi>\z@\repeat
\ifdim\ht\here@a<6\baselineskip\global\setbox\here@text\vbox{\ifvoid\here@b\else\unvbox\here@b\fi}%
\else\global\setbox\here@text\vbox{\ifvoid\here@b\else\unvbox\here@b\fi\unvbox\here@a}\fi\fi\fi\fi}
% It does not fit any more: this page ends as it is, and the float starts the next one. Text that runs over to the next column by itself is looked at again there.
\def\here@next{\here@lead\global\here@againfalse\ifvoid\here@text\else\unvbox\here@text\fi\ifvoid\here@foot\else\insert\footins{\unvbox\here@foot}\fi
\nointerlineskip\vbox{}\penalty\z@\ifhere@again\else\if@firstcolumn\vbox{}\newpage\fi\vbox{}\newpage\global\here@againfalse\fi
\ifvoid\here@a\else\unvbox\here@a\nobreak\global\here@againtrue\fi\here@h\z@}
\def\here@put{\@next\@currbox\@freelist{}{}%
\global\setbox\@currbox\vbox{\ifx\@dbltoplist\@empty\else\vskip\dimexpr\dbltextfloatsep-\dblfloatsep\relax\fi
\ifdim\here@h>\z@\hb@xt@\textwidth{\vbox to\here@h{\unvbox\here@a\vfil}\hfil\vbox to\here@h{\unvbox\here@b\vfil}}\vskip\dimexpr\intextsep\relax\fi
\nointerlineskip\box\here@box\vskip\z@}%
\ifdim\ht\@currbox>\textheight\ht\@currbox\textheight\fi
\dimen@\ht\@currbox\ifx\@dbltoplist\@empty\advance\dimen@\dimexpr\dbltextfloatsep\relax\else\advance\dimen@\dimexpr\dblfloatsep\relax\fi
\global\count\@currbox\tw@\global\advance\@colht-\dimen@\@cons\@dbltoplist\@currbox\global\@dbltopnum\m@ne
\global\vsize\@colht\global\@colroom\@colht\@floatplacement
\if@firstcolumn\else\ifvoid\here@lfoot\else\insert\footins{\unvbox\here@lfoot}\fi\fi\ifvoid\here@foot\else\insert\footins{\unvbox\here@foot}\fi
\global\@firstcolumntrue
\ifdim\@colht<7\baselineskip\@emptycol\if@firstcolumn\else\@emptycol\fi\fi}
\makeatother`;
/** What floats in LaTeX, typed as code or not. A preamble can make more of them, under names of its own. */
export const FLOATS = /\\begin\{(sideways)?(figure|table|algorithm)\*?\}|\\(newfloat|DeclareFloatingEnvironment)\b/;
/** LaTeX code that takes the width of the page. */
export const WIDE = /\\begin\{(figure|table|algorithm)\*\}/;
